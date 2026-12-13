import SwiftUI

// v9 home: "your voice builds the ticket". Everything here is drawn from the app model's listening state, the deal
// snapshot and its slots only; no deal rule lives in a view.

// MARK: - The microphone's level

/// The live microphone level, 0...1, when the app model publishes one as `micLevel`. A stored `micLevel: Double` on
/// AppModel satisfies the requirement and wins over the default here; until it exists the default says "not known"
/// (-1) and the voice line follows the listening state alone.
@MainActor
protocol MicLevelReading {
    var micLevel: Double { get }
}

extension MicLevelReading {
    var micLevel: Double { -1 }
}

extension AppModel: MicLevelReading {}

enum VoiceState {
    /// Listening, or (screenshots, which never open the microphone) drawn as it looks when listening.
    @MainActor
    static func listening(_ model: AppModel) -> Bool { model.handsFree == .on || model.quiet }

    /// The microphone level, or -1 while the model does not publish one. Read through the protocol so the model's own
    /// property is used once it exists.
    @MainActor
    static func level(_ reader: some MicLevelReading) -> Double { reader.micLevel }

    /// What the top half says to VoiceOver about listening.
    @MainActor
    static func spoken(_ model: AppModel) -> String {
        if model.capturing { return model.t(.listening) }
        if model.working || model.asking { return model.t(.thinking) }
        return model.t(listening(model) ? .hfListening : .hfPaused)
    }
}

// MARK: - The one face of the top half (v9i)

/// What the top half shows: exactly one face at a time, chosen from plain values read off the model and the snapshot,
/// so the choice is testable without a view. `answer` and `askAgain` carry their id, so a new one replaces the old.
enum TopFace: Hashable, Sendable {
    case idle
    case hearing
    case asking
    case answer(UUID)
    case askAgain(UUID)
    case ticket
    case saved

    struct Inputs: Equatable, Sendable {
        /// The "say that again" on screen, if any.
        var askAgain: UUID? = nil
        /// A question is with the server.
        var asking = false
        /// The reply on screen, if any.
        var reply: UUID? = nil
        var dealState: String? = nil
        /// The ticket is ready: it has moved to the bottom half.
        var ready = false
        /// The snapshot has a slot filled or a question.
        var hasDeal = false
        /// A sentence is coming in or being read.
        var busy = false
        var restaurant = false
        /// A printed card waits below with its undo.
        var savedJustNow = false
        /// v9k: the board has choices to tap; a ready ticket keeps them on top so a wrong value can still be changed.
        var hasOptions = false
    }

    static func choose(_ i: Inputs) -> TopFace {
        if let id = i.askAgain { return .askAgain(id) }
        if i.asking { return .asking }
        if let r = i.reply, i.dealState == "answer" { return .answer(r) }
        if i.ready { return i.hasOptions ? .ticket : .idle }
        if i.hasDeal { return .ticket }
        if i.busy { return i.restaurant ? .hearing : .ticket }
        if i.savedJustNow { return .saved }
        if let r = i.reply { return .answer(r) }
        return .idle
    }
}

// MARK: - The voice line (the one status on the screen)

/// A line along the top edge that moves with the voice: it follows the microphone while the owner speaks and rests as a
/// faint, slow ripple in silence. Paused, it lies flat and dashed after a crossed-out microphone and the words to resume.
/// Today's count sits at its end.
struct VoiceLine: View {
    @Environment(AppModel.self) private var model
    let todayCount: Int

    var body: some View {
        let live = VoiceState.listening(model)
        HStack(spacing: 8) {
            if !live {
                Image(systemName: "mic.slash")
                    .font(.headline)
                Text(verbatim: model.t(.hfPaused))
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .layoutPriority(1)
            }
            VoiceWave(live: live)
                .frame(maxWidth: .infinity)
                .frame(height: 30)
            LangNoteView(note: model.live.note)
            TodayCounter(count: todayCount)
        }
        .foregroundStyle(live ? Theme.accent : Theme.inkSoft)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .padding(.horizontal, 16)
        .frame(height: 52)
        .allowsHitTesting(false)
    }
}

