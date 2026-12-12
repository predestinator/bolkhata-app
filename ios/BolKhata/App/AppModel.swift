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
}

/// One answer heard during set-up: the words, and the language they were spoken in when AI listening was sure of it.
struct Spoken: Sendable {
    var text: String
    var lang: Lang?
}

struct ReminderShare: Identifiable {
    let id = UUID()
    let customerId: String
    let text: String
    let phone: String
    let whatsapp: URL?
}

enum ListenState { case idle, listening, thinking }

/// The counter: one text pipeline for everything spoken, the same as handleText in src/app.js.
@MainActor
@Observable
final class AppModel {
    enum Via { case voice, typed, ai }
    private enum Owner { case counter, onboarding }

    let engine: Engine
    let ledger: Ledger
    let speech = SpeechService()
    let server: Server
    let network: NetworkMonitor
    let speaker: Speaker
    let feel = Feel()
    let rewriter = DealRewriter()
    let profile: ShopProfile

    var path: [Route] = []
    var listening: ListenState = .idle
    var liveText = ""
    var sense: Sense?
    var confirmation: Confirmation?
    var ticket: Ticket?
    var reply: Reply?
    var reminder: ReminderShare?
    /// Bumped when customers or entries change outside SwiftUI queries.
    var revision = 0
    /// Nothing is spoken aloud: set by the screenshot launch arguments (LaunchOptions), so CI stays silent and offline
    /// voices are never fetched.
    @ObservationIgnored var quiet = false
    /// The set-up step to open on, from the screenshot launch arguments; nil opens on the first one.
    @ObservationIgnored var onboardingStart: OnboardingView.Step?
    /// A row of Settings to scroll to, from the screenshot launch arguments.
    @ObservationIgnored var scrollAnchor: String?

