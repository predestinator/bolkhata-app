import Foundation
import SwiftData
import SwiftUI
import UniformTypeIdentifiers

/// Backups in exactly the web app's JSON shape (src/store.js backupBlob / parseBackup), so a backup made on the
/// web restores on the iPhone and the other way round: { v: 3, customers, entries, menu, orders, settings, photos,
/// exportedAt, app }. Backups from v1 and v2 (no menu, no orders) are read too.
enum Backup {
    /// The version written; readers accept 1 to this.
    static let version = 3

    struct Failure: LocalizedError {
        let reason: String
        var errorDescription: String? { reason }
    }

    struct Parsed {
        var customers: [[String: Any]]
        var entries: [[String: Any]]
        var settings: [String: Any]
        var photos: [String: String]
        var menu: [MenuItem] = []
        var orders: [Order] = []
    }

    // MARK: - Export

    @MainActor
    static func export(ledger: Ledger, profile: ShopProfile) throws -> Data {
        let customers = ledger.customers()
        var photos: [String: String] = [:]
        let cs: [[String: Any]] = customers.map { c in
            if let photo = c.photo { photos[c.id] = "data:image/jpeg;base64," + photo.base64EncodedString() }
            return ["id": c.id, "no": c.no, "name": c.name, "nameDev": c.nameDev as Any? ?? NSNull(), "phone": c.phone, "lang": c.lang,
                    "createdAt": ISODate.string(c.createdAt)]
        }
        let es: [[String: Any]] = ledger.entries().reversed().compactMap { e in
            guard let cid = e.customer?.id else { return nil }
            let items = (e.itemsJSON.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [Any]) ?? []
            var out: [String: Any] = ["id": e.id, "customerId": cid, "type": e.kind, "amount": e.amount, "items": items, "note": e.note, "raw": e.raw,
                                      "at": ISODate.string(e.at), "cat": e.cat]
            if let orderId = e.orderId, !orderId.isEmpty { out["orderId"] = orderId }
            return out
        }
        var settings: [String: Any] = [:]
        if let extra = profile.extraSettings, let dict = try? JSONSerialization.jsonObject(with: extra) as? [String: Any] { settings = dict }
        settings["shop"] = profile.shop
        settings["vpa"] = profile.vpa
        settings["owner"] = profile.owner
        settings["phone"] = profile.phone
        settings["lang"] = profile.lang
        if !profile.defaultLang.isEmpty { settings["defaultLang"] = profile.defaultLang }
        settings["speak"] = profile.speak
        settings["voice"] = profile.voice.rawValue
        settings["autoListen"] = profile.autoListen
        settings["ai"] = profile.ai
        settings["onboarded"] = profile.onboarded
        settings["sound"] = profile.sound
        settings["haptics"] = profile.haptics
        settings["business"] = profile.businessKind.rawValue
        settings["autoSave"] = profile.autoSave
        let root: [String: Any] = ["v": version, "customers": cs, "entries": es, "menu": ledger.menu().map(\.json), "orders": ledger.orders().map(\.json),
                                   "settings": settings, "photos": photos, "exportedAt": ISODate.string(.now), "app": "bolkhata"]
        return try JSONSerialization.data(withJSONObject: root, options: [.prettyPrinted, .sortedKeys])
    }

    // MARK: - Import

    /// JavaScript's Number(x), enough for backup fields.
    private static func number(_ x: Any?) -> Double {
        switch x {
        case let n as NSNumber: return n.doubleValue
        case let s as String:
            let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return t.isEmpty ? 0 : (Double(t) ?? .nan)
        case is NSNull: return 0
        default: return .nan
        }
    }

    private static func string(_ x: Any?) -> String? { x as? String }

