import SwiftData
import SwiftUI

// MARK: - Home: two halves

/// The counter (docs/CONTRACTS-v7.md, v8), listening all the time. The top half (about 55%) shows what is being
/// understood and the options from the first words, the answer after a question, and today's totals with the greeting
/// when idle; a tap on it pauses or resumes listening. The bottom half (about 45%) stays calm while the owner speaks and
/// holds the one action card once the sentence is final and read: it waits for "haan" or a tap, the small x clears it,
/// and a card put aside by a new deal waits small above it. Both halves have fixed heights and change by opacity (and
/// the print's short drop) only, so nothing moves under the thumb. The words heard are never shown, only what they were
/// read as.
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Query(sort: \LedgerEntry.at, order: .reverse) private var entries: [LedgerEntry]

    var body: some View {
        let lang = model.lang
        let start = Calendar.current.startOfDay(for: .now)
        let today = entries.filter { $0.at >= start }
        let credit = today.filter { $0.entryKind == .credit }.reduce(0) { $0 + $1.amount }
        let paid = today.filter { $0.entryKind == .payment }.reduce(0) { $0 + $1.amount }
        let restaurant = model.isRestaurant
        let todayLine = restaurant ? ordersLine(lang) : String(format: L10n.t(.todayLine, lang), Money.inr(credit), Money.inr(paid))
        VStack(spacing: 0) {
            GeometryReader { geo in
                let top = (geo.size.height * 0.55).rounded()
                VStack(spacing: 0) {
                    UnderstandingHalf(todayLine: todayLine)
                        .frame(height: top)
                    ActionHalf()
                        .frame(height: max(0, geo.size.height - top))
                }
            }

            HStack(spacing: 0) {
                navButton(.customers(byDue: false), symbol: "person.2.fill", label: L10n.t(.customers, lang))
                if restaurant {
                    navButton(.menu, symbol: "menucard.fill", label: L10n.t(.menu, lang))
                } else {
                    navButton(.calendar, symbol: "calendar", label: L10n.t(.calendar, lang))
                }
                navButton(.settings, symbol: "gearshape.fill", label: L10n.t(.settings, lang))
            }
            .padding(.vertical, 6)
            .background(Theme.surface.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
        }
        .background(Theme.background)
        .toolbar(.hidden, for: .navigationBar)
    }

    /// "Today's orders 8 · Paid today ₹1,560".
    private func ordersLine(_ lang: Lang) -> String {
        let list = model.todaysOrders()
        let took = list.filter { $0.status == .paid }.reduce(0) { $0 + $1.total }
        return "\(L10n.t(.todayOrders, lang)) \(list.count) · \(L10n.t(.paidToday, lang)) \(Money.inr(took))"
    }

    private func navButton(_ route: Route, symbol: String, label: String) -> some View {
        Button {
            model.play(.tick)
            model.path.append(route)
        } label: {
            VStack(spacing: 4) {
                Image(systemName: symbol).font(.title2)
                FitLabel(text: label, font: .footnote.weight(.semibold), smaller: .caption2.weight(.semibold))
            }
            .foregroundStyle(Theme.ink)
            .frame(maxWidth: .infinity, minHeight: 58)
            .contentShape(Rectangle())
        }
        .buttonStyle(PunchStyle())
    }
}

// MARK: - The top half

private struct UnderstandingHalf: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let todayLine: String

    enum Mode: Equatable { case idle, hearing, answer, asking, deal }

    private var mode: Mode {
        if model.asking { return .asking }
        // v9b: the deal snapshot is the top half while a deal is open (an answer to a question comes first).
        if model.reply != nil && model.deal?.state == "answer" { return .answer }
        if model.deal?.hasDeal == true { return .deal }
        if model.capturing || model.working { return .hearing }
        if model.reply != nil { return .answer }
        return .idle
    }

    var body: some View {
        let mode = self.mode
        ZStack {
            // Under everything: a tap anywhere that is not a chip or a button pauses or resumes listening.
            Color.clear
                .contentShape(Rectangle())
                .onTapGesture { model.toggleHandsFree() }
                .accessibilityElement()
                .accessibilityLabel(Text(verbatim: StatusLine.text(model)))
                .accessibilityHint(Text(verbatim: model.t(.hfToggleHint)))
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default) { model.toggleHandsFree() }

            VStack(spacing: 0) {
                StatusLine()
                ZStack {
                    switch mode {
                    case .idle:
                        IdleTop(todayLine: todayLine).transition(.opacity)
                    case .hearing:
                        HearingTop().transition(.opacity)
                    case .answer:
                        if let reply = model.reply {
                            AnswerTop(reply: reply).id(reply.id).transition(.opacity)
                        }
                    case .asking:
                        AskingTop().transition(.opacity)
                    case .deal:
                        if let snap = model.deal { DealTop(snap: snap).transition(.opacity) }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Theme.background)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.22), value: mode)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.22), value: model.reply?.id)
    }
}

