import Foundation

// Set-up by voice (docs/CONTRACTS-v8.md). The app asks, then listens by itself; the owner just answers. The first answer's
// language becomes the app's language (the language question comes only when that is unclear). Each answer is read back
// in one line and set-up moves on; "nahi" / "galat" goes back to the last one, "baad mein" / "skip" skips. Silence asks
// again once, then the typed field comes up (v9f). Typing is a fallback. Pure, so every turn is tested without a microphone.

/// The language an answer was spoken in, when it is clear enough to switch the app to it (v9f). The first set-up answer
/// sets the app's language at once when it is clear: a script of its own (Devanagari is Hindi unless Marathi is heard),
/// or AI listening at least 0.6 sure (the live stream's `lang`/`langConfidence`, or /api/listen's). A Latin name alone
/// is unclear: then the language question comes.
enum LangPick: Equatable, Sendable {
    case sure(Lang)
    case unsure

    /// AI listening this sure decides (LanguageSwitch.minProbability).
    static let sureProb = LanguageSwitch.minProbability

    /// - wordLang: the language the words read as, only when the words decide it (not a fallback).
    static func from(text: String, aiLang: Lang?, aiProb: Double?, wordLang: Lang?) -> LangPick {
        if let script = Lang.distinctScript(of: text) { return .sure(script) }
        var heard: Lang?
        if let ai = aiLang, let p = aiProb, p >= sureProb { heard = ai }
        if Lang.isDevanagari(text) {
            // Hindi and Marathi share the letters: Marathi only when its words, or a sure listener, say so.
            return .sure(wordLang == .mr || heard == .mr ? .mr : .hi)
        }
        if let ai = heard { return .sure(ai) }
        if let w = wordLang, SpokenText.words(text).count >= 3, aiLang == nil || aiLang == w { return .sure(w) }
        return .unsure
    }
}

/// "Later" and "that's wrong" during set-up.
enum SetupWord: Equatable, Sendable {
    case skip
    case redo
}

enum SetupWords {
    static let skip: [String] = [
        // Hindi, Hinglish
        "baad mein", "baad me", "bad mein", "baad main", "chhodo", "chhod do", "abhi nahi", "nahi hai", "koi nahi", "kuch nahi", "aage", "agla",
        "aage chalo", "skip karo",
        "बाद में", "छोड़ो", "छोड़ दो", "अभी नहीं", "नहीं है", "कोई नहीं", "कुछ नहीं", "स्किप", "आगे", "आगे चलो", "अगला",
        // English
        "later", "skip", "skip it", "not now", "none", "nothing", "don't have", "dont have", "i don't have", "no upi", "pass", "next",
        // Marathi
        "नंतर", "नंतर सांगतो", "वगळा", "नाही आहे", "पुढे", "nantar", "nantar sangto",
        // Bengali
        "পরে", "বাদ দাও", "নেই", "পরে বলব", "pore", "pore bolbo",
        // Telugu
        "తర్వాత", "తరువాత", "లేదు", "వదిలేయి", "తర్వాత చెప్తా", "tarvata", "taruvata",
        // Tamil
        "அப்புறம்", "பிறகு", "அப்பறம்", "விடுங்க", "இல்லை அப்புறம்", "appuram", "piragu",
        // Gujarati
        "પછી", "છોડો", "નથી", "પછી કહીશ", "pachhi",
        // Kannada
        "ಆಮೇಲೆ", "ನಂತರ", "ಬಿಡಿ", "ಇಲ್ಲ ಆಮೇಲೆ", "aamele",
        // Odia
        "ପରେ", "ଛାଡ", "ଛାଡ଼", "ପରେ କହିବି",
        // Malayalam
        "പിന്നെ", "പിന്നീട്", "ഇല്ല പിന്നെ", "വിട്ടേക്ക്", "pinne",
        // Punjabi
        "ਬਾਅਦ ਵਿੱਚ", "ਬਾਅਦ ਚ", "ਛੱਡੋ", "ਨਹੀਂ ਹੈ", "ਅਗਲਾ", "baad vich",
    ]

