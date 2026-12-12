import Foundation

// The v6 engine surface (docs/CONTRACTS-v6.md): live suggestions with hints, restaurant menus and orders, the language
// decision and the demo books. Everything here is the shared engine (src/suggest.js, menu.js, langpolicy.js, demo.js)
// running in JavaScriptCore; this file only carries arguments and results across.

/// A few lines of JavaScript evaluated after engine.js. They keep the book (customers, entries, menu) on the JavaScript
/// side between calls, so `suggest` and `parseOrder`, which run on every interim transcript, get the very same arrays
/// each time (the engine caches its name and menu indexes by array) and nothing large crosses the bridge per word.
enum BookGlue {
    static let source = #"""
    (function (g) {
      'use strict';
      var E = g.BolKhataEngine;
      var book = { customers: [], entries: [], menu: [] };
      function named(v) {
        if (v === '$customers') return book.customers;
        if (v === '$entries') return book.entries;
        if (v === '$menu') return book.menu;
        return v;
      }
      function arg(a) {
        if (a && typeof a === 'object' && !Array.isArray(a)) {
          var o = {};
          for (var k in a) if (Object.prototype.hasOwnProperty.call(a, k)) o[k] = named(a[k]);
          return o;
        }
        return named(a);
      }
      var extra = {
        itemNames: function (lang) {
          var out = {};
          for (var i = 0; i < book.menu.length; i++) { var m = book.menu[i]; if (m && m.id != null) out[m.id] = E.itemName(m, lang); }
          return out;
        },
      };
      g.BolKhataBook = Object.freeze({
        use: function (part, json) {
          if (!(part in book)) return -1;
          var v = typeof json === 'string' ? JSON.parse(json) : json;
          book[part] = Array.isArray(v) ? v : [];
          return book[part].length;
        },
        call: function (name, argsJSON) {
          try {
            var fn = extra[name] || E[name];
            if (typeof fn !== 'function') throw new Error('no engine function ' + name);
            var args = argsJSON ? JSON.parse(argsJSON) : [];
            if (!Array.isArray(args)) throw new Error('arguments must be a JSON array');
            var out = fn.apply(null, args.map(arg));
            return out === undefined ? 'null' : JSON.stringify(out);
          } catch (e) {
            return JSON.stringify({ __error: String((e && e.message) || e) });
          }
        },
      });
    })(globalThis);
    """#
}

/// The kind of business: a kirana keeps a khata; a restaurant also has a menu and orders (settings.business).
enum Business: String, CaseIterable, Identifiable, Sendable {
    case kirana, restaurant
    var id: String { rawValue }
}

// MARK: - Hints and the suggestion rail

/// What the owner pinned by tapping a chip while speaking (src/live.js). Hints never stop listening and never lock the
/// result: the final reading uses them to fill gaps and settle ambiguity, and words that were said still win.
struct Hints: Equatable, Sendable {
    struct Dish: Equatable, Sendable {
        var id: String
        var qty: Double
    }

    var customerId: String?
    var kind: String?
    var amount: Double?
    var items: [Dish] = []

    var isEmpty: Bool { customerId == nil && kind == nil && amount == nil && items.isEmpty }

    /// The engine's `opts.hints`: { customerId?, kind?, amount?, items?: [{ id, qty }] }.
    var json: [String: Any] {
        var o: [String: Any] = [:]
        if let customerId { o["customerId"] = customerId }
        if let kind { o["kind"] = kind }
        if let amount { o["amount"] = amount }
        if !items.isEmpty { o["items"] = items.map { ["id": $0.id, "qty": $0.qty] } }
        return o
    }

    func pins(_ v: RailChip.Value) -> Bool {
        switch v {
        case .person(let id): customerId == id
        case .kind(let k): kind == k
        case .amount(let a): amount == a
        case .dish(let id, _): items.contains { $0.id == id }
        }
    }

    /// A chip was tapped: pin it, or unpin it when it was pinned (live.js toggle). A dish is pinned with the quantity
    /// the rail offered it with.
    mutating func toggle(_ v: RailChip.Value) {
        switch v {
        case .person(let id): customerId = customerId == id ? nil : id
        case .kind(let k): kind = kind == k ? nil : k
        case .amount(let a): amount = amount == a ? nil : a
        case .dish(let id, let qty):
            if items.contains(where: { $0.id == id }) { items.removeAll { $0.id == id } }
            else { items.append(Dish(id: id, qty: qty > 0 ? qty : 1)) }
        }
    }
}

/// `suggest(text, ctx)`: people, things to do, amounts and dishes to offer while the owner speaks.
struct Suggestions: Decodable, Equatable, Sendable {
    struct Person: Decodable, Equatable, Sendable {
        var id: String
        var score: Double
        var why: String?

        init(id: String, score: Double, why: String?) { self.id = id; self.score = score; self.why = why }
        enum CodingKeys: String, CodingKey { case id, score, why }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            score = (try? c.decodeIfPresent(Double.self, forKey: .score)) ?? 0
            why = try? c.decodeIfPresent(String.self, forKey: .why)
        }
    }

    struct Action: Decodable, Equatable, Sendable {
        var kind: String
        var score: Double
    }

    struct Amount: Decodable, Equatable, Sendable {
        var value: Double
        var why: String?
    }

    struct Dish: Decodable, Equatable, Sendable {
        var id: String
        var qty: Double
        var score: Double

        init(id: String, qty: Double, score: Double) { self.id = id; self.qty = qty; self.score = score }
        enum CodingKeys: String, CodingKey { case id, qty, score }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            qty = (try? c.decodeIfPresent(Double.self, forKey: .qty)) ?? 1
            score = (try? c.decodeIfPresent(Double.self, forKey: .score)) ?? 0
        }
    }

    var people: [Person] = []
    var actions: [Action] = []
    var amounts: [Amount] = []
    var items: [Dish] = []

    init(people: [Person] = [], actions: [Action] = [], amounts: [Amount] = [], items: [Dish] = []) {
        self.people = people; self.actions = actions; self.amounts = amounts; self.items = items
    }

    enum CodingKeys: String, CodingKey { case people, actions, amounts, items }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        people = (try? c.decodeIfPresent([Person].self, forKey: .people)) ?? []
        actions = (try? c.decodeIfPresent([Action].self, forKey: .actions)) ?? []
        amounts = (try? c.decodeIfPresent([Amount].self, forKey: .amounts)) ?? []
        items = (try? c.decodeIfPresent([Dish].self, forKey: .items)) ?? []
    }

    /// The rules' suggestions with the AI's closed-set probabilities folded in (live.js merged): a customer the AI is
    /// at least 0.4 sure of, kinds at 0.3 or more, dishes at 0.5 or more; each group best first. `ai` is nil when there
    /// is no answer, or when the answer was for words that no longer start the sentence.
    func merged(with ai: Understanding?, knows: (String) -> Bool, menuIds: Set<String>, restaurant: Bool) -> Suggestions {
        var s = self
        if let ai {
            if let who = ai.customer, who.choice != "none", who.prob >= 0.4, knows(who.choice) {
                if let i = s.people.firstIndex(where: { $0.id == who.choice }) { s.people[i].score = max(s.people[i].score, who.prob) }
                else { s.people.append(Person(id: who.choice, score: who.prob, why: "ai")) }
            }
            for kind in ai.kind.probabilities.keys.sorted() {
                guard kind != "none", let p = ai.kind.probabilities[kind], p >= 0.3 else { continue }
                if let i = s.actions.firstIndex(where: { $0.kind == kind }) { s.actions[i].score = max(s.actions[i].score, p) }
                else { s.actions.append(Action(kind: kind, score: p)) }
            }
            for id in ai.items.keys.sorted() {
                guard let p = ai.items[id], p >= 0.5, menuIds.contains(id) else { continue }
                if let i = s.items.firstIndex(where: { $0.id == id }) { s.items[i].score = max(s.items[i].score, p) }
                else { s.items.append(Dish(id: id, qty: 1, score: p)) }
            }
            s.people = Self.best(s.people, \.score)
            s.actions = Self.best(s.actions, \.score)
            s.items = Self.best(s.items, \.score)
        }
        return Suggestions(people: Array(s.people.prefix(3)), actions: Array(s.actions.prefix(3)), amounts: Array(s.amounts.prefix(3)),
                           items: restaurant ? Array(s.items.prefix(5)) : [])
    }

    /// Highest score first; equal scores keep their order (as JavaScript's stable sort does).
    private static func best<T>(_ list: [T], _ score: KeyPath<T, Double>) -> [T] {
        list.enumerated().sorted { a, b in
            a.element[keyPath: score] != b.element[keyPath: score] ? a.element[keyPath: score] > b.element[keyPath: score] : a.offset < b.offset
        }.map(\.element)
    }
}

/// One chip on the suggestion rail. The key stays the same while the chip is offered, so it keeps its place.
struct RailChip: Identifiable, Equatable, Sendable {
    enum Value: Equatable, Hashable, Sendable {
        case person(String)
        case kind(String)
        case amount(Double)
        case dish(String, qty: Double)
    }

    let value: Value
    let pinned: Bool

    var id: String { key }
    var key: String {
        switch value {
        case .person(let id): "person:\(id)"
        case .kind(let k): "kind:\(k)"
        case .amount(let v): "amount:\(v)"
        case .dish(let id, _): "item:\(id)"
        }
    }
}

/// The two rows of the suggestion rail (live.js chips): people and dishes on the first, things to do and amounts on the
/// second. In each group what is pinned comes first, then the suggestions; a restaurant leads with dishes.
enum Rail {
    static func rows(_ m: Suggestions, hints: Hints, restaurant: Bool, knows: (String) -> Bool) -> (top: [RailChip], bottom: [RailChip]) {
        var seen = Set<String>()
        func group(_ pinned: [RailChip.Value], _ offered: [RailChip.Value]) -> [RailChip] {
            var out: [RailChip] = []
            for v in pinned {
                let c = RailChip(value: v, pinned: true)
                if seen.insert(c.key).inserted { out.append(c) }
            }
            for v in offered {
                let c = RailChip(value: v, pinned: false)
                if seen.insert(c.key).inserted { out.append(c) }
            }
            return out
        }
        let pinnedPerson: [RailChip.Value] = hints.customerId.flatMap { knows($0) ? [.person($0)] : nil } ?? []
        let people = group(pinnedPerson, m.people.map { .person($0.id) })
        let dishes = group(hints.items.map { .dish($0.id, qty: $0.qty) }, m.items.map { .dish($0.id, qty: $0.qty) })
        let kinds = group(hints.kind.map { [.kind($0)] } ?? [], m.actions.map { .kind($0.kind) })
        let amounts = group(hints.amount.map { [.amount($0)] } ?? [], m.amounts.map { .amount($0.value) })
        return (restaurant ? dishes + people : people + dishes, kinds + amounts)
    }
}

/// POST /api/understand: the AI's early pick of the kind, the customer and the dishes, with probabilities.
struct Understanding: Decodable, Equatable, Sendable {
    struct Kind: Equatable, Sendable {
        var choice: String
        var probabilities: [String: Double]
    }

    struct Who: Equatable, Sendable {
        var choice: String
        var prob: Double
    }

    var kind: Kind
    var customer: Who?
    var items: [String: Double]

    init(kind: Kind, customer: Who?, items: [String: Double]) { self.kind = kind; self.customer = customer; self.items = items }

    private struct AnyKey: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init(_ s: String) { stringValue = s }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }

    /// Checked like understand.js: anything malformed in the reply throws (a missing kind) or is dropped.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: AnyKey.self)
        let k = try c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("kind"))
        let choice = try k.decode(String.self, forKey: AnyKey("choice"))
        kind = Kind(choice: choice, probabilities: Self.numbers(try? k.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("probabilities"))))
        if let w = try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("customer")),
           let prob = try? w.decode(Double.self, forKey: AnyKey("prob")) {
            let id = (try? w.decode(String.self, forKey: AnyKey("choice"))) ?? (try? w.decode(Int.self, forKey: AnyKey("choice"))).map { String($0) }
            customer = id.map { Who(choice: $0, prob: prob) }
        } else {
            customer = nil
        }
        items = Self.numbers(try? c.nestedContainer(keyedBy: AnyKey.self, forKey: AnyKey("items")))
    }

    private static func numbers(_ box: KeyedDecodingContainer<AnyKey>?) -> [String: Double] {
        guard let box else { return [:] }
        var out: [String: Double] = [:]
        for key in box.allKeys { if let v = try? box.decode(Double.self, forKey: key), v.isFinite { out[key.stringValue] = v } }
        return out
    }
}

// MARK: - Orders as the engine reads them

/// `parseOrder(text, menu, { lang })`: dishes with quantities, vague asks ("kuch meetha"), "bas", a table number.
struct ParsedOrder: Decodable, Equatable, Sendable {
    struct Line: Decodable, Equatable, Sendable {
        var itemId: String
        var qty: Double
    }

    /// A vague ask and the dishes that could answer it, best first. `qty`: a count said with it ("do biryani").
    struct Vague: Decodable, Equatable, Sendable {
        var want: String
        var suggestions: [String]
        var qty: Double?
    }

    var lines: [Line] = []
    var vague: [Vague] = []
    var done = false
    var table: Int?

    init(lines: [Line] = [], vague: [Vague] = [], done: Bool = false, table: Int? = nil) {
        self.lines = lines; self.vague = vague; self.done = done; self.table = table
    }

    enum CodingKeys: String, CodingKey { case lines, vague, done, table }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        lines = (try? c.decodeIfPresent([Line].self, forKey: .lines)) ?? []
        vague = (try? c.decodeIfPresent([Vague].self, forKey: .vague)) ?? []
        done = (try? c.decodeIfPresent(Bool.self, forKey: .done)) ?? false
        table = (try? c.decodeIfPresent(Double.self, forKey: .table)).flatMap { $0.isFinite ? Int($0) : nil }
    }

    /// The reading with the dishes the owner pinned added, when the words did not name them (orderOf in src/app.js).
    func adding(_ hints: Hints) -> ParsedOrder {
        var out = self
        for h in hints.items where !lines.contains(where: { $0.itemId == h.id }) {
            out.lines.append(Line(itemId: h.id, qty: h.qty > 0 ? h.qty : 1))
        }
        return out
    }
}

/// A vague ask on the order on screen: what was asked, and the dishes to offer as cards.
struct VagueAsk: Equatable, Identifiable, Sendable {
    var want: String
    var suggestions: [String]
    var id: String { want + "|" + suggestions.joined(separator: ",") }
}

// MARK: - Language decision

/// One piece of evidence about the language being spoken (langpolicy.js).
struct LangEvidence: Equatable, Sendable {
    enum Source: String, Sendable { case script, ai, words }

    var lang: Lang
    var prob: Double
    /// Milliseconds of speech when it was heard.
    var ms: Double
    var source: Source

    var json: [String: Any] { ["lang": lang.rawValue, "prob": prob, "ms": ms, "source": source.rawValue] }
}

/// `langDecision(evidence, { current, fallback, final })`.
struct LangDecision: Decodable, Equatable, Sendable {
    var lang: Lang
    var confirmed: Bool
    /// The decided language differs from the app's.
    var switches: Bool
    /// "script" | "ai" | "words" | "fallback" | "waiting"
    var reason: String

    init(lang: Lang, confirmed: Bool, switches: Bool, reason: String) {
        self.lang = lang; self.confirmed = confirmed; self.switches = switches; self.reason = reason
    }

    enum CodingKeys: String, CodingKey {
        case lang, confirmed, reason
        case switches = "switch"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        lang = Lang(code: try c.decodeIfPresent(String.self, forKey: .lang))
        confirmed = (try? c.decodeIfPresent(Bool.self, forKey: .confirmed)) ?? false
        switches = (try? c.decodeIfPresent(Bool.self, forKey: .switches)) ?? false
        reason = (try? c.decodeIfPresent(String.self, forKey: .reason)) ?? ""
    }
}

// MARK: - Demo books

/// `demoState(kind, now)`: a whole book to demo with.
struct DemoBook: Decodable, Sendable {
    struct Settings: Decodable, Sendable {
        var shop: String?
        var vpa: String?
        var business: String?
    }

    var customers: [EngineCustomer]
    var entries: [EngineEntry]
    var menu: [MenuItem]
    var orders: [Order]
    var settings: Settings

    enum CodingKeys: String, CodingKey { case customers, entries, menu, orders, settings }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        customers = try c.decode([EngineCustomer].self, forKey: .customers)
        entries = try c.decode([EngineEntry].self, forKey: .entries)
        menu = (try? c.decodeIfPresent([MenuItem].self, forKey: .menu)) ?? []
        orders = (try? c.decodeIfPresent([Order].self, forKey: .orders)) ?? []
        settings = (try? c.decodeIfPresent(Settings.self, forKey: .settings)) ?? Settings()
    }
}

// MARK: - Calls

extension Engine {
    /// Hands the book glue the entries and the menu (customers go with `setCustomers`). Once per sentence at most.
    func useBook(entries: [EngineEntry], menu: [MenuItem]) {
        if let data = try? JSONSerialization.data(withJSONObject: entries.map(\.json)) { useBook("entries", json: data) }
        if let data = try? JSONSerialization.data(withJSONObject: menu.map(\.json)) { useBook("menu", json: data) }
    }

    /// The suggestions for the words so far. nil only if the engine fails (logged by the caller's absence of chips).
    func suggest(_ text: String, lang: Lang, restaurant: Bool, hints: Hints) -> Suggestions? {
        let ctx: [String: Any] = ["customers": "$customers", "entries": "$entries", "menu": "$menu",
                                  "business": restaurant ? "restaurant" : "kirana", "lang": lang.rawValue, "hints": hints.json]
        return try? call("suggest", [text, ctx], book: true)
    }

    private func readingOptions(_ uiLang: Lang, hints: Hints, restaurant: Bool) -> [String: Any] {
        var o: [String: Any] = ["uiLang": uiLang.rawValue, "hints": hints.json]
        if restaurant {
            o["menu"] = "$menu"
            o["business"] = "restaurant"
        }
        return o
    }

    /// `interpret` with what the owner pinned and, for a restaurant, the menu.
    func interpret(_ sentence: String, uiLang: Lang, hints: Hints, restaurant: Bool) -> Command {
        (try? call("interpret", [sentence, "$customers", readingOptions(uiLang, hints: hints, restaurant: restaurant)], book: true))
            ?? Command(intent: .unknown, raw: sentence, lang: uiLang)
    }

    /// `senseDeal` with hints and, for a restaurant, the menu.
    func sense(_ sentence: String, uiLang: Lang, hints: Hints, restaurant: Bool) -> Sense {
        (try? call("senseDeal", [sentence, "$customers", readingOptions(uiLang, hints: hints, restaurant: restaurant)], book: true)) ?? Sense()
    }

    func parseOrder(_ text: String, lang: Lang) -> ParsedOrder {
        (try? call("parseOrder", [text, "$menu", ["lang": lang.rawValue]], book: true)) ?? ParsedOrder()
    }

    func suggestFromMenu(_ text: String, lang: Lang, limit: Int = 4) -> [String] {
        (try? call("suggestFromMenu", [text, "$menu", ["lang": lang.rawValue, "limit": limit]], book: true)) ?? []
    }

    /// Price × quantity over order lines, rounded to paise (menu.js orderTotal); a line's own price wins.
    func orderTotal(_ lines: [OrderLine]) -> Double? {
        try? call("orderTotal", [lines.map(\.json), "$menu"], book: true)
    }

    /// Every dish's name in `lang` (menu.js itemName), by id, in one call.
    func itemNames(_ lang: Lang) -> [String: String] {
        (try? call("itemNames", [lang.rawValue], book: true)) ?? [:]
    }

    /// `minProb` / `minMs`: how sure, after how much speech, one AI reading must be to count (the engine's defaults
    /// are 0.75 after 2 s).
    func langDecision(_ evidence: [LangEvidence], current: Lang, fallback: Lang, final: Bool, minProb: Double? = nil, minMs: Double? = nil) -> LangDecision? {
        var opts: [String: Any] = ["current": current.rawValue, "fallback": fallback.rawValue, "final": final]
        if let minProb { opts["minProb"] = minProb }
        if let minMs { opts["minMs"] = minMs }
        return try? call("langDecision", [evidence.map(\.json), opts])
    }

    func demoBook(_ kind: Business, now: Date = .now) -> DemoBook? {
        do { return try call("demoState", [kind.rawValue, now.timeIntervalSince1970 * 1000]) } catch {
            return nil
        }
    }

    /// The demo menu (menu.js DEMO_MENU), which a restaurant with no menu starts from.
    func demoMenu() -> [MenuItem] { (try? constant("DEMO_MENU")) ?? [] }
}
