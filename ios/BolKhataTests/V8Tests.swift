import Foundation
import Testing
@testable import BolKhata

// v8 (docs/CONTRACTS-v8.md): pauses that follow what was said, the owner talking over the app, the card's save and
// clear words in eleven languages, cards put aside, options that settle, the server's reading against the rules', and
// set-up by voice. Results go into locals before #expect: the macro must not see a mutating call or an inout argument.

/// `ms` of frames at one loudness, 40 ms each.
private func frames(_ rms: Float, ms total: Double, step: Double = 40, muted: Bool = false) -> [EnergyFrame] {
    Array(repeating: EnergyFrame(rms: rms, ms: step, muted: muted), count: Int((total / step).rounded()))
}

private func run(_ d: inout EndpointDetector, _ fs: [EnergyFrame]) -> [EndpointDetector.Event] {
    fs.map { d.feed($0) }.filter { $0 != .none }
}

private let quiet: Float = 0.003
private let voice: Float = 0.1

// MARK: - Adaptive pauses

struct PacingTests {
    @Test func plainSentencesEndAfterTheUsualPause() {
        #expect(Pacing.pause(SentenceShape(text: "Ramesh ko 200 udhaar", kind: .credit, hasWho: true, hasAmount: true), awaitingReply: false) == .normal)
        #expect(Pacing.pause(SentenceShape(text: ""), awaitingReply: false) == .normal)
        #expect(Pacing.pause(SentenceShape(text: "kal milte hain"), awaitingReply: false) == .normal)
        #expect(Pacing.pause(SentenceShape(text: "Ramesh ka kitna baaki", kind: .balance, hasWho: true), awaitingReply: false) == .normal)
        #expect(Pacing.pause(SentenceShape(text: "do masala dosa", kind: .order), awaitingReply: false) == .normal)
    }

    @Test func anUnfinishedSentenceGetsMoreTime() {
        // A name without an amount, an amount without a name.
        #expect(Pacing.pause(SentenceShape(text: "Ramesh", hasWho: true), awaitingReply: false) == .incomplete)
        #expect(Pacing.pause(SentenceShape(text: "दो सौ रुपये", kind: .credit, hasAmount: true), awaitingReply: false) == .incomplete)
        // "aur", "and", "phir" (and the Hindi case endings) at the end, in several languages.
        for s in ["Ramesh ko 200 aur", "two kilo rice and", "रमेश को 200 और", "ரமேஷ் 200 அப்புறம்", "ਰਮੇਸ਼ 200 ਅਤੇ", "Ramesh ko", "రమేష్ 200 మరియు"] {
            #expect(Pacing.pause(SentenceShape(text: s, kind: .credit, hasWho: true, hasAmount: true), awaitingReply: false) == .incomplete, "\(s)")
        }
    }

    @Test func aOneWordReplyToTheCardIsQuick() {
        for s in ["haan", "nahi", "250", "Ramesh", "ஆமா", "हाँ"] {
            #expect(Pacing.pause(SentenceShape(text: s), awaitingReply: true) == .reply, "\(s)")
        }
        // Without a card nothing was asked; two words are no one-word reply; "aur" alone is not finished.
        #expect(Pacing.pause(SentenceShape(text: "haan"), awaitingReply: false) == .normal)
        #expect(Pacing.pause(SentenceShape(text: "Ramesh Patil", hasWho: true), awaitingReply: true) == .normal)
        #expect(Pacing.pause(SentenceShape(text: "aur"), awaitingReply: true) == .incomplete)
    }

