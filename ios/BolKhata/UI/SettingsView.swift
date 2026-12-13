import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var speech: [Lang: SpeechStatus] = [:]
    @State private var installing: Set<Lang> = []
    @State private var exporting = false
    @State private var exportDoc = BackupDocument(data: Data())
    @State private var importing = false
    @State private var pendingImport: Backup.Parsed?
    @State private var confirmFresh = false
    @State private var confirmDemo = false
    @State private var confirmRestaurantDemo = false
    @State private var message: String?

    var body: some View {
        @Bindable var profile = model.profile
        let lang = model.lang
        ScrollViewReader { proxy in
            Form {
                Section {
                    Picker(selection: $profile.lang) {
                        ForEach(Lang.allCases) { Text(verbatim: $0.nativeName).tag($0.rawValue) }
                    } label: { Text(verbatim: L10n.t(.language, lang)) }
                    .pickerStyle(.menu)
                    Picker(selection: Binding(get: { profile.fallbackLanguage }, set: { profile.fallbackLanguage = $0 })) {
                        ForEach(Lang.allCases) { Text(verbatim: $0.nativeName).tag($0) }
                    } label: { Text(verbatim: L10n.t(.defaultLang, lang)) }
                    .pickerStyle(.menu)
                } footer: { Text(verbatim: L10n.t(.defaultLangHint, lang)) }

                Section {
                    field(L10n.t(.shopName, lang), text: $profile.shop)
                    field(L10n.t(.ownerName, lang), text: $profile.owner)
                    field(L10n.t(.shopPhone, lang), text: $profile.phone, keyboard: .phonePad)
                    field(L10n.t(.upiId, lang), text: $profile.vpa, keyboard: .emailAddress)
                } header: { Text(verbatim: L10n.t(.shopSection, lang)) }

                // Kirana or restaurant: a restaurant also has a menu and orders.
                Section {
                    Picker(selection: Binding(get: { model.profile.businessKind }, set: { model.setBusiness($0) })) {
                        Text(verbatim: L10n.t(.kirana, lang)).tag(Business.kirana)
                        Text(verbatim: L10n.t(.restaurant, lang)).tag(Business.restaurant)
                    } label: { Text(verbatim: L10n.t(.business, lang)) }
                    .pickerStyle(.menu)
                    // What may put a card in the bottom half (v9e): a shop's default is held speech, a restaurant's any.
                    Picker(selection: Binding(get: { model.profile.cardSource }, set: { model.profile.cardSource = $0; model.ledger.save() })) {
                        Text(verbatim: L10n.t(.cardFromHeld, lang)).tag(CardFrom.held)
                        Text(verbatim: L10n.t(.cardFromAny, lang)).tag(CardFrom.any)
                    } label: { Text(verbatim: L10n.t(.cardFrom, lang)) }
                    .pickerStyle(.menu)
                }

                Section {
                    Picker(selection: $profile.voice) {
                        ForEach(VoiceMode.allCases) { Text(verbatim: L10n.t($0.label, lang)).tag($0) }
                    } label: { Text(verbatim: L10n.t(.voiceMode, lang)) }
                    .pickerStyle(.menu)
                    let voice = model.speaker.status(for: lang, mode: profile.voice)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: voiceLine(voice, lang))
                        // No good iPhone voice for this language: say where to get one (auto falls back to it offline).
                        if !voice.hasGoodDeviceVoice && (profile.voice == .auto || profile.voice == .device) {
                            Text(verbatim: L10n.t(.voiceHint, lang))
                        }
                    }
                    .font(.footnote)
                    .foregroundStyle(Theme.inkSoft)
                    Toggle(isOn: $profile.autoListen) { Text(verbatim: L10n.t(.autoListen, lang)) }
                    // v8: off by default; a card waits for "haan" or a tap.
                    Toggle(isOn: $profile.autoSave) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: L10n.t(.autoSaveSetting, lang))
                            Text(verbatim: L10n.t(.autoSaveHint, lang)).font(.footnote).foregroundStyle(Theme.inkSoft)
                        }
                    }
                    // v9l: off by default; after a save a "Receipt?" button shows for a few seconds.
                    Toggle(isOn: $profile.autoReceipt) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: SendWords.autoReceipt.t(lang))
                            Text(verbatim: SendWords.autoReceiptHint.t(lang)).font(.footnote).foregroundStyle(Theme.inkSoft)
                        }
                    }
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: "\(L10n.t(.speechEngine, lang)) · \(lang.nativeName)")
                            Text(verbatim: describe(speech[lang], lang)).font(.footnote).foregroundStyle(Theme.inkSoft)
                            if model.aiListening {
                                Text(verbatim: L10n.t(.listenCloud, lang)).font(.footnote).foregroundStyle(Theme.inkSoft)
                            }
                        }
                        Spacer()
                        if case .downloadable = speech[lang] {
                            if installing.contains(lang) { ProgressView() } else {
                                Button(L10n.t(.download, lang)) { install(lang) }.buttonStyle(.bordered)
                            }
                        }
                    }
                } header: { Text(verbatim: L10n.t(.voiceSection, lang)) }

                Section {
                    Toggle(isOn: $profile.sound) { Text(verbatim: L10n.t(.sounds, lang)) }
                    Toggle(isOn: $profile.haptics) { Text(verbatim: L10n.t(.haptics, lang)) }
                } header: { Text(verbatim: L10n.t(.feelSection, lang)) }

                Section {
                    Toggle(isOn: $profile.ai) { Text(verbatim: L10n.t(.useAI, lang)) }
                    Text(verbatim: aiText(lang)).font(.footnote).foregroundStyle(Theme.inkSoft)
                } header: { Text(verbatim: L10n.t(.aiSection, lang)) }

                Section {
                    connect(.connectAPI, lang).id("connect")
                    connect(.connectAutomations, lang)
                    connect(.connectPOS, lang)
                } header: { Text(verbatim: L10n.t(.connectSection, lang)) }

                Section {
                    Button(L10n.t(.exportBackup, lang)) {
                        do {
                            exportDoc = BackupDocument(data: try Backup.export(ledger: model.ledger, profile: model.profile))
                            exporting = true
                        } catch { message = error.localizedDescription }
                    }
                    Button(L10n.t(.importBackup, lang)) { importing = true }
                } header: { Text(verbatim: L10n.t(.dataSection, lang)) }

                // Start again: a demo book to try things on, or an empty one and set-up from the beginning.
                Section {
                    Button(L10n.t(.loadDemo, lang)) { confirmDemo = true }
                    Button(L10n.t(.demoRestaurant, lang)) { confirmRestaurantDemo = true }
                    Button(L10n.t(.startFresh, lang), role: .destructive) { confirmFresh = true }
                }

                Section {
                    Button(L10n.t(.setupAgain, lang)) {
                        model.profile.onboarded = false
                        model.path = []
                    }
                    LabeledContent {
                        Text(verbatim: "\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "") · engine \(model.engine.version)")
                    } label: { Text(verbatim: "BolKhata") }
                } header: { Text(verbatim: L10n.t(.about, lang)) }
            }
            .scrollContentBackground(.hidden)
            .task {
                // Screenshots of the lower sections (-BKScroll connect).
                guard let anchor = model.scrollAnchor else { return }
                try? await Task.sleep(for: .milliseconds(300))
                proxy.scrollTo(anchor, anchor: .top)
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: L10n.t(.settings, lang)))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: lang) { await refreshSpeech(lang) }
        // A language picked by hand: what was heard before no longer counts towards switching.
        .onChange(of: profile.lang) { model.live.forget() }
        .task { model.refreshServer() }
        .onDisappear { model.ledger.save() }
        .fileExporter(isPresented: $exporting, document: exportDoc, contentType: .json, defaultFilename: "bolkhata-backup-\(Date.now.formatted(.iso8601.year().month().day()))") { result in
            if case .failure(let error) = result { message = error.localizedDescription }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url):
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                do {
                    pendingImport = try Backup.parse(try Data(contentsOf: url))
                } catch {
                    message = "\(L10n.t(.importFailed, lang)): \(error.localizedDescription)"
                }
            case .failure(let error):
                message = error.localizedDescription
            }
        }
        .alert(Text(verbatim: L10n.t(.importBackup, lang)), isPresented: Binding(get: { pendingImport != nil }, set: { if !$0 { pendingImport = nil } })) {
            Button(L10n.t(.importBackup, lang), role: .destructive) {
                if let p = pendingImport { model.restore(p); message = L10n.t(.importDone, lang) }
                pendingImport = nil
            }
            Button(L10n.t(.cancel, lang), role: .cancel) { pendingImport = nil }
        } message: { Text(verbatim: L10n.t(.importAsk, lang)) }
        .alert(Text(verbatim: L10n.t(.loadDemo, lang)), isPresented: $confirmDemo) {
            Button(L10n.t(.loadDemo, lang), role: .destructive) { model.loadDemo(.kirana) }
            Button(L10n.t(.cancel, lang), role: .cancel) {}
        } message: { Text(verbatim: L10n.t(.loadDemoAsk, lang)) }
        .alert(Text(verbatim: L10n.t(.demoRestaurant, lang)), isPresented: $confirmRestaurantDemo) {
            Button(L10n.t(.demoRestaurant, lang), role: .destructive) { model.loadDemo(.restaurant) }
            Button(L10n.t(.cancel, lang), role: .cancel) {}
        } message: { Text(verbatim: L10n.t(.loadDemoRestaurantAsk, lang)) }
        .alert(Text(verbatim: L10n.t(.startFresh, lang)), isPresented: $confirmFresh) {
            Button(L10n.t(.startFresh, lang), role: .destructive) { model.startFresh() }
            Button(L10n.t(.cancel, lang), role: .cancel) {}
        } message: { Text(verbatim: L10n.t(.startFreshAsk, lang)) }
        .alert(Text(verbatim: message ?? ""), isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
            Button("OK", role: .cancel) { message = nil }
        }
    }

    /// A way to connect BolKhata to other systems that is not built yet: its name, and "Coming soon" in plain words.
    private func connect(_ title: S, _ lang: Lang) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: L10n.t(title, lang)).foregroundStyle(Theme.ink)
            Text(verbatim: L10n.t(.comingSoon, lang)).font(.footnote).foregroundStyle(Theme.inkSoft)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func field(_ label: String, text: Binding<String>, keyboard: UIKeyboardType = .default) -> some View {
        LabeledContent {
            TextField(text: text) { Text(verbatim: label) }
                .multilineTextAlignment(.trailing)
                .keyboardType(keyboard)
                .textInputAutocapitalization(keyboard == .emailAddress ? .never : .words)
                .autocorrectionDisabled()
        } label: { Text(verbatim: label) }
    }

    private func describe(_ s: SpeechStatus?, _ lang: Lang) -> String {
        switch s {
        case .onDevice(let engine): "\(L10n.t(.speechOnDevice, lang)) (\(engine))"
        case .downloadable: L10n.t(.speechDownloadable, lang)
        case .downloading: L10n.t(.downloading, lang)
        case .legacyOnDevice: L10n.t(.speechLegacyOnDevice, lang)
        case .server: L10n.t(.speechServer, lang)
        case .unavailable: L10n.t(.speechUnavailableShort, lang)
        case nil: "…"
        }
    }

    /// "Now: AI voice", "Now: iPhone voice (Lekha)", "Now: Text only".
    private func voiceLine(_ s: Speaker.Status, _ lang: Lang) -> String {
        var name = L10n.t(s.kind.label, lang)
        if let voice = s.deviceVoice { name += " (\(voice))" }
        return String(format: L10n.t(.voiceNow, lang), name)
    }

    private func aiText(_ lang: Lang) -> String {
        switch model.rewriter.state {
        case .available: L10n.t(.aiOn, lang)
        case .notEnabled: L10n.t(.aiOff, lang)
        case .notReady: L10n.t(.aiNotReady, lang)
        case .notSupported: L10n.t(.aiUnsupported, lang)
        }
    }

    private func refreshSpeech(_ l: Lang) async {
        speech[l] = await model.speech.status(for: l)
    }

    private func install(_ l: Lang) {
        installing.insert(l)
        Task {
            do { try await model.speech.install(lang: l) } catch { message = error.localizedDescription }
            installing.remove(l)
            await refreshSpeech(l)
        }
    }
}
