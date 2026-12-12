import Foundation
import Testing
@testable import BolKhata

/// The shared engine (Resources/engine.js, bundled from src/) running in JavaScriptCore must understand
/// sentences exactly as the web app does.
@MainActor
struct EngineTests {
    let engine: Engine

    init() throws {
        let bundle = ([Bundle.main] + Bundle.allBundles).first { $0.url(forResource: "engine", withExtension: "js") != nil } ?? .main
        engine = try Engine(bundle: bundle)
    }

    private var seed: [EngineCustomer] { engine.seedCustomers() }

    @Test func loadsTheBundledEngine() {
        #expect(engine.version.count == 12)
        #expect(!engine.categories.isEmpty)
        #expect(engine.denominations.map(\.v) == [500, 200, 100, 50, 20, 10, 5, 2, 1])
        #expect(seed.count == 7)
    }

    @Test func creditWithoutCustomers() {
        let r = engine.interpret("Ramesh ko 120 udhaar", customers: [], uiLang: .hi)
        #expect(r.intent == .entry)
        #expect(r.type == .credit)
        #expect(r.amount == 120)
        #expect(r.guessName == "Ramesh")
    }

    @Test func paymentWithoutCustomers() {
        let r = engine.interpret("Imran ne 500 jama kiye", customers: [], uiLang: .hi)
        #expect(r.intent == .entry)
        #expect(r.type == .payment)
        #expect(r.amount == 500)
    }

    @Test func matchesKnownCustomers() {
        engine.setCustomers(seed)
        let r = engine.interpret("Ramesh ko 120 udhaar", uiLang: .hi)
        #expect(r.intent == .entry)
        #expect(r.customer?.no == 1)
        let p = engine.interpret("इमरान ने 500 जमा किए", uiLang: .hi)
        #expect(p.type == .payment)
        #expect(p.customer?.no == 3)
        #expect(p.amount == 500)
    }

    @Test func numberWordsAndCustomerNumbers() {
        engine.setCustomers(seed)
        let r = engine.interpret("तीन को दो सौ उधार", uiLang: .hi)
        #expect(r.customer?.no == 3)
        #expect(r.amount == 200)
        let m = engine.interpret("रमेशने तीनशे रुपये भरले", uiLang: .mr)
        #expect(m.type == .payment)
        #expect(m.amount == 300)
        #expect(m.lang == .mr)
        let nf = engine.interpret("42 ko 200 udhaar", uiLang: .hi)
        #expect(nf.intent == .notfound)
        #expect(nf.no == 42)
    }

    @Test func commands() {
        engine.setCustomers(seed)
        #expect(engine.interpret("naya grahak Suresh Pawar phone 98765 43210", uiLang: .hi).intent == .register)
        #expect(engine.interpret("Ramesh ko yaad dilao", uiLang: .hi).intent == .remind)
        #expect(engine.interpret("अनडू", uiLang: .hi).intent == .undo)
        #expect(engine.interpret("सबका कितना बाकी", uiLang: .hi).intent == .dues)
        #expect(engine.interpret("हाँ", uiLang: .hi).intent == .confirm)
        #expect(engine.interpret("नहीं", uiLang: .hi).intent == .cancel)
    }

    @Test func liveSensingWhileSpeaking() {
        engine.setCustomers(seed)
        let early = engine.sense("Ramesh ko do kilo", uiLang: .hi)
        #expect(early.kind == .credit)
        #expect(early.firm == false)
        let done = engine.settle(early, engine.sense("Ramesh ko do kilo chawal 120 udhaar", uiLang: .hi))
        #expect(done.kind == .credit)
        #expect(done.firm)
        #expect(done.amount == 120)
        #expect(done.customer?.id == "c1")
    }

    @Test func amountsAsNotesAndCoins() {
        let s = engine.split(1240)
        #expect(s.stacks.map(\.v) == [500, 200, 20])
        #expect(s.stacks.map(\.n) == [2, 1, 2])
        #expect(s.paise == 0)
    }

    @Test func repliesInEachLanguage() {
        let ramesh = seed[0]
        #expect(engine.balanceReply(ramesh, 120, .en) == "Ramesh Patil owes ₹120.")
        #expect(engine.balanceReply(ramesh, 0, .hi) == "रमेश पाटील का कुछ भी बाकी नहीं है।")
        #expect(engine.savedReply(type: .payment, amount: 500, ramesh, .mr) == "रमेश पाटील यांचे ₹500 जमा केले.")
        #expect(Money.inr(120000) == "₹1,20,000")
    }

