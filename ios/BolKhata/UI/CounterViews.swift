import SwiftData
import SwiftUI

/// Everything on top of everything: onboarding or the counter, then the live stage, the confirm halves,
/// the printed ticket and the reply in large type.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var model = model
        ZStack(alignment: .bottom) {
            if model.profile.onboarded {
                NavigationStack(path: $model.path) {
                    HomeView()
                        .navigationDestination(for: Route.self) { route in
                            switch route {
                            case .customers(let byDue): CustomersView(byDue: byDue)
                            case .customer(let id): CustomerView(customerId: id)
                            case .calendar: CalendarView()
                            case .settings: SettingsView()
                            case .dayEnd(let lang): DayEndView(lang: lang)
                            case .menu: MenuView()
                            case .order(let id): OrderView(orderId: id)
                            }
                        }
                }
                .tint(Theme.accent)
            } else {
                OnboardingView(start: model.onboardingStart ?? .lang)
            }
            overlays
        }
        .sheet(item: $model.reminder) { r in ReminderSheet(share: r) }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active && model.listening == .listening { Task { await model.cancelListening() } }
        }
        .fontDesign(.rounded)
        // Indian scripts reach above and below the Latin line; a little more leading everywhere keeps two lines of
        // Kannada or Malayalam from touching. Text that sets its own spacing keeps it.
        .lineSpacing(model.lang.extraLineSpacing)
        .environment(\.locale, model.lang.locale)
    }

    /// The layers over the page. Their comings and goings animate here and only here: an animation on the whole
    /// tree would also move the page underneath every time listening starts or a reply arrives.
    private var overlays: some View {
        ZStack(alignment: .bottom) {
            if model.confirmation == nil && model.listening != .idle && model.profile.onboarded {
                // In and out at once, with the punch: a cross-fade would show the counter's words through the
                // stage's for a moment.
                StageView()
                    .transition(.identity)
                    .zIndex(1)
            }
            if let c = model.confirmation {
                ConfirmView(confirmation: c)
                    .transition(.move(edge: .bottom))
                    .zIndex(2)
            }
            if let ticket = model.ticket {
                TicketView(ticket: ticket)
                    .transition(.opacity)
                    .zIndex(3)
            }
            // Never over the live stage, whose own words are at the bottom; on the counter it stands in the greeting's
            // place instead (HomeView), so it never covers "tap anywhere".
            if model.confirmation == nil && model.ticket == nil && model.listening == .idle && !(model.profile.onboarded && model.path.isEmpty) {
                ReplyBanner()
                    .padding(.bottom, 96)
                    .zIndex(4)
            }
        }
        .animation(.snappy(duration: 0.28), value: model.listening)
        .animation(.snappy(duration: 0.3), value: model.confirmation != nil)
        .animation(.snappy(duration: 0.3), value: model.ticket?.id)
        .animation(.snappy(duration: 0.25), value: model.reply?.id)
    }
}

