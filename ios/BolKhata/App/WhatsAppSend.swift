import Foundation

// v9l: WhatsApp from the book. The server sends Meta-approved templates (POST /api/whatsapp/send, server.js
// whatsappService); the wa.me link with the same words stays as the fallback. The words and parameters mirror
// src/whatsapp.js and src/upi.js, so a reminder sent from the phone reads the same as one sent from the web app.
// Everything here is pure, so it is tested (V9lTests.swift).

// MARK: - Phone numbers

enum PhoneNumber {
    /// E.164 digits without the "+" (server.js e164): separators dropped, a 00 or Indian trunk 0 removed, a 10-digit
    /// number taken as Indian. nil unless that leaves 10-15 digits that do not start with 0.
    static func e164(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let plus = s.hasPrefix("+")
        let body = plus ? String(s.dropFirst()) : s
        guard (1...32).contains(body.count),
              body.allSatisfy({ $0.isASCIIDigit || $0.isWhitespace || "().-".contains($0) })
        else { return nil }
        var d = body.filter(\.isASCIIDigit)
        if !plus {
            if d.hasPrefix("00") { d = String(d.dropFirst(2)) }
            else if d.count == 11, d.hasPrefix("0") { d = String(d.dropFirst()) }
            if d.count == 10 { d = "91" + d }
        }
        guard (10...15).contains(d.count), d.first != "0" else { return nil }
        return d
    }

    /// "98765 43210" for an Indian mobile number in any usual form; anything else as given (src/ledger.js prettyPhone).
    static func pretty(_ phone: String) -> String {
        let d = phone.filter(\.isASCIIDigit)
        let t = String(d.suffix(10))
        let mobile = t.first.map { "6789".contains($0) } ?? false
        if mobile, d.count == 10 || (d.count == 11 && d.hasPrefix("0")) || (d.count == 12 && d.hasPrefix("91")) {
            return "\(t.prefix(5)) \(t.suffix(5))"
        }
        return phone.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

// MARK: - UPI links

/// The UPI deep link and the https pay page that opens it (src/upi.js). WhatsApp does not make upi:// tappable, so a
/// message carries the pay page.
enum UPIPay {
    /// src/upi.js PAY_BASE: the server that serves /pay (pay.html).
    static let payBase = "https://bolkhata-in.fly.dev"
    static let defaultNote = "BolKhata udhaar"
    static let maxName = 60
    static let minAmount = 1.0
    static let maxAmount = 1_000_000.0

    /// A UPI ID: name@handle (letters, digits, dot, hyphen, underscore before the @; the handle starts with a letter).
    static func validVPA(_ s: String) -> Bool {
        guard s.count <= 255 else { return false }
        let parts = s.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return false }
        let user = parts[0], handle = parts[1]
        guard (2...256).contains(user.count), user.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || "._-".contains($0)) })
        else { return false }
        guard (2...64).contains(handle.count), let first = handle.first, first.isASCII, first.isLetter,
              handle.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber) })
        else { return false }
        return true
    }

    /// A payee name or a note: 1 to 60 characters once trimmed, with nothing that hides or reorders text.
    static func validName(_ s: String) -> Bool {
        let unsafe = s.unicodeScalars.contains { v in
            let x = v.value
            return x < 0x20 || (0x7F...0x9F).contains(x) || x == 0x061C || x == 0x200E || x == 0x200F
                || (0x202A...0x202E).contains(x) || (0x2066...0x2069).contains(x)
        }
        let n = s.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count
        return !unsafe && (1...maxName).contains(n)
    }

    /// Rupees from 1 to 10 lakh.
    static func validAmount(_ n: Double) -> Bool { n.isFinite && n >= minAmount && n <= maxAmount }

    /// The amount as the link carries it: whole paise, two decimals, a dot ("1240.50"), as Number#toFixed(2).
    static func amount(_ value: Double) -> String {
        String(format: "%.2f", locale: Locale(identifier: "en_US_POSIX"), (value * 100).rounded() / 100)
    }

    /// The upi://pay deep link (NPCI linking specification): pa, pn, am, cu=INR, tn.
    static func upiLink(vpa: String, payee: String, amount value: Double, note: String = defaultNote) -> String {
        "upi://pay?" + query([("pa", vpa), ("pn", payee), ("am", amount(value)), ("cu", "INR"), ("tn", note)])
    }

    /// The https pay page for the same payment (<base>/pay?pa&pn&am&tn&l), or nil when the page would refuse it: a bad
    /// UPI ID, a payee name it cannot show, an amount outside 1 to 10 lakh. The payee is cut to 60 characters.
    static func payPage(vpa: String, payee: String, amount value: Double, lang: String = "", note: String = defaultNote,
                        base: String = payBase) -> String? {
        let name = cut(payee)
        guard validVPA(vpa), validName(name), validName(note), validAmount((value * 100).rounded() / 100) else { return nil }
        var pairs = [("pa", vpa), ("pn", name), ("am", amount(value)), ("tn", note)]
        if !lang.isEmpty { pairs.append(("l", lang)) }
        var root = base
        while root.hasSuffix("/") { root.removeLast() }
        return root + "/pay?" + query(pairs)
    }

    /// application/x-www-form-urlencoded as URLSearchParams writes it, with a space as %20.
    static func query(_ pairs: [(String, String)]) -> String {
        pairs.map { "\(formEncode($0.0))=\(formEncode($0.1))" }.joined(separator: "&")
    }

    private static let formSafe: CharacterSet = {
        var set = CharacterSet()
        set.insert(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789*-._")
        return set
    }()

    private static func formEncode(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: formSafe) ?? "" }

    private static func cut(_ s: String) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        var scalars = String.UnicodeScalarView()
        scalars.append(contentsOf: t.unicodeScalars.prefix(maxName))
        return String(scalars)
    }
}

