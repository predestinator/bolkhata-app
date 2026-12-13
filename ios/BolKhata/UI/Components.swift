import SwiftUI
import UIKit

// MARK: - Faces

@MainActor
enum PhotoCache {
    private static let cache = NSCache<NSString, UIImage>()
    /// The keys stored for each customer, so a new photo can drop the old image (NSCache cannot list its keys).
    private static var keys: [String: Set<NSString>] = [:]

    static func image(id: String, data: Data) -> UIImage? {
        let key = "\(id)-\(data.count)" as NSString
        if let img = cache.object(forKey: key) { return img }
        guard let img = UIImage(data: data) else { return nil }
        cache.setObject(img, forKey: key)
        keys[id, default: []].insert(key)
        return img
    }

    /// Drops every cached image of one customer, after their photo changes or is removed.
    static func forget(id: String) {
        for key in keys.removeValue(forKey: id) ?? [] { cache.removeObject(forKey: key) }
    }
}

/// A customer's face: their photo, or the first letter of their name on a colour of their own, with their number.
struct FaceView: View {
    var name: String
    var no: Int?
    var photo: Data? = nil
    var photoKey: String = ""
    var size: CGFloat = 64
    var ghost = false

    init(name: String, no: Int?, photo: Data? = nil, photoKey: String = "", size: CGFloat = 64, ghost: Bool = false) {
        self.name = name; self.no = no; self.photo = photo; self.photoKey = photoKey; self.size = size; self.ghost = ghost
    }

    init(customer c: Customer, lang: Lang, size: CGFloat = 64) {
        self.init(name: c.displayName(lang), no: c.no, photo: c.photo, photoKey: c.id, size: size)
    }

