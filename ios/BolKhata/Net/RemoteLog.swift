import Foundation
import MetricKit
import SwiftUI
import UIKit
import os

// Structured logs from the phone to POST /api/log, so a run can be read on the server while it happens. `blog` is
// callable from any thread or actor and never blocks: it takes a lock, appends, and returns. The RemoteLog actor drains
// what was appended, mirrors each event to os.Logger, buffers it (at most 5000, oldest dropped) and sends batches of at
// most 200 events / 64 KB every 2 s, at once on an error, and when the app goes to the background. What is unsent when the
// app leaves is written to Caches and sent at the next launch. Nothing here throws to a caller or touches the main actor
// except the launch and scene hooks, which only start work.

/// One structured event: `blog("stream.final", .info, ["text": t, "seq": 3])`. Values: strings, numbers, bools, arrays,
/// dictionaries; anything else is sent as String(describing:). Strings are cut at 500 characters.
func blog(_ evt: String, _ level: RemoteLog.Level = .info, _ data: [String: any Sendable] = [:]) {
    RemoteLog.intake.add(evt, level, data, cap: LogWire.maxString)
}

// MARK: - Wire format (pure, tested)

/// A JSON value after sanitizing.
enum LogValue: Codable, Equatable, Sendable {
    case string(String)
    case int(Int)
    case double(Double)
    case bool(Bool)
    case array([LogValue])
    case object([String: LogValue])
    case null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let i = try? c.decode(Int.self) { self = .int(i) }
        else if let d = try? c.decode(Double.self) { self = .double(d) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([LogValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: LogValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .int(let i): try c.encode(i)
        case .double(let d): try c.encode(d)
        case .bool(let b): try c.encode(b)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        case .null: try c.encodeNil()
        }
    }
}

enum LogWire {
    static let maxString = 500
    static let maxEvents = 200
    static let maxBytes = 64 * 1024
    static let maxBuffered = 5000
    /// One event larger than this is replaced by a marker (a batch must always fit).
    static let maxEventBytes = 16 * 1024
    static let maxDepth = 6
    static let maxItems = 100

    struct Event: Codable, Equatable, Sendable {
        var t: Int64
        var seq: Int
        var level: RemoteLog.Level
        var evt: String
        var data: [String: LogValue]
    }

    /// An event waiting to go, with the session and build it was logged under (a batch never mixes sessions).
    struct Pending: Codable, Equatable, Sendable {
        var sessionId: String
        var build: String
        var event: Event
        var bytes: Int
    }

    struct Envelope: Encodable {
        var installId: String
        var sessionId: String
        var build: String
        var device: String
        var events: [Event]
    }

    static func encoder() -> JSONEncoder {
        let e = JSONEncoder()
        e.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
        return e
    }

    static func clip(_ s: String, _ cap: Int) -> String { s.count > cap ? String(s.prefix(cap)) : s }

    static func sanitize(_ data: [String: any Sendable], cap: Int = maxString) -> [String: LogValue] {
        var out: [String: LogValue] = [:]
        for (k, v) in data { out[clip(k, 64)] = value(v as Any, cap: cap, depth: 0) }
        return out
    }

    static func value(_ value: Any, cap: Int = maxString, depth: Int = 0) -> LogValue {
        if let v = value as? LogValue { return v }
        let mirror = Mirror(reflecting: value)
        if mirror.displayStyle == .optional {
            guard let inner = mirror.children.first?.value else { return .null }
            return self.value(inner, cap: cap, depth: depth)
        }
        if value is NSNull { return .null }
        if let s = value as? String { return .string(clip(s, cap)) }
        if type(of: value) == Bool.self, let b = value as? Bool { return .bool(b) }
        if let n = value as? NSNumber {
            if CFGetTypeID(n) == CFBooleanGetTypeID() { return .bool(n.boolValue) }
            if CFNumberIsFloatType(n as CFNumber) {
                let d = n.doubleValue
                return d.isFinite ? .double(d) : .string(String(describing: d))
            }
            return .int(n.intValue)
        }
        if depth < maxDepth {
            if let d = value as? [String: Any] {
                var out: [String: LogValue] = [:]
                for (k, v) in d.prefix(maxItems) { out[clip(k, 64)] = self.value(v, cap: cap, depth: depth + 1) }
                return .object(out)
            }
            if let a = value as? [Any] { return .array(a.prefix(maxItems).map { self.value($0, cap: cap, depth: depth + 1) }) }
        }
        return .string(clip(String(describing: value), cap))
    }

