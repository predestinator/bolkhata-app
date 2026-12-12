import AVFAudio
import Foundation

/// Microphone capture with AVAudioEngine. Buffers are handed out on the audio thread, already converted to the
/// format the recognizer asked for. Not actor-isolated on purpose: the tap block runs on a real-time thread.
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

    /// Starts the microphone. `target` nil means the hardware format. `recorder`, if given, keeps the sentence for
    /// AI listening; `onBuffer` nil means only the recorder is fed (no recognizer on the phone for this language).
    func start(target: AVAudioFormat?, recorder: UtteranceRecorder? = nil, onBuffer: (@Sendable (AVAudioPCMBuffer) -> Void)?) throws {
        stop()
        try Self.configureSession()
        let input = engine.inputNode
        let hardware = input.outputFormat(forBus: 0)
        guard hardware.sampleRate > 0, hardware.channelCount > 0 else { throw CaptureError.noMicrophone }
        var conversion: Conversion?
        if onBuffer != nil, let target, target != hardware {
            guard let converter = AVAudioConverter(from: hardware, to: target) else { throw CaptureError.converter }
            conversion = Conversion(converter: converter, format: target)
        }
        Self.installTap(on: input, format: hardware, conversion: conversion, recorder: recorder, onBuffer: onBuffer)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            throw error
        }
        lock.withLock { running = true }
    }

    func stop() {
        let wasRunning = lock.withLock { () -> Bool in
            defer { running = false }
            return running
        }
        guard wasRunning else { return }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }

    // Static and nonisolated so the closure is not tied to any actor; it runs on the audio thread.
    private static func installTap(on input: AVAudioInputNode, format: AVAudioFormat, conversion: Conversion?, recorder: UtteranceRecorder?,
                                   onBuffer: (@Sendable (AVAudioPCMBuffer) -> Void)?) {
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in
            recorder?.append(buffer)
            guard let onBuffer else { return }
            if let conversion {
                if let out = conversion.convert(buffer) { onBuffer(out) }
            } else {
                onBuffer(buffer)
            }
        }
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

    init?(maxSeconds: Double = 28) {
        guard let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(Self.sampleRate), channels: 1, interleaved: true) else {
            return nil
        }
        self.target = target
        self.maxSeconds = maxSeconds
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
            let from = max(0, first - Self.sampleRate / 4) * 2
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
