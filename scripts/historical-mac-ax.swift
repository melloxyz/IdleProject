// Hosted disposable macOS runner only. Never request new TCC permissions.
import AppKit
import ApplicationServices

let args = CommandLine.arguments
let env = ProcessInfo.processInfo.environment
let workflow = env["GITHUB_WORKFLOW"]
let event = env["GITHUB_EVENT_NAME"]
let ref = env["GITHUB_REF"] ?? ""
let pilot = workflow == "Historical macOS storage feasibility" && event == "pull_request"
    && env["GITHUB_HEAD_REF"] == "feat/as4-distribution-security"
let build = workflow == "Build distribution" && event == "workflow_dispatch"
    && ref == "refs/heads/feat/as4-distribution-security"
let release = workflow == "Release" && (event == "push" || event == "workflow_dispatch")
    && ref.range(of: #"^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$"#, options: .regularExpression) != nil
guard (pilot || build || release), env["GITHUB_ACTIONS"] == "true",
      env["GITHUB_REPOSITORY"] == "melloxyz/IdleProject",
      env["RUNNER_ENVIRONMENT"] == "github-hosted", args.count >= 2 else { exit(1) }
let trusted = AXIsProcessTrusted()
let canPost = CGPreflightPostEventAccess()
if args[1] == "probe" {
    print("AX_TRUSTED=\(trusted) POST_EVENTS=\(canPost)")
    exit(trusted && canPost ? 0 : 1)
}
guard trusted, canPost, args.count >= 4, let pid = Int32(args[2]) else { exit(1) }
let launchDeadline = Date().addingTimeInterval(10)
while NSRunningApplication(processIdentifier: pid)?.isFinishedLaunching != true && Date() < launchDeadline {
    RunLoop.current.run(until: Date().addingTimeInterval(0.1))
}
guard let app = NSRunningApplication(processIdentifier: pid),
      app.executableURL?.resolvingSymlinksInPath().path == args[3] else { exit(1) }
if args[1] == "quit" {
    exit(app.terminate() ? 0 : 1)
}

let root = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(root, 2)
_ = AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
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
let account = ["AS4 Fixture A", "AS4 Fixture B", "AS4 Fixture C"].contains(args[5]) && args[4] == "AXButton"
// Chromium exposes buttons with aria-haspopup=menu as AXPopUpButton on macOS.
let roles = account ? ["AXPopUpButton", "AXMenuButton", "AXButton"] : args[4].components(separatedBy: "|")
let targets = args[5].components(separatedBy: "|")
func key(_ code: CGKeyCode, flags: CGEventFlags = []) {
    for down in [true, false] {
        guard app.isActive, let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
            else { exit(1) }
        event.flags = flags
        event.post(tap: .cghidEventTap)
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
}

func descendants(_ start: AXUIElement) -> [AXUIElement] {
    var nodes = [start]
    var i = 0
    while i < nodes.count {
        guard nodes.count < 3000 else { exit(1) }
        nodes += get(nodes[i], "AXChildren") as? [AXUIElement] ?? []
        i += 1
    }
    return nodes
}

func press(_ buttons: [AXUIElement]) {
    guard app.isActive, buttons.count == 1, get(buttons[0], "AXEnabled") as? Bool == true,
          AXUIElementPerformAction(buttons[0], "AXPress" as CFString) == .success else { exit(1) }
}

func nativeDialog() {
    let end = Date().addingTimeInterval(20)
    var state = 0
    while Date() < end {
        Thread.sleep(forTimeInterval: 0.25)
        guard app.isActive, let windows = get(root, "AXWindows") as? [AXUIElement] else { continue }
        let sheets = windows.flatMap { descendants($0) }.filter {
            get($0, "AXRole") as? String == "AXSheet" || get($0, "AXSubrole") as? String == "AXDialog"
        }
        guard let sheet = sheets.last else { continue }
        var owner: pid_t = 0
        guard AXUIElementGetPid(sheet, &owner) == .success, owner == pid else { exit(1) }
        let nodes = descendants(sheet)
        func buttons(_ labels: [String]) -> [AXUIElement] {
            nodes.filter { get($0, "AXRole") as? String == "AXButton" && labels.contains(get($0, "AXTitle") as? String ?? "") }
        }
        if action == "picker" {
            guard args.count == 7, args[6].hasSuffix("/fixture/synthetic.idleext") else { exit(1) }
            let open = buttons(["Open", "Abrir"])
            if state == 0 && open.count == 1 && buttons(["Cancel", "Cancelar"]).count == 1 {
                key(5, flags: [.maskCommand, .maskShift])
                state = 1
            } else if state == 1 {
                let inputs = nodes.filter {
                    get($0, "AXRole") as? String == "AXTextField" && get($0, "AXFocused") as? Bool == true
                }
                guard inputs.count == 1 else { continue }
                guard AXUIElementSetAttributeValue(inputs[0], "AXValue" as CFString, args[6] as CFString) == .success,
                      get(inputs[0], "AXValue") as? String == args[6] else { exit(1) }
                Thread.sleep(forTimeInterval: 0.4)
                key(36)
                state = 2
            } else if state == 2 {
                let expected = URL(fileURLWithPath: args[6]).absoluteString
                let selected = nodes.contains {
                    let url = get($0, "AXURL") as? URL
                    return url?.absoluteString == expected || (get($0, "AXSelected") as? Bool == true &&
                        descendants($0).contains { names($0).contains("synthetic.idleext") })
                }
                if selected && open.count == 1 {
                    press(open)
                    exit(0)
                }
                if nodes.contains(where: { names($0).contains(where: { $0.contains("example.as4-probe") }) }) {
                    exit(0)
                }
            }
            continue
        }
        let texts = nodes.filter { get($0, "AXRole") as? String == "AXStaticText" }.flatMap { names($0) }
        let lines = Set(texts.flatMap { $0.components(separatedBy: .newlines) })
        let accept = buttons(["Confirm", "Confirmar"])
        let cancel = buttons(["Cancel", "Cancelar"])
        guard accept.count == 1, cancel.count == 1, lines.contains("example.as4-probe") else { continue }
        let origin = "https://127.0.0.1:44333"
        if action == "install" {
            guard lines.contains("AS4 synthetic panel"), lines.contains("1.0.0"), lines.contains("Static diagnostic only"),
                  lines.contains("Scope: " + origin) || lines.contains("Escopo: " + origin),
                  lines.contains("Requested permissions: panel.render") || lines.contains("Permissões solicitadas: panel.render"),
                  lines.contains("Publisher identity is not verified. Updates revoke prior consent.") ||
                    lines.contains("A identidade do publicador não foi verificada. Atualizações revogam consentimentos anteriores.")
                  else { continue }
        } else {
            guard args.count == 7, lines.contains(args[5]), lines.contains(args[6]),
                  lines.contains(origin), lines.contains("panel.render"),
                  lines.contains("Allow this extension to display its static text panel for this account?") ||
                    lines.contains("Permitir que esta extensão exiba seu painel de texto estático nesta conta?")
                  else { continue }
        }
        press(action == "cancel" ? cancel : accept)
        exit(0)
    }
    print("AX_DIALOG_TIMEOUT phase=\(state)")
    exit(1)
}

if ["picker", "install", "grant", "cancel"].contains(action) { nativeDialog() }
let deadline = Date().addingTimeInterval(20)
var last: CGRect?
var stable = 0
var buttons = 0
var fields = 0
var menus = 0
var web = 0
var inputSent = false
var observedRoles = Set<String>()
var lastCount = 0
while Date() < deadline {
    RunLoop.current.run(until: Date().addingTimeInterval(0.2))
    guard !app.isTerminated else { exit(1) }
    if !app.isActive {
        app.activate(options: [.activateAllWindows])
        continue
    }
    guard let windows = get(root, "AXWindows") as? [AXUIElement], windows.count == 1,
          let windowRect = nodeRect(windows[0]) else { continue }
    var pending = windows
    var matches: [(AXUIElement, CGRect)] = []
    var panelLabels = Set<String>()
    var visibleLabels = Set<String>()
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
        if (action == "positive" || action == "negative") && roles.contains(role) {
            let labels = names(node)
            panelLabels.formUnion(labels)
            if let rect = nodeRect(node), windowRect.intersects(rect), get(node, "AXHidden") as? Bool != true {
                visibleLabels.formUnion(labels)
            }
        }
        let named = (roles.contains(role) || account) && names(node).contains(where: { targets.contains($0) })
        if named { observedRoles.insert(role) }
        if roles.contains(role), named {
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
    lastCount = matches.count
    if !complete || web == 0 || buttons == 0 {
        last = nil
        stable = 0
        continue
    }
    if action == "positive" || action == "negative" {
        let panel: Set<String> = ["AS4 live panel receipt", "Synthetic capability visible"]
        let empty: Set<String> = ["No supported panel", "Nenhum painel suportado"]
        let positive = panel.isSubset(of: visibleLabels) && empty.isDisjoint(with: panelLabels)
        let negative = panel.isDisjoint(with: panelLabels) && !empty.isDisjoint(with: visibleLabels)
        stable = (action == "positive" ? positive : negative) ? stable + 1 : 0
        if stable == 4 { exit(0) }
        continue
    }
    if action == "absent" {
        stable = matches.isEmpty ? stable + 1 : 0
        if stable >= 3 { exit(0) }
        continue
    }
    if account && matches.count == 2 {
        let triggers = matches.filter { ["AXPopUpButton", "AXMenuButton"].contains(get($0.0, "AXRole") as? String ?? "") }
        if triggers.count == 1 { matches = triggers }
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
    if action == "scope" {
        guard args.count == 8, stable >= 3 else { continue }
        if let value = get(node, "AXValue") as? String, args[6].components(separatedBy: "|").contains(value) { exit(0) }
        if inputSent { continue }
    }
    if inputSent {
        if get(node, "AXValue") as? String == args[6] { exit(0) }
        continue
    }
    guard get(node, "AXEnabled") as? Bool != false else { continue }
    if action == "click", targets.allSatisfy({ $0 == "Confirm" || $0 == "Confirmar" }) {
        _ = AXUIElementSetAttributeValue(node, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        let focusDeadline = Date().addingTimeInterval(2)
        while get(node, "AXFocused") as? Bool != true && app.isActive && Date() < focusDeadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        guard app.isActive, get(node, "AXFocused") as? Bool == true else {
            print("AX_CONFIRM_FOCUS_FAILURE")
            exit(1)
        }
    }
    let point = CGPoint(x: rect.midX, y: rect.midY)
    guard CGDisplayBounds(CGMainDisplayID()).contains(point) else { exit(1) }
    if action == "click", targets.allSatisfy({ $0 == "Confirm" || $0 == "Confirmar" }) {
        var hit: AXUIElement?
        let result = AXUIElementCopyElementAtPosition(root, Float(point.x), Float(point.y), &hit)
        guard result == .success, let hit,
              CFEqual(hit, node) || names(hit).contains(where: { targets.contains($0) }) else {
            print("AX_CONFIRM_HIT_TEST_FAILURE")
            exit(1)
        }
    }
    for kind in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
        guard app.isActive, let event = CGEvent(mouseEventSource: nil, mouseType: kind,
                                               mouseCursorPosition: point, mouseButton: .left) else { exit(1) }
        event.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.06)
    }
    if action == "click" { exit(0) }
    if action == "scope" {
        key(args[7] == "A" ? 126 : 125)
        key(36)
        inputSent = true
        stable = 0
        continue
    }
    guard action == "edit", args.count == 7 else { exit(1) }
    let focusDeadline = Date().addingTimeInterval(2)
    while get(node, "AXFocused") as? Bool != true && app.isActive && Date() < focusDeadline {
        RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    }
    guard app.isActive, get(node, "AXFocused") as? Bool == true,
          get(node, "AXValue") as? String == "" else {
        print("AX_EDIT_FOCUS_FAILURE")
        exit(1)
    }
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
print("AX_STATE active=\(app.isActive) windows=\((get(root, "AXWindows") as? [AXUIElement])?.count ?? -1) targetRoles=\(observedRoles.sorted()) count=\(lastCount)")
print("AX_TIMEOUT web=\(web) buttons=\(buttons) fields=\(fields) menus=\(menus) matches=\(stable) inputSent=\(inputSent)")
exit(1)
