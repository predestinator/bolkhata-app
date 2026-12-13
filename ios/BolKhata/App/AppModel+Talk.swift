import Foundation
import os

private let talkLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "talk")

// v9e: press and hold to pick. The microphone is always on and what is said nearby forms context at once (the top half
// draws it). Pressing and holding the talk button marks those words as the owner's: the stream is told (`hold` start
// and end), and everything said between press and release is ONE sentence, read once and applied as held (src/session.js
// meta.held: its slots lock and outrank context). A press shorter than 250 ms is a tap: it saves a ready card.
// "Card from" decides what may put a card in the bottom half: held speech only (a shop: these are transactions), or any
// speech (a restaurant: held speech still outranks).

/// What may put a card in the bottom half. Stored in the book's settings (ShopProfile.cardFrom).
enum CardFrom: String, CaseIterable, Identifiable, Sendable {
    case held, any
    var id: String { rawValue }

    /// A shop's deals are transactions: held speech only. A restaurant listens to the room: any speech.
    static func defaultFor(_ business: Business) -> CardFrom { business == .restaurant ? .any : .held }
}

/// A press of the talk button: a tap or a hold.
enum TalkPress {
    /// Shorter than this is a tap.
    static let tapLimit: TimeInterval = 0.25

    static func isTap(_ duration: TimeInterval) -> Bool { duration < tapLimit }
}

/// What becomes of a final reading nobody held.
enum TalkPolicy {
    enum Use: Equatable, Sendable {
        /// Applied to the deal (it may build or change the card).
        case final
        /// Drawn in the top half only, as context.
        case preview
    }

    /// A card younger than this is never saved by words nobody held (the end of the sentence that made it).
    static let minCardAge: TimeInterval = 1.0

    /// A reading that was not held. `intent` is the reading's; `cardAge` is how long the ready card has been on screen.
    static func ambient(cardFrom: CardFrom, intent: String?, cardAge: TimeInterval?) -> Use {
        // A question is always answered, held or not (on the phone the owner asked "kisse kitne paise lene baaki hain?"
        // without holding and got nothing): only entries need the hold in a shop.
        if let intent, ["question", "balance", "dues", "period"].contains(intent) { return .final }
        if intent == "confirm" || intent == "cancel" {
            // A bare "haan" / "nahi" to the card on screen: in a shop, only to a card that has been there a second; in a
            // restaurant the room's yes and no never save or drop a card (only a held one, or a tap).
            guard cardFrom == .held, let cardAge else { return .preview }
            return cardAge >= minCardAge ? .final : .preview
        }
        // Sahil: "always on voice context with press and hold to send primary voice to override or direct the contextual
        // voice". Unheld words build the deal for real (they add up across sentences); a hold outranks them (held slots
        // lock), and saving still takes a "haan" or a tap.
        return .final
    }

    /// The `intent` of a reading's JSON, if it has one.
    static func intent(of reading: Data) -> String? {
        ((try? JSONSerialization.jsonObject(with: reading)) as? [String: Any])?["intent"] as? String
    }
}

/// The words of one hold: the stream's finals between press and release (and the one the release flushes), in order.
struct HoldWords: Equatable, Sendable {
    private(set) var startedAt: Date?
    private(set) var endedAt: Date?
    /// Server seq -> words.
    private(set) var parts: [Int: String] = [:]
    /// The stream heard speech that has not had its final yet.
    var turnOpen = false
    /// The release asked the server for the held reading and it has not come yet.
    var awaitingServer = false

    /// Held now, or released and still collecting.
    var collecting: Bool { startedAt != nil }
    var held: Bool { startedAt != nil && endedAt == nil }
    var ending: Bool { startedAt != nil && endedAt != nil }

    mutating func begin(at t: Date) {
        self = HoldWords()
        startedAt = t
    }

    mutating func end(at t: Date) {
        guard startedAt != nil else { return }
        endedAt = t
    }

    mutating func add(seq: Int, text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        turnOpen = false
        guard !t.isEmpty else { return }
        parts[seq] = t
    }

    func has(seq: Int) -> Bool { parts[seq] != nil }

    /// Every final of the hold joined in seq order: one sentence.
    var text: String { parts.keys.sorted().compactMap { parts[$0] }.joined(separator: " ") }

    mutating func reset() { self = HoldWords() }
}

extension StreamMessage {
    /// The owner pressed (start) or released (end) the talk button.
    static func hold(_ start: Bool) -> String { start ? #"{"state":"start","type":"hold"}"# : #"{"state":"end","type":"hold"}"# }
}

extension AppModel {
    /// The book's "Card from" (default from the business).
    var cardFrom: CardFrom { profile.cardSource }