/// Whether the app is listening, in a few words, with the language being confirmed on the right.
private struct StatusLine: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let live = Self.listeningLook(model) || model.capturing
        HStack(spacing: 10) {
            Image(systemName: Self.symbol(model))
                .symbolEffect(.variableColor.iterative, options: .repeating, isActive: model.capturing && !reduceMotion)
                .frame(width: 28)
            Text(verbatim: Self.text(model))
                .lineLimit(1)
            Spacer(minLength: 8)
            LangNoteView(note: model.live.note)
        }
        .font(.headline)
        .foregroundStyle(live ? Theme.accent : Theme.inkSoft)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .padding(.horizontal, 18)
        .frame(height: 48)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    /// Listening, or (screenshots, which never open the microphone) shown as it looks when listening.
    static func listeningLook(_ model: AppModel) -> Bool { model.handsFree == .on || model.quiet }

    static func symbol(_ model: AppModel) -> String {
        if model.capturing || model.working { return "waveform" }
        return listeningLook(model) ? "mic.fill" : "mic.slash"
    }

    static func text(_ model: AppModel) -> String {
        if model.capturing { return model.t(.listening) }
        if model.working || model.asking { return model.t(.thinking) }
        return model.t(listeningLook(model) ? .hfListening : .hfPaused)
    }
}

/// Idle: today's totals only (the status line above says whether the mic listens). v9b: no greeting art.
private struct IdleTop: View {
    @Environment(AppModel.self) private var model
    let todayLine: String

    var body: some View {
        VStack(spacing: 6) {
            Spacer(minLength: 0)
            Text(verbatim: todayLine)
                .font(.headline)
                .foregroundStyle(Theme.inkSoft)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
            if let problem {
                Text(verbatim: problem)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Theme.ink)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.bottom, 10)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .allowsHitTesting(false)
    }

    private var problem: String? {
        switch model.handsFree {
        case .denied: model.t(.micDenied)
        case .unavailable: model.t(.speechUnavailable)
        default: nil
        }
    }
}

/// While the owner speaks: the kind and the customer understood so far, the amount in digits and as notes (or the
/// dishes), and the option chips under them. Every row has its room from the start.
private struct HearingTop: View {
    @Environment(AppModel.self) private var model
    /// An amount heard has to stand for a moment before it shows, so a number the next word turns into a quantity
    /// ("two" before "kilo") never flashes up.
    @State private var shownAmount: Double?

    var body: some View {
        let lang = model.lang
        let sense = model.sense
        let order = model.liveOrder
        let kind: DealKind? = order != nil ? .order : sense?.kind
        let heard = order?.total ?? sense?.amount
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                KindChip(kind: kind, firm: order != nil || (sense?.firm ?? false), lang: lang)
                    .fixedSize()
                Spacer(minLength: 8)
                who(sense, lang: lang)
            }
            .frame(height: 52)
            .padding(.horizontal, 18)

            HStack(spacing: 10) {
                if let amount = shownAmount, amount > 0 {
                    Text(verbatim: Money.inr(amount))
                        .font(.system(size: 34, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(ActionTint.color(kind))
                        .contentTransition(.numericText())
                        .lineLimit(1)
                        .fixedSize()
                    if let order {
                        Text(verbatim: order.lines.prefix(3).map { "\(Money.plain($0.qty)) \(model.dishName($0.itemId))" }.joined(separator: ", "))
                            .font(.headline)
                            .foregroundStyle(Theme.ink)
                            .lineLimit(1)
                    } else {
                        NotesRow(amount: amount, scale: 0.5)
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(height: 52)
            .padding(.horizontal, 18)

            SuggestionRail()
            Spacer(minLength: 0)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .task(id: heard) {
            // The sentence is over, or an order's total (a sum of prices, never a misheard number): at once.
            if model.working || order != nil {
                shownAmount = heard
                return
            }
            try? await Task.sleep(for: .milliseconds(400))
            if !Task.isCancelled { shownAmount = model.liveOrder?.total ?? model.sense?.amount }
        }
    }

    @ViewBuilder
    private func who(_ sense: Sense?, lang: Lang) -> some View {
        if let id = sense?.customer?.id, let c = model.ledger.customer(id: id) {
            HStack(spacing: 8) {
                FaceView(customer: c, lang: lang, size: 40)
                Text(verbatim: c.firstName(lang)).font(.headline).foregroundStyle(Theme.ink).lineLimit(1)
            }
            .allowsHitTesting(false)
        } else if let name = sense?.guessName, !name.isEmpty {
            HStack(spacing: 8) {
                FaceView(name: name, no: model.ledger.nextNumber(), size: 40, ghost: true)
                Text(verbatim: name).font(.headline).foregroundStyle(Theme.ink).lineLimit(1)
            }
            .allowsHitTesting(false)
        }
    }
}

/// An answer (or the app's question about the card), large and plain. It takes the biggest type that fits the half.
private struct AnswerTop: View {
    @Environment(AppModel.self) private var model
    let reply: Reply

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let note = reply.note {
                Text(verbatim: note)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.inkSoft)
            }
            ViewThatFits(in: .vertical) {
                answer(.largeTitle)
                answer(.title)
                answer(.title2)
                answer(.title3)
                answer(.body)
            }
        }
        .padding(.horizontal, 22)
        .padding(.bottom, 56)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
        .overlay(alignment: .bottomTrailing) {
            Button { model.replay() } label: {
                Image(systemName: "speaker.wave.2.fill")
                    .font(.title3)
                    .foregroundStyle(Theme.accent)
                    .frame(width: 56, height: 56)
                    .contentShape(Rectangle())
            }
            .buttonStyle(PunchStyle())
            .padding(.trailing, 10)
            .accessibilityLabel(Text(verbatim: model.t(.play)))
        }
        .accessibilityElement(children: .contain)
    }

    private func answer(_ font: Font) -> some View {
        Text(verbatim: reply.text)
            .font(font.weight(.semibold))
            .foregroundStyle(Theme.ink)
            .lineSpacing(reply.lang.extraLineSpacing + 2)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

private struct AskingTop: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(spacing: 14) {
            ProgressView().controlSize(.large)
            Text(verbatim: model.t(.thinking))
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.inkSoft)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .allowsHitTesting(false)
    }
}

// MARK: - The bottom half

private struct ActionHalf: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum Card: Equatable { case idle, entry, register, order, deal, printed(UUID), printedOrder(String) }

