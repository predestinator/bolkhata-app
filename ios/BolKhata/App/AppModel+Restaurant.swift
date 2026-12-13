import Foundation

// Restaurant mode on the counter (src/app.js takeOrder, wireOrder, openDish, setBusiness): spoken orders fill an order
// ticket that is paid in cash or by UPI, put on a customer's khata, or held for a table; the menu is edited by touch.

extension AppModel {
    var isRestaurant: Bool { profile.businessKind == .restaurant }

    func menuItem(_ id: String) -> MenuItem? { menu.first { $0.id == id } }
    func order(_ id: String) -> Order? { orders.first { $0.id == id } }

    /// A dish's name in the app's language (the engine's itemName), else its id.
    func dishName(_ id: String) -> String {
        if dishNames?.lang != lang || dishNames?.version != menuVersion {
            syncBook()
            dishNames = (lang, menuVersion, engine.itemNames(lang))
        }
        return dishNames?.names[id] ?? menuItem(id)?.title(lang) ?? id
    }

    /// Today's orders, newest first.
    func todaysOrders(now: Date = .now) -> [Order] { OrderBook.on(now, in: orders) }

    func orderNumber(_ o: Order) -> Int { OrderBook.number(of: o, in: orders) }

    /// Stores one order (new or changed).
    func store(_ o: Order) {
        if let i = orders.firstIndex(where: { $0.id == o.id }) { orders[i] = o } else { orders.append(o) }
        ledger.save(order: o)
    }

    /// Stores the whole menu.
    func setMenu(_ items: [MenuItem]) {
        menu = items
        menuVersion += 1
        ledger.replaceMenu(items)
        syncBook()
    }

    // MARK: - Reading an order

    /// parseOrder's reading with the dishes the owner pinned added (orderOf in src/app.js).
    func orderReading(_ text: String, hints: Hints) -> ParsedOrder {
        syncBook()
        let reading = text.isEmpty ? ParsedOrder() : engine.parseOrder(text, lang: lang)
        return reading.adding(hints)
    }

    /// The order taking shape while it is spoken, at menu prices; nil when no dish was heard yet.
    func liveOrderReading(_ text: String, hints: Hints) -> LiveOrder? {
        let lines = orderReading(text, hints: hints).lines.compactMap { l in
            menuItem(l.itemId).map { OrderLine(itemId: l.itemId, qty: l.qty, price: $0.price) }
        }
        guard !lines.isEmpty else { return nil }
        return LiveOrder(lines: lines, total: engine.orderTotal(lines) ?? OrderBook.linesTotal(lines))
    }

    /// The open order a spoken order goes onto: the one on screen, else (hands-free) the one being taken; nil for a new one.
    func targetOrder() -> Order? {
        if case .order(let id)? = path.last, let here = order(id), here.status == .open, here.id != closedOrder { return here }
        if let id = capture, let o = order(id), o.status == .open { return o }
        return nil
    }

    /// A spoken sentence that is about an order: dishes, a vague ask, a table, or "bas". Returns false when it is not
    /// one, so it is read as a khata command instead. Hands-free: while the order is not closed with "bas", the app
    /// listens again for the next dish (when "listen again" is on). `stayHome`: taken from the home screen's card, which
    /// already read it back; the order is stored without opening its page (unless a vague ask needs the page's cards).
    func takeOrder(_ text: String, reading: ParsedOrder, heardAs: String?, lang l: Lang, stayHome: Bool = false) async -> Bool {
        let lines = reading.lines.filter { menuItem($0.itemId) != nil }
        var target = targetOrder()
        if lines.isEmpty && reading.vague.isEmpty && !(target != nil && (reading.done || reading.table != nil)) { return false }
        if target == nil {
            target = OrderBook.new(table: reading.table)
            closedOrder = nil
        }
        guard var o = target else { return false }
        if let table = reading.table { OrderBook.setTable(table, on: &o) }
        OrderBook.add(lines.map { ($0.itemId, $0.qty) }, to: &o, menu: menu)
        if !reading.vague.isEmpty {
            // The card says what was asked: the owner's words when there was one ask ("kuch meetha"), else the taste read.
            vague = reading.vague.map { v in
                VagueAsk(want: reading.vague.count == 1 ? (heardAs ?? text) : v.want,
                         suggestions: v.suggestions.isEmpty ? engine.suggestFromMenu(v.want, lang: l, limit: 4) : v.suggestions)
            }.filter { !$0.suggestions.isEmpty }
            vagueOrderId = o.id
        }
        if reading.done { capture = nil; closedOrder = o.id } else { capture = o.id }
        store(o)
        play(.tick)
        sense = nil
        liveOrder = nil
        liveText = heardAs ?? text
        if listening == .thinking { listening = .idle }
        if stayHome && reading.vague.isEmpty { return true }
        if path.last != .order(o.id) { path = [.order(o.id)] }
        if stayHome { return true }
        var said: [String] = []
        if !lines.isEmpty { said.append(lines.map { "\(Money.plain($0.qty)) \(dishName($0.itemId))" }.joined(separator: ", ")) }
        if let first = vague.first, !reading.vague.isEmpty { said.append(first.suggestions.prefix(3).map { dishName($0) }.joined(separator: ", ") + "?") }
        else if reading.table != nil, let t = o.table { said.append("\(L10n.t(.table, l)) \(t)") }
        if o.total > 0 && (!lines.isEmpty || reading.done) { said.append("\(L10n.t(.total, l)) \(Money.inr(o.total))") }
        if !said.isEmpty && profile.speak && !quiet { await speakOut(said.joined(separator: ". "), l) }
        var stillOnIt = false
        if case .order(let id)? = path.last, id == o.id { stillOnIt = true }
        if !reading.done && stillOnIt && profile.autoListen && !quiet && listening == .idle && confirmation == nil {
            await startListeningForOrder()
        }
        return true
    }

