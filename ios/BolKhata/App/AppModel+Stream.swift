import Foundation
import os

private let streamLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "stream")

// v9c: words and readings arrive while the owner speaks, from one live connection (GET /api/stream). The home screen
// streams while it listens (online, and /api/config says stream); set-up streams while it waits for an answer. Sarvam's
// VAD ends each turn: no endpointing here while the stream is up. Partial readings draw the top half; final readings
// apply in sentence order (FinalOrder). When the stream is down the v9b chain carries on: the endpoint detector,
// /api/listen and /api/read, and offline the voice notes.

/// What the live stream is open for.
enum StreamUse: Equatable, Sendable { case counter, onboarding }

/// A final whose reading has not come yet: its sentence number, words and time (read through /api/read if the stream
/// cannot read it).
struct StreamPending: Equatable, Sendable {
    var n: Int
    var text: String
    var at: Date
}

extension AppModel {
    /// The stream is up and Sarvam ends the turns.
    var streamLive: Bool { stream.phase == .live }

    func wireStream() {
        stream.onEvent = { [weak self] e in self?.streamEvent(e) }
        stream.onPhase = { [weak self] p in self?.streamPhase(p) }
        stream.makeStart = { [weak self] in self?.streamStart() }
    }

    /// Hands-free on the home screen, online, and the server offers the stream: open; otherwise closed.
    func reconcileStream() {
        guard streamFor != .onboarding else { return }
        let want = handsFree == .on && isOnline && server.streamReady && profile.onboarded && !quiet
        if want {
            if streamFor == nil { openStream(.counter) }
        } else if streamFor == .counter {
            closeStream()
        }
    }

    /// Opens the stream for `use`, with the microphone tap that feeds it.
    func openStream(_ use: StreamUse) {
        streamFor = use
        let (frames, cont) = AsyncStream<Data>.makeStream(bufferingPolicy: .bufferingNewest(20))
        streamFrames?.finish()
        streamFrames = cont
        streamAudioTask?.cancel()
        streamAudioTask = Task { [weak self] in
            for await frame in frames {
                guard let self else { return }
                self.streamAudio(frame)
            }
        }
        speech.setStreamTap(StreamTap { frame in cont.yield(frame) })
        stream.open()
    }

    /// Closes the stream (pause, the background, set-up done, the punch flow); the fallback path takes over.
    func closeStream() {
        guard streamFor != nil else { return }
        streamFor = nil
        speech.setStreamTap(nil)
        streamFrames?.finish()
        streamFrames = nil
        streamAudioTask?.cancel()
        streamAudioTask = nil
        stream.close()
    }

    /// One 100 ms frame from the microphone. Not while the app speaks, nor for 400 ms after (its echo).
    private func streamAudio(_ frame: Data) {
        guard muteDepth == 0, !echo.deaf(at: .now) else { return }
        #if DEBUG
        if TestHooks.injecting { return } // a test file is being played in instead
        #endif
        stream.send(audio: frame)
    }

    /// The `start` for each connection: customer names, the deal context and the end hint (set-up: none).
    private func streamStart() -> String? {
        streamTurns.reset()
        streamOrdinals = [:]
        guard let use = streamFor else { return nil }
        guard use == .counter, let s = openDeal() else {
            streamContextSent = nil
            streamEndHint = nil
            return StreamMessage.start(keyterms: [], context: [:], endHint: nil)
        }
        let ctx = readContext(s)
        streamContextSent = StreamMessage.context(ctx)
        streamEndHint = deal?.endHint
        return StreamMessage.start(keyterms: customerNames(), context: ctx, endHint: deal?.endHint)
    }

    /// After every snapshot: the new context, and the end hint when it changed.
    func streamSnapshotChanged(_ snap: DealSnapshot) {
        guard streamFor == .counter, stream.accepting else { return }
        if let s = dealSession, let msg = StreamMessage.context(readContext(s)), msg != streamContextSent {
            streamContextSent = msg
            stream.send(text: msg)
        }
        if let hint = snap.endHint, hint != streamEndHint, let msg = StreamMessage.endHint(hint) {
            streamEndHint = hint
            stream.send(text: msg)
        }
    }

