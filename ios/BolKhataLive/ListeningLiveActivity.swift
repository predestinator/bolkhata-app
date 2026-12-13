import ActivityKit
import SwiftUI
import WidgetKit

// The listening island. Live Activity views cannot run timers, so every movement is a new state from the app (at most
// 4 a second): the bars take their heights from `level`, and each change animates with .snappy.
//
//   listening  calm low bars          hearing  bars follow the voice      held  brighter bars in a pressed ring
//   thinking   bars fold to dots, one lit dot rolling (its place is the level's fifth)
//   ready      the amount              saved    a checkmark

struct ListeningLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ListeningAttributes.self) { context in
            LockBanner(state: context.state)
                .activitySystemActionForegroundColor(Island.accent)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    PhaseGlyph(phase: state.phase)
                        .font(.title2)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let amount = state.amount {
                        Text(amount)
                            .font(.title2.weight(.semibold))
                            .monospacedDigit()
                            .contentTransition(.numericText())
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                            .padding(.trailing, 4)
                    }
                }
                DynamicIslandExpandedRegion(.center) {
                    if let name = state.name {
                        Text(name)
                            .font(.headline)
                            .lineLimit(1)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Waveform(state: state, height: 28, barWidth: 5)
                        .frame(maxWidth: .infinity)
                        .padding(.bottom, 4)
                }
            } compactLeading: {
                CompactLeading(state: state)
            } compactTrailing: {
                CompactTrailing(state: state)
            } minimal: {
                MinimalDot(state: state)
            }
            .keylineTint(Island.accent)
        }
    }
}

// MARK: - Look

enum Island {
    /// The app's AccentColor, dark appearance (the island is always black).
    static let accent = Color(red: 0xE5 / 255, green: 0x8B / 255, blue: 0x68 / 255)
    /// The app's AccentColor, light appearance.
    static let accentLight = Color(red: 0xC1 / 255, green: 0x5F / 255, blue: 0x3C / 255)

    /// Bar heights, 0...1 of the waveform's height.
    static func heights(_ s: ListeningAttributes.ContentState) -> [Double] {
        switch s.phase {
        case .listening:
            return [0.22, 0.34, 0.28, 0.34, 0.22]
        case .hearing, .held:
            // A different outline for each fifth of loudness, so every update moves the bars, scaled by the level.
            let outlines: [[Double]] = [[0.55, 0.85, 1.0, 0.7, 0.5], [0.8, 0.55, 0.9, 1.0, 0.6], [0.6, 1.0, 0.75, 0.55, 0.9]]
            let outline = outlines[bucket(s.level) % outlines.count]
            let gain = 0.3 + 0.7 * min(1, max(0, s.level))
            return outline.map { max(0.18, $0 * gain) }
        case .thinking:
            return Array(repeating: 0, count: 5)
        case .ready, .saved:
            return Array(repeating: 0.3, count: 5)
        }
    }

    static func opacity(_ s: ListeningAttributes.ContentState, bar: Int) -> Double {
        switch s.phase {
        case .listening: return 0.55
        case .hearing: return 0.85
        case .held: return 1
        case .thinking: return bar == bucket(s.level) % 5 ? 1 : 0.3
        case .ready, .saved: return 0.6
        }
    }

    /// The level's fifth, 0...5 (the same buckets as the app's IslandGate).
    static func bucket(_ level: Double) -> Int { Int((min(1, max(0, level)) * 5).rounded(.down)) }
}

/// Five bars; dots while thinking (the lit one a little larger).
struct Waveform: View {
    let state: ListeningAttributes.ContentState
    var height: CGFloat = 14
    var barWidth: CGFloat = 3
    var color: Color = Island.accent

    var body: some View {
        let heights = Island.heights(state)
        HStack(alignment: .center, spacing: barWidth * 0.8) {
            ForEach(0..<5, id: \.self) { i in
                let lit = state.phase == .thinking && i == Island.bucket(state.level) % 5
                Capsule()
                    .fill(color.opacity(Island.opacity(state, bar: i)))
                    .frame(width: lit ? barWidth * 1.4 : barWidth,
                           height: lit ? barWidth * 1.4 : max(barWidth, height * CGFloat(heights[i])))
            }
        }
        .frame(height: height)
        .animation(.snappy, value: state)
    }
}

