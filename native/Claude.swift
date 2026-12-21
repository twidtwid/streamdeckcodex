import AppKit
import ApplicationServices
import Foundation

// Claude uses its own surface/identity contract. Never reuse Codex selectors.
struct ProviderTarget: Codable, Equatable {
    let provider: String
    let windowId: String
    let sessionId: String
    let environment: String
}
struct ProviderChoice: Codable { let value: String; let label: String }
struct ProviderSessionInfo: Codable {
    let id: String
    let title: String
    let environment: String
}
struct ProviderState: Codable {
    var foreground: String? = nil
    var target: ProviderTarget? = nil
    var reason: String? = nil
    var model: String? = nil
    var effort: String? = nil
    var permission: String? = nil
    var draftEmpty: Bool? = nil
    var recording: Bool? = nil
    var fast: Bool? = nil
    var ultracode: Bool? = nil
    var weeklyUsedPercent: Double? = nil
    var weeklyBucket: String? = nil
    var usageUsedPercent: Double? = nil
    var usagePeriod: String? = nil
    var usageResetLabel: String? = nil
    var usageBucket: String? = nil
    var usageAvailability: String? = nil
    var weeklyResetsAvailable: Int? = nil
    var fableResetsAvailable: Int? = nil
    var contextUsedPercent: Double? = nil
    var contextUsedTokens: Int? = nil
    var contextAvailability: String? = nil
    var readOnlyScope: String? = nil
    var sessions: [ProviderSessionInfo]? = nil
    var capabilities: [String] = []
    var options: [ProviderChoice]? = nil
    var observedAt: Double = Date().timeIntervalSince1970 * 1000
}
struct ClaudeRequest: Codable {
    let operation: String
    let target: ProviderTarget
    let value: String?
}

// Native transactions are qualified separately by environment; see the dated
// compatibility record for tested Desktop versions and hardware acceptance.
let commonClaudeCapabilities: Set<String> = [
    "model", "model-options", "reasoning", "reasoning-options", "permission-cycle",
    "plan", "fast", "sidebar", "review-panel", "usage", "context", "files", "send", "stop", "new-chat", "workflow", "compact", "settings", "skills", "side-chat", "dictate", "dictation-stop"
]
let verifiedClaudeCapabilities: [String: Set<String>] = [
    "local": commonClaudeCapabilities.union(["browser"]),
    "ssh": commonClaudeCapabilities.union(["browser"]),
    "cloud": commonClaudeCapabilities.union(["browser"])
]
func claudeDevelopmentProbe(_ environment: String) -> Bool {
    ProcessInfo.processInfo.environment["STREAMDECK_CLAUDE_ACCEPTANCE_ENVIRONMENT"] == environment
}
func claudeEnvironmentAccepted(_ environment: String) -> Bool {
    verifiedClaudeCapabilities[environment] != nil || claudeDevelopmentProbe(environment)
}

let claudeBundleId = "com.anthropic.claudefordesktop"
let claudeAccessibilityDefaultsSuite = "com.todd.streamdeckcodex.native"
let claudeAccessibilityGenerationKey = "claude-accessibility-generation"
func claudeAccessibilityGeneration(pid: pid_t, launchDate: Date?) -> String {
    let launchMilliseconds = Int64((launchDate ?? .distantPast).timeIntervalSince1970 * 1_000)
    return "\(pid):\(launchMilliseconds)"
}
func claudeAccessibilityNeedsInitialization(cachedGeneration: String?, currentGeneration: String) -> Bool {
    cachedGeneration != currentGeneration
}
func claudeDiagnostic(_ text: String) {
    guard ProcessInfo.processInfo.environment["STREAMDECK_CLAUDE_DIAGNOSTICS"] == "1" else { return }
    FileHandle.standardError.write(Data((text + "\n").utf8))
}
func providerDesktopUnavailableReason(_ session: [String: Any]?) -> String? {
    guard let session, (session[kCGSessionOnConsoleKey as String] as? NSNumber)?.boolValue == true else { return "NO DESKTOP" }
    return (session["CGSSessionScreenIsLocked"] as? NSNumber)?.boolValue == true ? "LOCKED" : nil
}
func providerDesktopState() -> String? {
    providerDesktopUnavailableReason(CGSessionCopyCurrentDictionary() as? [String: Any])
}
func providerForeground() -> String? {
    guard providerDesktopState() == nil else { return nil }
    switch NSWorkspace.shared.frontmostApplication?.bundleIdentifier {
    case "com.openai.codex": return "codex"
    case claudeBundleId: return "claude"
    default: return nil
    }
}

func claudeSessionIdentifier(_ value: String) -> String? {
    if value.range(of: "^session_[A-Za-z0-9]{24}$", options: .regularExpression) != nil { return value }
    let raw = value.hasPrefix("local_") ? String(value.dropFirst(6)) : value
    guard UUID(uuidString: raw) != nil else { return nil }
    return value.lowercased()
}

// A URL is identity evidence only for the Code route and a complete session ID.
// No title matching, sidebar recency, or Chat/Cowork fallback.
func claudeCodeSessionId(_ url: String) -> String? {
    guard let parsed = URLComponents(string: url),
          ["https", "http", "claude"].contains(parsed.scheme ?? ""),
          parsed.scheme == "claude" || ["claude.ai", "localhost"].contains(parsed.host ?? "")
    else { return nil }
    let parts = parsed.path.split(separator: "/").map(String.init)
    guard parts.count == 2,
          ["code", "epitaxy", "claude-code-desktop"].contains(parts[0]),
          claudeSessionIdentifier(parts[1]) != nil
    else { return nil }
    return claudeSessionIdentifier(parts[1])
}

struct ClaudeMetadata {
    let id: String
    let aliases: Set<String>
    let title: String
    let environment: String
    var cwd: String? = nil
    var cliSessionId: String? = nil
    var cloudWorkspace: String? = nil
}
// Desktop metadata includes prompt snapshots and can exceed 256 KiB. Bound
// the read itself, including files that grow between stat and read.
let claudeMetadataByteLimit = 4 * 1024 * 1024
func claudeMetadataData(_ file: URL) -> Data? {
    guard let handle = try? FileHandle(forReadingFrom: file) else { return nil }
    defer { try? handle.close() }
    guard let data = try? handle.read(upToCount: claudeMetadataByteLimit + 1),
          data.count <= claudeMetadataByteLimit else { return nil }
    return data
}
func claudeMetadata(home: URL = FileManager.default.homeDirectoryForCurrentUser) -> [ClaudeMetadata] {
    let root = home
        .appendingPathComponent("Library/Application Support/Claude/claude-code-sessions")
    let fm = FileManager.default
    var rows: [ClaudeMetadata] = []
    // Bounded known directory depth; never traverse transcripts or credentials.
    let accounts = (try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
    for account in accounts.prefix(100) {
        let projects = (try? fm.contentsOfDirectory(at: account, includingPropertiesForKeys: nil)) ?? []
        for project in projects.prefix(100) {
            let files = (try? fm.contentsOfDirectory(at: project, includingPropertiesForKeys: [.fileSizeKey])) ?? []
            for file in files.filter({ $0.pathExtension == "json" }).prefix(1000) {
                guard let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                      size <= claudeMetadataByteLimit,
                      let data = claudeMetadataData(file),
                      let record = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                      let id = record["sessionId"] as? String,
                      claudeSessionIdentifier(id) != nil,
                      record["isArchived"] as? Bool != true
                else { continue }
                let aliases = Set([id, record["cliSessionId"] as? String].compactMap { $0?.lowercased() })
                let environment: String
                if record["sshConfig"] is [String: Any] { environment = "ssh" }
                else if record["isRemote"] as? Bool == true || record["cloudSessionId"] is String { environment = "cloud" }
                else if let cwd = record["cwd"] as? String, cwd.hasPrefix("/"), record["cliSessionId"] is String { environment = "local" }
                else { continue }
                rows.append(ClaudeMetadata(
                    id: id.lowercased(), aliases: aliases,
                    title: String((record["title"] as? String ?? "Claude session").prefix(100)),
                    environment: environment, cwd: record["cwd"] as? String,
                    cliSessionId: record["cliSessionId"] as? String
                ))
            }
        }
    }
    return rows
}

// Read only the verified local session's tail. Usage has no window size, so
// expose the latest token total without guessing a model-dependent percentage.
private struct ClaudeAssistantUsage: Decodable {
    struct Message: Decodable {
        struct Usage: Decodable {
            let input_tokens: Int
            let cache_creation_input_tokens: Int?
            let cache_read_input_tokens: Int?
            let output_tokens: Int
        }
        let usage: Usage
    }
    let type: String
    let sessionId: String
    let isSidechain: Bool?
    let message: Message
}

// The helper is spawned per refresh, so remember the last verified result on
// disk. A hit needs the same session, path, inode, size and mtime, and the path
// must still be a regular file (not a symlink) under the projects root.
private struct ClaudeLocalContextCache: Codable {
    let session: String
    let path: String
    let inode: UInt64
    let size: UInt64
    let modified: Double
    let tokens: Int?
}
private(set) var claudeLocalContextLastSource = "none"

private func claudeLocalFileStamp(_ file: URL) -> (inode: UInt64, size: UInt64, modified: Double)? {
    guard let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey, .contentModificationDateKey]),
          values.isRegularFile == true, values.isSymbolicLink == false,
          let size = values.fileSize, let modified = values.contentModificationDate,
          let attributes = try? FileManager.default.attributesOfItem(atPath: file.path),
          let inode = (attributes[.systemFileNumber] as? NSNumber)?.uint64Value else { return nil }
    return (inode, UInt64(size), modified.timeIntervalSince1970)
}

private func claudeLocalContextCacheURL(_ home: URL) -> URL {
    home.appendingPathComponent("Library/Caches/com.todd.streamdeckcodex/claude-local-context.json")
}

func claudeLocalContext(_ row: ClaudeMetadata, home: URL = FileManager.default.homeDirectoryForCurrentUser) -> Int? {
    claudeLocalContextLastSource = "none"
    guard row.environment == "local", let id = row.cliSessionId, UUID(uuidString: id) != nil else { return nil }
    let root = home.appendingPathComponent(".claude/projects")
    let cacheURL = claudeLocalContextCacheURL(home)
    if let data = try? Data(contentsOf: cacheURL), data.count <= 4096,
       let cached = try? JSONDecoder().decode(ClaudeLocalContextCache.self, from: data),
       cached.session == id {
        let file = URL(fileURLWithPath: cached.path)
        if file.lastPathComponent == id + ".jsonl",
           file.deletingLastPathComponent().deletingLastPathComponent().standardizedFileURL.path == root.standardizedFileURL.path,
           let project = try? file.deletingLastPathComponent().resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey]),
           project.isDirectory == true, project.isSymbolicLink == false,
           let stamp = claudeLocalFileStamp(file),
           stamp.inode == cached.inode, stamp.size == cached.size, stamp.modified == cached.modified {
            claudeLocalContextLastSource = "cache"
            return cached.tokens
        }
    }
    let manager = FileManager.default
    guard let projects = try? manager.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isSymbolicLinkKey, .isDirectoryKey]),
          projects.count <= 4096 else { return nil }
    var match: URL?
    for project in projects {
        guard let values = try? project.resourceValues(forKeys: [.isSymbolicLinkKey, .isDirectoryKey]),
              values.isDirectory == true, values.isSymbolicLink == false else { continue }
        let file = project.appendingPathComponent(id + ".jsonl")
        guard manager.fileExists(atPath: file.path) else { continue }
        guard match == nil,
              let attributes = try? file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey]),
              attributes.isRegularFile == true, attributes.isSymbolicLink == false else { return nil }
        match = file
    }
    guard let match, let before = claudeLocalFileStamp(match),
          let handle = try? FileHandle(forReadingFrom: match) else { return nil }
    defer { try? handle.close() }
    claudeLocalContextLastSource = "read"
    let tokens = claudeLocalContextTail(handle, session: id)
    // Cache only when the file did not change while it was read.
    if let after = claudeLocalFileStamp(match), after == before {
        let entry = ClaudeLocalContextCache(session: id, path: match.path, inode: before.inode,
                                            size: before.size, modified: before.modified, tokens: tokens)
        if let data = try? JSONEncoder().encode(entry) {
            try? manager.createDirectory(at: cacheURL.deletingLastPathComponent(), withIntermediateDirectories: true,
                                         attributes: [.posixPermissions: 0o700])
            try? data.write(to: cacheURL, options: .atomic)
        }
    }
    return tokens
}