    /// The talk button was tapped (shorter than TalkPress.tapLimit): a ready card is saved. Returns false when there was
    /// nothing to save (the button then shows "Hold to speak").
    @discardableResult
    func talkTapped() -> Bool {
        if confirmation != nil || pendingOrder != nil {
            afterwards { [weak self] in await self?.confirmCard() }
            return true
        }
        guard deal?.isReady == true else { return false }
        Task { await dealConfirm() }
        return true
    }

    /// The press became a hold.
    func holdBegan() {
        guard !holding else { return }
        talkHoldTask?.cancel()
        talkHoldTask = nil
        holding = true
        holdWords.begin(at: .now)
        // Paused by a tap on the top half: a hold listens again.
        if userPaused {
            userPaused = false
            reconcileHandsFree()
        }
        if streamFor == .counter, stream.accepting { stream.send(text: StreamMessage.hold(true)) }
        talkLog.info("hold began")
    }

    /// The hold was released: the end of the sentence.
    func holdEnded() {
        guard holding else { return }
        holding = false
        holdWords.end(at: .now)
        guard streamFor == .counter, stream.accepting else {
            // The stream went away mid-hold: what it heard is read now.
            if !holdWords.text.isEmpty {
                finishHold()
                return
            }
            // No stream: the endpoint path carries the words; a sentence that began in the hold applies as held.
            holdWindow = (holdWords.startedAt ?? .now).addingTimeInterval(-0.5)...Date.now.addingTimeInterval(1.5)
            holdWords.reset()
            return
        }
        if server.holdReady {
            // The server re-hears the whole held segment and replies `held` with its reading.
            stream.send(text: StreamMessage.hold(false))
            holdWords.awaitingServer = true
            waitForHold(seconds: 4)
        } else {
            // Sarvam finalizes now (no pause guessing); the last final comes within 1.2 s.
            stream.send(text: StreamMessage.flush)
            if holdWords.turnOpen { waitForHold(seconds: 1.2) } else { finishHold() }
        }
        talkLog.info("hold ended")
    }

    /// VoiceOver's magic tap: start talking, or stop.
    func toggleTalk() { if holding { holdEnded() } else { holdBegan() } }

    private func waitForHold(seconds: Double) {
        talkHoldTask?.cancel()
        talkHoldTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self, self.holdWords.ending else { return }
            self.finishHold()
        }
    }

    /// A final of the stream while the owner holds (or just let go): part of the held sentence, never a deal on its own.
    /// Returns true when the hold took it.
    func holdTook(seq: Int, text: String) -> Bool {
        guard holdWords.collecting else { return false }
        holdWords.add(seq: seq, text: text)
        if holdWords.ending, !holdWords.awaitingServer { finishHold() }
        return true
    }

    /// The server's reading of the whole held segment (`held`), applied as final and held.
    func heldReading(_ reading: Data, text: String, seq: Int) {
        let at = holdWords.startedAt ?? .now
        talkHoldTask?.cancel()
        talkHoldTask = nil
        holdWords.reset()
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        dealFinal(finals.take(), .reading(reading, text: t, words: SpokenText.words(t).count, at: at, held: true))
    }

    /// The hold's finals joined into one sentence and read once through /api/read (final), then applied as held.
    func finishHold() {
        talkHoldTask?.cancel()
        talkHoldTask = nil
        let text = holdWords.text
        let at = holdWords.startedAt ?? .now
        holdWords.reset()
        guard !text.isEmpty else { return }
        let n = finals.take()
        sentencesInFlight += 1
        Task { [weak self] in
            guard let self else { return }
            let step = await self.dealRead(text, at: at)
            self.dealFinal(n, step?.asHeld)
            self.sentencesInFlight = max(0, self.sentencesInFlight - 1)
        }
    }

    /// Whether a sentence that began at `at` was said in a hold the stream could not mark (the endpoint path).
    func heldByWindow(_ at: Date) -> Bool {
        if holding, let start = holdWords.startedAt, at >= start.addingTimeInterval(-0.5) { return true }
        guard let w = holdWindow else { return false }
        return w.contains(at)
    }

    /// How long the ready card has been on screen, or nil when none is ready.
    var cardAge: TimeInterval? { cardReadyAt.map { Date.now.timeIntervalSince($0) } }
}

extension DealStep {
    /// The same step, marked held.
    var asHeld: DealStep {
        switch self {
        case .reading(let data, let text, let words, let at, _): .reading(data, text: text, words: words, at: at, held: true)
        case .reply: self
        }
    }
}
