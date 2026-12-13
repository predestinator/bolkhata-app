import Foundation

/// Launch arguments for screenshots on CI (docs/CONTRACTS-v6.md, iOS section):
/// `-BKScreen onboarding|home|live|check|customer|settings|dayend|live-rail|live-order|order|menu`, `-BKLang <code>`,
/// `-BKDemo kirana|restaurant`, `-BKReset 1`,
/// `-BKStep lang|shop|owner|upi|done` to open set-up on a later question, and `-BKReply 1` to show a reply as after a save,
/// `-BKScroll connect` to scroll Settings down to that section, and `-BKTicket 1` to print the sample deal's ticket.
/// `live` and `check` show a sample sentence as if it had just been spoken, without the microphone: `live` streams it
/// in word by word as speech recognition does, `check` shows it on the card waiting for "yes". `live-rail` is `live` with
/// the first suggestion pinned, `live-lang` with the language probe unsure whether it heard Bengali; `live-order` streams a spoken order (restaurant demo); `order` shows that order on its
/// ticket with the card for its vague ask; `menu` opens the menu.
/// v7, the two halves of the counter: `home` is idle (totals and the greeting on top, the speak cue below), `mid` is
/// part way through the sample sentence (the understanding and chips on top, only a quiet "listening" below: v8), `card`
/// is the sample deal on the card waiting for "haan" or a tap (it never saves), `waiting` is that card with a second deal
/// put aside above it (v8), and `answer` is the answer to "how much was sold today" in the top half.
///
/// v9l, one-time set-up of a real phone without putting anyone's details in the source (pass them in the Xcode scheme
/// or on the launch command, e.g. `xcrun devicectl device process launch … -BKAddCustomer "Name|+91…"`):
/// `-BKAddCustomer "Name|+91XXXXXXXXXX"` adds that customer unless one already has that phone number (compared as
/// E.164 digits; stored as the app stores phones, the last ten digits of an Indian number), and `-BKVPA <upi id>` sets
/// the shop's UPI ID. Both are applied at every launch that carries them and change nothing the second time, so a
/// scheme can keep them. A malformed value is ignored.
struct LaunchOptions: Equatable {
    /// `-BKAddCustomer "Name|+91XXXXXXXXXX"`: a name and a phone number the server can send to.
    struct NewCustomer: Equatable, Sendable {
        var name: String
        var phone: String

        init(name: String, phone: String) {
            self.name = name
            self.phone = phone
        }

        /// "Name|phone" with a non-empty name and a number of 10-15 digits; nil otherwise.
        init?(argument: String?) {
            guard let raw = argument, let bar = raw.firstIndex(of: "|") else { return nil }
            let name = raw[..<bar].trimmingCharacters(in: .whitespacesAndNewlines)
            let phone = raw[raw.index(after: bar)...].trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty, PhoneNumber.e164(phone) != nil else { return nil }
            self.name = name
            self.phone = phone
        }
    }

    enum Screen: String, CaseIterable, Sendable {
        case onboarding, home, live, check, customer, settings, dayend, menu, order
        case mid, card, answer, waiting
        case liveRail = "live-rail"
        case liveOrder = "live-order"
        case liveLang = "live-lang"
    }

    var screen: Screen?
    var lang: Lang?
    var demo: String?
    var reset = false
    var step: OnboardingView.Step?
    var reply = false
    var scroll: String?
    var ticket = false
    var addCustomer: NewCustomer?
    var vpa: String?

    var isEmpty: Bool {
        screen == nil && lang == nil && demo == nil && !reset && step == nil && !reply && scroll == nil && !ticket && addCustomer == nil && vpa == nil
    }

    init(screen: Screen? = nil, lang: Lang? = nil, demo: String? = nil, reset: Bool = false, step: OnboardingView.Step? = nil, reply: Bool = false,
         scroll: String? = nil, ticket: Bool = false, addCustomer: NewCustomer? = nil, vpa: String? = nil) {
        self.screen = screen
        self.lang = lang
        self.demo = demo
        self.reset = reset
        self.step = step
        self.reply = reply
        self.scroll = scroll
        self.ticket = ticket
        self.addCustomer = addCustomer
        self.vpa = vpa
    }

