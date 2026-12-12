import SwiftUI

/// First launch: the app asks for the business details by talking. Language, shop name, owner's name, UPI ID or phone.
/// Every step can be skipped, typed instead, or answered by voice; the whole lower screen is the answer button.
struct OnboardingView: View {
    @Environment(AppModel.self) private var model
    @State private var step: Step
    @State private var answer = ""
    @State private var typing = false
    @State private var typed = ""
    @State private var problem: String?
    @FocusState private var fieldFocused: Bool

    enum Step: Int, CaseIterable, Sendable { case lang, shop, owner, upi, done }

    init(start: Step = .lang) {
        _step = State(initialValue: start)
    }

    var body: some View {
        let lang = model.lang
        VStack(spacing: 0) {
            HStack {
                HStack(spacing: 6) {
                    ForEach(Step.allCases.dropLast(), id: \.self) { s in
                        Circle().fill(s.rawValue <= step.rawValue ? Theme.accent : Theme.line).frame(width: 10, height: 10)
                    }
                }
                .accessibilityHidden(true)
                Spacer()
                if step != .done {
                    Button(L10n.t(.obSkipAll, lang)) { finish() }
                        .font(.headline)
                        .foregroundStyle(Theme.inkSoft)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)

            VStack(spacing: 14) {
                if step == .lang {
                    Text(verbatim: L10n.t(.obWelcome, lang)).font(.title3.weight(.semibold)).foregroundStyle(Theme.inkSoft)
                }
                Text(verbatim: question(lang))
                    .font(.largeTitle.weight(.bold))
                    .foregroundStyle(Theme.ink)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.6)
                if let problem {
                    Text(verbatim: problem).font(.headline).foregroundStyle(Theme.credit).multilineTextAlignment(.center)
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 28)
            .frame(maxWidth: .infinity)

            if step == .lang {
                // Eleven languages: a grid that scrolls when the type is large, so the answer button stays in reach.
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 10)], spacing: 10) {
                        ForEach(Lang.allCases) { l in
                            Button {
                                model.play(.tick)
                                choose(l)
                            } label: {
                                Text(verbatim: l.nativeName)
                                    .font(.title3.weight(.bold))
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.7)
                                    .frame(maxWidth: .infinity, minHeight: 58)
                                    .foregroundStyle(l == lang ? Theme.onAccent : Theme.ink)
                                    .background(RoundedRectangle(cornerRadius: 16).fill(l == lang ? Theme.accent : Theme.paper))
                            }
                            .buttonStyle(PunchStyle())
                            .accessibilityLabel(Text(verbatim: l == .en ? l.nativeName : "\(l.nativeName), \(l.englishName)"))
                        }
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 16)
                }
                .scrollBounceBehavior(.basedOnSize)
            }

            if step == .done {
                Spacer()
                MorphGreeting(startLang: lang.rawValue).frame(height: 180)
                Spacer()
                Button { finish() } label: {
                    Image(systemName: "checkmark").font(.system(size: 64, weight: .heavy))
                        .foregroundStyle(Theme.onAccent)
                        .frame(maxWidth: .infinity, minHeight: 220)
                        .background(Theme.accent)
                }
                .buttonStyle(PunchStyle())
                .accessibilityLabel(Text(verbatim: L10n.t(.obOk, lang)))
            } else if !answer.isEmpty {
                Spacer()
                Text(verbatim: answer)
                    .font(.system(size: 34, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.accent)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
                Spacer()
                halves(lang)
            } else if typing {
                VStack(spacing: 12) {
                    TextField(text: $typed) { Text(verbatim: question(lang)) }
                        .font(.title2)
                        .textInputAutocapitalization(step == .upi ? .never : .words)
                        .keyboardType(step == .upi ? .emailAddress : .default)
                        .autocorrectionDisabled()
                        .focused($fieldFocused)
                        .padding(14)
                        .background(RoundedRectangle(cornerRadius: 14).fill(Theme.paper))
                        .onSubmit { accept(typed) }
                    Button(L10n.t(.obOk, lang)) { accept(typed) }
                        .buttonStyle(.borderedProminent)
                        .tint(Theme.accent)
                        .font(.title3.weight(.bold))
                }
                .padding(24)
                Spacer()
            } else {
                Spacer(minLength: 12)
                // the answer button: the whole lower screen
                Button { Task { await listen() } } label: {
                    VStack(spacing: 14) {
                        Image(systemName: model.listening == .listening ? "waveform" : "mic.fill")
                            .font(.system(size: 54, weight: .bold))
                            .symbolEffect(.variableColor.iterative, options: .repeating, isActive: model.listening == .listening)
                        Text(verbatim: model.listening == .listening ? (model.liveText.isEmpty ? L10n.t(.listening, lang) : model.liveText) : L10n.t(.obTapToAnswer, lang))
                            .font(.title2.weight(.bold))
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 20)
                    }
                    .foregroundStyle(Theme.onAccent)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .frame(minHeight: 240)
                    .background(Theme.accent)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PunchStyle())
                .accessibilityLabel(Text(verbatim: L10n.t(.obTapToAnswer, lang)))
                HStack(spacing: 0) {
                    Button(L10n.t(.obType, lang)) { typing = true; typed = current; fieldFocused = true }
                        .frame(maxWidth: .infinity, minHeight: 56)
                    if step != .lang {
                        Button(L10n.t(.obSkip, lang)) { next() }
                            .frame(maxWidth: .infinity, minHeight: 56)
                    }
                }
                .font(.headline)
                .foregroundStyle(Theme.ink)
                .background(Theme.surface)
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .task(id: step) { await ask() }
    }

    private func halves(_ lang: Lang) -> some View {
        HStack(spacing: 0) {
            Button { model.play(.no); answer = ""; problem = nil } label: {
                VStack(spacing: 8) {
                    Image(systemName: "arrow.counterclockwise").font(.system(size: 44, weight: .heavy))
                    Text(verbatim: L10n.t(.obAgain, lang)).font(.title3.weight(.bold))
                }
                .foregroundStyle(Theme.ink).frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.surface).contentShape(Rectangle())
            }
            .buttonStyle(PunchStyle())
            Button { model.play(.punch); accept(answer) } label: {
                VStack(spacing: 8) {
                    Image(systemName: "checkmark").font(.system(size: 44, weight: .heavy))
                    Text(verbatim: L10n.t(.obOk, lang)).font(.title3.weight(.bold))
                }
                .foregroundStyle(Theme.onAccent).frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.accent).contentShape(Rectangle())
            }
            .buttonStyle(PunchStyle())
        }
        .frame(height: 220)
    }

    private func question(_ lang: Lang) -> String {
        switch step {
        case .lang: L10n.t(.obLang, lang)
        case .shop: L10n.t(.obShop, lang)
        case .owner: L10n.t(.obOwner, lang)
        case .upi: L10n.t(.obUpi, lang)
        case .done: L10n.t(.obDone, lang)
        }
    }

    private var current: String {
        switch step {
        case .shop: model.profile.shop
        case .owner: model.profile.owner
        case .upi: model.profile.vpa
        default: ""
        }
    }

    private func ask() async {
        answer = ""
        typing = false
        problem = nil
        let lang = model.lang
        let line = step == .lang ? L10n.t(.obWelcome, lang) + " " + question(lang) : question(lang)
        if model.profile.speak && !model.quiet { await model.speaker.say(line, lang: lang) }
    }

    private func listen() async {
        if model.listening == .listening { await model.finishListening(); return }
        let heard = await model.listenOnce()
        guard !heard.text.isEmpty else { return }
        if step == .lang {
            // A language named ("Tamil", "தமிழ்", "बांग्ला"), else the language it was said in.
            choose(Onboarding.language(in: heard.text) ?? heard.lang ?? Lang.distinctScript(of: heard.text)
                ?? model.engine.detectLang(heard.text, fallback: model.lang))
        } else {
            answer = Onboarding.clean(heard.text, step: step)
        }
    }

    private func choose(_ l: Lang) {
        model.profile.language = l
        model.profile.fallbackLanguage = l
        model.ledger.save()
        next()
    }

    private func accept(_ text: String) {
        let value = Onboarding.clean(text, step: step)
        switch step {
        case .shop: model.profile.shop = value
        case .owner: model.profile.owner = value
        case .upi:
            // A UPI ID, or the shop's phone number (it signs reminders), as the web app's set-up takes either.
            if let upi = Onboarding.upi(value) { model.profile.vpa = upi }
            else if let phone = Onboarding.phone(value) { model.profile.phone = phone }
            else { problem = L10n.t(.obUpiBad, model.lang); answer = ""; return }
        default: break
        }
        model.ledger.save()
        fieldFocused = false
        next()
    }

    private func next() {
        guard let n = Step(rawValue: step.rawValue + 1) else { return finish() }
        step = n
    }

    private func finish() {
        model.speaker.stop()
        model.finishOnboarding()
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
