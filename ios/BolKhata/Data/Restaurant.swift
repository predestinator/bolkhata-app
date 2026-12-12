import Foundation
import SwiftData

// Restaurant mode (docs/CONTRACTS-v6.md): the menu and the orders, in the web app's JSON shapes so backups and the demo
// book cross over unchanged. Value types for the logic (pure, tested), SwiftData records for storage.

/// One dish on the menu (src/menu.js item): its name in each language, other spellings, price, course and tags.
struct MenuItem: Codable, Equatable, Identifiable, Sendable {
    /// Courses in the order a menu card lists them (src/ui.js COURSES).
    static let courses = ["starter", "snack", "main", "bread", "rice", "dessert", "drink"]

    var id: String
    /// Language code -> name. A backup may carry a single name; it reads as English.
    var name: [String: String]
    var aliases: [String] = []
    var price: Double
    var course: String = "main"
    /// 'veg' | 'nonveg' | 'spicy' | 'sweet' | ...
    var tags: [String] = []

    init(id: String, name: [String: String], aliases: [String] = [], price: Double, course: String = "main", tags: [String] = []) {
        self.id = id; self.name = name; self.aliases = aliases; self.price = price; self.course = course; self.tags = tags
    }

    enum CodingKeys: String, CodingKey { case id, name, aliases, price, course, tags }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        if let one = try? c.decode(String.self, forKey: .name) { name = ["en": one] }
        else { name = (try? c.decodeIfPresent([String: String].self, forKey: .name)) ?? [:] }
        aliases = (try? c.decodeIfPresent([String].self, forKey: .aliases)) ?? []
        price = (try? c.decodeIfPresent(Double.self, forKey: .price)) ?? 0
        course = (try? c.decodeIfPresent(String.self, forKey: .course)) ?? "main"
        tags = (try? c.decodeIfPresent([String].self, forKey: .tags)) ?? []
    }

    /// The Indian food mark: everything is veg unless tagged non-veg (src/ui.js isVeg).
    var isVeg: Bool { !tags.contains("nonveg") }

    /// The course to list it under; an unknown course lists with the mains.
    var listedCourse: String { Self.courses.contains(course) ? course : "main" }

    /// itemName in src/menu.js: the name in `lang`, else English, else any name, else the id.
    func title(_ lang: Lang) -> String {
        if let n = name[lang.rawValue], !n.isEmpty { return n }
        if let n = name["en"], !n.isEmpty { return n }
        return name.keys.sorted().compactMap { name[$0] }.first { !$0.isEmpty } ?? id
    }

    var json: [String: Any] { ["id": id, "name": name, "aliases": aliases, "price": price, "course": course, "tags": tags] }
}

/// One dish on an order, at the price it was ordered at (a later menu change leaves old bills as they were).
struct OrderLine: Codable, Equatable, Sendable {
    var itemId: String
    var qty: Double
    var price: Double

    var json: [String: Any] { ["itemId": itemId, "qty": qty, "price": price] }
}

/// A restaurant order (src/orders.js): the ticket that fills while a customer orders.
struct Order: Codable, Equatable, Identifiable, Sendable {
    enum Status: String, Codable, Sendable { case open, paid, khata }

    var id: String
    var at: Date
    var table: Int?
    var lines: [OrderLine] = []
    var total: Double = 0
    var status: Status = .open
    var customerId: String?
    /// "cash" or "upi" once paid.
    var paidBy: String?
    var paidAt: Date?
    /// The credit entry written when the order went on a customer's khata.
    var entryId: String?

    init(id: String, at: Date, table: Int? = nil, lines: [OrderLine] = [], total: Double = 0, status: Status = .open, customerId: String? = nil,
         paidBy: String? = nil, paidAt: Date? = nil, entryId: String? = nil) {
        self.id = id; self.at = at; self.table = table; self.lines = lines; self.total = total; self.status = status
        self.customerId = customerId; self.paidBy = paidBy; self.paidAt = paidAt; self.entryId = entryId
    }

    enum CodingKeys: String, CodingKey { case id, at, table, lines, total, status, customerId, paidBy, paidAt, entryId }