    /// v8: nothing is drafted here while the owner speaks; the card comes once the sentence is read.
    private var card: Card {
        if model.pendingOrder != nil { return .order }
        switch model.confirmation {
        case .entry: return .entry
        case .register: return .register
        case nil: break
        }
        if model.deal?.isReady == true { return .deal }
        if let t = model.ticket { return .printed(t.id) }
        if let id = model.printedOrderId, model.order(id) != nil { return .printedOrder(id) }
        return .idle
    }

    var body: some View {
        let card = self.card
        VStack(spacing: 0) {
            if !model.voiceNotes.isEmpty {
                VoiceNotesRow(count: model.voiceNotes.count).padding(.horizontal, 16).padding(.top, 10)
            }
            if let snap = model.deal, !snap.waitingDeals.isEmpty {
                DealWaitingRows(deals: snap.waitingDeals).padding(.horizontal, 16).padding(.top, 10)
            }
            if card != .idle, let slot = model.waiting.latest {
                WaitingStrip(slot: slot, more: model.waiting.count - 1)
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .transition(.opacity)
            }
            ZStack {
                switch card {
                case .idle:
                    IdleBottom().transition(.opacity)
                case .entry:
                    if case .entry(let d) = model.confirmation { EntryCard(draft: d).padding(16).transition(.opacity) }
                case .register:
                    if case .register(let d) = model.confirmation { RegisterActionCard(draft: d).padding(16).transition(.opacity) }
                case .order:
                    if let p = model.pendingOrder { OrderCard(order: p).padding(16).transition(.opacity) }
                case .deal:
                    if let snap = model.deal { DealCard(snap: snap).padding(16).transition(.opacity) }
                case .printed:
                    if let t = model.ticket { PrintedCard(ticket: t).padding(16).transition(printing) }
                case .printedOrder(let id):
                    if let o = model.order(id) { PrintedOrderCard(order: o).padding(16).transition(printing) }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.surface)
        .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: card)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: model.waiting.latest?.id)
    }

    /// The saved card drops a little as it prints; with Reduce Motion it only fades in.
    private var printing: AnyTransition {
        reduceMotion ? .opacity : .asymmetric(insertion: .opacity.combined(with: .offset(y: -24)), removal: .opacity)
    }
}

/// A card put aside (v8): the newest, small, above the card on screen, with how many more wait behind it. A tap brings
/// it back and puts the card on screen aside in its place.
private struct WaitingStrip: View {
    @Environment(AppModel.self) private var model
    let slot: WaitingStack<ActiveCard>.Slot
    let more: Int

