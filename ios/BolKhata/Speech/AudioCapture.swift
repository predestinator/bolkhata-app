import AVFAudio
import Foundation

/// Microphone capture with AVAudioEngine. One tap stays installed while the microphone is open and hands each buffer
/// to whatever is listening now: a recognizer (converted to the format it asked for), the recorder for AI listening, and
/// the energy meter for endpointing. Recognizers can come and go while the microphone stays open: between them the audio
/// is held and replayed to the next one, so no words are lost. Not actor-isolated on purpose: the tap block runs on a
/// real-time thread.
final class AudioCapture: @unchecked Sendable {
    enum CaptureError: LocalizedError {
        case noMicrophone
        case converter
        var errorDescription: String? {
            switch self {
            case .noMicrophone: "No microphone input is available"
            case .converter: "Could not convert microphone audio for speech recognition"
            }
        }
    }

    private let engine = AVAudioEngine()
    private let lock = NSLock()
    private var running = false
    private var hardware: AVAudioFormat?
    private let router = TapRouter()

    var isRunning: Bool { lock.withLock { running } }

    /// Puts the shared audio session in play-and-record so the mic, the synthesized ticks and spoken replies
    /// coexist, out of the loudspeaker. Called at launch; the session becomes active when the mic opens.
    static func configureCategory() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        // Core Haptics and system sounds are muted while recording unless this is set.
        try session.setAllowHapticsAndSystemSoundsDuringRecording(true)
    }

    static func configureSession() throws {
        try configureCategory()
        try AVAudioSession.sharedInstance().setActive(true)
    }

    /// Starts the microphone for one recognizer (one sentence, the punch flow). `target` nil means the hardware format.
    /// `recorder`, if given, keeps the sentence for AI listening; `onBuffer` nil means only the recorder is fed (no
    /// recognizer on the phone for this language).
    func start(target: AVAudioFormat?, recorder: UtteranceRecorder? = nil, onBuffer: (@Sendable (AVAudioPCMBuffer) -> Void)?) throws {
        stop()
        try startEngine(metering: false)
        router.set(recorder: recorder)
        do { try attach(target: target, onBuffer: onBuffer) } catch {
            stop()
            throw error
        }
    }

    /// Opens the microphone and keeps it open (hands-free listening); listeners come and go with `attach` and `park`.
    /// `metering` keeps the energy of every buffer for `drainEnergy`.
    func startEngine(metering: Bool) throws {
        if isRunning {
            router.setMetering(metering)
            return
        }
        try Self.configureSession()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw CaptureError.noMicrophone }
        router.reset(metering: metering)
        Self.installTap(on: input, format: format, router: router)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            blog("error.audio.engineStart", .error, ["error": "\(error)", "route": Self.routeSummary()])
            throw error
        }
        lock.withLock {
            running = true
            hardware = format
        }
        blog("audio.engineStart", .info, ["rate": format.sampleRate, "channels": Int(format.channelCount), "metering": metering,
                                          "route": Self.routeSummary()])
    }

    /// The recognizer that gets the microphone from now on, after any audio held since `park`. nil: none (recording or
    /// metering only).
    func attach(target: AVAudioFormat?, onBuffer: (@Sendable (AVAudioPCMBuffer) -> Void)?) throws {
        guard let onBuffer else {
            router.set(consumer: nil)
            return
        }
        let hw = lock.withLock { hardware }
        var conversion: Conversion?
        if let target, let hw, target != hw {
            guard let converter = AVAudioConverter(from: hw, to: target) else { throw CaptureError.converter }
            conversion = Conversion(converter: converter, format: target)
        }
        router.set(consumer: TapRouter.Consumer(conversion: conversion, onBuffer: onBuffer))
    }

    /// The recognizer is being changed: the microphone stays open and its audio is held (up to a few seconds) for the
    /// next `attach`.
    func park() { router.park() }

    /// The recorder for AI listening from now on (a new one per sentence).
    func setRecorder(_ recorder: UtteranceRecorder?) { router.set(recorder: recorder) }

    /// The live stream's tap (v9c): every buffer while not muted, kept across recognizer changes and engine restarts
    /// until set to nil.
    func setStream(_ tap: StreamTap?) { router.set(stream: tap) }

    /// While the app speaks, the microphone's audio is dropped, so the app never hears itself (only its loudness is
    /// measured, marked as muted).
    func setMuted(_ on: Bool) { router.setMuted(on) }

    /// The energy frames measured since the last call, oldest first.
    func drainEnergy() -> [EnergyFrame] { router.drain() }

    func stop() {
        let wasRunning = lock.withLock { () -> Bool in
            defer {
                running = false
                hardware = nil
            }
            return running
        }
        router.reset(metering: false)
        guard wasRunning else { return }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        blog("audio.engineStop")
    }

    // MARK: - Logging

    /// Inputs and outputs of the audio route now, e.g. "MicrophoneBuiltIn>Speaker".
    static func routeSummary() -> String {
        let r = AVAudioSession.sharedInstance().currentRoute
        return r.inputs.map(\.portType.rawValue).joined(separator: ",") + ">" + r.outputs.map(\.portType.rawValue).joined(separator: ",")
    }

    /// Interruptions, route changes and media-server resets of the shared audio session, as log events. Once, at launch.
    static func observeSessionForLog() {
        let center = NotificationCenter.default
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { note in
            let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue ?? 0
            let options = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? NSNumber)?.uintValue ?? 0
            let reason = (note.userInfo?[AVAudioSessionInterruptionReasonKey] as? NSNumber)?.uintValue ?? 0
            blog("audio.interruption", .warn, ["began": type == AVAudioSession.InterruptionType.began.rawValue,
                                               "shouldResume": options & AVAudioSession.InterruptionOptions.shouldResume.rawValue != 0,
                                               "reason": Int(reason)])
        }
        center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { note in
            let reason = (note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? NSNumber)?.uintValue ?? 0
            blog("audio.route", .info, ["reason": Int(reason), "route": AudioCapture.routeSummary()])
        }
        center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { _ in
            blog("audio.mediaReset", .error)
        }
    }

    // Static and nonisolated so the closure is not tied to any actor; it runs on the audio thread.
    private static func installTap(on input: AVAudioInputNode, format: AVAudioFormat, router: TapRouter) {
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in
            router.handle(buffer)
        }
    }
}

