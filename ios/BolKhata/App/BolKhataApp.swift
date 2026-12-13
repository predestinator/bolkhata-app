import SwiftData
import SwiftUI
import os

@main
struct BolKhataApp: App {
    private let container: ModelContainer
    @State private var model: AppModel?
    private let startupError: String?
    @Environment(\.scenePhase) private var scenePhase

    init() {
        let log = Logger(subsystem: "com.sahilbhalerao.bolkhata", category: "app")
        let schema = bolKhataSchema()
        let container: ModelContainer
        var storeProblem: String?
        do {
            container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema))
        } catch {
            // Never lose the shop's book silently: say so, and run on a temporary store until it is fixed.
            log.fault("store failed to open: \(error.localizedDescription, privacy: .public)")
            blog("error.app.store", .error, ["error": "\(error)"])
            storeProblem = "The saved book could not be opened (\(error.localizedDescription)). Nothing typed now will be kept."
            container = try! ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        }
        self.container = container
        do {
            let engine = try Engine()
            let model = AppModel(container: container, engine: engine)
            if let storeProblem { model.show(storeProblem, .en, speak: false) }
            // Screenshot launch arguments (-BKScreen, -BKLang, -BKDemo, -BKReset); none in normal use.
            let options = LaunchOptions(arguments: ProcessInfo.processInfo.arguments)
            model.apply(options)
            // v9n: the counter opens at once, listening; set-up is a screen only when asked for (-BKScreen onboarding).
            model.setupScreen = options.screen == .onboarding
            model.openAtHome()
            RemoteLog.launch(business: model.profile.businessKind.rawValue, lang: model.lang.rawValue, demo: options.demo)
            #if DEBUG
            TestHooks.install(model)
            #endif
            _model = State(initialValue: model)
            startupError = nil
        } catch {
            log.fault("engine failed: \(error.localizedDescription, privacy: .public)")
            blog("error.app.engine", .error, ["error": "\(error)"])
            RemoteLog.launch(business: "", lang: "", demo: nil)
            _model = State(initialValue: nil)
            startupError = error.localizedDescription
        }
        try? AudioCapture.configureCategory()
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if let model {
                    RootView()
                        .langSpectacle(model)
                        .environment(model)
                        .modelContainer(container)
                } else {
                    ContentUnavailableView("BolKhata", systemImage: "exclamationmark.triangle", description: Text(verbatim: startupError ?? ""))
                }
            }
            .onChange(of: scenePhase) { _, phase in RemoteLog.scene(phase) }
        }
    }
}
