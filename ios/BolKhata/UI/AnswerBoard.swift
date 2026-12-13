import SwiftUI

// v9l: an answer drawn, not written. When the book is asked something ("who owes?", "Ramesh ka kitna?", "aaj kitni
// bikri?"), the top half shows it in faces, arrows and big numbers, with Remind and Receipt beside every customer; the
// answer's words sit underneath. Built from the session's `answer` {intent, whoId, period} (AppModel+Deal.swift) or the
// rules' reading (AppModel.handle), always from the book as it is now.

/// Which question the board answers: the session's `answer` (or the rules' intent), kept for AnswerBoardData.seconds.
struct BoardAnswer: Equatable, Sendable {
    let id = UUID()
    /// "balance" | "dues" | "period" | "question" (src/session.js ANSWER intents).
    var intent: String
    var whoId: String? = nil
    /// "today" | "week" | "month".
    var period: String? = nil
}

/// Everything the board draws, as plain values (no SwiftData objects), so it is tested and diffed cheaply.
struct AnswerBoardData: Equatable {
    /// As long as an answer stays in the top half (Reply.sticky).
    static let seconds: Double = 30
    /// Rows the dues list draws; the rest are counted.
    static let maxRows = 8
    static let periods = ["today", "week", "month"]

    struct Person: Equatable, Identifiable, Sendable {
        let id: String
        let no: Int
        let name: String
        let balance: Double
        /// The entry a Receipt button would send (the newest), nil when there is none.
        let latestEntryId: String?
    }

    struct Row: Equatable, Identifiable, Sendable {
        let id: String
        let kind: EntryKind
        let amount: Double
        let note: String
        let at: Date
    }

    enum Content: Equatable {
        /// Who owes, biggest first (at most maxRows), the total owed and how many owe.
        case dues(people: [Person], total: Double, count: Int)
        /// One customer: the balance and the last three entries.
        case customer(Person, last: [Row])
        /// A period's credit out and payment in, and how many entries.
        case period(String, credit: Double, payment: Double, count: Int)
        /// Only the answer's words.
        case text
    }

    var content: Content
    /// The answer's words when they are in (the server's answer, or the rules' reply).
    var text: String?
    /// The server is still answering.
    var asking = false
    var lang: Lang
}

extension AnswerBoardData {
    /// The board for `answer` from the book now. A balance (or a question about someone) draws their card; a period
    /// about someone draws their card too, since the shop's totals would answer a different question.
    @MainActor
    static func build(_ answer: BoardAnswer, ledger: Ledger, lang: Lang, text: String?, asking: Bool, now: Date = .now) -> AnswerBoardData {
        func person(_ c: Customer, balance: Double? = nil) -> Person {
            Person(id: c.id, no: c.no, name: c.displayName(lang), balance: balance ?? c.balance,
                   latestEntryId: c.entries.max { $0.at < $1.at }?.id)
        }
        let content: Content
        if answer.intent == "dues" {
            let all = ledger.dues()
            content = .dues(people: all.prefix(maxRows).map { person($0.0, balance: $0.1) }, total: all.reduce(0) { $0 + $1.1 },
                            count: all.count)
        } else if let id = answer.whoId, let c = ledger.customer(id: id) {
            let rows = c.entries.sorted { $0.at > $1.at }.prefix(3).map {
                Row(id: $0.id, kind: $0.entryKind, amount: $0.amount, note: $0.note, at: $0.at)
            }
            content = .customer(person(c), last: Array(rows))
        } else if answer.intent == "period" {
            let p = answer.period.flatMap { periods.contains($0) ? $0 : nil } ?? "today"
            let r = AppModel.periodRange(p, now: now)
            let t = ledger.totals(from: r.from, to: r.to)
            content = .period(p, credit: t.credit, payment: t.payment, count: t.count)
        } else {
            content = .text
        }
        let words = text?.trimmingCharacters(in: .whitespacesAndNewlines)
        return AnswerBoardData(content: content, text: (words ?? "").isEmpty ? nil : words, asking: asking, lang: lang)
    }