private struct VoiceWave: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let live: Bool

    var body: some View {
        let level = VoiceState.level(model)
        let hearing = model.capturing
        let busy = model.working || model.asking
        if live {
            TimelineView(.animation(minimumInterval: 1.0 / 60, paused: reduceMotion)) { context in
                let t = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate
                let amp = Self.amplitude(level: level, hearing: hearing, busy: busy, t: t)
                WaveShape(phase: t * 2.6, amplitude: amp)
                    .stroke(Theme.accent, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                    .animation(.easeOut(duration: 0.09), value: amp)
            }
            .accessibilityHidden(true)
        } else {
            WaveShape(phase: 0, amplitude: 0)
                .stroke(Theme.inkSoft.opacity(0.5), style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [4, 6]))
                .accessibilityHidden(true)
        }
    }

    /// The real level when known (never quite flat, so a listening line still breathes); otherwise a steady sway
    /// while a sentence comes in, a slower one while it is read, and a faint ripple in silence.
    nonisolated static func amplitude(level: Double, hearing: Bool, busy: Bool, t: Double) -> Double {
        if level >= 0 { return max(0.06, min(1, level)) }
        if hearing { return 0.34 + 0.18 * sin(t * 6.5) }
        if busy { return 0.14 + 0.06 * sin(t * 2.2) }
        return 0.06
    }
}

/// Two sine waves under an envelope that is zero at both ends, so the line always meets its edges calmly.
private struct WaveShape: Shape {
    var phase: Double
    var amplitude: Double

    nonisolated var animatableData: Double {
        get { amplitude }
        set { amplitude = newValue }
    }

    nonisolated func path(in rect: CGRect) -> Path {
        var p = Path()
        let w = max(1, rect.width), mid = rect.midY, half = rect.height / 2
        p.move(to: CGPoint(x: rect.minX, y: mid))
        var x: CGFloat = 0
        while x <= w {
            let u = Double(x / w)
            let envelope = sin(.pi * u)
            let wave = 0.62 * sin(u * 2 * .pi * 3 + phase) + 0.38 * sin(u * 2 * .pi * 5.3 - phase * 1.4)
            p.addLine(to: CGPoint(x: rect.minX + x, y: mid - CGFloat(amplitude * envelope * wave) * half))
            x += 2
        }
        return p
    }
}

/// Entries saved today; it ticks up as a saved ticket slides into it.
struct TodayCounter: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let count: Int

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "ticket.fill")
                .font(.subheadline)
            Text(verbatim: "\(count)")
                .font(.headline.weight(.heavy))
                .monospacedDigit()
                .contentTransition(.numericText(value: Double(count)))
        }
        .foregroundStyle(Theme.ink)
        .modifier(PulseOnce(trigger: count, to: 1.25))
        .animation(.snappy(duration: reduceMotion ? 0.1 : 0.3), value: count)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: "\(model.t(.today)) \(count)"))
    }
}

// MARK: - Motion pieces

/// A soft light passing over something still being worked out. No spinner, no words; with Reduce Motion it is only
/// dimmed.
struct Shimmer: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var active: Bool

    func body(content: Content) -> some View {
        if !active {
            content
        } else if reduceMotion {
            content.opacity(0.55)
        } else {
            content
                .opacity(0.7)
                .overlay {
                    TimelineView(.animation(minimumInterval: 1.0 / 30)) { context in
                        GeometryReader { geo in
                            let band = max(36, geo.size.width * 0.6)
                            let cycle = context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.3) / 1.3
                            LinearGradient(colors: [.clear, Theme.paper.opacity(0.9), .clear], startPoint: .leading, endPoint: .trailing)
                                .frame(width: band, height: geo.size.height)
                                .offset(x: -band + (geo.size.width + band) * cycle)
                        }
                    }
                    .allowsHitTesting(false)
                }
                .mask(content)
        }
    }
}

/// Slow breathing for the slot the app needs; still with Reduce Motion.
struct Breathing: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var active: Bool

    func body(content: Content) -> some View {
        if active && !reduceMotion {
            content.phaseAnimator([0.4, 1.0]) { view, phase in view.opacity(phase) } animation: { _ in .easeInOut(duration: 1.5) }
        } else {
            content
        }
    }
}

