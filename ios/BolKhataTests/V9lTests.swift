import Foundation
import SwiftData
import Testing
@testable import BolKhata

// v9l: WhatsApp reminders and receipts (the words and links the server is sent), the one-time launch set-up, and the
// answer board. Placeholder numbers only (98000 0000x, as in the demo book). Results go into locals before #expect.

struct V9lLinkTests {
    @Test func amountsHaveTwoDecimalsAndADot() {
        let whole = UPIPay.amount(120)
        let half = UPIPay.amount(1240.5)
        let paise = UPIPay.amount(99.999)
        let lakh = UPIPay.amount(100_000)
        #expect(whole == "120.00")
        #expect(half == "1240.50")
        #expect(paise == "100.00")
        #expect(lakh == "100000.00")
    }

    @Test func upiLinkMatchesTheWebApp() {
        // src/upi.js upiLink({ vpa: 'shreeganesh@upi', payee: 'Shree Ganesh Kirana', amount: 120 })
        let link = UPIPay.upiLink(vpa: "shreeganesh@upi", payee: "Shree Ganesh Kirana", amount: 120)
        #expect(link == "upi://pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=120.00&cu=INR&tn=BolKhata%20udhaar")
    }

    @Test func queryEncodesAsURLSearchParams() {
        let q = UPIPay.query([("pn", "Ram & Sons (Pune)! ~'*")])
        #expect(q == "pn=Ram%20%26%20Sons%20%28Pune%29%21%20%7E%27*")
    }

    @Test func payPageCarriesTheBalanceAndLanguage() {
        let page = UPIPay.payPage(vpa: "shreeganesh@upi", payee: "Shree Ganesh Kirana", amount: 1240.5, lang: "hi")
        #expect(page == "https://bolkhata-in.fly.dev/pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=1240.50&tn=BolKhata%20udhaar&l=hi")
    }

    @Test func payPageRefusesWhatThePageWouldRefuse() {
        let tooSmall = UPIPay.payPage(vpa: "shreeganesh@upi", payee: "Ganesh", amount: 0.5)
        let tooBig = UPIPay.payPage(vpa: "shreeganesh@upi", payee: "Ganesh", amount: 2_000_000)
        let badVPA = UPIPay.payPage(vpa: "shreeganesh", payee: "Ganesh", amount: 100)
        let noName = UPIPay.payPage(vpa: "shreeganesh@upi", payee: "  ", amount: 100)
        #expect(tooSmall == nil && tooBig == nil && badVPA == nil && noName == nil)
    }

    @Test func upiIDs() {
        let good = ["shreeganesh@upi", "a.b-c_d@okhdfcbank", "9800000001@ybl"].map(UPIPay.validVPA)
        let bad = ["a@upi", "no-at-sign", "two@@upi", "x@1bank", "x@ok.bank", "name with space@upi"].map(UPIPay.validVPA)
        #expect(good.allSatisfy { $0 })
        #expect(bad.allSatisfy { !$0 })
    }
}

struct V9lMessageTests {
    let shop = ShopDetails(shop: "Shree Ganesh Kirana", phone: "9876543210", vpa: "shreeganesh@upi")
    let ramesh = Recipient(name: "Ramesh Patil", nameDev: "रमेश पाटील", phone: "9800000001", lang: "mr")

    @Test func reminderInMarathiWithThePayPage() {
        let m = WhatsAppMessage.reminder(to: ramesh, balance: 1250, shop: shop)
        let link = "https://bolkhata-in.fly.dev/pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=1250.00&tn=BolKhata%20udhaar&l=mr"
        #expect(m.to == "919800000001")
        #expect(m.template == .paymentReminder)
        #expect(m.lang == "mr")
        #expect(m.params == ["रमेश पाटील", "Shree Ganesh Kirana (98765 43210)", "₹1,250", "UPI ने shreeganesh@upi वर: \(link)"])
        #expect(m.text.hasPrefix("नमस्कार रमेश पाटील, Shree Ganesh Kirana (98765 43210) कडून पैसे भरण्याची आठवण."))
        #expect(m.text.contains(link))
    }

