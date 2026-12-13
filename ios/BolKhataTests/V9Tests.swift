import Foundation
import Testing
@testable import BolKhata

// v9 app-level fixes from the simulator QA: the app never hears itself, sentences nobody said make no card, a short
// "haan" is taken, and the language does not flip for a Hindi speaker. Results go into locals before #expect.

private let t0 = Date(timeIntervalSince1970: 1_000_000)

// MARK: - The app's own voice

struct EchoGuardTests {
    @Test func deafWhileSpeakingAndForTheTail() {
        var g = EchoGuard()
        #expect(!g.deaf(at: t0))
        g.started(at: t0)
        #expect(g.deaf(at: t0.addingTimeInterval(1)))
        g.ended(at: t0.addingTimeInterval(2))
        #expect(g.deaf(at: t0.addingTimeInterval(2.39)))
        #expect(!g.deaf(at: t0.addingTimeInterval(2.41)))
    }

    @Test func aSentenceThatOverlappedTheVoiceOrItsTailIsDropped() {
        var g = EchoGuard()
        g.started(at: t0)
        g.ended(at: t0.addingTimeInterval(2))
        // Began while the app spoke, or in its 400 ms tail.
        #expect(g.overlaps(start: t0.addingTimeInterval(1.5), end: t0.addingTimeInterval(3)))
        #expect(g.overlaps(start: t0.addingTimeInterval(2.2), end: t0.addingTimeInterval(3)))
        // After the tail, or wholly before the voice.
        #expect(!g.overlaps(start: t0.addingTimeInterval(2.5), end: t0.addingTimeInterval(4)))
        #expect(!g.overlaps(start: t0.addingTimeInterval(-3), end: t0.addingTimeInterval(-1)))
        // Still speaking: anything ending after it began overlaps.
        g.started(at: t0.addingTimeInterval(10))
        #expect(g.overlaps(start: t0.addingTimeInterval(9), end: t0.addingTimeInterval(11)))
    }

    @Test func theOwnerTalkingOverTheAppLeavesNoTail() {
        var g = EchoGuard()
        g.started(at: t0)
        g.ended(at: t0.addingTimeInterval(1), cut: true)
        #expect(!g.deaf(at: t0.addingTimeInterval(1.05)))
        #expect(!g.overlaps(start: t0.addingTimeInterval(1.05), end: t0.addingTimeInterval(2)))
    }
}

// MARK: - Sentences nobody said

struct PhantomFilterTests {
    @Test func aStrayWordWithNothingWaitingIsLetGo() {
        #expect(!PhantomFilter.keep(words: 1, cardPending: false))
        #expect(!PhantomFilter.keep(words: 0, cardPending: true))
        #expect(PhantomFilter.keep(words: 2, cardPending: false))
        // A bare answer to a card, or "galat" right after a save.
        #expect(PhantomFilter.keep(words: 1, cardPending: true))
        #expect(PhantomFilter.keep(words: 1, cardPending: false, undoShown: true))
    }

    @Test func noiseAndPhoneNumbersAreNoDeal() {
        #expect(!PhantomFilter.keep(words: 3, cardPending: false, aiHeardNothing: true))
        #expect(PhantomFilter.keep(words: 1, cardPending: true, aiHeardNothing: true))
        // ₹98,76,54,321 was a phone number said at set-up.
        #expect(!PhantomFilter.keep(words: 10, cardPending: false, amount: 987_654_321))
        #expect(PhantomFilter.keep(words: 3, cardPending: false, amount: 9_999))
    }

    @Test func aNewCustomerNeedsAClearNameAndADealWordOrThePhrase() {
        #expect(!PhantomFilter.isClearName("G"))
        #expect(!PhantomFilter.isClearName("जी"))
        #expect(!PhantomFilter.isClearName("200"))
        #expect(!PhantomFilter.isClearName("haan"))
        #expect(PhantomFilter.isClearName("Meena"))
        #expect(PhantomFilter.isClearName("रमेश"))
        // "G · new customer · ₹6,264" came from no speech at all.
        #expect(!PhantomFilter.allowsNewCustomer(text: "G 6264", name: "G", dealWord: true))
        #expect(!PhantomFilter.allowsNewCustomer(text: "Suresh 200", name: "Suresh", dealWord: false))
        #expect(PhantomFilter.allowsNewCustomer(text: "Suresh ko 200 udhaar", name: "Suresh", dealWord: true))
        #expect(PhantomFilter.allowsNewCustomer(text: "नया ग्राहक सुरेश", name: "सुरेश", dealWord: false))
        #expect(PhantomFilter.saysNewCustomer("new customer Suresh"))
        #expect(!PhantomFilter.saysNewCustomer("Suresh customer new"))
    }
}

