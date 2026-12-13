import SwiftUI

/// First launch, by voice (docs/CONTRACTS-v8.md). The app asks and then listens by itself; the owner just answers. The
/// first answer's language becomes the app's (the language question comes only when that is unclear). The shop's name,
/// the owner's name, then a UPI ID or phone number ("later" is fine). Each answer is read back in one line and set-up
/// moves on; "nahi" goes back to it, "baad mein" skips. The same calm two halves as home: the question on top, the answer
/// heard as a card below. The big keyboard key is a fallback; nothing needs it. SetupFlow holds the turns.
struct OnboardingView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var flow: SetupFlow
    @State private var typing = false
    @State private var typed = ""
    /// The next turn listens without asking aloud first (typing was put away, or the answer cue was tapped).
    @State private var silentTurn = false
    @FocusState private var fieldFocused: Bool

    enum Step: Int, CaseIterable, Sendable { case lang, shop, owner, upi, done }

    /// - languageSettled: the owner chose a language before (set-up again), so no answer switches it.
    init(start: Step = .shop, languageSettled: Bool = false) {
        _flow = State(initialValue: SetupFlow(start: start, languageSettled: languageSettled))
    }

    var body: some View {
        let lang = model.lang
        VStack(spacing: 0) {
            topBar(lang)
            GeometryReader { geo in
                let top = (geo.size.height * 0.46).rounded()
                VStack(spacing: 0) {
                    questionHalf(lang)
                        .frame(height: top)
                    answerHalf(lang)
                        .frame(height: max(0, geo.size.height - top))
                }
            }
            if !typing && flow.phase != .done {
                bottomBar(lang)
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: flow.phase)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.2), value: typing)
        .task(id: flow.turn) { await runTurn() }
    }

    // MARK: - The top half: where set-up is, and the question

    /// A dot per question, and "Later" for everything.
    private func topBar(_ lang: Lang) -> some View {
        HStack(alignment: .center) {
            HStack(spacing: 6) {
                ForEach(SetupFlow.questions, id: \.self) { s in
                    Circle()
                        .fill(dotFilled(s) ? Theme.accent : Theme.line)
                        .frame(width: 10, height: 10)
                }
            }
            .accessibilityHidden(true)
            Spacer(minLength: 16)
            if flow.phase != .done {
                Button { finish() } label: {
                    Text(verbatim: L10n.t(.obSkipAll, lang)).padding(.vertical, 10).padding(.leading, 12)
                }
                .font(.headline)
                .foregroundStyle(Theme.inkSoft)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 6)
    }

    private func dotFilled(_ s: Step) -> Bool {
        guard let step = flow.step else { return true }
        if flow.history.contains(s) { return true }
        return step == s
    }

    /// The question, never shrunk or cut, with what the app is doing above it.
    private func questionHalf(_ lang: Lang) -> some View {
        VStack(spacing: 14) {
            status(lang)
            Spacer(minLength: 0)
            if flow.step == .shop && flow.history.isEmpty {
                Text(verbatim: L10n.t(.obWelcome, lang))
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Theme.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(verbatim: headline(lang))
                .font(.title.weight(.bold))
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .contentTransition(.opacity)
            if flow.badUpi {
                Text(verbatim: L10n.t(.obUpiBad, lang))
                    .font(.headline)
                    .foregroundStyle(Theme.credit)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .multilineTextAlignment(.center)
        .lineSpacing(lang.extraLineSpacing)
        .padding(.horizontal, 24)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// Listening, working, or nothing (while the app speaks the question).
    private func status(_ lang: Lang) -> some View {
        let listening = model.listening == .listening
        let thinking = model.listening == .thinking
        return HStack(spacing: 10) {
            Image(systemName: listening || thinking ? "waveform" : "mic.fill")
                .symbolEffect(.variableColor.iterative, options: .repeating, isActive: listening && !reduceMotion)
            Text(verbatim: listening ? L10n.t(.listening, lang) : thinking ? L10n.t(.thinking, lang) : " ")
                .lineLimit(1)
        }
        .font(.headline)
        .foregroundStyle(listening ? Theme.accent : Theme.inkSoft)
        .opacity(listening || thinking ? 1 : 0.35)
        .frame(height: 36)
        .accessibilityHidden(true)
    }

    // MARK: - The bottom half: the answer heard, as a card

    @ViewBuilder
    private func answerHalf(_ lang: Lang) -> some View {
        ZStack {
            if typing {
                typingCard(lang).transition(.opacity)
            } else {
                switch flow.phase {
                case .asking(.lang, _):
                    languageGrid(lang).transition(.opacity)
                case .asking:
                    hearingCue(lang).transition(.opacity)
                case .heard(let step, let value):
                    answerCard(step, value, lang).transition(.opacity)
                case .skipped:
                    Text(verbatim: L10n.t(.obLater, lang))
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(Theme.inkSoft)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .transition(.opacity)
                case .done:
                    doneHalf(lang).transition(.opacity)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.surface.ignoresSafeArea(edges: typing ? Edge.Set() : .bottom))
        .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
    }

    /// While asking: the words coming in (on a card with a dashed edge), a quiet "listening", or (when the app is not
    /// listening) a big target to answer by voice.
    @ViewBuilder
    private func hearingCue(_ lang: Lang) -> some View {
        let listening = model.listening == .listening
        let words = model.liveText.trimmingCharacters(in: .whitespacesAndNewlines)
        VStack(spacing: 14) {
            if listening && !words.isEmpty {
                Text(verbatim: words)
                    .font(.system(size: 30, weight: .bold, design: .rounded))
                    .foregroundStyle(Theme.ink.opacity(0.7))
                    .multilineTextAlignment(.center)
                    .lineLimit(3)
                    .minimumScaleFactor(0.6)
                    .padding(20)
                    .frame(maxWidth: .infinity, minHeight: 120)
                    .background { TicketShape().fill(Theme.paper) }
                    .overlay { TicketShape().stroke(Theme.accent.opacity(0.5), style: StrokeStyle(lineWidth: 2, dash: [8, 6])) }
                    .padding(.horizontal, 20)
            } else if listening || model.listening == .thinking {
                Image(systemName: "waveform")
                    .font(.system(size: 44, weight: .semibold))
                    .foregroundStyle(Theme.accent.opacity(0.6))
                    .symbolEffect(.variableColor.iterative, options: .repeating, isActive: listening && !reduceMotion)
            } else {
                Button { listenNow() } label: {
                    VStack(spacing: 12) {
                        Image(systemName: "mic.fill").font(.system(size: 44, weight: .bold))
                        Text(verbatim: L10n.t(.obTapToAnswer, lang))
                            .font(.title3.weight(.bold))
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(Theme.accent)
                    .padding(24)
                    .frame(maxWidth: .infinity, minHeight: 140)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressStyle())
                .accessibilityLabel(Text(verbatim: L10n.t(.obTapToAnswer, lang)))
            }
            if !flow.history.isEmpty {
                Text(verbatim: L10n.t(.obRedoHint, lang))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.inkSoft)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 24)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// The answer as heard, read back: what it is, and the value, large.
    private func answerCard(_ step: Step, _ value: String, _ lang: Lang) -> some View {
        VStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: label(step, value, lang))
                    .font(.headline)
                    .foregroundStyle(Theme.inkSoft)
                Text(verbatim: value)
                    .font(.system(size: 32, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                    .minimumScaleFactor(0.6)
            }
            .padding(.leading, 34)
            .padding(.trailing, 20)
            .padding(.vertical, 20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background { TicketShape().fill(Theme.paper).shadow(color: .black.opacity(0.14), radius: 8, y: 3) }
            .overlay(alignment: .leading) {
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(Theme.accent)
                    .frame(width: 6)
                    .padding(.vertical, 18)
                    .padding(.leading, 18)
            }
            .padding(.horizontal, 20)
            .accessibilityElement(children: .combine)
            Text(verbatim: L10n.t(.obRedoHint, lang))
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.inkSoft)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 24)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// Asked only when the first answer's language was unclear: the eleven languages, each in its own script (or say one).
    private func languageGrid(_ lang: Lang) -> some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 10)], spacing: 10) {
                ForEach(Lang.allCases) { l in
                    Button {
                        model.play(.tick)
                        apply(flow.choose(l))
                    } label: {
                        Text(verbatim: l.nativeName)
                            .font(.title3.weight(.bold))
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.vertical, 12)
                            .padding(.horizontal, 6)
                            .frame(maxWidth: .infinity, minHeight: 60)
                            .foregroundStyle(l == lang ? Theme.onAccent : Theme.ink)
                            .background(RoundedRectangle(cornerRadius: 16).fill(l == lang ? Theme.accent : Theme.paper))
                    }
                    .buttonStyle(PunchStyle())
                    .accessibilityLabel(Text(verbatim: l == .en ? l.nativeName : "\(l.nativeName), \(l.englishName)"))
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
        }
        .scrollBounceBehavior(.basedOnSize)
    }

    private func typingCard(_ lang: Lang) -> some View {
        VStack(spacing: 12) {
            HStack(spacing: 10) {
                TextField(text: $typed) { Text(verbatim: question(flow.step ?? .shop, lang)) }
                    .font(.title2)
                    .textInputAutocapitalization(flow.step == .upi ? .never : .words)
                    .keyboardType(flow.step == .upi ? .emailAddress : .default)
                    .autocorrectionDisabled()
                    .focused($fieldFocused)
                    .padding(14)
                    .background(RoundedRectangle(cornerRadius: 14).fill(Theme.paper))
                    .onSubmit { submitTyped() }
                Button { stopTyping() } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 18, weight: .heavy))
                        .foregroundStyle(Theme.ink)
                        .frame(width: 56, height: 56)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PunchStyle())
                .accessibilityLabel(Text(verbatim: L10n.t(.cancel, lang)))
            }
            Button { submitTyped() } label: {
                Text(verbatim: L10n.t(.obOk, lang)).frame(maxWidth: .infinity).padding(.vertical, 6)
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.accent)
            .font(.title3.weight(.bold))
            Spacer(minLength: 0)
        }
        .padding(20)
    }

    private func doneHalf(_ lang: Lang) -> some View {
        VStack(spacing: 0) {
            MorphGreeting(startLang: lang.rawValue)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .frame(minHeight: 100)
            Button { finish() } label: {
                Image(systemName: "checkmark").font(.system(size: 56, weight: .heavy))
                    .foregroundStyle(Theme.onAccent)
                    .frame(maxWidth: .infinity, minHeight: 140)
                    .background(Theme.accent.ignoresSafeArea(edges: .bottom))
                    .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(Text(verbatim: L10n.t(.obOk, lang)))
        }
    }

    /// The fallbacks: type the answer (a big keyboard key, picture and word), or skip the question.
    private func bottomBar(_ lang: Lang) -> some View {
        HStack(spacing: 12) {
            Button { startTyping() } label: {
                HStack(spacing: 12) {
                    Image(systemName: "keyboard").font(.system(size: 30, weight: .semibold))
                    FitLabel(text: L10n.t(.obType, lang), font: .title3.weight(.bold), smaller: .headline.weight(.bold))
                }
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity, minHeight: 72)
                .padding(.horizontal, 12)
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.paper))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.line, lineWidth: 1.5))
                .contentShape(Rectangle())
            }
            .buttonStyle(PunchStyle())
            .accessibilityLabel(Text(verbatim: L10n.t(.obType, lang)))
            Button { flow.skipTapped() } label: {
                FitLabel(text: L10n.t(.obSkip, lang), font: .title3.weight(.bold), smaller: .headline.weight(.bold))
                    .foregroundStyle(Theme.inkSoft)
                    .frame(minWidth: 96, minHeight: 72)
                    .padding(.horizontal, 12)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.line, lineWidth: 1.5))
                    .contentShape(Rectangle())
            }
            .buttonStyle(PunchStyle())
            .fixedSize(horizontal: true, vertical: false)
            .disabled(!flow.isAsking)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(Theme.surface.ignoresSafeArea(edges: .bottom))
    }

    // MARK: - Words

    private func question(_ step: Step, _ lang: Lang) -> String {
        switch step {
        case .lang: L10n.t(.obLang, lang)
        case .shop: L10n.t(.obShop, lang)
        case .owner: L10n.t(.obOwner, lang)
        case .upi: L10n.t(.obUpiAsk, lang)
        case .done: L10n.t(.obDone, lang)
        }
    }

    /// The big line on top: the question being asked, or (after an answer) the question it answered.
    private func headline(_ lang: Lang) -> String {
        guard let step = flow.step else { return L10n.t(.obDone, lang) }
        return question(step, lang)
    }

    /// What an answer is, on its card.
    private func label(_ step: Step, _ value: String, _ lang: Lang) -> String {
        switch step {
        case .shop: L10n.t(.shopName, lang)
        case .owner: L10n.t(.ownerName, lang)
        case .upi: Onboarding.upi(value) != nil ? L10n.t(.upiId, lang) : L10n.t(.shopPhone, lang)
        case .lang, .done: L10n.t(.language, lang)
        }
    }

    /// The one line that reads an answer back.
    private func readBack(_ step: Step, _ value: String, _ lang: Lang) -> String {
        switch step {
        case .shop: String(format: L10n.t(.obHeardShop, lang), value)
        case .owner: String(format: L10n.t(.obHeardOwner, lang), value)
        case .upi: String(format: L10n.t(Onboarding.upi(value) != nil ? .obHeardUpi : .obHeardPhone, lang), value)
        case .lang, .done: value
        }
    }

    // MARK: - The turns

    /// One turn of set-up: ask then listen, read an answer back, say "later", or finish.
    private func runTurn() async {
        let lang = model.lang
        switch flow.phase {
        case .asking(let step, let again):
            guard !typing else { return }
            // The microphone and speech recognition are asked for before the first question, so the system sheets never
            // land on top of an answer (v9).
            if !model.quiet && !SpeechService.permissionsAnswered {
                _ = await model.speech.requestPermissions()
                guard !Task.isCancelled else { return }
            }
            let quietly = silentTurn
            silentTurn = false
            if !quietly {
                // A beat, then the question once.
                try? await Task.sleep(for: .milliseconds(400))
                guard !Task.isCancelled else { return }
                let welcome = step == .shop && flow.history.isEmpty && !again
                await speak(welcome ? L10n.t(.obWelcome, lang) + " " + question(step, lang) : question(step, lang), lang)
            }
            guard !Task.isCancelled, !typing, !model.quiet else { return }
            let started = ContinuousClock.now
            let heard = await listen()
            guard !Task.isCancelled, !typing else { return }
            // Nothing could listen (no microphone, no recognizer): the keyboard instead of a loop of questions.
            if heard.text.isEmpty && ContinuousClock.now - started < .seconds(1) {
                startTyping()
                return
            }
            apply(flow.hear(answer(from: heard)))
        case .heard(let step, let value):
            await speak(readBack(step, value, model.lang), model.lang)
            guard !Task.isCancelled else { return }
            try? await Task.sleep(for: .milliseconds(model.quiet ? 0 : 300))
            guard !Task.isCancelled, !model.quiet else { return }
            flow.advance()
        case .skipped:
            await speak(L10n.t(.obLater, lang), lang)
            guard !Task.isCancelled, !model.quiet else { return }
            flow.advance()
        case .done:
            await speak(L10n.t(.obDone, lang), lang)
            guard !Task.isCancelled, !model.quiet else { return }
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled else { return }
            finish()
        }
    }

    /// Speaks a line (unless replies are text only, or screenshots are being taken); stops if the turn is left.
    private func speak(_ line: String, _ lang: Lang) async {
        let m = model
        guard m.profile.speak, !m.quiet else { return }
        await withTaskCancellationHandler {
            await m.speaker.say(line, lang: lang)
        } onCancel: {
            Task { @MainActor in m.speaker.stop() }
        }
    }

    /// Listens for one answer (8 s of silence returns nothing); stops listening if the turn is left.
    private func listen() async -> Spoken {
        let m = model
        return await withTaskCancellationHandler {
            await m.listenOnce()
        } onCancel: {
            Task { @MainActor in await m.cancelListening() }
        }
    }

    /// The words as an answer, with the language they were spoken in when that is clear.
    private func answer(from heard: Spoken) -> SetupFlow.Answer {
        let text = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return SetupFlow.Answer(text: "") }
        // The words decide the language only when the engine reads the same with either fallback.
        let a = model.engine.detectLang(text, fallback: .hi), b = model.engine.detectLang(text, fallback: .en)
        var pick = LangPick.from(text: text, aiLang: heard.heardLang, aiProb: heard.prob, wordLang: a == b ? a : nil)
        // v9b: the language AI listening detected in the first answer sets the app's language.
        if case .unsure = pick, let l = heard.heardLang { pick = .sure(l) }
        return SetupFlow.Answer(text: text, language: pick)
    }

    private func apply(_ effects: [SetupFlow.Effect]) {
        guard !effects.isEmpty else { return }
        for e in effects {
            switch e {
            case .store(let step, let value): store(step, value)
            case .clear(let step): store(step, "")
            case .language(let l):
                model.profile.language = l
                model.profile.fallbackLanguage = l
            }
        }
        model.ledger.save()
    }

    private func store(_ step: Step, _ value: String) {
        switch step {
        case .shop: model.profile.shop = value
        case .owner: model.profile.owner = value
        case .upi:
            if value.isEmpty {
                model.profile.vpa = ""
                model.profile.phone = ""
            } else if let upi = Onboarding.upi(value) {
                model.profile.vpa = upi
            } else if let phone = Onboarding.phone(value) {
                model.profile.phone = phone
            }
        case .lang, .done: break
        }
    }

    private func current(_ step: Step?) -> String {
        switch step {
        case .shop?: model.profile.shop
        case .owner?: model.profile.owner
        case .upi?: model.profile.vpa.isEmpty ? model.profile.phone : model.profile.vpa
        default: ""
        }
    }

    // MARK: - Fallbacks

    /// The answer cue was tapped (the app was not listening): listen now, without asking again.
    private func listenNow() {
        guard flow.isAsking, model.listening == .idle else { return }
        model.speaker.stop()
        silentTurn = true
        flow.reask()
    }

    private func startTyping() {
        let m = model
        m.speaker.stop()
        typed = current(flow.step)
        typing = true
        fieldFocused = true
        if m.listening != .idle { Task { await m.cancelListening() } }
    }

    private func stopTyping() {
        typing = false
        fieldFocused = false
        silentTurn = true
        flow.reask()
    }

    private func submitTyped() {
        let text = typed
        typing = false
        fieldFocused = false
        if flow.step == .lang, let l = Onboarding.language(in: text) {
            apply(flow.choose(l))
            return
        }
        let before = flow.turn
        apply(flow.hear(SetupFlow.Answer(text: text, typed: true)))
        // Nothing taken (an empty answer): listen again, quietly.
        if flow.turn == before {
            silentTurn = true
            flow.reask()
        }
    }

    private func finish() {
        let m = model
        m.speaker.stop()
        if m.listening != .idle { Task { await m.cancelListening() } }
        if m.profile.defaultLang.isEmpty { m.profile.fallbackLanguage = m.profile.language }
        m.finishOnboarding()
    }
}