    /// Checks and normalises a backup, with the same rules and messages as parseBackup in src/store.js.
    static func parse(_ data: Data) throws -> Parsed {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rawCustomers = obj["customers"] as? [Any], let rawEntries = obj["entries"] as? [Any]
        else { throw Failure(reason: "not a BolKhata backup") }
        if let v = obj["v"], !(v is NSNull) {
            let n = number(v)
            guard n >= 1, n <= Double(version) else { throw Failure(reason: "backup from a newer BolKhata") }
        }
        var nos = Set<Int>(), ids = Set<String>()
        var customers: [[String: Any]] = []
        for (i, any) in rawCustomers.enumerated() {
            let c = any as? [String: Any] ?? [:]
            let no = number(c["no"])
            guard let id = string(c["id"]), !id.isEmpty, !ids.contains(id) else { throw Failure(reason: "customer \(i + 1): bad id") }
            guard no.isFinite, no == no.rounded(), no >= 1, no <= Double(Ledger.maxNumber), !nos.contains(Int(no)) else { throw Failure(reason: "customer \(i + 1): bad number") }
            guard let name = string(c["name"])?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else { throw Failure(reason: "customer \(i + 1): no name") }
            ids.insert(id); nos.insert(Int(no))
            var out: [String: Any] = ["id": id, "no": Int(no), "name": String(name.prefix(80))]
            out["nameDev"] = string(c["nameDev"]).map { String($0.prefix(80)) }
            let phone = (c["phone"].map { "\($0)" } ?? "").filter(\.isASCIIDigit)
            out["phone"] = String(phone.suffix(10))
            let lang = string(c["lang"]) ?? ""
            out["lang"] = Lang(rawValue: lang) != nil ? lang : "hi"
            if let created = c["createdAt"], !(created is NSNull) { out["createdAt"] = "\(created)" }
            customers.append(out)
        }
        var entries: [[String: Any]] = []
        for (i, any) in rawEntries.enumerated() {
            let e = any as? [String: Any] ?? [:]
            let amount = number(e["amount"])
            guard string(e["id"]) != nil, let cid = string(e["customerId"]), ids.contains(cid) else { throw Failure(reason: "entry \(i + 1): unknown customer") }
            guard let type = string(e["type"]), ["credit", "payment"].contains(type) else { throw Failure(reason: "entry \(i + 1): bad type") }
            guard amount > 0, amount.isFinite else { throw Failure(reason: "entry \(i + 1): bad amount") }
            guard let atText = string(e["at"]), let at = ISODate.parse(atText) else { throw Failure(reason: "entry \(i + 1): bad date") }
            var entry: [String: Any] = [
                "id": e["id"] as? String ?? "", "customerId": cid, "type": type, "amount": (amount * 100).rounded() / 100,
                "items": e["items"] as? [Any] ?? [], "note": String((e["note"].map { "\($0)" } ?? "").prefix(200)),
                "raw": String((e["raw"].map { "\($0)" } ?? "").prefix(300)), "at": at, "cat": string(e["cat"]) ?? "other",
            ]
            if let orderId = string(e["orderId"]), !orderId.isEmpty { entry["orderId"] = String(orderId.prefix(60)) }
            entries.append(entry)
        }
        let menu = try parseMenu(obj["menu"])
        let orders = try parseOrders(obj["orders"], customerIds: ids)
        let settings = obj["settings"] as? [String: Any] ?? [:]
        var photos: [String: String] = [:]
        if let p = obj["photos"] as? [String: Any] {
            for (id, url) in p {
                guard ids.contains(id), let s = url as? String else { continue }
                if s.range(of: "^data:image/(png|jpeg|webp);base64,", options: .regularExpression) != nil { photos[id] = s }
            }
        }
        return Parsed(customers: customers, entries: entries, settings: settings, photos: photos, menu: menu, orders: orders)
    }

    /// String(x ?? '').trim().slice(0, n), for ids and names.
    private static func text(_ x: Any?, _ n: Int) -> String {
        let s: String
        switch x {
        case let v as String: s = v
        case let v as NSNumber: s = v.stringValue
        default: s = ""
        }
        return String(s.trimmingCharacters(in: .whitespacesAndNewlines).prefix(n))
    }

    /// A price: a finite number of rupees, zero or more, rounded to paise; nil when it is not one.
    private static func money(_ x: Any?) -> Double? {
        guard x != nil, !(x is NSNull) else { return nil }
        let n = number(x)
        return n.isFinite && n >= 0 ? (n * 100).rounded() / 100 : nil
    }

