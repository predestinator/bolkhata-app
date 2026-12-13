import AVFAudio
import CryptoKit
import Foundation
import os

/// How replies are spoken (Settings). Raw values are stored in ShopProfile.voiceMode and in backups.
enum VoiceMode: String, CaseIterable, Identifiable, Sendable {
    /// The AI voice when it can be had, else a good iPhone voice, else text only. Never the robotic compact voice.
    case auto
    /// The AI voice, else text only.
    case ai
    /// The best iPhone voice installed for the language, whatever its quality.
    case device
    /// Nothing is spoken.
    case text

    var id: String { rawValue }

    var label: S {
        switch self {
        case .auto: .vmAuto
        case .ai: .vmAI
        case .device: .vmDevice
        case .text: .vmText
        }
    }
}

/// What actually speaks a sentence.
enum VoiceKind: Equatable, Sendable {
    case ai, device, text

    var label: S {
        switch self {
        case .ai: .vmAI
        case .device: .vmDevice
        case .text: .vmText
        }
    }
}

/// Picking the voice: a pure function of the mode and what is available, so it can be tested without a phone.
enum VoicePlan {
    /// - aiReady: online, and the server has not said its AI voice is off.
    /// - cached: this exact sentence's AI audio is already on the phone (works offline).
    /// - goodDevice: a premium or enhanced iPhone voice for the language is installed.
    /// - anyDevice: any iPhone voice for the language is installed (possibly the compact one).
    static func choose(_ mode: VoiceMode, aiReady: Bool, cached: Bool, goodDevice: Bool, anyDevice: Bool) -> VoiceKind {
        switch mode {
        case .text: .text
        case .ai: aiReady || cached ? .ai : .text
        case .device: goodDevice || anyDevice ? .device : .text
        case .auto: aiReady || cached ? .ai : (goodDevice ? .device : .text)
        }
    }
}

/// AI voice audio kept on disk in Caches/tts, one MP3 per (language, sentence), so a repeated phrase costs nothing
/// and plays offline. The least recently used files go once the folder passes `maxBytes`; iOS may also clear
/// Caches when space is short, which only costs a fetch.
struct VoiceCache: Sendable {
    static let maxBytes = 40 * 1024 * 1024
    let directory: URL

    init(directory: URL? = nil) {
        let dir = directory ?? FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "tts", directoryHint: .isDirectory)
        self.directory = dir
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    /// SHA-256 of version, language and sentence, as hex. Bump "v1" if the server's voice changes.
    static func key(text: String, lang: Lang) -> String {
        let digest = SHA256.hash(data: Data("v1\u{1F}\(lang.rawValue)\u{1F}\(text)".utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    func url(for key: String) -> URL { directory.appending(path: key + ".mp3", directoryHint: .notDirectory) }

    /// The cached audio, marking it as recently used.
    func data(for key: String) -> Data? {
        let url = url(for: key)
        guard let data = try? Data(contentsOf: url), !data.isEmpty else { return nil }
        try? FileManager.default.setAttributes([.modificationDate: Date.now], ofItemAtPath: url.path(percentEncoded: false))
        return data
    }

    func store(_ data: Data, for key: String) {
        try? data.write(to: url(for: key), options: [.atomic])
    }

    /// Removes the least recently used files until the folder is under `maxBytes`.
    func trim(maxBytes: Int = VoiceCache.maxBytes) {
        let fm = FileManager.default
        let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
        guard let files = try? fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys)) else { return }
        var entries: [(url: URL, size: Int, date: Date)] = files.compactMap { url in
            guard let values = try? url.resourceValues(forKeys: keys) else { return nil }
            return (url: url, size: values.fileSize ?? 0, date: values.contentModificationDate ?? Date.distantPast)
        }
        var total = entries.reduce(0) { $0 + $1.size }
        guard total > maxBytes else { return }
        entries.sort { $0.date < $1.date }
        for entry in entries where total > maxBytes {
            try? fm.removeItem(at: entry.url)
            total -= entry.size
        }
    }
}

/// Speaks replies: the AI voice from the server (cached on disk), or a good iPhone voice, or nothing, as the
/// Settings mode says (VoicePlan). `say` returns when the sentence has been spoken, cut off or skipped, so the app
/// listens again only after it has stopped talking and never hears itself.
/// The iPhone's installed voices, read once off the main actor. nil until loaded (then the AI voice speaks, or nothing).
enum VoiceCatalog {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var voices: [AVSpeechSynthesisVoice]?
    nonisolated(unsafe) private static var started = false

