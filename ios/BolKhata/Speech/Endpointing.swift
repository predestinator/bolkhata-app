import Foundation

// Hands-free listening (docs/CONTRACTS-v7.md, v8): the sentence ends at a pause in the sound itself, measured on the
// microphone's energy, never at the recognizer's own stop. How long that pause must be depends on what was said so far
// (v8): 1.8 s by default, 3 s while the sentence is plainly unfinished, 0.9 s for a one-word reply to the app's question.
// Pure value types, so they are tested on synthetic frames.

/// One stretch of microphone audio as its loudness: RMS as a fraction of full scale, and how long it lasted.
struct EnergyFrame: Equatable, Sendable {
    var rms: Float
    var ms: Double
    /// Measured while the app was speaking: the audio went nowhere, only its loudness is kept (to hear the owner talk over).
    var muted = false
}

/// How long a pause ends the sentence, from what was said so far (Pacing).
enum SentencePause: Equatable, Sendable {
    /// 1.8 s.
    case normal
    /// 3 s: a name without an amount, an amount without a name, or "aur" / "and" / "phir" at the end.
    case incomplete
    /// 0.9 s: one word in reply to a question the app asked (haan, nahi, a number, a name).
    case reply
}

/// Voice activity settings (src/voice.js VAD).
struct VAD: Equatable, Sendable {
    /// Quiet after speech that ends the sentence (v8: 1.8 s, so nobody is rushed).
    var endSilenceMs: Double = 1800
    /// Quiet that ends a sentence that is plainly not finished yet.
    var incompleteSilenceMs: Double = 3000
    /// Quiet that ends a one-word reply to the app's question.
    var replySilenceMs: Double = 900
    /// Less speech than this is a cough or a click, not a sentence.
    var minSpeechMs: Double = 300
    /// A reply to the card on screen ("haan") may be this short (v9).
    var replyMinSpeechMs: Double = 150
    /// Quiet that ends the sentence after an end word ("bas", "that's all", "ho gaya").
    var endWordSilenceMs: Double = 350
    /// A sentence is cut here even while the owner talks on (AI listening takes at most 28 s of audio).
    var maxSentenceMs: Double = 25_000
    /// Below this RMS nothing is speech (about -40 dBFS).
    var minLevel: Float = 0.01
    /// Speech is at least this many times the room's noise floor.
    var ratio: Float = 3
    /// Inside a sentence a frame still counts as voice at this share of the threshold, so soft word endings do not end it.
    var hold: Float = 0.7
    /// The noise floor drops to a quieter room at once and rises toward a louder one with these time constants: slowly
    /// while it sounds like voice (the dips between words pull it back down), faster in quiet.
    var riseVoicedSeconds: Double = 8
    var riseQuietSeconds: Double = 4
    /// The floor never goes below this, so digital silence does not turn every whisper into speech.
    var floorMin: Float = 0.0005

    static let standard = VAD()

    /// The quiet that ends a sentence of this shape.
    func silence(for pause: SentencePause) -> Double {
        switch pause {
        case .normal: endSilenceMs
        case .incomplete: incompleteSilenceMs
        case .reply: replySilenceMs
        }
    }
}

/// Energy-based endpointing with an adaptive noise floor. Feed it every frame from the microphone tap; it says when a
/// sentence starts and when it is over.
struct EndpointDetector: Sendable {
    enum Event: Equatable, Sendable {
        case none
        /// Voice began: the sentence has started.
        case started
        /// The sentence is over (enough quiet after enough speech, an end word, or the length limit).
        case ended(speechMs: Double)
        /// Quiet came back after less than `minSpeechMs` of voice: a cough, a door, a click.
        case discarded
    }

    let vad: VAD
    private(set) var floor: Float
    private(set) var inSentence = false
    /// Voiced milliseconds in the sentence so far.
    private(set) var speechMs = 0.0
    /// Quiet milliseconds since the last voiced frame.
    private(set) var quietMs = 0.0
    /// Milliseconds since the sentence started.
    private(set) var sentenceMs = 0.0
    /// The words so far end with an end word: a short pause is enough. Cleared with each sentence.
    var endWordHeard = false
    /// What the words so far say about the pause that ends them (Pacing). Back to normal with each sentence.
    var pause: SentencePause = .normal
    /// A card waits for "haan" or "nahi": shorter speech counts as a sentence (v9). Set by the app, kept across sentences.
    var awaitingReply = false

    init(vad: VAD = .standard, floor: Float = 0.005) {
        self.vad = vad
        self.floor = max(floor, vad.floorMin)
    }

    /// The level a frame needs to start a sentence.
    var threshold: Float { max(vad.minLevel, floor * vad.ratio) }

