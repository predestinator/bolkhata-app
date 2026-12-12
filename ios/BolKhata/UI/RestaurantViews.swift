import SwiftUI

// Restaurant mode (src/views.js viewHomeRestaurant, viewMenu, viewOrder): today's orders as printed tickets, an order
// ticket that fills from what was said, cards for a vague ask, and the menu card.

extension S {
    /// The heading of a course on the menu.
    static func courseTitle(_ c: String) -> S {
        switch c {
        case "starter": .cStarter
        case "snack": .cSnack
        case "bread": .cBread
        case "rice": .cRice
        case "dessert": .cDessert
        case "drink": .cDrink
        default: .cMain
        }
    }
}

extension AppModel {
    /// "Got paid · UPI", "On khata · Arjun", "Not paid yet".
    func orderStatus(_ o: Order) -> String {
        switch o.status {
        case .paid: return "\(t(.paymentLong)) · \(o.paidBy == "upi" ? t(.payUpi) : t(.payCash))"
        case .khata:
            let who = o.customerId.flatMap { ledger.customer(id: $0) }.map { " · \($0.displayName(lang))" } ?? ""
            return t(.onKhata) + who
        case .open: return t(.notPaid)
        }
    }

    /// "2 Masala Dosa, 1 Filter Coffee" in the app's language.
    func orderSummary(_ o: Order) -> String { OrderBook.summary(o) { dishName($0) } }
}

private extension Order {
    /// Paid is money in (green), khata is credit (red), open is still on the table (ink).
    var color: Color {
        switch status {
        case .paid: Theme.payment
        case .khata: Theme.credit
        case .open: Theme.ink
        }
    }
}

// MARK: - Home: today's orders

/// Today's orders under the counter's button, open ones first, each a small printed ticket.
struct TodayOrders: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let list = OrderBook.homeOrder(model.todaysOrders())
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: model.t(.todayOrders))
                .font(.headline)
                .foregroundStyle(Theme.ink)
                .padding(.horizontal, 18)
                .padding(.top, 12)
                .padding(.bottom, 8)
            if list.isEmpty {
                Text(verbatim: model.t(.noOrders))
                    .font(.body)
                    .foregroundStyle(Theme.inkSoft)
                    .padding(.horizontal, 18)
                Spacer(minLength: 0)
            } else {
                ScrollView {
                    LazyVStack(spacing: 10) {
                        ForEach(list) { OrderRow(order: $0) }
                    }
                    .padding(.horizontal, 14)
                    .padding(.bottom, 12)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Theme.surface)
        .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
    }
}

/// One order as a printed ticket: its number of the day and the time on the stub, the table, the dishes and how it was
/// settled, and the total in its state's colour.
struct OrderRow: View {
    @Environment(AppModel.self) private var model
    let order: Order

    var body: some View {
        let lang = model.lang
        let summary = model.orderSummary(order)
        Button {
            model.play(.tick)
            model.path.append(.order(order.id))
        } label: {
            HStack(spacing: 12) {
                VStack(spacing: 2) {
                    Text(verbatim: "\(model.orderNumber(order))")
                        .font(.title3.weight(.heavy))
                        .monospacedDigit()
                    Text(verbatim: order.at.formatted(.dateTime.hour().minute().locale(lang.locale)))
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Theme.inkSoft)
                        .lineLimit(1)
                }
                .frame(width: 58)
                DashedRule(axis: .vertical)
                    .frame(width: 2)
                    .padding(.vertical, 2)
                tableMark
                    .frame(width: 40)
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: summary.isEmpty ? model.t(.kOrder) : summary)
                        .font(.body.weight(.semibold))
                        .lineLimit(2)
                    Text(verbatim: model.orderStatus(order))
                        .font(.footnote)
                        .foregroundStyle(Theme.inkSoft)
                        .lineLimit(1)
                }
                Spacer(minLength: 4)
                Text(verbatim: Money.inr(order.total))
                    .font(.headline.weight(.bold))
                    .monospacedDigit()
                    .foregroundStyle(order.color)
                    .lineLimit(1)
                    .fixedSize()
            }
            .foregroundStyle(Theme.ink)
            .padding(.vertical, 10)
            .padding(.horizontal, 12)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Theme.paper))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.line))
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: [summary, model.orderStatus(order), "\(model.t(.total)) \(Money.inr(order.total))"].joined(separator: ". ")))
    }

    @ViewBuilder
    private var tableMark: some View {
        if let table = order.table {
            HStack(spacing: 1) {
                Image(systemName: "number").font(.caption.weight(.bold))
                Text(verbatim: "\(table)").font(.headline.weight(.heavy)).monospacedDigit()
            }
            .foregroundStyle(Theme.accent)
            .accessibilityLabel(Text(verbatim: "\(model.t(.table)) \(table)"))
        } else {
            Image(systemName: "fork.knife").font(.headline).foregroundStyle(Theme.inkSoft)
        }
    }
}

