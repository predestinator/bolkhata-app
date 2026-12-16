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

/// The BolKhata server: the AI voice (/api/tts), AI listening (/api/listen), early picks while speaking
/// (/api/understand), the language probe (/api/lang), answers to questions (/api/ask), the reading of a sentence
/// (/api/parse) and what it offers (/api/config). Every request carries an
/// X-Request-ID that the server logs, so one sentence can be followed end to end. No text or audio is logged here.
@MainActor
@Observable
final class Server {
    /// GET /api/config.
    struct Config: Decodable, Equatable, Sendable {
        var server: Bool
        var wispr: Bool
        /// AI listening is configured (Sarvam or Gemini).
        var ai: Bool
        /// Gemini Decisions is configured: /api/understand and /api/lang answer.
        var gemini: Bool
        /// The AI voice can speak; nil from a server older than v6, which then means the same as `ai`.
        var tts: Bool?
        /// GET /api/stream works (Sarvam realtime and Gemini both configured); false from a server older than v9c.
        var stream: Bool = false
        /// The stream takes `hold` start / end and replies `held` with the reading of the whole held segment (v9e).
        var hold: Bool = false
        /// WhatsApp templates can be sent (POST /api/whatsapp/send, v9l); false from a server without WhatsApp.
        var whatsapp: Bool = false

