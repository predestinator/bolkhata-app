import Foundation

// The card on the bottom half (docs/CONTRACTS-v8.md): it waits. The owner saves it by voice ("haan", "save", "theek
// hai", "ho gaya", "likh do" in the eleven languages) or with a tap, and clears it with "nahi", "cancel", "galat" or the
// x. A new deal spoken while a card waits puts the waiting one aside, small, above the new one: nothing is lost silently.
// Pure value types, tested without the app.

/// A short utterance read as a run of known phrases, longest first. Lets a reply like "haan ji theek hai" be told from
/// a sentence that only contains "haan".
struct PhraseBook: Sendable {
    struct Entry: Sendable {
        let words: [String]
        let tag: Int
    }

    let entries: [Entry]
    let maxWords: Int

    init(_ groups: [(tag: Int, phrases: [String])], maxWords: Int = 6) {
        var list: [Entry] = []
        for group in groups {
            for phrase in group.phrases {
                let words = SpokenText.words(phrase)
                if !words.isEmpty { list.append(Entry(words: words, tag: group.tag)) }
            }
        }
        // Longest first, so "ho gaya" is one phrase and "theek hai" is not "theek" and then an unknown "hai".
        entries = list.enumerated().sorted { a, b in
            a.element.words.count != b.element.words.count ? a.element.words.count > b.element.words.count : a.offset < b.offset
        }.map(\.element)
        self.maxWords = maxWords
    }

    /// The tags of the phrases the text is made of, in order; nil when any word is not in the book, or there are too
    /// many words for a short reply.
    func read(_ text: String) -> [Int]? {
        let words = SpokenText.words(text)
        guard !words.isEmpty, words.count <= maxWords else { return nil }
        var i = 0
        var tags: [Int] = []
        while i < words.count {
            let match = entries.first { e in
                i + e.words.count <= words.count && Array(words[i..<(i + e.words.count)]) == e.words
            }
            guard let match else { return nil }
            tags.append(match.tag)
            i += match.words.count
        }
        return tags
    }
}

/// The owner's short answer to the card on screen.
enum CardReply: Equatable, Sendable {
    case save
    case cancel
}

/// Save and clear words in the eleven languages (as recognizers write them, in their own script and in Latin letters).
enum CardWords {
    static let save: [String] = [
        // Hindi, Hinglish
        "haan", "haa", "han", "ha", "haanji", "theek hai", "thik hai", "theek", "thik", "ok", "okay", "sahi", "sahi hai", "save", "save karo",
        "save kar do", "ho gaya", "ho gya", "likh do", "likho", "likh lo", "likh dijiye", "kar do", "bilkul", "pakka", "chalega", "done",
        "हाँ", "हां", "हा", "हाँजी", "हांजी", "ठीक है", "ठीक", "सही", "सही है", "सेव", "सेव करो", "सेव कर दो", "हो गया", "लिख दो", "लिखो",
        "लिख लो", "लिख दीजिए", "कर दो", "बिल्कुल", "पक्का", "चलेगा", "ओके",
        // English
        "yes", "yeah", "yep", "yup", "right", "correct", "save it", "write it", "that's right", "thats right", "fine", "sure", "go ahead",
        // Marathi
        "हो", "होय", "बरोबर", "बरोबर आहे", "ठीक आहे", "लिहा", "लिहून घ्या", "लिही", "झालं", "झाले", "सेव करा", "hoy", "barobar", "thik aahe",
        // Bengali
        "হ্যাঁ", "হ্যা", "হাঁ", "ঠিক আছে", "ঠিক", "হয়ে গেছে", "লিখে দাও", "লিখুন", "লেখো", "সেভ", "সেভ করো", "আচ্ছা", "hyan", "thik ache",
        // Telugu
        "అవును", "సరే", "సరి", "ఓకే", "అయిపోయింది", "రాయి", "రాయండి", "సేవ్", "avunu", "sare",
        // Tamil
        "ஆமா", "ஆமாம்", "சரி", "ஓகே", "ஆயிடுச்சு", "முடிஞ்சது", "எழுது", "எழுதுங்க", "சேவ்", "aama", "sari",
        // Gujarati
        "હા", "હાં", "બરાબર", "ઠીક છે", "થઈ ગયું", "લખી દો", "લખો", "સેવ", "barabar",
        // Kannada
        "ಹೌದು", "ಸರಿ", "ಓಕೆ", "ಆಯ್ತು", "ಆಯಿತು", "ಬರೆ", "ಬರೆಯಿರಿ", "ಸೇವ್", "houdu", "aaytu",
        // Odia
        "ହଁ", "ଠିକ୍ ଅଛି", "ଠିକ୍", "ଠିକ", "ହୋଇଗଲା", "ଲେଖିଦିଅ", "ଲେଖ", "ସେଭ୍", "thik achhi",
        // Malayalam
        "അതെ", "ശരി", "ഓക്കെ", "ആയി", "കഴിഞ്ഞു", "എഴുതൂ", "എഴുതിക്കോ", "സേവ്", "athe", "shari",
        // Punjabi
        "ਹਾਂ", "ਹਾਂਜੀ", "ਠੀਕ ਹੈ", "ਠੀਕ", "ਸਹੀ", "ਹੋ ਗਿਆ", "ਲਿਖ ਦਿਓ", "ਲਿਖੋ", "ਸੇਵ",
    ]