    /// Dates cross as ISO 8601 strings, as JavaScript writes them.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        guard let at = ISODate.parse(try c.decode(String.self, forKey: .at)) else {
            throw DecodingError.dataCorruptedError(forKey: .at, in: c, debugDescription: "bad date")
        }
        self.at = at
        table = (try? c.decodeIfPresent(Double.self, forKey: .table)).flatMap { $0.isFinite && $0 >= 1 && $0 < 1000 ? Int($0) : nil }
        lines = (try? c.decodeIfPresent([OrderLine].self, forKey: .lines)) ?? []
        total = (try? c.decodeIfPresent(Double.self, forKey: .total)) ?? OrderBook.linesTotal(lines)
        status = (try? c.decodeIfPresent(Status.self, forKey: .status)) ?? .open
        customerId = try? c.decodeIfPresent(String.self, forKey: .customerId)
        paidBy = try? c.decodeIfPresent(String.self, forKey: .paidBy)
        paidAt = (try? c.decodeIfPresent(String.self, forKey: .paidAt)).flatMap { ISODate.parse($0) }
        entryId = try? c.decodeIfPresent(String.self, forKey: .entryId)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(ISODate.string(at), forKey: .at)
        try c.encode(table, forKey: .table)
        try c.encode(lines, forKey: .lines)
        try c.encode(total, forKey: .total)
        try c.encode(status, forKey: .status)
        try c.encode(customerId, forKey: .customerId)
        try c.encodeIfPresent(paidBy, forKey: .paidBy)
        try c.encodeIfPresent(paidAt.map(ISODate.string), forKey: .paidAt)
        try c.encodeIfPresent(entryId, forKey: .entryId)
    }

    /// The order in the web app's JSON shape (backups).
    var json: [String: Any] {
        var o: [String: Any] = ["id": id, "at": ISODate.string(at), "table": table as Any? ?? NSNull(), "lines": lines.map(\.json), "total": total,
                                "status": status.rawValue, "customerId": customerId as Any? ?? NSNull()]
        if let paidBy { o["paidBy"] = paidBy }
        if let paidAt { o["paidAt"] = ISODate.string(paidAt) }
        if let entryId { o["entryId"] = entryId }
        return o
    }
}

/// Pure functions over orders, the same as src/orders.js.
enum OrderBook {
    static func round2(_ n: Double) -> Double { (n * 100).rounded() / 100 }

    /// Sum of quantity × price over the lines, in rupees.
    static func linesTotal(_ lines: [OrderLine]) -> Double { round2(lines.reduce(0) { $0 + $1.qty * $1.price }) }

    /// A new, empty, open order.
    static func new(now: Date = .now, table: Int? = nil) -> Order {
        var o = Order(id: Ledger.makeId("o", now: now), at: now)
        setTable(table, on: &o)
        return o
    }

    /// Adds dishes to an open order: the same dish adds to its line. Unknown dishes and quantities under one are skipped;
    /// a half portion rounds up to one, as Math.round does.
    static func add(_ lines: [(itemId: String, qty: Double)], to o: inout Order, menu: [MenuItem]) {
        guard o.status == .open else { return }
        for (itemId, qty) in lines {
            let n = (qty.isFinite ? qty : 0).rounded(.toNearestOrAwayFromZero)
            guard let m = menu.first(where: { $0.id == itemId }), n >= 1 else { continue }
            if let i = o.lines.firstIndex(where: { $0.itemId == itemId }) { o.lines[i].qty += n }
            else { o.lines.append(OrderLine(itemId: itemId, qty: n, price: m.price)) }
        }
        o.total = linesTotal(o.lines)
    }

    /// Sets one dish's quantity; zero takes the line off.
    static func setQty(_ qty: Double, of itemId: String, on o: inout Order, menu: [MenuItem]) {
        guard o.status == .open else { return }
        let n = max(0, (qty.isFinite ? qty : 0).rounded(.toNearestOrAwayFromZero))
        guard let i = o.lines.firstIndex(where: { $0.itemId == itemId }) else {
            if n > 0 { add([(itemId, n)], to: &o, menu: menu) }
            return
        }
        if n > 0 { o.lines[i].qty = n } else { o.lines.remove(at: i) }
        o.total = linesTotal(o.lines)
    }

    static func setTable(_ table: Int?, on o: inout Order) {
        guard let table, (1...999).contains(table) else { o.table = nil; return }
        o.table = table
    }

    /// Paid at the counter, in cash or by UPI. False when the order is not open or has no dishes.
    @discardableResult
    static func pay(_ o: inout Order, by how: String, now: Date = .now) -> Bool {
        guard o.status == .open, !o.lines.isEmpty else { return false }
        o.status = .paid
        o.paidBy = how == "upi" ? "upi" : "cash"
        o.paidAt = now
        return true
    }

    /// Whether the order can go on a customer's khata: open, with dishes, and a total above zero.
    static func canKhata(_ o: Order) -> Bool { o.status == .open && !o.lines.isEmpty && o.total > 0 }

    /// "2 Masala Dosa, 1 Filter Coffee".
    static func summary(_ o: Order, name: (String) -> String) -> String {
        o.lines.map { "\(Money.plain($0.qty)) \(name($0.itemId))" }.joined(separator: ", ")
    }

