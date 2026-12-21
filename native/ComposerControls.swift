import AppKit
import ApplicationServices
import Darwin
import Foundation

func pickerCandidate(in elements: [ElementInfo]) -> ElementInfo? {
    let matches = elements.filter { info in
        guard info.role == (kAXPopUpButtonRole as String) else { return false }
        guard !info.hidden else { return false }
        // Chat-title menus can contain model names (for example "Add Astra
        // model selectors"). Only an actual versioned model + effort control
        // qualifies; substring matching made those chats appear ambiguous.
        return [info.title, info.description].contains { title in
            guard let parsed = parsePickerTitle(title) else { return false }
            return parsed.model.range(of: "^(?:GPT[- ]?)?[0-9]+(?:\\.[0-9]+)* (?:Luna|Terra|Sol|Astra)$", options: [.regularExpression, .caseInsensitive]) != nil
        }
    }
    return matches.count == 1 ? matches[0] : nil
}

func requirePicker(in elements: [ElementInfo]) throws -> ElementInfo {
    guard let picker = pickerCandidate(in: elements) else {
        throw ControlError.failed(
            "The live Codex model picker is unavailable. Open a Codex chat."
        )
    }
    guard picker.enabled else {
        throw ControlError.failed(
            "Codex is busy. Wait for the current response to finish."
        )
    }
    return picker
}

func pickerMenuTextMatches(_ rawText: String, label: String) -> Bool {
    if let requested = codexModelIdentity(label) {
        return codexModelIdentity(rawText) == requested
    }
    let text = normalized(rawText)
    let target = normalized(label)
    return !target.isEmpty
        && (text == target
            || text.hasPrefix(target)
            || text.hasSuffix(target)
            || text.contains("model\(target)")
            || text.contains("effort\(target)"))
}

func codexModelIdentity(_ label: String) -> String? {
    let value = label.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard let regex = try? NSRegularExpression(pattern: "^(?:gpt[- ]?)?([0-9]+(?:\\.[0-9]+)*) (luna|terra|sol|astra)$"),
          let match = regex.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)) else { return nil }
    return (value as NSString).substring(with: match.range(at: 1)) + "-" + (value as NSString).substring(with: match.range(at: 2))
}

func effortMenuTextMatches(_ rawText: String, label: String) -> Bool {
    let text = normalized(rawText)
    let target = normalized(label)
    // Effort names overlap ("High" is a suffix of "Extra High"). Effort
    // options may append explanatory copy, but never carry a version prefix.
    return !target.isEmpty && (text == target || text.hasPrefix(target))
}

func menuItem(
    in elements: [ElementInfo],
    descriptionPrefix: String
) -> ElementInfo? {
    let matches = elements.filter { info in
        info.role == (kAXMenuItemRole as String)
            && info.description.lowercased().hasPrefix(descriptionPrefix.lowercased())
    }
    return matches.count == 1 ? matches[0] : nil
}

/// Effort ranks order the Power control. The ladder depends on
/// the chat and the model: a Default-model chat puts a lighter model at
/// segment 1, an explicit Sol chat ends at Ultra with no Max rung between.
/// Ranks only give the direction; each step is one segment, re-read.
let powerRanks = ["low": 0, "medium": 1, "high": 2, "xhigh": 3, "max": 4, "ultra": 5]
let powerReadoutLevels: [(name: String, level: String)] = [
    ("extra high", "xhigh"), ("extended", "high"), ("standard", "medium"),
    ("light", "low"), ("maximum", "max"), ("max", "max"), ("ultra", "ultra"),
    ("medium", "medium"), ("high", "high"), ("low", "low"),
]
let pickerTitleEfforts: [(suffix: String, level: String)] = [
    ("extra high", "xhigh"), ("extended", "high"), ("standard", "medium"),
    ("light", "low"), ("minimal", "minimal"), ("medium", "medium"),
    ("high", "high"), ("low", "low"), ("ultra", "ultra"), ("max", "max"),
    ("none", "none"),
]

struct PowerReadout: Equatable {
    let model: String
    let level: String
    let position: Int
    var total: Int = 5
}