    mutating func feed(_ f: EnergyFrame) -> Event {
        // Frames measured while the app spoke are for the barge-in detector only.
        guard f.ms > 0, f.rms.isFinite, !f.muted else { return .none }
        let level = max(0, f.rms)
        let gate = inSentence ? threshold * vad.hold : threshold
        let voiced = level >= gate
        adapt(level, voiced: voiced, ms: f.ms)
        guard inSentence else {
            guard voiced else { return .none }
            inSentence = true
            speechMs = f.ms
            quietMs = 0
            sentenceMs = f.ms
            return .started
        }
        sentenceMs += f.ms
        if voiced {
            speechMs += f.ms
            quietMs = 0
        } else {
            quietMs += f.ms
        }
        let needed = endWordHeard ? vad.endWordSilenceMs : vad.silence(for: pause)
        let tooLong = sentenceMs >= vad.maxSentenceMs
        guard quietMs >= needed || tooLong else { return .none }
        let spoken = speechMs
        finish()
        let minSpeech = awaitingReply ? vad.replyMinSpeechMs : vad.minSpeechMs
        return spoken >= minSpeech || tooLong ? .ended(speechMs: spoken) : .discarded
    }

    /// Forgets the sentence in progress (the app spoke, or the sentence was ended by hand); the noise floor stays.
    mutating func reset() { finish() }

    private mutating func finish() {
        inSentence = false
        speechMs = 0
        quietMs = 0
        sentenceMs = 0
        endWordHeard = false
        pause = .normal
    }

    private mutating func adapt(_ level: Float, voiced: Bool, ms: Double) {
        if level < floor {
            floor = max(vad.floorMin, level)
            return
        }
        let tau = voiced ? vad.riseVoicedSeconds : vad.riseQuietSeconds
        let k = Float(1 - exp(-ms / 1000 / tau))
        floor += (level - floor) * k
    }
}

/// Words that end a sentence at once when they come last: "bas", "that's all", "ho gaya", in the eleven languages.
enum EndWords {
    static let phrases: [String] = [
        "bas", "bas itna", "itna hi", "ho gaya", "ho gya", "that's all", "thats all", "that is all", "nothing else",
        "बस", "बस इतना", "इतना ही", "हो गया",
        "झालं", "झाले", "बास",
        "ব্যস", "ব্যাস", "হয়ে গেছে",
        "అంతే", "చాలు",
        "அவ்வளவுதான்", "அவ்வளவு தான்", "போதும்",
        "બસ", "થઈ ગયું",
        "ಅಷ್ಟೇ", "ಸಾಕು",
        "ବାସ୍", "ବସ୍", "ହେଲା",
        "മതി", "അത്രേയുള്ളൂ",
        "ਬਸ", "ਹੋ ਗਿਆ",
    ]

    private static let split: [[String]] = phrases.map(SpokenText.words).filter { !$0.isEmpty }

    /// The words end with an end word.
    static func endsSentence(_ text: String) -> Bool {
        let words = SpokenText.words(text)
        guard !words.isEmpty else { return false }
        return split.contains { p in words.count >= p.count && Array(words.suffix(p.count)) == p }
    }
}

/// Spoken or typed text as words: lower case, composed, punctuation dropped, Indic letters with their vowel signs and
/// joiners kept whole.
enum SpokenText {
    private static let kept = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "'\u{200C}\u{200D}"))

    static func words(_ text: String) -> [String] {
        let s = text.precomposedStringWithCanonicalMapping.lowercased().replacingOccurrences(of: "\u{2019}", with: "'")
        return s.components(separatedBy: kept.inverted).filter { !$0.isEmpty }
    }
}

// MARK: - Adaptive pauses (v8)

/// What the words so far say about the sentence: enough to choose the pause that ends it.
struct SentenceShape: Equatable, Sendable {
    var words: [String]
    /// The kind read so far (nil: not known yet).
    var kind: DealKind?
    /// A customer or a new name was heard.
    var hasWho: Bool
    /// An amount was heard.
    var hasAmount: Bool

    init(words: [String], kind: DealKind? = nil, hasWho: Bool = false, hasAmount: Bool = false) {
        self.words = words
        self.kind = kind
        self.hasWho = hasWho
        self.hasAmount = hasAmount
    }

    init(text: String, kind: DealKind? = nil, hasWho: Bool = false, hasAmount: Bool = false) {
        self.init(words: SpokenText.words(text), kind: kind, hasWho: hasWho, hasAmount: hasAmount)
    }
}