    /// The event's encoded size; an event too large to fit a batch keeps only a marker of its size.
    static func sized(_ event: Event) -> (Event, Int) {
        let enc = encoder()
        let n = (try? enc.encode(event).count) ?? maxEventBytes + 1
        guard n > maxEventBytes else { return (event, n) }
        var small = event
        small.data = ["truncated": .bool(true), "bytes": .int(n)]
        return (small, (try? enc.encode(small).count) ?? 200)
    }

    /// The bytes of the envelope with no events.
    static func envelopeBytes(installId: String, sessionId: String, build: String, device: String) -> Int {
        let env = Envelope(installId: installId, sessionId: sessionId, build: build, device: device, events: [])
        return (try? encoder().encode(env).count) ?? 512
    }

    /// How many of `items`, from the front, go in the next batch: one session and build, at most 200, at most 64 KB
    /// with the envelope (one event always goes, so nothing can wedge the queue).
    static func batchCount(_ items: ArraySlice<Pending>, envelope: Int, maxEvents: Int = maxEvents, maxBytes: Int = maxBytes) -> Int {
        guard let first = items.first else { return 0 }
        var n = 0
        var total = envelope
        for p in items {
            guard n < maxEvents, p.sessionId == first.sessionId, p.build == first.build else { break }
            let add = p.bytes + (n == 0 ? 0 : 1)
            if n > 0, total + add > maxBytes { break }
            total += add
            n += 1
        }
        return n
    }

    static func body(_ items: ArraySlice<Pending>, installId: String, device: String) -> Data? {
        guard let first = items.first else { return nil }
        let env = Envelope(installId: installId, sessionId: first.sessionId, build: first.build, device: device,
                           events: items.map(\.event))
        return try? encoder().encode(env)
    }

    /// The oldest go first past `limit`; returns how many were dropped.
    static func trim(_ items: inout [Pending], limit: Int = maxBuffered) -> Int {
        let over = items.count - limit
        guard over > 0 else { return 0 }
        items.removeFirst(over)
        return over
    }

    static func encodePending(_ items: [Pending]) -> Data? { try? JSONEncoder().encode(items) }
    static func decodePending(_ data: Data) -> [Pending] { (try? JSONDecoder().decode([Pending].self, from: data)) ?? [] }

    /// 2, 4, 8 … 60 s after failures in a row; a server's Retry-After wins (capped at 10 minutes).
    static func backoff(failures: Int, retryAfter: TimeInterval?) -> TimeInterval {
        if let r = retryAfter, r > 0 { return min(600, r) }
        return min(60, 2 * pow(2, Double(max(0, failures - 1))))
    }

    /// The os.Logger category: the event's prefix ("stream" for "stream.final").
    static func category(_ evt: String) -> String {
        String(evt.split(separator: ".", maxSplits: 1).first ?? "app")
    }

