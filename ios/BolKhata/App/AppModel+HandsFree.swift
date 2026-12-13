import Foundation
import os

private let handsFreeLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "handsfree")

// The home screen listens all the time (docs/CONTRACTS-v7.md). The microphone stays open; the endpoint detector reads
// its energy and says when a sentence starts and ends; only then is the sentence read, once. Interim words are a
// preview for the top half, never acted on.
//
// v8 (docs/CONTRACTS-v8.md), calm and accurate: the pause that ends a sentence follows what was said so far; the AI
// listener's words are the sentence and the server reads it too when the rules are unsure; the card waits for "haan" or
// a tap (it saves by itself only when the owner turned that on); a new deal puts a waiting card aside instead of saving
// or dropping it; the app's questions come after a beat, once, and never over the owner, who can talk over the app.

extension AppModel {
    /// A sentence is being heard: the hands-free one, or the punch flow's on another page.
    var capturing: Bool { listening == .listening || (handsFree == .on && hearing) }

    /// The counter with its two halves is on screen (the action card lives there, not in the check overlay).
    var onSplitHome: Bool { profile.onboarded && path.isEmpty }

    /// Opens a page, except while listening hands-free: then the answer stays on the home screen, which keeps listening.
    func go(_ route: [Route]) {
        guard handsFree != .on else { return }
        path = route
    }

    // MARK: - On and off

    /// The home screen came into view or left it (another page, a sheet, the app in the background).
    func setHomeVisible(_ visible: Bool) {
        guard homeVisible != visible else { return }
        homeVisible = visible
        if !visible { holdCountdown() }
        reconcileHandsFree()
    }

    /// A tap on the top half: pause, or listen again.
    func toggleHandsFree() {
        play(.tick)
        switch handsFree {
        case .on:
            userPaused = true
        case .denied:
            show(t(.micDenied), lang, speak: false)
            return
        default:
            userPaused = false
        }
        reconcileHandsFree()
    }

    private var wantsHandsFree: Bool {
        profile.onboarded && LaunchListening.listens(onScreen: homeVisible, idle: listening == .idle, paused: userPaused, quiet: quiet)
    }

    /// Brings listening in line with what is wanted; one change at a time.
    func reconcileHandsFree() {
        guard reconcileTask == nil else {
            reconcileAgain = true
            return
        }
        reconcileTask = Task { [weak self] in
            guard let self else { return }
            repeat {
                self.reconcileAgain = false
                await self.applyHandsFree()
            } while self.reconcileAgain
            self.reconcileTask = nil
        }
    }

    private func applyHandsFree() async {
        let want = wantsHandsFree
        if want && handsFree != .on {
            await startHandsFree()
        } else if !want && (handsFree == .on || speech.isContinuous) {
            await stopHandsFree()
        } else if !want && handsFree != .denied {
            handsFree = userPaused ? .paused : .off
        }
    }

    private func startHandsFree() async {
        guard await speech.requestPermissions() else {
            handsFree = .denied
            return
        }
        // Just after set-up: its last words and their echo are not the first sentence (v9).
        if let t = handsFreeNotBefore, t > .now { try? await Task.sleep(for: .seconds(t.timeIntervalSinceNow)) }
        handsFreeNotBefore = nil
        guard wantsHandsFree else { return }
        owner = .counter
        refreshServer()
        syncBook()
        detector = EndpointDetector()
        hearing = false
        do {
            try await speech.startContinuous(lang: Lang.hearing(app: lang), contextual: customerNames(), record: aiListening) { [weak self] text in
                self?.heardHandsFree(text)
            }
        } catch {
            handsFreeLog.error("hands-free listening did not start: \(error.localizedDescription, privacy: .public)")
            handsFree = .unavailable
            return
        }
        guard wantsHandsFree else {
            await speech.stopContinuous()
            return
        }
        handsFree = .on
        handsFreeLog.info("listening hands-free")
        LiveIsland.shared.start(shop: profile.shop)
        startPolling()
        resumeCountdownIfQuiet()
        scheduleSetupAsk()
    }