        init(server: Bool, wispr: Bool, ai: Bool, gemini: Bool = false, tts: Bool? = nil, stream: Bool = false, hold: Bool = false,
             whatsapp: Bool = false) {
            self.server = server; self.wispr = wispr; self.ai = ai; self.gemini = gemini; self.tts = tts; self.stream = stream
            self.hold = hold; self.whatsapp = whatsapp
        }
        enum CodingKeys: String, CodingKey { case server, wispr, ai, gemini, tts, stream, hold, whatsapp }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            server = (try? c.decodeIfPresent(Bool.self, forKey: .server)) ?? true
            wispr = (try? c.decodeIfPresent(Bool.self, forKey: .wispr)) ?? false
            ai = (try? c.decodeIfPresent(Bool.self, forKey: .ai)) ?? false
            gemini = (try? c.decodeIfPresent(Bool.self, forKey: .gemini)) ?? false
            tts = try? c.decodeIfPresent(Bool.self, forKey: .tts)
            stream = (try? c.decodeIfPresent(Bool.self, forKey: .stream)) ?? false
            hold = (try? c.decodeIfPresent(Bool.self, forKey: .hold)) ?? false
            whatsapp = (try? c.decodeIfPresent(Bool.self, forKey: .whatsapp)) ?? false
        }
    }

    /// POST /api/lang: which of the eleven languages the start of a recording is in.
    struct LangHeard: Decodable, Equatable, Sendable {
        var lang: Lang
        var prob: Double
    }

    /// The body of POST /api/understand, within the server's limits.
    struct UnderstandRequest: Encodable, Equatable, Sendable {
        struct Choice: Encodable, Equatable, Sendable {
            var id: String
            var name: String
        }

        var text: String
        var lang: String
        var people: [Choice]
        var items: [Choice]
        var kinds: [String]

        static let maxChars = 500, maxPeople = 100, maxItems = 200, nameChars = 64

        init(text: String, lang: Lang, people: [Choice], items: [Choice], kinds: [String]) {
            func clip(_ s: String, _ n: Int) -> String {
                String(s.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(n))
            }
            func list(_ l: [Choice], _ max: Int) -> [Choice] {
                l.filter { !$0.id.isEmpty && $0.id.count <= 64 }.map { Choice(id: $0.id, name: clip($0.name, Self.nameChars)) }.filter { !$0.name.isEmpty }
                    .prefix(max).map { $0 }
            }
            self.text = clip(text, Self.maxChars)
            self.lang = lang.rawValue
            self.people = list(people, Self.maxPeople)
            self.items = list(items, Self.maxItems)
            self.kinds = kinds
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

    /// POST /api/ask: the answer, plain text in the asked language.
    struct Answer: Decodable, Equatable, Sendable {
        var answer: String
        var lang: String?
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
    nonisolated static let base: URL = {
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
    /// After a failure the early picks and the language probe rest for a while (understand.js, stt.js LANG_PROBE).
    @ObservationIgnored private var understandDownUntil = Date.distantPast
    @ObservationIgnored private var langDownUntil = Date.distantPast
    /// After a 429 to a partial, partials rest (the final request of a sentence is still sent).
    @ObservationIgnored private var partialDownUntil = Date.distantPast
    /// After a 503 (no AI key) or a 429, questions rest.
    @ObservationIgnored private var askDownUntil = Date.distantPast
    /// After a failure the reading of sentences (/api/parse) rests; the rules read them meanwhile.
    @ObservationIgnored private var parseDownUntil = Date.distantPast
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

    /// The server has AI listening: true or false once known, nil before the first answer.
    var aiAvailable: Bool? { config?.ai }

    /// The live stream (GET /api/stream) is offered (v9c).
    var streamReady: Bool { config?.stream == true }

    /// The stream re-hears a held segment itself (`hold` / `held`, v9e); otherwise the app joins the hold's finals.
    var holdReady: Bool { streamReady && config?.hold == true }

    /// The server can send WhatsApp templates: true or false once known, nil before the first answer (v9l).
    var whatsappReady: Bool? { config?.whatsapp }

    /// The server has the AI voice (`tts ?? ai` in the contract): true or false once known, nil before the first answer.
    var voiceAvailable: Bool? { config.map { $0.tts ?? $0.ai } }

    /// Early picks can be asked for now: the server has Gemini Decisions and is not resting after a failure.
    var understandReady: Bool { config?.gemini == true && Date.now >= understandDownUntil }

    /// The language probe can be sent now.
    var langProbeReady: Bool { config?.gemini == true && Date.now >= langDownUntil }

    /// Progressive AI listening (partials while the owner speaks) can be sent now.
    var partialReady: Bool { aiAvailable == true && Date.now >= partialDownUntil }

    /// A question can be sent now: the server has not said its AI is off, nor asked to slow down.
    var askReady: Bool { Date.now >= askDownUntil }

    /// A sentence can be sent for reading now (POST /api/parse, Gemini like the early picks): the server has Gemini and
    /// is not resting after a failure.
    var parseReady: Bool { config?.gemini == true && Date.now >= parseDownUntil }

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

    /// The server said 503 to AI listening: remember that it is off until the next config fetch.
    private func markNoAI() {
        config = Config(server: true, wispr: config?.wispr ?? false, ai: false, gemini: config?.gemini ?? false, tts: config?.tts,
                        whatsapp: config?.whatsapp ?? false)
        configAt = .now
    }

    /// The server said 503 to the AI voice.
    private func markNoVoice() {
        config = Config(server: true, wispr: config?.wispr ?? false, ai: config?.ai ?? false, gemini: config?.gemini ?? false, tts: false,
                        whatsapp: config?.whatsapp ?? false)
        configAt = .now
    }

    /// Seconds to rest after an HTTP failure: a 503 means no key (ten minutes), a 429 says how long, others back off.
    private static func rest(after http: HTTPURLResponse, otherwise seconds: TimeInterval) -> TimeInterval {
        switch http.statusCode {
        case 503: return 600
        case 429: return min(600, TimeInterval(http.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 60)
        default: return seconds
        }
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
        case 503: markNoVoice(); throw Failure.notConfigured
        default: throw Failure.http(http.statusCode)
        }
        let type = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        guard !data.isEmpty, type.hasPrefix("audio/") else { throw Failure.badResponse }
        return data
    }

    // MARK: - AI listening

    /// Sends one recorded sentence (WAV) and returns what was said. `lang` is "auto" or a code; `keyterms` are
    /// words to favour, such as customer names. `partial`: the sentence so far, while it is still being spoken (no
    /// English copy is asked for; a 429 rests partials for as long as the server says).
    func listen(wav: Data, lang: String = "auto", keyterms: [String], english: Bool = true, partial: Bool = false) async throws -> Heard {
        guard wav.count <= Self.maxUploadBytes else { throw Failure.tooLarge }
        let terms = Array(Self.uniqueTerms(keyterms).prefix(Self.maxKeyterms))
        let termsJSON = String(decoding: try JSONSerialization.data(withJSONObject: terms), as: UTF8.self)
        var form = MultipartForm()
        form.field("lang", lang)
        form.field("keyterms", termsJSON)
        if english && !partial { form.field("english", "1") }
        if partial { form.field("partial", "1") }
        form.file("audio", filename: "utterance.wav", type: "audio/wav", data: wav)

        var request = URLRequest(url: Self.base.appending(path: "api/listen"), timeoutInterval: partial ? 8 : 12)
        request.httpMethod = "POST"
        request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = form.finish()
        let (data, http) = try await send(request)
        switch http.statusCode {
        case 200: break
        case 503: markNoAI(); throw Failure.notConfigured
        case 429:
            if partial { partialDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 60)) }
            throw Failure.http(429)
        default: throw Failure.http(http.statusCode)
        }
        do { return try JSONDecoder().decode(Heard.self, from: data) } catch { throw Failure.badResponse }
    }

    // MARK: - Early picks and the language probe (Gemini Decisions)

    /// The AI's early pick of the kind, the customer and the dishes for the words heard so far. Advisory only: the
    /// rules still decide. Throws when not available, on any failure, and when the calling task is cancelled (a newer
    /// call supersedes it), in which case nothing rests.
    func understand(_ body: UnderstandRequest) async throws -> Understanding {
        guard understandReady else { throw Failure.notConfigured }
        var request = URLRequest(url: Self.base.appending(path: "api/understand"), timeoutInterval: 3)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONEncoder().encode(body)
        do {
            let (data, http) = try await send(request)
            guard http.statusCode == 200 else {
                if http.statusCode == 429 || http.statusCode >= 500 { understandDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 30)) }
                throw Failure.http(http.statusCode)
            }
            do { return try JSONDecoder().decode(Understanding.self, from: data) } catch { throw Failure.badResponse }
        } catch let error as URLError where error.code != .cancelled {
            understandDownUntil = Date.now.addingTimeInterval(30)
            throw error
        }
    }

    /// The language of the start of a recording (16 kHz WAV, at most 1 MB). `current`: the app's language now.
    func lang(wav: Data, current: Lang) async throws -> LangHeard {
        guard langProbeReady else { throw Failure.notConfigured }
        guard wav.count <= 1024 * 1024 else { throw Failure.tooLarge }
        var form = MultipartForm()
        form.field("current", current.rawValue)
        form.file("audio", filename: "speech.wav", type: "audio/wav", data: wav)
        var request = URLRequest(url: Self.base.appending(path: "api/lang"), timeoutInterval: 4)
        request.httpMethod = "POST"
        request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = form.finish()
        do {
            let (data, http) = try await send(request)
            guard http.statusCode == 200 else {
                if ![400, 413, 415].contains(http.statusCode) { langDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 60)) }
                throw Failure.http(http.statusCode)
            }
            struct Reply: Decodable { let lang: String; let prob: Double }
            guard let r = try? JSONDecoder().decode(Reply.self, from: data), let l = Lang(rawValue: r.lang), r.prob.isFinite else {
                throw Failure.badResponse
            }
            return LangHeard(lang: l, prob: r.prob)
        } catch let error as URLError where error.code != .cancelled {
            langDownUntil = Date.now.addingTimeInterval(60)
            throw error
        }
    }

    // MARK: - Answers

    /// The longest question sent.
    static let maxQuestionChars = 500

    /// Asks one question with the shop's numbers (`context`: the JSON object from the engine's askContext). Throws
    /// `notConfigured` on a 503 (no AI key on the server), and on any other failure; the caller says it plainly.
    func ask(question: String, lang: Lang, context: Data) async throws -> Answer {
        guard askReady else { throw Failure.notConfigured }
        let q = String(question.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(Self.maxQuestionChars))
        let ctx = (try? JSONSerialization.jsonObject(with: context)) as? [String: Any] ?? [:]
        var request = URLRequest(url: Self.base.appending(path: "api/ask"), timeoutInterval: 12)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let body: [String: Any] = ["question": q, "lang": lang.rawValue, "context": ctx]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, http) = try await send(request)
        switch http.statusCode {
        case 200: break
        case 503:
            askDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 600))
            throw Failure.notConfigured
        case 429:
            askDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 60))
            throw Failure.http(429)
        default:
            throw Failure.http(http.statusCode)
        }
        guard let reply = try? JSONDecoder().decode(Answer.self, from: data),
              !reply.answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { throw Failure.badResponse }
        return reply
    }

    // MARK: - Reading a sentence (v8)

    /// The sentence read by the server's AI into one structured reading (docs/CONTRACTS-v8.md), picking customers and
    /// dishes only from the lists sent. 6 s at most; throws on anything else (not configured, slow, offline, malformed),
    /// and the rules' reading stands.
    func parse(_ body: ParseRequest) async throws -> ParseReading {
        guard parseReady else { throw Failure.notConfigured }
        var request = URLRequest(url: Self.base.appending(path: "api/parse"), timeoutInterval: 6)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONEncoder().encode(body)
        do {
            let (data, http) = try await send(request)
            switch http.statusCode {
            case 200:
                break
            case 503:
                parseDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 600))
                throw Failure.notConfigured
            case 404:
                // A server from before v8.
                parseDownUntil = Date.now.addingTimeInterval(600)
                throw Failure.http(404)
            case 429, 500...:
                parseDownUntil = Date.now.addingTimeInterval(Self.rest(after: http, otherwise: 30))
                throw Failure.http(http.statusCode)
            default:
                throw Failure.http(http.statusCode)
            }
            do { return try JSONDecoder().decode(ParseReading.self, from: data) } catch { throw Failure.badResponse }
        } catch let error as URLError where error.code != .cancelled {
            parseDownUntil = Date.now.addingTimeInterval(error.code == .timedOut ? 15 : 30)
            throw error
        }
    }

    // MARK: - Reading a sentence in the context of the open deal (v9b)

    /// POST /api/read: Gemini's reading of one sentence (interim with `final` false), returned as the JSON object the
    /// engine's session applies. Throws `notConfigured` on a 503 (no AI on the server), the URLError when offline, and
    /// `http` on anything else; the caller keeps a final sentence as a voice note.
    func read(text: String, lang: Lang, final: Bool, context: [String: Any]) async throws -> Data {
        var request = URLRequest(url: Self.base.appending(path: "api/read"), timeoutInterval: final ? 8 : 4)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let body: [String: Any] = ["text": String(text.prefix(400)), "lang": lang.rawValue, "final": final, "context": context]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, http) = try await send(request)
        switch http.statusCode {
        case 200:
            guard (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else { throw Failure.badResponse }
            return data
        case 503: throw Failure.notConfigured
        default: throw Failure.http(http.statusCode)
        }
    }

    // MARK: - WhatsApp (v9l)

    /// Why a WhatsApp send did not go (server.js whatsappService). Nothing here carries the number or the words.
    enum WhatsAppError: LocalizedError, Equatable {
        /// 503: the server has no WhatsApp configured. The caller falls back to the wa.me link.
        case notConfigured
        /// 409: the customer sent STOP; nothing more is sent to them.
        case optedOut
        /// 429: per phone, per day, or Meta's own rate. Seconds to wait when the server said.
        case limit(scope: String?, retryAfter: Int?)
        /// 400: the server refused the body; `detail` names the field, never its value.
        case badInput(String?)
        /// 422: the same Idempotency-Key came with another body.
        case keyReused
        /// 502: Meta refused or failed; `code` is Meta's numeric error code.
        case upstream(code: Int?)
        /// 504: Meta did not answer in time (it may still have sent; a repeat with the same key does not send again).
        case timeout
        case http(Int)
        case badResponse

        var errorDescription: String? {
            switch self {
            case .notConfigured: "WhatsApp is not configured on the server"
            case .optedOut: "The customer opted out of WhatsApp messages"
            case .limit(let scope, let wait): "WhatsApp limit (\(scope ?? "unknown"), retry after \(wait.map(String.init) ?? "?") s)"
            case .badInput(let detail): "WhatsApp refused the message: \(detail ?? "bad input")"
            case .keyReused: "WhatsApp idempotency key reused with another message"
            case .upstream(let code): "WhatsApp upstream error \(code.map(String.init) ?? "")"
            case .timeout: "WhatsApp did not answer in time"
            case .http(let code): "WhatsApp send answered \(code)"
            case .badResponse: "WhatsApp send answered something unexpected"
            }
        }
    }

    /// The server gives Meta 10 s; the phone waits a little longer.
    static let whatsappTimeout: TimeInterval = 15

    /// POST /api/whatsapp/send: one template message to `message.to` (E.164 digits). `idempotencyKey` (1-255 visible
    /// ASCII) makes a repeat with the same key replay the first answer instead of sending twice; the transport's one
    /// retry after a dropped connection carries the same key. Returns Meta's message id (wamid). Throws `WhatsAppError`,
    /// or the URLError when there is no network. A 503 marks WhatsApp off until the next config fetch.
    func whatsappSend(_ message: WhatsAppMessage, idempotencyKey: String) async throws -> String {
        guard !message.to.isEmpty else { throw WhatsAppError.badInput("to") }
        var request = URLRequest(url: Self.base.appending(path: "api/whatsapp/send"), timeoutInterval: Self.whatsappTimeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(idempotencyKey, forHTTPHeaderField: "Idempotency-Key")
        let body: [String: Any] = ["to": message.to, "template": message.template.rawValue, "lang": message.lang, "params": message.params]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, http) = try await send(request)
        struct Reply: Decodable {
            var ok: Bool?
            var id: String?
            var error: String?
            var detail: String?
            var scope: String?
            var code: Int?
        }
        let reply = try? JSONDecoder().decode(Reply.self, from: data)
        switch http.statusCode {
        case 200:
            guard reply?.ok == true, let id = reply?.id, !id.isEmpty else { throw WhatsAppError.badResponse }
            return id
        case 400: throw WhatsAppError.badInput(reply?.detail)
        case 409: throw WhatsAppError.optedOut
        case 422: throw WhatsAppError.keyReused
        case 429: throw WhatsAppError.limit(scope: reply?.scope, retryAfter: Int(http.value(forHTTPHeaderField: "Retry-After") ?? ""))
        case 502: throw WhatsAppError.upstream(code: reply?.code)
        case 503:
            if let c = config {
                var off = c
                off.whatsapp = false
                config = off
            }
            throw WhatsAppError.notConfigured
        case 504: throw WhatsAppError.timeout
        default: throw WhatsAppError.http(http.statusCode)
        }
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
            blog("server.request", http.statusCode < 400 ? .info : .warn, ["path": path, "id": id, "status": http.statusCode, "bytes": data.count, "ms": ms])
            return (data, http)
        } catch let error as URLError where error.code == .cancelled {
            // Superseded by a newer request (early picks while speaking): not a failure.
            throw error
        } catch {
            log.error("\(path, privacy: .public) \(id, privacy: .public) failed: \(error.localizedDescription, privacy: .public)")
            blog("server.fail", .warn, ["path": path, "id": id, "ms": Int(Date.now.timeIntervalSince(started) * 1000), "error": "\(error)"])
            throw error
        }
    }

    /// POST /api/ui. The body is the utterance; the reply is the screen spec. `prior` is the previous spec, so a
    /// follow-up can edit it. Returns the raw JSON (the spec is inside `spec`).
    func composeScreen(text: String, lang: String, prior: Data?) async throws -> Data {
        let said = String(text.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(500))
        guard !said.isEmpty else { throw Failure.badResponse }
        var body: [String: Any] = ["text": said, "lang": lang]
        if let prior, let obj = try? JSONSerialization.jsonObject(with: prior) { body["prior"] = obj }
        var request = URLRequest(url: Self.base.appending(path: "api/ui"), timeoutInterval: 8)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, http) = try await send(request)
        switch http.statusCode {
        case 200: return data
        case 503: throw Failure.notConfigured
        default: throw Failure.http(http.statusCode)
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
