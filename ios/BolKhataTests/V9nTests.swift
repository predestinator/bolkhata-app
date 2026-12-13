import Foundation
import Testing
@testable import BolKhata

// v9n: no set-up screen at launch (the shop's details are asked on the counter, in context), the counter is never found
// paused, and a language switched by speech shows in its own letters. Results go into locals before #expect.

struct LangLettersTests {
    @Test func everyLanguageShowsItsOwnScript() {
        for lang in Lang.allCases {
            let letters = LangLetters.letters(lang)
            let scalars = letters.unicodeScalars.filter { !$0.properties.isWhitespace }
            #expect(!scalars.isEmpty, "\(lang) has letters")
            if let block = lang.scriptBlock {
                let inScript = scalars.allSatisfy { $0.value >= block && $0.value < block + 0x80 }
                #expect(inScript, "\(lang) letters are in its own script")
            } else {
                let latin = scalars.allSatisfy { $0.isASCII && $0.properties.isAlphabetic }
                #expect(latin, "English letters are Latin")
            }
        }
    }

    @Test func theLettersAsAsked() {
        let hindi = LangLetters.letters(.hi)
        let bengali = LangLetters.letters(.bn)
        let marathi = LangLetters.letters(.mr)
        let english = LangLetters.letters(.en)
        #expect(hindi == "अ आ क")
        #expect(bengali == "অ আ ক")
        #expect(marathi == "अ आ ळ")
        #expect(english == "A a")
    }

    @Test func hindiAndMarathiShareLettersButNotTheSpectacle() {
        let same = LangLetters.letters(.hi) == LangLetters.letters(.mr)
        let all = Set(Lang.allCases.map(LangLetters.letters))
        #expect(!same)
        #expect(all.count == Lang.allCases.count)
    }
}

struct SessionLangTests {
    @Test func theSessionsLanguageEventSwitches() {
        let tamil = SessionLang.switched(["lock:who", "lang:ta", "ready"])
        let odia = SessionLang.switched(["lang:od"])
        let lastWins = SessionLang.switched(["lang:bn", "lang:te"])
        #expect(tamil == .ta)
        #expect(odia == .or)
        #expect(lastWins == .te)
    }

    @Test func noEventNoSwitch() {
        let none = SessionLang.switched(["lock:amount", "saved"])
        let unknown = SessionLang.switched(["lang:xx"])
        let empty = SessionLang.switched([])
        #expect(none == nil)
        #expect(unknown == nil)
        #expect(empty == nil)
    }
}

struct LaunchListeningTests {
    @Test func aPauseNeverOutlivesALaunchOrTheBackground() {
        let launch = LaunchListening.keepsPause(true, through: .launch)
        let background = LaunchListening.keepsPause(true, through: .background)
        let sheet = LaunchListening.keepsPause(true, through: .inactive)
        let notPaused = LaunchListening.keepsPause(false, through: .inactive)
        #expect(!launch)
        #expect(!background)
        #expect(sheet)
        #expect(!notPaused)
    }

    @Test func theCounterListensFromLaunch() {
        let paused = LaunchListening.keepsPause(false, through: .launch)
        let atLaunch = LaunchListening.listens(onScreen: true, idle: true, paused: paused, quiet: false)
        #expect(atLaunch)
    }

    @Test func pausedHiddenBusyOrScreenshotsDoNotListen() {
        let paused = LaunchListening.listens(onScreen: true, idle: true, paused: true, quiet: false)
        let hidden = LaunchListening.listens(onScreen: false, idle: true, paused: false, quiet: false)
        let busy = LaunchListening.listens(onScreen: true, idle: false, paused: false, quiet: false)
        let screenshots = LaunchListening.listens(onScreen: true, idle: true, paused: false, quiet: true)
        #expect(!paused)
        #expect(!hidden)
        #expect(!busy)
        #expect(!screenshots)
    }