    // MARK: - The order screen

    func changeQty(orderId: String, itemId: String, by delta: Double) {
        guard var o = order(orderId) else { return }
        let now = o.lines.first { $0.itemId == itemId }?.qty ?? 0
        OrderBook.setQty(now + delta, of: itemId, on: &o, menu: menu)
        play(.tick)
        store(o)
    }

    /// A dish from a vague-ask card or the menu picker: one more on the order; that ask is answered.
    func addDish(orderId: String, itemId: String) {
        guard var o = order(orderId) else { return }
        OrderBook.add([(itemId, 1)], to: &o, menu: menu)
        vague = vague.filter { !$0.suggestions.contains(itemId) }
        play(.tick)
        store(o)
    }

    func setTable(orderId: String, _ table: Int) {
        guard var o = order(orderId) else { return }
        OrderBook.setTable(table, on: &o)
        play(.tick)
        store(o)
    }

    /// Paid at the counter: "cash" or "upi". Back to the counter, the takings said aloud.
    func settle(orderId: String, by how: String) {
        guard var o = order(orderId), OrderBook.pay(&o, by: how) else { return }
        store(o)
        play(.ok)
        vague = []
        capture = nil
        closedOrder = nil
        path = []
        show("\(t(.paymentLong)) · \(Money.inr(o.total))", lang)
    }

    /// Puts the order on a customer's khata: one credit entry for its total, the dishes as its items, category meal.
    func putOnKhata(orderId: String, customerId: String) async {
        guard var o = order(orderId), OrderBook.canKhata(o), let c = ledger.customer(id: customerId) else { return }
        let items = o.lines.map { Item(key: $0.itemId, name: dishName($0.itemId), qty: $0.qty, unit: "pc") }
        let note = OrderBook.summary(o) { dishName($0) }
        let e = ledger.addEntry(customer: c, kind: .credit, amount: o.total, items: items, note: note, raw: "", cat: "meal", orderId: o.id)
        o.status = .khata
        o.customerId = c.id
        o.entryId = e.id
        store(o)
        pushUndo(UndoRecord(entryIds: [e.id], customerId: nil, orderId: o.id))
        revision += 1
        play(.ok)
        vague = []
        capture = nil
        let due = c.balance
        ticket = Ticket(serial: ledger.entries().count, kind: .credit, amount: e.amount, note: note, cat: "meal", at: e.at, customerId: c.id,
                        dueAfter: due, shop: profile.shop, isNewCustomer: false)
        path = []
        show(engine.savedReply(type: .credit, amount: e.amount, c.engine, lang) + " " + engine.nowDueReply(due, lang), lang)
    }

    /// Takes an open order off the books (a paid or khata order stays as a record).
    func dropOrder(_ id: String) {
        guard let o = order(id), o.status == .open else { return }
        orders.removeAll { $0.id == id }
        ledger.delete(orderId: id)
        capture = nil
        vague = []
        play(.no)
        path = []
    }

    // MARK: - The menu

    /// Adds a dish, or changes one's name (in the app's language), price, course or veg mark (openDish in src/app.js).
    func saveDish(_ existing: MenuItem?, name: String, price: Double, course: String, veg: Bool) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, price >= 0, price.isFinite else { return }
        var m = existing ?? MenuItem(id: Ledger.makeId("m"), name: [:], price: price)
        if m.title(lang) != name {
            m.name[lang.rawValue] = name
            if m.name["en"] == nil {
                let indic = name.unicodeScalars.contains { (0x0900...0x0D7F).contains($0.value) }
                m.name["en"] = indic ? engine.latinName(name) : name
            }
            if !m.aliases.contains(name) { m.aliases.append(name) }
        }
        m.price = OrderBook.round2(price)
        m.course = MenuItem.courses.contains(course) ? course : "main"
        m.tags = m.tags.filter { $0 != "veg" && $0 != "nonveg" } + [veg ? "veg" : "nonveg"]
        var items = menu
        if let i = items.firstIndex(where: { $0.id == m.id }) { items[i] = m } else { items.append(m) }
        setMenu(items)
        play(.ok)
    }

    /// Kirana or restaurant. A restaurant with no menu yet starts from the demo menu, which the owner then edits.
    func setBusiness(_ kind: Business) {
        profile.businessKind = kind
        if kind == .restaurant && menu.isEmpty { setMenu(engine.demoMenu()) }
        ledger.save()
    }
}

// MARK: - The live session's host

extension AppModel: LiveHost {
    var fallbackLang: Lang { profile.fallbackLanguage }
    var isListeningNow: Bool { capturing }
    /// Online, and not taking screenshots (CI stays offline and silent).
    var isOnline: Bool { network.isOnline && !quiet }

    func knowsCustomer(_ id: String) -> Bool { customerIds.contains(id) }
    var nameWords: Set<String> { nameWordSet }
    func understandPeople() -> [Server.UnderstandRequest.Choice] { customerChoices }

    func confirmLanguage(_ l: Lang, midSentence: Bool) -> Bool {
        guard l != lang else { return false }
        switchLanguage(to: l)
        if midSentence && capturing {
            let names = customerNames()
            Task { await speech.restart(in: l, contextual: names) }
        }
        return true
    }

    func hintsChanged() {
        play(.tick)
        if capturing { readLive(liveText) }
    }
}