    @Test func theDetectorWaitsAsLongAsThePauseSays() {
        #expect(VAD.standard.silence(for: .normal) == 1800)
        #expect(VAD.standard.silence(for: .incomplete) == 3000)
        #expect(VAD.standard.silence(for: .reply) == 900)
        var d = EndpointDetector()
        let first = run(&d, frames(voice, ms: 800))
        d.pause = .incomplete
        let waiting = run(&d, frames(quiet, ms: 2960))
        let end = run(&d, frames(quiet, ms: 40))
        let reset = d.pause
        #expect(first == [.started])
        #expect(waiting.isEmpty)
        #expect(end == [.ended(speechMs: 800)])
        // Back to the usual pause for the next sentence.
        #expect(reset == .normal)
        // A one-word reply ends after 0.9 s.
        let haan = run(&d, frames(voice, ms: 400))
        d.pause = .reply
        let quick = run(&d, frames(quiet, ms: 920))
        #expect(haan == [.started])
        #expect(quick == [.ended(speechMs: 400)])
    }

    @Test func framesFromWhileTheAppSpokeNeverStartASentence() {
        var d = EndpointDetector()
        let muted = run(&d, frames(0.4, ms: 2000, muted: true))
        #expect(muted.isEmpty)
        #expect(!d.inSentence)
    }
}

// MARK: - The owner talks over the app

struct BargeInTests {
    @Test func theAppsOwnVoiceNeverStopsIt() {
        var b = BargeInDetector()
        // The reply at the microphone: syllables up and down around a steady level, for four seconds.
        let reply = (0..<50).flatMap { i in frames(i % 3 == 0 ? 0.12 : 0.06, ms: 80) }
        var stopped = false
        for f in reply where b.feed(f) { stopped = true }
        #expect(!stopped)
    }

    @Test func theOwnerTalkingOverStopsIt() {
        var b = BargeInDetector()
        var early = false
        for f in frames(0.03, ms: 1200) where b.feed(f) { early = true }
        var at: Double?
        var t = 0.0
        for f in frames(0.3, ms: 600) {
            t += f.ms
            if b.feed(f) {
                at = t
                break
            }
        }
        #expect(!early)
        #expect(at != nil)
        #expect((at ?? 1000) <= 360)
    }

    @Test func aKnockIsNotTheOwner() {
        var b = BargeInDetector()
        var stopped = false
        for f in frames(0.03, ms: 1200) + frames(0.4, ms: 160) + frames(0.03, ms: 1000) where b.feed(f) { stopped = true }
        #expect(!stopped)
    }

    @Test func nothingCountsBeforeTheAppsLevelIsKnown() {
        var b = BargeInDetector()
        var stopped = false
        for f in frames(0.3, ms: 600) where b.feed(f) { stopped = true }
        #expect(!stopped)
    }
}

// MARK: - Saving and clearing the card by voice