struct PhaseGlyph: View {
    let phase: ListeningAttributes.Phase

    var body: some View {
        Image(systemName: Self.symbol(phase))
            .foregroundStyle(Island.accent)
            .contentTransition(.symbolEffect(.replace))
            .accessibilityHidden(true)
    }

    static func symbol(_ phase: ListeningAttributes.Phase) -> String {
        switch phase {
        case .listening: "mic"
        case .hearing: "waveform"
        case .held: "hand.tap.fill"
        case .thinking: "ellipsis"
        case .ready: "indianrupeesign.circle.fill"
        case .saved: "checkmark.circle.fill"
        }
    }
}

struct CompactLeading: View {
    let state: ListeningAttributes.ContentState

    var body: some View {
        Group {
            switch state.phase {
            case .ready:
                Text(state.amount ?? "₹")
                    .font(.caption.weight(.semibold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .foregroundStyle(Island.accent)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            case .saved:
                Image(systemName: "checkmark")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Island.accent)
            case .held:
                // Pressed: a filled ring around brighter bars.
                ZStack {
                    Circle().fill(Island.accent.opacity(0.25))
                    Circle().strokeBorder(Island.accent, lineWidth: 1.5)
                    Waveform(state: state, height: 10, barWidth: 2)
                }
                .frame(width: 22, height: 22)
            case .listening, .hearing, .thinking:
                Waveform(state: state, height: 14, barWidth: 3)
            }
        }
        .animation(.snappy, value: state.phase)
        .accessibilityLabel(Text(verbatim: state.amount ?? ""))
    }
}

struct CompactTrailing: View {
    let state: ListeningAttributes.ContentState

    var body: some View {
        Group {
            if state.phase == .ready, let name = state.name {
                Text(name)
                    .font(.caption.weight(.medium))
                    .lineLimit(1)
                    .frame(maxWidth: 64)
            } else if let amount = state.amount {
                Text(amount)
                    .font(.caption.weight(.semibold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            } else {
                Image(systemName: state.phase == .listening ? "mic" : "mic.fill")
                    .font(.caption)
                    .contentTransition(.symbolEffect(.replace))
            }
        }
        .foregroundStyle(Island.accent)
        .animation(.snappy, value: state)
    }
}

struct MinimalDot: View {
    let state: ListeningAttributes.ContentState

    var body: some View {
        Group {
            if state.phase == .saved {
                Image(systemName: "checkmark")
                    .font(.caption2.weight(.bold))
            } else {
                Circle()
                    .fill(Island.accent.opacity(Island.opacity(state, bar: Island.bucket(state.level) % 5)))
                    .frame(width: Self.size(state), height: Self.size(state))
            }
        }
        .foregroundStyle(Island.accent)
        .animation(.snappy, value: state)
    }

    static func size(_ s: ListeningAttributes.ContentState) -> CGFloat {
        switch s.phase {
        case .hearing, .held: 8 + 8 * CGFloat(min(1, max(0, s.level)))
        case .thinking: Island.bucket(s.level) % 2 == 0 ? 9 : 12
        case .listening, .ready, .saved: 9
        }
    }
}

// MARK: - Lock Screen

struct LockBanner: View {
    let state: ListeningAttributes.ContentState
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let accent = scheme == .dark ? Island.accent : Island.accentLight
        HStack(spacing: 14) {
            PhaseGlyph(phase: state.phase)
                .font(.title2)
                .foregroundStyle(accent)
            VStack(alignment: .leading, spacing: 2) {
                if let name = state.name {
                    Text(name)
                        .font(.headline)
                        .lineLimit(1)
                }
                if let amount = state.amount {
                    Text(amount)
                        .font(.title2.weight(.semibold))
                        .monospacedDigit()
                        .contentTransition(.numericText())
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            Waveform(state: state, height: 26, barWidth: 4, color: accent)
        }
        .padding(16)
        .animation(.snappy, value: state)
    }
}
