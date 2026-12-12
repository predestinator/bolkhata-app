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
