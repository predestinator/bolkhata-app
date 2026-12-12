import Foundation

/// Every label the app shows or reads out, in Hindi, Marathi and English. Short on purpose: pictures carry
/// most of the meaning. Spoken replies about the ledger come from the shared engine (src/ledger.js) instead.
enum S: String, CaseIterable {
    // counter
    case tapToSpeak, tapWhenDone, listening, thinking, heardNothing, micDenied, speechUnavailable
    case today, todayLine, customers, calendar, settings, back
    // deal
    case creditShort, paymentShort, creditLong, paymentLong, kRegister, kBalance, kRemind, kUndo, kPeriod, kClose, kDues, kOpen, kConfirm, kCancel
    case save, cancel, isRight, sayYesOrTap, newCustomer, willGetNumber, number, amount, tapNotes, clearAmount, done, pickCustomer, whatGiven
    case changeKind, changeCustomer, changeAmount, name, phone, replyLanguage
    // ticket
    case nowDue, ticketTapToClose, saved
    // customers
    case byNumber, byDue, allClear, advance, balance, entries, noEntries, addCustomer, remind, call, photo, camera, library, removePhoto
    case deleteEntry, deleteEntryAsk, delete, reminderTitle, whatsapp, sms, copy, copied, play, share
    // calendar
    case month, prevMonth, nextMonth
    // day end
    case deNoPay, deNoCredit, deOneEntry, deEntries, deMore, dayEndFailed
    // settings
    case shopSection, shopName, ownerName, shopPhone, upiId, language, voiceSection, speakReplies, autoListen, speechEngine, download, downloading
    case feelSection, sounds, haptics, aiSection, useAI, aiOn, aiOff, aiNotReady, aiUnsupported
    case dataSection, seedDemo, seedDone, exportBackup, importBackup, importAsk, importDone, importFailed, eraseAll, eraseAsk, setupAgain, about
    case speechOnDevice, speechDownloadable, speechLegacyOnDevice, speechServer, speechUnavailableShort
    // onboarding
    case obLang, obShop, obOwner, obUpi, obUpiBad, obDone, obSkip, obSkipAll, obAgain, obOk, obTapToAnswer, obType, obWelcome
}

enum L10n {
    static func t(_ key: S, _ lang: Lang) -> String {
        guard let row = table[key] else { return key.rawValue }
        switch lang {
        case .hi: return row.0
        case .mr: return row.1
        case .en: return row.2
        }
    }