/// One quick swell and settle each time `trigger` changes: a slot locking, a question asked, the count going up.
struct PulseOnce<T: Equatable>: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var trigger: T
    var to: Double = 1.14

    func body(content: Content) -> some View {
        if reduceMotion {
            content
        } else {
            content.keyframeAnimator(initialValue: 1.0, trigger: trigger) { view, scale in
                view.scaleEffect(scale)
            } keyframes: { _ in
                KeyframeTrack(\.self) {
                    SpringKeyframe(to, duration: 0.12, spring: .snappy)
                    SpringKeyframe(1.0, duration: 0.24, spring: .bouncy)
                }
            }
        }
    }
}

/// The ticket travels from the top half to the bottom when it is ready (one quick move); with Reduce Motion it fades.
struct TicketTravel: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let space: Namespace.ID

    static let id = "deal-ticket"

    func body(content: Content) -> some View {
        if reduceMotion {
            content
        } else {
            content.matchedGeometryEffect(id: Self.id, in: space)
        }
    }
}

// MARK: - The ticket being built

/// How a slot looks right now.
enum SlotLook: Equatable {
    /// Nothing yet, nothing in flight: a faint outline.
    case empty
    /// Being worked out with nothing to show yet: a shimmer in place.
    case forming
    /// The slot the app needs: a dashed outline with its picture, breathing.
    case missing
    /// A value read but not locked while the sentence is still being read: shown under the shimmer.
    case guess
    /// Shown plainly (locked, or the reading has finished).
    case shown

    static func of(has: Bool, locked: Bool, slot: String, asking: String?, busy: Bool) -> SlotLook {
        if has { return locked || !busy ? .shown : .guess }
        if asking == slot { return .missing }
        return busy ? .forming : .empty
    }
}

enum KindArrow {
    /// The face is on the left of the ticket: goods on credit go to it, a payment comes from it.
    static func symbol(_ kind: DealKind?) -> String {
        switch kind {
        case .credit: "arrow.left"
        case .payment: "arrow.right"
        case .order: "fork.knife"
        default: "arrow.left.arrow.right"
        }
    }

    static func symbol(_ kind: EntryKind?) -> String {
        switch kind {
        case .credit: "arrow.left"
        case .payment: "arrow.right"
        case nil: "fork.knife"
        }
    }
}

/// The deal as a paper ticket that fills in while the owner speaks: the face pops in, the arrow slides, the notes stack
/// one by one, the items appear as pictures. A missing slot is a dashed outline that breathes; the one asked about
/// swells once when the question comes.
struct TicketBuild: View {
    @Environment(AppModel.self) private var model
    let snap: DealSnapshot?

    var body: some View {
        let s = snap?.slots
        let busy = model.capturing || model.working
        let asking = snap?.asking
        let askKey = snap?.prompt.map { "\($0.slot)|\($0.text ?? "")" } ?? ""
        let kind = s?.kind?.value.flatMap(DealKind.init(rawValue:))
        let tint = ActionTint.color(kind)
        let w = s?.who
        let hasWho = w?.id != nil || !(w?.newName ?? w?.guess ?? "").isEmpty
        let amount = s?.amount?.value ?? 0
        VStack(alignment: .leading, spacing: 8) {
            // v9i: big and plain. The face with the name, the kind's arrow; the amount on its own line below.
            HStack(alignment: .center, spacing: 16) {
                WhoPiece(who: w, look: SlotLook.of(has: hasWho, locked: w?.locked == true, slot: "who", asking: asking, busy: busy),
                         locked: w?.locked == true, askKey: askKey)
                KindPiece(kind: kind, look: SlotLook.of(has: kind != nil, locked: s?.kind?.locked == true, slot: "kind", asking: asking,
                                                        busy: busy),
                          locked: s?.kind?.locked == true, askKey: askKey)
            }
            AmountPiece(amount: amount, tint: tint,
                        look: SlotLook.of(has: amount > 0, locked: s?.amount?.locked == true, slot: "amount", asking: asking, busy: busy),
                        locked: s?.amount?.locked == true, askKey: askKey)
            if !(s?.items ?? []).isEmpty || !(s?.lines ?? []).isEmpty {
                BuildItems(items: s?.items ?? [], lines: s?.lines ?? [], kind: kind)
            }
        }
        .padding(.leading, 32)
        .padding(.trailing, 16)
        .padding(.vertical, 8)
        // v9t: the paper fills the room its place gives it (DealTop.ticketHeight), content at the top.
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background {
            TicketShape().fill(Theme.paper).cardShadow()
        }
        .overlay(alignment: .leading) {
            RoundedRectangle(cornerRadius: 3, style: .continuous)
                .fill(kind == nil ? Theme.line : tint)
                .frame(width: 6)
                .padding(.vertical, 20)
                .padding(.leading, 14)
                .accessibilityHidden(true)
        }
        .animation(.snappy(duration: 0.22), value: snap)
        .accessibilityElement(children: .contain)
    }
}

