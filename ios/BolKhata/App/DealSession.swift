import Foundation

// v9b (docs/CONTRACTS-v9.md): Gemini reads every sentence (POST /api/read); the deal rules live in the shared engine
// (src/session.js, bundled in engine.js). This file is the pure glue: the snapshot the app renders, the bridge calls,
// when an interim sentence may be sent, and the voice notes kept while offline. No text is read here.

// MARK: - The snapshot (src/session.js view())

struct DealSnapshot: Decodable, Equatable, Sendable {
    struct Who: Decodable, Equatable, Sendable {
        var id: String?
        var name: String?
        var no: Int?
        var newName: String?
        var guess: String?
        var sure: Double?
        var locked: Bool?
    }
    struct Kind: Decodable, Equatable, Sendable {
        var value: String?
        var sure: Double?
        var locked: Bool?
        var src: String?
    }
    struct Amount: Decodable, Equatable, Sendable {
        var value: Double?
        var sure: Double?
        var locked: Bool?
    }
    struct Item: Decodable, Equatable, Sendable {
        var name: String
        var qty: Double?
        var unit: String?
    }
    struct Line: Decodable, Equatable, Sendable {
        var itemId: String
        var qty: Double
        var price: Double?
    }
    struct Slots: Decodable, Equatable, Sendable {
        var who: Who?
        var kind: Kind?
        var amount: Amount?
        var items: [Item]?
        var lines: [Line]?
        var table: Int?
        var done: Bool?
        var status: String?
    }
    struct Prompt: Decodable, Equatable, Sendable {
        var slot: String
        var say: [String: String]?
        var lang: String?
        var text: String?
    }
    struct Answer: Decodable, Equatable, Sendable {
        var intent: String?
        var whoId: String?
        var period: String?
        var question: String?
        var lang: String?
    }
    struct Command: Decodable, Equatable, Sendable {
        var intent: String
        var key: String?
    }
    /// v9i: the words meant for the app were not clear; the app asks once to repeat (src/session.js `repeat`).
    struct Repeat: Decodable, Equatable, Sendable {
        var text: String?
    }
    /// v9k: the board's choices for the open deal (src/session.js `options`): up to 4 faces, the kinds, up to 3 amounts.
    /// A tap on one sets that slot (sessionTap).
    struct Options: Decodable, Equatable, Sendable {
        struct Face: Decodable, Equatable, Sendable, Identifiable {
            var id: String
            var name: String?
            var no: Int?
        }
        var who: [Face]?
        var kind: [String]?
        var amount: [Double]?

        var faces: [Face] { Array((who ?? []).prefix(4)) }
        var kinds: [String] { kind ?? [] }
        var amounts: [Double] { Array((amount ?? []).filter { $0 > 0 }.prefix(3)) }
        /// Nothing to offer: the row stays hidden.
        var isEmpty: Bool { faces.isEmpty && kinds.isEmpty && amounts.isEmpty }
    }
    struct NewCustomer: Decodable, Equatable, Sendable {
        var name: String?
        var phone: String?
    }
    /// What is saved: one ledger entry (or an order), with the session's idempotency key.
    struct Entry: Decodable, Equatable, Sendable {
        var key: String
        var type: String
        var amount: Double?
        var items: [Item]?
        var raw: String?
        var customerId: String?
        var newCustomer: NewCustomer?
        var lang: String?
        var lines: [Line]?
        var total: Double?
        var table: Int?
    }
    struct Waiting: Decodable, Equatable, Sendable, Identifiable {
        struct Who: Decodable, Equatable, Sendable { var id: String?; var name: String?; var newName: String? }
        var id: Int
        var who: Who?
        var kind: String?
        var amount: Double?
        var ready: Bool?
    }

    var state: String
    var slots: Slots?
    var missing: [String]?
    var prompt: Prompt?
    var ready: Bool?
    var firm: Bool?
    var entry: Entry?
    var saved: Entry?
    var question: String?
    var answer: Answer?
    var command: Command?
    var endHint: String?
    var guardKind: String?
    var waiting: [Waiting]?
    var lang: String?
    var events: [String]?
    /// `repeat` is a Swift keyword, so the field is decoded under this name.
    var askAgain: Repeat?
    /// v9k: the board's choices; nil without an open deal.
    var options: Options?

