import SwiftUI

// MainView — the writing surface.
//
// Layout: a wide writing column on the left (the editor + inline Tier 1 fixes
// beneath it), and a narrow thinking rail on the right (Tier 2 notes: reflect,
// ask, counter, cite). A slim top bar carries the mode switch, server health,
// and the context button. Everything dark.

struct MainView: View {
    @ObservedObject var model: AppModel
    @ObservedObject var client: BackendClient

    var body: some View {
        VStack(spacing: 0) {
            TopBar(model: model, client: client)
            Divider()
            HStack(spacing: 0) {
                EditorPane(model: model)
                Divider()
                ThinkingRail(model: model)
                    .frame(width: 320)
            }
        }
        .background(.black.opacity(0.001)) // ensure background receives clicks
        .onAppear {
            model.start()
            // Periodically prune rail notes whose anchors have moved out of
            // the doc — they're momentary mirrors, not a to-do list.
            Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { _ in
                Task { @MainActor in model.pruneRail() }
            }
        }
    }
}

// MARK: - Top bar

struct TopBar: View {
    @ObservedObject var model: AppModel
    @ObservedObject var client: BackendClient

    var body: some View {
        HStack(spacing: 12) {
            // Title field — minimal, inline.
            TextField("", text: $model.title, prompt: Text("Untitled").foregroundColor(.secondary))
                .textFieldStyle(.plain)
                .font(.system(size: 13, weight: .semibold))
                .frame(maxWidth: 200)

            // Mode segmented control.
            Picker("", selection: $model.mode) {
                ForEach(WMode.allCases) { m in
                    Text(m.label).tag(m)
                }
            }
            .pickerStyle(.segmented)
            .frame(width: 240)
            .help("The relationship. /stuck, /challenge, /passive also work inline.")

            Spacer()

            // Health pip.
            HStack(spacing: 5) {
                Circle()
                    .fill(client.reachable ? Color.green : Color.red)
                    .frame(width: 7, height: 7)
                Text(statusText)
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
            }

            Button {
                model.showContextSheet = true
                Task { await model.refreshContext() }
            } label: {
                Label("\(model.contextItems.count)", systemImage: "paperclip")
                    .font(.system(size: 12))
            }
            .buttonStyle(.borderless)
            .help("Attached context")
            .popover(isPresented: $model.showContextSheet) {
                ContextSheet(model: model)
                    .frame(width: 360, height: 420)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
    }

    private var statusText: String {
        if !client.reachable { return "offline" }
        if !client.opencodeReady { return "no opencode" }
        return model.mode.label.lowercased()
    }
}

// MARK: - Editor pane

struct EditorPane: View {
    @ObservedObject var model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                TextEditor(text: $model.text)
                    .font(.system(size: 16, weight: .regular))
                    .scrollContentBackground(.hidden)
                    .background(Color.clear)
                    .frame(minHeight: 600)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)

                // Tier 1 inline fixes stack beneath the editor — accept/dismiss,
                // cheap to clear, like spellcheck.
                if !model.inlineFixes.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(model.inlineFixes) { fix in
                            FixChip(suggestion: fix,
                                    onAccept: { model.acceptFix(fix) },
                                    onDismiss: { model.dismissFix(fix) })
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                }
            }
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 24)
    }
}

// MARK: - Inline fix chip (Tier 1)

struct FixChip: View {
    let suggestion: Suggestion
    let onAccept: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Text(suggestion.type ?? "fix")
                .font(.system(size: 10, weight: .bold))
                .textCase(.uppercase)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Color.amber.opacity(0.2))
                .foregroundStyle(Color.amber)
                .clipShape(RoundedRectangle(cornerRadius: 4))

            Text(suggestion.problem ?? "")
                .strikethrough()
                .foregroundStyle(.secondary)

            Image(systemName: "arrow.right")
                .font(.system(size: 10))
                .foregroundStyle(.tertiary)

            Text(suggestion.corrected ?? "")
                .foregroundStyle(Color.emerald)
                .fontWeight(.semibold)

            Spacer()

            Button("Accept", action: onAccept)
                .buttonStyle(.borderedProminent)
                .tint(.emerald)
                .controlSize(.small)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 10))
            }
            .buttonStyle(.borderless)
            .help("Dismiss")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color.amber.opacity(0.06))
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(Color.amber.opacity(0.3), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }
}

