import Foundation
import os

private let dealLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "deal")

// v9b: every sentence is read by Gemini (POST /api/read) in the context of the open deal, and the engine's deal session
// (src/session.js) decides what it does. The app renders the snapshot, plays the ticks and saves the entry it hands
// over. Offline, a sentence waits as a voice note and is read when the server is back. No rule parsing here.

extension AppModel {
    var businessCode: String { isRestaurant ? "restaurant" : "kirana" }

    /// The engine's deal session, opened with the book on first use and given the book again when it changed.
    func openDeal() -> DealSession? {
        let key = revision &* 31 &+ menuVersion
        if let s = dealSession {
            if dealRevision != key {
                _ = try? s.set(bookContext())
                dealRevision = key
            }
            return s
        }
        do {
            let s = try DealSession(bridge: engine, context: bookContext())
            dealSession = s
            dealRevision = key
            return s
        } catch {
            dealLog.error("the deal session did not open: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    private func bookContext() -> [String: Any] {
        ["customers": ledger.customers().map { $0.engine.json },
         "entries": ledger.entries().compactMap { $0.engine()?.json },
         "menu": menu.map(\.json),
         "business": businessCode,
         "lang": lang.rawValue]
    }

    /// What /api/read is sent: the session's deal context, the customers and the menu to pick ids from.
    private func readContext(_ s: DealSession) -> [String: Any] {
        let people: [[String: Any]] = ledger.customers().map { c in
            var p: [String: Any] = ["id": c.id, "name": c.name, "no": c.no]
            if let d = c.nameDev, !d.isEmpty { p["nameDev"] = d }
            return p
        }
        let dishes: [[String: Any]] = menu.map { ["id": $0.id, "name": $0.title(.en)] }
        return DealSession.readContext(deal: (try? s.context()) ?? [:], customers: people, menu: dishes,
                                       business: businessCode, lang: lang.rawValue)
    }

    // MARK: - Reading

    /// Interim words: read at most every 700 ms, the newest only; a newer one cancels the one in flight. Only the top
    /// half changes.
    func dealInterim(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, isOnline else { return }
        interimRead?.cancel()
        let wait = readThrottle.delay(now: .now)
        interimRead = Task { [weak self] in
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            guard !Task.isCancelled, let self, self.hearing, let s = self.openDeal() else { return }
            self.readThrottle.sent(at: .now)
            let seq = s.nextSeq()
            let ctx = self.readContext(s)
            guard let data = try? await self.server.read(text: t, lang: self.lang, final: false, context: ctx),
                  !Task.isCancelled, self.hearing else { return }
            guard let snap = try? s.apply(reading: data, seq: seq, final: false, text: t, words: SpokenText.words(t).count, at: .now)
            else { return }
            await self.render(snap, final: false)
        }
    }

    /// A sentence ended: always read. Offline, or the server without its AI, it waits as a voice note.
    func dealFinal(_ text: String, at: Date = .now) async {
        interimRead?.cancel()
        interimRead = nil
        readThrottle.reset()
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, let s = openDeal() else { return }
        let words = SpokenText.words(t).count
        guard isOnline else {
            voiceNotes.add(t, at: at, words: words)
            return
        }
        let seq = s.nextSeq()
        do {
            let data = try await server.read(text: t, lang: lang, final: true, context: readContext(s))
            let snap = try s.apply(reading: data, seq: seq, final: true, text: t, words: words, at: at)
            await render(snap, final: true)
        } catch Server.Failure.http(let code) where code != 429 && (400..<500).contains(code) {
            dealLog.error("the server refused the sentence: \(code, privacy: .public)")
        } catch {
            dealLog.info("not read now, kept as a voice note: \(error.localizedDescription, privacy: .public)")
            voiceNotes.add(t, at: at, words: words)
            voiceNotes.failed(now: .now)
        }
    }

    /// Back online: the voice notes are read, oldest first, one at a time. Called from the endpoint loop.
    func retryVoiceNotesIfDue() {
        guard notesTask == nil, !hearing, sentenceTask == nil, voiceNotes.due(online: isOnline, now: .now) else { return }
        notesTask = Task { [weak self] in
            guard let self else { return }
            while let note = self.voiceNotes.first, self.isOnline, !self.hearing {
                guard let s = self.openDeal() else { break }
                let seq = s.nextSeq()
                do {
                    let data = try await self.server.read(text: note.text, lang: self.lang, final: true, context: self.readContext(s))
                    self.voiceNotes.done(note.id)
                    if let snap = try? s.apply(reading: data, seq: seq, final: true, text: note.text, words: note.words, at: note.at) {
                        await self.render(snap, final: true)
                    }
                } catch Server.Failure.http(let code) where code != 429 && (400..<500).contains(code) {
                    self.voiceNotes.done(note.id)
                } catch {
                    self.voiceNotes.failed(now: .now)
                    break
                }
            }
            self.notesTask = nil
        }
    }

    // MARK: - Taps on the card and the chips

    func dealConfirm() async { await dealCall { try $0.confirm() } }
    func dealCancel() async { await dealCall { try $0.cancel() } }
    func dealTap(_ slot: String, _ value: Any) async { await dealCall { try $0.tap(slot, value) } }
    /// A waiting deal tapped: it comes to the front.
    func dealBringBack(_ id: Int) async { await dealTap("waiting", id) }

    private func dealCall(_ fn: (DealSession) throws -> DealSnapshot) async {
        guard let s = openDeal() else { return }
        play(.tick)
        do {
            let snap = try fn(s)
            await render(snap, final: true)
        } catch {
            dealLog.error("deal call failed: \(error.localizedDescription, privacy: .public)")
        }
    }

    // MARK: - Rendering the snapshot

    /// The snapshot is the screen. Interim snapshots only draw; final ones also save, undo, answer and ask.
    func render(_ snap: DealSnapshot, final: Bool) async {
        deal = snap
        if DealFeedback.cue(snap.allEvents) == .tick { play(.tick) }
        guard final else { return }
        if let e = DealFeedback.toSave(snap, already: savedKeys) { await saveDeal(e) }
        if let c = snap.command, c.intent == "undo" { await undo(lang) }
        if snap.state == "answer", let q = snap.question ?? snap.answer?.question {
            promptTask?.cancel()
            await answer(q, lang: lang, mentioned: snap.answer?.whoId.map { [$0] } ?? [])
            return
        }
        schedulePrompt(snap)
    }

    /// The question for the missing slot (or "haan?"), said once after 1.5 s of quiet and never over the owner.
    private func schedulePrompt(_ snap: DealSnapshot) {
        promptTask?.cancel()
        let voice = Lang(tag: snap.lang) ?? lang
        guard let p = snap.prompt, let line = snap.say(voice.rawValue), !line.isEmpty else { return }
        let key = "\(p.slot)|\(line)"
        guard key != promptSpoken, profile.speak, !quiet else { return }
        promptTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled, let self, !self.hearing, self.muteDepth == 0, self.deal?.prompt?.slot == p.slot else { return }
            self.promptSpoken = key
            await self.speakOut(line, voice)
        }
    }

    /// The entry the session handed over, saved through the ledger once per idempotency key.
    func saveDeal(_ e: DealSnapshot.Entry) async {
        guard !savedKeys.contains(e.key) else { return }
        savedKeys.insert(e.key)
        promptSpoken = nil
        if e.type == "order" { return await saveDealOrder(e) }
        guard let kind = EntryKind(rawValue: e.type), let amount = e.amount, amount > 0 else { return }
        let items = (e.items ?? []).map { Item(key: $0.name.lowercased(), name: $0.name, qty: $0.qty, unit: $0.unit) }
        var d = EntryDraft()
        d.type = kind
        d.amount = amount
        d.customerId = e.customerId
        d.newName = e.customerId == nil ? e.newCustomer?.name : nil
        d.items = items
        d.note = items.map(\.label).joined(separator: ", ")
        d.raw = e.raw ?? ""
        d.cat = engine.categorize(type: kind, items: items, note: d.note, raw: d.raw)
        d.firm = true
        confirmation = .entry(d)
        await confirmPending(lang)
    }

    private func saveDealOrder(_ e: DealSnapshot.Entry) async {
        let lines = (e.lines ?? []).map { ParsedOrder.Line(itemId: $0.itemId, qty: $0.qty) }
        guard !lines.isEmpty else { return }
        let before = targetOrder()
        guard await takeOrder(e.raw ?? "", reading: ParsedOrder(lines: lines, done: true, table: e.table), heardAs: nil, lang: lang,
                              stayHome: true) else { return }
        let id = closedOrder ?? capture
        pushUndo(UndoRecord(entryIds: [], customerId: nil, createdOrderId: before == nil ? id : nil, previousOrder: before))
        play(.ok)
        if let id {
            printedOrderId = id
            printed()
        }
    }
}
