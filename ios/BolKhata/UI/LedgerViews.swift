import PhotosUI
import SwiftData
import SwiftUI
import UIKit

// MARK: - Customers: a wall of faces

struct CustomersView: View {
    @Environment(AppModel.self) private var model
    @Query(sort: \Customer.no) private var customers: [Customer]
    @State var byDue: Bool

    var body: some View {
        let lang = model.lang
        let balances = Dictionary(customers.map { ($0.id, $0.balance) }, uniquingKeysWith: { a, _ in a })
        let maxDue = max(1, balances.values.max() ?? 1)
        let list = byDue ? customers.sorted { (balances[$0.id] ?? 0) > (balances[$1.id] ?? 0) } : customers
        VStack(spacing: 0) {
            ScrollView {
                Picker(selection: $byDue) {
                    Text(verbatim: L10n.t(.byNumber, lang)).tag(false)
                    Text(verbatim: L10n.t(.byDue, lang)).tag(true)
                } label: { EmptyView() }
                .pickerStyle(.segmented)
                .padding(.horizontal, 18)
                .padding(.top, 8)

                // v9l: two to a row, so each balance can be big (34 pt) with Remind and Receipt under whoever owes.
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12, alignment: .top)], spacing: 22) {
                    ForEach(list) { c in
                        let bal = balances[c.id] ?? 0
                        VStack(spacing: 8) {
                            NavigationLink(value: Route.customer(c.id)) {
                                VStack(spacing: 6) {
                                    DueRing(share: max(0, bal) / maxDue, size: 76) { FaceView(customer: c, lang: lang, size: 76) }
                                    Text(verbatim: c.firstName(lang)).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                                    Group {
                                        if bal == 0 { Image(systemName: "checkmark").font(.system(size: 30, weight: .heavy)).foregroundStyle(Theme.payment) }
                                        else {
                                            Text(verbatim: Money.inr(abs(bal)))
                                                .font(.system(size: 34, weight: .heavy, design: .rounded))
                                                .foregroundStyle(bal > 0 ? Theme.credit : Theme.payment)
                                                .lineLimit(1)
                                                .minimumScaleFactor(0.6)
                                        }
                                    }
                                    .monospacedDigit()
                                }
                            }
                            .buttonStyle(PunchStyle())
                            .accessibilityLabel(Text(verbatim: model.engine.balanceReply(c.engine, bal, lang)))
                            if bal > 0 {
                                SendButtons(customerId: c.id, name: c.displayName(lang), balance: bal, hasEntry: !c.entries.isEmpty, style: .square)
                            }
                        }
                    }
                    Button { model.startRegister() } label: {
                        VStack(spacing: 6) {
                            FaceView(name: "+", no: model.ledger.nextNumber(), size: 76, ghost: true).padding(7)
                            Text(verbatim: L10n.t(.newCustomer, lang)).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.accent)
                        }
                    }
                    .buttonStyle(PunchStyle())
                    .accessibilityLabel(Text(verbatim: L10n.t(.addCustomer, lang)))
                }
                .padding(18)
                .padding(.bottom, 12)
            }
            MicBar()
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: "\(L10n.t(.customers, lang)) · \(customers.count)"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

// MARK: - One customer's ledger