// MARK: - A short "haan"

struct QuickReplyTests {
    @Test func bareYesAndNoAreReplies() {
        for s in ["हाँ", "हां", "हा", "haan", "ha", "han", "yes", "ok", "ठीक है", "theek hai", "हाँ जी", "ஆமா", "হ্যাঁ", "ਹਾਂ"] {
            #expect(CardWords.reply(s) == .save, "\(s)")
        }
        for s in ["नहीं", "nahi", "no", "नाही", "வேண்டாம்"] {
            #expect(CardWords.reply(s) == .cancel, "\(s)")
        }
        #expect(CardWords.reply("हाँ रमेश को दो सौ") == nil)
    }

    @Test func aReplyMayBeShorterThanASentence() {
        #expect(VAD.standard.replyMinSpeechMs == 150)
        var d = EndpointDetector()
        d.awaitingReply = true
        d.pause = .reply
        let voiced = Array(repeating: EnergyFrame(rms: 0.1, ms: 40), count: 5)
        let quiet = Array(repeating: EnergyFrame(rms: 0.003, ms: 40), count: 25)
        let events = (voiced + quiet).map { d.feed($0) }.filter { $0 != .none }
        #expect(events == [.started, .ended(speechMs: 200)])
        // Without a card waiting, the same blip is a cough.
        var e = EndpointDetector()
        let cough = (voiced + quiet + quiet).map { e.feed($0) }.filter { $0 != .none }
        #expect(cough == [.started, .discarded])
    }
}

// MARK: - The language stays put

struct LanguageGateTests {
    @Test func shortRepliesNeverSwitch() {
        let g = LanguageGate()
        for s in ["नहीं", "हाँ", "दो सौ", "Meena", "Meena two hundred credit", "ok theek hai"] {
            #expect(!g.allows(.mr, from: .hi, text: s, aiProb: 0.99, names: ["meena"], observed: false), "\(s)")
            #expect(!g.allows(.en, from: .hi, text: s, aiProb: 0.99, names: ["meena"], observed: false), "\(s)")
        }
    }

    @Test func marathiNeedsItsOwnWordsTwiceOrASureProbe() {
        var g = LanguageGate()
        let first = "रमेशला दोन किलो तांदूळ दिले आहे"
        g.observe(first)
        #expect(!g.allows(.mr, from: .hi, text: first, aiProb: 0.7, observed: true))
        #expect(g.allows(.mr, from: .hi, text: first, aiProb: 0.86, observed: true))
        let second = "आज किती उधारी झाली सांगा"
        g.observe(second)
        #expect(g.marathiRun == 2)
        #expect(g.allows(.mr, from: .hi, text: second, aiProb: nil, observed: true))
        // A Hindi sentence in between breaks the run.
        var h = LanguageGate()
        h.observe(first)
        h.observe("रमेश को दो किलो चावल दिया है")
        h.observe(second)
        #expect(!h.allows(.mr, from: .hi, text: second, aiProb: nil, observed: true))
        // Mid-sentence, the words so far count with the last sentence.
        var m = LanguageGate()
        m.observe(first)
        #expect(m.allows(.mr, from: .hi, text: "आज किती उधारी झाली", aiProb: nil, observed: false))
    }

    @Test func englishNeedsTwoFullSentencesAndASureProbe() {
        var g = LanguageGate()
        let a = "Meena paid five hundred rupees for milk today"
        g.observe(a, names: ["meena"])
        #expect(!g.allows(.en, from: .hi, text: a, aiProb: 0.95, names: ["meena"], observed: true))
        let b = "Ramesh took two kilos of rice on credit"
        g.observe(b, names: ["ramesh"])
        #expect(g.englishRun == 2)
        #expect(!g.allows(.en, from: .hi, text: b, aiProb: 0.8, names: ["ramesh"], observed: true))
        #expect(g.allows(.en, from: .hi, text: b, aiProb: 0.9, names: ["ramesh"], observed: true))
        // Hinglish in Latin letters is not English.
        #expect(!LanguageGate.isEnglish(SpokenText.words("Ramesh ko do kilo chawal udhaar diya"), names: []))
    }

    @Test func aScriptOfItsOwnStillSwitchesOnAFullSentence() {
        let g = LanguageGate()
        #expect(g.allows(.ta, from: .hi, text: "ரமேஷுக்கு இரண்டு கிலோ அரிசி", aiProb: nil, observed: false))
        #expect(!g.allows(.ta, from: .hi, text: "ஆமா", aiProb: 1, observed: false))
    }
}