// MARK: - Home: the whole screen is one button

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
            Button { model.punch() } label: {
                VStack(spacing: 0) {
                    VStack(spacing: 6) {
                        Text(verbatim: model.profile.shop.isEmpty ? "BolKhata" : model.profile.shop)
                            .font(.title2.weight(.bold))
                            .foregroundStyle(Theme.ink)
                        Text(verbatim: todayLine)
                            .font(.headline)
                            .foregroundStyle(Theme.inkSoft)
                            .multilineTextAlignment(.center)
                    }
                    .padding(.top, restaurant ? 18 : 28)
                    .padding(.horizontal, 20)
                    MorphGreeting(startLang: lang.rawValue, paused: covered)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .opacity(model.reply == nil ? 1 : 0)
                        // Gone at once when a reply arrives, back only after the reply has faded: the two never show
                        // one through the other.
                        .animation(model.reply == nil ? .easeIn(duration: 0.2).delay(0.3) : nil, value: model.reply == nil)
                    VStack(spacing: 12) {
                        Image(systemName: "waveform")
                            .font(.system(size: 44, weight: .bold))
                            .foregroundStyle(Theme.accent)
                        Text(verbatim: L10n.t(.tapToSpeak, lang))
                            .font(.title2.weight(.bold))
                            .foregroundStyle(Theme.accent)
                            .multilineTextAlignment(.center)
                    }
                    .padding(.bottom, restaurant ? 20 : 36)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.background)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(Text(verbatim: L10n.t(.tapToSpeak, lang)))
            .accessibilityHint(Text(verbatim: todayLine))
            // The last reply, where the greeting was; a tap on it plays it again, a tap anywhere else listens.
            .overlay {
                ZStack {
                    if model.listening == .idle && model.confirmation == nil && model.ticket == nil {
                        ReplyBanner(edge: nil)
                    }
                }
                .animation(.snappy(duration: 0.25), value: model.reply?.id)
            }

            // A restaurant sees today's orders under the button, and keeps its menu one tap away (a kirana its calendar).
            if restaurant {
                TodayOrders()
                    .containerRelativeFrame(.vertical) { h, _ in h * 0.42 }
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
        .toolbar(.hidden, for: .navigationBar)
    }

    /// "Today's orders 8 · Paid today ₹1,560".
    private func ordersLine(_ lang: Lang) -> String {
        let list = model.todaysOrders()
        let took = list.filter { $0.status == .paid }.reduce(0) { $0 + $1.total }
        return "\(L10n.t(.todayOrders, lang)) \(list.count) · \(L10n.t(.paidToday, lang)) \(Money.inr(took))"
    }

    /// Something is over the greeting: the live stage, the check card, a ticket, a reply or another page.
    private var covered: Bool {
        model.listening != .idle || model.confirmation != nil || model.ticket != nil || model.reply != nil || !model.path.isEmpty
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

// MARK: - The live stage while speaking

/// While the owner speaks: what kind of deal it is (and the language being confirmed), the suggestion rail, and the live
/// ticket, a picture of what was understood so far. The words themselves are never shown: only what they were read as,
/// and a calm waveform until there is something. Every region has its room from the start, so nothing jumps while the
/// sentence comes in. A chip pins a hint and listening goes on; the ticket takes what it shows now; anywhere else ends
/// the sentence.
struct StageView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// The amount on show: an amount heard has to stand for a moment before it appears, so a number that the next
    /// word turns into a quantity ("two" before "kilo") never flashes up.
    @State private var shownAmount: Double?

    var body: some View {
        let lang = model.lang
        let sense = model.sense
        let order = model.liveOrder
        let kind: DealKind? = order != nil ? .order : sense?.kind
        let thinking = model.listening == .thinking
        let heardAmount = order?.total ?? sense?.amount
        ZStack {
            // Anywhere that is not a chip or the ticket: the sentence is over.
            Button { model.punch() } label: {
                background(kind)
                    .ignoresSafeArea()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(verbatim: KindChip.word(kind, lang)))
            .accessibilityHint(Text(verbatim: model.t(.tapWhenDone)))

            VStack(spacing: 12) {
                HStack(spacing: 12) {
                    KindChip(kind: thinking && kind == nil ? nil : kind, firm: order != nil || (sense?.firm ?? false), lang: lang)
                        .fixedSize()
                    Spacer(minLength: 0)
                    LangNoteView(note: model.live.note)
                }
                .frame(height: 52)
                .padding(.horizontal, 16)
                .padding(.top, 10)
                .allowsHitTesting(false)

                SuggestionRail()

                Spacer(minLength: 0)
                    .allowsHitTesting(false)

                LiveTicket(sense: sense, order: order, amount: shownAmount, kind: kind, thinking: thinking, reduceMotion: reduceMotion)
                    .frame(height: 292)
                    .padding(.horizontal, 16)
                    .task(id: heardAmount) {
                        // The sentence is over, or an order's total (a sum of prices, never a misheard number): at once.
                        if thinking || order != nil { shownAmount = heardAmount; return }
                        try? await Task.sleep(for: .milliseconds(400))
                        if !Task.isCancelled { shownAmount = model.liveOrder?.total ?? model.sense?.amount }
                    }

                Spacer(minLength: 0)
                    .allowsHitTesting(false)

                HStack(spacing: 10) {
                    if thinking {
                        ProgressView()
                    } else {
                        Image(systemName: "waveform").symbolEffect(.variableColor.iterative, options: .repeating, isActive: !reduceMotion)
                    }
                    Text(verbatim: thinking ? model.t(.thinking) : model.t(.tapWhenDone))
                }
                .font(.headline)
                .foregroundStyle(Theme.accent)
                .multilineTextAlignment(.center)
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                .frame(height: 64)
                .padding(.horizontal, 20)
                .padding(.bottom, 20)
                .allowsHitTesting(false)
            }
        }
    }

    private func background(_ kind: DealKind?) -> Color {
        switch kind {
        case .credit: Theme.creditWash
        case .payment: Theme.paymentWash
        default: Theme.background
        }
    }
}

/// The language being confirmed, quietly, in its own name; with a tick once the app has switched to it.
struct LangNoteView: View {
    let note: LangNote?

    var body: some View {
        ZStack(alignment: .trailing) {
            if let note {
                HStack(spacing: 6) {
                    if note.confirmed { Image(systemName: "checkmark") }
                    Text(verbatim: note.confirmed ? note.lang.nativeName : note.lang.nativeName + "…")
                        .lineLimit(1)
                }
                .font(.headline)
                .foregroundStyle(note.confirmed ? Theme.accent : Theme.inkSoft)
                .transition(.opacity)
                .id(note)
            }
        }
        .animation(.easeOut(duration: 0.2), value: note)
        .accessibilityElement(children: .combine)
    }
}

/// The live ticket: the picture of the sentence so far (a deal between shop and customer, or the dishes of an order) and
/// the amount. A tap takes what it shows now, without waiting for the end of the sentence.
private struct LiveTicket: View {
    @Environment(AppModel.self) private var model
    let sense: Sense?
    let order: LiveOrder?
    let amount: Double?
    let kind: DealKind?
    let thinking: Bool
    let reduceMotion: Bool

    var body: some View {
        let lang = model.lang
        Button { Task { await model.acceptEarly() } } label: {
            VStack(spacing: 8) {
                Group {
                    if let order { dishes(order, lang: lang) }
                    else if understood { scene(lang: lang) }
                    else { calm }
                }
                .frame(height: 124)
                Dashes().padding(.horizontal, 4)
                money
                    .frame(height: 92, alignment: .top)
                    .clipped()
                Text(verbatim: model.t(.useNow))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.inkSoft)
                    .lineLimit(1)
                    .frame(height: 18)
                    .opacity(kind == nil || thinking ? 0 : 1)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(TicketShape().fill(Theme.paper).shadow(color: .black.opacity(0.14), radius: 8, y: 3))
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .disabled(thinking)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityLabel(Text(verbatim: [KindChip.word(kind, lang), amount.map(Money.inr)].compactMap { $0 }.joined(separator: ", ")))
        .accessibilityHint(Text(verbatim: model.t(.useNow)))
    }

    /// Something was understood: a kind, a customer or a name, or an amount.
    private var understood: Bool {
        sense?.kind != nil || sense?.customer != nil || !(sense?.guessName ?? "").isEmpty || (amount ?? 0) > 0
    }

    /// Nothing understood yet: a quiet waveform, never half-heard words.
    private var calm: some View {
        Image(systemName: "waveform")
            .font(.system(size: 64, weight: .semibold))
            .foregroundStyle(Theme.accent.opacity(0.75))
            .symbolEffect(.variableColor.iterative, options: .repeating, isActive: !reduceMotion && !thinking)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityHidden(true)
    }

    /// The amount in large digits and as notes and coins; empty room until one is heard.
    @ViewBuilder
    private var money: some View {
        if let amount, amount > 0 {
            VStack(spacing: 6) {
                Text(verbatim: Money.inr(amount))
                    .font(.system(size: 48, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(kind == .payment ? Theme.payment : kind == .order ? Theme.ink : Theme.credit)
                    .contentTransition(.numericText())
                    .lineLimit(1)
                CashView(split: model.engine.split(amount), scale: 0.62)
            }
            .frame(maxWidth: .infinity)
        } else {
            Color.clear
        }
    }

    @ViewBuilder
    private func scene(lang: Lang) -> some View {
        let kind = sense?.kind
        HStack(spacing: 0) {
            node { Image(systemName: "storefront.fill").font(.system(size: 44)).foregroundStyle(Theme.ink) }
            if kind == .credit || kind == .payment {
                Track(kind: kind == .credit ? .credit : .payment, firm: sense?.firm ?? false, items: sense?.items ?? [], engine: model.engine, reduceMotion: reduceMotion)
            } else {
                Image(systemName: Symbols.kind(kind))
                    .font(.system(size: 50, weight: .bold))
                    .foregroundStyle(Theme.inkSoft)
                    .frame(maxWidth: .infinity)
            }
            node { who(lang: lang) }
        }
    }

    private func node<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        content().frame(width: 96, height: 96)
    }

    @ViewBuilder
    private func who(lang: Lang) -> some View {
        if let id = sense?.customer?.id, let c = model.ledger.customer(id: id) {
            FaceView(customer: c, lang: lang, size: 88)
        } else if let name = sense?.guessName, !name.isEmpty {
            FaceView(name: name, no: model.ledger.nextNumber(), size: 88, ghost: true)
        } else {
            FaceView(name: "?", no: nil, size: 88, ghost: true)
        }
    }

    /// The order taking shape: up to three dishes with their counts, then how many more.
    private func dishes(_ order: LiveOrder, lang: Lang) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(order.lines.prefix(3).enumerated()), id: \.offset) { _, line in
                HStack(spacing: 10) {
                    VegMark(veg: model.menuItem(line.itemId)?.isVeg ?? true)
                    Text(verbatim: Money.plain(line.qty)).font(.title3.weight(.heavy)).monospacedDigit()
                    Text(verbatim: model.dishName(line.itemId)).font(.title3.weight(.semibold)).lineLimit(1)
                    Spacer(minLength: 0)
                }
            }
            if order.lines.count > 3 {
                Text(verbatim: "+\(order.lines.count - 3)").font(.headline).foregroundStyle(Theme.inkSoft)
            }
        }
        .foregroundStyle(Theme.ink)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(.horizontal, 6)
    }
}