/// A dashed rule, the perforation of a ticket.
struct DashedRule: View {
    var axis: Axis = .horizontal

    var body: some View {
        Line(axis: axis)
            .stroke(Theme.line, style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
            .accessibilityHidden(true)
    }

    private struct Line: Shape {
        let axis: Axis
        func path(in r: CGRect) -> Path {
            var p = Path()
            if axis == .vertical {
                p.move(to: CGPoint(x: r.midX, y: r.minY))
                p.addLine(to: CGPoint(x: r.midX, y: r.maxY))
            } else {
                p.move(to: CGPoint(x: r.minX, y: r.midY))
                p.addLine(to: CGPoint(x: r.maxX, y: r.midY))
            }
            return p
        }
    }
}

// MARK: - One order

/// The order ticket: dishes with − and + to change how many, the total, and cards for what a vague ask could mean. How it
/// is settled (cash, UPI, on a customer's khata, or held for a table) stays in view at the foot, above the mic, so more
/// can be said at any time.
struct OrderView: View {
    @Environment(AppModel.self) private var model
    let orderId: String
    @State private var sheet: Sheet?
    @State private var confirmDrop = false

    enum Sheet: String, Identifiable {
        case khata, table, dishes
        var id: String { rawValue }
    }

    var body: some View {
        let lang = model.lang
        VStack(spacing: 0) {
            if let o = model.order(orderId) {
                ScrollView {
                    VStack(spacing: 16) {
                        OrderTicket(order: o)
                        if o.status == .open {
                            if model.vagueOrderId == o.id {
                                ForEach(model.vague) { VagueCard(ask: $0, orderId: o.id) }
                            }
                            HStack(spacing: 12) {
                                quietButton(L10n.t(.addItem, lang), symbol: "plus") { sheet = .dishes }
                                quietButton(L10n.t(.cancelOrder, lang), symbol: "xmark", danger: true) { confirmDrop = true }
                            }
                        }
                    }
                    .padding(16)
                }
                .scrollBounceBehavior(.basedOnSize)
                VStack(spacing: 0) {
                    if o.status == .open { settleBar(o, lang: lang) }
                    MicButton().padding(.vertical, 10)
                }
                .frame(maxWidth: .infinity)
                .background(Theme.background.ignoresSafeArea(edges: .bottom))
                .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
            } else {
                ContentUnavailableView(L10n.t(.kOrder, lang), systemImage: "fork.knife")
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: model.order(orderId).map { "\(L10n.t(.kOrder, lang)) \(model.orderNumber($0))" } ?? L10n.t(.kOrder, lang)))
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $sheet) { s in
            switch s {
            case .khata:
                CustomerPicker { c in
                    sheet = nil
                    Task { await model.putOnKhata(orderId: orderId, customerId: c.id) }
                }
                .presentationDetents([.medium, .large])
            case .table:
                TableSheet(current: model.order(orderId)?.table) { n in
                    model.setTable(orderId: orderId, n)
                    sheet = nil
                }
                .presentationDetents([.medium, .large])
            case .dishes:
                MenuPicker { id in
                    model.addDish(orderId: orderId, itemId: id)
                    sheet = nil
                }
                .presentationDetents([.large])
            }
        }
        .alert(Text(verbatim: L10n.t(.cancelOrder, lang)), isPresented: $confirmDrop) {
            Button(L10n.t(.cancelOrder, lang), role: .destructive) { model.dropOrder(orderId) }
            Button(L10n.t(.cancel, lang), role: .cancel) {}
        }
    }

    /// Cash, UPI, on khata, table: one row, always in view.
    private func settleBar(_ o: Order, lang: Lang) -> some View {
        let empty = o.lines.isEmpty
        return HStack(spacing: 8) {
            settleButton(L10n.t(.payCash, lang), symbol: "banknote.fill", fill: Theme.payment, disabled: empty) { model.settle(orderId: o.id, by: "cash") }
            settleButton(L10n.t(.payUpi, lang), symbol: "iphone", fill: Theme.payment, disabled: empty) { model.settle(orderId: o.id, by: "upi") }
            settleButton(L10n.t(.onKhata, lang), symbol: "book.closed.fill", fill: Theme.credit, disabled: empty || o.total <= 0) { sheet = .khata }
            settleButton(o.table.map { "\(L10n.t(.table, lang)) \($0)" } ?? L10n.t(.table, lang), symbol: "number", fill: nil, disabled: false) { sheet = .table }
        }
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }

