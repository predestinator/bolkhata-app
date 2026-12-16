import Observation
import SwiftData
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
    var blocks: [Block]
    var demo: Bool
    var act: Act?
    var customer: String?
    var entry: Entry?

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
        init(name: String, amount: Double?) {
            self.name = name
            self.qty = nil
            self.unit = nil
            self.rate = nil
            self.amount = amount
            self.low = false
            self.mark = nil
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
        init(label: String, value: Double) {
            self.label = label
            self.value = value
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

    struct Block: Decodable, Equatable {
        var k: String
        var title: String?
        var text: String?
        var label: String?
        var amount: Double?
        var who: String?
        var vpa: String?
        var demo: Bool?
        var show: Int?
        var shape: String?
        var items: [String]?
        var lines: [String]?
        var options: [String]?
        var rows: [Row]?
        var points: [Point]?
        var fields: [Field]?
        enum CodingKeys: String, CodingKey {
            case k, title, text, label, amount, who, vpa, demo, show, shape, items, lines, options, rows, points, fields
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            k = (try? c.decode(String.self, forKey: .k)) ?? ""
            title = try? c.decode(String.self, forKey: .title)
            text = try? c.decode(String.self, forKey: .text)
            label = try? c.decode(String.self, forKey: .label)
            amount = try? c.decode(Double.self, forKey: .amount)
            who = try? c.decode(String.self, forKey: .who)
            vpa = try? c.decode(String.self, forKey: .vpa)
            demo = try? c.decode(Bool.self, forKey: .demo)
            show = try? c.decode(Int.self, forKey: .show)
            shape = try? c.decode(String.self, forKey: .shape)
            items = try? c.decode([String].self, forKey: .items)
            lines = try? c.decode([String].self, forKey: .lines)
            options = try? c.decode([String].self, forKey: .options)
            rows = try? c.decode([Row].self, forKey: .rows)
            points = try? c.decode([Point].self, forKey: .points)
            fields = try? c.decode([Field].self, forKey: .fields)
        }
    }

    struct Entry: Decodable, Equatable {
        var name: String
        var amount: Double
        var type: String
        var before: Double?
        var after: Double?
        var saved: Bool
        enum CodingKeys: String, CodingKey { case name, amount, type, before, after }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = (try? c.decode(String.self, forKey: .name)) ?? ""
            amount = (try? c.decode(Double.self, forKey: .amount)) ?? 0
            type = (try? c.decode(String.self, forKey: .type)) ?? "credit"
            before = try? c.decode(Double.self, forKey: .before)
            after = try? c.decode(Double.self, forKey: .after)
            saved = false
        }
    }

    struct Act: Decodable, Equatable {
        var kind: String
        var steps: [String]
        var at: Int
        var hold: Int
        var who: String
        var amount: Double?
        var wait: Bool
        enum CodingKeys: String, CodingKey { case kind, steps, at, hold, who, amount }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            kind = (try? c.decode(String.self, forKey: .kind)) ?? ""
            steps = (try? c.decode([String].self, forKey: .steps)) ?? []
            at = (try? c.decode(Int.self, forKey: .at)) ?? 0
            hold = (try? c.decode(Int.self, forKey: .hold)) ?? 0
            who = (try? c.decode(String.self, forKey: .who)) ?? ""
            amount = try? c.decode(Double.self, forKey: .amount)
            wait = false
        }
    }

    enum CodingKeys: String, CodingKey {
        case screen, lang, tone, title, subtitle, total, rows, points, fields, remind, note, actions, empty, labels, chart, blocks, demo, act, customer, entry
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
        blocks = (try? c.decode([Block].self, forKey: .blocks)) ?? []
        demo = (try? c.decode(Bool.self, forKey: .demo)) ?? false
        act = try? c.decode(Act.self, forKey: .act)
        customer = try? c.decode(String.self, forKey: .customer)
        entry = try? c.decode(Entry.self, forKey: .entry)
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
    private var container: ModelContainer?
    private var ledger: Ledger?
    private var playTask: Task<Void, Never>?
    private var waiting = false
    private var held: StudioSpec?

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
        if answerHeld(text) { return }
        await compose(text)
    }

    func submitTyped() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        draft = ""
        guard !text.isEmpty else { return }
        heard = text
        if answerHeld(text) { return }
        await compose(text)
    }

    private func answerHeld(_ text: String) -> Bool {
        guard waiting else { return false }
        let word = text.lowercased().split(whereSeparator: \.isWhitespace).first.map(String.init) ?? ""
        let yes: Set = ["yes", "haan", "han", "ha", "ho", "ok", "okay", "theek", "thik", "हाँ", "हां", "हो", "ठीक"]
        let no: Set = ["no", "nahi", "nahin", "cancel", "नहीं", "नाही", "रद्द"]
        if yes.contains(word) { confirmHeld(); return true }
        if no.contains(word) { waiting = false; held = nil; playTask?.cancel(); spec = nil; return true }
        waiting = false
        held = nil
        return false
    }

    private func startPlay(_ incoming: StudioSpec) {
        playTask?.cancel()
        waiting = false
        held = nil
        spec = incoming
        guard let act = incoming.act, !act.steps.isEmpty else { return }
        playTask = Task { [weak self] in
            var at = 0
            while !Task.isCancelled {
                var next = incoming
                next.act?.at = at
                self?.spec = next
                if at == act.hold {
                    self?.waiting = true
                    self?.held = next
                    return
                }
                if at >= act.steps.count - 1 { return }
                try? await Task.sleep(for: .milliseconds(700))
                if Task.isCancelled { return }
                at += 1
            }
        }
    }

    private func confirmHeld() {
        guard waiting, var next = held else { return }
        waiting = false
        held = nil
        writeAct(&next)
        next.act?.at = max(0, (next.act?.steps.count ?? 1) - 1)
        spec = next
    }

    private func writeAct(_ spec: inout StudioSpec) {
        guard let act = spec.act, act.kind != "bill", let ledger else { return }
        let name = act.who.isEmpty ? (act.kind == "order" ? "Counter" : "Supplier") : act.who
        let person = match(name, ledger.customers()) ?? (try? ledger.addCustomer(name: name, nameDev: nil, phone: "", lang: lang))
        guard let person, let amount = act.amount, amount > 0 else { return }
        if act.kind == "order" {
            ledger.addEntry(customer: person, kind: .credit, amount: amount, items: [], note: "demo order", raw: "", cat: "other")
            ledger.addEntry(customer: person, kind: .payment, amount: amount, items: [], note: "demo order", raw: "", cat: "other")
        } else {
            ledger.addEntry(customer: person, kind: .payment, amount: amount, items: [], note: "demo payment", raw: "", cat: "other")
        }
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
                  var decoded = try? JSONDecoder().decode(StudioSpec.self, from: specData)
            else { return }
            fill(&decoded)
            if let next = Lang(rawValue: decoded.lang) { lang = next }
            startPlay(decoded)
        } catch {
            heard = text
        }
    }

    func openBook() {
        if ledger != nil { return }
        do {
            let schema = bolKhataSchema()
            let box = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema))
            container = box
            let book = Ledger(context: box.mainContext)
            if book.customers().isEmpty, let engine = try? Engine() { book.seedDemo(engine: engine) }
            ensureSita(book)
            ledger = book
        } catch {
            ledger = nil
        }
    }

    private func ensureSita(_ book: Ledger) {
        let people = book.customers()
        let seeded = !people.isEmpty && people.allSatisfy { person in
            let s = person.id
            return s.hasPrefix("c") && s.count <= 3 && s.dropFirst().allSatisfy(\.isNumber)
        }
        let hasSita = people.contains { $0.name.lowercased().hasPrefix("sita") || ($0.nameDev ?? "").contains("सीता") }
        guard seeded, !hasSita, let c = try? book.addCustomer(name: "Sita More", nameDev: "सीता मोरे", phone: "9800000008", lang: .mr) else { return }
        book.addEntry(customer: c, kind: .credit, amount: 450, items: [], note: "", raw: "", cat: "other")
    }

    private func fill(_ spec: inout StudioSpec) {
        guard let ledger else { return }
        let people = ledger.customers()
        let now = Date()
        if let entry = spec.entry, entry.amount > 0, !entry.saved {
            let person = match(entry.name, people)
            let before = ((person?.balance ?? 0) * 100).rounded() / 100
            let delta = entry.type == "payment" ? -entry.amount : entry.amount
            let after = ((before + delta) * 100).rounded() / 100
            spec.entry?.before = before
            spec.entry?.after = after
            spec.subtitle = "₹\(Self.plain(before)) → ₹\(Self.plain(after))"
            spec.total = after
            let spoken = Lang(rawValue: spec.lang) ?? lang
            if spec.rows.isEmpty {
                spec.rows = [StudioSpec.Row(name: person?.displayName(spoken) ?? entry.name, amount: entry.amount)]
            }
            for i in spec.rows.indices {
                guard let c = match(spec.rows[i].name, people) else { continue }
                if person?.id == c.id, spec.rows[i].amount != nil { continue }
                spec.rows[i].amount = (c.balance * 100).rounded() / 100
            }
            let who = person ?? (try? ledger.addCustomer(name: entry.name, nameDev: nil, phone: "", lang: spoken))
            if let who {
                ledger.addEntry(customer: who, kind: entry.type == "payment" ? .payment : .credit, amount: entry.amount, items: [], note: entry.type == "payment" ? "payment" : "udhaar", raw: "", cat: "other")
            }
            for i in spec.blocks.indices where spec.blocks[i].k == "sum" { spec.blocks[i].amount = spec.total }
            spec.entry?.saved = true
        } else if spec.screen == "udhaar" || spec.screen == "list" {
            if spec.rows.isEmpty {
                spec.rows = ledger.dues().prefix(12).map { pair in
                    StudioSpec.Row(name: pair.0.displayName(Lang(rawValue: spec.lang) ?? lang), amount: (pair.1 * 100).rounded() / 100)
                }
            } else {
                for i in spec.rows.indices {
                    if let c = match(spec.rows[i].name, people) { spec.rows[i].amount = (c.balance * 100).rounded() / 100 }
                }
            }
            let nums = spec.rows.filter { $0.mark != "paid" }.compactMap(\.amount)
            spec.total = nums.isEmpty ? nil : (nums.reduce(0, +) * 100).rounded() / 100
        } else if spec.act?.kind == "bill", let who = spec.customer, spec.rows.isEmpty, let c = match(who, people) {
            let spoken = Lang(rawValue: spec.lang) ?? lang
            let due = (c.balance * 100).rounded() / 100
            spec.rows = [StudioSpec.Row(name: c.displayName(spoken), amount: due)]
            spec.total = due
        } else if spec.screen == "totals", !ledger.entries().isEmpty {
            let asked = spec.rows.firstIndex { $0.amount != nil } ?? 0
            for (i, kind) in ["today", "week", "month"].enumerated() where spec.rows.indices.contains(i) {
                let span = span(kind, now)
                spec.rows[i].amount = (ledger.totals(from: span.0, to: span.1).credit * 100).rounded() / 100
            }
            spec.total = spec.rows.indices.contains(asked) ? spec.rows[asked].amount : spec.rows.first?.amount
        } else if spec.screen == "chart", spec.points.isEmpty, !ledger.entries().isEmpty {
            let names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            let cal = Calendar.current
            var points: [StudioSpec.Point] = []
            for d in stride(from: 6, through: 0, by: -1) {
                let day = cal.startOfDay(for: cal.date(byAdding: .day, value: -d, to: now) ?? now)
                let to = cal.date(byAdding: .day, value: 1, to: day) ?? day
                let credit = ledger.totals(from: day, to: to).credit
                let idx = cal.component(.weekday, from: day) - 1
                points.append(StudioSpec.Point(label: names[idx], value: (credit * 100).rounded() / 100))
            }
            spec.points = points
            spec.total = (points.map(\.value).reduce(0, +) * 100).rounded() / 100
        }
    }

    private func match(_ said: String, _ people: [Customer]) -> Customer? {
        let want = said.split(whereSeparator: \.isWhitespace).first.map { $0.lowercased() } ?? said.lowercased()
        guard want.count >= 2 else { return nil }
        return people.first { c in
            let names = [c.name, c.nameDev ?? ""].flatMap { $0.split(whereSeparator: \.isWhitespace).map { String($0).lowercased() } }
            return names.contains(want) || names.contains { $0.hasPrefix(want) || want.hasPrefix($0) }
        }
    }

    private func span(_ kind: String, _ now: Date) -> (Date, Date) {
        let cal = Calendar.current
        let start = cal.startOfDay(for: now)
        if kind == "week" {
            let weekday = cal.component(.weekday, from: start)
            let from = cal.date(byAdding: .day, value: -((weekday + 5) % 7), to: start) ?? start
            return (from, cal.date(byAdding: .day, value: 7, to: from) ?? from)
        }
        if kind == "month" {
            let parts = cal.dateComponents([.year, .month], from: start)
            let from = cal.date(from: parts) ?? start
            return (from, cal.date(byAdding: .month, value: 1, to: from) ?? from)
        }
        return (start, cal.date(byAdding: .day, value: 1, to: start) ?? start)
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

    private static func plain(_ n: Double) -> String {
        let rounded = (n * 100).rounded() / 100
        if rounded == rounded.rounded() { return String(Int(rounded)) }
        return String(format: "%.2f", rounded)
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
        .onAppear {
            model.openBook()
            RemoteLog.launch(business: "studio", lang: model.lang.rawValue, demo: nil)
        }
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
            HStack {
                Text(verbatim: spec.label("shop", "BolKhata"))
                    .font(.caption.weight(.bold))
                    .tracking(2)
                    .textCase(.uppercase)
                    .foregroundStyle(Theme.accent)
                if spec.demo {
                    Text(verbatim: spec.label("demo", "Demo"))
                        .font(.caption.weight(.bold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Theme.accent, in: Capsule())
                        .foregroundStyle(Theme.onAccent)
                }
            }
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
        if !spec.blocks.isEmpty {
            blocks
        } else {
            classic
        }
    }

    private var blocks: some View {
        let at = spec.act?.at ?? 99
        return VStack(alignment: .leading, spacing: 16) {
            ForEach(spec.blocks.indices, id: \.self) { i in
                let block = spec.blocks[i]
                if (block.show ?? 0) <= at { blockLine(block) }
            }
        }
    }

    @ViewBuilder private func blockLine(_ block: StudioSpec.Block) -> some View {
        switch block.k {
        case "steps":
            HStack(spacing: 8) {
                ForEach(Array((block.items ?? []).enumerated()), id: \.offset) { i, label in
                    Text(verbatim: label)
                        .font(.caption.weight(.bold))
                        .foregroundStyle(i == (spec.act?.at ?? 0) ? Theme.onAccent : Theme.ink)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(i == (spec.act?.at ?? 0) ? Theme.ink : Theme.background, in: Capsule())
                }
            }
        case "items", "cart", "list":
            VStack(spacing: 8) {
                ForEach(Array((block.rows ?? spec.rows).enumerated()), id: \.offset) { _, row in
                    HStack {
                        Text(verbatim: row.name).font(.title3.weight(.semibold))
                        Spacer()
                        Text(verbatim: rupee(row.amount)).font(.title3.weight(.semibold)).monospacedDigit()
                    }
                }
            }
        case "sum", "pay", "receipt":
            VStack(alignment: .leading, spacing: 6) {
                if let text = block.text, !text.isEmpty { Text(verbatim: text).foregroundStyle(Theme.inkSoft) }
                HStack {
                    Text(verbatim: block.label ?? block.title ?? spec.label("total", "Total"))
                    Spacer()
                    Text(verbatim: rupee(block.amount ?? spec.total)).font(.title.weight(.semibold)).monospacedDigit()
                }
                if let who = block.who, !who.isEmpty { Text(verbatim: who).foregroundStyle(Theme.inkSoft) }
                if block.demo == true { Text(verbatim: spec.label("demo", "Demo")).font(.caption.weight(.bold)).foregroundStyle(Theme.accent) }
            }
        case "chips":
            HStack(spacing: 8) {
                ForEach(block.options ?? [], id: \.self) { option in
                    Text(verbatim: option).font(.subheadline.weight(.semibold)).padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Theme.background, in: Capsule())
                }
            }
        case "fields":
            VStack(alignment: .leading, spacing: 10) {
                ForEach(block.fields ?? []) { field in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: field.label).font(.caption).foregroundStyle(Theme.inkSoft)
                        Text(verbatim: field.value.isEmpty ? " " : field.value).font(.title3)
                    }
                }
            }
        case "address", "when", "confirm":
            VStack(alignment: .leading, spacing: 4) {
                if let title = block.title { Text(verbatim: title).font(.caption).foregroundStyle(Theme.inkSoft) }
                Text(verbatim: block.text ?? block.lines?.joined(separator: "\n") ?? "").font(.title3)
            }
        case "chart":
            chart
        default:
            if let text = block.text { Text(verbatim: text).font(.title3) }
        }
    }

    @ViewBuilder private var classic: some View {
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
            Text(verbatim: spec.note ?? spec.remind?.who ?? "—").font(.title.weight(.semibold))
            if let amount = spec.remind?.amount {
                Text(verbatim: rupee(amount)).font(.system(size: 42, weight: .semibold)).monospacedDigit()
            }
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