    /// Reads `-Key value` pairs from the process arguments; anything unknown is ignored.
    init(arguments: [String]) {
        func value(_ key: String) -> String? {
            guard let i = arguments.firstIndex(of: "-" + key), i + 1 < arguments.count else { return nil }
            return arguments[i + 1]
        }
        func flag(_ key: String) -> Bool { ["1", "yes", "true"].contains(value(key)?.lowercased() ?? "") }
        self.init(screen: value("BKScreen").flatMap(Screen.init(rawValue:)),
                  lang: Lang(tag: value("BKLang")),
                  demo: value("BKDemo"),
                  reset: flag("BKReset"),
                  step: value("BKStep").flatMap(OnboardingView.Step.init(name:)),
                  reply: flag("BKReply"),
                  scroll: value("BKScroll"),
                  ticket: flag("BKTicket"),
                  addCustomer: NewCustomer(argument: value("BKAddCustomer")),
                  vpa: value("BKVPA").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { UPIPay.validVPA($0) ? $0 : nil })
    }
}

/// The one-time set-up the launch arguments ask for (v9l), kept apart from the screens so it is tested.
@MainActor
enum LaunchSetup {
    /// Adds the customer unless one already has the same phone number (as E.164 digits). Returns the customer added, or
    /// nil when there was one already (or the book is full).
    @discardableResult
    static func addCustomerOnce(name: String, nameDev: String?, phone: String, lang: Lang, ledger: Ledger) -> Customer? {
        guard let wanted = PhoneNumber.e164(phone) else { return nil }
        if ledger.customers().contains(where: { PhoneNumber.e164($0.phone) == wanted }) { return nil }
        return try? ledger.addCustomer(name: name, nameDev: nameDev, phone: phone, lang: lang)
    }
}

/// "Give Ramesh two kilos of rice on credit, 250 rupees", as a shopkeeper would say it in each language.
enum SampleSentence {
    static func text(_ lang: Lang) -> String {
        switch lang {
        case .hi: "रमेश को दो किलो चावल, 250 रुपये उधार"
        case .bn: "রমেশকে দুই কেজি চাল, 250 টাকা ধার"
        case .mr: "रमेशला दोन किलो तांदूळ, 250 रुपये उधार"
        case .te: "రమేష్‌కి రెండు కిలోల బియ్యం, 250 రూపాయలు అప్పు"
        case .ta: "ரமேஷுக்கு இரண்டு கிலோ அரிசி, 250 ரூபாய் கடன்"
        case .gu: "રમેશને બે કિલો ચોખા, 250 રૂપિયા ઉધાર"
        case .kn: "ರಮೇಶ್‌ಗೆ ಎರಡು ಕಿಲೋ ಅಕ್ಕಿ, 250 ರೂಪಾಯಿ ಸಾಲ"
        case .or: "ରମେଶକୁ ଦୁଇ କିଲୋ ଚାଉଳ, 250 ଟଙ୍କା ଉଧାର"
        case .ml: "രമേഷിന് രണ്ട് കിലോ അരി, 250 രൂപ കടം"
        case .pa: "ਰਮੇਸ਼ ਨੂੰ ਦੋ ਕਿਲੋ ਚੌਲ, 250 ਰੁਪਏ ਉਧਾਰ"
        case .en: "Ramesh, two kilos of rice, 250 rupees on credit"
        }
    }

    /// The same deal in the engine's command form, used when the engine does not read the sentence in full.
    static let command = "Ramesh ko do kilo chawal 250 udhaar"
}