    /// "Today", "This week", "This month".
    static func periodTitle(_ p: String, _ lang: Lang) -> String {
        switch p {
        case "week": SendWords.thisWeek.t(lang)
        case "month": SendWords.thisMonth.t(lang)
        default: L10n.t(.today, lang)
        }
    }
}

extension AppModel {
    /// The board for the answer on screen now, nil when there is none. Redrawn when the book changes.
    var answerBoard: AnswerBoardData? {
        _ = revision
        guard let a = boardAnswer else { return nil }
        return AnswerBoardData.build(a, ledger: ledger, lang: lang, text: reply?.text, asking: asking)
    }

    /// Puts an answer on the board for AnswerBoardData.seconds (a newer answer replaces it).
    func showBoard(_ a: BoardAnswer) {
        boardAnswer = a
        boardTask?.cancel()
        boardTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(AnswerBoardData.seconds))
            guard !Task.isCancelled, let self, self.boardAnswer?.id == a.id else { return }
            self.boardAnswer = nil
        }
    }
}

// MARK: - The board

/// The answer, big, for the top half. Pass `data` to draw a given board; without it the model's current one is drawn
/// (nothing when there is none).
struct AnswerBoard: View {
    @Environment(AppModel.self) private var model
    var data: AnswerBoardData?

    init(data: AnswerBoardData? = nil) {
        self.data = data
    }

    var body: some View {
        if let d = data ?? model.answerBoard {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    switch d.content {
                    case .dues(let people, let total, let count): dues(people, total: total, count: count, d.lang)
                    case .customer(let p, let rows): customer(p, rows, d.lang)
                    case .period(let p, let credit, let payment, let count): period(p, credit: credit, payment: payment, count: count, d.lang)
                    case .text: EmptyView()
                    }
                    words(d)
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
    }

    // MARK: Who owes

    private func dues(_ people: [AnswerBoardData.Person], total: Double, count: Int, _ lang: Lang) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(verbatim: Money.inr(total))
                    .font(.system(size: 60, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(total > 0 ? Theme.credit : Theme.payment)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Spacer(minLength: 8)
                Label { Text(verbatim: "\(count)").monospacedDigit() } icon: { Image(systemName: "person.2.fill") }
                    .font(.title2.weight(.bold))
                    .foregroundStyle(Theme.inkSoft)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: "\(L10n.t(.kDues, lang)) \(Money.inr(total)), \(count)"))
            ForEach(people) { p in
                HStack(spacing: 12) {
                    face(p, size: 56)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: p.name.split(separator: " ").first.map(String.init) ?? p.name)
                            .font(.system(size: 28, weight: .semibold))
                            .foregroundStyle(Theme.ink)
                            .lineLimit(1)
                        Text(verbatim: Money.inr(p.balance))
                            .font(.system(size: 30, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(Theme.credit)
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
                    SendButtons(customerId: p.id, name: p.name, balance: p.balance, hasEntry: p.latestEntryId != nil, style: .square)
                }
            }
            if count > people.count {
                Text(verbatim: L10n.more(count - people.count, lang))
                    .font(.title3.weight(.bold))
                    .foregroundStyle(Theme.inkSoft)
            }
        }
    }

    // MARK: One customer