    var body: some View {
        let lang = model.lang
        let look = Self.look(slot.card, model: model, lang: lang)
        let waitingWord = more > 0 ? "\(L10n.t(.hfWaiting, lang)) +\(more)" : L10n.t(.hfWaiting, lang)
        let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
        Button { model.bringBack(slot.id) } label: {
            HStack(spacing: 10) {
                RoundedRectangle(cornerRadius: 2, style: .continuous)
                    .fill(look.tint)
                    .frame(width: 4, height: 26)
                Image(systemName: look.symbol).foregroundStyle(look.tint)
                Text(verbatim: look.title)
                    .font(.headline)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                Spacer(minLength: 6)
                if let amount = look.amount, amount > 0 {
                    Text(verbatim: Money.inr(amount))
                        .font(.headline.weight(.bold))
                        .monospacedDigit()
                        .foregroundStyle(look.tint)
                        .lineLimit(1)
                }
                Text(verbatim: waitingWord)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.inkSoft)
                    .lineLimit(1)
                    .fixedSize()
            }
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(shape.fill(Theme.paper))
            .overlay(shape.strokeBorder(Theme.line, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4])))
            .contentShape(shape)
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: [waitingWord, look.title, look.amount.map(Money.inr)].compactMap { $0 }.joined(separator: ", ")))
        .accessibilityHint(Text(verbatim: L10n.t(.hfSayOrTap, lang)))
    }

    struct Look {
        var tint: Color
        var symbol: String
        var title: String
        var amount: Double?
    }

    @MainActor
    static func look(_ card: ActiveCard, model: AppModel, lang: Lang) -> Look {
        switch card {
        case .entry(let d):
            let who = d.customerId.flatMap { model.ledger.customer(id: $0) }?.displayName(lang) ?? d.newName ?? L10n.t(.cardWho, lang)
            return Look(tint: Theme.color(for: d.type), symbol: d.type == .credit ? "basket.fill" : "indianrupeesign.circle.fill", title: who,
                        amount: d.amount)
        case .register(let d):
            let name = d.nameDev ?? d.name
            return Look(tint: Theme.accent, symbol: "person.badge.plus", title: name.isEmpty ? L10n.t(.newCustomer, lang) : name,
                        amount: d.entry?.amount)
        case .order(let p):
            let dishes = p.lines.prefix(2).map { "\(Money.plain($0.qty)) \(model.dishName($0.itemId))" }.joined(separator: ", ")
            return Look(tint: Theme.ink, symbol: "fork.knife", title: dishes.isEmpty ? L10n.t(.kOrder, lang) : dishes,
                        amount: p.total > 0 ? p.total : nil)
        }
    }
}

/// Nothing on the card: a calm cue to speak, and while the owner speaks only a quiet "listening" (v8: the card waits for
/// the sentence to be final). A restaurant sees today's orders instead.
private struct IdleBottom: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if model.isRestaurant {
            TodayOrders()
        } else {
            let listening = StatusLine.listeningLook(model)
            let hearing = model.capturing || model.working
            let words = hearing ? model.t(model.working ? .thinking : .listening) : model.t(listening ? .hfSpeakCue : .hfPaused)
            VStack(spacing: 14) {
                Image(systemName: listening ? "waveform" : "mic.slash")
                    .font(.system(size: 40, weight: .semibold))
                    .foregroundStyle(listening ? Theme.accent.opacity(hearing ? 0.5 : 0.8) : Theme.inkSoft)
                    .symbolEffect(.variableColor.iterative, options: .repeating, isActive: hearing && !reduceMotion)
                Text(verbatim: words)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(listening && !hearing ? Theme.ink : Theme.inkSoft)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .contentTransition(.opacity)
            }
            .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: hearing)
            .padding(.horizontal, 28)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
            .onTapGesture { if model.handsFree != .on { model.toggleHandsFree() } }
            .accessibilityElement(children: .combine)
        }
    }
}

/// The colour of a kind: credit brick red, payment leaf green, anything else ink.
enum ActionTint {
    static func color(_ kind: DealKind?) -> Color {
        switch kind {
        case .credit: Theme.credit
        case .payment: Theme.payment
        default: Theme.ink
        }
    }
}

/// A card as a paper ticket: the kind's colour on its stub, a dashed edge while it is still being spoken.
private struct CardFrame<Content: View>: View {
    let tint: Color
    var dashed = false
    @ViewBuilder var content: Content

    var body: some View {
        content
            .padding(.leading, 34)
            .padding(.trailing, 16)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background {
                TicketShape().fill(Theme.paper).shadow(color: .black.opacity(0.14), radius: 8, y: 3)
            }
            .overlay(alignment: .leading) {
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(tint)
                    .frame(width: 6)
                    .padding(.vertical, 24)
                    .padding(.leading, 18)
                    .accessibilityHidden(true)
            }
            .overlay {
                if dashed {
                    TicketShape()
                        .stroke(tint.opacity(0.55), style: StrokeStyle(lineWidth: 2, dash: [8, 6]))
                        .accessibilityHidden(true)
                }
            }
    }
}

private struct KindLine: View {
    let symbol: String
    let word: String
    let tint: Color

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: symbol)
            Text(verbatim: word).lineLimit(1)
        }
        .font(.headline.weight(.bold))
        .foregroundStyle(tint)
    }
}

/// The customer on a card: face, name and number; a dashed face and "Who?" while nobody is known.
private struct WhoLine: View {
    @Environment(AppModel.self) private var model
    let customerId: String?
    let newName: String?
    var subline: String? = nil

