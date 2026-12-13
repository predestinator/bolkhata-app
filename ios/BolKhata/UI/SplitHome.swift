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
    /// The deal ticket travels from the top half to the bottom one inside this space.
    @Namespace private var ticketSpace

    var body: some View {
        let lang = model.lang
        let start = Calendar.current.startOfDay(for: .now)
        let today = entries.filter { $0.at >= start }
        let credit = today.filter { $0.entryKind == .credit }.reduce(0) { $0 + $1.amount }
        let paid = today.filter { $0.entryKind == .payment }.reduce(0) { $0 + $1.amount }
        let restaurant = model.isRestaurant
        let todayLine = restaurant ? ordersLine(lang) : String(format: L10n.t(.todayLine, lang), Money.inr(credit), Money.inr(paid))
        // v9t: the split follows what each half holds. While a ticket is being built (or an answer shows) the top half
        // takes most of the room, so the ticket, its question and the faces all fit; once the card is down it gets the
        // room, and a printed card with its receipt offer gets more. A restaurant keeps its old split.
        let fraction: CGFloat = restaurant ? 0.55 : HomeView.split(face: model.homeTopFace, building: model.deal?.isReady != true,
                                                                    printed: printedDown, cardDown: cardDown)
        VStack(spacing: 0) {
            GeometryReader { geo in
                let top = (geo.size.height * fraction).rounded()
                VStack(spacing: 0) {
                    UnderstandingHalf(todayLine: todayLine, todayCount: today.count, space: ticketSpace)
                        .frame(height: top)
                    ActionHalf(space: ticketSpace)
                        .frame(height: max(0, geo.size.height - top))
                        .clipped()
                }
            }
            .animation(.snappy(duration: 0.3), value: fraction)

            // Its own row, reserved at its full held size, above the tab bar: the bottom card never reaches under it.
            TalkButton()
                .frame(height: TalkButton.rowHeight)
        }
        .background(Theme.background)
        .toolbar(.hidden, for: .navigationBar)
    }

    /// A card is down in the bottom half (the same cases ActionHalf draws a card for).
    private var cardDown: Bool {
        model.pendingOrder != nil || model.confirmation != nil || model.deal?.isReady == true || printedDown
    }

    /// A saved deal or order is printed in the bottom half.
    private var printedDown: Bool {
        model.ticket != nil || model.printedOrderId.flatMap { model.order($0) } != nil
    }

    /// The top half's share of the room above the talk button.
    static func split(face: TopFace, building: Bool, printed: Bool, cardDown: Bool) -> CGFloat {
        if face == .ticket && building { return 0.72 }
        if printed && face == .saved { return 0.30 }
        if cardDown { return 0.46 }
        return 0.72
    }

    /// "Today's orders 8 · Paid today ₹1,560".
    private func ordersLine(_ lang: Lang) -> String {
        let list = model.todaysOrders()
        let took = list.filter { $0.status == .paid }.reduce(0) { $0 + $1.total }
        return "\(L10n.t(.todayOrders, lang)) \(list.count) · \(L10n.t(.paidToday, lang)) \(Money.inr(took))"
    }
}

// MARK: - The top half

extension AppModel {
    /// The top half's one face (TopFace.choose), read off the model and the snapshot; the split reads it too.
    var homeTopFace: TopFace {
        TopFace.choose(TopFace.Inputs(
            askAgain: askAgain?.id,
            asking: asking,
            reply: reply?.id,
            dealState: deal?.state,
            ready: deal?.isReady == true,
            hasDeal: deal?.hasDeal == true,
            busy: capturing || working,
            restaurant: isRestaurant,
            savedJustNow: ticket != nil || printedOrderId != nil,
            hasOptions: deal?.board != nil))
    }
}

