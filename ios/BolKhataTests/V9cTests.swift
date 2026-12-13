import Foundation
import Testing
@testable import BolKhata

// v9c: one live connection (GET /api/stream). These test the pure parts: PCM framing and conversion sizes, the
// messages both ways, the reconnect backoff and close policy, which turns count (echo, phantoms, partial after final),
// final readings applied in sentence order, the microphone level, and the voice watchdog's limit. Results go into
// locals before #expect.

private let t0 = Date(timeIntervalSince1970: 2_000_000)

private func object(_ text: String?) -> [String: Any] {
    guard let text, let data = text.data(using: .utf8) else { return [:] }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
}

struct PCMFramingTests {
    @Test func aFrameIs100msOf16kHzMono16Bit() {
        let bytes = PCMFramer.frameBytes
        #expect(bytes == 3200)
        #expect(bytes <= PCMFramer.maxFrameBytes)
    }

    @Test func framesAreCutWholeAndTheRestWaits() {
        var f = PCMFramer()
        let first = f.push(Data(repeating: 1, count: 5000))
        let pending = f.pending.count
        let second = f.push(Data(repeating: 2, count: 1400))
        let after = f.pending.count
        #expect(first.map(\.count) == [3200])
        #expect(pending == 1800)
        #expect(second.map(\.count) == [3200])
        #expect(after == 0)
        // The second frame starts with the first push's leftover bytes, in order.
        let head = second.first.map { Array($0.prefix(1)) }
        let tail = second.first.map { Array($0.suffix(1)) }
        #expect(head == [1])
        #expect(tail == [2])
    }

    @Test func aStallNeverGrowsWithoutBoundAndStaysSampleAligned() {
        var f = PCMFramer()
        // One push larger than the cap: whole frames come out, nothing beyond the cap is held.
        let out = f.push(Data(repeating: 0, count: PCMFramer.maxPendingBytes + 3000))
        let held = f.pending.count
        #expect(out.allSatisfy { $0.count == PCMFramer.frameBytes })
        #expect(held < PCMFramer.frameBytes)
        #expect(held % 2 == 0)
    }

    @Test func resamplingSizes() {
        // 2048 frames of a 48 kHz tap -> 683 samples at 16 kHz; 4800 (100 ms) -> exactly one frame's 1600 samples.
        let tap = PCMFramer.outputSamples(input: 2048, from: 48_000)
        let tenth = PCMFramer.outputSamples(input: 4800, from: 48_000)
        let same = PCMFramer.outputSamples(input: 1600, from: 16_000)
        let none = PCMFramer.outputSamples(input: 100, from: 0)
        #expect(tap == 683)
        #expect(tenth * 2 == PCMFramer.frameBytes)
        #expect(same == 1600)
        #expect(none == 0)
    }

    @Test func floatsBecomeLittleEndianInt16Clamped() {
        let d = PCMFramer.int16LE([0, 1, -1, 0.5, 2, .nan])
        let bytes = Array(d)
        #expect(bytes == [0x00, 0x00, 0xFF, 0x7F, 0x01, 0x80, 0x00, 0x40, 0xFF, 0x7F, 0x00, 0x00])
    }
}

struct StreamMessageTests {
    @Test func startCarriesAutoNamesContextAndAValidHint() {
        let names = (0..<60).map { "Name\($0)" } + ["  ", "name1", "Ramesh"]
        let m = object(StreamMessage.start(keyterms: names, context: ["state": "idle"], endHint: "complete"))
        let keyterms = m["keyterms"] as? [String] ?? []
        #expect(m["type"] as? String == "start")
        #expect(m["lang"] as? String == "auto")
        #expect(keyterms.count == 50)
        #expect(keyterms.first == "Name0")
        #expect((m["context"] as? [String: Any])?["state"] as? String == "idle")
        #expect(m["endHint"] as? String == "complete")
    }

    @Test func keytermsDropEmptyAndRepeatedNames() {
        let k = StreamMessage.cleanKeyterms([" Ramesh ", "ramesh", "", "Meena"])
        #expect(k == ["Ramesh", "Meena"])
    }

    @Test func anUnknownHintIsLeftOut() {
        let start = object(StreamMessage.start(keyterms: [], context: [:], endHint: "soon"))
        let hint = StreamMessage.endHint("soon")
        let reply = object(StreamMessage.endHint("reply"))
        #expect(start["endHint"] == nil)
        #expect(hint == nil)
        #expect(reply["type"] as? String == "endHint")
        #expect(reply["value"] as? String == "reply")
    }

