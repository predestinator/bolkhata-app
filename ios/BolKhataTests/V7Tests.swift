import Foundation
import Testing
@testable import BolKhata

// v7 (docs/CONTRACTS-v7.md): endpointing on the microphone's energy, the card's countdown and undo, what a finished
// sentence does, the context for a question, and the screenshot screens of the two halves.

@MainActor
private func bundledEngine() throws -> Engine {
    let bundle = ([Bundle.main] + Bundle.allBundles).first { $0.url(forResource: "engine", withExtension: "js") != nil } ?? .main
    return try Engine(bundle: bundle)
}

/// `ms` of frames at one loudness, 40 ms each.
private func frames(_ rms: Float, ms total: Double, step: Double = 40) -> [EnergyFrame] {
    Array(repeating: EnergyFrame(rms: rms, ms: step), count: Int((total / step).rounded()))
}

/// Feeds the frames and returns what happened (nothing-events left out).
private func run(_ d: inout EndpointDetector, _ fs: [EnergyFrame]) -> [EndpointDetector.Event] {
    fs.map { d.feed($0) }.filter { $0 != .none }
}

private let quiet: Float = 0.003
private let voice: Float = 0.1

// MARK: - Endpointing
// Results go into locals before #expect: the macro must not see a mutating call or an inout argument.

struct EndpointDetectorTests {
    @Test func quietNeverStartsASentence() {
        var d = EndpointDetector()
        let room = run(&d, frames(quiet, ms: 5000))
        #expect(room.isEmpty)
        #expect(!d.inSentence)
        // Digital silence does not drag the floor to zero.
        let zero = run(&d, frames(0, ms: 2000))
        #expect(zero.isEmpty)
        #expect(d.floor >= VAD.standard.floorMin)
    }

    @Test func theSentenceEndsAfterOnePointEightSecondsOfQuiet() {
        // v8: 1.8 s by default (it was 1.2 s in v7), so nobody is rushed.
        #expect(VAD.standard.endSilenceMs == 1800)
        var d = EndpointDetector()
        let before = run(&d, frames(quiet, ms: 1000))
        let speech = run(&d, frames(voice, ms: 1000))
        let almost = run(&d, frames(quiet, ms: 1760))
        let still = d.inSentence
        let end = run(&d, frames(quiet, ms: 40))
        #expect(before.isEmpty)
        #expect(speech == [.started])
        #expect(almost.isEmpty && still)
        #expect(end == [.ended(speechMs: 1000)])
        #expect(!d.inSentence)
    }

    @Test func aPauseBetweenWordsDoesNotEndIt() {
        var d = EndpointDetector()
        let ev = run(&d, frames(quiet, ms: 500) + frames(voice, ms: 600) + frames(quiet, ms: 1200) + frames(voice, ms: 600) + frames(quiet, ms: 1800))
        #expect(ev == [.started, .ended(speechMs: 1200)])
    }

    @Test func aCoughIsNotASentence() {
        var d = EndpointDetector()
        let cough = run(&d, frames(quiet, ms: 500) + frames(voice, ms: 200) + frames(quiet, ms: 1800))
        #expect(cough == [.started, .discarded])
        // Exactly the minimum counts.
        let haan = run(&d, frames(voice, ms: 300, step: 50) + frames(quiet, ms: 1800))
        #expect(haan == [.started, .ended(speechMs: 300)])
    }

    @Test func anEndWordNeedsOnlyAShortPause() {
        var d = EndpointDetector()
        let speech = run(&d, frames(voice, ms: 800))
        d.endWordHeard = true
        let short = run(&d, frames(quiet, ms: 320))
        let end = run(&d, frames(quiet, ms: 40))
        #expect(speech == [.started])
        #expect(short.isEmpty)
        #expect(end == [.ended(speechMs: 800)])
        // Cleared with the sentence: the next one waits the full pause again.
        #expect(!d.endWordHeard)
        let next = run(&d, frames(voice, ms: 800) + frames(quiet, ms: 400))
        #expect(next == [.started])
    }

    @Test func aLoudRoomBecomesTheFloor() {
        var d = EndpointDetector()
        // A fan comes on: one stretch is taken for a sentence while the floor catches up, then the hum is quiet.
        let hum = run(&d, frames(0.05, ms: 15_000))
        #expect(hum.filter { $0 == .started }.count == 1)
        #expect(!d.inSentence)
        #expect(d.floor > 0.02)
        // Speech over the hum is still heard, and ends when only the hum is left.
        let speech = run(&d, frames(0.4, ms: 1000))
        let end = run(&d, frames(0.05, ms: 1800))
        #expect(speech == [.started])
        #expect(end == [.ended(speechMs: 1000)])
    }

