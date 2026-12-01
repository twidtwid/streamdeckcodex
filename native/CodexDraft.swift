import AppKit
import ApplicationServices
import Foundation

// Current desktop creates a persisted chat only after Send. The new-conversation
// composer is therefore not evidence for any retained host-view session.
func codexNewDraftComposer(in snapshot: AXSnapshot) -> ElementInfo? {
    guard let composer = composerCandidates(in: snapshot).first,
          [composer.title, composer.description].contains("Do anything") else { return nil }
    return composer
}

struct CodexDraftMetadata {
    let prompt: String
    let projectName: String?
    let projectRoots: [String]
}
// Desktop now persists a ProseMirror document. Decode only plain paragraphs
// and text; unknown nodes (attachments, mentions, etc.) must never mean empty.
func codexStoredDraftText(_ value: Any?) -> String? {
    if let text = value as? String { return text }
    guard let prompt = value as? [String: Any],
          let document = prompt["document"] as? [String: Any],
          document["type"] as? String == "doc",
          let paragraphs = document["content"] as? [[String: Any]] else { return nil }
    var result: [String] = []
    for paragraph in paragraphs {
        guard paragraph["type"] as? String == "paragraph" else { return nil }
        guard paragraph["content"] == nil || paragraph["content"] is [[String: Any]] else { return nil }
        var text = ""
        for node in (paragraph["content"] as? [[String: Any]] ?? []) {
            if node["type"] as? String == "text", let value = node["text"] as? String { text += value }
            else if node["type"] as? String == "hardBreak" { text += "\n" }
            else { return nil }
        }
        result.append(text)
    }
    return result.joined(separator: "\n")
}
func codexDraftMetadata(_ data: Data) -> CodexDraftMetadata? {
    guard data.count <= 16 * 1024 * 1024,
          let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let atoms = object["electron-persisted-atom-state"] as? [String: Any] else { return nil }
    let drafts = atoms["composer-prompt-drafts-v2"] as? [String: Any]
    let draft = drafts?["new-conversation"] as? [String: Any]
    let prompt: String
    if let draft {
        guard let text = codexStoredDraftText(draft["prompt"]) else { return nil }
        prompt = text
    } else { prompt = "" }
    var name: String?; var roots: [String] = []
    if let owner = object["electron-renderer-content-owner"] as? String,
       owner.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil,
       let selected = object["electron-owner-value:selected-project:\(owner)"] as? [String: Any],
       selected["type"] as? String == "local",
       let id = selected["projectId"] as? String,
       let projects = object["local-projects"] as? [String: [String: Any]],
       let project = projects[id], project["id"] as? String == id,
       let projectName = project["name"] as? String,
       let projectRoots = project["rootPaths"] as? [String] {
        name = projectName; roots = projectRoots
    }
    return CodexDraftMetadata(prompt: prompt, projectName: name, projectRoots: roots)
}
func readCodexDraftMetadata() -> CodexDraftMetadata? {
    let url = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".codex/.codex-global-state.json")
    guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
    defer { try? handle.close() }
    guard let data = try? handle.read(upToCount: 16 * 1024 * 1024 + 1) else { return nil }
    let result = codexDraftMetadata(data)
    if result == nil && ProcessInfo.processInfo.environment["STREAMDECK_DRAFT_DIAGNOSTICS"] == "1" {
        let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let atoms = object?["electron-persisted-atom-state"] as? [String: Any]
        let drafts = atoms?["composer-prompt-drafts-v2"] as? [String: Any]
        let draft = drafts?["new-conversation"] as? [String: Any]
        FileHandle.standardError.write(Data("metadata: bytes=\(data.count) object=\(object != nil) atoms=\(atoms != nil) keys=\(draft?.keys.sorted() ?? []) promptType=\(draft?["prompt"].map { String(describing: type(of: $0)) } ?? "absent")\n".utf8))
    }
    return result
}
func verifyCodexNewDraft(_ app: NSRunningApplication, root: AXUIElement, prompt: String, cwd: String?) -> Bool {
    func fail(_ reason: String) -> Bool {
        if ProcessInfo.processInfo.environment["STREAMDECK_DRAFT_DIAGNOSTICS"] == "1" { FileHandle.standardError.write(Data(("draft: " + reason + "\n").utf8)) }; return false
    }
    guard isCodexFrontmost(app), let window = try? uniqueFocusedCodexWindow(root) else { return fail("window") }
    let snapshot = captureAXSnapshot(window, maximumDepth: maximumCodexWindowTraversalDepth)
    guard let composer = codexNewDraftComposer(in: snapshot) else { return fail("composer") }
    guard composerDraft(composer) == prompt else { return fail("prompt mismatch lengths \(composerDraft(composer).count)/\(prompt.count)") }
    guard let metadata = readCodexDraftMetadata() else { return fail("metadata") }
    guard metadata.prompt.isEmpty || metadata.prompt == prompt else { return fail("stored prompt") }
    if let cwd {
        guard metadata.projectRoots.count == 1, canonicalPath(metadata.projectRoots[0]) == canonicalPath(cwd),
              let name = metadata.projectName else { return fail("project path") }
        let controls = snapshot.elements.filter { info in
            ["AXButton", "AXPopUpButton"].contains(info.role) && !info.hidden && info.enabled
                && [info.title, info.description].contains("Change project: \(name)")
        }
        guard controls.count == 1 else { return fail("project control") }
    }
    return isCodexFrontmost(app) && (try? uniqueFocusedCodexWindow(root)).map { sameElement($0, window) } == true
}
