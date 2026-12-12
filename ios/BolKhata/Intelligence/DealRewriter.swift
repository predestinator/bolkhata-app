import Foundation
import FoundationModels

/// The ledger action the on-device model fills in for a sentence the rule engine could not read.
@Generable(description: "One ledger action said by a shop owner in India")
struct LedgerAction {
    @Guide(description: "credit: goods or money given on credit (udhaar) to a customer. payment: a customer paid money (jama). balance: asks how much a customer owes. register: add a new customer. remind: send a payment reminder. undo: remove the last entry. other: anything else.")
    var kind: LedgerKind
    @Guide(description: "The customer's name, written as in the customer list when it matches one. Empty if no name was said.")
    var customer: String
    @Guide(description: "The customer number if one was said, otherwise 0.")
    var number: Int
    @Guide(description: "Rupees as a number if an amount was said, otherwise 0.")
    var amount: Double
    @Guide(description: "What was given, in a few words. Empty if nothing was named.")
    var items: String
}

@Generable
enum LedgerKind {
    case credit, payment, balance, register, remind, undo, other
}

/// Apple Intelligence fallback, the same idea as src/ai.js: only for sentences the engine returns as unknown.
/// The model never writes to the ledger. It rewrites the sentence into the app's plain command form
/// ("Ramesh ko 120 rupaye udhaar"), which then goes through the same engine and the same confirm screen.
@MainActor
final class DealRewriter {
    static let instructions = """
    You read one sentence said by the owner of a small shop in India (Hindi, Marathi, English or a mix, in any script) \
    and return the ledger action. Never invent a name, number or amount that was not said.
    """

    enum State: Equatable {
        case available
        case notEnabled
        case notReady
        case notSupported
    }

    var state: State {
        let availability = SystemLanguageModel.default.availability
        if case .available = availability { return .available }
        if case .unavailable(.appleIntelligenceNotEnabled) = availability { return .notEnabled }
        if case .unavailable(.modelNotReady) = availability { return .notReady }
        return .notSupported
    }

    var isAvailable: Bool { SystemLanguageModel.default.isAvailable }

    /// Returns the sentence in command form, or nil (no model, timeout, nothing usable).
    func rewrite(_ sentence: String, customers: [EngineCustomer], timeout: Duration = .seconds(6)) async -> String? {
        guard isAvailable else { return nil }
        let list = customers.prefix(80).map { c in "\(c.no): \(c.name)" + (c.nameDev.map { " / \($0)" } ?? "") }.joined(separator: "\n")
        let prompt = "Customer list:\n\(list.isEmpty ? "(none)" : list)\n\nThe shop owner said: \"\(Self.clean(sentence, max: 300))\""
        let instructions = Self.instructions
        do {
            return try await withThrowingTaskGroup(of: String?.self) { group in
                group.addTask {
                    let session = LanguageModelSession(instructions: instructions)
                    let response = try await session.respond(to: prompt, generating: LedgerAction.self)
                    return DealRewriter.canonical(response.content)
                }
                group.addTask {
                    try await Task.sleep(for: timeout)
                    return nil
                }
                let first = try await group.next() ?? nil
                group.cancelAll()
                return first
            }
        } catch {
            return nil
        }
    }

    nonisolated static func clean(_ s: String, max: Int) -> String {
        let kept = s.unicodeScalars.map { scalar -> Character in
            let p = scalar.properties
            return p.isAlphabetic || p.numericType != nil || scalar == "." || p.generalCategory == .nonspacingMark || p.generalCategory == .spacingMark ? Character(scalar) : " "
        }
        return String(kept).split(whereSeparator: \.isWhitespace).joined(separator: " ").prefixString(max)
    }

    nonisolated static func canonical(_ a: LedgerAction) -> String? {
        canonical(kind: a.kind, customer: a.customer, number: a.number, amount: a.amount, items: a.items)
    }

    /// The model's fields as one sentence in the app's command form (ai.js canonical).
    nonisolated static func canonical(kind: LedgerKind, customer: String, number: Int, amount rupees: Double, items rawItems: String) -> String? {
        if case .undo = kind { return "undo" }
        let who: String
        if number > 0 && number < 1000 { who = "\(number) number" } else {
            who = clean(customer, max: 40).filter { !$0.isNumber }.trimmingCharacters(in: .whitespaces)
        }
        guard !who.isEmpty else { return nil }
        let amount = rupees > 0 ? Money.plainASCII((rupees * 100).rounded() / 100) : ""
        let items = clean(rawItems, max: 60)
        switch kind {
        case .credit: return [who, "ko", items, amount.isEmpty ? "" : "\(amount) rupaye", "udhaar"].filter { !$0.isEmpty }.joined(separator: " ")
        case .payment: return [who, "ne", amount.isEmpty ? "" : "\(amount) rupaye", "jama kiye"].filter { !$0.isEmpty }.joined(separator: " ")
        case .balance: return "\(who) ka kitna baaki"
        case .register: return "naya grahak \(who)"
        case .remind: return "\(who) ko yaad dilao"
        case .undo, .other: return nil
        }
    }
}

extension Money {
    /// "120" or "120.5", plain ASCII digits for the command form.
    static func plainASCII(_ v: Double) -> String {
        v == v.rounded() ? String(Int(v)) : String(v)
    }
}

extension String {
    func prefixString(_ n: Int) -> String { String(prefix(n)) }
}
