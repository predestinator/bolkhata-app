import Foundation
import Observation
import os

/// What the live session needs from the app (AppModel): the language, the book, and what to do on a language switch.
@MainActor
protocol LiveHost: AnyObject {
    var lang: Lang { get }
    /// The owner's default language (settings.defaultLang, else English).
    var fallbackLang: Lang { get }
    var isRestaurant: Bool { get }
    var isListeningNow: Bool { get }
    var isOnline: Bool { get }
    var menu: [MenuItem] { get }
    func knowsCustomer(_ id: String) -> Bool
    /// The people the AI may pick from, most relevant first.
    func understandPeople() -> [Server.UnderstandRequest.Choice]
    /// Switches the whole app to `lang`; when `midSentence`, the recognizer goes on in it. False when it did not switch.
    func confirmLanguage(_ lang: Lang, midSentence: Bool) -> Bool
    /// The owner pinned or unpinned a chip: read the words again with the hints.
    func hintsChanged()
    /// The customers' names as words (lower case): a name alone never switches the language (v9).
    var nameWords: Set<String> { get }
}

extension LiveHost {
    var nameWords: Set<String> { [] }
}

/// Which language is being listened for, shown quietly on the stage in its own name: being confirmed, or switched to.
struct LangNote: Hashable, Sendable {
    let lang: Lang
    let confirmed: Bool
}

/// Collects the evidence about the spoken language and decides, with the engine's langDecision, when to switch the app
/// (src/live.js). Script evidence is near-certain for languages with a script of their own; one AI reading counts when it
/// is sure enough (the app asks for 0.85 after a second of speech), and two AI readings that agree at 0.7 or more count
/// too, so the app follows the owner within the first seconds; words need two agreeing sentences. Not confirmed by the
/// end of the sentence while another language was in the air: the owner's default language.
struct LanguageConfirmer: Equatable, Sendable {
    /// Two AI readings (the language probe, partial AI listening) that agree at this or more confirm their language.
    static let agreeProb = 0.7
    enum Outcome: Equatable, Sendable {
        case none
        /// Not settled; this language (not the app's) is being listened for.
        case confirming(Lang)
        /// Switch the app to this language; `midSentence`: the recognizer goes on in it.
        case switchTo(Lang, midSentence: Bool)
    }

    /// The engine's langDecision (or a stand-in in tests).
    typealias Decide = @MainActor (_ evidence: [LangEvidence], _ current: Lang, _ fallback: Lang, _ final: Bool) -> LangDecision?

    private(set) var evidence: [LangEvidence] = []
    /// A language other than the app's was heard (script or AI) in this sentence.
    private(set) var foreign = false

    /// A new sentence: only the last few word readings carry over.
    mutating func begin() {
        evidence = Array(evidence.filter { $0.source == .words }.suffix(3))
        foreign = false
    }

    /// The owner picked a language by hand: what was heard before no longer counts.
    mutating func forget() {
        evidence = []
        foreign = false
    }

    /// One piece of evidence while the sentence is spoken.
    @MainActor
    mutating func add(_ e: LangEvidence, current: Lang, fallback: Lang, listening: Bool, decide: Decide) -> Outcome {
        if let last = evidence.last, last.source == e.source, last.lang == e.lang, e.source == .script, e.ms - last.ms < 800 { return .none }
        evidence.append(e)
        if evidence.count > 24 { evidence.removeFirst(evidence.count - 24) }
        if e.lang != current && e.source != .words { foreign = true }
        return settle(final: false, current: current, fallback: fallback, listening: listening, decide: decide)
    }

    /// The sentence is over: the script of the words, the AI listener's language and the words' own reading go in, and
    /// the language settles (finalLang in src/live.js).
    @MainActor
    mutating func finish(text: String, wordLang: Lang?, aiLang: Lang?, aiProb: Double?, ms: Double, current: Lang, fallback: Lang,
                         decide: Decide) -> Outcome {
        let script = Lang.distinctScript(of: text)
        if let script { evidence.append(LangEvidence(lang: script, prob: 1, ms: ms, source: .script)) }
        if let aiLang {
            evidence.append(LangEvidence(lang: aiLang, prob: aiProb ?? 0.8, ms: ms, source: .ai))
            if aiLang != current { foreign = true }
        }
        if let wordLang { evidence.append(LangEvidence(lang: wordLang, prob: 1, ms: ms, source: .words)) }
        if !foreign, let script, script != current { foreign = true }
        let out = settle(final: true, current: current, fallback: fallback, listening: false, decide: decide)
        evidence = Array(evidence.filter { $0.source == .words }.suffix(3))
        foreign = false
        return out
    }