/// Reading spoken answers during set-up.
enum Onboarding {
    /// A language named anywhere in what was said, in any script: "Tamil", "தமிழ்", "तमिल", "bangla", "বাংলা",
    /// "इंग्लिश", "ஆங்கிலம்" … nil when no language is named.
    static func language(in text: String) -> Lang? {
        let said = fold(text)
        for (lang, names) in languageNames where names.contains(where: { said.contains(fold($0)) }) { return lang }
        return nil
    }

    /// Each language's name as people say or write it: in English letters, in Devanagari (as a Hindi recognizer
    /// writes it), in its own script and in the other Indian scripts. Earlier languages win when two are named,
    /// so Hindi, the default, comes last.
    static let languageNames: [(Lang, [String])] = [
        (.mr, ["marathi", "मराठी", "মারাঠি", "மராத்தி", "మరాఠీ", "ಮರಾಠಿ", "മറാഠി", "મરાઠી", "ਮਰਾਠੀ", "ମରାଠୀ"]),
        (.bn, ["bengali", "bangla", "bangali", "बंगाली", "बांग्ला", "बंगला", "বাংলা", "বাঙালি", "বাঙ্গালী", "பெங்காலி", "బెంగాలీ", "ಬಂಗಾಳಿ",
               "ബംഗാളി", "બંગાળી", "ਬੰਗਾਲੀ", "ବଙ୍ଗଳା", "ବଙ୍ଗାଳୀ"]),
        (.te, ["telugu", "तेलुगु", "तेलुगू", "तेलगू", "తెలుగు", "তেলুগু", "தெலுங்கு", "ತೆಲುಗು", "തെലുങ്ക്", "તેલુગુ", "ਤੇਲਗੂ", "ତେଲୁଗୁ"]),
        (.ta, ["tamil", "तमिल", "தமிழ்", "তামিল", "తమిళ", "ತಮಿಳು", "തമിഴ്", "તમિલ", "ਤਮਿਲ", "ତାମିଲ"]),
        (.gu, ["gujarati", "gujrati", "गुजराती", "ગુજરાતી", "গুজরাটি", "குஜராத்தி", "గుజరాతీ", "ಗುಜರಾತಿ", "ഗുജറാത്തി", "ਗੁਜਰਾਤੀ", "ଗୁଜୁରାଟୀ"]),
        (.kn, ["kannada", "कन्नड़", "कन्नड", "ಕನ್ನಡ", "কন্নড়", "கன்னடம்", "కన్నడ", "കന്നഡ", "કન્નડ", "ਕੰਨੜ", "କନ୍ନଡ"]),
        (.or, ["odia", "oriya", "odiya", "उड़िया", "ओड़िया", "ओडिया", "ଓଡ଼ିଆ", "ওড়িয়া", "ஒடியா", "ఒడియా", "ಒಡಿಯಾ", "ഒഡിയ", "ઓડિયા", "ਉੜੀਆ"]),
        (.ml, ["malayalam", "मलयालम", "മലയാളം", "মালায়ালম", "மலையாளம்", "మలయాళం", "ಮಲಯಾಳಂ", "મલયાલમ", "ਮਲਿਆਲਮ", "ମାଲାୟାଲମ"]),
        (.pa, ["punjabi", "panjabi", "पंजाबी", "ਪੰਜਾਬੀ", "পাঞ্জাবি", "பஞ்சாபி", "పంజాబీ", "ಪಂಜಾಬಿ", "പഞ്ചാബി", "પંજાબી", "ପଞ୍ଜାବୀ"]),
        (.en, ["english", "inglish", "angrezi", "angreji", "इंग्लिश", "अंग्रेजी", "अंग्रेज़ी", "इंग्रजी", "ইংরেজি", "ইংলিশ", "ஆங்கிலம்", "இங்கிலீஷ்",
               "ఇంగ్లీష్", "ఆంగ్లం", "ಇಂಗ್ಲಿಷ್", "ഇംഗ്ലീഷ്", "અંગ્રેજી", "ઇંગ્લિશ", "ਅੰਗਰੇਜ਼ੀ", "ਇੰਗਲਿਸ਼", "ଇଂରାଜୀ"]),
        (.hi, ["hindi", "हिंदी", "हिन्दी", "হিন্দি", "இந்தி", "ஹிந்தி", "హిందీ", "ಹಿಂದಿ", "ഹിന്ദി", "હિન્દી", "હિંદી", "ਹਿੰਦੀ", "ହିନ୍ଦୀ"]),
    ]