/// Parse "5.6 Sol Standard, 3 of 5." into model, canonical level, and segment.
func parsePowerReadout(_ readout: String) -> PowerReadout? {
    let trimmed = readout.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let comma = trimmed.lastIndex(of: ",") else { return nil }
    let head = String(trimmed[..<comma]).trimmingCharacters(in: .whitespaces)
    let tail = String(trimmed[trimmed.index(after: comma)...])
    guard let regex = try? NSRegularExpression(pattern: #"^\s*([1-9][0-9]*) of ([1-9][0-9]*)\.\s*$"#),
          let match = regex.firstMatch(in: tail, range: NSRange(tail.startIndex..., in: tail)),
          let position = Int((tail as NSString).substring(with: match.range(at: 1))),
          let total = Int((tail as NSString).substring(with: match.range(at: 2))),
          (1...16).contains(total), (1...total).contains(position)
    else { return nil }
    let lower = head.lowercased()
    for (name, level) in powerReadoutLevels where lower.hasSuffix(" " + name) {
        let model = String(head.dropLast(name.count)).trimmingCharacters(in: .whitespaces)
        guard !model.isEmpty else { return nil }
        return PowerReadout(model: model, level: level, position: position, total: total)
    }
    return nil
}

/// The segment to click next: one step toward the target's rank, or nil when
/// the readout already matches, the rank is unknown, or the ladder ends.
func nextPowerSegment(from current: PowerReadout, to targetLevel: String) -> Int? {
    guard let here = powerRanks[current.level], let there = powerRanks[targetLevel.lowercased()],
          here != there
    else { return nil }
    let next = current.position + (there > here ? 1 : -1)
    return (1...current.total).contains(next) ? next : nil
}

/// Parse the picker button title ("5.6 Sol Medium", "5.6 Luna Extra High")
/// into the model name and the canonical picker effort label.
func parsePickerTitle(_ title: String) -> (model: String, effort: String)? {
    let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
    let lower = trimmed.lowercased()
    for (suffix, level) in pickerTitleEfforts where lower.hasSuffix(" " + suffix) {
        let model = String(trimmed.dropLast(suffix.count)).trimmingCharacters(in: .whitespaces)
        guard !model.isEmpty, let label = effortLabels[level] else { return nil }
        return (model, label)
    }
    return nil
}

func powerReadout(in snapshot: AXSnapshot) -> String? {
    let controls = snapshot.elements.indices.filter {
        snapshot.elements[$0].role == (kAXMenuItemRole as String)
            && normalized(snapshot.elements[$0].description) == "power"
            && !snapshot.elements[$0].hidden
    }
    guard controls.count == 1 else { return nil }
    // The announcement and Power item are siblings in SimpleView. Chromium
    // exposes that container as AXGroup; it need not have an AXMenu ancestor.
    guard let container = snapshot.elements[controls[0]].parentIndex else { return nil }
    let matches = snapshot.elements.indices.filter { index in
        let info = snapshot.elements[index]
        guard info.role == (kAXStaticTextRole as String),
              snapshot.query.isDescendant(index, of: container),
              parsePowerReadout(info.value) != nil else { return false }
        var ancestor: Int? = index
        while let i = ancestor {
            if snapshot.elements[i].hidden { return false }
            ancestor = snapshot.elements[i].parentIndex
        }
        return true
    }.map { snapshot.elements[$0].value }
    let unique = Set(matches)
    return unique.count == 1 ? unique.first : nil
}

func powerControlFrame(in snapshot: AXSnapshot) -> CGRect? {
    guard let index = snapshot.elements.firstIndex(where: {
        $0.role == (kAXMenuItemRole as String) && normalized($0.description) == "power"
    }) else { return nil }
    let inner = snapshot.elements.enumerated()
        .filter {
            snapshot.query.isDescendant($0.offset, of: index)
                && $0.element.role == (kAXGroupRole as String)
                && ($0.element.elementFrame?.width ?? 0) > 150
        }
        .compactMap { $0.element.elementFrame }
        .min { $0.width < $1.width }
    return inner ?? snapshot.elements[index].elementFrame
}

func pickerMenuOpen(in snapshot: AXSnapshot) -> Bool {
    snapshot.elements.contains {
        $0.role == (kAXMenuItemRole as String) && normalized($0.description) == "selectmodel"
    }
}

/// Current Codex builds put the live model and effort in the picker button
/// title, so reading state opens nothing.
func readPickerState(_ appElement: AXUIElement) throws -> (String?, String?) {
    let snapshot = captureAXSnapshot(appElement)
    let picker = try requirePicker(in: snapshot.elements)
    guard let parsed = parsePickerTitle(picker.title) else {
        throw ControlError.failed(
            "Codex shows an unreadable Model/Effort picker title.",
            "UNAVAILABLE"
        )
    }
    return (parsed.model, parsed.effort)
}

func openPickerMenu(appElement: AXUIElement, initial: AXSnapshot) throws {
    let picker = try requirePicker(in: initial.elements)
    try click(picker.element)
    guard waitUntil(timeout: 1.5, operation: {
        pickerMenuOpen(in: captureAXSnapshot(appElement)) ? true : nil
    }) != nil else {
        pressEscape()
        throw ControlError.failed("Codex opened no Model/Effort menu.", "UNAVAILABLE")
    }
}

func composerCandidates(in appElement: AXUIElement) -> [ElementInfo] {
    composerCandidates(in: captureAXSnapshot(appElement))
}

func composerCandidates(in snapshot: AXSnapshot) -> [ElementInfo] {
    guard let index = uniqueComposerIndex(in: snapshot.query) else { return [] }
    return [snapshot.elements[index]]
}

func composerCandidates(in elements: [ElementInfo]) -> [ElementInfo] {
    let query = NeutralAXQuery(nodes: neutralNodes(from: elements))
    guard let index = uniqueComposerIndex(in: query) else { return [] }
    return [elements[index]]
}

func composerCandidate(in appElement: AXUIElement) -> ElementInfo? {
    let candidates = composerCandidates(in: appElement)
    return candidates.count == 1 ? candidates[0] : nil
}

enum ComposerDictationPhase: String {
    case idle
    case recording
    case retry
}

func dictationTextMatches(
    _ rawText: String,
    phase: ComposerDictationPhase
) -> Bool {
    let text = normalized(rawText)
    switch phase {
    case .idle:
        return text == "dictate" || text.hasPrefix("dictateclicktodictate")
    case .recording:
        return text == "stopdictation" || text.hasPrefix("stopdictation")
    case .retry:
        return text == "retrydictation" || text.hasPrefix("retrydictation")
    }
}

func dictationControlIndex(in query: NeutralAXQuery, phase: ComposerDictationPhase) -> Int? {
    if let composerIndex = uniqueComposerIndex(in: query) {
        return controlIndex(inComposerRegion: composerIndex, query: query,
                            roles: Set([kAXButtonRole as String])) {
            dictationTextMatches($0, phase: phase)
        }
    }
    // Current desktops replace the editor with a recording strip. Require both
    // unique recording controls in the same small visible owner, not transcript
    // text or a system menu. Never broaden the idle/start selector.
    guard phase == .recording else { return nil }
    let buttons = query.nodes.indices.filter {
        query.nodes[$0].role == (kAXButtonRole as String)
            && query.nodes[$0].enabled && query.ownerIsVisible($0)
    }
    let stops = buttons.filter { dictationTextMatches(neutralNodeText(query.nodes[$0]), phase: .recording) }
    let cancels = buttons.filter { normalized(neutralNodeText(query.nodes[$0])) == "canceldictation" }
    guard stops.count == 1, cancels.count == 1,
          let stop = stops.first, let cancel = cancels.first,
          let stopFrame = query.nodes[stop].elementFrame,
          let cancelFrame = query.nodes[cancel].elementFrame,
          abs(stopFrame.midY - cancelFrame.midY) <= 20 else { return nil }
    let owners = query.nodes.indices.filter {
        guard query.nodes[$0].role == "AXGroup", query.ownerIsVisible($0),
              let frame = query.nodes[$0].elementFrame,
              frame.width >= 240, frame.height <= 200,
              frame.intersects(stopFrame), frame.intersects(cancelFrame) else { return false }
        return query.isDescendant(stop, of: $0) && query.isDescendant(cancel, of: $0)
    }
    return owners.isEmpty ? nil : stop
}

func dictationControl(
    in snapshot: AXSnapshot,
    phase: ComposerDictationPhase
) -> ElementInfo? {
    dictationControlIndex(in: snapshot.query, phase: phase).map { snapshot.elements[$0] }
}

func composerModeControl(
    _ mode: String,
    elements: [ElementInfo],
    composer: ElementInfo,
    query: NeutralAXQuery? = nil
) -> ElementInfo? {
    let query = query ?? NeutralAXQuery(nodes: neutralNodes(from: elements))
    guard
        let composerIndex = elements.firstIndex(where: {
            sameElement($0.element, composer.element)
        }),
        let control = controlIndex(
            inComposerRegion: composerIndex,
            query: query,
            roles: Set([
                kAXButtonRole as String,
                kAXRadioButtonRole as String,
            ]),
            predicate: {
                let text = normalized($0)
                return text == mode || text == "\(mode)mode"
            }
        )
    else { return nil }
    return elements[control]
}

func readMode(
    _ mode: String,
    elements: [ElementInfo],
    composer: ElementInfo? = nil,
    query: NeutralAXQuery? = nil
) throws -> Bool {
    guard mode == "plan" || mode == "fast" else {
        throw ControlError.failed("Unsupported Codex mode.")
    }
    let query = query ?? NeutralAXQuery(nodes: neutralNodes(from: elements))
    guard let composer = composer ?? uniqueComposerIndex(in: query).map({ elements[$0] }) else {
        throw ControlError.failed(
            "The live Codex composer is unavailable. Open an idle Codex chat."
        )
    }
    if mode == "fast" {
        throw ControlError.failed(
            "Fast state requires the live picker snapshot."
        )
    }
    let control = composerModeControl(
        mode,
        elements: elements,
        composer: composer,
        query: query
    )
    let text = normalized(
        "\(composer.description) "
            + composer.value
    )
    return control != nil && text.contains("generateaplan")
}

func readMode(
    _ mode: String,
    appElement: AXUIElement,
    composer: ElementInfo? = nil
) throws -> Bool {
    if mode == "fast" {
        return try readFastMode(appElement)
    }
    let snapshot = captureAXSnapshot(appElement)
    return try readMode(
        mode,
        elements: snapshot.elements,
        composer: composer
    )
}

func pickerFastState(in elements: [ElementInfo]) -> Bool? {
    if let speed = menuItem(in: elements, descriptionPrefix: "Speed ") {
        let value = normalized(
            speed.description.dropFirst("Speed ".count).description
        )
        if value.contains("fast") { return true }
        if value.contains("standard") { return false }
    }

    for info in elements {
        let role = info.role
        guard
            role == (kAXMenuItemRole as String)
                || role == (kAXCheckBoxRole as String)
                || role == (kAXButtonRole as String)
        else {
            continue
        }
        let text = normalized(elementText(info))
        if text.contains("enablestandardmode") { return true }
        if text.contains("enablefastmode") { return false }
    }
    return nil
}

func exposeFastControl(in appElement: AXUIElement) throws {
    let initial = captureAXSnapshot(appElement)
    let picker = try requirePicker(in: initial.elements)
    try click(picker.element)
    if waitForFastState(readState: {
        pickerFastState(in: captureAXSnapshot(appElement).elements)
    }) != nil { return }

    let opened = captureAXSnapshot(appElement)

    if let advanced = opened.elements.first(where: { info in
        info.role == (kAXMenuItemRole as String)
            && normalized(elementText(info)).contains("advanced")
    }) {
        try click(advanced.element)
        guard waitForFastState(timeout: 1.2, readState: {
            pickerFastState(in: captureAXSnapshot(appElement).elements)
        }) != nil
        else {
            throw ControlError.failed(
                "Codex opened no verifiable Fast mode control."
            )
        }
        return
    }

    throw ControlError.failed(
        "Codex opened no verifiable Fast mode control."
    )
}

func readFastMode(_ appElement: AXUIElement) throws -> Bool {
    dismissOpenMenus()
    try exposeFastControl(in: appElement)
    defer { try? closePickerMenu(appElement) }
    let snapshot = captureAXSnapshot(appElement)
    guard let active = pickerFastState(in: snapshot.elements) else {
        throw ControlError.failed(
            "Codex opened no verifiable Fast mode state."
        )
    }
    try closePickerMenu(appElement)
    return active
}

func fastControlIndex(in query: NeutralAXQuery, speedMenu: Bool = false, option: String? = nil) -> Int? {
    let roles = Set([kAXMenuItemRole as String, kAXCheckBoxRole as String, kAXButtonRole as String])
    let matches = query.nodes.indices.filter { index in
        let node = query.nodes[index]
        guard roles.contains(node.role), node.enabled, query.ownerIsVisible(index) else { return false }
        let labels = [node.title, node.description]
        if let option {
            return node.role == (kAXMenuItemRole as String) && labels.contains {
                $0.lowercased().split(whereSeparator: { $0.isWhitespace }).first.map(String.init) == option
            }
        }
        if speedMenu {
            return labels.contains { $0.lowercased().hasPrefix("speed ") }
        }
        return labels.contains { ["enablefastmode", "enablestandardmode"].contains(normalized($0)) }
    }
    return matches.count == 1 ? matches[0] : nil
}

func toggleFastMode(appElement: AXUIElement, initial: AXSnapshot) throws -> Bool {
    defer { try? closePickerMenu(appElement) }
    guard let composer = composerCandidates(in: initial).first else {
        throw ControlError.failed("The live Codex composer is unavailable.", "UNAVAILABLE")
    }
    let originalDraft = composerDraft(composer)
    try exposeFastControl(in: appElement)
    let opened = captureAXSnapshot(appElement)
    guard let before = pickerFastState(in: opened.elements) else {
        throw ControlError.failed("Codex opened no verifiable Fast mode state.", "UNAVAILABLE")
    }
    if let control = fastControlIndex(in: opened.query) {
        try pressAccessibilityControl(opened.elements[control].element)
    } else if let speed = fastControlIndex(in: opened.query, speedMenu: true) {
        try clickMenuItem(opened.elements[speed].element)
        let option = before ? "standard" : "fast"
        guard let target = waitUntil(timeout: 1.5, operation: { () -> ElementInfo? in
            let snapshot = captureAXSnapshot(appElement)
            return fastControlIndex(in: snapshot.query, option: option).map { snapshot.elements[$0] }
        }) else {
            throw ControlError.failed("Codex does not offer the requested \(option) speed.", "UNAVAILABLE")
        }
        try pressAccessibilityControl(target.element)
    } else {
        throw ControlError.failed("Codex exposed no unique enabled Fast toggle.", "UNAVAILABLE")
    }
    guard let after = waitUntil(timeout: 2.4, operation: { () -> Bool? in
        let snapshot = captureAXSnapshot(appElement)
        guard let active = pickerFastState(in: snapshot.elements), active != before else { return nil }
        return active
    }) else {
        throw ControlError.failed("The visible Fast control did not confirm a change.", "UNCHANGED")
    }
    try closePickerMenu(appElement)
    guard let finalComposer = composerCandidates(in: captureAXSnapshot(appElement)).first,
          composerDraft(finalComposer) == originalDraft else {
        throw ControlError.failed("The composer changed during the Fast toggle.", "TARGET_MISMATCH")
    }
    return after
}

let approvalModes = ["ask", "approve", "yolo", "custom"]

func approvalMode(from value: String) -> String? {
    let text = normalized(value)
    // Current Work defaults and the automatic-review profile are configured
    // policies. Neither proves that the standard "Approve for me" mode is active.
    if text.contains("useworksettings") || text.contains("changepermissions,automaticreviewenabled") {
        return "custom"
    }
    if text.contains("approveforme") { return "approve" }
    if text.contains("askforapproval") { return "ask" }
    if text.contains("fullaccess") || text.contains("yolo") { return "yolo" }
    if text.contains("custom") { return "custom" }
    if text == "approve" || text.contains("changepermissionsapprove") {
        return "approve"
    }
    if text == "ask" || text.contains("changepermissionsask") {
        return "ask"
    }
    return nil
}

func isFullAccessConfirmationButton(_ value: String) -> Bool {
    let text = normalized(value)
    return text == "confirm" || text.contains("turnonfullaccess")
}

func fullAccessConfirmationVisible(in snapshot: AXSnapshot) -> Bool {
    snapshot.query.nodes.indices.contains { index in
        snapshot.query.ownerIsVisible(index)
            && normalized(snapshot.query.visibleDescendantText[index])
                .contains("turnonfullaccess")
    }
}

func fullAccessConfirmationButton(
    in snapshot: AXSnapshot
) -> ElementInfo? {
    guard let index = fullAccessConfirmationButtonIndex(in: snapshot.query) else {
        return nil
    }
    return snapshot.elements[index]
}

func approvalModeControl(
    elements: [ElementInfo],
    composer: ElementInfo,
    query: NeutralAXQuery? = nil
) -> (ElementInfo, String)? {
    let query = query ?? NeutralAXQuery(nodes: neutralNodes(from: elements))
    guard
        let composerIndex = elements.firstIndex(where: {
            sameElement($0.element, composer.element)
        }),
        let controlIndex = permissionControlIndex(
            composerIndex: composerIndex,
            query: query
        ),
        let mode = approvalMode(
            from: query.descendantText[controlIndex]
        )
    else { return nil }
    return (elements[controlIndex], mode)
}

// Current desktop temporarily replaces the composer with an approval footer.
// All three controls must be unique, visible siblings of the same framed group.
func codexApprovalCard(in query: NeutralAXQuery) -> (allow: Int, deny: Int)? {
    func matches(_ role: String, _ label: String) -> [Int] {
        query.nodes.indices.filter { query.nodes[$0].role == role &&
            query.nodes[$0].title == label && query.nodes[$0].enabled && query.ownerIsVisible($0) }
    }
    let allow = matches("AXButton", "Allow once"), deny = matches("AXButton", "Deny")
    let options = matches("AXPopUpButton", "Approval options")
    guard allow.count == 1, deny.count == 1, options.count == 1,
          let owner = query.parents[allow[0]], query.parents[deny[0]] == owner,
          query.parents[options[0]] == owner, query.nodes[owner].role == "AXGroup",
          query.ownerIsVisible(owner),
          !query.nodes.indices.contains(where: { query.nodes[$0].role == "AXTextArea" && query.ownerIsVisible($0) }) else { return nil }
    return (allow[0], deny[0])
}

struct ComposerObservation {
    let pending: Bool
    let pendingTitle: String?
    let approvalMode: String?
    var contextUsedPercent: Double? = nil
}

struct NeutralComposerSnapshot {
    let nodes: [NeutralAXNode]
    let windowFrame: CGRect?
}

// Pure evaluator shared by the live retained AX collection and deterministic
// native fixtures. Mutation selectors query the same neutral node snapshot.
func evaluateComposerSnapshot(_ snapshot: NeutralComposerSnapshot) -> ComposerObservation? {
    let query = NeutralAXQuery(nodes: snapshot.nodes)
    if codexApprovalCard(in: query) != nil {
        return ComposerObservation(pending: true, pendingTitle: "Approval required", approvalMode: nil)
    }
    guard let composerIndex = uniqueComposerIndex(in: query),
          let composerFrame = query.nodes[composerIndex].elementFrame else { return nil }
    let visibleStates = query.nodes.compactMap { node -> (NeutralAXNode, CGRect)? in
        let text = neutralNodeText(node)
        guard
            isAwaitingApprovalState(text),
            !node.hidden,
            let stateFrame = node.elementFrame,
            !stateFrame.isEmpty,
            snapshot.windowFrame?.intersects(stateFrame) ?? true
        else { return nil }
        return (node, stateFrame)
    }
    let enabledButtons = query.nodes.filter {
        $0.role == (kAXButtonRole as String) && $0.enabled
    }
    let fallbackPending = query.nodes.contains { prompt in
        guard
            containsApprovalPrompt(neutralNodeText(prompt)),
            let promptFrame = prompt.elementFrame
        else { return false }
        let nearby = promptFrame.insetBy(dx: -480, dy: -320)
        let approvals = enabledButtons.filter {
            isApprovalChoice(neutralNodeText($0))
                && ($0.elementFrame.map { nearby.intersects($0) } ?? false)
        }
        let rejections = enabledButtons.filter {
            isRejectionChoice(neutralNodeText($0))
                && ($0.elementFrame.map { nearby.intersects($0) } ?? false)
        }
        return approvals.contains { approval in
            rejections.contains { rejection in
                guard
                    let approvalFrame = approval.elementFrame,
                    let rejectionFrame = rejection.elementFrame
                else { return false }
                return abs(approvalFrame.midY - rejectionFrame.midY) <= 180
                    && abs(approvalFrame.midX - rejectionFrame.midX) <= 720
            }
        }
    }
    let title = visibleStates.compactMap { (_, stateFrame) -> (String, CGRect)? in
        query.nodes.compactMap { candidate -> (String, CGRect)? in
            let text = neutralNodeText(candidate)
            guard
                !text.isEmpty,
                !isAwaitingApprovalState(text),
                let candidateFrame = candidate.elementFrame,
                (candidate.role == (kAXStaticTextRole as String) || candidate.role == (kAXButtonRole as String)),
                abs(candidateFrame.midY - stateFrame.midY) <= 18,
                candidateFrame.width >= 80,
                candidateFrame.minX < stateFrame.minX
                    || candidateFrame.contains(CGPoint(x: stateFrame.midX, y: stateFrame.midY))
            else { return nil }
            return (text, candidateFrame)
        }
        .sorted { left, right in
            left.0.count == right.0.count ? left.1.minX < right.1.minX : left.0.count > right.0.count
        }
        .first
    }.first?.0
    let region = composerControlRegion(composerFrame)
    let approval = permissionControlIndex(composerIndex: composerIndex, query: query)
        .flatMap { approvalMode(from: query.descendantText[$0]) }
    // The Desktop context indicator is an aria-labelled image. Ignore chat
    // text, duplicate meters and unrelated images outside the composer.
    let meters = query.nodes.indices.compactMap { index -> Double? in
        let node = query.nodes[index]
        guard node.role == (kAXImageRole as String), query.ownerIsVisible(index),
              let frame = node.elementFrame, region.intersects(frame) else { return nil }
        let label = neutralNodeText(node)
        guard label.range(of: #"^Context usage: [0-9]{1,3}%$"#, options: .regularExpression) != nil,
              let used = Double(label.dropFirst("Context usage: ".count).dropLast()),
              (0...100).contains(used) else { return nil }
        return used
    }
    return ComposerObservation(
        pending: !visibleStates.isEmpty || fallbackPending,
        pendingTitle: title,
        approvalMode: approval,
        contextUsedPercent: meters.count == 1 ? meters.first : nil
    )
}

func neutralComposerSnapshot(
    from elements: [ElementInfo],
    windowFrame: CGRect?
) -> NeutralComposerSnapshot {
    NeutralComposerSnapshot(
        nodes: neutralNodes(from: elements),
        windowFrame: windowFrame
    )
}

func observeComposer(
    in elements: [ElementInfo],
    windowFrame: CGRect?
) -> ComposerObservation? {
    evaluateComposerSnapshot(
        neutralComposerSnapshot(from: elements, windowFrame: windowFrame)
    )
}

func readApprovalMode(in elements: [ElementInfo]) throws -> String {
    guard let composer = composerCandidates(in: elements).first else {
        throw ControlError.failed(
            "The live Codex composer is unavailable. Open an idle Codex chat."
        )
    }
    guard
        let (_, mode) = approvalModeControl(
            elements: elements,
            composer: composer
        )
    else {
        throw ControlError.failed(
            "Codex opened no verifiable approval mode control."
        )
    }
    return mode
}

func readApprovalMode(in snapshot: AXSnapshot) throws -> String {
    guard let composer = composerCandidates(in: snapshot).first,
          let (_, mode) = approvalModeControl(
              elements: snapshot.elements,
              composer: composer,
              query: snapshot.query
          )
    else {
        throw ControlError.failed("Codex opened no verifiable approval mode control.")
    }
    return mode
}

func readApprovalMode(_ appElement: AXUIElement) throws -> String {
    try readApprovalMode(in: captureAXSnapshot(appElement).elements)
}

/// Open the permission menu and report which canonical modes Codex offers.
/// Current builds offer Ask, Approve, and Full Access; "custom" appears only
/// when a chat has one configured, so the cycle must follow the live menu.
// Compact composers expose a generic popup. A background poll must never
// open it. Only an explicit key press inspects the menu and its checkmark.
func compactPermissionButton(_ snapshot: AXSnapshot) -> ElementInfo? {
    let q = snapshot.query
    guard let composer = uniqueComposerIndex(in: q),
          permissionControlIndex(composerIndex: composer, query: q) == nil,
          let index = controlIndex(inComposerRegion: composer, query: q, roles: ["AXPopUpButton"],
                                   predicate: { $0 == "Change permissions" }) else { return nil }
    return snapshot.elements[index]
}

struct CompactApprovalMenu {
    let current: String
    let choices: [String: ElementInfo]
}

func compactApprovalMenu(_ snapshot: AXSnapshot) -> CompactApprovalMenu? {
    let nodes = snapshot.elements
    var choices = [String: ElementInfo]()
    var current: String?
    let rows = nodes.indices.filter { nodes[$0].role == "AXMenuItem" && !nodes[$0].hidden }
    guard rows.count == 3, let first = rows.first, let parent = nodes[first].parentIndex else { return nil }
    for index in rows {
        let node = nodes[index]
        guard node.enabled, node.parentIndex == parent,
              let mode = approvalMode(from: snapshot.query.descendantText[index]),
              ["ask","approve","yolo"].contains(mode), choices[mode] == nil else { return nil }
        choices[mode] = node
        let marks = nodes.indices.filter {
            nodes[$0].role == "AXImage" && !nodes[$0].hidden && snapshot.query.isDescendant($0, of: index)
        }
        if !marks.isEmpty {
            guard marks.count == 1, current == nil else { return nil }
            current = mode
        }
    }
    guard let current else { return nil }
    return CompactApprovalMenu(current: current, choices: choices)
}

func cycleCompactApproval(_ button: ElementInfo, window: AXUIElement,
                          app: NSRunningApplication, verify: () throws -> Void) throws -> String {
    func snapshot() -> AXSnapshot {
        captureAXSnapshot(window, maximumDepth: maximumCodexWindowTraversalDepth)
    }
    func open(_ control: ElementInfo) throws -> CompactApprovalMenu {
        try verify()
        try pressAccessibilityControl(control.element)
        guard let menu = waitUntil(timeout: 1.6, operation: { compactApprovalMenu(snapshot()) }) else {
            throw ControlError.failed("No unique checked permission row", "UNAVAILABLE")
        }
        return menu
    }
    defer {
        if isCodexFrontmost(app), compactApprovalMenu(snapshot()) != nil { claudeKey(53, app: app) }
    }
    let before = try open(button)
    guard let next = nextOfferedApprovalMode(current: before.current, offered: Array(before.choices.keys)),
          let item = before.choices[next] else { throw ControlError.failed("No next permission", "UNAVAILABLE") }
    try verify()
    try pressAccessibilityControl(item.element)
    guard let after = waitUntil(timeout: 3, operation: { () -> AXSnapshot? in
        let current = snapshot()
        guard !current.elements.contains(where: { !$0.hidden && $0.role == "AXMenuItem" }),
              fullAccessConfirmationButton(in: current) == nil else { return nil }
        return current
    }) else { throw ControlError.failed("Check the permission confirmation in Codex", "UNCHANGED") }
    if (try? readApprovalMode(in: after)) == next { return next }
    guard let popup = compactPermissionButton(after), try open(popup).current == next else {
        throw ControlError.failed("Permission change not confirmed", "UNCHANGED")
    }
    return next
}

func offeredApprovalModes(
    appElement: AXUIElement,
    initial: AXSnapshot
) throws -> (current: String, offered: [String]) {
    guard let composer = composerCandidates(in: initial).first else {
        throw ControlError.failed(
            "The live Codex composer is unavailable. Open an idle Codex chat."
        )
    }
    guard
        let (control, current) = approvalModeControl(
            elements: initial.elements,
            composer: composer,
            query: initial.query
        )
    else {
        throw ControlError.failed(
            "Codex opened no verifiable approval mode control."
        )
    }
    try click(control.element)
    defer { dismissOpenMenus() }
    guard let offered = waitUntil(timeout: 1.5, operation: { () -> [String]? in
        let snapshot = captureAXSnapshot(appElement)
        let modes = approvalModes.filter { approvalMenuItem(in: snapshot, mode: $0) != nil }
        return modes.isEmpty ? nil : modes
    }) else {
        throw ControlError.failed(
            "Codex opened no approval mode menu.",
            "UNAVAILABLE"
        )
    }
    return (current, offered)
}

/// The next mode in canonical order that Codex actually offers, wrapping.
func nextOfferedApprovalMode(current: String, offered: [String]) -> String? {
    guard let index = approvalModes.firstIndex(of: current) else { return nil }
    for step in 1..<approvalModes.count {
        let candidate = approvalModes[(index + step) % approvalModes.count]
        if candidate != current, offered.contains(candidate) { return candidate }
    }
    return nil
}

enum FullAccessOutcome {
    case confirmation(ElementInfo)
    case applied
}

func approvalMenuItem(
    in snapshot: AXSnapshot,
    mode: String
) -> ElementInfo? {
    let matches = snapshot.elements.indices.filter { index in
        let info = snapshot.elements[index]
        guard
            info.role == (kAXMenuItemRole as String),
            info.enabled
        else {
            return false
        }
        return approvalMode(from: snapshot.query.descendantText[index]) == mode
    }
    return matches.count == 1 ? snapshot.elements[matches[0]] : nil
}

func applyApprovalMode(
    _ requested: String,
    appElement: AXUIElement,
    initial: AXSnapshot
) throws -> String {
    guard approvalModes.contains(requested) else {
        throw ControlError.failed("Unsupported Codex approval mode.")
    }
    guard let composer = composerCandidates(in: initial).first else {
        throw ControlError.failed(
            "The live Codex composer is unavailable. Open an idle Codex chat."
        )
    }
    guard
        let (control, current) = approvalModeControl(
            elements: initial.elements,
            composer: composer,
            query: initial.query
        )
    else {
        throw ControlError.failed(
            "Codex opened no verifiable approval mode control."
        )
    }
    if current == requested { return current }

    try click(control.element)
    guard
        let item = waitUntil(timeout: 1.5, operation: {
            singlePassQuery(
                poll: SinglePassCapture<AXSnapshot>(),
                capture: { captureAXSnapshot(appElement) },
                query: { approvalMenuItem(in: $0, mode: requested) }
            ) ?? nil
        })
    else {
        pressEscape()
        throw ControlError.failed(
            "Codex does not offer the requested approval mode."
        )
    }
    try click(item.element)

    if requested == "yolo" {
        // Codex asks for Full Access confirmation the first time only, and the
        // dialog can take over two seconds to appear. Accept either the dialog
        // or a composer that already shows the mode.
        guard let outcome = waitUntil(timeout: 4.5, operation: {
            singlePassQuery(
                poll: SinglePassCapture<AXSnapshot>(),
                capture: { captureAXSnapshot(appElement) },
                query: { snapshot -> FullAccessOutcome? in
                    if let confirm = fullAccessConfirmationButton(in: snapshot) {
                        return .confirmation(confirm)
                    }
                    return (try? readApprovalMode(in: snapshot)) == "yolo"
                        ? .applied : nil
                }
            ) ?? nil
        }) else {
            throw ControlError.failed(
                "Codex neither confirmed Full Access nor applied it.",
                "UNAVAILABLE"
            )
        }
        if case .confirmation(let confirm) = outcome {
            try click(confirm.element)
            guard waitUntil(timeout: 2.4, operation: {
                singlePassQuery(
                    poll: SinglePassCapture<AXSnapshot>(),
                    capture: { captureAXSnapshot(appElement) },
                    query: { fullAccessConfirmationVisible(in: $0) ? nil : true }
                ) ?? nil
            }) != nil else {
                throw ControlError.failed(
                    "The Full Access confirmation did not dismiss.",
                    "TIMEOUT"
                )
            }
        }
    }

    guard
        let confirmed = waitUntil(timeout: 1.8, operation: {
            singlePassQuery(
                poll: SinglePassCapture<AXSnapshot>(),
                capture: { captureAXSnapshot(appElement) },
                query: { (try? readApprovalMode(in: $0)) == requested ? requested : nil }
            ) ?? nil
        })
    else {
        throw ControlError.failed(
            "The visible Codex composer did not confirm the requested approval mode."
        )
    }
    return confirmed
}

func resolvedComposerDraft(value rawValue: String, description rawDescription: String) -> String {
    let value = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
    let description = rawDescription.trimmingCharacters(
        in: .whitespacesAndNewlines
    )
    if value == description { return "" }

    // Current Chromium-backed Codex builds expose the empty composer hint as
    // AXValue while AXDescription and AXPlaceholderValue are both empty.
    // Treat only the exact product placeholder as empty; all other text stays
    // protected by the draft-preservation guard.
    let emptyComposerPlaceholders = [
        "Ask Codex...",
        "Ask anything",
        "Do anything",
        "Describe your task to generate a plan...",
    ]
    if description.isEmpty && emptyComposerPlaceholders.contains(where: {
        value.caseInsensitiveCompare($0) == .orderedSame
    }) {
        return ""
    }
    return value
}

func composerDraft(_ composer: ElementInfo) -> String {
    resolvedComposerDraft(
        value: composer.value,
        description: composer.description
    )
}

func typeCommandAndReturn(_ command: String) throws {
    let text = Array(command.utf16)
    guard
        let down = CGEvent(
            keyboardEventSource: nil,
            virtualKey: 0,
            keyDown: true
        ),
        let up = CGEvent(
            keyboardEventSource: nil,
            virtualKey: 0,
            keyDown: false
        ),
        let returnDown = CGEvent(
            keyboardEventSource: nil,
            virtualKey: 36,
            keyDown: true
        ),
        let returnUp = CGEvent(
            keyboardEventSource: nil,
            virtualKey: 36,
            keyDown: false
        )
    else {
        throw ControlError.failed("Could not create the paired mode command.")
    }
    down.keyboardSetUnicodeString(
        stringLength: text.count,
        unicodeString: text
    )
    up.keyboardSetUnicodeString(
        stringLength: text.count,
        unicodeString: text
    )

    var postedDown = false
    var postedReturnDown = false
    defer {
        if postedReturnDown {
            returnUp.post(tap: .cghidEventTap)
        }
        if postedDown {
            up.post(tap: .cghidEventTap)
        }
    }
    down.post(tap: .cghidEventTap)
    postedDown = true
    usleep(80_000)
    up.post(tap: .cghidEventTap)
    postedDown = false
    usleep(100_000)
    returnDown.post(tap: .cghidEventTap)
    postedReturnDown = true
}

func toggleMode(
    _ mode: String,
    appElement: AXUIElement,
    initial: AXSnapshot
) throws -> Bool {
    if mode == "fast" { return try toggleFastMode(appElement: appElement, initial: initial) }
    guard mode == "plan" else { throw ControlError.failed("Unsupported Codex mode.", "UNAVAILABLE") }
    guard let composer = composerCandidates(in: initial).first else {
        throw ControlError.failed(
            "The live Codex composer is unavailable. Open an idle Codex chat."
        )
    }
    guard composerDraft(composer).isEmpty else {
        throw ControlError.failed(
            "\(mode.capitalized) was not changed because the visible composer contains a draft."
        )
    }

    if mode == "plan" {
        let current = try readMode(
            mode,
            elements: initial.elements,
            composer: composer,
            query: initial.query
        )
        let requestedState = !current
        try click(composer.element)
        usleep(80_000)
        try typeCommandAndReturn("/plan")
        guard
            waitUntil(timeout: 1.8, operation: { () -> Bool? in
                let snapshot = captureAXSnapshot(appElement)
                guard let observed = try? readMode(mode, elements: snapshot.elements) else {
                    return nil
                }
                return modeTransitionObserved(
                    mode: mode,
                    draftEmpty: true,
                    before: current,
                    requested: requestedState,
                    observed: observed
                ) ? observed : nil
            }) != nil
        else {
            throw ControlError.failed(
                "The visible Codex composer did not confirm \(mode.capitalized) \(requestedState ? "active" : "off")."
            )
        }
        return requestedState
    }

    throw ControlError.failed("Unsupported Codex mode.", "UNAVAILABLE")
}

func dismissPickerUntilClosed(
    isOpen: () -> Bool,
    dismiss: () -> Void,
    settle: () -> Void,
    attempts: Int = 4
) -> Bool {
    for _ in 0..<attempts {
        if !isOpen() { return true }
        dismiss(); settle()
    }
    return !isOpen()
}

func closePickerMenu(_ window: AXUIElement) throws {
    let closed = dismissPickerUntilClosed(
        isOpen: { pickerMenuOpen(in: captureAXSnapshot(window)) },
        dismiss: {
            if let app = try? runningCodex(), isCodexFrontmost(app),
               let focused = try? uniqueFocusedCodexWindow(AXUIElementCreateApplication(app.processIdentifier)),
               sameElement(focused, window) { pressEscape() }
        },
        settle: { usleep(180_000) }
    )
    guard closed else { throw ControlError.failed("Codex's model picker did not close.", "UNCHANGED") }
}

func applySelection(
    appElement: AXUIElement,
    categoryPrefix: String,
    targetLabel: String,
    initial: AXSnapshot
) throws {
    defer { try? closePickerMenu(appElement) }
    try openPickerMenu(appElement: appElement, initial: initial)
    if categoryPrefix == "Model " {
        try selectModel(targetLabel, appElement: appElement)
    } else {
        try selectPower(targetLabel, appElement: appElement, initial: initial)
    }
    try closePickerMenu(appElement)
}

/// "Select model" opens a submenu of plain model titles ("5.6 Sol") with a
/// check mark on the current one.
func selectModel(_ targetLabel: String, appElement: AXUIElement) throws {
    guard let entry = captureAXSnapshot(appElement).elements.first(where: {
        $0.role == (kAXMenuItemRole as String) && normalized($0.description) == "selectmodel"
    }) else {
        pressEscape()
        throw ControlError.failed("Codex did not expose the Select model control.", "UNAVAILABLE")
    }
    try clickMenuItem(entry.element)
    guard waitUntil(timeout: 1.5, operation: { () -> ElementInfo? in
        let snapshot = captureAXSnapshot(appElement)
        let matches = snapshot.elements.filter {
            $0.role == (kAXMenuItemRole as String)
                && pickerMenuTextMatches($0.title, label: targetLabel)
        }
        return matches.count == 1 ? matches[0] : nil
    }) != nil else {
        let available = captureAXSnapshot(appElement).elements
            .filter { $0.role == (kAXMenuItemRole as String) && !$0.title.isEmpty }
            .map(\.title).joined(separator: " | ")
        pressEscape()
        throw ControlError.failed(
            "Codex does not offer \(targetLabel) in the model list. Available: \(available)",
            "UNAVAILABLE"
        )
    }
    // Reacquire after Chromium's submenu animation so the press hits a
    // settled element.
    usleep(220_000)
    guard let settled = captureAXSnapshot(appElement).elements.first(where: {
        $0.role == (kAXMenuItemRole as String) && pickerMenuTextMatches($0.title, label: targetLabel)
    }) else {
        pressEscape()
        throw ControlError.failed("Codex's \(targetLabel) item did not remain selectable.")
    }
    guard AXUIElementPerformAction(settled.element, kAXPressAction as CFString) == .success else {
        pressEscape()
        throw ControlError.failed("Codex rejected the \(targetLabel) menu-item press.")
    }
    usleep(400_000)
}

/// Effort is a model-dependent Power control inside the open picker. Step from
/// the current readout toward the level, re-reading after every click, and
/// refuse a segment that changes the model.
func selectPower(
    _ targetLabel: String,
    appElement: AXUIElement,
    initial: AXSnapshot
) throws {
    guard let level = effortLabels.first(where: { $0.value == targetLabel })?.key,
          powerRanks[level] != nil
    else {
        pressEscape()
        throw ControlError.failed(
            "Codex's Power control does not offer \(targetLabel).",
            "UNAVAILABLE"
        )
    }
    guard let current = parsePickerTitle(try requirePicker(in: initial.elements).title) else {
        pressEscape()
        throw ControlError.failed("Codex shows an unreadable Model/Effort picker title.", "UNAVAILABLE")
    }
    // Default Power can span models. Pin the current model first so a request
    // for a lighter effort stays on that model, including Astra.
    try selectModel(current.model, appElement: appElement)
    func readout() throws -> PowerReadout {
        let snapshot = captureAXSnapshot(appElement)
        guard let text = powerReadout(in: snapshot), let parsed = parsePowerReadout(text) else {
            let controls = snapshot.elements.indices.filter { normalized(snapshot.elements[$0].description) == "power" }
            let roles = controls.map { index in
                let parent = snapshot.elements[index].parentIndex.map { snapshot.elements[$0].role } ?? "none"
                return "\(snapshot.elements[index].role)/\(parent)"
            }.joined(separator: ",")
            let readouts = snapshot.elements.filter { parsePowerReadout($0.value) != nil }.count
            pressEscape()
            throw ControlError.failed("Codex exposed no readable Power control. Controls=[\(roles)], readouts=\(readouts).", "UNAVAILABLE")
        }
        return parsed
    }
    var state = try readout()
    var previous = state.position
    // The current picker advertises its ladder length (Astra includes a sixth
    // Ultra segment). Retain the five-segment path for older installations.
    var visited = Set<Int>()
    for _ in 0..<state.total {
        if state.level == level, normalized(state.model) == normalized(current.model) { return }
        guard normalized(state.model) == normalized(current.model) else {
            // A segment switched the model. Step back and fail closed.
            clickPowerSegment(previous, total: state.total, appElement: appElement)
            pressEscape()
            throw ControlError.failed(
                "Codex's Power control moved to \(state.model) instead of \(current.model) \(targetLabel).",
                "UNCHANGED"
            )
        }
        guard visited.insert(state.position).inserted,
              let segment = nextPowerSegment(from: state, to: level) else {
            pressEscape()
            throw ControlError.failed(
                "Codex's Power control does not reach \(targetLabel) for \(current.model).",
                "UNAVAILABLE"
            )
        }
        previous = state.position
        clickPowerSegment(segment, total: state.total, appElement: appElement)
        let before = state
        guard let next = waitUntil(timeout: 1.5, operation: { () -> PowerReadout? in
            guard let text = powerReadout(in: captureAXSnapshot(appElement)),
                  let parsed = parsePowerReadout(text), parsed != before,
                  parsed.total == before.total
            else { return nil }
            return parsed
        }) else {
            pressEscape()
            throw ControlError.failed(
                "Codex's Power control did not move from \(before.model) \(before.level).",
                "UNCHANGED"
            )
        }
        state = next
    }
    pressEscape()
    throw ControlError.failed(
        "Codex's Power control did not settle on \(current.model) \(targetLabel).",
        "UNCHANGED"
    )
}

func powerSegmentPoint(_ segment: Int, total: Int, frame: CGRect) -> CGPoint? {
    guard (1...16).contains(total), (1...total).contains(segment), !frame.isEmpty else { return nil }
    return CGPoint(x: frame.minX + (CGFloat(segment) - 0.5) * frame.width / CGFloat(total), y: frame.midY)
}

func clickPowerSegment(_ segment: Int, total: Int, appElement: AXUIElement) {
    guard let frame = powerControlFrame(in: captureAXSnapshot(appElement)) else { return }
    guard let point = powerSegmentPoint(segment, total: total, frame: frame) else { return }
    guard
        let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left),
        let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left)
    else { return }
    down.post(tap: .cghidEventTap)
    usleep(40_000)
    up.post(tap: .cghidEventTap)
    usleep(150_000)
}

