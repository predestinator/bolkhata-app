import CoreHaptics
import SwiftUI
import UIKit

/// The one talk button (v9e), bottom centre in thumb reach. Press and hold: the words said until release are the owner's
/// (one sentence, held). A press shorter than TalkPress.tapLimit is a tap: it saves a ready card, or shows "Hold to
/// speak". The voice line above is the only status.
///
/// v9k: a physical button. A raised cap sits on a darker base; the first touch sinks it into the base with a sharp click
/// (no delay), a faint rumble follows the voice while held, and release springs it back with a lighter click. A ring
/// around it moves with the microphone level while held.
struct TalkButton: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @GestureState private var touching = false
    @State private var pressedAt: Date?
    @State private var holdTimer: Task<Void, Never>?
    @State private var hint = false
    @State private var hintTask: Task<Void, Never>?

    static let size: CGFloat = 96
    /// How far the cap stands above its base; pressed, it sinks to 0.
    static let travel: CGFloat = 6
    /// v9i: the button's whole row, reserved at its held size (x1.12) plus the hint line, so nothing above it moves or
    /// reaches under it.
    static let rowHeight: CGFloat = (size * 1.12).rounded(.up) + 4 + 30

    var body: some View {
        let lang = model.lang
        let holding = model.holding
        let down = touching || holding
        VStack(spacing: 4) {
            TalkCap(down: down, holding: holding, level: max(0, model.micLevel), reduceMotion: reduceMotion)
                .frame(width: (Self.size * 1.12).rounded(.up), height: (Self.size * 1.12).rounded(.up))
                .contentShape(Circle())
                .gesture(press)
            // Space kept so nothing moves when the hint shows.
            Text(verbatim: L10n.t(.holdToSpeak, lang))
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(Theme.inkSoft)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(height: 30)
                .opacity(hint ? 1 : 0)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity)
        .onAppear { TalkHaptics.shared.prepare() }
        .onChange(of: holding) { _, now in
            if now { TalkHaptics.shared.startRumble(enabled: model.profile.haptics) } else { TalkHaptics.shared.stopRumble() }
        }
        .onChange(of: model.micLevel) { _, level in
            if holding { TalkHaptics.shared.follow(level) }
        }
        .onChange(of: touching) { _, now in
            // The system took the touch away (a call, a sheet) without an end: finish the press all the same.
            if !now, pressedAt != nil { released() }
        }
        .accessibilityElement()
        .accessibilityLabel(Text(verbatim: L10n.t(.holdToSpeak, lang)))
        .accessibilityValue(Text(verbatim: holding ? L10n.t(.listening, lang) : ""))
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { tapped() }
        .accessibilityAction(.magicTap) { model.toggleTalk() }
        .accessibilityAction(named: Text(verbatim: L10n.t(.holdToSpeak, lang))) { model.toggleTalk() }
    }

    private var press: some Gesture {
        DragGesture(minimumDistance: 0)
            .updating($touching) { _, state, _ in state = true }
            .onChanged { _ in
                guard pressedAt == nil else { return }
                pressedAt = .now
                TalkHaptics.shared.clickDown(enabled: model.profile.haptics)
                let m = model
                holdTimer = Task { @MainActor in
                    try? await Task.sleep(for: .seconds(TalkPress.tapLimit))
                    guard !Task.isCancelled else { return }
                    m.holdBegan()
                }
            }
            .onEnded { _ in
                if pressedAt != nil { released() }
            }
    }

    private func released() {
        pressedAt = nil
        holdTimer?.cancel()
        holdTimer = nil
        TalkHaptics.shared.clickUp(enabled: model.profile.haptics)
        if model.holding {
            model.holdEnded()
            model.feel.sound(.tick, enabled: model.profile.sound)
        } else {
            // The hold never began (released within TalkPress.tapLimit): a tap.
            tapped()
        }
    }

    private func tapped() {
        if model.talkTapped() { return }
        hint = true
        hintTask?.cancel()
        hintTask = Task { @MainActor in
            try? await Task.sleep(for: .seconds(1.6))
            guard !Task.isCancelled else { return }
            hint = false
        }
    }
}

/// The button itself: a raised cap with a light top edge on a darker base ring, a soft shadow under it. Down, the cap
/// sits in the base, the shadow tightens and it shrinks a touch. While held, a ring follows the microphone.
private struct TalkCap: View {
    let down: Bool
    let holding: Bool
    let level: Double
    let reduceMotion: Bool

