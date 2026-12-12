import AVFAudio
import Foundation

/// Speaks replies aloud in hi-IN, mr-IN or en-IN. `say` returns when the sentence has been spoken (or cut off),
/// so the app can listen again right after a question without hearing itself.
@MainActor
final class Speaker: NSObject, AVSpeechSynthesizerDelegate {
    private let synthesizer = AVSpeechSynthesizer()
    private var current: ObjectIdentifier?
    private var waiting: CheckedContinuation<Void, Never>?

    var isSpeaking: Bool { synthesizer.isSpeaking }

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func say(_ text: String, lang: Lang) async {
        stop()
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        let utterance = AVSpeechUtterance(string: clean)
        utterance.voice = Self.voice(for: lang)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.96
        utterance.preUtteranceDelay = 0.05
        current = ObjectIdentifier(utterance)
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            waiting = continuation
            synthesizer.speak(utterance)
        }
    }

    func stop() {
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        finish(nil)
    }

    private func finish(_ id: ObjectIdentifier?) {
        if let id, id != current { return }
        current = nil
        waiting?.resume()
        waiting = nil
    }

    /// The best installed voice for the language. Marathi falls back to a Hindi voice, which reads Devanagari.
    static func voice(for lang: Lang) -> AVSpeechSynthesisVoice? {
        let codes = lang == .mr ? ["mr-IN", "hi-IN"] : [lang.bcp47]
        for code in codes {
            let voices = AVSpeechSynthesisVoice.speechVoices().filter { $0.language == code }
            if let best = voices.max(by: { $0.quality.rawValue < $1.quality.rawValue }) { return best }
            if let v = AVSpeechSynthesisVoice(language: code) { return v }
        }
        return AVSpeechSynthesisVoice(language: lang == .en ? "en-IN" : "hi-IN")
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        Task { @MainActor in self.finish(id) }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        Task { @MainActor in self.finish(id) }
    }
}