/// Hands each microphone buffer to the listeners of the moment. Changed on the main actor, read on the audio thread;
/// a lock guards the state. Held audio is replayed on the audio thread, so a converter is only ever used from there.
private final class TapRouter: @unchecked Sendable {
    struct Consumer {
        let conversion: Conversion?
        let onBuffer: @Sendable (AVAudioPCMBuffer) -> Void
    }

    /// Audio held while the recognizer is changed, at most this long.
    static let maxHeldMs = 4000.0
    /// Energy frames kept when nobody drains them (about half a minute).
    static let maxFrames = 600

    private let lock = NSLock()
    private var consumer: Consumer?
    private var parking = false
    private var held: [(buffer: AVAudioPCMBuffer, ms: Double)] = []
    private var heldMs = 0.0
    private var replay: [AVAudioPCMBuffer] = []
    private var recorder: UtteranceRecorder?
    private var stream: StreamTap?
    private var muted = false
    private var metering = false
    private var frames: [EnergyFrame] = []

    func reset(metering on: Bool) {
        lock.withLock {
            consumer = nil
            parking = false
            held = []
            heldMs = 0
            replay = []
            recorder = nil
            muted = false
            metering = on
            frames = []
        }
    }

    func setMetering(_ on: Bool) {
        lock.withLock {
            metering = on
            if !on { frames = [] }
        }
    }

    func set(recorder r: UtteranceRecorder?) { lock.withLock { recorder = r } }

    func set(stream s: StreamTap?) { lock.withLock { stream = s } }

    func set(consumer c: Consumer?) {
        lock.withLock {
            consumer = c
            if parking {
                replay = c == nil ? [] : held.map { $0.buffer }
                held = []
                heldMs = 0
                parking = false
            }
        }
    }

