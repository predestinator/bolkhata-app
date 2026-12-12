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

    /// Starts the microphone. `target` nil means the hardware format.
    func start(target: AVAudioFormat?, onBuffer: @escaping @Sendable (AVAudioPCMBuffer) -> Void) throws {
        stop()
        try Self.configureSession()
        let input = engine.inputNode
        let hardware = input.outputFormat(forBus: 0)
        guard hardware.sampleRate > 0, hardware.channelCount > 0 else { throw CaptureError.noMicrophone }
        var conversion: Conversion?
        if let target, target != hardware {
            guard let converter = AVAudioConverter(from: hardware, to: target) else { throw CaptureError.converter }
            conversion = Conversion(converter: converter, format: target)
        }
        Self.installTap(on: input, format: hardware, conversion: conversion, onBuffer: onBuffer)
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
    private static func installTap(on input: AVAudioInputNode, format: AVAudioFormat, conversion: Conversion?, onBuffer: @escaping @Sendable (AVAudioPCMBuffer) -> Void) {
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in
            if let conversion {
                if let out = conversion.convert(buffer) { onBuffer(out) }
            } else {
                onBuffer(buffer)
            }
        }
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