private func claudeLocalContextTail(_ handle: FileHandle, session id: String) -> Int? {
    let limit = 1024 * 1024
    guard let size = try? handle.seekToEnd() else { return nil }
    let offset = size > limit ? size - UInt64(limit) : 0
    do { try handle.seek(toOffset: offset) } catch { return nil }
    guard let tail = try? handle.read(upToCount: limit) else { return nil }
    let decoder = JSONDecoder()
    let lines = tail.split(separator: 10, omittingEmptySubsequences: false)
    for line in lines.dropFirst(offset == 0 ? 0 : 1).reversed() {
        guard let event = try? decoder.decode(ClaudeAssistantUsage.self, from: line),
              event.type == "assistant", event.sessionId == id, event.isSidechain != true else { continue }
        let usage = event.message.usage
        let counts = [usage.input_tokens, usage.cache_creation_input_tokens ?? 0, usage.cache_read_input_tokens ?? 0, usage.output_tokens]
        guard counts.allSatisfy({ (0...Int.max / 4).contains($0) }) else { return nil }
        let total = counts.reduce(0, +)
        if total > 0 { return total }
    }
    return nil
}

func claudeCloudWorkspaceKey(environment: String, repository: String) -> String? {
    guard !environment.isEmpty, environment.count <= 100, !environment.contains("\n"),
          repository.range(of: "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", options: .regularExpression) != nil,
          repository.count <= 200 else { return nil }
    return Data((environment + "\n" + repository).utf8).base64EncodedString()
}
func claudeCloudWorkspace(_ snapshot: AXSnapshot) -> String? {
    let cards = snapshot.elements.indices.filter { !snapshot.elements[$0].hidden && snapshot.elements[$0].role == "AXGroup" && snapshot.elements[$0].title == "Environment" }
    guard cards.count == 1, let card = cards.first else { return nil }
    let nodes = snapshot.elements.indices.filter { !snapshot.elements[$0].hidden && snapshot.query.isDescendant($0, of: card) }.map { snapshot.elements[$0] }
    guard nodes.contains(where: { $0.role == "AXButton" && $0.description == "Edit cloud environment" }) else { return nil }
    let names = nodes.filter { $0.role == "AXStaticText" && !$0.value.isEmpty }
    let add = nodes.filter { $0.role == "AXButton" && $0.description == "Add repository…" }
    guard names.count == 1, add.count == 1, let parent = add[0].parentIndex else { return nil }
    let repositories = nodes.filter { $0.role == "AXPopUpButton" && $0.parentIndex == parent }
    guard repositories.count == 1 else { return nil }
    return claudeCloudWorkspaceKey(environment: names[0].value, repository: repositories[0].title)
}

func claudeCloudMetadata(_ snapshot: AXSnapshot, sessionId: String) -> ClaudeMetadata? {
    guard sessionId.hasPrefix("session_"), claudeSessionIdentifier(sessionId) != nil else { return nil }
    let headings = snapshot.elements.filter { !$0.hidden && $0.role == "AXButton" && $0.description.hasSuffix(", rename session") }
    guard headings.count == 1 else { return nil }
    let title = String(headings[0].description.dropLast(", rename session".count))
    return ClaudeMetadata(id: sessionId, aliases: [sessionId], title: title, environment: "cloud", cloudWorkspace: claudeCloudWorkspace(snapshot))
}

func claudeUsageLabel(_ text: String) -> (weekly: Double?, bucket: String?, context: Double?, used: Double?, period: String?, reset: String?) {
    func groups(_ pattern: String) -> [String]? {
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return nil }
        return (1..<match.numberOfRanges).compactMap {
            guard let range = Range(match.range(at: $0), in: text) else { return nil }
            return String(text[range])
        }
    }
    var weekly: Double?; var bucket: String?; var context: Double?
    var used: Double?; var period: String?
    if let parts = groups("^Usage: (Weekly|Session|Daily|Monthly)(?: · ([^:]{1,40}))?: ([0-9]+(?:\\.[0-9]+)?)%, Resets "),
       let raw = parts.last, let number = Double(raw), (0...100).contains(number) {
        used = number; period = parts[0]
        bucket = parts.count == 3 ? parts[1] : nil
        if period == "Weekly" { weekly = number }
    }
    if text.hasPrefix("Usage:"),
       let parts = groups(", Context [0-9.]+[kKM]? / [0-9.]+[kKM]? \\(([0-9]+(?:\\.[0-9]+)?)%\\)"),
       let raw = parts.first, let number = Double(raw), (0...100).contains(number) { context = number }
    let reset = period == "Weekly" ? groups(#", Resets ((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [0-9]{1,2}:[0-9]{2} [AP]M)(?:, Context |$)"#)?.first : nil
    return (weekly, bucket, context, used, period, reset)
}

func claudeNormalized(_ value: String) -> String {
    value.lowercased().split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
}

// Newer Code builds split context and the permission status from the model picker.
// Only trust the visible model toolbar, never transcript text or an unrelated button.
struct ClaudeToolbar {
    var context: Double?
    var permission: String?
    var remote = false
}

func claudeToolbar(_ snapshot: AXSnapshot) -> ClaudeToolbar {
    let nodes = snapshot.elements
    let models = nodes.filter {
        !$0.hidden && $0.role == "AXPopUpButton" && $0.description.hasPrefix("Model: ")
            && claudePickLabel($0.description, kind: "model") != nil
    }
    guard models.count == 1, let bar = models[0].parentIndex, nodes[bar].role == "AXGroup",
          !nodes[bar].hidden else { return ClaudeToolbar() }
    let siblings = nodes.filter { !$0.hidden && $0.parentIndex == bar }
    var result = ClaudeToolbar()
    let environments = siblings.filter { $0.role == "AXPopUpButton" && claudeNormalized($0.description).hasPrefix("environment:") }
    result.remote = environments.count == 1 && claudeNormalized(environments[0].description) == "environment: remote control"
    let contexts = siblings.filter { $0.role == "AXPopUpButton" && $0.description.hasPrefix("Context ") }
    if contexts.count == 1 {
        let label = contexts[0].description
        if label.range(of: #"^Context [0-9]+(?:\.[0-9]+)?[kKmM]? / [1-9][0-9]*(?:\.[0-9]+)?[kKmM]? \([0-9]+(?:\.[0-9]+)?%\)$"#, options: .regularExpression) != nil,
           let suffix = label.split(separator: "(").last,
           let value = Double(suffix.dropLast(2)), (0...100).contains(value) {
            result.context = value
        }
    }
    let labels = nodes.filter {
        guard !$0.hidden, $0.role == "AXStaticText", $0.value.hasPrefix("Permission mode: "),
              let parent = $0.parentIndex else { return false }
        return !nodes[parent].hidden && nodes[parent].role == "AXGroup" && nodes[parent].parentIndex == bar
    }
    guard labels.count == 1, let mode = claudePickLabel(String(labels[0].value.dropFirst("Permission mode: ".count)), kind: "permission") else { return result }
    result.permission = mode
    return result
}

func claudeContextCard(_ snapshot: AXSnapshot) -> (used: Double?, empty: Bool) {
    let cards = snapshot.elements.indices.filter {
        let e = snapshot.elements[$0]
        return !e.hidden && e.role == "AXGroup" && [e.title, e.description].contains {
            $0 == "Context" || $0.range(of: "^Context [0-9]+(?:\\.[0-9]+)?%$", options: .regularExpression) != nil
        }
    }
    guard cards.count == 1, let card = cards.first else { return (nil, false) }
    let children = snapshot.elements.indices.filter { snapshot.query.isDescendant($0, of: card) && !snapshot.elements[$0].hidden }.map { snapshot.elements[$0] }
    // Collapsed cards need not expose a reorder button. Only accept a
    // unique total inside this card or its matching header.
    let texts = children.filter { $0.role == "AXStaticText" }.map { $0.value.isEmpty ? $0.title : $0.value }
    let values = texts.compactMap { text -> Double? in
        guard text.range(of: "^[0-9]+(?:\\.[0-9]+)?% used$", options: .regularExpression) != nil,
              let value = Double(text.dropLast("% used".count)), (0...100).contains(value) else { return nil }
        return value
    }
    let cardNames = Set([snapshot.elements[card].title, snapshot.elements[card].description])
    let headerValues = cardNames.compactMap { name -> Double? in
        guard name.hasPrefix("Context "), name.hasSuffix("%"),
              let value = Double(name.dropFirst("Context ".count).dropLast()), (0...100).contains(value) else { return nil }
        return value
    }
    guard values.count <= 1, Set(headerValues).count <= 1,
          values.first == nil || headerValues.first == nil || values.first == headerValues.first else { return (nil, false) }
    let used = values.first ?? headerValues.first
    return (used, used == nil && texts.contains("Send a message to see context usage."))
}

func claudeText(_ e: ElementInfo) -> String {
    [e.title, e.description, e.value, e.help].filter { !$0.isEmpty }.joined(separator: " ")
}
func claudeButton(_ snapshot: AXSnapshot, labels: Set<String>) -> ElementInfo? {
    let matches = snapshot.elements.filter {
        !$0.hidden && $0.enabled && ["AXButton", "AXPopUpButton", "AXMenuButton"].contains($0.role)
            && labels.contains(claudeNormalized($0.title.isEmpty ? $0.description : $0.title))
    }
    return matches.count == 1 ? matches[0] : nil
}
func claudeModelControlLabel(_ text: String) -> String {
    var value = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if value.hasPrefix("Model: "), let suffix = value.range(of: " [0-9]+(?:\\.[0-9]+)?×(?: or more)? usage$", options: .regularExpression) {
        value.removeSubrange(suffix)
    }
    if value.hasPrefix("Model: ") && value.hasSuffix(" · Ultracode") {
        value = String(value.dropLast(" · Ultracode".count))
    }
    return value
}
func claudePickLabel(_ text: String, kind: String) -> String? {
    var value = claudeModelControlLabel(text)
    // Current Desktop combines model and effort in one named pop-up button.
    // Parse only the anchored control label; ordinary transcript text cannot match.
    if value.hasPrefix("Model: ") {
        var combined = String(value.dropFirst(7))
        if combined.hasSuffix(" Fast") { combined = String(combined.dropLast(5)) }
        for effort in ["Ultracode", "Extra high", "Medium", "High", "Extra", "Low", "Max", "Ultra"] {
            guard combined.hasSuffix(" " + effort) else { continue }
            let model = String(combined.dropLast(effort.count + 1))
            if let valid = claudePickLabel(model, kind: "model") {
                if kind == "model" { return valid }
                if kind == "reasoning" { return effort }
            }
        }
    }
    let prefix = kind == "model" ? "Model: " : kind == "reasoning" ? "Effort: " : "Permissions: "
    if !prefix.isEmpty && value.hasPrefix(prefix) { value = String(value.dropFirst(prefix.count)) }
    if kind == "model" && value.hasSuffix(" Fast") { value = String(value.dropLast(5)) }
    guard value.count <= 100 else { return nil }
    if kind == "model", value.range(of: "^(?:Claude )?(?:Opus|Sonnet|Haiku|Fable) [0-9]+(?:\\.[0-9]+)*(?: \\([^)]*\\))?$", options: .regularExpression) != nil { return value }
    if kind == "reasoning", ["Low", "Medium", "High", "Extra", "Max", "Extra high", "Ultra", "Ultracode"].contains(value) { return value }
    if kind == "permission", value == "Auto mode" { return "Auto" }
    if kind == "permission", ["Manual", "Accept edits", "Plan", "Auto", "Bypass permissions", "Ask permissions", "Auto accept edits", "Plan mode"].contains(value) { return value }
    return nil
}
func claudeFastLabel(_ text: String) -> Bool {
    var value = claudeModelControlLabel(text)
    if let effort = claudePickLabel(value, kind: "reasoning"), value.hasSuffix(" " + effort) {
        value = String(value.dropLast(effort.count + 1))
    }
    return value.hasSuffix(" Fast")
}
func captureClaudeSnapshot(_ root: AXUIElement) -> AXSnapshot {
    captureAXSnapshot(root, maximumDepth: 72)
}
func claudeMenuOpen(_ snapshot: AXSnapshot) -> Bool {
    snapshot.elements.contains { !$0.hidden && ["AXMenu", "AXMenuItem"].contains($0.role) }
}
func claudeKey(_ key: CGKeyCode, app: NSRunningApplication, flags: CGEventFlags = []) {
    let source = CGEventSource(stateID: .hidSystemState)
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down)
        event?.flags = flags
        event?.postToPid(app.processIdentifier)
    }
}
func claudePicker(_ snapshot: AXSnapshot, kind: String) -> (ElementInfo, String)? {
    let matches = snapshot.elements.compactMap { e -> (ElementInfo, String)? in
        guard !e.hidden, e.enabled, ["AXButton", "AXPopUpButton"].contains(e.role) else { return nil }
        for text in [e.title, e.description] {
            if let label = claudePickLabel(text, kind: kind) { return (e, label) }
        }
        return nil
    }
    return matches.count == 1 ? matches[0] : nil
}
func claudeContentSessionIds(_ snapshot: AXSnapshot) -> Set<String> {
    Set(snapshot.elements.filter { ["AXWebArea", "AXWindow"].contains($0.role) }.compactMap { e -> String? in
        let value = attribute(e.element, kAXURLAttribute as CFString)
        return claudeCodeSessionId((value as? URL)?.absoluteString ?? (value as? String) ?? "")
    })
}

