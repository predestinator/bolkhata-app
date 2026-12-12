import Foundation
import SwiftData
import SwiftUI
import UniformTypeIdentifiers

/// Backups in exactly the web app's JSON shape (src/store.js backupBlob / parseBackup), so a backup made on the
/// web restores on the iPhone and the other way round: { v, customers, entries, settings, photos, exportedAt, app }.
enum Backup {
    struct Failure: LocalizedError {
        let reason: String
        var errorDescription: String? { reason }
    }

    struct Parsed {
        var customers: [[String: Any]]
        var entries: [[String: Any]]
        var settings: [String: Any]
        var photos: [String: String]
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
            return ["id": e.id, "customerId": cid, "type": e.kind, "amount": e.amount, "items": items, "note": e.note, "raw": e.raw,
                    "at": ISODate.string(e.at), "cat": e.cat]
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
        let root: [String: Any] = ["v": 2, "customers": cs, "entries": es, "settings": settings, "photos": photos,
                                   "exportedAt": ISODate.string(.now), "app": "bolkhata"]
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
            entries.append([
                "id": e["id"] as? String ?? "", "customerId": cid, "type": type, "amount": (amount * 100).rounded() / 100,
                "items": e["items"] as? [Any] ?? [], "note": String((e["note"].map { "\($0)" } ?? "").prefix(200)),
                "raw": String((e["raw"].map { "\($0)" } ?? "").prefix(300)), "at": at, "cat": string(e["cat"]) ?? "other",
            ])
        }
        let settings = obj["settings"] as? [String: Any] ?? [:]
        var photos: [String: String] = [:]
        if let p = obj["photos"] as? [String: Any] {
            for (id, url) in p {
                guard ids.contains(id), let s = url as? String else { continue }
                if s.range(of: "^data:image/(png|jpeg|webp);base64,", options: .regularExpression) != nil { photos[id] = s }
            }
        }
        return Parsed(customers: customers, entries: entries, settings: settings, photos: photos)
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
                                    cat: e["cat"] as? String ?? "other", at: e["at"] as? Date ?? .now, items: items)
            ledger.context.insert(entry)
            entry.customer = c
        }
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
        let known: Set<String> = ["shop", "vpa", "owner", "phone", "lang", "defaultLang", "speak", "voice", "autoListen", "ai", "onboarded", "sound", "haptics"]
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