    func park() {
        lock.withLock {
            consumer = nil
            replay = []
            if !parking {
                parking = true
                held = []
                heldMs = 0
            }
        }
    }

    func setMuted(_ on: Bool) {
        lock.withLock {
            muted = on
            if on {
                held = []
                heldMs = 0
                frames = []
            }
        }
    }

    func drain() -> [EnergyFrame] {
        lock.withLock { () -> [EnergyFrame] in
            defer { frames = [] }
            return frames
        }
    }

    /// Audio thread.
    func handle(_ buffer: AVAudioPCMBuffer) {
        let rate = buffer.format.sampleRate
        let ms = rate > 0 ? Double(buffer.frameLength) / rate * 1000 : 0
        let level = Self.rms(buffer)
        lock.lock()
        if muted {
            // The app is speaking: the audio goes nowhere, but its loudness is kept (marked) so the owner talking over
            // the app can be heard (BargeInDetector).
            if metering {
                frames.append(EnergyFrame(rms: level, ms: ms, muted: true))
                if frames.count > Self.maxFrames { frames.removeFirst(frames.count - Self.maxFrames) }
            }
            lock.unlock()
            return
        }
        if metering {
            frames.append(EnergyFrame(rms: level, ms: ms))
            if frames.count > Self.maxFrames { frames.removeFirst(frames.count - Self.maxFrames) }
        }
        let rec = recorder
        let live = stream
        let cons = consumer
        let holding = parking
        var flush: [AVAudioPCMBuffer] = []
        if holding {
            held.append((buffer: buffer, ms: ms))
            heldMs += ms
            while heldMs > Self.maxHeldMs, held.count > 1 {
                heldMs -= held.removeFirst().ms
            }
        } else if cons != nil, !replay.isEmpty {
            flush = replay
            replay = []
        }
        lock.unlock()
        rec?.append(buffer)
        live?.append(buffer)
        guard !holding, let cons else { return }
        for b in flush { Self.deliver(b, to: cons) }
        Self.deliver(buffer, to: cons)
    }

    private static func deliver(_ buffer: AVAudioPCMBuffer, to c: Consumer) {
        if let conversion = c.conversion {
            if let out = conversion.convert(buffer) { c.onBuffer(out) }
        } else {
            c.onBuffer(buffer)
        }
    }

    /// Loudness of the first channel as a fraction of full scale.
    static func rms(_ b: AVAudioPCMBuffer) -> Float {
        let n = Int(b.frameLength)
        guard n > 0 else { return 0 }
        let step = max(1, b.stride)
        var sum: Float = 0
        if let data = b.floatChannelData {
            let p = data[0]
            for i in 0..<n {
                let v = p[i * step]
                sum += v * v
            }
        } else if let data = b.int16ChannelData {
            let p = data[0]
            for i in 0..<n {
                let v = Float(p[i * step]) / 32768
                sum += v * v
            }
        } else {
            return 0
        }
        let r = (sum / Float(n)).squareRoot()
        return r.isFinite ? r : 0
    }
}

/// The sentence being spoken, kept as 16 kHz mono 16-bit PCM (at most `maxSeconds`) for AI listening on the server,
/// with a simple speech-level meter so the app can tell when the speaker pauses even with no recognizer running.
/// Fed on the audio thread from the microphone tap, read on the main actor; a lock guards the state.
final class UtteranceRecorder: @unchecked Sendable {
    struct Activity: Equatable, Sendable {
        /// Seconds recorded so far.
        var seconds: Double
        /// Seconds since the last buffer that sounded like speech; nil before any.
        var sinceSpeech: Double?
        /// The `maxSeconds` cap was reached.
        var full: Bool
        /// Seconds since the first buffer that sounded like speech; nil before any (the language probe waits for 2.5 s).
        var speechSeconds: Double? = nil
    }

    static let sampleRate = 16_000
    /// RMS level (fraction of full scale) below which a buffer is never speech: about -34 dBFS. Above it, a buffer is
    /// speech when it is also well above the room's noise floor (a busy shop is loud).
    static let speechLevel: Float = 0.02
    /// Shortest recording worth sending: 0.2 s of 16-bit samples.
    static let minBytes = sampleRate / 5 * 2

