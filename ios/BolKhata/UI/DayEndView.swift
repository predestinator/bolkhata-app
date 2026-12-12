import SwiftUI

/// The day end, printed: a tall receipt for today. Credit given and money received, the change in dues, who paid
/// (their faces), who took the most credit, and what is owed at the close; then Share, WhatsApp and Done.
/// The web app's #/dayend page (src/views.js viewDayEnd): the numbers, the words and the shared text all come from
/// the same engine, so both receipts say the same thing. Amounts and faces carry the meaning; words are secondary.
struct DayEndView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.dynamicTypeSize) private var typeSize
    /// The language the close was said in; the receipt is printed in it.
    let lang: Lang

    @State private var printout: Printout?
    @State private var failed = false
    /// The receipt has fed out of the machine.
    @State private var fed = false
    @ScaledMetric(relativeTo: .largeTitle) private var sideAmount: CGFloat = 36
    @ScaledMetric(relativeTo: .largeTitle) private var dueAmount: CGFloat = 54
    @ScaledMetric(relativeTo: .body) private var faceColumn: CGFloat = 84

    /// Everything the receipt shows, worked out once per change to the book rather than on every redraw.
    private struct Printout {
        let summary: DayEnd
        let words: DayEndWords
        let reply: String
        let shareText: String
        let whatsapp: URL?
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 18) {
                    if let p = printout {
                        spoken(p)
                        receipt(p)
                            // Fed out of a slot at its own top edge: it slides down from inside its frame and never
                            // passes over the summary above it. The mask leaves room at the sides and below for the shadow.
                            .visualEffect { [fed] content, proxy in content.offset(y: fed ? 0 : -proxy.size.height) }
                            .mask { Rectangle().padding(.horizontal, -30).padding(.bottom, -40) }
                        actions(p)
                    } else if failed {
                        ContentUnavailableView(L10n.t(.dayEndFailed, lang), systemImage: "storefront")
                    }
                }
                .padding(18)
                .padding(.bottom, 12)
            }
            MicBar()
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(Text(verbatim: printout?.words.title ?? L10n.t(.kClose, lang)))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: model.revision) { load() }
    }

    // MARK: - Data

    private func load() {
        guard let s = model.dayEndSummary(), let w = model.engine.dayEndWords(lang) else {
            printout = nil
            failed = true
            return
        }
        let text = model.engine.dayEndText(s, shop: model.shopLabel, lang)
        let next = Printout(summary: s, words: w, reply: model.engine.dayEndReply(s, lang), shareText: text,
                            whatsapp: URL(string: model.engine.whatsappLink(phone: "", text: text)))
        failed = false
        // The first time the receipt feeds out of the machine; later changes to the book only update it.
        let first = printout == nil
        printout = next
        guard first else { return }
        if reduceMotion {
            fed = true
            return
        }
        Task {
            try? await Task.sleep(for: .milliseconds(60))
            withAnimation(.timingCurve(0.2, 0.9, 0.3, 1, duration: 0.8)) { fed = true }
        }
    }

    /// Label beside amount; stacked at the largest text sizes so neither is cut.
    private var rowLayout: AnyLayout {
        typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6)) : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
    }

    private var pairLayout: AnyLayout {
        typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
    }

    // MARK: - The spoken summary

    private func spoken(_ p: Printout) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Button { hear(p.reply) } label: {
                Image(systemName: "speaker.wave.2.fill")
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                    .frame(width: 54, height: 54)
                    .background(Circle().fill(Theme.paper))
            }
            .buttonStyle(PunchStyle())
            .accessibilityLabel(Text(verbatim: L10n.t(.play, lang)))
            Text(verbatim: p.reply)
                .font(.title3.weight(.bold))
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: - The receipt

    private func receipt(_ p: Printout) -> some View {
        let s = p.summary, w = p.words
        return VStack(spacing: 0) {
            stub(s, w)
            VStack(alignment: .leading, spacing: 18) {
                sideLine(.credit, label: w.credit, side: s.credit)
                sideLine(.payment, label: w.paid, side: s.payment)
                net(s, w)
                Dashes()
                payers(s, w)
                takers(s, w)
                Dashes()
                due(s, w)
            }
            .padding(.horizontal, 18)
            .padding(.top, 22)
            .padding(.bottom, 30)
            .background(ReceiptBodyShape().fill(Theme.paper))
            .overlay(alignment: .top) { Dashes().padding(.horizontal, 18) }
        }
        .compositingGroup()
        .shadow(color: .black.opacity(0.18), radius: 12, y: 5)
        .frame(maxWidth: 480)
        .frame(maxWidth: .infinity)
    }

    /// Title, shop and date on the stub, with the two holes the ticket machine punches.
    private func stub(_ s: DayEnd, _ w: DayEndWords) -> some View {
        VStack(spacing: 4) {
            Image(systemName: "storefront.fill")
                .font(.title.weight(.semibold))
                .foregroundStyle(Theme.accent)
                .padding(.bottom, 4)
                .accessibilityHidden(true)
            Text(verbatim: w.title).font(.title.weight(.heavy)).foregroundStyle(Theme.ink)
            Text(verbatim: model.shopLabel).font(.headline).foregroundStyle(Theme.ink)
            Text(verbatim: s.day?.formatted(.dateTime.weekday(.wide).day().month(.wide).locale(lang.locale)) ?? s.date)
                .font(.headline.weight(.medium))
                .foregroundStyle(Theme.inkSoft)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 20)
        .padding(.top, 30)
        .padding(.bottom, 20)
        .background(ReceiptStubShape().fill(Theme.paper))
        .overlay(alignment: .topLeading) {
            HStack(spacing: 14) {
                ForEach(0..<2, id: \.self) { _ in
                    Circle().fill(Theme.background).frame(width: 14, height: 14).overlay { Circle().strokeBorder(Theme.line, lineWidth: 1) }
                }
            }
            .padding(.top, 12)
            .padding(.leading, 16)
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    /// Credit given or money received: the arrow, the total in large type, the count, and the total as notes.
    private func sideLine(_ kind: EntryKind, label: String, side: DayEnd.Side) -> some View {
        let count = L10n.entries(side.count, lang)
        let say = "\(label) \(Money.inr(side.total)), \(count)"
        return Button {
            echo(say)
            model.path.append(.calendar)
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                rowLayout {
                    HStack(spacing: 12) {
                        Image(systemName: kind == .credit ? "arrow.right" : "arrow.left")
                            .font(.title3.weight(.heavy))
                            .foregroundStyle(Theme.color(for: kind))
                            .frame(width: 46, height: 46)
                            .background(Circle().fill(Theme.wash(for: kind)))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: label).font(.title3.weight(.bold)).foregroundStyle(Theme.ink)
                            Text(verbatim: count).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.inkSoft)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Text(verbatim: Money.inr(side.total))
                        .font(.system(size: sideAmount, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(Theme.color(for: kind))
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                        .layoutPriority(1)
                }
                if side.total > 0 { CashView(split: model.engine.split(side.total), scale: 0.6) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: say))
        .accessibilityHint(Text(verbatim: L10n.t(.calendar, lang)))
    }

    /// Which way the dues moved today, and by how much.
    private func net(_ s: DayEnd, _ w: DayEndWords) -> some View {
        let up = s.net > 0, down = s.net < 0
        let label = up ? w.up : down ? w.down : w.same
        let amount = Money.inr(abs(s.net))
        let say = up || down ? "\(label) \(amount)" : label
        return Button { echo(say) } label: {
            HStack(spacing: 10) {
                Image(systemName: up ? "arrow.up.right" : down ? "arrow.down.left" : "minus").font(.headline.weight(.heavy))
                Text(verbatim: label).font(.headline.weight(.bold))
                Spacer(minLength: 8)
                if up || down {
                    Text(verbatim: amount).font(.title2.weight(.heavy)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                }
            }
            .foregroundStyle(up ? Theme.credit : down ? Theme.payment : Theme.inkSoft)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(RoundedRectangle(cornerRadius: 14).fill(up ? Theme.creditWash : down ? Theme.paymentWash : Theme.background))
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: say))
    }

    /// The faces of everyone who paid today, with what they paid.
    private func payers(_ s: DayEnd, _ w: DayEndWords) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(verbatim: w.payers).font(.headline).foregroundStyle(Theme.inkSoft).accessibilityAddTraits(.isHeader)
            if s.payers.isEmpty {
                Text(verbatim: L10n.t(.deNoPay, lang)).font(.body.weight(.medium)).foregroundStyle(Theme.inkSoft)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: faceColumn), spacing: 8, alignment: .top)], alignment: .leading, spacing: 14) {
                    ForEach(s.payers) { payer($0) }
                    if s.payerCount > s.payers.count {
                        Text(verbatim: L10n.more(s.payerCount - s.payers.count, lang))
                            .font(.headline.weight(.bold))
                            .foregroundStyle(Theme.inkSoft)
                            .frame(maxWidth: .infinity, minHeight: 64)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func payer(_ p: DayEnd.Person) -> some View {
        let name = p.displayName(lang)
        let say = "\(name) \(Money.inr(p.amount))"
        return Button { open(p, say) } label: {
            VStack(spacing: 4) {
                face(p, size: 64)
                Text(verbatim: name.split(separator: " ").first.map(String.init) ?? name)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                Text(verbatim: Money.inr(p.amount))
                    .font(.headline.weight(.heavy))
                    .monospacedDigit()
                    .foregroundStyle(Theme.payment)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: say))
    }

    /// The (up to three) customers who took the most credit today, each with a bar against the biggest.
    private func takers(_ s: DayEnd, _ w: DayEndWords) -> some View {
        let most = max(s.takers.first?.amount ?? 0, 0.01)
        return VStack(alignment: .leading, spacing: 12) {
            Text(verbatim: w.takers).font(.headline).foregroundStyle(Theme.inkSoft).accessibilityAddTraits(.isHeader)
            if s.takers.isEmpty {
                Text(verbatim: L10n.t(.deNoCredit, lang)).font(.body.weight(.medium)).foregroundStyle(Theme.inkSoft)
            } else {
                ForEach(s.takers) { taker($0, share: $0.amount / most) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func taker(_ p: DayEnd.Person, share: Double) -> some View {
        let name = p.displayName(lang)
        let say = "\(name) \(Money.inr(p.amount))"
        return Button { open(p, say) } label: {
            HStack(spacing: 12) {
                face(p, size: 50)
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: name).font(.headline.weight(.bold)).foregroundStyle(Theme.ink).lineLimit(1)
                    GeometryReader { g in
                        Capsule().fill(Theme.credit).frame(width: max(8, g.size.width * min(1, share)), height: 8)
                    }
                    .frame(height: 8)
                    .accessibilityHidden(true)
                }
                Text(verbatim: Money.inr(p.amount))
                    .font(.title3.weight(.heavy))
                    .monospacedDigit()
                    .foregroundStyle(Theme.credit)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .layoutPriority(1)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: say))
    }

    /// Everything owed at the close, the largest number on the receipt.
    private func due(_ s: DayEnd, _ w: DayEndWords) -> some View {
        let say = "\(w.due) \(Money.inr(s.due)), \(s.dueCount) \(w.cust)"
        return Button {
            echo(say)
            model.path.append(.customers(byDue: true))
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: "\(w.due) · \(s.dueCount) \(w.cust)").font(.headline).foregroundStyle(Theme.inkSoft)
                Text(verbatim: Money.inr(s.due))
                    .font(.system(size: dueAmount, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                if s.due > 0 { CashView(split: model.engine.split(s.due), scale: 0.6) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PunchStyle())
        .accessibilityLabel(Text(verbatim: say))
        .accessibilityHint(Text(verbatim: L10n.t(.customers, lang)))
    }

    @ViewBuilder
    private func face(_ p: DayEnd.Person, size: CGFloat) -> some View {
        if let c = model.ledger.customer(id: p.id) {
            FaceView(customer: c, lang: lang, size: size)
        } else {
            FaceView(name: p.displayName(lang), no: p.no, size: size)
        }
    }

    // MARK: - Share and close

    private func actions(_ p: Printout) -> some View {
        VStack(spacing: 10) {
            pairLayout {
                ShareLink(item: p.shareText) {
                    Label(L10n.t(.share, lang), systemImage: "square.and.arrow.up").frame(maxWidth: .infinity).padding(.vertical, 14)
                }
                .buttonStyle(.bordered)
                if let wa = p.whatsapp {
                    Button { openURL(wa) } label: {
                        Label(L10n.t(.whatsapp, lang), systemImage: "message.fill").frame(maxWidth: .infinity).padding(.vertical, 14)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.payment)
                }
            }
            Button {
                model.play(.tick)
                model.path = []
            } label: {
                Label(L10n.t(.done, lang), systemImage: "checkmark").frame(maxWidth: .infinity).padding(.vertical, 16)
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.accent)
        }
        .font(.headline)
        .frame(maxWidth: 480)
    }

    // MARK: - Speaking

    /// The play button: always reads the summary out.
    private func hear(_ text: String) {
        model.hear(text, lang)
    }

    /// A touched line says what it is before it acts, as on the web, unless spoken replies are off or VoiceOver
    /// is already reading it.
    private func echo(_ text: String) {
        guard model.profile.speak, !voiceOver else { return }
        Task { await model.speaker.say(text, lang: lang) }
    }

    private func open(_ p: DayEnd.Person, _ say: String) {
        echo(say)
        if model.ledger.customer(id: p.id) != nil { model.path.append(.customer(p.id)) }
    }
}

// MARK: - Paper

/// The receipt's stub: rounded at the top, notched at the bottom corners where it tears from the body.
private struct ReceiptStubShape: Shape {
    var radius: CGFloat = 18
    var notch: CGFloat = 11

    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX, y: r.minY + radius))
        p.addArc(center: CGPoint(x: r.minX + radius, y: r.minY + radius), radius: radius, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
        p.addLine(to: CGPoint(x: r.maxX - radius, y: r.minY))
        p.addArc(center: CGPoint(x: r.maxX - radius, y: r.minY + radius), radius: radius, startAngle: .degrees(270), endAngle: .degrees(360), clockwise: false)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - notch))
        p.addArc(center: CGPoint(x: r.maxX, y: r.maxY), radius: notch, startAngle: .degrees(270), endAngle: .degrees(180), clockwise: true)
        p.addLine(to: CGPoint(x: r.minX + notch, y: r.maxY))
        p.addArc(center: CGPoint(x: r.minX, y: r.maxY), radius: notch, startAngle: .degrees(0), endAngle: .degrees(-90), clockwise: true)
        p.closeSubpath()
        return p
    }
}

/// The receipt's body: notched at the top corners under the stub, torn off in teeth at the bottom.
private struct ReceiptBodyShape: Shape {
    var notch: CGFloat = 11
    var tooth: CGFloat = 16

    func path(in r: CGRect) -> Path {
        var p = Path()
        let depth = tooth / 2
        p.move(to: CGPoint(x: r.minX, y: r.minY + notch))
        p.addArc(center: CGPoint(x: r.minX, y: r.minY), radius: notch, startAngle: .degrees(90), endAngle: .degrees(0), clockwise: true)
        p.addLine(to: CGPoint(x: r.maxX - notch, y: r.minY))
        p.addArc(center: CGPoint(x: r.maxX, y: r.minY), radius: notch, startAngle: .degrees(180), endAngle: .degrees(90), clockwise: true)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - depth))
        let teeth = max(1, Int(r.width / tooth))
        let step = r.width / CGFloat(teeth)
        for i in 0..<teeth {
            let x = r.maxX - CGFloat(i) * step
            p.addLine(to: CGPoint(x: x - step / 2, y: r.maxY))
            p.addLine(to: CGPoint(x: x - step, y: r.maxY - depth))
        }
        p.closeSubpath()
        return p
    }
}
