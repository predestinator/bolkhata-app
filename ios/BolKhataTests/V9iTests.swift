import Foundation
import Testing
@testable import BolKhata

// v9i: the top half shows exactly one face, chosen from the snapshot; "say that again" replaces everything while it
// shows; a problem is one calm line of a few words. Results go into locals before #expect.

struct TopFaceTests {
    @Test func quietIsIdle() {
        let face = TopFace.choose(TopFace.Inputs())
        #expect(face == .idle)
    }

    @Test func askAgainReplacesEveryOtherFace() {
        let id = UUID()
        let overTicket = TopFace.choose(TopFace.Inputs(askAgain: id, hasDeal: true, busy: true))
        let overAnswer = TopFace.choose(TopFace.Inputs(askAgain: id, asking: true, reply: UUID(), dealState: "answer"))
        let overSaved = TopFace.choose(TopFace.Inputs(askAgain: id, savedJustNow: true))
        #expect(overTicket == .askAgain(id))
        #expect(overAnswer == .askAgain(id))
        #expect(overSaved == .askAgain(id))
    }

    @Test func aQuestionWithTheServerShimmers() {
        let face = TopFace.choose(TopFace.Inputs(asking: true, hasDeal: true))
        #expect(face == .asking)
    }

    @Test func anAnswerComesBeforeTheTicket() {
        let r = UUID()
        let face = TopFace.choose(TopFace.Inputs(reply: r, dealState: "answer", hasDeal: true))
        #expect(face == .answer(r))
    }

    @Test func theTicketBuildsFromTheFirstWords() {
        let slots = TopFace.choose(TopFace.Inputs(dealState: "building", hasDeal: true))
        let speaking = TopFace.choose(TopFace.Inputs(busy: true))
        let restaurant = TopFace.choose(TopFace.Inputs(busy: true, restaurant: true))
        #expect(slots == .ticket)
        #expect(speaking == .ticket)
        #expect(restaurant == .hearing)
    }

    @Test func aReadyTicketHasMovedDown() {
        let face = TopFace.choose(TopFace.Inputs(dealState: "ready", ready: true, hasDeal: true))
        #expect(face == .idle)
    }

    @Test func savedShowsTheTickBeforeAnOldReply() {
        let face = TopFace.choose(TopFace.Inputs(reply: UUID(), savedJustNow: true))
        #expect(face == .saved)
    }

    @Test func aNewReplyIsANewFace() {
        let a = TopFace.choose(TopFace.Inputs(reply: UUID()))
        let b = TopFace.choose(TopFace.Inputs(reply: UUID()))
        #expect(a != b)
    }

    @Test func fromSnapshots() throws {
        let building = try DealSnapshot.decode(Data(#"{"state":"building","slots":{"amount":{"value":500}}}"#.utf8))
        let ready = try DealSnapshot.decode(Data(#"{"state":"ready","ready":true,"slots":{"amount":{"value":500}}}"#.utf8))
        let a = TopFace.choose(TopFace.Inputs(dealState: building.state, ready: building.isReady, hasDeal: building.hasDeal))
        let b = TopFace.choose(TopFace.Inputs(dealState: ready.state, ready: ready.isReady, hasDeal: ready.hasDeal))
        #expect(a == .ticket)
        #expect(b == .idle)
    }
}

struct RepeatSnapshotTests {
    @Test func decodesRepeatWithItsEvent() throws {
        let json = #"{"state":"idle","repeat":{"text":"Say that again?"},"events":["repeat"]}"#
        let snap = try DealSnapshot.decode(Data(json.utf8))
        let line = snap.repeatLine
        let text = snap.askAgain?.text
        #expect(line == "Say that again?")
        #expect(text == "Say that again?")
    }

    @Test func withoutTheEventNothingIsAsked() throws {
        let stale = try DealSnapshot.decode(Data(#"{"state":"idle","repeat":{"text":"फिर से बोलिए?"},"events":[]}"#.utf8))
        let none = try DealSnapshot.decode(Data(#"{"state":"idle","repeat":null}"#.utf8))
        let blank = try DealSnapshot.decode(Data(#"{"state":"idle","repeat":{"text":"  "},"events":["repeat"]}"#.utf8))
        #expect(stale.repeatLine == nil)
        #expect(none.repeatLine == nil)
        #expect(blank.repeatLine == nil)
    }
}

struct CalmProblemTests {
    @Test func everyLanguageHasAFewWords() {
        var long: [String] = []
        for lang in Lang.allCases {
            for p in [CalmProblem.offline, .trouble] {
                let line = L10n.t(p.key, lang)
                let words = line.split(separator: " ").count
                if line.isEmpty || line == p.key.rawValue || words > 4 { long.append("\(lang.rawValue): \(line)") }
            }
        }
        #expect(long.isEmpty)
    }

    @Test func iconsAreCalm() {
        let offline = CalmProblem.offline.symbol
        let trouble = CalmProblem.trouble.symbol
        #expect(offline == "wifi.slash")
        #expect(trouble == "exclamationmark.triangle")
    }
}
