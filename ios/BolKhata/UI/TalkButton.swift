import SwiftUI

/// The one talk button (v9e), bottom centre in thumb reach. Press and hold: the words said until release are the owner's
/// (one sentence, held). A press shorter than TalkPress.tapLimit is a tap: it saves a ready card, or shows "Hold to
/// speak". The voice line above is the only status; the button only grows a little while held.
struct TalkButton: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pressedAt: Date?
    @State private var holdTimer: Task<Void, Never>?
    @State private var hint = false
    @State private var hintTask: Task<Void, Never>?

    static let size: CGFloat = 96
    /// v9i: the button's whole row, reserved at its held size (x1.12) plus the hint line, so nothing above it moves or
    /// reaches under it.
    static let rowHeight: CGFloat = (size * 1.12).rounded(.up) + 4 + 30

    var body: some View {
        let lang = model.lang
        let holding = model.holding
        let hapticsOn = model.profile.haptics
        VStack(spacing: 4) {
            Circle()
                .fill(Theme.accent)
                .frame(width: Self.size, height: Self.size)
                .overlay {
                    Image(systemName: "mic.fill")
                        .font(.system(size: 40, weight: .semibold))
                        .foregroundStyle(Theme.background)
                }
                .scaleEffect(holding ? 1.12 : 1)
                .animation(reduceMotion ? nil : .spring(duration: 0.18), value: holding)
                .contentShape(Circle())
                .gesture(press)
                .sensoryFeedback(.impact(weight: .light), trigger: holding) { _, now in now && hapticsOn }
                .frame(width: (Self.size * 1.12).rounded(.up), height: (Self.size * 1.12).rounded(.up))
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
            .onChanged { _ in
                guard pressedAt == nil else { return }
                pressedAt = .now
                let m = model
                holdTimer = Task { @MainActor in
                    try? await Task.sleep(for: .seconds(TalkPress.tapLimit))
                    guard !Task.isCancelled else { return }
                    m.holdBegan()
                }
            }
            .onEnded { _ in
                pressedAt = nil
                holdTimer?.cancel()
                holdTimer = nil
                if model.holding {
                    model.holdEnded()
                    model.play(.tick)
                } else {
                    // The hold never began (released within TalkPress.tapLimit): a tap.
                    tapped()
                }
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
