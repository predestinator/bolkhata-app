import Foundation

// Hands-free listening (docs/CONTRACTS-v7.md): the sentence ends at a pause in the sound itself, measured on the
// microphone's energy, never at the recognizer's own stop. Pure value types, so they are tested on synthetic frames.

/// One stretch of microphone audio as its loudness: RMS as a fraction of full scale, and how long it lasted.
struct EnergyFrame: Equatable, Sendable {
    var rms: Float
    var ms: Double
}

/// Voice activity settings (src/voice.js VAD).
struct VAD: Equatable, Sendable {
    /// Quiet after speech that ends the sentence.
    var endSilenceMs: Double = 1200
    /// Less speech than this is a cough or a click, not a sentence.
    var minSpeechMs: Double = 300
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

    init(vad: VAD = .standard, floor: Float = 0.005) {
        self.vad = vad
        self.floor = max(floor, vad.floorMin)
    }

    /// The level a frame needs to start a sentence.
    var threshold: Float { max(vad.minLevel, floor * vad.ratio) }

    mutating func feed(_ f: EnergyFrame) -> Event {
        guard f.ms > 0, f.rms.isFinite else { return .none }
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
        let needed = endWordHeard ? vad.endWordSilenceMs : vad.endSilenceMs
        let tooLong = sentenceMs >= vad.maxSentenceMs
        guard quietMs >= needed || tooLong else { return .none }
        let spoken = speechMs
        finish()
        return spoken >= vad.minSpeechMs || tooLong ? .ended(speechMs: spoken) : .discarded
    }

    /// Forgets the sentence in progress (the app spoke, or the sentence was ended by hand); the noise floor stays.
    mutating func reset() { finish() }

    private mutating func finish() {
        inSentence = false
        speechMs = 0
        quietMs = 0
        sentenceMs = 0
        endWordHeard = false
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