    static let redo: [String] = [
        // Hindi, Hinglish
        "nahi", "nahin", "nai", "galat", "galat hai", "dobara", "phir se", "fir se", "badlo", "sahi nahi",
        "नहीं", "नही", "गलत", "ग़लत", "गलत है", "ग़लत है", "दोबारा", "फिर से", "बदलो", "सही नहीं",
        // English
        "no", "wrong", "again", "change it", "not right",
        // Marathi
        "नाही", "चूक", "चुकीचं", "पुन्हा", "बदला",
        // Bengali
        "না", "ভুল", "আবার", "বদলাও",
        // Telugu
        "కాదు", "తప్పు", "మళ్ళీ", "మార్చు",
        // Tamil
        "இல்ல", "இல்லை", "தப்பு", "தவறு", "மறுபடி", "மாத்து",
        // Gujarati
        "ના", "નહીં", "ખોટું", "ફરી", "બદલો",
        // Kannada
        "ಇಲ್ಲ", "ತಪ್ಪು", "ಮತ್ತೆ", "ಬದಲಿಸಿ",
        // Odia
        "ନା", "ନାହିଁ", "ଭୁଲ", "ପୁଣି",
        // Malayalam
        "ഇല്ല", "അല്ല", "തെറ്റ്", "വീണ്ടും", "മാറ്റ്",
        // Punjabi
        "ਨਹੀਂ", "ਨਾ", "ਗਲਤ", "ਗ਼ਲਤ", "ਦੁਬਾਰਾ", "ਬਦਲੋ",
    ]

    private static let book = PhraseBook([(tag: 0, phrases: CardWords.fillers), (tag: 1, phrases: skip), (tag: 2, phrases: redo)])

    /// The whole answer is "later" (or "nahi, baad mein"): skip. The whole answer is "nahi" / "galat": redo. Anything
    /// else is an answer.
    static func read(_ text: String) -> SetupWord? {
        guard let tags = book.read(text) else { return nil }
        if tags.contains(1) { return .skip }
        if tags.contains(2) { return .redo }
        return nil
    }
}

/// The turns of set-up. `turn` changes with every phase, so the screen runs each turn (speak, then listen) once.
struct SetupFlow: Equatable, Sendable {
    typealias Step = OnboardingView.Step

    enum Phase: Equatable, Sendable {
        /// The question is spoken, then the app listens by itself. `again`: asked a second time (after silence or an
        /// answer that did not fit); silence then moves on.
        case asking(Step, again: Bool)
        /// The answer, read back in one line; then the next question.
        case heard(Step, String)
        /// Skipped ("later", or silence twice): a short line, then the next question.
        case skipped(Step)
        case done
    }

    /// What was heard (or typed) for the question being asked.
    struct Answer: Equatable, Sendable {
        var text: String
        var language: LangPick = .unsure
        /// Typed: never silence, and never decides the language.
        var typed = false
    }

    /// What the screen does with an answer.
    enum Effect: Equatable, Sendable {
        /// Keep this answer (a UPI ID or a phone number for `upi`).
        case store(Step, String)
        /// "Nahi": that answer is wiped and asked again.
        case clear(Step)
        /// The app's language from now on.
        case language(Lang)
        /// Silence twice (v9f): the typed field comes up for this question, which is still being asked.
        case type(Step)
    }

    /// The questions, in order. The language question is asked only when the first answer's language was unclear.
    static let questions: [Step] = [.shop, .owner, .upi]

    private(set) var phase: Phase
    private(set) var languageSettled: Bool
    private(set) var askedLanguage = false
    /// Questions answered or skipped, in order; "nahi" goes back to the last one.
    private(set) var history: [Step] = []
    /// The UPI answer was neither a UPI ID nor a phone number (said once, with the question again).
    private(set) var badUpi = false
    private(set) var turn = 0

