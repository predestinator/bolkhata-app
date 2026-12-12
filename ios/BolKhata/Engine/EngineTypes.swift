import Foundation

/// The three languages the app speaks and understands. Raw values match the web app ("hi", "mr", "en").
enum Lang: String, Codable, CaseIterable, Identifiable, Sendable {
    case hi, mr, en

    var id: String { rawValue }
    /// BCP 47 tag used for speech recognition and speech synthesis.
    var bcp47: String { "\(rawValue)-IN" }
    var locale: Locale { Locale(identifier: bcp47) }
    /// The language's own name, written in its own script.
    var nativeName: String {
        switch self {
        case .hi: "हिंदी"
        case .mr: "मराठी"
        case .en: "English"
        }
    }

    init(code: String?) { self = Lang(rawValue: code ?? "") ?? .hi }
}

enum EntryKind: String, Codable, Sendable, CaseIterable {
    case credit, payment

    var toggled: EntryKind { self == .credit ? .payment : .credit }
}

/// What a sentence is about while it is still being spoken (see src/deal.js KINDS).
enum DealKind: String, Codable, Sendable {
    case credit, payment, register, balance, remind, undo, period, dues, open, confirm, cancel
}

/// Intents returned by `interpret` (src/commands.js).
enum Intent: String, Codable, Sendable {
    case confirm, cancel, register, entry, balance, open, remind, undo, period, calendar, dues, home, help, notfound, unknown

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Intent(rawValue: raw) ?? .unknown
    }
}

/// A customer as the engine sees it. The same shape as the web app's customer objects.
struct EngineCustomer: Codable, Hashable, Sendable {
    var id: String
    var no: Int
    var name: String
    var nameDev: String?
    var phone: String?
    var lang: String?

    var json: [String: Any] {
        ["id": id, "no": no, "name": name, "nameDev": nameDev as Any? ?? NSNull(), "phone": phone ?? "", "lang": lang ?? "hi"]
    }

    enum CodingKeys: String, CodingKey { case id, no, name, nameDev, phone, lang }

    init(id: String, no: Int, name: String, nameDev: String?, phone: String?, lang: String?) {
        self.id = id; self.no = no; self.name = name; self.nameDev = nameDev; self.phone = phone; self.lang = lang
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        no = Int(try c.decodeIfPresent(Double.self, forKey: .no) ?? 0)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        nameDev = try c.decodeIfPresent(String.self, forKey: .nameDev)
        phone = try c.decodeIfPresent(String.self, forKey: .phone)
        lang = try c.decodeIfPresent(String.self, forKey: .lang)
    }
}

/// A draft person for spoken questions about a customer who is not saved yet.
struct DraftPerson: Sendable {
    var name: String
    var nameDev: String?
    var no: Int?
    var json: [String: Any] { ["name": name, "nameDev": nameDev as Any? ?? NSNull(), "no": no as Any? ?? NSNull()] }
}

/// One parsed item: "2 kg rice".
struct Item: Codable, Hashable, Sendable {
    var key: String
    var name: String
    var qty: Double?
    var unit: String?

    var json: [String: Any] { ["key": key, "name": name, "qty": qty as Any? ?? NSNull(), "unit": unit as Any? ?? NSNull()] }

    /// "2 kg चावल", the way the web app writes an entry's note.
    var label: String {
        var parts: [String] = []
        if let qty { parts.append(Money.plain(qty)) }
        if let unit, unit != "pc" { parts.append(unit) }
        parts.append(name)
        return parts.joined(separator: " ")
    }
}

struct RegisterEntry: Codable, Sendable {
    var type: EntryKind
    var amount: Double
    var items: [Item]?
    var raw: String?
}

/// Result of `interpret(text, customers, { uiLang })`.
struct Command: Decodable, Sendable {
    var intent: Intent
    var raw: String
    var lang: Lang
    var customer: EngineCustomer?
    var guessName: String?
    var guessDev: String?
    var type: EntryKind?
    var amount: Double?
    var items: [Item]?
    var missing: [String]?
    var no: Double?
    var period: String?
    var name: String?
    var nameDev: String?
    var phone: String?
    var entry: RegisterEntry?

    enum CodingKeys: String, CodingKey {
        case intent, raw, lang, customer, guessName, guessDev, type, amount, items, missing, no, period, name, nameDev, phone, entry
    }

    init(intent: Intent, raw: String, lang: Lang) {
        self.intent = intent; self.raw = raw; self.lang = lang
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        intent = try c.decodeIfPresent(Intent.self, forKey: .intent) ?? .unknown
        raw = try c.decodeIfPresent(String.self, forKey: .raw) ?? ""
        lang = Lang(code: try c.decodeIfPresent(String.self, forKey: .lang))
        customer = try? c.decodeIfPresent(EngineCustomer.self, forKey: .customer)
        guessName = try? c.decodeIfPresent(String.self, forKey: .guessName)
        guessDev = try? c.decodeIfPresent(String.self, forKey: .guessDev)
        type = try? c.decodeIfPresent(EntryKind.self, forKey: .type)
        amount = try? c.decodeIfPresent(Double.self, forKey: .amount)
        items = try? c.decodeIfPresent([Item].self, forKey: .items)
        missing = try? c.decodeIfPresent([String].self, forKey: .missing)
        no = try? c.decodeIfPresent(Double.self, forKey: .no)
        period = try? c.decodeIfPresent(String.self, forKey: .period)
        name = try? c.decodeIfPresent(String.self, forKey: .name)
        nameDev = try? c.decodeIfPresent(String.self, forKey: .nameDev)
        phone = try? c.decodeIfPresent(String.self, forKey: .phone)
        entry = try? c.decodeIfPresent(RegisterEntry.self, forKey: .entry)
    }
}