    @ObservationIgnored private var owner: Owner = .counter
    @ObservationIgnored private var undoStack: [(entryIds: [String], customerId: String?)] = []
    @ObservationIgnored private var silenceTask: Task<Void, Never>?
    @ObservationIgnored private var watchTask: Task<Void, Never>?
    @ObservationIgnored private var replyTask: Task<Void, Never>?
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
        self.profile = ledger.profile()
        ledger.onCustomersChanged = { [weak self] in self?.syncCustomers() }
        speaker.modeSource = { [weak self] in self?.profile.voice ?? .auto }
        network.onOnline = { [weak self] in self?.refreshServer(force: true) }
        syncCustomers()
        feel.prepare()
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
        engine.setCustomers(ledger.customers().map(\.engine))
        revision += 1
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
        speaker.stop()
        play(.punch)
        self.owner = owner
        liveText = ""
        if owner == .counter && confirmation == nil { sense = nil }
        listening = .listening
        guard await speech.requestPermissions() else {
            listening = .idle
            show(t(.micDenied), lang, speak: false)
            return
        }
        guard listening == .listening else { return }
        refreshServer()
        let names = owner == .counter ? customerNames() : []
        do {
            try await speech.start(lang: lang, contextual: names, record: aiListening) { [weak self] text in
                self?.heard(text)
            }
            armSilence(waitingForFirstWord: true)
            watchRecording()
        } catch {
            log.error("listen failed: \(error.localizedDescription, privacy: .public)")
            listening = .idle
            show(t(.speechUnavailable), lang, speak: false)
            resumeOnce(Spoken(text: "", lang: nil))
        }
    }

    private func customerNames() -> [String] {
        ledger.customers().flatMap { [$0.name, $0.nameDev].compactMap { $0 } }
    }

    private func heard(_ text: String) {
        guard listening == .listening else { return }
        liveText = text
        if owner == .counter && confirmation == nil {
            sense = engine.settle(sense, engine.sense(text, uiLang: lang))
        }
        armSilence(waitingForFirstWord: text.isEmpty)
    }

    /// Ends the sentence after a pause, so a hand is not needed for the second punch.
    private func armSilence(waitingForFirstWord: Bool) {
        silenceTask?.cancel()
        let wait: Duration = waitingForFirstWord ? .seconds(8) : .milliseconds(1700)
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
                if !self.speech.hasLiveText, let since = activity.sinceSpeech, since < 0.3 { self.armSilence(waitingForFirstWord: false) }
            }
        }
    }

    func finishListening() async {
        guard listening == .listening else { return }
        silenceTask?.cancel()
        watchTask?.cancel()
        listening = .thinking
        play(.tick)
        let utterance = await speech.stop()
        var text = utterance.text
        var heardAs: String?
        var replyIn: Lang?
        var spokenIn: Lang?
        if let audio = utterance.audio {
            let heard = await aiListen(audio, keyterms: owner == .counter ? customerNames() : [])
            // Cancelled while the server was working (the page closed, set-up skipped).
            guard listening == .thinking else { return }
            if let heard {
                spokenIn = LanguageSwitch.confident(lang: heard.lang, aiLang: heard.aiLang, prob: heard.prob)
                if owner == .counter {
                    if let to = LanguageSwitch.decide(lang: heard.lang, aiLang: heard.aiLang, prob: heard.prob, current: lang) { switchLanguage(to: to) }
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
        liveText = heardAs ?? text
        if owner == .onboarding {
            listening = .idle
            resumeOnce(Spoken(text: text, lang: spokenIn))
            return
        }
        guard !text.isEmpty else {
            listening = .idle
            if confirmation == nil { show(t(.heardNothing), lang, speak: false) }
            return
        }
        await handle(text, via: .voice, heardAs: heardAs, replyIn: replyIn)
        if listening == .thinking { listening = .idle }
    }

    /// The sentence as AI listening heard it, or nil (offline, not configured, too slow, any error): the phone's own
    /// transcript then stands.
    private func aiListen(_ audio: Data, keyterms: [String]) async -> Server.Heard? {
        do {
            return try await server.listen(wav: audio, lang: "auto", keyterms: keyterms, english: true)
        } catch {
            log.info("AI listening unavailable, keeping the phone's words: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    /// AI listening's words, or its English version when only that one makes sense to the engine (then the entry
    /// keeps the words as spoken, and the reply stays in the shop's language).
    private func transcript(from heard: Server.Heard, onDevice: String) -> (text: String, heardAs: String?, replyIn: Lang?) {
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
        let note = String(format: L10n.t(.langSwitched, l), l.nativeName)
        log.info("switched language to \(l.rawValue, privacy: .public)")
        pendingNote = note
        post(Reply(text: note, lang: l))
    }

    func cancelListening() async {
        silenceTask?.cancel()
        watchTask?.cancel()
        await speech.cancel()
        listening = .idle
        resumeOnce(Spoken(text: "", lang: nil))
    }

    /// Onboarding: listen to one answer and return it (empty text when nothing was heard).
    func listenOnce() async -> Spoken {
        resumeOnce(Spoken(text: "", lang: nil))
        await startListening(owner: .onboarding)
        guard listening == .listening else { return Spoken(text: "", lang: nil) }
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
            Task { await speaker.say(text, lang: l) }
        }
    }

    private func say(_ text: String, _ l: Lang) async {
        guard !text.isEmpty else { return }
        if listening == .thinking { listening = .idle }
        post(Reply(text: text, lang: l, note: takeNote()))
        if profile.speak && !quiet { await speaker.say(text, lang: l) }
    }

    /// Shows a reply for nine seconds.
    private func post(_ r: Reply) {
        reply = r
        replyTask?.cancel()
        replyTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(9))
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
        Task { await speaker.say(text, lang: l, mode: mode) }
    }

    /// A question that wants a spoken answer: say it, then listen again if that setting is on.
    private func ask(_ text: String, _ l: Lang) async {
        await say(text, l)
        if profile.autoListen && confirmation != nil && listening != .listening {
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
    func handle(_ text: String, via: Via, heardAs: String? = nil, replyIn: Lang? = nil) async {
        let heard = heardAs ?? text
        // A card that is missing a field accepts a bare answer ("120", "Ramesh", "7").
        if case .entry(var draft) = confirmation {
            let bare = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if let p = engine.parse(bare), p.intent != "confirm", p.intent != "cancel" {
                if draft.amount == nil, let amount = p.amount, p.customer == nil {
                    draft.amount = amount
                    confirmation = .entry(draft)
                    return await review(draft, replyIn ?? p.lang)
                }
                if draft.customerId == nil && draft.newName == nil {
                    let c: Customer?
                    if !bare.isEmpty && bare.allSatisfy(\.isASCIIDigit) { c = ledger.customer(no: Int(bare) ?? -1) }
                    else if p.customer?.isNew == false, let id = p.customer?.id { c = ledger.customer(id: id) }
                    else { c = nil }
                    if let c {
                        draft.customerId = c.id
                        confirmation = .entry(draft)
                        return await review(draft, replyIn ?? p.lang)
                    }
                }
            }
        }

        let cmd = engine.interpret(text, uiLang: lang)
        let l = replyIn ?? cmd.lang
        let c = cmd.customer.flatMap { ledger.customer(id: $0.id) }
        switch cmd.intent {
        case .confirm:
            if confirmation != nil { await confirmPending(l) } else { await say(engine.notUnderstood(l), l) }
        case .cancel:
            if confirmation != nil { await cancelPending(l) }
        case .entry:
            var draft = EntryDraft(type: cmd.type ?? .credit, amount: cmd.amount, customerId: c?.id, newName: c == nil ? cmd.guessName : nil,
                                   items: cmd.items ?? [], raw: heard)
            draft.note = draft.items.map(\.label).joined(separator: ", ")
            draft.cat = engine.categorize(type: draft.type, items: draft.items, note: draft.note, raw: text)
            confirmation = .entry(draft)
            await review(draft, l)
        case .register:
            let draft = RegisterDraft(name: cmd.name ?? "", nameDev: cmd.nameDev, phone: cmd.phone ?? "", lang: l, entry: cmd.entry)
            confirmation = .register(draft)
            if (cmd.name ?? "").isEmpty { await say(L10n.t(.name, l) + "?", l) }
            else { await ask(engine.registerQuestion(name: cmd.nameDev ?? cmd.name ?? "", no: ledger.nextNumber(), l), l) }
        case .balance:
            if let c { path = [.customer(c.id)]; await say(engine.balanceReply(c.engine, c.balance, l), l) }
            else { await offerRegister(cmd, l) }
        case .open:
            if let c { path = [.customer(c.id)]; await say(engine.openReply(c.engine, c.balance, l), l) }
            else { await offerRegister(cmd, l) }
        case .remind:
            if let c {
                path = [.customer(c.id)]
                let bal = c.balance
                if bal <= 0 { await say(engine.balanceReply(c.engine, bal, l), l) }
                else { openReminder(c); await say(engine.remindReply(c.engine, bal, l), l) }
            } else { await offerRegister(cmd, l) }
        case .undo:
            await undo(l)
        case .period:
            let period = cmd.period ?? "today"
            let r = Self.periodRange(period)
            let tot = ledger.totals(from: r.from, to: r.to)
            path = period == "today" ? [] : [.calendar]
            await say(engine.periodReply(period, credit: tot.credit, payment: tot.payment, count: tot.count, l), l)
        case .close:
            await closeDay(l)
        case .calendar:
            path = [.calendar]
        case .dues:
            path = [.customers(byDue: true)]
            await say(engine.duesReply(ledger.dues().map { ($0.0.engine, $0.1) }, l), l)
        case .home:
            path = []
        case .help:
            await say(engine.helpReply(l), l)
        case .notfound:
            await say(engine.notFoundReply(Int(cmd.no ?? 0), l), l)
        case .unknown:
            // Hard sentence: let Apple Intelligence rewrite it into command form, then read that the usual way.
            let words = text.split(whereSeparator: \.isWhitespace).count
            if via != .ai && profile.ai && words >= 2 && rewriter.isAvailable {
                listening = .thinking
                sense = nil
                if let phrase = await rewriter.rewrite(text, customers: ledger.customers().map(\.engine)) {
                    log.info("rewrote a hard sentence")
                    return await handle(phrase, via: .ai, heardAs: heard, replyIn: replyIn ?? l)
                }
            }
            await say(engine.notUnderstood(l), l)
        }
    }

    private func offerRegister(_ cmd: Command, _ l: Lang) async {
        guard let guess = cmd.guessName, !guess.isEmpty else { return await say(engine.askCustomer(l), l) }
        let dev = cmd.guessDev
        confirmation = .register(RegisterDraft(name: dev.map(engine.latinName) ?? guess, nameDev: dev, phone: "", lang: l))
        await ask(engine.unknownNameReply(dev ?? guess, no: ledger.nextNumber(), l), l)
    }

    private func newPerson(_ name: String) -> DraftPerson {
        DraftPerson(name: name, nameDev: engine.hasDevanagari(name) ? name : nil, no: ledger.nextNumber())
    }

    func review(_ draft: EntryDraft, _ l: Lang) async {
        let c = draft.customerId.flatMap { ledger.customer(id: $0) }
        guard c != nil || draft.newName != nil else { return await ask(engine.askCustomer(l), l) }
        guard let amount = draft.amount, amount > 0 else { return await ask(engine.askAmount(l), l) }
        let who = c.map { DraftPerson(name: $0.name, nameDev: $0.nameDev, no: $0.no) } ?? newPerson(draft.newName ?? "")
        await ask(engine.entryQuestion(type: draft.type, amount: amount, who: who, isNew: c == nil, l), l)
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
        await say(engine.cancelledReply(l), l)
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
                return show(error.localizedDescription, l, speak: false)
            }
        }
        guard let customer = c else { return }
        let e = ledger.addEntry(customer: customer, kind: d.type, amount: amount, items: d.items, note: d.note, raw: d.raw, cat: d.cat)
        undoStack.append((entryIds: [e.id], customerId: createdCustomer))
        confirmation = nil
        sense = nil
        revision += 1
        play(.ok)
        let due = customer.balance
        ticket = Ticket(serial: ledger.entries().count, kind: d.type, amount: e.amount, note: d.note, cat: d.cat, at: e.at,
                        customerId: customer.id, dueAfter: due, shop: profile.shop, isNewCustomer: createdCustomer != nil)
        await say(engine.savedReply(type: d.type, amount: e.amount, customer.engine, l) + " " + engine.nowDueReply(due, l), l)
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
            return show(error.localizedDescription, l, speak: false)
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
        undoStack.append((entryIds: ids, customerId: customer.id))
        confirmation = nil
        sense = nil
        revision += 1
        play(.ok)
        path = [.customer(customer.id)]
        await say(engine.registeredReply(customer.engine, l) + extra, l)
    }

    // MARK: - Undo, reminders

    private func undo(_ l: Lang) async {
        let record = undoStack.popLast() ?? lastEntryToday()
        guard let record else { return await say(engine.undoReply(false, l), l) }
        ledger.delete(entryIds: record.entryIds)
        if let id = record.customerId, let c = ledger.customer(id: id) { ledger.delete(customer: c) }
        revision += 1
        play(.no)
        await say(engine.undoReply(true, l), l)
    }

    /// After a relaunch the undo stack is empty: undo the newest entry made today (never seed data).
    private func lastEntryToday() -> (entryIds: [String], customerId: String?)? {
        let start = Calendar.current.startOfDay(for: .now)
        guard let e = ledger.entries().first(where: { !$0.id.hasPrefix("seed") && $0.at >= start }) else { return nil }
        return (entryIds: [e.id], customerId: nil)
    }

    func openReminder(_ c: Customer) {
        let bal = c.balance
        let shop = shopLabel
        let link = profile.vpa.isEmpty ? "" : engine.upiLink(vpa: profile.vpa, payee: shop, amount: max(bal, 0))
        // Signed with the owner's name and the shop phone, so the customer knows who wrote.
        let text = engine.reminderText(c.engine, bal, shop: shop, link: link, owner: profile.owner, phone: profile.phone)
        let wa = engine.whatsappLink(phone: c.phone, text: text)
        reminder = ReminderShare(customerId: c.id, text: text, phone: c.phone, whatsapp: URL(string: wa))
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
        await speaker.say(engine.dayEndReply(s, l), lang: l)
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

    /// "Load demo shop": the book is replaced by the web app's demo kirana, seven customers and a month of entries.
    /// The shop keeps its own name if it has one.
    func loadDemo(announce: Bool = true) {
        clearScreens()
        ledger.eraseAll()
        ledger.seedDemo(engine: engine)
        if profile.shop.isEmpty { profile.shop = Self.demoShop }
        ledger.save()
        revision += 1
        if announce { show(t(.demoLoaded), lang, speak: false) }
    }

    /// "Start fresh": every customer and entry, the shop's details and the settings are erased, and the app opens on
    /// set-up again, in the language on screen now.
    func startFresh() {
        clearScreens()
        ledger.eraseAll()
        profile.reset()
        ledger.save()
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
        liveText = ""
        ticket = nil
        reply = nil
        reminder = nil
    }

    func deleteEntry(_ e: LedgerEntry) {
        ledger.delete(entryIds: [e.id])
        revision += 1
    }

    func finishOnboarding() {
        profile.onboarded = true
        ledger.save()
    }

    static func periodRange(_ kind: String, now: Date = .now) -> (from: Date, to: Date) {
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
