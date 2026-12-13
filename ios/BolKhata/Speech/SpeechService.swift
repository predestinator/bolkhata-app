import AVFAudio
import Foundation
import Speech
import os

/// What the speech engine can do for one language on this iPhone (shown in Settings).
enum SpeechStatus: Equatable, Sendable {
    /// SpeechAnalyzer with the model installed; works offline.
    case onDevice(engine: String)
    /// SpeechAnalyzer model can be downloaded.
    case downloadable(engine: String)
    case downloading
    /// SFSpeechRecognizer with an on-device model.
    case legacyOnDevice
    /// SFSpeechRecognizer that needs the network.
    case server
    case unavailable
}

enum SpeechError: LocalizedError {
    case unavailable
    var errorDescription: String? { "Speech recognition is not available for this language" }
}

/// One finished sentence: the phone's own transcript, and the recording for AI listening when one was made.
struct Utterance: Sendable {
    var text: String
    /// 16 kHz mono WAV, at most 28 s; nil when not recording or when nothing sounded like speech.
    var audio: Data?
}

/// Live speech-to-text. Prefers the iOS 26 SpeechAnalyzer (SpeechTranscriber, then DictationTranscriber) with the
/// model on the phone, and falls back to SFSpeechRecognizer (on-device when it can). Interim (volatile) text is
/// delivered as it changes, for the live deal stage. When asked, the same microphone feed is also recorded for AI
/// listening on the server; for a language nothing on the phone can transcribe, it then records only.
///
/// Two ways to listen: one sentence at a time (`start` / `stop`, set-up and the pages other than home), or continuously
/// (`startContinuous`, the home screen): the microphone stays open across sentences, `cut` ends one sentence at an
/// endpoint and starts the next recognizer on the audio held meanwhile, and a recognizer that stops by itself (end,
/// error, time limit) is started again silently with the words heard so far kept in front.
@MainActor
final class SpeechService {
    typealias TextHandler = @MainActor (_ text: String) -> Void

