import AppKit
import ApplicationServices
import Foundation

// Newer desktops retain multiple active streams. Prefer renderer-owned route
// synchronization with complete process history and one supported foreground
// window. The older host-activity fallback requires exactly one retained view.
// Never take the last active=true line as a focused-chat witness.
struct DesktopViewEvent {
    let threadId: String
    let active: Bool
    let cursor: UInt64
}
func desktopActivityDiagnostic(_ message: String) {
    guard ProcessInfo.processInfo.environment["STREAMDECK_ACTIVITY_DIAGNOSTICS"] == "1" else { return }
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

func desktopViewEvents(_ text: String) -> [DesktopViewEvent]? {
    var events: [DesktopViewEvent] = []
    var cursor: UInt64 = 0
    for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
        cursor += UInt64(line.utf8.count + 1)
        guard line.contains("[host-app-server-manager] thread_stream_view_activity_changed ") else { continue }
        // Do not reinterpret the older renderer-specific format.
        if line.contains("rendererWindow") { continue }
        var fields: [String: String] = [:]
        for field in line.split(separator: " ") {
            let pair = field.split(separator: "=", maxSplits: 1).map(String.init)
            guard pair.count == 2 else { continue }
            guard fields[pair[0]] == nil else { return nil }
            fields[pair[0]] = pair[1]
        }
        guard let id = fields["conversationId"], UUID(uuidString: id) != nil,
              let active = fields["active"], ["true", "false"].contains(active) else { return nil }
        events.append(DesktopViewEvent(threadId: id.lowercased(), active: active == "true", cursor: cursor))
    }
    return events
}

func uniqueDesktopView(_ events: [DesktopViewEvent]) -> DesktopViewEvent? {
    var views: [String: DesktopViewEvent] = [:]
    for event in events {
        if event.active { views[event.threadId] = event }
        else { views.removeValue(forKey: event.threadId) }
    }
    return views.count == 1 ? views.values.first : nil
}

// Sidebar owner synchronization describes the renderer route, unlike retained
// stream activity. Require one renderer/window pair over the complete process
// history. Unknown routes invalidate the selection, including new-chat drafts.
struct DesktopRouteState {
    let observed: Bool
    let threadId: String?
    let cursor: UInt64
}
let desktopOwnerSync = "[electron-message-handler] IAB_LIFECYCLE received browser sidebar owner sync "

func desktopRouteState(_ text: String) -> DesktopRouteState {
    var owners = Set<String>(); var selected: String?; var cursor: UInt64 = 0
    var latest: UInt64 = 0; var observed = false; var malformed = false
    for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
        cursor += UInt64(line.utf8.count + 1)
        guard line.contains(desktopOwnerSync) else { continue }
        observed = true; latest = cursor; selected = nil
        var fields: [String: String] = [:]
        for field in line.split(separator: " ") {
            let pair = field.split(separator: "=", maxSplits: 1).map(String.init)
            guard pair.count == 2 else { continue }
            if fields[pair[0]] != nil { malformed = true }
            fields[pair[0]] = pair[1]
        }
        guard let window = fields["windowId"], Int(window).map({ $0 > 0 }) == true,
              let renderer = fields["originWebContentsId"], Int(renderer).map({ $0 > 0 }) == true else { malformed = true; continue }
        owners.insert(window + ":" + renderer)
        guard let route = fields["ownerRoutePath"]?.lowercased(),
              let prefix = ["/local/", "/c/local-chatgpt%3a", "/c/"].first(where: { route.hasPrefix($0) }),
              let conversation = fields["conversationId"] else { continue }
        let id = String(route.dropFirst(prefix.count))
        guard UUID(uuidString: id) != nil else { continue }
        let alias = conversation.hasPrefix("client-new-thread:") && UUID(uuidString: String(conversation.dropFirst(18))) != nil
        guard conversation.lowercased() == id || alias else { continue }
        selected = id
    }
    return DesktopRouteState(observed: observed, threadId: !malformed && owners.count == 1 ? selected : nil, cursor: latest)
}

// The companion overlay has an image and structural nodes only. Never
// ignore a second document, editable window or ambiguous empty tree.
func imageOnlyCompanion(_ roles: [String]) -> Bool {
    let allowed: Set<String> = ["AXWindow","AXGroup","AXScrollArea","AXWebArea","AXImage"]
    return roles.first == "AXWindow" && roles.filter { $0 == "AXImage" }.count == 1
        && roles.filter { $0 == "AXWebArea" }.count == 1 && roles.allSatisfy(allowed.contains)
}

