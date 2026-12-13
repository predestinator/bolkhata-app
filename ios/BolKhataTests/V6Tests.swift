import Foundation
import SwiftData
import Testing
@testable import BolKhata

// v6 (docs/CONTRACTS-v6.md): hints from the suggestion rail, the language decision, restaurant orders, backup v3.

@MainActor
private func bundledEngine() throws -> Engine {
    let bundle = ([Bundle.main] + Bundle.allBundles).first { $0.url(forResource: "engine", withExtension: "js") != nil } ?? .main
    return try Engine(bundle: bundle)
}

private let testMenu = [
    MenuItem(id: "idli", name: ["en": "Idli", "hi": "इडली"], price: 40, course: "snack", tags: ["veg"]),
    MenuItem(id: "chai", name: ["en": "Masala Chai", "hi": "मसाला चाय"], price: 20, course: "drink", tags: ["veg"]),
    MenuItem(id: "biryani", name: ["en": "Chicken Biryani"], price: 249.5, course: "rice", tags: ["nonveg"]),
]

// MARK: - Hints

struct HintTests {
    @Test func tappingPinsAndTappingAgainUnpins() {
        var h = Hints()
        h.toggle(.person("c1"))
        #expect(h.customerId == "c1")
        h.toggle(.person("c2"))
        #expect(h.customerId == "c2")
        h.toggle(.person("c2"))
        #expect(h.customerId == nil)
        h.toggle(.kind("payment"))
        h.toggle(.amount(250))
        h.toggle(.dish("idli", qty: 2))
        #expect(h.kind == "payment" && h.amount == 250)
        #expect(h.items == [Hints.Dish(id: "idli", qty: 2)])
        #expect(h.pins(.dish("idli", qty: 1)))
        h.toggle(.dish("idli", qty: 2))
        #expect(h.items.isEmpty)
        let j = h.json
        #expect(j["kind"] as? String == "payment")
        #expect(j["amount"] as? Double == 250)
        #expect(j["items"] == nil && j["customerId"] == nil)
        #expect(!h.isEmpty && Hints().isEmpty)
    }

    @Test func pinnedChipsLeadTheirGroupAndRestaurantsLeadWithDishes() {
        let s = Suggestions(people: [.init(id: "c1", score: 1, why: "name"), .init(id: "c2", score: 0.4, why: "recent")],
                            actions: [.init(kind: "credit", score: 0.95), .init(kind: "payment", score: 0.4)],
                            amounts: [.init(value: 250, why: "heard")],
                            items: [.init(id: "idli", qty: 2, score: 1)])
        var h = Hints()
        h.customerId = "c2"
        h.kind = "payment"
        h.amount = 500
        let kirana = Rail.rows(s, hints: h, restaurant: false, knows: { _ in true })
        #expect(kirana.top.map(\.key) == ["person:c2", "person:c1", "item:idli"])
        #expect(kirana.top.map(\.pinned) == [true, false, false])
        #expect(kirana.bottom.map(\.key) == ["kind:payment", "kind:credit", "amount:500.0", "amount:250.0"])
        let restaurant = Rail.rows(s, hints: Hints(), restaurant: true, knows: { _ in true })
        #expect(restaurant.top.first?.key == "item:idli")
        // A pinned customer who is no longer in the book is not pinned.
        let gone = Rail.rows(s, hints: h, restaurant: false, knows: { $0 != "c2" })
        #expect(gone.top.first == RailChip(value: .person("c1"), pinned: false))
    }

