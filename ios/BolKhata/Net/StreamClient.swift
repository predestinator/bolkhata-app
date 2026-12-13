import Foundation
import os

// v9c: one live connection (GET /api/stream, server.js streamService). The phone streams 16 kHz mono PCM16LE in 100 ms
// frames; Sarvam's VAD ends each turn; the server sends the words (partial, final) and a Gemini reading of each (the
// session.js reading). This file holds the pure parts (framing, messages, backoff, the close policy, which turns count)
// and the socket. The app model (AppModel+Stream.swift) owns one StreamClient and decides when it is open.

// MARK: - Audio framing

/// 16 kHz mono 16-bit little-endian PCM, cut into 100 ms frames (3200 bytes). The server takes at most 16,000 bytes.
struct PCMFramer: Equatable, Sendable {
    static let sampleRate = 16_000
    static let frameMs = 100
    /// One 100 ms frame: 1600 samples of 2 bytes.
    static let frameBytes = sampleRate / 1000 * frameMs * 2
    /// The server's cap per binary message.
    static let maxFrameBytes = 16_000
    /// Held at most this much while frames are being cut (a stall never grows without bound).
    static let maxPendingBytes = maxFrameBytes * 4

    private(set) var pending = Data()

    /// Appends converted PCM and returns the whole frames it completes, oldest first.
    mutating func push(_ bytes: Data) -> [Data] {
        guard !bytes.isEmpty else { return [] }
        pending.append(bytes)
        if pending.count > Self.maxPendingBytes {
            // Keep sample alignment: drop an even number of bytes from the front.
            let drop = (pending.count - Self.maxPendingBytes) & ~1
            pending = Data(pending.dropFirst(drop))
        }
        var out: [Data] = []
        while pending.count >= Self.frameBytes {
            out.append(Data(pending.prefix(Self.frameBytes)))
            pending = Data(pending.dropFirst(Self.frameBytes))
        }
        return out
    }

    mutating func reset() { pending = Data() }

    /// Output samples for `input` samples at `rate`, resampled to 16 kHz (rounded up, as the converter's capacity).
    static func outputSamples(input: Int, from rate: Double) -> Int {
        guard rate > 0, input > 0 else { return 0 }
        return Int((Double(input) * Double(sampleRate) / rate).rounded(.up))
    }

    /// Float samples (-1...1) as 16-bit little-endian PCM, clamped.
    static func int16LE(_ samples: [Float]) -> Data {
        var out = Data(capacity: samples.count * 2)
        for s in samples {
            let v = s.isFinite ? max(-1, min(1, s)) : 0
            let i = Int16((v * 32767).rounded())
            let u = UInt16(bitPattern: i)
            out.append(UInt8(u & 0xFF))
            out.append(UInt8(u >> 8))
        }
        return out
    }
}

// MARK: - Messages

/// What the app sends: JSON text, or a binary audio frame.
enum StreamFrame: Equatable, Sendable {
    case text(String)
    case audio(Data)
}

/// The client → server JSON messages.
enum StreamMessage {
    static let endHints: Set<String> = ["complete", "incomplete", "reply"]
    static let maxKeyterms = 50

    /// The first message: the language (auto), up to 50 customer names, the deal context, and the end hint.
    static func start(lang: String = "auto", keyterms: [String], context: [String: Any], endHint: String?) -> String? {
        var m: [String: Any] = ["type": "start", "lang": lang, "keyterms": cleanKeyterms(keyterms), "context": context]
        if let endHint, endHints.contains(endHint) { m["endHint"] = endHint }
        return json(m)
    }

    static func context(_ context: [String: Any]) -> String? { json(["type": "context", "context": context]) }

    static func endHint(_ value: String) -> String? {
        guard endHints.contains(value) else { return nil }
        return json(["type": "endHint", "value": value])
    }

    static let stop = #"{"type":"stop"}"#
    static let flush = #"{"type":"flush"}"#

    /// Names trimmed, empty and repeated ones dropped (case-insensitive), at most 50.
    static func cleanKeyterms(_ names: [String]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for n in names {
            let t = n.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !t.isEmpty, seen.insert(t.lowercased()).inserted else { continue }
            out.append(t)
            if out.count == maxKeyterms { break }
        }
        return out
    }