struct CustomerView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    let customerId: String
    @State private var photoItem: PhotosPickerItem?
    @State private var showCamera = false
    @State private var toDelete: LedgerEntry?

    var body: some View {
        let lang = model.lang
        if let c = model.ledger.customer(id: customerId) {
            let _ = model.revision
            let entries = c.entries.sorted { $0.at > $1.at }
            let bal = c.balance
            VStack(spacing: 0) {
                ScrollView {
                    VStack(spacing: 18) {
                        // who: tap the face for a photo (camera or gallery), as when the customer was added
                        HStack(spacing: 16) {
                            Menu {
                                if CameraPicker.isAvailable { Button { showCamera = true } label: { Label(L10n.t(.camera, lang), systemImage: "camera") } }
                                PhotosPicker(selection: $photoItem, matching: .images) { Label(L10n.t(.library, lang), systemImage: "photo") }
                                if c.photo != nil {
                                    Button(role: .destructive) { model.setPhoto(customerId: c.id, data: nil) } label: {
                                        Label(L10n.t(.removePhoto, lang), systemImage: "trash")
                                    }
                                }
                            } label: {
                                ZStack(alignment: .bottomLeading) {
                                    FaceView(customer: c, lang: lang, size: 104)
                                    Image(systemName: "camera.fill").font(.subheadline).foregroundStyle(Theme.onAccent).padding(7).background(Circle().fill(Theme.accent))
                                }
                            }
                            .accessibilityLabel(Text(verbatim: "\(L10n.t(.photo, lang)), \(c.displayName(lang))"))
                            VStack(alignment: .leading, spacing: 4) {
                                Text(verbatim: c.displayName(lang)).font(.title.weight(.bold)).foregroundStyle(Theme.ink)
                                if !c.altName(lang).isEmpty { Text(verbatim: c.altName(lang)).font(.headline).foregroundStyle(Theme.inkSoft) }
                                Text(verbatim: "\(L10n.t(.number, lang)) \(c.no)").font(.headline).foregroundStyle(Theme.inkSoft)
                            }
                            Spacer(minLength: 0)
                        }
                        // how much they owe, as money
                        Button { model.speakBalance(c) } label: {
                            VStack(spacing: 10) {
                                Text(verbatim: bal > 0 ? L10n.t(.balance, lang) : bal < 0 ? L10n.t(.advance, lang) : L10n.t(.allClear, lang))
                                    .font(.headline).foregroundStyle(Theme.inkSoft)
                                Text(verbatim: Money.inr(abs(bal)))
                                    .font(.system(size: 52, weight: .heavy, design: .rounded))
                                    .monospacedDigit()
                                    .foregroundStyle(bal > 0 ? Theme.credit : Theme.payment)
                                if bal != 0 { CashView(split: model.engine.split(abs(bal))) }
                            }
                            .padding(18)
                            .frame(maxWidth: .infinity)
                            .background(RoundedRectangle(cornerRadius: 22).fill(Theme.paper))
                        }
                        .buttonStyle(PunchStyle())
                        .accessibilityLabel(Text(verbatim: model.engine.balanceReply(c.engine, bal, lang)))
                        // v9l: "Receipt?" just after a save on this page, then Remind (WhatsApp) and Receipt for the newest entry.
                        ReceiptOfferButton(customerId: c.id)
                        SendButtons(customerId: c.id, name: c.displayName(lang), balance: bal, hasEntry: !entries.isEmpty, style: .wide)
                        // actions
                        HStack(spacing: 10) {
                            action(L10n.t(.creditShort, lang), symbol: "arrow.right", color: Theme.credit) { model.startEntry(customerId: c.id, type: .credit) }
                            action(L10n.t(.paymentShort, lang), symbol: "arrow.left", color: Theme.payment) { model.startEntry(customerId: c.id, type: .payment) }
                            action(L10n.t(.call, lang), symbol: "phone.fill", color: Theme.inkSoft, disabled: c.phone.isEmpty) {
                                if let url = URL(string: "tel:\(c.phone)") { openURL(url) }
                            }
                        }
                        // entries, as ticket stubs, by day
                        if entries.isEmpty {
                            Text(verbatim: L10n.t(.noEntries, lang)).font(.headline).foregroundStyle(Theme.inkSoft).padding(.top, 20)
                        } else {
                            LazyVStack(alignment: .leading, spacing: 10) {
                                ForEach(Array(entries.enumerated()), id: \.element.id) { i, e in
                                    if i == 0 || !Calendar.current.isDate(e.at, inSameDayAs: entries[i - 1].at) {
                                        Text(verbatim: e.at.formatted(.dateTime.weekday(.abbreviated).day().month(.wide).locale(lang.locale)))
                                            .font(.subheadline.weight(.bold)).foregroundStyle(Theme.inkSoft).padding(.top, 8)
                                    }
                                    EntryStub(entry: e, lang: lang)
                                        .contextMenu {
                                            Button(role: .destructive) { toDelete = e } label: { Label(L10n.t(.deleteEntry, lang), systemImage: "trash") }
                                        }
                                }
                            }
                        }
                    }
                    .padding(18)
                    .padding(.bottom, 12)
                }
                MicBar()
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: c.firstName(lang)))
            .navigationBarTitleDisplayMode(.inline)
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                let id = customerId
                Task {
                    if let data = try? await item.loadTransferable(type: Data.self), let jpeg = Photo.faceJPEG(from: data) {
                        model.setPhoto(customerId: id, data: jpeg)
                    }
                    photoItem = nil
                }
            }
            .fullScreenCover(isPresented: $showCamera) {
                CameraPicker(onImage: { image in
                    if let jpeg = Photo.faceJPEG(from: image) { model.setPhoto(customerId: customerId, data: jpeg) }
                }, onDone: { showCamera = false })
                .ignoresSafeArea()
            }
            .alert(Text(verbatim: L10n.t(.deleteEntry, lang)), isPresented: Binding(get: { toDelete != nil }, set: { if !$0 { toDelete = nil } })) {
                Button(L10n.t(.delete, lang), role: .destructive) { if let e = toDelete { model.deleteEntry(e) }; toDelete = nil }
                Button(L10n.t(.cancel, lang), role: .cancel) { toDelete = nil }
            } message: {
                Text(verbatim: L10n.t(.deleteEntryAsk, lang))
            }
        } else {
            Text(verbatim: L10n.t(.noEntries, lang)).foregroundStyle(Theme.inkSoft)
        }
    }

    private func action(_ label: String, symbol: String, color: Color, disabled: Bool = false, run: @escaping () -> Void) -> some View {
        Button {
            model.play(.tick)
            run()
        } label: {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.title2.weight(.bold))
                FitLabel(text: label, font: .subheadline.weight(.bold), smaller: .caption.weight(.bold))
                    .padding(.horizontal, 4)
            }
            .foregroundStyle(disabled ? Theme.line : color)
            .frame(maxWidth: .infinity, minHeight: 74)
            .background(RoundedRectangle(cornerRadius: 16).fill(Theme.paper))
        }
        .buttonStyle(PunchStyle())
        .disabled(disabled)
        .accessibilityLabel(Text(verbatim: label))
    }
}

