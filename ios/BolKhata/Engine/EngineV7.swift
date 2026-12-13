import Foundation

// The v7 engine surface (docs/CONTRACTS-v7.md): the context for a question to the AI. The shared engine builds it
// (src/context.js askContext), so the phone and the web send the server the same thing.

extension Engine {
    /// `askContext(state, { now, question, lang })`: the shop's own numbers for one question, as a JSON object of at most
    /// 6 KB (totals for today, the week and the month, the biggest dues, the customers named in the question with their
    /// last entries, today's orders and the menu for a restaurant). Never phone numbers, UPI IDs or photos. Customers,
    /// entries and the menu are the ones last given to `setCustomers` and `useBook` (call `syncBook` first). nil when
    /// the engine fails or returns something that is not an object.
    func askContext(question: String, lang: Lang, shop: String, business: Business, orders: [Order], now: Date = .now) -> Data? {
        let state: [String: Any] = [
            "customers": "$customers", "entries": "$entries", "menu": "$menu",
            "orders": orders.map(\.json), "settings": ["shop": shop, "business": business.rawValue],
        ]
        let opts: [String: Any] = ["now": now.timeIntervalSince1970 * 1000, "question": question, "lang": lang.rawValue]
        guard let data = try? raw("askContext", [state, opts], book: true),
              (try? JSONSerialization.jsonObject(with: data)) is [String: Any]
        else { return nil }
        return data
    }
}
