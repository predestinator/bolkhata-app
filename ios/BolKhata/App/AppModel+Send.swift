import Foundation
import os

private let sendLog = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "whatsapp")

// v9l: reminders and receipts go on WhatsApp through the server (Server.whatsappSend, the Cloud API templates). When the
// server has no WhatsApp, the customer has no number, the phone is offline or a send fails, the wa.me sheet opens with
// the same words (ReminderSheet). Each Remind / Receipt button shows how its send went in an icon and a word or two;
// the details go to the log (blog) only, never the number or the message.

enum SendKind: String, Sendable {
    case reminder, receipt
}

struct SendKey: Hashable, Sendable {
    let customerId: String
    let kind: SendKind
}

enum SendState: Equatable, Sendable {
    case sending, sent, notSent

    var symbol: String {
        switch self {
        case .sending: "paperplane"
        case .sent: "checkmark.circle.fill"
        case .notSent: "exclamationmark.triangle.fill"
        }
    }

    var words: SendWords {
        switch self {
        case .sending: .sending
        case .sent: .sent
        case .notSent: .notSent
        }
    }
}

/// One button's state, with its own id so a later send's state is never cleared by an earlier one's timer.
struct SendStatus: Equatable, Sendable {
    /// How long "Sent" / "Not sent" stays on the button.
    static let showSeconds: Double = 6
    let id = UUID()
    let state: SendState
}

/// "Receipt?" after a save: the entry it would send.
struct ReceiptOffer: Identifiable, Equatable, Sendable {
    static let seconds: Double = 6
    let id = UUID()
    let entryId: String
    let customerId: String
}

/// How a send ended: sent by the server, handed to the wa.me sheet, or not sent (the customer opted out, or nothing to
/// send).
enum SendOutcome: Equatable, Sendable {
    case sent, shared, notSent
}

/// The customer a remind reading names: its `whoId`, else `customerId` (src/session.js readingOf). Pure, so it is tested.
enum RemindTarget {
    static func whoId(in reading: Data) -> String? {
        guard let o = (try? JSONSerialization.jsonObject(with: reading)) as? [String: Any] else { return nil }
        for key in ["whoId", "customerId"] {
            if let s = o[key] as? String, !s.isEmpty { return s }
            if let n = o[key] as? Int { return String(n) }
        }
        return nil
    }
}

extension AppModel {
    // MARK: - State on the buttons

    func sendState(_ customerId: String, _ kind: SendKind) -> SendState? {
        sendStates[SendKey(customerId: customerId, kind: kind)]?.state
    }

    private func setSend(_ key: SendKey, _ state: SendState) {
        let status = SendStatus(state: state)
        sendStates[key] = status
        sendClearTasks[key]?.cancel()
        guard state != .sending else { return }
        sendClearTasks[key] = Task { [weak self] in
            try? await Task.sleep(for: .seconds(SendStatus.showSeconds))
            guard !Task.isCancelled, let self, self.sendStates[key]?.id == status.id else { return }
            self.sendStates[key] = nil
            self.sendClearTasks[key] = nil
        }
    }

    private func clearSend(_ key: SendKey) {
        sendClearTasks[key]?.cancel()
        sendClearTasks[key] = nil
        sendStates[key] = nil
    }

    /// Back to an empty counter (clearScreens): no states, no offer, no board.
    func clearSends() {
        for task in sendClearTasks.values { task.cancel() }
        sendClearTasks.removeAll()
        sendStates.removeAll()
        receiptOfferTask?.cancel()
        receiptOffer = nil
        boardTask?.cancel()
        boardAnswer = nil
    }

    // MARK: - Who and from whom

    var shopDetails: ShopDetails { ShopDetails(shop: shopLabel, phone: profile.phone, vpa: profile.vpa) }

    func recipient(_ c: Customer) -> Recipient {
        Recipient(name: c.name, nameDev: c.nameDev, phone: c.phone, lang: c.lang)
    }

    /// The server could send to this customer now (or has not said it cannot yet).
    func canSendDirect(_ c: Customer) -> Bool {
        PhoneNumber.e164(c.phone) != nil && network.isOnline && server.whatsappReady != false
    }

    /// The customer's newest entry, which a Receipt button sends.
    func latestEntry(_ c: Customer) -> LedgerEntry? { c.entries.max { $0.at < $1.at } }

    // MARK: - Reminders

    /// The Remind button, or "Ramesh ko yaad dilao" (`spoken`: a short line says how it went, in `lang`).
    @discardableResult
    func sendReminder(_ c: Customer, spoken: Bool = false, lang l: Lang? = nil) async -> SendOutcome {
        let l = l ?? lang
        let bal = c.balance
        guard bal > 0 else {
            if spoken { await say(engine.balanceReply(c.engine, bal, l), l) }
            return .notSent
        }
        let msg = WhatsAppMessage.reminder(to: recipient(c), balance: bal, shop: shopDetails)
        let key = WhatsAppMessage.reminderKey(customerId: c.id, balance: bal, now: .now)
        let outcome = await deliver(msg, customer: c, kind: .reminder, key: key, sheet: true) { [weak self] in
            self?.reminderShare(c)
        }
        guard spoken else { return outcome }
        switch outcome {
        case .sent: await say(SendWords.sentLine(.reminder, name: c.displayName(l), l), l)
        case .shared: await say(engine.remindReply(c.engine, bal, l), l)
        case .notSent: post(Reply(text: SendWords.notSent.t(l), lang: l, icon: SendState.notSent.symbol))
        }
        return outcome
    }