    private var initial: String {
        guard let first = name.trimmingCharacters(in: .whitespaces).first else { return "?" }
        return String(first).uppercased()
    }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Circle()
                .fill(ghost ? Theme.surface : (no.map(Theme.faceHue) ?? Theme.inkSoft))
                .overlay {
                    if let photo, let img = PhotoCache.image(id: photoKey, data: photo) {
                        Image(uiImage: img).resizable().scaledToFill().clipShape(Circle())
                    } else {
                        Text(verbatim: initial)
                            .font(.system(size: size * 0.44, weight: .bold, design: .rounded))
                            .foregroundStyle(ghost ? Theme.inkSoft : Color.white)
                    }
                }
                .overlay {
                    if ghost { Circle().strokeBorder(Theme.inkSoft, style: StrokeStyle(lineWidth: 2, dash: [5, 4])) }
                }
            Text(verbatim: no.map(String.init) ?? "?")
                .font(.system(size: max(11, size * 0.2), weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(Theme.ink)
                .padding(.horizontal, size * 0.06)
                .frame(minWidth: size * 0.34, minHeight: size * 0.34)
                .background(Circle().fill(Theme.paper).shadow(color: .black.opacity(0.15), radius: 1, y: 1))
                .offset(x: size * 0.04, y: size * 0.04)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// A face inside a red ring as long as the customer's share of the biggest due.
struct DueRing<Content: View>: View {
    var share: Double
    var size: CGFloat
    @ViewBuilder var content: Content

    var body: some View {
        ZStack {
            Circle().stroke(Theme.line, lineWidth: 5)
            Circle()
                .trim(from: 0, to: max(0, min(1, share)))
                .stroke(Theme.credit, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                .rotationEffect(.degrees(-90))
            content
        }
        .frame(width: size + 14, height: size + 14)
    }
}

// MARK: - Money

/// An amount as the Indian notes and coins that make it up, in RBI colours and real relative sizes (src/cash.js).
struct CashView: View {
    var split: CashSplit
    var scale: CGFloat = 1

    var body: some View {
        FlowLayout(spacing: 6 * scale) {
            ForEach(split.stacks) { MoneyPiece(stack: $0, scale: scale) }
            if split.paise > 0 {
                Text(verbatim: "\(split.paise)p").font(.caption.weight(.bold)).foregroundStyle(Theme.inkSoft)
            }
        }
        .accessibilityHidden(true)
    }
}

struct MoneyPiece: View {
    var stack: CashStack
    var scale: CGFloat = 1
    var showCount = true

    var body: some View {
        let fill = Color(css: stack.fill), ink = Color(css: stack.ink)
        ZStack(alignment: .topTrailing) {
            if stack.isNote {
                let w = 78 * stack.mm / 150 * scale, h = 36 * scale
                ZStack {
                    if stack.n > 1 {
                        RoundedRectangle(cornerRadius: 4 * scale).fill(fill.opacity(0.55)).offset(x: 3 * scale, y: -3 * scale)
                    }
                    RoundedRectangle(cornerRadius: 4 * scale)
                        .fill(fill)
                        .overlay(RoundedRectangle(cornerRadius: 3 * scale).strokeBorder(ink.opacity(0.25), lineWidth: 1).padding(3 * scale))
                        .overlay(alignment: .leading) {
                            Circle().fill(ink.opacity(0.12)).frame(width: h * 0.62).padding(.leading, w * 0.12)
                        }
                    Text(verbatim: "₹\(stack.v)")
                        .font(.system(size: 15 * scale, weight: .heavy, design: .rounded))
                        .foregroundStyle(ink)
                        .offset(x: w * 0.12)
                }
                .frame(width: w, height: h)
            } else {
                let d = 34 * stack.mm / 25 * scale
                ZStack {
                    Circle().fill(fill)
                    Circle().strokeBorder(ink.opacity(0.3), lineWidth: 1.5).padding(2 * scale)
                    Text(verbatim: "\(stack.v)")
                        .font(.system(size: 14 * scale, weight: .heavy, design: .rounded))
                        .foregroundStyle(ink)
                }
                .frame(width: d, height: d)
            }
            if showCount && stack.n > 1 {
                Text(verbatim: "×\(stack.n)")
                    .font(.system(size: 12 * scale, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.paper)
                    .padding(.horizontal, 5 * scale)
                    .padding(.vertical, 1)
                    .background(Capsule().fill(Theme.ink))
                    .offset(x: 6 * scale, y: -8 * scale)
            }
        }
    }
}

/// Lays children in rows, wrapping, each row centred.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(width: proposal.width ?? .infinity, subviews: subviews)
        let height = rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(0, rows.count - 1))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width.map { min($0, width) } ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(width: bounds.width, subviews: subviews) {
            var x = bounds.minX + (bounds.width - row.width) / 2
            for i in row.indices {
                let s = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y + (row.height - s.height) / 2), proposal: ProposedViewSize(s))
                x += s.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row { var indices: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(width: CGFloat, subviews: Subviews) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for (i, view) in subviews.enumerated() {
            let s = view.sizeThatFits(.unspecified)
            if !row.indices.isEmpty && row.width + spacing + s.width > width {
                rows.append(row)
                row = Row()
            }
            row.width += (row.indices.isEmpty ? 0 : spacing) + s.width
            row.height = max(row.height, s.height)
            row.indices.append(i)
        }
        if !row.indices.isEmpty { rows.append(row) }
        return rows
    }
}

// MARK: - Small pieces

/// A category picture on its own colour.
struct CategoryBadge: View {
    var category: CategoryDef?
    var size: CGFloat = 36

    var body: some View {
        Image(systemName: Symbols.category(category?.icon ?? ""))
            .font(.system(size: size * 0.5, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Circle().fill(Color(css: category?.color ?? "#475569")))
            .accessibilityHidden(true)
    }
}

/// The ticket machine's button: it gives a little under the thumb.
struct PunchStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .brightness(configuration.isPressed ? -0.03 : 0)
            .animation(.snappy(duration: 0.12), value: configuration.isPressed)
    }
}

/// A short label that has to stay whole, such as a button's one word: on one line at its own size if it fits, else
/// on one line a size smaller, else on two lines. Never shrunk by scaling, which cuts the tops off Indian vowel signs,
/// and broken mid-word only when nothing else fits.
struct FitLabel: View {
    let text: String
    var font: Font = .subheadline.weight(.bold)
    var smaller: Font = .caption.weight(.bold)

    var body: some View {
        ViewThatFits(in: .horizontal) {
            Text(verbatim: text).font(font).lineLimit(1).fixedSize()
            Text(verbatim: text).font(smaller).lineLimit(1).fixedSize()
            Text(verbatim: text).font(smaller).multilineTextAlignment(.center).lineLimit(2).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// For buttons as big as the screen (the counter, the answer area, the save and cancel halves): they darken a little
/// under the thumb but never change size, so nothing on the screen shifts when it is tapped.
struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .brightness(configuration.isPressed ? -0.04 : 0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Picture and one word for the kind of deal being spoken.
struct KindChip: View {
    var kind: DealKind?
    var firm: Bool
    var lang: Lang

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: Symbols.kind(kind))
            Text(verbatim: label)
        }
        .font(.title3.weight(.bold))
        .foregroundStyle(color)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: 14)
                .strokeBorder(color, style: StrokeStyle(lineWidth: 2, dash: firm ? [] : [6, 4]))
        )
        .accessibilityElement(children: .combine)
    }

    private var color: Color {
        switch kind {
        case .credit: Theme.credit
        case .payment: Theme.payment
        default: Theme.ink
        }
    }

    private var label: String { Self.word(kind, lang) }

    /// One word for the kind, as on the chip; "Listening…" before one is heard.
    static func word(_ kind: DealKind?, _ lang: Lang) -> String {
        switch kind {
        case .credit: L10n.t(.creditShort, lang)
        case .payment: L10n.t(.paymentShort, lang)
        case .register: L10n.t(.kRegister, lang)
        case .balance: L10n.t(.kBalance, lang)
        case .remind: L10n.t(.kRemind, lang)
        case .undo: L10n.t(.kUndo, lang)
        case .period: L10n.t(.kPeriod, lang)
        case .close: L10n.t(.kClose, lang)
        case .dues: L10n.t(.kDues, lang)
        case .open: L10n.t(.kOpen, lang)
        case .confirm: L10n.t(.kConfirm, lang)
        case .cancel: L10n.t(.kCancel, lang)
        case .order: L10n.t(.kOrder, lang)
        case .question: L10n.t(.kQuestion, lang)
        case nil: L10n.t(.listening, lang)
        }
    }
}

/// The last reply, in large type: at the bottom of a page, or in the greeting's place on the counter. Tap to hear it
/// again.
struct ReplyBanner: View {
    @Environment(AppModel.self) private var model
    /// Where it slides in from; nil fades it in where it stands.
    var edge: Edge? = .bottom