/// An outline in a slot's place: dashed, with the slot's picture.
private struct SlotOutline<S: InsettableShape>: View {
    let shape: S
    let symbol: String
    let width: CGFloat
    let height: CGFloat
    var strong = false

    var body: some View {
        shape
            .strokeBorder(strong ? Theme.accent : Theme.inkSoft.opacity(0.45), style: StrokeStyle(lineWidth: 2, dash: [6, 5]))
            .overlay {
                Image(systemName: symbol)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(strong ? Theme.accent : Theme.inkSoft.opacity(0.6))
            }
            .frame(width: width, height: height)
    }
}

private struct WhoPiece: View {
    @Environment(AppModel.self) private var model
    let who: DealSnapshot.Who?
    let look: SlotLook
    let locked: Bool
    let askKey: String

    var body: some View {
        let lang = model.lang
        let c = who?.id.flatMap { model.ledger.customer(id: $0) }
        let name = c?.firstName(lang) ?? who?.newName ?? who?.guess
        HStack(spacing: 8) {
            switch look {
            case .shown, .guess:
                Group {
                    if let c {
                        FaceView(customer: c, lang: lang, size: 56)
                    } else {
                        FaceView(name: name ?? "?", no: model.ledger.nextNumber(), size: 56, ghost: true)
                    }
                }
                .frame(width: 56, height: 56)
                .modifier(Shimmer(active: look == .guess))
                .modifier(PulseOnce(trigger: locked))
                .transition(.scale(scale: 0.4).combined(with: .opacity))
                if let name, !name.isEmpty {
                    Text(verbatim: name)
                        .font(.system(size: 30, weight: .bold))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
            case .missing:
                SlotOutline(shape: Circle(), symbol: "person.fill", width: 56, height: 56, strong: true)
                    .modifier(Breathing(active: true))
                    .modifier(PulseOnce(trigger: askKey, to: 1.18))
                    .transition(.opacity)
            case .forming:
                Circle().fill(Theme.line).frame(width: 56, height: 56)
                    .modifier(Shimmer(active: true))
                    .transition(.opacity)
            case .empty:
                SlotOutline(shape: Circle(), symbol: "person.fill", width: 56, height: 56)
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 72, maxHeight: 72, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: c?.displayName(lang) ?? name ?? model.t(.cardWho)))
    }
}

private struct KindPiece: View {
    @Environment(AppModel.self) private var model
    let kind: DealKind?
    let look: SlotLook
    let locked: Bool
    let askKey: String

    var body: some View {
        let lang = model.lang
        let tint = ActionTint.color(kind)
        VStack(spacing: 4) {
            switch look {
            case .shown, .guess:
                Image(systemName: KindArrow.symbol(kind))
                    .font(.system(size: 44, weight: .bold))
                    .foregroundStyle(tint)
                    .frame(width: 64, height: 48)
                    .modifier(Shimmer(active: look == .guess))
                    .modifier(PulseOnce(trigger: locked))
                    .id(kind)
                    .transition(.push(from: kind == .payment ? .leading : .trailing))
                Text(verbatim: KindChip.word(kind, lang))
                    .font(.headline.weight(.bold))
                    .foregroundStyle(tint)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            case .missing:
                SlotOutline(shape: Capsule(), symbol: "arrow.left.arrow.right", width: 44, height: 56, strong: true)
                    .modifier(Breathing(active: true))
                    .modifier(PulseOnce(trigger: askKey, to: 1.18))
                    .transition(.opacity)
            case .forming:
                Capsule().fill(Theme.line).frame(width: 44, height: 56)
                    .modifier(Shimmer(active: true))
                    .transition(.opacity)
            case .empty:
                SlotOutline(shape: Capsule(), symbol: "arrow.left.arrow.right", width: 44, height: 56)
                    .transition(.opacity)
            }
        }
        .frame(width: 96, height: 72)
        .clipped()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: kind.map { KindChip.word($0, lang) } ?? "?"))
    }
}