    @Test func theAIsPicksFoldIntoTheRules() {
        let rules = Suggestions(people: [.init(id: "c1", score: 0.6, why: "name")], actions: [.init(kind: "credit", score: 0.55)])
        let ai = Understanding(kind: .init(choice: "payment", probabilities: ["payment": 0.9, "credit": 0.1, "none": 0]),
                               customer: .init(choice: "c3", prob: 0.8), items: ["idli": 0.7, "dosa_masala": 0.3, "ghost": 0.9])
        let m = rules.merged(with: ai, knows: { ["c1", "c3"].contains($0) }, menuIds: ["idli", "dosa_masala"], restaurant: true)
        #expect(m.people.map(\.id) == ["c3", "c1"])
        #expect(m.actions.map(\.kind) == ["payment", "credit"])
        #expect(m.items.map(\.id) == ["idli"])
        // Unsure picks and people not in the book change nothing.
        let weak = Understanding(kind: .init(choice: "none", probabilities: ["remind": 0.2]), customer: .init(choice: "zz", prob: 0.99), items: [:])
        #expect(rules.merged(with: weak, knows: { $0 == "c1" }, menuIds: [], restaurant: false) == rules)
        // A kirana's rail has no dishes.
        #expect(rules.merged(with: ai, knows: { _ in true }, menuIds: ["idli"], restaurant: false).items.isEmpty)
    }

    @Test func theAIsReplyIsCheckedLikeTheWebDoes() throws {
        let ok = #"{"kind":{"choice":"order","probabilities":{"order":0.8,"credit":"x"}},"customer":{"choice":7,"prob":0.6},"items":{"idli":0.9}}"#
        let u = try JSONDecoder().decode(Understanding.self, from: Data(ok.utf8))
        #expect(u.kind.choice == "order" && u.kind.probabilities == ["order": 0.8])
        #expect(u.customer == Understanding.Who(choice: "7", prob: 0.6))
        #expect(u.items == ["idli": 0.9])
        #expect(throws: (any Error).self) { try JSONDecoder().decode(Understanding.self, from: Data(#"{"customer":null}"#.utf8)) }
    }

    @Test func pinnedDishesJoinTheOrder() {
        let reading = ParsedOrder(lines: [.init(itemId: "idli", qty: 2)], table: 3)
        var h = Hints()
        h.items = [.init(id: "idli", qty: 5), .init(id: "chai", qty: 1)]
        let out = reading.adding(h)
        #expect(out.lines == [.init(itemId: "idli", qty: 2), .init(itemId: "chai", qty: 1)])
        #expect(out.table == 3)
    }
}

// MARK: - The engine with hints and a menu

@MainActor
struct LiveEngineTests {
    let engine: Engine

    init() throws {
        engine = try bundledEngine()
        engine.setCustomers(engine.seedCustomers())
        engine.useBook(entries: engine.seedEntries(), menu: [])
    }

    @Test func suggestionsWhileSpeaking() throws {
        let s = try #require(engine.suggest("Ramesh ko do kilo", lang: .hi, restaurant: false, hints: Hints()))
        #expect(s.people.first?.id == "c1")
        #expect(!s.actions.isEmpty)
        var h = Hints()
        h.customerId = "c3"
        let pinned = try #require(engine.suggest("Ramesh ko do kilo", lang: .hi, restaurant: false, hints: h))
        #expect(pinned.people.first?.id == "c3")
    }

    @Test func hintsFillWhatWasNotSaidAndWordsWin() {
        var h = Hints()
        h.kind = "payment"
        let r = engine.interpret("Ramesh ko 200", uiLang: .hi, hints: h, restaurant: false)
        #expect(r.intent == .entry && r.type == .payment && r.customer?.id == "c1")
        #expect(engine.interpret("Ramesh ko 200 udhaar", uiLang: .hi, hints: h, restaurant: false).type == .credit)
        var who = Hints()
        who.customerId = "c3"
        #expect(engine.interpret("200 udhaar", uiLang: .hi, hints: who, restaurant: false).customer?.id == "c3")
    }