    @Test func aLongSentenceIsCutAtTheLimit() {
        var d = EndpointDetector()
        // Talking on and on, with the short dips between words.
        let talk = (0..<50).flatMap { _ in frames(voice, ms: 400) + frames(quiet, ms: 200) }
        var t = 0.0
        var endedAt: Double?
        for f in talk {
            t += f.ms
            let e = d.feed(f)
            if case .ended = e, endedAt == nil { endedAt = t }
        }
        #expect(endedAt != nil)
        let at = endedAt ?? 0
        #expect(at >= VAD.standard.maxSentenceMs && at <= VAD.standard.maxSentenceMs + 40)
    }

    @Test func resetForgetsTheSentenceButNotTheRoom() {
        var d = EndpointDetector()
        _ = run(&d, frames(0.05, ms: 15_000))
        let floor = d.floor
        let speech = run(&d, frames(0.4, ms: 400))
        #expect(speech == [.started])
        d.reset()
        #expect(!d.inSentence && d.speechMs == 0)
        #expect(d.floor >= floor)
    }
}

struct EndWordsTests {
    @Test func endWordsCountOnlyAtTheEnd() {
        #expect(EndWords.endsSentence("Ramesh ko 50 udhaar bas"))
        #expect(EndWords.endsSentence("रमेश को 50 उधार, बस।"))
        #expect(EndWords.endsSentence("two idli and one chai, that’s all."))
        #expect(EndWords.endsSentence("जमा हो गया"))
        #expect(EndWords.endsSentence("இரண்டு இட்லி அவ்வளவுதான்"))
        #expect(EndWords.endsSentence("ਦੋ ਚਾਹ ਬਸ"))
        #expect(!EndWords.endsSentence("bas 50 rupaye"))
        #expect(!EndWords.endsSentence("basmati chawal"))
        #expect(!EndWords.endsSentence(""))
    }
}

// MARK: - The card's countdown and undo

struct AutoSaveTests {
    let t0 = Date(timeIntervalSinceReferenceDate: 1000)

    @Test func aFirmCardSavesItselfAfterSixSecondsWhenTurnedOn() {
        var a = AutoSave()
        a.propose(complete: true, firm: true, now: t0, auto: true)
        #expect(a.isCounting && a.isFirm && a.canSave && a.cardPending)
        #expect(abs(a.progress(now: t0 + 3) - 0.5) < 1e-9)
        let early = a.tick(now: t0 + 5.9)
        let due = a.tick(now: t0 + 6)
        let after = a.tick(now: t0 + 7)
        #expect(early == .none)
        #expect(due == .save)
        #expect(a.phase == .idle)
        #expect(after == .none)
    }

    @Test func speakingHoldsTheCountdown() {
        var a = AutoSave()
        a.propose(complete: true, firm: true, now: t0, auto: true)
        a.hold(now: t0 + 1)
        #expect(a.phase == .held(remaining: 5))
        let held = a.tick(now: t0 + 10)
        #expect(held == .none)
        a.resume(now: t0 + 10)
        #expect(a.phase == .counting(deadline: t0 + 15))
        let due = a.tick(now: t0 + 15)
        #expect(due == .save)
        // Held at the last moment: there is still time for a "no" afterwards.
        a.propose(complete: true, firm: true, now: t0, auto: true)
        a.hold(now: t0 + 5.8)
        a.resume(now: t0 + 8)
        #expect(a.phase == .counting(deadline: t0 + 9.5))
        // A card put up while someone speaks starts held, at zero.
        a.propose(complete: true, firm: true, now: t0, holding: true, auto: true)
        #expect(a.phase == .held(remaining: AutoSave.seconds))
        #expect(a.progress(now: t0) == 0)
        a.hold(remaining: 1.2)
        #expect(abs(a.progress(now: t0) - 0.8) < 1e-9)
    }

    @Test func anUnsureCardWaitsForYes() {
        var a = AutoSave()
        a.propose(complete: true, firm: false, now: t0)
        #expect(a.phase == .waiting(complete: true))
        #expect(!a.isFirm && a.canSave)
        let later = a.tick(now: t0 + 60)
        let yes = a.confirm()
        #expect(later == .none)
        #expect(yes == .save)
        #expect(a.phase == .idle)
    }

    @Test func anIncompleteCardCannotSave() {
        var a = AutoSave()
        a.propose(complete: false, firm: true, now: t0)
        #expect(a.phase == .waiting(complete: false))
        #expect(!a.canSave && a.cardPending)
        let yes = a.confirm()
        let no = a.cancel()
        #expect(yes == .none)
        #expect(no == .cancel)
        #expect(a.phase == .idle)
        let again = a.cancel()
        #expect(again == .none)
    }

