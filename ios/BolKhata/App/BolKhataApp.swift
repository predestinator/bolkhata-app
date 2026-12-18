import SwiftUI

@main
struct BolKhataApp: App {
    @Environment(\.scenePhase) private var scenePhase

    init() { try? AudioCapture.configureCategory() }

    var body: some Scene {
        WindowGroup {
            StudioView()
                .onChange(of: scenePhase) { _, phase in RemoteLog.scene(phase) }
        }
    }
}
