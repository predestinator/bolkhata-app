import Observation
import SwiftUI

/// The screen the server returns. Decisions picks which one; this view only draws it.
struct StudioSpec: Decodable, Equatable {
    var screen: String
    var lang: String
    var tone: String
    var title: String
    var subtitle: String
    var total: Double?
    var rows: [Row]
    var points: [Point]
    var fields: [Field]
    var remind: Remind?
    var note: String?
    var actions: [Action]
    var empty: String?
    var labels: [String: String]
    var chart: String

    struct Row: Decodable, Equatable {
        var name: String
        var qty: Double?
        var unit: String?
        var rate: Double?
        var amount: Double?
        var low: Bool
        var mark: String?
        enum CodingKeys: String, CodingKey { case name, qty, unit, rate, amount, low, mark }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = (try? c.decode(String.self, forKey: .name)) ?? ""
            qty = try? c.decode(Double.self, forKey: .qty)
            unit = try? c.decode(String.self, forKey: .unit)
            rate = try? c.decode(Double.self, forKey: .rate)
            amount = try? c.decode(Double.self, forKey: .amount)
            low = (try? c.decode(Bool.self, forKey: .low)) ?? false
            mark = try? c.decode(String.self, forKey: .mark)
        }
    }
    struct Point: Decodable, Equatable {
        var label: String
        var value: Double
        enum CodingKeys: String, CodingKey { case label, value }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            label = (try? c.decode(String.self, forKey: .label)) ?? ""
            value = (try? c.decode(Double.self, forKey: .value)) ?? 0
        }
    }
    struct Field: Decodable, Equatable, Identifiable {
        var id: String
        var label: String
        var kind: String
        var value: String
        enum CodingKeys: String, CodingKey { case id, label, kind, value }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = (try? c.decode(String.self, forKey: .id)) ?? "field"
            label = (try? c.decode(String.self, forKey: .label)) ?? ""
            kind = (try? c.decode(String.self, forKey: .kind)) ?? "text"
            value = (try? c.decode(String.self, forKey: .value)) ?? ""
        }
    }
    struct Remind: Decodable, Equatable {
        var who: String
        var amount: Double?
        var when: String
        enum CodingKeys: String, CodingKey { case who, amount, when }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            who = (try? c.decode(String.self, forKey: .who)) ?? ""
            amount = try? c.decode(Double.self, forKey: .amount)
            when = (try? c.decode(String.self, forKey: .when)) ?? ""
        }
    }
    struct Action: Decodable, Equatable, Identifiable {
        var id: String
        var label: String
        enum CodingKeys: String, CodingKey { case id, label }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = (try? c.decode(String.self, forKey: .id)) ?? "go"
            label = (try? c.decode(String.self, forKey: .label)) ?? ""
        }
    }

    enum CodingKeys: String, CodingKey {
        case screen, lang, tone, title, subtitle, total, rows, points, fields, remind, note, actions, empty, labels, chart
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        screen = (try? c.decode(String.self, forKey: .screen)) ?? "note"
        lang = (try? c.decode(String.self, forKey: .lang)) ?? "hi"
        tone = (try? c.decode(String.self, forKey: .tone)) ?? "paper"
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        subtitle = (try? c.decode(String.self, forKey: .subtitle)) ?? ""
        total = try? c.decode(Double.self, forKey: .total)
        rows = (try? c.decode([Row].self, forKey: .rows)) ?? []
        points = (try? c.decode([Point].self, forKey: .points)) ?? []
        fields = (try? c.decode([Field].self, forKey: .fields)) ?? []
        remind = try? c.decode(Remind.self, forKey: .remind)
        note = try? c.decode(String.self, forKey: .note)
        actions = (try? c.decode([Action].self, forKey: .actions)) ?? []
        empty = try? c.decode(String.self, forKey: .empty)
        labels = (try? c.decode([String: String].self, forKey: .labels)) ?? [:]
        chart = (try? c.decode(String.self, forKey: .chart)) ?? "bar"
    }

    func label(_ key: String, _ fallback: String) -> String { labels[key] ?? fallback }
}

@MainActor
@Observable
final class StudioModel {
    var spec: StudioSpec?
    var listening = false
    var heard = ""
    var typing = false
    var draft = ""
    var lang: Lang = .hi
    private let speech = SpeechService()
    private let server = Server()
    private var turn = 0

    var idle: String { lang == .mr ? "बोला" : lang == .en ? "Speak" : "बोलो" }