    static func json(_ object: [String: Any]) -> String? {
        guard JSONSerialization.isValidJSONObject(object),
              let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

/// The server → client messages.
enum StreamEvent: Equatable, Sendable {
    case ready
    case speech(start: Bool)
    case partial(seq: Int, text: String, lang: String?)
    case finalWords(seq: Int, text: String, lang: String?, langConfidence: Double?)
    /// The reading's JSON object, as /api/read returns it.
    case reading(seq: Int, final: Bool, reading: Data)
    /// The whole held segment heard again and read (v9e): its words, language and reading.
    case held(seq: Int, text: String, lang: String?, langConfidence: Double?, reading: Data)
    case error(code: String, fatal: Bool, seq: Int?)

    static func decode(_ text: String) -> StreamEvent? {
        guard let data = text.data(using: .utf8),
              let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = m["type"] as? String else { return nil }
        let seq = (m["seq"] as? NSNumber)?.intValue
        let lang = m["lang"] as? String
        switch type {
        case "ready":
            return .ready
        case "speech":
            guard let state = m["state"] as? String, state == "start" || state == "end" else { return nil }
            return .speech(start: state == "start")
        case "partial":
            guard let seq, let t = m["text"] as? String else { return nil }
            return .partial(seq: seq, text: t, lang: lang)
        case "final":
            guard let seq else { return nil }
            let c = (m["langConfidence"] as? NSNumber)?.doubleValue
            return .finalWords(seq: seq, text: m["text"] as? String ?? "", lang: lang, langConfidence: c)
        case "reading":
            guard let seq, let r = m["reading"] as? [String: Any],
                  let body = try? JSONSerialization.data(withJSONObject: r, options: [.sortedKeys]) else { return nil }
            return .reading(seq: seq, final: (m["final"] as? Bool) ?? false, reading: body)
        case "held":
            guard let seq, let r = m["reading"] as? [String: Any],
                  let body = try? JSONSerialization.data(withJSONObject: r, options: [.sortedKeys]) else { return nil }
            let c = (m["langConfidence"] as? NSNumber)?.doubleValue
            return .held(seq: seq, text: m["text"] as? String ?? "", lang: lang, langConfidence: c, reading: body)
        case "error":
            return .error(code: m["code"] as? String ?? "error", fatal: (m["fatal"] as? Bool) ?? false, seq: seq)
        default:
            return nil
        }
    }
}

// MARK: - Reconnecting

/// Exponential backoff with jitter: 0.5 s, 1, 2, 4 … up to 30 s; after 8 failures in a row without a `ready` the stream
/// gives up until it is opened again (the /api/listen + /api/read path carries on meanwhile).
struct StreamBackoff: Equatable, Sendable {
    static let base: TimeInterval = 0.5
    static let cap: TimeInterval = 30
    static let maxAttempts = 8

    private(set) var attempt = 0

    var gaveUp: Bool { attempt >= Self.maxAttempts }

    /// The wait before the next try. `jitter` 0...1: between half the step and the whole of it.
    mutating func next(jitter: Double) -> TimeInterval {
        let step = min(Self.cap, Self.base * pow(2, Double(attempt)))
        attempt += 1
        let j = max(0, min(1, jitter.isFinite ? jitter : 1))
        return step * (0.5 + 0.5 * j)
    }

    mutating func reset() { attempt = 0 }
}

/// What to do when the socket ends (server.js close codes 1000/1001/1011/4000/4001/4002, and fatal error codes, which
/// arrive just before the close; custom close codes are not always visible through URLSession).
enum StreamClose {
    enum Next: Equatable, Sendable {
        /// We asked for it.
        case stop
        /// Try again after the backoff.
        case retry
        /// Try again now (the session reached its maximum length).
        case retryNow
        /// Not until the stream is opened again (no AI on the server, a refused start, a bad key).
        case disable
    }

    static func next(code: Int?, http: Int?, fatal: String?, asked: Bool) -> Next {
        if asked { return .stop }
        if let http {
            switch http {
            case 429: return .retry
            case 400..<500, 501, 503: return .disable
            default: return .retry
            }
        }
        switch fatal {
        case "not-started", "bad-start", "upstream-auth": return .disable
        case "max-duration": return .retryNow
        case .some: return .retry
        case nil: break
        }
        switch code {
        case 4000: return .disable
        case 4001: return .retryNow
        default: return .retry
        }
    }
}

// MARK: - Which turns count

/// The utterances (server seq numbers) of one connection: when each began, whether the app's own voice was in it, its
/// final words, and whether its final reading was applied. Readings of a turn that began while the app spoke, or that
/// overlapped the app's voice, are dropped; a partial reading after its final never draws.
struct StreamTurns: Equatable, Sendable {
    struct Turn: Equatable, Sendable {
        var began: Date
        var tainted: Bool
        var text: String?
        var applied = false
    }

    static let keep = 24

    private(set) var turns: [Int: Turn] = [:]
    /// The seq of the utterance being heard now (the next final's).
    private(set) var current = 0
    private(set) var lastFinal = -1

    /// Voice for utterance `seq` (nil: the current one, as a speech start says). True when this began a turn.
    @discardableResult
    mutating func heard(seq: Int? = nil, at: Date, appSpeaking: Bool) -> Bool {
        let s = seq ?? current
        guard s > lastFinal else { return false }
        current = max(current, s)
        guard turns[s] == nil else { return false }
        turns[s] = Turn(began: at, tainted: appSpeaking)
        prune()
        return true
    }

    /// Utterance `seq` is done. False when it does not count (empty, or the app's voice was in it).
    @discardableResult
    mutating func finished(seq: Int, text: String, at: Date, appVoice: Bool) -> Bool {
        var t = turns[seq] ?? Turn(began: at, tainted: false)
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if appVoice { t.tainted = true }
        t.text = words
        turns[seq] = t
        lastFinal = max(lastFinal, seq)
        current = max(current, seq + 1)
        prune()
        return !t.tainted && !words.isEmpty
    }

    /// The turn is let go (a phantom, noise): its readings are dropped.
    mutating func drop(_ seq: Int) { turns[seq]?.tainted = true }

    /// A reading for `seq` may be applied.
    func accepts(seq: Int, final: Bool) -> Bool {
        guard let t = turns[seq], !t.tainted else { return false }
        if final { return t.text != nil && !t.applied }
        return seq > lastFinal
    }

    mutating func applied(_ seq: Int) { turns[seq]?.applied = true }

    func text(_ seq: Int) -> String? { turns[seq]?.text }
    func began(_ seq: Int) -> Date? { turns[seq]?.began }

    mutating func reset() {
        turns = [:]
        current = 0
        lastFinal = -1
    }

    private mutating func prune() {
        guard turns.count > Self.keep, let cut = turns.keys.sorted().dropLast(Self.keep).last else { return }
        turns = turns.filter { $0.key > cut }
    }
}

// MARK: - The socket

/// One live connection to /api/stream at a time: opened and closed by the app model, reconnecting with backoff while it
/// is wanted. All outgoing messages go through one queue, so `start` is always first and order is kept.
@MainActor
final class StreamClient {
    enum Phase: Equatable, Sendable { case closed, connecting, live, waiting, disabled }

    private(set) var phase: Phase = .closed {
        didSet { if phase != oldValue { onPhase?(phase) } }
    }
    var onEvent: (@MainActor (StreamEvent) -> Void)?
    var onPhase: (@MainActor (Phase) -> Void)?
    /// The `start` message for each connection (fresh names and context); nil: do not connect.
    var makeStart: (@MainActor () -> String?)?

    /// Audio frames waiting to go out at most this many (500 ms); older audio is dropped past it.
    static let maxQueuedAudio = 5
    /// After `stop`, the last readings may still arrive for this long.
    static let stopGrace: TimeInterval = 3

    let url: URL
    private let session: URLSession
    private var task: URLSessionWebSocketTask?
    private var outbox: AsyncStream<StreamFrame>.Continuation?
    private var sendTask: Task<Void, Never>?
    private var receiveTask: Task<Void, Never>?
    private var retryTask: Task<Void, Never>?
    private var graceTask: Task<Void, Never>?
    private var backoff = StreamBackoff()
    private var wanted = false
    private var generation = 0
    private var queuedAudio = 0
    private var fatal: String?
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "stream")

    init(base: URL) {
        url = Self.url(base)
        let c = URLSessionConfiguration.default
        c.waitsForConnectivity = false
        c.timeoutIntervalForRequest = 10
        c.httpAdditionalHeaders = ["User-Agent": "BolKhata-iOS/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0")"]
        session = URLSession(configuration: c)
    }

    /// wss://host/api/stream for https://host (ws for http, for a local server).
    nonisolated static func url(_ base: URL) -> URL {
        var c = URLComponents(url: base, resolvingAgainstBaseURL: false) ?? URLComponents()
        c.scheme = base.scheme == "http" ? "ws" : "wss"
        c.path = "/api/stream"
        c.query = nil
        return c.url ?? base
    }

    /// Audio and messages can be sent: the start went out (audio before `ready` is buffered by the server).
    var accepting: Bool { phase == .connecting || phase == .live }

    func open() {
        wanted = true
        switch phase {
        case .connecting, .live, .waiting: return
        case .closed, .disabled: break
        }
        backoff.reset()
        connect()
    }

    /// Ends the session: `stop` goes, the last readings may still arrive for a moment, then the socket closes.
    func close() {
        wanted = false
        retryTask?.cancel()
        retryTask = nil
        guard task != nil else {
            phase = .closed
            return
        }
        outbox?.yield(.text(StreamMessage.stop))
        phase = .closed
        let gen = generation
        graceTask?.cancel()
        graceTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(StreamClient.stopGrace))
            guard !Task.isCancelled, let self, self.generation == gen, !self.wanted else { return }
            self.teardown()
        }
    }

    func send(audio: Data) {
        guard accepting, !audio.isEmpty, audio.count <= PCMFramer.maxFrameBytes, audio.count % 2 == 0 else { return }
        guard queuedAudio < Self.maxQueuedAudio else { return }
        queuedAudio += 1
        outbox?.yield(.audio(audio))
    }

    func send(text: String) {
        guard accepting else { return }
        outbox?.yield(.text(text))
    }

    // MARK: Connection

    private func connect() {
        teardown()
        guard wanted, let start = makeStart?() else {
            phase = wanted ? .disabled : .closed
            return
        }
        generation += 1
        let gen = generation
        fatal = nil
        queuedAudio = 0
        let t = session.webSocketTask(with: url)
        t.maximumMessageSize = 1 << 20
        task = t
        let (stream, cont) = AsyncStream<StreamFrame>.makeStream(bufferingPolicy: .unbounded)
        outbox = cont
        cont.yield(.text(start))
        phase = .connecting
        blog("stream.open", .info, ["gen": gen, "url": url.absoluteString])
        t.resume()
        sendTask = Task { [weak self] in
            var frames = 0
            var mark = Date.now
            for await frame in stream {
                do {
                    try await StreamClient.sendFrame(t, frame)
                } catch {
                    blog("stream.sendFail", .warn, ["gen": gen, "framesSinceMark": frames, "error": "\(error)"])
                    self?.ended(gen)
                    return
                }
                if case .audio = frame {
                    frames += 1
                    if Date.now.timeIntervalSince(mark) >= 5 {
                        blog("stream.frames", .debug, ["gen": gen, "sent": frames])
                        frames = 0
                        mark = .now
                    }
                    if let self, self.generation == gen { self.queuedAudio = max(0, self.queuedAudio - 1) }
                }
            }
        }
        receiveTask = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    let frame = try await StreamClient.receiveFrame(t)
                    guard let self else { return }
                    self.received(frame, gen)
                } catch {
                    blog("stream.receiveEnd", .info, ["gen": gen, "error": "\(error)"])
                    self?.ended(gen)
                    return
                }
            }
        }
    }

    private func received(_ frame: StreamFrame, _ gen: Int) {
        guard gen == generation, case .text(let text) = frame else { return }
        guard let event = StreamEvent.decode(text) else {
            // A message this build does not know (held, a newer type): kept raw.
            blog("stream.other", .info, ["text": text])
            return
        }
        Self.trace(event)
        switch event {
        case .ready:
            backoff.reset()
            if wanted { phase = .live }
        case .error(let code, let isFatal, _) where isFatal:
            fatal = code
            log.info("stream error \(code, privacy: .public)")
        default:
            break
        }
        onEvent?(event)
    }

    private func ended(_ gen: Int) {
        guard gen == generation, let t = task else { return }
        let raw = t.closeCode.rawValue
        let code = raw == 0 ? nil : raw
        let http = (t.response as? HTTPURLResponse).map(\.statusCode).flatMap { $0 == 101 ? nil : $0 }
        let next = StreamClose.next(code: code, http: http, fatal: fatal, asked: !wanted)
        log.info("stream ended: close \(code ?? 0, privacy: .public) http \(http ?? 0, privacy: .public) -> \(String(describing: next), privacy: .public)")
        blog("stream.close", next == .stop ? .info : .warn, ["code": code ?? 0, "http": http ?? 0, "fatal": fatal ?? "",
            "reason": t.closeReason.map { String(decoding: $0, as: UTF8.self) } ?? "", "next": "\(next)"])
        teardown()
        switch next {
        case .stop:
            phase = .closed
        case .disable:
            phase = .disabled
        case .retryNow:
            backoff.reset()
            connect()
        case .retry:
            let wait = backoff.next(jitter: Double.random(in: 0...1))
            guard !backoff.gaveUp else {
                phase = .disabled
                return
            }
            phase = .waiting
            blog("stream.reconnect", .info, ["wait": wait, "attempt": backoff.attempt])
            retryTask?.cancel()
            retryTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled, let self, self.wanted, self.phase == .waiting else { return }
                self.connect()
            }
        }
    }

    private func teardown() {
        generation += 1
        graceTask?.cancel()
        graceTask = nil
        sendTask?.cancel()
        sendTask = nil
        receiveTask?.cancel()
        receiveTask = nil
        outbox?.finish()
        outbox = nil
        task?.cancel(with: .normalClosure, reason: nil)
        task = nil
        queuedAudio = 0
    }

    /// Every message from the server, as a log event.
    private static func trace(_ event: StreamEvent) {
        switch event {
        case .ready: blog("stream.ready")
        case .speech(let start): blog("stream.speech", .debug, ["start": start])
        case .partial(let seq, let text, let lang): blog("stream.partial", .debug, ["seq": seq, "text": text, "lang": lang ?? ""])
        case .finalWords(let seq, let text, let lang, let conf):
            blog("stream.final", .info, ["seq": seq, "text": text, "lang": lang ?? "", "conf": conf ?? -1])
        case .reading(let seq, let final, let reading):
            blog("stream.reading", .info, ["seq": seq, "final": final, "reading": String(decoding: reading, as: UTF8.self)])
        case .held(let seq, let text, let lang, let conf, let reading):
            blog("stream.held", .info, ["seq": seq, "text": text, "lang": lang ?? "", "conf": conf ?? -1,
                                        "reading": String(decoding: reading, as: UTF8.self)])
        case .error(let code, let fatal, let seq):
            blog("stream.error", fatal ? .error : .warn, ["code": code, "fatal": fatal, "seq": seq ?? -1])
        }
    }

    nonisolated private static func sendFrame(_ t: URLSessionWebSocketTask, _ frame: StreamFrame) async throws {
        switch frame {
        case .text(let s): try await t.send(.string(s))
        case .audio(let d): try await t.send(.data(d))
        }
    }

    nonisolated private static func receiveFrame(_ t: URLSessionWebSocketTask) async throws -> StreamFrame {
        switch try await t.receive() {
        case .string(let s): return .text(s)
        case .data(let d): return .audio(d)
        @unknown default: return .text("")
        }
    }
}
