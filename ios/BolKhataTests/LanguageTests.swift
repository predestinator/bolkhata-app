import Foundation
import SwiftData
import Testing
@testable import BolKhata

/// The eleven languages: codes, tags, scripts, and every label in every one of them.
struct LangTests {
    @Test func elevenLanguagesInOrder() {
        #expect(Lang.allCases.map(\.rawValue) == ["hi", "bn", "mr", "te", "ta", "gu", "kn", "or", "ml", "pa", "en"])
    }

    @Test(arguments: Lang.allCases)
    func roundTrips(_ l: Lang) throws {
        #expect(Lang(rawValue: l.rawValue) == l)
        #expect(Lang(code: l.rawValue) == l)
        #expect(Lang(tag: l.bcp47) == l)
        #expect(Lang(tag: l.aiTag) == l)
        #expect(Lang(tag: l.bcp47.uppercased().replacingOccurrences(of: "-", with: "_")) == l)
        #expect(l.bcp47 == "\(l.rawValue)-IN")
        #expect(!l.nativeName.isEmpty && !l.englishName.isEmpty)
        let data = try JSONEncoder().encode([l])
        #expect(String(decoding: data, as: UTF8.self) == "[\"\(l.rawValue)\"]")
        #expect(try JSONDecoder().decode([Lang].self, from: data) == [l])
    }

    @Test func odiaAndUnknownTags() {
        #expect(Lang.or.bcp47 == "or-IN")
        #expect(Lang.or.aiTag == "od-IN")
        #expect(Lang.ta.aiTag == "ta-IN")
        #expect(Lang(tag: "od-IN") == .or)
        #expect(Lang(tag: "xx") == nil)
        #expect(Lang(tag: "") == nil)
        #expect(Lang(tag: nil) == nil)
        #expect(Lang(code: "xx") == .hi)
        #expect(Lang(code: nil) == .hi)
    }

    @Test func tellsScriptsApart() {
        #expect(Lang.distinctScript(of: "ரமேஷ் 120 கடன்") == .ta)
        #expect(Lang.distinctScript(of: "রমেশ ১২০ ধার") == .bn)
        #expect(Lang.distinctScript(of: "ଓଡ଼ିଆ") == .or)
        #expect(Lang.distinctScript(of: "ਪੰਜਾਬੀ") == .pa)
        #expect(Lang.distinctScript(of: "ಕನ್ನಡ") == .kn)
        #expect(Lang.distinctScript(of: "രമേശ് 120") == .ml)
        #expect(Lang.distinctScript(of: "रमेश को 120 उधार") == nil)
        #expect(Lang.distinctScript(of: "Ramesh 120 credit") == nil)
    }

    @Test func namesShowInAScriptTheReaderReads() {
        let p = DayEnd.Person(id: "c1", no: 1, name: "Ramesh Patil", nameDev: "रमेश पाटील", amount: 120, count: 1)
        #expect(p.displayName(.hi) == "रमेश पाटील")
        #expect(p.displayName(.mr) == "रमेश पाटील")
        #expect(p.displayName(.ta) == "Ramesh Patil")
        #expect(p.displayName(.en) == "Ramesh Patil")
    }
}

struct StringsTests {
    @Test(arguments: Lang.allCases)
    func everyKeyInEveryLanguage(_ l: Lang) {
        let table = L10n.table(l)
        let english = L10n.table(.en)
        #expect(table.count == S.allCases.count)
        for key in S.allCases {
            let value = table[key] ?? ""
            #expect(!value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, "\(l.rawValue).\(key.rawValue) is empty")
            // Same placeholders as English, so String(format:) never reads past its arguments.
            #expect(Self.placeholders(value) == Self.placeholders(english[key] ?? ""), "\(l.rawValue).\(key.rawValue) placeholders")
        }
    }

    @Test(arguments: Lang.allCases)
    func formatsWithItsArguments(_ l: Lang) {
        let line = String(format: L10n.t(.langSwitched, l), l.nativeName)
        #expect(line.contains(l.nativeName))
        #expect(L10n.entries(3, l).contains("3"))
        #expect(VoiceMode.allCases.allSatisfy { !L10n.t($0.label, l).isEmpty })
    }

    private static func placeholders(_ s: String) -> Int { s.components(separatedBy: "%@").count - 1 }
}

@MainActor
struct VoicePlanTests {
    @Test func textNeverSpeaks() {
        for on in [false, true] {
            #expect(VoicePlan.choose(.text, aiReady: on, cached: on, goodDevice: on, anyDevice: on) == .text)
        }
    }