private struct AmountPiece: View {
    @Environment(AppModel.self) private var model
    let amount: Double
    let tint: Color
    let look: SlotLook
    let locked: Bool
    let askKey: String

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            switch look {
            case .shown, .guess:
                Text(verbatim: Money.inr(amount))
                    .font(.system(size: 60, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(tint)
                    .contentTransition(.numericText(value: amount))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .layoutPriority(1)
                    .modifier(Shimmer(active: look == .guess))
                    .modifier(PulseOnce(trigger: locked, to: 1.08))
                    .transition(.opacity)
                NotesStacking(amount: amount, scale: 0.5)
            case .missing:
                SlotOutline(shape: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous), symbol: "indianrupeesign", width: 160,
                            height: 64, strong: true)
                    .modifier(Breathing(active: true))
                    .modifier(PulseOnce(trigger: askKey, to: 1.1))
                    .transition(.opacity)
            case .forming:
                RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).fill(Theme.line).frame(width: 160, height: 64)
                    .modifier(Shimmer(active: true))
                    .transition(.opacity)
            case .empty:
                SlotOutline(shape: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous), symbol: "indianrupeesign", width: 160,
                            height: 64)
                    .transition(.opacity)
            }
            Spacer(minLength: 0)
        }
        .frame(height: 72)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: amount > 0 ? Money.inr(amount) : model.t(.cardHowMuch)))
    }
}

/// An amount as its notes and coins, laid down one at a time whenever the amount changes.
struct NotesStacking: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let amount: Double
    var scale: CGFloat = 0.5
    @State private var laid: [CashStack] = []

    var body: some View {
        HStack(spacing: 4) {
            ForEach(laid) { stack in
                MoneyPiece(stack: stack, scale: scale)
                    .transition(.offset(y: -12).combined(with: .opacity))
            }
        }
        .frame(minHeight: 36 * scale + 4, alignment: .leading)
        .accessibilityHidden(true)
        .task(id: amount) {
            let all = amount > 0 ? Array(model.engine.split(amount).stacks.prefix(4)) : []
            if reduceMotion {
                laid = all
                return
            }
            laid = []
            for stack in all {
                withAnimation(.spring(duration: 0.22, bounce: 0.3)) { laid.append(stack) }
                try? await Task.sleep(for: .milliseconds(80))
                if Task.isCancelled { return }
            }
        }
    }
}

/// The things in the deal as pictures: a shop's items with their category's picture, a restaurant's dishes with the
/// veg mark; a short count and name beside each.
private struct BuildItems: View {
    @Environment(AppModel.self) private var model
    let items: [DealSnapshot.Item]
    let lines: [DealSnapshot.Line]
    let kind: DealKind?
    @State private var categories: [String: CategoryDef] = [:]