    var body: some View {
        let lang = model.lang
        let c = customerId.flatMap { model.ledger.customer(id: $0) }
        HStack(spacing: 12) {
            if let c {
                FaceView(customer: c, lang: lang, size: 52)
            } else if let newName, !newName.isEmpty {
                FaceView(name: newName, no: model.ledger.nextNumber(), size: 52, ghost: true)
            } else {
                FaceView(name: "?", no: nil, size: 52, ghost: true)
            }
            VStack(alignment: .leading, spacing: 2) {
                if let c {
                    Text(verbatim: c.displayName(lang)).font(.title3.weight(.bold)).foregroundStyle(Theme.ink).lineLimit(1)
                    Text(verbatim: subline ?? "\(L10n.t(.number, lang)) \(c.no) · \(L10n.t(.balance, lang)) \(Money.inr(c.balance))")
                        .font(.subheadline).foregroundStyle(Theme.inkSoft).lineLimit(1)
                } else if let newName, !newName.isEmpty {
                    Text(verbatim: newName).font(.title3.weight(.bold)).foregroundStyle(Theme.ink).lineLimit(1)
                    Text(verbatim: subline ?? L10n.t(.newCustomer, lang)).font(.subheadline).foregroundStyle(Theme.accent).lineLimit(1)
                } else {
                    Text(verbatim: L10n.t(.cardWho, lang)).font(.title3.weight(.bold)).foregroundStyle(Theme.accent).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
    }
}

/// An amount as the biggest notes and coins in it, one row.
private struct NotesRow: View {
    @Environment(AppModel.self) private var model
    let amount: Double
    var scale: CGFloat = 0.5

    var body: some View {
        let split = model.engine.split(amount)
        HStack(spacing: 4) {
            ForEach(split.stacks.prefix(3)) { MoneyPiece(stack: $0, scale: scale) }
        }
        .accessibilityHidden(true)
    }
}

/// The amount on a card: digits and notes, or "₹ ?" and "How much?" while it is missing. The ring sits at its end.
private struct AmountLine: View {
    @Environment(AppModel.self) private var model
    let amount: Double?
    let tint: Color
    var ring = false

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            if let amount, amount > 0 {
                Text(verbatim: Money.inr(amount))
                    .font(.system(size: 40, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(tint)
                    .contentTransition(.numericText())
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                NotesRow(amount: amount)
            } else {
                Text(verbatim: "₹ ?")
                    .font(.system(size: 40, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.accent)
                    .lineLimit(1)
                Text(verbatim: model.t(.cardHowMuch))
                    .font(.headline)
                    .foregroundStyle(Theme.accent)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            if ring { CountdownRing(tint: tint) }
        }
        .frame(minHeight: 52)
    }
}

/// The countdown (only with "Save by itself after a pause" on): a ring that fills in six seconds around a tick. Held, it
/// stops where it is; with Reduce Motion it moves in half-second steps.
private struct CountdownRing: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let tint: Color

    var body: some View {
        let save = model.autoSave
        TimelineView(.animation(minimumInterval: reduceMotion ? 0.5 : 1.0 / 30, paused: !save.isCounting)) { context in
            let p = CGFloat(save.progress(now: context.date))
            ZStack {
                Circle().stroke(Theme.line, lineWidth: 5)
                Circle()
                    .trim(from: 0, to: p)
                    .stroke(tint, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Image(systemName: "checkmark")
                    .font(.system(size: 20, weight: .heavy))
                    .foregroundStyle(tint)
            }
        }
        .frame(width: 52, height: 52)
        .accessibilityHidden(true)
    }
}

/// The line under a card: say "haan" or tap to save (or, with auto-save turned on, it saves by itself).
private struct HintLine: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let save = model.autoSave
        Text(verbatim: save.isFirm ? model.t(.hfAutoSave) : save.canSave ? model.t(.hfSayOrTap) : " ")
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Theme.inkSoft)
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// The small x: cancels the card. Its touch area is 64 points square.
private struct CancelX: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Button { Task { await model.cancelCard() } } label: {
            Image(systemName: "xmark")
                .font(.system(size: 16, weight: .heavy))
                .foregroundStyle(Theme.ink)
                .frame(width: 36, height: 36)
                .background(Circle().fill(Theme.surface))
                .overlay(Circle().strokeBorder(Theme.line, lineWidth: 1.5))
                .frame(width: 64, height: 64)
                .contentShape(Rectangle())
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: model.t(.cancel)))
    }
}

/// A deal on the card: tap anywhere on it to save, the x to cancel.
private struct EntryCard: View {
    @Environment(AppModel.self) private var model
    let draft: EntryDraft