    // MARK: - Events

    private func streamPhase(_ p: StreamClient.Phase) {
        if p == .live {
            // A turn the endpoint detector had begun is the stream's now: its final ends it.
            if hearing && handsFree == .on {
                streamHearing = true
                watchTurn()
            }
            return
        }
        guard p != .connecting else { return }
        // A released hold whose last final will not come now: read what it has.
        if holdWords.ending { finishHold() }
        // The stream is gone: a turn it was hearing ends here, the endpoint detector starts afresh, and finals it had
        // not read are read through /api/read.
        detector.reset()
        if streamHearing {
            streamHearing = false
            hearing = false
            sentenceStart = nil
            finishSentenceView()
        }
        let pending = streamPending.values.sorted { $0.n < $1.n }
        streamPending = [:]
        for item in pending { readThroughServer(item) }
    }

    private func streamEvent(_ e: StreamEvent) {
        let now = Date.now
        let appSpeaking = muteDepth > 0 || echo.deaf(at: now)
        switch e {
        case .ready:
            streamLog.info("stream ready")
        case .speech(let start):
            guard start else { return }
            if holdWords.collecting { holdWords.turnOpen = true }
            if streamTurns.heard(at: now, appSpeaking: appSpeaking), !appSpeaking { turnBegan() }
        case .partial(let seq, let text, _):
            if holdWords.collecting { holdWords.turnOpen = true }
            if streamHearing { watchTurn() }
            if streamTurns.heard(seq: seq, at: now, appSpeaking: appSpeaking), !appSpeaking { turnBegan() }
            if streamFor == .onboarding, !appSpeaking { onboardingStreamWords() }
            guard streamFor == .counter, streamTurns.accepts(seq: seq, final: false) else { return }
            // Preview only: the rail's suggestions; the top half draws the reading's slots, never these words.
            live.interim(text)
        case .finalWords(let seq, let text, let lang, let conf):
            streamFinal(seq: seq, text: text, lang: lang, conf: conf, at: now)
        case .reading(let seq, let isFinal, let reading):
            guard streamFor == .counter, streamTurns.accepts(seq: seq, final: isFinal) else { return }
            if !isFinal {
                applyInterim(reading, text: streamTurns.text(seq) ?? "", at: streamTurns.began(seq) ?? now)
                return
            }
            streamTurns.applied(seq)
            // A final inside a hold is a piece of the held sentence: drawn while held, applied only as the whole (v9e).
            if holdWords.has(seq: seq) {
                if holding { applyInterim(reading, text: streamTurns.text(seq) ?? "", at: streamTurns.began(seq) ?? now) }
                return
            }
            guard let p = streamPending.removeValue(forKey: seq) else { return }
            dealFinal(p.n, .reading(reading, text: p.text, words: SpokenText.words(p.text).count, at: p.at))
        case .held(let seq, let text, _, _, let reading):
            guard streamFor == .counter else { return }
            heldReading(reading, text: text, seq: seq)
        case .error(let code, let fatal, let seq):
            streamLog.info("stream error \(code, privacy: .public) fatal \(fatal, privacy: .public)")
            // A final the server could not read: /api/read reads it instead.
            if let seq, let p = streamPending.removeValue(forKey: seq) { readThroughServer(p) }
        }
    }

    /// A turn the owner started: the same as the endpoint detector's start (the top half is this turn's).
    private func turnBegan() {
        guard streamFor == .counter, handsFree == .on, !hearing else { return }
        streamHearing = true
        sentenceBegan()
        watchTurn()
    }