func pressKey(_ key: CGKeyCode, flags: CGEventFlags = []) throws {
    guard
        let down = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: true),
        let up = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: false)
    else {
        throw ControlError.failed("Could not create paired keyboard events.")
    }
    down.flags = flags
    up.flags = flags
    var postedDown = false
    defer {
        if postedDown { up.post(tap: .cghidEventTap) }
    }
    down.post(tap: .cghidEventTap)
    postedDown = true
    usleep(60_000)
}

func sidebarControlIndex(in query: NeutralAXQuery) -> Int? {
    let matches = query.nodes.indices.filter { index in
        let node = query.nodes[index]
        return node.role == "AXButton" && node.enabled && query.ownerIsVisible(index)
            && [node.title, node.description].contains { ["hidesidebar", "showsidebar"].contains(normalized($0)) }
    }
    return matches.count == 1 ? matches[0] : nil
}

func sidebarVisibleState(_ elements: [ElementInfo]) -> Bool? {
    let query = NeutralAXQuery(nodes: neutralNodes(from: elements))
    guard let index = sidebarControlIndex(in: query) else { return nil }
    return [query.nodes[index].title, query.nodes[index].description].contains { normalized($0) == "hidesidebar" }
}

func compactingMarkerCount(_ elements: [ElementInfo]) -> Int {
    elements.filter { info in
        let text = normalized(elementText(info))
        return text.contains("compacting") || text.contains("contextcompacted")
    }.count
}

