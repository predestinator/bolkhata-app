import Foundation
import Testing
@testable import BolKhata

// v9f: set-up follows the language of its first answer, every question takes its own answer, "later" skips in eleven
// languages, silence asks once more then offers the keyboard, and a question asked while a card waits is answered.
// Results go into locals before #expect.

struct FirstAnswerLanguageTests {
    @Test func devanagariIsHindiUnlessMarathiIsHeard() {
        let plain = LangPick.from(text: "श्री गणेश किराना", aiLang: nil, aiProb: nil, wordLang: nil)
        let streamUnsure = LangPick.from(text: "श्री गणेश किराना", aiLang: .hi, aiProb: 0.3, wordLang: nil)
        let marathiWords = LangPick.from(text: "माझ्या दुकानाचे नाव गणेश आहे", aiLang: nil, aiProb: nil, wordLang: .mr)
        let marathiHeard = LangPick.from(text: "गणेश किराणा", aiLang: .mr, aiProb: 0.7, wordLang: nil)
        let marathiWeak = LangPick.from(text: "गणेश किराणा", aiLang: .mr, aiProb: 0.4, wordLang: nil)
        #expect(plain == .sure(.hi))
        #expect(streamUnsure == .sure(.hi))
        #expect(marathiWords == .sure(.mr))
        #expect(marathiHeard == .sure(.mr))
        #expect(marathiWeak == .sure(.hi))
    }

    @Test func aScriptOfItsOwnDecides() {
        let samples: [(String, Lang)] = [("শ্রী গণেশ স্টোর", .bn), ("శ్రీ గణేష్ కిరాణా", .te), ("ஸ்ரீ கணேஷ் ஸ்டோர்ஸ்", .ta),
                                         ("શ્રી ગણેશ કિરાણા", .gu), ("ಶ್ರೀ ಗಣೇಶ ಕಿರಾಣಿ", .kn), ("ଶ୍ରୀ ଗଣେଶ ଷ୍ଟୋର", .or),
                                         ("ശ്രീ ഗണേഷ് സ്റ്റോർ", .ml), ("ਸ਼੍ਰੀ ਗਣੇਸ਼ ਕਰਿਆਨਾ", .pa)]
        for (text, lang) in samples {
            let pick = LangPick.from(text: text, aiLang: .hi, aiProb: 0.9, wordLang: nil)
            #expect(pick == .sure(lang), "\(text)")
        }
    }

    @Test func aListenerAtPointSixDecidesLatinWords() {
        let sure = LangPick.from(text: "Ganesh Kirana", aiLang: .bn, aiProb: 0.6, wordLang: nil)
        let unsure = LangPick.from(text: "Ganesh Kirana", aiLang: .bn, aiProb: 0.59, wordLang: nil)
        let none = LangPick.from(text: "Ganesh Kirana", aiLang: nil, aiProb: nil, wordLang: nil)
        let noProb = LangPick.from(text: "Ganesh Kirana", aiLang: .hi, aiProb: nil, wordLang: nil)
        #expect(sure == .sure(.bn))
        #expect(unsure == .unsure)
        #expect(none == .unsure)
        #expect(noProb == .unsure)
    }

    @Test func devanagariCountsOnlyWhenItLeads() {
        let hindi = Lang.isDevanagari("श्री गणेश किराना")
        let mixed = Lang.isDevanagari("Shree Ganesh General Store गणेश")
        let digits = Lang.isDevanagari("९८७६५ 43210")
        let latin = Lang.isDevanagari("Ganesh")
        #expect(hindi && !mixed && !digits && !latin)
    }

    @Test func theFirstAnswerSwitchesTheAppAndTheNextQuestionFollows() {
        var f = SetupFlow()
        let pick = LangPick.from(text: "श्री गणेश किराना", aiLang: nil, aiProb: nil, wordLang: nil)
        let effects = f.hear(SetupFlow.Answer(text: "श्री गणेश किराना", language: pick))
        f.advance()
        let next = f.phase
        // The owner's name is the answer to the next question: its language does not switch the app again.
        let second = f.hear(SetupFlow.Answer(text: "Sunil", language: .sure(.en)))
        #expect(effects == [.store(.shop, "श्री गणेश किराना"), .language(.hi)])
        #expect(next == .asking(.owner, again: false))
        #expect(second == [.store(.owner, "Sunil")])
    }

    @Test func setUpAgainKeepsTheChosenLanguage() {
        var f = SetupFlow(languageSettled: true)
        let effects = f.hear(SetupFlow.Answer(text: "श्री गणेश किराना", language: .sure(.hi)))
        #expect(effects == [.store(.shop, "श्री गणेश किराना")])
    }
}

