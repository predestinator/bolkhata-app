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
    /// Language for reminders: "hi", "mr" or "en".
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

    func displayName(_ l: Lang) -> String { l == .en || (nameDev ?? "").isEmpty ? name : (nameDev ?? name) }
    func altName(_ l: Lang) -> String { l == .en || (nameDev ?? "").isEmpty ? (nameDev ?? "") : name }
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

    init(id: String, kind: EntryKind, amount: Double, note: String, raw: String, cat: String, at: Date = .now, items: [Item] = [], customer: Customer? = nil) {
        self.id = id
        self.kind = kind.rawValue
        self.amount = amount
        self.note = note
        self.raw = raw
        self.cat = cat
        self.at = at
        self.itemsJSON = items.isEmpty ? nil : try? JSONEncoder().encode(items)
        self.customer = customer
    }

    var entryKind: EntryKind { EntryKind(rawValue: kind) ?? .credit }
    var signed: Double { entryKind == .credit ? amount : -amount }
    var items: [Item] { itemsJSON.flatMap { try? JSONDecoder().decode([Item].self, from: $0) } ?? [] }
}

/// The shop's details and the app's settings. One row.
@Model
final class ShopProfile {
    var shop: String
    var owner: String
    var vpa: String
    var lang: String
    var onboarded: Bool
    var speak: Bool
    var autoListen: Bool
    var ai: Bool
    var sound: Bool
    var haptics: Bool
    /// Settings from a web backup that this app doesn't use, kept so a backup round-trips unchanged.
    var extraSettings: Data?

    init(shop: String = "", owner: String = "", vpa: String = "", lang: String = Lang.hi.rawValue, onboarded: Bool = false,
         speak: Bool = true, autoListen: Bool = true, ai: Bool = true, sound: Bool = true, haptics: Bool = true) {
        self.shop = shop
        self.owner = owner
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
}

/// The app's SwiftData schema.
func bolKhataSchema() -> Schema { Schema([Customer.self, LedgerEntry.self, ShopProfile.self]) }