func observedNewMarker(before: Int, after: Int) -> Bool {
    after > before
}

func visibleDraftMessages(_ elements: [ElementInfo], draft: String) -> [ElementInfo] {
    let expected = normalized(draft)
    return elements.filter { info in
        guard info.role == (kAXStaticTextRole as String) else { return false }
        return normalized(elementText(info)) == expected
    }
}

func submittedComposerProof(
    uniqueComposerInCapturedWindow: Bool,
    draftIsEmpty: Bool,
    newMessageObserved: Bool
) -> Bool {
    uniqueComposerInCapturedWindow && draftIsEmpty && newMessageObserved
}

func approvalResolutionObserved(pendingRemains: Bool) -> Bool {
    !pendingRemains
}

func sidebarTransitionObserved(before: Bool?, after: Bool?) -> Bool {
    guard let before, let after else { return false }
    return before != after
}

func settingsRouteVisible(_ elements: [ElementInfo]) -> Bool {
    let matches = elements.filter { info in
        let text = normalized(elementText(info))
        return text == "settings"
            && (info.role == (kAXWindowRole as String)
                || info.role == "AXHeading"
                || info.role == "AXTab")
    }
    return !matches.isEmpty
}

func workspaceSurfaceVisible(
    in query: NeutralAXQuery,
    label: String
) -> Bool {
    let expected = normalized(label)
    func named(_ index: Int, _ labels: Set<String>) -> Bool {
        let node = query.nodes[index]
        var visible = query.ownerIsVisible(index)
        // Chromium's tab list can report a 2px layout anchor rather than its
        // children's bounds. Keep this exception scoped to radio tabs inside
        // a visible tab list and its actual, framed header.
        if !visible, node.role == "AXRadioButton", !node.hidden,
           let parent = query.parents[index], query.nodes[parent].role == "AXTabGroup",
           query.ownerIsVisible(parent), let header = query.parents[parent],
           query.ownerIsVisible(header), let headerFrame = query.nodes[header].elementFrame,
           let frame = node.elementFrame, !frame.isEmpty, headerFrame.intersects(frame) {
            visible = true
        }
        return visible && [node.title, node.description].contains { labels.contains(normalized($0)) }
    }
    // Current desktop tabs are radio buttons. Their numeric value is state,
    // not part of their name; transcript text and unselected launch tiles do
    // not establish an open workspace surface.
    if expected == "files", query.nodes.indices.contains(where: {
        named($0, ["hidefiles"]) && query.nodes[$0].role == "AXCheckBox"
            && (query.nodes[$0].selected || query.nodes[$0].value == "1")
    }) { return true }
    var names: Set<String> = [expected]
    if expected == "review" { names.insert("changes") }
    if expected == "browser" { names.insert("newtab") }
    return query.nodes.indices.contains { index in
        let node = query.nodes[index]
        guard named(index, names) else { return false }
        if node.role == "AXWindow" || node.role == "AXHeading" { return true }
        guard ["AXTab", "AXButton", "AXRadioButton"].contains(node.role), node.selected || (node.role == "AXRadioButton" && node.value == "1") else { return false }
        if expected == "browser", named(index, ["newtab"]) {
            return query.nodes.indices.contains { query.nodes[$0].role == "AXComboBox" && named($0, ["searchfilesorenteraurl"]) }
        }
        return true
    }
}

