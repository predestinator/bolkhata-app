import Foundation
import Testing
@testable import BolKhata

// v9b: Gemini reads every sentence, the engine's deal session decides, the app renders the snapshot. These test the pure
// glue: reading -> bridge call -> snapshot decode, the interim pacing, the offline voice notes, ticks and saves from
// events, hearing that never follows an English screen, and "baad mein" in set-up. Results go into locals before #expect.

private let t0 = Date(timeIntervalSince1970: 1_000_000)

/// A snapshot as src/session.js view() returns it: Ramesh, credit, ₹250, ready, with a 'large' guard up.
private let readyJSON = """
{"state":"ready","slots":{"who":{"id":"c1","name":"Ramesh","no":1,"newName":null,"guess":null,"sure":0.95,"locked":true},
"kind":{"value":"credit","sure":0.9,"locked":true,"src":"reading"},"amount":{"value":250,"sure":0.9,"locked":true},
"items":[{"name":"rice","qty":2,"unit":"kg"}],"lines":[],"table":null,"done":false,"status":null},
"missing":[],"prompt":{"slot":"large","say":{"hi":"₹250, पक्का?","en":"₹250, sure?"},"lang":"hi","text":"₹250, पक्का?"},
"ready":true,"firm":false,"entry":{"key":"s1.1-1","type":"credit","amount":250,"items":[{"name":"rice","qty":2,"unit":"kg"}],
"raw":"Ramesh ko 250 udhaar","customerId":"c1","newCustomer":null,"lang":"hi"},"saved":null,"question":null,"answer":null,
"command":null,"endHint":"complete","guard":"large","priorSuggestion":null,
"waiting":[{"id":2,"who":{"id":"c2","name":"Meena","newName":null},"kind":"payment","amount":100,"ready":true}],
"lang":"hi","events":["lock:who","lock:amount","ready"]}
"""

private let savedJSON = """
{"state":"saved","slots":{"who":{"id":null,"sure":0,"locked":false},"kind":{"value":null,"sure":0,"locked":false,"src":null},
"amount":{"value":null,"sure":0,"locked":false},"items":[],"lines":[]},"missing":[],"prompt":null,"ready":false,"firm":false,
"entry":null,"saved":{"key":"s1.1-1","type":"credit","amount":250,"items":[],"raw":"haan","customerId":"c1","newCustomer":null,"lang":"hi"},
"question":null,"answer":null,"command":null,"endHint":"incomplete","guard":null,"waiting":[],"lang":"hi","events":["saved"]}
"""

@MainActor
private final class FakeBridge: DealBridge {
    var calls: [(name: String, args: [Any])] = []
    var replies: [String: String] = [:]