    @Test func noStopsTheCountdown() {
        var a = AutoSave()
        a.propose(complete: true, firm: true, now: t0, auto: true)
        let no = a.cancel()
        let later = a.tick(now: t0 + 6)
        #expect(no == .cancel)
        #expect(later == .none)
    }

    @Test func theUndoLastsFiveSeconds() {
        var a = AutoSave()
        a.saved(now: t0)
        #expect(a.showsUndo && !a.cardPending)
        let inTime = a.undo(now: t0 + 4.9)
        #expect(inTime)
        #expect(!a.showsUndo)
        a.saved(now: t0)
        let late = a.undo(now: t0 + 5)
        let gone = a.tick(now: t0 + 5)
        #expect(!late)
        #expect(gone == .none)
        #expect(a.phase == .idle)
    }
}

// MARK: - What a finished sentence does

struct SentenceRoutingTests {
    @Test func yesAndNoNeedACard() {
        #expect(SentenceRouting.route(.confirm, text: "haan", cardPending: true) == .confirm)
        #expect(SentenceRouting.route(.confirm, text: "haan", cardPending: false) == .ignore)
        #expect(SentenceRouting.route(.cancel, text: "nahi", cardPending: true) == .cancel)
        #expect(SentenceRouting.route(.cancel, text: "nahi", cardPending: false) == .ignore)
        #expect(SentenceRouting.route(.undo, text: "galat", cardPending: false) == .undo)
    }

    @Test func rulesAnswerTheBookAndTheServerTheRest() {
        for intent in [Intent.balance, .period, .dues] {
            #expect(SentenceRouting.route(intent, text: "", cardPending: false) == .rules)
        }
        #expect(SentenceRouting.route(.question, text: "GST kya hai", cardPending: true) == .ask)
        for intent in [Intent.entry, .order, .register, .close, .open, .remind] {
            #expect(SentenceRouting.route(intent, text: "", cardPending: false) == .command)
        }
    }

    @Test func anUnknownSentenceThatAsksIsAQuestion() {
        #expect(SentenceRouting.route(.unknown, text: "kya mujhe kal doodh mangwana chahiye", cardPending: false) == .ask)
        #expect(SentenceRouting.route(.unknown, text: "aaj barish hogi?", cardPending: false) == .ask)
        #expect(SentenceRouting.route(.unknown, text: "should I keep more sugar this week", cardPending: false) == .ask)
        #expect(SentenceRouting.route(.unknown, text: "kal milte hain", cardPending: false) == .ignore)
        #expect(SentenceRouting.route(.unknown, text: "kal milte hain", cardPending: true) == .ignore)
    }

    @Test func questionWordsInEveryScript() {
        #expect(SentenceRouting.isQuestion("इस महीने कितनी बिक्री हुई"))
        #expect(SentenceRouting.isQuestion("या महिन्यात किती विक्री झाली"))
        #expect(SentenceRouting.isQuestion("এই মাসে কত বিক্রি হলো"))
        #expect(SentenceRouting.isQuestion("இந்த மாசம் எவ்வளவுன்னு சொல்லு"))
        #expect(SentenceRouting.isQuestion("ఈ నెల ఎంత అమ్మకం"))
        #expect(SentenceRouting.isQuestion("આ મહિને કેટલું વેચાયું"))
        #expect(SentenceRouting.isQuestion("ಈ ತಿಂಗಳು ಎಷ್ಟು ಮಾರಾಟ"))
        #expect(SentenceRouting.isQuestion("ଏହି ମାସ କେତେ ବିକ୍ରି"))
        #expect(SentenceRouting.isQuestion("ഈ മാസം എത്ര വിറ്റു"))
        #expect(SentenceRouting.isQuestion("ਇਸ ਮਹੀਨੇ ਕਿੰਨੀ ਵਿਕਰੀ"))
        #expect(SentenceRouting.isQuestion("who owes me the most"))
        #expect(!SentenceRouting.isQuestion("Ramesh ko do kilo chawal"))
        #expect(!SentenceRouting.isQuestion("is"))
        #expect(!SentenceRouting.isQuestion(""))
    }

