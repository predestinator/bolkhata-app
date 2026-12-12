import Foundation
import SwiftData
import os

/// Reads and writes the book. All writes go through here so the engine's customer list stays in step.
@MainActor
final class Ledger {
    nonisolated static let maxNumber = 999

    let context: ModelContext
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "ledger")
    /// Called after customers change, so the engine can match names against the new list.
    var onCustomersChanged: (() -> Void)?

    init(context: ModelContext) {
        self.context = context
    }

    // MARK: - Reading

    func customers() -> [Customer] {
        (try? context.fetch(FetchDescriptor<Customer>(sortBy: [SortDescriptor(\.no)]))) ?? []
    }

    func customer(id: String) -> Customer? {
        var d = FetchDescriptor<Customer>(predicate: #Predicate { $0.id == id })
        d.fetchLimit = 1
        return try? context.fetch(d).first
    }

    func customer(no: Int) -> Customer? {
        var d = FetchDescriptor<Customer>(predicate: #Predicate { $0.no == no })
        d.fetchLimit = 1
        return try? context.fetch(d).first
    }

    func entries() -> [LedgerEntry] {
        (try? context.fetch(FetchDescriptor<LedgerEntry>(sortBy: [SortDescriptor(\.at, order: .reverse)]))) ?? []
    }

    func entry(id: String) -> LedgerEntry? {
        var d = FetchDescriptor<LedgerEntry>(predicate: #Predicate { $0.id == id })
        d.fetchLimit = 1
        return try? context.fetch(d).first
    }

    /// Lowest free number 1…999, or nil when the book is full.
    func nextNumber() -> Int? {
        let used = Set(customers().map(\.no))
        return (1...Self.maxNumber).first { !used.contains($0) }
    }

    func profile() -> ShopProfile {
        if let p = try? context.fetch(FetchDescriptor<ShopProfile>()).first {
            adoptShopPhone(p)
            return p
        }
        let p = ShopProfile()
        context.insert(p)
        save()
        return p
    }

    /// A web backup restored before the shop phone had its own field left it in `extraSettings`; move it across once,
    /// so the next export does not overwrite it with an empty field.
    private func adoptShopPhone(_ p: ShopProfile) {
        guard let extra = p.extraSettings,
              var settings = (try? JSONSerialization.jsonObject(with: extra)) as? [String: Any],
              settings["phone"] != nil
        else { return }
        let phone = settings.removeValue(forKey: "phone")
        if p.phone.isEmpty, let s = phone as? String { p.phone = s }
        p.extraSettings = settings.isEmpty ? nil : try? JSONSerialization.data(withJSONObject: settings)
        save()
    }

    func totals(from: Date, to: Date) -> (credit: Double, payment: Double, count: Int) {
        let d = FetchDescriptor<LedgerEntry>(predicate: #Predicate { $0.at >= from && $0.at < to })
        let list = (try? context.fetch(d)) ?? []
        return list.reduce(into: (credit: 0.0, payment: 0.0, count: 0)) { acc, e in
            acc.count += 1
            if e.entryKind == .credit { acc.credit += e.amount } else { acc.payment += e.amount }
        }
    }

    /// Customers who owe something, biggest first.
    func dues() -> [(Customer, Double)] {
        customers().map { ($0, $0.balance) }.filter { $0.1 > 0 }.sorted { $0.1 > $1.1 }
    }

    // MARK: - Writing

    enum LedgerError: LocalizedError {
        case full
        var errorDescription: String? { "Customer list is full (999)" }
    }

    @discardableResult
    func addCustomer(name: String, nameDev: String?, phone: String = "", lang: Lang, photo: Data? = nil) throws -> Customer {
        guard let no = nextNumber() else { throw LedgerError.full }
        let digits = phone.filter(\.isNumber)
        let c = Customer(id: Self.makeId("c"), no: no, name: name, nameDev: nameDev, phone: String(digits.suffix(10)), lang: lang.rawValue, photo: photo)
        context.insert(c)
        save()
        onCustomersChanged?()
        return c
    }

    @discardableResult
    func addEntry(customer: Customer, kind: EntryKind, amount: Double, items: [Item], note: String, raw: String, cat: String, at: Date = .now,
                  orderId: String? = nil) -> LedgerEntry {
        let e = LedgerEntry(id: Self.makeId("e"), kind: kind, amount: (amount * 100).rounded() / 100, note: note, raw: raw, cat: cat, at: at, items: items,
                            orderId: orderId)
        context.insert(e)
        e.customer = customer
        save()
        return e
    }

    /// Sets a customer's face photo (a small square JPEG from Photo.faceJPEG), or removes it with nil.
    /// Returns false when there is no such customer.
    @discardableResult
    func setPhoto(customerId: String, data: Data?) -> Bool {
        guard let c = customer(id: customerId) else { return false }
        c.photo = data
        save()
        return true
    }

    func delete(entryIds: [String]) {
        for id in entryIds { if let e = entry(id: id) { context.delete(e) } }
        save()
    }

    func delete(customer: Customer) {
        context.delete(customer)
        save()
        onCustomersChanged?()
    }

    /// Every customer, entry, order and dish. Object by object: a batch delete left stored orders behind (seen on CI,
    /// where each "Start fresh" kept the orders of the launch before), and the book is small enough for this to be quick.
    func eraseAll() {
        do {
            for o in try context.fetch(FetchDescriptor<OrderRecord>()) { context.delete(o) }
            for m in try context.fetch(FetchDescriptor<MenuItemRecord>()) { context.delete(m) }
            for e in try context.fetch(FetchDescriptor<LedgerEntry>()) { context.delete(e) }
            for c in try context.fetch(FetchDescriptor<Customer>()) { context.delete(c) }
        } catch {
            log.error("erase failed: \(error.localizedDescription, privacy: .public)")
        }
        save()
        onCustomersChanged?()
    }

    /// Adds the web app's demo shop (seven customers and a month of entries). Only on request.
    func seedDemo(engine: Engine, now: Date = .now) {
        let existing = Set(customers().map(\.id))
        var byId: [String: Customer] = [:]
        for c in customers() { byId[c.id] = c }
        for s in engine.seedCustomers() where !existing.contains(s.id) {
            let taken = customer(no: s.no) != nil
            guard let no = taken ? nextNumber() : s.no else { break }
            let c = Customer(id: s.id, no: no, name: s.name, nameDev: s.nameDev, phone: s.phone ?? "", lang: s.lang ?? "hi")
            context.insert(c)
            byId[s.id] = c
        }
        save()
        for e in engine.seedEntries(now: now) where entry(id: e.id) == nil {
            guard let c = byId[e.customerId], let at = ISODate.parse(e.at) else { continue }
            let entry = LedgerEntry(id: e.id, kind: e.type, amount: e.amount, note: e.note ?? "", raw: e.raw ?? "", cat: e.cat ?? "other", at: at, items: e.items ?? [])
            context.insert(entry)
            entry.customer = c
        }
        save()
        onCustomersChanged?()
    }

    /// Writes a whole demo book (src/demo.js demoState) into an empty ledger: customers, entries, the menu and orders.
    func seed(_ book: DemoBook) {
        var byId: [String: Customer] = [:]
        for s in book.customers {
            let c = Customer(id: s.id, no: s.no, name: s.name, nameDev: s.nameDev, phone: s.phone ?? "", lang: s.lang ?? "hi")
            context.insert(c)
            byId[s.id] = c
        }
        for e in book.entries {
            guard let c = byId[e.customerId], let at = ISODate.parse(e.at) else { continue }
            let entry = LedgerEntry(id: e.id, kind: e.type, amount: e.amount, note: e.note ?? "", raw: e.raw ?? "", cat: e.cat ?? "other", at: at,
                                    items: e.items ?? [], orderId: e.orderId)
            context.insert(entry)
            entry.customer = c
        }
        for (i, item) in book.menu.enumerated() { context.insert(MenuItemRecord(item, position: i)) }
        for o in book.orders { context.insert(OrderRecord(o)) }
        save()
        onCustomersChanged?()
    }

    func save() {
        do { try context.save() } catch { log.error("save failed: \(error.localizedDescription, privacy: .public)") }
    }

    /// Ids in the web app's style: a prefix, the time in base 36 and a few random characters.
    nonisolated static func makeId(_ prefix: String, now: Date = .now) -> String {
        let ms = Int(now.timeIntervalSince1970 * 1000)
        let alphabet = Array("0123456789abcdefghijklmnopqrstuvwxyz")
        let tail = String((0..<4).map { _ in alphabet.randomElement()! })
        return prefix + String(ms, radix: 36) + tail
    }
}

/// ISO 8601 dates as the web app writes them ("2026-12-12T10:00:00.000Z").
enum ISODate {
    static func parse(_ s: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = withFraction.date(from: s) { return d }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: s)
    }

    static func string(_ d: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: d)
    }
}