    let maxSeconds: Double
    private let lock = NSLock()
    private let target: AVAudioFormat
    private var conversion: Conversion?
    private var sourceFormat: AVAudioFormat?
    private var pcm = Data()
    private var frames = 0
    private var lastSpeechFrame: Int?
    private var firstSpeechFrame: Int?
    /// Follows the quietest level quickly and rises slowly (about 2% a second), so it tracks the room, not the voice.
    private var noiseFloor: Float = 0.005

    /// Hands-free: until speech is heard only the last half second is kept, so a recorder that waits through a long
    /// quiet still has room for the sentence (and its first syllable).
    private let rolling: Bool
    /// Frames dropped from the front while rolling.
    private var base = 0
    static let preRollSeconds = 0.5

    init?(maxSeconds: Double = 28, rolling: Bool = false) {
        guard let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(Self.sampleRate), channels: 1, interleaved: true) else {
            return nil
        }
        self.target = target
        self.maxSeconds = maxSeconds
        self.rolling = rolling
    }

    private var maxBytes: Int { Int(maxSeconds * Double(Self.sampleRate)) * 2 }

    /// Audio thread: converts one microphone buffer and keeps it.
    func append(_ buffer: AVAudioPCMBuffer) {
        lock.lock()
        defer { lock.unlock() }
        guard pcm.count < maxBytes, buffer.frameLength > 0 else { return }
        if conversion == nil || sourceFormat != buffer.format {
            conversion = AVAudioConverter(from: buffer.format, to: target).map { Conversion(converter: $0, format: target) }
            sourceFormat = buffer.format
        }
        guard let out = conversion?.convert(buffer), let samples = out.int16ChannelData?[0] else { return }
        let n = Int(out.frameLength)
        guard n > 0 else { return }
        var sum: Float = 0
        for i in 0..<n {
            let v = Float(samples[i]) / 32768
            sum += v * v
        }
        let rms = (sum / Float(n)).squareRoot()
        noiseFloor = rms < noiseFloor ? rms : noiseFloor + (rms - noiseFloor) * 0.001
        if rms >= max(Self.speechLevel, noiseFloor * 3) {
            lastSpeechFrame = frames + n
            if firstSpeechFrame == nil { firstSpeechFrame = frames }
        }
        frames += n
        let bytes = min(n * 2, maxBytes - pcm.count)
        samples.withMemoryRebound(to: UInt8.self, capacity: n * 2) { raw in
            pcm.append(raw, count: bytes)
        }
        if rolling && firstSpeechFrame == nil {
            let keep = Int(Self.preRollSeconds * Double(Self.sampleRate)) * 2
            if pcm.count > keep * 4 {
                let drop = pcm.count - keep
                pcm = pcm.subdata(in: drop..<pcm.count)
                base += drop / 2
            }
        }
    }

    var activity: Activity {
        lock.withLock {
            let rate = Double(Self.sampleRate)
            return Activity(seconds: Double(frames) / rate, sinceSpeech: lastSpeechFrame.map { Double(frames - $0) / rate }, full: pcm.count >= maxBytes,
                            speechSeconds: firstSpeechFrame.map { Double(frames - $0) / rate })
        }
    }

    /// The recording as a WAV file, or nil when nothing that sounded like speech was heard.
    func wav() -> Data? {
        lock.withLock {
            guard lastSpeechFrame != nil, pcm.count >= Self.minBytes else { return nil }
            return Self.wav(pcm: pcm, sampleRate: Self.sampleRate)
        }
    }

    /// The start of the speech so far as a WAV file, for the language probe: from a quarter second before the first
    /// speech, at most `maxSeconds` long. nil before any speech.
    func snapshot(maxSeconds: Double = 6) -> Data? {
        lock.withLock {
            guard let first = firstSpeechFrame else { return nil }
            let from = max(0, first - base - Self.sampleRate / 4) * 2
            let to = min(pcm.count, from + Int(maxSeconds * Double(Self.sampleRate)) * 2)
            guard to - from >= Self.minBytes else { return nil }
            return Self.wav(pcm: pcm.subdata(in: from..<to), sampleRate: Self.sampleRate)
        }
    }

    /// A RIFF/WAVE file around little-endian PCM.
    static func wav(pcm: Data, sampleRate: Int, channels: Int = 1, bitsPerSample: Int = 16) -> Data {
        var header: [UInt8] = []
        header.reserveCapacity(44)
        func ascii(_ s: String) { header.append(contentsOf: Array(s.utf8)) }
        func le32(_ v: Int) {
            let u = UInt32(truncatingIfNeeded: v)
            header.append(contentsOf: [UInt8(u & 0xFF), UInt8((u >> 8) & 0xFF), UInt8((u >> 16) & 0xFF), UInt8((u >> 24) & 0xFF)])
        }
        func le16(_ v: Int) {
            let u = UInt16(truncatingIfNeeded: v)
            header.append(contentsOf: [UInt8(u & 0xFF), UInt8(u >> 8)])
        }
        let blockAlign = channels * bitsPerSample / 8
        ascii("RIFF"); le32(36 + pcm.count); ascii("WAVE")
        ascii("fmt "); le32(16); le16(1); le16(channels); le32(sampleRate); le32(sampleRate * blockAlign); le16(blockAlign); le16(bitsPerSample)
        ascii("data"); le32(pcm.count)
        var out = Data(header)
        out.append(pcm)
        return out
    }
}