    /// v9e: a turn the stream holds with nothing from it for 4 s is let go, so the top half never shimmers for ever.
    func watchTurn() {
        turnWatch?.cancel()
        turnWatch = nil
        guard streamHearing else { return }
        turnWatch = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled, let self, self.streamHearing else { return }
            streamLog.info("a turn had nothing for 4 s; let go")
            self.streamHearing = false
            self.hearing = false
            self.sentenceStart = nil
            self.finishSentenceView()
            self.resumeCountdownIfQuiet()
        }
    }

    private func streamFinal(seq: Int, text: String, lang: String?, conf: Double?, at now: Date) {
        turnWatch?.cancel()
        turnWatch = nil
        let began = streamTurns.began(seq) ?? now
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        // The app's own voice (or its echo) in the turn: nobody said it (v9).
        let counts = streamTurns.finished(seq: seq, text: words, at: now, appVoice: echo.overlaps(start: began, end: now))
        if streamFor == .onboarding {
            guard counts else { return }
            Task { await self.takeOnboardingAnswer(words, lang: Lang(tag: lang), prob: conf) }
            return
        }
        guard streamFor == .counter else { return }
        if holdWords.collecting {
            // Held (or just released): one sentence with the hold's other finals, never a deal on its own (v9e).
            streamHearing = false
            if hearing {
                hearing = false
                sentenceStart = nil
            }
            speech.discardWords()
            finishSentenceView()
            _ = holdTook(seq: seq, text: counts ? words : "")
            return
        }
        let n = finals.take()
        streamOrdinals[seq] = n
        // While the stream is up it owns the turns: whoever began this one, its final ends it.
        streamHearing = false
        if hearing {
            hearing = false
            sentenceStart = nil
        }
        // The phone's recognizer and recording start clean for the next turn (they are the fallback's).
        speech.discardWords()
        // A bare "haan" / "nahi" to the card on screen goes straight to it, even in a turn the app's question began (v9e).
        let cardWaiting = confirmation != nil || pendingOrder != nil || deal?.isReady == true
        let lastLine = promptSpoken.flatMap { $0.split(separator: "|", maxSplits: 1).last.map(String.init) }
        if cardWaiting, let said = BareReply.answer(words, echo: echo, lastLine: lastLine, at: now) {
            streamTurns.drop(seq)
            finishSentenceView()
            dealFinal(n, .reply(save: said == .save))
            resumeCountdownIfQuiet()
            return
        }
        guard counts else {
            if !words.isEmpty { streamLog.info("a turn overlapped the app's voice; dropped") }
            finishSentenceView()
            dealFinal(n, nil)
            resumeCountdownIfQuiet()
            return
        }
        // The same phantom guard as the endpoint path (v9): one stray word with no card, a phone number as an amount.
        let digits = words.filter(\.isASCIIDigit)
        // v9n: a shop detail just asked about takes a one-word name or a phone number.
        let setupOpen = setupAwaitsAnswer
        let card = confirmation != nil || pendingOrder != nil || deal?.isReady == true || deal?.prompt != nil
            || !streamPending.isEmpty || sentencesInFlight > 0 || setupOpen
        guard profile.onboarded, PhantomFilter.keep(words: SpokenText.words(words).count, cardPending: card,
                                                    undoShown: ticket != nil || autoSave.showsUndo,
                                                    amount: digits.isEmpty || setupOpen ? nil : Double(digits)) else {
            streamLog.info("a turn was let go: too short, noise, or no deal")
            streamTurns.drop(seq)
            finishSentenceView()
            dealFinal(n, nil)
            resumeCountdownIfQuiet()
            return
        }
        play(.tick)
        // The language settles on the final words (Sarvam's language and its confidence are evidence).
        live.finish(text: words, wordLang: wordLang(words), aiLang: Lang(tag: lang), aiProb: conf)
        finishSentenceView()
        streamPending[seq] = StreamPending(n: n, text: words, at: began)
        resumeCountdownIfQuiet()
    }

    /// A final the stream did not read: /api/read reads it (offline: a voice note), applied in its turn.
    private func readThroughServer(_ p: StreamPending) {
        sentencesInFlight += 1
        Task { [weak self] in
            guard let self else { return }
            let step = await self.dealRead(p.text, at: p.at)
            self.dealFinal(p.n, step)
            self.sentencesInFlight = max(0, self.sentencesInFlight - 1)
        }
    }
}
