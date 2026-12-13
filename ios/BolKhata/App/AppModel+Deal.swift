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
            blog("error.dealOpen", .error, ["error": "\(error)"])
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

    /// What /api/read (and the stream's context) is sent: the session's deal context, the customers and the menu to
    /// pick ids from.
    func readContext(_ s: DealSession) -> [String: Any] {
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
            let ctx = self.readContext(s)
            guard let data = try? await self.server.read(text: t, lang: self.lang, final: false, context: ctx),
                  !Task.isCancelled, self.hearing else { return }
            // The number is taken when the reading is applied, so readings apply in the order the app decides (v9c).
            self.applyInterim(data, text: t, at: .now)
        }
    }

    /// A partial reading (the stream's or /api/read's): only the top half changes.
    func applyInterim(_ reading: Data, text: String, at: Date) {
        guard let s = openDeal() else { return }
        let seq = s.nextSeq()
        guard let snap = try? s.apply(reading: reading, seq: seq, final: false, text: text, words: SpokenText.words(text).count, at: at)
        else { return }
        show(snap, final: false)
    }

    /// The network half of a finished sentence (v9c): its reading from /api/read, or nil. Nothing is applied here; the
    /// caller hands the step to `dealFinal` with the sentence's number. Offline, or when the server could not read it, the
    /// sentence waits as a voice note.
    func dealRead(_ text: String, at: Date = .now) async -> DealStep? {
        // The next sentence may already be coming in: its interim reading stays.
        if !hearing {
            interimRead?.cancel()
            interimRead = nil
            readThrottle.reset()
        }
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, let s = openDeal() else { return nil }
        let words = SpokenText.words(t).count
        guard isOnline else {
            voiceNotes.add(t, at: at, words: words)
            return nil
        }
        do {
            let data = try await server.read(text: t, lang: lang, final: true, context: readContext(s))
            return .reading(data, text: t, words: words, at: at)
        } catch Server.Failure.http(let code) where code != 429 && (400..<500).contains(code) {
            blog("error.dealRefused", .error, ["status": code])
            dealLog.error("the server refused the sentence: \(code, privacy: .public)")
        } catch {
            blog("error.dealRead", .error, ["error": "\(error)"])
            dealLog.info("not read now, kept as a voice note: \(error.localizedDescription, privacy: .public)")
            voiceNotes.add(t, at: at, words: words)
            voiceNotes.failed(now: .now)
        }
        return nil
    }

    /// Sentence `n`'s final step (nil: nothing to apply). Steps apply in sentence order; one that is early waits for the
    /// one before it at most `FinalOrder.wait` (v9c). Never blocks: the effects of a step run on their own.
    func dealFinal(_ n: Int, _ step: DealStep?) {
        finals.put(n, step, at: .now)
        drainFinals()
    }

    private func drainFinals() {
        for step in finals.release(now: .now) { applyFinal(step) }
        finalsTimer?.cancel()
        finalsTimer = nil
        guard let due = finals.deadline else { return }
        finalsTimer = Task { [weak self] in
            let wait = due.timeIntervalSinceNow
            if wait > 0 { try? await Task.sleep(for: .seconds(wait + 0.02)) }
            guard !Task.isCancelled, let self else { return }
            self.drainFinals()
        }
    }

    private func applyFinal(_ step: DealStep) {
        switch step {
        case .reading(let data, let text, let words, let at, let wasHeld):
            guard let s = openDeal() else { return }
            let held = wasHeld || heldByWindow(at)
            // v9n: the answer to the shop detail the counter is asking about is not a deal.
            if takeSetupAnswer(text, reading: data, held: held) { return }
            // Words nobody held: context in the top half, or applied, as "Card from" says (v9e).
            // The app just asked something ("Credit or paid?", "How much?"): the answer is meant for it, held or not.
            let replying = deal?.state == "asking" && deal?.prompt != nil
            if !held, !replying, TalkPolicy.ambient(cardFrom: cardFrom, intent: TalkPolicy.intent(of: data), cardAge: cardAge) == .preview {
                applyInterim(data, text: text, at: at)
                return
            }
            let seq = s.nextSeq()
            do {
                let snap = try s.apply(reading: data, seq: seq, final: true, text: text, words: words, at: at, held: held)
                show(snap, final: true)
                // v9l: "Ramesh ko yaad dilao": the session's command {intent: 'remind', whoId}. The snapshot's command carries
                // no whoId here, so it is read from the reading itself (the session checked that customer exists).
                if snap.command?.intent == "remind", !snap.allEvents.contains("stale") {
                    let who = RemindTarget.whoId(in: data)
                    afterwards { [weak self] in await self?.remindByVoice(who) }
                }
            } catch {
                blog("error.dealApply", .error, ["error": "\(error)"])
                dealLog.error("a reading did not apply: \(error.localizedDescription, privacy: .public)")
            }
        case .reply(let save):
            // A bare yes / no nobody held: only to a card that has been on screen a second, and in a shop (v9e).
            guard holding || TalkPolicy.ambient(cardFrom: cardFrom, intent: save ? "confirm" : "cancel", cardAge: cardAge) == .final
            else { return }
            // The card the session drew: answered in the session now, in order. A card of the older flows: after the
            // effects before it.
            if confirmation == nil, pendingOrder == nil, deal?.isReady == true, let s = openDeal() {
                play(.tick)
                do {
                    let snap = try save ? s.confirm() : s.cancel()
                    show(snap, final: true)
                } catch {
                    blog("error.dealReply", .error, ["error": "\(error)"])
                    dealLog.error("a reply did not apply: \(error.localizedDescription, privacy: .public)")
                }
            } else {
                afterwards { [weak self] in
                    if save { await self?.confirmCard() } else { await self?.cancelCard() }
                }
            }
        }
    }

    /// Back online: the voice notes are read, oldest first, one at a time. Called from the endpoint loop.
    func retryVoiceNotesIfDue() {
        guard notesTask == nil, !hearing, sentencesInFlight == 0, voiceNotes.due(online: isOnline, now: .now) else { return }
        notesTask = Task { [weak self] in
            guard let self else { return }
            while let note = self.voiceNotes.first, self.isOnline, !self.hearing {
                guard let s = self.openDeal() else { break }
                do {
                    let data = try await self.server.read(text: note.text, lang: self.lang, final: true, context: self.readContext(s))
                    self.voiceNotes.done(note.id)
                    self.applyFinal(.reading(data, text: note.text, words: note.words, at: note.at))
                } catch Server.Failure.http(let code) where code != 429 && (400..<500).contains(code) {
                    blog("error.noteRefused", .error, ["status": code])
                    self.voiceNotes.done(note.id)
                } catch {
                    blog("error.noteRead", .error, ["error": "\(error)"])
                    self.voiceNotes.failed(now: .now)
                    break
                }
            }
            self.notesTask = nil
        }
    }

    // MARK: - Taps on the card and the chips

    func dealConfirm() async { dealCall { try $0.confirm() } }
    func dealCancel() async { dealCall { try $0.cancel() } }
    func dealTap(_ slot: String, _ value: Any) async { dealCall { try $0.tap(slot, value) } }
    /// A waiting deal tapped: it comes to the front.
    func dealBringBack(_ id: Int) async { await dealTap("waiting", id) }

    private func dealCall(_ fn: (DealSession) throws -> DealSnapshot) {
        guard let s = openDeal() else { return }
        play(.tick)
        do {
            let snap = try fn(s)
            show(snap, final: true)
        } catch {
            blog("error.dealCall", .error, ["error": "\(error)"])
            dealLog.error("deal call failed: \(error.localizedDescription, privacy: .public)")
        }
    }

    // MARK: - Rendering the snapshot

    /// The snapshot is the screen, drawn at once. A final one's effects (save, undo, answer, the question) run after the
    /// effects before them, without holding up the next reading or the next sentence (v9c).
    func show(_ snap: DealSnapshot, final: Bool) {
        deal = snap
        // v9n: the session heard the owner speak another language, surely and at length: the app follows (with the switch).
        if let l = SessionLang.switched(snap.allEvents) { _ = confirmLanguage(l, midSentence: false) }
        if let line = snap.repeatLine { askToRepeat(line) }
        if final { cardReadyAt = snap.isReady ? (cardReadyAt ?? .now) : nil }
        if DealFeedback.cue(snap.allEvents) == .tick { play(.tick) }
        streamSnapshotChanged(snap)
        guard final else { return }
        // v9l: an answer is drawn in the top half too (AnswerBoard), from the book as it is now.
        if let a = snap.answer, let intent = a.intent, !snap.allEvents.contains("stale") {
            showBoard(BoardAnswer(intent: intent, whoId: a.whoId, period: a.period))
        }
        // v9f: a question is asked of the server at once (/api/ask), also while a card waits; it never queues behind the
        // saves and speech before it. The waiting card stays in the bottom half, the answer fills the top.
        if let q = DealAnswer.question(in: snap) {
            promptTask?.cancel()
            let who = snap.answer?.whoId.map { [$0] } ?? []
            Task { [weak self] in
                guard let self else { return }
                await self.answer(q, lang: self.lang, mentioned: who)
            }
        }
        afterwards { [weak self] in await self?.effects(snap) }
    }

    /// v9i: the words were not clear. The ear and the short line replace the top half for AskAgain.seconds, and the line
    /// is said once in the app's language.
    func askToRepeat(_ line: String) {
        let ask = AskAgain(text: line)
        askAgain = ask
        askAgainTask?.cancel()
        askAgainTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(AskAgain.seconds))
            guard !Task.isCancelled, let self, self.askAgain?.id == ask.id else { return }
            self.askAgain = nil
        }
        blog("deal.repeat", .info, ["text": line])
        promptTask?.cancel()
        guard profile.speak, !quiet else { return }
        let voice = lang
        Task { [weak self] in await self?.speakOut(line, voice) }
    }

    /// Work that must follow the work before it (saves, speech), chained; nothing that reads a sentence waits on it.
    func afterwards(_ work: @escaping @MainActor @Sendable () async -> Void) {
        let previous = effectsTask
        effectsTask = Task {
            await previous?.value
            await work()
        }
    }

    private func effects(_ snap: DealSnapshot) async {
        if let e = DealFeedback.toSave(snap, already: savedKeys) { await saveDeal(e) }
        if let c = snap.command, c.intent == "undo" { await undo(lang) }
        // A question is answered from `show`; the card's own question waits until the owner speaks again.
        if DealAnswer.question(in: snap) != nil { return }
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
        // v9e: the tick and the print are the feedback; the top half is idle again 2 s after a save.
        if let shown = reply?.id {
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(2))
                guard let self, self.reply?.id == shown else { return }
                self.reply = nil
            }
        }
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

/// v9f: whether a final snapshot asks a question of the book ("aaj kitni bikri hui?"). The session answers with state
/// 'answer' and `answer` set, also while a deal is open (its card stays ready). Pure, so it is tested.
enum DealAnswer {
    /// The question to send to /api/ask, or nil when the snapshot is no question.
    static func question(in snap: DealSnapshot) -> String? {
        guard snap.state == "answer" || snap.answer != nil else { return nil }
        let q = (snap.question ?? snap.answer?.question ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return q.isEmpty ? nil : q
    }
}
