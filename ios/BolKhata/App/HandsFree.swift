import Foundation

// Hands-free on the home screen (docs/CONTRACTS-v7.md): the state machines and rules that decide what a sentence does
// once it has ended. Pure value types; AppModel+HandsFree.swift drives them.

/// Whether the home screen is listening.
enum HandsFree: Equatable, Sendable {
    /// Not on the home screen, or not started yet.
    case off
    case on
    /// The owner tapped the top half to pause.
    case paused
    /// The microphone was refused.
    case denied
    /// Nothing can listen (no recognizer for the language and no network for AI listening).
    case unavailable
}

/// The action card's countdown and the undo that follows a save (src/stage.js countdown). Time is passed in, so the
/// states are tested without waiting. v8: by default a card waits for "haan" or a tap and never saves by itself; only
/// with Settings' "Save by itself after a pause" on does a complete and firm card count down (six seconds).
struct AutoSave: Equatable, Sendable {
    /// A complete and firm card saves by itself after this long, when the owner turned that on.
    static let seconds: TimeInterval = 6
    /// The visible undo after a save lasts this long.
    static let undoSeconds: TimeInterval = 5
    /// After a hold (the owner or the app spoke), at least this much is left to say "no".
    static let minAfterHold: TimeInterval = 1.5

    enum Phase: Equatable, Sendable {
        case idle
        /// Saves by itself at the deadline.
        case counting(deadline: Date)
        /// The countdown waits while someone speaks, with this much left.
        case held(remaining: TimeInterval)
        /// On the card, waiting for "yes" or a tap; `complete` false: who or how much is missing.
        case waiting(complete: Bool)
        /// Saved; the undo shows until then.
        case undoable(until: Date)
    }

    enum Action: Equatable, Sendable { case none, save, cancel }

    private(set) var phase: Phase = .idle

    var isCounting: Bool { if case .counting = phase { true } else { false } }
    /// Complete and firm: counting down, or held.
    var isFirm: Bool {
        switch phase {
        case .counting, .held: true
        default: false
        }
    }
    /// A tap or "yes" would save now.
    var canSave: Bool {
        switch phase {
        case .counting, .held: true
        case .waiting(let complete): complete
        default: false
        }
    }
    /// A card is on screen, waiting.
    var cardPending: Bool {
        switch phase {
        case .counting, .held, .waiting: true
        default: false
        }
    }
    var showsUndo: Bool { if case .undoable = phase { true } else { false } }

    /// A card was put up. Complete and firm, with `auto` (the Settings toggle) on: the countdown starts (held while
    /// `holding`). Otherwise it waits for an answer, a "haan" or a tap.
    mutating func propose(complete: Bool, firm: Bool, now: Date, holding: Bool = false, auto: Bool = false) {
        guard complete else { phase = .waiting(complete: false); return }
        guard firm, auto else { phase = .waiting(complete: true); return }
        phase = holding ? .held(remaining: Self.seconds) : .counting(deadline: now.addingTimeInterval(Self.seconds))
    }

    /// Someone started speaking: the countdown stops where it is.
    mutating func hold(now: Date) {
        if case .counting(let deadline) = phase { phase = .held(remaining: max(0, deadline.timeIntervalSince(now))) }
    }

    /// A held countdown with this much left (also how the screenshots freeze the ring part way round).
    mutating func hold(remaining: TimeInterval) {
        phase = .held(remaining: min(Self.seconds, max(0, remaining)))
    }

    /// Quiet again: the countdown goes on, with at least `minAfterHold` left.
    mutating func resume(now: Date) {
        if case .held(let remaining) = phase {
            phase = .counting(deadline: now.addingTimeInterval(max(remaining, Self.minAfterHold)))
        }
    }

    /// Time passes: `.save` once at the deadline; the undo goes when its time is up.
    mutating func tick(now: Date) -> Action {
        switch phase {
        case .counting(let deadline) where now >= deadline:
            phase = .idle
            return .save
        case .undoable(let until) where now >= until:
            phase = .idle
            return .none
        default:
            return .none
        }
    }

    /// "Haan", or a tap on the card.
    mutating func confirm() -> Action {
        guard canSave else { return .none }
        phase = .idle
        return .save
    }

    /// "Nahi", or the card's x.
    mutating func cancel() -> Action {
        guard cardPending else { return .none }
        phase = .idle
        return .cancel
    }

    mutating func saved(now: Date) { phase = .undoable(until: now.addingTimeInterval(Self.undoSeconds)) }

    /// The visible undo was used in time.
    mutating func undo(now: Date) -> Bool {
        guard case .undoable(let until) = phase, now < until else { return false }
        phase = .idle
        return true
    }

    mutating func clear() { phase = .idle }

    /// How far round the ring is, 0...1.
    func progress(now: Date) -> Double {
        switch phase {
        case .counting(let deadline): min(1, max(0, 1 - deadline.timeIntervalSince(now) / Self.seconds))
        case .held(let remaining): min(1, max(0, 1 - remaining / Self.seconds))
        default: 0
        }
    }
}

/// What a finished sentence does on the home screen.
enum SentenceRoute: Equatable, Sendable {
    /// "Haan / yes / theek hai" to the card on screen.
    case confirm
    /// "Nahi / no / cancel" to the card on screen.
    case cancel
    /// "Undo / galat / wapas".
    case undo
    /// A question the rules answer from the book: a balance, a period's totals, the dues.
    case rules
    /// Any other question: asked of the server (POST /api/ask).
    case ask
    /// An entry, an order, a command: the usual pipeline.
    case command
    /// Nothing to act on (background talk, or a yes with no card).
    case ignore
}

