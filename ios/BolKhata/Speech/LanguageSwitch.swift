import Foundation

/// When AI listening hears the shop speak another language, the app follows it. Pure, so it can be tested.
enum LanguageSwitch {
    /// The server must be at least this sure of the language.
    static let minProbability = 0.6

    /// The spoken language when the server is sure enough of it: from its code ("ta"), else its AI tag ("od-IN").
    /// nil when unsure, unknown, or not one of the app's languages.
    static func confident(lang code: String?, aiLang: String? = nil, prob: Double?) -> Lang? {
        guard let prob, prob >= minProbability else { return nil }
        return Lang(tag: code) ?? Lang(tag: aiLang)
    }

    /// The language to switch the app to, or nil to stay in `current`.
    static func decide(lang code: String?, aiLang: String? = nil, prob: Double?, current: Lang) -> Lang? {
        guard let spoken = confident(lang: code, aiLang: aiLang, prob: prob), spoken != current else { return nil }
        return spoken
    }
}

/// v9: whether the app may follow the owner into another language. The language confirmer says which language was
/// heard; the gate says whether that is enough to change the whole app, so a Hindi speaker is never flipped by "नहीं",
/// a number, a name or one English sentence. Short replies never switch; Hindi and Marathi switch on words only one of
/// them uses, twice in a row, or on an AI reading of 0.85; English needs two full English sentences and an AI reading of
/// 0.85. Pure: LiveSession keeps one and shows it every finished sentence.
struct LanguageGate: Equatable, Sendable {
    static let minContentWords = 3
    static let sureProb = 0.85
    static let englishSentences = 2

    /// Finished sentences in a row with Marathi-only words, Hindi-only words, and in full English.
    private(set) var marathiRun = 0
    private(set) var hindiRun = 0
    private(set) var englishRun = 0

    init() {}

    /// A finished sentence. A short one (a reply, a number, a name) says nothing about the language: the runs stay.
    mutating func observe(_ text: String, names: Set<String> = []) {
        let words = SpokenText.words(text)
        guard Self.contentWords(words, names: names).count >= Self.minContentWords else { return }
        marathiRun = Self.hasMarathi(words) ? marathiRun + 1 : 0
        hindiRun = Self.hasHindi(words) ? hindiRun + 1 : 0
        englishRun = Self.isEnglish(words, names: names) ? englishRun + 1 : 0
    }

    /// - text: the sentence, or the words so far mid-sentence.
    /// - aiProb: the surest AI reading of `target` in this sentence (probe, partial or final AI listening).
    /// - observed: `text` was already given to `observe` (a finished sentence); mid-sentence it was not.
    func allows(_ target: Lang, from current: Lang, text: String, aiProb: Double?, names: Set<String> = [], observed: Bool) -> Bool {
        guard target != current else { return false }
        let words = SpokenText.words(text)
        guard Self.contentWords(words, names: names).count >= Self.minContentWords else { return false }
        let sure = (aiProb ?? 0) >= Self.sureProb
        func run(_ r: Int, _ has: Bool) -> Int { observed ? r : (has ? r + 1 : 0) }
        if target == .en { return sure && run(englishRun, Self.isEnglish(words, names: names)) >= Self.englishSentences }
        if current == .hi && target == .mr { return sure || run(marathiRun, Self.hasMarathi(words)) >= 2 }
        if current == .mr && target == .hi { return sure || run(hindiRun, Self.hasHindi(words)) >= 2 }
        return true
    }

    /// Words that carry meaning: not numbers, yes/no or fillers, names, or single letters.
    static func contentWords(_ words: [String], names: Set<String>) -> [String] {
        words.filter { w in
            w.count >= 2 && !w.allSatisfy(\.isNumber) && !NumberWords.all.contains(w) && !CardWords.replyWords.contains(w) && !names.contains(w)
        }
    }

    static let marathiList: [String] = [
        "आहे", "आहेत", "नाही", "नको", "झाले", "झालं", "झाला", "झाली", "दिले", "दिलं", "दिला", "दिली", "घेतले", "घेतलं", "घेतला", "घेतली",
        "केले", "केलं", "केला", "केली", "गेले", "गेला", "गेली", "किती", "काय", "कोण", "मला", "तुला", "त्याला", "तिला", "आम्ही", "तुम्ही",
        "आपण", "आणि", "पण", "उद्या", "द्या", "घ्या", "लिहा", "सांगा", "बरोबर", "होय", "भरले", "भरला",
        "aahe", "ahe", "naahi", "zala", "zhala", "jhala", "dile", "ghetle", "kiti", "mala", "tumhi", "amhi", "aani", "udya", "hoy",
    ]
    static let hindiList: [String] = [
        "है", "हैं", "था", "थी", "थे", "नहीं", "नही", "क्या", "कितना", "कितने", "कितनी", "दिया", "दिए", "दिये", "लिया", "लिए", "लिये", "गया",
        "गए", "गई", "को", "और", "भी", "हुआ", "हुई", "हुए", "मैं", "मुझे", "रहा", "रही", "रहे", "चाहिए", "वाला", "वाले",
        "hai", "hain", "tha", "thi", "kya", "kitna", "kitne", "kitni", "diya", "diye", "liya", "liye", "gaya", "ko", "aur", "bhi", "hua",
        "mujhe", "chahiye",
    ]
    static let hinglishList: [String] = [
        "ko", "ne", "ka", "ki", "ke", "hai", "hain", "tha", "thi", "diya", "diye", "liya", "liye", "udhaar", "udhar", "udhari", "jama",
        "baaki", "baki", "rupaye", "aur", "bhi", "se", "kya", "kitna", "kitne", "kitni", "karo", "kar", "wala", "wale", "sau", "hazaar",
        "paise", "paisa", "aaj", "kal", "abhi", "nahi", "nahin", "haan", "ji", "bhai", "dena", "lena", "dedo", "chawal", "doodh",
    ]
    static let englishList: [String] = [
        "the", "a", "an", "is", "are", "was", "were", "to", "of", "for", "and", "on", "in", "with", "from", "my", "his", "her", "he",
        "she", "they", "i", "you", "we", "it", "this", "that", "gave", "give", "given", "took", "take", "paid", "pay", "credit",
        "payment", "how", "much", "many", "what", "today", "yesterday", "tomorrow", "sold", "sales", "total", "balance", "due", "owes",
        "write", "bought", "buy",
    ]
    private static let marathi: Set<String> = Set(marathiList.flatMap(SpokenText.words))
    private static let hindi: Set<String> = Set(hindiList.flatMap(SpokenText.words))
    private static let hinglish: Set<String> = Set(hinglishList.flatMap(SpokenText.words))
    private static let english: Set<String> = Set(englishList.flatMap(SpokenText.words))

    static func hasMarathi(_ words: [String]) -> Bool { words.contains { marathi.contains($0) } }
    static func hasHindi(_ words: [String]) -> Bool { words.contains { hindi.contains($0) } }

    /// A full English sentence: Latin letters only, no Hinglish words, three content words, and English words in it.
    static func isEnglish(_ words: [String], names: Set<String>) -> Bool {
        guard !words.isEmpty, words.allSatisfy({ $0.unicodeScalars.allSatisfy(\.isASCII) }) else { return false }
        guard !words.contains(where: { hinglish.contains($0) }) else { return false }
        guard contentWords(words, names: names).count >= minContentWords else { return false }
        return words.contains { english.contains($0) }
    }
}