    @Test func upiLinkWithoutWebAPIs() {
        // JavaScriptCore has no URLSearchParams; the bundle brings a stand-in that encodes like the browser.
        #expect(engine.upiLink(vpa: "shreeganesh@upi", payee: "Shree Ganesh Kirana", amount: 120)
                == "upi://pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=120.00&cu=INR&tn=BolKhata%20udhaar")
    }

    @Test func categories() {
        let rice = Item(key: "rice", name: "चावल", qty: 2, unit: "kg")
        #expect(engine.categorize(type: .credit, items: [rice], note: "", raw: "") == "staples")
        #expect(engine.categorize(type: .payment, items: [], note: "", raw: "") == "payment")
    }
}

struct BackupTests {
    @Test func acceptsAWebBackup() throws {
        let json = """
        {"v":2,"customers":[{"id":"c1","no":1,"name":"Ramesh Patil","nameDev":"रमेश पाटील","lang":"mr","phone":"+91 98000-00001"}],
         "entries":[{"id":"e1","customerId":"c1","type":"credit","amount":"120.456","items":[],"note":"2 kg चावल","raw":"","at":"2026-12-12T10:00:00.000Z","cat":"staples"}],
         "settings":{"shop":"Shree Ganesh Kirana","vpa":"shreeganesh@upi","handsFree":false},"photos":{"c1":"data:image/png;base64,AAAA","zz":"data:image/png;base64,AAAA"},"app":"bolkhata"}
        """
        let p = try Backup.parse(Data(json.utf8))
        #expect(p.customers.count == 1)
        #expect(p.customers[0]["phone"] as? String == "9800000001")
        #expect(p.entries[0]["amount"] as? Double == 120.46)
        #expect(p.photos.keys.sorted() == ["c1"])
        #expect(p.settings["shop"] as? String == "Shree Ganesh Kirana")
    }

    @Test func refusesWhatIsNotABackup() {
        #expect(throws: Backup.Failure.self) { try Backup.parse(Data("{\"hello\":1}".utf8)) }
        let dupe = #"{"customers":[{"id":"a","no":1,"name":"A"},{"id":"b","no":1,"name":"B"}],"entries":[]}"#
        #expect(throws: Backup.Failure.self) { try Backup.parse(Data(dupe.utf8)) }
        let orphan = #"{"customers":[{"id":"a","no":1,"name":"A"}],"entries":[{"id":"e","customerId":"x","type":"credit","amount":5,"at":"2026-01-01T00:00:00Z"}]}"#
        #expect(throws: Backup.Failure.self) { try Backup.parse(Data(orphan.utf8)) }
    }
}

struct OnboardingTests {
    @Test func readsSpokenUPI() {
        #expect(Onboarding.upi("ramesh at the rate okaxis") == "ramesh@okaxis")
        #expect(Onboarding.upi("shree.ganesh@upi") == "shree.ganesh@upi")
        #expect(Onboarding.upi("no idea") == nil)
    }

    @Test func readsLanguageNames() {
        #expect(Onboarding.language(in: "मराठी") == .mr)
        #expect(Onboarding.language(in: "English please") == .en)
        #expect(Onboarding.language(in: "हिंदी में") == .hi)
    }

    @Test func dropsTheFrameAroundAName() {
        #expect(Onboarding.clean("मेरी दुकान का नाम गणेश किराना है", step: .shop) == "गणेश किराना")
        #expect(Onboarding.clean("my shop is ganesh kirana", step: .shop) == "Ganesh Kirana")
    }
}

struct RewriterTests {
    @Test func canonicalCommandForm() {
        #expect(DealRewriter.canonical(kind: .credit, customer: "Ramesh", number: 0, amount: 120, items: "2 kg rice") == "Ramesh ko 2 kg rice 120 rupaye udhaar")
        #expect(DealRewriter.canonical(kind: .payment, customer: "", number: 7, amount: 500, items: "") == "7 number ne 500 rupaye jama kiye")
        #expect(DealRewriter.canonical(kind: .balance, customer: "Imran", number: 0, amount: 0, items: "") == "Imran ka kitna baaki")
        #expect(DealRewriter.canonical(kind: .other, customer: "x", number: 0, amount: 0, items: "") == nil)
    }
}
