import Foundation
import SwiftData
import Testing
@testable import BolKhata

/// The screenshot launch arguments, "Start fresh", "Load demo shop" and the default language.
struct LaunchOptionsTests {
    @Test func readsTheScreenshotArguments() {
        let o = LaunchOptions(arguments: ["BolKhata", "-BKScreen", "check", "-BKLang", "ta", "-BKDemo", "kirana", "-BKReset", "1", "-BKStep", "shop"])
        #expect(o == LaunchOptions(screen: .check, lang: .ta, demo: "kirana", reset: true, step: .shop))
        #expect(!o.isEmpty)
    }

    @Test func ignoresWhatItDoesNotKnow() {
        #expect(LaunchOptions(arguments: ["BolKhata"]).isEmpty)
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen", "nowhere", "-BKLang", "xx", "-BKReset", "0"]).isEmpty)
        // a flag with its value missing
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKScreen"]).isEmpty)
        #expect(LaunchOptions(arguments: ["BolKhata", "-BKLang", "od-IN"]).lang == .or)
    }

    @Test(arguments: Lang.allCases)
    func aSampleSentenceInEveryLanguage(_ l: Lang) {
        let s = SampleSentence.text(l)
        #expect(s.contains("250"))
        if let script = Lang.distinctScript(of: s) { #expect(script == l) }
    }

    @MainActor
    @Test func theCommandFormReads() throws {
        let bundle = ([Bundle.main] + Bundle.allBundles).first { $0.url(forResource: "engine", withExtension: "js") != nil } ?? .main
        let engine = try Engine(bundle: bundle)
        engine.setCustomers(engine.seedCustomers())
        let cmd = engine.interpret(SampleSentence.command, uiLang: .hi)
        #expect(cmd.intent == .entry)
        #expect(cmd.amount == 250)
        #expect(cmd.customer?.id == "c1")
    }
}

@MainActor
struct StartFreshTests {
    /// Held for the whole test: a model instance dies with the container (and context) it was inserted into.
    let container: ModelContainer
    let p: ShopProfile

    init() throws {
        let schema = bolKhataSchema()
        container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        p = ShopProfile(shop: "Ganesh Kirana", owner: "Ganesh", phone: "9876543210", vpa: "ganesh@upi", lang: "ta", onboarded: true,
                        speak: false, autoListen: false, ai: false, sound: false, haptics: false)
        p.defaultLang = "ta"
        container.mainContext.insert(p)
    }

    @Test func resetForgetsEverythingButTheLanguageOnScreen() {
        p.reset()
        #expect(p.shop.isEmpty && p.owner.isEmpty && p.phone.isEmpty && p.vpa.isEmpty)
        #expect(!p.onboarded)
        #expect(p.defaultLang.isEmpty && p.fallbackLanguage == Lang.deviceDefault)
        #expect(p.voice == .auto && p.autoListen && p.ai && p.sound && p.haptics)
        #expect(p.language == .ta)
    }

    @Test func defaultLanguageFallsBackToEnglish() {
        #expect(p.fallbackLanguage == .ta)
        p.defaultLang = ""
        #expect(p.fallbackLanguage == Lang.deviceDefault)
        p.defaultLang = "zz"
        #expect(p.fallbackLanguage == Lang.deviceDefault)
        p.fallbackLanguage = .ml
        #expect(p.defaultLang == "ml")
    }

    @Test func defaultLanguageTravelsInABackup() throws {
        let ledger = Ledger(context: container.mainContext)
        let data = try Backup.export(ledger: ledger, profile: p)
        let parsed = try Backup.parse(data)
        #expect(parsed.settings["defaultLang"] as? String == "ta")
        p.defaultLang = ""
        Backup.restore(parsed, ledger: ledger, profile: p)
        #expect(p.defaultLang == "ta")
        #expect(p.extraSettings == nil)
    }
}
