import Foundation

// v9 app-level guards (docs/CONTRACTS-v9.md, simulator QA of 13 Dec 2026): the app never hears itself, and a sentence
// nobody said makes no card. Pure value types, tested without audio.

// MARK: - The app's own voice

/// When the app's voice sounded. Listening is deaf while it speaks and for `tail` after it stops (the room's echo); a
/// sentence whose audio overlapped that window is dropped. A stretch cut short by the owner talking over the app has no
/// tail: the owner's next words are wanted at once.
/// v9e: a bare "haan" / "nahi" (a danda or a question mark is no word) heard once the app's voice and its tail have ended
/// is the owner's answer, never its echo, even when the stream's turn began on the app's own question. Not when the app's
/// last line was itself a yes or no ("हाँ?"): its echo could be one.
enum BareReply {
    static let maxWords = 3

    static func answer(_ text: String, echo: EchoGuard, lastLine: String?, at now: Date) -> CardReply? {
        guard SpokenText.words(text).count <= maxWords, let said = CardWords.reply(text), !echo.deaf(at: now) else { return nil }
        if let lastLine, CardWords.reply(lastLine) != nil { return nil }
        return said
    }
}

struct EchoGuard: Equatable, Sendable {
    static let tail: TimeInterval = 0.4
    static let keep = 8

    struct Span: Equatable, Sendable {
        var start: Date
        var end: Date
        var tail: TimeInterval
        var deafUntil: Date { end.addingTimeInterval(tail) }
    }

    /// When the voice started, while it sounds.
    private(set) var since: Date?
    private(set) var spans: [Span] = []

    init() {}

    var speaking: Bool { since != nil }

    mutating func started(at t: Date) {
        if since == nil { since = t }
    }

    /// - cut: the owner talked over the app (no tail).
    mutating func ended(at t: Date, cut: Bool = false) {
        guard let s = since else { return }
        since = nil
        spans.append(Span(start: s, end: max(s, t), tail: cut ? 0 : Self.tail))
        if spans.count > Self.keep { spans.removeFirst(spans.count - Self.keep) }
    }

    /// Nothing heard now counts: the app is speaking, or stopped less than its tail ago.
    func deaf(at now: Date) -> Bool {
        if since != nil { return true }
        guard let last = spans.last else { return false }
        return now < last.deafUntil
    }

    /// A sentence heard from `start` to `end` overlapped the app's voice or its tail.
    func overlaps(start: Date, end: Date) -> Bool {
        if let s = since, s < end { return true }
        return spans.contains { $0.start < end && $0.deafUntil > start }
    }
}

// MARK: - Sentences nobody said

/// Number and money words: never content, never a name.
enum NumberWords {
    static let list: [String] = [
        "एक", "दो", "तीन", "चार", "पाँच", "पांच", "छह", "छः", "सात", "आठ", "नौ", "दस", "बीस", "तीस", "चालीस", "पचास", "साठ", "सत्तर",
        "अस्सी", "नब्बे", "सौ", "हज़ार", "हजार", "लाख", "करोड़", "डेढ़", "ढाई", "सवा", "साढ़े", "शून्य", "रुपये", "रुपए", "रुपया", "रूपये",
        "दोन", "पाच", "सहा", "नऊ", "शंभर", "रुपयांचे",
        "ek", "do", "teen", "char", "chaar", "paanch", "panch", "chhe", "saat", "aath", "nau", "das", "bees", "tees", "pachaas", "sau",
        "hazaar", "hazar", "lakh", "dedh", "dhai", "sava", "saadhe", "rupaye", "rupaiye", "rs",
        "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "twenty", "thirty", "forty", "fifty",
        "sixty", "seventy", "eighty", "ninety", "hundred", "thousand", "crore", "rupee", "rupees",
    ]
    static let all: Set<String> = Set(list.flatMap(SpokenText.words))
}

/// What a finished sentence must have before it is acted on (v9): a stray word, noise the AI listener heard nothing in,
/// a string of digits, or a name nobody clearly said never makes a card.
enum PhantomFilter {
    /// With no card waiting, a sentence needs this many words.
    static let minWords = 2
    /// An amount this big is a phone number or misheard digits, never a deal (₹1 crore).
    static let maxAmount: Double = 10_000_000

