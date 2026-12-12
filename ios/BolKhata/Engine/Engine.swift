import Foundation
import JavaScriptCore
import os

enum EngineError: Error, LocalizedError {
    case missingBundle
    case loadFailed(String)
    case call(String, String)
    case decode(String, String)

    var errorDescription: String? {
        switch self {
        case .missingBundle: "engine.js is missing from the app bundle"
        case .loadFailed(let m): "engine.js failed to load: \(m)"
        case .call(let f, let m): "engine \(f): \(m)"
        case .decode(let f, let m): "engine \(f) returned unexpected data: \(m)"
        }
    }
}

/// The web app's language engine (src/deal.js, commands.js, parser.js, ledger.js, cash.js …) running in
/// JavaScriptCore. `scripts/bundle-engine.mjs` builds Resources/engine.js from the same modules the web app
/// runs, so a sentence is understood the same way on both. Arguments and results cross as JSON.
@MainActor
final class Engine {
    private final class ExceptionBox { var last: String? }

    private let context: JSContext
    private let bridge: JSValue
    private let useCustomersFn: JSValue
    private let valueFn: JSValue
    /// The book glue (BookGlue.source): holds the customers, entries and menu on the JavaScript side, so the calls made
    /// on every interim transcript (suggest, parseOrder) pass them by name instead of sending them again.
    private let bookCallFn: JSValue
    private let bookUseFn: JSValue
    private let exceptions: ExceptionBox
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "engine")

    /// Source hash of the bundled modules.
    let version: String
    /// Categories with icon, colour and labels, read once.
    private(set) var categories: [CategoryDef] = []
    private var categoryIndex: [String: CategoryDef] = [:]
    /// Every note and coin, largest first.
    private(set) var denominations: [CashStack] = []

    init(bundle: Bundle = .main) throws {
        guard let url = bundle.url(forResource: "engine", withExtension: "js") else { throw EngineError.missingBundle }
        let source = try String(contentsOf: url, encoding: .utf8)
        guard let context = JSContext() else { throw EngineError.loadFailed("could not create a JavaScript context") }
        context.name = "BolKhata engine"
        let box = ExceptionBox()
        context.exceptionHandler = { _, exception in box.last = exception?.toString() }
        context.evaluateScript(source, withSourceURL: url)
        if let message = box.last { throw EngineError.loadFailed(message) }
        guard let api = context.objectForKeyedSubscript("BolKhataEngine"), api.isObject,
              let call = api.objectForKeyedSubscript("call"), call.isObject,
              let use = api.objectForKeyedSubscript("useCustomers"), use.isObject,
              let value = api.objectForKeyedSubscript("value"), value.isObject
        else { throw EngineError.loadFailed("BolKhataEngine is not defined") }
        context.evaluateScript(BookGlue.source, withSourceURL: URL(string: "bolkhata://book-glue.js"))
        if let message = box.last { throw EngineError.loadFailed("book glue: \(message)") }
        guard let book = context.objectForKeyedSubscript("BolKhataBook"), book.isObject,
              let bookCall = book.objectForKeyedSubscript("call"), bookCall.isObject,
              let bookUse = book.objectForKeyedSubscript("use"), bookUse.isObject
        else { throw EngineError.loadFailed("BolKhataBook is not defined") }
        self.bookCallFn = bookCall
        self.bookUseFn = bookUse
        self.context = context
        self.bridge = call
        self.useCustomersFn = use
        self.valueFn = value
        self.exceptions = box
        self.version = api.objectForKeyedSubscript("version")?.toString() ?? "?"
        self.categories = (try? constant("CATEGORIES")) ?? []
        self.categoryIndex = Dictionary(categories.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let denoms: [CashStack] = (try? constant("DENOMS")) ?? []
        self.denominations = denoms
    }

    // MARK: - Bridge

    /// Calls an engine function with JSON-compatible arguments and returns the JSON it produced. With `book`, the call
    /// goes through the book glue, where "$customers", "$entries" and "$menu" (as an argument, or as a value of an
    /// object argument) stand for the lists last given to `setCustomers` and `useBook`.
    func raw(_ name: String, _ args: [Any], book: Bool = false) throws -> Data {
        let argData = try JSONSerialization.data(withJSONObject: args, options: [.fragmentsAllowed])
        let argJSON = String(decoding: argData, as: UTF8.self)
        exceptions.last = nil
        guard let out = (book ? bookCallFn : bridge).call(withArguments: [name, argJSON]), !out.isUndefined, let text = out.toString() else {
            throw EngineError.call(name, exceptions.last ?? "no result")
        }
        if text.hasPrefix("{\"__error\"") {
            struct JSFailure: Decodable { let __error: String }
            let message = (try? JSONDecoder().decode(JSFailure.self, from: Data(text.utf8)))?.__error ?? text
            throw EngineError.call(name, message)
        }
        return Data(text.utf8)
    }

    func call<T: Decodable>(_ name: String, _ args: [Any], as type: T.Type = T.self, book: Bool = false) throws -> T {
        let data = try raw(name, args, book: book)
        do { return try JSONDecoder().decode(T.self, from: data) } catch {
            throw EngineError.decode(name, String(describing: error))
        }
    }

    /// A constant export such as DENOMS or SEED_CUSTOMERS.
    func constant<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
        guard let text = valueFn.call(withArguments: [name])?.toString() else { throw EngineError.call(name, "no value") }
        if text.hasPrefix("{\"__error\"") { throw EngineError.call(name, text) }
        return try JSONDecoder().decode(T.self, from: Data(text.utf8))
    }

    /// Gives the engine the customer list once; later calls pass "$customers" instead of the whole list.
    func setCustomers(_ customers: [EngineCustomer]) {
        guard let data = try? JSONEncoder().encode(customers) else { return }
        let json = String(decoding: data, as: UTF8.self)
        useCustomersFn.call(withArguments: [json])
        bookUseFn.call(withArguments: ["customers", json])
    }

    /// Gives the book glue one list, "entries" or "menu", as a JSON array. The glue keeps that same array until the next
    /// call, so the engine's caches (keyed by the array) keep hitting while a sentence is spoken.
    func useBook(_ part: String, json: Data) {
        bookUseFn.call(withArguments: [part, String(decoding: json, as: UTF8.self)])
    }

    private func text(_ name: String, _ args: [Any]) -> String {
        do { return try call(name, args, as: String.self) } catch {
            log.error("\(error.localizedDescription, privacy: .public)")
            return ""
        }
    }

    // MARK: - Understanding

    func interpret(_ sentence: String, uiLang: Lang) -> Command {
        do { return try call("interpret", [sentence, "$customers", ["uiLang": uiLang.rawValue]]) } catch {
            log.error("\(error.localizedDescription, privacy: .public)")
            return Command(intent: .unknown, raw: sentence, lang: uiLang)
        }
    }

    func interpret(_ sentence: String, customers: [EngineCustomer], uiLang: Lang) -> Command {
        let list = customers.map(\.json)
        do { return try call("interpret", [sentence, list, ["uiLang": uiLang.rawValue]]) } catch {
            return Command(intent: .unknown, raw: sentence, lang: uiLang)
        }
    }

    func parse(_ sentence: String) -> Parsed? {
        try? call("parseUtterance", [sentence, "$customers"])
    }

    func sense(_ sentence: String, uiLang: Lang) -> Sense {
        (try? call("senseDeal", [sentence, "$customers", ["uiLang": uiLang.rawValue]])) ?? Sense()
    }

    /// Keeps the kind steady across interim transcripts (deal.js settle).
    func settle(_ previous: Sense?, _ next: Sense) -> Sense {
        guard let previous else { return next }
        return (try? call("settle", [previous.json, next.json])) ?? next
    }

    func detectLang(_ sentence: String, fallback: Lang) -> Lang {
        let tokens: [String] = (try? call("tokenize", [sentence])) ?? []
        let code: String = (try? call("detectLang", [sentence, tokens, fallback.rawValue])) ?? fallback.rawValue
        return Lang(code: code)
    }

    func translit(_ word: String) -> String { text("translit", [word]) }
    func hasDevanagari(_ s: String) -> Bool { s.unicodeScalars.contains { (0x0900...0x097F).contains($0.value) } }

    /// "रमेश पाटील" -> "Ramesh Patil", as the web app names a customer spoken in Devanagari.
    func latinName(_ devanagari: String) -> String {
        devanagari.split(whereSeparator: \.isWhitespace).map { word in
            let t = translit(String(word))
            return t.prefix(1).uppercased() + t.dropFirst()
        }.joined(separator: " ")
    }

    // MARK: - Money and categories

    func split(_ amount: Double) -> CashSplit { (try? call("split", [amount])) ?? .empty }

    func categorize(type: EntryKind, items: [Item], note: String, raw: String) -> String {
        (try? call("categorize", [["type": type.rawValue, "items": items.map(\.json), "note": note, "raw": raw]], as: String.self)) ?? "other"
    }

    func category(_ id: String) -> CategoryDef? { categoryIndex[id] ?? categoryIndex["other"] }

    // MARK: - Seed data

    func seedCustomers() -> [EngineCustomer] { (try? constant("SEED_CUSTOMERS")) ?? [] }
    func seedEntries(now: Date = .now) -> [EngineEntry] { (try? call("seedEntries", [now.timeIntervalSince1970 * 1000])) ?? [] }

    // MARK: - Replies (src/ledger.js), in the language they are asked for

    func balanceReply(_ c: EngineCustomer, _ bal: Double, _ lang: Lang) -> String { text("balanceReply", [c.json, bal, lang.rawValue]) }
    func periodReply(_ period: String, credit: Double, payment: Double, count: Int, _ lang: Lang) -> String {
        text("periodReply", [period, ["credit": credit, "payment": payment, "count": count], lang.rawValue])
    }
    func duesReply(_ list: [(EngineCustomer, Double)], _ lang: Lang) -> String {
        text("duesReply", [list.map { ["c": $0.0.json, "bal": $0.1] }, lang.rawValue])
    }
    func savedReply(type: EntryKind, amount: Double, _ c: EngineCustomer, _ lang: Lang) -> String {
        text("savedReply", [["type": type.rawValue, "amount": amount], c.json, lang.rawValue])
    }
    func entryQuestion(type: EntryKind, amount: Double, who: DraftPerson, isNew: Bool, _ lang: Lang) -> String {
        text("entryQuestion", [["type": type.rawValue, "amount": amount], who.json, isNew, lang.rawValue])
    }
    func registerQuestion(name: String, no: Int?, _ lang: Lang) -> String { text("registerQuestion", [name, no as Any? ?? NSNull(), lang.rawValue]) }
    func registeredReply(_ c: EngineCustomer, _ lang: Lang) -> String { text("registeredReply", [c.json, lang.rawValue]) }
    func notFoundReply(_ no: Int, _ lang: Lang) -> String { text("notFoundReply", [no, lang.rawValue]) }
    func unknownNameReply(_ name: String, no: Int?, _ lang: Lang) -> String { text("unknownNameReply", [name, no as Any? ?? NSNull(), lang.rawValue]) }
    func nowDueReply(_ bal: Double, _ lang: Lang) -> String { text("nowDueReply", [bal, lang.rawValue]) }
    func askAmount(_ lang: Lang) -> String { text("askAmount", [lang.rawValue]) }
    func askCustomer(_ lang: Lang) -> String { text("askCustomer", [lang.rawValue]) }
    func cancelledReply(_ lang: Lang) -> String { text("cancelledReply", [lang.rawValue]) }
    func undoReply(_ ok: Bool, _ lang: Lang) -> String { text("undoReply", [ok, lang.rawValue]) }
    func remindReply(_ c: EngineCustomer, _ bal: Double, _ lang: Lang) -> String { text("remindReply", [c.json, bal, lang.rawValue]) }
    func openReply(_ c: EngineCustomer, _ bal: Double, _ lang: Lang) -> String { text("openReply", [c.json, bal, lang.rawValue]) }
    func notUnderstood(_ lang: Lang) -> String { text("notUnderstood", [lang.rawValue]) }
    func helpReply(_ lang: Lang) -> String { text("helpReply", [lang.rawValue]) }

    // MARK: - Day end (src/ledger.js dayEnd, dayEndReply, dayEndWords, dayEndText)

    /// The close of the local day containing `now`, from the whole book. Entries cross with their ISO dates and
    /// `now` as milliseconds since 1970, as seedEntries takes it. nil only if the engine fails (logged).
    func dayEnd(customers: [EngineCustomer], entries: [EngineEntry], now: Date = .now) -> DayEnd? {
        do {
            return try call("dayEnd", [customers.map(\.json), entries.map(\.json), now.timeIntervalSince1970 * 1000], as: DayEnd.self)
        } catch {
            log.error("\(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    /// The day end in one short spoken sentence.
    func dayEndReply(_ s: DayEnd, _ lang: Lang) -> String { text("dayEndReply", [s.json, lang.rawValue]) }

    /// The receipt's words in `lang`; nil only if the engine fails.
    func dayEndWords(_ lang: Lang) -> DayEndWords? {
        do { return try call("dayEndWords", [lang.rawValue], as: DayEndWords.self) } catch {
            log.error("\(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    /// The day end as plain text for WhatsApp or the share sheet.
    func dayEndText(_ s: DayEnd, shop: String, _ lang: Lang) -> String { text("dayEndText", [s.json, shop, lang.rawValue]) }

    func upiLink(vpa: String, payee: String, amount: Double) -> String {
        text("upiLink", [["vpa": vpa, "payee": payee, "amount": amount]])
    }
    /// The reminder in the customer's language, signed with the owner's name and the shop phone when they are known
    /// (the engine's fifth argument, `from`).
    func reminderText(_ c: EngineCustomer, _ bal: Double, shop: String, link: String, owner: String = "", phone: String = "") -> String {
        text("reminderText", [c.json, bal, shop, link, ["owner": owner, "phone": phone]])
    }
    func whatsappLink(phone: String, text message: String) -> String { text("whatsappLink", [phone, message]) }
}