/// The path between shop and customer, with goods (credit) or a note (payment) travelling along it.
private struct Track: View {
    let kind: EntryKind
    let firm: Bool
    let items: [Item]
    let engine: Engine
    let reduceMotion: Bool

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width, mid = geo.size.height / 2
            ZStack {
                Path { p in p.move(to: CGPoint(x: 8, y: mid)); p.addLine(to: CGPoint(x: w - 8, y: mid)) }
                    .stroke(Theme.color(for: kind), style: StrokeStyle(lineWidth: 4, lineCap: .round, dash: firm ? [] : [10, 8]))
                Image(systemName: kind == .credit ? "chevron.right" : "chevron.left")
                    .font(.title.weight(.heavy))
                    .foregroundStyle(Theme.color(for: kind))
                    .position(x: kind == .credit ? w - 14 : 14, y: mid)
                TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { tl in
                    let t = tl.date.timeIntervalSinceReferenceDate
                    let p = reduceMotion ? 0.5 : (t.truncatingRemainder(dividingBy: 1.6)) / 1.6
                    let x = kind == .credit ? 20 + (w - 40) * p : (w - 20) - (w - 40) * p
                    goods
                        .position(x: x, y: mid - 30)
                }
            }
        }
    }

    @ViewBuilder
    private var goods: some View {
        if kind == .payment {
            Image(systemName: "banknote.fill").font(.system(size: 34)).foregroundStyle(Theme.payment)
        } else if items.isEmpty {
            Image(systemName: "basket.fill").font(.system(size: 30)).foregroundStyle(Theme.credit)
        } else {
            HStack(spacing: -8) {
                ForEach(Array(items.prefix(3).enumerated()), id: \.offset) { _, item in
                    CategoryBadge(category: engine.category(engine.categorize(type: .credit, items: [item], note: "", raw: "")), size: 34)
                }
            }
        }
    }
}

