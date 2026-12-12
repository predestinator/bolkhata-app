import SwiftData
import SwiftUI
import os

@main
struct BolKhataApp: App {
    private let container: ModelContainer
    @State private var model: AppModel?
    private let startupError: String?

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
            storeProblem = "The saved book could not be opened (\(error.localizedDescription)). Nothing typed now will be kept."
            container = try! ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        }
        self.container = container
        do {
            let engine = try Engine()
            let model = AppModel(container: container, engine: engine)
            if let storeProblem { model.show(storeProblem, .en, speak: false) }
            // Screenshot launch arguments (-BKScreen, -BKLang, -BKDemo, -BKReset); none in normal use.
            model.apply(LaunchOptions(arguments: ProcessInfo.processInfo.arguments))
            _model = State(initialValue: model)
            startupError = nil
        } catch {
            log.fault("engine failed: \(error.localizedDescription, privacy: .public)")
            _model = State(initialValue: nil)
            startupError = error.localizedDescription
        }
        try? AudioCapture.configureCategory()
    }

    var body: some Scene {
        WindowGroup {
            if let model {
                RootView()
                    .environment(model)
                    .modelContainer(container)
            } else {
                ContentUnavailableView("BolKhata", systemImage: "exclamationmark.triangle", description: Text(verbatim: startupError ?? ""))
            }
        }
    }
}
