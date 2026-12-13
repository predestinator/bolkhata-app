import Foundation
import os

private let accuracyLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "accuracy")

/// The server's reading of a sentence (POST /api/parse), ready for the pipeline: the command it stands for, and for a
/// restaurant the dishes.
struct AIReading {
    var command: Command
    var lines: [ParsedOrder.Line]
}

// Accuracy (docs/CONTRACTS-v8.md): the rules read the sentence first. When their reading is not complete and firm, or
// the AI listener and the phone heard different names or numbers, the server reads it too, and its reading is used
// when it is surer (ParseMerge). Offline, or when the server cannot, the rules' reading stands.
extension AppModel {
    /// The server's reading of a finished sentence when it is surer than the rules', else nil.
    /// - text: the sentence as the pipeline reads it (the AI listener's words, or their English when only that reads).
    /// - heardAs: the words as spoken, when `text` is their English.
    /// - onDevice: the phone's own words for the same sentence (the preview).
    /// - aiText: the AI listener's words, when it answered.
    func aiReading(_ text: String, heardAs: String?, onDevice: String, aiText: String?, english: String?, hints: Hints,
                   replyIn: Lang?) async -> AIReading? {
        guard isOnline, server.parseReady else { return nil }
        // A short reply to the card on screen is the rules' to read.
        if confirmation != nil || pendingOrder != nil, CardWords.reply(heardAs ?? text) != nil { return nil }
        syncBook()
        // A bare answer the rules can already put on a card that asked who or how much.
        if case .entry(let d)? = confirmation, d.amount == nil || (d.customerId == nil && d.newName == nil) {
            let p = engine.parse(text)
            if p?.amount != nil || p?.customer?.isNew == false { return nil }
        }
        let cmd = engine.interpret(text, uiLang: lang, hints: hints, restaurant: isRestaurant)
        let rules = rulesReading(text, cmd: cmd, hints: hints)
        var disagree = false
        let phone = onDevice.trimmingCharacters(in: .whitespacesAndNewlines)
        if let aiText, !phone.isEmpty, phone != aiText {
            let a = engine.sense(phone, uiLang: lang), b = engine.sense(aiText, uiLang: lang)
            disagree = ParseMerge.disagree(ParseMerge.Glance(customerId: a.customer?.id, amount: a.amount),
                                           ParseMerge.Glance(customerId: b.customer?.id, amount: b.amount))
        }
        guard ParseMerge.shouldAsk(rules, disagree: disagree, words: SpokenText.words(text).count) else { return nil }
        let said = heardAs ?? text
        let l = replyIn ?? cmd.lang
        let body = ParseRequest(
            text: said, english: english ?? (heardAs != nil ? text : nil), lang: l, business: profile.businessKind,
            customers: ledger.customers().prefix(ParseRequest.maxCustomers).map { ParseRequest.Person(id: $0.id, name: $0.name, nameDev: $0.nameDev, no: $0.no) },
            menu: menu.prefix(ParseRequest.maxMenu).map { ParseRequest.Dish(id: $0.id, name: $0.title(.en)) })
        let reply: ParseReading
        do {
            reply = try await server.parse(body)
        } catch {
            blog("error.accuracy", .error, ["error": "\(error)"])
            accuracyLog.info("no reading from the server, the rules' stands: \(error.localizedDescription, privacy: .public)")
            return nil
        }
        let known = customerIds
        let dishes = Set(menu.map(\.id))
        let mine = ParseMerge.confidence(rules, disagree: disagree)
        guard let won = ParseMerge.pick(rules: mine, ai: reply, knows: { known.contains($0) }, menu: dishes) else { return nil }
        let theirs = won.confidence
        accuracyLog.info("the server's reading is surer: \(theirs, privacy: .public) over \(mine, privacy: .public)")
        return AIReading(command: command(from: won, heardAs: said, lang: l, hints: hints), lines: won.lines)
    }

    /// The rules' reading in brief: complete (who and how much, dishes, a name) and firm (the kind said in words).
    func rulesReading(_ text: String, cmd: Command, hints: Hints) -> ParseMerge.Rules {
        switch cmd.intent {
        case .entry:
            let who = cmd.customer != nil || !(cmd.guessName ?? "").isEmpty || hints.customerId != nil
            let amount = (cmd.amount ?? hints.amount ?? 0) > 0
            let firm = engine.sense(text, uiLang: lang, hints: hints, restaurant: isRestaurant).firm || hints.kind != nil
            return ParseMerge.Rules(intent: .entry, complete: who && amount, firm: firm)
        case .order:
            let r = orderReading(text, hints: hints)
            return ParseMerge.Rules(intent: .order, complete: !r.lines.isEmpty, firm: r.vague.isEmpty)
        case .register:
            let named = !(cmd.name ?? "").isEmpty || !(cmd.nameDev ?? "").isEmpty
            return ParseMerge.Rules(intent: .register, complete: named, firm: named)
        case .unknown where isRestaurant:
            // Dishes heard though the sentence reads as nothing else: an order.
            let r = orderReading(text, hints: hints)
            guard !r.lines.isEmpty else { return ParseMerge.Rules(intent: .unknown, complete: false, firm: false) }
            return ParseMerge.Rules(intent: .order, complete: true, firm: r.vague.isEmpty)
        default:
            return ParseMerge.Rules(intent: cmd.intent, complete: cmd.intent != .unknown, firm: cmd.intent != .unknown)
        }
    }

    /// The server's reading as the command the pipeline acts on. Pinned chips fill what it left out.
    func command(from r: ParseReading, heardAs: String, lang l: Lang, hints: Hints) -> Command {
        var c = Command(intent: r.intent, raw: heardAs, lang: l)
        if let id = r.customerId ?? hints.customerId, let known = ledger.customer(id: id) { c.customer = known.engine }
        if c.customer == nil, let name = r.newName {
            c.guessName = name
            if engine.hasDevanagari(name) { c.guessDev = name }
        }
        c.type = r.kind ?? hints.kind.flatMap { EntryKind(rawValue: $0) } ?? (r.intent == .entry ? .credit : nil)
        c.amount = r.amount ?? hints.amount
        c.items = r.items.isEmpty ? nil : r.items
        c.period = r.period
        switch r.intent {
        case .register:
            let name = r.newName ?? ""
            if engine.hasDevanagari(name) {
                c.name = engine.latinName(name)
                c.nameDev = name
            } else {
                c.name = name
            }
            if let amount = r.amount, amount > 0 {
                c.entry = RegisterEntry(type: r.kind ?? .credit, amount: amount, items: r.items.isEmpty ? nil : r.items, raw: heardAs)
            }
        case .question:
            c.text = heardAs
        default:
            break
        }
        return c
    }
}
