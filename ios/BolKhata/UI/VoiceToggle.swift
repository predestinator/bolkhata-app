import SwiftUI

// v9n: spoken replies on or off, from the home screen's top row, for owners who would rather read the screen.

/// The reply voice's switch. Off is "Text only" (VoiceMode.text, `speak` off); on brings back the voice chosen before
/// (Automatic, AI or iPhone), since only `speak` changes. Kept in the book's settings like every other setting.
struct VoiceToggle: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let on = model.profile.speak
        let lang = model.lang
        Button { model.setVoice(on: !on) } label: {
            Image(systemName: on ? "speaker.wave.2.fill" : "speaker.slash.fill")
                .font(.title2.weight(.semibold))
                .foregroundStyle(on ? Theme.accent : Theme.inkSoft)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 52, height: 52)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: L10n.t(.voiceMode, lang)))
        .accessibilityValue(Text(verbatim: L10n.t(on ? model.profile.voice.label : .vmText, lang)))
    }
}

/// The home screen's top row: the voice line, the voice switch at its end, and under it, while the top half is idle,
/// the shop detail being asked about (SetupAskLine). The line hangs over the top half rather than taking room from
/// it, so nothing below moves when it comes or goes.
struct HomeTopBar<Line: View>: View {
    @ViewBuilder let line: Line

    var body: some View {
        HStack(spacing: 0) {
            line
            VoiceToggle()
                .padding(.trailing, 4)
        }
        .overlay(alignment: .bottom) {
            SetupAskLine()
                .alignmentGuide(.bottom) { d in d[.top] }
        }
        .zIndex(1)
    }
}

extension AppModel {
    /// The top row's voice switch. Off also stops what is being said now.
    func setVoice(on: Bool) {
        play(.tick)
        profile.speak = on
        if !on { speaker.stop() }
        ledger.save()
    }
}
