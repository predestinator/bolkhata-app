import AVFAudio
import CoreHaptics
import Foundation

/// The ticket machine's feel: a conductor's "katta-katta" double punch, a soft wooden "tak" as each piece of a deal
/// locks, a stamp and a bright upward "zap" on save, a low thud on cancel. Haptics come from Core Haptics; sounds are synthesized at launch, no audio files.
@MainActor
final class Feel {
    enum Cue { case punch, tick, ok, no }

    private let haptics = Haptics()
    private let sounds = Sounds()
    var soundOn = true
    var hapticsOn = true

    func play(_ cue: Cue) {
        if hapticsOn { haptics.play(cue) }
        if soundOn { sounds.play(cue) }
    }

    /// The sound alone (v9k: the talk button makes its own clicks in Core Haptics).
    func sound(_ cue: Cue, enabled: Bool) {
        if enabled { sounds.play(cue) }
    }

    func prepare() {
        haptics.prepare()
        sounds.prepare()
    }
}

// MARK: - Haptics

@MainActor
private final class Haptics {
    private var engine: CHHapticEngine?
    private var supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics

    func prepare() {
        guard supported, engine == nil else { return }
        do {
            let e = try CHHapticEngine()
            e.playsHapticsOnly = true
            e.isAutoShutdownEnabled = true
            e.resetHandler = { @Sendable [weak self] in
                Task { @MainActor [weak self] in self?.restart() }
            }
            e.stoppedHandler = { @Sendable _ in }
            try e.start()
            engine = e
        } catch {
            supported = false
        }
    }

    private func restart() {
        do { try engine?.start() } catch { engine = nil }
    }

    func play(_ cue: Feel.Cue) {
        prepare()
        guard let engine else { return }
        do {
            let pattern = try CHHapticPattern(events: Self.events(cue), parameters: [])
            let player = try engine.makePlayer(with: pattern)
            try engine.start()
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            // A missed haptic is not worth interrupting the shopkeeper for.
        }
    }

    private static func transient(_ time: TimeInterval, intensity: Float, sharpness: Float) -> CHHapticEvent {
        CHHapticEvent(eventType: .hapticTransient, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
        ], relativeTime: time)
    }

    private static func continuous(_ time: TimeInterval, duration: TimeInterval, intensity: Float, sharpness: Float) -> CHHapticEvent {
        CHHapticEvent(eventType: .hapticContinuous, parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
        ], relativeTime: time, duration: duration)
    }

    private static func events(_ cue: Feel.Cue) -> [CHHapticEvent] {
        switch cue {
        case .punch: // katta-katta: two hard, sharp strikes
            [transient(0, intensity: 1.0, sharpness: 1.0), transient(0.095, intensity: 0.85, sharpness: 0.9)]
        case .tick: // tak: light and crisp
            [transient(0, intensity: 0.5, sharpness: 0.75)]
        case .ok: // the stamp lands (heavy, dull), then the zap (sharp) and a short success swell
            [transient(0, intensity: 1.0, sharpness: 0.3), transient(0.07, intensity: 0.9, sharpness: 1.0),
             continuous(0.12, duration: 0.18, intensity: 0.4, sharpness: 0.5)]
        case .no: // a low, dull thud
            [transient(0, intensity: 0.8, sharpness: 0.1), continuous(0.01, duration: 0.09, intensity: 0.4, sharpness: 0.05)]
        }
    }
}

// MARK: - Sounds

/// Plays short synthesized buffers through its own AVAudioEngine.
@MainActor
private final class Sounds {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let format: AVAudioFormat
    private var buffers: [Feel.Cue: AVAudioPCMBuffer] = [:]
    private var wired = false

    init() {
        format = AVAudioFormat(standardFormatWithSampleRate: Synth.rate, channels: 1)!
    }

    func prepare() {
        guard !wired else { return }
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        for cue in [Feel.Cue.punch, .tick, .ok, .no] { buffers[cue] = Synth.buffer(Synth.samples(cue), format: format) }
        wired = true
    }

    func play(_ cue: Feel.Cue) {
        prepare()
        guard let buffer = buffers[cue] else { return }
        do {
            if !engine.isRunning { try engine.start() }
            player.scheduleBuffer(buffer, at: nil, options: [.interrupts])
            if !player.isPlaying { player.play() }
        } catch {
            // The audio session may be busy (a call); the haptic still lands.
        }
    }
}

/// Sound synthesis. Everything is a sum of decaying partials plus a little noise.
enum Synth {
    static let rate: Double = 44_100