    // (hi, mr, en)
    private static let table: [S: (String, String, String)] = [
        .tapToSpeak: ("कहीं भी दबाइए और बोलिए", "कुठेही दाबा आणि बोला", "Tap anywhere and speak"),
        .tapWhenDone: ("बोलकर फिर दबाइए", "बोलून झाल्यावर पुन्हा दाबा", "Tap again when you are done"),
        .listening: ("सुन रहा हूँ…", "ऐकतोय…", "Listening…"),
        .thinking: ("समझ रहा हूँ…", "समजतोय…", "Working…"),
        .heardNothing: ("कुछ सुनाई नहीं दिया। फिर से दबाकर बोलिए।", "काही ऐकू आले नाही. पुन्हा दाबून बोला.", "I didn't hear anything. Tap and speak again."),
        .micDenied: ("माइक की अनुमति नहीं है। iPhone की सेटिंग में BolKhata के लिए माइक चालू कीजिए।", "माइकची परवानगी नाही. iPhone सेटिंगमध्ये BolKhata साठी माइक चालू करा.", "Microphone access is off. Turn it on for BolKhata in iPhone Settings."),
        .speechUnavailable: ("इस भाषा में आवाज़ पहचान अभी नहीं है।", "या भाषेत आवाज ओळख सध्या नाही.", "Speech recognition isn't available for this language right now."),
        .today: ("आज", "आज", "Today"),
        .todayLine: ("आज %@ उधार, %@ जमा", "आज %@ उधार, %@ जमा", "Today %@ credit, %@ paid"),
        .customers: ("ग्राहक", "ग्राहक", "Customers"),
        .calendar: ("कैलेंडर", "कॅलेंडर", "Calendar"),
        .settings: ("सेटिंग", "सेटिंग", "Settings"),
        .back: ("वापस", "मागे", "Back"),

        .creditShort: ("उधार", "उधार", "Credit"),
        .paymentShort: ("जमा", "जमा", "Paid"),
        .creditLong: ("उधार दिया", "उधार दिले", "Gave credit"),
        .paymentLong: ("पैसे मिले", "पैसे मिळाले", "Got paid"),
        .kRegister: ("नया ग्राहक", "नवीन ग्राहक", "New customer"),
        .kBalance: ("कितना बाकी?", "किती बाकी?", "How much due?"),
        .kRemind: ("याद दिलाना", "आठवण", "Reminder"),
        .kUndo: ("हटाना", "काढणे", "Undo"),
        .kPeriod: ("हिसाब", "हिशोब", "Summary"),
        .kClose: ("दिन का हिसाब", "दिवसाचा हिशोब", "Day end"),
        .kDues: ("सबका बाकी", "सर्वांचे बाकी", "All dues"),
        .kOpen: ("खाता", "खाते", "Ledger"),
        .kConfirm: ("हाँ", "हो", "Yes"),
        .kCancel: ("नहीं", "नाही", "No"),
        .save: ("सेव", "सेव्ह", "Save"),
        .cancel: ("रद्द", "रद्द", "Cancel"),
        .isRight: ("सही है?", "बरोबर आहे का?", "Is that right?"),
        .sayYesOrTap: ("“हाँ” बोलिए या सेव दबाइए", "“हो” म्हणा किंवा सेव्ह दाबा", "Say “yes” or tap Save"),
        .newCustomer: ("नया ग्राहक", "नवीन ग्राहक", "New customer"),
        .willGetNumber: ("नंबर %@ मिलेगा", "नंबर %@ मिळेल", "Gets number %@"),
        .number: ("नंबर", "नंबर", "Number"),
        .amount: ("रकम", "रक्कम", "Amount"),
        .tapNotes: ("नोट और सिक्के दबाकर रकम बनाइए", "नोटा आणि नाणी दाबून रक्कम बनवा", "Tap notes and coins to build the amount"),
        .clearAmount: ("रकम मिटाएँ", "रक्कम पुसा", "Clear amount"),
        .done: ("हो गया", "झाले", "Done"),
        .pickCustomer: ("ग्राहक चुनिए", "ग्राहक निवडा", "Pick a customer"),
        .whatGiven: ("क्या दिया", "काय दिले", "What was given"),
        .changeKind: ("उधार या जमा बदलें", "उधार किंवा जमा बदला", "Switch credit or paid"),
        .changeCustomer: ("ग्राहक बदलें", "ग्राहक बदला", "Change customer"),
        .changeAmount: ("रकम बदलें", "रक्कम बदला", "Change amount"),
        .name: ("नाम", "नाव", "Name"),
        .phone: ("फ़ोन", "फोन", "Phone"),
        .replyLanguage: ("रिमाइंडर की भाषा", "रिमाइंडरची भाषा", "Reminder language"),

        .nowDue: ("अब बाकी", "आता बाकी", "Now due"),
        .ticketTapToClose: ("बंद करने के लिए दबाइए", "बंद करण्यासाठी दाबा", "Tap to close"),
        .saved: ("सेव हो गया", "सेव्ह झाले", "Saved"),

        .byNumber: ("नंबर से", "नंबरने", "By number"),
        .byDue: ("बाकी से", "बाकीने", "By due"),
        .allClear: ("हिसाब साफ़", "हिशोब पूर्ण", "All clear"),
        .advance: ("एडवांस", "आगाऊ", "Advance"),
        .balance: ("बाकी", "बाकी", "Balance"),
        .entries: ("एंट्री", "नोंदी", "entries"),
        .noEntries: ("कोई एंट्री नहीं", "नोंद नाही", "No entries"),
        .addCustomer: ("नया ग्राहक जोड़ें", "नवीन ग्राहक जोडा", "Add a customer"),
        .remind: ("याद दिलाएँ", "आठवण करा", "Remind"),
        .call: ("कॉल", "कॉल", "Call"),
        .photo: ("फ़ोटो", "फोटो", "Photo"),
        .camera: ("कैमरा", "कॅमेरा", "Camera"),
        .library: ("गैलरी से", "गॅलरीतून", "From photos"),
        .removePhoto: ("फ़ोटो हटाएँ", "फोटो काढा", "Remove photo"),
        .deleteEntry: ("एंट्री हटाएँ", "नोंद काढा", "Delete entry"),
        .deleteEntryAsk: ("यह एंट्री हमेशा के लिए हट जाएगी।", "ही नोंद कायमची काढली जाईल.", "This entry will be removed for good."),
        .delete: ("हटाएँ", "काढा", "Delete"),
        .reminderTitle: ("रिमाइंडर", "रिमाइंडर", "Reminder"),
        .whatsapp: ("व्हाट्सऐप", "व्हॉट्सॲप", "WhatsApp"),
        .sms: ("SMS", "SMS", "SMS"),
        .copy: ("कॉपी", "कॉपी", "Copy"),
        .copied: ("कॉपी हो गया", "कॉपी झाले", "Copied"),
        .play: ("सुनाएँ", "ऐकवा", "Play"),
        .share: ("भेजें", "पाठवा", "Share"),

        .month: ("महीना", "महिना", "Month"),
        .prevMonth: ("पिछला महीना", "मागचा महिना", "Previous month"),
        .nextMonth: ("अगला महीना", "पुढचा महिना", "Next month"),

        .deNoPay: ("आज किसी ने जमा नहीं किया", "आज कोणी पैसे भरले नाहीत", "Nobody paid today"),
        .deNoCredit: ("आज किसी ने उधार नहीं लिया", "आज कोणी उधार घेतले नाही", "No credit given today"),
        .deOneEntry: ("1 एंट्री", "1 नोंद", "1 entry"),
        .deEntries: ("%@ एंट्री", "%@ नोंदी", "%@ entries"),
        .deMore: ("और %@", "आणखी %@", "%@ more"),
        .dayEndFailed: ("आज का हिसाब नहीं बन पाया।", "आजचा हिशोब तयार झाला नाही.", "Today's summary could not be made."),

        .shopSection: ("दुकान", "दुकान", "Shop"),
        .shopName: ("दुकान का नाम", "दुकानाचे नाव", "Shop name"),
        .ownerName: ("मालिक का नाम", "मालकाचे नाव", "Owner's name"),
        .shopPhone: ("दुकान का फ़ोन", "दुकानाचा फोन", "Shop phone"),
        .upiId: ("UPI आईडी", "UPI आयडी", "UPI ID"),
        .language: ("भाषा", "भाषा", "Language"),
        .voiceSection: ("आवाज़", "आवाज", "Voice"),
        .speakReplies: ("जवाब बोलकर सुनाएँ", "उत्तर बोलून सांगा", "Speak replies aloud"),
        .autoListen: ("सवाल के बाद अपने-आप सुनें", "प्रश्नानंतर आपोआप ऐका", "Listen again after a question"),
        .speechEngine: ("आवाज़ पहचान", "आवाज ओळख", "Speech recognition"),
        .download: ("डाउनलोड", "डाउनलोड", "Download"),
        .downloading: ("डाउनलोड हो रहा है…", "डाउनलोड होत आहे…", "Downloading…"),
        .feelSection: ("आवाज़ और कंपन", "आवाज आणि कंपन", "Sound and touch"),
        .sounds: ("टिकट मशीन की आवाज़", "तिकीट मशीनचा आवाज", "Ticket machine sounds"),
        .haptics: ("कंपन", "कंपन", "Vibration"),
        .aiSection: ("Apple Intelligence", "Apple Intelligence", "Apple Intelligence"),
        .useAI: ("मुश्किल वाक्य समझने में मदद लें", "कठीण वाक्य समजायला मदत घ्या", "Help with hard sentences"),
        .aiOn: ("इस iPhone पर चालू है। कुछ भी बाहर नहीं जाता।", "या iPhone वर चालू आहे. काहीही बाहेर जात नाही.", "Ready on this iPhone. Nothing leaves the phone."),
        .aiOff: ("iPhone की सेटिंग में Apple Intelligence चालू कीजिए।", "iPhone सेटिंगमध्ये Apple Intelligence चालू करा.", "Turn on Apple Intelligence in iPhone Settings."),
        .aiNotReady: ("मॉडल तैयार हो रहा है। थोड़ी देर बाद।", "मॉडेल तयार होत आहे. थोड्या वेळाने.", "The model is getting ready. Try later."),
        .aiUnsupported: ("यह iPhone Apple Intelligence नहीं चलाता। ऐप इसके बिना भी पूरा चलता है।", "हा iPhone Apple Intelligence चालवत नाही. ॲप त्याशिवायही पूर्ण चालते.", "This iPhone can't run Apple Intelligence. The app works fully without it."),
        .dataSection: ("डेटा", "डेटा", "Data"),
        .seedDemo: ("डेमो ग्राहक जोड़ें", "डेमो ग्राहक जोडा", "Add demo customers"),
        .seedDone: ("डेमो ग्राहक जुड़ गए।", "डेमो ग्राहक जोडले.", "Demo customers added."),
        .exportBackup: ("बैकअप बनाएँ", "बॅकअप बनवा", "Export backup"),
        .importBackup: ("बैकअप से वापस लाएँ", "बॅकअपमधून परत आणा", "Restore from backup"),
        .importAsk: ("अभी का सारा हिसाब बैकअप से बदल जाएगा।", "आताचा सगळा हिशोब बॅकअपने बदलला जाईल.", "Everything in the book now will be replaced by the backup."),
        .importDone: ("बैकअप वापस आ गया।", "बॅकअप परत आला.", "Backup restored."),
        .importFailed: ("यह BolKhata का बैकअप नहीं है", "हा BolKhata चा बॅकअप नाही", "This is not a BolKhata backup"),
        .eraseAll: ("सब डेटा मिटाएँ", "सर्व डेटा पुसा", "Erase all data"),
        .eraseAsk: ("सारे ग्राहक और एंट्री हमेशा के लिए मिट जाएँगे।", "सर्व ग्राहक आणि नोंदी कायमच्या पुसल्या जातील.", "All customers and entries will be erased for good."),
        .setupAgain: ("दुकान की जानकारी फिर से बोलकर भरें", "दुकानाची माहिती पुन्हा बोलून भरा", "Set up the shop again by voice"),
        .about: ("ऐप", "ॲप", "App"),
        .speechOnDevice: ("इस iPhone पर, बिना इंटरनेट", "या iPhone वर, इंटरनेटशिवाय", "On this iPhone, works offline"),
        .speechDownloadable: ("ऑफ़लाइन मॉडल डाउनलोड हो सकता है", "ऑफलाइन मॉडेल डाउनलोड करता येईल", "Offline model can be downloaded"),
        .speechLegacyOnDevice: ("इस iPhone पर (डिक्टेशन)", "या iPhone वर (डिक्टेशन)", "On this iPhone (dictation)"),
        .speechServer: ("इंटरनेट से", "इंटरनेटवरून", "Uses the internet"),
        .speechUnavailableShort: ("उपलब्ध नहीं", "उपलब्ध नाही", "Not available"),

        .obWelcome: ("नमस्ते। मैं आपका बोलता खाता हूँ।", "नमस्कार. मी तुमचे बोलणारे खाते आहे.", "Hello. I am your talking ledger."),
        .obLang: ("आप किस भाषा में बोलेंगे?", "तुम्ही कोणत्या भाषेत बोलाल?", "Which language will you speak?"),
        .obShop: ("आपकी दुकान का नाम क्या है?", "तुमच्या दुकानाचे नाव काय आहे?", "What is your shop called?"),
        .obOwner: ("आपका नाम क्या है?", "तुमचे नाव काय आहे?", "What is your name?"),
        .obUpi: ("आपकी UPI आईडी या फ़ोन नंबर क्या है? नहीं है तो छोड़ दीजिए।", "तुमचा UPI आयडी किंवा फोन नंबर काय आहे? नसेल तर सोडून द्या.", "What is your UPI ID or phone number? Skip if you don't have one."),
        .obUpiBad: ("यह UPI आईडी या फ़ोन नंबर जैसा नहीं लगा। जैसे: ramesh@okaxis या 98765 43210", "हा UPI आयडी किंवा फोन नंबर वाटत नाही. उदा: ramesh@okaxis किंवा 98765 43210", "That doesn't look like a UPI ID or phone number. Like: ramesh@okaxis or 98765 43210"),
        .obDone: ("सब तैयार है। अब कहीं भी दबाइए और हिसाब बोलिए।", "सर्व तयार आहे. आता कुठेही दाबा आणि हिशोब बोला.", "All set. Now tap anywhere and say the entry."),
        .obSkip: ("छोड़ें", "सोडा", "Skip"),
        .obSkipAll: ("बाद में", "नंतर", "Later"),
        .obAgain: ("फिर से", "पुन्हा", "Again"),
        .obOk: ("ठीक है", "बरोबर", "Right"),
        .obTapToAnswer: ("दबाइए और जवाब बोलिए", "दाबा आणि उत्तर बोला", "Tap and say the answer"),
        .obType: ("लिखकर भरें", "लिहून भरा", "Type instead"),
    ]
}

extension S {
    func callAsFunction(_ lang: Lang) -> String { L10n.t(self, lang) }
}

extension L10n {
    /// "3 एंट्री", "1 नोंद" / "3 नोंदी", "1 entry" / "3 entries": the engine's dayEndWords(lang).n, which is a
    /// function and does not cross as JSON.
    static func entries(_ k: Int, _ lang: Lang) -> String {
        k == 1 ? t(.deOneEntry, lang) : String(format: t(.deEntries, lang), String(k))
    }

    /// "और 2", "आणखी 2", "2 more": the engine's dayEndWords(lang).more.
    static func more(_ k: Int, _ lang: Lang) -> String { String(format: t(.deMore, lang), String(k)) }
}
