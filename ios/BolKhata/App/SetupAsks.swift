import Foundation

// v9n: no set-up screen to get through. A fresh install opens on the counter, listening. The shop's name, the owner's
// name and the UPI ID or phone are optional details the counter asks about, one at a time and each once: the question
// is spoken once (when replies are spoken), then stands as one small line under the top row, answerable by voice any
// time or put away. Answers come from the same always-on stream as everything else: right after the question, the
// next sentence that reads as an answer counts; held (the talk button), it counts whenever the line is up. A sentence
// with an amount, a kind or a question in it is a deal, never an answer. "Baad mein" puts the item away. SetupFlow's
// readers (Onboarding.clean / upi / phone, SetupWords) do the reading. The set-up screen stays in Settings.

struct SetupAsks: Equatable, Sendable {
    typealias Item = OnboardingView.Step

    /// The details, in the order they are asked.
    static let items: [Item] = SetupFlow.questions
    /// After its question, the item takes a sentence nobody held for this long.
    static let answerWindow: TimeInterval = 25
    /// More words than this is a sentence, not a name.
    static let maxNameWords = 5
    /// Readings of these intents are about the book, never a name.
    static let bookIntents: Set<String> = ["question", "balance", "dues", "period", "remind", "confirm", "cancel", "correct", "order", "undo"]

    /// Which details the shop has already.
    struct Have: Equatable, Sendable {
        var shop = false
        var owner = false
        var upi = false

        func has(_ item: Item) -> Bool {
            switch item {
            case .shop: shop
            case .owner: owner
            case .upi: upi
            case .lang, .done: true
            }
        }
    }

    /// What a finished sentence does to the item on show.
    enum Outcome: Equatable, Sendable {
        /// Not an answer: the sentence goes on to the deal session.
        case none
        /// Keep this value for the item.
        case store(Item, String)
        /// "Later": the item is put away.
        case later(Item)
    }

    /// Put away ("baad mein", or the x): not asked again on this phone, until Start fresh.
    private(set) var dismissed: Set<Item>
    /// Asked aloud: each question is spoken once.
    private(set) var spoken: Set<Item>
    /// The item asked in this stay in front of the owner, and when.
    private(set) var askedItem: Item?
    private(set) var askedAt: Date?
    /// The answer just taken, shown in the item's place for a moment.
    var readBack: String?

    init(dismissed: Set<Item> = [], spoken: Set<Item> = []) {
        self.dismissed = dismissed
        self.spoken = spoken
    }

    /// The item on show: the first detail the shop lacks and has not put away. nil when nothing is left to ask.
    func current(_ have: Have) -> Item? {
        Self.items.first { !dismissed.contains($0) && !have.has($0) }
    }

    func isAsked(_ item: Item) -> Bool { askedItem == item }

    /// Asked within the answer window: a sentence nobody held may be its answer.
    func isFresh(_ item: Item, at now: Date) -> Bool {
        guard askedItem == item, let at = askedAt else { return false }
        return now.timeIntervalSince(at) <= Self.answerWindow
    }

    /// The question for `item` is asked now (spoken, or only shown when replies are text only). Returns whether to say
    /// it aloud: once per item, ever.
    mutating func ask(_ item: Item, at now: Date, voice: Bool) -> Bool {
        askedItem = item
        askedAt = now
        guard voice, !spoken.contains(item) else { return false }
        spoken.insert(item)
        return true
    }

    /// "Later" for this item.
    mutating func later(_ item: Item) {
        dismissed.insert(item)
        settled(item)
    }

    /// The set-up screen went through every question: nothing is asked here again.
    mutating func dismissAll() {
        dismissed = Set(Self.items)
        askedItem = nil
        askedAt = nil
    }

    /// A finished sentence, before the deal session sees it. `held`: said while the talk button was held. `dealish`:
    /// its reading has an amount, a kind, dishes or a question (SetupAsks.dealish).
    mutating func hear(_ text: String, held: Bool, dealish: Bool, have: Have, at now: Date) -> Outcome {
        guard let item = current(have) else { return .none }
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty else { return .none }
        guard held || isFresh(item, at: now) else { return .none }
        if SetupWords.read(said) == .skip {
            later(item)
            return .later(item)
        }
        switch item {
        case .upi:
            let value = Onboarding.clean(said, step: .upi)
            guard let found = Onboarding.upi(value) ?? Onboarding.phone(value) else { return .none }
            settled(item)
            return .store(.upi, found)
        case .shop, .owner:
            // A deal, or a bare "haan" / "nahi" / "theek hai" (to a customer, or to a card), is never a name.
            guard !dealish, CardWords.reply(said) == nil, SetupWords.read(said) == nil else { return .none }
            let value = Onboarding.clean(said, step: item)
            guard !value.isEmpty, SpokenText.words(value).count <= Self.maxNameWords else { return .none }
            settled(item)
            return .store(item, value)
        case .lang, .done:
            return .none
        }
    }