    @Test func contextAndStopAreJSON() {
        let ctx = object(StreamMessage.context(["business": "kirana"]))
        let stop = object(StreamMessage.stop)
        #expect(ctx["type"] as? String == "context")
        #expect((ctx["context"] as? [String: Any])?["business"] as? String == "kirana")
        #expect(stop["type"] as? String == "stop")
    }

    @Test func theSameContextEncodesTheSameWay() {
        // Sorted keys: the app sends a context only when its text changed.
        let a = StreamMessage.context(["b": 1, "a": ["y": 2, "x": 1]])
        let b = StreamMessage.context(["a": ["x": 1, "y": 2], "b": 1])
        #expect(a == b)
    }
}

struct StreamEventTests {
    @Test func everyServerMessageDecodes() {
        let ready = StreamEvent.decode(#"{"type":"ready"}"#)
        let start = StreamEvent.decode(#"{"type":"speech","state":"start"}"#)
        let end = StreamEvent.decode(#"{"type":"speech","state":"end"}"#)
        let partial = StreamEvent.decode(#"{"type":"partial","seq":3,"text":"रमेश को","lang":"hi"}"#)
        let final = StreamEvent.decode(#"{"type":"final","seq":3,"text":"रमेश को 120","lang":"hi","langConfidence":0.91}"#)
        let noLang = StreamEvent.decode(#"{"type":"final","seq":4,"text":"","lang":null,"langConfidence":null}"#)
        let error = StreamEvent.decode(#"{"type":"error","code":"reading-timeout","fatal":false,"seq":3}"#)
        let fatal = StreamEvent.decode(#"{"type":"error","code":"max-duration","fatal":true}"#)
        #expect(ready == .ready)
        #expect(start == .speech(start: true))
        #expect(end == .speech(start: false))
        #expect(partial == .partial(seq: 3, text: "रमेश को", lang: "hi"))
        #expect(final == .finalWords(seq: 3, text: "रमेश को 120", lang: "hi", langConfidence: 0.91))
        #expect(noLang == .finalWords(seq: 4, text: "", lang: nil, langConfidence: nil))
        #expect(error == .error(code: "reading-timeout", fatal: false, seq: 3))
        #expect(fatal == .error(code: "max-duration", fatal: true, seq: nil))
    }

    @Test func aReadingKeepsItsObject() {
        let e = StreamEvent.decode(#"{"type":"reading","seq":2,"final":true,"reading":{"intent":"entry","amount":120,"whoId":"c1"}}"#)
        guard case .reading(let seq, let isFinal, let body)? = e else {
            Issue.record("not a reading")
            return
        }
        let r = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] ?? [:]
        #expect(seq == 2)
        #expect(isFinal)
        #expect(r["whoId"] as? String == "c1")
        #expect((r["amount"] as? NSNumber)?.doubleValue == 120)
    }

    @Test func garbageIsIgnored() {
        let notJSON = StreamEvent.decode("hello")
        let unknown = StreamEvent.decode(#"{"type":"pong"}"#)
        let noSeq = StreamEvent.decode(#"{"type":"partial","text":"x"}"#)
        let badState = StreamEvent.decode(#"{"type":"speech","state":"maybe"}"#)
        #expect(notJSON == nil)
        #expect(unknown == nil)
        #expect(noSeq == nil)
        #expect(badState == nil)
    }
}

struct StreamReconnectTests {
    @Test func backoffDoublesToTheCapWithJitter() {
        var b = StreamBackoff()
        let steps = (0..<8).map { _ in b.next(jitter: 1) }
        #expect(steps == [0.5, 1, 2, 4, 8, 16, 30, 30])
        #expect(b.gaveUp)
        var c = StreamBackoff()
        let low = c.next(jitter: 0)
        let odd = c.next(jitter: .nan)
        #expect(low == 0.25)
        #expect(odd == 1)
    }

    @Test func readyStartsTheBackoffAgain() {
        var b = StreamBackoff()
        _ = b.next(jitter: 1)
        _ = b.next(jitter: 1)
        b.reset()
        let first = b.next(jitter: 1)
        #expect(first == 0.5)
        #expect(!b.gaveUp)
    }

    @Test func closePolicy() {
        let asked = StreamClose.next(code: 1000, http: nil, fatal: nil, asked: true)
        let normal = StreamClose.next(code: 1000, http: nil, fatal: nil, asked: false)
        let away = StreamClose.next(code: 1001, http: nil, fatal: "server-closing", asked: false)
        let upstream = StreamClose.next(code: 1011, http: nil, fatal: "upstream", asked: false)
        let auth = StreamClose.next(code: 1011, http: nil, fatal: "upstream-auth", asked: false)
        let protocolError = StreamClose.next(code: 4000, http: nil, fatal: nil, asked: false)
        let badStart = StreamClose.next(code: nil, http: nil, fatal: "bad-start", asked: false)
        let maxDuration = StreamClose.next(code: nil, http: nil, fatal: "max-duration", asked: false)
        let maxByCode = StreamClose.next(code: 4001, http: nil, fatal: nil, asked: false)
        let idle = StreamClose.next(code: 4002, http: nil, fatal: "idle", asked: false)
        let noAI = StreamClose.next(code: nil, http: 503, fatal: nil, asked: false)
        let limited = StreamClose.next(code: nil, http: 429, fatal: nil, asked: false)
        let network = StreamClose.next(code: nil, http: nil, fatal: nil, asked: false)
        #expect(asked == .stop)
        #expect(normal == .retry)
        #expect(away == .retry)
        #expect(upstream == .retry)
        #expect(auth == .disable)
        #expect(protocolError == .disable)
        #expect(badStart == .disable)
        #expect(maxDuration == .retryNow)
        #expect(maxByCode == .retryNow)
        #expect(idle == .retry)
        #expect(noAI == .disable)
        #expect(limited == .retry)
        #expect(network == .retry)
    }

    @Test func theStreamURLIsTheSecureSocket() {
        let live = StreamClient.url(URL(string: "https://bolkhata-in.fly.dev")!)
        let local = StreamClient.url(URL(string: "http://localhost:8080/x?y=1")!)
        #expect(live.absoluteString == "wss://bolkhata-in.fly.dev/api/stream")
        #expect(local.absoluteString == "ws://localhost:8080/api/stream")
    }

    @Test func configSaysWhetherTheStreamIsThere() throws {
        let on = try JSONDecoder().decode(Server.Config.self, from: Data(#"{"server":true,"ai":true,"stream":true}"#.utf8))
        let old = try JSONDecoder().decode(Server.Config.self, from: Data(#"{"server":true,"ai":true}"#.utf8))
        #expect(on.stream)
        #expect(!old.stream)
    }
}

struct StreamTurnTests {
    @Test func aTurnThatBeganWhileTheAppSpokeIsDropped() {
        var t = StreamTurns()
        let began = t.heard(at: t0, appSpeaking: true)
        t.heard(seq: 0, at: t0.addingTimeInterval(0.3), appSpeaking: false)
        let partial = t.accepts(seq: 0, final: false)
        let counts = t.finished(seq: 0, text: "रमेश को सौ", at: t0.addingTimeInterval(1), appVoice: false)
        let final = t.accepts(seq: 0, final: true)
        #expect(began)
        #expect(!partial)
        #expect(!counts)
        #expect(!final)
    }

    @Test func aTurnThatOverlappedTheAppsVoiceIsDropped() {
        var t = StreamTurns()
        t.heard(seq: 0, at: t0, appSpeaking: false)
        let counts = t.finished(seq: 0, text: "haan", at: t0.addingTimeInterval(1), appVoice: true)
        let final = t.accepts(seq: 0, final: true)
        #expect(!counts)
        #expect(!final)
    }

    @Test func noPartialReadingAfterItsFinalAndOneFinalReadingOnly() {
        var t = StreamTurns()
        t.heard(seq: 0, at: t0, appSpeaking: false)
        let before = t.accepts(seq: 0, final: false)
        let counts = t.finished(seq: 0, text: "Meena 50 jama", at: t0.addingTimeInterval(1), appVoice: false)
        let partialAfter = t.accepts(seq: 0, final: false)
        let finalFirst = t.accepts(seq: 0, final: true)
        t.applied(0)
        let finalAgain = t.accepts(seq: 0, final: true)
        let next = t.current
        #expect(before)
        #expect(counts)
        #expect(!partialAfter)
        #expect(finalFirst)
        #expect(!finalAgain)
        #expect(next == 1)
    }

    @Test func emptyFinalsAndDroppedTurnsGetNoReading() {
        var t = StreamTurns()
        t.heard(seq: 0, at: t0, appSpeaking: false)
        let empty = t.finished(seq: 0, text: "  ", at: t0, appVoice: false)
        t.heard(seq: 1, at: t0, appSpeaking: false)
        _ = t.finished(seq: 1, text: "uh", at: t0, appVoice: false)
        t.drop(1)
        let dropped = t.accepts(seq: 1, final: true)
        #expect(!empty)
        #expect(!dropped)
    }

    @Test func aSpeechStartIsTheCurrentTurnAndAReconnectStartsAgain() {
        var t = StreamTurns()
        t.heard(seq: 0, at: t0, appSpeaking: false)
        _ = t.finished(seq: 0, text: "Ramesh 120", at: t0, appVoice: false)
        let began = t.heard(at: t0.addingTimeInterval(2), appSpeaking: false)
        let at = t.began(1)
        let old = t.heard(seq: 0, at: t0, appSpeaking: false)
        t.reset()
        let fresh = t.heard(seq: 0, at: t0, appSpeaking: false)
        #expect(began)
        #expect(at == t0.addingTimeInterval(2))
        #expect(!old)
        #expect(fresh)
    }

    @Test func oldTurnsArePruned() {
        var t = StreamTurns()
        for s in 0..<40 {
            t.heard(seq: s, at: t0, appSpeaking: false)
            _ = t.finished(seq: s, text: "x y", at: t0, appVoice: false)
        }
        let kept = t.turns.count
        let oldest = t.turns.keys.min()
        #expect(kept == StreamTurns.keep)
        #expect(oldest == 40 - StreamTurns.keep)
    }
}

struct FinalOrderTests {
    @Test func finalsApplyInSentenceOrder() {
        var o = FinalOrder<String>()
        let a = o.take(), b = o.take(), c = o.take()
        o.put(c, "haan", at: t0)
        o.put(b, "Ramesh 120", at: t0)
        let early = o.release(now: t0)
        o.put(a, "Meena 50", at: t0.addingTimeInterval(0.5))
        let all = o.release(now: t0.addingTimeInterval(0.5))
        #expect(early.isEmpty)
        #expect(all == ["Meena 50", "Ramesh 120", "haan"])
        #expect(o.deadline == nil)
    }

    @Test func aMissingOneIsWaitedFor3SecondsThenSkipped() {
        var o = FinalOrder<String>()
        let a = o.take(), b = o.take()
        o.put(b, "haan", at: t0)
        let wait = o.deadline
        let soon = o.release(now: t0.addingTimeInterval(2.9))
        let later = o.release(now: t0.addingTimeInterval(3.0))
        // The late one is still applied when it comes.
        o.put(a, "Ramesh 120", at: t0.addingTimeInterval(5))
        let late = o.release(now: t0.addingTimeInterval(5))
        #expect(wait == t0.addingTimeInterval(FinalOrder<String>.wait))
        #expect(soon.isEmpty)
        #expect(later == ["haan"])
        #expect(late == ["Ramesh 120"])
    }

    @Test func nothingToApplyDoesNotHoldTheNextOne() {
        var o = FinalOrder<String>()
        let a = o.take(), b = o.take()
        o.put(b, "Ramesh 120", at: t0)
        o.put(a, nil, at: t0)
        let out = o.release(now: t0)
        #expect(out == ["Ramesh 120"])
        #expect(o.waiting == 0)
    }

    @Test func aRepeatIsKeptOnce() {
        var o = FinalOrder<String>()
        let a = o.take()
        o.put(a, "one", at: t0)
        o.put(a, "two", at: t0)
        let out = o.release(now: t0)
        #expect(out == ["one"])
    }
}

struct MicAndVoiceTests {
    @Test func theLevelMapsDecibels() {
        let silent = MicMeter.level(rms: 0)
        let floor = MicMeter.level(rms: 0.0017)
        let loud = MicMeter.level(rms: 0.5)
        let mid = MicMeter.level(rms: 0.02)
        #expect(silent == 0)
        #expect(floor < 0.05)
        #expect(loud == 1)
        #expect(mid > 0.3 && mid < 0.6)
    }

    @Test func theLevelRisesFastAndFallsSlowly() {
        var m = MicMeter()
        let up = m.update([0.3])
        let down = m.update([])
        let quiet = (0..<40).reduce(0.0) { _, _ in m.update([]) }
        #expect(up > 0.5)
        #expect(down > up * 0.7)
        #expect(quiet == 0)
    }

    @Test func aLostVoiceEndIsReleased() {
        let short = Speaker.deviceLimit("हाँ")
        let line = Speaker.deviceLimit(String(repeating: "a", count: 100))
        let long = Speaker.deviceLimit(String(repeating: "a", count: 1000))
        #expect(short == 3)
        #expect(line == 14)
        #expect(long == 30)
    }
}
