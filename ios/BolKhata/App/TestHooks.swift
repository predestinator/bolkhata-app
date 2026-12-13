import Foundation

#if DEBUG
/// Simulator automation (ios/scripts/voice-qa.sh): Darwin notifications press and release the talk button, so a spoken
/// test line can be a held one. `xcrun simctl spawn <udid> notifyutil -p com.sahilbhalerao.bolkhata.hold.start` (… .end).
/// Debug builds only; nothing is listened for in a release build.
@MainActor
enum TestHooks {
    static let start = "com.sahilbhalerao.bolkhata.hold.start"
    static let end = "com.sahilbhalerao.bolkhata.hold.end"
    /// Plays Documents/inject.wav (16 kHz mono 16-bit PCM WAV) into the stream as one held sentence, with the microphone
    /// shut meanwhile: a test line without the room (voice-qa at a noisy venue heard the people around it).
    static let inject = "com.sahilbhalerao.bolkhata.inject"
    /// True from the first file played in until the app quits: the microphone's frames are dropped for the whole test,
    /// so the room around the Mac never reaches the stream (not even in the server's pre-roll).
    static var injecting = false
    private static var playing = false
    private static weak var model: AppModel?
    private static var installed = false

    static func install(_ m: AppModel) {
        model = m
        guard !installed else { return }
        installed = true
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        for name in [start, end] {
            CFNotificationCenterAddObserver(center, nil, { _, _, name, _, _ in
                let isStart = (name?.rawValue as String?) == TestHooks.start
                Task { @MainActor in
                    blog("test.hold", .debug, ["state": isStart ? "start" : "end"])
                    if isStart { TestHooks.model?.holdBegan() } else { TestHooks.model?.holdEnded() }
                }
            }, name as CFString, nil, .deliverImmediately)
        }
        CFNotificationCenterAddObserver(center, nil, { _, _, _, _, _ in
            Task { @MainActor in await TestHooks.playInject() }
        }, inject as CFString, nil, .deliverImmediately)
    }

    /// The PCM samples of a WAV file (its `data` chunk), or nil.
    nonisolated static func pcm(wav: Data) -> Data? {
        guard wav.count > 12, String(decoding: wav[0..<4], as: UTF8.self) == "RIFF" else { return nil }
        var i = 12
        while i + 8 <= wav.count {
            let id = String(decoding: wav[i..<i + 4], as: UTF8.self)
            let size = Int(wav[i + 4]) | Int(wav[i + 5]) << 8 | Int(wav[i + 6]) << 16 | Int(wav[i + 7]) << 24
            // A data size of 0 (or past the end) means the writer never filled it in: take the rest of the file.
            if id == "data" { return wav.subdata(in: (i + 8)..<(size > 0 ? min(wav.count, i + 8 + size) : wav.count)) }
            i += 8 + size + (size & 1)
        }
        return nil
    }

    static func playInject() async {
        guard let m = model, !playing else { return }
        let url = URL.documentsDirectory.appending(path: "inject.wav")
        guard let wav = try? Data(contentsOf: url), let pcm = pcm(wav: wav) else {
            blog("test.inject", .warn, ["error": "no inject.wav"]); return
        }
        injecting = true
        playing = true
        defer { playing = false }
        blog("test.inject", .debug, ["bytes": pcm.count])
        // Silence first, so the server's pre-roll holds no room sound.
        for _ in 0..<8 { m.stream.send(audio: Data(count: 3200)); try? await Task.sleep(for: .milliseconds(100)) }
        m.holdBegan()
        var off = 0
        let frame = 3200 // 100 ms
        while off < pcm.count {
            m.stream.send(audio: pcm.subdata(in: off..<min(pcm.count, off + frame)))
            off += frame
            try? await Task.sleep(for: .milliseconds(100))
        }
        for _ in 0..<5 { m.stream.send(audio: Data(count: frame)); try? await Task.sleep(for: .milliseconds(100)) }
        m.holdEnded()
    }
}
#endif