    static func compact(_ data: [String: LogValue]) -> String {
        guard !data.isEmpty, let d = try? encoder().encode(data) else { return "" }
        return String(decoding: d, as: UTF8.self)
    }
}

// MARK: - The actor

actor RemoteLog {
    enum Level: String, Codable, Sendable { case debug, info, warn, error }

    static let shared = RemoteLog()
    static let intake = Intake()

    static let flushEvery: Duration = .seconds(2)
    static let subsystem = "com.sahilbhalerao.bolkhata"

    nonisolated let installId: String
    nonisolated let sessionId = UUID().uuidString
    nonisolated let build: String
    nonisolated let device: String
    private let endpoint: URL
    private let session: URLSession
    private let fileURL: URL?
    private var buffer: [LogWire.Pending] = []
    private var loggers: [String: Logger] = [:]
    private var loop: Task<Void, Never>?
    private var flushing = false
    private var failures = 0
    private var notBefore = Date.distantPast

    private init() {
        let defaults = UserDefaults.standard
        if let id = defaults.string(forKey: "bk.log.installId") {
            installId = id
        } else {
            let id = UUID().uuidString
            defaults.set(id, forKey: "bk.log.installId")
            installId = id
        }
        let info = Bundle.main.infoDictionary ?? [:]
        build = "\(info["CFBundleShortVersionString"] as? String ?? "0") (\(info["CFBundleVersion"] as? String ?? "0"))"
        let os = ProcessInfo.processInfo.operatingSystemVersion
        device = "\(Self.modelIdentifier()) iOS \(os.majorVersion).\(os.minorVersion).\(os.patchVersion)"
        endpoint = Server.base.appending(path: "api/log")
        let c = URLSessionConfiguration.ephemeral
        c.waitsForConnectivity = false
        c.timeoutIntervalForRequest = 10
        c.timeoutIntervalForResource = 20
        session = URLSession(configuration: c)
        fileURL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appending(path: "remote-log-pending.json")
    }

    nonisolated static func modelIdentifier() -> String {
        if let sim = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return sim }
        var u = utsname()
        uname(&u)
        return withUnsafeBytes(of: &u.machine) { raw in String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self) }
    }

    // MARK: Intake

    /// The lock-protected queue `blog` appends to; the order of calls is the order of `seq`.
    final class Intake: Sendable {
        struct Raw: Sendable {
            let seq: Int
            let t: Int64
            let level: Level
            let evt: String
            let data: [String: any Sendable]
            let cap: Int
        }
        private struct State: Sendable {
            var seq = 0
            var raw: [Raw] = []
        }
        private let state = OSAllocatedUnfairLock(initialState: State())

        func add(_ evt: String, _ level: Level, _ data: [String: any Sendable], cap: Int) {
            let t = Int64((Date.now.timeIntervalSince1970 * 1000).rounded())
            let wake = state.withLock { s -> Bool in
                s.seq += 1
                s.raw.append(Raw(seq: s.seq, t: t, level: level, evt: evt, data: data, cap: cap))
                if s.raw.count > LogWire.maxBuffered { s.raw.removeFirst(s.raw.count - LogWire.maxBuffered) }
                return s.raw.count == 1
            }
            if wake || level == .error {
                Task.detached(priority: .utility) { await RemoteLog.shared.pump(flush: level == .error) }
            }
        }

        func drain() -> [Raw] { state.withLock { s in defer { s.raw = [] }; return s.raw } }
    }

    // MARK: Pumping

    func pump(flush: Bool = false) async {
        startIfNeeded()
        absorb()
        // Trimming while a batch is in flight would shift what it removes when it lands.
        if !flushing {
            let dropped = LogWire.trim(&buffer)
            if dropped > 0 { blog("log.dropped", .warn, ["count": dropped]) }
        }
        if flush { await self.flush() }
    }

    /// Takes everything `blog` appended: sanitized, sized, mirrored to os.Logger, buffered.
    private func absorb() {
        for r in Self.intake.drain() {
            let data = LogWire.sanitize(r.data, cap: r.cap)
            let (event, bytes) = LogWire.sized(LogWire.Event(t: r.t, seq: r.seq, level: r.level, evt: r.evt, data: data))
            mirror(event)
            buffer.append(LogWire.Pending(sessionId: sessionId, build: build, event: event, bytes: bytes))
        }
    }

    private func mirror(_ e: LogWire.Event) {
        let cat = LogWire.category(e.evt)
        let logger = loggers[cat] ?? Logger(subsystem: Self.subsystem, category: cat)
        loggers[cat] = logger
        let line = "\(e.evt) \(LogWire.compact(e.data))"
        switch e.level {
        case .debug: logger.debug("\(line, privacy: .public)")
        case .info: logger.info("\(line, privacy: .public)")
        case .warn: logger.notice("\(line, privacy: .public)")
        case .error: logger.error("\(line, privacy: .public)")
        }
    }

    private func startIfNeeded() {
        guard loop == nil else { return }
        // Events left unsent by the last run go first, under their own session.
        if let url = fileURL, let data = try? Data(contentsOf: url) {
            buffer.insert(contentsOf: LogWire.decodePending(data), at: 0)
            try? FileManager.default.removeItem(at: url)
        }
        loop = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: RemoteLog.flushEvery)
                await self?.pump(flush: true)
            }
        }
    }

    // MARK: Sending

    func flush() async {
        guard !flushing, Date.now >= notBefore else { return }
        flushing = true
        defer { flushing = false }
        while !buffer.isEmpty {
            let first = buffer.first!
            let env = LogWire.envelopeBytes(installId: installId, sessionId: first.sessionId, build: first.build, device: device)
            let n = LogWire.batchCount(buffer[...], envelope: env)
            guard let body = LogWire.body(buffer.prefix(n), installId: installId, device: device) else {
                buffer.removeFirst(n)
                continue
            }
            switch await post(body) {
            case .sent, .rejected:
                // Sent, or refused as malformed (400/413): either way these never go again.
                buffer.removeFirst(min(n, buffer.count))
                failures = 0
                notBefore = .distantPast
            case .later(let retryAfter):
                failures += 1
                notBefore = Date.now.addingTimeInterval(LogWire.backoff(failures: failures, retryAfter: retryAfter))
                return
            }
        }
    }

    private enum Outcome { case sent, rejected, later(TimeInterval?) }

    private func post(_ body: Data) async -> Outcome {
        var req = URLRequest(url: endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(UUID().uuidString, forHTTPHeaderField: "X-Request-ID")
        do {
            let (_, response) = try await session.upload(for: req, from: body)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            switch code {
            case 200..<300: return .sent
            case 400, 413, 422: return .rejected
            case 429, 503:
                let after = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Retry-After").flatMap(TimeInterval.init)
                return .later(after)
            default: return .later(nil)
            }
        } catch {
            return .later(nil)
        }
    }

    // MARK: Leaving and coming back

    /// Sends what it can, then keeps the rest on disk for the next launch.
    func flushAndPersist() async {
        await pump()
        notBefore = .distantPast
        await flush()
        persist()
    }

    func persist() {
        absorb()
        guard let url = fileURL else { return }
        if buffer.isEmpty {
            try? FileManager.default.removeItem(at: url)
        } else if let data = LogWire.encodePending(buffer) {
            try? data.write(to: url, options: .atomic)
        }
    }

    /// Back in the foreground: the events are in memory again, so the file would only send them twice.
    func discardFile() {
        guard let url = fileURL else { return }
        try? FileManager.default.removeItem(at: url)
    }

    // MARK: App hooks (main actor; they only start work)

    @MainActor static func launch(business: String, lang: String, demo: String?) {
        let info = Bundle.main.infoDictionary ?? [:]
        let os = ProcessInfo.processInfo.operatingSystemVersion
        blog("app.launch", .info, [
            "build": info["CFBundleVersion"] as? String ?? "0",
            "version": info["CFBundleShortVersionString"] as? String ?? "0",
            "ios": "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)",
            "model": modelIdentifier(),
            "lang": lang,
            "locale": Locale.current.identifier,
            "business": business,
            "demo": demo ?? "",
        ])
        MXMetricManager.shared.add(MetricsSink.shared)
        NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: nil) { _ in
            blog("app.terminate", .info)
            // Terminating: wait a moment (off this thread's work) for the file to be written.
            let done = DispatchSemaphore(value: 0)
            Task.detached { await RemoteLog.shared.persist(); done.signal() }
            _ = done.wait(timeout: .now() + 1)
        }
        AudioCapture.observeSessionForLog()
    }

    @MainActor static func scene(_ phase: ScenePhase) {
        blog("app.scene", .info, ["phase": String(describing: phase)])
        switch phase {
        case .background:
            let task = BackgroundTask()
            task.id = UIApplication.shared.beginBackgroundTask(withName: "bk.log") { MainActor.assumeIsolated { task.end() } }
            Task { @MainActor in
                await RemoteLog.shared.flushAndPersist()
                task.end()
            }
        case .active:
            Task.detached(priority: .utility) { await RemoteLog.shared.discardFile() }
        default:
            break
        }
    }

    @MainActor private final class BackgroundTask {
        var id: UIBackgroundTaskIdentifier = .invalid
        func end() {
            guard id != .invalid else { return }
            UIApplication.shared.endBackgroundTask(id)
            id = .invalid
        }
    }
}

// MARK: - MetricKit

/// Crash and hang diagnostics (delivered at the next launch) as error events, their JSON cut at 8 KB.
final class MetricsSink: NSObject, MXMetricManagerSubscriber, Sendable {
    static let shared = MetricsSink()
    static let maxJSON = 8 * 1024

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for p in payloads {
            for d in p.crashDiagnostics ?? [] { Self.log("metric.crash", d.jsonRepresentation()) }
            for d in p.hangDiagnostics ?? [] { Self.log("metric.hang", d.jsonRepresentation()) }
            for d in p.cpuExceptionDiagnostics ?? [] { Self.log("metric.cpu", d.jsonRepresentation()) }
            for d in p.diskWriteExceptionDiagnostics ?? [] { Self.log("metric.diskWrite", d.jsonRepresentation()) }
        }
    }

    func didReceive(_ payloads: [MXMetricPayload]) {}

    static func log(_ evt: String, _ json: Data) {
        let text = String(decoding: json.prefix(maxJSON), as: UTF8.self)
        RemoteLog.intake.add(evt, .error, ["json": text, "bytes": json.count], cap: maxJSON)
    }
}