struct SetupAnswersTests {
    @Test func everyQuestionTakesItsOwnAnswer() {
        var f = SetupFlow()
        _ = f.hear(SetupFlow.Answer(text: "श्री गणेश किराना", language: .sure(.hi)))
        f.advance()
        let owner = f.hear(SetupFlow.Answer(text: "सुनील", language: .sure(.hi)))
        let heard = f.phase
        f.advance()
        let upi = f.phase
        let later = f.hear(SetupFlow.Answer(text: "बाद में।", language: .sure(.hi)))
        let skipped = f.phase
        f.advance()
        #expect(owner == [.store(.owner, "सुनील")])
        #expect(heard == .heard(.owner, "सुनील"))
        #expect(upi == .asking(.upi, again: false))
        #expect(later.isEmpty && skipped == .skipped(.upi))
        #expect(f.phase == .done)
    }

    @Test func laterSkipsInElevenLanguages() {
        let later: [(Lang, [String])] = [
            (.hi, ["baad mein", "बाद में", "बाद में।", "अभी नहीं"]),
            (.en, ["later", "skip", "Skip it.", "not now"]),
            (.mr, ["नंतर", "nantar", "नंतर सांगतो"]),
            (.bn, ["পরে", "pore", "পরে বলব"]),
            (.te, ["తర్వాత", "తరువాత", "taruvata"]),
            (.ta, ["அப்புறம்", "பிறகு", "appuram"]),
            (.gu, ["પછી", "pachhi", "પછી કહીશ"]),
            (.kn, ["ಆಮೇಲೆ", "ನಂತರ", "aamele"]),
            (.or, ["ପରେ", "ପରେ କହିବି"]),
            (.ml, ["പിന്നെ", "പിന്നീട്", "pinne"]),
            (.pa, ["ਬਾਅਦ ਵਿੱਚ", "ਬਾਅਦ ਚ", "baad vich"]),
        ]
        #expect(Set(later.map(\.0)) == Set(Lang.allCases))
        for (lang, words) in later {
            for w in words {
                let read = SetupWords.read(w)
                #expect(read == .skip, "\(lang.rawValue): \(w)")
                var f = SetupFlow(start: .owner)
                _ = f.hear(SetupFlow.Answer(text: w))
                let phase = f.phase
                #expect(phase == .skipped(.owner), "\(lang.rawValue): \(w)")
            }
        }
    }

    @Test func namesAreNotSkips() {
        for name in ["सुनील", "Sunil", "Pinky Stores", "श्री गणेश किराना", "Pare Brothers"] {
            let read = SetupWords.read(name)
            #expect(read == nil, "\(name)")
        }
    }

    @Test func silenceAsksOnceMoreThenTheKeyboard() {
        var f = SetupFlow(start: .owner)
        let first = f.hear(SetupFlow.Answer(text: ""))
        let t1 = f.turn
        let second = f.hear(SetupFlow.Answer(text: ""))
        let t2 = f.turn
        #expect(first.isEmpty)
        #expect(second == [.type(.owner)])
        // The keyboard comes up on the same turn: the question is not asked a third time.
        #expect(t2 == t1 && f.phase == .asking(.owner, again: true))
        // A typed answer then goes on as usual.
        let typed = f.hear(SetupFlow.Answer(text: "Sunil", typed: true))
        #expect(typed == [.store(.owner, "Sunil")])
    }

    @Test func setUpWaitsTenSecondsForAFirstWord() {
        #expect(AppModel.setupSilence == .seconds(10))
    }
}

struct QuestionWhileACardWaitsTests {
    private func snap(_ json: String) throws -> DealSnapshot { try DealSnapshot.decode(Data(json.utf8)) }

    @Test func aQuestionWithACardReadyIsAnswered() throws {
        let s = try snap(#"""
        {"state":"answer","ready":true,"slots":{"who":{"id":"c1","name":"Meena"},"kind":{"value":"credit"},"amount":{"value":120}},
         "question":"आज कितनी बिक्री हुई?","answer":{"intent":"period","period":"today","question":"आज कितनी बिक्री हुई?","lang":"hi"}}
        """#)
        let q = DealAnswer.question(in: s)
        #expect(q == "आज कितनी बिक्री हुई?")
        // The card stays ready: the bottom half keeps it.
        #expect(s.isReady)
    }

    @Test func theAnswersOwnQuestionIsUsedWhenTheTopOneIsMissing() throws {
        let s = try snap(#"{"state":"answer","answer":{"intent":"balance","whoId":"c1","question":" Meena ka kitna baaki? "}}"#)
        let q = DealAnswer.question(in: s)
        #expect(q == "Meena ka kitna baaki?")
    }

    @Test func aDealIsNoQuestion() throws {
        let ready = try snap(#"{"state":"ready","ready":true,"slots":{"amount":{"value":120}}}"#)
        let empty = try snap(#"{"state":"answer","question":"  "}"#)
        let r = DealAnswer.question(in: ready)
        let e = DealAnswer.question(in: empty)
        #expect(r == nil && e == nil)
    }
}