    @Test func reminderWithoutUPIAsksToPayAtTheShop() {
        // Tamil has no template of its own: the English one is sent.
        let imran = Recipient(name: "Imran Shaikh", phone: "+91 98000 00003", lang: "ta")
        let m = WhatsAppMessage.reminder(to: imran, balance: 300, shop: ShopDetails(shop: "Ganesh"))
        #expect(m.lang == "en")
        #expect(m.to == "919800000003")
        #expect(m.params == ["Imran Shaikh", "Ganesh", "₹300", "at the shop"])
        #expect(m.text == "Hello Imran Shaikh, this is a payment reminder from Ganesh. Your pending balance is ₹300. You can pay at the shop. Thank you.")
    }

    @Test func aLongShopNameDropsTheLinkNotTheReminder() {
        let long = ShopDetails(shop: String(repeating: "श्री गणेश किराना ", count: 3), vpa: "shreeganesh@upi")
        let m = WhatsAppMessage.reminder(to: ramesh, balance: 500, shop: long)
        let total = m.params.reduce(0) { $0 + $1.unicodeScalars.count }
        #expect(m.params[3] == "UPI ने shreeganesh@upi वर")
        #expect(total <= WhatsAppMessage.paramsChars)
    }

    @Test func noNumberMeansNoRecipient() {
        let m = WhatsAppMessage.reminder(to: Recipient(name: "Lakshmi", phone: "", lang: "hi"), balance: 80, shop: shop)
        #expect(m.to.isEmpty)
        #expect(m.params[0] == "Lakshmi")
    }

    @Test func receiptSaysWhatWasWrittenAndTheBalance() throws {
        let at = try #require(ISODate.parse("2026-12-12T06:30:00.000Z"))
        let en = Recipient(name: "Ramesh Patil", nameDev: "रमेश पाटील", phone: "9800000001", lang: "en")
        let credit = WhatsAppMessage.receipt(to: en, kind: .credit, amount: 120, note: "2 kg rice", at: at, balance: 1370, shop: shop)
        let paid = WhatsAppMessage.receipt(to: Recipient(name: "Imran", phone: "9800000003", lang: "hi"), kind: .payment, amount: 300,
                                           note: "ignored", at: at, balance: -50, shop: shop)
        #expect(credit.template == .billReceipt)
        #expect(credit.params[0] == "Ramesh Patil")
        #expect(credit.params[2].hasPrefix("₹120 credit (2 kg rice), "))
        #expect(credit.params[3] == "₹1,370")
        #expect(credit.text.hasPrefix("Hello Ramesh Patil, Shree Ganesh Kirana (98765 43210) has recorded this in your account: ₹120 credit"))
        #expect(paid.params[2].hasPrefix("₹300 जमा, "))
        #expect(paid.params[3] == "₹0")
    }

    @Test func paramsAreOneCleanLine() {
        let joined = WhatsAppMessage.cleanParam("  Ramesh\n\tPatil   ji ")
        let empty = WhatsAppMessage.cleanParam(" \n ")
        let long = WhatsAppMessage.cleanParam(String(repeating: "a", count: 400))
        #expect(joined == "Ramesh Patil ji")
        #expect(empty == "-")
        #expect(long.count == 300)
    }

    @Test func phonesAsTheServerReadsThem() {
        let plus = PhoneNumber.e164("+91 98765 43210")
        let trunk = PhoneNumber.e164("09876543210")
        let bare = PhoneNumber.e164("9876543210")
        let intl = PhoneNumber.e164("0091-98765-43210")
        let short = PhoneNumber.e164("12345")
        let letters = PhoneNumber.e164("98765abc10")
        #expect(plus == "919876543210" && trunk == "919876543210" && bare == "919876543210" && intl == "919876543210")
        #expect(short == nil && letters == nil)
        #expect(PhoneNumber.pretty("919876543210") == "98765 43210")
        #expect(PhoneNumber.pretty("+44 20 7946 0000") == "+44 20 7946 0000")
    }

    @Test func aRepeatedReminderHasTheSameKey() {
        let now = Date(timeIntervalSince1970: 1_765_500_000)
        let a = WhatsAppMessage.reminderKey(customerId: "c1", balance: 1250, now: now)
        let b = WhatsAppMessage.reminderKey(customerId: "c1", balance: 1250, now: now.addingTimeInterval(60))
        let newBalance = WhatsAppMessage.reminderKey(customerId: "c1", balance: 1300, now: now)
        let nextDay = WhatsAppMessage.reminderKey(customerId: "c1", balance: 1250, now: now.addingTimeInterval(86_400))
        let receipt = WhatsAppMessage.receiptKey(entryId: "emk2x9abcd", balance: 1370)
        #expect(a == b)
        #expect(a != newBalance && a != nextDay)
        #expect(receipt == "receipt-emk2x9abcd-137000")
        #expect([a, receipt].allSatisfy { k in k.count <= 255 && k.unicodeScalars.allSatisfy { (0x21...0x7E).contains($0.value) } })
    }