    var body: some View {
        let lang = model.lang
        FlowLayout(spacing: 8) {
            ForEach(Array(lines.prefix(4).enumerated()), id: \.offset) { _, line in
                HStack(spacing: 6) {
                    VegMark(veg: model.menuItem(line.itemId)?.isVeg ?? true, size: 14)
                    Text(verbatim: "\(Money.plain(line.qty)) \(model.dishName(line.itemId))")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                }
                .transition(.scale(scale: 0.5).combined(with: .opacity))
            }
            ForEach(Array(items.prefix(4).enumerated()), id: \.offset) { _, item in
                HStack(spacing: 6) {
                    CategoryBadge(category: categories[item.name], size: 26)
                    Text(verbatim: [item.qty.map(Money.plain), item.unit, item.name].compactMap { $0 }.joined(separator: " "))
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                }
                .transition(.scale(scale: 0.5).combined(with: .opacity))
            }
        }
        .lineSpacing(lang.extraLineSpacing)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: (lines.map { "\(Money.plain($0.qty)) \(model.dishName($0.itemId))" } + items.map(\.name))
            .joined(separator: ", ")))
        .task(id: items.map(\.name)) {
            var found: [String: CategoryDef] = [:]
            let type: EntryKind = kind == .payment ? .payment : .credit
            for item in items.prefix(4) {
                let one = Item(key: item.name.lowercased(), name: item.name, qty: item.qty, unit: item.unit)
                let id = model.engine.categorize(type: type, items: [one], note: item.name, raw: item.name)
                if let c = model.engine.category(id) { found[item.name] = c }
            }
            categories = found
        }
    }
}

// MARK: - v9k: the board's choices (tap to set a slot)

/// One choice on the board, as the slot and value sent to sessionTap.
enum DealPick: Equatable, Sendable {
    case who(String)
    case kind(String)
    case amount(Double)

    var slot: String {
        switch self {
        case .who: "who"
        case .kind: "kind"
        case .amount: "amount"
        }
    }

    /// Whether this choice is the value the slot holds now.
    func chosen(in snap: DealSnapshot) -> Bool {
        switch self {
        case .who(let id): snap.isChosen(who: id)
        case .kind(let k): snap.isChosen(kind: k)
        case .amount(let a): snap.isChosen(amount: a)
        }
    }

    /// The rows of choices, most useful first: the slot being asked, then slots not locked yet, then locked ones (they
    /// can still be changed by a tap). Only slots that have something to offer.
    static func rows(_ snap: DealSnapshot, _ o: DealSnapshot.Options) -> [String] {
        let s = snap.slots
        let has: [String: Bool] = ["who": !o.faces.isEmpty, "kind": !o.kinds.isEmpty, "amount": !o.amounts.isEmpty]
        let locked: [String: Bool] = ["who": s?.who?.locked == true, "kind": s?.kind?.locked == true,
                                      "amount": s?.amount?.locked == true]
        let base = ["who", "kind", "amount"].filter { has[$0] == true }
        let asking = snap.asking
        return base.sorted { a, b in
            let ra = a == asking ? 0 : (locked[a] == true ? 2 : 1)
            let rb = b == asking ? 0 : (locked[b] == true ? 2 : 1)
            if ra != rb { return ra < rb }
            return (base.firstIndex(of: a) ?? 0) < (base.firstIndex(of: b) ?? 0)
        }
    }

    /// The pictogram for a kind on the board, from the shop's side: goods on credit go out, a payment comes in.
    static func symbol(_ kind: DealKind?) -> String {
        switch kind {
        case .credit: "arrow.up.right"
        case .payment: "arrow.down.left"
        case .order: "fork.knife"
        default: "arrow.left.arrow.right"
        }
    }
}

/// The choices under the forming ticket: faces, the kinds as two big pictograms, the amounts as big numbers. The value
/// the slot holds is filled; the others are outlined. A tap sets the slot. As many rows as fit, most useful first.
struct DealChoices: View {
    @Environment(AppModel.self) private var model
    let snap: DealSnapshot
    let options: DealSnapshot.Options
    @State private var taps = 0