private struct UnderstandingHalf: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let todayLine: String
    let todayCount: Int
    let space: Namespace.ID

    /// v9i: one face at a time, chosen from the model and the snapshot only (TopFace.choose).
    private var face: TopFace { model.homeTopFace }

    /// The old face fades out first and the new one fades in after it, so two faces never draw at the same time.
    private var faceSwap: AnyTransition {
        .asymmetric(insertion: .opacity.animation(.easeOut(duration: reduceMotion ? 0.1 : 0.16).delay(reduceMotion ? 0.06 : 0.12)),
                    removal: .opacity.animation(.easeIn(duration: reduceMotion ? 0.06 : 0.12)))
    }

    var body: some View {
        let face = self.face
        let hapticsOn = model.profile.haptics
        VStack(spacing: 0) {
            HomeTopBar { VoiceLine(todayCount: todayCount) }
            // A single child, keyed by the face: the container only holds the outgoing one while it fades out.
            ZStack {
                faceView(face)
                    .id(face)
                    .transition(faceSwap)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()
        }
        .background {
            // A tap anywhere that is not a chip or a button pauses or resumes listening.
            Color.clear
                .contentShape(Rectangle())
                .onTapGesture { model.toggleHandsFree() }
                .accessibilityElement()
                .accessibilityLabel(Text(verbatim: VoiceState.spoken(model)))
                .accessibilityHint(Text(verbatim: model.t(.hfToggleHint)))
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default) { model.toggleHandsFree() }
        }
        .background(Theme.background)
        .animation(.snappy(duration: reduceMotion ? 0.12 : 0.28), value: face)
        .sensoryFeedback(.impact(flexibility: .soft, intensity: 0.7), trigger: model.askAgain?.id) { _, new in new != nil && hapticsOn }
    }

    @ViewBuilder
    private func faceView(_ face: TopFace) -> some View {
        switch face {
        case .idle:
            IdleTop(todayLine: todayLine)
        case .hearing:
            HearingTop()
        case .asking:
            AskingTop()
        case .answer:
            if model.answerBoard != nil {
                AnswerBoard() // v9l: dues, one customer, period totals as pictures, with Remind / Receipt
            } else if let reply = model.reply {
                AnswerTop(reply: reply)
            } else {
                IdleTop(todayLine: todayLine)
            }
        case .askAgain:
            AskAgainTop(text: model.askAgain?.text ?? model.t(.heardNothing))
        case .ticket:
            DealTop(snap: model.deal?.hasDeal == true || model.deal?.board != nil ? model.deal : nil, space: space)
        case .saved:
            SavedTop() // v9t: the receipt offer sits under the printed card in the bottom half
        }
    }
}

/// v9i: the words were not clear. A big ear and the short line ("Say that again?"); it replaces the whole face.
private struct AskAgainTop: View {
    let text: String

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "ear.trianglebadge.exclamationmark")
                .font(.system(size: 84, weight: .semibold))
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(Theme.accent)
                .frame(height: 100)
            Text(verbatim: text)
                .font(.system(size: 32, weight: .bold))
                .foregroundStyle(Theme.ink)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.6)
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: text))
    }
}

/// v9i: just saved (the printed card waits below with its undo): a big tick and one word.
private struct SavedTop: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        // v9t: one row, so the printed card and its receipt offer below get the room.
        HStack(spacing: 16) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 56, weight: .semibold))
                .foregroundStyle(Theme.payment)
                .frame(height: 64)
            Text(verbatim: model.t(.saved))
                .font(.system(size: 32, weight: .bold))
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: model.t(.saved)))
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
        let who = model.deal?.answer?.whoId.flatMap { model.ledger.customer(id: $0) }
        VStack(alignment: .leading, spacing: 8) {
            if let who {
                HStack(spacing: 12) {
                    FaceView(customer: who, lang: reply.lang, size: 52)
                    if who.balance > 0 { NotesRow(amount: who.balance, scale: 0.55) }
                    Spacer(minLength: 0)
                }
                .transition(.scale(scale: 0.6).combined(with: .opacity))
            }
            if let icon = reply.icon {
                Image(systemName: icon)
                    .font(.system(size: 56, weight: .semibold))
                    .foregroundStyle(Theme.inkSoft)
                    .frame(height: 64)
                    .accessibilityHidden(true)
            }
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
        // The question is with the server: the answer's lines shimmer in place, no spinner and no words.
        VStack(alignment: .leading, spacing: 14) {
            ForEach([0.0, 70.0, 150.0], id: \.self) { short in
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Theme.line)
                    .frame(height: 26)
                    .padding(.trailing, short)
                    .modifier(Shimmer(active: true))
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 22)
        .padding(.top, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: model.t(.thinking)))
    }
}

// MARK: - The bottom half