    @Test func everyWordInEveryLanguage() {
        let empty = SendWords.allCases.flatMap { w in Lang.allCases.filter { w.t($0).isEmpty } }
        let unnamed = Lang.allCases.filter {
            !SendWords.sentLine(.reminder, name: "Ramesh", $0).contains("Ramesh") || !SendWords.sentLine(.receipt, name: "Ramesh", $0).contains("Ramesh")
        }
        #expect(empty.isEmpty)
        #expect(unnamed.isEmpty)
    }

    @Test func theRemindReadingNamesTheCustomer() {
        let who = RemindTarget.whoId(in: Data(#"{"intent":"remind","whoId":"c3","confidence":0.9}"#.utf8))
        let byCustomerId = RemindTarget.whoId(in: Data(#"{"intent":"remind","customerId":"c4"}"#.utf8))
        let nobody = RemindTarget.whoId(in: Data(#"{"intent":"remind","whoId":null}"#.utf8))
        let junk = RemindTarget.whoId(in: Data("not json".utf8))
        #expect(who == "c3")
        #expect(byCustomerId == "c4")
        #expect(nobody == nil && junk == nil)
    }
}

struct V9lLaunchTests {
    @Test func addCustomerAndVPAParse() {
        let o = LaunchOptions(arguments: ["BolKhata", "-BKAddCustomer", "Ramesh Patil|+919800000001", "-BKVPA", "shop@upi"])
        #expect(o.addCustomer == LaunchOptions.NewCustomer(name: "Ramesh Patil", phone: "+919800000001"))
        #expect(o.vpa == "shop@upi")
        #expect(o.screen == nil)
        #expect(!o.isEmpty)
    }

    @Test func malformedSetupIsIgnored() {
        let noBar = LaunchOptions(arguments: ["BolKhata", "-BKAddCustomer", "Ramesh +919800000001"])
        let noName = LaunchOptions(arguments: ["BolKhata", "-BKAddCustomer", " |+919800000001"])
        let badPhone = LaunchOptions(arguments: ["BolKhata", "-BKAddCustomer", "Ramesh|12345"])
        let badVPA = LaunchOptions(arguments: ["BolKhata", "-BKVPA", "not a upi id"])
        let missing = LaunchOptions(arguments: ["BolKhata", "-BKVPA"])
        #expect(noBar.isEmpty && noName.isEmpty && badPhone.isEmpty && badVPA.isEmpty && missing.isEmpty)
    }

    @Test func spacesAroundTheBarAreTrimmed() {
        let o = LaunchOptions(arguments: ["BolKhata", "-BKAddCustomer", "रमेश पाटील | 98000 00001"])
        #expect(o.addCustomer == LaunchOptions.NewCustomer(name: "रमेश पाटील", phone: "98000 00001"))
    }
}

@MainActor
struct V9lLaunchSetupTests {
    /// Held for the whole test: a model instance dies with the container it was inserted into.
    let container: ModelContainer
    let ledger: Ledger

    init() throws {
        let schema = bolKhataSchema()
        container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        ledger = Ledger(context: container.mainContext)
    }

    @Test func addingTwiceAddsOnce() {
        let first = LaunchSetup.addCustomerOnce(name: "Ramesh Patil", nameDev: nil, phone: "+919800000001", lang: .hi, ledger: ledger)
        let again = LaunchSetup.addCustomerOnce(name: "Ramesh", nameDev: nil, phone: "98000 00001", lang: .hi, ledger: ledger)
        let all = ledger.customers()
        #expect(first != nil)
        #expect(again == nil)
        #expect(all.count == 1)
        #expect(all.first?.phone == "9800000001")
        #expect(all.first?.name == "Ramesh Patil")
    }

    @Test func anotherNumberIsAnotherCustomer() {
        LaunchSetup.addCustomerOnce(name: "Ramesh Patil", nameDev: nil, phone: "+919800000001", lang: .hi, ledger: ledger)
        LaunchSetup.addCustomerOnce(name: "Ramesh Patil", nameDev: nil, phone: "+919800000002", lang: .hi, ledger: ledger)
        let bad = LaunchSetup.addCustomerOnce(name: "Nobody", nameDev: nil, phone: "123", lang: .hi, ledger: ledger)
        let count = ledger.customers().count
        #expect(count == 2)
        #expect(bad == nil)
    }
}

@MainActor
struct V9lBoardTests {
    let container: ModelContainer
    let ledger: Ledger

    init() throws {
        let schema = bolKhataSchema()
        container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        ledger = Ledger(context: container.mainContext)
    }

    private func write(_ c: Customer, _ kind: EntryKind, _ amount: Double, note: String = "", at: Date = .now) {
        ledger.addEntry(customer: c, kind: kind, amount: amount, items: [], note: note, raw: "", cat: "other", at: at)
    }

    @Test func duesBiggestFirstWithTheTotal() throws {
        let asha = try ledger.addCustomer(name: "Asha", nameDev: nil, lang: .en)
        let bala = try ledger.addCustomer(name: "Bala", nameDev: nil, lang: .en)
        let chetan = try ledger.addCustomer(name: "Chetan", nameDev: nil, lang: .en)
        write(asha, .credit, 200)
        write(bala, .credit, 900)
        write(chetan, .credit, 100)
        write(chetan, .payment, 100)
        let board = AnswerBoardData.build(BoardAnswer(intent: "dues"), ledger: ledger, lang: .en, text: nil, asking: true)
        guard case .dues(let people, let total, let count) = board.content else { Issue.record("not dues"); return }
        #expect(people.map(\.name) == ["Bala", "Asha"])
        #expect(people.allSatisfy { $0.latestEntryId != nil })
        #expect(total == 1100)
        #expect(count == 2)
        #expect(board.asking && board.text == nil)
    }

    @Test func oneCustomerWithTheLastThree() throws {
        let asha = try ledger.addCustomer(name: "Asha", nameDev: nil, lang: .en)
        let now = Date.now
        write(asha, .credit, 100, note: "first", at: now.addingTimeInterval(-400))
        write(asha, .credit, 200, note: "second", at: now.addingTimeInterval(-300))
        write(asha, .payment, 50, at: now.addingTimeInterval(-200))
        write(asha, .credit, 75, note: "last", at: now.addingTimeInterval(-100))
        let board = AnswerBoardData.build(BoardAnswer(intent: "balance", whoId: asha.id), ledger: ledger, lang: .en, text: "Asha owes ₹325.",
                                          asking: false)
        guard case .customer(let p, let rows) = board.content else { Issue.record("not a customer"); return }
        #expect(p.balance == 325)
        #expect(rows.map(\.amount) == [75, 50, 200])
        #expect(rows.map(\.kind) == [.credit, .payment, .credit])
        #expect(p.latestEntryId == rows.first?.id)
        #expect(board.text == "Asha owes ₹325.")
    }

    @Test func periodTotalsForToday() throws {
        let asha = try ledger.addCustomer(name: "Asha", nameDev: nil, lang: .en)
        write(asha, .credit, 400)
        write(asha, .payment, 150)
        let today = AnswerBoardData.build(BoardAnswer(intent: "period", period: "today"), ledger: ledger, lang: .en, text: nil, asking: false)
        let odd = AnswerBoardData.build(BoardAnswer(intent: "period", period: "fortnight"), ledger: ledger, lang: .en, text: nil, asking: false)
        #expect(today.content == .period("today", credit: 400, payment: 150, count: 2))
        #expect(odd.content == today.content)
    }

    @Test func aQuestionAboutNobodyIsWords() {
        let board = AnswerBoardData.build(BoardAnswer(intent: "question"), ledger: ledger, lang: .hi, text: "  आज ₹4,500 की बिक्री  ",
                                          asking: false)
        let blank = AnswerBoardData.build(BoardAnswer(intent: "question"), ledger: ledger, lang: .hi, text: " ", asking: true)
        #expect(board.content == .text)
        #expect(board.text == "आज ₹4,500 की बिक्री")
        #expect(blank.text == nil && blank.asking)
    }
}