/// Result of `parseUtterance` (only the fields the confirm screen needs for a bare answer like "120").
struct Parsed: Decodable, Sendable {
    struct Who: Decodable, Sendable {
        var id: String?
        var name: String?
        var isNew: Bool?
    }
    var intent: String
    var lang: Lang
    var amount: Double?
    var customer: Who?

    enum CodingKeys: String, CodingKey { case intent, lang, amount, customer }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        intent = try c.decodeIfPresent(String.self, forKey: .intent) ?? "unknown"
        lang = Lang(code: try c.decodeIfPresent(String.self, forKey: .lang))
        amount = try? c.decodeIfPresent(Double.self, forKey: .amount)
        customer = try? c.decodeIfPresent(Who.self, forKey: .customer)
    }
}

/// The live picture of a sentence while it is spoken: `senseDeal` and `settle` (src/deal.js).
struct Sense: Codable, Equatable, Sendable {
    var raw: String = ""
    var kind: DealKind?
    var sure: Double = 0
    var firm: Bool = false
    var intent: String = "unknown"
    var customer: EngineCustomer?
    var guessName: String?
    var amount: Double?
    var items: [Item] = []
    var held: Bool?

    enum CodingKeys: String, CodingKey { case raw, kind, sure, firm, intent, customer, guessName, amount, items, held }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        raw = try c.decodeIfPresent(String.self, forKey: .raw) ?? ""
        let kindName: String? = (try? c.decodeIfPresent(String.self, forKey: .kind)) ?? nil
        kind = kindName.flatMap { DealKind(rawValue: $0) }
        sure = (try? c.decodeIfPresent(Double.self, forKey: .sure)) ?? 0
        firm = (try? c.decodeIfPresent(Bool.self, forKey: .firm)) ?? false
        intent = (try? c.decodeIfPresent(String.self, forKey: .intent)) ?? "unknown"
        customer = try? c.decodeIfPresent(EngineCustomer.self, forKey: .customer)
        guessName = try? c.decodeIfPresent(String.self, forKey: .guessName)
        amount = try? c.decodeIfPresent(Double.self, forKey: .amount)
        items = (try? c.decodeIfPresent([Item].self, forKey: .items)) ?? []
        held = try? c.decodeIfPresent(Bool.self, forKey: .held)
    }

    var json: [String: Any] {
        [
            "raw": raw, "kind": kind?.rawValue as Any? ?? NSNull(), "sure": sure, "firm": firm, "intent": intent,
            "customer": customer?.json as Any? ?? NSNull(), "guessName": guessName as Any? ?? NSNull(),
            "amount": amount as Any? ?? NSNull(), "items": items.map(\.json),
        ]
    }
}

/// One stack of identical notes or coins (src/cash.js DENOMS + count).
struct CashStack: Decodable, Hashable, Sendable, Identifiable {
    var v: Int
    var kind: String
    var mm: Double
    var fill: String
    var ink: String
    var n: Int

    var id: Int { v }
    var isNote: Bool { kind == "note" }

    enum CodingKeys: String, CodingKey { case v, kind, mm, fill, ink, n }
    init(v: Int, kind: String, mm: Double, fill: String, ink: String, n: Int) {
        self.v = v; self.kind = kind; self.mm = mm; self.fill = fill; self.ink = ink; self.n = n
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        v = Int(try c.decode(Double.self, forKey: .v))
        kind = try c.decode(String.self, forKey: .kind)
        mm = try c.decode(Double.self, forKey: .mm)
        fill = try c.decode(String.self, forKey: .fill)
        ink = try c.decode(String.self, forKey: .ink)
        n = Int(try c.decodeIfPresent(Double.self, forKey: .n) ?? 1)
    }
}

struct CashSplit: Decodable, Sendable {
    var stacks: [CashStack]
    var paise: Int
    var pieces: Int

    static let empty = CashSplit(stacks: [], paise: 0, pieces: 0)

    init(stacks: [CashStack], paise: Int, pieces: Int) { self.stacks = stacks; self.paise = paise; self.pieces = pieces }
    enum CodingKeys: String, CodingKey { case stacks, paise, pieces }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        stacks = try c.decode([CashStack].self, forKey: .stacks)
        paise = Int(try c.decodeIfPresent(Double.self, forKey: .paise) ?? 0)
        pieces = Int(try c.decodeIfPresent(Double.self, forKey: .pieces) ?? 0)
    }
}

/// An entry category (src/categories.js).
struct CategoryDef: Decodable, Hashable, Sendable, Identifiable {
    var id: String
    var icon: String
    var color: String
    var label: [String: String]

    func title(_ lang: Lang) -> String { label[lang.rawValue] ?? label["en"] ?? id }
}

/// A seed entry as the engine makes it (src/ledger.js seedEntries).
struct EngineEntry: Decodable, Sendable {
    var id: String
    var customerId: String
    var type: EntryKind
    var amount: Double
    var items: [Item]?
    var note: String?
    var raw: String?
    var at: String
    var cat: String?
}

/// Indian rupee formatting, the same as `inr()` in src/ledger.js: ₹1,20,000.5
enum Money {
    static func inr(_ value: Double) -> String { "₹" + plain(value) }

    /// Indian digit grouping with up to two decimals and no currency sign.
    static func plain(_ value: Double) -> String {
        value.formatted(.number.locale(Locale(identifier: "en_IN")).precision(.fractionLength(0...2)))
    }
}