// Unsaved Code drafts have no session UUID. Correlate the exact Code start
// route, unique heading/composer, and selected local folder. Mutations also
// compare the draft itself; this identity never authorizes an existing chat.
func claudeCanonicalFolder(_ path: String, environment: String) -> String {
    let url = URL(fileURLWithPath: path).standardizedFileURL
    return environment == "local" ? url.resolvingSymlinksInPath().path : url.path
}
func claudeDraftMetadata(_ snapshot: AXSnapshot) -> ClaudeMetadata? {
    let routes = snapshot.elements.filter { $0.role == "AXWebArea" }.compactMap { e -> String? in
        let raw = attribute(e.element, kAXURLAttribute as CFString)
        return (raw as? URL)?.absoluteString ?? (raw as? String)
    }
    guard routes.contains("https://claude.ai/epitaxy"),
          snapshot.elements.filter({ !$0.hidden && $0.role == "AXHeading" && $0.title == "New session" }).count == 1 else { return nil }
    let root = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Claude")
    func json(_ name: String) -> [String: Any]? {
        guard let data = claudeMetadataData(root.appendingPathComponent(name)) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }
    guard let account = json("config.json")?["lastKnownAccountUuid"] as? String, UUID(uuidString: account) != nil else { return nil }
    let environments = snapshot.elements.filter { !$0.hidden && $0.enabled && $0.role == "AXPopUpButton" && $0.description.hasPrefix("Environment: ") }
    guard environments.count == 1 else { return nil }
    let environmentLabel = String(environments[0].description.dropFirst(13))
    let repositories = snapshot.elements.filter { !$0.hidden && $0.enabled && $0.role == "AXComboBox" && [$0.title, $0.description].contains("Add repository") }
    if repositories.count == 1, let workspace = claudeCloudWorkspaceKey(environment: environmentLabel, repository: repositories[0].value) {
        let branches = snapshot.elements.filter { !$0.hidden && $0.enabled && $0.role == "AXPopUpButton" && $0.description.hasPrefix("Branch: ") }
        guard branches.count == 1, branches[0].description.count > 8 else { return nil }
        let id = "draft:" + account + ":cloud:" + workspace + ":" + Data(branches[0].description.utf8).base64EncodedString()
        return ClaudeMetadata(id: id, aliases: [id], title: "New session", environment: "cloud", cloudWorkspace: workspace)
    }
    if environmentLabel == "This computer" {
        let folders = snapshot.elements.filter { !$0.hidden && $0.enabled && $0.role == "AXPopUpButton" && ($0.description.hasPrefix("Folder: /") || $0.title.hasPrefix("Folder: /")) }
        guard folders.count == 1 else { return nil }
        let label = folders[0].description.hasPrefix("Folder: /") ? folders[0].description : folders[0].title
        let path = String(label.dropFirst(8))
        guard path.hasPrefix("/"), !path.contains("\n") else { return nil }
        let cwd = claudeCanonicalFolder(path, environment: "local")
        let id = "draft:" + account + ":" + Data(cwd.utf8).base64EncodedString()
        return ClaudeMetadata(id: id, aliases: [id], title: "New session", environment: "local", cwd: cwd)
    }
    // Saved environments own their folder; the composer intentionally omits a
    // Folder control. Correlate the visible unique name with this account's
    // exact preset ID, target kind and path, never with session recency.
    guard let byAccount = json("ccd-session-presets.json")?["byAccount"] as? [String: Any],
          let owned = byAccount[account] as? [String: Any], let presets = owned["presets"] as? [[String: Any]] else { return nil }
    let matches = presets.filter { $0["name"] as? String == environmentLabel }
    guard matches.count == 1, let preset = matches.first, let presetId = preset["id"] as? String, UUID(uuidString: presetId) != nil,
          let target = preset["target"] as? [String: Any], let kind = target["kind"] as? String, ["local", "ssh"].contains(kind),
          let path = target["cwd"] as? String, path.hasPrefix("/"), !path.contains("\n"),
          kind != "ssh" || target["sshConfigId"] is String,
          json("config.json")?["lastKnownAccountUuid"] as? String == account else { return nil }
    let cwd = claudeCanonicalFolder(path, environment: kind)
    let id = "draft:" + account + ":" + presetId + ":" + Data(cwd.utf8).base64EncodedString()
    return ClaudeMetadata(id: id, aliases: [id], title: "New session", environment: kind, cwd: cwd)
}

