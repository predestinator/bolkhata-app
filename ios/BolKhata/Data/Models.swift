import Foundation
import SwiftData

/// A customer of the shop. Every customer has a number 1–999 so people who can't read names can still find them.
@Model
final class Customer {
    @Attribute(.unique) var id: String
    var no: Int
    /// Latin spelling ("Ramesh Patil").
    var name: String
    /// Devanagari spelling ("रमेश पाटील"), when known.
    var nameDev: String?
    var phone: String
    /// Language for reminders: a Lang code ("hi", "ta", "en" ...).
    var lang: String
    @Attribute(.externalStorage) var photo: Data?
    var createdAt: Date
    @Relationship(deleteRule: .cascade, inverse: \LedgerEntry.customer) var entries: [LedgerEntry] = []

    init(id: String, no: Int, name: String, nameDev: String? = nil, phone: String = "", lang: String = "hi", photo: Data? = nil, createdAt: Date = .now) {
        self.id = id
        self.no = no
        self.name = name
        self.nameDev = nameDev
        self.phone = phone
        self.lang = lang
        self.photo = photo
        self.createdAt = createdAt
    }

    /// Positive: they owe the shop. Negative: they paid in advance.
    var balance: Double { entries.reduce(0) { $0 + $1.signed } }

    /// The Devanagari spelling for Hindi and Marathi, else the Latin one (see Lang.usesDevanagari).
    func displayName(_ l: Lang) -> String { !l.usesDevanagari || (nameDev ?? "").isEmpty ? name : (nameDev ?? name) }
    func altName(_ l: Lang) -> String { !l.usesDevanagari || (nameDev ?? "").isEmpty ? (nameDev ?? "") : name }
    func firstName(_ l: Lang) -> String { displayName(l).split(separator: " ").first.map(String.init) ?? displayName(l) }

    var engine: EngineCustomer { EngineCustomer(id: id, no: no, name: name, nameDev: nameDev, phone: phone, lang: lang) }
}

/// One line in the book: goods given on credit, or money received.
@Model
final class LedgerEntry {
    @Attribute(.unique) var id: String
    /// "credit" or "payment" (named `kind` here; `type` in the web app's JSON).
    var kind: String
    var amount: Double
    var note: String
    /// The sentence as it was heard.
    var raw: String
    /// Category id from src/categories.js.
    var cat: String
    var at: Date
    /// Parsed items as JSON, the same shape as the web app's `items`.
    var itemsJSON: Data?
    var customer: Customer?
    /// The restaurant order this credit was written for, when an order went on the customer's khata. Added in v6 with
    /// a default, so an existing store migrates by itself.
    var orderId: String? = nil

    init(id: String, kind: EntryKind, amount: Double, note: String, raw: String, cat: String, at: Date = .now, items: [Item] = [], customer: Customer? = nil,
         orderId: String? = nil) {
        self.id = id
        self.kind = kind.rawValue
        self.amount = amount
        self.note = note
        self.raw = raw
        self.cat = cat
        self.at = at
        self.itemsJSON = items.isEmpty ? nil : try? JSONEncoder().encode(items)
        self.customer = customer
        self.orderId = orderId
    }

    var entryKind: EntryKind { EntryKind(rawValue: kind) ?? .credit }
    var signed: Double { entryKind == .credit ? amount : -amount }
    var items: [Item] { itemsJSON.flatMap { try? JSONDecoder().decode([Item].self, from: $0) } ?? [] }

    /// The entry as the engine sees it, or nil when it belongs to no customer. Whole-book sums such as the day end
    /// pass `withItems: false` to skip decoding every entry's items.
    func engine(withItems: Bool = true) -> EngineEntry? {
        guard let cid = customer?.id else { return nil }
        return EngineEntry(id: id, customerId: cid, type: entryKind, amount: amount, items: withItems ? items : nil, note: note, raw: raw,
                           at: at.formatted(EngineEntry.isoStyle), cat: cat, orderId: orderId)
    }
}

