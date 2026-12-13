import Foundation

// Lang lives in Lang.swift.

enum EntryKind: String, Codable, Sendable, CaseIterable {
    case credit, payment

    var toggled: EntryKind { self == .credit ? .payment : .credit }
}

/// What a sentence is about while it is still being spoken (see src/deal.js KINDS).
enum DealKind: String, Codable, Sendable {
    case credit, payment, register, balance, remind, undo, period, close, dues, open, confirm, cancel
    /// A restaurant order being spoken (dishes, a table, "bas").
    case order
    /// A question no command answers (v7): the answer goes to the top half, no card.
    case question
}

/// Intents returned by `interpret` (src/commands.js).
enum Intent: String, Codable, Sendable {
    case confirm, cancel, register, entry, balance, open, remind, undo, period, close, calendar, dues, home, help, notfound, unknown
    /// A restaurant order (only when the business is a restaurant and a menu is given).
    case order
    /// A question no command answers (v7, src/commands.js): `text` carries it for POST /api/ask.
    case question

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

    init(key: String, name: String, qty: Double?, unit: String?) {
        self.key = key; self.name = name; self.qty = qty; self.unit = unit
    }

    enum CodingKeys: String, CodingKey { case key, name, qty, unit }

    /// Tolerant: the web app writes the dishes of an order put on khata as { name, qty, unit } with no key.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = (try? c.decodeIfPresent(String.self, forKey: .name)) ?? ""
        key = (try? c.decodeIfPresent(String.self, forKey: .key)) ?? name
        qty = try? c.decodeIfPresent(Double.self, forKey: .qty)
        unit = try? c.decodeIfPresent(String.self, forKey: .unit)
    }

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
    /// The question as asked (intent `question`).
    var text: String?

    enum CodingKeys: String, CodingKey {
        case intent, raw, lang, customer, guessName, guessDev, type, amount, items, missing, no, period, name, nameDev, phone, entry, text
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
        text = try? c.decodeIfPresent(String.self, forKey: .text)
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
    /// The language the words read as (hi / mr / en from the words, or a script of its own).
    var lang: String?

    enum CodingKeys: String, CodingKey { case raw, kind, sure, firm, intent, customer, guessName, amount, items, held, lang }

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
        lang = try? c.decodeIfPresent(String.self, forKey: .lang)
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

/// An entry as the engine sees it: seed entries come out of src/ledger.js seedEntries in this shape, and the book's
/// entries go into dayEnd in it.
struct EngineEntry: Decodable, Sendable {
    var id: String
    var customerId: String
    var type: EntryKind
    var amount: Double
    var items: [Item]?
    var note: String?
    var raw: String?
    /// ISO 8601 in UTC, as JavaScript's toISOString writes it.
    var at: String
    var cat: String?
    /// The restaurant order this credit entry was written for (an order put on a customer's khata).
    var orderId: String? = nil

    /// "2026-12-12T10:00:00.000Z". A value type, so the whole book can be written without a formatter per entry.
    static let isoStyle = Date.ISO8601FormatStyle(includingFractionalSeconds: true)

    var json: [String: Any] {
        ["id": id, "customerId": customerId, "type": type.rawValue, "amount": amount, "items": (items ?? []).map(\.json),
         "note": note ?? "", "raw": raw ?? "", "at": at, "cat": cat ?? "other", "orderId": orderId as Any? ?? NSNull()]
    }
}

/// The close of one day (src/ledger.js dayEnd): credit given and money received, the change in dues, who paid,
/// who took the most credit, and what is owed at the close. The same JSON object the web app's receipt reads.
struct DayEnd: Decodable, Equatable, Sendable {
    /// Total and number of entries on one side of the day.
    struct Side: Decodable, Equatable, Sendable {
        var total: Double
        var count: Int

        var json: [String: Any] { ["total": total, "count": count] }
    }

    /// One customer's part in the day: what they paid, or what they took on credit.
    struct Person: Decodable, Equatable, Sendable, Identifiable {
        var id: String
        /// nil when the entry's customer is no longer in the book.
        var no: Int?
        var name: String
        var nameDev: String?
        var amount: Double
        var count: Int

        var json: [String: Any] {
            ["id": id, "no": no as Any? ?? NSNull(), "name": name, "nameDev": nameDev as Any? ?? NSNull(), "amount": amount, "count": count]
        }

        /// The Devanagari spelling for Hindi and Marathi, else the Latin one (see Lang.usesDevanagari).
        func displayName(_ l: Lang) -> String { !l.usesDevanagari || (nameDev ?? "").isEmpty ? name : (nameDev ?? name) }
    }

    /// The local day, "2026-12-12".
    var date: String
    var credit: Side
    var payment: Side
    /// Entries made that day, both sides.
    var count: Int
    /// Credit minus payments: positive when dues went up.
    var net: Double
    /// Up to 8, biggest first.
    var payers: [Person]
    var payerCount: Int
    /// Up to 3, biggest first.
    var takers: [Person]
    var takerCount: Int
    /// Everything owed at the end of the day, and by how many customers.
    var due: Double
    var dueCount: Int

    var json: [String: Any] {
        ["date": date, "credit": credit.json, "payment": payment.json, "count": count, "net": net,
         "payers": payers.map(\.json), "payerCount": payerCount, "takers": takers.map(\.json), "takerCount": takerCount,
         "due": due, "dueCount": dueCount]
    }

    /// Noon on the day, for formatting; nil if the date is not "yyyy-mm-dd".
    var day: Date? {
        let parts = date.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
}

/// The receipt's words in one language (src/ledger.js dayEndWords). The engine's `n` and `more` are functions,
/// which do not cross as JSON; L10n.entries and L10n.more say the same thing on this side.
struct DayEndWords: Decodable, Sendable {
    var title: String
    var credit: String
    var paid: String
    var up: String
    var down: String
    var same: String
    var payers: String
    var takers: String
    var due: String
    var cust: String
}

/// Indian rupee formatting, the same as `inr()` in src/ledger.js: ₹1,20,000.5
enum Money {
    static func inr(_ value: Double) -> String { "₹" + plain(value) }

    /// Indian digit grouping with up to two decimals and no currency sign.
    static func plain(_ value: Double) -> String {
        value.formatted(.number.locale(Locale(identifier: "en_IN")).precision(.fractionLength(0...2)))
    }
}