func singleComposerWindowIdentity(_ app: NSRunningApplication) -> String? {
    guard isCodexFrontmost(app) else { return nil }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    guard let focused = try? uniqueFocusedCodexWindow(root) else { return nil }
    let windows = attribute(root, kAXWindowsAttribute as CFString) as? [AXUIElement] ?? []
    let contentWindows = windows.filter {
        guard let frame = captureAXSnapshot($0, maximumDepth: 0).elements.first?.elementFrame else { return false }
        guard frame.width >= 320 && frame.height >= 200 else { return false }
        if sameElement($0, focused) { return true }
        let roles = captureAXSnapshot($0, maximumDepth: maximumCodexWindowTraversalDepth).elements.map { $0.role }
        return !imageOnlyCompanion(roles)
    }
    desktopActivityDiagnostic("content windows=\(contentWindows.count)")
    guard contentWindows.count == 1, sameElement(contentWindows[0], focused) else { return nil }
    let composerWindows = windows.filter {
        let snapshot = captureAXSnapshot($0, maximumDepth: maximumCodexWindowTraversalDepth)
        return (composerCandidates(in: snapshot).count == 1 || codexApprovalCard(in: snapshot.query) != nil) && codexNewDraftComposer(in: snapshot) == nil
    }
    desktopActivityDiagnostic("composer windows=\(composerWindows.count)")
    guard composerWindows.count == 1, sameElement(composerWindows[0], focused),
          let frame = captureAXSnapshot(focused, maximumDepth: 0).elements.first?.elementFrame else { return nil }
    let matches = (CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []).filter {
        guard ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == app.processIdentifier,
              let bounds = $0[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { return false }
        return abs(rect.minX - frame.minX) < 2 && abs(rect.minY - frame.minY) < 2 && abs(rect.width - frame.width) < 2 && abs(rect.height - frame.height) < 2
    }
    guard matches.count == 1, let number = matches[0][kCGWindowNumber as String] as? NSNumber else { return nil }
    return "activity:\(app.processIdentifier):\(number.stringValue)"
}

// The owner route is a complete selection, even when startup aged out of
// the two UTC days we retain. Never infer a unique retained stream that way.
func desktopViewSelection(_ text: String, launchedAt: TimeInterval?) -> (id: String?, cursor: UInt64)? {
    let route = desktopRouteState(text)
    if let launchedAt {
        let lines = text.split(separator: "\n")
        if let startup = lines.prefix(40).first(where: { $0.contains(" info Launching app ") }) {
            let delta = witnessTimestamp(String(startup), fallback: 0) - launchedAt
            // Cold Electron launches can log startup well after the process
            // was created. Only an explicit, later owner sync proves the route.
            if abs(delta) >= 10 {
                guard delta >= 10, delta < 60, route.threadId != nil,
                      let sync = lines.last(where: { $0.contains(desktopOwnerSync) }),
                      witnessTimestamp(String(sync), fallback: 0) >= launchedAt + delta else { return nil }
            }
        } else {
            guard let sync = lines.first(where: { $0.contains(desktopOwnerSync) }),
                  witnessTimestamp(String(sync), fallback: 0) >= launchedAt else { return nil }
        }
    }
    let events: [DesktopViewEvent]
    if text.contains("thread_stream_view_activity_changed") {
        guard let parsed = desktopViewEvents(text) else { return nil }
        events = parsed
    } else {
        events = []
    }
    let id = route.observed ? route.threadId : uniqueDesktopView(events)?.threadId
    return (id, max(route.cursor, events.last?.cursor ?? 0))
}

func currentSingleViewWitness() -> DesktopWitness? {
    guard let app = try? runningCodex(), let launchDate = app.launchDate,
          let windowIdentity = singleComposerWindowIdentity(app) else { return nil }
    // Read complete daily fragments for this process in chronological order.
    // Require one process session across the retained daily fragments.
    let paths = desktopLogFiles().filter {
        URL(fileURLWithPath: $0).lastPathComponent.contains("-\(app.processIdentifier)-t0-i1-")
    }.sorted()
    let sessions = Set(paths.map { URL(fileURLWithPath: $0).lastPathComponent.dropLast("000000-0.log".count) })
    guard let path = paths.first, sessions.count == 1,
          paths.allSatisfy({ $0.range(of: #"-t0-i1-[0-9]{6}-0\.log$"#, options: .regularExpression) != nil }) else { return nil }
    var baselines: [String: DesktopLogSnapshot] = [:]; var text = ""
    for fragment in paths {
        guard let snapshot = logSnapshot(fragment), snapshot.size <= maximumWitnessReadBytes else { return nil }
        baselines[fragment] = snapshot
        if snapshot.size == 0 { continue }
        guard let handle = FileHandle(forReadingAtPath: fragment) else { return nil }
        let data = try? handle.read(upToCount: Int(snapshot.size)); try? handle.close()
        guard let data, data.count == Int(snapshot.size),
              let chunk = String(data: data, encoding: .utf8), chunk.hasSuffix("\n"),
              text.utf8.count + data.count <= maximumWitnessReadBytes else { return nil }
        text += chunk
    }
    guard let snapshot = baselines[path] else { return nil }
    guard
          let selection = desktopViewSelection(text, launchedAt: launchDate.timeIntervalSince1970),
          let selected = selection.id,
          baselines.allSatisfy({ path, before in
              guard let after = logSnapshot(path) else { return false }; return after.identity == before.identity && after.size >= before.size
          }),
          singleComposerWindowIdentity(app) == windowIdentity else { return nil }
    return DesktopWitness(conversationId: selected, rendererWindowId: windowIdentity, path: path,
                          cursor: selection.cursor, fileIdentity: snapshot.identity,
                          observedAt: snapshot.modifiedAt, fileModifiedAt: snapshot.modifiedAt,
                          baselines: baselines)
}

func singleViewWitnessStillCurrent(_ expected: DesktopWitness) -> Bool {
    guard let current = currentSingleViewWitness(), current.conversationId == expected.conversationId,
          current.rendererWindowId == expected.rendererWindowId,
          current.path == expected.path, current.fileIdentity == expected.fileIdentity,
          current.cursor == expected.cursor,
          expected.baselines.allSatisfy({ path, before in
              guard let now = current.baselines[path] else { return false }; return now.identity == before.identity && now.size >= before.size
          }) else { return false }
    // The combined route/activity cursor rules out A → B → A, including cached tokens.
    return true
}

func freshSingleViewWitness(after cursor: DesktopLogCursor) -> DesktopWitness? {
    guard let current = currentSingleViewWitness(),
          cursor.snapshots[current.path]?.identity == current.fileIdentity,
          current.baselines.allSatisfy({ path, now in
              guard let before = cursor.snapshots[path] else { return true }; return now.identity == before.identity && now.size >= before.size
          }),
          current.cursor > current.baselines.keys.reduce(UInt64(0), { $0 + (cursor.snapshots[$1]?.size ?? 0) }) else { return nil }
    return current
}