    var body: some View {
        let rows = DealPick.rows(snap, options)
        let hapticsOn = model.profile.haptics
        ViewThatFits(in: .vertical) {
            stack(Array(rows.prefix(3)))
            stack(Array(rows.prefix(2)))
            stack(Array(rows.prefix(1)))
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .sensoryFeedback(.selection, trigger: taps) { _, _ in hapticsOn }
    }

    private func stack(_ rows: [String]) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(rows, id: \.self) { row($0) }
        }
    }

    @ViewBuilder
    private func row(_ slot: String) -> some View {
        switch slot {
        case "who":
            // v9t: one row that scrolls sideways, so every face keeps its size and its whole name.
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    ForEach(options.faces) { f in
                        FaceChoice(face: f, chosen: DealPick.who(f.id).chosen(in: snap)) { pick(.who(f.id)) }
                    }
                }
                .padding(.horizontal, 8)
            }
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize)
            .frame(height: FaceChoice.rowHeight)
        case "kind":
            HStack(spacing: 16) {
                ForEach(options.kinds, id: \.self) { k in
                    KindChoice(kind: k, chosen: DealPick.kind(k).chosen(in: snap)) { pick(.kind(k)) }
                }
            }
        default:
            HStack(spacing: 8) {
                ForEach(options.amounts, id: \.self) { a in
                    AmountChoice(amount: a, chosen: DealPick.amount(a).chosen(in: snap)) { pick(.amount(a)) }
                }
            }
        }
    }

    private func pick(_ p: DealPick) {
        taps += 1
        let m = model
        Task {
            switch p {
            case .who(let id): await m.dealTap(p.slot, id)
            case .kind(let k): await m.dealTap(p.slot, k)
            case .amount(let a): await m.dealTap(p.slot, a)
            }
        }
    }
}

/// A face to pick: the round face with its first letter (or photo) and the name under it.
private struct FaceChoice: View {
    @Environment(AppModel.self) private var model
    let face: DealSnapshot.Options.Face
    let chosen: Bool
    let action: () -> Void

    static let size: CGFloat = 56
    /// The name's own room under the face: tall enough for Indian scripts' marks above and below the line.
    static let nameHeight: CGFloat = 32
    static let width: CGFloat = 84
    /// The face with its ring (size + 8), the gap, and the name.
    static let rowHeight: CGFloat = size + 8 + 4 + nameHeight

    var body: some View {
        let lang = model.lang
        let c = model.ledger.customer(id: face.id)
        let name = c?.firstName(lang) ?? face.name ?? "?"
        Button(action: action) {
            VStack(spacing: 4) {
                Group {
                    if let c {
                        FaceView(customer: c, lang: lang, size: Self.size)
                    } else {
                        FaceView(name: name, no: face.no, size: Self.size)
                    }
                }
                .padding(4)
                .overlay {
                    Circle().strokeBorder(chosen ? Theme.accent : Theme.line, lineWidth: chosen ? 4 : 2)
                }
                Text(verbatim: name)
                    .font(.system(size: 17, weight: chosen ? .heavy : .semibold))
                    .foregroundStyle(chosen ? Theme.accent : Theme.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(width: Self.width, height: Self.nameHeight)
            }
            .frame(width: Self.width)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: c?.displayName(lang) ?? name))
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}

/// A kind to pick: a big pictogram in the kind's colour, its one word under it.
private struct KindChoice: View {
    @Environment(AppModel.self) private var model
    let kind: String
    let chosen: Bool
    let action: () -> Void

    var body: some View {
        let lang = model.lang
        let k = DealKind(rawValue: kind)
        let tint = k == .order ? Theme.accent : ActionTint.color(k)
        let shape = RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: DealPick.symbol(k))
                    .font(.system(size: 34, weight: .bold))
                Text(verbatim: KindChip.word(k, lang))
                    .font(.system(size: 22, weight: .bold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .foregroundStyle(chosen ? Theme.onAccent : tint)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background { shape.fill(chosen ? tint : Color.clear) }
            .overlay { shape.strokeBorder(tint, lineWidth: chosen ? 0 : 2.5) }
            .contentShape(shape)
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: KindChip.word(k, lang)))
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}

/// An amount to pick, as a big rupee number.
private struct AmountChoice: View {
    let amount: Double
    let chosen: Bool
    let action: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
        Button(action: action) {
            Text(verbatim: Money.inr(amount))
                .font(.system(size: 36, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .foregroundStyle(chosen ? Theme.onAccent : Theme.accent)
                .padding(.horizontal, 8)
                .frame(maxWidth: .infinity, minHeight: 64)
                .background { shape.fill(chosen ? Theme.accent : Color.clear) }
                .overlay { shape.strokeBorder(Theme.accent, lineWidth: chosen ? 0 : 2.5) }
                .contentShape(shape)
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: Money.inr(amount)))
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}