    /// Closes the microphone; the card on screen stays, its countdown held.
    func stopHandsFree() async {
        pollTask?.cancel()
        pollTask = nil
        LiveIsland.shared.end()
        handsFree = userPaused ? .paused : .off
        if hearing {
            hearing = false
            live.end()
            if confirmation == nil && pendingOrder == nil { sense = nil; liveOrder = nil }
        }
        stopEarlyWork()
        holdCountdown()
        muteDepth = 0
        micMeter.reset()
        micLevel = 0
        closeStream()
        if speech.isContinuous { await speech.stopContinuous() }
    }

    // MARK: - The endpoint loop

    private func startPolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self, self.handsFree == .on else { return }
                self.pollOnce()
            }
        }
    }

    private func pollOnce() {
        // A card waiting for "haan": a short reply counts as a sentence (v9).
        detector.awaitingReply = confirmation != nil || pendingOrder != nil || deal?.prompt != nil
        let energy = speech.drainEnergy()
        updateMicLevel(energy.filter { !$0.muted }.map(\.rms))
        for frame in energy {
            if frame.muted {
                // The app is speaking: only the barge-in detector listens, for the owner talking over it.
                if muteDepth > 0, !bargedIn, bargeIn.feed(frame) { ownerTalksOver() }
                continue
            }
            // v9c: while the live stream is up, Sarvam's VAD ends turns; this detector is the fallback.
            if streamLive { continue }
            switch detector.feed(frame) {
            case .none:
                break
            case .started:
                sentenceBegan()
            case .ended:
                sentenceEnded()
            case .discarded:
                // Too short to be a sentence by its sound, but the recognizer heard words ("haan"): it was one.
                let words = speech.transcript.trimmingCharacters(in: .whitespacesAndNewlines)
                if words.isEmpty && aiWords == nil { sentenceDropped() } else { sentenceEnded() }
            }
        }
        if hearing, !streamLive, let activity = speech.activity {
            probeLanguageIfDue(activity)
            partialIfDue(activity)
        }
        retryVoiceNotesIfDue()
        reconcileStream()
        islandTick()
    }

    /// v9c: `micLevel` for the screen, from this poll's energy (about 20 times a second); written only when it moved.
    private func updateMicLevel(_ rms: [Float]) {
        let v = micMeter.update(rms)
        if abs(v - micLevel) >= 0.01 || (v == 0 && micLevel != 0) { micLevel = v }
    }

    /// Interim words: the top half's understanding and options from the first word, never acted on. They also set how
    /// long a pause ends the sentence.
    private func heardHandsFree(_ text: String) {
        guard handsFree == .on else { return }
        // The app's own voice and its echo: nothing heard then counts (v9).
        guard !echo.deaf(at: .now) else { return }
        // v9c: the live stream's words drive the top half; the phone's are not needed meanwhile.
        guard !streamLive else { return }
        if EndWords.endsSentence(text) { detector.endWordHeard = true }
        guard hearing else { return }
        // A bare yes or no while a card waits: the sentence ends after a short quiet and is taken at once (v9).
        if (confirmation != nil || pendingOrder != nil || deal?.isReady == true) && SpokenText.words(text).count <= 3 && CardWords.reply(text) != nil {
            quickReplyWords = text
            detector.endWordHeard = true
        } else if quickReplyWords != nil {
            quickReplyWords = nil
            detector.endWordHeard = EndWords.endsSentence(text)
        }
        liveText = text
        // Once progressive AI listening has words for this sentence, they drive the reading instead.
        if aiWords == nil {
            live.interim(text)
            // v9b: online, the reading waits for AI listening's words (any language); the phone's are only a preview.
            if !aiListening { dealInterim(text) }
            updatePause(text)
        }
    }

    /// v8: 1.8 s of quiet ends a sentence; 3 s while it is plainly unfinished (a name without an amount, an amount
    /// without a name, "aur" at the end); 0.9 s for a one-word reply to the card on screen.
    func updatePause(_ text: String) {
        guard handsFree == .on, hearing else { return }
        // v9b: what is known so far comes from the deal snapshot (Gemini's interim reading), not the rules.
        let slots = deal?.slots
        let kind: DealKind? = slots?.kind?.value.flatMap(DealKind.init(rawValue:))
        let who = slots?.who?.id != nil || slots?.who?.newName != nil || slots?.who?.guess != nil
        let amount = (slots?.amount?.value ?? 0) > 0
        let shape = SentenceShape(text: text, kind: kind, hasWho: who, hasAmount: amount)
        detector.pause = Pacing.pause(shape, awaitingReply: confirmation != nil || pendingOrder != nil || deal?.prompt != nil)
    }

    func sentenceBegan() {
        hearing = true
        sentenceStart = .now
        quickReplyWords = nil
        replyTask?.cancel()
        promptTask?.cancel()
        reply = nil
        holdCountdown()
        // A new sentence: the printed ticket of the last one gives way (its undo still works by voice).
        if ticket != nil || printedOrderId != nil {
            printTask?.cancel()
            ticket = nil
            printedOrderId = nil
            if autoSave.showsUndo { autoSave.clear() }
        }
        stopEarlyWork()
        probeStage = 0
        probeDone = false
        aiWords = nil
        liveText = ""
        // The top half reads this sentence only; a card waiting below keeps its own draft.
        sense = nil
        liveOrder = nil
        resetHolds()
        syncBook()
        live.begin()
    }

    /// A cough or a click: nothing was said.
    private func sentenceDropped() {
        hearing = false
        stopEarlyWork()
        live.end()
        sense = nil
        liveOrder = nil
        resetHolds()
        resumeCountdownIfQuiet()
    }

    /// The endpoint: the sentence is read once. Sentences are read one after another; one that ends while the last is
    /// still being read waits its turn.
    private func sentenceEnded() {
        hearing = false
        let now = Date.now
        let began = sentenceStart ?? now
        sentenceStart = nil
        let end = SentenceEnd(partialWords: aiWords, hints: live.hints, quickReply: quickReplyWords)
        quickReplyWords = nil
        aiWords = nil
        stopEarlyWork()
        // The app's own voice (or its echo) was in it: nobody said this (v9). Its words go with it.
        if echo.overlaps(start: began, end: now) {
            handsFreeLog.info("a sentence overlapped the app's voice; dropped")
            live.end()
            sense = nil
            liveOrder = nil
            resetHolds()
            speech.discardWords()
            resumeCountdownIfQuiet()
            return
        }
        play(.tick)
        // v9c: the sentence is numbered and its recording cut now, in order; reading it (the network) runs on its own and
        // its result applies in sentence order, so a slow answer never holds up the next sentence or wedges listening.
        let n = finals.take()
        sentencesInFlight += 1
        working = true
        let previous = cutTask
        cutTask = Task { [weak self] in
            await previous?.value
            guard let self else { return }
            let utterance = await self.speech.cut(record: self.aiListening)
            Task { [weak self] in
                guard let self else { return }
                let step = await self.readSentence(end, utterance: utterance)
                self.dealFinal(n, step)
                self.sentencesInFlight = max(0, self.sentencesInFlight - 1)
                self.working = self.sentencesInFlight > 0
                self.resumeCountdownIfQuiet()
            }
        }
    }

    /// The sentence ends now (a tap on the live stage on another page).
    func endpointNow() {
        guard handsFree == .on, hearing else { return }
        detector.reset()
        sentenceEnded()
    }

    /// One finished sentence: its words (AI listening, else the phone's) and its reading. Returns the step to apply in
    /// order, or nil when there is nothing to apply.
    private func readSentence(_ e: SentenceEnd, utterance: Utterance) async -> DealStep? {
        let phone = utterance.text
        var text = phone
        var heardAs: String?
        var replyIn: Lang?
        var settled = false
        var aiText: String?
        var aiEnglish: String?
        // "Haan" / "nahi" to the card on screen, clear on the phone already (now or while it was spoken): taken at once,
        // no round trip to AI listening (v9).
        // A sentence before this one still being read may bring a card: "haan" then waits for it, in order (v9c).
        let cardWaiting = confirmation != nil || pendingOrder != nil || deal?.isReady == true || sentencesInFlight > 1
        let quickReply = cardWaiting && (CardWords.reply(phone) != nil || e.quickReply.flatMap(CardWords.reply) != nil)
        if quickReply, CardWords.reply(phone) == nil, let early = e.quickReply { text = early }
        var aiHeardNothing = false
        if !quickReply, let audio = utterance.audio, let heard = await aiListen(audio, keyterms: customerNames()) {
            // The AI listener's words are the sentence (v8); the phone's were only the preview. The language first
            // (script, words, the AI listener, the probe), so the card and the reply are in it.
            let native = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
            aiHeardNothing = native.isEmpty && (heard.english ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            let words = native.isEmpty ? text : native
            live.finish(text: words, wordLang: wordLang(words), aiLang: Lang(tag: heard.lang) ?? Lang(tag: heard.aiLang), aiProb: heard.prob)
            settled = true
            let picked = transcript(from: heard, onDevice: text)
            text = picked.text
            heardAs = picked.heardAs
            replyIn = picked.replyIn
            if !native.isEmpty { aiText = native }
            aiEnglish = heard.english
        }
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, let partial = e.partialWords { text = partial }
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else {
            finishSentenceView()
            return nil
        }
        // Nothing worth reading (v9): one stray word with no card waiting, noise AI listening heard nothing in, a string of
        // digits as an amount, or set-up still owning the microphone.
        // The phantom guard's amount: the digits said, nothing parsed (v9b). A crore or more is a phone number.
        let digits = clean.filter(\.isASCIIDigit)
        // v9n: a shop detail just asked about takes a one-word name or a phone number.
        let setupOpen = setupAwaitsAnswer
        let amount = digits.isEmpty || setupOpen ? nil : Double(digits)
        // A question on top ("kitna?") takes a bare answer too (v9b).
        let cardNow = cardWaiting || confirmation != nil || pendingOrder != nil || deal?.isReady == true || deal?.prompt != nil || setupOpen
        guard profile.onboarded, PhantomFilter.keep(words: SpokenText.words(clean).count, cardPending: cardNow,
                                                    undoShown: ticket != nil || autoSave.showsUndo, aiHeardNothing: aiHeardNothing, amount: amount) else {
            handsFreeLog.info("a sentence was let go: too short, noise, or no deal")
            finishSentenceView()
            return nil
        }
        if !settled { live.finish(text: clean, wordLang: wordLang(clean), aiLang: nil, aiProb: nil) }
        liveText = heardAs ?? clean
        finishSentenceView()
        // A bare "haan" / "nahi" to the card on screen: taken at once, no round trip (v9).
        if quickReply, let said = CardWords.reply(text) { return .reply(save: said == .save) }
        // v9b: Gemini reads every sentence in the context of the open deal; the engine's session decides (no rules).
        _ = (aiText, aiEnglish, replyIn)
        return await dealRead(heardAs ?? clean)
    }

    /// The rail and the understanding empty, unless the next sentence is already coming in (then they are its own).
    func finishSentenceView() {
        guard !hearing else { return }
        live.end()
        sense = nil
        liveOrder = nil
        resetHolds()
    }

    // MARK: - What a sentence does

    /// `again`: read a second time after the card on screen was put aside (never more). `ai`: the server's reading,
    /// when it was surer than the rules'.
    private func handsFreeHandle(_ text: String, heardAs: String?, replyIn: Lang?, hints: Hints, ai: AIReading? = nil, again: Bool = false) async {
        syncBook()
        let heard = heardAs ?? text
        let pending = confirmation != nil || pendingOrder != nil
        // "Haan", "theek hai", "ho gaya", "likh do" save the card; "nahi", "cancel", "galat" clear it (eleven languages).
        if pending, let said = CardWords.reply(heard) ?? CardWords.reply(text) {
            if said == .save { await confirmCard() } else { await cancelCard() }
            return
        }
        let restaurant = isRestaurant
        let cmd = ai?.command ?? engine.interpret(text, uiLang: lang, hints: hints, restaurant: restaurant)
        // Replies are in the app's language; a confirmed switch changes that language first (v9).
        let l = replyIn ?? lang
        let mentioned = cmd.customer.map { [$0.id] } ?? []
        // A card that asked who or how much takes a bare answer ("250", "Ramesh"), a yes or a no, or a new sentence.
        if case .entry(let d) = confirmation, d.amount == nil || (d.customerId == nil && d.newName == nil) {
            switch SentenceRouting.route(cmd.intent, text: heard, cardPending: true) {
            case .ask:
                return await answer(cmd.text ?? heard, lang: l, mentioned: mentioned)
            case .confirm:
                return await confirmCard()
            case .cancel, .undo:
                return await cancelCard()
            case .ignore:
                // Only words that fill the gap (an amount, a known customer, a number) count; talk nearby does not.
                let bare = text.trimmingCharacters(in: .whitespacesAndNewlines)
                let p = engine.parse(bare)
                let fills = p?.amount != nil || p?.customer?.isNew == false || (!bare.isEmpty && bare.allSatisfy(\.isASCIIDigit))
                guard fills else { return }
                return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
            case .command:
                // A part (who, or how much) fills the gap; the same deal said again in full takes the card's place; a
                // new deal or another command puts the card aside.
                let whole = (cmd.customer != nil || !(cmd.guessName ?? "").isEmpty) && (cmd.amount ?? 0) > 0
                let sameWho = (d.customerId == nil && d.newName == nil) || (d.customerId != nil && d.customerId == cmd.customer?.id)
                    || (d.newName != nil && d.newName == cmd.guessName)
                let sameAmount = d.amount == nil || d.amount == cmd.amount
                if cmd.intent == .entry && whole && sameWho && sameAmount {
                    dropCard()
                    return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
                }
                if (cmd.intent != .entry || whole) && !again {
                    parkActiveCard()
                    return await handsFreeHandle(text, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai, again: true)
                }
                return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
            case .rules:
                return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
            }
        }
        // A restaurant: dishes, a vague ask, a table or "bas" go on the order card.
        if restaurant && confirmation == nil,
           let card = orderCard(text, heardAs: heardAs, hints: hints, cmd: cmd, lang: l, aiLines: ai?.lines ?? []) {
            if let p = pendingOrder, card.reading.done, card.lines == p.lines, card.reading.vague.count == p.reading.vague.count {
                // "Bas" to the order on the card: that's all, it is taken now.
                pendingOrder = card
                return await confirmCard()
            }
            return await propose(card)
        }
        switch SentenceRouting.route(cmd.intent, text: heard, cardPending: pending) {
        case .confirm:
            await confirmCard()
        case .cancel:
            await cancelCard()
        case .undo:
            if pending { await cancelCard() } else { await undo(l) }
        case .rules:
            await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
        case .ask:
            await answer(cmd.text ?? heard, lang: l, mentioned: mentioned)
        case .ignore:
            if !pending { await tryRewrite(text, heardAs: heardAs, replyIn: replyIn ?? l, hints: hints, cmd: cmd) }
        case .command:
            // The owner moved on while a card waited: it goes aside (small, above the new one), never saved or dropped
            // without a word; then the new sentence is read with the card out of the way.
            if pending && !again {
                // The same deal said again: one card, never two (a ledger must not count it twice).
                if case .entry(let d) = confirmation, cmd.intent == .entry, let id = cmd.customer?.id, id == d.customerId,
                   cmd.amount == d.amount, (cmd.type ?? .credit) == d.type {
                    dropCard()
                    return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
                }
                parkActiveCard()
                return await handsFreeHandle(text, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai, again: true)
            }
            await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints, ai: ai)
        }
    }

    /// A sentence nothing understood. Talk in a busy shop is let go quietly; one with a customer or an amount in it may be
    /// a hard entry, so Apple Intelligence rewrites it into command form once (offline, or when the server could not).
    private func tryRewrite(_ text: String, heardAs: String?, replyIn: Lang, hints: Hints, cmd: Command) async {
        let words = text.split(whereSeparator: \.isWhitespace).count
        guard cmd.intent == .unknown, profile.ai, rewriter.isAvailable, words >= 2,
              cmd.customer != nil || engine.sense(text, uiLang: lang).amount != nil else { return }
        guard let phrase = await rewriter.rewrite(text, customers: ledger.customers().map(\.engine)) else { return }
        guard engine.interpret(phrase, uiLang: lang, hints: hints, restaurant: isRestaurant).intent != .unknown else { return }
        handsFreeLog.info("rewrote a hard sentence")
        await handle(phrase, via: .ai, heardAs: heardAs ?? text, replyIn: replyIn, hints: hints)
    }

    // MARK: - Restaurant orders on the card

    /// `aiLines`: the dishes the server read, used when the rules heard none.
    private func orderCard(_ text: String, heardAs: String?, hints: Hints, cmd: Command, lang l: Lang, aiLines: [ParsedOrder.Line]) -> PendingOrder? {
        var reading = orderReading(text, hints: hints)
        if reading.lines.isEmpty && !aiLines.isEmpty { reading.lines = aiLines }
        let open = targetOrder() != nil || pendingOrder != nil
        let orderish = cmd.intent == .order || reading.lines.contains { menuItem($0.itemId) != nil } || !reading.vague.isEmpty
            || (open && (reading.done || reading.table != nil))
        guard orderish else { return nil }
        var merged = reading
        var said = text
        var spoken = heardAs ?? text
        if let p = pendingOrder {
            merged.lines = p.reading.lines + reading.lines
            merged.vague = p.reading.vague + reading.vague
            merged.done = p.reading.done || reading.done
            merged.table = reading.table ?? p.reading.table
            said = p.text + " " + text
            spoken = (p.heardAs ?? p.text) + " " + (heardAs ?? text)
        }
        let priced = merged.lines.compactMap { line in
            menuItem(line.itemId).map { OrderLine(itemId: line.itemId, qty: line.qty, price: $0.price) }
        }
        let lines = PendingOrder.merged(priced)
        let total = engine.orderTotal(lines) ?? OrderBook.linesTotal(lines)
        return PendingOrder(text: said, heardAs: spoken == said ? nil : spoken, lang: l, reading: merged, lines: lines, total: total)
    }

    /// Puts an order on the card and reads it back: the dishes and the total.
    private func propose(_ card: PendingOrder) async {
        pendingOrder = card
        proposeCard(complete: card.complete, firm: card.firm)
        var said: [String] = []
        if !card.lines.isEmpty { said.append(card.lines.map { "\(Money.plain($0.qty)) \(dishName($0.itemId))" }.joined(separator: ", ")) }
        if card.total > 0 { said.append("\(L10n.t(.total, card.lang)) \(Money.inr(card.total))") }
        if let first = card.reading.vague.first {
            let dishes = first.suggestions.prefix(3).map { dishName($0) }
            if !dishes.isEmpty { said.append(dishes.joined(separator: ", ") + "?") }
        }
        let line = said.joined(separator: ". ")
        if !line.isEmpty { await sayOnce(line, card.lang) }
    }

    private func saveOrderCard(_ p: PendingOrder) async {
        let before = targetOrder()
        pendingOrder = nil
        let stay = p.reading.vague.isEmpty
        guard await takeOrder(p.text, reading: p.reading, heardAs: p.heardAs, lang: p.lang, stayHome: true) else { return }
        let id = p.reading.done ? closedOrder : capture
        pushUndo(UndoRecord(entryIds: [], customerId: nil, createdOrderId: before == nil ? id : nil, previousOrder: before))
        play(.ok)
        if stay, let id {
            printedOrderId = id
            printed()
        }
    }

    // MARK: - The card: it waits; save, cancel, undo

    /// A card went up. It waits for "haan" or a tap; only with "Save by itself after a pause" on does a complete and firm
    /// card count down (held while anyone is speaking).
    func proposeCard(complete: Bool, firm: Bool) {
        printTask?.cancel()
        ticket = nil
        printedOrderId = nil
        autoSave.propose(complete: complete, firm: firm, now: .now, holding: hearing || muteDepth > 0 || !homeVisible || handsFree != .on,
                         auto: profile.autoSave)
        scheduleCountdown()
    }

    func scheduleCountdown() {
        countdownTask?.cancel()
        countdownTask = nil
        guard case .counting(let deadline) = autoSave.phase else { return }
        countdownTask = Task { [weak self] in
            let wait = deadline.timeIntervalSinceNow
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            guard !Task.isCancelled, let self else { return }
            if self.autoSave.tick(now: deadline) == .save { await self.confirmCard() }
        }
    }

    func holdCountdown() {
        autoSave.hold(now: .now)
        countdownTask?.cancel()
        countdownTask = nil
    }

    /// Quiet again (nobody speaking, the app not talking, no sentence being read): the countdown goes on.
    func resumeCountdownIfQuiet() {
        guard !hearing, muteDepth == 0, homeVisible, handsFree == .on, sentencesInFlight == 0, !quiet else { return }
        autoSave.resume(now: .now)
        scheduleCountdown()
    }

    /// "Haan", a tap on the card, or (when turned on) the countdown: the card is saved. A card still missing who or how
    /// much asks again instead. Then a card put aside comes back.
    func confirmCard() async {
        countdownTask?.cancel()
        countdownTask = nil
        // v9b: the deal session's final card.
        if confirmation == nil && pendingOrder == nil && deal?.isReady == true { return await dealConfirm() }
        if let p = pendingOrder {
            guard p.complete else { return }
            autoSave.clear()
            lastAsked = nil
            await saveOrderCard(p)
            restoreWaitingCard()
            return
        }
        guard confirmation != nil else {
            autoSave.clear()
            restoreWaitingCard()
            return
        }
        if case .entry(let d) = confirmation, d.amount == nil || (d.customerId == nil && d.newName == nil) {
            return await review(d, lang)
        }
        autoSave.clear()
        await confirmPending(lang)
        guard confirmation == nil else { return }
        lastAsked = nil
        restoreWaitingCard()
    }

    /// "Nahi", or the card's x. Then a card put aside comes back.
    func cancelCard() async {
        countdownTask?.cancel()
        countdownTask = nil
        if confirmation == nil && pendingOrder == nil && deal?.isReady == true { return await dealCancel() }
        if pendingOrder != nil {
            dropCard()
            play(.no)
            show(engine.cancelledReply(lang), lang, speak: false)
            restoreWaitingCard()
            return
        }
        guard confirmation != nil else {
            autoSave.clear()
            restoreWaitingCard()
            return
        }
        await cancelPending(lang)
        restoreWaitingCard()
    }

    /// The card goes without a word.
    func dropCard() {
        countdownTask?.cancel()
        countdownTask = nil
        confirmation = nil
        pendingOrder = nil
        autoSave.clear()
        lastAsked = nil
    }

    // MARK: - Cards put aside (v8)

    /// A new deal while a card waits: the card goes aside, small, above the new one. Nothing is said or saved.
    func parkActiveCard() {
        let card: ActiveCard
        if let p = pendingOrder {
            card = .order(p)
        } else if case .entry(let d) = confirmation {
            card = .entry(d)
        } else if case .register(let d) = confirmation {
            card = .register(d)
        } else {
            return
        }
        waiting.park(card)
        countdownTask?.cancel()
        countdownTask = nil
        confirmation = nil
        pendingOrder = nil
        autoSave.clear()
        lastAsked = nil
        let n = waiting.count
        handsFreeLog.info("a card was put aside; \(n, privacy: .public) waiting")
    }

    /// No card on screen: the newest card put aside comes back (quietly; it was read back when it was made).
    func restoreWaitingCard() {
        guard confirmation == nil, pendingOrder == nil, let card = waiting.popLatest() else { return }
        putUp(card)
    }

    /// A tap on the card put aside: it comes back, and the card on screen goes aside in its place.
    func bringBack(_ id: Int) {
        guard let card = waiting.take(id) else { return }
        play(.tick)
        parkActiveCard()
        putUp(card)
    }

    private func putUp(_ card: ActiveCard) {
        switch card {
        case .entry(let d):
            confirmation = .entry(d)
            let known = d.customerId.flatMap { ledger.customer(id: $0) } != nil
            let complete = (d.amount ?? 0) > 0 && (known || d.newName != nil)
            proposeCard(complete: complete, firm: d.firm && known)
        case .register(let d):
            confirmation = .register(d)
            let named = !d.name.isEmpty || !(d.nameDev ?? "").isEmpty
            proposeCard(complete: named, firm: false)
        case .order(let p):
            pendingOrder = p
            proposeCard(complete: p.complete, firm: p.firm)
        }
    }

    // MARK: - After a save

    /// Saved: the ticket prints in the bottom half with its undo for five seconds, then the half is calm again.
    func printed() {
        autoSave.saved(now: .now)
        printTask?.cancel()
        printTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(AutoSave.undoSeconds))
            guard !Task.isCancelled, let self else { return }
            if self.autoSave.showsUndo { self.autoSave.clear() }
            self.ticket = nil
            self.printedOrderId = nil
        }
    }

    /// The printed ticket's undo.
    func undoLastSave() async {
        await undo(lang)
    }

    // MARK: - The app's own voice

    /// Speaks a reply. While listening hands-free (v8): first a 400 ms beat, and nothing is said if the owner is speaking
    /// (the reply stays on screen); while the app talks the microphone's audio is dropped but its loudness is watched,
    /// so the owner talking over the app stops it. The card's countdown waits, and listening resumes by itself.
    func speakOut(_ text: String, _ l: Lang, mode: VoiceMode? = nil) async {
        guard handsFree == .on else { return await speaker.say(text, lang: l, mode: mode) }
        try? await Task.sleep(for: .milliseconds(400))
        guard handsFree == .on else { return await speaker.say(text, lang: l, mode: mode) }
        guard !hearing else { return }
        muteDepth += 1
        speech.setMuted(true)
        holdCountdown()
        detector.reset()
        bargeIn.reset()
        bargedIn = false
        await speaker.say(text, lang: l, mode: mode)
        let cut = bargedIn
        // Cut short by the owner: their words are wanted now. Otherwise the microphone stays shut 400 ms more for the
        // room's echo of the app's voice, and whatever the recognizer made of it is thrown away (v9).
        if !cut { try? await Task.sleep(for: .seconds(EchoGuard.tail)) }
        muteDepth = max(0, muteDepth - 1)
        guard muteDepth == 0 else { return }
        if handsFree == .on {
            speech.setMuted(false)
            if !cut { speech.discardWords() }
        }
        if !cut { detector.reset() }
        bargedIn = false
        resumeCountdownIfQuiet()
    }

    /// The app's voice started or stopped (any path, set-up included): listening leaves it and its echo out (v9).
    func appVoice(_ sounding: Bool) {
        if sounding { echo.started(at: .now) } else { echo.ended(at: .now, cut: bargedIn) }
    }

    /// The owner spoke over the app: it stops at once (what it was saying stays on screen).
    private func ownerTalksOver() {
        bargedIn = true
        handsFreeLog.info("the owner spoke over the reply; it stopped")
        speaker.stop()
    }

    // MARK: - Answers

    /// A question no command answers: asked of the server with the book's numbers (the engine's askContext), and the
    /// answer shown large in the top half and spoken. Offline, or without the AI, a plain sentence says so.
    func answer(_ question: String, lang l: Lang, mentioned: [String] = []) async {
        replyTask?.cancel()
        reply = nil
        guard isOnline else { return await sayAnswer(L10n.t(.askOffline, l), l) }
        guard server.askReady else { return await sayAnswer(L10n.t(.askUnavailable, l), l) }
        syncBook()
        guard let context = engine.askContext(question: question, lang: l, shop: shopLabel, business: profile.businessKind, orders: orders) else {
            return await sayAnswer(L10n.t(.askFailed, l), l)
        }
        asking = true
        do {
            let got = try await server.ask(question: question, lang: l, context: context)
            asking = false
            await sayAnswer(got.answer.trimmingCharacters(in: .whitespacesAndNewlines), Lang(tag: got.lang) ?? l)
        } catch Server.Failure.notConfigured {
            asking = false
            await sayAnswer(L10n.t(.askUnavailable, l), l)
        } catch {
            asking = false
            handsFreeLog.info("no answer: \(error.localizedDescription, privacy: .public)")
            blog("error.ask", .warn, ["error": "\(error)", "online": network.isOnline])
            // v9i: one calm line of a few words with its icon; the details are in the log only.
            let problem: CalmProblem = network.isOnline ? .trouble : .offline
            await sayAnswer(L10n.t(problem.key, l), l, icon: problem.symbol)
        }
    }

    private func sayAnswer(_ text: String, _ l: Lang, icon: String? = nil) async {
        post(Reply(text: text, lang: l, sticky: true, icon: icon))
        if profile.speak && !quiet { await speakOut(text, l) }
    }
}
