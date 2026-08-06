import Foundation
import SwiftUI

// AppModel — the bridge between the backend client and the SwiftUI views.
//
// Owns the document text, the active mode, the suggestion queue, and the
// polling/driving timers. The editor binds to `text`; every edit is debounced
// and posted to the server so the agent sees the doc evolve. A poll loop
// drains agent suggestions and routes Tier 1 (fix) inline and Tier 2
// (reflect/ask/counter/cite) to the rail.

@MainActor
final class AppModel: ObservableObject {
    @Published var text: String = "" {
        didSet { schedulePost() }
    }
    @Published var title: String = "Untitled" { didSet { schedulePost() } }
    @Published var mode: WMode = .passive { didSet { Task { await client.setMode(mode) } } }

    // Suggestions split by tier for rendering.
    @Published var railNotes: [Suggestion] = []
    @Published var inlineFixes: [Suggestion] = []

    @Published var contextItems: [ContextItem] = []
    @Published var showContextSheet = false

    // Gesture detection: typing /stuck /challenge /passive on its own line.
    private var lastGesture = ""

    private let client: BackendClient
    private var postTask: Task<Void, Never>?
    private var pollTask: Task<Void, Never>?
    private var healthTask: Task<Void, Never>?

    let pollInterval: TimeInterval = 3.0
    let debounce: TimeInterval = 1.2

    init(client: BackendClient) {
        self.client = client
    }

    var clientPublished: BackendClient { client }

    func start() {
        Task { await client.ensureSession() }
        Task { await client.checkHealth() }
        startPolling()
        startHealthChecks()
    }

    // MARK: - Doc sync (debounced)
    private func schedulePost() {
        detectGesture()
        postTask?.cancel()
        postTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(self?.debounce ?? 1.2))
            guard !Task.isCancelled else { return }
            await self?.client.postDoc(self?.text ?? "", title: self?.title ?? "")
        }
    }

    private func detectGesture() {
        let gestures: [(NSRegularExpression, WMode)] = [
            (try! NSRegularExpression(pattern: "(?:^|\\n)/stuck\\b"), .unstick),
            (try! NSRegularExpression(pattern: "(?:^|\\n)/challenge\\b"), .hard),
            (try! NSRegularExpression(pattern: "(?:^|\\n)/passive\\b"), .passive),
        ]
        let range = NSRange(text.startIndex..., in: text)
        for (re, m) in gestures {
            if let match = re.firstMatch(in: text, range: range) {
                let token = (text as NSString).substring(with: match.range)
                if token != lastGesture {
                    lastGesture = token
                    mode = m
                }
                return
            }
        }
    }

    // MARK: - Polling
    private func startPolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(self?.pollInterval ?? 3))
                guard !Task.isCancelled, let self else { return }
                let fresh = await self.client.drainSuggestions()
                if !fresh.isEmpty {
                    for s in fresh { self.route(s) }
                }
            }
        }
    }

    private func startHealthChecks() {
        healthTask?.cancel()
        healthTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(15))
                guard !Task.isCancelled, let self else { return }
                await self.client.checkHealth()
                await self.refreshContext()
            }
        }
    }

    private func route(_ s: Suggestion) {
        if s.isTier1 {
            // Avoid stacking identical fixes on the same anchor.
            if inlineFixes.contains(where: { $0.anchor == s.anchor && $0.problem == s.problem }) { return }
            inlineFixes.append(s)
        } else {
            railNotes.append(s)
            // Cap the rail so it never becomes a backlog (DESIGN §9).
            while railNotes.count > 8 { railNotes.removeFirst() }
        }
    }

    // MARK: - Inline fix accept/dismiss
    func acceptFix(_ s: Suggestion) {
        guard let anchor = s.anchor, let corrected = s.corrected else { return }
        // Only apply if the anchor is still present verbatim; if the text
        // drifted, do nothing rather than mis-edit.
        if let range = text.range(of: anchor) {
            text.replaceSubrange(range, with: corrected)
        }
        inlineFixes.removeAll { $0.id == s.id }
    }

    func dismissFix(_ s: Suggestion) {
        inlineFixes.removeAll { $0.id == s.id }
    }

    // Age out rail notes whose anchor is no longer in the doc (DESIGN §9).
    func pruneRail() {
        railNotes.removeAll { note in
            guard let a = note.anchor, !a.isEmpty else { return false }
            // Use the first ~30 chars of the anchor as the presence probe.
            let probe = String(a.prefix(30))
            return !text.contains(probe)
        }
    }

    // MARK: - Context
    func refreshContext() async {
        let items = await client.listContext()
        contextItems = items
    }

    func attachContext(title: String, text: String) async {
        if await client.attachContext(title: title, text: text) {
            await refreshContext()
        }
    }

    func detachContext(id: String) async {
        await client.detachContext(id: id)
        await refreshContext()
    }
}