    @Test func backFromTheBackgroundAfterAPauseListensAgain() {
        let after = LaunchListening.keepsPause(true, through: .background)
        let listens = LaunchListening.listens(onScreen: true, idle: true, paused: after, quiet: false)
        #expect(listens)
    }
}

struct SetupAsksTests {
    private let start = Date(timeIntervalSince1970: 1_800_000_000)
    private let name = Data(#"{"intent":"deal","who":{"newName":"Ganesh Kirana"}}"#.utf8)
    private let credit = Data(#"{"intent":"deal","kind":"credit","amount":200,"who":{"newName":"Ramesh"}}"#.utf8)

    @Test func theDetailsAreAskedInOrderAndOnlyWhatIsMissing() {
        let asks = SetupAsks()
        let fresh = asks.current(SetupAsks.Have())
        let hasShop = asks.current(SetupAsks.Have(shop: true))
        let hasAll = asks.current(SetupAsks.Have(shop: true, owner: true, upi: true))
        #expect(fresh == .shop)
        #expect(hasShop == .owner)
        #expect(hasAll == nil)
    }

    @Test func eachQuestionIsSpokenOnce() {
        var asks = SetupAsks()
        let first = asks.ask(.shop, at: start, voice: true)
        let again = asks.ask(.shop, at: start.addingTimeInterval(60), voice: true)
        var quiet = SetupAsks()
        let textOnly = quiet.ask(.shop, at: start, voice: false)
        #expect(first)
        #expect(!again)
        #expect(!textOnly)
        #expect(quiet.isAsked(.shop))
    }

    @Test func theAnswerWindowOpensWithTheQuestion() {
        var asks = SetupAsks()
        let before = asks.isFresh(.shop, at: start)
        _ = asks.ask(.shop, at: start, voice: false)
        let during = asks.isFresh(.shop, at: start.addingTimeInterval(10))
        let after = asks.isFresh(.shop, at: start.addingTimeInterval(SetupAsks.answerWindow + 1))
        let other = asks.isFresh(.owner, at: start.addingTimeInterval(10))
        #expect(!before)
        #expect(during)
        #expect(!after)
        #expect(!other)
    }

    @Test func anAnswerRightAfterTheQuestionCountsWithoutAHold() {
        var asks = SetupAsks()
        _ = asks.ask(.shop, at: start, voice: true)
        let out = asks.hear("ganesh kirana", held: false, dealish: SetupAsks.dealish(name), have: SetupAsks.Have(), at: start.addingTimeInterval(4))
        #expect(out == .store(.shop, "Ganesh Kirana"))
    }

    @Test func talkLongAfterTheQuestionIsNotAnAnswerUnlessHeld() {
        var asks = SetupAsks()
        _ = asks.ask(.shop, at: start, voice: true)
        let late = start.addingTimeInterval(SetupAsks.answerWindow + 1)
        let ambient = asks.hear("ganesh kirana", held: false, dealish: false, have: SetupAsks.Have(), at: late)
        let held = asks.hear("ganesh kirana", held: true, dealish: false, have: SetupAsks.Have(), at: late)
        #expect(ambient == .none)
        #expect(held == .store(.shop, "Ganesh Kirana"))
    }

    @Test func nothingCountsBeforeTheQuestionUnlessHeld() {
        var asks = SetupAsks()
        let ambient = asks.hear("Sahil", held: false, dealish: false, have: SetupAsks.Have(shop: true), at: start)
        let held = asks.hear("मेरा नाम सहिल है", held: true, dealish: false, have: SetupAsks.Have(shop: true), at: start)
        #expect(ambient == .none)
        #expect(held == .store(.owner, "सहिल"))
    }

    @Test func aDealIsNeverAName() {
        var asks = SetupAsks()
        _ = asks.ask(.shop, at: start, voice: true)
        let dealish = SetupAsks.dealish(credit)
        let out = asks.hear("Ramesh ko 200 udhaar", held: true, dealish: dealish, have: SetupAsks.Have(), at: start.addingTimeInterval(3))
        let yes = asks.hear("haan", held: false, dealish: false, have: SetupAsks.Have(), at: start.addingTimeInterval(5))
        let no = asks.hear("nahi", held: true, dealish: false, have: SetupAsks.Have(), at: start.addingTimeInterval(6))
        #expect(dealish)
        #expect(out == .none)
        #expect(yes == .none)
        #expect(no == .none)
    }

    @Test func readingsAboutTheBookAreDealish() {
        let question = SetupAsks.dealish(Data(#"{"intent":"dues"}"#.utf8))
        let order = SetupAsks.dealish(Data(#"{"intent":"deal","lines":[{"dish":"dosa","qty":2}]}"#.utf8))
        let nameOnly = SetupAsks.dealish(name)
        let nullAmount = SetupAsks.dealish(Data(#"{"intent":"none","amount":null,"kind":null}"#.utf8))
        let garbage = SetupAsks.dealish(Data("not json".utf8))
        #expect(question)
        #expect(order)
        #expect(!nameOnly)
        #expect(!nullAmount)
        #expect(!garbage)
    }

    @Test func laterPutsTheItemAwayAndTheNextComes() {
        var asks = SetupAsks()
        _ = asks.ask(.shop, at: start, voice: true)
        let out = asks.hear("baad mein", held: false, dealish: false, have: SetupAsks.Have(), at: start.addingTimeInterval(2))
        let next = asks.current(SetupAsks.Have())
        #expect(out == .later(.shop))
        #expect(next == .owner)
    }

    @Test func theUpiItemTakesAPhoneOrAUpiIdOnly() {
        var asks = SetupAsks()
        let have = SetupAsks.Have(shop: true, owner: true)
        _ = asks.ask(.upi, at: start, voice: true)
        let chatter = asks.hear("haan bhai aao", held: false, dealish: false, have: have, at: start.addingTimeInterval(2))
        let phone = asks.hear("98765 43210", held: false, dealish: true, have: have, at: start.addingTimeInterval(4))
        var spoken = SetupAsks()
        let upi = spoken.hear("ramesh at the rate okaxis", held: true, dealish: false, have: have, at: start)
        #expect(chatter == .none)
        #expect(phone == .store(.upi, "9876543210"))
        #expect(upi == .store(.upi, "ramesh@okaxis"))
    }

    @Test func aLongSentenceIsNotAName() {
        var asks = SetupAsks()
        _ = asks.ask(.shop, at: start, voice: true)
        let out = asks.hear("arre bhai woh kal wala maal abhi tak nahi aaya", held: false, dealish: false, have: SetupAsks.Have(),
                            at: start.addingTimeInterval(3))
        #expect(out == .none)
    }

    @Test func setUpOnTheScreenAsksNothingMore() {
        var asks = SetupAsks()
        asks.dismissAll()
        let left = asks.current(SetupAsks.Have())
        #expect(left == nil)
    }

    @Test func whatWasAskedIsKeptOnThePhone() {
        var asks = SetupAsks()
        _ = asks.ask(.shop, at: start, voice: true)
        asks.later(.shop)
        let back = SetupAsks(stored: asks.stored)
        let none = SetupAsks(stored: nil)
        let dismissed: Set<OnboardingView.Step> = back?.dismissed ?? []
        let spoken: Set<OnboardingView.Step> = back?.spoken ?? []
        #expect(back != nil)
        #expect(dismissed == [.shop])
        #expect(spoken == [.shop])
        #expect(none == nil)
    }

    @Test func theQuestionsAreTheSetUpScreensInEveryLanguage() {
        for lang in Lang.allCases {
            let shop = SetupAsks.question(.shop, lang)
            let upi = SetupAsks.question(.upi, lang)
            #expect(shop == L10n.t(.obShop, lang))
            #expect(upi == L10n.t(.obUpiAsk, lang))
        }
    }
}