    /// Menu items, with the rules of parseMenu in src/store.js.
    private static func parseMenu(_ raw: Any?) throws -> [MenuItem] {
        guard let raw, !(raw is NSNull) else { return [] }
        guard let list = raw as? [Any] else { throw Failure(reason: "menu: not a list") }
        var ids = Set<String>()
        func words(_ a: Any?, _ n: Int) -> [String] {
            ((a as? [Any]) ?? []).compactMap { $0 as? String }.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
                .prefix(n).map { text($0, 80) }
        }
        var out: [MenuItem] = []
        for (i, element) in list.enumerated() {
            let m = element as? [String: Any] ?? [:]
            let id = text(m["id"], 60)
            guard !id.isEmpty, !ids.contains(id) else { throw Failure(reason: "menu item \(i + 1): bad id") }
            var names: [String: String] = [:]
            if let one = m["name"] as? String { names = ["en": one] }
            else if let dict = m["name"] as? [String: Any] { for (l, v) in dict { if let s = v as? String { names[l] = s } } }
            names = names.filter { Lang(rawValue: $0.key) != nil && !$0.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.mapValues { text($0, 80) }
            guard !names.isEmpty else { throw Failure(reason: "menu item \(i + 1): no name") }
            guard let price = money(m["price"]) else { throw Failure(reason: "menu item \(i + 1): bad price") }
            ids.insert(id)
            let course = m["course"] as? String ?? ""
            out.append(MenuItem(id: id, name: names, aliases: words(m["aliases"], 60), price: price,
                                course: MenuItem.courses.contains(course) ? course : "main", tags: words(m["tags"], 20)))
        }
        return out
    }

    /// Orders, with the rules of parseOrders in src/store.js: lines keep the price they were ordered at, and an order on
    /// khata names a customer in the backup.
    private static func parseOrders(_ raw: Any?, customerIds: Set<String>) throws -> [Order] {
        guard let raw, !(raw is NSNull) else { return [] }
        guard let list = raw as? [Any] else { throw Failure(reason: "orders: not a list") }
        var ids = Set<String>()
        var out: [Order] = []
        for (i, element) in list.enumerated() {
            let o = element as? [String: Any] ?? [:]
            let id = text(o["id"], 60)
            guard !id.isEmpty, !ids.contains(id) else { throw Failure(reason: "order \(i + 1): bad id") }
            guard let atText = string(o["at"]), let at = ISODate.parse(atText) else { throw Failure(reason: "order \(i + 1): bad date") }
            guard let statusText = string(o["status"]), let status = Order.Status(rawValue: statusText) else { throw Failure(reason: "order \(i + 1): bad status") }
            let cid = text(o["customerId"], 200)
            let customerId: String? = cid.isEmpty ? nil : cid
            if let customerId, !customerIds.contains(customerId) { throw Failure(reason: "order \(i + 1): unknown customer") }
            if status == .khata && customerId == nil { throw Failure(reason: "order \(i + 1): khata without a customer") }
            var lines: [OrderLine] = []
            for (j, rawLine) in ((o["lines"] as? [Any]) ?? []).enumerated() {
                let l = rawLine as? [String: Any] ?? [:]
                let qty = number(l["qty"]), itemId = text(l["itemId"], 60)
                guard !itemId.isEmpty, qty > 0, qty.isFinite, let price = money(l["price"]) else { throw Failure(reason: "order \(i + 1): bad line \(j + 1)") }
                lines.append(OrderLine(itemId: itemId, qty: (qty * 100).rounded() / 100, price: price))
            }
            let tableNumber = o["table"].map { number($0) } ?? .nan
            let table = tableNumber.isFinite && tableNumber == tableNumber.rounded() && tableNumber > 0 && tableNumber < 1000 ? Int(tableNumber) : nil
            ids.insert(id)
            let paidAt = string(o["paidAt"]).flatMap { ISODate.parse($0) }
            let paidBy = string(o["paidBy"]).map { text($0, 20) }
            let entryId = string(o["entryId"]).flatMap { $0.isEmpty ? nil : text($0, 60) }
            out.append(Order(id: id, at: at, table: table, lines: lines, total: OrderBook.linesTotal(lines), status: status, customerId: customerId,
                             paidBy: paidBy, paidAt: paidAt, entryId: entryId))
        }
        return out
    }

    /// Replaces the whole book with a parsed backup.
    @MainActor
    static func restore(_ p: Parsed, ledger: Ledger, profile: ShopProfile) {
        ledger.eraseAll()
        var byId: [String: Customer] = [:]
        for c in p.customers {
            let id = c["id"] as? String ?? ""
            var photo: Data?
            if let url = p.photos[id], let comma = url.firstIndex(of: ",") { photo = Data(base64Encoded: String(url[url.index(after: comma)...])) }
            let created = (c["createdAt"] as? String).flatMap(ISODate.parse) ?? .now
            let customer = Customer(id: id, no: c["no"] as? Int ?? 0, name: c["name"] as? String ?? "", nameDev: c["nameDev"] as? String,
                                    phone: c["phone"] as? String ?? "", lang: c["lang"] as? String ?? "hi", photo: photo, createdAt: created)
            ledger.context.insert(customer)
            byId[id] = customer
        }
        for e in p.entries {
            guard let c = byId[e["customerId"] as? String ?? ""] else { continue }
            let items: [Item] = (e["items"] as? [Any]).flatMap { list in
                guard let data = try? JSONSerialization.data(withJSONObject: list) else { return nil }
                return try? JSONDecoder().decode([Item].self, from: data)
            } ?? []
            let entry = LedgerEntry(id: e["id"] as? String ?? Ledger.makeId("e"), kind: EntryKind(rawValue: e["type"] as? String ?? "") ?? .credit,
                                    amount: e["amount"] as? Double ?? 0, note: e["note"] as? String ?? "", raw: e["raw"] as? String ?? "",
                                    cat: e["cat"] as? String ?? "other", at: e["at"] as? Date ?? .now, items: items, orderId: e["orderId"] as? String)
            ledger.context.insert(entry)
            entry.customer = c
        }
        for (i, item) in p.menu.enumerated() { ledger.context.insert(MenuItemRecord(item, position: i)) }
        for o in p.orders { ledger.context.insert(OrderRecord(o)) }
        // Settings this app knows; the rest is kept for the next export.
        let s = p.settings
        if let v = s["shop"] as? String { profile.shop = v }
        if let v = s["vpa"] as? String { profile.vpa = v }
        if let v = s["owner"] as? String { profile.owner = v }
        if let v = s["phone"] as? String { profile.phone = v }
        if let v = s["lang"] as? String, Lang(rawValue: v) != nil { profile.lang = v }
        if let v = s["defaultLang"] as? String, Lang(rawValue: v) != nil { profile.defaultLang = v }
        // voice before speak: a web backup has only speak, and speak off means text only either way.
        if let v = s["voice"] as? String, let mode = VoiceMode(rawValue: v) { profile.voice = mode }
        if let v = s["speak"] as? Bool { profile.speak = v }
        if let v = s["autoListen"] as? Bool { profile.autoListen = v }
        if let v = s["ai"] as? Bool { profile.ai = v }
        if let v = s["sound"] as? Bool { profile.sound = v }
        if let v = s["haptics"] as? Bool { profile.haptics = v }
        if let v = s["autoSave"] as? Bool { profile.autoSave = v }
        // A backup from before v6 has no business: it was a kirana (DEFAULT_SETTINGS in src/ledger.js).
        profile.businessKind = (s["business"] as? String).flatMap(Business.init(rawValue:)) ?? .kirana
        let known: Set<String> = ["shop", "vpa", "owner", "phone", "lang", "defaultLang", "speak", "voice", "autoListen", "ai", "onboarded", "sound", "haptics",
                                  "business", "autoSave"]
        let extra = s.filter { !known.contains($0.key) }
        profile.extraSettings = extra.isEmpty ? nil : try? JSONSerialization.data(withJSONObject: extra)
        profile.onboarded = true
        ledger.save()
        ledger.onCustomersChanged?()
    }
}

/// A backup file for the share sheet / Files export.
struct BackupDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var data: Data

    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws {
        guard let d = configuration.file.regularFileContents else { throw CocoaError(.fileReadCorruptFile) }
        data = d
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}