    private func settleButton(_ title: String, symbol: String, fill: Color?, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: symbol).font(.title3.weight(.semibold))
                FitLabel(text: title, font: .subheadline.weight(.bold), smaller: .caption.weight(.bold))
            }
            .foregroundStyle(fill == nil ? Theme.ink : Theme.onAccent)
            .frame(maxWidth: .infinity, minHeight: 66)
            .padding(.horizontal, 4)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(fill ?? Theme.paper))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(fill == nil ? Theme.line : .clear, lineWidth: 1.5))
            .opacity(disabled ? 0.4 : 1)
        }
        .buttonStyle(PunchStyle())
        .disabled(disabled)
    }

    private func quietButton(_ title: String, symbol: String, danger: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: symbol).font(.headline)
                FitLabel(text: title, font: .subheadline.weight(.bold), smaller: .caption.weight(.bold))
            }
            .foregroundStyle(danger ? Theme.credit : Theme.ink)
            .frame(maxWidth: .infinity, minHeight: 52)
            .padding(.horizontal, 8)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.line, lineWidth: 1.5))
        }
        .buttonStyle(PunchStyle())
    }
}

/// The order printed on paper: its number and table, each dish with its amount (and − / + while it is open), the total.
private struct OrderTicket: View {
    @Environment(AppModel.self) private var model
    let order: Order

    var body: some View {
        let lang = model.lang
        let open = order.status == .open
        VStack(spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(verbatim: "\(model.orderNumber(order))")
                    .font(.system(size: 36, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                Image(systemName: "fork.knife").font(.title3).foregroundStyle(Theme.inkSoft)
                Text(verbatim: order.table.map { "\(L10n.t(.table, lang)) \($0)" } ?? L10n.t(.kOrder, lang))
                    .font(.title3.weight(.bold))
                    .lineLimit(1)
                Spacer(minLength: 0)
                Text(verbatim: order.at.formatted(.dateTime.hour().minute().locale(lang.locale)))
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSoft)
            }
            Dashes()
            if order.lines.isEmpty {
                Text(verbatim: model.t(.noOrders))
                    .font(.body)
                    .foregroundStyle(Theme.inkSoft)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            ForEach(order.lines, id: \.itemId) { line in
                lineRow(line, open: open, lang: lang)
            }
            Dashes()
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: model.t(.total)).font(.title3.weight(.bold))
                Spacer()
                Text(verbatim: Money.inr(order.total))
                    .font(.system(size: 36, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(order.color)
                    .contentTransition(.numericText())
            }
            if !open {
                HStack(spacing: 8) {
                    Image(systemName: "checkmark")
                    Text(verbatim: model.orderStatus(order))
                    Spacer(minLength: 0)
                }
                .font(.headline)
                .foregroundStyle(order.color)
            }
        }
        .foregroundStyle(Theme.ink)
        .padding(.horizontal, 20)
        .padding(.vertical, 22)
        .background(TicketShape().fill(Theme.paper).shadow(color: .black.opacity(0.14), radius: 10, y: 4))
        .animation(.snappy(duration: 0.2), value: order.lines)
    }

    private func lineRow(_ line: OrderLine, open: Bool, lang: Lang) -> some View {
        let name = model.dishName(line.itemId)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                VegMark(veg: model.menuItem(line.itemId)?.isVeg ?? true)
                    .alignmentGuide(.firstTextBaseline) { d in d[.bottom] - 2 }
                Text(verbatim: name)
                    .font(.headline)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                Text(verbatim: Money.inr(OrderBook.round2(line.qty * line.price)))
                    .font(.headline)
                    .monospacedDigit()
                    .fixedSize()
            }
            if open {
                HStack(spacing: 0) {
                    stepButton("minus", label: "− \(name)") { model.changeQty(orderId: order.id, itemId: line.itemId, by: -1) }
                    Text(verbatim: Money.plain(line.qty))
                        .font(.title3.weight(.heavy))
                        .monospacedDigit()
                        .frame(minWidth: 44)
                    stepButton("plus", label: "+ \(name)") { model.changeQty(orderId: order.id, itemId: line.itemId, by: 1) }
                    Text(verbatim: "× \(Money.inr(line.price))")
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSoft)
                        .padding(.leading, 10)
                    Spacer(minLength: 0)
                }
                .padding(.leading, 26)
            } else {
                Text(verbatim: "\(Money.plain(line.qty)) × \(Money.inr(line.price))")
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSoft)
                    .padding(.leading, 26)
            }
        }
    }

    private func stepButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.headline.weight(.bold))
                .frame(width: 44, height: 40)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.line, lineWidth: 1.5))
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: label))
    }
}