    var body: some View {
        if let reply = model.reply {
            Button { model.replay() } label: {
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: "speaker.wave.2.fill").font(.title3).foregroundStyle(Theme.accent).padding(.top, 2)
                    VStack(alignment: .leading, spacing: 4) {
                        if let note = reply.note {
                            Text(verbatim: note).font(.footnote.weight(.semibold)).foregroundStyle(Theme.inkSoft)
                        }
                        Text(verbatim: reply.text)
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(Theme.ink)
                            .multilineTextAlignment(.leading)
                            .lineSpacing(reply.lang.extraLineSpacing)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(18)
                .background(RoundedRectangle(cornerRadius: 22).fill(Theme.paper).shadow(color: .black.opacity(0.18), radius: 12, y: 4))
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 14)
            .transition(edge.map { AnyTransition.move(edge: $0).combined(with: .opacity) } ?? .opacity)
            .id(reply.id)
            .accessibilityLabel(Text(verbatim: [reply.note, reply.text].compactMap { $0 }.joined(separator: ". ")))
            .accessibilityHint(Text(verbatim: L10n.t(.play, model.lang)))
        }
    }
}

/// The punch button on pages other than the counter, in a band of its own at the foot of the page, so it never sits
/// on top of an entry, a name or an amount.
struct MicBar: View {
    var body: some View {
        MicButton()
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity)
            .background(Theme.background.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
    }
}

/// A round punch button for pages other than the counter.
struct MicButton: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Button { model.punch() } label: {
            Image(systemName: model.listening == .listening ? "stop.fill" : "mic.fill")
                .font(.system(size: 30, weight: .bold))
                .foregroundStyle(Theme.onAccent)
                .frame(width: 76, height: 76)
                .background(Circle().fill(Theme.accent).shadow(color: .black.opacity(0.25), radius: 8, y: 3))
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: L10n.t(.tapToSpeak, model.lang)))
    }
}