    /// Lower case and canonically decomposed, so "ଡ଼" typed one way matches "ଡ଼" spoken the other.
    private static func fold(_ s: String) -> String { s.lowercased().decomposedStringWithCanonicalMapping }

    /// Drops the frame around a name: "मेरी दुकान का नाम गणेश किराना है" -> "गणेश किराना".
    static func clean(_ text: String, step: OnboardingView.Step) -> String {
        var s = text.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        let leads = ["मेरी दुकान का नाम", "दुकान का नाम", "मेरा नाम", "माझ्या दुकानाचे नाव", "दुकानाचे नाव", "माझे नाव", "my shop is called", "my shop is",
                     "shop name is", "the shop is", "my name is", "i am", "it is", "मैं", "मी", "नाम", "नाव"]
        let tails = ["है", "हैं", "आहे", "जी", "ji"]
        for lead in leads where s.lowercased().hasPrefix(lead.lowercased()) {
            s = String(s.dropFirst(lead.count)).trimmingCharacters(in: .whitespaces)
            break
        }
        for tail in tails where s.lowercased().hasSuffix(" " + tail.lowercased()) {
            s = String(s.dropLast(tail.count)).trimmingCharacters(in: .whitespaces)
        }
        if step == .upi { return s }
        return s.split(separator: " ").map { w in w.prefix(1).uppercased() + w.dropFirst() }.joined(separator: " ")
    }