/// One entry as a small ticket stub: category picture, what, when, how much.
struct EntryStub: View {
    @Environment(AppModel.self) private var model
    let entry: LedgerEntry
    let lang: Lang

    var body: some View {
        let kind = entry.entryKind
        let cat = model.engine.category(entry.cat)
        Button { model.speakEntry(entry) } label: {
            HStack(spacing: 12) {
                CategoryBadge(category: cat, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: entry.note.isEmpty ? (cat?.title(lang) ?? "") : entry.note)
                        .font(.headline).foregroundStyle(Theme.ink).lineLimit(2)
                    Text(verbatim: entry.at.formatted(.dateTime.hour().minute().locale(lang.locale)))
                        .font(.subheadline).foregroundStyle(Theme.inkSoft)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(verbatim: (kind == .credit ? "" : "−") + Money.inr(entry.amount))
                        .font(.system(size: 34, weight: .heavy, design: .rounded)).monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(verbatim: L10n.t(kind == .credit ? .creditShort : .paymentShort, lang)).font(.subheadline.weight(.bold))
                }
                .foregroundStyle(Theme.color(for: kind))
                .layoutPriority(1)
            }
            .padding(.vertical, 12)
            .padding(.horizontal, 14)
            .background(
                TicketShape().fill(Theme.paper)
            )
        }
        .buttonStyle(PunchStyle())
    }
}

// MARK: - Calendar

struct CalendarView: View {
    @Environment(AppModel.self) private var model
    @Query(sort: \LedgerEntry.at, order: .reverse) private var entries: [LedgerEntry]
    @State private var month = Calendar.current.dateInterval(of: .month, for: .now)?.start ?? .now
    @State private var selected: Date? = Calendar.current.startOfDay(for: .now)