/// "Table four, two masala dosa and something sweet", as a waiter would say it in each language: one dish with a count,
/// a table, and a vague ask the menu answers with sweets.
enum SampleOrder {
    static func text(_ lang: Lang) -> String {
        switch lang {
        case .hi: "टेबल चार दो मसाला डोसा और कुछ मीठा"
        case .bn: "চার নম্বর টেবিল দুটো মসলা দোসা আর কিছু মিষ্টি"
        case .mr: "टेबल चार दोन मसाला डोसा आणि काहीतरी गोड"
        case .te: "టేబుల్ నాలుగు రెండు మసాలా దోశ ఇంకా ఏదైనా స్వీట్"
        case .ta: "டேபிள் நான்கு ரெண்டு மசாலா தோசை அப்புறம் ஏதாவது இனிப்பு"
        case .gu: "ટેબલ ચાર બે મસાલા ઢોસા અને કંઈક ગળ્યું"
        case .kn: "ಟೇಬಲ್ ನಾಲ್ಕು ಎರಡು ಮಸಾಲೆ ದೋಸೆ ಮತ್ತೆ ಏನಾದರೂ ಸಿಹಿ"
        case .or: "ଟେବୁଲ ଚାରି ଦୁଇଟା ମସଲା ଦୋସା ଆଉ କିଛି ମିଠା"
        case .ml: "ടേബിൾ നാല് രണ്ട് മസാല ദോശ പിന്നെ എന്തെങ്കിലും മധുരം"
        case .pa: "ਟੇਬਲ ਚਾਰ ਦੋ ਮਸਾਲਾ ਡੋਸਾ ਤੇ ਕੁਝ ਮਿੱਠਾ"
        case .en: "table four, two masala dosa and something sweet"
        }
    }

    /// The same order in Hindi, used when the engine does not read the sentence.
    static let fallback = "टेबल चार दो मसाला डोसा और कुछ मीठा"
}

extension OnboardingView.Step {
    init?(name: String) {
        switch name.lowercased() {
        case "lang": self = .lang
        case "shop": self = .shop
        case "owner": self = .owner
        case "upi": self = .upi
        case "done": self = .done
        default: return nil
        }
    }
}

extension AppModel {
    /// Sets the app up as the launch arguments ask. Does nothing without them.
    func apply(_ o: LaunchOptions) {
        guard !o.isEmpty else { return }
        quiet = o.screen != nil
        if o.reset { startFresh() }
        if let l = o.lang {
            profile.language = l
            profile.fallbackLanguage = l
        }
        if let demo = o.demo { loadDemo(Business(rawValue: demo) ?? .kirana, announce: false) }
        applySetup(o)
        onboardingStart = o.step
        scrollAnchor = o.scroll
        guard let screen = o.screen else {
            ledger.save()
            return
        }
        profile.onboarded = screen != .onboarding
        ledger.save()
        switch screen {
        case .onboarding, .home: path = []
        case .settings: path = [.settings]
        case .dayend: path = [.dayEnd(lang)]
        case .customer:
            let all = ledger.customers()
            if let c = all.first(where: { $0.id == "c1" }) ?? all.first { path = [.customer(c.id)] }
        case .live: showSample(onCard: false)
        case .check: showSample(onCard: true)
        case .liveRail: showSample(onCard: false, pin: true)
        case .liveLang: showSample(onCard: false, probe: .bn)
        case .liveOrder: showSampleOrder(live: true)
        case .order: showSampleOrder(live: false)
        case .menu: path = [.menu]
        case .mid: showSample(onCard: false, upTo: 0.65)
        case .card: showSampleCard()
        case .waiting: showSampleCard(withWaiting: true)
        case .answer: showSampleAnswer()
        }
        if o.reply { showSampleReply() }
        if o.ticket { showSampleTicket() }
    }