    var body: some View {
        let lang = model.lang
        let tint = Theme.color(for: draft.type)
        let word = L10n.t(draft.type == .credit ? .creditLong : .paymentLong, lang)
        let complete = (draft.amount ?? 0) > 0 && (draft.customerId != nil || draft.newName != nil)
        Button { Task { await model.confirmCard() } } label: {
            CardFrame(tint: tint) {
                VStack(alignment: .leading, spacing: 8) {
                    KindLine(symbol: draft.type == .credit ? "basket.fill" : "indianrupeesign.circle.fill", word: word, tint: tint)
                        .padding(.trailing, 52)
                    WhoLine(customerId: draft.customerId, newName: draft.newName)
                    AmountLine(amount: draft.amount, tint: tint, ring: complete && model.autoSave.isFirm)
                    if !draft.note.isEmpty {
                        HStack(spacing: 8) {
                            CategoryBadge(category: model.engine.category(draft.cat), size: 24)
                            Text(verbatim: draft.note).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                    HintLine()
                }
            }
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: label(word)))
        .accessibilityHint(Text(verbatim: model.t(.hfSayOrTap)))
        .overlay(alignment: .topTrailing) { CancelX() }
    }

    private func label(_ word: String) -> String {
        let lang = model.lang
        let who = draft.customerId.flatMap { model.ledger.customer(id: $0) }?.displayName(lang) ?? draft.newName ?? L10n.t(.cardWho, lang)
        let amount = draft.amount.map(Money.inr) ?? L10n.t(.cardHowMuch, lang)
        return [word, who, amount, draft.note].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

/// A new customer on the card: their name, the number they will get.
private struct RegisterActionCard: View {
    @Environment(AppModel.self) private var model
    let draft: RegisterDraft

    var body: some View {
        let lang = model.lang
        let name = draft.nameDev ?? draft.name
        let number = String(format: L10n.t(.willGetNumber, lang), model.ledger.nextNumber().map(String.init) ?? "-")
        Button { Task { await model.confirmCard() } } label: {
            CardFrame(tint: Theme.accent) {
                VStack(alignment: .leading, spacing: 10) {
                    KindLine(symbol: "person.badge.plus", word: L10n.t(.newCustomer, lang), tint: Theme.accent)
                        .padding(.trailing, 52)
                    HStack(spacing: 10) {
                        WhoLine(customerId: nil, newName: name.isEmpty ? nil : name, subline: number)
                        if !name.isEmpty && model.autoSave.isFirm { CountdownRing(tint: Theme.accent) }
                    }
                    Spacer(minLength: 0)
                    HintLine()
                }
            }
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: [L10n.t(.newCustomer, lang), name, number].filter { !$0.isEmpty }.joined(separator: ", ")))
        .accessibilityHint(Text(verbatim: model.t(.hfSayOrTap)))
        .overlay(alignment: .topTrailing) { CancelX() }
    }
}

/// The dishes of an order with a count each (up to three, then how many more).
private struct DishLines: View {
    @Environment(AppModel.self) private var model
    let lines: [OrderLine]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(lines.prefix(3).enumerated()), id: \.offset) { _, line in
                HStack(spacing: 8) {
                    VegMark(veg: model.menuItem(line.itemId)?.isVeg ?? true, size: 14)
                    Text(verbatim: Money.plain(line.qty)).font(.headline.weight(.heavy)).monospacedDigit()
                    Text(verbatim: model.dishName(line.itemId)).font(.headline).lineLimit(1)
                }
            }
            if lines.count > 3 {
                Text(verbatim: "+\(lines.count - 3)").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.inkSoft)
            }
        }
        .foregroundStyle(Theme.ink)
    }
}

/// A restaurant order on the card, before it goes on a ticket.
private struct OrderCard: View {
    @Environment(AppModel.self) private var model
    let order: PendingOrder

    var body: some View {
        let lang = model.lang
        let word = [L10n.t(.kOrder, lang), order.reading.table.map { "\(L10n.t(.table, lang)) \($0)" }].compactMap { $0 }.joined(separator: " · ")
        Button { Task { await model.confirmCard() } } label: {
            CardFrame(tint: Theme.ink) {
                VStack(alignment: .leading, spacing: 8) {
                    KindLine(symbol: "fork.knife", word: word, tint: Theme.ink)
                        .padding(.trailing, 52)
                    DishLines(lines: order.lines)
                    Spacer(minLength: 0)
                    AmountLine(amount: order.total > 0 ? order.total : nil, tint: Theme.ink, ring: order.complete && model.autoSave.isFirm)
                    HintLine()
                }
            }
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: [word, order.lines.map { "\(Money.plain($0.qty)) \(model.dishName($0.itemId))" }.joined(separator: ", "),
                                            Money.inr(order.total)].joined(separator: ". ")))
        .accessibilityHint(Text(verbatim: model.t(.hfSayOrTap)))
        .overlay(alignment: .topTrailing) { CancelX() }
    }
}

/// The undo on a printed card, for five seconds.
private struct UndoButton: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Button { Task { await model.undoLastSave() } } label: {
            Label {
                Text(verbatim: model.t(.undoLast)).lineLimit(1)
            } icon: {
                Image(systemName: "arrow.uturn.backward")
            }
            .font(.headline)
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 18)
            .frame(minHeight: 56)
            .background(Capsule().fill(Theme.surface))
            .overlay(Capsule().strokeBorder(Theme.line, lineWidth: 1.5))
            .contentShape(Capsule())
        }
        .buttonStyle(PunchStyle())
    }
}

/// A saved deal, printed: who, which way, how much, the new balance, and the undo.
private struct PrintedCard: View {
    @Environment(AppModel.self) private var model
    let ticket: Ticket

