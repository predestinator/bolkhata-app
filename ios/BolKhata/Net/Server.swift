import Foundation
import Network
import Observation
import os

/// Whether the phone has a usable network path right now (NWPathMonitor). Starts optimistic: the first update
/// arrives within milliseconds of launch.
@MainActor
@Observable
final class NetworkMonitor {
    private(set) var isOnline = true
    private let monitor = NWPathMonitor()
    /// Called on the main actor each time the phone comes back online.
    @ObservationIgnored var onOnline: (@MainActor () -> Void)?

    init() {
        monitor.pathUpdateHandler = { @Sendable [weak self] path in
            let online = path.status == .satisfied
            Task { @MainActor [weak self] in self?.update(online) }
        }
        monitor.start(queue: DispatchQueue(label: "com.sahilbhalerao.bolkhata.network", qos: .utility))
    }

    private func update(_ online: Bool) {
        let cameBack = online && !isOnline
        isOnline = online
        if cameBack { onOnline?() }
    }
}

/// The BolKhata server: the AI voice (/api/tts), AI listening (/api/listen) and what it offers (/api/config).
/// Every request carries an X-Request-ID that the server logs, so one sentence can be followed end to end.
@MainActor
@Observable
final class Server {
    /// GET /api/config.
    struct Config: Decodable, Equatable, Sendable {
        var server: Bool
        var wispr: Bool
        var ai: Bool