// MARK: - Template messages

/// The shop as messages name it: shop, else owner, else BolKhata (AppModel.shopLabel); its phone and UPI ID.
struct ShopDetails: Equatable, Sendable {
    var shop: String
    var phone: String = ""
    var vpa: String = ""

    /// "Shree Ganesh Kirana (98765 43210)" when the shop phone is a number, else the shop alone.
    var line: String {
        let p = phone.isEmpty ? "" : PhoneNumber.pretty(phone)
        return p.isEmpty ? shop : "\(shop) (\(p))"
    }
}

/// Who a message goes to: the customer's names, number and reminder language.
struct Recipient: Equatable, Sendable {
    var name: String
    var nameDev: String? = nil
    var phone: String
    var lang: String
}

/// One template message for POST /api/whatsapp/send, and the same words for the wa.me fallback.
struct WhatsAppMessage: Equatable, Sendable {
    enum Template: String, Sendable, CaseIterable {
        case paymentReminder = "payment_reminder"
        case billReceipt = "bill_receipt"
    }

    /// Template languages; every other app language gets the English template (server.js WA_LANGS).
    static let languages = ["hi", "mr", "en"]
    /// server.js WA_CAPS: one parameter, all parameters (Unicode code points).
    static let paramChars = 300
    static let paramsChars = 800

    /// E.164 digits, or "" when the customer has no number the server can send to.
    var to: String
    var template: Template
    var lang: String
    var params: [String]
    /// The message as the customer reads it (the body with its params in place).
    var text: String

    static func waLang(_ code: String) -> String { languages.contains(code) ? code : "en" }

