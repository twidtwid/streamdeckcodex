import AppKit
import ApplicationServices
import Foundation

func claudeMainComposer(_ snapshot: AXSnapshot, index: Int) -> Bool {
    let node = snapshot.elements[index]
    guard !node.hidden, node.enabled, node.role == "AXTextArea", claudeNormalized(node.description) == "prompt" else { return false }
    var parent = node.parentIndex
    while let i = parent {
        let owner = snapshot.elements[i]
        if owner.role == "AXGroup", [owner.title, owner.description].contains("Side chat") { return false }
        parent = owner.parentIndex
    }
    return true
}
func claudeRecordingControl(_ snapshot: AXSnapshot) -> ElementInfo? {
    let matches = snapshot.elements.filter { !$0.hidden && $0.enabled && $0.role == "AXCheckBox" && ["Press and hold to record", "Stop dictation"].contains($0.description) }
    return matches.count == 1 ? matches[0] : nil
}
func claudeSettingsVisible(_ snapshot: AXSnapshot) -> Bool {
    snapshot.elements.contains { !$0.hidden && $0.role == "AXGroup" && $0.title == "Settings" }
        && claudeButton(snapshot, labels: ["close"]) != nil
}
func executeClaudeExtra(_ request: ClaudeRequest, captured: ClaudeCapture) throws -> ProviderState? {
    if ["dictate", "dictation-stop"].contains(request.operation) {
        let stopping = request.operation == "dictation-stop"
        if stopping, let control = claudeRecordingControl(captured.snapshot), claudeToggleValue(control.element) == false { return captured.state }
        guard let control = claudeRecordingControl(captured.snapshot),
              claudeToggleValue(control.element) == stopping else {
            throw ControlError.failed(stopping ? "Not recording" : "Already recording", "UNAVAILABLE")
        }
        try pressAccessibilityControl(control.element)
        guard let after = waitUntil(timeout: 3, operation: { () -> ClaudeCapture? in
            guard let current = try? captureClaude(requireForeground: !stopping),
                  current.state.target == request.target, sameElement(current.window, captured.window),
                  let next = claudeRecordingControl(current.snapshot), claudeToggleValue(next.element) == !stopping else { return nil }
            return current
        }) else { throw ControlError.failed("Recording unverified", "UNCHANGED") }
        return after.state
    }
    if request.operation == "side-chat" {
        let hasSide = { (snapshot: AXSnapshot) in snapshot.elements.contains { !$0.hidden && $0.role == "AXGroup" && [$0.title, $0.description].contains("Side chat") } }
        if hasSide(captured.snapshot) { return captured.state }
        _ = try verifyClaude(captured, target: request.target)
        claudeKey(41, app: captured.app, flags: .maskCommand)
        guard let after = waitUntil(timeout: 3, operation: { () -> ClaudeCapture? in
            guard let current = try? verifyClaude(captured, target: request.target), current.composer.value == captured.composer.value,
                  hasSide(current.snapshot), current.snapshot.elements.filter({ !$0.hidden && $0.role == "AXTextArea" }).count == 2 else { return nil }; return current
        }) else { throw ControlError.failed("Side chat unverified", "UNCHANGED") }
        return after.state
    }
    if request.operation == "settings" {
        guard let button = claudeButton(captured.snapshot, labels: ["code settings"]), !claudeMenuOpen(captured.snapshot) else { throw ControlError.failed("Settings unavailable", "UNAVAILABLE") }
        _ = try verifyClaude(captured, target: request.target)
        try pressAccessibilityControl(button.element)
        guard waitUntil(timeout: 3, operation: { claudeSettingsVisible(captureClaudeSnapshot(captured.window)) ? true : nil }) == true else { throw ControlError.failed("Settings unverified", "UNCHANGED") }
        return observeProviderState()
    }
    if request.operation == "compact" {
        guard captured.state.draftEmpty == true, !claudeMenuOpen(captured.snapshot) else { throw ControlError.failed("Preserve current draft", "DRAFT_PRESENT") }
        let before = Set(captured.snapshot.elements.filter { $0.role == "AXStaticText" }.map { $0.value })
        _ = try verifyClaude(captured, target: request.target)
        guard AXUIElementSetAttributeValue(captured.composer.element, kAXValueAttribute as CFString, "/compact" as CFString) == .success,
              AXUIElementSetAttributeValue(captured.composer.element, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success,
              boolAttribute(captured.composer.element, kAXFocusedAttribute as CFString) else { throw ControlError.failed("Composer unavailable", "UNAVAILABLE") }
        let staged = try verifyClaude(captured, target: request.target)
        guard staged.composer.value == "/compact" else { throw ControlError.failed("Draft changed", "DRAFT_PRESENT") }
        claudeKey(36, app: captured.app)
        guard let after = waitUntil(timeout: 4, operation: { () -> ClaudeCapture? in
            guard let current = try? captureClaude(), current.state.target == request.target, current.state.draftEmpty == true,
                  current.snapshot.elements.contains(where: { !$0.hidden && $0.role == "AXStaticText" && ($0.value == "Compacting session" || ($0.value.hasPrefix("Compacted session") && !before.contains($0.value))) }) else { return nil }; return current
        }) else { throw ControlError.failed("Compaction unverified", "UNCHANGED") }
        return after.state
    }
    if request.operation == "skills" {
        guard captured.state.draftEmpty == true, !claudeMenuOpen(captured.snapshot),
              let add = claudeButton(captured.snapshot, labels: ["add"]) else { throw ControlError.failed("Preserve current draft", "DRAFT_PRESENT") }
        func menuItem(_ label: String) -> ElementInfo? {
            let items = captureClaudeSnapshot(captured.window).elements.filter { !$0.hidden && $0.enabled && $0.role == "AXMenuItem" && [$0.title, $0.description].contains(label) }
            return items.count == 1 ? items[0] : nil
        }
        _ = try verifyClaude(captured, target: request.target)
        try pressAccessibilityControl(add.element)
        guard let slash = waitUntil(timeout: 2, operation: { menuItem("Slash commands") }) else { throw ControlError.failed("Commands unavailable", "UNAVAILABLE") }
        _ = try verifyClaude(captured, target: request.target)
        try pressAccessibilityControl(slash.element)
        guard let skills = waitUntil(timeout: 2, operation: { menuItem("skills") }) else { throw ControlError.failed("Skills unavailable", "UNAVAILABLE") }
        _ = try verifyClaude(captured, target: request.target)
        try pressAccessibilityControl(skills.element)
        guard let staged = waitUntil(timeout: 2, operation: { () -> ClaudeCapture? in
            guard let current = try? verifyClaude(captured, target: request.target), current.composer.value.trimmingCharacters(in: .whitespacesAndNewlines) == "skills" else { return nil }; return current
        }) else { throw ControlError.failed("Skills command unverified", "UNCHANGED") }
        guard AXUIElementSetAttributeValue(staged.composer.element, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success else { throw ControlError.failed("Composer unavailable", "UNAVAILABLE") }
        claudeKey(36, app: captured.app)
        if captured.state.target?.environment == "cloud" {
            guard let skillsTab = waitUntil(timeout: 3, operation: { () -> ElementInfo? in
                guard providerForeground() == "claude" else { return nil }
                let snapshot = captureClaudeSnapshot(captured.window)
                guard claudeSettingsVisible(snapshot) else { return nil }
                let tabs = snapshot.elements.filter { !$0.hidden && $0.enabled && $0.role == "AXRadioButton" && [$0.title, $0.description].contains("Skills") }
                return tabs.count == 1 ? tabs[0] : nil
            }) else { throw ControlError.failed("Skills unavailable", "UNCHANGED") }
            if claudeToggleValue(skillsTab.element) != true { try pressAccessibilityControl(skillsTab.element) }
        }
        guard waitUntil(timeout: 3, operation: { () -> Bool? in
            let snapshot = captureClaudeSnapshot(captured.window)
            let localSkills = snapshot.elements.contains { !$0.hidden && $0.role == "AXHeading" && $0.title == "In this project" }
            let cloudSkills = captured.state.target?.environment == "cloud" && snapshot.elements.contains { !$0.hidden && $0.role == "AXRadioButton" && [$0.title, $0.description].contains("Skills") && claudeToggleValue($0.element) == true }
                && snapshot.elements.contains { !$0.hidden && $0.role == "AXHeading" && $0.title == "Active" }
            return claudeSettingsVisible(snapshot) && (localSkills || cloudSkills) ? true : nil
        }) == true else { throw ControlError.failed("Skills view unverified", "UNCHANGED") }
        return observeProviderState()
    }
    return nil
}