    /// The last two AI readings agree, both sure enough, and no script reading after them says otherwise.
    private var agreeing: Lang? {
        let ai = evidence.indices.filter { evidence[$0].source == .ai }
        guard ai.count >= 2 else { return nil }
        let a = evidence[ai[ai.count - 2]], b = evidence[ai[ai.count - 1]]
        guard a.lang == b.lang, a.prob >= Self.agreeProb, b.prob >= Self.agreeProb else { return nil }
        let contradicted = evidence[(ai[ai.count - 1] + 1)...].contains { $0.source == .script && $0.lang != b.lang }
        return contradicted ? nil : b.lang
    }

    @MainActor
    private mutating func settle(final: Bool, current: Lang, fallback: Lang, listening: Bool, decide: Decide) -> Outcome {
        if let l = agreeing, l != current {
            evidence = []
            foreign = false
            return .switchTo(l, midSentence: !final && listening)
        }
        guard let d = decide(evidence, current, fallback, final) else { return .none }
        if d.switches && d.lang != current && (d.confirmed || (final && foreign)) {
            evidence = []
            foreign = false
            return .switchTo(d.lang, midSentence: !final && listening)
        }
        if !final, let cand = evidence.reversed().first(where: { $0.source != .words && $0.lang != current })?.lang { return .confirming(cand) }
        return .none
    }
}

/// The listening session (src/live.js): while the owner speaks, the suggestion rail (people, things to do, amounts,
/// dishes), the hints pinned by tapping a chip, the AI's early picks folded in, and the language being confirmed. v8: the
/// rail follows every interim result and settles without flicker (a chip stays at least 600 ms unless a better one of
/// its kind replaces it).
@MainActor
@Observable
final class LiveSession {
    /// Suggestions run at most this often (they take a few milliseconds; interim results can come faster).
    static let suggestEvery: Duration = .milliseconds(120)
    /// The AI is asked only after the words have rested this long; a newer call cancels the one before.
    static let understandAfter: Duration = .milliseconds(250)

    private(set) var hints = Hints()
    private(set) var top: [RailChip] = []
    private(set) var bottom: [RailChip] = []
    private(set) var note: LangNote?