    /// The template bodies word for word as submitted to Meta (src/whatsapp.js BODIES); {{n}} is params[n - 1].
    static func body(_ t: Template, _ lang: String) -> String {
        switch (t, waLang(lang)) {
        case (.billReceipt, "hi"): "नमस्ते {{1}} जी, {{2}} ने आपके खाते में लिखा: {{3}}। अब बाकी {{4}}। धन्यवाद।"
        case (.billReceipt, "mr"): "नमस्कार {{1}}, {{2}} यांनी तुमच्या खात्यात नोंद केली: {{3}}. आता बाकी {{4}}. धन्यवाद."
        case (.billReceipt, _): "Hello {{1}}, {{2}} has recorded this in your account: {{3}}. Balance due now {{4}}. Thank you."
        case (.paymentReminder, "hi"): "नमस्ते {{1}} जी, {{2}} की ओर से भुगतान की याद। आपका {{3}} उधार बाकी है। आप {{4}} भुगतान कर सकते हैं। धन्यवाद।"
        case (.paymentReminder, "mr"): "नमस्कार {{1}}, {{2}} कडून पैसे भरण्याची आठवण. तुमचे {{3}} उधार बाकी आहे. तुम्ही {{4}} पैसे भरू शकता. धन्यवाद."
        case (.paymentReminder, _): "Hello {{1}}, this is a payment reminder from {{2}}. Your pending balance is {{3}}. You can pay {{4}}. Thank you."
        }
    }

    /// The body with its parameters in place.
    static func fill(_ t: Template, _ lang: String, _ params: [String]) -> String {
        var out = body(t, lang)
        for (i, p) in params.enumerated() { out = out.replacingOccurrences(of: "{{\(i + 1)}}", with: p) }
        return out
    }

    /// A parameter Meta accepts: one line, no control characters, single spaces, 1 to `max` characters ("-" if empty).
    static func cleanParam(_ s: String, max: Int = paramChars) -> String {
        var scalars = String.UnicodeScalarView()
        for v in s.unicodeScalars {
            let x = v.value
            let control = x < 0x20 || (0x7F...0x9F).contains(x) || x == 0x2028 || x == 0x2029
            scalars.append(control ? " " : v)
        }
        let words = String(scalars).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        var kept = String.UnicodeScalarView()
        kept.append(contentsOf: words.unicodeScalars.prefix(max))
        let v = String(kept).trimmingCharacters(in: .whitespaces)
        return v.isEmpty ? "-" : v
    }

    /// The customer's name in the template's language: the Devanagari spelling for Hindi and Marathi when there is one.
    static func name(_ r: Recipient, _ lang: String) -> String {
        if lang != "en", let dev = r.nameDev, !dev.isEmpty { return dev }
        return r.name.isEmpty ? "-" : r.name
    }

    private static func make(_ t: Template, _ lang: String, _ r: Recipient, _ params: [String]) -> WhatsAppMessage {
        let p = params.map { cleanParam($0) }
        return WhatsAppMessage(to: PhoneNumber.e164(r.phone) ?? "", template: t, lang: lang, params: p, text: fill(t, lang, p))
    }

    /// payment_reminder: the balance, and how to pay. With a UPI ID that is "by UPI to <id>: <pay page>", the page asking
    /// for exactly this balance; without one, "at the shop". The link is left out if it would pass Meta's limits.
    static func reminder(to r: Recipient, balance: Double, shop: ShopDetails) -> WhatsAppMessage {
        let lang = waLang(r.lang)
        let due = max(0, balance)
        let vpa = shop.vpa.trimmingCharacters(in: .whitespacesAndNewlines)
        let fixed = [name(r, lang), shop.line, Money.inr(due)]
        guard UPIPay.validVPA(vpa) else {
            let atShop = switch lang {
            case "hi": "दुकान पर"
            case "mr": "दुकानात"
            default: "at the shop"
            }
            return make(.paymentReminder, lang, r, fixed + [atShop])
        }
        let byUPI = switch lang {
        case "hi": "UPI से \(vpa) पर"
        case "mr": "UPI ने \(vpa) वर"
        default: "by UPI to \(vpa)"
        }
        let pageLang = Lang(tag: r.lang)?.rawValue ?? "en"
        guard let page = UPIPay.payPage(vpa: vpa, payee: shop.shop, amount: due, lang: pageLang) else {
            return make(.paymentReminder, lang, r, fixed + [byUPI])
        }
        let withLink = "\(byUPI): \(page)"
        let msg = make(.paymentReminder, lang, r, fixed + [withLink])
        // Over a cap the server refuses the send (a long shop name in Indian script makes a long link): the same reminder
        // without its link.
        let total = msg.params.reduce(0) { $0 + $1.unicodeScalars.count }
        guard withLink.unicodeScalars.count <= paramChars, total <= paramsChars else {
            return make(.paymentReminder, lang, r, fixed + [byUPI])
        }
        return msg
    }