    /// - languageSettled: the owner chose a language before (set-up again from Settings), so no answer switches it.
    init(start: Step = .shop, languageSettled: Bool = false) {
        self.languageSettled = languageSettled
        switch start {
        case .done:
            phase = .done
        case .lang:
            phase = .asking(.lang, again: false)
            askedLanguage = true
        default:
            phase = .asking(start, again: false)
            history = Array(Self.questions.prefix(while: { $0 != start }))
            if start != .shop { self.languageSettled = true }
        }
    }

    /// The question on screen, or nil when set-up is done.
    var step: Step? {
        switch phase {
        case .asking(let s, _), .heard(let s, _), .skipped(let s): s
        case .done: nil
        }
    }

    var isAsking: Bool { if case .asking = phase { true } else { false } }

    // MARK: - Answers

    /// What was heard for the question being asked (empty text: silence).
    mutating func hear(_ a: Answer) -> [Effect] {
        guard case .asking(let step, let again) = phase else { return [] }
        let text = a.text.trimmingCharacters(in: .whitespacesAndNewlines)
        badUpi = false
        if text.isEmpty {
            if a.typed { return [] }
            // Asked again once after silence; silence again: the keyboard for this question.
            return again ? [.type(step)] : ask(step, again: true)
        }
        switch SetupWords.read(text) {
        case .skip?:
            return skip(step)
        case .redo?:
            if let previous = history.popLast() {
                if previous == .lang { languageSettled = false }
                set(.asking(previous, again: false))
                return [.clear(previous)]
            }
            return again ? skip(step) : ask(step, again: true)
        case nil:
            break
        }
        if step == .lang {
            var chosen = Onboarding.language(in: text)
            if chosen == nil, case .sure(let l) = a.language { chosen = l }
            guard let l = chosen else { return again ? skip(.lang) : ask(.lang, again: true) }
            return choose(l)
        }
        let value = Onboarding.clean(text, step: step)
        guard !value.isEmpty else { return again ? skip(step) : ask(step, again: true) }
        var stored = value
        if step == .upi {
            guard let v = Onboarding.upi(value) ?? Onboarding.phone(value) else {
                if again { return skip(step) }
                badUpi = true
                return ask(step, again: true)
            }
            stored = v
        }
        var effects: [Effect] = [.store(step, stored)]
        if !languageSettled, !a.typed, case .sure(let l) = a.language {
            languageSettled = true
            effects.append(.language(l))
        }
        history.append(step)
        set(.heard(step, stored))
        return effects
    }

    /// A language picked on the grid (or named when asked).
    mutating func choose(_ l: Lang) -> [Effect] {
        languageSettled = true
        askedLanguage = true
        if !history.contains(.lang) { history.append(.lang) }
        set(.heard(.lang, l.nativeName))
        return [.language(l)]
    }

    /// After the read-back (or the "later"): the next question, the language question once if still unclear, or done.
    mutating func advance() {
        switch phase {
        case .heard(let step, _), .skipped(let step):
            // "Baad mein" skips the question and moves on; only an answer in an unclear language asks for it (v9b).
            if case .heard = phase, !languageSettled && !askedLanguage && step != .lang {
                askedLanguage = true
                set(.asking(.lang, again: false))
                return
            }
            if let next = Self.questions.first(where: { !history.contains($0) }) {
                set(.asking(next, again: false))
            } else {
                set(.done)
            }
        case .asking, .done:
            return
        }
    }

    /// The Skip key.
    mutating func skipTapped() {
        guard case .asking(let step, _) = phase else { return }
        _ = skip(step)
    }

    /// Typing was put away without an answer: ask the same question again (a new turn).
    mutating func reask() {
        guard case .asking(let step, let again) = phase else { return }
        set(.asking(step, again: again))
    }

    /// "Later" for everything: set-up ends now.
    mutating func finish() { set(.done) }

    // MARK: -

    private mutating func skip(_ step: Step) -> [Effect] {
        if step == .lang { languageSettled = true }
        if !history.contains(step) { history.append(step) }
        set(.skipped(step))
        return []
    }

    private mutating func ask(_ step: Step, again: Bool) -> [Effect] {
        set(.asking(step, again: again))
        return []
    }

    private mutating func set(_ p: Phase) {
        phase = p
        turn += 1
    }
}
