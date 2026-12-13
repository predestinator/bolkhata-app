import Foundation

// Accuracy (docs/CONTRACTS-v8.md): when online, the AI listener's words are the sentence; the rule engine reads them
// first. When its reading is not complete and firm, or the AI listener and the phone heard different names or numbers,
// the server reads the sentence too (POST /api/parse) and its reading is used when it is surer. Pure, so the rule is
// tested without a network.

/// The body of POST /api/parse, within the server's limits. No phone numbers, no UPI ID, no photos.
struct ParseRequest: Encodable, Equatable, Sendable {
    struct Person: Encodable, Equatable, Sendable {
        var id: String
        var name: String
        var nameDev: String?
        var no: Int
    }

    struct Dish: Encodable, Equatable, Sendable {
        var id: String
        var name: String
    }

    var text: String
    var english: String?
    var lang: String
    var business: String
    var customers: [Person]
    var menu: [Dish]

    static let maxChars = 500, maxCustomers = 300, maxMenu = 200, nameChars = 64

    init(text: String, english: String?, lang: Lang, business: Business, customers: [Person], menu: [Dish]) {
        func clip(_ s: String, _ n: Int) -> String { String(s.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(n)) }
        let said = clip(text, Self.maxChars)
        let inEnglish = clip(english ?? "", Self.maxChars)
        var people: [Person] = []
        for p in customers where !p.id.isEmpty && p.id.count <= 64 && people.count < Self.maxCustomers {
            let name = clip(p.name, Self.nameChars)
            let dev = clip(p.nameDev ?? "", Self.nameChars)
            guard !name.isEmpty || !dev.isEmpty else { continue }
            people.append(Person(id: p.id, name: name.isEmpty ? dev : name, nameDev: dev.isEmpty ? nil : dev, no: p.no))
        }
        var dishes: [Dish] = []
        for d in menu where !d.id.isEmpty && d.id.count <= 64 && dishes.count < Self.maxMenu {
            let name = clip(d.name, Self.nameChars)
            if !name.isEmpty { dishes.append(Dish(id: d.id, name: name)) }
        }
        self.text = said
        self.english = inEnglish.isEmpty || inEnglish == said ? nil : inEnglish
        self.lang = lang.rawValue
        self.business = business.rawValue
        self.customers = people
        self.menu = dishes
    }
}

/// POST /api/parse: the sentence as the server's AI read it. Checked like the server's schema: anything malformed is
/// dropped rather than trusted.
struct ParseReading: Decodable, Equatable, Sendable {
    var intent: Intent
    var kind: EntryKind?
    var customerId: String?
    var newName: String?
    var amount: Double?
    var items: [Item]
    var lines: [ParsedOrder.Line]
    /// "today", "week" or "month".
    var period: String?
    /// 0...1.
    var confidence: Double

    init(intent: Intent, kind: EntryKind? = nil, customerId: String? = nil, newName: String? = nil, amount: Double? = nil, items: [Item] = [],
         lines: [ParsedOrder.Line] = [], period: String? = nil, confidence: Double) {
        self.intent = intent
        self.kind = kind
        self.customerId = customerId
        self.newName = newName
        self.amount = amount
        self.items = items
        self.lines = lines
        self.period = period
        self.confidence = confidence
    }