    func begin() async {
        guard !listening else { return }
        turn += 1
        let mine = turn
        listening = true
        heard = ""
        guard await speech.requestPermissions() else { listening = false; typing = true; return }
        guard mine == turn else { return }
        do {
            try await speech.start(lang: Lang.hearing(app: lang), contextual: [], record: true) { [weak self] text in
                self?.heard = text
            }
        } catch {
            listening = false
            typing = true
        }
        if mine != turn, speech.isListening { _ = await speech.stop() }
    }

    func end() async {
        guard listening || speech.isListening else { return }
        turn += 1
        listening = false
        let utterance = await speech.stop()
        var text = utterance.text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let audio = utterance.audio, !audio.isEmpty {
            if let heard = try? await server.listen(wav: audio, lang: "auto", keyterms: [], english: false) {
                let serverText = heard.text.trimmingCharacters(in: .whitespacesAndNewlines)
                if !serverText.isEmpty { text = serverText }
                if let code = heard.lang, let next = Lang(rawValue: code) { lang = next }
            }
        }
        guard !text.isEmpty else { return }
        heard = text
        await compose(text)
    }

    func submitTyped() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        draft = ""
        guard !text.isEmpty else { return }
        heard = text
        await compose(text)
    }

    func step(_ index: Int, by dir: Int) {
        guard var spec, spec.rows.indices.contains(index) else { return }
        let next = max(0, (spec.rows[index].qty ?? 0) + Double(dir))
        spec.rows[index].qty = next
        if let rate = spec.rows[index].rate { spec.rows[index].amount = (rate * next * 100).rounded() / 100 }
        spec.total = Self.sum(spec.rows)
        self.spec = spec
    }

    func togglePaid(_ index: Int) {
        guard var spec, spec.rows.indices.contains(index) else { return }
        spec.rows[index].mark = spec.rows[index].mark == "paid" ? nil : "paid"
        spec.total = Self.sum(spec.rows)
        self.spec = spec
    }

    func toggleLow(_ index: Int) {
        guard var spec, spec.rows.indices.contains(index) else { return }
        spec.rows[index].low.toggle()
        spec.tone = spec.rows.contains { $0.low } ? "alert" : "paper"
        self.spec = spec
    }

    private func compose(_ text: String) async {
        do {
            let data = try await server.composeScreen(text: text, lang: lang.rawValue, prior: priorJSON())
            guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let specObj = obj["spec"],
                  let specData = try? JSONSerialization.data(withJSONObject: specObj),
                  let decoded = try? JSONDecoder().decode(StudioSpec.self, from: specData)
            else { return }
            spec = decoded
            if let next = Lang(rawValue: decoded.lang) { lang = next }
        } catch {
            heard = text
        }
    }

    private func priorJSON() -> Data? {
        guard let spec else { return nil }
        let rows: [[String: Any]] = spec.rows.map { row in
            var d: [String: Any] = ["name": row.name, "low": row.low]
            if let qty = row.qty { d["qty"] = qty }
            if let unit = row.unit { d["unit"] = unit }
            if let rate = row.rate { d["rate"] = rate }
            if let amount = row.amount { d["amount"] = amount }
            if row.mark == "paid" { d["mark"] = "paid" }
            return d
        }
        let points: [[String: Any]] = spec.points.map { ["label": $0.label, "value": $0.value] }
        return try? JSONSerialization.data(withJSONObject: ["screen": spec.screen, "title": spec.title, "rows": rows, "points": points])
    }

    private static func sum(_ rows: [StudioSpec.Row]) -> Double? {
        let nums = rows.filter { $0.mark != "paid" }.compactMap(\.amount)
        return nums.isEmpty ? nil : (nums.reduce(0, +) * 100).rounded() / 100
    }
}

struct StudioView: View {
    @State private var model = StudioModel()
    @State private var pressedAt: Date?
    @State private var arm: Task<Void, Never>?