    private func customer(_ p: AnswerBoardData.Person, _ rows: [AnswerBoardData.Row], _ lang: Lang) -> some View {
        let bal = p.balance
        return VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 14) {
                face(p, size: 84)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: p.name).font(.system(size: 28, weight: .bold)).foregroundStyle(Theme.ink).lineLimit(2)
                    Text(verbatim: bal > 0 ? L10n.t(.balance, lang) : bal < 0 ? L10n.t(.advance, lang) : L10n.t(.allClear, lang))
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Theme.inkSoft)
                }
            }
            Text(verbatim: Money.inr(abs(bal)))
                .font(.system(size: 68, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(bal > 0 ? Theme.credit : Theme.payment)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityLabel(Text(verbatim: "\(p.name), \(L10n.t(bal < 0 ? .advance : .balance, lang)) \(Money.inr(abs(bal)))"))
            SendButtons(customerId: p.id, name: p.name, balance: bal, hasEntry: p.latestEntryId != nil, style: .wide)
            ForEach(rows) { row($0, lang) }
        }
    }

    private func row(_ r: AnswerBoardData.Row, _ lang: Lang) -> some View {
        let label = L10n.t(r.kind == .credit ? .creditShort : .paymentShort, lang)
        let when = r.at.formatted(.dateTime.day().month(.abbreviated).locale(lang.locale))
        return HStack(spacing: 12) {
            arrow(r.kind, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: r.note.isEmpty ? label : r.note).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                Text(verbatim: when).font(.subheadline.weight(.medium)).foregroundStyle(Theme.inkSoft)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(verbatim: Money.inr(r.amount))
                .font(.system(size: 28, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(Theme.color(for: r.kind))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .layoutPriority(1)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: "\(when), \(r.note), \(Money.inr(r.amount)) \(label)"))
    }

    // MARK: A period

    private func period(_ p: String, credit: Double, payment: Double, count: Int, _ lang: Lang) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(verbatim: AnswerBoardData.periodTitle(p, lang)).font(.title.weight(.bold)).foregroundStyle(Theme.ink)
            side(.credit, credit, lang)
            side(.payment, payment, lang)
            Label { Text(verbatim: L10n.entries(count, lang)) } icon: { Image(systemName: "list.bullet") }
                .font(.title3.weight(.semibold))
                .foregroundStyle(Theme.inkSoft)
        }
    }

    private func side(_ kind: EntryKind, _ amount: Double, _ lang: Lang) -> some View {
        HStack(spacing: 14) {
            arrow(kind, size: 56)
            Text(verbatim: Money.inr(amount))
                .font(.system(size: 56, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(Theme.color(for: kind))
                .lineLimit(1)
                .minimumScaleFactor(0.5)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: "\(L10n.t(kind == .credit ? .creditShort : .paymentShort, lang)) \(Money.inr(amount))"))
    }

    // MARK: The words

    @ViewBuilder
    private func words(_ d: AnswerBoardData) -> some View {
        let only = d.content == .text
        if let text = d.text {
            Text(verbatim: text)
                .font(only ? .system(size: 30, weight: .bold) : .title3.weight(.semibold))
                .foregroundStyle(only ? Theme.ink : Theme.inkSoft)
                .lineSpacing(d.lang.extraLineSpacing)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else if d.asking {
            ProgressView().controlSize(.large).frame(maxWidth: .infinity, alignment: only ? .center : .leading)
        }
    }

    // MARK: Pieces

    private func arrow(_ kind: EntryKind, size: CGFloat) -> some View {
        Image(systemName: kind == .credit ? "arrow.right" : "arrow.left")
            .font(.system(size: size * 0.45, weight: .heavy))
            .foregroundStyle(Theme.color(for: kind))
            .frame(width: size, height: size)
            .background(Circle().fill(Theme.wash(for: kind)))
            .accessibilityHidden(true)
    }

    @ViewBuilder
    private func face(_ p: AnswerBoardData.Person, size: CGFloat) -> some View {
        if let c = model.ledger.customer(id: p.id) {
            FaceView(customer: c, lang: model.lang, size: size)
        } else {
            FaceView(name: p.name, no: p.no, size: size)
        }
    }
}

// MARK: - Remind and Receipt

/// The two buttons beside a customer: Remind (WhatsApp, only while they owe) and Receipt (their newest entry). Each
/// shows how its send went for a few seconds: an icon and a word or two.
struct SendButtons: View {
    enum Style { case wide, square }

    @Environment(AppModel.self) private var model
    let customerId: String
    var name: String = ""
    var balance: Double
    var hasEntry: Bool
    var style: Style = .wide

    var body: some View {
        HStack(spacing: style == .wide ? 10 : 8) {
            if balance > 0 { button(.reminder) }
            if hasEntry { button(.receipt) }
        }
    }

    private func button(_ kind: SendKind) -> some View {
        let lang = model.lang
        let state = model.sendState(customerId, kind)
        let label = kind == .reminder ? L10n.t(.remind, lang) : SendWords.receipt.t(lang)
        let symbol = state?.symbol ?? (kind == .reminder ? "bell.fill" : "doc.text.fill")
        let shown = state?.words.t(lang) ?? label
        let filled = kind == .reminder
        let fg = state == .notSent ? Theme.credit : filled ? Theme.onAccent : Theme.accent
        return Button {
            model.play(.tick)
            Task {
                guard let c = model.ledger.customer(id: customerId) else { return }
                if kind == .reminder { await model.sendReminder(c) } else { await model.sendLatestReceipt(c) }
            }
        } label: {
            Group {
                if style == .wide {
                    HStack(spacing: 10) {
                        icon(symbol, sending: state == .sending, tint: fg).font(.title2.weight(.bold))
                        FitLabel(text: shown, font: .title3.weight(.bold), smaller: .headline.weight(.bold))
                    }
                    .frame(maxWidth: .infinity, minHeight: 60)
                } else {
                    VStack(spacing: 4) {
                        icon(symbol, sending: state == .sending, tint: fg).font(.title2.weight(.bold))
                        FitLabel(text: shown, font: .caption.weight(.bold), smaller: .caption2.weight(.bold))
                            .padding(.horizontal, 2)
                    }
                    .frame(width: 70, height: 66)
                }
            }
            .foregroundStyle(fg)
            .background(RoundedRectangle(cornerRadius: 16).fill(state == .notSent ? Theme.creditWash : filled ? Theme.payment : Theme.surface))
            .overlay {
                if !filled || state == .notSent { RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.line, lineWidth: 1) }
            }
            .contentShape(RoundedRectangle(cornerRadius: 16))
        }
        .buttonStyle(PunchStyle())
        .disabled(state == .sending)
        .accessibilityLabel(Text(verbatim: name.isEmpty ? shown : "\(shown), \(name)"))
    }

    @ViewBuilder
    private func icon(_ symbol: String, sending: Bool, tint: Color) -> some View {
        if sending {
            ProgressView().tint(tint)
        } else {
            Image(systemName: symbol)
        }
    }
}