func workspaceSurfaceVisible(_ elements: [ElementInfo], label: String) -> Bool {
    workspaceSurfaceVisible(
        in: NeutralAXQuery(nodes: neutralNodes(from: elements)),
        label: label
    )
}

func workspaceSurfaceTransitionObserved(before: Bool, after: Bool) -> Bool {
    before != after
}

func dispatchControl(
    _ value: String,
    appElement: AXUIElement,
    initial: AXSnapshot,
    applicationElement: AXUIElement? = nil
) throws {
    let pair = value.split(separator: ":", maxSplits: 1).map(String.init)
    guard pair.count == 2 else {
        throw ControlError.failed("Malformed targeted control dispatch.")
    }
    let mode = pair[0]
    let payload = pair[1]
    if mode == "slash" {
        guard payload.hasPrefix("/") else {
            throw ControlError.failed("Invalid targeted slash command.")
        }
        guard payload == "/compact" else {
            throw ControlError.failed("Unsupported targeted slash command.")
        }
        guard
            let composer = composerCandidates(in: initial).first,
            composerDraft(composer).isEmpty
        else {
            throw ControlError.failed("Compact requires an empty visible composer.", "DRAFT_PRESENT")
        }
        let beforeMarkers = compactingMarkerCount(initial.elements)
        guard AXUIElementSetAttributeValue(composer.element, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success,
              boolAttribute(composer.element, kAXFocusedAttribute as CFString) else {
            throw ControlError.failed("Codex could not focus the verified empty composer.", "UNAVAILABLE")
        }
        try typeCommandAndReturn(payload)
        guard waitUntil(timeout: 2.4, operation: {
            let snapshot = captureAXSnapshot(appElement)
            return observedNewMarker(
                before: beforeMarkers,
                after: compactingMarkerCount(snapshot.elements)
            ) ? true : nil
        }) != nil else {
            throw ControlError.failed("Codex did not visibly accept Compact.", "TIMEOUT")
        }
        return
    }
    guard mode == "shortcut" else {
        throw ControlError.failed("Unsupported targeted control mode.")
    }
    switch payload {
    case "accept", "approve":
        guard observeComposer(
            in: initial.elements,
            windowFrame: initial.elements.first?.elementFrame
        )?.pending == true else {
            throw ControlError.failed("No visible eligible approval is pending.")
        }
        if let card = codexApprovalCard(in: initial.query) {
            try pressAccessibilityControl(initial.elements[card.allow].element)
        } else { try pressKey(36) }
        guard waitUntil(timeout: 2.5, operation: { () -> Bool? in
            let snapshot = captureAXSnapshot(
                appElement,
                maximumDepth: maximumCodexWindowTraversalDepth
            )
            guard composerCandidates(in: snapshot).count == 1 else { return nil }
            return approvalResolutionObserved(
                pendingRemains: observeComposer(
                    in: snapshot.elements,
                    windowFrame: snapshot.elements.first?.elementFrame
                )?.pending == true
            ) ? true : nil
        }) != nil else {
            throw ControlError.failed("The visible approval did not resolve.")
        }
    case "reject", "decline":
        guard observeComposer(
            in: initial.elements,
            windowFrame: initial.elements.first?.elementFrame
        )?.pending == true else {
            throw ControlError.failed("No visible eligible approval is pending.")
        }
        if let card = codexApprovalCard(in: initial.query) {
            try pressAccessibilityControl(initial.elements[card.deny].element)
        } else { try pressKey(53) }
        guard waitUntil(timeout: 2.5, operation: { () -> Bool? in
            let snapshot = captureAXSnapshot(
                appElement,
                maximumDepth: maximumCodexWindowTraversalDepth
            )
            guard composerCandidates(in: snapshot).count == 1 else { return nil }
            return approvalResolutionObserved(
                pendingRemains: observeComposer(
                    in: snapshot.elements,
                    windowFrame: snapshot.elements.first?.elementFrame
                )?.pending == true
            ) ? true : nil
        }) != nil else {
            throw ControlError.failed("The visible approval did not resolve.")
        }
    case "send":
        guard
            let composer = composerCandidates(in: initial).first,
            !composerDraft(composer).isEmpty
        else {
            throw ControlError.failed("Send requires a nonempty visible composer draft.", "DRAFT_PRESENT")
        }
        let draft = composerDraft(composer)
        let beforeMessages = visibleDraftMessages(
            initial.elements,
            draft: draft
        )
        guard let composerIndex = uniqueComposerIndex(in: initial.query),
              let send = controlIndex(inComposerRegion: composerIndex, query: initial.query, roles: ["AXButton"], predicate: { normalized($0) == "send" }) else {
            throw ControlError.failed("The verified composer has no unique Send button.", "UNAVAILABLE")
        }
        try pressAccessibilityControl(initial.elements[send].element)
        guard waitUntil(timeout: 1.8, operation: { () -> Bool? in
            let snapshot = captureAXSnapshot(appElement)
            guard
                let after = composerCandidates(in: snapshot.elements).first
            else { return nil }
            return submittedComposerProof(
                uniqueComposerInCapturedWindow: composerCandidates(in: snapshot).count == 1,
                draftIsEmpty: composerDraft(after).isEmpty,
                // Virtualized transcripts can retain the same message count
                // when a repeated prompt is sent. Prove a newly exposed message
                // element instead of requiring the count to grow.
                newMessageObserved: visibleDraftMessages(snapshot.elements, draft: draft).contains { message in
                    !beforeMessages.contains { sameElement($0.element, message.element) }
                }
            ) ? true : nil
        }) != nil else {
            throw ControlError.failed("The visible composer did not submit its draft.", "TIMEOUT")
        }
    case "sidebar":
        guard let before = sidebarVisibleState(initial.elements) else {
            throw ControlError.failed("Codex exposes no unambiguous sidebar control.")
        }
        guard let control = sidebarControlIndex(in: initial.query) else {
            throw ControlError.failed("Codex exposes no unambiguous sidebar control.")
        }
        try pressAccessibilityControl(initial.elements[control].element)
        guard waitUntil(timeout: 1.8, operation: { () -> Bool? in
            let snapshot = captureAXSnapshot(appElement)
            guard
                let after = sidebarVisibleState(snapshot.elements)
            else { return nil }
            return sidebarTransitionObserved(before: before, after: after) ? true : nil
        }) != nil else {
            throw ControlError.failed("The visible sidebar state did not change.", "UNCHANGED")
        }
    case "settings":
        let root = applicationElement ?? appElement
        try pressKey(43, flags: .maskCommand)
        guard waitUntil(timeout: 2.4, operation: {
            let snapshot = captureAXSnapshot(root)
            return settingsRouteVisible(snapshot.elements) ? true : nil
        }) != nil else {
            throw ControlError.failed(
                "Codex did not show a verified Settings view.",
                "TIMEOUT"
            )
        }
    case "review-panel", "browser", "files", "side-chat":
        let root = appElement
        guard let shortcut = workspaceShortcut(payload) else {
            throw ControlError.failed(
                "Unsupported Codex workspace shortcut."
            )
        }
        let before = workspaceSurfaceVisible(
            captureAXSnapshot(root).elements,
            label: shortcut.label
        )
        try pressKey(shortcut.key, flags: shortcut.flags)
        guard waitUntil(timeout: 2.4, operation: {
            let snapshot = captureAXSnapshot(root)
            let after = workspaceSurfaceVisible(
                snapshot.elements,
                label: shortcut.label
            )
            // Files is a toggle. Review, Browser and Side chat open a tab;
            // opening an already selected tab is a successful idempotent action.
            return (payload == "files" ? before != after : after) ? true : nil
        }) != nil else {
            throw ControlError.failed(
                "Codex did not visibly open the \(shortcut.label) surface.",
                "UNCHANGED"
            )
        }
    default: throw ControlError.failed("Unsupported targeted shortcut.")
    }
}

func isAddProjectPickerPresentation(
    _ role: String,
    _ descendantText: String,
    hasOpenPanel: Bool = false
) -> Bool {
    guard role == (kAXSheetRole as String)
        || role == "AXDialog"
        || (role == (kAXWindowRole as String) && hasOpenPanel)
    else { return false }
    let text = normalized(descendantText)
    return text.contains("addnewproject")
        || text.contains("newproject")
        || text.contains("openfolder")
}

func addProjectPickerElements(_ snapshot: AXSnapshot) -> [AXUIElement] {
    addProjectOwnerIndices(in: snapshot.query).map { snapshot.elements[$0].element }
}

func addProjectOwnerBelongsToRetainedWindow(
    ownerIndex: Int,
    retainedWindow: AXUIElement,
    elements: [ElementInfo],
    query: NeutralAXQuery
) -> Bool {
    guard let retainedIndex = elements.indices.first(where: {
        sameElement(elements[$0].element, retainedWindow)
    }) else { return false }
    return addProjectOwnerBelongsToRetainedNode(
        ownerIndex: ownerIndex,
        retainedIndex: retainedIndex,
        query: query
    )
}

func addProjectOwnerBelongsToRetainedNode(
    ownerIndex: Int,
    retainedIndex: Int,
    query: NeutralAXQuery
) -> Bool {
    ownerIndex == retainedIndex || query.isDescendant(ownerIndex, of: retainedIndex)
}

func newOwnedAddProjectPicker(
    before: AXSnapshot,
    after: AXSnapshot,
    retainedWindow: AXUIElement
) -> Int? {
    let beforeOwners = addProjectPickerElements(before)
    let query = after.query
    let afterOwners = addProjectOwnerIndices(in: query)
    guard afterOwners.count == beforeOwners.count + 1 else { return nil }
    let newOwners = afterOwners.filter { ownerIndex in
        !beforeOwners.contains { sameElement($0, after.elements[ownerIndex].element) }
    }
    guard newOwners.count == 1,
          addProjectOwnerBelongsToRetainedWindow(
              ownerIndex: newOwners[0],
              retainedWindow: retainedWindow,
              elements: after.elements,
              query: query
          )
    else { return nil }
    return newOwners[0]
}

func isSkillsRoutePresentation(_ role: String, _ text: String, _ selected: Bool) -> Bool {
    guard normalized(text) == "skills" else { return false }
    return role == "AXHeading"
        || ((role == "AXTab" || role == (kAXButtonRole as String)) && selected)
}

func isSkillsRouteElement(_ info: ElementInfo) -> Bool {
    isSkillsRoutePresentation(
        info.role,
        elementText(info),
        boolAttribute(info.element, kAXSelectedAttribute as CFString)
    )
}

func skillsRouteVisible(in window: AXUIElement) -> Bool {
    let matches = allElements(window).filter(isSkillsRouteElement)
    return matches.count == 1
}

func launchVerifiedRoute(
    _ request: RouteRequest,
    app: NSRunningApplication,
    appElement: AXUIElement
) throws {
    switch request.route {
    case "new-chat":
        let cursor = desktopLogCursor()
        guard let databasePath = request.databasePath,
              isRegularCanonicalSQLiteDatabase(databasePath),
              let databaseIdentity = databaseProvenance(databasePath),
              let existingIds = sqliteThreadIds(databasePath)
        else {
            throw ControlError.failed("Codex state database cannot prove a new chat.")
        }
        let expectedCwd = request.path.map(canonicalPath)
        var components = URLComponents()
        components.scheme = "codex"
        components.host = "threads"
        components.path = "/new"
        if let path = request.path, !path.isEmpty {
            components.queryItems = [URLQueryItem(name: "path", value: path)]
        }
        guard let url = components.url, NSWorkspace.shared.open(url), app.activate() else {
            throw ControlError.failed("Codex could not open a new chat.")
        }
        if waitUntil(timeout: 2.0, operation: {
            verifyCodexNewDraft(app, root: appElement, prompt: "", cwd: request.path) ? true : nil
        }) == true { return }
        guard let witness = waitUntil(timeout: 1.5, operation: {
            freshNewWitness(after: cursor, excluding: existingIds)
        }) else {
            throw ControlError.failed("Codex emitted no unique fresh new-chat witness.")
        }
        let window = try verifyTarget(app, appElement: appElement, witness: witness)
        guard let composer = composerCandidate(in: window), composerDraft(composer).isEmpty,
              sqliteThreadIds(databasePath)?.contains(witness.conversationId) == true,
              expectedCwd.map({ sqliteThreadCwdValue(databasePath, witness.conversationId).map(canonicalPath) == $0 }) ?? true,
              databaseProvenance(databasePath) == databaseIdentity,
              hasCurrentWitness(witness),
              sameElement(window, try uniqueFocusedCodexWindow(appElement)),
              composerCandidates(in: window).count == 1,
              composerDraft(composer) == "",
              databaseProvenance(databasePath) == databaseIdentity,
              expectedCwd.map({ sqliteThreadCwdValue(databasePath, witness.conversationId).map(canonicalPath) == $0 }) ?? true
        else {
            throw ControlError.failed("The new Codex chat did not expose an empty focused composer.")
        }
    case "skills":
        guard let url = URL(string: "codex://skills"),
              NSWorkspace.shared.open(url), app.activate()
        else {
            throw ControlError.failed("Codex could not open Skills.")
        }
        guard waitUntil(timeout: 2.5, operation: { () -> Bool? in
            guard isCodexFrontmost(app), let window = try? uniqueFocusedCodexWindow(appElement) else {
                return nil
            }
            return skillsRouteVisible(in: window) ? true : nil
        }) != nil else {
            throw ControlError.failed("Codex did not show the Skills route in its focused window.")
        }
    default:
        throw ControlError.failed("Unsupported verified Codex route.")
    }
}

func launchVerifiedWorkflow(
    _ request: WorkflowRequest,
    app: NSRunningApplication,
    appElement: AXUIElement
) throws -> DesktopWitness? {
    let expectedCwd = canonicalPath(request.cwd)
    guard isRegularCanonicalSQLiteDatabase(request.databasePath),
          let databaseIdentity = databaseProvenance(request.databasePath),
          let existingIds = sqliteThreadIds(request.databasePath),
          sqliteThreadCwdValue(
              request.databasePath,
              request.sourceThreadId
          ).map(canonicalPath) == expectedCwd,
          let sourceWitness = currentWitness(
              threadId: request.sourceThreadId
          )
    else {
        throw ControlError.failed(
            "The current Codex task cannot prove the requested workflow project.",
            "TARGET_MISMATCH"
        )
    }
    _ = try verifyTarget(
        app,
        appElement: appElement,
        witness: sourceWitness
    )
    if let draft = readCodexDraftMetadata(), !draft.prompt.isEmpty {
        throw ControlError.failed("Clear or send the existing new-chat draft before starting a workflow.", "DRAFT_PRESENT")
    }
    let cursor = desktopLogCursor()
    var components = URLComponents()
    components.scheme = "codex"
    components.host = "threads"
    components.path = "/new"
    components.queryItems = [
        URLQueryItem(name: "prompt", value: request.prompt),
        URLQueryItem(name: "path", value: request.cwd),
    ]
    guard let url = components.url, NSWorkspace.shared.open(url), app.activate() else {
        throw ControlError.failed("Codex could not open the requested workflow task.")
    }
    if waitUntil(timeout: 2.5, operation: {
        verifyCodexNewDraft(app, root: appElement, prompt: request.prompt, cwd: request.cwd) ? true : nil
    }) == true { return nil }
    guard let witness = waitUntil(timeout: 1.0, operation: {
        freshNewWitness(after: cursor, excluding: existingIds)
    }) else {
        throw ControlError.failed("Codex emitted no unique fresh workflow task witness.")
    }
    guard let observedCwd = waitUntil(timeout: 2.0, operation: { () -> String? in
        guard let cwd = sqliteThreadCwdValue(request.databasePath, witness.conversationId),
              canonicalPath(cwd) == expectedCwd
        else { return nil }
        return cwd
    }) else {
        throw ControlError.failed("The witnessed workflow task has no matching canonical project path.")
    }
    let window = try verifyTarget(app, appElement: appElement, witness: witness)
    guard composerCandidates(in: window).count == 1,
          let composer = composerCandidate(in: window),
          composerDraft(composer) == request.prompt else {
        throw ControlError.failed("The witnessed workflow task has no matching unsubmitted draft.")
    }
    guard sqliteThreadCwdValue(request.databasePath, witness.conversationId) == observedCwd,
          canonicalPath(observedCwd) == expectedCwd,
          databaseProvenance(request.databasePath) == databaseIdentity,
          hasCurrentWitness(witness),
          sameElement(window, try uniqueFocusedCodexWindow(appElement)),
          composerCandidates(in: window).count == 1,
          let recheckedComposer = composerCandidate(in: window),
          sameElement(composer.element, recheckedComposer.element),
          composerDraft(recheckedComposer) == request.prompt,
          validatedWorkflowProof(WorkflowProofState(
              uniqueFreshWitness: hasCurrentWitness(witness),
              taskIdWasNew: !existingIds.contains(witness.conversationId),
              databaseIdentityStable: databaseProvenance(request.databasePath) == databaseIdentity,
              canonicalCwdMatches: sqliteThreadCwdValue(request.databasePath, witness.conversationId).map(canonicalPath) == expectedCwd,
              focusedWindowStable: sameElement(window, try uniqueFocusedCodexWindow(appElement)),
              uniqueComposer: composerCandidates(in: window).count == 1 && sameElement(composer.element, recheckedComposer.element),
              draftMatches: composerDraft(recheckedComposer) == request.prompt
          ))
    else {
        throw ControlError.failed("The workflow proof changed before confirmation.")
    }
    return witness
}
