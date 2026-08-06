import Foundation

// BackendClient — typed wrapper over the writing-partner server (core/).
//
// Same HTTP contract the browser extension uses; the app is just another
// surface. The invariant holds: this client READS the doc and RENDERS
// suggestions. It never writes the agent's words into the field — except the
// one case of accepting a Tier 1 mechanical fix (an explicit click on an
// objective correction).

enum WMode: String, CaseIterable, Identifiable, Codable {
    case passive, unstick, hard
    var id: String { rawValue }
    var label: String {
        switch self {
        case .passive: "Passive"
        case .unstick: "Unstick"
        case .hard: "Challenge"
        }
    }
}

// A suggestion delivered by the agent. Mirrors the server's push kinds.
enum SuggestionKind: String, Codable {
    case fix, reflect, ask, counter, cite
}

struct Suggestion: Identifiable, Codable, Equatable {
    let id: String
    let kind: SuggestionKind
    let anchor: String?
    // reflect
    let observation: String?
    let type: String?
    // ask
    let question: String?
    // fix
    let problem: String?
    let corrected: String?
    // counter
    let opposing_view: String?
    // cite
    let source: String?
    let finding: String?
    let at: Double

    // The text the rail/inline surfaces actually render.
    var body: String {
        switch kind {
        case .reflect: return observation ?? ""
        case .ask: return question ?? ""
        case .fix: return corrected ?? ""
        case .counter: return opposing_view ?? ""
        case .cite:
            var s = finding ?? ""
            if let src = source, !src.isEmpty { s += "\n— \(src)" }
            return s
        }
    }

    var label: String {
        switch kind {
        case .reflect: return type ?? "mirror"
        case .ask: return "question"
        case .fix: return "fix"
        case .counter: return "counter · hard mode"
        case .cite: return "source · hard mode"
        }
    }

    var isTier1: Bool { kind == .fix }
    var isHard: Bool { kind == .counter || kind == .cite }
}

struct ContextItem: Identifiable, Codable, Equatable {
    let id: String
    let title: String
    let words: Int
}

struct HealthResponse: Codable {
    let ok: Bool
    let opencode: Bool?
    let sessions: [String]?
}

@MainActor
final class BackendClient: ObservableObject {
    @Published private(set) var lastError: String?
    @Published private(set) var reachable = false
    @Published private(set) var opencodeReady = false

    // The shared session id for this app instance. Stable across the app's
    // lifetime; reconciled with the agent's ses_ id by the server.
    let sessionID: String
    private let base: URL
    private let session: URLSession

    init(host: String = "127.0.0.1", port: Int = 8787) {
        self.base = URL(string: "http://\(host):\(port)")!
        // Mint a stable client id so the server can alias it with the agent's.
        var sid = "wp_mac_"
        sid += UUID().uuidString.prefix(12)
        self.sessionID = String(sid)
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 30
        cfg.waitsForConnectivity = false
        self.session = URLSession(configuration: cfg)
    }

    // MARK: - Low-level
    private func get<T: Decodable>(_ path: String, as: T.Type) async throws -> T {
        let url = base.appendingPathComponent(path)
        let (data, resp) = try await session.data(from: url)
        guard let http = resp as? HTTPURLResponse else {
            throw BackendError.badResponse
        }
        if !(200...299).contains(http.statusCode) {
            throw BackendError.status(http.statusCode)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func postJSON(_ path: String, body: [String: Any]) async throws {
        let url = base.appendingPathComponent(path)
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (_, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw BackendError.badResponse }
        if !(200...299).contains(http.statusCode) {
            throw BackendError.status(http.statusCode)
        }
    }

    private func delete(_ path: String) async throws {
        let url = base.appendingPathComponent(path)
        var req = URLRequest(url: url)
        req.httpMethod = "DELETE"
        let (_, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw BackendError.badResponse }
        if !(200...299).contains(http.statusCode) { throw BackendError.status(http.statusCode) }
    }

    // MARK: - Health
    func checkHealth() async {
        do {
            let h = try await get("health", as: HealthResponse.self)
            self.reachable = true
            self.opencodeReady = h.opencode ?? false
            self.lastError = nil
        } catch {
            self.reachable = false
            self.opencodeReady = false
            self.lastError = friendly(error)
        }
    }

    // MARK: - Session
    // Establishes the session and launches the agent driver on the server side.
    func ensureSession() async {
        do {
            try await postJSON("session", body: ["id": sessionID])
        } catch {
            self.lastError = friendly(error)
        }
    }

    // MARK: - Doc sync (surface → server)
    func postDoc(_ text: String, title: String) async {
        do {
            try await postJSON("doc", body: ["text": text, "title": title])
        } catch {
            // doc posts are high-frequency; don't surface transient errors
        }
    }

    // MARK: - Mode (writer's gesture)
    func setMode(_ mode: WMode) async {
        do {
            try await postJSON("mode", body: ["mode": mode.rawValue])
        } catch {
            self.lastError = friendly(error)
        }
    }

    // MARK: - Context
    func listContext() async -> [ContextItem] {
        struct Resp: Codable { let items: [ContextItem] }
        do { return try await get("context", as: Resp.self).items }
        catch { return [] }
    }

    func attachContext(title: String, text: String) async -> Bool {
        do {
            try await postJSON("context", body: [
                "title": title,
                "text": text,
            ])
            return true
        } catch {
            self.lastError = friendly(error)
            return false
        }
    }

    func detachContext(id: String) async {
        do { try await delete("context/\(id)") }
        catch { self.lastError = friendly(error) }
    }

    // MARK: - Suggestions (agent → surface)
    // Drains whatever the agent has pushed since the last call.
    func drainSuggestions() async -> [Suggestion] {
        struct Resp: Codable {
            let items: [Suggestion]
        }
        // The server's items already carry `id` and `at`; decode directly.
        struct RawSuggestion: Codable {
            let id: String
            let kind: SuggestionKind
            let anchor: String?
            let observation: String?
            let type: String?
            let question: String?
            let problem: String?
            let corrected: String?
            let opposing_view: String?
            let source: String?
            let finding: String?
            let at: Double
        }
        struct RawResp: Codable { let items: [RawSuggestion] }
        do {
            let raw = try await get("suggestions", as: RawResp.self)
            return raw.items.map {
                Suggestion(id: $0.id, kind: $0.kind, anchor: $0.anchor,
                           observation: $0.observation, type: $0.type,
                           question: $0.question, problem: $0.problem,
                           corrected: $0.corrected, opposing_view: $0.opposing_view,
                           source: $0.source, finding: $0.finding, at: $0.at)
            }
        } catch {
            return []
        }
    }

    private func friendly(_ error: Error) -> String {
        if let be = error as? BackendError {
            switch be {
            case .badResponse: return "Bad response from the partner server."
            case .status(let code): return "Partner server returned HTTP \(code)."
            }
        }
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain {
            switch ns.code {
            case NSURLErrorCannotConnectToHost, NSURLErrorTimedOut:
                return "Can't reach the partner server. Is it running? (cd core && node src/server.mjs)"
            default:
                return "Network error: \(ns.localizedDescription)"
            }
        }
        return error.localizedDescription
    }
}

enum BackendError: Error {
    case badResponse
    case status(Int)
}
