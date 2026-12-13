import Foundation

// v9n: the counter is never found paused. It listens from launch and again on every return to the front; a tap on the
// top half pauses it only for as long as the app stays in front. The microphone itself is asked for when listening
// starts (startHandsFree); refused, the top half says so instead.

enum LaunchListening {
    /// What happened to the app.
    enum SceneEvent: Equatable, Sendable {
        /// The app was opened.
        case launch
        /// The app went to the background (home screen, another app, the phone locked).
        case background
        /// A system sheet, Control Centre or a call banner came over the app for a moment.
        case inactive
    }

    /// Whether a pause tapped on the top half still holds after `event`: never across a launch or a trip to the
    /// background, so the first sentence after opening the app is always heard.
    static func keepsPause(_ paused: Bool, through event: SceneEvent) -> Bool {
        switch event {
        case .launch, .background: false
        case .inactive: paused
        }
    }

    /// Whether the home screen listens: whenever it is on screen and nothing else holds the microphone, unless the
    /// owner paused it in this stay or screenshots are being taken.
    static func listens(onScreen: Bool, idle: Bool, paused: Bool, quiet: Bool) -> Bool {
        onScreen && idle && !paused && !quiet
    }
}

extension AppModel {
    /// The scene changed (RootView): a trip to the background forgets the pause, so coming back listens at once.
    func sceneChanged(to event: LaunchListening.SceneEvent) {
        let keep = LaunchListening.keepsPause(userPaused, through: event)
        guard keep != userPaused else { return }
        userPaused = keep
        reconcileHandsFree()
    }
}