    static let cancel: [String] = [
        // Hindi, Hinglish
        "nahi", "nahin", "nai", "na", "naa", "mat", "mat karo", "cancel", "cancel karo", "cancel kar do", "galat", "galat hai", "rehne do",
        "rahne do", "chhodo", "chhod do", "hatao", "hata do", "mita do", "nahi chahiye",
        "नहीं", "नही", "ना", "मत", "मत करो", "कैंसल", "कैंसिल", "कैंसल करो", "ग़लत", "गलत", "गलत है", "ग़लत है", "रहने दो", "छोड़ो",
        "छोड़ दो", "हटाओ", "हटा दो", "मिटा दो", "नहीं चाहिए",
        // English
        "no", "nope", "wrong", "not that", "stop", "leave it", "don't", "dont", "clear", "clear it", "delete", "remove it",
        // Marathi
        "नाही", "नको", "चूक", "चुकीचं", "चुकीचे", "रद्द", "रद्द करा", "राहू दे", "सोड", "nako", "chuk",
        // Bengali
        "না", "ভুল", "বাতিল", "থাক", "বাদ দাও", "ক্যান্সেল", "bhul",
        // Telugu
        "కాదు", "వద్దు", "తప్పు", "రద్దు", "క్యాన్సిల్", "kaadu", "vaddu", "tappu",
        // Tamil
        "இல்ல", "இல்லை", "வேண்டாம்", "தப்பு", "தவறு", "ரத்து", "கேன்சல்", "illa", "vendam", "thappu",
        // Gujarati
        "ના", "નહીં", "ખોટું", "રદ", "રહેવા દો", "કેન્સલ", "khotu",
        // Kannada
        "ಇಲ್ಲ", "ಬೇಡ", "ತಪ್ಪು", "ರದ್ದು", "ಕ್ಯಾನ್ಸಲ್", "beda",
        // Odia
        "ନା", "ନାହିଁ", "ଭୁଲ", "ବାତିଲ", "ଥାଉ", "କ୍ୟାନସଲ",
        // Malayalam
        "ഇല്ല", "അല്ല", "വേണ്ട", "തെറ്റ്", "റദ്ദ്", "ക്യാൻസൽ", "venda", "thettu",
        // Punjabi
        "ਨਹੀਂ", "ਨਾ", "ਗਲਤ", "ਗ਼ਲਤ", "ਰੱਦ", "ਰਹਿਣ ਦਿਓ", "ਕੈਂਸਲ",
    ]

    /// Words that change nothing around a reply: "haan ji", "nahi bhai", "theek hai bas".
    static let fillers: [String] = [
        "ji", "jee", "bhai", "bhaiya", "please", "plz", "bas", "to", "toh", "hai", "abhi", "yaar", "sir", "accha", "achha",
        "जी", "भाई", "भैया", "बस", "तो", "है", "अभी", "यार", "अच्छा", "ਜੀ", "ਬਸ", "भाऊ", "बाबा",
    ]

    private static let book = PhraseBook([(tag: 0, phrases: fillers), (tag: 1, phrases: save), (tag: 2, phrases: cancel)])

    /// Every word of the save, clear and filler phrases: a reply, never content or a name (v9).
    static let replyWords: Set<String> = Set((save + cancel + fillers).flatMap(SpokenText.words))

    /// "haan", "theek hai ji", "ho gaya" -> save; "nahi", "galat hai", "cancel karo" -> clear; anything with other words
    /// in it, or both kinds, or only fillers -> nil (read as a sentence instead).
    static func reply(_ text: String) -> CardReply? {
        guard let tags = book.read(text) else { return nil }
        let save = tags.contains(1), cancel = tags.contains(2)
        if save && !cancel { return .save }
        if cancel && !save { return .cancel }
        return nil
    }
}

// MARK: - Cards put aside

/// The cards put aside when a new deal is spoken while one waits. Nothing is dropped: the newest comes back when the
/// card on screen is saved or cleared, and a tap brings any of them back at once (the one on screen goes aside then).
struct WaitingStack<Card> {
    struct Slot: Identifiable {
        let id: Int
        var card: Card
    }

    /// Oldest first.
    private(set) var slots: [Slot] = []
    private var nextId = 1

    init() {}

    var isEmpty: Bool { slots.isEmpty }
    var count: Int { slots.count }
    /// The card put aside last: the one shown above the card on screen.
    var latest: Slot? { slots.last }

    /// Puts a card aside; returns its id.
    @discardableResult
    mutating func park(_ card: Card) -> Int {
        let id = nextId
        nextId += 1
        slots.append(Slot(id: id, card: card))
        return id
    }

    /// The card on screen was saved or cleared: the newest one put aside comes back.
    mutating func popLatest() -> Card? { slots.popLast()?.card }

    /// A tap on a card put aside: it comes out (the caller puts the one on screen aside in its place).
    mutating func take(_ id: Int) -> Card? {
        guard let i = slots.firstIndex(where: { $0.id == id }) else { return nil }
        return slots.remove(at: i).card
    }

    mutating func removeAll() { slots = [] }
}

extension WaitingStack: Sendable where Card: Sendable {}
extension WaitingStack.Slot: Sendable where Card: Sendable {}
extension WaitingStack: Equatable where Card: Equatable {}
extension WaitingStack.Slot: Equatable where Card: Equatable {}

/// A card on the bottom half: a deal, a new customer, or a restaurant order.
enum ActiveCard {
    case entry(EntryDraft)
    case register(RegisterDraft)
    case order(PendingOrder)
}