/// "Receipt?" for ReceiptOffer.seconds after a save (tap sends it), then how the send went. Draws nothing when there
/// is no offer, or when it is for another customer than `customerId`.
struct ReceiptOfferButton: View {
    @Environment(AppModel.self) private var model
    var customerId: String? = nil

    var body: some View {
        if let offer = model.receiptOffer, customerId == nil || customerId == offer.customerId {
            let lang = model.lang
            let state = model.sendState(offer.customerId, .receipt)
            let text = state?.words.t(lang) ?? SendWords.receiptAsk.t(lang)
            Button {
                Task { await model.takeReceiptOffer() }
            } label: {
                HStack(spacing: 8) {
                    if state == .sending {
                        ProgressView().tint(Theme.onAccent)
                    } else {
                        Image(systemName: state?.symbol ?? "doc.text.fill")
                    }
                    Text(verbatim: text).lineLimit(1)
                }
                .font(.system(size: 28, weight: .bold, design: .rounded))
                .foregroundStyle(Theme.onAccent)
                .frame(maxWidth: .infinity, minHeight: 72)
                .background(RoundedRectangle(cornerRadius: Theme.radius).fill(state == .notSent ? Theme.credit : Theme.payment))
                .contentShape(RoundedRectangle(cornerRadius: Theme.radius))
            }
            .buttonStyle(PunchStyle())
            .disabled(state != nil)
            .transition(.opacity)
            .accessibilityLabel(Text(verbatim: text))
        }
    }
}
