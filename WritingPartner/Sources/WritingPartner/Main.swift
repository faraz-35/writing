import SwiftUI
import AppKit

// Entry point. Dark mode is the default and the only scheme — the app is a
// focused writing surface, and a single dark theme keeps it calm.

// Activating the app (bringing its window to the foreground) must happen AFTER
// NSApplication has finished launching — doing it in SwiftUI's App.init() traps
// a precondition because the event loop hasn't started yet. The delegate's
// didFinishLaunching is the canonical, safe place.
final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
    }
    // Keep the app alive when the window is closed (so re-opening via the Dock
    // or run.sh doesn't need a relaunch). Default behavior quits on close; we
    // want a persistent writing surface.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}

@main
struct WritingPartnerApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var client = BackendClient()
    @StateObject private var model: AppModel

    init() {
        let c = BackendClient()
        _client = StateObject(wrappedValue: c)
        _model = StateObject(wrappedValue: AppModel(client: c))
    }

    var body: some Scene {
        WindowGroup {
            MainView(model: model, client: client)
                .frame(minWidth: 900, minHeight: 600)
                .preferredColorScheme(.dark)
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1100, height: 720)
    }
}