    /// - cardPending: a card waits (a bare "250" or "Ramesh" fills it). - undoShown: a save was just printed ("galat").
    /// - aiHeardNothing: AI listening answered with no words for this audio.
    static func keep(words: Int, cardPending: Bool, undoShown: Bool = false, aiHeardNothing: Bool = false, amount: Double? = nil) -> Bool {
        guard words > 0 else { return false }
        if aiHeardNothing && !cardPending { return false }
        if let amount, amount >= maxAmount { return false }
        return words >= minWords || cardPending || undoShown
    }

    /// A name clear enough to open a new account: two letters or more (three in Latin letters), not a number, a yes,
    /// a no or a filler.
    static func isClearName(_ name: String) -> Bool {
        let words = SpokenText.words(name)
        guard !words.isEmpty else { return false }
        let letters = words.joined().unicodeScalars.filter { CharacterSet.letters.contains($0) }.count
        let latin = name.unicodeScalars.allSatisfy(\.isASCII)
        guard letters >= (latin ? 3 : 2) else { return false }
        return !words.contains { NumberWords.all.contains($0) || CardWords.replyWords.contains($0) || $0.allSatisfy(\.isNumber) }
    }

    static let newCustomerPhrases: [String] = [
        "naya grahak", "naye grahak", "new customer", "naya customer", "khata kholo", "account kholo",
        "नया ग्राहक", "नए ग्राहक", "नई ग्राहक", "खाता खोलो", "खाता खोलिए", "नवीन ग्राहक", "नवा ग्राहक", "खाते उघडा",
        "নতুন গ্রাহক", "নতুন খদ্দের", "కొత్త కస్టమర్", "కొత్త ఖాతాదారు", "புதிய வாடிக்கையாளர்", "புது கஸ்டமர்",
        "નવો ગ્રાહક", "ಹೊಸ ಗ್ರಾಹಕ", "ନୂଆ ଗ୍ରାହକ", "പുതിയ കസ്റ്റമർ", "ਨਵਾਂ ਗਾਹਕ",
    ]
    private static let newCustomerSplit: [[String]] = newCustomerPhrases.map(SpokenText.words).filter { !$0.isEmpty }

    /// The words ask for a new customer in so many words.
    static func saysNewCustomer(_ text: String) -> Bool {
        let w = SpokenText.words(text)
        return newCustomerSplit.contains { p in
            guard w.count >= p.count else { return false }
            return (0...(w.count - p.count)).contains { Array(w[$0..<($0 + p.count)]) == p }
        }
    }

    /// A card for a name not in the book needs a new-customer phrase, or a clear name with a deal word ("udhaar", "diye").
    static func allowsNewCustomer(text: String, name: String, dealWord: Bool) -> Bool {
        saysNewCustomer(text) || (dealWord && isClearName(name))
    }
}

// MARK: - The microphone's level (v9c)

/// The microphone's loudness for the screen, 0...1: RMS in dBFS mapped from -55 (0) to -10 (1), rising fast and falling
/// slowly so it reads as a voice rather than flicker. Updated from the energy frames about 20 times a second.
struct MicMeter: Equatable, Sendable {
    static let floorDb: Float = -55
    static let topDb: Float = -10
    static let attack = 0.6
    static let release = 0.2

    private(set) var level = 0.0

    /// The level of one RMS value (fraction of full scale), unsmoothed.
    static func level(rms: Float) -> Double {
        guard rms.isFinite, rms > 0 else { return 0 }
        let db = 20 * log10(rms)
        return Double(max(0, min(1, (db - floorDb) / (topDb - floorDb))))
    }

    /// The loudest of the frames since the last update (none: silence), smoothed.
    @discardableResult
    mutating func update(_ rms: [Float]) -> Double {
        let target = rms.map { Self.level(rms: $0) }.max() ?? 0
        let k = target > level ? Self.attack : Self.release
        level += (target - level) * k
        if level < 0.005 { level = 0 }
        return level
    }

    mutating func reset() { level = 0 }
}