    var body: some View {
        let size = TalkButton.size
        let base = Theme.accent.mix(with: .black, by: 0.35)
        let press: Animation = reduceMotion ? .easeOut(duration: 0.08) : .spring(response: 0.18, dampingFraction: 0.6)
        ZStack {
            // The live ring: it swells with the voice (with Reduce Motion it only brightens).
            Circle()
                .stroke(Theme.accent.opacity(0.25 + 0.5 * min(1, level)), lineWidth: 4)
                .frame(width: size + 8, height: size + 8)
                .scaleEffect(reduceMotion ? 1 : 1 + 0.08 * min(1, level))
                .opacity(holding ? 1 : 0)
                .animation(.easeOut(duration: 0.08), value: level)
                .animation(.easeOut(duration: 0.12), value: holding)
            // The base the cap sinks into.
            Circle()
                .fill(base)
                .frame(width: size, height: size)
                .shadow(color: .black.opacity(down ? 0.14 : 0.30), radius: down ? 2 : 9, y: down ? 1 : 7)
            // The cap.
            Circle()
                .fill(Theme.accent)
                .overlay {
                    // The light catching its top edge.
                    Circle()
                        .fill(LinearGradient(colors: [.white.opacity(0.34), .white.opacity(0)], startPoint: .top, endPoint: .center))
                        .padding(3)
                }
                .overlay {
                    Circle().strokeBorder(.white.opacity(0.18), lineWidth: 1)
                }
                .overlay {
                    Image(systemName: "mic.fill")
                        .font(.system(size: 40, weight: .semibold))
                        .foregroundStyle(Theme.background)
                }
                .frame(width: size, height: size)
                .offset(y: down ? 0 : -TalkButton.travel)
        }
        .offset(y: TalkButton.travel / 2)
        .scaleEffect(down ? 0.96 : 1)
        .animation(press, value: down)
        .accessibilityHidden(true)
    }
}

/// The talk button's feel in Core Haptics: one engine, made once and kept warm, restarted when the system stops or
/// resets it. A sharp click on press, a faint rumble that follows the voice while held, a lighter click on release.
/// Without Core Haptics, a rigid impact for the clicks only.
@MainActor
final class TalkHaptics {
    static let shared = TalkHaptics()

    private var engine: CHHapticEngine?
    private var rumble: (any CHHapticAdvancedPatternPlayer)?
    private var supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics
    private let fallback = UIImpactFeedbackGenerator(style: .rigid)
    private var lastFollow: Date = .distantPast

    /// The rumble's strength while held, from the microphone level (0...1).
    nonisolated static func rumbleIntensity(_ level: Double) -> Float {
        Float(0.05 + 0.20 * min(1, max(0, level)))
    }

    func prepare() {
        guard supported else {
            fallback.prepare()
            return
        }
        guard engine == nil else { return }
        do {
            let e = try CHHapticEngine()
            e.playsHapticsOnly = true
            e.isAutoShutdownEnabled = false
            e.resetHandler = { @Sendable [weak self] in
                Task { @MainActor [weak self] in self?.restart() }
            }
            e.stoppedHandler = { @Sendable [weak self] _ in
                Task { @MainActor [weak self] in self?.restart() }
            }
            try e.start()
            engine = e
        } catch {
            supported = false
            fallback.prepare()
        }
    }

    private func restart() {
        rumble = nil
        do { try engine?.start() } catch { engine = nil }
    }

    func clickDown(enabled: Bool) { click(enabled: enabled, intensity: 1.0, sharpness: 0.8) }
    func clickUp(enabled: Bool) { click(enabled: enabled, intensity: 0.6, sharpness: 0.9) }

    private func click(enabled: Bool, intensity: Float, sharpness: Float) {
        guard enabled else { return }
        prepare()
        guard let engine else {
            fallback.impactOccurred(intensity: CGFloat(intensity))
            fallback.prepare()
            return
        }
        do {
            let event = CHHapticEvent(eventType: .hapticTransient, parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness),
            ], relativeTime: 0)
            let player = try engine.makePlayer(with: try CHHapticPattern(events: [event], parameters: []))
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            fallback.impactOccurred(intensity: CGFloat(intensity))
        }
    }

    /// A long, soft, looping rumble whose strength is then moved by `follow`.
    func startRumble(enabled: Bool) {
        stopRumble()
        guard enabled, supported else { return }
        prepare()
        guard let engine else { return }
        do {
            let event = CHHapticEvent(eventType: .hapticContinuous, parameters: [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: 1.0),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.25),
            ], relativeTime: 0, duration: 10)
            let start = CHHapticDynamicParameter(parameterID: .hapticIntensityControl, value: Self.rumbleIntensity(0), relativeTime: 0)
            let player = try engine.makeAdvancedPlayer(with: try CHHapticPattern(events: [event], parameters: [start]))
            player.loopEnabled = true
            try player.start(atTime: CHHapticTimeImmediate)
            rumble = player
        } catch {
            rumble = nil
        }
    }

    /// The rumble follows the voice, at most about 20 times a second.
    func follow(_ level: Double) {
        guard let rumble else { return }
        let now = Date.now
        guard now.timeIntervalSince(lastFollow) >= 0.05 else { return }
        lastFollow = now
        let p = CHHapticDynamicParameter(parameterID: .hapticIntensityControl, value: Self.rumbleIntensity(level), relativeTime: 0)
        try? rumble.sendParameters([p], atTime: CHHapticTimeImmediate)
    }

    func stopRumble() {
        try? rumble?.stop(atTime: CHHapticTimeImmediate)
        rumble = nil
    }
}