    private mutating func settled(_ item: Item) {
        guard askedItem == item else { return }
        askedItem = nil
        askedAt = nil
    }

    /// Whether a reading (the server's JSON) is about the book: an amount, a kind, dishes or items, or a question.
    static func dealish(_ reading: Data) -> Bool {
        guard let r = (try? JSONSerialization.jsonObject(with: reading)) as? [String: Any] else { return false }
        if let intent = r["intent"] as? String, bookIntents.contains(intent) { return true }
        if let amount = r["amount"] as? Double, amount > 0 { return true }
        if let kind = r["kind"] as? String, !kind.isEmpty { return true }
        for key in ["lines", "items"] {
            if let list = r[key] as? [Any], !list.isEmpty { return true }
        }
        return false
    }

    // MARK: - Words

    static func question(_ item: Item, _ lang: Lang) -> String {
        switch item {
        case .shop: L10n.t(.obShop, lang)
        case .owner: L10n.t(.obOwner, lang)
        case .upi: L10n.t(.obUpiAsk, lang)
        case .lang: L10n.t(.obLang, lang)
        case .done: L10n.t(.obDone, lang)
        }
    }

    /// "Shop: Ganesh Kirana", "UPI: ramesh@okaxis".
    static func readBack(_ item: Item, _ value: String, _ lang: Lang) -> String {
        switch item {
        case .shop: String(format: L10n.t(.obHeardShop, lang), value)
        case .owner: String(format: L10n.t(.obHeardOwner, lang), value)
        case .upi: String(format: L10n.t(Onboarding.upi(value) != nil ? .obHeardUpi : .obHeardPhone, lang), value)
        case .lang, .done: value
        }
    }

    static func symbol(_ item: Item) -> String {
        switch item {
        case .shop: "storefront"
        case .owner: "person"
        case .upi: "indianrupeesign"
        case .lang: "character.bubble"
        case .done: "checkmark"
        }
    }

    // MARK: - Kept on the phone

    private struct Stored: Codable {
        var dismissed: [Int]
        var spoken: [Int]
    }

    var stored: Data? {
        try? JSONEncoder().encode(Stored(dismissed: dismissed.map(\.rawValue).sorted(), spoken: spoken.map(\.rawValue).sorted()))
    }

    init?(stored data: Data?) {
        guard let data, let s = try? JSONDecoder().decode(Stored.self, from: data) else { return nil }
        self.init(dismissed: Set(s.dismissed.compactMap { Item(rawValue: $0) }), spoken: Set(s.spoken.compactMap { Item(rawValue: $0) }))
    }
}

extension AppModel {
    nonisolated static let setupAsksKey = "bk.setupAsks.v1"

    var setupHave: SetupAsks.Have {
        SetupAsks.Have(shop: !profile.shop.isEmpty, owner: !profile.owner.isEmpty, upi: !profile.vpa.isEmpty || !profile.phone.isEmpty)
    }

    /// The detail the counter is asking about, or nil.
    var setupItem: OnboardingView.Step? { setupScreen ? nil : setupAsks.current(setupHave) }

    /// No card waits and no deal is open: an answer cannot be meant for one.
    private var setupNoDeal: Bool {
        // No card open or waiting at all: while words come in the snapshot reads "hearing" even with a card asking who,
        // and "Meena" (the who) was once taken as the shop's name.
        confirmation == nil && pendingOrder == nil && deal?.state != "asking" && deal?.state != "ready"
    }

    /// A calm moment to ask: listening, nobody speaking (the owner or the app), nothing being read or answered.
    private var setupCalm: Bool {
        handsFree == .on && setupNoDeal && !hearing && !working && !asking && !holding && muteDepth == 0 && reply == nil
            && langSpectacle == nil
    }

    /// A detail's question is open now (just asked, or the talk button held): a one-word name or a phone number then gets
    /// past the phantom guard (PhantomFilter) to be read, and may be taken as the answer.
    var setupAwaitsAnswer: Bool {
        guard let item = setupItem, setupNoDeal else { return false }
        return holding || setupAsks.isFresh(item, at: .now)
    }

    /// The top half shows its idle face (TopFace.idle): where the item's line may stand without covering anything.
    var setupFaceIdle: Bool {
        TopFace.choose(TopFace.Inputs(
            askAgain: askAgain?.id,
            asking: asking,
            reply: reply?.id,
            dealState: deal?.state,
            ready: deal?.isReady == true,
            hasDeal: deal?.hasDeal == true,
            busy: capturing || working,
            restaurant: isRestaurant,
            savedJustNow: ticket != nil || printedOrderId != nil)) == .idle
    }

    // MARK: - Opening

    /// Launch, and Start fresh: the counter opens at once, listening. A shop never set up starts asking its details
    /// from scratch; one set up on the set-up screen before v9n is not asked again.
    func openAtHome() {
        userPaused = LaunchListening.keepsPause(userPaused, through: .launch)
        guard !setupScreen else { return }
        if !profile.onboarded {
            setupAsks = SetupAsks()
            profile.onboarded = true
            ledger.save()
        } else if let saved = SetupAsks(stored: UserDefaults.standard.data(forKey: Self.setupAsksKey)) {
            setupAsks = saved
        } else {
            setupAsks = SetupAsks(dismissed: Set(SetupAsks.items))
        }
        storeSetupAsks()
    }