    @Test func anOrderOnTheCardAddsUpItsDishes() {
        let lines = [OrderLine(itemId: "idli", qty: 2, price: 40), OrderLine(itemId: "chai", qty: 1, price: 20), OrderLine(itemId: "idli", qty: 1, price: 40)]
        #expect(PendingOrder.merged(lines) == [OrderLine(itemId: "idli", qty: 3, price: 40), OrderLine(itemId: "chai", qty: 1, price: 20)])
        let dishes = PendingOrder(text: "do idli", heardAs: nil, lang: .hi, reading: ParsedOrder(lines: [.init(itemId: "idli", qty: 2)]),
                                  lines: [OrderLine(itemId: "idli", qty: 2, price: 40)], total: 80)
        #expect(dishes.complete && dishes.firm)
        let vague = PendingOrder(text: "kuch meetha", heardAs: nil, lang: .hi,
                                 reading: ParsedOrder(vague: [.init(want: "sweet", suggestions: ["gulab_jamun"], qty: nil)]), lines: [], total: 0)
        #expect(vague.complete && !vague.firm)
        let nothing = PendingOrder(text: "table 4", heardAs: nil, lang: .hi, reading: ParsedOrder(table: 4), lines: [], total: 0)
        #expect(!nothing.complete)
    }

    @Test func theEngineSaysQuestion() throws {
        let json = #"{"raw":"GST kya hai?","lang":"hi","intent":"question","text":"GST kya hai?"}"#
        let cmd = try JSONDecoder().decode(Command.self, from: Data(json.utf8))
        #expect(cmd.intent == .question)
        #expect(cmd.text == "GST kya hai?")
    }
}

// MARK: - The context for a question, and the answer

@MainActor
struct AskTests {
    @Test func questionsReadAsQuestionsInTheEngine() throws {
        let engine = try bundledEngine()
        engine.setCustomers(engine.seedCustomers())
        #expect(engine.interpret("kya mujhe kal doodh mangwana chahiye?", uiLang: .hi).intent == .question)
        #expect(engine.interpret("Ramesh ne is mahine kitna diya?", uiLang: .hi).intent == .question)
        // The book answers what it can.
        #expect(engine.interpret("aaj kitni bikri hui?", uiLang: .hi).intent == .period)
        #expect(engine.interpret("Ramesh ko 250 udhaar", uiLang: .hi).intent == .entry)
    }

    @Test func theContextCarriesTheShopsNumbersAndNoPhones() throws {
        let engine = try bundledEngine()
        let customers = engine.seedCustomers()
        engine.setCustomers(customers)
        engine.useBook(entries: engine.seedEntries(), menu: [])
        let data = try #require(engine.askContext(question: "Ramesh ne is mahine kitna diya?", lang: .hi, shop: "Shree Ganesh Kirana",
                                                  business: .kirana, orders: []))
        #expect(data.count <= 6000)
        let ctx = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        for key in ["shop", "business", "today", "week", "month", "dues"] { #expect(ctx[key] != nil, "\(key)") }
        #expect(ctx["business"] as? String == "kirana")
        let named = try #require(ctx["customers"] as? [[String: Any]])
        #expect(named.first?["no"] as? Int == 1)
        #expect(ctx["menu"] == nil)
        let text = String(decoding: data, as: UTF8.self)
        for c in customers { if let phone = c.phone, !phone.isEmpty { #expect(!text.contains(phone)) } }
        #expect(!text.contains("phone") && !text.contains("vpa"))
    }

    @Test func aRestaurantsContextHasTheMenuAndTodaysOrders() throws {
        let engine = try bundledEngine()
        let book = try #require(engine.demoBook(.restaurant))
        engine.setCustomers(book.customers)
        engine.useBook(entries: book.entries, menu: book.menu)
        let data = try #require(engine.askContext(question: "aaj sabse zyada kya bika?", lang: .en, shop: "Sai Krupa Restaurant",
                                                  business: .restaurant, orders: book.orders))
        let ctx = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        #expect(ctx["business"] as? String == "restaurant")
        #expect((ctx["menu"] as? [Any])?.isEmpty == false)
        #expect(ctx["orders"] != nil)
        #expect(data.count <= 6000)
    }

    @Test func decodesTheAnswer() throws {
        let a = try JSONDecoder().decode(Server.Answer.self, from: Data(#"{"answer":"आज ₹1,200 की बिक्री हुई।","lang":"hi"}"#.utf8))
        #expect(a == Server.Answer(answer: "आज ₹1,200 की बिक्री हुई।", lang: "hi"))
        let bare = try JSONDecoder().decode(Server.Answer.self, from: Data(#"{"answer":"OK"}"#.utf8))
        #expect(bare.lang == nil)
        #expect(Server.maxQuestionChars == 500)
    }
}

// MARK: - Screenshots of the two halves

struct SplitScreenLaunchTests {
    @Test func readsTheNewScreens() {
        for name in ["mid", "card", "answer"] {
            let o = LaunchOptions(arguments: ["BolKhata", "-BKScreen", name, "-BKLang", "ta"])
            #expect(o.screen?.rawValue == name)
            #expect(o.lang == .ta)
        }
    }
}
