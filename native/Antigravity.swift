import AppKit
import ApplicationServices
import Foundation

// Google Antigravity's permission preset is chosen per conversation from a
// popup in the composer. The local server's global preset only feeds the
// popup's "Default" entry, so the popup is the control a user sees and the
// one this drives.
let antigravityBundleIdentifier = "com.google.antigravity"
let antigravitySelectorPrefix = "Agent permissions preset selector, current: "
let antigravityPresetOrder = ["Request Review", "Default", "Auto", "Turbo"]

/// The preset named at the start of a menu item such as
/// "Turbo Run all commands without restrictions.".
func antigravityPresetName(menuItem text: String) -> String? {
    antigravityPresetOrder.first { text == $0 || text.hasPrefix($0 + " ") }
}

/// The offered preset after `current`, in the menu's own order, wrapping.
func nextAntigravityPreset(current: String, offered: [String]) -> String? {
    guard offered.count > 1, let index = offered.firstIndex(of: current) else { return nil }
    return offered[(index + 1) % offered.count]
}

private func antigravityAttribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: AnyObject?
    AXUIElementCopyAttributeValue(element, name as CFString, &value)
    return value
}

private func antigravityText(_ element: AXUIElement) -> String {
    [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute]
        .compactMap { antigravityAttribute(element, $0 as String) as? String }
        .filter { !$0.isEmpty }
        .joined(separator: " ")
}

private func antigravityElements(
    _ root: AXUIElement,
    roles: Set<String>
) -> [(element: AXUIElement, text: String)] {
    var found: [(AXUIElement, String)] = []
    var visited = 0
    func walk(_ element: AXUIElement, _ depth: Int) {
        visited += 1
        guard depth <= 80, visited <= 12_000 else { return }
        if roles.contains(antigravityAttribute(element, kAXRoleAttribute as String) as? String ?? "") {
            found.append((element, antigravityText(element)))
        }
        for child in (antigravityAttribute(element, kAXChildrenAttribute as String) as? [AXUIElement]) ?? [] {
            walk(child, depth + 1)
        }
    }
    walk(root, 0)
    return found
}

private func antigravitySelector(_ app: AXUIElement) throws -> (element: AXUIElement, current: String) {
    let selectors = antigravityElements(app, roles: [kAXPopUpButtonRole as String])
        .filter { $0.text.hasPrefix(antigravitySelectorPrefix) }
    guard selectors.count == 1, let selector = selectors.first else {
        throw ControlError.failed(
            selectors.isEmpty
                ? "Antigravity shows no conversation permission selector."
                : "Antigravity shows more than one permission selector.",
            selectors.isEmpty ? "NO_FOCUS" : "TARGET_MISMATCH"
        )
    }
    return (selector.element, String(selector.text.dropFirst(antigravitySelectorPrefix.count)))
}

private func antigravityWait<T>(_ seconds: Double, _ read: () -> T?) -> T? {
    let deadline = Date().addingTimeInterval(seconds)
    repeat {
        if let value = read() { return value }
        usleep(120_000)
    } while Date() < deadline
    return nil
}

func runAntigravityAction(_ action: String, requested: String?) {
    guard action == "antigravity-permission" else { return }
    func finish(_ ok: Bool, _ current: String?, _ message: String, _ code: String? = nil) -> Never {
        var result = ControlResult(
            ok: ok, action: action, requested: requested, model: current, effort: nil, message: message
        )
        result.reasonCode = code
        emit(result, exitCode: ok ? 0 : 1)
    }
    guard AXIsProcessTrusted() else {
        finish(false, nil, "Accessibility permission is required for the Stream Deck app.", "ACCESSIBILITY")
    }
    guard let running = NSRunningApplication
        .runningApplications(withBundleIdentifier: antigravityBundleIdentifier).first
    else { finish(false, nil, "Antigravity is not running.", "NO_FOCUS") }
    let app = AXUIElementCreateApplication(running.processIdentifier)
    do {
        // Chromium exposes only its menus until accessibility is switched on.
        if (try? antigravitySelector(app)) == nil {
            AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
            AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
            _ = antigravityWait(4) { try? antigravitySelector(app) }
        }
        let selector = try antigravitySelector(app)
        guard requested == "cycle" else {
            finish(true, selector.current, "Antigravity permissions are \(selector.current).")
        }
        guard AXUIElementPerformAction(selector.element, kAXPressAction as CFString) == .success else {
            throw ControlError.failed("Antigravity rejected opening the permission selector.", "UNCHANGED")
        }
        func items() -> [(element: AXUIElement, preset: String)] {
            antigravityElements(app, roles: [kAXMenuItemRole as String]).compactMap { item in
                antigravityPresetName(menuItem: item.text).map { (item.element, $0) }
            }
        }
        func close() { _ = AXUIElementPerformAction(selector.element, kAXPressAction as CFString) }
        guard let offered = antigravityWait(2.5, { () -> [(element: AXUIElement, preset: String)]? in
            let found = items()
            return found.count > 1 ? found : nil
        }) else {
            close()
            throw ControlError.failed("Antigravity's permission menu did not open.", "UNCHANGED")
        }
        guard let wanted = nextAntigravityPreset(current: selector.current, offered: offered.map(\.preset)),
              let item = offered.first(where: { $0.preset == wanted })
        else {
            close()
            throw ControlError.failed(
                "Antigravity does not offer a preset after \(selector.current).", "UNAVAILABLE"
            )
        }
        guard AXUIElementPerformAction(item.element, kAXPressAction as CFString) == .success else {
            close()
            throw ControlError.failed("Antigravity rejected the \(wanted) preset.", "UNCHANGED")
        }
        guard antigravityWait(3, { () -> Bool? in
            (try? antigravitySelector(app))?.current == wanted ? true : nil
        }) != nil else {
            let shown = (try? antigravitySelector(app))?.current ?? "nothing"
            throw ControlError.failed("Antigravity still shows \(shown) after choosing \(wanted).", "UNCHANGED")
        }
        finish(true, wanted, "Antigravity permissions are now \(wanted).")
    } catch let ControlError.failed(message, code) {
        finish(false, nil, message, code)
    } catch {
        finish(false, nil, error.localizedDescription, "UNKNOWN")
    }
}