    enum CodingKeys: String, CodingKey { case intent, kind, customerId, newName, amount, items, lines, period, confidence }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        intent = (try? c.decodeIfPresent(Intent.self, forKey: .intent)) ?? .unknown
        let kindName: String? = (try? c.decodeIfPresent(String.self, forKey: .kind)) ?? nil
        kind = kindName.flatMap(EntryKind.init(rawValue:))
        let id: String? = (try? c.decodeIfPresent(String.self, forKey: .customerId)) ?? nil
        let number: Int? = (try? c.decodeIfPresent(Int.self, forKey: .customerId)) ?? nil
        customerId = id ?? number.map(String.init)
        let name: String? = (try? c.decodeIfPresent(String.self, forKey: .newName)) ?? nil
        newName = name.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 }
        let value: Double? = (try? c.decodeIfPresent(Double.self, forKey: .amount)) ?? nil
        amount = value.flatMap { $0.isFinite && $0 > 0 ? $0 : nil }
        items = ((try? c.decodeIfPresent([Item].self, forKey: .items)) ?? nil)?.filter { !$0.name.isEmpty } ?? []
        lines = ((try? c.decodeIfPresent([ParsedOrder.Line].self, forKey: .lines)) ?? nil)?.filter { $0.qty > 0 && $0.qty.isFinite } ?? []
        let p: String? = (try? c.decodeIfPresent(String.self, forKey: .period)) ?? nil
        period = p.flatMap { ["today", "week", "month"].contains($0) ? $0 : nil }
        let conf: Double = ((try? c.decodeIfPresent(Double.self, forKey: .confidence)) ?? nil) ?? 0
        confidence = conf.isFinite ? min(1, max(0, conf)) : 0
    }
}

/// When to ask the server, and whose reading counts.
enum ParseMerge {
    /// What a sentence names: the customer and the amount, as the rules read it.
    struct Glance: Equatable, Sendable {
        var customerId: String?
        var amount: Double?
    }

    /// The rules' reading of the sentence, in brief.
    struct Rules: Equatable, Sendable {
        var intent: Intent
        /// Entries: a customer (or a new name) and an amount. Orders: dishes. New customers: a name.
        var complete: Bool
        /// The kind was said in so many words (or pinned).
        var firm: Bool
    }

    /// The AI listener and the phone heard different names or numbers: both named a customer, or both an amount, and
    /// not the same one. (One hearing a number the other missed is not a disagreement: the phone's words lag.)
    static func disagree(_ a: Glance, _ b: Glance) -> Bool {
        let names = a.customerId != nil && b.customerId != nil && a.customerId != b.customerId
        let numbers = a.amount != nil && b.amount != nil && a.amount != b.amount
        return names || numbers
    }

    /// How sure the rules are of their reading, 0...1. A disagreement between the two hearings caps it.
    static func confidence(_ r: Rules, disagree: Bool) -> Double {
        let base: Double
        switch r.intent {
        case .unknown: base = 0.1
        case .entry, .order: base = r.complete ? (r.firm ? 0.9 : 0.75) : 0.45
        case .register: base = r.complete ? 0.85 : 0.4
        default: base = 0.9
        }
        return disagree ? min(base, 0.6) : base
    }

    /// Ask the server only when it can help: two words or more, and the rules' reading is unfinished or unsure, or the
    /// two hearings disagree. Questions and commands the rules read in full are left alone.
    static func shouldAsk(_ r: Rules, disagree: Bool, words: Int) -> Bool {
        guard words >= 2 else { return false }
        if disagree { return true }
        switch r.intent {
        case .entry, .order, .register: return !(r.complete && r.firm)
        case .unknown: return true
        default: return false
        }
    }

    /// The server's reading when it is surer than the rules' and usable; nil to keep the rules' reading. Ids that are not
    /// in the book or on the menu are dropped (the model may only pick from the lists it was given).
    static func pick(rules: Double, ai: ParseReading?, knows: (String) -> Bool, menu: Set<String>) -> ParseReading? {
        guard var ai, ai.intent != .unknown, ai.confidence > rules else { return nil }
        if let id = ai.customerId, !knows(id) { ai.customerId = nil }
        ai.lines = ai.lines.filter { menu.contains($0.itemId) }
        switch ai.intent {
        case .entry where ai.customerId == nil && ai.newName == nil && ai.amount == nil:
            return nil
        case .order where ai.lines.isEmpty:
            return nil
        case .balance, .remind:
            // About one customer: without a known one there is nothing to show.
            return ai.customerId == nil && ai.newName == nil ? nil : ai
        default:
            return ai
        }
    }
}