    /// The session's `command` {intent: 'remind', whoId} (AppModel+Deal.swift): the reminder goes, with a short line.
    func remindByVoice(_ whoId: String?) async {
        guard let id = whoId, let c = ledger.customer(id: id) else { return await say(engine.askCustomer(lang), lang) }
        await sendReminder(c, spoken: true, lang: lang)
    }

    // MARK: - Receipts

    /// The receipt for one entry: what was written and the balance now. `sheet`: fall back to the wa.me sheet when the
    /// server cannot send it (off for the automatic receipt, which offers the button instead).
    @discardableResult
    func sendReceipt(entryId: String, sheet: Bool = true) async -> SendOutcome {
        guard let e = ledger.entry(id: entryId), let c = e.customer else { return .notSent }
        let bal = c.balance
        let msg = WhatsAppMessage.receipt(to: recipient(c), kind: e.entryKind, amount: e.amount, note: e.note, at: e.at, balance: bal,
                                          shop: shopDetails)
        let key = WhatsAppMessage.receiptKey(entryId: e.id, balance: bal)
        let title = SendWords.receipt.t(lang)
        return await deliver(msg, customer: c, kind: .receipt, key: key, sheet: sheet) { [weak self] in
            guard let self else { return nil }
            return ReminderShare(customerId: c.id, text: msg.text, phone: c.phone,
                                 whatsapp: URL(string: self.engine.whatsappLink(phone: c.phone, text: msg.text)), title: title)
        }
    }

    /// The Receipt button beside a customer: their newest entry.
    @discardableResult
    func sendLatestReceipt(_ c: Customer) async -> SendOutcome {
        guard let e = latestEntry(c) else { return .notSent }
        return await sendReceipt(entryId: e.id)
    }

    /// After a save: with "Send receipts automatically" on and the server able to send, the receipt goes by itself;
    /// otherwise "Receipt?" shows for ReceiptOffer.seconds.
    func offerReceipt(entryId: String, customer c: Customer) {
        if profile.autoReceipt && canSendDirect(c) {
            Task { [weak self] in
                guard let self else { return }
                if await self.sendReceipt(entryId: entryId, sheet: false) != .sent { self.showReceiptOffer(entryId: entryId, customerId: c.id) }
            }
            return
        }
        showReceiptOffer(entryId: entryId, customerId: c.id)
    }

    private func showReceiptOffer(entryId: String, customerId: String) {
        let offer = ReceiptOffer(entryId: entryId, customerId: customerId)
        receiptOffer = offer
        dropReceiptOffer(offer.id, after: ReceiptOffer.seconds)
    }

    private func dropReceiptOffer(_ id: UUID, after seconds: Double) {
        receiptOfferTask?.cancel()
        receiptOfferTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self, self.receiptOffer?.id == id else { return }
            self.receiptOffer = nil
        }
    }

    /// "Receipt?" tapped: it stays to show how the send went, then goes.
    func takeReceiptOffer() async {
        guard let offer = receiptOffer else { return }
        receiptOfferTask?.cancel()
        play(.tick)
        _ = await sendReceipt(entryId: offer.entryId)
        guard receiptOffer?.id == offer.id else { return }
        dropReceiptOffer(offer.id, after: SendStatus.showSeconds)
    }

    // MARK: - Delivery

    /// One template message through the server, else `fallback` in the wa.me sheet (when `sheet`). A tap while the same
    /// button is sending does nothing.
    private func deliver(_ msg: WhatsAppMessage, customer c: Customer, kind: SendKind, key: String, sheet: Bool,
                         fallback: @escaping () -> ReminderShare?) async -> SendOutcome {
        let slot = SendKey(customerId: c.id, kind: kind)
        guard sendStates[slot]?.state != .sending else { return .notSent }
        let base: [String: any Sendable] = ["kind": kind.rawValue, "template": msg.template.rawValue, "lang": msg.lang, "customer": c.id]
        func share(_ reason: String) -> SendOutcome {
            blog("wa.fallback", .info, base.merging(["reason": reason]) { a, _ in a })
            guard sheet, let s = fallback() else { return .notSent }
            reminder = s
            return .shared
        }
        if msg.to.isEmpty { return share("no-phone") }
        if !network.isOnline { return share("offline") }
        if server.whatsappReady == false { return share("not-configured") }
        setSend(slot, .sending)
        let started = Date.now
        let ms = { Int(Date.now.timeIntervalSince(started) * 1000) }
        do {
            _ = try await server.whatsappSend(msg, idempotencyKey: key)
            setSend(slot, .sent)
            blog("wa.sent", .info, base.merging(["ms": ms()]) { a, _ in a })
            sendLog.info("\(kind.rawValue, privacy: .public) sent")
            play(.ok)
            return .sent
        } catch Server.WhatsAppError.notConfigured {
            clearSend(slot)
            return share("not-configured")
        } catch Server.WhatsAppError.optedOut {
            // The customer said STOP: nothing else is sent to them, not even through the sheet.
            setSend(slot, .notSent)
            blog("wa.optedOut", .warn, base)
            return .notSent
        } catch {
            setSend(slot, .notSent)
            blog("wa.failed", .warn, base.merging(["ms": ms(), "error": "\(error)", "online": network.isOnline]) { a, _ in a })
            sendLog.error("\(kind.rawValue, privacy: .public) not sent: \(error.localizedDescription, privacy: .public)")
            return share("failed")
        }
    }
}
