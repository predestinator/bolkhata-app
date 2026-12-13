import Foundation
import os

private let handsFreeLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "handsfree")

// The home screen listens all the time (docs/CONTRACTS-v7.md). The microphone stays open; the endpoint detector reads
// its energy and says when a sentence starts and ends; only then is the sentence read, once. Interim words are a
// preview for the top half, never acted on. The app's own voice mutes the microphone and holds the card's countdown.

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

    private var wantsHandsFree: Bool { homeVisible && !userPaused && !quiet && profile.onboarded && listening == .idle }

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
        guard wantsHandsFree else { return }
        owner = .counter
        refreshServer()
        syncBook()
        detector = EndpointDetector()
        hearing = false
        do {
            try await speech.startContinuous(lang: lang, contextual: customerNames(), record: aiListening) { [weak self] text in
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
        startPolling()
        resumeCountdownIfQuiet()
    }

    /// Closes the microphone; the card on screen stays, its countdown held.
    func stopHandsFree() async {
        pollTask?.cancel()
        pollTask = nil
        handsFree = userPaused ? .paused : .off
        if hearing {
            hearing = false
            live.end()
            if confirmation == nil && pendingOrder == nil { sense = nil; liveOrder = nil }
        }
        stopEarlyWork()
        holdCountdown()
        muteDepth = 0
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
        for frame in speech.drainEnergy() {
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
        if hearing, let activity = speech.activity {
            probeLanguageIfDue(activity)
            partialIfDue(activity)
        }
    }

    /// Interim words: a preview in the top half and on the building card, never acted on.
    private func heardHandsFree(_ text: String) {
        guard handsFree == .on else { return }
        if EndWords.endsSentence(text) { detector.endWordHeard = true }
        guard hearing else { return }
        liveText = text
        // Once progressive AI listening has words for this sentence, they drive the reading instead.
        if aiWords == nil {
            live.interim(text)
            readLive(text)
        }
    }

    private func sentenceBegan() {
        hearing = true
        replyTask?.cancel()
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
        if confirmation == nil && pendingOrder == nil {
            sense = nil
            liveOrder = nil
        }
        syncBook()
        live.begin()
    }

    /// A cough or a click: nothing was said.
    private func sentenceDropped() {
        hearing = false
        stopEarlyWork()
        live.end()
        if confirmation == nil && pendingOrder == nil {
            sense = nil
            liveOrder = nil
        }
        resumeCountdownIfQuiet()
    }

    /// The endpoint: the sentence is read once. Sentences are read one after another; one that ends while the last is
    /// still being read waits its turn.
    private func sentenceEnded() {
        hearing = false
        let end = SentenceEnd(partialWords: aiWords, hints: live.hints)
        aiWords = nil
        stopEarlyWork()
        play(.tick)
        if sentenceTask != nil {
            queuedEnd = end
            return
        }
        sentenceTask = Task { [weak self] in
            guard let self else { return }
            var next: SentenceEnd? = end
            while let e = next {
                await self.readSentence(e)
                next = self.queuedEnd
                self.queuedEnd = nil
            }
            self.sentenceTask = nil
            self.resumeCountdownIfQuiet()
        }
    }

    /// The building card was tapped: the sentence ends now.
    func endpointNow() {
        guard handsFree == .on, hearing else { return }
        detector.reset()
        sentenceEnded()
    }

    private func readSentence(_ e: SentenceEnd) async {
        working = true
        defer { working = false }
        let utterance = await speech.cut(record: aiListening)
        var text = utterance.text
        var heardAs: String?
        var replyIn: Lang?
        var settled = false
        if let audio = utterance.audio, let heard = await aiListen(audio, keyterms: customerNames()) {
            // The language first (script, words, the AI listener, the probe), so the card and the reply are in it.
            let native = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
            let words = native.isEmpty ? text : native
            live.finish(text: words, wordLang: wordLang(words), aiLang: Lang(tag: heard.lang) ?? Lang(tag: heard.aiLang), aiProb: heard.prob)
            settled = true
            let picked = transcript(from: heard, onDevice: text)
            text = picked.text
            heardAs = picked.heardAs
            replyIn = picked.replyIn
        }
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, let partial = e.partialWords { text = partial }
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else {
            finishSentenceView()
            return
        }
        if !settled { live.finish(text: clean, wordLang: wordLang(clean), aiLang: nil, aiProb: nil) }
        finishSentenceView()
        liveText = heardAs ?? clean
        await handsFreeHandle(clean, heardAs: heardAs, replyIn: replyIn, hints: e.hints)
    }

    /// The rail empties, unless the next sentence is already coming in (then its rail stays).
    private func finishSentenceView() {
        guard !hearing else { return }
        live.end()
        if confirmation == nil && pendingOrder == nil {
            sense = nil
            liveOrder = nil
        }
    }

    // MARK: - What a sentence does

    /// `again`: read a second time after the card on screen was settled (never more).
    private func handsFreeHandle(_ text: String, heardAs: String?, replyIn: Lang?, hints: Hints, again: Bool = false) async {
        syncBook()
        let heard = heardAs ?? text
        let restaurant = isRestaurant
        let cmd = engine.interpret(text, uiLang: lang, hints: hints, restaurant: restaurant)
        let l = replyIn ?? cmd.lang
        let mentioned = cmd.customer.map { [$0.id] } ?? []
        // A card that asked who or how much takes a bare answer ("250", "Ramesh"), a yes or a no, or a new sentence.
        if case .entry(let d) = confirmation, d.amount == nil || (d.customerId == nil && d.newName == nil) {
            switch SentenceRouting.route(cmd.intent, text: heard, cardPending: true) {
            case .ask:
                return await answer(cmd.text ?? heard, lang: l, mentioned: mentioned)
            case .cancel:
                return await cancelCard()
            case .ignore:
                // Only words that fill the gap (an amount, a known customer, a number) count; talk nearby does not.
                let bare = text.trimmingCharacters(in: .whitespacesAndNewlines)
                let p = engine.parse(bare)
                let fills = p?.amount != nil || p?.customer?.isNew == false || (!bare.isEmpty && bare.allSatisfy(\.isASCIIDigit))
                guard fills else { return }
                return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints)
            default:
                return await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints)
            }
        }
        // A restaurant: dishes, a vague ask, a table or "bas" go on the order card.
        if restaurant && confirmation == nil, let card = orderCard(text, heardAs: heardAs, hints: hints, cmd: cmd, lang: l) {
            if let p = pendingOrder, card.reading.done, card.lines == p.lines, card.reading.vague.count == p.reading.vague.count {
                // "Bas" to the order on the card: that's all, it is taken now.
                pendingOrder = card
                return await confirmCard()
            }
            return await propose(card)
        }
        let pending = confirmation != nil || pendingOrder != nil
        switch SentenceRouting.route(cmd.intent, text: heard, cardPending: pending) {
        case .confirm:
            await confirmCard()
        case .cancel:
            await cancelCard()
        case .undo:
            if pending { await cancelCard() } else { await undo(l) }
        case .rules:
            await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints)
        case .ask:
            await answer(cmd.text ?? heard, lang: l, mentioned: mentioned)
        case .ignore:
            if !pending { await tryRewrite(text, heardAs: heardAs, replyIn: replyIn ?? l, hints: hints, cmd: cmd) }
        case .command:
            // The owner moved on: a firm card is kept (it was about to save itself), an unsure one is dropped; then the
            // new sentence is read with the card out of the way.
            if pending && !again {
                if autoSave.isFirm { await confirmCard() } else { dropCard() }
                return await handsFreeHandle(text, heardAs: heardAs, replyIn: replyIn, hints: hints, again: true)
            }
            await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints)
        }
    }

    /// A sentence nothing understood. Talk in a busy shop is let go quietly; one with a customer or an amount in it may be
    /// a hard entry, so Apple Intelligence rewrites it into command form once.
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

    private func orderCard(_ text: String, heardAs: String?, hints: Hints, cmd: Command, lang l: Lang) -> PendingOrder? {
        let reading = orderReading(text, hints: hints)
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
        if !line.isEmpty { await say(line, card.lang) }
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

    // MARK: - The card: countdown, save, cancel, undo

    /// A card went up. Complete and firm: the countdown starts, held while anyone is speaking.
    func proposeCard(complete: Bool, firm: Bool) {
        printTask?.cancel()
        ticket = nil
        printedOrderId = nil
        autoSave.propose(complete: complete, firm: firm, now: .now, holding: hearing || muteDepth > 0 || !homeVisible || handsFree != .on)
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
        guard !hearing, muteDepth == 0, homeVisible, handsFree == .on, sentenceTask == nil, !quiet else { return }
        autoSave.resume(now: .now)
        scheduleCountdown()
    }

    /// "Haan", a tap on the card, the countdown, or the owner moving on: the card is saved. A card still missing who or
    /// how much asks again instead.
    func confirmCard() async {
        countdownTask?.cancel()
        countdownTask = nil
        if let p = pendingOrder {
            guard p.complete else { return }
            autoSave.clear()
            await saveOrderCard(p)
            return
        }
        guard confirmation != nil else {
            autoSave.clear()
            return
        }
        if case .entry(let d) = confirmation, d.amount == nil || (d.customerId == nil && d.newName == nil) {
            return await review(d, lang)
        }
        autoSave.clear()
        await confirmPending(lang)
    }

    /// "Nahi", or the card's x.
    func cancelCard() async {
        countdownTask?.cancel()
        countdownTask = nil
        if pendingOrder != nil {
            dropCard()
            play(.no)
            show(engine.cancelledReply(lang), lang, speak: false)
            return
        }
        guard confirmation != nil else {
            autoSave.clear()
            return
        }
        await cancelPending(lang)
    }

    /// The card goes without a word.
    func dropCard() {
        countdownTask?.cancel()
        countdownTask = nil
        confirmation = nil
        pendingOrder = nil
        autoSave.clear()
    }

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

    /// Speaks a reply. While listening hands-free the microphone's audio is dropped meanwhile (and a quarter second
    /// after), the card's countdown waits, and listening resumes by itself.
    func speakOut(_ text: String, _ l: Lang, mode: VoiceMode? = nil) async {
        let muting = handsFree == .on
        if muting {
            muteDepth += 1
            speech.setMuted(true)
            holdCountdown()
            detector.reset()
            if hearing { sentenceDropped() }
        }
        await speaker.say(text, lang: l, mode: mode)
        guard muting else { return }
        try? await Task.sleep(for: .milliseconds(250))
        muteDepth = max(0, muteDepth - 1)
        guard muteDepth == 0 else { return }
        if handsFree == .on { speech.setMuted(false) }
        detector.reset()
        resumeCountdownIfQuiet()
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
            await sayAnswer(L10n.t(network.isOnline ? .askFailed : .askOffline, l), l)
        }
    }

    private func sayAnswer(_ text: String, _ l: Lang) async {
        post(Reply(text: text, lang: l, sticky: true))
        if profile.speak && !quiet { await speakOut(text, l) }
    }
}