    /// "98765 43210", "+91 98765-43210", "मेरा नंबर ९८७६५४३२१०": an Indian mobile number as its 10 digits, or nil.
    static func phone(_ text: String) -> String? {
        let digits: [Int] = text.compactMap { $0.isNumber ? $0.wholeNumberValue : nil }
        var d = digits.filter { (0...9).contains($0) }.map { String($0) }.joined()
        if d.count == 12, d.hasPrefix("91") { d = String(d.dropFirst(2)) } else if d.count == 11, d.hasPrefix("0") { d = String(d.dropFirst()) }
        guard d.count == 10, let first = d.first, "6789".contains(first) else { return nil }
        return d
    }

    /// "ramesh at the rate okaxis" / "रमेश एट ओकेएक्सिस" are spoken; a UPI ID is typed. Returns nil if it isn't one.
    static func upi(_ text: String) -> String? {
        var s = " " + text.lowercased() + " "
        for word in [" at the rate of ", " at the rate ", " at rate ", " एट द रेट ", " ऐट द रेट ", " एट ", " ऐट ", " at "] { s = s.replacingOccurrences(of: word, with: "@") }
        s = s.replacingOccurrences(of: " dot ", with: ".").replacingOccurrences(of: " डॉट ", with: ".")
        s = s.filter { !$0.isWhitespace }
        guard s.range(of: "^[a-z0-9.\\-_]{2,256}@[a-z][a-z0-9.\\-]{1,63}$", options: .regularExpression) != nil else { return nil }
        return s
    }
}