/// What a vague ask could mean ("kuch meetha"): the words as said, and dishes to add with a tap. Dashed, like a guess on
/// the live stage: nothing here is on the order until it is tapped.
private struct VagueCard: View {
    @Environment(AppModel.self) private var model
    let ask: VagueAsk
    let orderId: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(verbatim: "“\(ask.want)”")
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.ink)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 10) {
                    ForEach(ask.suggestions, id: \.self) { id in
                        if model.menuItem(id) != nil { DishCard(itemId: id) { model.addDish(orderId: orderId, itemId: id) } }
                    }
                }
                .padding(.vertical, 2)
            }
            .scrollIndicators(.hidden)
        }
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.surface))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.accent.opacity(0.6), style: StrokeStyle(lineWidth: 1.5, dash: [7, 5])))
    }
}

/// A dish to tap onto an order: veg mark, name, price, and a plus.
private struct DishCard: View {
    @Environment(AppModel.self) private var model
    let itemId: String
    let action: () -> Void

    var body: some View {
        let m = model.menuItem(itemId)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    VegMark(veg: m?.isVeg ?? true)
                    Spacer()
                    Image(systemName: "plus.circle.fill").font(.title2).foregroundStyle(Theme.accent)
                }
                Text(verbatim: model.dishName(itemId))
                    .font(.headline)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Spacer(minLength: 0)
                Text(verbatim: Money.inr(m?.price ?? 0))
                    .font(.subheadline.weight(.bold))
                    .monospacedDigit()
                    .foregroundStyle(Theme.inkSoft)
            }
            .padding(12)
            .frame(width: 150)
            .frame(minHeight: 108)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Theme.paper))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.line))
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: "\(model.dishName(itemId)) \(Money.inr(m?.price ?? 0))"))
    }
}

/// Big numbers to hold an order for a table.
private struct TableSheet: View {
    @Environment(AppModel.self) private var model
    let current: Int?
    let pick: (Int) -> Void

    var body: some View {
        ScrollView {
            Text(verbatim: model.t(.pickTable))
                .font(.title2.weight(.bold))
                .foregroundStyle(Theme.ink)
                .padding(.top, 20)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 68), spacing: 12)], spacing: 12) {
                ForEach(1...24, id: \.self) { n in
                    Button { pick(n) } label: {
                        Text(verbatim: "\(n)")
                            .font(.title2.weight(.heavy))
                            .monospacedDigit()
                            .frame(maxWidth: .infinity, minHeight: 60)
                            .foregroundStyle(current == n ? Theme.onAccent : Theme.ink)
                            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(current == n ? Theme.accent : Theme.paper))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.line))
                    }
                    .buttonStyle(PunchStyle())
                    .accessibilityAddTraits(current == n ? .isSelected : [])
                }
            }
            .padding(18)
        }
        .background(Theme.background.ignoresSafeArea())
    }
}

/// Dishes to add to an order, by course.
private struct MenuPicker: View {
    @Environment(AppModel.self) private var model
    let pick: (String) -> Void

    var body: some View {
        let lang = model.lang
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(verbatim: model.t(.addItem))
                    .font(.title2.weight(.bold))
                    .foregroundStyle(Theme.ink)
                    .padding(.top, 20)
                ForEach(MenuItem.courses, id: \.self) { course in
                    let dishes = model.menu.filter { $0.listedCourse == course }
                    if !dishes.isEmpty {
                        Text(verbatim: L10n.t(.courseTitle(course), lang)).font(.headline).foregroundStyle(Theme.inkSoft)
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                            ForEach(dishes) { m in DishCard(itemId: m.id) { pick(m.id) } }
                        }
                    }
                }
            }
            .padding(18)
        }
        .background(Theme.background.ignoresSafeArea())
    }
}

// MARK: - The menu