    private var cal: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.firstWeekday = 2
        c.locale = model.lang.locale
        return c
    }

    var body: some View {
        let lang = model.lang
        let byDay = Dictionary(grouping: entries) { cal.startOfDay(for: $0.at) }
        let days = gridDays()
        let monthEnd = cal.date(byAdding: .month, value: 1, to: month) ?? month
        let inMonth = entries.filter { $0.at >= month && $0.at < monthEnd }
        let credit = inMonth.filter { $0.entryKind == .credit }.reduce(0) { $0 + $1.amount }
        let paid = inMonth.filter { $0.entryKind == .payment }.reduce(0) { $0 + $1.amount }
        ScrollView {
            VStack(spacing: 14) {
                HStack {
                    Button { shift(-1) } label: { Image(systemName: "chevron.left").font(.title2.weight(.bold)).frame(width: 52, height: 44) }
                        .accessibilityLabel(Text(verbatim: L10n.t(.prevMonth, lang)))
                    Spacer()
                    Text(verbatim: month.formatted(.dateTime.month(.wide).year().locale(lang.locale))).font(.title2.weight(.bold)).foregroundStyle(Theme.ink)
                    Spacer()
                    Button { shift(1) } label: { Image(systemName: "chevron.right").font(.title2.weight(.bold)).frame(width: 52, height: 44) }
                        .accessibilityLabel(Text(verbatim: L10n.t(.nextMonth, lang)))
                }
                HStack(spacing: 12) {
                    total(Image(systemName: "arrow.right"), Money.inr(credit), Theme.credit, L10n.t(.creditShort, lang))
                    total(Image(systemName: "arrow.left"), Money.inr(paid), Theme.payment, L10n.t(.paymentShort, lang))
                }
                let symbols = weekdaySymbols()
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 4) {
                    ForEach(symbols.indices, id: \.self) { i in
                        Text(verbatim: symbols[i]).font(.caption.weight(.bold)).foregroundStyle(Theme.inkSoft)
                    }
                    ForEach(days, id: \.self) { day in
                        let list = byDay[day] ?? []
                        let cr = list.filter { $0.entryKind == .credit }.reduce(0) { $0 + $1.amount }
                        let pm = list.filter { $0.entryKind == .payment }.reduce(0) { $0 + $1.amount }
                        let outside = !cal.isDate(day, equalTo: month, toGranularity: .month)
                        let isSel = selected.map { cal.isDate($0, inSameDayAs: day) } ?? false
                        Button { selected = day; model.play(.tick) } label: {
                            VStack(spacing: 2) {
                                Text(verbatim: day.formatted(.dateTime.day().locale(lang.locale)))
                                    .font(.subheadline.weight(cal.isDateInToday(day) ? .heavy : .semibold))
                                    .foregroundStyle(outside ? Theme.line : Theme.ink)
                                Text(verbatim: cr > 0 ? short(cr) : " ").font(.caption2.weight(.bold)).foregroundStyle(Theme.credit)
                                Text(verbatim: pm > 0 ? "−" + short(pm) : " ").font(.caption2.weight(.bold)).foregroundStyle(Theme.payment)
                            }
                            .frame(maxWidth: .infinity, minHeight: 58)
                            .background(RoundedRectangle(cornerRadius: 10).fill(isSel ? Theme.wash(for: .credit) : Theme.paper.opacity(outside ? 0.3 : 1)))
                            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(cal.isDateInToday(day) ? Theme.accent : .clear, lineWidth: 2))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(verbatim: "\(day.formatted(.dateTime.day().month(.wide).locale(lang.locale))), \(L10n.t(.creditShort, lang)) \(Money.inr(cr)), \(L10n.t(.paymentShort, lang)) \(Money.inr(pm))"))
                    }
                }
                if let selected {
                    let list = (byDay[cal.startOfDay(for: selected)] ?? []).sorted { $0.at > $1.at }
                    Text(verbatim: selected.formatted(.dateTime.weekday(.wide).day().month(.wide).locale(lang.locale)))
                        .font(.headline).foregroundStyle(Theme.ink).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 6)
                    if list.isEmpty {
                        Text(verbatim: L10n.t(.noEntries, lang)).foregroundStyle(Theme.inkSoft)
                    } else {
                        ForEach(list) { e in
                            HStack(spacing: 10) {
                                if let c = e.customer { FaceView(customer: c, lang: lang, size: 40) }
                                EntryStub(entry: e, lang: lang)
                            }
                        }
                    }
                }
            }
            .padding(18)
            .padding(.bottom, 90)
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: L10n.t(.calendar, lang)))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func total(_ icon: Image, _ amount: String, _ color: Color, _ label: String) -> some View {
        HStack(spacing: 8) {
            icon.font(.title2.weight(.heavy))
            Text(verbatim: amount)
                .font(.system(size: 34, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.5)
        }
        .foregroundStyle(color)
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity, minHeight: 64)
        .background(RoundedRectangle(cornerRadius: 14).fill(Theme.paper))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: "\(label) \(amount)"))
    }

    private func shift(_ months: Int) {
        model.play(.tick)
        month = cal.date(byAdding: .month, value: months, to: month) ?? month
        selected = nil
    }

    /// Six weeks of days covering the month, Monday first.
    private func gridDays() -> [Date] {
        let first = cal.startOfDay(for: month)
        let weekday = cal.component(.weekday, from: first) // 1 = Sunday
        let lead = (weekday + 5) % 7
        guard let start = cal.date(byAdding: .day, value: -lead, to: first) else { return [] }
        return (0..<42).compactMap { cal.date(byAdding: .day, value: $0, to: start) }
    }

    private func weekdaySymbols() -> [String] {
        let s = cal.veryShortStandaloneWeekdaySymbols // Sunday first
        return Array(s[1...]) + [s[0]]
    }

    private func short(_ n: Double) -> String {
        n >= 1000 ? String(format: n.truncatingRemainder(dividingBy: 1000) == 0 ? "%.0fk" : "%.1fk", n / 1000) : Money.plain(n)
    }
}