// MARK: - Thinking rail (Tier 2)

struct ThinkingRail: View {
    @ObservedObject var model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 6) {
                    Circle().fill(Color.amber).frame(width: 7, height: 7)
                    Text("THINKING PARTNER")
                        .font(.system(size: 10, weight: .semibold))
                        .tracking(0.6)
                        .foregroundStyle(.secondary)
                }
                .padding(.bottom, 4)

                if model.railNotes.isEmpty {
                    Text("Quiet. A quiet partner is more trustworthy than a thorough one.")
                        .font(.system(size: 12))
                        .foregroundStyle(.tertiary)
                        .italic()
                        .padding(.top, 8)
                }

                ForEach(model.railNotes) { note in
                    RailNote(suggestion: note)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color(NSColor.windowBackgroundColor).opacity(0.3))
    }
}

struct RailNote: View {
    let suggestion: Suggestion

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(suggestion.label)
                .font(.system(size: 10, weight: .bold))
                .textCase(.uppercase)
                .tracking(0.4)
                .foregroundStyle(suggestion.isHard ? Color.red.opacity(0.85) : .secondary)

            if let anchor = suggestion.anchor, !anchor.isEmpty {
                Text("“\(anchor.prefix(90))”")
                    .font(.system(size: 12, design: .serif))
                    .italic()
                    .foregroundStyle(Color.blue.opacity(0.85))
                    .padding(.leading, 8)
                    .overlay(alignment: .leading) {
                        Rectangle()
                            .fill(Color.blue.opacity(0.3))
                            .frame(width: 2)
                    }
            }

            Text(suggestion.body)
                .font(.system(size: 13))
                .foregroundStyle(suggestion.isHard ? Color.red.opacity(0.85) : .primary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 8)
                .fill(suggestion.isHard ? Color.red.opacity(0.08) : Color.gray.opacity(0.12))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(Color.gray.opacity(0.2), lineWidth: 1)
        )
    }
}

// MARK: - Context sheet

struct ContextSheet: View {
    @ObservedObject var model: AppModel
    @State private var newTitle = ""
    @State private var newText = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Attached context")
                .font(.headline)

            if model.contextItems.isEmpty {
                Text("Nothing attached yet.")
                    .foregroundStyle(.secondary)
                    .font(.system(size: 12))
            } else {
                ForEach(model.contextItems) { item in
                    HStack {
                        Text(item.title).font(.system(size: 12, weight: .medium))
                        Spacer()
                        Text("\(item.words)w").font(.system(size: 11)).foregroundStyle(.secondary)
                        Button {
                            Task { await model.detachContext(id: item.id) }
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 10))
                        }
                        .buttonStyle(.borderless)
                    }
                    .padding(8)
                    .background(Color.gray.opacity(0.12))
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                }
            }

            Divider()
            Text("Add")
                .font(.system(size: 11, weight: .semibold))
                .textCase(.uppercase)
                .foregroundStyle(.secondary)
            TextField("Title (optional)", text: $newTitle)
                .textFieldStyle(.roundedBorder)
            TextEditor(text: $newText)
                .font(.system(size: 12))
                .scrollContentBackground(.hidden)
                .frame(height: 80)
                .padding(4)
                .background(Color.gray.opacity(0.15))
                .clipShape(RoundedRectangle(cornerRadius: 6))
            Button("Attach") {
                let t = newText.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !t.isEmpty else { return }
                Task {
                    await model.attachContext(title: newTitle, text: t)
                    newTitle = ""
                    newText = ""
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(newText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

            Spacer()
            Text("Attaching context is another change the agent notices — it holds it in mind for the session.")
                .font(.system(size: 11))
                .foregroundStyle(.tertiary)
        }
        .padding(16)
    }
}

// MARK: - Colors
extension Color {
    static let amber = Color(red: 0.96, green: 0.62, blue: 0.04)
    static let emerald = Color(red: 0.02, green: 0.37, blue: 0.24)
}
