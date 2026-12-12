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
        return mic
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
            try capture.start(target: nil, recorder: recorder, onBuffer: nil)
            hasLiveText = false
        }
        isListening = true
    }

    private func startRecognizer(lang: Lang, contextual: [String], recorder: UtteranceRecorder?) async throws {
        let backend = await pickBackend(for: lang)
        switch backend {
        case .transcriber(let locale):
            let module = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
            lastEngine = "SpeechTranscriber \(locale.identifier(.bcp47))"
            resultsTask = Task { [weak self] in
                do {
                    for try await result in module.results {
                        self?.receive(String(result.text.characters), isFinal: result.isFinal)
                    }
                } catch {
                    self?.log.error("transcriber results ended: \(error.localizedDescription, privacy: .public)")
                }
            }
            try await startAnalyzer(modules: [module], contextual: contextual, recorder: recorder)
        case .dictation(let locale):
            let module = DictationTranscriber(locale: locale, preset: .progressiveShortDictation)
            lastEngine = "DictationTranscriber \(locale.identifier(.bcp47))"
            resultsTask = Task { [weak self] in
                do {
                    for try await result in module.results {
                        self?.receive(String(result.text.characters), isFinal: result.isFinal)
                    }
                } catch {
                    self?.log.error("dictation results ended: \(error.localizedDescription, privacy: .public)")
                }
            }
            try await startAnalyzer(modules: [module], contextual: contextual, recorder: recorder)
        case .legacy:
            try startLegacy(lang: lang, contextual: contextual, recorder: recorder)
        }
    }

    /// The owner switched language mid-sentence: the recognizer on the phone starts again in `lang` for the rest of the
    /// sentence, the words heard so far stay in front, and the recording (for AI listening) goes on. False when nothing
    /// is listening, or no recognizer on the phone knows `lang` (recording then goes on alone).
    @discardableResult
    func restart(in lang: Lang, contextual: [String]) async -> Bool {
        guard isListening, restartTask == nil else { return false }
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
        await teardown()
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
                try? capture.start(target: nil, recorder: recorder, onBuffer: nil)
            }
            return false
        }
    }

    /// Stops listening and returns the whole sentence once the recognizer has finished it, with the recording.
    func stop() async -> Utterance {
        if let restartTask { _ = await restartTask.value }
        guard isListening else { return Utterance(text: transcript, audio: nil) }
        isListening = false
        capture.stop()
        let audio = recorder?.wav()
        recorder = nil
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
                await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                    legacyFinal = c
                    Task { [weak self] in
                        try? await Task.sleep(for: .milliseconds(1500))
                        self?.resumeLegacyFinal()
                    }
                }
            }
            legacyTask?.finish()
            legacyTask = nil
            self.legacyRequest = nil
            legacyRecognizer = nil
        }
        resultsTask = nil
        onText = nil
        return Utterance(text: transcript, audio: audio)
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

    /// Stops the microphone and every recognizer, keeping the handler and the recorder.
    private func teardown() async {
        capture.stop()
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

    private func receive(_ text: String, isFinal: Bool) {
        if isFinal {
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
        try capture.start(target: format, recorder: recorder) { buffer in
            continuation.yield(AnalyzerInput(buffer: buffer))
        }
    }

    private func startLegacy(lang: Lang, contextual: [String], recorder: UtteranceRecorder?) throws {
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
                guard let self else { return }
                if let text { self.finalized = ""; self.volatile = text; self.onText?(self.transcript) }
                if done { self.resumeLegacyFinal() }
            }
        }
        try capture.start(target: nil, recorder: recorder) { buffer in box.request.append(buffer) }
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
