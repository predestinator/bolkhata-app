import Foundation
import Observation
import SwiftData
import os

enum Route: Hashable {
    case customers(byDue: Bool)
    case customer(String)
    case calendar
    case settings
    /// Today's receipt, printed in the language the close was said in.
    case dayEnd(Lang)
    /// Restaurant: the menu card.
    case menu
    /// Restaurant: one order ticket.
    case order(String)
}

/// What one undo takes back: entries written, a customer added, an order put on khata (back to open), an order taken
/// by voice on the home screen (a new one goes, one that had dishes added goes back to how it was).
struct UndoRecord {
    var entryIds: [String]
    var customerId: String?
    var orderId: String? = nil
    var createdOrderId: String? = nil
    var previousOrder: Order? = nil
}

/// An order taking shape while it is spoken (restaurant): the dishes heard so far at menu prices, and their total.
struct LiveOrder: Equatable {
    var lines: [OrderLine]
    var total: Double
}

/// A deal waiting for "yes": who, which way, how much, what.
struct EntryDraft {
    var type: EntryKind = .credit
    var amount: Double?
    var customerId: String?
    /// A name that is not in the book yet, as heard (Latin or Devanagari).
    var newName: String?
    var items: [Item] = []
    var note = ""
    var cat = "other"
    var catManual = false
    var raw = ""
    /// The kind was said in so many words (or pinned), not guessed: with a known customer and an amount, the card
    /// saves by itself after its countdown.
    var firm = false
}

struct RegisterDraft {
    var name = ""
    var nameDev: String?
    var phone = ""
    var lang: Lang = .hi
    var entry: RegisterEntry?
    var photo: Data?
}

enum Confirmation {
    case entry(EntryDraft)
    case register(RegisterDraft)
}

/// The printed ticket shown after a save.
struct Ticket: Identifiable {
    let id = UUID()
    let serial: Int
    let kind: EntryKind
    let amount: Double
    let note: String
    let cat: String
    let at: Date
    let customerId: String
    let dueAfter: Double
    let shop: String
    let isNewCustomer: Bool
}

/// A reply shown in large text (and spoken, if speaking is on).
struct Reply: Identifiable, Equatable {
    let id = UUID()
    let text: String
    let lang: Lang
    /// A short line shown above the reply and not spoken, such as "Switched to தமிழ்".
    var note: String? = nil
    /// An answer to a question: it stays longer.
    var sticky = false
    /// v9i: a calm problem line (offline, server trouble) shows this SF Symbol before its few words.
    var icon: String? = nil
}

/// v9i: what the owner sees when something fails: no internet, or anything else ("Please try again").
enum CalmProblem: Equatable, Sendable {
    case offline, trouble

    var symbol: String {
        switch self {
        case .offline: "wifi.slash"
        case .trouble: "exclamationmark.triangle"
        }
    }

    var key: S {
        switch self {
        case .offline: .errOffline
        case .trouble: .errTrouble
        }
    }
}

/// v9i: "Say that again?" on screen: the big ear and the short line, for AskAgain.seconds.
struct AskAgain: Identifiable, Equatable, Sendable {
    static let seconds: Double = 3
    let id = UUID()
    let text: String
}

/// One answer heard during set-up: the words, and the language they were spoken in when AI listening was sure of it.
struct Spoken: Sendable {
    var text: String
    var lang: Lang?
    /// The language AI listening heard, however sure, and how sure (v8: the first answer picks the app's language).
    var heardLang: Lang? = nil
    var prob: Double? = nil
}

struct ReminderShare: Identifiable {
    let id = UUID()
    let customerId: String
    let text: String
    let phone: String
    let whatsapp: URL?
    /// The sheet's title when it is not a reminder (v9l: a receipt shares through the same sheet).
    var title: String? = nil
}

enum ListenState { case idle, listening, thinking }

/// The counter: one text pipeline for everything spoken, the same as handleText in src/app.js.
@MainActor
@Observable
final class AppModel {
    enum Via { case voice, typed, ai }
    enum Owner { case counter, onboarding }

    let engine: Engine
    let ledger: Ledger
    let speech = SpeechService()
    let server: Server
    let network: NetworkMonitor
    let speaker: Speaker
    let feel = Feel()
    let rewriter = DealRewriter()
    let profile: ShopProfile
    /// The suggestion rail, the hints and the language being confirmed while the owner speaks.
    let live: LiveSession

    var path: [Route] = []
    var listening: ListenState = .idle
    var liveText = ""
    var sense: Sense?
    /// Restaurant: the order being spoken, shown on the live ticket instead of a deal.
    var liveOrder: LiveOrder?
    var confirmation: Confirmation?
    var ticket: Ticket?
    var reply: Reply?
    var reminder: ReminderShare?
    // WhatsApp from the book and answers in pictures (v9l, AppModel+Send.swift, UI/AnswerBoard.swift).
    /// What each Remind / Receipt button shows now (sending, sent, not sent), by customer and kind.
    var sendStates: [SendKey: SendStatus] = [:]
    /// "Receipt?" after a save, for ReceiptOffer.seconds (or until its send has shown how it went).
    var receiptOffer: ReceiptOffer?
    /// The question the top half answers in pictures, for AnswerBoardData.seconds.
    var boardAnswer: BoardAnswer?
    @ObservationIgnored var receiptOfferTask: Task<Void, Never>?
    @ObservationIgnored var boardTask: Task<Void, Never>?
    @ObservationIgnored var sendClearTasks: [SendKey: Task<Void, Never>] = [:]
    /// Bumped when customers or entries change outside SwiftUI queries.
    var revision = 0
    /// Restaurant: the menu in its order, and every order (oldest first). Written through `setMenu` and `store`.
    var menu: [MenuItem] = []
    var orders: [Order] = []
    /// Cards for the last vague ask ("kuch meetha"), and the order they belong to.
    var vague: [VagueAsk] = []
    var vagueOrderId: String?
    /// The order hands-free sentences add to, until "bas"; and the order "bas" closed (the next order is a new ticket).
    @ObservationIgnored var capture: String?
    @ObservationIgnored var closedOrder: String?
    /// Bumped when the menu changes, so the engine's copy and the dish names follow.
    @ObservationIgnored var menuVersion = 0
    @ObservationIgnored private var bookEntries = -1
    @ObservationIgnored private var bookMenu = -1
    @ObservationIgnored var dishNames: (lang: Lang, version: Int, names: [String: String])?
    @ObservationIgnored var customerIds = Set<String>()
    @ObservationIgnored var customerChoices: [Server.UnderstandRequest.Choice] = []
    /// The language probe for this sentence: how many samples were sent, and whether to send more.
    @ObservationIgnored var probeStage = 0
    @ObservationIgnored var probeDone = false
    @ObservationIgnored private var probeBusy = false
    /// Bumped per sentence, so an answer that arrives late never counts for the next one.
    @ObservationIgnored private var probeSeq = 0
    @ObservationIgnored private var probeTask: Task<Void, Never>?
    /// Progressive AI listening: the request in flight, when the last one started, and the words it heard so far. Once
    /// there are AI words they drive the live reading, as they are better than the phone's own for Indian languages.
    @ObservationIgnored private var partialTask: Task<Void, Never>?
    @ObservationIgnored private var partialStarted: Date?
    @ObservationIgnored var aiWords: String?
    /// The language probe goes at these seconds of speech while the language is not settled.
    nonisolated static let probeAt: [Double] = [1.2, 2.5, 4.0]
    /// Progressive AI listening sends the sentence so far this often.
    nonisolated static let partialEvery: TimeInterval = 1.0
    /// Nothing is spoken aloud: set by the screenshot launch arguments (LaunchOptions), so CI stays silent and offline
    /// voices are never fetched.
    @ObservationIgnored var quiet = false
    /// The set-up step to open on, from the screenshot launch arguments; nil opens on the first one.
    @ObservationIgnored var onboardingStart: OnboardingView.Step?
    /// A row of Settings to scroll to, from the screenshot launch arguments.
    @ObservationIgnored var scrollAnchor: String?