/// How long a pause ends the sentence (docs/CONTRACTS-v8.md): the owner is never cut off mid-thought, and a quick
/// "haan" to the app's question is taken quickly.
enum Pacing {
    /// - awaitingReply: a card is waiting on screen (for a yes or no, or for who or how much).
    static func pause(_ s: SentenceShape, awaitingReply: Bool) -> SentencePause {
        guard let last = s.words.last else { return .normal }
        if awaitingReply && s.words.count == 1 && !trailing.contains(last) { return .reply }
        if trailing.contains(last) { return .incomplete }
        // The card on screen supplies the rest: a bare name or amount is a whole answer.
        if awaitingReply { return .normal }
        switch s.kind {
        case nil, .credit?, .payment?:
            // A name without an amount, or an amount without a name: more is coming.
            return s.hasWho != s.hasAmount ? .incomplete : .normal
        default:
            return .normal
        }
    }

    /// Words after which a sentence cannot end: "and", "then", "plus", and the Hindi case endings ("Ramesh ko ...").
    static let connectors: [String] = [
        // Hindi, Hinglish
        "aur", "or", "phir", "fir", "ko", "ne", "ka", "ki", "ke", "se", "plus",
        "और", "फिर", "तथा", "को", "ने", "का", "की", "के", "से", "प्लस",
        // English
        "and", "then", "also", "with",
        // Marathi
        "आणि", "मग", "व", "ani", "aani", "mag",
        // Bengali
        "আর", "এবং", "তারপর", "আরও",
        // Telugu
        "మరియు", "ఇంకా", "తర్వాత",
        // Tamil
        "மற்றும்", "அப்புறம்", "பிறகு", "அப்பறம்",
        // Gujarati
        "અને", "પછી", "ane",
        // Kannada
        "ಮತ್ತು", "ಆಮೇಲೆ", "ಮತ್ತೆ",
        // Odia
        "ଏବଂ", "ଆଉ", "ତାପରେ",
        // Malayalam
        "പിന്നെ", "കൂടാതെ", "പിന്നീട്",
        // Punjabi
        "ਅਤੇ", "ਤੇ", "ਫਿਰ", "ਫੇਰ",
    ]

    private static let trailing: Set<String> = Set(connectors.flatMap(SpokenText.words))
}

// MARK: - The owner talks over the app (v8)

/// While the app speaks, the microphone's audio goes nowhere but its loudness is still measured. The owner talking
/// over the app shows as a stretch clearly louder than the app's own voice at the microphone; then the app stops
/// speaking. Conservative on purpose: an app that stops for nothing is better than one that talks over the owner, but a
/// reply cut short by its own echo would be worse than both, so the bar is high.
struct BargeInDetector: Sendable {
    /// Measured for this long before anything counts, so the app's own level at the microphone is known.
    var learnMs: Double = 700
    /// The owner's voice is at least this many times the app's usual level.
    var ratio: Float = 3
    /// And never quieter than this (about -26 dBFS).
    var minLevel: Float = 0.05
    /// Loud for this long, nearly without a break.
    var needMs: Double = 300
    /// The app's usual level: this share of the recent frames are at or below it.
    var quantile: Double = 0.9
    /// Frames older than this no longer count towards the app's level.
    var windowMs: Double = 2500

    private var reference: [EnergyFrame] = []
    private var latest: [EnergyFrame] = []

    init() {}

    mutating func reset() {
        reference = []
        latest = []
    }

    /// One frame measured while the app speaks. True once, when the owner is talking over it.
    mutating func feed(_ f: EnergyFrame) -> Bool {
        guard f.ms > 0, f.rms.isFinite else { return false }
        latest.append(f)
        while Self.total(latest) - (latest.first?.ms ?? 0) >= needMs, !latest.isEmpty {
            reference.append(latest.removeFirst())
        }
        while Self.total(reference) - (reference.first?.ms ?? 0) >= windowMs, !reference.isEmpty {
            reference.removeFirst()
        }
        let span = Self.total(latest)
        guard Self.total(reference) >= learnMs, span >= needMs * 0.95 else { return false }
        let gate = max(minLevel, level(at: quantile) * ratio)
        let loud = latest.filter { $0.rms >= gate }.reduce(0) { $0 + $1.ms }
        guard loud >= span * 0.8 else { return false }
        reset()
        return true
    }

    /// The level that this share of the reference frames are at or below.
    private func level(at q: Double) -> Float {
        let sorted = reference.map { max(0, $0.rms) }.sorted()
        guard !sorted.isEmpty else { return 0 }
        let i = min(sorted.count - 1, max(0, Int((Double(sorted.count) * q).rounded(.up)) - 1))
        return sorted[i]
    }

    private static func total(_ frames: [EnergyFrame]) -> Double { frames.reduce(0) { $0 + $1.ms } }
}