    /// Settings' "Set up the shop again": the set-up screen, on purpose.
    func openSetupScreen() {
        setupAskTask?.cancel()
        setupScreen = true
        profile.onboarded = false
        path = []
    }

    /// The set-up screen finished: what it asked is not asked again on the counter.
    func setupAnsweredOnScreen() {
        setupAsks.dismissAll()
        storeSetupAsks()
    }

    // MARK: - Asking

    /// Listening began, or an item was settled: the item on show is asked at the next calm moment (within half a
    /// minute), its question spoken once.
    func scheduleSetupAsk(after delay: Duration = .seconds(1)) {
        setupAskTask?.cancel()
        guard let first = setupItem, !setupAsks.isAsked(first) else { return }
        setupAskTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            var tries = 0
            while !Task.isCancelled, let model = self, !model.setupCalm, tries < 60 {
                tries += 1
                try? await Task.sleep(for: .milliseconds(500))
            }
            guard !Task.isCancelled, let self, self.setupCalm, let item = self.setupItem, !self.setupAsks.isAsked(item) else { return }
            let l = self.lang
            let aloud = self.setupAsks.ask(item, at: .now, voice: self.profile.speak && !self.quiet)
            self.storeSetupAsks()
            if aloud { await self.speakOut(SetupAsks.question(item, l), l) }
        }
    }

    /// The x on the item's line.
    func setupLater(_ item: OnboardingView.Step) {
        play(.tick)
        setupAsks.later(item)
        storeSetupAsks()
        scheduleSetupAsk()
    }

    // MARK: - Answers

    /// A card is open or waiting in the deal session itself (its context, not the snapshot on screen: while words come
    /// in, the snapshot reads "hearing" even with a card asking who, and "Meena", the who, was once taken as the shop).
    private var dealCommitted: Bool {
        guard let ctx = try? openDeal()?.context() else { return false }
        let open = ctx["open"].map { !($0 is NSNull) } ?? false
        let waiting = (ctx["waiting"] as? [Any])?.isEmpty == false
        return open || waiting
    }

    /// A finished sentence, before the deal session sees it (AppModel+Deal applyFinal): the answer to the detail being
    /// asked about, when it reads as one. Returns true when it was taken; the deal session then never sees it.
    func takeSetupAnswer(_ text: String, reading: Data, held: Bool) -> Bool {
        guard setupItem != nil, setupNoDeal, !dealCommitted else { return false }
        switch setupAsks.hear(text, held: held, dealish: SetupAsks.dealish(reading), have: setupHave, at: .now) {
        case .none:
            return false
        case .store(let item, let value):
            settleLanguage(fromAnswer: text)
            switch item {
            case .shop: profile.shop = value
            case .owner: profile.owner = value
            case .upi:
                if Onboarding.upi(value) != nil { profile.vpa = value } else { profile.phone = value }
            case .lang, .done: break
            }
            ledger.save()
            readBackSetup(SetupAsks.readBack(item, value, lang))
        case .later:
            readBackSetup(L10n.t(.obLater, lang))
        }
        storeSetupAsks()
        // The words drew a guess in the top half while they came in; they were an answer, not a deal.
        if deal?.state == "hearing" { deal = nil }
        return true
    }

    /// The first answer in a language of its own decides the app's language while the owner has not chosen one, as the
    /// set-up screen did (LangPick: a script of its own, or Devanagari with Marathi words). The switch shows.
    private func settleLanguage(fromAnswer text: String) {
        guard profile.defaultLang.isEmpty else { return }
        let a = engine.detectLang(text, fallback: .hi), b = engine.detectLang(text, fallback: .en)
        guard case .sure(let l) = LangPick.from(text: text, aiLang: nil, aiProb: nil, wordLang: a == b ? a : nil) else { return }
        profile.fallbackLanguage = l
        switchLanguage(to: l)
    }

    /// The answer read back in one line, in the item's place and aloud (when replies are spoken); then the next item.
    private func readBackSetup(_ line: String) {
        play(.tick)
        setupAsks.readBack = line
        setupAskTask?.cancel()
        let l = lang
        let aloud = profile.speak && !quiet
        setupAskTask = Task { [weak self] in
            if aloud { await self?.speakOut(line, l) }
            try? await Task.sleep(for: .seconds(1.5))
            guard let self else { return }
            // Cleared also when cancelled, so the line never sticks.
            if self.setupAsks.readBack == line { self.setupAsks.readBack = nil }
            guard !Task.isCancelled else { return }
            self.scheduleSetupAsk(after: .milliseconds(400))
        }
    }

    private func storeSetupAsks() {
        UserDefaults.standard.set(setupAsks.stored, forKey: Self.setupAsksKey)
    }
}