    /// bill_receipt for one entry: what was written ("₹120 credit (2 kg rice), 12 December") and the balance due now.
    static func receipt(to r: Recipient, kind: EntryKind, amount: Double, note: String, at: Date, balance: Double,
                        shop: ShopDetails) -> WhatsAppMessage {
        let lang = waLang(r.lang)
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        let extra = kind == .credit && !trimmed.isEmpty ? " (\(cleanParam(trimmed, max: 120)))" : ""
        let a = Money.inr(amount)
        let what = switch (kind, lang) {
        case (.credit, "en"): "\(a) credit\(extra)"
        case (.credit, _): "\(a) उधार\(extra)"
        case (.payment, "en"): "\(a) paid"
        case (.payment, _): "\(a) जमा"
        }
        let when = at.formatted(.dateTime.day().month(.wide).locale(Locale(identifier: "\(lang)-IN@numbers=latn")))
        return make(.billReceipt, lang, r, [name(r, lang), shop.line, "\(what), \(when)", Money.inr(max(0, balance))])
    }

    // MARK: Idempotency keys

    /// The day in Asia/Kolkata (UTC+05:30, no daylight saving), as server.js counts it.
    static func istDay(_ now: Date) -> Int { Int(((now.timeIntervalSince1970 + 19_800) / 86_400).rounded(.down)) }

    /// One reminder per customer, balance and day: a second tap (or a repeated "remind Ramesh") replays the first answer
    /// instead of messaging the customer twice. A new balance is a new reminder.
    static func reminderKey(customerId: String, balance: Double, now: Date) -> String {
        "remind-\(customerId)-\(Int((balance * 100).rounded()))-\(istDay(now))"
    }

    /// One receipt per entry and the balance it reports.
    static func receiptKey(entryId: String, balance: Double) -> String {
        "receipt-\(entryId)-\(Int((balance * 100).rounded()))"
    }
}

// MARK: - Words

/// The few words of v9l in every app language. Kept beside the feature (not in S) so the eleven string tables stay
/// untouched while the home screen is reworked in parallel; every case has every language (the switch is exhaustive and
/// the tests check none is empty).
enum SendWords: CaseIterable {
    case receipt, receiptAsk, sending, sent, notSent, autoReceipt, autoReceiptHint, thisWeek, thisMonth