/// The live stream's audio (v9c): each microphone buffer converted to 16 kHz mono 16-bit PCM and cut into 100 ms frames
/// (PCMFramer), handed to `onFrame` on the audio thread. A lock guards the converter and the framer.
final class StreamTap: @unchecked Sendable {
    private let lock = NSLock()
    private let target: AVAudioFormat
    private var conversion: Conversion?
    private var sourceFormat: AVAudioFormat?
    private var framer = PCMFramer()
    private let onFrame: @Sendable (Data) -> Void

    init?(onFrame: @escaping @Sendable (Data) -> Void) {
        guard let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(PCMFramer.sampleRate), channels: 1,
                                         interleaved: true) else { return nil }
        self.target = target
        self.onFrame = onFrame
    }

    /// Audio thread.
    func append(_ buffer: AVAudioPCMBuffer) {
        guard buffer.frameLength > 0 else { return }
        lock.lock()
        if conversion == nil || sourceFormat != buffer.format {
            conversion = AVAudioConverter(from: buffer.format, to: target).map { Conversion(converter: $0, format: target) }
            sourceFormat = buffer.format
            framer.reset()
        }
        var frames: [Data] = []
        if let out = conversion?.convert(buffer), let samples = out.int16ChannelData?[0] {
            let n = Int(out.frameLength)
            if n > 0 { frames = framer.push(Data(bytes: samples, count: n * 2)) }
        }
        lock.unlock()
        for f in frames { onFrame(f) }
    }
}

/// Streaming sample-rate and sample-format conversion, used only from the audio thread.
private final class Conversion: @unchecked Sendable {
    let converter: AVAudioConverter
    let format: AVAudioFormat

    init(converter: AVAudioConverter, format: AVAudioFormat) {
        self.converter = converter
        self.format = format
    }

    func convert(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        let ratio = format.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
        let feed = Feed(buffer)
        var error: NSError?
        let status = converter.convert(to: out, error: &error) { _, inputStatus in
            if let next = feed.take() {
                inputStatus.pointee = .haveData
                return next
            }
            // No more input for now; keep the converter's state for the next buffer.
            inputStatus.pointee = .noDataNow
            return nil
        }
        guard status != .error, error == nil, out.frameLength > 0 else { return nil }
        return out
    }
}

/// Hands one buffer to the converter exactly once.
private final class Feed: @unchecked Sendable {
    private var buffer: AVAudioPCMBuffer?
    init(_ buffer: AVAudioPCMBuffer) { self.buffer = buffer }
    func take() -> AVAudioPCMBuffer? {
        defer { buffer = nil }
        return buffer
    }
}