    var body: some View {
        ZStack(alignment: .bottom) {
            ScrollView {
                if let spec = model.spec {
                    StudioScreen(spec: spec, model: model)
                        .padding(.horizontal, 20)
                        .padding(.top, 28)
                        .padding(.bottom, 150)
                } else {
                    Text(verbatim: model.idle)
                        .font(.system(size: 64, weight: .semibold))
                        .tracking(-1.5)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 120)
                }
            }
            talk
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.background.ignoresSafeArea())
        .onAppear { RemoteLog.launch(business: "studio", lang: model.lang.rawValue, demo: nil) }
    }

    private var talk: some View {
        VStack(spacing: 8) {
            Text(verbatim: model.heard)
                .font(.subheadline)
                .foregroundStyle(Theme.inkSoft)
                .lineLimit(2)
                .frame(minHeight: 18)
            if model.typing {
                HStack {
                    TextField(model.idle, text: $model.draft)
                        .textFieldStyle(.roundedBorder)
                        .submitLabel(.go)
                        .onSubmit { Task { await model.submitTyped() } }
                    Button("OK") { Task { await model.submitTyped() } }
                        .buttonStyle(.borderedProminent)
                        .tint(Theme.accent)
                }
            }
            HStack(spacing: 16) {
                Button { model.typing.toggle() } label: {
                    Image(systemName: "keyboard")
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Type")
                Image(systemName: "mic.fill")
                    .font(.title2)
                    .foregroundStyle(Theme.onAccent)
                    .frame(width: 76, height: 76)
                    .background(model.listening ? Theme.accent : Theme.ink, in: Circle())
                    .contentShape(Circle())
                    .gesture(press)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityLabel("Talk")
                    .accessibilityAction {
                        Task { if model.listening { await model.end() } else { await model.begin() } }
                    }
            }
        }
        .padding(.horizontal, 20)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [Theme.background.opacity(0), Theme.background], startPoint: .top, endPoint: .center))
    }

    private var press: some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { _ in
                guard pressedAt == nil else { return }
                pressedAt = .now
                arm = Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(220))
                    guard !Task.isCancelled else { return }
                    await model.begin()
                }
            }
            .onEnded { _ in
                arm?.cancel()
                let short = pressedAt.map { Date.now.timeIntervalSince($0) < 0.22 } ?? true
                pressedAt = nil
                if model.listening { Task { await model.end() } }
                else if short { model.typing.toggle() }
            }
    }
}