    func raw(_ name: String, _ args: [Any], book: Bool) throws -> Data {
        calls.append((name, args))
        if name == "sessionOpen" { return Data("\"h1\"".utf8) }
        if name == "sessionContext" { return Data(#"{"v":1,"state":"idle","open":null}"#.utf8) }
        return Data((replies[name] ?? readyJSON).utf8)
    }
}

// MARK: - The snapshot

struct DealSnapshotTests {
    @Test func decodesAReadySnapshotWithItsGuardAndWaitingDeals() throws {
        let s = try DealSnapshot.decode(Data(readyJSON.utf8))
        let say = s.say("hi")
        #expect(s.isReady && s.guarded && s.guardKind == "large")
        #expect(s.slots?.who?.id == "c1" && s.slots?.amount?.value == 250 && s.slots?.kind?.value == "credit")
        #expect(s.entry?.key == "s1.1-1" && s.entry?.customerId == "c1")
        #expect(say == "₹250, पक्का?")
        #expect(s.waitingDeals.map(\.id) == [2])
        #expect(s.hasDeal && s.asking == "large")
    }

    @Test func aPromptFallsBackToItsOwnLineThenEnglish() throws {
        let s = try DealSnapshot.decode(Data(readyJSON.utf8))
        let ta = s.say("ta")
        #expect(ta == "₹250, पक्का?")
    }

    @Test func anEmptySnapshotDrawsNothing() throws {
        let s = try DealSnapshot.decode(Data(#"{"state":"idle","events":[]}"#.utf8))
        #expect(!s.hasDeal && !s.isReady && s.waitingDeals.isEmpty)
    }
}

// MARK: - Reading -> bridge -> snapshot

@MainActor
struct DealSessionTests {
    @Test func opensOnceAndAppliesAReadingWithItsNumberAndTheWords() throws {
        let bridge = FakeBridge()
        let s = try DealSession(bridge: bridge, context: ["lang": "hi", "business": "kirana"])
        let seq = s.nextSeq()
        let reading = Data(#"{"intent":"deal","kind":"credit","whoId":"c1","amount":250,"confidence":0.9}"#.utf8)
        let snap = try s.apply(reading: reading, seq: seq, final: true, text: "Ramesh ko 250 udhaar", words: 4, at: t0)
        let open = bridge.calls.first
        let apply = bridge.calls.last
        let r = apply?.args[1] as? [String: Any]
        let meta = apply?.args[2] as? [String: Any]
        #expect(s.id == "h1" && open?.name == "sessionOpen")
        #expect(apply?.name == "sessionApply" && apply?.args.first as? String == "h1")
        #expect(r?["seq"] as? Int == 1 && r?["final"] as? Bool == true && r?["whoId"] as? String == "c1")
        #expect(meta?["text"] as? String == "Ramesh ko 250 udhaar" && meta?["words"] as? Int == 4)
        #expect(meta?["at"] as? Double == 1_000_000_000)
        #expect(snap.isReady)
    }

    @Test func readingsAreNumberedInOrder() throws {
        let s = try DealSession(bridge: FakeBridge(), context: [:])
        let a = s.nextSeq(), b = s.nextSeq()
        #expect(a == 1 && b == 2)
    }

    @Test func tapConfirmAndCancelCallTheirFunctions() throws {
        let bridge = FakeBridge()
        let s = try DealSession(bridge: bridge, context: [:])
        bridge.replies["sessionConfirm"] = savedJSON
        _ = try s.tap("amount", 300)
        let saved = try s.confirm()
        _ = try s.cancel()
        let names = bridge.calls.map(\.name)
        #expect(names == ["sessionOpen", "sessionTap", "sessionConfirm", "sessionCancel"])
        #expect(saved.saved?.key == "s1.1-1")
    }

    @Test func theReadContextCarriesTheDealAndCappedLists() throws {
        let bridge = FakeBridge()
        let s = try DealSession(bridge: bridge, context: [:])
        let people = (0..<350).map { ["id": "c\($0)", "name": "N\($0)"] as [String: Any] }
        let ctx = DealSession.readContext(deal: try s.context(), customers: people, menu: [], business: "kirana", lang: "hi")
        #expect((ctx["customerList"] as? [[String: Any]])?.count == 300)
        #expect(ctx["state"] as? String == "idle" && ctx["lang"] as? String == "hi" && ctx["business"] as? String == "kirana")
    }
}

// MARK: - Interim pacing

struct ReadThrottleTests {
    @Test func atMostEverySevenHundredMilliseconds() {
        var t = ReadThrottle()
        let first = t.delay(now: t0)
        t.sent(at: t0)
        let soon = t.delay(now: t0.addingTimeInterval(0.2))
        let later = t.delay(now: t0.addingTimeInterval(0.9))
        t.reset()
        let fresh = t.delay(now: t0.addingTimeInterval(0.3))
        #expect(first == 0 && abs(soon - 0.5) < 0.001 && later == 0 && fresh == 0)
    }
}

// MARK: - Offline voice notes

struct VoiceNoteQueueTests {
    @Test func keepsSentencesUntilReadOldestFirst() {
        var q = VoiceNoteQueue()
        q.add("Ramesh 250", at: t0, words: 2)
        q.add("   ", at: t0, words: 0)
        q.add("Meena 100 jama", at: t0.addingTimeInterval(5), words: 3)
        let offline = q.due(online: false, now: t0)
        let online = q.due(online: true, now: t0)
        let first = q.first
        q.done(first!.id)
        #expect(!offline && online && first?.text == "Ramesh 250")
        #expect(q.count == 1 && q.first?.text == "Meena 100 jama")
    }

    @Test func aFailedRetryRestsThenTriesAgain() {
        var q = VoiceNoteQueue()
        q.add("Ramesh 250", at: t0, words: 2)
        q.failed(now: t0)
        let resting = q.due(online: true, now: t0.addingTimeInterval(5))
        let again = q.due(online: true, now: t0.addingTimeInterval(VoiceNoteQueue.retryAfter))
        #expect(!resting && again && q.count == 1)
    }

    @Test func keepsAtMostTheCapDroppingTheOldest() {
        var q = VoiceNoteQueue()
        for i in 0..<(VoiceNoteQueue.cap + 5) { q.add("note \(i)", at: t0, words: 2) }
        #expect(q.count == VoiceNoteQueue.cap && q.first?.text == "note 5")
    }
}

// MARK: - Ticks and saves

struct DealFeedbackTests {
    @Test func aLockTicksAndASaveIsStronger() {
        let tick = DealFeedback.cue(["lock:who", "ready"])
        let saved = DealFeedback.cue(["lock:amount", "saved"])
        let none = DealFeedback.cue(["ask:amount"])
        #expect(tick == .tick && saved == .saved && none == DealFeedback.Cue.none)
    }

    @Test func anEntryIsSavedOncePerKey() throws {
        let snap = try DealSnapshot.decode(Data(savedJSON.utf8))
        let first = DealFeedback.toSave(snap, already: [])
        let again = DealFeedback.toSave(snap, already: ["s1.1-1"])
        let ready = DealFeedback.toSave(try DealSnapshot.decode(Data(readyJSON.utf8)), already: [])
        #expect(first?.key == "s1.1-1" && again == nil && ready == nil)
    }
}

// MARK: - Hearing and set-up

struct HearingLanguageTests {
    @Test func hearingNeverFollowsAnEnglishScreen() {
        let en = Lang.hearing(app: .en)
        let ta = Lang.hearing(app: .ta)
        #expect(en != .en && ta == .ta)
    }

    @Test func laterSkipsTheQuestionWithoutAskingTheLanguage() {
        var f = SetupFlow()
        _ = f.hear(SetupFlow.Answer(text: "baad mein"))
        let skipped = f.phase
        f.advance()
        #expect(skipped == .skipped(.shop))
        #expect(f.phase == .asking(.owner, again: false))
    }
}