    // MARK: Hands-free on the home screen (v7, AppModel+HandsFree.swift)

    /// Whether the home screen is listening.
    var handsFree: HandsFree = .off
    /// A sentence is coming in now (the endpoint detector heard voice).
    var hearing = false
    /// A finished sentence is being read.
    var working = false
    /// Waiting for the server's answer to a question.
    var asking = false
    /// The action card's countdown, and the undo after a save.
    var autoSave = AutoSave()
    /// Restaurant: the order on the action card, not yet on a ticket.
    var pendingOrder: PendingOrder?
    /// Restaurant: the order just taken from the card, shown printed with its undo.
    var printedOrderId: String?
    @ObservationIgnored var homeVisible = false
    @ObservationIgnored var userPaused = false
    @ObservationIgnored var detector = EndpointDetector()
    @ObservationIgnored var pollTask: Task<Void, Never>?
    @ObservationIgnored var reconcileTask: Task<Void, Never>?
    @ObservationIgnored var reconcileAgain = false
    @ObservationIgnored var countdownTask: Task<Void, Never>?
    @ObservationIgnored var printTask: Task<Void, Never>?
    /// v9c: the recordings are cut one after another (fast, local); the sentences are read side by side.
    @ObservationIgnored var cutTask: Task<Void, Never>?
    /// Sentences ended and not yet read.
    @ObservationIgnored var sentencesInFlight = 0
    /// How many replies are being spoken now; the microphone's audio is dropped while it is above zero.
    @ObservationIgnored var muteDepth = 0

    // MARK: Calm and accurate (v8)

    /// Cards put aside when a new deal was spoken while one waited (shown small above the card on screen).
    var waiting = WaitingStack<ActiveCard>()
    /// The customer and the amount in the top half stay at least 600 ms unless the words name others.
    @ObservationIgnored var heldWho = Held<LiveWho>()
    @ObservationIgnored var heldAmount = Held<Double>()
    @ObservationIgnored var holdTask: Task<Void, Never>?
    /// The words the live reading was last made from (read again when a held option's time is up).
    @ObservationIgnored var liveWords = ""
    /// Hears the owner talking over the app's voice; then the app stops speaking.
    @ObservationIgnored var bargeIn = BargeInDetector()
    @ObservationIgnored var bargedIn = false
    /// The question last spoken about the card on screen: a question is spoken once, then only shown.
    @ObservationIgnored var lastAsked: String?

    // MARK: Heard right (v9)

    /// When the app's own voice sounded: listening is deaf to it and its echo.
    @ObservationIgnored var echo = EchoGuard()
    /// When the sentence being heard began (to drop one that overlapped the app's voice).
    @ObservationIgnored var sentenceStart: Date?
    /// A bare yes or no read from the phone's words while a card waits: taken without AI listening.
    @ObservationIgnored var quickReplyWords: String?
    /// Just after set-up, hands-free waits until then, so set-up's last words and their echo are not a sentence.
    @ObservationIgnored var handsFreeNotBefore: Date?
    /// The customers' names as words: a name alone never switches the language.
    @ObservationIgnored var nameWordSet = Set<String>()

    // MARK: One deal, read by Gemini (v9b)

    /// The engine's deal session (src/session.js), opened on first use.
    @ObservationIgnored var dealSession: DealSession?
    /// The last snapshot: the top half and the final card are drawn from it only.
    var deal: DealSnapshot?
    /// v9i: shown in the top half (replacing what was there) while set; cleared after AskAgain.seconds.
    var askAgain: AskAgain?
    @ObservationIgnored var askAgainTask: Task<Void, Never>?
    /// Sentences heard while the server could not read them, read when back online.
    var voiceNotes = VoiceNoteQueue()
    @ObservationIgnored var readThrottle = ReadThrottle()
    @ObservationIgnored var interimRead: Task<Void, Never>?
    @ObservationIgnored var notesTask: Task<Void, Never>?
    @ObservationIgnored var promptTask: Task<Void, Never>?
    /// The prompt last spoken, so each question is said once.
    @ObservationIgnored var promptSpoken: String?
    /// Idempotency keys already saved to the ledger.
    @ObservationIgnored var savedKeys = Set<String>()
    /// The book revision the session last had.
    @ObservationIgnored var dealRevision = -1

    // MARK: Live, in order (v9c)

    /// The microphone's loudness, 0...1, smoothed, about 20 updates a second while the home screen listens (0 otherwise).
    var micLevel: Double = 0
    @ObservationIgnored var micMeter = MicMeter()

    /// Final steps applied in sentence order (AppModel+Deal.swift), and the timer that skips a gap.
    @ObservationIgnored var finals = FinalOrder<DealStep>()
    @ObservationIgnored var finalsTimer: Task<Void, Never>?
    /// The effects of final snapshots (saves, speech), chained; readings never wait on them.
    @ObservationIgnored var effectsTask: Task<Void, Never>?
    /// The live connection (GET /api/stream) and what it is for (AppModel+Stream.swift).
    let stream: StreamClient
    @ObservationIgnored var streamFor: StreamUse?
    @ObservationIgnored var streamTurns = StreamTurns()
    /// Server seq -> sentence number, and the finals whose reading has not come yet.
    @ObservationIgnored var streamOrdinals: [Int: Int] = [:]
    @ObservationIgnored var streamPending: [Int: StreamPending] = [:]
    /// The context and end hint last sent, so each goes only when it changed.
    @ObservationIgnored var streamContextSent: String?
    @ObservationIgnored var streamEndHint: String?
    /// The stream set `hearing` (so a drop can clear it).
    @ObservationIgnored var streamHearing = false
    @ObservationIgnored var streamFrames: AsyncStream<Data>.Continuation?
    // Press and hold (v9e, AppModel+Talk.swift).
    /// The owner is holding the talk button.
    var holding = false
    @ObservationIgnored var holdWords = HoldWords()
    @ObservationIgnored var talkHoldTask: Task<Void, Never>?
    /// The last hold the stream could not mark: sentences that began in it apply as held.
    @ObservationIgnored var holdWindow: ClosedRange<Date>?
    /// When the card on screen became ready (nil: none is).
    @ObservationIgnored var cardReadyAt: Date?
    /// Lets go of a stream turn that brought nothing for 4 s (AppModel+Stream.swift).
    @ObservationIgnored var turnWatch: Task<Void, Never>?
    @ObservationIgnored var streamAudioTask: Task<Void, Never>?

    // Set-up in context and the language switch (v9n: App/SetupAsks.swift, UI/LangSpectacle.swift).
    /// The language speech just switched to, shown for a moment in its own letters.
    var langSpectacle: LangSpectacleMoment?
    /// The shop's details the home screen asks about, each once.
    var setupAsks = SetupAsks()
    /// Set-up was opened on purpose (Settings, or the screenshot argument): only then is it a screen of its own.
    @ObservationIgnored var setupScreen = false
    @ObservationIgnored var setupAskTask: Task<Void, Never>?