    @Test func autoPrefersAIThenAGoodVoiceThenText() {
        #expect(VoicePlan.choose(.auto, aiReady: true, cached: false, goodDevice: true, anyDevice: true) == .ai)
        // A phrase heard before plays from the cache with no network.
        #expect(VoicePlan.choose(.auto, aiReady: false, cached: true, goodDevice: false, anyDevice: false) == .ai)
        #expect(VoicePlan.choose(.auto, aiReady: false, cached: false, goodDevice: true, anyDevice: true) == .device)
        // Only the robotic compact voice is installed: text, not that.
        #expect(VoicePlan.choose(.auto, aiReady: false, cached: false, goodDevice: false, anyDevice: true) == .text)
        #expect(VoicePlan.choose(.auto, aiReady: false, cached: false, goodDevice: false, anyDevice: false) == .text)
    }

    @Test func aiModeIsAIOrText() {
        #expect(VoicePlan.choose(.ai, aiReady: true, cached: false, goodDevice: false, anyDevice: false) == .ai)
        #expect(VoicePlan.choose(.ai, aiReady: false, cached: true, goodDevice: false, anyDevice: false) == .ai)
        #expect(VoicePlan.choose(.ai, aiReady: false, cached: false, goodDevice: true, anyDevice: true) == .text)
    }

    @Test func deviceModeTakesAnyInstalledVoice() {
        #expect(VoicePlan.choose(.device, aiReady: true, cached: true, goodDevice: false, anyDevice: true) == .device)
        #expect(VoicePlan.choose(.device, aiReady: true, cached: true, goodDevice: false, anyDevice: false) == .text)
    }

    @Test func marathiMayBorrowAHindiVoice() {
        #expect(Speaker.voiceLanguages(for: .mr) == ["mr-IN", "hi-IN"])
        #expect(Speaker.voiceLanguages(for: .ta) == ["ta-IN"])
        #expect(Speaker.voiceLanguages(for: .en).first == "en-IN")
    }

    @Test func voiceModeKeepsSpeakInStep() throws {
        let schema = bolKhataSchema()
        let container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        let p = ShopProfile()
        container.mainContext.insert(p)
        #expect(p.voice == .auto)
        p.voice = .text
        #expect(!p.speak)
        p.voice = .ai
        #expect(p.speak && p.voice == .ai)
        // A web backup has only `speak`: off means text only, on brings the chosen voice back.
        p.speak = false
        #expect(p.voice == .text)
        p.speak = true
        #expect(p.voice == .ai)
    }
}

struct VoiceCacheTests {
    @Test func keysAreStableAndPerLanguage() {
        let a = VoiceCache.key(text: "₹120 उधार", lang: .hi)
        #expect(a == VoiceCache.key(text: "₹120 उधार", lang: .hi))
        #expect(a != VoiceCache.key(text: "₹120 उधार", lang: .mr))
        #expect(a.count == 64)
    }

    @Test func storesReadsAndTrims() {
        let dir = FileManager.default.temporaryDirectory.appending(path: "tts-test-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: dir) }
        let cache = VoiceCache(directory: dir)
        cache.store(Data(repeating: 1, count: 1000), for: "a")
        #expect(cache.data(for: "a")?.count == 1000)
        #expect(cache.data(for: "b") == nil)
        cache.store(Data(repeating: 2, count: 1000), for: "b")
        cache.trim(maxBytes: 1500)
        #expect([cache.data(for: "a"), cache.data(for: "b")].compactMap { $0 }.count == 1)
    }
}

struct LanguageSwitchTests {
    @Test func switchesWhenSureAndDifferent() {
        #expect(LanguageSwitch.decide(lang: "ta", prob: 0.93, current: .hi) == .ta)
        #expect(LanguageSwitch.decide(lang: "ta", prob: 0.6, current: .hi) == .ta)
        #expect(LanguageSwitch.decide(lang: "en", prob: 0.8, current: .mr) == .en)
    }

    @Test func staysWhenUnsureSameOrUnknown() {
        #expect(LanguageSwitch.decide(lang: "ta", prob: 0.59, current: .hi) == nil)
        #expect(LanguageSwitch.decide(lang: "ta", prob: nil, current: .hi) == nil)
        #expect(LanguageSwitch.decide(lang: "hi", prob: 0.99, current: .hi) == nil)
        #expect(LanguageSwitch.decide(lang: nil, prob: 0.99, current: .hi) == nil)
        #expect(LanguageSwitch.decide(lang: "ur", prob: 0.99, current: .hi) == nil)
    }