    @Test func aSpokenOrderWithAVagueAsk() throws {
        let book = try #require(engine.demoBook(.restaurant))
        #expect(book.menu.count > 30 && book.customers.count == 7 && !book.orders.isEmpty)
        #expect(book.entries.contains { $0.orderId != nil })
        engine.useBook(entries: book.entries, menu: book.menu)
        let o = engine.parseOrder("टेबल चार दो मसाला डोसा और कुछ मीठा", lang: .hi)
        #expect(o.lines == [.init(itemId: "dosa_masala", qty: 2)])
        #expect(o.table == 4)
        #expect(o.vague.first?.suggestions.first == "gulab_jamun")
        #expect(engine.suggestFromMenu("kuch meetha", lang: .hi, limit: 4) == ["gulab_jamun", "rasmalai", "kheer", "ice_cream"])
        #expect(engine.itemNames(.bn)["idli"] == "ইডলি")
        let r = try #require(engine.suggest("do masala dosa aur", lang: .hi, restaurant: true, hints: Hints()))
        #expect(r.items.first?.id == "dosa_masala")
        #expect(r.actions.first?.kind == "order")
        #expect(engine.interpret("do masala dosa", uiLang: .hi, hints: Hints(), restaurant: true).intent == .order)
    }

    @Test(arguments: Lang.allCases)
    func theSampleOrderReadsInEveryLanguage(_ l: Lang) throws {
        let book = try #require(engine.demoBook(.restaurant))
        engine.useBook(entries: [], menu: book.menu)
        let o = engine.parseOrder(SampleOrder.text(l), lang: l)
        #expect(o.lines.contains { $0.itemId == "dosa_masala" && $0.qty == 2 })
        #expect(o.table == 4)
        #expect(!o.vague.isEmpty)
    }
}

// MARK: - Language decision

@MainActor
struct LanguageDecisionTests {
    let engine: Engine
    init() throws { engine = try bundledEngine() }

    private var decide: LanguageConfirmer.Decide {
        { [engine] ev, current, fallback, final in engine.langDecision(ev, current: current, fallback: fallback, final: final) }
    }

    @Test func aScriptOfItsOwnSwitchesMidSentence() {
        var c = LanguageConfirmer()
        let out = c.add(LangEvidence(lang: .ta, prob: 1, ms: 600, source: .script), current: .hi, fallback: .hi, listening: true, decide: decide)
        #expect(out == .switchTo(.ta, midSentence: true))
        #expect(c.evidence.isEmpty)
    }

    @Test func theAIsLanguageCountsWhenSureAfterTwoSeconds() {
        var c = LanguageConfirmer()
        let unsure = c.add(LangEvidence(lang: .bn, prob: 0.6, ms: 2500, source: .ai), current: .hi, fallback: .en, listening: true, decide: decide)
        #expect(unsure == .confirming(.bn))
        let sure = c.add(LangEvidence(lang: .bn, prob: 0.9, ms: 5000, source: .ai), current: .hi, fallback: .en, listening: true, decide: decide)
        #expect(sure == .switchTo(.bn, midSentence: true))
        var early = LanguageConfirmer()
        let tooSoon = early.add(LangEvidence(lang: .bn, prob: 0.95, ms: 1200, source: .ai), current: .hi, fallback: .en, listening: true, decide: decide)
        #expect(tooSoon == .confirming(.bn))
    }

    /// The app's own policy: one AI reading at 0.85 after a second (v9: two agreeing at 0.7 no longer switch).
    private var early: LanguageConfirmer.Decide {
        { [engine] ev, current, fallback, final in
            engine.langDecision(ev, current: current, fallback: fallback, final: final, minProb: LiveSession.sureProb, minMs: LiveSession.sureAfterMs)
        }
    }

    @Test func oneSureReadingSwitchesTwoAtPointSevenDoNot() {
        var c = LanguageConfirmer()
        let first = c.add(LangEvidence(lang: .ta, prob: 0.72, ms: 1200, source: .ai), current: .hi, fallback: .hi, listening: true, decide: early)
        #expect(first == .confirming(.ta))
        let second = c.add(LangEvidence(lang: .ta, prob: 0.74, ms: 1500, source: .ai), current: .hi, fallback: .hi, listening: true, decide: early)
        #expect(second == .confirming(.ta))
        // Two readings that disagree confirm nothing.
        var split = LanguageConfirmer()
        _ = split.add(LangEvidence(lang: .ta, prob: 0.8, ms: 1200, source: .ai), current: .hi, fallback: .hi, listening: true, decide: early)
        let other = split.add(LangEvidence(lang: .te, prob: 0.8, ms: 1500, source: .ai), current: .hi, fallback: .hi, listening: true, decide: early)
        #expect(other == .confirming(.te))
        // One sure reading after a second of speech is enough.
        var sure = LanguageConfirmer()
        let one = sure.add(LangEvidence(lang: .bn, prob: 0.86, ms: 1200, source: .ai), current: .hi, fallback: .hi, listening: true, decide: early)
        #expect(one == .switchTo(.bn, midSentence: true))
    }