    var body: some View {
        let lang = model.lang
        let tint = Theme.color(for: ticket.kind)
        CardFrame(tint: tint) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.circle.fill")
                    Text(verbatim: model.t(.saved)).lineLimit(1)
                    Text(verbatim: "· " + L10n.t(ticket.kind == .credit ? .creditLong : .paymentLong, lang)).lineLimit(1)
                    Spacer(minLength: 0)
                }
                .font(.headline.weight(.bold))
                .foregroundStyle(tint)
                WhoLine(customerId: ticket.customerId, newName: nil,
                        subline: ticket.isNewCustomer ? L10n.t(.newCustomer, lang) : nil)
                AmountLine(amount: ticket.amount, tint: tint)
                Spacer(minLength: 0)
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: L10n.t(.nowDue, lang)).font(.subheadline).foregroundStyle(Theme.inkSoft).lineLimit(1)
                        Text(verbatim: Money.inr(ticket.dueAfter)).font(.title3.weight(.bold)).monospacedDigit().foregroundStyle(Theme.ink)
                    }
                    Spacer(minLength: 0)
                    UndoButton()
                }
            }
        }
        .accessibilityElement(children: .contain)
        .task(id: ticket.id) {
            // A ticket printed from elsewhere (an order put on khata) leaves by itself too.
            try? await Task.sleep(for: .seconds(AutoSave.undoSeconds + 1))
            if model.ticket?.id == ticket.id { model.ticket = nil }
        }
    }
}

/// An order just taken from the card, as its ticket row, with the undo.
private struct PrintedOrderCard: View {
    let order: Order

    var body: some View {
        VStack(spacing: 12) {
            OrderRow(order: order)
            HStack {
                Spacer(minLength: 0)
                UndoButton()
            }
            Spacer(minLength: 0)
        }
    }
}

// MARK: - v9b: drawn from the deal snapshot only

/// A slot as a picture; the missing one pulses (with Reduce Motion it is outlined instead).
private struct SlotPicture<Content: View>: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let pulsing: Bool
    @ViewBuilder var content: Content

    var body: some View {
        if pulsing && !reduceMotion {
            content.phaseAnimator([1.0, 0.4]) { view, phase in view.opacity(phase) } animation: { _ in .easeInOut(duration: 0.7) }
        } else {
            content
                .padding(4)
                .overlay {
                    if pulsing { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.accent, lineWidth: 2) }
                }
        }
    }
}

enum DealIcons {
    static func prompt(_ slot: String) -> String {
        switch slot {
        case "who": "person.crop.circle.badge.questionmark"
        case "amount": "indianrupeesign.circle"
        case "kind": "arrow.left.arrow.right.circle"
        case "confirm": "checkmark.circle"
        case "double": "square.on.square"
        case "large", "phone": "exclamationmark.triangle.fill"
        case "items", "more": "fork.knife.circle"
        case "suggestion": "arrow.counterclockwise.circle"
        default: "questionmark.circle"
        }
    }
}

/// The top half while a deal is open: who (face or initial), the kind, the amount as notes, the items; the missing slot
/// pulses and its question shows with its icon.
private struct DealTop: View {
    @Environment(AppModel.self) private var model
    let snap: DealSnapshot

    var body: some View {
        let lang = model.lang
        let s = snap.slots
        let asking = snap.asking
        let kind = s?.kind?.value.flatMap(DealKind.init(rawValue:))
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                SlotPicture(pulsing: asking == "who") { who(s?.who, lang: lang) }
                Spacer(minLength: 8)
                SlotPicture(pulsing: asking == "kind") {
                    KindChip(kind: kind, firm: s?.kind?.locked == true, lang: lang).fixedSize()
                }
            }
            .frame(minHeight: 52)
            SlotPicture(pulsing: asking == "amount") {
                HStack(spacing: 10) {
                    if let amount = s?.amount?.value, amount > 0 {
                        Text(verbatim: Money.inr(amount))
                            .font(.system(size: 34, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(ActionTint.color(kind))
                            .contentTransition(.numericText())
                            .lineLimit(1)
                            .fixedSize()
                        NotesRow(amount: amount, scale: 0.5)
                    } else {
                        Text(verbatim: "₹ ?")
                            .font(.system(size: 34, weight: .heavy, design: .rounded))
                            .foregroundStyle(Theme.inkSoft)
                    }
                    Spacer(minLength: 0)
                }
            }
            .frame(minHeight: 52)
            let things = items(s)
            if !things.isEmpty {
                Text(verbatim: things).font(.headline).foregroundStyle(Theme.ink).lineLimit(2)
            }
            if let p = snap.prompt, let line = snap.say(lang.rawValue) {
                HStack(spacing: 10) {
                    Image(systemName: DealIcons.prompt(p.slot)).font(.title2.weight(.semibold))
                    Text(verbatim: line).font(.title3.weight(.bold)).lineLimit(2)
                }
                .foregroundStyle(snap.guarded ? Theme.credit : Theme.accent)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 18)
        .padding(.top, 8)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .animation(.easeInOut(duration: 0.2), value: snap)
    }

    @ViewBuilder
    private func who(_ w: DealSnapshot.Who?, lang: Lang) -> some View {
        if let id = w?.id, let c = model.ledger.customer(id: id) {
            HStack(spacing: 8) {
                FaceView(customer: c, lang: lang, size: 44)
                Text(verbatim: c.firstName(lang)).font(.headline).foregroundStyle(Theme.ink).lineLimit(1)
            }
        } else if let name = w?.newName ?? w?.guess, !name.isEmpty {
            HStack(spacing: 8) {
                FaceView(name: name, no: model.ledger.nextNumber(), size: 44, ghost: true)
                Text(verbatim: name).font(.headline).foregroundStyle(Theme.ink).lineLimit(1)
            }
        } else {
            FaceView(name: "?", no: nil, size: 44, ghost: true)
        }
    }

    private func items(_ s: DealSnapshot.Slots?) -> String {
        let lines = (s?.lines ?? []).map { "\(Money.plain($0.qty)) \(model.dishName($0.itemId))" }
        let things = (s?.items ?? []).map { [$0.qty.map(Money.plain), $0.unit, $0.name].compactMap { $0 }.joined(separator: " ") }
        return (lines + things).prefix(4).joined(separator: ", ")
    }
}

/// The final card (snapshot.ready): tap to save, the x to drop. A guard (large, double, phone) is said plainly on it.
private struct DealCard: View {
    @Environment(AppModel.self) private var model
    let snap: DealSnapshot