// MARK: - The printed ticket

/// A saved entry, printed: shop, time, who, which way, what, how much (also as notes), and the new balance.
struct TicketView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let ticket: Ticket
    @State private var printed = false

    var body: some View {
        let lang = model.lang
        let c = model.ledger.customer(id: ticket.customerId)
        ZStack(alignment: .top) {
            // Frosted rather than dimmed, so nothing of the page shows through the ticket's notches or above it.
            Rectangle().fill(.ultraThinMaterial).overlay(Color.black.opacity(0.28)).ignoresSafeArea()
            Rectangle().fill(Theme.brown).frame(height: 14).frame(maxWidth: 340).clipShape(Capsule()).padding(.top, 54)
            VStack(spacing: 14) {
                Text(verbatim: ticket.shop.isEmpty ? "BolKhata" : ticket.shop).font(.title3.weight(.bold))
                Text(verbatim: ticket.at.formatted(.dateTime.day().month(.abbreviated).hour().minute().locale(lang.locale)))
                    .font(.subheadline).foregroundStyle(Theme.inkSoft)
                Dashes()
                if let c {
                    HStack(spacing: 14) {
                        FaceView(customer: c, lang: lang, size: 64)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: c.displayName(lang)).font(.title3.weight(.bold))
                            Text(verbatim: "\(L10n.t(.number, lang)) \(c.no)" + (ticket.isNewCustomer ? " · " + L10n.t(.newCustomer, lang) : ""))
                                .font(.subheadline).foregroundStyle(Theme.inkSoft)
                        }
                        Spacer(minLength: 0)
                    }
                }
                HStack(spacing: 10) {
                    Image(systemName: ticket.kind == .credit ? "arrow.right" : "arrow.left")
                    Text(verbatim: L10n.t(ticket.kind == .credit ? .creditLong : .paymentLong, lang))
                    Spacer(minLength: 0)
                    if !ticket.note.isEmpty { CategoryBadge(category: model.engine.category(ticket.cat), size: 30) }
                }
                .font(.headline)
                .foregroundStyle(Theme.color(for: ticket.kind))
                if !ticket.note.isEmpty {
                    Text(verbatim: ticket.note).font(.body.weight(.medium)).frame(maxWidth: .infinity, alignment: .leading)
                }
                Text(verbatim: Money.inr(ticket.amount))
                    .font(.system(size: 54, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(Theme.color(for: ticket.kind))
                CashView(split: model.engine.split(ticket.amount), scale: 0.9)
                Dashes()
                HStack {
                    Text(verbatim: L10n.t(.nowDue, lang))
                    Spacer()
                    Text(verbatim: Money.inr(ticket.dueAfter)).monospacedDigit()
                }
                .font(.title3.weight(.bold))
                Text(verbatim: "\(L10n.t(.number, lang)) \(String(format: "%05d", ticket.serial))")
                    .font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(Theme.inkSoft)
            }
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 22)
            .padding(.vertical, 26)
            .background(TicketShape().fill(Theme.paper).shadow(color: .black.opacity(0.25), radius: 14, y: 6))
            .frame(maxWidth: 330)
            .padding(.top, 60)
            .offset(y: printed || reduceMotion ? 0 : -720)
            .accessibilityElement(children: .combine)
        }
        .contentShape(Rectangle())
        .onTapGesture { model.ticket = nil }
        .accessibilityAddTraits(.isButton)
        .accessibilityHint(Text(verbatim: L10n.t(.ticketTapToClose, lang)))
        .task(id: ticket.id) {
            printed = false
            withAnimation(reduceMotion ? nil : .timingCurve(0.2, 0.9, 0.3, 1, duration: 0.7)) { printed = true }
            try? await Task.sleep(for: .seconds(6))
            if model.ticket?.id == ticket.id { model.ticket = nil }
        }
    }
}