    /// `-BKVPA` and `-BKAddCustomer` (v9l): idempotent, so a scheme can keep them. Nothing personal is logged.
    private func applySetup(_ o: LaunchOptions) {
        if let vpa = o.vpa, profile.vpa != vpa {
            profile.vpa = vpa
            blog("launch.vpa", .info, ["set": true])
        }
        guard let add = o.addCustomer else { return }
        let dev = engine.hasDevanagari(add.name)
        let added = LaunchSetup.addCustomerOnce(name: dev ? engine.latinName(add.name) : add.name, nameDev: dev ? add.name : nil,
                                                phone: add.phone, lang: lang, ledger: ledger)
        blog("launch.addCustomer", .info, ["added": added != nil, "customer": added?.id ?? ""])
    }

    /// The ticket that prints after saving the sample deal (nothing is written to the book).
    private func showSampleTicket() {
        guard let c = ledger.customer(id: "c1") ?? ledger.customers().first else { return }
        let cmd = readable(SampleSentence.text(lang))
        let items = cmd.items ?? []
        let note = items.map(\.label).joined(separator: ", ")
        ticket = Ticket(serial: ledger.entries().count + 1, kind: .credit, amount: 250, note: note,
                        cat: engine.categorize(type: .credit, items: items, note: note, raw: SampleSentence.command), at: .now,
                        customerId: c.id, dueAfter: c.balance + 250, shop: profile.shop, isNewCustomer: false)
    }

    /// The reply after saving the sample deal: "₹250 credit written for Ramesh Patil. Now due ₹…".
    private func showSampleReply() {
        guard let c = ledger.customer(id: "c1") ?? ledger.customers().first else { return }
        show(engine.savedReply(type: .credit, amount: 250, c.engine, lang) + " " + engine.nowDueReply(c.balance, lang), lang, speak: false)
    }