    enum CodingKeys: String, CodingKey {
        case state, slots, missing, prompt, ready, firm, entry, saved, question, answer, command, endHint, waiting, lang, events
        case options
        case guardKind = "guard"
        case askAgain = "repeat"
    }

    var isReady: Bool { ready == true }
    var allEvents: [String] { events ?? [] }
    var waitingDeals: [Waiting] { waiting ?? [] }
    /// Something to draw in the top half: a slot filled, or a question asked.
    var hasDeal: Bool {
        let s = slots
        return s?.who?.id != nil || s?.who?.newName != nil || s?.who?.guess != nil || s?.kind?.value != nil
            || s?.amount?.value != nil || !(s?.items ?? []).isEmpty || !(s?.lines ?? []).isEmpty || prompt != nil
    }
    /// The next missing slot, the one that pulses.
    var asking: String? { prompt?.slot ?? missing?.first }
    /// A guard that stops a save by itself: shown plainly, never auto-saved.
    var guarded: Bool { guardKind != nil }
    /// The line to say when the snapshot asks to repeat (the 'repeat' event with its text); nil otherwise.
    var repeatLine: String? {
        guard allEvents.contains("repeat"), let t = askAgain?.text?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty
        else { return nil }
        return t
    }
    /// v9k: the board's choices when there is something to offer; nil hides the row.
    var board: Options? {
        guard let o = options, !o.isEmpty else { return nil }
        return o
    }
    /// v9k: whether a choice on the board is the value the slot holds now (drawn filled; the others outlined).
    func isChosen(who id: String) -> Bool { slots?.who?.id == id }
    func isChosen(kind: String) -> Bool { slots?.kind?.value == kind }
    func isChosen(amount: Double) -> Bool {
        guard let v = slots?.amount?.value else { return false }
        return abs(v - amount) < 0.005
    }

    /// The line to speak for the prompt, in `lang` (else the prompt's own language, else English).
    func say(_ lang: String) -> String? {
        guard let p = prompt else { return nil }
        return p.say?[lang] ?? p.text ?? p.say?["en"]
    }

    static func decode(_ data: Data) throws -> DealSnapshot { try JSONDecoder().decode(DealSnapshot.self, from: data) }

    /// The snapshot as a log event: state, the three slots, what is missing, the guard, the prompt and the events.
    func trace(_ op: String) -> [String: any Sendable] {
        let w = slots?.who
        var d: [String: any Sendable] = ["op": op, "state": state]
        let who: String? = w?.name ?? w?.newName ?? w?.guess
        d["who"] = who
        d["whoId"] = w?.id
        d["whoSure"] = w?.sure
        d["kind"] = slots?.kind?.value
        d["amount"] = slots?.amount?.value
        d["missing"] = missing
        d["guard"] = guardKind
        d["prompt"] = prompt?.slot
        d["ready"] = ready
        d["events"] = events
        d["saved"] = saved?.key
        return d
    }
}

// MARK: - The bridge (src/session.js sessionOpen … sessionClose)

/// The engine's JSON call; Engine conforms, tests pass a fake.
@MainActor
protocol DealBridge: AnyObject {
    func raw(_ name: String, _ args: [Any], book: Bool) throws -> Data
}

extension Engine: DealBridge {}

/// One open deal session in the engine. Readings are numbered here, so an older answer from the server never wins.
@MainActor
final class DealSession {
    private let bridge: DealBridge
    let id: String
    /// The number of the last reading asked for.
    private(set) var seq = 0

    init(bridge: DealBridge, context: [String: Any]) throws {
        self.bridge = bridge
        let data = try bridge.raw("sessionOpen", [context], book: false)
        id = try JSONDecoder().decode(String.self, from: data)
    }

    /// A number for the next reading (interim or final), taken when it is asked for.
    func nextSeq() -> Int {
        seq += 1
        return seq
    }