/// A paper ticket: serrated top and bottom edges, punched notches on the sides.
struct TicketShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        let tooth: CGFloat = 10, notch: CGFloat = 12
        let teeth = max(1, Int(r.width / tooth))
        let step = r.width / CGFloat(teeth)
        p.move(to: CGPoint(x: r.minX, y: r.minY + tooth / 2))
        for i in 0..<teeth {
            let x = r.minX + CGFloat(i) * step
            p.addLine(to: CGPoint(x: x + step / 2, y: r.minY))
            p.addLine(to: CGPoint(x: x + step, y: r.minY + tooth / 2))
        }
        p.addLine(to: CGPoint(x: r.maxX, y: r.midY - notch))
        p.addArc(center: CGPoint(x: r.maxX, y: r.midY), radius: notch, startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: true)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - tooth / 2))
        for i in 0..<teeth {
            let x = r.maxX - CGFloat(i) * step
            p.addLine(to: CGPoint(x: x - step / 2, y: r.maxY))
            p.addLine(to: CGPoint(x: x - step, y: r.maxY - tooth / 2))
        }
        p.addLine(to: CGPoint(x: r.minX, y: r.midY + notch))
        p.addArc(center: CGPoint(x: r.minX, y: r.midY), radius: notch, startAngle: .degrees(90), endAngle: .degrees(-90), clockwise: true)
        p.closeSubpath()
        return p
    }
}

/// The torn-paper dashed line on a ticket.
struct Dashes: View {
    var body: some View {
        Line()
            .stroke(Theme.line, style: StrokeStyle(lineWidth: 2, dash: [6, 5]))
            .frame(height: 2)
            .accessibilityHidden(true)
    }

    private struct Line: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: r.minX, y: r.midY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.midY))
            return p
        }
    }
}