enum SentenceRouting {
    static func route(_ intent: Intent, text: String, cardPending: Bool) -> SentenceRoute {
        switch intent {
        case .confirm: cardPending ? .confirm : .ignore
        case .cancel: cardPending ? .cancel : .ignore
        case .undo: .undo
        case .balance, .period, .dues: .rules
        case .question: .ask
        // Until the engine returns `question` itself, an unknown sentence that asks something is a question.
        case .unknown: isQuestion(text) ? .ask : .ignore
        default: .command
        }
    }

    /// Question words in the eleven languages (wh-words, "kya", "kitna"...), or a question mark.
    static let questionWords: Set<String> = [
        // Hindi, Hinglish
        "kya", "kyaa", "kitna", "kitne", "kitni", "kaun", "kaunsa", "kaunse", "kab", "kaise", "kyun", "kyon", "kahan", "kidhar",
        "क्या", "कितना", "कितने", "कितनी", "कौन", "कौनसा", "कब", "कैसे", "क्यों", "कहाँ", "कहां",
        // English
        "what", "how", "who", "whom", "whose", "when", "why", "where", "which",
        // Marathi
        "काय", "किती", "कोण", "कधी", "कसे", "कसा", "कशी", "कुठे", "kay", "kiti", "kon", "kadhi", "kuthe",
        // Bengali
        "কী", "কি", "কত", "কে", "কবে", "কেন", "কীভাবে", "কোথায়", "কোন",
        // Telugu
        "ఏమి", "ఏం", "ఎంత", "ఎవరు", "ఎప్పుడు", "ఎందుకు", "ఎలా", "ఎక్కడ", "ఏది",
        // Tamil
        "என்ன", "எவ்வளவு", "யார்", "எப்போது", "ஏன்", "எப்படி", "எங்கே", "எது",
        // Gujarati
        "શું", "કેટલું", "કેટલા", "કેટલી", "કોણ", "ક્યારે", "કેમ", "કેવી", "ક્યાં",
        // Kannada
        "ಏನು", "ಎಷ್ಟು", "ಯಾರು", "ಯಾವಾಗ", "ಏಕೆ", "ಯಾಕೆ", "ಹೇಗೆ", "ಎಲ್ಲಿ",
        // Odia
        "କଣ", "କ'ଣ", "କେତେ", "କିଏ", "କେବେ", "କାହିଁକି", "କିପରି", "କେଉଁଠି",
        // Malayalam
        "എന്ത്", "എത്ര", "ആര്", "എപ്പോൾ", "എന്തുകൊണ്ട്", "എങ്ങനെ", "എവിടെ",
        // Punjabi
        "ਕੀ", "ਕਿੰਨਾ", "ਕਿੰਨੇ", "ਕਿੰਨੀ", "ਕੌਣ", "ਕਦੋਂ", "ਕਿਉਂ", "ਕਿਵੇਂ", "ਕਿੱਥੇ",
    ]

    /// English questions that start with a helping verb: "is Ramesh paying today", "should I order milk".
    static let questionOpeners: Set<String> = ["is", "are", "was", "were", "do", "does", "did", "can", "could", "should", "will", "would", "shall", "has", "have"]

    private static let normalizedWords: Set<String> = Set(questionWords.flatMap(SpokenText.words))

    static func isQuestion(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasSuffix("?") || trimmed.hasSuffix("？") { return true }
        let words = SpokenText.words(trimmed)
        guard let first = words.first else { return false }
        if questionOpeners.contains(first) && words.count >= 3 { return true }
        return words.contains { w in
            if normalizedWords.contains(w) { return true }
            // Indian languages join endings onto the word ("எவ்வளவுன்னு"): a long enough question word at its start counts.
            guard w.unicodeScalars.contains(where: { $0.value >= 0x0900 }) else { return false }
            return normalizedWords.contains { q in q.count >= 3 && w.hasPrefix(q) }
        }
    }
}

/// A restaurant order on the action card, not yet on an order ticket: what was said, as read, at menu prices.
struct PendingOrder: Equatable, Sendable {
    var text: String
    var heardAs: String?
    var lang: Lang
    var reading: ParsedOrder
    /// One line per dish (repeats added together), at menu prices.
    var lines: [OrderLine]
    var total: Double

    /// Complete: there are dishes (or a vague ask the order page answers). Firm: dishes only.
    var complete: Bool { !lines.isEmpty || !reading.vague.isEmpty }
    var firm: Bool { !lines.isEmpty && reading.vague.isEmpty }

    /// Lines with the same dish added together, in the order first heard.
    static func merged(_ lines: [OrderLine]) -> [OrderLine] {
        var out: [OrderLine] = []
        for l in lines {
            if let i = out.firstIndex(where: { $0.itemId == l.itemId }) { out[i].qty += l.qty } else { out.append(l) }
        }
        return out
    }
}

/// What is known about a sentence at its endpoint, before it is read.
struct SentenceEnd: Sendable {
    /// Progressive AI listening's words so far, when there were some.
    var partialWords: String?
    /// The chips the owner pinned while speaking.
    var hints: Hints
    /// The phone's words while they read as a bare yes or no to the card on screen (v9).
    var quickReply: String? = nil
}