/// The menu card: dishes by course, each with its veg mark, name in the app's language and price. A tap on a dish
/// changes it; "Add dish" adds one.
struct MenuView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: DishEdit?

    enum DishEdit: Identifiable {
        case new
        case change(MenuItem)
        var id: String {
            switch self {
            case .new: "new"
            case .change(let m): m.id
            }
        }
    }

    var body: some View {
        let lang = model.lang
        VStack(spacing: 0) {
            List {
                if model.menu.isEmpty {
                    Text(verbatim: model.t(.menuEmpty)).foregroundStyle(Theme.inkSoft)
                }
                ForEach(MenuItem.courses, id: \.self) { course in
                    let dishes = model.menu.filter { $0.listedCourse == course }
                    if !dishes.isEmpty {
                        Section {
                            ForEach(dishes) { m in row(m, lang: lang) }
                        } header: {
                            Text(verbatim: L10n.t(.courseTitle(course), lang))
                                .font(.headline)
                                .foregroundStyle(Theme.inkSoft)
                                .textCase(nil)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            MicBar()
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: "\(L10n.t(.menu, lang)) · \(model.menu.count)"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { editing = .new } label: {
                    Label { Text(verbatim: L10n.t(.addItem, lang)) } icon: { Image(systemName: "plus") }
                }
                .accessibilityLabel(Text(verbatim: L10n.t(.addItem, lang)))
            }
        }
        .sheet(item: $editing) { edit in
            switch edit {
            case .new: DishSheet(item: nil)
            case .change(let m): DishSheet(item: m)
            }
        }
    }

    private func row(_ m: MenuItem, lang: Lang) -> some View {
        Button { editing = .change(m) } label: {
            HStack(spacing: 12) {
                VegMark(veg: m.isVeg)
                Text(verbatim: model.dishName(m.id))
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                Spacer(minLength: 8)
                Text(verbatim: Money.inr(m.price))
                    .font(.body.weight(.bold))
                    .monospacedDigit()
                    .foregroundStyle(Theme.ink)
                    .fixedSize()
                Image(systemName: "pencil")
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSoft)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .listRowBackground(Theme.paper)
        .accessibilityLabel(Text(verbatim: "\(model.dishName(m.id)), \(Money.inr(m.price)), \(L10n.t(m.isVeg ? .veg : .nonveg, lang))"))
    }
}

/// Add a dish, or change one's name, price, course or veg mark. Nothing is saved until Save.
struct DishSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let item: MenuItem?
    @State private var name = ""
    @State private var price = ""
    @State private var course = "main"
    @State private var veg = true
    @State private var loaded = false

    /// Rupees with up to two decimals ("120", "45.5").
    private var priceValue: Double? {
        let t = price.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        guard t.range(of: #"^\d{1,6}(\.\d{1,2})?$"#, options: .regularExpression) != nil else { return nil }
        return Double(t)
    }

    private var valid: Bool {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return !n.isEmpty && n.count <= 60 && priceValue != nil
    }

    var body: some View {
        let lang = model.lang
        NavigationStack {
            Form {
                Section {
                    TextField(text: $name) { Text(verbatim: L10n.t(.dishName, lang)) }
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                    LabeledContent {
                        TextField(text: $price) { Text(verbatim: "₹") }
                            .keyboardType(.decimalPad)
                            .multilineTextAlignment(.trailing)
                            .monospacedDigit()
                    } label: { Text(verbatim: "\(L10n.t(.price, lang)) (₹)") }
                    Picker(selection: $course) {
                        ForEach(MenuItem.courses, id: \.self) { Text(verbatim: L10n.t(.courseTitle($0), lang)).tag($0) }
                    } label: { Text(verbatim: L10n.t(.course, lang)) }
                }
                Section {
                    Picker(selection: $veg) {
                        Label { Text(verbatim: L10n.t(.veg, lang)) } icon: { VegMark(veg: true) }.tag(true)
                        Label { Text(verbatim: L10n.t(.nonveg, lang)) } icon: { VegMark(veg: false) }.tag(false)
                    } label: { EmptyView() }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: item.map { model.dishName($0.id) } ?? L10n.t(.addItem, lang)))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t(.cancel, lang)) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t(.save, lang)) {
                        guard let p = priceValue else { return }
                        model.saveDish(item, name: name, price: p, course: course, veg: veg)
                        dismiss()
                    }
                    .disabled(!valid)
                }
            }
        }
        .onAppear {
            guard !loaded else { return }
            loaded = true
            if let item {
                name = model.dishName(item.id)
                price = Money.plain(item.price).replacingOccurrences(of: ",", with: "")
                course = item.listedCourse
                veg = item.isVeg
            }
        }
    }
}