        init(server: Bool, wispr: Bool, ai: Bool) { self.server = server; self.wispr = wispr; self.ai = ai }
        enum CodingKeys: String, CodingKey { case server, wispr, ai }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            server = (try? c.decodeIfPresent(Bool.self, forKey: .server)) ?? true
            wispr = (try? c.decodeIfPresent(Bool.self, forKey: .wispr)) ?? false
            ai = (try? c.decodeIfPresent(Bool.self, forKey: .ai)) ?? false
        }
    }

    /// POST /api/listen: what was said, in the language it was said in, and in English.
    struct Heard: Decodable, Equatable, Sendable {
        var text: String
        /// The app's code for the spoken language ("ta"), or nil when the server could not tell.
        var lang: String?
        /// The AI's own tag ("ta-IN", "od-IN").
        var aiLang: String?
        /// How sure the server is of `lang`, 0...1.
        var prob: Double?
        var english: String?

        init(text: String, lang: String?, aiLang: String?, prob: Double?, english: String?) {
            self.text = text; self.lang = lang; self.aiLang = aiLang; self.prob = prob; self.english = english
        }
        enum CodingKeys: String, CodingKey { case text, lang, aiLang, prob, english }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            text = try c.decode(String.self, forKey: .text)
            lang = try? c.decodeIfPresent(String.self, forKey: .lang)
            aiLang = try? c.decodeIfPresent(String.self, forKey: .aiLang)
            prob = try? c.decodeIfPresent(Double.self, forKey: .prob)
            english = try? c.decodeIfPresent(String.self, forKey: .english)
        }
    }

    enum Failure: LocalizedError {
        /// 503: the server has no AI voice or AI listening configured.
        case notConfigured
        case http(Int)
        case badResponse
        case tooLarge

        var errorDescription: String? {
            switch self {
            case .notConfigured: "The BolKhata server has no AI configured"
            case .http(let code): "The BolKhata server answered \(code)"
            case .badResponse: "The BolKhata server sent something unexpected"
            case .tooLarge: "The recording is too long to send"
            }
        }
    }

    /// The server's address: the one place it is set. An Info.plist value `BKServerURL` (https only) overrides it,
    /// for a staging build.
    static let base: URL = {
        let fallback = URL(string: "https://bolkhata-in.fly.dev")!
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "BKServerURL") as? String,
              let url = URL(string: raw), url.scheme == "https", url.host() != nil
        else { return fallback }
        return url
    }()

    /// Limits from the server contract.
    static let maxUploadBytes = 2 * 1024 * 1024
    static let maxKeyterms = 50
    /// Config is fetched again after this long.
    static let configTTL: TimeInterval = 10 * 60

    private(set) var config: Config?
    @ObservationIgnored private var configAt: Date?
    @ObservationIgnored private var refreshing: Task<Void, Never>?
    private let session: URLSession
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "server")

    init() {
        let configuration = URLSessionConfiguration.default
        configuration.waitsForConnectivity = false
        configuration.timeoutIntervalForRequest = 12
        configuration.timeoutIntervalForResource = 30
        configuration.httpAdditionalHeaders = ["User-Agent": "BolKhata-iOS/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0")"]
        session = URLSession(configuration: configuration)
    }

    /// The server has the AI voice and AI listening: true or false once known, nil before the first answer.
    var aiAvailable: Bool? { config?.ai }

    // MARK: - Config

    /// Fetches /api/config unless a fresh answer is already held (or a fetch is running). Never throws: on
    /// failure the last known config stays.
    func refreshConfig(force: Bool = false) async {
        if !force, let configAt, Date.now.timeIntervalSince(configAt) < Self.configTTL { return }
        if let refreshing { return await refreshing.value }
        let task = Task { [weak self] in
            guard let self else { return }
            await self.fetchConfig()
        }
        refreshing = task
        await task.value
        refreshing = nil
    }

    private func fetchConfig() async {
        var request = URLRequest(url: Self.base.appending(path: "api/config"), timeoutInterval: 6)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, http) = try await send(request)
            guard http.statusCode == 200 else { throw Failure.http(http.statusCode) }
            config = try JSONDecoder().decode(Config.self, from: data)
            configAt = .now
        } catch {
            log.info("config not fetched: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// The server said 503: remember that AI is off until the next config fetch.
    private func markNoAI() {
        config = Config(server: true, wispr: config?.wispr ?? false, ai: false)
        configAt = .now
    }

    // MARK: - AI voice

    /// The sentence spoken by the AI voice, as MP3 bytes.
    func tts(text: String, lang: Lang) async throws -> Data {
        var request = URLRequest(url: Self.base.appending(path: "api/tts"), timeoutInterval: 8)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("audio/mpeg", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["text": text, "lang": lang.rawValue])
        let (data, http) = try await send(request)
        switch http.statusCode {
        case 200: break
        case 503: markNoAI(); throw Failure.notConfigured
        default: throw Failure.http(http.statusCode)
        }
        let type = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        guard !data.isEmpty, type.hasPrefix("audio/") else { throw Failure.badResponse }
        return data
    }

    // MARK: - AI listening

    /// Sends one recorded sentence (WAV) and returns what was said. `lang` is "auto" or a code; `keyterms` are
    /// words to favour, such as customer names.
    func listen(wav: Data, lang: String = "auto", keyterms: [String], english: Bool = true) async throws -> Heard {
        guard wav.count <= Self.maxUploadBytes else { throw Failure.tooLarge }
        let terms = Array(Self.uniqueTerms(keyterms).prefix(Self.maxKeyterms))
        let termsJSON = String(decoding: try JSONSerialization.data(withJSONObject: terms), as: UTF8.self)
        var form = MultipartForm()
        form.field("lang", lang)
        form.field("keyterms", termsJSON)
        if english { form.field("english", "1") }
        form.file("audio", filename: "utterance.wav", type: "audio/wav", data: wav)

        var request = URLRequest(url: Self.base.appending(path: "api/listen"), timeoutInterval: 12)
        request.httpMethod = "POST"
        request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = form.finish()
        let (data, http) = try await send(request)
        switch http.statusCode {
        case 200: break
        case 503: markNoAI(); throw Failure.notConfigured
        default: throw Failure.http(http.statusCode)
        }
        do { return try JSONDecoder().decode(Heard.self, from: data) } catch { throw Failure.badResponse }
    }

    /// Non-empty, trimmed, first spelling kept.
    nonisolated static func uniqueTerms(_ terms: [String]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for term in terms {
            let t = term.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !t.isEmpty, seen.insert(t.lowercased()).inserted else { continue }
            out.append(t)
        }
        return out
    }

    // MARK: - Transport

    /// One request with a correlation id. A connection dropped before any answer (common on mobile networks when
    /// a pooled connection has gone stale) is tried once more; nothing else is retried, because a voice reply that
    /// arrives late is worse than the on-phone fallback.
    private func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        var request = request
        let id = UUID().uuidString
        request.setValue(id, forHTTPHeaderField: "X-Request-ID")
        let path = request.url?.path() ?? ""
        let started = Date.now
        do {
            return try await attempt(request, id: id, path: path, started: started)
        } catch let error as URLError where error.code == .networkConnectionLost {
            log.info("\(path, privacy: .public) \(id, privacy: .public) connection lost, retrying once")
            return try await attempt(request, id: id, path: path, started: started)
        }
    }

    private func attempt(_ request: URLRequest, id: String, path: String, started: Date) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw Failure.badResponse }
            let ms = Int(Date.now.timeIntervalSince(started) * 1000)
            log.info("\(path, privacy: .public) \(id, privacy: .public) \(http.statusCode) \(data.count)B \(ms)ms")
            return (data, http)
        } catch {
            log.error("\(path, privacy: .public) \(id, privacy: .public) failed: \(error.localizedDescription, privacy: .public)")
            throw error
        }
    }
}

/// multipart/form-data (RFC 7578) built in memory; the largest part is a ≤2 MB recording.
struct MultipartForm {
    let boundary = "BolKhata-\(UUID().uuidString)"
    private(set) var body = Data()

    var contentType: String { "multipart/form-data; boundary=\(boundary)" }

    mutating func field(_ name: String, _ value: String) {
        append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n")
        append(value)
        append("\r\n")
    }

    mutating func file(_ name: String, filename: String, type: String, data: Data) {
        append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"; filename=\"\(filename)\"\r\nContent-Type: \(type)\r\n\r\n")
        body.append(data)
        append("\r\n")
    }

    mutating func finish() -> Data {
        append("--\(boundary)--\r\n")
        return body
    }

    private mutating func append(_ s: String) { body.append(contentsOf: Array(s.utf8)) }
}
