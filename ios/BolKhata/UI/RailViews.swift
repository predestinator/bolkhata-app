import SwiftUI

/// The suggestion rail on the live stage: two rows that scroll sideways, people and dishes on the first, things to do and
/// amounts on the second. Each row keeps its height when it is empty, so the ticket below never moves. A tap pins a hint
/// (shown filled, with a pin) and a second tap takes it off; listening goes on either way.
struct SuggestionRail: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let live = model.live
        VStack(spacing: 8) {
            row(live.top)
            row(live.bottom)
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(verbatim: model.t(.railHint)))
    }

    private func row(_ chips: [RailChip]) -> some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(chips) { chip in
                    RailChipButton(chip: chip)
                        .transition(.opacity)
                }
            }
            .padding(.horizontal, 16)
            .animation(.easeOut(duration: 0.18), value: chips.map(\.key))
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .frame(height: 52)
    }
}

/// One chip: a face and a first name, a picture and a word for what to do, a note and an amount, or a dish with its veg
/// mark, count and price. 52 points tall, square-cornered enough to read as a key, not a badge.
struct RailChipButton: View {
    @Environment(AppModel.self) private var model
    let chip: RailChip

    var body: some View {
        let lang = model.lang
        let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
        Button { model.live.toggle(chip) } label: {
            HStack(spacing: 8) {
                content(lang)
                if chip.pinned {
                    Image(systemName: "pin.fill").font(.footnote.weight(.bold)).accessibilityHidden(true)
                }
            }
            .font(.headline)
            .lineLimit(1)
            .padding(.horizontal, 12)
            .frame(height: 52)
            .foregroundStyle(chip.pinned ? Theme.onAccent : Theme.ink)
            .background(shape.fill(chip.pinned ? Theme.accent : Theme.paper))
            .overlay(shape.strokeBorder(chip.pinned ? Theme.accent : Theme.line, lineWidth: 1.5))
            .contentShape(shape)
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: label(lang)))
        .accessibilityAddTraits(chip.pinned ? .isSelected : [])
    }

    @ViewBuilder
    private func content(_ lang: Lang) -> some View {
        switch chip.value {
        case .person(let id):
            if let c = model.ledger.customer(id: id) {
                FaceView(customer: c, lang: lang, size: 34)
                Text(verbatim: c.firstName(lang))
            } else {
                Text(verbatim: "?")
            }
        case .kind(let k):
            Image(systemName: Symbols.kind(DealKind(rawValue: k)))
            Text(verbatim: KindChip.word(DealKind(rawValue: k), lang))
        case .amount(let v):
            if let d = denomination(for: v) {
                MoneyPiece(stack: CashStack(v: d.v, kind: d.kind, mm: d.mm, fill: d.fill, ink: d.ink, n: 1), scale: 0.5, showCount: false)
            }
            Text(verbatim: Money.inr(v)).monospacedDigit()
        case .dish(let id, let qty):
            VegMark(veg: model.menuItem(id)?.isVeg ?? true, size: 14)
            if qty > 1 { Text(verbatim: "\(Money.plain(qty)) ×").monospacedDigit() }
            Text(verbatim: model.dishName(id))
            if let price = model.menuItem(id)?.price, price > 0 {
                Text(verbatim: Money.inr(price))
                    .monospacedDigit()
                    .foregroundStyle(chip.pinned ? Theme.onAccent.opacity(0.85) : Theme.inkSoft)
            }
        }
    }

    /// The biggest note or coin in an amount, drawn small, so an amount reads as money before it reads as digits.
    private func denomination(for v: Double) -> CashStack? {
        let all = model.engine.denominations
        return all.first { Double($0.v) <= v } ?? all.last
    }

    private func label(_ lang: Lang) -> String {
        switch chip.value {
        case .person(let id):
            guard let c = model.ledger.customer(id: id) else { return "?" }
            return "\(c.displayName(lang)), \(L10n.t(.number, lang)) \(c.no)"
        case .kind(let k): return KindChip.word(DealKind(rawValue: k), lang)
        case .amount(let v): return Money.inr(v)
        case .dish(let id, let qty):
            let price = model.menuItem(id).map { Money.inr($0.price) } ?? ""
            return [qty > 1 ? Money.plain(qty) : nil, model.dishName(id), price].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        }
    }
}

/// The Indian food mark: a green square with a dot for veg, a brown square with a triangle for non-veg.
struct VegMark: View {
    var veg: Bool
    var size: CGFloat = 16

    private static let green = Color(hex: 0x2E7D32)
    private static let brown = Color(hex: 0x8D4A1F)

    var body: some View {
        let color = veg ? Self.green : Self.brown
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.14).strokeBorder(color, lineWidth: max(1.2, size * 0.1))
            if veg {
                Circle().fill(color).frame(width: size * 0.48, height: size * 0.48)
            } else {
                Triangle().fill(color).frame(width: size * 0.56, height: size * 0.48)
            }
        }
        .frame(width: size, height: size)
        .background(RoundedRectangle(cornerRadius: size * 0.14).fill(Color.white))
        .accessibilityHidden(true)
    }

    private struct Triangle: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: r.midX, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
            p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
            p.closeSubpath()
            return p
        }
    }
}
