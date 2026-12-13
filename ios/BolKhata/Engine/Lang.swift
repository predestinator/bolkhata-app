import Foundation

/// The languages the app speaks and understands. Raw values are ISO 639-1 codes, the same as the web app and the
/// engine (src/langs.js). Order: by number of speakers in India, English last.
enum Lang: String, Codable, CaseIterable, Identifiable, Sendable {
    case hi, bn, mr, te, ta, gu, kn, or, ml, pa, en

    var id: String { rawValue }

    /// BCP 47 tag for speech recognition and the iPhone's voices: "ta-IN", "or-IN".
    var bcp47: String { "\(rawValue)-IN" }
    var locale: Locale { Locale(identifier: bcp47) }

    /// The tag the AI voice and AI listening use: the same as `bcp47` except Odia, which the AI calls "od-IN".
    var aiTag: String { self == .or ? "od-IN" : bcp47 }

    /// The language's own name, written in its own script.
    var nativeName: String {
        switch self {
        case .hi: "हिन्दी"
        case .bn: "বাংলা"
        case .mr: "मराठी"
        case .te: "తెలుగు"
        case .ta: "தமிழ்"
        case .gu: "ગુજરાતી"
        case .kn: "ಕನ್ನಡ"
        case .or: "ଓଡ଼ିଆ"
        case .ml: "മലയാളം"
        case .pa: "ਪੰਜਾਬੀ"
        case .en: "English"
        }
    }

    var englishName: String {
        switch self {
        case .hi: "Hindi"
        case .bn: "Bengali"
        case .mr: "Marathi"
        case .te: "Telugu"
        case .ta: "Tamil"
        case .gu: "Gujarati"
        case .kn: "Kannada"
        case .or: "Odia"
        case .ml: "Malayalam"
        case .pa: "Punjabi"
        case .en: "English"
        }
    }

    /// Hindi and Marathi are written in Devanagari, so a customer's Devanagari spelling (`nameDev`) is the one to show.
    /// Every other language shows the Latin spelling, which its readers can read and Devanagari they often cannot.
    var usesDevanagari: Bool { self == .hi || self == .mr }

    /// First code point of the language's Unicode script block (128 code points each); nil for Latin.
    var scriptBlock: UInt32? {
        switch self {
        case .hi, .mr: 0x0900
        case .bn: 0x0980
        case .pa: 0x0A00
        case .gu: 0x0A80
        case .or: 0x0B00
        case .ta: 0x0B80
        case .te: 0x0C00
        case .kn: 0x0C80
        case .ml: 0x0D00
        case .en: nil
        }
    }

    /// Any code or tag the app meets: "ta", "ta-IN", "od-IN", "or_IN". nil when it is not one of the app's languages.
    init?(tag: String?) {
        let head = (tag ?? "").lowercased().split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init) ?? ""
        if head == "od" || head == "ory" {
            self = .or
            return
        }
        guard let lang = Lang(rawValue: head) else { return nil }
        self = lang
    }

    /// Like `init(tag:)`, with Hindi (the engine's default) for anything unknown.
    init(code: String?) { self = Lang(tag: code) ?? .hi }

    /// A fresh install's language (v9b): the device's own when it is one of the eleven, else Hindi.
    static var deviceDefault: Lang {
        for tag in Locale.preferredLanguages { if let l = Lang(tag: tag) { return l } }
        return .hi
    }

    /// The language the on-device recognizer hears in (v9b). Hearing never follows an English screen: then the
    /// device's Indian language, else Hindi. Online, the words come from AI listening with the language detected.
    static func hearing(app: Lang) -> Lang {
        if app != .en { return app }
        for tag in Locale.preferredLanguages { if let l = Lang(tag: tag), l != .en { return l } }
        return .hi
    }

    /// The language a text is written in, judged by its letters, when that script belongs to one language only:
    /// Bengali, Punjabi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam. Devanagari (Hindi or Marathi) and Latin
    /// return nil: the engine tells those apart by their words.
    static func distinctScript(of text: String) -> Lang? {
        var counts: [Lang: Int] = [:]
        for scalar in text.unicodeScalars {
            let v = scalar.value
            guard v >= 0x0980, v < 0x0D80 else { continue }
            for lang in allCases where !lang.usesDevanagari {
                if let start = lang.scriptBlock, v >= start, v < start + 0x80 {
                    counts[lang, default: 0] += 1
                    break
                }
            }
        }
        return counts.max { $0.value < $1.value }?.key
    }

    /// Mostly Devanagari letters (Hindi or Marathi): more Devanagari letters than Latin ones (v9f). Digits, spaces and
    /// punctuation do not count.
    static func isDevanagari(_ text: String) -> Bool {
        var devanagari = 0, latin = 0
        for scalar in text.unicodeScalars {
            let v = scalar.value
            if v >= 0x0900, v < 0x0980, scalar.properties.isAlphabetic { devanagari += 1 }
            else if scalar.isASCII, scalar.properties.isAlphabetic { latin += 1 }
        }
        return devanagari > 0 && devanagari > latin
    }
}
