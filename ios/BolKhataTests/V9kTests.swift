import Foundation
import Testing
@testable import BolKhata

// v9k: the board's choices (snapshot.options), which one is drawn as chosen, the order of the rows, and the board staying
// on top while a ready ticket waits below. Results go into locals before #expect.

struct DealChoicesTests {
    private static let json = #"""
    {"state":"building","slots":{"who":{"id":"c2","name":"Ramesh","locked":false},"kind":{"value":"credit","locked":true},
    "amount":{"value":5}},"missing":["amount"],"prompt":{"slot":"amount","text":"Kitne?"},
    "options":{"who":[{"id":"c2","name":"Ramesh","no":2},{"id":"c7","name":"Rakesh","no":null},{"id":"c9","name":"Raju","no":9}],
    "kind":["credit","payment"],"amount":[5,500]}}
    """#

    @Test func decodesTheOptions() throws {
        let snap = try DealSnapshot.decode(Data(Self.json.utf8))
        let o = try #require(snap.options)
        let ids = o.faces.map(\.id)
        let noOfSecond = o.faces[1].no
        #expect(ids == ["c2", "c7", "c9"])
        #expect(noOfSecond == nil)
        #expect(o.kinds == ["credit", "payment"])
        #expect(o.amounts == [5, 500])
        #expect(snap.board != nil)
    }

    @Test func missingOrEmptyOptionsHideTheRow() throws {
        let none = try DealSnapshot.decode(Data(#"{"state":"idle"}"#.utf8))
        let nullOptions = try DealSnapshot.decode(Data(#"{"state":"idle","options":null}"#.utf8))
        let empty = try DealSnapshot.decode(Data(#"{"state":"building","options":{"who":[],"kind":[],"amount":[]}}"#.utf8))
        #expect(none.board == nil)
        #expect(nullOptions.board == nil)
        #expect(empty.board == nil)
    }

    @Test func capsTheChoices() throws {
        let j = #"{"state":"building","options":{"who":[{"id":"a"},{"id":"b"},{"id":"c"},{"id":"d"},{"id":"e"}],"amount":[1,2,3,4,0]}}"#
        let o = try #require(try DealSnapshot.decode(Data(j.utf8)).options)
        let faces = o.faces.count
        let amounts = o.amounts
        #expect(faces == 4)
        #expect(amounts == [1, 2, 3])
    }

    @Test func theSetValueIsChosen() throws {
        let snap = try DealSnapshot.decode(Data(Self.json.utf8))
        let ramesh = DealPick.who("c2").chosen(in: snap)
        let rakesh = DealPick.who("c7").chosen(in: snap)
        let credit = DealPick.kind("credit").chosen(in: snap)
        let payment = DealPick.kind("payment").chosen(in: snap)
        let five = DealPick.amount(5).chosen(in: snap)
        let fiveHundred = DealPick.amount(500).chosen(in: snap)
        #expect(ramesh && !rakesh)
        #expect(credit && !payment)
        #expect(five && !fiveHundred)
    }

    @Test func nothingIsChosenBeforeASlotIsSet() throws {
        let snap = try DealSnapshot.decode(Data(#"{"state":"building","options":{"kind":["credit","payment"],"amount":[500]}}"#.utf8))
        let any = DealPick.kind("credit").chosen(in: snap) || DealPick.amount(500).chosen(in: snap)
        #expect(!any)
    }

    @Test func aPickIsTheSlotAndValueSent() {
        let slots = [DealPick.who("c2"), .kind("payment"), .amount(500)].map(\.slot)
        #expect(slots == ["who", "kind", "amount"])
    }

    @Test func theAskedRowComesFirstAndLockedLast() throws {
        let snap = try DealSnapshot.decode(Data(Self.json.utf8))
        let rows = DealPick.rows(snap, try #require(snap.options))
        #expect(rows == ["amount", "who", "kind"])
    }

    @Test func rowsWithNothingToOfferAreLeftOut() throws {
        let snap = try DealSnapshot.decode(Data(#"{"state":"building","options":{"who":[],"kind":["credit","payment"],"amount":[50]}}"#.utf8))
        let rows = DealPick.rows(snap, try #require(snap.options))
        #expect(rows == ["kind", "amount"])
    }

    @Test func kindsArePictogramsFromTheShopsSide() {
        let credit = DealPick.symbol(.credit)
        let payment = DealPick.symbol(.payment)
        #expect(credit == "arrow.up.right")
        #expect(payment == "arrow.down.left")
    }
}

struct BoardFaceTests {
    @Test func aReadyTicketKeepsTheBoardOnTopWhenThereAreChoices() {
        let face = TopFace.choose(TopFace.Inputs(dealState: "ready", ready: true, hasDeal: true, hasOptions: true))
        #expect(face == .ticket)
    }

    @Test func aReadyTicketWithoutChoicesLeavesTheTopIdle() {
        let face = TopFace.choose(TopFace.Inputs(dealState: "ready", ready: true, hasDeal: true, hasOptions: false))
        #expect(face == .idle)
    }

    @Test func askAgainStillWinsOverTheBoard() {
        let id = UUID()
        let face = TopFace.choose(TopFace.Inputs(askAgain: id, ready: true, hasDeal: true, hasOptions: true))
        #expect(face == .askAgain(id))
    }
}

struct TalkFeelTests {
    @Test func theRumbleStaysFaintAndFollowsTheVoice() {
        let quiet = TalkHaptics.rumbleIntensity(0)
        let loud = TalkHaptics.rumbleIntensity(1)
        let over = TalkHaptics.rumbleIntensity(4)
        let under = TalkHaptics.rumbleIntensity(-1)
        #expect(abs(quiet - 0.05) < 0.0001)
        #expect(abs(loud - 0.25) < 0.0001)
        #expect(over == loud)
        #expect(under == quiet)
    }
}