    @Test func readsTheAITagWhenTheCodeIsMissing() {
        #expect(LanguageSwitch.decide(lang: nil, aiLang: "od-IN", prob: 0.8, current: .en) == .or)
        #expect(LanguageSwitch.confident(lang: "ta", aiLang: "ta-IN", prob: 0.7) == .ta)
        #expect(LanguageSwitch.confident(lang: "ta", prob: 0.2) == nil)
    }
}

struct OnboardingLanguageTests {
    @Test func readsLanguageNamesInAnyScript() {
        #expect(Onboarding.language(in: "Tamil") == .ta)
        #expect(Onboarding.language(in: "தமிழ்") == .ta)
        #expect(Onboarding.language(in: "तमिल में बोलूँगा") == .ta)
        #expect(Onboarding.language(in: "bangla please") == .bn)
        #expect(Onboarding.language(in: "বাংলা") == .bn)
        #expect(Onboarding.language(in: "oriya") == .or)
        #expect(Onboarding.language(in: "ஆங்கிலம்") == .en)
        #expect(Onboarding.language(in: "हिंदी") == .hi)
        #expect(Onboarding.language(in: "रमेश को 120 उधार") == nil)
        for l in Lang.allCases {
            #expect(Onboarding.language(in: l.nativeName) == l)
            #expect(Onboarding.language(in: l.englishName) == l)
        }
    }
}

struct RecorderTests {
    @Test func wavHeader() {
        let pcm = Data(repeating: 0, count: 3200)
        let wav = UtteranceRecorder.wav(pcm: pcm, sampleRate: 16_000)
        func le32(_ at: Int) -> Int { Int(wav[at]) | Int(wav[at + 1]) << 8 | Int(wav[at + 2]) << 16 | Int(wav[at + 3]) << 24 }
        func le16(_ at: Int) -> Int { Int(wav[at]) | Int(wav[at + 1]) << 8 }
        #expect(wav.count == 44 + 3200)
        #expect(String(decoding: wav[0..<4], as: UTF8.self) == "RIFF")
        #expect(String(decoding: wav[8..<16], as: UTF8.self) == "WAVEfmt ")
        #expect(String(decoding: wav[36..<40], as: UTF8.self) == "data")
        #expect(le32(4) == 36 + 3200)
        #expect(le16(20) == 1) // PCM
        #expect(le16(22) == 1) // mono
        #expect(le32(24) == 16_000)
        #expect(le32(28) == 32_000)
        #expect(le16(32) == 2)
        #expect(le16(34) == 16)
        #expect(le32(40) == 3200)
    }

    @Test func nothingHeardIsNotSent() throws {
        let recorder = try #require(UtteranceRecorder())
        #expect(recorder.wav() == nil)
        #expect(recorder.activity == UtteranceRecorder.Activity(seconds: 0, sinceSpeech: nil, full: false))
    }
}

@MainActor
struct ServerTests {
    @Test func theLongestRecordingFitsTheUploadLimit() {
        #expect(28 * UtteranceRecorder.sampleRate * 2 + 44 <= Server.maxUploadBytes)
        #expect(Server.base.scheme == "https")
    }

    @Test func keytermsAreTrimmedAndUnique() {
        #expect(Server.uniqueTerms([" Ramesh ", "ramesh", "", "रमेश", "Imran"]) == ["Ramesh", "रमेश", "Imran"])
    }

    @Test func decodesWhatListeningHeard() throws {
        let json = #"{"text":"ரமேஷ் 120 கடன்","lang":"ta","aiLang":"ta-IN","prob":0.93,"english":"Ramesh 120 credit"}"#
        let heard = try JSONDecoder().decode(Server.Heard.self, from: Data(json.utf8))
        #expect(heard == Server.Heard(text: "ரமேஷ் 120 கடன்", lang: "ta", aiLang: "ta-IN", prob: 0.93, english: "Ramesh 120 credit"))
        let bare = try JSONDecoder().decode(Server.Heard.self, from: Data(#"{"text":"","lang":null,"prob":null}"#.utf8))
        #expect(bare.lang == nil && bare.prob == nil && bare.english == nil)
    }

    @Test func multipartBody() {
        var form = MultipartForm()
        form.field("lang", "auto")
        form.file("audio", filename: "u.wav", type: "audio/wav", data: Data("RIFF".utf8))
        let body = String(decoding: form.finish(), as: UTF8.self)
        #expect(form.contentType == "multipart/form-data; boundary=\(form.boundary)")
        #expect(body.hasPrefix("--\(form.boundary)\r\nContent-Disposition: form-data; name=\"lang\"\r\n\r\nauto\r\n"))
        #expect(body.contains("name=\"audio\"; filename=\"u.wav\"\r\nContent-Type: audio/wav\r\n\r\nRIFF\r\n"))
        #expect(body.hasSuffix("--\(form.boundary)--\r\n"))
    }
}

struct BackupLanguageTests {
    @Test func keepsEveryLanguageOnACustomer() throws {
        let json = #"{"customers":[{"id":"a","no":1,"name":"Murugan","lang":"ta"},{"id":"b","no":2,"name":"X","lang":"xx"}],"entries":[]}"#
        let p = try Backup.parse(Data(json.utf8))
        #expect(p.customers[0]["lang"] as? String == "ta")
        #expect(p.customers[1]["lang"] as? String == "hi")
    }
}