    @ObservationIgnored var owner: Owner = .counter
    @ObservationIgnored private var undoStack: [UndoRecord] = []
    @ObservationIgnored private var silenceTask: Task<Void, Never>?
    @ObservationIgnored private var watchTask: Task<Void, Never>?
    @ObservationIgnored var replyTask: Task<Void, Never>?
    @ObservationIgnored private var onceContinuation: CheckedContinuation<Spoken, Never>?
    /// Shown with the next reply (a language switch), then dropped.
    @ObservationIgnored private var pendingNote: String?
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "counter")

    init(container: ModelContainer, engine: Engine) {
        let ledger = Ledger(context: container.mainContext)
        let server = Server()
        let network = NetworkMonitor()
        self.engine = engine
        self.ledger = ledger
        self.server = server
        self.network = network
        self.speaker = Speaker(server: server, network: network)
        self.stream = StreamClient(base: Server.base)
        self.profile = ledger.profile()
        self.live = LiveSession(engine: engine, server: server)
        self.menu = ledger.menu()
        self.orders = ledger.orders()
        live.host = self
        ledger.onCustomersChanged = { [weak self] in self?.syncCustomers() }
        speaker.modeSource = { [weak self] in self?.profile.voice ?? .auto }
        speaker.onSound = { [weak self] on in self?.appVoice(on) }
        network.onOnline = { [weak self] in self?.refreshServer(force: true) }
        syncCustomers()
        feel.prepare()
        wireStream()
        refreshServer()
    }

    /// Asks the server what it offers (the AI voice, AI listening), at most every few minutes unless forced.
    func refreshServer(force: Bool = false) {
        Task { await server.refreshConfig(force: force) }
    }

    /// Online, and the server has not said its AI is off: record each sentence for AI listening too.
    var aiListening: Bool { network.isOnline && server.aiAvailable != false }

    var lang: Lang { profile.language }
    func t(_ key: S) -> String { L10n.t(key, lang) }

    /// The name on receipts and reminders: the shop, else the owner, else the app (shopLabel in src/app.js).
    var shopLabel: String {
        if !profile.shop.isEmpty { return profile.shop }
        if !profile.owner.isEmpty { return profile.owner }
        return "BolKhata"
    }

    private func syncCustomers() {
        let all = ledger.customers()
        engine.setCustomers(all.map(\.engine))
        customerIds = Set(all.map(\.id))
        customerChoices = all.prefix(100).map { .init(id: $0.id, name: $0.name) }
        nameWordSet = Set(all.flatMap { [$0.name, $0.nameDev].compactMap { $0 }.flatMap(SpokenText.words) })
        speech.setContextual(all.flatMap { [$0.name, $0.nameDev].compactMap { $0 } })
        revision += 1
    }

    /// Gives the engine the book's entries and the menu when they changed since it last had them, so the live calls
    /// (suggest, parseOrder, interpret with a menu) read the current book.
    func syncBook() {
        if bookEntries != revision {
            engine.useBook(entries: ledger.entries().compactMap { $0.engine() }, menu: menu)
            bookEntries = revision
            bookMenu = menuVersion
        } else if bookMenu != menuVersion {
            if let data = try? JSONSerialization.data(withJSONObject: menu.map(\.json)) { engine.useBook("menu", json: data) }
            bookMenu = menuVersion
        }
    }

    func play(_ cue: Feel.Cue) {
        feel.soundOn = profile.sound
        feel.hapticsOn = profile.haptics
        feel.play(cue)
    }

    // MARK: - Listening (the punch)

    /// The whole-screen button: first punch starts listening, second punch ends the sentence.
    func punch() {
        switch listening {
        case .idle: Task { await startListening() }
        case .listening: Task { await finishListening() }
        case .thinking: break
        }
    }

    private func startListening(owner: Owner = .counter) async {
        guard listening != .listening else { return }
        // One microphone: the home screen's hands-free listening gives way to this sentence.
        if handsFree == .on || speech.isContinuous { await stopHandsFree() }
        speaker.stop()
        play(.punch)
        self.owner = owner
        liveText = ""
        if owner == .counter && confirmation == nil { sense = nil; liveOrder = nil }
        stopEarlyWork()
        probeStage = 0
        probeDone = false
        aiWords = nil
        listening = .listening
        if owner == .counter {
            syncBook()
            live.begin()
        }
        guard await speech.requestPermissions() else {
            listening = .idle
            show(t(.micDenied), lang, speak: false)
            return
        }
        guard listening == .listening else { return }
        refreshServer()
        let names = owner == .counter ? customerNames() : []
        do {
            try await speech.start(lang: Lang.hearing(app: lang), contextual: names, record: aiListening) { [weak self] text in
                self?.heard(text)
            }
            // v9c: set-up hears through the server's live stream when it is offered; its final words are the answer.
            // Without it the recording goes to /api/listen (lang auto) at the pause, as before.
            if owner == .onboarding && isOnline && server.streamReady {
                closeStream()
                openStream(.onboarding)
            }
            armSilence(waitingForFirstWord: true)
            watchRecording()
        } catch {
            blog("error.listen", .error, ["error": "\(error)"])
            log.error("listen failed: \(error.localizedDescription, privacy: .public)")
            listening = .idle
            show(t(.speechUnavailable), lang, speak: false)
            resumeOnce(Spoken(text: "", lang: nil))
        }
    }

    /// Hands-free orders: listen again for the next dish.
    func startListeningForOrder() async { await startListening() }

    func customerNames() -> [String] {
        ledger.customers().flatMap { [$0.name, $0.nameDev].compactMap { $0 } }
    }

    private func heard(_ text: String) {
        guard listening == .listening else { return }
        liveText = text
        // Once progressive AI listening has words for this sentence, they drive the reading instead.
        if owner == .counter && confirmation == nil && aiWords == nil {
            live.interim(text)
            readLive(text)
        }
        armSilence(waitingForFirstWord: text.isEmpty)
    }

    /// The live reading of the words so far, with what the owner pinned: an order taking shape (restaurant), else the
    /// deal being spoken (liveSense in src/app.js).
    func readLive(_ text: String) {
        let hints = live.hints
        liveWords = text
        if isRestaurant, let order = liveOrderReading(text, hints: hints) {
            liveOrder = order
            sense = nil
            return
        }
        liveOrder = nil
        guard !text.isEmpty || !hints.isEmpty else {
            sense = nil
            resetHolds()
            return
        }
        let next = engine.sense(text, uiLang: lang, hints: hints, restaurant: isRestaurant)
        sense = holdOptions(next.kind == .order || sense?.kind == .order ? next : engine.settle(sense, next))
    }

    /// v8: the customer and the amount do not flicker. Another one replaces them at once; when the words stop naming
    /// them they stay until they have been shown 600 ms, then the reading is made again.
    private func holdOptions(_ reading: Sense) -> Sense {
        var s = reading
        let now = Date.now
        let named = s.customer != nil || !(s.guessName ?? "").isEmpty
        let whoUntil = heldWho.update(named ? LiveWho(customer: s.customer, guessName: s.guessName) : nil, now: now)
        if !named, let kept = heldWho.value {
            s.customer = kept.customer
            s.guessName = kept.guessName
        }
        let amount = (s.amount ?? 0) > 0 ? s.amount : nil
        let amountUntil = heldAmount.update(amount, now: now)
        if amount == nil, let kept = heldAmount.value { s.amount = kept }
        holdTask?.cancel()
        holdTask = nil
        if let until = [whoUntil, amountUntil].compactMap({ $0 }).min() {
            holdTask = Task { [weak self] in
                let wait = until.timeIntervalSinceNow
                if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
                guard !Task.isCancelled, let self, self.capturing else { return }
                self.readLive(self.liveWords)
            }
        }
        return s
    }

    /// A new sentence: nothing is held from the last one.
    func resetHolds() {
        holdTask?.cancel()
        holdTask = nil
        heldWho.reset()
        heldAmount.reset()
    }

    /// The language the words read as, by their words (senseDeal(...).lang in src/app.js).
    func wordLang(_ text: String) -> Lang? { Lang(tag: engine.sense(text, uiLang: lang).lang) }

    /// The live ticket was tapped: take what it shows now, without waiting for AI listening (acceptEarly in src/app.js).
    func acceptEarly() async {
        if handsFree == .on && hearing { return endpointNow() }
        guard listening == .listening, owner == .counter else { return }
        let shown = (aiWords ?? liveText).trimmingCharacters(in: .whitespacesAndNewlines)
        guard shown.range(of: "^[.…\\s]*$", options: .regularExpression) == nil else { return await finishListening() }
        silenceTask?.cancel()
        watchTask?.cancel()
        let ai = aiWords
        stopEarlyWork()
        listening = .thinking
        play(.tick)
        let utterance = await speech.stop()
        let said = utterance.text.trimmingCharacters(in: .whitespacesAndNewlines)
        // What the ticket shows was read from the AI's words when there were some.
        let text = ai ?? (said.isEmpty ? shown : said)
        liveText = text
        live.finish(text: text, wordLang: wordLang(text), aiLang: nil, aiProb: nil)
        let hints = live.hints
        live.end()
        await handle(text, via: .voice, hints: hints)
        if listening == .thinking { listening = .idle }
    }

    /// Ends the sentence after a pause, so a hand is not needed for the second punch.
    private func armSilence(waitingForFirstWord: Bool, after: Duration? = nil) {
        silenceTask?.cancel()
        let wait: Duration = after ?? (waitingForFirstWord ? .seconds(8) : .milliseconds(1700))
        silenceTask = Task { [weak self] in
            try? await Task.sleep(for: wait)
            guard !Task.isCancelled, let self, self.listening == .listening else { return }
            await self.finishListening()
        }
    }

    /// While recording for AI listening: the 28-second cap ends the sentence outright, and when nothing on the phone
    /// transcribes the language, a pause in the sound ends it as a pause in the words does.
    private func watchRecording() {
        watchTask?.cancel()
        watchTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(250))
                guard let self, self.listening == .listening, let activity = self.speech.activity else { return }
                if activity.full {
                    await self.finishListening()
                    return
                }
                self.probeLanguageIfDue(activity)
                self.partialIfDue(activity)
                if !self.speech.hasLiveText, let since = activity.sinceSpeech, since < 0.3 { self.armSilence(waitingForFirstWord: false) }
            }
        }
    }

    /// The language probe: at 1.2, 2.5 and 4 s of speech the start of the recording goes to /api/lang, until one answer
    /// is sure (0.85) or the language is settled. Each answer is evidence for the language decision, so the app follows
    /// the owner within the first seconds.
    func probeLanguageIfDue(_ activity: UtteranceRecorder.Activity) {
        guard owner == .counter, !probeDone, !probeBusy, !live.switchedThisSentence, probeStage < Self.probeAt.count,
              network.isOnline, server.langProbeReady, let since = activity.speechSeconds,
              since >= Self.probeAt[probeStage], let wav = speech.languageSample() else { return }
        probeStage += 1
        probeBusy = true
        let current = lang, stage = probeStage, ms = since * 1000, seq = probeSeq
        probeTask = Task { [weak self] in
            guard let server = self?.server else { return }
            let heard = try? await server.lang(wav: wav, current: current)
            guard let self, self.probeSeq == seq else { return }
            self.probeBusy = false
            guard let heard else { self.probeDone = true; return }
            if heard.prob >= LiveSession.sureProb || stage >= Self.probeAt.count { self.probeDone = true }
            guard !Task.isCancelled, self.capturing else { return }
            self.live.langHeard(heard.lang, prob: heard.prob, ms: ms)
        }
    }

    /// Progressive AI listening: every 1.5 s while the owner speaks, the sentence so far goes to /api/listen as a partial.
    /// Its words fill the ticket while the owner is still talking and its language is evidence. One request at a time;
    /// an answer that arrives after its sentence ended is dropped.
    func partialIfDue(_ activity: UtteranceRecorder.Activity) {
        guard owner == .counter, partialTask == nil, network.isOnline, server.partialReady, let since = activity.speechSeconds, since >= 1 else { return }
        if let started = partialStarted, Date.now.timeIntervalSince(started) < Self.partialEvery { return }
        guard let wav = speech.recordingSoFar(), wav.count <= Server.maxUploadBytes else { return }
        partialStarted = .now
        let seq = probeSeq, ms = since * 1000, terms = customerNames()
        partialTask = Task { [weak self] in
            guard let server = self?.server else { return }
            let heard = try? await server.listen(wav: wav, lang: "auto", keyterms: terms, english: false, partial: true)
            guard let self, self.probeSeq == seq else { return }
            self.partialTask = nil
            guard let heard, !Task.isCancelled, self.capturing else { return }
            self.partialHeard(heard, ms: ms)
        }
    }

    private func partialHeard(_ heard: Server.Heard, ms: Double) {
        if let l = Lang(tag: heard.lang) ?? Lang(tag: heard.aiLang), let p = heard.prob { live.langHeard(l, prob: p, ms: ms) }
        let words = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty, capturing else { return }
        aiWords = words
        // Hands-free, the top half reads every sentence, card or no card (v8); elsewhere the confirm screen covers it.
        if handsFree == .on {
            // v9b: AI listening's words are the interim text Gemini reads.
            live.interim(words)
            dealInterim(words)
            updatePause(words)
        } else if confirmation == nil {
            live.interim(words)
            readLive(words)
            updatePause(words)
        }
    }

    /// Stops the probe and progressive AI listening for this sentence; answers still on their way are dropped.
    func stopEarlyWork() {
        probeTask?.cancel()
        probeTask = nil
        partialTask?.cancel()
        partialTask = nil
        partialStarted = nil
        probeSeq += 1
        probeBusy = false
    }

    func finishListening() async {
        guard listening == .listening else { return }
        // Who this sentence is for, fixed now: a set-up answer never reaches the counter, however long AI listening takes (v9).
        let owner = self.owner
        silenceTask?.cancel()
        watchTask?.cancel()
        let partialWords = aiWords
        stopEarlyWork()
        listening = .thinking
        play(.tick)
        let utterance = await speech.stop()
        var text = utterance.text
        var heardAs: String?
        var replyIn: Lang?
        var spokenIn: Lang?
        var heardLang: Lang?
        var heardProb: Double?
        var settled = false
        if let audio = utterance.audio {
            let heard = await aiListen(audio, keyterms: owner == .counter ? customerNames() : [])
            // Cancelled while the server was working (the page closed, set-up skipped).
            guard listening == .thinking else { return }
            if let heard {
                spokenIn = LanguageSwitch.confident(lang: heard.lang, aiLang: heard.aiLang, prob: heard.prob)
                heardLang = Lang(tag: heard.lang) ?? Lang(tag: heard.aiLang)
                heardProb = heard.prob
                if owner == .counter {
                    // The language first (script, words, the AI listener, the probe), so the ticket and the reply are
                    // in it; not confirmed by now while another language was heard: the owner's default language.
                    let native = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
                    let words = native.isEmpty ? text : native
                    live.finish(text: words, wordLang: wordLang(words), aiLang: Lang(tag: heard.lang) ?? Lang(tag: heard.aiLang), aiProb: heard.prob)
                    settled = true
                    let picked = transcript(from: heard, onDevice: text)
                    text = picked.text
                    heardAs = picked.heardAs
                    replyIn = picked.replyIn
                } else {
                    let said = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !said.isEmpty { text = said }
                }
            }
        }
        // AI listening did not answer at the end and the phone heard nothing: the AI's words so far.
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, let partialWords { text = partialWords }
        liveText = heardAs ?? text
        if owner == .onboarding {
            if streamFor == .onboarding { closeStream() }
            listening = .idle
            resumeOnce(Spoken(text: text, lang: spokenIn, heardLang: heardLang, prob: heardProb))
            return
        }
        guard !text.isEmpty else {
            listening = .idle
            live.end()
            if confirmation == nil { show(t(.heardNothing), lang, speak: false) }
            return
        }
        // Without AI listening the language settles on the phone's own words.
        if !settled { live.finish(text: text, wordLang: wordLang(text), aiLang: nil, aiProb: nil) }
        let hints = live.hints
        live.end()
        await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn, hints: hints)
        if listening == .thinking { listening = .idle }
    }

    /// The sentence as AI listening heard it, or nil (offline, not configured, too slow, any error): the phone's own
    /// transcript then stands.
    func aiListen(_ audio: Data, keyterms: [String]) async -> Server.Heard? {
        do {
            return try await server.listen(wav: audio, lang: "auto", keyterms: keyterms, english: true)
        } catch {
            blog("error.aiListen", .error, ["error": "\(error)"])
            log.info("AI listening unavailable, keeping the phone's words: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    /// AI listening's words, or its English version when only that one makes sense to the engine (then the entry
    /// keeps the words as spoken, and the reply stays in the shop's language).
    func transcript(from heard: Server.Heard, onDevice: String) -> (text: String, heardAs: String?, replyIn: Lang?) {
        let native = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !native.isEmpty else { return (onDevice, nil, nil) }
        let english = (heard.english ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !english.isEmpty, english != native, !understands(native), understands(english) else { return (native, nil, nil) }
        return (english, native, lang)
    }

    private func understands(_ text: String) -> Bool {
        if case .entry = confirmation, let p = engine.parse(text), p.amount != nil { return true }
        return engine.interpret(text, uiLang: lang).intent != .unknown
    }

    /// The shop spoke another language: the screens, the listening and the replies follow it, and a short line
    /// (not spoken) says so.
    func switchLanguage(to l: Lang) {
        guard l != lang else { return }
        profile.language = l
        ledger.save()
        // The screen's language; hearing never follows an English screen (v9b).
        speech.setContinuousLanguage(Lang.hearing(app: l))
        _ = try? dealSession?.set(["lang": l.rawValue])
        let note = String(format: L10n.t(.langSwitched, l), l.nativeName)
        log.info("switched language to \(l.rawValue, privacy: .public)")
        pendingNote = note
        post(Reply(text: note, lang: l))
        langSpectacle = LangSpectacleMoment(lang: l)
    }

    func cancelListening() async {
        silenceTask?.cancel()
        watchTask?.cancel()
        stopEarlyWork()
        if streamFor == .onboarding { closeStream() }
        await speech.cancel()
        listening = .idle
        live.end()
        resumeOnce(Spoken(text: "", lang: nil))
    }

    /// v9c: the live stream heard set-up words: the pause that ends the answer waits for its final (2.5 s) rather than the
    /// phone's 8 s for a first word it may not recognize.
    func onboardingStreamWords() {
        guard owner == .onboarding, listening == .listening else { return }
        armSilence(waitingForFirstWord: false, after: .milliseconds(2500))
    }

    /// v9c: set-up's answer from the live stream's final words, taken at once (the phone's pause and /api/listen are not
    /// waited for). "Baad mein" is read by SetupFlow from these words as from any. v9f: the next final after each
    /// question is that question's answer, also when the pause already ended listening and /api/listen is still working.
    func takeOnboardingAnswer(_ text: String, lang heard: Lang?, prob: Double?) async {
        guard owner == .onboarding, listening != .idle, onceContinuation != nil else { return }
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return }
        let wasListening = listening == .listening
        silenceTask?.cancel()
        watchTask?.cancel()
        stopEarlyWork()
        listening = .thinking
        closeStream()
        // Still recording: stop it. Otherwise finishListening already did, and gives way once this answer is in.
        if wasListening { _ = await speech.stop() }
        guard listening == .thinking, onceContinuation != nil else { return }
        listening = .idle
        liveText = words
        resumeOnce(Spoken(text: words, lang: LanguageSwitch.confident(lang: heard?.rawValue, prob: prob), heardLang: heard, prob: prob))
    }

    /// Set-up waits this long for a first word before the answer counts as silence (v9f).
    nonisolated static let setupSilence: Duration = .seconds(10)

    /// Onboarding: listen afresh for one answer and return it (empty text after `setupSilence` with nothing heard).
    func listenOnce() async -> Spoken {
        resumeOnce(Spoken(text: "", lang: nil))
        // A listen left over from an earlier turn ends first: every question starts clean (v9f).
        if listening != .idle { await cancelListening() }
        await startListening(owner: .onboarding)
        guard listening == .listening else { return Spoken(text: "", lang: nil) }
        if liveText.isEmpty { armSilence(waitingForFirstWord: true, after: Self.setupSilence) }
        return await withCheckedContinuation { (c: CheckedContinuation<Spoken, Never>) in onceContinuation = c }
    }

    private func resumeOnce(_ spoken: Spoken) {
        onceContinuation?.resume(returning: spoken)
        onceContinuation = nil
    }

    // MARK: - Replies

    func show(_ text: String, _ l: Lang, speak: Bool = true) {
        guard !text.isEmpty else { return }
        if listening == .thinking { listening = .idle }
        post(Reply(text: text, lang: l, note: takeNote()))
        if speak && profile.speak && !quiet {
            Task { await self.speakOut(text, l) }
        }
    }

    /// v9i: a problem as one calm line of a few words with its icon, never the raw error (that goes to blog only).
    func showProblem(_ problem: CalmProblem, _ l: Lang) {
        if listening == .thinking { listening = .idle }
        post(Reply(text: L10n.t(problem.key, l), lang: l, icon: problem.symbol))
    }

    func say(_ text: String, _ l: Lang) async {
        guard !text.isEmpty else { return }
        if listening == .thinking { listening = .idle }
        post(Reply(text: text, lang: l, note: takeNote()))
        if profile.speak && !quiet { await speakOut(text, l) }
    }

    /// Shows a reply for nine seconds; on the home screen (where it fills the top half) for twenty, an answer for thirty.
    func post(_ r: Reply) {
        reply = r
        replyTask?.cancel()
        let seconds: Double = r.sticky ? 30 : (onSplitHome ? 20 : 9)
        replyTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            self?.reply = nil
        }
    }

    private func takeNote() -> String? {
        defer { pendingNote = nil }
        return pendingNote
    }

    /// A Play button or a tap on the reply: always spoken, in a real voice even when replies are text only.
    func hear(_ text: String, _ l: Lang) {
        let mode: VoiceMode? = profile.voice == .text ? .auto : nil
        Task { await self.speakOut(text, l, mode: mode) }
    }

    /// A question that wants a spoken answer: say it, then listen again if that setting is on.
    private func ask(_ text: String, _ l: Lang) async {
        await say(text, l)
        // The home screen listens by itself; elsewhere, listen again for the answer.
        if !onSplitHome && profile.autoListen && confirmation != nil && listening != .listening {
            await startListening()
        }
    }

    func replay() {
        guard let reply else { return }
        hear(reply.text, reply.lang)
    }

    // MARK: - The one text pipeline

    /// `heardAs`: the words as spoken when `text` is a rewrite (English from AI listening, or Apple Intelligence's
    /// command form). `replyIn`: answer in this language rather than the one `text` is in.
    /// `ai`: the server's reading (POST /api/parse) when it was surer than the rules' (v8); it stands in for the
    /// engine's reading of `text`.
    func handle(_ text: String, via: Via, heardAs: String? = nil, replyIn: Lang? = nil, hints: Hints = Hints(), ai: AIReading? = nil) async {
        // Set-up owns the microphone: nothing heard during it reaches the book (v9).
        guard profile.onboarded, owner == .counter else { return }
        let heard = heardAs ?? text
        syncBook()
        // A card that is missing a field accepts a bare answer ("120", "Ramesh", "7").
        if case .entry(var draft) = confirmation {
            let bare = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if let p = engine.parse(bare), p.intent != "confirm", p.intent != "cancel" {
                if draft.amount == nil, let amount = p.amount, p.customer == nil {
                    draft.amount = amount
                    confirmation = .entry(draft)
                    return await review(draft, replyIn ?? lang)
                }
                if draft.customerId == nil && draft.newName == nil {
                    let c: Customer?
                    if !bare.isEmpty && bare.allSatisfy(\.isASCIIDigit) { c = ledger.customer(no: Int(bare) ?? -1) }
                    else if p.customer?.isNew == false, let id = p.customer?.id { c = ledger.customer(id: id) }
                    else { c = nil }
                    if let c {
                        draft.customerId = c.id
                        confirmation = .entry(draft)
                        return await review(draft, replyIn ?? lang)
                    }
                }
            }
        }

        let restaurant = isRestaurant
        let cmd = ai?.command ?? engine.interpret(text, uiLang: lang, hints: hints, restaurant: restaurant)
        // Replies are in the app's language; a confirmed switch changes that language first (v9).
        let l = replyIn ?? lang
        // A restaurant: dishes, a vague ask ("kuch meetha"), a table, or "bas" for an order being taken go onto the
        // order; khata commands read as usual (handleText in src/app.js).
        if restaurant && confirmation == nil {
            var reading = orderReading(text, hints: hints)
            if reading.lines.isEmpty, let lines = ai?.lines, !lines.isEmpty { reading.lines = lines }
            let here = targetOrder()
            let orderish = cmd.intent == .order || reading.lines.contains { menuItem($0.itemId) != nil } || !reading.vague.isEmpty
                || (here != nil && (reading.done || reading.table != nil))
            if orderish, await takeOrder(text, reading: reading, heardAs: heardAs, lang: l) { return }
        }
        let c = cmd.customer.flatMap { ledger.customer(id: $0.id) }
        switch cmd.intent {
        case .confirm:
            if confirmation != nil { await confirmPending(l) } else { await say(engine.notUnderstood(l), l) }
        case .cancel:
            if confirmation != nil { await cancelPending(l) }
        case .entry:
            var draft = EntryDraft(type: cmd.type ?? .credit, amount: cmd.amount, customerId: c?.id, newName: c == nil ? cmd.guessName : nil,
                                   items: cmd.items ?? [], raw: heard)
            draft.firm = ai != nil ? cmd.type != nil : engine.sense(text, uiLang: lang, hints: hints, restaurant: restaurant).firm || hints.kind != nil
            // Hands-free (v9): a name not in the book needs a new-customer phrase, or a clear name with a deal word; and a
            // sentence with neither a known customer nor a deal word makes no card at all (the room, the app's echo).
            if handsFree == .on && c == nil {
                if let n = draft.newName, !PhantomFilter.allowsNewCustomer(text: heard, name: n, dealWord: draft.firm) { draft.newName = nil }
                guard draft.newName != nil || draft.firm else {
                    log.info("a deal with no customer and no deal word was let go")
                    return
                }
            }
            draft.note = draft.items.map(\.label).joined(separator: ", ")
            draft.cat = engine.categorize(type: draft.type, items: draft.items, note: draft.note, raw: text)
            confirmation = .entry(draft)
            await review(draft, l)
        case .register:
            let draft = RegisterDraft(name: cmd.name ?? "", nameDev: cmd.nameDev, phone: cmd.phone ?? "", lang: l, entry: cmd.entry)
            confirmation = .register(draft)
            if onSplitHome {
                let named = !(cmd.name ?? "").isEmpty || !(cmd.nameDev ?? "").isEmpty
                proposeCard(complete: named, firm: named)
            }
            if (cmd.name ?? "").isEmpty { await say(L10n.t(.name, l) + "?", l) }
            else { await ask(engine.registerQuestion(name: cmd.nameDev ?? cmd.name ?? "", no: ledger.nextNumber(), l), l) }
        case .balance:
            if let c {
                go([.customer(c.id)])
                showBoard(BoardAnswer(intent: "balance", whoId: c.id))
                await say(engine.balanceReply(c.engine, c.balance, l), l)
            } else { await offerRegister(cmd, l) }
        case .open:
            if let c { path = [.customer(c.id)]; await say(engine.openReply(c.engine, c.balance, l), l) }
            else { await offerRegister(cmd, l) }
        case .remind:
            if let c {
                go([.customer(c.id)])
                // v9l: sent through the server's WhatsApp when it can, else the wa.me sheet; a short line says which.
                await sendReminder(c, spoken: true, lang: l)
            } else { await offerRegister(cmd, l) }
        case .undo:
            await undo(l)
        case .period:
            let period = cmd.period ?? "today"
            let r = Self.periodRange(period)
            let tot = ledger.totals(from: r.from, to: r.to)
            go(period == "today" ? [] : [.calendar])
            showBoard(BoardAnswer(intent: "period", period: period))
            await say(engine.periodReply(period, credit: tot.credit, payment: tot.payment, count: tot.count, l), l)
        case .close:
            await closeDay(l)
        case .calendar:
            path = [.calendar]
        case .dues:
            go([.customers(byDue: true)])
            showBoard(BoardAnswer(intent: "dues"))
            await say(engine.duesReply(ledger.dues().map { ($0.0.engine, $0.1) }, l), l)
        case .home:
            path = []
        case .help:
            await say(engine.helpReply(l), l)
        case .notfound:
            await say(engine.notFoundReply(Int(cmd.no ?? 0), l), l)
        case .order:
            await say(engine.notUnderstood(l), l)
        case .question:
            await answer(cmd.text ?? heard, lang: l)
        case .unknown:
            // Until the engine says `question` itself: a sentence that asks something is answered, not rewritten.
            if SentenceRouting.isQuestion(heard) { return await answer(heard, lang: l) }
            // Hard sentence: let Apple Intelligence rewrite it into command form, then read that the usual way.
            let words = text.split(whereSeparator: \.isWhitespace).count
            if via != .ai && profile.ai && words >= 2 && rewriter.isAvailable {
                listening = .thinking
                sense = nil
                if let phrase = await rewriter.rewrite(text, customers: ledger.customers().map(\.engine)) {
                    log.info("rewrote a hard sentence")
                    return await handle(phrase, via: .ai, heardAs: heard, replyIn: replyIn ?? l, hints: hints)
                }
            }
            await say(engine.notUnderstood(l), l)
        }
    }

    private func offerRegister(_ cmd: Command, _ l: Lang) async {
        guard let guess = cmd.guessName, !guess.isEmpty else { return await say(engine.askCustomer(l), l) }
        let dev = cmd.guessDev
        confirmation = .register(RegisterDraft(name: dev.map(engine.latinName) ?? guess, nameDev: dev, phone: "", lang: l))
        if onSplitHome { proposeCard(complete: true, firm: false) }
        await ask(engine.unknownNameReply(dev ?? guess, no: ledger.nextNumber(), l), l)
    }

    private func newPerson(_ name: String) -> DraftPerson {
        DraftPerson(name: name, nameDev: engine.hasDevanagari(name) ? name : nil, no: ledger.nextNumber())
    }

    /// The card for a deal: what is missing is asked for (one short question; the next sentence fills it), and a complete
    /// one is read back. On the home screen a complete card with a known customer and a firm kind counts down and saves
    /// by itself; anything else waits for "haan" or a tap.
    func review(_ draft: EntryDraft, _ l: Lang) async {
        let c = draft.customerId.flatMap { ledger.customer(id: $0) }
        let onCard = onSplitHome
        guard c != nil || draft.newName != nil else {
            guard onCard else { return await ask(engine.askCustomer(l), l) }
            proposeCard(complete: false, firm: false)
            return await sayOnce(engine.askCustomer(l), l)
        }
        guard let amount = draft.amount, amount > 0 else {
            guard onCard else { return await ask(engine.askAmount(l), l) }
            proposeCard(complete: false, firm: false)
            return await sayOnce(engine.askAmount(l), l)
        }
        let who = c.map { DraftPerson(name: $0.name, nameDev: $0.nameDev, no: $0.no) } ?? newPerson(draft.newName ?? "")
        let question = engine.entryQuestion(type: draft.type, amount: amount, who: who, isNew: c == nil, l)
        guard onCard else { return await ask(question, l) }
        proposeCard(complete: true, firm: draft.firm && c != nil)
        await sayOnce(question, l)
    }

    /// The home screen's questions are spoken once (v8): asked again, they are only shown.
    func sayOnce(_ text: String, _ l: Lang) async {
        guard text != lastAsked else { return post(Reply(text: text, lang: l, note: takeNote())) }
        lastAsked = text
        await say(text, l)
    }

    // MARK: - Confirm screen

    /// Opens the confirm screen for a new entry by touch (from a customer's page).
    func startEntry(customerId: String?, type: EntryKind) {
        confirmation = .entry(EntryDraft(type: type, customerId: customerId, cat: type == .payment ? "payment" : "other"))
    }

    func startRegister() {
        confirmation = .register(RegisterDraft(lang: lang))
    }

    func updateDraft(_ change: (inout EntryDraft) -> Void) {
        guard case .entry(var d) = confirmation else { return }
        change(&d)
        if !d.catManual { d.cat = engine.categorize(type: d.type, items: d.items, note: d.note, raw: d.raw) }
        confirmation = .entry(d)
    }

    func updateRegister(_ change: (inout RegisterDraft) -> Void) {
        guard case .register(var d) = confirmation else { return }
        change(&d)
        confirmation = .register(d)
    }

    func confirmPending(_ l: Lang? = nil) async {
        let l = l ?? lang
        if listening == .listening { await cancelListening() }
        switch confirmation {
        case .entry(let d): await commitEntry(d, l)
        case .register(let d): await commitRegister(d, l)
        case nil: break
        }
    }

    func cancelPending(_ l: Lang? = nil) async {
        let l = l ?? lang
        if listening == .listening { await cancelListening() }
        confirmation = nil
        sense = nil
        play(.no)
        if onSplitHome {
            dropCard()
            show(engine.cancelledReply(l), l, speak: false)
        } else {
            await say(engine.cancelledReply(l), l)
        }
    }

    private func commitEntry(_ d: EntryDraft, _ l: Lang) async {
        var c = d.customerId.flatMap { ledger.customer(id: $0) }
        guard c != nil || d.newName != nil else { return await ask(engine.askCustomer(l), l) }
        guard let amount = d.amount, amount > 0 else { return await ask(engine.askAmount(l), l) }
        var createdCustomer: String?
        if c == nil, let name = d.newName {
            let dev = engine.hasDevanagari(name)
            do {
                c = try ledger.addCustomer(name: dev ? engine.latinName(name) : name, nameDev: dev ? name : nil, lang: l)
                createdCustomer = c?.id
            } catch {
                blog("error.command", .error, ["error": "\(error)"])
                return showProblem(.trouble, l)
            }
        }
        guard let customer = c else { return }
        let e = ledger.addEntry(customer: customer, kind: d.type, amount: amount, items: d.items, note: d.note, raw: d.raw, cat: d.cat)
        undoStack.append(UndoRecord(entryIds: [e.id], customerId: createdCustomer))
        confirmation = nil
        sense = nil
        revision += 1
        play(.ok)
        let due = customer.balance
        ticket = Ticket(serial: ledger.entries().count, kind: d.type, amount: e.amount, note: d.note, cat: d.cat, at: e.at,
                        customerId: customer.id, dueAfter: due, shop: profile.shop, isNewCustomer: createdCustomer != nil)
        let saved = engine.savedReply(type: d.type, amount: e.amount, customer.engine, l) + " " + engine.nowDueReply(due, l)
        offerReceipt(entryId: e.id, customer: customer)
        if onSplitHome {
            // The card prints in the bottom half with its undo; the reading back was before the countdown, so the
            // microphone is not shut for a second speech.
            printed()
            show(saved, l, speak: false)
        } else {
            await say(saved, l)
        }
    }

    private func commitRegister(_ d: RegisterDraft, _ l: Lang) async {
        let name = d.name.trimmingCharacters(in: .whitespaces)
        let dev = d.nameDev?.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty || !(dev ?? "").isEmpty else { return await say(L10n.t(.name, l) + "?", l) }
        let customer: Customer
        do {
            customer = try ledger.addCustomer(name: name.isEmpty ? (dev ?? "") : name, nameDev: (dev ?? "").isEmpty ? nil : dev,
                                              phone: d.phone, lang: d.lang, photo: d.photo)
        } catch {
            blog("error.command", .error, ["error": "\(error)"])
            return showProblem(.trouble, l)
        }
        var ids: [String] = []
        var extra = ""
        if let entry = d.entry, entry.amount > 0 {
            let items = entry.items ?? []
            let note = items.map(\.label).joined(separator: ", ")
            let e = ledger.addEntry(customer: customer, kind: entry.type, amount: entry.amount, items: items, note: note, raw: entry.raw ?? "",
                                    cat: engine.categorize(type: entry.type, items: items, note: note, raw: entry.raw ?? ""))
            ids.append(e.id)
            extra = " " + engine.savedReply(type: entry.type, amount: e.amount, customer.engine, l)
        }
        undoStack.append(UndoRecord(entryIds: ids, customerId: customer.id))
        confirmation = nil
        sense = nil
        revision += 1
        play(.ok)
        go([.customer(customer.id)])
        await say(engine.registeredReply(customer.engine, l) + extra, l)
    }

    // MARK: - Undo, reminders

    func undo(_ l: Lang) async {
        printTask?.cancel()
        ticket = nil
        printedOrderId = nil
        if autoSave.showsUndo { autoSave.clear() }
        let record = undoStack.popLast() ?? lastEntryToday()
        guard let record else { return await say(engine.undoReply(false, l), l) }
        ledger.delete(entryIds: record.entryIds)
        if let id = record.customerId, let c = ledger.customer(id: id) { ledger.delete(customer: c) }
        // An order taken by voice: a new one goes, one that had dishes added goes back to how it was.
        if let id = record.createdOrderId, order(id)?.status == .open {
            orders.removeAll { $0.id == id }
            ledger.delete(orderId: id)
            if capture == id { capture = nil }
        } else if let before = record.previousOrder, order(before.id)?.status == .open {
            store(before)
        }
        // An order put on khata goes back to being an open order.
        if let id = record.orderId, var o = order(id) {
            o.status = .open
            o.customerId = nil
            o.entryId = nil
            store(o)
        }
        revision += 1
        play(.no)
        await say(engine.undoReply(true, l), l)
    }

    /// After a relaunch the undo stack is empty: undo the newest entry made today (never seed data).
    private func lastEntryToday() -> UndoRecord? {
        let start = Calendar.current.startOfDay(for: .now)
        guard let e = ledger.entries().first(where: { !$0.id.hasPrefix("seed") && $0.at >= start }) else { return nil }
        return UndoRecord(entryIds: [e.id], customerId: nil, orderId: e.orderId)
    }

    /// Takes back the last save (from the order screen's khata, or anything else).
    func pushUndo(_ record: UndoRecord) { undoStack.append(record) }

    /// The reminder sheet (wa.me, share, SMS, copy): the fallback when the server cannot send it.
    func openReminder(_ c: Customer) {
        reminder = reminderShare(c)
    }

    /// The reminder in the customer's language with the pay page for the balance, signed with the owner's name and the
    /// shop phone, so the customer knows who wrote.
    func reminderShare(_ c: Customer) -> ReminderShare {
        let bal = c.balance
        let shop = shopLabel
        let link = profile.vpa.isEmpty ? "" : engine.upiLink(vpa: profile.vpa, payee: shop, amount: max(bal, 0))
        let text = engine.reminderText(c.engine, bal, shop: shop, link: link, owner: profile.owner, phone: profile.phone)
        let wa = engine.whatsappLink(phone: c.phone, text: text)
        return ReminderShare(customerId: c.id, text: text, phone: c.phone, whatsapp: URL(string: wa))
    }

    // MARK: - Day end

    /// Today's close from the whole book (src/ledger.js dayEnd). nil only if the engine fails.
    func dayEndSummary(now: Date = .now) -> DayEnd? {
        engine.dayEnd(customers: ledger.customers().map(\.engine), entries: ledger.entries().compactMap { $0.engine(withItems: false) }, now: now)
    }

    /// "Aaj ka hisaab band karo": the receipt prints and its summary is read out, in the language it was said in.
    /// The receipt page shows that sentence itself, so no reply banner covers it.
    private func closeDay(_ l: Lang) async {
        if listening == .thinking { listening = .idle }
        replyTask?.cancel()
        reply = nil
        play(.punch)
        path = [.dayEnd(l)]
        guard profile.speak, !quiet, let s = dayEndSummary() else { return }
        await speakOut(engine.dayEndReply(s, l), l)
    }

    // MARK: - Photos

    /// Saves a customer's face photo (or removes it, with nil) and redraws their face everywhere.
    func setPhoto(customerId: String, data: Data?) {
        guard ledger.setPhoto(customerId: customerId, data: data) else { return }
        PhotoCache.forget(id: customerId)
        revision += 1
    }

    func speakBalance(_ c: Customer) {
        show(engine.balanceReply(c.engine, c.balance, lang), lang)
    }

    func speakEntry(_ e: LedgerEntry) {
        let who = e.customer?.displayName(lang) ?? ""
        let what = e.entryKind == .credit ? t(.creditShort) : t(.paymentShort)
        let when = e.at.formatted(.dateTime.day().month(.wide).locale(lang.locale))
        show([when, who, e.note, "\(Money.inr(e.amount)) \(what)"].filter { !$0.isEmpty }.joined(separator: ", "), lang)
    }

    // MARK: - Data

    /// The shop name the demo book comes with (DEFAULT_SETTINGS.shop in src/ledger.js).
    nonisolated static let demoShop = "Shree Ganesh Kirana"

    /// The name the restaurant demo comes with (demoState in src/demo.js).
    nonisolated static let demoRestaurant = "Sai Krupa Restaurant"

    /// "Load demo shop" / "Restaurant demo": the book is replaced by the web app's demo kirana (seven customers and a
    /// month of entries) or demo restaurant (a menu, seven regulars on khata, today's orders). The shop keeps its own
    /// name if it has one; the owner's language and voice settings stay.
    func loadDemo(_ kind: Business = .kirana, announce: Bool = true) {
        clearScreens()
        ledger.eraseAll()
        var shop = Self.demoShop
        if kind == .restaurant, let book = engine.demoBook(.restaurant) {
            ledger.seed(book)
            shop = book.settings.shop ?? Self.demoRestaurant
        } else {
            ledger.seedDemo(engine: engine)
        }
        if profile.shop.isEmpty || profile.shop == Self.demoShop || profile.shop == Self.demoRestaurant { profile.shop = shop }
        profile.businessKind = kind
        // A demo book is a set-up shop: the counter opens, not set-up (v9).
        profile.onboarded = true
        if profile.defaultLang.isEmpty { profile.fallbackLanguage = lang }
        ledger.save()
        reloadRestaurant()
        revision += 1
        if announce { show(t(.demoLoaded), lang, speak: false) }
    }

    /// "Start fresh": every customer and entry, the shop's details and the settings are erased, and the counter opens
    /// as on a new install (v9n: listening, asking the shop's details in context), in the language on screen now.
    func startFresh() {
        clearScreens()
        ledger.eraseAll()
        profile.reset()
        ledger.save()
        reloadRestaurant()
        revision += 1
        openAtHome()
    }

    /// The menu and orders as stored (after a demo, a restore or start fresh).
    func reloadRestaurant() {
        menu = ledger.menu()
        orders = ledger.orders()
        menuVersion += 1
        vague = []
        capture = nil
        closedOrder = nil
    }

    /// Replaces the whole book with a parsed backup.
    func restore(_ p: Backup.Parsed) {
        clearScreens()
        Backup.restore(p, ledger: ledger, profile: profile)
        reloadRestaurant()
        revision += 1
    }

    /// Back to an empty counter: no sentence in progress, nothing waiting for "yes", no ticket, reply or page open.
    private func clearScreens() {
        silenceTask?.cancel()
        watchTask?.cancel()
        replyTask?.cancel()
        speaker.stop()
        if listening != .idle {
            listening = .idle
            Task { await speech.cancel() }
        }
        resumeOnce(Spoken(text: "", lang: nil))
        undoStack.removeAll()
        pendingNote = nil
        path = []
        confirmation = nil
        sense = nil
        liveOrder = nil
        liveText = ""
        ticket = nil
        reply = nil
        reminder = nil
        clearSends()
        vague = []
        capture = nil
        closedOrder = nil
        live.end()
        countdownTask?.cancel()
        printTask?.cancel()
        autoSave.clear()
        pendingOrder = nil
        printedOrderId = nil
        asking = false
        waiting.removeAll()
        lastAsked = nil
        resetHolds()
    }

    func deleteEntry(_ e: LedgerEntry) {
        ledger.delete(entryIds: [e.id])
        revision += 1
    }

    func finishOnboarding() {
        handsFreeNotBefore = Date.now.addingTimeInterval(1.2)
        profile.onboarded = true
        ledger.save()
        setupScreen = false
        setupAnsweredOnScreen()
    }

    nonisolated static func periodRange(_ kind: String, now: Date = .now) -> (from: Date, to: Date) {
        var cal = Calendar(identifier: .gregorian)
        cal.firstWeekday = 2 // Monday, the usual Indian shop week
        let today = cal.startOfDay(for: now)
        switch kind {
        case "week":
            let from = cal.dateInterval(of: .weekOfYear, for: today)?.start ?? today
            return (from, cal.date(byAdding: .day, value: 7, to: from) ?? today)
        case "month":
            let from = cal.dateInterval(of: .month, for: today)?.start ?? today
            return (from, cal.date(byAdding: .month, value: 1, to: from) ?? today)
        default:
            return (today, cal.date(byAdding: .day, value: 1, to: today) ?? today)
        }
    }
}

extension Character {
    var isASCIIDigit: Bool { isASCII && isNumber }
}
