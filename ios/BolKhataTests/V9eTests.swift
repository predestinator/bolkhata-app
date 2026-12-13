import Foundation
import Testing
@testable import BolKhata

// v9e: press and hold to pick. The pure parts: tap or hold, "Card from" by business, what words nobody held may do, the
// hold's finals as one sentence, the stream's hold messages, and held readings outranking context in the real engine.
// Results go into locals before #expect.

@MainActor
private func bundledEngine() throws -> Engine {
    let bundle = ([Bundle.main] + Bundle.allBundles).first { $0.url(forResource: "engine", withExtension: "js") != nil } ?? .main
    return try Engine(bundle: bundle)
}

private let t0 = Date(timeIntervalSince1970: 1_000_000)

struct TalkPressTests {
    @Test func underAQuarterSecondIsATap() {
        let tap = TalkPress.isTap(0.1)
        let edge = TalkPress.isTap(0.249)
        let hold = TalkPress.isTap(0.25)
        let long = TalkPress.isTap(3)
        #expect(tap && edge)
        #expect(!hold && !long)
    }

    @Test func cardFromDefaultsFromTheBusiness() {
        let shop = CardFrom.defaultFor(.kirana)
        let hotel = CardFrom.defaultFor(.restaurant)
        #expect(shop == .held)
        #expect(hotel == .any)
    }

    @Test @MainActor func theProfileKeepsTheOwnersChoiceOverTheDefault() {
        let p = ShopProfile()
        p.businessKind = .restaurant
        let byDefault = p.cardSource
        p.cardSource = .held
        let chosen = p.cardSource
        p.reset()
        let afterReset = p.cardSource
        #expect(byDefault == .any && chosen == .held && afterReset == .held)
    }
}

struct TalkPolicyTests {
    @Test func inAShopWordsNobodyHeldStayContext() {
        let deal = TalkPolicy.ambient(cardFrom: .held, intent: "deal", cardAge: nil)
        let question = TalkPolicy.ambient(cardFrom: .held, intent: "question", cardAge: 5)
        #expect(deal == .preview && question == .final, "entries need the hold; questions are always answered")
    }

    @Test func inAShopAnUnheldYesSavesOnlyACardASecondOld() {
        let fresh = TalkPolicy.ambient(cardFrom: .held, intent: "confirm", cardAge: 0.4)
        let settled = TalkPolicy.ambient(cardFrom: .held, intent: "confirm", cardAge: 1.2)
        let noCard = TalkPolicy.ambient(cardFrom: .held, intent: "cancel", cardAge: nil)
        #expect(fresh == .preview)
        #expect(settled == .final)
        #expect(noCard == .preview)
    }

    @Test func inARestaurantAnyWordsBuildButNeverConfirm() {
        let deal = TalkPolicy.ambient(cardFrom: .any, intent: "deal", cardAge: nil)
        let yes = TalkPolicy.ambient(cardFrom: .any, intent: "confirm", cardAge: 10)
        let no = TalkPolicy.ambient(cardFrom: .any, intent: "cancel", cardAge: 10)
        #expect(deal == .final)
        #expect(yes == .preview && no == .preview)
    }