private struct StudioScreen: View {
    var spec: StudioSpec
    var model: StudioModel

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(verbatim: spec.label("shop", "BolKhata"))
                .font(.caption.weight(.bold))
                .tracking(2)
                .textCase(.uppercase)
                .foregroundStyle(Theme.accent)
            Text(verbatim: spec.title)
                .font(.system(size: 44, weight: .semibold))
                .tracking(-1.2)
                .foregroundStyle(Theme.ink)
            if !spec.subtitle.isEmpty {
                Text(verbatim: spec.subtitle).foregroundStyle(Theme.inkSoft)
            }
            content
        }
        .padding(22)
        .frame(maxWidth: 440)
        .frame(maxWidth: .infinity)
        .background(Theme.paper, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(alignment: .leading) {
            RoundedRectangle(cornerRadius: 2).fill(stripe).frame(width: 4).padding(.vertical, 18)
        }
    }

    @ViewBuilder private var content: some View {
        switch spec.screen {
        case "bill": bill
        case "udhaar", "list": names
        case "stock": stock
        case "chart": chart
        case "form": form
        case "remind": reminder
        case "totals": tiles
        case "confirm": confirm
        default: Text(verbatim: spec.note ?? spec.empty ?? "").font(.title3)
        }
    }

    private var stripe: Color {
        switch spec.tone {
        case "due": Theme.credit
        case "paid": Theme.payment
        case "alert": Theme.accent
        default: .clear
        }
    }

    private var bill: some View {
        VStack(spacing: 14) {
            ForEach(spec.rows.indices, id: \.self) { i in
                let row = spec.rows[i]
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(verbatim: row.name).font(.title3.weight(.semibold))
                        Spacer()
                        Text(verbatim: rupee(row.amount)).font(.title3.weight(.semibold)).monospacedDigit()
                    }
                    HStack {
                        if let rate = row.rate, let qty = row.qty {
                            Text(verbatim: "\(rupee(rate)) × \(qtyText(row))").foregroundStyle(Theme.inkSoft).font(.subheadline)
                        }
                        Spacer()
                        HStack(spacing: 8) {
                            stepButton("–", i, -1)
                            Text(verbatim: qtyText(row)).monospacedDigit().frame(minWidth: 52)
                            stepButton("+", i, 1)
                        }
                    }
                }
                .padding(.bottom, 8)
                .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 1) }
            }
            total(spec.label("total", "Total"))
        }
    }

    private func stepButton(_ title: String, _ index: Int, _ dir: Int) -> some View {
        Button(title) { model.step(index, by: dir) }
            .buttonStyle(.bordered)
            .controlSize(.small)
    }

    private var names: some View {
        VStack(spacing: 0) {
            ForEach(spec.rows.indices, id: \.self) { i in
                let row = spec.rows[i]
                Button { model.togglePaid(i) } label: {
                    HStack {
                        Text(verbatim: row.name).font(.title2.weight(.semibold)).foregroundStyle(Theme.ink)
                        Spacer()
                        Text(verbatim: row.mark == "paid" ? spec.label("paid", "Paid") : rupee(row.amount))
                            .font(.title2.weight(.semibold)).monospacedDigit()
                            .foregroundStyle(row.mark == "paid" ? Theme.payment : Theme.ink)
                    }
                    .padding(.vertical, 14)
                }
                .buttonStyle(.plain)
                .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
            }
            total(spec.screen == "udhaar" ? spec.label("due", "Due") : spec.label("total", "Total"))
        }
    }

    private var stock: some View {
        VStack(spacing: 0) {
            ForEach(spec.rows.indices, id: \.self) { i in
                let row = spec.rows[i]
                Button { model.toggleLow(i) } label: {
                    HStack {
                        Text(verbatim: row.name).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
                        Spacer()
                        Text(verbatim: qtyText(row)).monospacedDigit().foregroundStyle(Theme.inkSoft)
                        if row.low {
                            Text(verbatim: spec.label("low", "Low"))
                                .font(.caption.weight(.bold)).textCase(.uppercase).foregroundStyle(Theme.accent)
                        }
                    }
                    .padding(.vertical, 14)
                }
                .buttonStyle(.plain)
            }
            if spec.rows.isEmpty, let empty = spec.empty { Text(verbatim: empty).foregroundStyle(Theme.inkSoft) }
        }
    }

    private var chart: some View {
        let maxV = max(spec.points.map(\.value).max() ?? 1, 1)
        return VStack(alignment: .leading, spacing: 8) {
            if spec.points.isEmpty {
                Text(verbatim: spec.empty ?? "").foregroundStyle(Theme.inkSoft)
            } else {
                HStack(alignment: .bottom, spacing: 8) {
                    ForEach(spec.points.indices, id: \.self) { i in
                        let p = spec.points[i]
                        VStack {
                            Spacer(minLength: 0)
                            RoundedRectangle(cornerRadius: 5)
                                .fill(p.value == maxV ? Theme.accent : Theme.ink)
                                .frame(height: max(6, CGFloat(p.value / maxV) * 140))
                            Text(verbatim: p.label).font(.caption).foregroundStyle(Theme.inkSoft)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                .frame(height: 180)
                total(spec.label("total", "Total"))
            }
        }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(spec.fields) { field in
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: field.label).font(.caption).textCase(.uppercase).foregroundStyle(Theme.inkSoft)
                    Text(verbatim: field.value.isEmpty ? " " : field.value)
                        .font(.title3)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.bottom, 6)
                        .overlay(alignment: .bottom) { Rectangle().fill(Theme.ink).frame(height: 1.5) }
                }
            }
            actionRow
        }
    }

    private var reminder: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: spec.remind?.who ?? "—").font(.title.weight(.semibold))
            Text(verbatim: rupee(spec.remind?.amount)).font(.system(size: 42, weight: .semibold)).monospacedDigit()
            Text(verbatim: spec.remind?.when ?? "").foregroundStyle(Theme.inkSoft)
            actionRow
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.background, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private var tiles: some View {
        VStack(spacing: 10) {
            ForEach(spec.rows.indices, id: \.self) { i in
                let row = spec.rows[i]
                HStack {
                    Text(verbatim: row.name).font(.caption).textCase(.uppercase)
                    Spacer()
                    Text(verbatim: rupee(row.amount)).font(.title.weight(.semibold)).monospacedDigit()
                }
                .padding(14)
                .background(row.amount == nil ? Theme.background : Theme.ink, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .foregroundStyle(row.amount == nil ? Theme.ink : Theme.onAccent)
            }
        }
    }

    private var confirm: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let note = spec.note { Text(verbatim: note).font(.title3) }
            actionRow
        }
    }

    private var actionRow: some View {
        HStack {
            ForEach(spec.actions) { action in
                Text(verbatim: action.label)
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                    .background(Theme.ink, in: Capsule())
                    .foregroundStyle(Theme.onAccent)
            }
        }
    }

    @ViewBuilder private func total(_ label: String) -> some View {
        if let total = spec.total {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: label).font(.caption).textCase(.uppercase).foregroundStyle(Theme.inkSoft)
                Spacer()
                Text(verbatim: rupee(total)).font(.system(size: 36, weight: .semibold)).monospacedDigit()
            }
        }
    }
}

private func qtyText(_ row: StudioSpec.Row) -> String {
    guard let qty = row.qty else { return "" }
    let q = qty.rounded() == qty ? String(Int(qty)) : String(qty)
    return row.unit.map { "\(q) \($0)" } ?? q
}

private func rupee(_ n: Double?) -> String {
    guard let n else { return "—" }
    let f = NumberFormatter()
    f.numberStyle = .decimal
    f.locale = Locale(identifier: "en_IN")
    f.maximumFractionDigits = n.rounded() == n ? 0 : 2
    let body = f.string(from: NSNumber(value: abs(n))) ?? String(abs(n))
    return (n < 0 ? "−" : "") + "₹" + body
}