    /// The reading the server returned (its JSON object), with the number it was asked under and whether it is final.
    /// `held`: the owner held the talk button for these words (v9e): the slots they set lock and outrank context.
    func apply(reading: Data, seq: Int, final: Bool, text: String, words: Int, at: Date, held: Bool = false) throws -> DealSnapshot {
        blog("deal.in", .info, ["seq": seq, "final": final, "held": held, "text": text, "words": words, "reading": String(decoding: reading, as: UTF8.self)])
        var r = (try JSONSerialization.jsonObject(with: reading)) as? [String: Any] ?? [:]
        r["seq"] = seq
        r["final"] = final
        var meta: [String: Any] = ["text": text, "words": words, "at": (at.timeIntervalSince1970 * 1000).rounded()]
        if held { meta["held"] = true }
        return try snap("sessionApply", [id, r, meta])
    }

    func tap(_ slot: String, _ value: Any) throws -> DealSnapshot {
        blog("deal.tap", .info, ["slot": slot, "value": String(describing: value)])
        return try snap("sessionTap", [id, slot, value])
    }
    func confirm() throws -> DealSnapshot { try snap("sessionConfirm", [id]) }
    func cancel() throws -> DealSnapshot { try snap("sessionCancel", [id]) }
    func reset() throws -> DealSnapshot { try snap("sessionReset", [id]) }
    func snapshot() throws -> DealSnapshot { try snap("sessionSnapshot", [id]) }
    func set(_ patch: [String: Any]) throws -> DealSnapshot { try snap("sessionSet", [id, patch]) }

    /// What Gemini is told with each sentence (dealContext()).
    func context() throws -> [String: Any] {
        let data = try bridge.raw("sessionContext", [id], book: false)
        return (try JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }

    func close() { _ = try? bridge.raw("sessionClose", [id], book: false) }

    private func snap(_ name: String, _ args: [Any]) throws -> DealSnapshot {
        do {
            let s = try DealSnapshot.decode(try bridge.raw(name, args, book: false))
            blog("deal.out", name == "sessionSnapshot" ? .debug : .info, s.trace(name))
            return s
        } catch {
            blog("error.deal", .error, ["op": name, "error": "\(error)"])
            throw error
        }
    }

    /// The /api/read context: the session's deal context plus the lists Gemini picks from (server caps 300 and 200).
    static func readContext(deal: [String: Any], customers: [[String: Any]], menu: [[String: Any]], business: String,
                            lang: String) -> [String: Any] {
        var ctx = deal
        ctx["customerList"] = Array(customers.prefix(300))
        ctx["menu"] = Array(menu.prefix(200))
        ctx["business"] = business
        ctx["lang"] = lang
        return ctx
    }
}

// MARK: - Interim pacing

/// Interim sentences go to the server at most every 700 ms; only the newest is sent, and a newer one cancels it.
struct ReadThrottle: Equatable, Sendable {
    static let interval: TimeInterval = 0.7
    private(set) var lastSent: Date?

    /// How long to wait before the interim text may be sent (0: now).
    func delay(now: Date) -> TimeInterval {
        guard let lastSent else { return 0 }
        return max(0, Self.interval - now.timeIntervalSince(lastSent))
    }

    mutating func sent(at: Date) { lastSent = at }
    mutating func reset() { lastSent = nil }
}

// MARK: - Offline voice notes

/// A sentence heard while the server could not read it: kept with its time and read when back online. No rule parsing.
struct VoiceNote: Equatable, Sendable, Identifiable {
    let id: UUID
    let text: String
    let at: Date
    let words: Int

    init(text: String, at: Date, words: Int, id: UUID = UUID()) {
        self.id = id; self.text = text; self.at = at; self.words = words
    }
}

struct VoiceNoteQueue: Equatable, Sendable {
    /// The most kept; the oldest goes first.
    static let cap = 30
    /// After a failed retry, the next waits this long.
    static let retryAfter: TimeInterval = 15

