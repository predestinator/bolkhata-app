import Foundation

/// Every label the app shows or reads out. One table per language in UI/Strings/L10n+xx.swift, each with every key
/// (the tests check). Short and plain on purpose: pictures carry most of the meaning. Spoken replies about the ledger
/// come from the shared engine (src/ledger.js) instead.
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
    case shopSection, shopName, ownerName, shopPhone, upiId, language, voiceSection, autoListen, speechEngine, download, downloading
    case feelSection, sounds, haptics, aiSection, useAI, aiOn, aiOff, aiNotReady, aiUnsupported
    case dataSection, loadDemo, loadDemoAsk, demoLoaded, exportBackup, importBackup, importAsk, importDone, importFailed, startFresh, startFreshAsk
    case setupAgain, about, defaultLang, defaultLangHint
    case connectSection, connectAPI, connectAutomations, connectPOS, comingSoon
    case speechOnDevice, speechDownloadable, speechLegacyOnDevice, speechServer, speechUnavailableShort
    // reply voice and AI listening
    case voiceMode, vmAuto, vmAI, vmDevice, vmText, voiceNow, voiceHint, langSwitched, listenCloud
    // suggestions while speaking, restaurants and menus
    case kOrder, railHint, useNow, paidToday
    case menu, todayOrders, noOrders, table, pickTable, total, payCash, payUpi, onKhata, notPaid, cancelOrder
    case addItem, dishName, price, course, veg, nonveg, menuEmpty, cStarter, cSnack, cMain, cBread, cRice, cDessert, cDrink
    case business, kirana, restaurant, demoRestaurant, loadDemoRestaurantAsk
    // hands-free home: the two halves, the action card, answers to questions (v7)
    case hfListening, hfPaused, hfSpeakCue, hfTapToSave, hfAutoSave, hfToggleHint, undoLast, cardWho, cardHowMuch, kQuestion
    case askOffline, askUnavailable, askFailed
    // v8: the card waits for "haan" or a tap, cards put aside, voice-first set-up
    case hfSayOrTap, hfWaiting, autoSaveSetting, autoSaveHint
    // v9e: press and hold to speak; what may build a card
    case holdToSpeak, cardFrom, cardFromHeld, cardFromAny
    // v9i: a problem in a few calm words
    case errOffline, errTrouble
    case obHeardShop, obHeardOwner, obHeardUpi, obHeardPhone, obLater, obRedoHint, obUpiAsk
    // onboarding
    case obLang, obShop, obOwner, obUpi, obUpiBad, obDone, obSkip, obSkipAll, obAgain, obOk, obTapToAnswer, obType, obWelcome
}

enum L10n {
    /// The label in `lang`. Falls back to English, then to the key, only if a table is incomplete.
    static func t(_ key: S, _ lang: Lang) -> String {
        if let s = table(lang)[key], !s.isEmpty { return s }
        return L10n.en[key] ?? key.rawValue
    }

    /// One language's whole table.
    static func table(_ lang: Lang) -> [S: String] {
        switch lang {
        case .hi: L10n.hi
        case .bn: L10n.bn
        case .mr: L10n.mr
        case .te: L10n.te
        case .ta: L10n.ta
        case .gu: L10n.gu
        case .kn: L10n.kn
        case .or: L10n.or
        case .ml: L10n.ml
        case .pa: L10n.pa
        case .en: L10n.en
        }
    }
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