    @Test func notConfirmedByTheEndGivesTheDefaultLanguage() {
        var c = LanguageConfirmer()
        _ = c.add(LangEvidence(lang: .bn, prob: 0.6, ms: 2500, source: .ai), current: .hi, fallback: .en, listening: true, decide: decide)
        let out = c.finish(text: "Ramesh ko 200", wordLang: .hi, aiLang: nil, aiProb: nil, ms: 3000, current: .hi, fallback: .en, decide: decide)
        #expect(out == .switchTo(.en, midSentence: false))
        // Nothing foreign was heard: the app stays as it is.
        var calm = LanguageConfirmer()
        let stays = calm.finish(text: "Ramesh ko 200", wordLang: .hi, aiLang: nil, aiProb: nil, ms: 3000, current: .hi, fallback: .en, decide: decide)
        #expect(stays == .none)
    }

    @Test func wordsNeedTwoAgreeingSentences() {
        var c = LanguageConfirmer()
        let first = c.finish(text: "आजचा हिशोब", wordLang: .mr, aiLang: nil, aiProb: nil, ms: 2000, current: .hi, fallback: .hi, decide: decide)
        #expect(first == .none)
        c.begin()
        let second = c.finish(text: "रमेशने भरले", wordLang: .mr, aiLang: nil, aiProb: nil, ms: 2000, current: .hi, fallback: .hi, decide: decide)
        #expect(second == .switchTo(.mr, midSentence: false))
    }

    @Test func oneScriptReadingPerMoment() {
        var c = LanguageConfirmer()
        for ms in [600.0, 900, 1500] {
            _ = c.add(LangEvidence(lang: .ta, prob: 1, ms: ms, source: .script), current: .ta, fallback: .ta, listening: true, decide: decide)
        }
        #expect(c.evidence.map(\.ms) == [600, 1500])
        #expect(!c.foreign)
    }

    @Test func tamilLettersSwitchTheAppAndTheRecognizer() {
        engine.setCustomers(engine.seedCustomers())
        let live = LiveSession(engine: engine, server: Server())
        let host = FakeHost()
        live.host = host
        live.begin()
        // v9: never on two words; a sentence with three words that carry meaning switches.
        live.interim("ரமேஷுக்கு இரண்டு")
        #expect(host.switched.isEmpty)
        live.interim("ரமேஷுக்கு இரண்டு கிலோ அரிசி")
        #expect(host.switched == [FakeHost.Switch(lang: .ta, midSentence: true)])
        #expect(live.note == LangNote(lang: .ta, confirmed: true))
    }

    @Test func anUnsureProbeShowsNothingAndTheEndGivesTheDefault() {
        let live = LiveSession(engine: engine, server: Server())
        let host = FakeHost()
        live.host = host
        live.begin()
        live.langHeard(.bn, prob: 0.6, ms: 2500)
        // v9c: a language only suspected shows no hint (it flickered "मराठी…" on Hindi audio); only a switch shows one.
        let note = live.note
        #expect(note == nil)
        #expect(host.switched.isEmpty)
        // Still not confirmed when the sentence ends: v9 never switches on a short sentence, and English needs two full
        // English sentences and a sure AI reading.
        live.finish(text: "Ramesh ko 200", wordLang: .hi, aiLang: nil, aiProb: nil)
        #expect(host.switched.isEmpty)
    }