    static func buffer(_ samples: [Float], format: AVAudioFormat) -> AVAudioPCMBuffer? {
        guard let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
              let channel = b.floatChannelData?[0] else { return nil }
        b.frameLength = AVAudioFrameCount(samples.count)
        for (i, s) in samples.enumerated() { channel[i] = s }
        return b
    }

    /// One metal strike of a ticket punch: three inharmonic partials, a click of noise, a low thump.
    private static func strike(into out: inout [Float], at start: Double, pitch: Double, level: Float) {
        var seed: UInt32 = 0x9E3779B9
        let partials: [(Double, Double, Float)] = [(1850, 0.018, 0.5), (3150, 0.012, 0.3), (4400, 0.008, 0.2)]
        let first = Int(start * rate)
        let length = Int(0.12 * rate)
        for i in 0..<length where first + i < out.count {
            let t = Double(i) / rate
            var v: Float = 0
            for (f, tau, a) in partials { v += a * Float(sin(2 * .pi * f * pitch * t) * exp(-t / tau)) }
            seed = seed &* 1_664_525 &+ 1_013_904_223
            let noise = Float(Int32(bitPattern: seed)) / Float(Int32.max)
            v += 0.5 * noise * Float(exp(-t / 0.003))
            v += 0.6 * Float(sin(2 * .pi * 150 * t) * exp(-t / 0.03))
            out[first + i] += v * level
        }
    }

    private static func tone(into out: inout [Float], at start: Double, frequency: Double, duration: Double, level: Float) {
        let first = Int(start * rate)
        for i in 0..<Int(duration * rate) where first + i < out.count {
            let t = Double(i) / rate
            let attack = min(1, t / 0.005)
            let env = attack * exp(-t / 0.25)
            let v = sin(2 * .pi * frequency * t) + 0.3 * sin(2 * .pi * frequency * 2 * t) + 0.1 * sin(2 * .pi * frequency * 3 * t)
            out[first + i] += Float(v * env) * level
        }
    }

    static func samples(_ cue: Feel.Cue) -> [Float] {
        var out: [Float]
        switch cue {
        case .punch:
            out = [Float](repeating: 0, count: Int(0.26 * rate))
            strike(into: &out, at: 0, pitch: 1.0, level: 1)
            strike(into: &out, at: 0.095, pitch: 0.92, level: 0.85)
        case .tick:
            // tak: a small wood block, a hollow body note with a brighter knock and a click of noise on top.
            out = [Float](repeating: 0, count: Int(0.05 * rate))
            var seed: UInt32 = 0x2545F491
            for i in out.indices {
                let t = Double(i) / rate
                seed = seed &* 1_664_525 &+ 1_013_904_223
                let noise = Double(Int32(bitPattern: seed)) / Double(Int32.max)
                let body = 0.55 * sin(2 * .pi * 1180 * t) * exp(-t / 0.007)
                let knock = 0.25 * sin(2 * .pi * 2650 * t) * exp(-t / 0.003)
                out[i] = Float((body + knock + 0.3 * noise * exp(-t / 0.0012)) * 0.6)
            }
        case .ok:
            // The stamp: a dull thump with a click; then the zap, a quick upward sweep, and a short bright tail.
            out = [Float](repeating: 0, count: Int(0.6 * rate))
            var seed: UInt32 = 0x68E31DA4
            var phase = 0.0
            for i in out.indices {
                let t = Double(i) / rate
                seed = seed &* 1_664_525 &+ 1_013_904_223
                let noise = Double(Int32(bitPattern: seed)) / Double(Int32.max)
                var v = 0.9 * sin(2 * .pi * 105 * t) * exp(-t / 0.035) + 0.4 * noise * exp(-t / 0.004)
                let z = t - 0.06
                if z >= 0 && z < 0.2 {
                    let f = 520 * pow(5.2, min(1, z / 0.11))
                    phase += 2 * .pi * f / rate
                    let env = min(1, z / 0.004) * exp(-z / 0.07)
                    v += 0.5 * sin(phase) * env + 0.15 * sin(2 * phase) * env
                }
                out[i] = Float(v)
            }
            tone(into: &out, at: 0.17, frequency: 2637, duration: 0.35, level: 0.22)
        case .no:
            out = [Float](repeating: 0, count: Int(0.35 * rate))
            for i in out.indices {
                let t = Double(i) / rate
                out[i] = Float(sin(2 * .pi * 95 * t) * exp(-t / 0.06) + 0.6 * sin(2 * .pi * 60 * t) * exp(-t / 0.09)) * 0.7
            }
        }
        let peak = out.map(abs).max() ?? 1
        let gain: Float = peak > 0 ? 0.8 / peak : 1
        return out.map { $0 * gain }
    }
}
