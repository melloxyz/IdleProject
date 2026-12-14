// Hosted disposable macOS runner only. Never request new TCC permissions.
import AppKit
import ApplicationServices

let args = CommandLine.arguments
let env = ProcessInfo.processInfo.environment
guard env["GITHUB_WORKFLOW"] == "Historical macOS storage feasibility",
      env["GITHUB_REPOSITORY"] == "melloxyz/IdleProject",
      env["RUNNER_ENVIRONMENT"] == "github-hosted",
      env["GITHUB_HEAD_REF"] == "feat/as4-distribution-security", args.count >= 2 else { exit(1) }
let trusted = AXIsProcessTrusted()
let canPost = CGPreflightPostEventAccess()
if args[1] == "probe" {
    print("AX_TRUSTED=\(trusted) POST_EVENTS=\(canPost)")
    exit(trusted && canPost ? 0 : 1)
}
guard trusted, canPost, args.count >= 4, let pid = Int32(args[2]) else { exit(1) }
let launchDeadline = Date().addingTimeInterval(10)
while NSRunningApplication(processIdentifier: pid)?.isFinishedLaunching != true && Date() < launchDeadline {
    Thread.sleep(forTimeInterval: 0.1)
}
guard let app = NSRunningApplication(processIdentifier: pid),
      app.executableURL?.resolvingSymlinksInPath().path == args[3] else { exit(1) }
if args[1] == "quit" {
    exit(app.terminate() ? 0 : 1)
}

let root = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(root, 2)
func get(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(node, key as CFString, &value)
    return error == .success ? value : nil
}
func nodeRect(_ node: AXUIElement) -> CGRect? {
    guard let origin = get(node, "AXPosition"), let size = get(node, "AXSize"),
          CFGetTypeID(origin) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var point = CGPoint.zero
    var dimensions = CGSize.zero
    guard AXValueGetValue(origin as! AXValue, .cgPoint, &point),
          AXValueGetValue(size as! AXValue, .cgSize, &dimensions),
          dimensions.width > 0 && dimensions.height > 0 else { return nil }
    return CGRect(origin: point, size: dimensions)
}
func names(_ node: AXUIElement) -> [String] {
    var labels = ["AXTitle", "AXDescription", "AXValue"].compactMap { get(node, $0) as? String }
    if let label = get(node, "AXTitleUIElement"), CFGetTypeID(label) == AXUIElementGetTypeID(),
       let text = get(label as! AXUIElement, "AXValue") as? String {
        labels.append(text)
    }
    return labels
}

guard args.count >= 6 else { exit(1) }
let action = args[1]
let roles = args[4].components(separatedBy: "|")
let targets = args[5].components(separatedBy: "|")
let deadline = Date().addingTimeInterval(20)
var last: CGRect?
var stable = 0
var buttons = 0
var fields = 0
var menus = 0
var web = 0
var inputSent = false
while Date() < deadline {
    Thread.sleep(forTimeInterval: 0.2)
    guard !app.isTerminated else { exit(1) }
    if !app.isActive {
        app.activate(options: [.activateAllWindows])
        continue
    }
    guard let windows = get(root, "AXWindows") as? [AXUIElement], windows.count == 1,
          let windowRect = nodeRect(windows[0]) else { continue }
    var pending = windows
    var matches: [(AXUIElement, CGRect)] = []
    var complete = true
    var count = 0
    buttons = 0
    fields = 0
    menus = 0
    web = 0
    while let node = pending.popLast() {
        count += 1
        guard count < 3000, let role = get(node, "AXRole") as? String else {
            complete = false
            break
        }
        if role == "AXWebArea" { web += 1 }
        if role == "AXButton" { buttons += 1 }
        if role == "AXTextField" { fields += 1 }
        if role == "AXMenuItem" { menus += 1 }
        if roles.contains(role), names(node).contains(where: { targets.contains($0) }) {
            if let rect = nodeRect(node), windowRect.contains(CGPoint(x: rect.midX, y: rect.midY)) {
                matches.append((node, rect))
            } else {
                complete = false
            }
        }
        var value: CFTypeRef?
        let err = AXUIElementCopyAttributeValue(node, "AXChildren" as CFString, &value)
        if err == .success, let children = value as? [AXUIElement] {
            pending.append(contentsOf: children)
        } else if err != .attributeUnsupported && err != .noValue {
            complete = false
            break
        }
    }
    if !complete || web == 0 || buttons == 0 {
        last = nil
        stable = 0
        continue
    }
    if action == "absent" {
        stable = matches.isEmpty ? stable + 1 : 0
        if stable >= 3 { exit(0) }
        continue
    }
    if targets.contains("Add account") && matches.count == 2 {
        matches.sort { $0.1.minX < $1.1.minX }
        if matches[1].1.minX - matches[0].1.minX > 100 { matches.removeLast() }
    }
    guard matches.count == 1 else { last = nil; stable = 0; continue }
    let (node, rect) = matches[0]
    stable = last == rect ? stable + 1 : 1
    last = rect
    guard stable >= 2, app.isActive else { continue }
    if action == "present" { exit(0) }
    if inputSent {
        if get(node, "AXValue") as? String == args[6] { exit(0) }
        continue
    }
    guard get(node, "AXEnabled") as? Bool != false else { continue }
    let point = CGPoint(x: rect.midX, y: rect.midY)
    guard CGDisplayBounds(CGMainDisplayID()).contains(point) else { exit(1) }
    for kind in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
        guard app.isActive, let event = CGEvent(mouseEventSource: nil, mouseType: kind,
                                               mouseCursorPosition: point, mouseButton: .left) else { exit(1) }
        event.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.06)
    }
    if action == "click" { exit(0) }
    guard action == "edit", args.count == 7, get(node, "AXFocused") as? Bool == true,
          get(node, "AXValue") as? String == "" else { exit(1) }
    for unit in args[6].utf16 {
        var character = unit
        for down in [true, false] {
            guard app.isActive, let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down) else { exit(1) }
            event.keyboardSetUnicodeString(stringLength: 1, unicodeString: &character)
            event.post(tap: .cghidEventTap)
        }
        Thread.sleep(forTimeInterval: 0.025)
    }
    inputSent = true
}
print("AX_TIMEOUT web=\(web) buttons=\(buttons) fields=\(fields) menus=\(menus) matches=\(stable) inputSent=\(inputSent)")
exit(1)