/// The shop's details and the app's settings. One row.
@Model
final class ShopProfile {
    var shop: String
    var owner: String
    /// The shop's phone, which signs reminders ("— Ganesh, 98765 43210"). Added after 0.3.0; the default lets
    /// SwiftData add the column to an existing store by lightweight migration.
    var phone: String = ""
    var vpa: String
    var lang: String
    var onboarded: Bool
    var speak: Bool
    var autoListen: Bool
    var ai: Bool
    var sound: Bool
    var haptics: Bool
    /// How replies are spoken: a VoiceMode raw value. Added after 0.3.0 with a default, like `phone`. Read and
    /// written through `voice`, which keeps `speak` (the web app's setting) in step.
    var voiceMode: String = "auto"
    /// The owner's own language (`settings.defaultLang` in the web app): set-up sets it, Settings changes it. The app
    /// falls back to it when it is not sure which language was spoken. Empty means not chosen yet, which reads as
    /// the device's language when it is one of the eleven, else Hindi (v9b). Added after 0.3.0 with a default, like `phone`.
    var defaultLang: String = ""
    /// "kirana" or "restaurant" (`settings.business` in the web app). Added in v6 with a default, like `phone`.
    var business: String = "kirana"
    /// "Save by itself after a pause" (v8, off): a complete card counts down six seconds and saves itself. Off, a card
    /// waits for "haan" or a tap. Added in v8 with a default, like `phone`.
    var autoSave: Bool = false
    /// "Card from" (v9e): "held" (only words said while the talk button is held build a card) or "any". Empty: the
    /// business's default (CardFrom.defaultFor). Added in v9e with a default, like `phone`.
    var cardFrom: String = ""
    /// "Send receipts automatically" (v9l, off): after a save the receipt goes on WhatsApp by itself. Off, a "Receipt?"
    /// button shows for a few seconds. Added in v9l with a default, like `phone`.
    var autoReceipt: Bool = false
    /// Settings from a web backup that this app doesn't use, kept so a backup round-trips unchanged.
    var extraSettings: Data?

    init(shop: String = "", owner: String = "", phone: String = "", vpa: String = "", lang: String = Lang.deviceDefault.rawValue, onboarded: Bool = false,
         speak: Bool = true, autoListen: Bool = true, ai: Bool = true, sound: Bool = true, haptics: Bool = true) {
        self.shop = shop
        self.owner = owner
        self.phone = phone
        self.vpa = vpa
        self.lang = lang
        self.onboarded = onboarded
        self.speak = speak
        self.autoListen = autoListen
        self.ai = ai
        self.sound = sound
        self.haptics = haptics
    }

    var language: Lang {
        get { Lang(code: lang) }
        set { lang = newValue.rawValue }
    }

    var businessKind: Business {
        get { Business(rawValue: business) ?? .kirana }
        set { business = newValue.rawValue }
    }

    /// `defaultLang` as a language: the device's (else Hindi) until the owner has chosen one.
    /// "Card from", defaulting from the business until the owner chooses.
    var cardSource: CardFrom {
        get { CardFrom(rawValue: cardFrom) ?? .defaultFor(businessKind) }
        set { cardFrom = newValue.rawValue }
    }

    var fallbackLanguage: Lang {
        get { Lang(tag: defaultLang) ?? Lang.deviceDefault }
        set { defaultLang = newValue.rawValue }
    }

    /// "Start fresh": every detail and setting back to a new install's, except the language on screen, so set-up
    /// opens in a language the owner just read.
    func reset() {
        shop = ""
        owner = ""
        phone = ""
        vpa = ""
        defaultLang = ""
        business = Business.kirana.rawValue
        autoSave = false
        cardFrom = ""
        autoReceipt = false
        onboarded = false
        speak = true
        voiceMode = VoiceMode.auto.rawValue
        autoListen = true
        ai = true
        sound = true
        haptics = true
        extraSettings = nil
    }

    /// The reply voice. Text only is the same as `speak` off, so a backup from the web app (which has only `speak`)
    /// means the same thing here.
    var voice: VoiceMode {
        get {
            guard speak else { return .text }
            let mode = VoiceMode(rawValue: voiceMode) ?? .auto
            return mode == .text ? .auto : mode
        }
        set {
            voiceMode = newValue.rawValue
            speak = newValue != .text
        }
    }
}

/// The app's SwiftData schema.
func bolKhataSchema() -> Schema { Schema([Customer.self, LedgerEntry.self, ShopProfile.self, MenuItemRecord.self, OrderRecord.self]) }