    func t(_ lang: Lang) -> String {
        switch self {
        case .receipt:
            return switch lang {
            case .hi: "रसीद"
            case .bn: "রসিদ"
            case .mr: "पावती"
            case .te: "రసీదు"
            case .ta: "ரசீது"
            case .gu: "રસીદ"
            case .kn: "ರಸೀದಿ"
            case .or: "ରସିଦ"
            case .ml: "രസീത്"
            case .pa: "ਰਸੀਦ"
            case .en: "Receipt"
            }
        case .receiptAsk:
            return SendWords.receipt.t(lang) + "?"
        case .sending:
            return switch lang {
            case .hi: "भेज रहे हैं"
            case .bn: "পাঠাচ্ছি"
            case .mr: "पाठवत आहे"
            case .te: "పంపుతున్నాం"
            case .ta: "அனுப்புகிறோம்"
            case .gu: "મોકલી રહ્યા છીએ"
            case .kn: "ಕಳುಹಿಸುತ್ತಿದೆ"
            case .or: "ପଠାଉଛି"
            case .ml: "അയയ്ക്കുന്നു"
            case .pa: "ਭੇਜ ਰਹੇ ਹਾਂ"
            case .en: "Sending"
            }
        case .sent:
            return switch lang {
            case .hi: "भेज दिया"
            case .bn: "পাঠানো হয়েছে"
            case .mr: "पाठवले"
            case .te: "పంపాము"
            case .ta: "அனுப்பியாச்சு"
            case .gu: "મોકલ્યું"
            case .kn: "ಕಳುಹಿಸಲಾಗಿದೆ"
            case .or: "ପଠାଗଲା"
            case .ml: "അയച്ചു"
            case .pa: "ਭੇਜ ਦਿੱਤਾ"
            case .en: "Sent"
            }
        case .notSent:
            return switch lang {
            case .hi: "नहीं गया"
            case .bn: "যায়নি"
            case .mr: "गेले नाही"
            case .te: "వెళ్ళలేదు"
            case .ta: "போகவில்லை"
            case .gu: "ન ગયું"
            case .kn: "ಹೋಗಲಿಲ್ಲ"
            case .or: "ଗଲା ନାହିଁ"
            case .ml: "പോയില്ല"
            case .pa: "ਨਹੀਂ ਗਿਆ"
            case .en: "Not sent"
            }
        case .autoReceipt:
            return switch lang {
            case .hi: "रसीद अपने-आप भेजें"
            case .bn: "রসিদ নিজে থেকে পাঠান"
            case .mr: "पावती आपोआप पाठवा"
            case .te: "రసీదు ఆటోమేటిక్‌గా పంపండి"
            case .ta: "ரசீதைத் தானாக அனுப்பு"
            case .gu: "રસીદ આપમેળે મોકલો"
            case .kn: "ರಸೀದಿ ತಾನಾಗಿ ಕಳುಹಿಸಿ"
            case .or: "ରସିଦ ନିଜେ ପଠାନ୍ତୁ"
            case .ml: "രസീത് സ്വയം അയയ്ക്കുക"
            case .pa: "ਰਸੀਦ ਆਪਣੇ-ਆਪ ਭੇਜੋ"
            case .en: "Send receipts automatically"
            }
        case .autoReceiptHint:
            return switch lang {
            case .hi: "बंद हो तो सेव के बाद कुछ सेकंड “रसीद” बटन दिखता है।"
            case .bn: "বন্ধ থাকলে সেভের পর কয়েক সেকেন্ড “রসিদ” বোতাম দেখায়।"
            case .mr: "बंद असल्यास सेव्ह झाल्यावर काही सेकंद “पावती” बटण दिसते."
            case .te: "ఆఫ్‌లో ఉంటే, సేవ్ తర్వాత కొన్ని సెకన్లు “రసీదు” బటన్ కనిపిస్తుంది."
            case .ta: "அணைத்திருந்தால், சேமித்த பிறகு சில நொடிகள் “ரசீது” பொத்தான் தெரியும்."
            case .gu: "બંધ હોય તો સેવ પછી થોડી સેકન્ડ “રસીદ” બટન દેખાય છે."
            case .kn: "ಆಫ್ ಇದ್ದರೆ, ಸೇವ್ ಆದ ಮೇಲೆ ಕೆಲವು ಸೆಕೆಂಡು “ರಸೀದಿ” ಬಟನ್ ಕಾಣುತ್ತದೆ."
            case .or: "ବନ୍ଦ ଥିଲେ, ସେଭ ପରେ କିଛି ସେକେଣ୍ଡ “ରସିଦ” ବଟନ ଦେଖାଯାଏ।"
            case .ml: "ഓഫ് ആണെങ്കിൽ, സേവ് ചെയ്ത ശേഷം കുറച്ച് സെക്കൻഡ് “രസീത്” ബട്ടൺ കാണിക്കും."
            case .pa: "ਬੰਦ ਹੋਵੇ ਤਾਂ ਸੇਵ ਤੋਂ ਬਾਅਦ ਕੁਝ ਸਕਿੰਟ “ਰਸੀਦ” ਬਟਨ ਦਿਸਦਾ ਹੈ।"
            case .en: "Off: after a save, a Receipt button shows for a few seconds."
            }
        case .thisWeek:
            return switch lang {
            case .hi: "इस हफ़्ते"
            case .bn: "এই সপ্তাহে"
            case .mr: "या आठवड्यात"
            case .te: "ఈ వారం"
            case .ta: "இந்த வாரம்"
            case .gu: "આ અઠવાડિયે"
            case .kn: "ಈ ವಾರ"
            case .or: "ଏହି ସପ୍ତାହ"
            case .ml: "ഈ ആഴ്ച"
            case .pa: "ਇਸ ਹਫ਼ਤੇ"
            case .en: "This week"
            }
        case .thisMonth:
            return switch lang {
            case .hi: "इस महीने"
            case .bn: "এই মাসে"
            case .mr: "या महिन्यात"
            case .te: "ఈ నెల"
            case .ta: "இந்த மாதம்"
            case .gu: "આ મહિને"
            case .kn: "ಈ ತಿಂಗಳು"
            case .or: "ଏହି ମାସ"
            case .ml: "ഈ മാസം"
            case .pa: "ਇਸ ਮਹੀਨੇ"
            case .en: "This month"
            }
        }
    }

