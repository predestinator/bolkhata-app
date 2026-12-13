import Foundation

#if DEBUG
/// Simulator automation (ios/scripts/voice-qa.sh): Darwin notifications press and release the talk button, so a spoken
/// test line can be a held one. `xcrun simctl spawn <udid> notifyutil -p com.sahilbhalerao.bolkhata.hold.start` (… .end).
/// Debug builds only; nothing is listened for in a release build.
@MainActor
enum TestHooks {
    static let start = "com.sahilbhalerao.bolkhata.hold.start"
    static let end = "com.sahilbhalerao.bolkhata.hold.end"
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
    }
}
#endif