    /// The sample sentence on screen as if just spoken: on the live stage, streaming in a word at a time, or on the
    /// check card with the deal filled in. The microphone is never opened.
    private func showSample(onCard: Bool, pin: Bool = false, probe: Lang? = nil, upTo share: Double = 1) {
        let said = SampleSentence.text(lang)
        let words = said.split(separator: " ").map(String.init)
        let spoken = max(1, min(words.count, Int((Double(words.count) * share).rounded())))
        if onCard {
            let cmd = readable(said)
            let c = cmd.customer.flatMap { ledger.customer(id: $0.id) } ?? ledger.customer(id: "c1")
            var draft = EntryDraft(type: cmd.type ?? .credit, amount: cmd.amount ?? 250, customerId: c?.id, newName: c == nil ? "Ramesh" : nil,
                                   items: cmd.items ?? [], raw: said)
            draft.note = draft.items.map(\.label).joined(separator: ", ")
            draft.cat = engine.categorize(type: draft.type, items: draft.items, note: draft.note, raw: said)
            confirmation = .entry(draft)
            liveText = said
        }
        // The engine reads the sentence itself when it can; else the command form stands in, word for word in step,
        // so the stage fills in the same way in every language.
        let full = engine.sense(said, uiLang: lang)
        let own = full.amount != nil && full.customer != nil
        let command = SampleSentence.command.split(separator: " ").map(String.init)
        // Started a moment after launch, so the scene settling into the foreground cannot cancel the pretend listening.
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(600))
            guard let self else { return }
            self.listening = .listening
            guard !onCard else { return }
            self.syncBook()
            self.live.begin()
            for n in 1...spoken {
                try? await Task.sleep(for: .milliseconds(320))
                guard self.listening == .listening else { return }
                let heard = words.prefix(n).joined(separator: " ")
                let stand = command.prefix(max(1, n * command.count / words.count)).joined(separator: " ")
                self.liveText = heard
                self.live.interim(own ? heard : stand)
                self.sense = self.engine.settle(self.sense, own ? self.engine.sense(heard, uiLang: self.lang) : self.engine.sense(stand, uiLang: .hi))
            }
            // A chip tapped while speaking: the first suggestion is pinned (listening goes on).
            try? await Task.sleep(for: .milliseconds(400))
            if pin, self.listening == .listening, let first = self.live.top.first ?? self.live.bottom.first {
                self.live.toggle(first)
                // The pin reads the words again; where the engine reads only the command form, keep showing that.
                if !own {
                    self.sense = self.engine.sense(SampleSentence.command, uiLang: .hi, hints: self.live.hints, restaurant: false)
                }
            }
            // The language probe answers, unsure: the language being confirmed shows by the kind, nothing switches.
            if let probe, self.listening == .listening { self.live.langHeard(probe, prob: 0.6, ms: 2500) }
        }
    }

    /// The sample deal on the action card, read back in the top half, waiting for "haan" or a tap (v8: no countdown).
    /// `withWaiting`: a second deal, for another customer, put aside above it. Nothing is saved.
    private func showSampleCard(withWaiting: Bool = false) {
        let said = SampleSentence.text(lang)
        let cmd = readable(said)
        let c = cmd.customer.flatMap { ledger.customer(id: $0.id) } ?? ledger.customer(id: "c1")
        var draft = EntryDraft(type: cmd.type ?? .credit, amount: cmd.amount ?? 250, customerId: c?.id, newName: c == nil ? "Ramesh" : nil,
                               items: cmd.items ?? [], raw: said)
        draft.note = draft.items.map(\.label).joined(separator: ", ")
        draft.cat = engine.categorize(type: draft.type, items: draft.items, note: draft.note, raw: said)
        draft.firm = true
        if withWaiting, let other = ledger.customers().first(where: { $0.id != c?.id }) {
            waiting.park(.entry(EntryDraft(type: .payment, amount: 500, customerId: other.id, raw: "")))
        }
        confirmation = .entry(draft)
        autoSave.propose(complete: true, firm: true, now: .now)
        let who = c.map { DraftPerson(name: $0.name, nameDev: $0.nameDev, no: $0.no) } ?? DraftPerson(name: "Ramesh", nameDev: nil, no: nil)
        show(engine.entryQuestion(type: draft.type, amount: draft.amount ?? 250, who: who, isNew: c == nil, lang), lang, speak: false)
    }

    /// "Aaj kitni bikri hui?" answered from the book, large in the top half.
    private func showSampleAnswer() {
        let r = Self.periodRange("today")
        let tot = ledger.totals(from: r.from, to: r.to)
        post(Reply(text: engine.periodReply("today", credit: tot.credit, payment: tot.payment, count: tot.count, lang), lang: lang, sticky: true))
    }

    /// A spoken order in the restaurant demo: on the live stage word by word (`live`), or taken onto its ticket with the
    /// card for its vague ask ("kuch meetha").
    private func showSampleOrder(live streaming: Bool) {
        let said = SampleOrder.text(lang)
        var reading = orderReading(said, hints: Hints())
        let own = !reading.lines.isEmpty
        if !own { reading = orderReading(SampleOrder.fallback, hints: Hints()) }
        let words = said.split(separator: " ").map(String.init)
        let stand = SampleOrder.fallback.split(separator: " ").map(String.init)
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(600))
            guard let self else { return }
            guard streaming else {
                _ = await self.takeOrder(said, reading: reading, heardAs: nil, lang: self.lang)
                return
            }
            self.listening = .listening
            self.syncBook()
            self.live.begin()
            for n in 1...words.count {
                try? await Task.sleep(for: .milliseconds(320))
                guard self.listening == .listening else { return }
                let heard = words.prefix(n).joined(separator: " ")
                self.liveText = heard
                let text = own ? heard : stand.prefix(max(1, n * stand.count / words.count)).joined(separator: " ")
                self.live.interim(text)
                self.readLive(text)
            }
        }
    }

    /// The command the sample sentence reads as, or the command form's when the engine does not read it in full.
    private func readable(_ said: String) -> Command {
        let cmd = engine.interpret(said, uiLang: lang)
        if cmd.intent == .entry, cmd.amount != nil, cmd.customer != nil { return cmd }
        return engine.interpret(SampleSentence.command, uiLang: .hi)
    }
}