// A first-use Bypass modal hides the composer but keeps the Code session URL.
// Recognize only its exact container and its two buttons, never transcript text.
func claudeBypassConfirmation(_ snapshot: AXSnapshot) -> ElementInfo? {
    let dialogs = snapshot.elements.enumerated().filter { _, e in
        !e.hidden && ["AXGroup", "AXDialog", "AXSheet"].contains(e.role)
            && [e.title, e.description].contains("Bypass all permissions?")
    }
    guard dialogs.count == 1, let dialog = dialogs.first else { return nil }
    func inside(_ index: Int) -> Bool {
        var parent = snapshot.elements[index].parentIndex
        while let current = parent {
            if current == dialog.offset { return true }
            parent = snapshot.elements[current].parentIndex
        }
        return false
    }
    let buttons = snapshot.elements.enumerated().filter { index, e in
        inside(index) && !e.hidden && e.enabled && e.role == "AXButton"
    }.map { $0.element }
    let confirm = buttons.filter { [ $0.title, $0.description ].contains("Bypass permissions") }
    let cancel = buttons.filter { [ $0.title, $0.description ].contains("Cancel") }
    return confirm.count == 1 && cancel.count == 1 ? confirm[0] : nil
}
func claudeModelSwitchConfirmation(_ snapshot: AXSnapshot, from: String, to: String) -> ElementInfo? {
    let dialogs = snapshot.elements.indices.filter {
        let e = snapshot.elements[$0]
        return !e.hidden && ["AXGroup", "AXDialog", "AXSheet"].contains(e.role)
            && [e.title, e.description].contains("Switch model?")
    }
    guard dialogs.count == 1, let dialog = dialogs.first else { return nil }
    let children = snapshot.elements.indices.filter { snapshot.query.isDescendant($0, of: dialog) && !snapshot.elements[$0].hidden }
    guard children.contains(where: {
        let e = snapshot.elements[$0]
        return e.role == "AXStaticText" && [e.title, e.description, e.value].contains { $0.hasPrefix("This session is cached for \(from). Switching to \(to) means ") }
    }) else { return nil }
    let buttons = children.map { snapshot.elements[$0] }.filter { $0.role == "AXButton" && $0.enabled }
    let confirm = buttons.filter { [$0.title, $0.description].contains("Switch model") }
    let cancel = buttons.filter { [$0.title, $0.description].contains("Cancel") }
    return confirm.count == 1 && cancel.count == 1 ? confirm[0] : nil
}
func confirmClaudeModelSwitchIfPresent(_ captured: ClaudeCapture, target: ProviderTarget, desired: String) throws -> Bool {
    guard captured.state.target == target, providerForeground() == "claude", let original = captured.state.model,
          let focused = attribute(captured.appElement, kAXFocusedWindowAttribute as CFString),
          CFGetTypeID(focused) == AXUIElementGetTypeID(), sameElement(captured.window, focused as! AXUIElement)
    else { throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH") }
    let snapshot = captureClaudeSnapshot(captured.window)
    guard claudeConfirmationSessionMatches(expected: captured.contentSessionId, current: claudeContentSessionIds(snapshot))
    else { throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH") }
    guard let button = claudeModelSwitchConfirmation(snapshot, from: original, to: desired) else { return false }
    try pressAccessibilityControl(button.element)
    return true
}

func claudeConfirmationSessionMatches(expected: String, current: Set<String>) -> Bool {
    current == Set([expected])
}
struct ClaudeCapture {
    let contentSessionId: String
    let app: NSRunningApplication
    let appElement: AXUIElement
    let window: AXUIElement
    let snapshot: AXSnapshot
    let composer: ElementInfo
    let state: ProviderState
}
func captureClaude(requireForeground: Bool = true, readLocalContext: Bool = false) throws -> ClaudeCapture {
    if let reason = providerDesktopState() { throw ControlError.failed(reason, "NO_FOCUS") }
    guard (!requireForeground || providerForeground() == "claude"),
          let app = NSRunningApplication.runningApplications(withBundleIdentifier: claudeBundleId).first
    else { throw ControlError.failed("BACKGROUND", "NO_FOCUS") }
    guard AXIsProcessTrusted() else { throw ControlError.failed("ACCESS", "UNAVAILABLE") }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(root, 0.5)
    let accessibilityDefaults = UserDefaults(suiteName: claudeAccessibilityDefaultsSuite)
    let accessibilityGeneration = claudeAccessibilityGeneration(pid: app.processIdentifier, launchDate: app.launchDate)
    if claudeAccessibilityNeedsInitialization(
        cachedGeneration: accessibilityDefaults?.string(forKey: claudeAccessibilityGenerationKey),
        currentGeneration: accessibilityGeneration
    ) {
        let initialization = initializePickerAccessibility(
            requireManual: true,
            read: { boolAttribute(root, $0 as CFString) },
            enable: { AXUIElementSetAttributeValue(root, $0 as CFString, kCFBooleanTrue) },
            settle: { usleep(2_200_000) }
        )
        // The helper is launched once per transaction, while Claude continues to
        // report ManualAccessibility=false after accepting the request. Persist the
        // accepted process generation so background reads cannot starve dial events.
        if initialization == "manual enabled" || initialization == "already enabled" {
            accessibilityDefaults?.set(accessibilityGeneration, forKey: claudeAccessibilityGenerationKey)
        }
    }
    let windows = attribute(root, kAXWindowsAttribute as CFString) as? [AXUIElement] ?? []
    // AXFocused is an element keyboard-focus flag, not window identity. Claude's
    // active window reports false there; the application exposes AXFocusedWindow.
    guard let focusedValue = attribute(root, kAXFocusedWindowAttribute as CFString),
          CFGetTypeID(focusedValue) == AXUIElementGetTypeID()
    else { throw ControlError.failed("NO CHAT", "NO_FOCUS") }
    let window = focusedValue as! AXUIElement
    guard windows.filter({ sameElement($0, window) }).count == 1
    else { throw ControlError.failed("NO CHAT", "NO_FOCUS") }
    let snapshot = captureClaudeSnapshot(window)
    // Only a content-root URL counts. Sidebar link URLs must not identify the target.
    let ids = claudeContentSessionIds(snapshot)
    claudeDiagnostic("Code roots: \(ids.count), AX nodes: \(snapshot.elements.count)")
    if ids.isEmpty, let project = captureClaudeProject(snapshot) { return project }
    let draft = ids.isEmpty ? claudeDraftMetadata(snapshot) : nil
    guard ids.count == 1 || draft != nil, let sessionId = ids.first ?? draft?.id else {
        throw ControlError.failed(ids.count > 1 ? "WRONG CHAT" : "UNSUPPORTED", "TARGET_MISMATCH")
    }
    let composers = snapshot.elements.indices.filter { claudeMainComposer(snapshot, index: $0) }.map { snapshot.elements[$0] }
    guard composers.count == 1 else { throw ControlError.failed(composers.isEmpty ? "NO DATA" : "WRONG CHAT", "TARGET_MISMATCH") }
    // Cloud sessions have no local session JSON. Correlate the exact Code
    // content route with the session heading and main Code composer. The
    // Cloud environment card independently establishes this route family during
    // qualification, but is hidden when Files/Changes panes are open.
    let cloud = claudeCloudMetadata(snapshot, sessionId: sessionId)
    let metadata = draft.map { [$0] } ?? cloud.map { [$0] } ?? claudeMetadata().filter { $0.aliases.contains(sessionId) }
    claudeDiagnostic("Matching metadata: \(metadata.count)")
    guard metadata.count == 1 else { throw ControlError.failed("UNSUPPORTED", "TARGET_MISMATCH") }
    let row = metadata[0]
    let frame = snapshot.elements.first?.elementFrame
    let matches = (CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []).filter { info in
        guard (info[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == app.processIdentifier,
              let bounds = info[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary), let frame else { return false }
        return abs(rect.minX - frame.minX) < 2 && abs(rect.minY - frame.minY) < 2
            && abs(rect.width - frame.width) < 2 && abs(rect.height - frame.height) < 2
    }
    let windowNumber = matches.count == 1 ? (matches[0][kCGWindowNumber as String] as? NSNumber)?.stringValue : nil
    claudeDiagnostic("Matching windows: \(matches.count)")
    guard let windowNumber else { throw ControlError.failed("UNSUPPORTED", "TARGET_MISMATCH") }
    var state = ProviderState(foreground: "claude")
    state.target = ProviderTarget(provider: "claude", windowId: "\(app.processIdentifier):\(windowNumber)", sessionId: row.id, environment: row.environment)
    let modelPicker = claudePicker(snapshot, kind: "model")
    state.model = modelPicker?.1
    if let picker = modelPicker {
        state.fast = claudeFastLabel(picker.0.description) || claudeFastLabel(picker.0.title)
        state.ultracode = [picker.0.title, picker.0.description].contains { $0.contains(" · Ultracode") }
    }
    state.effort = claudePicker(snapshot, kind: "reasoning")?.1
    let toolbar = claudeToolbar(snapshot)
    let permissionPicker = claudePicker(snapshot, kind: "permission")
    state.permission = permissionPicker?.1 ?? toolbar.permission
    state.draftEmpty = composers[0].value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    state.sessions = [ProviderSessionInfo(id: row.id, title: row.title, environment: row.environment)]
    let usageControls = snapshot.elements.filter {
        !$0.hidden && $0.role == "AXPopUpButton" && $0.description.hasPrefix("Usage:")
    }
    if usageControls.count == 1 {
        let usage = claudeUsageLabel(usageControls[0].description)
        state.weeklyUsedPercent = usage.weekly
        state.weeklyBucket = usage.bucket
        state.contextUsedPercent = usage.context
        state.usageUsedPercent = usage.used
        state.usageResetLabel = usage.reset
        state.usagePeriod = usage.period
        state.usageBucket = usage.bucket
    }
    state.usageAvailability = state.usageUsedPercent == nil ? "unavailable" : "ready"
    let contextCard = claudeContextCard(snapshot)
    if let used = toolbar.context ?? contextCard.used { state.contextUsedPercent = used }
    if readLocalContext, state.contextUsedPercent == nil, !contextCard.empty {
        state.contextUsedTokens = claudeLocalContext(row)
    }
    let hasContext = state.contextUsedPercent != nil || state.contextUsedTokens != nil
    state.contextAvailability = hasContext ? "ready" : contextCard.empty ? "empty" : "unavailable"
    // Environment acceptance is explicit: unverified combinations remain unsupported.
    // The source includes guarded picker operations for the hardware acceptance build.
    // Legacy Fast was Opus-only. The combined picker exposes it on newer
    // models too; execution still requires the offered toggle and verifies it.
    if state.model == "Opus 5" || modelPicker.map({ picker in
        [picker.0.title, picker.0.description].contains { $0.hasPrefix("Model: ") && claudePickLabel($0, kind: "reasoning") != nil }
    }) == true {
        state.capabilities.append("fast")
    }
    for operation in ["review-panel", "browser", "files"] where claudePaneControl(snapshot, operation: operation) != nil {
        state.capabilities.append(operation)
    }
    if claudeButton(snapshot, labels: ["hide sidebar", "show sidebar"]) != nil { state.capabilities.append("sidebar") }
    if state.usageUsedPercent != nil { state.capabilities.append("usage") }
    if hasContext { state.capabilities.append("context") }
    if row.cwd != nil || row.cloudWorkspace != nil { state.capabilities += ["new-chat", "workflow"] }
    if !row.id.hasPrefix("draft:") { state.capabilities += ["compact", "side-chat"] }
    if claudeButton(snapshot, labels: ["code settings"]) != nil { state.capabilities.append("settings") }
    if claudeButton(snapshot, labels: ["add"]) != nil { state.capabilities.append("skills") }
    if let recording = claudeRecordingControl(snapshot) {
        state.recording = claudeToggleValue(recording.element)
        state.capabilities += ["dictate", "dictation-stop"]
    }
    if state.model != nil { state.capabilities += ["model", "model-options"] }
    if state.effort != nil { state.capabilities += ["reasoning", "reasoning-options"] }
    if permissionPicker != nil { state.capabilities += ["permission-cycle", "plan"] }
    else if toolbar.remote && claudeButton(snapshot, labels: ["add"]) != nil { state.capabilities.append("permission-cycle") }
    if claudeButton(snapshot, labels: ["send", "send message"]) != nil { state.capabilities.append("send") }
    if claudeButton(snapshot, labels: ["stop", "stop response"]) != nil { state.capabilities.append("stop") }
    if !claudeDevelopmentProbe(row.environment) {
        state.capabilities = state.capabilities.filter {
            verifiedClaudeCapabilities[row.environment]?.contains($0) == true
        }
    }
    if !claudeEnvironmentAccepted(row.environment) { state.reason = "UNVERIFIED" }
    guard (!requireForeground || providerForeground() == "claude"),
          let finalWindow = attribute(root, kAXFocusedWindowAttribute as CFString),
          CFGetTypeID(finalWindow) == AXUIElementGetTypeID(),
          sameElement(window, finalWindow as! AXUIElement)
    else { throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH") }
    return ClaudeCapture(contentSessionId: sessionId, app: app, appElement: root, window: window, snapshot: snapshot, composer: composers[0], state: state)
}

// Account-level readings only, scoped to the visible Settings > Usage surface.
// This parser never invokes the adjacent redemption buttons.
func claudeResetBalances(_ query: NeutralAXQuery) -> (weekly: Int, fable: Int)? {
    let headings = query.nodes.indices.filter { query.ownerIsVisible($0) && query.nodes[$0].role == "AXHeading" && neutralNodeText(query.nodes[$0]) == "Limit resets" }
    guard headings.count == 1, let heading = headings.first else { return nil }
    var owner = query.parents[heading]
    while let index = owner {
        defer { owner = query.parents[index] }
        guard query.nodes[index].role == "AXGroup", neutralNodeText(query.nodes[index]) == "Settings" else { continue }
        let children = query.nodes.indices.filter { query.ownerIsVisible($0) && query.isDescendant($0, of: index) }
        guard children.contains(where: { query.nodes[$0].role == "AXHeading" && neutralNodeText(query.nodes[$0]) == "Your usage" }) else { continue }
        let totals = children.compactMap { i -> Int? in
            let text = neutralNodeText(query.nodes[i])
            guard query.nodes[i].role == "AXStaticText", text.range(of: "^[0-9]+ available$", options: .regularExpression) != nil else { return nil }
            return Int(text.components(separatedBy: " ")[0])
        }
        // Newer Settings uses an explicit empty state instead of "0 available".
        // Ignore nearby billing and subscription text. Require the same section
        // as the heading and still reconcile any inventory below.
        let empty = children.filter { i in
            query.nodes[i].role == "AXStaticText" && neutralNodeText(query.nodes[i]) == "No resets right now"
        }
        let total: Int
        if !empty.isEmpty {
            guard empty.count == 1, totals.isEmpty, let section = query.parents[heading],
                  section != index, query.isDescendant(empty[0], of: section) else { return nil }
            total = 0
        } else {
            guard totals.count == 1, let count = totals.first, count <= 999 else { return nil }
            total = count
        }
        var counts: [String: Int] = [:]
        for i in children where query.nodes[i].role == "AXGroup" {
            let text = neutralNodeText(query.nodes[i])
            guard text.range(of: "^(Weekly|Fable) reset(?: · [0-9]+)?$", options: .regularExpression) != nil else { continue }
            let type = text.hasPrefix("Weekly") ? "weekly" : "fable"
            guard counts[type] == nil,
                  children.contains(where: { query.isDescendant($0, of: i) && ["AXButton", "AXPopUpButton"].contains(query.nodes[$0].role) && neutralNodeText(query.nodes[$0]) == "Reset for free " + text }) else { return nil }
            let parts = text.components(separatedBy: " · ")
            guard let count = parts.count == 1 ? 1 : Int(parts[1]), count <= 999 else { return nil }
            counts[type] = count
        }
        let weekly = counts["weekly"] ?? 0, fable = counts["fable"] ?? 0
        guard weekly + fable == total else { return nil }
        return (weekly, fable)
    }
    return nil
}

func observeClaudeResetBalances() -> (weekly: Int, fable: Int)? {
    guard providerForeground() == "claude", let app = NSRunningApplication.runningApplications(withBundleIdentifier: claudeBundleId).first else { return nil }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    guard let value = attribute(root, kAXFocusedWindowAttribute as CFString), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let window = value as! AXUIElement
    let result = claudeResetBalances(captureClaudeSnapshot(window).query)
    guard providerForeground() == "claude", let final = attribute(root, kAXFocusedWindowAttribute as CFString), CFGetTypeID(final) == AXUIElementGetTypeID(), sameElement(window, final as! AXUIElement) else { return nil }
    return result
}

// Projects have a separate identity contract and independently verified controls.
func claudeProjectId(_ value: String) -> String? {
    guard let url = URLComponents(string: value), url.scheme == "https", url.host == "claude.ai", url.user == nil, url.password == nil, url.port == nil else { return nil }
    let parts = url.path.split(separator: "/").map(String.init)
    guard parts.count == 3, parts[0] == "epitaxy", parts[1] == "project",
          parts[2].range(of: "^chan_[A-Za-z0-9]{16,40}$", options: .regularExpression) != nil else { return nil }
    return parts[2]
}
func claudeProjectUsage(_ text: String, scope: String) -> ProviderState? {
    let usage = claudeUsageLabel(text)
    guard usage.used != nil else { return nil }
    var state = ProviderState(foreground: "claude", reason: "PROJECT VIEW")
    state.readOnlyScope = scope
    state.usageUsedPercent = usage.used; state.usageResetLabel = usage.reset
    state.usagePeriod = usage.period; state.usageBucket = usage.bucket
    state.usageAvailability = "ready"
    state.contextAvailability = text.hasSuffix(", Compacts automatically") ? "automatic" : "unavailable"
    return state
}
func captureClaudeProject(_ existingSnapshot: AXSnapshot? = nil) -> ClaudeCapture? {
    guard providerForeground() == "claude", let app = NSRunningApplication.runningApplications(withBundleIdentifier: claudeBundleId).first else { return nil }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    guard let value = attribute(root, kAXFocusedWindowAttribute as CFString), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let window = value as! AXUIElement
    let snapshot = existingSnapshot ?? captureClaudeSnapshot(window)
    let roots = snapshot.elements.indices.compactMap { i -> (Int, String)? in
        let element = snapshot.elements[i]
        guard snapshot.query.ownerIsVisible(i), element.role == "AXWebArea" else { return nil }
        let raw = attribute(element.element, kAXURLAttribute as CFString)
        guard let id = claudeProjectId((raw as? URL)?.absoluteString ?? (raw as? String) ?? "") else { return nil }
        return (i, id)
    }
    guard roots.count == 1, let project = roots.first, claudeContentSessionIds(snapshot).isEmpty else { return nil }
    let children = snapshot.elements.indices.filter { snapshot.query.ownerIsVisible($0) && snapshot.query.isDescendant($0, of: project.0) }
    let composers = children.filter { snapshot.elements[$0].role == "AXTextArea" && snapshot.elements[$0].enabled && [snapshot.elements[$0].title, snapshot.elements[$0].description].contains("Write your prompt to Claude") }
    let controls = children.filter { snapshot.elements[$0].role == "AXPopUpButton" && snapshot.elements[$0].description.hasPrefix("Usage:") }
    guard composers.count == 1, controls.count == 1,
          var state = claudeProjectUsage(snapshot.elements[controls[0]].description, scope: project.1),
          providerForeground() == "claude", let final = attribute(root, kAXFocusedWindowAttribute as CFString), CFGetTypeID(final) == AXUIElementGetTypeID(), sameElement(window, final as! AXUIElement) else { return nil }
    // Re-read the content URL to reject navigation during the snapshot.
    let finalURL = attribute(snapshot.elements[project.0].element, kAXURLAttribute as CFString)
    guard claudeProjectId((finalURL as? URL)?.absoluteString ?? (finalURL as? String) ?? "") == project.1 else { return nil }
    let frame = snapshot.elements.first?.elementFrame
    let matches = (CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []).filter { info in
        guard (info[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == app.processIdentifier,
              let bounds = info[kCGWindowBounds as String] as? [String: Any], let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary), let frame else { return false }
        return abs(rect.minX-frame.minX)<2 && abs(rect.minY-frame.minY)<2 && abs(rect.width-frame.width)<2 && abs(rect.height-frame.height)<2
    }
    guard matches.count == 1, let number = (matches[0][kCGWindowNumber as String] as? NSNumber)?.stringValue,
          let picker = claudePicker(snapshot, kind: "model") else { return nil }
    state.target = ProviderTarget(provider: "claude", windowId: "\(app.processIdentifier):\(number)", sessionId: project.1, environment: "cloud")
    state.model = picker.1
    state.effort = "Fixed"
    state.reason = nil
    state.draftEmpty = snapshot.elements[composers[0]].value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    state.capabilities = ["model", "model-options", "usage"]
    return ClaudeCapture(contentSessionId: project.1, app: app, appElement: root, window: window, snapshot: snapshot, composer: snapshot.elements[composers[0]], state: state)
}

func observeProviderState() -> ProviderState {
    if let reason = providerDesktopState() { return ProviderState(reason: reason) }
    guard providerForeground() == "claude" else { return ProviderState(foreground: providerForeground()) }
    var state: ProviderState
    do { state = try captureClaude(readLocalContext: true).state }
    catch { state = ProviderState(foreground: "claude", reason: error.localizedDescription) }
    if state.readOnlyScope == nil, let resets = observeClaudeResetBalances() {
        state.weeklyResetsAvailable = resets.weekly
        state.fableResetsAvailable = resets.fable
    }
    return state
}
func claudeComposerContinuity(sameComposer: Bool, confirmedDialog: Bool, sameSession: Bool, sameDraft: Bool) -> Bool {
    sameComposer || (confirmedDialog && sameSession && sameDraft)
}
func verifyClaude(_ captured: ClaudeCapture, target: ProviderTarget, afterConfirmation: Bool = false) throws -> ClaudeCapture {
    let current = try captureClaude()
    guard current.state.target == target,
          sameElement(captured.window, current.window),
          claudeComposerContinuity(sameComposer: sameElement(captured.composer.element, current.composer.element), confirmedDialog: afterConfirmation, sameSession: captured.contentSessionId == current.contentSessionId, sameDraft: captured.composer.value == current.composer.value)
    else { throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH") }
    return current
}

func confirmClaudeBypassIfPresent(_ captured: ClaudeCapture, target: ProviderTarget) throws -> Bool {
    guard captured.state.target == target, providerForeground() == "claude",
          let currentWindow = attribute(captured.appElement, kAXFocusedWindowAttribute as CFString),
          CFGetTypeID(currentWindow) == AXUIElementGetTypeID(),
          sameElement(captured.window, currentWindow as! AXUIElement)
    else { throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH") }
    let snapshot = captureClaudeSnapshot(captured.window)
    let ids = claudeContentSessionIds(snapshot)
    claudeDiagnostic("Bypass confirmation: roots=\(ids.count), sameSession=\(claudeConfirmationSessionMatches(expected: captured.contentSessionId, current: ids)), button=\(claudeBypassConfirmation(snapshot) != nil)")
    guard claudeConfirmationSessionMatches(expected: captured.contentSessionId, current: ids)
    else { throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH") }
    guard let button = claudeBypassConfirmation(snapshot) else { return false }
    try pressAccessibilityControl(button.element)
    // During the opening animation Chromium can acknowledge AXPress without
    // dispatching the click. Only record confirmation after the modal closes;
    // the caller may retry the same verified dialog while it is still present.
    usleep(150_000)
    return claudeBypassConfirmation(captureClaudeSnapshot(captured.window)) == nil
}

func claudeNextPermission(current: String, offered: [String]) -> String? {
    guard offered.count > 1, let index = offered.firstIndex(of: current) else { return nil }
    return offered[(index + 1) % offered.count]
}

func claudePlanExitMode(previous: String?, offered: [String], defaultMode: String?) -> String? {
    let modes = offered.filter { !["Plan", "Plan mode"].contains($0) }
    if let previous, modes.contains(previous) { return previous }
    if let defaultMode, modes.contains(defaultMode) { return defaultMode }
    // First use without history or an app default still has a deterministic exit.
    return modes.first { ["Manual", "Ask permissions"].contains($0) }
}

func claudeDefaultPermission(_ choices: [(ElementInfo, String)]) -> String? {
    let marked = choices.filter { item, _ in
        if [item.title, item.description].contains(where: { $0.hasSuffix(" Default") }) { return true }
        return captureAXSnapshot(item.element, maximumDepth: 4).elements.contains {
            $0.role == "AXStaticText" && ($0.value == "Default" || $0.title == "Default")
        }
    }.map { $0.1 }
    return marked.count == 1 ? marked[0] : nil
}

let claudeEffortLevelNames = ["Low", "Medium", "High", "Extra", "Max", "Ultracode"]
func claudeEffortOptions(range: ClosedRange<Int>, selected: Int?, currentLabel: String) -> [ProviderChoice]? {
    guard range.lowerBound == 0, range.upperBound < claudeEffortLevelNames.count,
          let selected, range.contains(selected), claudeEffortLevelNames[selected] == currentLabel
    else { return nil }
    return range.map { ProviderChoice(value: "slider:\($0)", label: claudeEffortLevelNames[$0]) }
}

// Remote Control hides its active mode under Add. Never open that menu
// during a background refresh or infer the selection from the toolbar icon.
func claudePermissionParent(_ label: String) -> String? {
    guard label.hasPrefix("Permission mode ") else { return nil }
    let mode = String(label.dropFirst("Permission mode ".count))
    return ["Auto","Manual","Accept edits","Plan","Bypass permissions"].contains(mode) ? mode : nil
}

func cycleRemotePermission(_ captured: ClaudeCapture, target: ProviderTarget) throws -> ProviderState {
    func read() throws -> ClaudeCapture { try verifyClaude(captured, target: target) }
    func dismiss() {
        for _ in 0..<2 {
            guard let current = try? read(), claudeMenuOpen(current.snapshot) else { return }
            claudeKey(53, app: captured.app)
            usleep(90_000)
        }
    }
    func selection() throws -> (ElementInfo, String) {
        let current = try read()
        guard !claudeMenuOpen(current.snapshot), let add = claudeButton(current.snapshot, labels: ["add"]) else {
            throw ControlError.failed("Add menu unavailable", "UNAVAILABLE")
        }
        try pressAccessibilityControl(add.element)
        guard let row = waitUntil(timeout: 1.8, operation: { () -> (ElementInfo,String)? in
            guard let open = try? read() else { return nil }
            let matches = open.snapshot.elements.compactMap { item -> (ElementInfo,String)? in
                guard item.role == "AXMenuItem", !item.hidden, item.enabled,
                      let mode = claudePermissionParent(item.title) else { return nil }
                return (item,mode)
            }
            return matches.count == 1 ? matches.first : nil
        }) else { throw ControlError.failed("Permission mode not exposed", "UNAVAILABLE") }
        return row
    }
    defer { dismiss() }
    let (parent, before) = try selection()
    try pressAccessibilityControl(parent.element)
    guard let (row, next) = waitUntil(timeout: 1.8, operation: { () -> (ElementInfo,String)? in
        guard let open = try? read() else { return nil }
        let choices = open.snapshot.elements.compactMap { item -> (ElementInfo,String)? in
            guard item.role == "AXMenuItem", !item.hidden, item.enabled,
                  item.parentIndex != parent.parentIndex,
                  let mode = claudePermissionMenuLabel(item.title) else { return nil }
            return (item, mode)
        }
        let labels = choices.map { $0.1 }
        guard Set(labels).count == labels.count, Set(choices.map { $0.0.parentIndex }).count == 1,
              let next = claudeNextPermission(current: before, offered: labels) else { return nil }
        return choices.first { $0.1 == next }
    }) else { throw ControlError.failed("Permission submenu unavailable", "UNAVAILABLE") }
    try pressAccessibilityControl(row.element)
    guard waitUntil(timeout: 2, operation: { () -> Bool? in
        guard let after = try? read(), !claudeMenuOpen(after.snapshot) else { return nil }
        return true
    }) != nil else { throw ControlError.failed("Permission menu still open", "UNCHANGED") }
    let (_, actual) = try selection()
    guard actual == next else { throw ControlError.failed("Permission change unverified", "UNCHANGED") }
    dismiss()
    var state = try read().state
    state.permission = actual
    return state
}

func claudePermissionMenuLabel(_ text: String) -> String? {
    if let exact = claudePickLabel(text, kind: "permission") { return exact }
    let rows = [
        ("Auto", "Auto Runs what it judges lower-risk, blocks the rest, rarely asks"),
        ("Manual", "Manual Asks before edits and most commands"),
        ("Accept edits", "Accept edits Edits and deletes project files without asking"),
        ("Plan", "Plan Explores and presents a plan before editing"),
        ("Auto", "Auto , teach auto mode"),
        ("Auto", "Auto Claude handles permission decisions"),
        ("Manual", "Manual Always ask before making changes"),
        ("Accept edits", "Accept edits Automatically accept all file edits"),
        ("Plan", "Plan Create a plan before making changes"),
        ("Bypass permissions", "Bypass permissions Accepts all permissions")
    ]
    return rows.first { text.hasPrefix($0.1) }?.0
}

func claudeMenuOptions(_ snapshot: AXSnapshot, kind: String) -> [(ElementInfo, String)] {
    let choices: [(ElementInfo, String)] = snapshot.elements.compactMap { e in
        guard !e.hidden, e.enabled, ["AXMenuItem", "AXRadioButton"].contains(e.role) else { return nil }
        for value in [e.title, e.description] {
            let menuValue = kind == "reasoning" && value.hasSuffix(" Recommended") ? String(value.dropLast(12)) : value
            if let label = kind == "permission" ? claudePermissionMenuLabel(menuValue) : claudePickLabel(menuValue, kind: kind) { return (e, label) }
        }
        // Permission rows combine the mode label with explanatory copy. Read
        // exact text labels inside this menu item, never arbitrary transcript text.
        if kind == "permission" {
            let labels = Set(captureAXSnapshot(e.element, maximumDepth: 4).elements.compactMap { child -> String? in
                guard child.role == "AXStaticText" else { return nil }
                return claudePickLabel(child.value.isEmpty ? child.title : child.value, kind: kind)
            })
            if labels.count == 1, let label = labels.first { return (e, label) }
        }
        return nil
    }
    // AX traversal is breadth-first; nested radio rows can follow independent
    // toggles in traversal order. Preserve the actual displayed menu order.
    return choices.sorted { a, b in
        guard let left = a.0.elementFrame, let right = b.0.elementFrame else { return false }
        return left.minY == right.minY ? left.minX < right.minX : left.minY < right.minY
    }
}

func claudeEffortSlider(_ snapshot: AXSnapshot) -> ElementInfo? {
    let sliders = snapshot.elements.filter {
        !$0.hidden && $0.enabled && $0.role == "AXSlider"
            && claudeNormalized($0.description) == "effort"
    }
    return sliders.count == 1 ? sliders[0] : nil
}
func claudeSliderRange(_ element: AXUIElement) -> ClosedRange<Int>? {
    guard let low = attribute(element, kAXMinValueAttribute as CFString) as? NSNumber,
          let high = attribute(element, kAXMaxValueAttribute as CFString) as? NSNumber,
          low.doubleValue == Double(low.intValue), high.doubleValue == Double(high.intValue),
          low.intValue >= 0, high.intValue > low.intValue, high.intValue - low.intValue <= 10
    else { return nil }
    return low.intValue...high.intValue
}

func claudeToggleValue(_ element: AXUIElement) -> Bool? {
    guard let value = attribute(element, kAXValueAttribute as CFString) as? NSNumber,
          [0, 1].contains(value.intValue) else { return nil }
    return value.boolValue
}

func claudePaneControl(_ snapshot: AXSnapshot, operation: String) -> ElementInfo? {
    let label = operation == "review-panel" ? "changes" : operation == "files" ? "files" : "browser"
    let controls = snapshot.elements.filter {
        !$0.hidden && $0.enabled && ["AXCheckBox", "AXButton"].contains($0.role)
            && claudeNormalized($0.description.isEmpty ? $0.title : $0.description) == label
            && claudeToggleValue($0.element) != nil
    }
    return controls.count == 1 ? controls[0] : nil
}

func executeClaudeProject(_ request: ClaudeRequest) throws -> ProviderState {
    guard ["model", "model-options"].contains(request.operation),
          let captured = captureClaudeProject(), captured.state.target == request.target,
          let picker = claudePicker(captured.snapshot, kind: "model"), !claudeMenuOpen(captured.snapshot)
    else { throw ControlError.failed("Project control unavailable", "UNAVAILABLE") }
    func verify() throws -> ClaudeCapture {
        guard let current = captureClaudeProject(), current.state.target == captured.state.target,
              current.composer.value == captured.composer.value else { throw ControlError.failed("Target or draft changed", "TARGET_MISMATCH") }
        return current
    }
    func dismiss() {
        guard let current = try? verify(), claudeMenuOpen(current.snapshot) else { return }
        claudeKey(53, app: captured.app)
    }
    _ = try verify()
    try pressAccessibilityControl(picker.0.element)
    defer { dismiss() }
    guard let choices = waitUntil(timeout: 2, operation: { () -> [(ElementInfo, String)]? in
        guard let current = try? verify() else { return nil }
        let rows = claudeMenuOptions(current.snapshot, kind: "model")
        return rows.isEmpty ? nil : rows
    }), Set(choices.map { $0.1 }).count == choices.count else { throw ControlError.failed("Model menu unavailable", "UNAVAILABLE") }
    if request.operation == "model-options" {
        dismiss()
        guard let after = waitUntil(timeout: 2, operation: { () -> ClaudeCapture? in
            guard let current = try? verify(), !claudeMenuOpen(current.snapshot) else { return nil }; return current
        }) else { throw ControlError.failed("Menu did not close", "UNCHANGED") }
        var state = after.state; state.options = choices.map { ProviderChoice(value: $0.1, label: $0.1) }; return state
    }
    guard let desired = request.value, let choice = choices.first(where: { $0.1 == desired }) else { throw ControlError.failed("Model unavailable", "UNAVAILABLE") }
    _ = try verify()
    try pressAccessibilityControl(choice.0.element)
    guard let state = waitUntil(timeout: 3, operation: { () -> ProviderState? in
        guard let current = try? verify(), current.state.model == desired, !claudeMenuOpen(current.snapshot) else { return nil }; return current.state
    }) else { throw ControlError.failed("Model selection unverified", "UNCHANGED") }
    return state
}

func executeClaude(_ request: ClaudeRequest) throws -> ProviderState {
    if request.target.sessionId.hasPrefix("chan_") { return try executeClaudeProject(request) }
    let captured = try captureClaude(requireForeground: request.operation != "dictation-stop")
    guard request.target.provider == "claude", captured.state.target == request.target else {
        throw ControlError.failed("Target changed; select again", "TARGET_MISMATCH")
    }
    // No undocumented equivalent is substituted for unavailable PTT, Fast,
    // workflow launch, approval requests, or remote controls.
    guard captured.state.capabilities.contains(request.operation) else {
        throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE")
    }
    if request.operation == "permission-cycle", claudePicker(captured.snapshot, kind: "permission") == nil {
        return try cycleRemotePermission(captured, target: request.target)
    }
    if let extra = try executeClaudeExtra(request, captured: captured) { return extra }
    if ["new-chat", "workflow"].contains(request.operation) {
        guard !claudeMenuOpen(captured.snapshot), captured.state.draftEmpty == true,
              let source = claudeDraftMetadata(captured.snapshot) ?? claudeCloudMetadata(captured.snapshot, sessionId: request.target.sessionId) ?? claudeMetadata().first(where: { $0.id == request.target.sessionId }),
              source.cwd != nil || source.cloudWorkspace != nil else { throw ControlError.failed("Preserve current draft", "DRAFT_PRESENT") }
        let canonical = source.cwd.map { claudeCanonicalFolder($0, environment: source.environment) }
        _ = try verifyClaude(captured, target: request.target)
        claudeKey(45, app: captured.app, flags: [.maskCommand, .maskShift])
        guard let draft = waitUntil(timeout: 3, operation: { () -> ClaudeCapture? in
            guard let current = try? captureClaude(), sameElement(current.window, captured.window),
                  current.state.draftEmpty == true, let destination = claudeDraftMetadata(current.snapshot), destination.environment == source.environment,
                  source.environment == "cloud" ? (destination.cloudWorkspace != nil && destination.cloudWorkspace == source.cloudWorkspace) : destination.cwd == canonical else { return nil }
            return current
        }) else { throw ControlError.failed("New session unverified", "UNCHANGED") }
        if request.operation == "new-chat" { return draft.state }
        guard let prompt = request.value, !prompt.isEmpty, prompt.utf8.count <= 32768 else { throw ControlError.failed("Invalid workflow", "UNAVAILABLE") }
        _ = try verifyClaude(draft, target: draft.state.target!)
        guard AXUIElementSetAttributeValue(draft.composer.element, kAXValueAttribute as CFString, prompt as CFString) == .success else { throw ControlError.failed("Draft insertion failed", "UNAVAILABLE") }
        guard let after = waitUntil(timeout: 2, operation: { () -> ClaudeCapture? in
            guard let current = try? verifyClaude(draft, target: draft.state.target!), current.composer.value.trimmingCharacters(in: .whitespacesAndNewlines) == prompt.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }; return current
        }) else { throw ControlError.failed("Workflow draft unverified", "UNCHANGED") }
        return after.state
    }
    if ["review-panel", "browser", "files", "sidebar"].contains(request.operation) {
        let control = request.operation == "sidebar"
            ? claudeButton(captured.snapshot, labels: ["hide sidebar", "show sidebar"])
            : claudePaneControl(captured.snapshot, operation: request.operation)
        guard let control else { throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE") }
        let originalValue = claudeToggleValue(control.element)
        _ = try verifyClaude(captured, target: request.target)
        try pressAccessibilityControl(control.element)
        guard let result = waitUntil(timeout: 2, operation: { () -> ProviderState? in
            guard let after = try? verifyClaude(captured, target: request.target),
                  after.composer.value == captured.composer.value else { return nil }
            if request.operation == "sidebar" {
                let label = claudeNormalized(control.title.isEmpty ? control.description : control.title)
                let expected = label == "hide sidebar" ? "show sidebar" : "hide sidebar"
                return claudeButton(after.snapshot, labels: [expected]) == nil ? nil : after.state
            }
            guard let current = claudePaneControl(after.snapshot, operation: request.operation), claudeToggleValue(current.element) != originalValue else { return nil }
            return after.state
        }) else { throw ControlError.failed("Pane change unverified", "UNCHANGED") }
        return result
    }
    if ["model", "model-options", "reasoning", "reasoning-options", "permission-cycle", "plan", "fast"].contains(request.operation) {
        let kind = (request.operation.hasPrefix("model") || request.operation == "fast") ? "model" : request.operation.hasPrefix("reasoning") ? "reasoning" : "permission"
        guard let picker = claudePicker(captured.snapshot, kind: kind) else { throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE") }
        _ = try verifyClaude(captured, target: request.target)
        guard !claudeMenuOpen(captured.snapshot) else {
            throw ControlError.failed("BUSY", "UNAVAILABLE")
        }
        func dismiss() {
            for _ in 0..<3 {
                guard providerForeground() == "claude",
                      let current = try? verifyClaude(captured, target: request.target),
                      claudeMenuOpen(current.snapshot) || claudeEffortSlider(current.snapshot) != nil else { return }
                claudeKey(53, app: captured.app)
                usleep(80_000)
            }
        }
        defer { dismiss() }
        let combinedEffort = kind == "reasoning" && [picker.0.title, picker.0.description].contains(where: { $0.hasPrefix("Model: ") })
        if combinedEffort {
            // Desktop's documented shortcut opens the nested effort menu directly.
            claudeKey(14, app: captured.app, flags: [.maskCommand, .maskShift])
        } else { try pressAccessibilityControl(picker.0.element) }
        if request.operation == "fast" {
            guard let toggle = waitUntil(timeout: 1.8, operation: { () -> ElementInfo? in
                let rows = captureClaudeSnapshot(captured.window).elements.filter {
                    !$0.hidden && $0.enabled && ["AXMenuItem", "AXCheckBox"].contains($0.role)
                        && claudeNormalized($0.title.isEmpty ? $0.description : $0.title) == "enable fast mode"
                }
                return rows.count == 1 ? rows[0] : nil
            }), let original = captured.state.fast else { throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE") }
            _ = try verifyClaude(captured, target: request.target)
            try pressAccessibilityControl(toggle.element)
            guard let result = waitUntil(timeout: 2, operation: { () -> ProviderState? in
                guard let current = try? verifyClaude(captured, target: request.target),
                      current.composer.value == captured.composer.value,
                      current.state.model == captured.state.model,
                      current.state.fast == !original else { return nil }
                return current.state
            }) else { throw ControlError.failed("Fast change unverified", "UNCHANGED") }
            dismiss()
            return result
        }
        if kind == "reasoning" && !combinedEffort, let slider = waitUntil(timeout: 1.8, operation: {
            claudeEffortSlider(captureClaudeSnapshot(captured.window))
        }) {
            guard let range = claudeSliderRange(slider.element) else { throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE") }
            if request.operation == "reasoning-options" {
                let selected = (attribute(slider.element, kAXValueAttribute as CFString) as? NSNumber)?.intValue
                guard let options = claudeEffortOptions(range: range, selected: selected, currentLabel: picker.1)
                else { throw ControlError.failed("Effort choices changed", "UNAVAILABLE") }
                dismiss()
                let after = try verifyClaude(captured, target: request.target)
                guard after.composer.value == captured.composer.value else { throw ControlError.failed("Draft changed", "DRAFT_PRESENT") }
                var state = after.state
                state.options = options
                return state
            }
            guard let value = request.value, value.hasPrefix("slider:"),
                  let desired = Int(value.dropFirst(7)), range.contains(desired)
            else { throw ControlError.failed("Option unavailable", "UNAVAILABLE") }
            for _ in 0...range.count {
                let current = try verifyClaude(captured, target: request.target)
                guard current.composer.value == captured.composer.value,
                      let currentSlider = claudeEffortSlider(current.snapshot),
                      claudeSliderRange(currentSlider.element) == range,
                      let number = attribute(currentSlider.element, kAXValueAttribute as CFString) as? NSNumber
                else { throw ControlError.failed("Effort control changed", "TARGET_MISMATCH") }
                if number.intValue == desired {
                    let label = stringAttribute(currentSlider.element, "AXValueDescription" as CFString)
                    guard !label.isEmpty, current.state.effort == label else { throw ControlError.failed("Selection unverified", "UNCHANGED") }
                    dismiss()
                    return try verifyClaude(captured, target: request.target).state
                }
                let action = number.intValue < desired ? kAXIncrementAction : kAXDecrementAction
                guard AXUIElementPerformAction(currentSlider.element, action as CFString) == .success else {
                    throw ControlError.failed("Effort action unavailable", "UNAVAILABLE")
                }
                let expected = number.intValue + (number.intValue < desired ? 1 : -1)
                guard waitUntil(timeout: 1, operation: { () -> Bool? in
                    guard let fresh = claudeEffortSlider(captureClaudeSnapshot(captured.window)),
                          (attribute(fresh.element, kAXValueAttribute as CFString) as? NSNumber)?.intValue == expected
                    else { return nil }
                    return true
                }) != nil else { throw ControlError.failed("Effort unchanged", "UNCHANGED") }
            }
            throw ControlError.failed("Selection unverified", "UNCHANGED")
        }
        guard let choices = waitUntil(timeout: 1.8, operation: {
            let choices = claudeMenuOptions(captureClaudeSnapshot(captured.window), kind: kind).filter {
                // In the combined picker Ultracode is an independent checkbox,
                // not a sixth effort level. Preserve it when selecting a level.
                !(combinedEffort && $0.1 == "Ultracode")
            }
            return choices.isEmpty ? nil : choices
        }) else { throw ControlError.failed("Menu unavailable", "UNAVAILABLE") }
        let labels = choices.map { $0.1 }
        guard Set(labels).count == labels.count else { throw ControlError.failed("Ambiguous menu", "TARGET_MISMATCH") }
        // Dismiss only a menu opened by this operation, in the captured process.
        if request.operation.hasSuffix("-options") {
            dismiss()
            usleep(100_000)
            let after = try verifyClaude(captured, target: request.target)
            guard after.composer.value == captured.composer.value else { throw ControlError.failed("Draft changed", "DRAFT_PRESENT") }
            var state = after.state
            state.options = labels.map { ProviderChoice(value: $0, label: $0) }
            return state
        }
        let value: String
        if request.operation == "permission-cycle" {
            guard let next = claudeNextPermission(current: picker.1, offered: labels) else { throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE") }
            value = next
        } else if request.operation == "plan" {
            if ["Plan", "Plan mode"].contains(picker.1) {
                guard let restored = claudePlanExitMode(previous: request.value, offered: labels, defaultMode: claudeDefaultPermission(choices))
                else { throw ControlError.failed("No non-Plan mode available", "UNAVAILABLE") }
                value = restored
            } else {
                guard let plan = labels.first(where: { ["Plan", "Plan mode"].contains($0) }) else { dismiss(); throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE") }
                value = plan
            }
        } else {
            guard let requested = request.value, labels.contains(requested) else { dismiss(); throw ControlError.failed("Option unavailable", "UNAVAILABLE") }
            value = requested
        }
        do {
            _ = try verifyClaude(captured, target: request.target)
            guard let item = choices.first(where: { $0.1 == value }) else { throw ControlError.failed("Option unavailable", "UNAVAILABLE") }
            try pressAccessibilityControl(item.0.element)
            var confirmedBypass = false
            var confirmedModelSwitch = false
            guard let result = waitUntil(timeout: value == "Bypass permissions" || kind == "model" ? 4 : 2, operation: { () -> ProviderState? in
                if value == "Bypass permissions", !confirmedBypass {
                    confirmedBypass = (try? confirmClaudeBypassIfPresent(captured, target: request.target)) == true
                }
                if kind == "model", !confirmedModelSwitch {
                    confirmedModelSwitch = (try? confirmClaudeModelSwitchIfPresent(captured, target: request.target, desired: value)) == true
                }
                guard let current = try? verifyClaude(captured, target: request.target, afterConfirmation: confirmedBypass || confirmedModelSwitch),
                      current.composer.value == captured.composer.value,
                      (kind != "reasoning" || current.state.ultracode == captured.state.ultracode),
                      claudePicker(current.snapshot, kind: kind)?.1 == value else { return nil }
                return current.state
            }) else { throw ControlError.failed("Selection unverified", "UNCHANGED") }
            return result
        } catch { dismiss(); throw error }
    }
    if request.operation == "send" || request.operation == "stop" {
        let current = try verifyClaude(captured, target: request.target)
        let labels: Set<String> = request.operation == "send" ? ["send", "send message"] : ["stop", "stop response"]
        guard let button = claudeButton(current.snapshot, labels: labels) else { throw ControlError.failed("UNAVAILABLE", "UNAVAILABLE") }
        if request.operation == "send" && current.state.draftEmpty != false { throw ControlError.failed("Empty composer", "DRAFT_PRESENT") }
        // Freeze draft identity before Send changes the AXWebArea URL. Re-reading
        // that live AX attribute from a captured snapshot would lose its source.
        let sourceDraft = claudeDraftMetadata(current.snapshot)
        try pressAccessibilityControl(button.element)
        guard let result = waitUntil(timeout: request.operation == "send" && request.target.environment == "cloud" && request.target.sessionId.hasPrefix("draft:") ? 25 : request.operation == "send" ? 6 : 2, operation: { () -> ProviderState? in
            guard let after = try? captureClaude(), sameElement(after.window, captured.window) else { return nil }
            let sameSession = after.state.target == request.target
            let startedDraft = request.target.sessionId.hasPrefix("draft:") && after.state.target?.sessionId.hasPrefix("local_") == true && claudeMetadata().first(where: { $0.id == after.state.target?.sessionId && $0.environment == request.target.environment })?.cwd.map { claudeCanonicalFolder($0, environment: request.target.environment) } == sourceDraft?.cwd
            let sourceCloud = sourceDraft?.cloudWorkspace
            let startedCloud = request.target.sessionId.hasPrefix("draft:") && request.target.environment == "cloud" && after.state.target?.sessionId.hasPrefix("session_") == true && sourceCloud != nil && claudeCloudWorkspace(after.snapshot) == sourceCloud
            guard sameSession || startedDraft || startedCloud else { return nil }
            if request.operation == "send" {
                let text = captured.composer.value.trimmingCharacters(in: .whitespacesAndNewlines)
                let sent = after.snapshot.elements.contains { !$0.hidden && $0.role == "AXStaticText" && ($0.value == text || $0.title == text) }
                return after.state.draftEmpty == true && sent ? after.state : nil
            }
            return claudeButton(after.snapshot, labels: labels) == nil ? after.state : nil
        }) else { throw ControlError.failed("Action unverified", "UNCHANGED") }
        return result
    }
    throw ControlError.failed("UNSUPPORTED", "UNAVAILABLE")
}

func runProviderAction(_ action: String, requested: String?) {
    if action == "fixture-claude-policy", let requested,
       let data = Data(base64Encoded: requested),
       let fixture = (try? JSONSerialization.jsonObject(with: data)) as? [String: String] {
        if fixture["kind"] == "local-context", let path = fixture["home"], let session = fixture["session"] {
            let home = URL(fileURLWithPath: path)
            let matches = claudeMetadata(home: home).filter { $0.aliases.contains(session) }
            var state = ProviderState()
            if matches.count == 1 { state.contextUsedTokens = claudeLocalContext(matches[0], home: home) }
            emit(ControlResult(providerState: state, ok: true, action: action, requested: nil, model: nil, effort: claudeLocalContextLastSource, message: "Local context fixture"), exitCode: 0)
        }
        if fixture["kind"] == "toolbar" {
            func node(_ role: String, _ label: String, _ parent: Int?, hidden: Bool = false) -> ElementInfo {
                ElementInfo(element: AXUIElementCreateSystemWide(), role: role, title: label, description: label, value: label, help: "", elementFrame: nil, enabled: true, hidden: hidden, selected: false, parentIndex: parent, depth: 1)
            }
            let bar = fixture["outside"] == "true" ? 0 : 1
            let hidden = fixture["hidden"] == "true"
            var elements = [node("AXWindow", "", nil), node("AXGroup", "", 0), node("AXPopUpButton", "Model: Opus 5 High", 1), node("AXGroup", "", bar), node("AXStaticText", "Permission mode: " + (fixture["current"] ?? "Bypass permissions"), 3), node("AXPopUpButton", fixture["environment"] ?? "Environment: Remote Control", bar, hidden: hidden), node(fixture["role"] ?? "AXPopUpButton", fixture["text"] ?? "Context 125.0K / 500K (25%)", bar, hidden: hidden)]
            if fixture["duplicate"] == "true" { elements += Array(elements.suffix(2)) }
            let toolbar = claudeToolbar(AXSnapshot(elements: elements, query: NeutralAXQuery(nodes: neutralNodes(from: elements))))
            var state = ProviderState()
            state.permission = toolbar.permission
            state.contextUsedPercent = toolbar.context
            if toolbar.remote { state.capabilities.append("permission-cycle") }
            emit(ControlResult(providerState: state, ok: true, action: action, requested: nil, model: nil, effort: nil, message: "Claude toolbar fixture"), exitCode: 0)
        }
        if fixture["kind"] == "context-card" {
            func node(_ role: String, _ title: String, _ parent: Int?, hidden: Bool = false) -> ElementInfo {
                ElementInfo(element: AXUIElementCreateSystemWide(), role: role, title: title, description: "", value: "", help: "", elementFrame: nil, enabled: true, hidden: hidden, selected: false, parentIndex: parent, depth: parent == nil ? 0 : 1)
            }
            var elements = [node("AXWindow", "", nil), node("AXGroup", fixture["title"] ?? "Context", 0), node("AXButton", fixture["control"] ?? "Reorder Context", 1), node("AXStaticText", fixture["text"] ?? "18% used", fixture["outside"] == "true" ? 0 : 1, hidden: fixture["hidden"] == "true"), node("AXStaticText", "78.5%", 1)]
            if fixture["duplicate"] == "true" { elements.append(node("AXStaticText", "20% used", 1)) }
            let snapshot = AXSnapshot(elements: elements, query: NeutralAXQuery(nodes: neutralNodes(from: elements)))
            let context = claudeContextCard(snapshot)
            var result = ControlResult(ok: true, action: action, requested: nil, model: nil, effort: nil, message: "Context card fixture")
            var state = ProviderState()
            state.contextUsedPercent = context.used
            state.contextAvailability = context.used != nil ? "ready" : context.empty ? "empty" : "unavailable"
            result.providerState = state
            emit(result, exitCode: 0)
        }
        if fixture["kind"] == "fast-label" {
            emit(ControlResult(ok: true, action: action, requested: nil, model: claudeFastLabel(fixture["text"] ?? "") ? "ON" : "OFF", effort: nil, message: "Fast label fixture"), exitCode: 0)
        }
        if fixture["kind"] == "composer-continuity" {
            let matched = claudeComposerContinuity(sameComposer: fixture["sameComposer"] == "true", confirmedDialog: fixture["confirmed"] == "true", sameSession: fixture["sameSession"] == "true", sameDraft: fixture["sameDraft"] == "true")
            emit(ControlResult(ok: true, action: action, requested: nil, model: matched ? "MATCHED" : "REJECTED", effort: nil, message: "Composer remount fixture"), exitCode: 0)
        }
        if fixture["kind"] == "confirmation-session" {
            let matched = claudeConfirmationSessionMatches(expected: fixture["expected"] ?? "", current: Set((fixture["current"] ?? "").components(separatedBy: "|")))
            emit(ControlResult(ok: true, action: action, requested: nil, model: matched ? "MATCHED" : "REJECTED", effort: nil, message: "Captured confirmation session fixture"), exitCode: 0)
        }
        if fixture["kind"] == "model-dialog" {
            func node(_ role: String, _ title: String, _ parent: Int?, hidden: Bool = false) -> ElementInfo {
                ElementInfo(element: AXUIElementCreateSystemWide(), role: role, title: title, description: "", value: "", help: "", elementFrame: nil, enabled: true, hidden: hidden, selected: false, parentIndex: parent, depth: parent == nil ? 0 : 1)
            }
            var elements = [node("AXWindow", "", nil), node("AXGroup", fixture["title"] ?? "Switch model?", 0, hidden: fixture["hidden"] == "true"), node("AXButton", "Switch model", fixture["outside"] == "true" ? 0 : 1), node("AXButton", fixture["cancel"] ?? "Cancel", 1), node("AXStaticText", "This session is cached for Opus 5.5. Switching to Fable 5.2 means Claude re-reads the session.", 1)]
            if fixture["duplicate"] == "true" { elements.append(node("AXButton", "Switch model", 1)) }
            let snapshot = AXSnapshot(elements: elements, query: NeutralAXQuery(nodes: neutralNodes(from: elements)))
            let matched = claudeModelSwitchConfirmation(snapshot, from: fixture["from"] ?? "Opus 5.5", to: fixture["to"] ?? "Fable 5.2") != nil
            emit(ControlResult(ok: true, action: action, requested: nil, model: matched ? "MATCHED" : "REJECTED", effort: nil, message: "Model confirmation fixture"), exitCode: 0)
        }
        if fixture["kind"] == "bypass-dialog" {
            func node(_ role: String, _ title: String, _ parent: Int?, hidden: Bool = false) -> ElementInfo {
                ElementInfo(element: AXUIElementCreateSystemWide(), role: role, title: title, description: "", value: "", help: "", elementFrame: nil, enabled: true, hidden: hidden, selected: false, parentIndex: parent, depth: parent == nil ? 0 : 1)
            }
            var elements = [node("AXWindow", "", nil), node("AXGroup", fixture["title"] ?? "Bypass all permissions?", 0, hidden: fixture["hidden"] == "true"), node("AXButton", fixture["button"] ?? "Bypass permissions", fixture["outside"] == "true" ? 0 : 1), node("AXButton", "Cancel", 1)]
            if fixture["duplicate"] == "true" { elements.append(node("AXButton", "Bypass permissions", 1)) }
            let snapshot = AXSnapshot(elements: elements, query: NeutralAXQuery(nodes: neutralNodes(from: elements)))
            let matched = claudeBypassConfirmation(snapshot) != nil
            emit(ControlResult(ok: true, action: action, requested: nil, model: matched ? "MATCHED" : "REJECTED", effort: nil, message: "Bypass modal selector fixture"), exitCode: 0)
        }
        if fixture["kind"] == "effort-options" {
            let low = Int(fixture["low"] ?? "0") ?? -1
            let high = Int(fixture["high"] ?? "5") ?? -1
            let selected = Int(fixture["selected"] ?? "")
            var state = ProviderState()
            if low <= high { state.options = claudeEffortOptions(range: low...high, selected: selected, currentLabel: fixture["text"] ?? "") }
            var result = ControlResult(ok: true, action: action, requested: nil, model: nil, effort: nil, message: "Effort names fixture")
            result.providerState = state
            emit(result, exitCode: 0)
        }
        if fixture["kind"] == "plan-exit" {
            let mode = claudePlanExitMode(previous: fixture["previous"], offered: (fixture["choices"] ?? "").components(separatedBy: "|"), defaultMode: fixture["default"])
            emit(ControlResult(ok: true, action: action, requested: nil, model: mode, effort: nil, message: "Plan restoration fixture"), exitCode: 0)
        }
        if fixture["kind"] == "metadata-size", let requestedSize = Int(fixture["text"] ?? ""), requestedSize >= 0, requestedSize <= claudeMetadataByteLimit + 1 {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            do {
                try Data(repeating: 32, count: requestedSize).write(to: file)
                let accepted = claudeMetadataData(file) != nil
                try? FileManager.default.removeItem(at: file)
                emit(ControlResult(ok: true, action: action, requested: nil, model: accepted ? "ACCEPTED" : "REJECTED", effort: nil, message: "Bounded metadata read fixture"), exitCode: 0)
            } catch {
                emit(ControlResult(ok: false, action: action, requested: nil, model: nil, effort: nil, message: "Metadata fixture failed"), exitCode: 1)
            }
        }
        if fixture["kind"] == "desktop" {
            let session: [String: Any]? = fixture["missing"] == "true" ? nil : [
                kCGSessionOnConsoleKey as String: fixture["console"] == "true",
                "CGSSessionScreenIsLocked": fixture["locked"] == "true"
            ]
            emit(ControlResult(ok: true, action: action, requested: nil, model: providerDesktopUnavailableReason(session) ?? "READY", effort: nil, message: "Desktop availability fixture"), exitCode: 0)
        }
        if fixture["kind"] == "accessibility-generation" {
            let pid = pid_t(Int32(fixture["pid"] ?? "") ?? 0)
            let launchMilliseconds = Double(fixture["launchMilliseconds"] ?? "") ?? 0
            let current = claudeAccessibilityGeneration(pid: pid, launchDate: Date(timeIntervalSince1970: launchMilliseconds / 1_000))
            let status = claudeAccessibilityNeedsInitialization(cachedGeneration: fixture["cached"], currentGeneration: current) ? "INITIALIZE" : "CACHED"
            emit(ControlResult(ok: true, action: action, requested: nil, model: "\(current)|\(status)", effort: nil, message: "Claude accessibility generation fixture"), exitCode: 0)
        }
        if fixture["kind"] == "resets" {
            let frame = CGRect(x: 0, y: 0, width: 800, height: 600)
            func node(_ id: String, _ parent: String?, _ role: String, _ text: String, _ depth: Int) -> NeutralAXNode {
                selectorFixtureNode(id, parentId: parent, role: role, text: text, frame: frame, hidden: id == "settings" && fixture["hidden"] == "true", depth: depth)
            }
            var nodes = [node("root", nil, "AXWindow", "", 0), node("settings", "root", "AXGroup", fixture["owner"] ?? "Settings", 1), node("usage", "settings", "AXHeading", "Your usage", 2), node("limit", "settings", "AXHeading", "Limit resets", 2), node("total", "settings", "AXStaticText", (fixture["total"] ?? "3") + " available", 2)]
            if let empty = fixture["empty"] {
                nodes.removeLast(2)
                nodes += [node("section","settings","AXGroup","",2), node("limit","section","AXHeading","Limit resets",3),
                          node("body","section","AXGroup","",3), node("empty",fixture["outside"] == "true" ? "settings" : "body","AXStaticText",empty,4)]
            }
            for type in ["Weekly", "Fable"] {
                let label = fixture[type] ?? (type == "Weekly" ? "Weekly reset · 2" : "Fable reset")
                if label.isEmpty { continue }
                nodes.append(node(type, "settings", "AXGroup", label, 2))
                if fixture["button"] != "missing" { nodes.append(node(type + "button", type, "AXButton", "Reset for free " + label, 3)) }
            }
            if fixture["duplicate"] == "true" { nodes.append(node("duplicate", "settings", "AXStaticText", "3 available", 2)) }
            let balances = claudeResetBalances(NeutralAXQuery(nodes: nodes))
            var state = ProviderState()
            state.weeklyResetsAvailable = balances?.weekly; state.fableResetsAvailable = balances?.fable
            emit(ControlResult(providerState: state, ok: true, action: action, requested: nil, model: nil, effort: nil, message: "Scoped reset balances fixture"), exitCode: 0)
        }
        if fixture["kind"] == "project-usage" {
            let id = claudeProjectId(fixture["url"] ?? "")
            var result = ControlResult(ok: true, action: action, requested: nil, model: nil, effort: nil, message: "Read-only project telemetry fixture")
            if let id { result.providerState = claudeProjectUsage(fixture["text"] ?? "", scope: id) }
            emit(result, exitCode: 0)
        }
        if fixture["kind"] == "usage" {
            let usage = claudeUsageLabel(fixture["text"] ?? "")
            var result = ControlResult(ok: true, action: action, requested: nil, model: nil, effort: nil, message: "Claude usage label fixture")
            var state = ProviderState()
            state.weeklyUsedPercent = usage.weekly; state.weeklyBucket = usage.bucket; state.contextUsedPercent = usage.context
            state.usageUsedPercent = usage.used; state.usageResetLabel = usage.reset
            state.usagePeriod = usage.period; state.usageBucket = usage.bucket
            state.usageAvailability = usage.used == nil ? "unavailable" : "ready"
            result.providerState = state
            emit(result, exitCode: 0)
        }
        if fixture["kind"] == "cloud-workspace" {
            emit(ControlResult(ok: true, action: action, requested: nil, model: claudeCloudWorkspaceKey(environment: fixture["environment"] ?? "", repository: fixture["repository"] ?? ""), effort: nil, message: "Cloud workspace key"), exitCode: 0)
        }
        let session = claudeCodeSessionId(fixture["url"] ?? "")
        let label = fixture["kind"] == "permission-next"
            ? claudeNextPermission(current: fixture["text"] ?? "", offered: (fixture["choices"] ?? "").components(separatedBy: "|"))
            : fixture["kind"] == "permission-parent" ? claudePermissionParent(fixture["text"] ?? "")
            : fixture["kind"] == "control-label" ? claudeNormalized(fixture["text"] ?? "") : fixture["kind"] == "permission-row"
            ? claudePermissionMenuLabel(fixture["text"] ?? "")
            : claudePickLabel(fixture["text"] ?? "", kind: fixture["kind"] ?? "")
        emit(ControlResult(ok: true, action: action, requested: nil, model: label, effort: nil, conversationId: session, message: "Claude selector policy fixture"), exitCode: 0)
    }
    guard ["provider-read", "claude"].contains(action) else { return }
    do {
        let state: ProviderState
        if action == "provider-read" { state = observeProviderState() }
        else {
            guard let requested, let request = decodeNativePayload(requested, as: ClaudeRequest.self) else {
                throw ControlError.failed("Malformed Claude request", "UNAVAILABLE")
            }
            state = try executeClaude(request)
        }
        var result = ControlResult(ok: true, action: action, requested: nil, model: state.model, effort: state.effort, message: "Observed desktop provider")
        result.providerState = state
        emit(result, exitCode: 0)
    } catch {
        emit(ControlResult(ok: false, action: action, requested: nil, model: nil, effort: nil, reasonCode: (error as? ControlError)?.reasonCode ?? "UNKNOWN", message: error.localizedDescription), exitCode: 1)
    }
}