    private enum Backend {
        case transcriber(Locale)
        case dictation(Locale)
        case legacy
    }

    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "speech")
    private let capture = AudioCapture()
    private var installing: Set<String> = []

    // Current session
    private var analyzer: SpeechAnalyzer?
    private var inputContinuation: AsyncStream<AnalyzerInput>.Continuation?
    private var resultsTask: Task<Void, Never>?
    private var legacyTask: SFSpeechRecognitionTask?
    private var legacyRecognizer: SFSpeechRecognizer?
    private var legacyRequest: RequestBox?
    private var legacyFinal: CheckedContinuation<Void, Never>?
    private var legacyDone = false
    /// Words heard before the recognizer was restarted in another language mid-sentence; they stay in front.
    private var carry = ""
    private var finalized = ""
    private var volatile = ""
    private var restartTask: Task<Bool, Never>?
    /// Continuous listening: the microphone stays open and recognizers are restarted under it.
    private(set) var isContinuous = false
    private var contLang: Lang = .hi
    private var contContextual: [String] = []
    /// Bumped per recognizer session, so results and endings from an old one are ignored.
    private var sessionGen = 0
    /// A deliberate end (a cut, a restart) is in progress: a recognizer ending now is not restarted.
    private var ending = false
    private var rearmTask: Task<Void, Never>?
    private var restarts: [Date] = []
    private var onText: TextHandler?
    private var recorder: UtteranceRecorder?
    private(set) var isListening = false
    /// The current session has a recognizer on the phone (false: recording for the server only).
    private(set) var hasLiveText = false
    /// Which engine the current or last session used, for Settings.
    private(set) var lastEngine = ""

    var transcript: String {
        let now = (finalized + volatile).trimmingCharacters(in: .whitespacesAndNewlines)
        return [carry, now].filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// The recording's length and pauses, while recording; nil otherwise.
    var activity: UtteranceRecorder.Activity? { recorder?.activity }

    /// The start of the speech so far, for the language probe; nil when not recording or before any speech.
    func languageSample() -> Data? { recorder?.snapshot() }

    /// The whole sentence so far as WAV, for progressive AI listening; nil when not recording or before any speech.
    func recordingSoFar() -> Data? { recorder?.wav() }

    // MARK: - Permissions

    /// Asks for the microphone and speech recognition. Returns false if the microphone was refused.
    func requestPermissions() async -> Bool {
        let mic: Bool
        switch AVAudioApplication.shared.recordPermission {
        case .granted: mic = true
        case .denied: mic = false
        default: mic = await AVAudioApplication.requestRecordPermission()
        }
        if SFSpeechRecognizer.authorizationStatus() == .notDetermined {
            _ = await Self.requestSpeechAuthorization()
        }
        blog("speech.permissions", mic ? .info : .warn, ["mic": mic, "speech": Int(SFSpeechRecognizer.authorizationStatus().rawValue)])
        return mic
    }

    /// The microphone and speech recognition have both been answered: no system sheet will pop up while listening (v9).
    static var permissionsAnswered: Bool {
        AVAudioApplication.shared.recordPermission != .undetermined && SFSpeechRecognizer.authorizationStatus() != .notDetermined
    }

    nonisolated private static func requestSpeechAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in continuation.resume(returning: status) }
        }
    }

    // MARK: - Listening

    /// Starts listening in `lang`. `contextual` are words to favour, such as customer names. `record` keeps the
    /// sentence for AI listening too, and lets listening go on with no recognizer on the phone for `lang`.
    func start(lang: Lang, contextual: [String], record: Bool, onText: @escaping TextHandler) async throws {
        if isContinuous { await stopContinuous() }
        await cancel()
        carry = ""
        finalized = ""
        volatile = ""
        self.onText = onText
        let recorder = record ? UtteranceRecorder() : nil
        self.recorder = recorder
        do {
            try await startRecognizer(lang: lang, contextual: contextual, recorder: recorder)
            hasLiveText = true
        } catch {
            await teardown()
            guard let recorder else {
                self.recorder = nil
                throw error
            }
            // Nothing on this phone transcribes the language: record for the server alone.
            log.info("no recognizer for \(lang.rawValue, privacy: .public) (\(error.localizedDescription, privacy: .public)); recording only")
            lastEngine = "AI listening (server)"
            try connect(target: nil, recorder: recorder, onBuffer: nil)
            hasLiveText = false
        }
        isListening = true
    }

    private func startRecognizer(lang: Lang, contextual: [String], recorder: UtteranceRecorder?) async throws {
        sessionGen &+= 1
        let gen = sessionGen
        let backend = await pickBackend(for: lang)
        switch backend {
        case .transcriber(let locale):
            let module = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
            lastEngine = "SpeechTranscriber \(locale.identifier(.bcp47))"
            resultsTask = Task { [weak self] in
                do {
                    for try await result in module.results {
                        self?.receive(String(result.text.characters), isFinal: result.isFinal, gen: gen)
                    }
                } catch {
                    self?.log.error("transcriber results ended: \(error.localizedDescription, privacy: .public)")
                }
                self?.recognizerEnded(gen: gen)
            }
            try await startAnalyzer(modules: [module], contextual: contextual, recorder: recorder)
        case .dictation(let locale):
            let module = DictationTranscriber(locale: locale, preset: .progressiveShortDictation)
            lastEngine = "DictationTranscriber \(locale.identifier(.bcp47))"
            resultsTask = Task { [weak self] in
                do {
                    for try await result in module.results {
                        self?.receive(String(result.text.characters), isFinal: result.isFinal, gen: gen)
                    }
                } catch {
                    self?.log.error("dictation results ended: \(error.localizedDescription, privacy: .public)")
                }
                self?.recognizerEnded(gen: gen)
            }
            try await startAnalyzer(modules: [module], contextual: contextual, recorder: recorder)
        case .legacy:
            try startLegacy(lang: lang, contextual: contextual, recorder: recorder, gen: gen)
        }
    }

    /// The owner switched language mid-sentence: the recognizer on the phone starts again in `lang` for the rest of the
    /// sentence, the words heard so far stay in front, and the recording (for AI listening) goes on. False when nothing
    /// is listening, or no recognizer on the phone knows `lang` (recording then goes on alone).
    @discardableResult
    func restart(in lang: Lang, contextual: [String]) async -> Bool {
        if isContinuous { contLang = lang }
        guard isListening, restartTask == nil, rearmTask == nil else { return false }
        let task = Task { [weak self] () -> Bool in
            guard let self else { return false }
            return await self.performRestart(lang: lang, contextual: contextual)
        }
        restartTask = task
        let ok = await task.value
        restartTask = nil
        return ok
    }

    private func performRestart(lang: Lang, contextual: [String]) async -> Bool {
        let heard = transcript
        ending = true
        await teardown()
        ending = false
        carry = heard
        finalized = ""
        volatile = ""
        guard isListening else { return false }
        do {
            try await startRecognizer(lang: lang, contextual: contextual, recorder: recorder)
            hasLiveText = true
            // Stopped while the new recognizer was starting: let nothing run on.
            if !isListening { await teardown(); return false }
            log.info("recognizer restarted in \(lang.rawValue, privacy: .public)")
            return true
        } catch {
            await teardown()
            hasLiveText = false
            if isListening, let recorder {
                log.info("no recognizer for \(lang.rawValue, privacy: .public) mid-sentence; recording only")
                try? connect(target: nil, recorder: recorder, onBuffer: nil)
            }
            return false
        }
    }

    /// Stops listening and returns the whole sentence once the recognizer has finished it, with the recording.
    func stop() async -> Utterance {
        if isContinuous { return await stopContinuousSentence() }
        if let restartTask { _ = await restartTask.value }
        guard isListening else { return Utterance(text: transcript, audio: nil) }
        isListening = false
        capture.stop()
        let audio = recorder?.wav()
        recorder = nil
        ending = true
        await finishRecognizer()
        ending = false
        onText = nil
        return Utterance(text: transcript, audio: audio)
    }

    /// `stop` while listening continuously: the sentence so far, then the microphone closes.
    private func stopContinuousSentence() async -> Utterance {
        let u = await cut(record: false)
        await stopContinuous()
        return u
    }

    /// Lets the recognizer finish the words it has (finalize, or end of audio for SFSpeechRecognizer) and lets it go.
    private func finishRecognizer() async {
        if let analyzer {
            inputContinuation?.finish()
            inputContinuation = nil
            do { try await analyzer.finalizeAndFinishThroughEndOfInput() } catch {
                log.error("finalize failed: \(error.localizedDescription, privacy: .public)")
            }
            if let task = resultsTask { await Self.wait(for: task, seconds: 2) }
            self.analyzer = nil
        } else if let legacyRequest {
            legacyRequest.request.endAudio()
            if !legacyDone {
                let gen = sessionGen
                await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                    legacyFinal = c
                    Task { [weak self] in
                        try? await Task.sleep(for: .milliseconds(1500))
                        guard let self, self.sessionGen == gen else { return }
                        self.resumeLegacyFinal()
                    }
                }
            }
            legacyTask?.finish()
            legacyTask = nil
            self.legacyRequest = nil
            legacyRecognizer = nil
        }
        resultsTask = nil
    }

    /// Stops at once and throws the words away.
    func cancel() async {
        let wasListening = isListening
        isListening = false
        if let restartTask { _ = await restartTask.value }
        await teardown()
        recorder = nil
        onText = nil
        if wasListening { carry = ""; finalized = ""; volatile = "" }
    }

    /// Stops every recognizer, keeping the handler and the recorder. The microphone stops too, except while listening
    /// continuously: then its audio is held for the next recognizer.
    private func teardown() async {
        // Whatever the old recognizer still sends (results, its end) no longer counts.
        sessionGen &+= 1
        if isContinuous { capture.park() } else { capture.stop() }
        inputContinuation?.finish()
        inputContinuation = nil
        if let analyzer {
            await analyzer.cancelAndFinishNow()
            self.analyzer = nil
        }
        resultsTask?.cancel()
        resultsTask = nil
        legacyTask?.cancel()
        legacyTask = nil
        legacyRequest = nil
        legacyRecognizer = nil
        resumeLegacyFinal()
    }

    private func receive(_ text: String, isFinal: Bool, gen: Int) {
        guard gen == sessionGen else { return }
        if isFinal {
            blog("speech.final", .info, ["text": text, "engine": lastEngine])
            finalized += text
            volatile = ""
        } else {
            volatile = text
        }
        onText?(transcript)
    }

    private func startAnalyzer(modules: [any SpeechModule], contextual: [String], recorder: UtteranceRecorder?) async throws {
        guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: modules) else {
            throw AudioCapture.CaptureError.converter
        }
        let analyzer = SpeechAnalyzer(modules: modules)
        if !contextual.isEmpty {
            let context = AnalysisContext()
            context.contextualStrings[.general] = Array(contextual.prefix(100))
            do { try await analyzer.setContext(context) } catch {
                log.info("contextual strings not accepted: \(error.localizedDescription, privacy: .public)")
            }
        }
        let (stream, continuation) = AsyncStream.makeStream(of: AnalyzerInput.self, bufferingPolicy: .unbounded)
        self.analyzer = analyzer
        self.inputContinuation = continuation
        try await analyzer.start(inputSequence: stream)
        try connect(target: format, recorder: recorder) { buffer in
            continuation.yield(AnalyzerInput(buffer: buffer))
        }
    }

    /// Gives the microphone to the recognizer being started: opened for this one sentence, or (continuous) the open
    /// microphone with the audio held since the last recognizer replayed first.
    private func connect(target: AVAudioFormat?, recorder: UtteranceRecorder?, onBuffer: (@Sendable (AVAudioPCMBuffer) -> Void)?) throws {
        if isContinuous {
            try capture.startEngine(metering: true)
            capture.setRecorder(recorder)
            try capture.attach(target: target, onBuffer: onBuffer)
        } else {
            try capture.start(target: target, recorder: recorder, onBuffer: onBuffer)
        }
    }

    private func startLegacy(lang: Lang, contextual: [String], recorder: UtteranceRecorder?, gen: Int) throws {
        guard let recognizer = Self.legacyRecognizer(for: lang), recognizer.isAvailable else {
            throw SpeechError.unavailable
        }
        legacyDone = false
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.contextualStrings = Array(contextual.prefix(100))
        request.addsPunctuation = false
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        lastEngine = recognizer.supportsOnDeviceRecognition ? "SFSpeechRecognizer on device \(recognizer.locale.identifier)" : "SFSpeechRecognizer \(recognizer.locale.identifier)"
        let box = RequestBox(request)
        legacyRequest = box
        legacyRecognizer = recognizer
        legacyTask = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let done = (result?.isFinal ?? false) || error != nil
            Task { @MainActor [weak self] in
                guard let self, gen == self.sessionGen else { return }
                if let text { self.finalized = ""; self.volatile = text; self.onText?(self.transcript) }
                if done {
                    self.resumeLegacyFinal()
                    self.recognizerEnded(gen: gen)
                }
            }
        }
        try connect(target: nil, recorder: recorder) { buffer in box.request.append(buffer) }
    }

    /// SFSpeechRecognizer for the language; Marathi may use Hindi's (both are Devanagari). Never the phone's own
    /// language instead: an English recognizer would turn Tamil speech into English nonsense.
    private static func legacyRecognizer(for lang: Lang) -> SFSpeechRecognizer? {
        let tags = lang == .mr ? [lang.bcp47, "hi-IN"] : [lang.bcp47]
        for tag in tags {
            if let recognizer = SFSpeechRecognizer(locale: Locale(identifier: tag)) { return recognizer }
        }
        return nil
    }

    private func resumeLegacyFinal() {
        legacyDone = true
        legacyFinal?.resume()
        legacyFinal = nil
    }

    private static func wait(for task: Task<Void, Never>, seconds: Double) async {
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await task.value }
            group.addTask { try? await Task.sleep(for: .seconds(seconds)) }
            _ = await group.next()
            group.cancelAll()
        }
    }

    // MARK: - Continuous listening (the home screen)

    /// Opens the microphone and keeps it open across sentences, with the energy meter on for endpointing. `record`: each
    /// sentence is also recorded for AI listening (and listening goes on with no recognizer on the phone for `lang`).
    func startContinuous(lang: Lang, contextual: [String], record: Bool, onText: @escaping TextHandler) async throws {
        await cancel()
        isContinuous = true
        contLang = lang
        contContextual = contextual
        restarts = []
        carry = ""
        finalized = ""
        volatile = ""
        self.onText = onText
        let recorder = record ? UtteranceRecorder(rolling: true) : nil
        self.recorder = recorder
        do {
            try capture.startEngine(metering: true)
        } catch {
            isContinuous = false
            self.recorder = nil
            self.onText = nil
            throw error
        }
        isListening = true
        do {
            try await startRecognizer(lang: lang, contextual: contextual, recorder: recorder)
            hasLiveText = true
        } catch {
            ending = true
            await teardown()
            ending = false
            guard recorder != nil, isContinuous else {
                isContinuous = false
                isListening = false
                capture.stop()
                self.recorder = nil
                self.onText = nil
                throw error
            }
            log.info("no recognizer for \(lang.rawValue, privacy: .public) (\(error.localizedDescription, privacy: .public)); recording only")
            lastEngine = "AI listening (server)"
            capture.setRecorder(recorder)
            try? capture.attach(target: nil, onBuffer: nil)
            hasLiveText = false
        }
    }

    /// Closes the microphone and lets every recognizer go; the words in progress are dropped.
    func stopContinuous() async {
        guard isContinuous else { return }
        isContinuous = false
        if let rearmTask { await rearmTask.value }
        await cancel()
    }

    /// The sentence is over (an endpoint): returns its words and recording, and starts the next sentence's recognizer on
    /// the audio held since this moment, so nothing said meanwhile is lost. `record`: record the next sentence too.
    func cut(record: Bool) async -> Utterance {
        if let restartTask { _ = await restartTask.value }
        if let rearmTask { await rearmTask.value }
        guard isContinuous, isListening else { return Utterance(text: transcript, audio: nil) }
        ending = true
        capture.park()
        let old = recorder
        let fresh = record ? UtteranceRecorder(rolling: true) : nil
        recorder = fresh
        capture.setRecorder(fresh)
        let audio = old?.wav()
        await finishRecognizer()
        let text = transcript
        carry = ""
        finalized = ""
        volatile = ""
        ending = false
        rearm(keepWords: false)
        return Utterance(text: text, audio: audio)
    }

    /// While the app speaks, the microphone's audio is dropped.
    func setMuted(_ on: Bool) { capture.setMuted(on) }

    /// The live stream's tap on the microphone (v9c); nil removes it.
    func setStreamTap(_ tap: StreamTap?) { capture.setStream(tap) }

    /// Throws away what the recognizer and the recorder hold, without closing the microphone (the app's own voice, the
    /// room): the next sentence starts clean (v9). Skipped while a cut or a restart is under way.
    func discardWords() {
        guard isContinuous, isListening, !ending, restartTask == nil, rearmTask == nil else { return }
        if recorder != nil {
            let fresh = UtteranceRecorder(rolling: true)
            recorder = fresh
            capture.setRecorder(fresh)
        }
        rearm(keepWords: false)
    }

    /// The microphone's energy since the last call, for the endpoint detector.
    func drainEnergy() -> [EnergyFrame] { capture.drainEnergy() }

    /// The language for the next recognizer (the app switched language between sentences).
    func setContinuousLanguage(_ lang: Lang) { contLang = lang }

    /// Words to favour from the next recognizer on, such as customer names.
    func setContextual(_ words: [String]) { contContextual = words }

    /// A recognizer stopped by itself (end of its stream, an error, a time limit): start another, keeping the words.
    private func recognizerEnded(gen: Int) {
        guard isContinuous, isListening, !ending, gen == sessionGen, rearmTask == nil, restartTask == nil else { return }
        log.info("recognizer ended by itself; starting another")
        rearm(keepWords: true)
    }

    private func rearm(keepWords: Bool) {
        guard rearmTask == nil else { return }
        rearmTask = Task { [weak self] in
            guard let self else { return }
            await self.performRearm(keepWords: keepWords)
            self.rearmTask = nil
        }
    }

    private func performRearm(keepWords: Bool) async {
        let heard = keepWords ? transcript : ""
        ending = true
        await teardown()
        ending = false
        carry = heard
        finalized = ""
        volatile = ""
        guard isContinuous, isListening else { return }
        // A recognizer that keeps stopping by itself rests a moment; past that, the microphone records alone until the
        // next sentence (the endpoint detector works on the sound either way). Restarts at a sentence's end do not count.
        var stops = 0
        if keepWords {
            let now = Date.now
            restarts = restarts.filter { now.timeIntervalSince($0) < 10 } + [now]
            stops = restarts.count
        }
        if stops > 3 {
            try? await Task.sleep(for: .seconds(1))
            guard isContinuous, isListening else { return }
        }
        if stops <= 6 {
            do {
                try await startRecognizer(lang: contLang, contextual: contContextual, recorder: recorder)
                hasLiveText = true
                if !isContinuous || !isListening { await teardown() }
                return
            } catch {
                log.info("recognizer did not restart: \(error.localizedDescription, privacy: .public)")
                await teardown()
            }
        }
        hasLiveText = false
        guard isContinuous, isListening else { return }
        capture.setRecorder(recorder)
        try? capture.attach(target: nil, onBuffer: nil)
    }

    // MARK: - Choosing an engine

    private func pickBackend(for lang: Lang) async -> Backend {
        let wanted = lang.locale
        if SpeechTranscriber.isAvailable, let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) {
            if Self.contains(await SpeechTranscriber.installedLocales, locale) { return .transcriber(locale) }
            installInBackground(SpeechTranscriber(locale: locale, preset: .progressiveTranscription), locale: locale)
        }
        if let locale = await DictationTranscriber.supportedLocale(equivalentTo: wanted) {
            if Self.contains(await DictationTranscriber.installedLocales, locale) { return .dictation(locale) }
            installInBackground(DictationTranscriber(locale: locale, preset: .progressiveShortDictation), locale: locale)
        }
        return .legacy
    }

    private static func contains(_ list: [Locale], _ locale: Locale) -> Bool {
        let tag = locale.identifier(.bcp47)
        return list.contains { $0.identifier(.bcp47) == tag }
    }

    /// Downloads the on-device model so the next session can use it; this session falls back meanwhile.
    private func installInBackground(_ module: any SpeechModule, locale: Locale) {
        let key = "\(type(of: module))-\(locale.identifier(.bcp47))"
        guard !installing.contains(key) else { return }
        installing.insert(key)
        Task { [weak self] in
            do {
                try await Self.install(module, locale: locale)
            } catch {
                self?.log.error("model install failed for \(key, privacy: .public): \(error.localizedDescription, privacy: .public)")
            }
            self?.installing.remove(key)
        }
    }

    nonisolated private static func install(_ module: any SpeechModule, locale: Locale) async throws {
        _ = try? await AssetInventory.reserve(locale: locale)
        if let request = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
            try await request.downloadAndInstall()
        }
    }

    // MARK: - Settings

    func status(for lang: Lang) async -> SpeechStatus {
        let wanted = lang.locale
        if SpeechTranscriber.isAvailable, let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) {
            if Self.contains(await SpeechTranscriber.installedLocales, locale) { return .onDevice(engine: "SpeechAnalyzer") }
            if installing.contains("SpeechTranscriber-\(locale.identifier(.bcp47))") { return .downloading }
            return .downloadable(engine: "SpeechAnalyzer")
        }
        if let locale = await DictationTranscriber.supportedLocale(equivalentTo: wanted) {
            if Self.contains(await DictationTranscriber.installedLocales, locale) { return .onDevice(engine: "Dictation") }
            if installing.contains("DictationTranscriber-\(locale.identifier(.bcp47))") { return .downloading }
            return .downloadable(engine: "Dictation")
        }
        guard let recognizer = Self.legacyRecognizer(for: lang) else { return .unavailable }
        return recognizer.supportsOnDeviceRecognition ? .legacyOnDevice : .server
    }

    /// Downloads the best on-device model for `lang` (from a tap in Settings).
    func install(lang: Lang) async throws {
        let wanted = lang.locale
        if SpeechTranscriber.isAvailable, let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) {
            let key = "SpeechTranscriber-\(locale.identifier(.bcp47))"
            installing.insert(key)
            defer { installing.remove(key) }
            try await Self.install(SpeechTranscriber(locale: locale, preset: .progressiveTranscription), locale: locale)
        } else if let locale = await DictationTranscriber.supportedLocale(equivalentTo: wanted) {
            let key = "DictationTranscriber-\(locale.identifier(.bcp47))"
            installing.insert(key)
            defer { installing.remove(key) }
            try await Self.install(DictationTranscriber(locale: locale, preset: .progressiveShortDictation), locale: locale)
        }
    }
}

/// SFSpeechAudioBufferRecognitionRequest.append is safe to call from the audio thread.
private final class RequestBox: @unchecked Sendable {
    let request: SFSpeechAudioBufferRecognitionRequest
    init(_ request: SFSpeechAudioBufferRecognitionRequest) { self.request = request }
}