    @Test func aChipTapPinsAHintAndListeningGoesOn() throws {
        engine.setCustomers(engine.seedCustomers())
        engine.useBook(entries: engine.seedEntries(), menu: [])
        let live = LiveSession(engine: engine, server: Server())
        let host = FakeHost()
        live.host = host
        live.begin()
        live.interim("Ramesh ko do kilo")
        let chip = try #require(live.top.first)
        #expect(chip.key == "person:c1")
        live.toggle(chip)
        #expect(live.hints.customerId == "c1")
        #expect(host.pinned == 1 && host.isListeningNow)
        #expect(live.top.first?.pinned == true)
        live.toggle(try #require(live.top.first))
        #expect(live.hints.isEmpty)
        live.end()
        #expect(live.hints.isEmpty && live.top.isEmpty)
    }
}

@MainActor
private final class FakeHost: LiveHost {
    var lang: Lang = .hi
    var fallbackLang: Lang = .en
    var isRestaurant = false
    var isListeningNow = true
    var isOnline = false
    var menu: [MenuItem] = []
    struct Switch: Equatable {
        let lang: Lang
        let midSentence: Bool
    }

    var switched: [Switch] = []
    var pinned = 0

    func knowsCustomer(_ id: String) -> Bool { true }
    func understandPeople() -> [Server.UnderstandRequest.Choice] { [] }
    func confirmLanguage(_ l: Lang, midSentence: Bool) -> Bool {
        switched.append(Switch(lang: l, midSentence: midSentence))
        lang = l
        return true
    }
    func hintsChanged() { pinned += 1 }
}

// MARK: - Orders

struct OrderTotalTests {
    @Test func addingSettingAndTotals() {
        var o = OrderBook.new(table: 4)
        #expect(o.status == .open && o.table == 4 && o.total == 0 && o.id.hasPrefix("o"))
        OrderBook.add([("idli", 2), ("chai", 1), ("ghost", 3), ("chai", 0.4)], to: &o, menu: testMenu)
        #expect(o.lines.map(\.itemId) == ["idli", "chai"])
        #expect(o.total == 100)
        // A half portion counts as one, as Math.round(0.5) does.
        OrderBook.add([("chai", 0.5), ("biryani", 1)], to: &o, menu: testMenu)
        #expect(o.lines.first { $0.itemId == "chai" }?.qty == 2)
        #expect(o.total == 369.5)
        OrderBook.setQty(0, of: "idli", on: &o, menu: testMenu)
        #expect(!o.lines.contains { $0.itemId == "idli" })
        #expect(o.total == 289.5)
        OrderBook.setQty(3, of: "idli", on: &o, menu: testMenu)
        #expect(o.total == 409.5)
        OrderBook.setTable(1000, on: &o)
        #expect(o.table == nil)
        let name = { (id: String) in testMenu.first { $0.id == id }?.title(.hi) ?? id }
        #expect(OrderBook.summary(o, name: name) == "2 मसाला चाय, 1 Chicken Biryani, 3 इडली")
    }

    @Test func aLineKeepsThePriceItWasOrderedAt() {
        var o = OrderBook.new()
        OrderBook.add([("idli", 2)], to: &o, menu: testMenu)
        var dearer = testMenu
        dearer[0].price = 60
        OrderBook.add([("idli", 1)], to: &o, menu: dearer)
        #expect(o.lines == [OrderLine(itemId: "idli", qty: 3, price: 40)])
        #expect(o.total == 120)
    }

    @Test func payingAndKhata() {
        var o = OrderBook.new()
        #expect(!OrderBook.pay(&o, by: "cash"))
        #expect(!OrderBook.canKhata(o))
        OrderBook.add([("chai", 2)], to: &o, menu: testMenu)
        #expect(OrderBook.canKhata(o))
        #expect(OrderBook.pay(&o, by: "upi"))
        #expect(o.status == .paid && o.paidBy == "upi" && o.paidAt != nil)
        #expect(!OrderBook.pay(&o, by: "cash"))
        // A settled order no longer changes.
        OrderBook.add([("idli", 1)], to: &o, menu: testMenu)
        #expect(o.total == 40 && !OrderBook.canKhata(o))
    }

