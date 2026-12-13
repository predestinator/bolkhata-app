import SwiftUI

// v9n: the shop detail the counter is asking about (App/SetupAsks.swift), as one small line under the top row. It
// stands only while the top half is idle, so it never covers a deal, an answer or a question; the answer just taken
// shows in its place for a moment. The x puts the item away ("later").

struct SetupAskLine: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let lang = model.lang
        let readBack = model.setupAsks.readBack
        let item = model.setupItem
        // Only while the counter can hear an answer (a refused microphone has its own words in the top half).
        let canHear = model.handsFree != .denied && model.handsFree != .unavailable
        let show = !model.quiet && canHear && model.setupFaceIdle && (readBack != nil || item != nil)
        ZStack {
            if show {
                HStack(spacing: 10) {
                    Image(systemName: readBack != nil ? "checkmark" : item.map(SetupAsks.symbol) ?? "checkmark")
                        .font(.headline)
                        .foregroundStyle(Theme.accent)
                        .frame(width: 24)
                    Text(verbatim: readBack ?? item.map { SetupAsks.question($0, lang) } ?? "")
                        .font(.headline)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(2)
                        .minimumScaleFactor(0.75)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if readBack == nil, let item {
                        Button { model.setupLater(item) } label: {
                            Image(systemName: "xmark")
                                .font(.headline.weight(.semibold))
                                .foregroundStyle(Theme.inkSoft)
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(verbatim: L10n.t(.obSkip, lang)))
                    }
                }
                .padding(.leading, 14)
                .padding(.trailing, 4)
                .frame(minHeight: 52)
                // A tap on the line says the question again (in a voice even when replies are text only); it never
                // reaches the top half's pause.
                .contentShape(RoundedRectangle(cornerRadius: 12))
                .onTapGesture {
                    if let item, readBack == nil { model.hear(SetupAsks.question(item, lang), lang) }
                }
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.line, lineWidth: 1) }
                .padding(.horizontal, 14)
                .padding(.top, 4)
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                .transition(.opacity)
                .accessibilityElement(children: .contain)
            }
        }
        .animation(.easeOut(duration: reduceMotion ? 0.1 : 0.22), value: show)
        .animation(.easeOut(duration: reduceMotion ? 0.1 : 0.22), value: readBack)
    }
}