private struct ActionHalf: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let space: Namespace.ID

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
                VoiceNotesRow(count: model.voiceNotes.count).padding(.horizontal, 16).padding(.top, 8)
            }
            if let snap = model.deal, !snap.waitingDeals.isEmpty {
                DealWaitingRows(deals: snap.waitingDeals).padding(.horizontal, 16).padding(.top, 8)
            }
            if card != .idle, let slot = model.waiting.latest {
                WaitingStrip(slot: slot, more: model.waiting.count - 1)
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
                    .transition(.opacity)
            }
            if card == .idle {
                IdleBottom()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .transition(.opacity)
            } else {
                // v9t: the card, full width inside 16 pt margins, and under a printed card the receipt offer. It
                // scrolls when it is taller than the half, so nothing is cut and nothing overlaps.
                ScrollView(.vertical) {
                    VStack(spacing: 16) {
                        switch card {
                        case .idle:
                            EmptyView()
                        case .entry:
                            if case .entry(let d) = model.confirmation { EntryCard(draft: d).transition(.opacity) }
                        case .register:
                            if case .register(let d) = model.confirmation { RegisterActionCard(draft: d).transition(.opacity) }
                        case .order:
                            if let p = model.pendingOrder { OrderCard(order: p).transition(.opacity) }
                        case .deal:
                            if let snap = model.deal {
                                DealCard(snap: snap).modifier(TicketTravel(space: space)).transition(.opacity)
                            }
                        case .printed:
                            if let t = model.ticket { PrintedCard(ticket: t).transition(printing) }
                            ReceiptOfferButton() // v9l: draws nothing when no receipt is on offer
                        case .printedOrder(let id):
                            if let o = model.order(id) { PrintedOrderCard(order: o).transition(printing) }
                            ReceiptOfferButton()
                        }
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .top)
                }
                .scrollBounceBehavior(.basedOnSize)
                .scrollIndicators(.hidden)
                .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Theme.surface)
        .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: card)
        .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: model.waiting.latest?.id)
    }

    /// The saved card lands like a stamp, and when its undo time is over it slides up into today's count in the
    /// corner; with Reduce Motion it only fades.
    private var printing: AnyTransition {
        reduceMotion ? .opacity : .asymmetric(
            insertion: .scale(scale: 1.06).combined(with: .opacity),
            removal: .scale(scale: 0.1, anchor: .topTrailing).combined(with: .offset(y: -160)).combined(with: .opacity))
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
            // The voice line at the top is the only status; this half only suggests what to say, and only when quiet.
            let quietNow = VoiceState.listening(model) && !(model.capturing || model.working)
            VStack(spacing: 14) {
                if quietNow {
                    Text(verbatim: model.t(.hfSpeakCue))
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Theme.inkSoft)
                        .multilineTextAlignment(.center)
                        .lineSpacing(model.lang.extraLineSpacing)
                        .fixedSize(horizontal: false, vertical: true)
                        .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: reduceMotion ? 0.12 : 0.25), value: quietNow)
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
                    Text(verbatim: c.displayName(lang)).font(.system(size: 28, weight: .bold)).foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
                    Text(verbatim: subline ?? "\(L10n.t(.number, lang)) \(c.no) · \(L10n.t(.balance, lang)) \(Money.inr(c.balance))")
                        .font(.subheadline).foregroundStyle(Theme.inkSoft).lineLimit(1)
                } else if let newName, !newName.isEmpty {
                    Text(verbatim: newName).font(.system(size: 28, weight: .bold)).foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
                    Text(verbatim: subline ?? L10n.t(.newCustomer, lang)).font(.subheadline).foregroundStyle(Theme.accent).lineLimit(1)
                } else {
                    Text(verbatim: L10n.t(.cardWho, lang)).font(.system(size: 28, weight: .bold)).foregroundStyle(Theme.accent).lineLimit(1).minimumScaleFactor(0.7)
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
                // v9e, big and proper: the amount is the card (64 pt; it shrinks only to fit the width).
                Text(verbatim: Money.inr(amount))
                    .font(.system(size: 64, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(tint)
                    .contentTransition(.numericText())
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                NotesRow(amount: amount)
            } else {
                Text(verbatim: "₹ ?")
                    .font(.system(size: 64, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.accent)
                    .lineLimit(1)
                Text(verbatim: model.t(.cardHowMuch))
                    .font(.system(size: 24, weight: .semibold))
                    .minimumScaleFactor(0.7)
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
    /// Flips once on appear, so the seal presses in like a stamp.
    @State private var stamped = false

    var body: some View {
        let lang = model.lang
        let tint = Theme.color(for: ticket.kind)
        CardFrame(tint: tint) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.seal.fill")
                        .modifier(PulseOnce(trigger: stamped, to: 1.6))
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
        .onAppear { stamped = true }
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

/// The top half while a deal is being spoken, a rough board: the ticket building from the voice (the thinking), the
/// question the app asks for the missing slot, and under them the choices to tap (DealChoices). Once the ticket is
/// ready it has moved to the bottom half and only the choices stay, so a wrong value can still be changed. Before the
/// first reading (snap nil) every slot shimmers in place.
private struct DealTop: View {
    @Environment(AppModel.self) private var model
    let snap: DealSnapshot?
    let space: Namespace.ID

    /// The ticket's room: the face row and the amount row (72 each) with the ticket's padding, and a line of items.
    static let ticketHeight: CGFloat = 200

    var body: some View {
        let lang = model.lang
        let ready = snap?.isReady == true
        VStack(alignment: .leading, spacing: 8) {
            if !ready {
                // v9t: a fixed, generous room for the ticket, so the question and the faces under it never move.
                TicketBuild(snap: snap)
                    .modifier(TicketTravel(space: space))
                    .frame(height: DealTop.ticketHeight, alignment: .top)
                    .allowsHitTesting(false)
            }
            if let snap, !ready, let p = snap.prompt, let line = snap.say(lang.rawValue) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: DealIcons.prompt(p.slot))
                    Text(verbatim: line)
                        .lineSpacing(lang.extraLineSpacing)
                        .lineLimit(2)
                        .minimumScaleFactor(0.7)
                }
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(snap.guarded ? Theme.credit : Theme.ink)
                .padding(.horizontal, 8)
                .accessibilityElement(children: .combine)
                .allowsHitTesting(false)
                .transition(.opacity)
            }
            if let snap, let board = snap.board {
                DealChoices(snap: snap, options: board)
                    .frame(maxHeight: .infinity, alignment: .top)
                    .transition(.opacity)
            } else {
                if snap == nil { SuggestionRail() }
                Spacer(minLength: 0)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 8)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .animation(.easeInOut(duration: 0.2), value: snap?.prompt)
        .animation(.snappy(duration: 0.22), value: snap?.options)
    }
}

/// The final card (snapshot.ready), the built ticket come down from the top half: the amount big, the face with the name
/// small, the kind's colour and arrow; "haan" or a tap saves, the small x clears. A guard (large, double, phone) is said
/// plainly on it and the edge is dashed.
private struct DealCard: View {
    @Environment(AppModel.self) private var model
    let snap: DealSnapshot

    var body: some View {
        let lang = model.lang
        let e = snap.entry
        let kind = e.flatMap { EntryKind(rawValue: $0.type) }
        let tint = kind.map { Theme.color(for: $0) } ?? Theme.ink
        let word = kind.map { L10n.t($0 == .credit ? .creditLong : .paymentLong, lang) } ?? L10n.t(.kOrder, lang)
        let amount = e?.amount ?? e?.total ?? 0
        let c = e?.customerId.flatMap { model.ledger.customer(id: $0) }
        let name = c?.displayName(lang) ?? e?.newCustomer?.name
        let guardLine = snap.guarded ? snap.say(lang.rawValue) : nil
        Button { Task { await model.dealConfirm() } } label: {
            CardFrame(tint: tint, dashed: snap.guarded) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .center, spacing: 12) {
                        if let c {
                            FaceView(customer: c, lang: lang, size: 60)
                        } else {
                            FaceView(name: name ?? "?", no: model.ledger.nextNumber(), size: 60, ghost: true)
                        }
                        if let name, !name.isEmpty {
                            Text(verbatim: name)
                                .font(.system(size: 28, weight: .bold))
                                .foregroundStyle(Theme.ink)
                                .lineLimit(1)
                                .minimumScaleFactor(0.6)
                                .layoutPriority(1)
                        }
                        Spacer(minLength: 4)
                        Image(systemName: KindArrow.symbol(kind))
                            .font(.system(size: 40, weight: .bold))
                            .foregroundStyle(tint)
                    }
                    .padding(.trailing, 40)
                    Text(verbatim: amount > 0 ? Money.inr(amount) : "₹ ?")
                        .font(.system(size: 64, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(amount > 0 ? tint : Theme.accent)
                        .contentTransition(.numericText(value: amount))
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    if amount > 0 { NotesRow(amount: amount, scale: 0.6) }
                    if let guardLine {
                        Label { Text(verbatim: guardLine).fixedSize(horizontal: false, vertical: true) } icon: {
                            Image(systemName: "exclamationmark.triangle.fill")
                        }
                        .font(.headline.weight(.bold))
                        .foregroundStyle(Theme.credit)
                    } else if let lines = e?.lines, !lines.isEmpty {
                        DishLines(lines: lines.map { OrderLine(itemId: $0.itemId, qty: $0.qty, price: $0.price ?? 0) })
                    }
                    Spacer(minLength: 0)
                    HStack(spacing: 8) {
                        Image(systemName: "mic.fill")
                        Text(verbatim: model.t(.hfSayOrTap)).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.inkSoft)
                }
            }
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(verbatim: [word, name, amount > 0 ? Money.inr(amount) : model.t(.cardHowMuch), guardLine]
            .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")))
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
