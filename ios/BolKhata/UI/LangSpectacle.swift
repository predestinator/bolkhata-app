import SwiftUI

// v9n: the app follows the language the owner speaks. When speech switches it (the deal session's 'lang:<code>' event,
// or the live language confirmation), the new language's own letters fill the screen for a moment, large, with its
// name under them and a soft tap; then they dissolve and every word on screen is in that language.

/// The first letters of each language's alphabet, in its own script: what the switch shows.
enum LangLetters {
    static func letters(_ lang: Lang) -> String {
        switch lang {
        case .hi: "अ आ क"
        case .bn: "অ আ ক"
        case .mr: "अ आ ळ"
        case .te: "అ ఆ క"
        case .ta: "அ ஆ க"
        case .gu: "અ આ ક"
        case .kn: "ಅ ಆ ಕ"
        case .or: "ଅ ଆ କ"
        case .ml: "അ ആ ക"
        case .pa: "ਅ ਆ ਕ"
        case .en: "A a"
        }
    }
}

/// The language the deal session switched to ('lang:<code>' in a snapshot's events; the last when there are several).
/// The session emits it only for confident speech: 0.85 or surer, three words or more, and for a language without a
/// script of its own, two sentences running (src/session.js heardLang).
enum SessionLang {
    static func switched(_ events: [String]) -> Lang? {
        for e in events.reversed() where e.hasPrefix("lang:") {
            if let l = Lang(tag: String(e.dropFirst(5))) { return l }
        }
        return nil
    }
}

/// One switch of the app's language by speech. A newer one replaces the one on show.
struct LangSpectacleMoment: Equatable, Identifiable, Sendable {
    let id = UUID()
    let lang: Lang
}

enum LangSpectacleTiming {
    /// The letters stand this long; the dissolve after it brings the whole moment to about 900 ms.
    static let hold: Duration = .milliseconds(650)
    static let dissolve: Double = 0.25
    /// The size of the letters, in points (they shrink only when a script will not fit the width).
    static let letterSize: CGFloat = 132
}

extension View {
    /// The language switch, over everything. Applied once, at the app's root.
    func langSpectacle(_ model: AppModel) -> some View { modifier(LangSpectacleModifier(model: model)) }
}

private struct LangSpectacleModifier: ViewModifier {
    let model: AppModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        let moment = model.langSpectacle
        let hapticsOn = model.profile.haptics
        content
            .overlay {
                ZStack {
                    if let moment {
                        LangSpectacleLayer(moment: moment, reduceMotion: reduceMotion)
                            .id(moment.id)
                            .transition(.opacity)
                    }
                }
                .animation(.easeInOut(duration: LangSpectacleTiming.dissolve), value: moment?.id)
            }
            .sensoryFeedback(.impact(flexibility: .soft, intensity: 0.6), trigger: moment?.id) { _, new in new != nil && hapticsOn }
            .task(id: moment?.id) {
                guard let moment else { return }
                AccessibilityNotification.Announcement(moment.lang.nativeName).post()
                try? await Task.sleep(for: LangSpectacleTiming.hold)
                guard !Task.isCancelled, model.langSpectacle?.id == moment.id else { return }
                model.langSpectacle = nil
            }
    }
}

/// The letters and the language's name on the page colour, covering the screen while the words under it change.
private struct LangSpectacleLayer: View {
    let moment: LangSpectacleMoment
    let reduceMotion: Bool
    @State private var shown = false

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            VStack(spacing: 20) {
                Text(verbatim: LangLetters.letters(moment.lang))
                    .font(.system(size: LangSpectacleTiming.letterSize, weight: .bold))
                    .foregroundStyle(Theme.accent)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .fixedSize(horizontal: false, vertical: true)
                Text(verbatim: moment.lang.nativeName)
                    .font(.system(size: 36, weight: .semibold))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
            }
            .padding(.horizontal, 24)
            .scaleEffect(shown || reduceMotion ? 1 : 0.7)
            .opacity(shown ? 1 : 0)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear {
            withAnimation(reduceMotion ? .easeOut(duration: 0.15) : .spring(response: 0.32, dampingFraction: 0.72)) { shown = true }
        }
    }
}