    nonisolated static func prewarm() {
        lock.lock(); defer { lock.unlock() }
        guard !started else { return }
        started = true
        Thread.detachNewThread {
            let t = Date()
            let list = AVSpeechSynthesisVoice.speechVoices().filter {
                !$0.voiceTraits.contains(.isNoveltyVoice) && !$0.voiceTraits.contains(.isPersonalVoice)
            }
            lock.lock(); voices = list; lock.unlock()
            blog("voice.catalog", .info, ["count": list.count, "ms": Int(Date().timeIntervalSince(t) * 1000)])
        }
    }

    nonisolated static func installed() -> [AVSpeechSynthesisVoice]? {
        lock.lock(); defer { lock.unlock() }
        return voices
    }
}

@MainActor
final class Speaker: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    /// What Settings shows: what would speak now, and whether a good iPhone voice is installed.
    struct Status: Equatable {
        var kind: VoiceKind
        /// The iPhone voice's name, when an iPhone voice would speak.
        var deviceVoice: String?
        var hasGoodDeviceVoice: Bool
    }

    private let synthesizer = AVSpeechSynthesizer()
    private let server: Server
    private let network: NetworkMonitor
    private let cache: VoiceCache
    private let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "voice")
    private var player: AVAudioPlayer?
    private var current: ObjectIdentifier?
    private var waiting: CheckedContinuation<Void, Never>?
    /// Bumped by every stop, so a sentence whose audio arrives after it was cut off is not played.
    private var generation = 0

    /// The mode from Settings, read before each sentence.
    var modeSource: @MainActor () -> VoiceMode = { .auto }
    /// What spoke the last sentence; nil before the first.
    private(set) var lastKind: VoiceKind?
    /// Told when the app's own voice starts and stops sounding (either voice), so listening can leave it out (v9).
    var onSound: (@MainActor (_ sounding: Bool) -> Void)?
    private var sounding = false

    var isSpeaking: Bool { synthesizer.isSpeaking || player?.isPlaying == true }

    /// Online, and the server has not said its AI voice is off (unknown counts as worth a try: a server without
    /// it answers 503 at once).
    var aiReady: Bool { network.isOnline && server.voiceAvailable != false }

    init(server: Server, network: NetworkMonitor, cache: VoiceCache = VoiceCache()) {
        VoiceCatalog.prewarm()
        self.server = server
        self.network = network
        self.cache = cache
        super.init()
        synthesizer.delegate = self
        Task.detached(priority: .utility) { cache.trim() }
    }

    /// Speaks `text` in `lang`. `mode` overrides Settings: a Play button asks for a voice even when replies are text.
    func say(_ text: String, lang: Lang, mode: VoiceMode? = nil) async {
        stop()
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        let gen = generation
        let mode = mode ?? modeSource()
        guard mode != .text else { lastKind = .text; return }
        let voices = Self.deviceVoices(for: lang)
        let key = VoiceCache.key(text: clean, lang: lang)
        let cached = mode == .device ? nil : cache.data(for: key)
        var kind = VoicePlan.choose(mode, aiReady: aiReady, cached: cached != nil, goodDevice: voices.good != nil, anyDevice: voices.anyQuality != nil)
        if kind == .ai {
            blog("voice.start", .info, ["text": clean, "lang": lang.rawValue, "source": cached != nil ? "aiCached" : "ai"])
            if await speakAI(clean, lang: lang, key: key, cached: cached, gen: gen) {
                lastKind = .ai
                blog("voice.end", .info, ["source": "ai", "current": gen == generation])
                return
            }
            blog("voice.aiFailed", .warn, ["lang": lang.rawValue])
            guard gen == generation else { return }
            kind = VoicePlan.choose(mode, aiReady: false, cached: false, goodDevice: voices.good != nil, anyDevice: voices.anyQuality != nil)
        }
        lastKind = kind
        guard kind == .device, let voice = mode == .device ? (voices.good ?? voices.anyQuality) : voices.good else { return }
        blog("voice.start", .info, ["text": clean, "lang": lang.rawValue, "source": "device", "voice": voice.identifier])
        await speakDevice(clean, voice: voice)
        blog("voice.end", .info, ["source": "device", "current": gen == generation])
    }

    func stop() {
        generation &+= 1
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        if let playing = player {
            playing.stop()
            player = nil
        }
        finish(nil)
    }

    /// What would speak a reply in `lang` right now, for Settings.
    func status(for lang: Lang, mode: VoiceMode) -> Status {
        let voices = Self.deviceVoices(for: lang)
        let kind = VoicePlan.choose(mode, aiReady: aiReady, cached: false, goodDevice: voices.good != nil, anyDevice: voices.anyQuality != nil)
        let voice = kind == .device ? (mode == .device ? (voices.good ?? voices.anyQuality) : voices.good) : nil
        return Status(kind: kind, deviceVoice: voice?.name, hasGoodDeviceVoice: voices.good != nil)
    }

    // MARK: - AI voice

    private func speakAI(_ text: String, lang: Lang, key: String, cached: Data?, gen: Int) async -> Bool {
        var audio = cached
        if audio == nil {
            do {
                let data = try await server.tts(text: text, lang: lang)
                cache.store(data, for: key)
                audio = data
            } catch {
                log.info("AI voice unavailable: \(error.localizedDescription, privacy: .public)")
                return false
            }
        }
        guard gen == generation, let audio else { return false }
        return await play(audio)
    }

    /// Plays MP3 bytes to the end (or until stopped). false if they could not be played at all.
    private func play(_ data: Data) async -> Bool {
        let player: AVAudioPlayer
        do {
            player = try AVAudioPlayer(data: data, fileTypeHint: "public.mp3")
        } catch {
            log.error("AI voice audio unreadable: \(error.localizedDescription, privacy: .public)")
            return false
        }
        try? AVAudioSession.sharedInstance().setActive(true)
        player.delegate = self
        player.prepareToPlay()
        self.player = player
        let id = ObjectIdentifier(player)
        current = id
        var started = false
        // v9c: a player whose end is never reported (seen in the simulator) must not hold the microphone shut forever.
        let limit = player.duration.isFinite && player.duration > 0 ? player.duration + 1.5 : 15
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            waiting = continuation
            setSounding(true)
            started = player.play()
            if !started { finish(id) } else { watchdog(id, seconds: limit) }
        }
        if self.player === player { self.player = nil }
        return started
    }

    // MARK: - iPhone voice

    private func speakDevice(_ text: String, voice: AVSpeechSynthesisVoice) async {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.96
        utterance.preUtteranceDelay = 0.05
        let id = ObjectIdentifier(utterance)
        current = id
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            waiting = continuation
            setSounding(true)
            synthesizer.speak(utterance)
            watchdog(id, seconds: Self.deviceLimit(text))
        }
    }

    /// The longest an iPhone voice may take for `text` before it counts as finished (v9c): its end is not always reported.
    nonisolated static func deviceLimit(_ text: String) -> TimeInterval {
        min(30, max(3, Double(text.count) * 0.12 + 2))
    }

    /// Ends the sentence `id` after `seconds` if nothing reported its end, so a lost delegate call never wedges the
    /// listening that waits for the app's voice to stop (the v9b freeze after a card's question).
    private func watchdog(_ id: ObjectIdentifier, seconds: TimeInterval) {
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard let self, self.current == id else { return }
            self.log.info("the voice did not report its end; released")
            blog("voice.watchdog", .warn, ["seconds": seconds])
            if self.synthesizer.isSpeaking { self.synthesizer.stopSpeaking(at: .immediate) }
            self.player?.stop()
            self.player = nil
            self.finish(id)
        }
    }

    /// The best installed iPhone voices for `lang`: `good` is premium or enhanced, `anyQuality` may be the compact one.
    /// Marathi may use a Hindi voice (both read Devanagari); English takes any English voice, Indian first.
    static func deviceVoices(for lang: Lang) -> (good: AVSpeechSynthesisVoice?, anyQuality: AVSpeechSynthesisVoice?) {
        let codes = voiceLanguages(for: lang)
        // Never AVSpeechSynthesisVoice.speechVoices() here: on the main actor it blocked the app for 54 s in the simulator
        // (every sound, button and frame waited). The list is loaded once off the main actor (VoiceCatalog.prewarm).
        let installed = VoiceCatalog.installed() ?? []
        var good: AVSpeechSynthesisVoice?
        var fallback: AVSpeechSynthesisVoice?
        for code in codes {
            let matching = installed.filter { $0.language.caseInsensitiveCompare(code) == .orderedSame }
            if good == nil {
                good = matching.filter { $0.quality == .premium || $0.quality == .enhanced }.max { $0.quality.rawValue < $1.quality.rawValue }
            }
            if fallback == nil { fallback = matching.max { $0.quality.rawValue < $1.quality.rawValue } }
        }
        return (good: good, anyQuality: fallback ?? good)
    }

    static func voiceLanguages(for lang: Lang) -> [String] {
        switch lang {
        case .mr: ["mr-IN", "hi-IN"]
        case .en: ["en-IN", "en-GB", "en-US", "en-AU"]
        default: [lang.bcp47]
        }
    }

    // MARK: - Finishing

    private func finish(_ id: ObjectIdentifier?) {
        if let id, id != current { return }
        current = nil
        setSounding(false)
        waiting?.resume()
        waiting = nil
    }

    private func setSounding(_ on: Bool) {
        guard sounding != on else { return }
        sounding = on
        onSound?(on)
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        Task { @MainActor in self.finish(id) }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        Task { @MainActor in self.finish(id) }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        let id = ObjectIdentifier(player)
        Task { @MainActor in self.finish(id) }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: (any Error)?) {
        let id = ObjectIdentifier(player)
        Task { @MainActor in self.finish(id) }
    }
}