    @ObservationIgnored weak var host: (any LiveHost)?
    private let engine: Engine
    private let server: Server
    @ObservationIgnored private var text = ""
    @ObservationIgnored private var rules: Suggestions?
    @ObservationIgnored private var ai: Understanding?
    @ObservationIgnored private var aiFor = ""
    @ObservationIgnored private var started: Date?
    @ObservationIgnored private(set) var confirmer = LanguageConfirmer()
    /// v9: whether a language the confirmer heard is enough to switch the whole app.
    @ObservationIgnored private(set) var gate = LanguageGate()
    @ObservationIgnored private var lastSuggest: ContinuousClock.Instant?
    @ObservationIgnored private var suggestTask: Task<Void, Never>?
    @ObservationIgnored private var aiTask: Task<Void, Never>?
    @ObservationIgnored private var noteTask: Task<Void, Never>?
    @ObservationIgnored private var topSettler = RailSettler()
    @ObservationIgnored private var bottomSettler = RailSettler()
    @ObservationIgnored private var settleTask: Task<Void, Never>?
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "live")

    init(engine: Engine, server: Server) {
        self.engine = engine
        self.server = server
    }

    /// Milliseconds since the sentence started.
    private var elapsedMs: Double { started.map { Date.now.timeIntervalSince($0) * 1000 } ?? 0 }

    // MARK: - The sentence

    /// A new sentence: no hints, no suggestions yet. The rail keeps its room, so nothing below it moves.
    func begin(now: Date = .now) {
        cancelWork()
        hints = Hints()
        text = ""
        rules = nil
        ai = nil
        aiFor = ""
        started = now
        switchedThisSentence = false
        confirmer.begin()
        rebuild()
    }

    /// Every interim result: suggestions (throttled), the AI's picks (debounced), script evidence for the language.
    func interim(_ words: String) {
        text = words
        scheduleSuggest()
        askAI(words)
        // Devanagari (Hindi or Marathi) and Latin (Hinglish) are told apart by words at the end of the sentence; a script
        // of its own (Bengali, Tamil...) is evidence at once.
        if let script = Lang.distinctScript(of: words) {
            add(LangEvidence(lang: script, prob: 1, ms: elapsedMs, source: .script))
        }
    }

    /// A chip was tapped: pin it, or unpin it. Listening goes on.
    func toggle(_ chip: RailChip) {
        hints.toggle(chip.value)
        rebuild()
        host?.hintsChanged()
    }

    /// After the sentence is read: the hints are spent and the rail empties.
    func end() {
        cancelWork()
        hints = Hints()
        rules = nil
        ai = nil
        text = ""
        rebuild()
    }

    private func cancelWork() {
        suggestTask?.cancel()
        suggestTask = nil
        aiTask?.cancel()
        aiTask = nil
        settleTask?.cancel()
        settleTask = nil
        topSettler.reset()
        bottomSettler.reset()
    }

    // MARK: - Suggestions

    private func scheduleSuggest() {
        let now = ContinuousClock.now
        if let last = lastSuggest, now - last < Self.suggestEvery {
            // A trailing call is already waiting; it reads the latest words when it runs.
            guard suggestTask == nil else { return }
            let wait = Self.suggestEvery - (now - last)
            suggestTask = Task { [weak self] in
                try? await Task.sleep(for: wait)
                guard !Task.isCancelled, let self else { return }
                self.suggestTask = nil
                self.runSuggest()
            }
            return
        }
        runSuggest()
    }

    private func runSuggest() {
        lastSuggest = .now
        guard let host else { return }
        rules = text.isEmpty ? nil : engine.suggest(text, lang: host.lang, restaurant: host.isRestaurant, hints: hints)
        rebuild()
    }

    /// The rules' suggestions with the AI's picks folded in, while the AI's answer still fits the words.
    var merged: Suggestions {
        guard let host else { return Suggestions() }
        let fits = ai != nil && text.hasPrefix(aiFor)
        return (rules ?? Suggestions()).merged(with: fits ? ai : nil, knows: { host.knowsCustomer($0) }, menuIds: Set(host.menu.map(\.id)),
                                               restaurant: host.isRestaurant)
    }

    private func rebuild() {
        guard let host, host.isListeningNow || !hints.isEmpty else {
            settleTask?.cancel()
            settleTask = nil
            topSettler.reset()
            bottomSettler.reset()
            if !top.isEmpty { top = [] }
            if !bottom.isEmpty { bottom = [] }
            return
        }
        let rows = Rail.rows(merged, hints: hints, restaurant: host.isRestaurant, knows: { host.knowsCustomer($0) })
        let now = Date.now
        let t = topSettler.settle(rows.top, now: now)
        let b = bottomSettler.settle(rows.bottom, now: now)
        if t.chips != top { top = t.chips }
        if b.chips != bottom { bottom = b.chips }
        // A chip is being held: look again when its time is up.
        settleTask?.cancel()
        settleTask = nil
        if let at = [t.recheck, b.recheck].compactMap({ $0 }).min() {
            settleTask = Task { [weak self] in
                let wait = at.timeIntervalSinceNow
                if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
                guard !Task.isCancelled, let self else { return }
                self.settleTask = nil
                self.rebuild()
            }
        }
    }

    /// The quantity the rail offers a dish with (a pinned dish keeps it).
    func offeredQty(_ id: String) -> Double { merged.items.first { $0.id == id }?.qty ?? 1 }

    // MARK: - The AI's early picks (POST /api/understand)

    private func askAI(_ words: String) {
        aiTask?.cancel()
        aiTask = nil
        guard let host, host.isOnline, server.understandReady, words.split(whereSeparator: \.isWhitespace).count >= 2 else { return }
        let restaurant = host.isRestaurant
        let body = Server.UnderstandRequest(
            text: words, lang: host.lang, people: host.understandPeople(),
            items: host.menu.prefix(200).map { .init(id: $0.id, name: $0.title(.en)) },
            kinds: restaurant ? ["order", "credit", "payment", "balance", "remind", "close"] : ["credit", "payment", "balance", "remind", "register", "close"])
        aiTask = Task { [weak self] in
            try? await Task.sleep(for: Self.understandAfter)
            guard !Task.isCancelled, let server = self?.server else { return }
            let reply: Understanding
            do { reply = try await server.understand(body) } catch { return }
            guard !Task.isCancelled, let self, self.host?.isListeningNow == true else { return }
            self.ai = reply
            self.aiFor = words
            self.rebuild()
        }
    }

    // MARK: - Language confirmation

    /// One AI reading counts at this or more, after this much speech (two agreeing readings need only 0.7).
    static let sureProb = 0.85
    static let sureAfterMs = 1000.0

    private func decide() -> LanguageConfirmer.Decide {
        { [engine] ev, current, fallback, final in
            engine.langDecision(ev, current: current, fallback: fallback, final: final, minProb: Self.sureProb, minMs: Self.sureAfterMs)
        }
    }

    /// The language of the sentence has been settled (switched to) since it began; the probe can stop.
    @ObservationIgnored private(set) var switchedThisSentence = false

    /// The language probe's answer (POST /api/lang on the first seconds of speech).
    func langHeard(_ lang: Lang, prob: Double, ms: Double) {
        add(LangEvidence(lang: lang, prob: prob, ms: ms, source: .ai))
    }

    private func add(_ e: LangEvidence) {
        guard let host else { return }
        let best = bestAI(with: e)
        let out = confirmer.add(e, current: host.lang, fallback: host.fallbackLang, listening: host.isListeningNow, decide: decide())
        apply(out, text: text, best: best, observed: false)
    }

    /// The surest AI reading of each language in this sentence so far.
    private func bestAI(with e: LangEvidence?) -> [Lang: Double] {
        var best: [Lang: Double] = [:]
        for x in confirmer.evidence + (e.map { [$0] } ?? []) where x.source == .ai { best[x.lang] = max(best[x.lang] ?? 0, x.prob) }
        return best
    }

    /// A finished sentence that cannot settle the language now: it still counts for the gate.
    func observe(text words: String) {
        gate.observe(words, names: host?.nameWords ?? [])
    }

    /// The sentence is over (spoken, not typed): settles the language. Returns the language switched to, or nil.
    @discardableResult
    func finish(text words: String, wordLang: Lang?, aiLang: Lang?, aiProb: Double?) -> Lang? {
        guard let host else { return nil }
        gate.observe(words, names: host.nameWords)
        var best = bestAI(with: nil)
        if let aiLang, let aiProb { best[aiLang] = max(best[aiLang] ?? 0, aiProb) }
        let ms = started == nil ? 2000 : elapsedMs
        let out = confirmer.finish(text: words, wordLang: wordLang, aiLang: aiLang, aiProb: aiProb, ms: ms, current: host.lang,
                                   fallback: host.fallbackLang, decide: decide())
        started = nil
        if case .switchTo(let l, _) = out, apply(out, text: words, best: best, observed: true) { return l }
        if note?.confirmed == false { show(nil) }
        return nil
    }

    @discardableResult
    private func apply(_ out: LanguageConfirmer.Outcome, text words: String, best: [Lang: Double], observed: Bool) -> Bool {
        switch out {
        case .none:
            return false
        case .confirming(let l):
            show(LangNote(lang: l, confirmed: false))
            return false
        case .switchTo(let l, let mid):
            guard let host else { return false }
            // v9: never on a short reply; Hindi and Marathi, and English, need more than one sentence's guess.
            guard gate.allows(l, from: host.lang, text: words, aiProb: best[l], names: host.nameWords, observed: observed) else {
                log.info("language switch to \(l.rawValue, privacy: .public) held: not enough evidence")
                return false
            }
            guard host.confirmLanguage(l, midSentence: mid) else { return false }
            switchedThisSentence = true
            log.info("language confirmed: \(l.rawValue, privacy: .public)\(mid ? " mid-sentence" : "", privacy: .public)")
            show(LangNote(lang: l, confirmed: true))
            rebuild()
            return true
        }
    }

    /// The owner chose a language by hand.
    func forget() {
        confirmer.forget()
        show(nil)
    }

    private func show(_ n: LangNote?) {
        noteTask?.cancel()
        note = n
        guard let n else { return }
        noteTask = Task { [weak self] in
            try? await Task.sleep(for: n.confirmed ? .milliseconds(1800) : .seconds(4))
            guard !Task.isCancelled else { return }
            self?.note = nil
        }
    }
}