    var body: some View {
        let lang = model.lang
        let e = snap.entry
        let kind = e.flatMap { EntryKind(rawValue: $0.type) }
        let tint = kind.map { Theme.color(for: $0) } ?? Theme.accent
        let word = kind.map { L10n.t($0 == .credit ? .creditLong : .paymentLong, lang) } ?? L10n.t(.total, lang)
        Button { Task { await model.dealConfirm() } } label: {
            CardFrame(tint: tint, dashed: snap.guarded) {
                VStack(alignment: .leading, spacing: 8) {
                    KindLine(symbol: kind == .payment ? "indianrupeesign.circle.fill" : kind == .credit ? "basket.fill" : "fork.knife",
                             word: word, tint: tint)
                        .padding(.trailing, 52)
                    WhoLine(customerId: e?.customerId, newName: e?.newCustomer?.name)
                    AmountLine(amount: e?.amount ?? e?.total, tint: tint)
                    if snap.guarded, let line = snap.say(lang.rawValue) {
                        Label { Text(verbatim: line) } icon: { Image(systemName: "exclamationmark.triangle.fill") }
                            .font(.headline.weight(.bold))
                            .foregroundStyle(Theme.credit)
                            .lineLimit(2)
                    } else if let things = e?.items, !things.isEmpty {
                        Text(verbatim: things.map(\.name).joined(separator: ", "))
                            .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    Text(verbatim: model.t(.hfSayOrTap))
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Theme.inkSoft)
                        .lineLimit(2)
                }
            }
        }
        .buttonStyle(PressStyle())
        .accessibilityHint(Text(verbatim: model.t(.hfSayOrTap)))
        .overlay(alignment: .topTrailing) { CancelX() }
    }
}

/// Deals waiting behind the open one, as small rows; a tap brings one to the front.
private struct DealWaitingRows: View {
    @Environment(AppModel.self) private var model
    let deals: [DealSnapshot.Waiting]

    var body: some View {
        VStack(spacing: 6) {
            ForEach(deals.suffix(3)) { w in
                Button { Task { await model.dealBringBack(w.id) } } label: {
                    HStack(spacing: 10) {
                        Text(verbatim: w.who?.name ?? w.who?.newName ?? "?").font(.subheadline.weight(.bold)).lineLimit(1)
                        Spacer(minLength: 8)
                        if let a = w.amount, a > 0 { Text(verbatim: Money.inr(a)).font(.subheadline.weight(.heavy)).monospacedDigit() }
                    }
                    .foregroundStyle(ActionTint.color(w.kind.flatMap(DealKind.init(rawValue:))))
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.paper))
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// Sentences heard offline, quietly: they are read when the server is back.
private struct VoiceNotesRow: View {
    @Environment(AppModel.self) private var model
    let count: Int

    static let line: [Lang: String] = [
        .hi: "ऑनलाइन होते ही समझ लूँगा", .mr: "ऑनलाइन झाल्यावर समजेन", .en: "Will understand when online",
        .bn: "অনলাইন হলে বুঝে নেব", .te: "ఆన్‌లైన్ అయ్యాక అర్థం చేసుకుంటాను", .ta: "ஆன்லைன் ஆனதும் புரிந்துகொள்வேன்",
        .gu: "ઓનલાઇન થતાં સમજી લઈશ", .kn: "ಆನ್‌ಲೈನ್ ಆದಾಗ ಅರ್ಥ ಮಾಡಿಕೊಳ್ಳುತ್ತೇನೆ", .or: "ଅନଲାଇନ ହେଲେ ବୁଝିବି",
        .ml: "ഓൺലൈൻ ആകുമ്പോൾ മനസ്സിലാക്കാം", .pa: "ਆਨਲਾਈਨ ਹੋਣ 'ਤੇ ਸਮਝ ਲਵਾਂਗਾ",
    ]

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "waveform")
            Text(verbatim: "\(Self.line[model.lang] ?? Self.line[.en] ?? "") · \(count)").lineLimit(1)
            Spacer(minLength: 0)
        }
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Theme.inkSoft)
    }
}
