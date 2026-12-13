import Foundation
import Testing
@testable import BolKhata

// Remote logging (POST /api/log): the pure parts. Sanitizing values, batches of at most 200 events and 64 KB, and the
// unsent events written to Caches and read back. Results go into locals before #expect.

private func pending(_ i: Int, session: String = "s1", data: [String: any Sendable] = [:]) -> LogWire.Pending {
    let event = LogWire.Event(t: 1_700_000_000_000 + Int64(i), seq: i, level: .info, evt: "test.event", data: LogWire.sanitize(data))
    let (sized, bytes) = LogWire.sized(event)
    return LogWire.Pending(sessionId: session, build: "0.3.0 (1)", event: sized, bytes: bytes)
}

struct LogSanitizeTests {
    @Test func plainValuesKeepTheirType() {
        let v = LogWire.sanitize(["s": "a", "i": 3, "d": 2.5, "b": true])
        #expect(v["s"] == .string("a"))
        #expect(v["i"] == .int(3))
        #expect(v["d"] == .double(2.5))
        #expect(v["b"] == .bool(true))
    }

    @Test func nestedArraysAndDictionaries() {
        let v = LogWire.sanitize(["a": [1, 2], "o": ["k": "v"] as [String: String], "m": ["x": [true]] as [String: [Bool]]])
        #expect(v["a"] == .array([.int(1), .int(2)]))
        #expect(v["o"] == .object(["k": .string("v")]))
        #expect(v["m"] == .object(["x": .array([.bool(true)])]))
    }

    @Test func optionalsAndOtherTypes() {
        let none: Int? = nil
        let some: String? = "x"
        let date = Date(timeIntervalSince1970: 0)
        let v = LogWire.sanitize(["none": none, "some": some, "date": date, "nan": Double.nan])
        #expect(v["none"] == .null)
        #expect(v["some"] == .string("x"))
        #expect(v["date"] == .string(String(describing: date)))
        #expect(v["nan"] == .string("nan"))
    }

    @Test func stringsAreCutAt500() {
        let v = LogWire.sanitize(["long": String(repeating: "क", count: 900)])
        guard case .string(let s) = v["long"] else { Issue.record("not a string"); return }
        let n = s.count
        #expect(n == 500)
    }

    @Test func aHugeEventKeepsOnlyAMarker() {
        let many = Dictionary(uniqueKeysWithValues: (0..<60).map { ("k\($0)", String(repeating: "x", count: 500) as any Sendable) })
        let p = pending(1, data: many)
        let marker = p.event.data["truncated"]
        #expect(marker == .bool(true))
        #expect(p.bytes <= LogWire.maxEventBytes)
    }

    @Test func categoryIsThePrefix() {
        let a = LogWire.category("stream.final")
        let b = LogWire.category("launch")
        #expect(a == "stream")
        #expect(b == "launch")
    }
}

struct LogBatchTests {
    private let env = LogWire.envelopeBytes(installId: UUID().uuidString, sessionId: UUID().uuidString, build: "0.3.0 (1)", device: "iPhone17,1 iOS 26.1.0")

    @Test func atMost200Events() {
        let items = (0..<500).map { pending($0, data: ["i": $0]) }
        let n = LogWire.batchCount(items[...], envelope: env)
        #expect(n == 200)
    }

    @Test func atMost64KB() throws {
        let fat: [String: any Sendable] = ["a": String(repeating: "a", count: 500), "b": String(repeating: "b", count: 500),
                                          "c": String(repeating: "c", count: 500), "d": String(repeating: "d", count: 500)]
        let items = (0..<200).map { pending($0, data: fat) }
        let n = LogWire.batchCount(items[...], envelope: env)
        let body = try #require(LogWire.body(items.prefix(n), installId: UUID().uuidString, device: "iPhone17,1 iOS 26.1.0"))
        let next = LogWire.body(items.prefix(n + 1), installId: UUID().uuidString, device: "iPhone17,1 iOS 26.1.0")?.count ?? 0
        #expect(n > 0 && n < 200)
        #expect(body.count <= LogWire.maxBytes)
        #expect(next > LogWire.maxBytes)
    }

    @Test func aBatchNeverMixesSessions() {
        let items = (0..<5).map { pending($0, session: "old") } + (5..<10).map { pending($0, session: "new") }
        let n = LogWire.batchCount(items[...], envelope: env)
        let rest = LogWire.batchCount(items.dropFirst(n), envelope: env)
        #expect(n == 5)
        #expect(rest == 5)
    }

    @Test func theBodyIsTheServerContract() throws {
        let items = (0..<3).map { pending($0, data: ["text": "बोल"]) }
        let body = try #require(LogWire.body(items[...], installId: "i", device: "d"))
        let json = try #require(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        let events = json["events"] as? [[String: Any]] ?? []
        #expect(json["installId"] as? String == "i")
        #expect(json["sessionId"] as? String == "s1")
        #expect(json["build"] as? String == "0.3.0 (1)")
        #expect(json["device"] as? String == "d")
        #expect(events.count == 3)
        #expect(events.first?["level"] as? String == "info")
        #expect(events.first?["evt"] as? String == "test.event")
        #expect((events.first?["seq"] as? NSNumber)?.intValue == 0)
        #expect((events.first?["data"] as? [String: Any])?["text"] as? String == "बोल")
    }

    @Test func theOldestGoPast5000() {
        var items = (0..<5003).map { pending($0) }
        let dropped = LogWire.trim(&items)
        #expect(dropped == 3)
        #expect(items.count == 5000)
        #expect(items.first?.event.seq == 3)
    }

    @Test func backoffDoublesAndHonoursRetryAfter() {
        let a = LogWire.backoff(failures: 1, retryAfter: nil)
        let b = LogWire.backoff(failures: 3, retryAfter: nil)
        let c = LogWire.backoff(failures: 20, retryAfter: nil)
        let d = LogWire.backoff(failures: 1, retryAfter: 30)
        #expect(a == 2)
        #expect(b == 8)
        #expect(c == 60)
        #expect(d == 30)
    }
}

struct LogPersistenceTests {
    @Test func unsentEventsRoundTrip() throws {
        let items = [pending(1, data: ["s": "a", "n": 7, "d": 2.5, "b": false, "l": ["x", "y"], "o": ["k": 1] as [String: Int]]),
                     pending(2, session: "s2")]
        let data = try #require(LogWire.encodePending(items))
        let back = LogWire.decodePending(data)
        #expect(back == items)
    }

    @Test func aDamagedFileReadsAsNothing() {
        let back = LogWire.decodePending(Data("not json".utf8))
        #expect(back.isEmpty)
    }
}