// MARK: - Reminder

struct ReminderSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    let share: ReminderShare
    @State private var copied = false

    var body: some View {
        let lang = model.lang
        let c = model.ledger.customer(id: share.customerId)
        ScrollView {
            VStack(spacing: 16) {
                if let c { FaceView(customer: c, lang: lang, size: 80).padding(.top, 24) }
                Text(verbatim: share.title ?? L10n.t(.reminderTitle, lang)).font(.title2.weight(.bold)).foregroundStyle(Theme.ink)
                Text(verbatim: share.text)
                    .font(.body)
                    .foregroundStyle(Theme.ink)
                    .padding(16)
                    .background(RoundedRectangle(cornerRadius: 16).fill(Theme.paper))
                    .textSelection(.enabled)
                VStack(spacing: 10) {
                    if let wa = share.whatsapp {
                        big(L10n.t(.whatsapp, lang), symbol: "message.fill", prominent: true) { openURL(wa) }
                    }
                    ShareLink(item: share.text) {
                        Label(L10n.t(.share, lang), systemImage: "square.and.arrow.up").frame(maxWidth: .infinity).padding(.vertical, 14)
                    }
                    .buttonStyle(.bordered)
                    if !share.phone.isEmpty, let sms = smsURL {
                        big(L10n.t(.sms, lang), symbol: "text.bubble.fill", prominent: false) { openURL(sms) }
                    }
                    HStack(spacing: 10) {
                        big(copied ? L10n.t(.copied, lang) : L10n.t(.copy, lang), symbol: "doc.on.doc", prominent: false) {
                            UIPasteboard.general.string = share.text
                            copied = true
                        }
                        big(L10n.t(.play, lang), symbol: "speaker.wave.2.fill", prominent: false) {
                            model.hear(share.text, Lang(code: c?.lang))
                        }
                    }
                }
                .font(.headline)
            }
            .padding(18)
        }
        .background(Theme.background.ignoresSafeArea())
        .presentationDetents([.medium, .large])
    }

    private var smsURL: URL? {
        var parts = URLComponents()
        parts.scheme = "sms"
        parts.path = share.phone
        parts.queryItems = [URLQueryItem(name: "body", value: share.text)]
        return parts.url
    }

    private func big(_ label: String, symbol: String, prominent: Bool, run: @escaping () -> Void) -> some View {
        Group {
            if prominent {
                Button(action: run) { Label(label, systemImage: symbol).frame(maxWidth: .infinity).padding(.vertical, 14) }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.payment)
            } else {
                Button(action: run) { Label(label, systemImage: symbol).frame(maxWidth: .infinity).padding(.vertical, 14) }
                    .buttonStyle(.bordered)
            }
        }
    }
}