    @Test func readsTheIntentOfAReading() {
        let i = TalkPolicy.intent(of: Data(#"{"intent":"confirm","confidence":0.9}"#.utf8))
        let none = TalkPolicy.intent(of: Data("[]".utf8))
        #expect(i == "confirm" && none == nil)
    }
}

struct HoldWordsTests {
    @Test func everyFinalOfAHoldIsOneSentenceInOrder() {
        var h = HoldWords()
        h.begin(at: t0)
        h.add(seq: 4, text: "सौ दिए")
        h.add(seq: 3, text: " इमरान ने पाँच ")
        h.add(seq: 5, text: "  ")
        let held = h.held
        h.end(at: t0.addingTimeInterval(2))
        let ending = h.ending
        let text = h.text
        #expect(held && ending)
        #expect(text == "इमरान ने पाँच सौ दिए")
        #expect(h.has(seq: 3) && !h.has(seq: 5))
    }

    @Test func aFinalClosesTheOpenTurnAndResetForgetsAll() {
        var h = HoldWords()
        h.begin(at: t0)
        h.turnOpen = true
        h.add(seq: 1, text: "रमेश")
        let open = h.turnOpen
        h.reset()
        let collecting = h.collecting
        #expect(!open && !collecting && h.text.isEmpty)
    }

    @Test func theStreamIsToldOfThePressAndTheRelease() throws {
        let start = try JSONSerialization.jsonObject(with: Data(StreamMessage.hold(true).utf8)) as? [String: String]
        let end = try JSONSerialization.jsonObject(with: Data(StreamMessage.hold(false).utf8)) as? [String: String]
        #expect(start == ["type": "hold", "state": "start"])
        #expect(end == ["type": "hold", "state": "end"])
    }

    @Test func decodesTheHeldReading() {
        let e = StreamEvent.decode(#"{"type":"held","seq":7,"text":"इमरान ने पाँच सौ दिए","lang":"hi","langConfidence":0.93,"reading":{"intent":"deal","kind":"payment","whoId":"c3","amount":500}}"#)
        guard case .held(let seq, let text, let lang, let conf, let body)? = e else {
            Issue.record("not a held event")
            return
        }
        let r = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        #expect(seq == 7 && text == "इमरान ने पाँच सौ दिए" && lang == "hi" && conf == 0.93)
        #expect(r?["whoId"] as? String == "c3" && r?["amount"] as? Int == 500)
    }
}

// MARK: - The real engine

@MainActor
struct HeldSessionTests {
    private func session() throws -> DealSession {
        let people = [EngineCustomer(id: "c1", no: 1, name: "Ramesh Patil", nameDev: "रमेश पाटील", phone: "", lang: "hi"),
                      EngineCustomer(id: "c2", no: 2, name: "Sunita Jadhav", nameDev: nil, phone: "", lang: "mr"),
                      EngineCustomer(id: "c3", no: 3, name: "Imran Shaikh", nameDev: nil, phone: "", lang: "hi")]
        return try DealSession(bridge: try bundledEngine(),
                               context: ["lang": "hi", "business": "kirana", "customers": people.map(\.json), "entries": [Any]()])
    }

    private func reading(_ s: String) -> Data { Data(s.utf8) }

    @Test func aStreamReadingKeepsItsCustomerIdAndKind() throws {
        let s = try session()
        let snap = try s.apply(reading: reading(#"{"intent":"deal","kind":"payment","whoId":"c3","amount":500,"confidence":0.9}"#),
                               seq: s.nextSeq(), final: true, text: "इमरान ने पाँच सौ दिए", words: 5, at: t0)
        #expect(snap.slots?.who?.id == "c3")
        #expect(snap.slots?.kind?.value == "payment" && snap.slots?.amount?.value == 500)
    }

    @Test func aHeldAmountOutranksContextUntilTheDealEnds() throws {
        let s = try session()
        let held = try s.apply(reading: reading(#"{"intent":"deal","kind":"credit","whoId":"c1","amount":500,"confidence":0.6}"#),
                               seq: s.nextSeq(), final: true, text: "रमेश पाँच सौ उधार", words: 4, at: t0, held: true)
        let ambient = try s.apply(reading: reading(#"{"intent":"deal","amount":5,"confidence":0.99}"#),
                                  seq: s.nextSeq(), final: true, text: "पाँच", words: 1, at: t0.addingTimeInterval(3))
        let again = try s.apply(reading: reading(#"{"intent":"deal","amount":600,"confidence":0.9}"#),
                                seq: s.nextSeq(), final: true, text: "छह सौ", words: 2, at: t0.addingTimeInterval(5), held: true)
        #expect(held.slots?.amount?.locked == true)
        #expect(ambient.slots?.amount?.value == 500)
        #expect(again.slots?.amount?.value == 600)
    }
}

struct BareReplyTests {
    @Test func aDandaIsNoWordAndAYesAfterTheAppsVoiceIsTheOwners() {
        var echo = EchoGuard()
        echo.started(at: t0)
        echo.ended(at: t0.addingTimeInterval(1))
        let ask = "इमरान, ₹500 जमा?"
        let inTail = BareReply.answer("हाँ।", echo: echo, lastLine: ask, at: t0.addingTimeInterval(1.2))
        let after = BareReply.answer("हाँ।", echo: echo, lastLine: ask, at: t0.addingTimeInterval(1.5))
        let no = BareReply.answer("नहीं।", echo: echo, lastLine: nil, at: t0.addingTimeInterval(2))
        let echoOfYes = BareReply.answer("हाँ", echo: echo, lastLine: "हाँ?", at: t0.addingTimeInterval(2))
        let sentence = BareReply.answer("हाँ दो सौ उधार", echo: echo, lastLine: ask, at: t0.addingTimeInterval(2))
        #expect(inTail == nil)
        #expect(after == .save && no == .cancel)
        #expect(echoOfYes == nil && sentence == nil)
    }
}