    @Test func numbersOfTheDayAndTheHomeList() {
        let cal = Calendar.current
        let noon = cal.date(bySettingHour: 12, minute: 0, second: 0, of: .now) ?? .now
        let a = OrderBook.new(now: noon.addingTimeInterval(-3600))
        var b = OrderBook.new(now: noon.addingTimeInterval(-1800))
        OrderBook.add([("chai", 1)], to: &b, menu: testMenu)
        OrderBook.pay(&b, by: "cash")
        let c = OrderBook.new(now: noon)
        let yesterday = OrderBook.new(now: noon.addingTimeInterval(-86400))
        let all = [yesterday, a, b, c]
        #expect([a, b, c].map { OrderBook.number(of: $0, in: all) } == [1, 2, 3])
        #expect(OrderBook.number(of: yesterday, in: all) == 1)
        let today = OrderBook.on(noon, in: all)
        #expect(today.map(\.id) == [c.id, b.id, a.id])
        #expect(OrderBook.homeOrder(today).map(\.id) == [c.id, a.id, b.id])
    }

    @MainActor
    @Test func theEngineAgreesOnTotalsAndNames() throws {
        let engine = try bundledEngine()
        engine.useBook(entries: [], menu: testMenu)
        let lines = [OrderLine(itemId: "idli", qty: 3, price: 40), OrderLine(itemId: "biryani", qty: 1, price: 249.5)]
        #expect(engine.orderTotal(lines) == OrderBook.linesTotal(lines))
        for l in Lang.allCases {
            let names = engine.itemNames(l)
            for m in testMenu { #expect(names[m.id] == m.title(l)) }
        }
    }

    @Test func ordersCrossAsTheWebWritesThem() throws {
        let json = #"{"id":"seedo27","at":"2026-12-12T09:26:00.000Z","table":4,"lines":[{"itemId":"masala_chai","qty":2,"price":20}],"total":40,"status":"open","customerId":null}"#
        let o = try JSONDecoder().decode(Order.self, from: Data(json.utf8))
        #expect(o.table == 4 && o.status == .open && o.customerId == nil && o.total == 40)
        let again = try JSONDecoder().decode(Order.self, from: try JSONEncoder().encode(o))
        #expect(again == o)
        let one = try JSONDecoder().decode(MenuItem.self, from: Data(#"{"id":"x","name":"Thali","price":"120"}"#.utf8))
        #expect(one.name == ["en": "Thali"] && one.title(.ta) == "Thali" && one.listedCourse == "main" && one.isVeg)
    }
}

// MARK: - Backup v3

@MainActor
struct BackupV3Tests {
    let schema = bolKhataSchema()
    let container: ModelContainer
    let ledger: Ledger
    let profile: ShopProfile

    init() throws {
        container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        ledger = Ledger(context: container.mainContext)
        profile = ShopProfile(shop: "Sai Krupa", lang: "hi", onboarded: true)
        profile.businessKind = .restaurant
        container.mainContext.insert(profile)
    }

    @Test func menuAndOrdersRoundTrip() throws {
        let c = try ledger.addCustomer(name: "Arjun Mehta", nameDev: "अर्जुन मेहता", lang: .hi)
        ledger.replaceMenu(testMenu)
        var paid = OrderBook.new(table: 2)
        OrderBook.add([("idli", 2)], to: &paid, menu: testMenu)
        OrderBook.pay(&paid, by: "upi")
        var khata = OrderBook.new()
        OrderBook.add([("chai", 3)], to: &khata, menu: testMenu)
        let e = ledger.addEntry(customer: c, kind: .credit, amount: khata.total, items: [], note: "3 Masala Chai", raw: "", cat: "meal", orderId: khata.id)
        khata.status = .khata
        khata.customerId = c.id
        khata.entryId = e.id
        ledger.save(order: paid)
        ledger.save(order: khata)
        #expect(ledger.menu() == testMenu)

        let data = try Backup.export(ledger: ledger, profile: profile)
        let json = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        #expect(json["v"] as? Int == 3)
        #expect((json["menu"] as? [Any])?.count == 3)
        #expect((json["orders"] as? [Any])?.count == 2)
        #expect((json["settings"] as? [String: Any])?["business"] as? String == "restaurant")

        let parsed = try Backup.parse(data)
        #expect(parsed.menu == testMenu)
        #expect(parsed.orders.count == 2)
        #expect(parsed.entries.first?["orderId"] as? String == khata.id)

        // A fresh install restores it.
        let other = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        let ledger2 = Ledger(context: other.mainContext)
        let profile2 = ShopProfile()
        other.mainContext.insert(profile2)
        Backup.restore(parsed, ledger: ledger2, profile: profile2)
        #expect(ledger2.menu() == testMenu)
        let back = ledger2.orders()
        #expect(Set(back.map(\.id)) == [paid.id, khata.id])
        let k = try #require(back.first { $0.id == khata.id })
        #expect(k.status == .khata && k.customerId == c.id && k.entryId == e.id && k.total == 60)
        let p = try #require(back.first { $0.id == paid.id })
        #expect(p.paidBy == "upi" && p.table == 2 && p.total == 80 && p.lines == paid.lines)
        #expect(ledger2.entries().first?.orderId == khata.id)
        #expect(profile2.businessKind == .restaurant)
    }

    @Test func eraseAllLeavesNothingBehind() throws {
        let c = try ledger.addCustomer(name: "Arjun Mehta", nameDev: nil, lang: .hi)
        ledger.addEntry(customer: c, kind: .credit, amount: 60, items: [], note: "", raw: "", cat: "meal")
        ledger.replaceMenu(testMenu)
        var o = OrderBook.new()
        OrderBook.add([("idli", 1)], to: &o, menu: testMenu)
        ledger.save(order: o)
        // Fetched first, as the app does at launch.
        #expect(!ledger.orders().isEmpty && !ledger.menu().isEmpty && !ledger.entries().isEmpty)
        ledger.eraseAll()
        #expect(ledger.orders().isEmpty)
        #expect(ledger.menu().isEmpty)
        #expect(ledger.entries().isEmpty)
        #expect(ledger.customers().isEmpty)
    }

    @Test func readsAVersion2Backup() throws {
        let json = #"{"v":2,"customers":[{"id":"c1","no":1,"name":"Ramesh"}],"entries":[],"settings":{"shop":"Ganesh"}}"#
        let p = try Backup.parse(Data(json.utf8))
        #expect(p.menu.isEmpty && p.orders.isEmpty)
        Backup.restore(p, ledger: ledger, profile: profile)
        #expect(profile.businessKind == .kirana)
        #expect(ledger.menu().isEmpty && ledger.orders().isEmpty)
        #expect(profile.extraSettings == nil)
    }

    @Test func refusesWhatItCannotRead() {
        let customers = #""customers":[{"id":"c1","no":1,"name":"A"}],"entries":[]"#
        let bad = [
            #"{"v":4,"#+customers+"}",
            "{"+customers+#","orders":[{"id":"o1","at":"2026-12-12T09:00:00Z","status":"khata","lines":[]}]}"#,
            "{"+customers+#","orders":[{"id":"o1","at":"2026-12-12T09:00:00Z","status":"open","customerId":"zz","lines":[]}]}"#,
            "{"+customers+#","orders":[{"id":"o1","at":"2026-12-12T09:00:00Z","status":"open","lines":[{"itemId":"x","qty":0,"price":5}]}]}"#,
            "{"+customers+#","menu":[{"id":"m1","name":{"xx":"Thali"},"price":10}]}"#,
            "{"+customers+#","menu":[{"id":"m1","name":"Thali","price":-1}]}"#,
            "{"+customers+#","menu":{"id":"m1"}}"#,
        ]
        for text in bad {
            #expect(throws: Backup.Failure.self, "\(text)") { try Backup.parse(Data(text.utf8)) }
        }
    }
}

// MARK: - Screens for screenshots

struct V6LaunchOptionsTests {
    @Test func readsTheNewScreens() {
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen", "live-rail"]).screen == .liveRail)
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen", "live-order"]).screen == .liveOrder)
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen", "order", "-BKDemo", "restaurant"]) == LaunchOptions(screen: .order, demo: "restaurant"))
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen", "menu"]).screen == .menu)
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen", "live-lang"]).screen == .liveLang)
    }
}