struct CardWordsTests {
    @Test func saveWordsInElevenLanguages() {
        let said = [
            "haan", "haan ji", "theek hai", "ho gaya", "likh do", "save", "हाँ", "ठीक है", "हो गया", "लिख दो", // Hindi
            "yes", "okay", "that's right", // English
            "हो", "बरोबर आहे", // Marathi
            "হ্যাঁ", "ঠিক আছে", // Bengali
            "అవును", "సరే", // Telugu
            "ஆமா", "சரி", // Tamil
            "હા", "બરાબર", // Gujarati
            "ಹೌದು", "ಸರಿ", // Kannada
            "ହଁ", "ଠିକ୍ ଅଛି", // Odia
            "അതെ", "ശരി", // Malayalam
            "ਹਾਂ", "ਠੀਕ ਹੈ", // Punjabi
        ]
        for s in said { #expect(CardWords.reply(s) == .save, "\(s)") }
    }

    @Test func clearWordsInElevenLanguages() {
        let said = [
            "nahi", "cancel", "galat", "galat hai", "नहीं", "गलत", "रहने दो", // Hindi
            "no", "wrong", // English
            "नाही", "नको", // Marathi
            "না", "ভুল", // Bengali
            "వద్దు", "తప్పు", // Telugu
            "வேண்டாம்", "இல்லை", // Tamil
            "ના", "ખોટું", // Gujarati
            "ಬೇಡ", "ತಪ್ಪು", // Kannada
            "ନା", "ଭୁଲ", // Odia
            "വേണ്ട", "തെറ്റ്", // Malayalam
            "ਨਹੀਂ", "ਗਲਤ", // Punjabi
        ]
        for s in said { #expect(CardWords.reply(s) == .cancel, "\(s)") }
    }

    @Test func onlyAWholeReplyCounts() {
        #expect(CardWords.reply("Ramesh ko 200 udhaar") == nil)
        #expect(CardWords.reply("haan Ramesh ko 200") == nil)
        #expect(CardWords.reply("haan nahi") == nil)
        #expect(CardWords.reply("ji") == nil)
        #expect(CardWords.reply("") == nil)
        #expect(CardWords.reply("theek hai bhai") == .save)
        #expect(CardWords.reply("nahi bhai, rehne do") == .cancel)
        #expect(CardWords.reply("हाँ जी, ठीक है।") == .save)
        #expect(CardWords.reply("Haan!") == .save)
    }
}

// MARK: - The card waits; cards put aside

struct CardWaitsTests {
    @Test func byDefaultTheCardWaitsAndNeverSavesItself() {
        let t0 = Date(timeIntervalSinceReferenceDate: 1000)
        var a = AutoSave()
        a.propose(complete: true, firm: true, now: t0)
        let phase = a.phase
        let later = a.tick(now: t0 + 3600)
        #expect(phase == .waiting(complete: true))
        #expect(!a.isFirm && a.canSave)
        #expect(later == .none)
        #expect(AutoSave.seconds == 6)
    }

    @Test func nothingIsLostAndTheNewestComesBackFirst() {
        var w = WaitingStack<String>()
        let a = w.park("Ramesh 200")
        let b = w.park("Suresh 50")
        let count = w.count
        let latest = w.latest?.card
        let first = w.popLatest()
        let second = w.popLatest()
        let none = w.popLatest()
        #expect(a != b)
        #expect(count == 2)
        #expect(latest == "Suresh 50")
        #expect(first == "Suresh 50")
        #expect(second == "Ramesh 200")
        #expect(none == nil)
        #expect(w.isEmpty)
    }

    @Test func aTapBringsAnyOneBack() {
        var w = WaitingStack<String>()
        let one = w.park("one")
        w.park("two")
        w.park("three")
        let taken = w.take(one)
        let left = w.slots.map(\.card)
        let again = w.take(one)
        #expect(taken == "one")
        #expect(left == ["two", "three"])
        #expect(again == nil)
        w.removeAll()
        #expect(w.isEmpty)
    }
}

// MARK: - Options that settle

struct SettleTests {
    let t0 = Date(timeIntervalSinceReferenceDate: 5000)

    private func person(_ id: String) -> RailChip { RailChip(value: .person(id), pinned: false) }
    private func amount(_ v: Double) -> RailChip { RailChip(value: .amount(v), pinned: false) }

    @Test func aChipStaysAtLeast600ms() {
        var s = RailSettler()
        let first = s.settle([person("c1"), amount(200)], now: t0)
        // The next interim drops the amount: it stays, and the settler says when to look again.
        let next = s.settle([person("c1")], now: t0 + 0.2)
        // Once it has been shown 600 ms it goes.
        let later = s.settle([person("c1")], now: t0 + 0.6)
        #expect(first.chips.map(\.key) == ["person:c1", "amount:200.0"])
        #expect(next.chips.map(\.key) == ["person:c1", "amount:200.0"])
        #expect(next.recheck == t0 + 0.6)
        #expect(later.chips.map(\.key) == ["person:c1"])
        #expect(later.recheck == nil)
    }

    @Test func aBetterOneOfItsKindReplacesItAtOnce() {
        var s = RailSettler()
        _ = s.settle([person("c1"), amount(200)], now: t0)
        let next = s.settle([person("c2"), amount(200)], now: t0 + 0.1)
        #expect(next.chips.map(\.key) == ["person:c2", "amount:200.0"])
        #expect(next.recheck == nil)
    }

    @Test func heldValuesFollowTheSameRule() {
        var h = Held<String>()
        let shown = h.update("Ramesh", now: t0)
        let v1 = h.value
        let kept = h.update(nil, now: t0 + 0.3)
        let v2 = h.value
        let gone = h.update(nil, now: t0 + 0.6)
        let v3 = h.value
        _ = h.update("Ramesh", now: t0)
        let other = h.update("Suresh", now: t0 + 0.1)
        let v4 = h.value
        #expect(shown == nil && v1 == "Ramesh")
        #expect(kept == t0 + 0.6 && v2 == "Ramesh")
        #expect(gone == nil && v3 == nil)
        #expect(other == nil && v4 == "Suresh")
    }
}

// MARK: - The server's reading against the rules'

struct ParseMergeTests {
    @Test func disagreementIsOnNamesOrNumbersBothHeard() {
        let a = ParseMerge.Glance(customerId: "c1", amount: 200)
        #expect(!ParseMerge.disagree(a, a))
        #expect(ParseMerge.disagree(a, ParseMerge.Glance(customerId: "c2", amount: 200)))
        #expect(ParseMerge.disagree(a, ParseMerge.Glance(customerId: "c1", amount: 250)))
        // The phone missing a number is not a disagreement (its words lag).
        #expect(!ParseMerge.disagree(a, ParseMerge.Glance(customerId: "c1", amount: nil)))
        #expect(!ParseMerge.disagree(ParseMerge.Glance(customerId: nil, amount: nil), a))
    }

    @Test func theServerIsAskedOnlyWhenItCanHelp() {
        let firm = ParseMerge.Rules(intent: .entry, complete: true, firm: true)
        let loose = ParseMerge.Rules(intent: .entry, complete: true, firm: false)
        let half = ParseMerge.Rules(intent: .entry, complete: false, firm: true)
        #expect(!ParseMerge.shouldAsk(firm, disagree: false, words: 4))
        #expect(ParseMerge.shouldAsk(firm, disagree: true, words: 4))
        #expect(ParseMerge.shouldAsk(loose, disagree: false, words: 4))
        #expect(ParseMerge.shouldAsk(half, disagree: false, words: 4))
        #expect(ParseMerge.shouldAsk(ParseMerge.Rules(intent: .unknown, complete: false, firm: false), disagree: false, words: 3))
        #expect(!ParseMerge.shouldAsk(ParseMerge.Rules(intent: .balance, complete: true, firm: true), disagree: false, words: 3))
        #expect(!ParseMerge.shouldAsk(ParseMerge.Rules(intent: .question, complete: true, firm: true), disagree: false, words: 5))
        // One word ("haan", "250") is never sent.
        #expect(!ParseMerge.shouldAsk(half, disagree: true, words: 1))
    }

    @Test func theSurerReadingWins() {
        let knows: (String) -> Bool = { ["c1", "c2"].contains($0) }
        let mine = ParseMerge.confidence(ParseMerge.Rules(intent: .entry, complete: false, firm: true), disagree: false)
        let sure = ParseReading(intent: .entry, kind: .credit, customerId: "c1", amount: 200, confidence: 0.9)
        #expect(ParseMerge.pick(rules: mine, ai: sure, knows: knows, menu: []) == sure)
        // Not surer than the rules: theirs stands.
        let firm = ParseMerge.confidence(ParseMerge.Rules(intent: .entry, complete: true, firm: true), disagree: false)
        #expect(ParseMerge.pick(rules: firm, ai: ParseReading(intent: .entry, customerId: "c1", amount: 200, confidence: 0.85), knows: knows, menu: []) == nil)
        // A disagreement between the two hearings caps the rules at 0.6.
        #expect(ParseMerge.confidence(ParseMerge.Rules(intent: .entry, complete: true, firm: true), disagree: true) == 0.6)
        // Offline or no answer, or a reading of nothing: the rules' stands.
        #expect(ParseMerge.pick(rules: 0.1, ai: nil, knows: knows, menu: []) == nil)
        #expect(ParseMerge.pick(rules: 0.1, ai: ParseReading(intent: .unknown, confidence: 0.99), knows: knows, menu: []) == nil)
    }

    @Test func onlyIdsFromTheListsAreKept() {
        let knows: (String) -> Bool = { $0 == "c1" }
        let made = ParseReading(intent: .entry, kind: .payment, customerId: "c9", newName: "Ravi", amount: 50, confidence: 0.9)
        let picked = ParseMerge.pick(rules: 0.45, ai: made, knows: knows, menu: [])
        #expect(picked != nil)
        #expect(picked?.customerId == nil)
        #expect(picked?.newName == "Ravi")
        // Nothing left to put on a card: kept out.
        #expect(ParseMerge.pick(rules: 0.45, ai: ParseReading(intent: .entry, customerId: "c9", confidence: 0.9), knows: knows, menu: []) == nil)
        let order = ParseReading(intent: .order, lines: [ParsedOrder.Line(itemId: "idli", qty: 2), ParsedOrder.Line(itemId: "pizza", qty: 1)], confidence: 0.9)
        #expect(ParseMerge.pick(rules: 0.45, ai: order, knows: knows, menu: ["idli"])?.lines == [ParsedOrder.Line(itemId: "idli", qty: 2)])
        #expect(ParseMerge.pick(rules: 0.45, ai: order, knows: knows, menu: ["dosa"]) == nil)
    }

    @Test func readsTheServersAnswer() throws {
        let json = #"{"intent":"entry","kind":"credit","customerId":"c1","newName":null,"amount":250,"items":[{"name":"rice","qty":2,"unit":"kg"}],"lines":[],"period":null,"confidence":0.92}"#
        let r = try JSONDecoder().decode(ParseReading.self, from: Data(json.utf8))
        #expect(r.intent == .entry && r.kind == .credit && r.customerId == "c1" && r.amount == 250)
        #expect(r.items.first?.name == "rice" && r.items.first?.qty == 2)
        #expect(abs(r.confidence - 0.92) < 1e-9)
        // Malformed parts are dropped, not trusted.
        let odd = #"{"intent":"dance","kind":"gift","customerId":7,"amount":-5,"period":"year","confidence":4}"#
        let o = try JSONDecoder().decode(ParseReading.self, from: Data(odd.utf8))
        #expect(o.intent == .unknown && o.kind == nil && o.customerId == "7" && o.amount == nil && o.period == nil && o.confidence == 1)
        #expect(o.items.isEmpty && o.lines.isEmpty)
    }

    @Test func theRequestStaysWithinTheLimitsAndCarriesNoPhone() throws {
        let people = (1...400).map { ParseRequest.Person(id: "c\($0)", name: "Customer \($0)", nameDev: nil, no: $0) }
        let menu = (1...250).map { ParseRequest.Dish(id: "d\($0)", name: "Dish \($0)") }
        let long = String(repeating: "Ramesh ko 200 ", count: 80)
        let body = ParseRequest(text: long, english: long, lang: .hi, business: .kirana, customers: people, menu: menu)
        #expect(body.customers.count == ParseRequest.maxCustomers && body.menu.count == ParseRequest.maxMenu)
        #expect(body.text.count <= ParseRequest.maxChars)
        // The same as the text: not sent twice.
        #expect(body.english == nil)
        let json = String(decoding: try JSONEncoder().encode(body), as: UTF8.self)
        #expect(!json.contains("phone") && !json.contains("vpa"))
        #expect(json.contains(#""business":"kirana""#))
    }
}

// MARK: - Set-up by voice

struct SetupFlowTests {
    @Test func theFirstAnswerPicksTheLanguageAndMovesOn() {
        var f = SetupFlow()
        let start = f.phase
        let effects = f.hear(SetupFlow.Answer(text: "கணேஷ் ஸ்டோர்ஸ்", language: .sure(.ta)))
        let heard = f.phase
        f.advance()
        #expect(start == .asking(.shop, again: false))
        #expect(effects == [.store(.shop, "கணேஷ் ஸ்டோர்ஸ்"), .language(.ta)])
        #expect(heard == .heard(.shop, "கணேஷ் ஸ்டோர்ஸ்"))
        #expect(f.phase == .asking(.owner, again: false))
    }

    @Test func anUnclearLanguageIsAskedOnceAfterTheFirstAnswer() {
        var f = SetupFlow()
        let first = f.hear(SetupFlow.Answer(text: "Ganesh Kirana"))
        f.advance()
        let asked = f.phase
        let picked = f.hear(SetupFlow.Answer(text: "tamil"))
        let heard = f.phase
        f.advance()
        #expect(first == [.store(.shop, "Ganesh Kirana")])
        #expect(asked == .asking(.lang, again: false))
        #expect(picked == [.language(.ta)])
        #expect(heard == .heard(.lang, Lang.ta.nativeName))
        #expect(f.phase == .asking(.owner, again: false))
    }

    @Test func silenceAsksAgainOnceThenOffersTyping() {
        var f = SetupFlow(languageSettled: true)
        let once = f.hear(SetupFlow.Answer(text: ""))
        let again = f.phase
        let twice = f.hear(SetupFlow.Answer(text: "  "))
        let still = f.phase
        #expect(once.isEmpty)
        #expect(again == .asking(.shop, again: true))
        // v9f: silence twice brings up the typed field; the question is still being asked.
        #expect(twice == [.type(.shop)])
        #expect(still == .asking(.shop, again: true))
    }

    @Test func laterSkipsAndNahiGoesBack() {
        var f = SetupFlow(languageSettled: true)
        _ = f.hear(SetupFlow.Answer(text: "ganesh kirana"))
        f.advance()
        let owner = f.phase
        // "Nahi" after the read-back: the shop's name is asked again, its answer wiped.
        let back = f.hear(SetupFlow.Answer(text: "nahi"))
        let shopAgain = f.phase
        _ = f.hear(SetupFlow.Answer(text: "Ganesh General Store"))
        f.advance()
        _ = f.hear(SetupFlow.Answer(text: "Sahil"))
        f.advance()
        let upi = f.phase
        _ = f.hear(SetupFlow.Answer(text: "baad mein"))
        let skipped = f.phase
        f.advance()
        #expect(owner == .asking(.owner, again: false))
        #expect(back == [.clear(.shop)])
        #expect(shopAgain == .asking(.shop, again: false))
        #expect(upi == .asking(.upi, again: false))
        #expect(skipped == .skipped(.upi))
        #expect(f.phase == .done)
    }

    @Test func theUpiAnswerIsAUpiIdOrAPhone() {
        var f = SetupFlow(start: .upi)
        _ = f.hear(SetupFlow.Answer(text: "kuch bhi"))
        let bad = f.badUpi
        let again = f.phase
        let effects = f.hear(SetupFlow.Answer(text: "98765 43210"))
        let fixed = f.badUpi
        f.advance()
        #expect(bad && again == .asking(.upi, again: true))
        #expect(effects == [.store(.upi, "9876543210")])
        #expect(!fixed)
        #expect(f.phase == .done)
        var g = SetupFlow(start: .upi)
        _ = g.hear(SetupFlow.Answer(text: "ramesh at the rate okaxis"))
        #expect(g.phase == .heard(.upi, "ramesh@okaxis"))
    }

    @Test func typingNeverDecidesTheLanguageNorCountsAsSilence() {
        var f = SetupFlow()
        let empty = f.hear(SetupFlow.Answer(text: "", typed: true))
        let still = f.phase
        let effects = f.hear(SetupFlow.Answer(text: "Shree Ganesh", language: .sure(.ta), typed: true))
        #expect(empty.isEmpty && still == .asking(.shop, again: false))
        #expect(effects == [.store(.shop, "Shree Ganesh")])
    }

    @Test func startingLaterCountsTheEarlierQuestions() {
        var f = SetupFlow(start: .owner)
        let history = f.history
        let settled = f.languageSettled
        _ = f.hear(SetupFlow.Answer(text: "Sahil"))
        f.advance()
        #expect(history == [.shop] && settled)
        #expect(f.phase == .asking(.upi, again: false))
        let done = SetupFlow(start: .done)
        #expect(done.phase == .done && done.step == nil)
    }

    @Test func everyChangeIsANewTurn() {
        var f = SetupFlow(languageSettled: true)
        let t0 = f.turn
        _ = f.hear(SetupFlow.Answer(text: ""))
        let t1 = f.turn
        f.reask()
        let t2 = f.turn
        let phase = f.phase
        f.skipTapped()
        let skipped = f.phase
        f.finish()
        #expect(t1 == t0 + 1 && t2 == t0 + 2)
        #expect(phase == .asking(.shop, again: true))
        #expect(skipped == .skipped(.shop))
        #expect(f.phase == .done)
    }
}

struct LangPickTests {
    @Test func aScriptOfItsOwnOrASureListenerDecides() {
        #expect(LangPick.from(text: "கணேஷ் ஸ்டோர்ஸ்", aiLang: nil, aiProb: nil, wordLang: nil) == .sure(.ta))
        #expect(LangPick.from(text: "ganesh kirana", aiLang: .bn, aiProb: 0.9, wordLang: nil) == .sure(.bn))
        #expect(LangPick.from(text: "गणेश किराना", aiLang: .mr, aiProb: 0.7, wordLang: .mr) == .sure(.mr))
        #expect(LangPick.from(text: "मेरी दुकान का नाम गणेश किराना है", aiLang: nil, aiProb: nil, wordLang: .hi) == .sure(.hi))
    }

    @Test func aNameAloneIsUnclear() {
        #expect(LangPick.from(text: "Ganesh Kirana", aiLang: nil, aiProb: nil, wordLang: nil) == .unsure)
        // v9f: Devanagari is Hindi unless Marathi is heard (a listener only 0.5 sure of Marathi is not).
        #expect(LangPick.from(text: "गणेश किराना", aiLang: .mr, aiProb: 0.5, wordLang: .hi) == .sure(.hi))
        #expect(LangPick.from(text: "Ganesh General Store", aiLang: .hi, aiProb: 0.5, wordLang: .en) == .unsure)
    }
}

struct SetupWordsTests {
    @Test func laterAndAgainInManyLanguages() {
        for s in ["baad mein", "later", "skip", "बाद में", "नंतर", "পরে", "తర్వాత", "அப்புறம்", "પછી", "ಆಮೇಲೆ", "ପରେ", "പിന്നെ", "ਬਾਅਦ ਵਿੱਚ",
                  "nahi, baad mein", "abhi nahi"] {
            #expect(SetupWords.read(s) == .skip, "\(s)")
        }
        for s in ["nahi", "galat", "no", "wrong", "नहीं", "नाही", "না", "కాదు", "இல்லை", "ના", "ಇಲ್ಲ", "ନା", "ഇല്ല", "ਨਹੀਂ"] {
            #expect(SetupWords.read(s) == .redo, "\(s)")
        }
        #expect(SetupWords.read("Ganesh Kirana") == nil)
        #expect(SetupWords.read("ji") == nil)
    }
}

struct V8LaunchTests {
    @Test func readsTheWaitingScreen() {
        let o = LaunchOptions(arguments: ["BolKhata", "-BKScreen", "waiting", "-BKLang", "hi"])
        #expect(o.screen == .waiting)
        #expect(o.lang == .hi)
    }
}