    /// The short spoken line after a send went: "Reminder sent to Ramesh." / "Receipt sent to Ramesh."
    static func sentLine(_ kind: SendKind, name n: String, _ lang: Lang) -> String {
        switch kind {
        case .reminder:
            return switch lang {
            case .hi: "\(n) को रिमाइंडर भेज दिया।"
            case .bn: "\(n)-কে রিমাইন্ডার পাঠানো হয়েছে।"
            case .mr: "\(n) यांना रिमाइंडर पाठवला."
            case .te: "\(n)కి రిమైండర్ పంపాము."
            case .ta: "\(n)-க்கு நினைவூட்டல் அனுப்பியாச்சு."
            case .gu: "\(n)ને રિમાઇન્ડર મોકલ્યું."
            case .kn: "\(n)ಗೆ ರಿಮೈಂಡರ್ ಕಳುಹಿಸಲಾಗಿದೆ."
            case .or: "\(n)ଙ୍କୁ ରିମାଇଣ୍ଡର ପଠାଗଲା।"
            case .ml: "\(n)-ന് ഓർമ്മപ്പെടുത്തൽ അയച്ചു."
            case .pa: "\(n) ਨੂੰ ਰਿਮਾਈਂਡਰ ਭੇਜ ਦਿੱਤਾ।"
            case .en: "Reminder sent to \(n)."
            }
        case .receipt:
            return switch lang {
            case .hi: "\(n) को रसीद भेज दी।"
            case .bn: "\(n)-কে রসিদ পাঠানো হয়েছে।"
            case .mr: "\(n) यांना पावती पाठवली."
            case .te: "\(n)కి రసీదు పంపాము."
            case .ta: "\(n)-க்கு ரசீது அனுப்பியாச்சு."
            case .gu: "\(n)ને રસીદ મોકલી."
            case .kn: "\(n)ಗೆ ರಸೀದಿ ಕಳುಹಿಸಲಾಗಿದೆ."
            case .or: "\(n)ଙ୍କୁ ରସିଦ ପଠାଗଲା।"
            case .ml: "\(n)-ന് രസീത് അയച്ചു."
            case .pa: "\(n) ਨੂੰ ਰਸੀਦ ਭੇਜ ਦਿੱਤੀ।"
            case .en: "Receipt sent to \(n)."
            }
        }
    }
}
