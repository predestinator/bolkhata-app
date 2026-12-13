import SwiftUI

// v9n: the shop detail the counter is asking about (App/SetupAsks.swift), as one small line under the top row. It
// stands only while the top half is idle, so it never covers a deal, an answer or a question; the answer just taken
// shows in its place for a moment. The x puts the item away ("later").
// v9t: one compact line inside the top bar (it takes its own room, never overlapping), hidden while any card is open,
// and shown at most once per launch: once it has gone (a card came, the x, an answer) it does not come back until the
// app starts again. The questions are still asked aloud at calm moments as before; only the line is spent.

/// Whether the line has had its one showing in this launch.
@MainActor
enum SetupAskShowing {
    static var spent = false
}

struct SetupAskLine: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var spent = false

    /// No card open, down or just printed: the line is for a quiet counter only.
    private var noCard: Bool {
        model.confirmation == nil && model.pendingOrder == nil && model.deal?.isReady != true && model.ticket == nil
            && model.printedOrderId == nil
    }

    var body: some View {
        let lang = model.lang
        let readBack = model.setupAsks.readBack
        let item = model.setupItem
        // Only while the counter can hear an answer (a refused microphone has its own words in the top half).
        let canHear = model.handsFree != .denied && model.handsFree != .unavailable
        let wanted = !model.quiet && canHear && model.setupFaceIdle && noCard && (readBack != nil || item != nil)
        let show = wanted && (readBack != nil || !(spent || SetupAskShowing.spent))
        ZStack {
            if show {
                HStack(spacing: 8) {
                    Image(systemName: readBack != nil ? "checkmark" : item.map(SetupAsks.symbol) ?? "checkmark")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accent)
                        .frame(width: 24)
                    Text(verbatim: readBack ?? item.map { SetupAsks.question($0, lang) } ?? "")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if readBack == nil, let item {
                        Button {
                            spend()
                            model.setupLater(item)
                        } label: {
                            Image(systemName: "xmark")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.inkSoft)
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(verbatim: L10n.t(.obSkip, lang)))
                    }
                }
                .padding(.leading, 16)
                .frame(height: 44)
                // A tap on the line says the question again (in a voice even when replies are text only); it never
                // reaches the top half's pause.
                .contentShape(Rectangle())
                .onTapGesture {
                    if let item, readBack == nil { model.hear(SetupAsks.question(item, lang), lang) }
                }
                .background(Theme.surface)
                .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 1) }
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
                .transition(.opacity)
                .accessibilityElement(children: .contain)
            }
        }
        .animation(.easeOut(duration: reduceMotion ? 0.1 : 0.22), value: show)
        .animation(.easeOut(duration: reduceMotion ? 0.1 : 0.22), value: readBack)
        // Its one showing is over once a deal, an answer or a card takes the top half, the x is tapped, or an answer
        // was read back. A flicker of the microphone's state at launch does not spend it.
        .onChange(of: show) { was, now in
            if was && !now && (!noCard || !model.setupFaceIdle) { spend() }
        }
        .onChange(of: readBack) { _, new in if new != nil { spend() } }
    }

    private func spend() {
        spent = true
        SetupAskShowing.spent = true
    }
}