    /// The day's orders, newest first.
    static func on(_ day: Date, in orders: [Order], calendar: Calendar = .current) -> [Order] {
        orders.filter { calendar.isDate($0.at, inSameDayAs: day) }.sorted { $0.at > $1.at }
    }

    /// The order's number on its day: 1 for the first order of the day, like a kitchen ticket counter.
    static func number(of o: Order, in orders: [Order], calendar: Calendar = .current) -> Int {
        orders.filter { calendar.isDate($0.at, inSameDayAs: o.at) && $0.at <= o.at }.count
    }

    /// Open orders first, then the settled ones, each newest first (the home list).
    static func homeOrder(_ list: [Order]) -> [Order] {
        list.filter { $0.status == .open } + list.filter { $0.status != .open }
    }
}

// MARK: - Storage

/// A dish on the menu, stored. `position` keeps the menu's order.
@Model
final class MenuItemRecord {
    @Attribute(.unique) var id: String = ""
    var position: Int = 0
    var price: Double = 0
    var course: String = "main"
    /// [lang: name] as JSON.
    var namesJSON: Data = Data()
    var aliasesJSON: Data?
    var tagsJSON: Data?

    init(_ item: MenuItem, position: Int) {
        id = item.id
        self.position = position
        update(item)
    }

    func update(_ item: MenuItem) {
        price = item.price
        course = item.course
        namesJSON = (try? JSONEncoder().encode(item.name)) ?? Data()
        aliasesJSON = item.aliases.isEmpty ? nil : try? JSONEncoder().encode(item.aliases)
        tagsJSON = item.tags.isEmpty ? nil : try? JSONEncoder().encode(item.tags)
    }

    var item: MenuItem {
        let decode = { (d: Data?) -> [String] in d.flatMap { try? JSONDecoder().decode([String].self, from: $0) } ?? [] }
        return MenuItem(id: id, name: (try? JSONDecoder().decode([String: String].self, from: namesJSON)) ?? [:], aliases: decode(aliasesJSON),
                        price: price, course: course, tags: decode(tagsJSON))
    }
}

/// An order, stored. Lines are JSON, as an entry's items are.
@Model
final class OrderRecord {
    @Attribute(.unique) var id: String = ""
    var at: Date = Date.distantPast
    var table: Int?
    var linesJSON: Data?
    var total: Double = 0
    var status: String = "open"
    var customerId: String?
    var paidBy: String?
    var paidAt: Date?
    var entryId: String?

    init(_ o: Order) {
        id = o.id
        update(o)
    }

    func update(_ o: Order) {
        at = o.at
        table = o.table
        linesJSON = o.lines.isEmpty ? nil : try? JSONEncoder().encode(o.lines)
        total = o.total
        status = o.status.rawValue
        customerId = o.customerId
        paidBy = o.paidBy
        paidAt = o.paidAt
        entryId = o.entryId
    }

    var order: Order {
        let lines = linesJSON.flatMap { try? JSONDecoder().decode([OrderLine].self, from: $0) } ?? []
        return Order(id: id, at: at, table: table, lines: lines, total: total, status: Order.Status(rawValue: status) ?? .open,
                     customerId: customerId, paidBy: paidBy, paidAt: paidAt, entryId: entryId)
    }
}

extension Ledger {
    /// The menu in its order.
    func menu() -> [MenuItem] {
        ((try? context.fetch(FetchDescriptor<MenuItemRecord>(sortBy: [SortDescriptor(\.position)]))) ?? []).map(\.item)
    }

    /// Stores the whole menu as given: changed dishes are updated, new ones added, missing ones removed.
    func replaceMenu(_ items: [MenuItem]) {
        let records = (try? context.fetch(FetchDescriptor<MenuItemRecord>())) ?? []
        var byId = Dictionary(records.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        for (i, item) in items.enumerated() {
            if let r = byId.removeValue(forKey: item.id) {
                r.position = i
                r.update(item)
            } else {
                context.insert(MenuItemRecord(item, position: i))
            }
        }
        for r in byId.values { context.delete(r) }
        save()
    }

    /// Every order, oldest first.
    func orders() -> [Order] {
        ((try? context.fetch(FetchDescriptor<OrderRecord>(sortBy: [SortDescriptor(\.at)]))) ?? []).map(\.order)
    }

    private func orderRecord(id: String) -> OrderRecord? {
        var d = FetchDescriptor<OrderRecord>(predicate: #Predicate { $0.id == id })
        d.fetchLimit = 1
        return try? context.fetch(d).first
    }

    /// Adds or updates one order.
    func save(order o: Order) {
        if let r = orderRecord(id: o.id) { r.update(o) } else { context.insert(OrderRecord(o)) }
        save()
    }

    func delete(orderId: String) {
        if let r = orderRecord(id: orderId) { context.delete(r) }
        save()
    }
}