    private(set) var notes: [VoiceNote] = []
    private(set) var nextTry: Date = .distantPast

    var isEmpty: Bool { notes.isEmpty }
    var count: Int { notes.count }

    mutating func add(_ text: String, at: Date, words: Int) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        notes.append(VoiceNote(text: t, at: at, words: words))
        if notes.count > Self.cap { notes.removeFirst(notes.count - Self.cap) }
    }

    /// Online, with notes, and not resting after a failure.
    func due(online: Bool, now: Date) -> Bool { online && !notes.isEmpty && now >= nextTry }

    /// The oldest note, to read now.
    var first: VoiceNote? { notes.first }

    /// The note was read: it goes.
    mutating func done(_ id: UUID) {
        notes.removeAll { $0.id == id }
        nextTry = .distantPast
    }

    /// Reading failed again: the notes stay, the next try waits.
    mutating func failed(now: Date) { nextTry = now.addingTimeInterval(Self.retryAfter) }
}

// MARK: - Sounds and saves from events

enum DealFeedback {
    enum Cue: Equatable, Sendable { case none, tick, saved }

    /// A tick and a light haptic when a slot locks; a stronger one on a save.
    static func cue(_ events: [String]) -> Cue {
        if events.contains("saved") { return .saved }
        if events.contains(where: { $0.hasPrefix("lock:") }) { return .tick }
        return .none
    }

    /// The entry to save from a snapshot: the saved one, once per key.
    static func toSave(_ snap: DealSnapshot, already: Set<String>) -> DealSnapshot.Entry? {
        guard snap.allEvents.contains("saved"), let e = snap.saved, !already.contains(e.key) else { return nil }
        return e
    }
}

// MARK: - Final readings in order (v9c)

/// Sentences are numbered when they end (an ordinal of the app's, for the stream and the fallback alike). Their final
/// readings arrive whenever the network returns them, but are applied in that order: a "haan" for sentence N+1 is applied
/// after the reading of sentence N. A reading that arrives early waits for the one before it at most `wait`; then it is
/// applied anyway, and one that comes later still is applied when it arrives. `nil` marks a sentence with nothing to
/// apply (noise, a phantom, an empty final), so the next one need not wait for it.
struct FinalOrder<Item: Sendable>: Sendable {
    static var wait: TimeInterval { 3 }

    /// The ordinal applied next.
    private(set) var next = 0
    private var held: [Int: (item: Item?, at: Date)] = [:]
    private var late: [Item] = []
    /// The next ordinal to hand out.
    private(set) var issued = 0

    init() {}

    /// A number for a sentence that just ended.
    mutating func take() -> Int {
        defer { issued += 1 }
        return issued
    }

    /// Sentence `n`'s result (nil: nothing to apply).
    mutating func put(_ n: Int, _ item: Item?, at: Date) {
        if n < next {
            // Its turn was skipped after the wait: applied as soon as it is here.
            if let item { late.append(item) }
            return
        }
        guard held[n] == nil else { return }
        held[n] = (item, at)
    }

    /// What can be applied now, in order.
    mutating func release(now: Date) -> [Item] {
        var out = late
        late = []
        while true {
            if let h = held.removeValue(forKey: next) {
                if let item = h.item { out.append(item) }
                next += 1
                continue
            }
            // A gap: skip it once something after it has waited long enough.
            guard let first = held.keys.min(), let h = held[first], now.timeIntervalSince(h.at) >= Self.wait else { break }
            next = first
        }
        return out
    }

    /// When a held result will be applied despite a gap before it; nil when nothing waits.
    var deadline: Date? {
        held.values.map { $0.at.addingTimeInterval(Self.wait) }.min()
    }

    var waiting: Int { held.count }
}

/// One final step for the deal session, applied in sentence order.
enum DealStep: Sendable {
    /// A reading from the server (/api/read or the stream), of `text`; `held`: said while the talk button was held (v9e).
    case reading(Data, text: String, words: Int, at: Date, held: Bool = false)
    /// A bare "haan" / "nahi" to the card on screen, heard on the phone.
    case reply(save: Bool)
}
