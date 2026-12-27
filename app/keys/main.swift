// SAFARI_APP Keys: sends real key presses to Safari, for pages that ignore script-made events
// (they check isTrusted). It is a small app of its own so that its Accessibility permission, which
// macOS ties to the program's exact code, survives rebuilds of the main app: it only changes when
// this file does. It posts to Safari's process alone, so nothing else on the Mac gets the keys,
// Safari stays where it is, and the pointer never moves. Safari hands the keys to its front window's
// front tab: the engine checks that this is the tab Claude is working in before calling.
//
//   <helper> check            prints "granted" or "denied"
//   <helper> request          asks macOS for permission (opens System Settings when needed)
//   <helper> events '<json>'  [{"code": 36, "down": true, "flags": ["cmd"], "chars": "\r"}, ...]
// Results go to stdout; the engine runs it with `open --stdout`.
import AppKit
import CoreGraphics

let args = Array(CommandLine.arguments.dropFirst())
func out(_ s: String) { print(s); fflush(stdout) }

switch args.first ?? "" {
case "check":
    out(CGPreflightPostEventAccess() ? "granted" : "denied")
case "request":
    if CGRequestPostEventAccess() { out("granted"); break }
    NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
    out("denied")
case "events":
    guard CGPreflightPostEventAccess() else { out("error: no permission"); exit(1) }
    guard let safari = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Safari").first else { out("error: Safari is not running"); exit(1) }
    guard args.count > 1, let list = (try? JSONSerialization.jsonObject(with: Data(args[1].utf8))) as? [[String: Any]] else { out("error: bad events"); exit(1) }
    let pid = safari.processIdentifier
    let source = CGEventSource(stateID: .hidSystemState)
    for ev in list {
        guard let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(ev["code"] as? Int ?? 0), keyDown: ev["down"] as? Bool ?? true) else { continue }
        var flags: CGEventFlags = []
        for f in ev["flags"] as? [String] ?? [] {
            switch f {
            case "cmd": flags.insert(.maskCommand)
            case "shift": flags.insert(.maskShift)
            case "alt": flags.insert(.maskAlternate)
            case "ctrl": flags.insert(.maskControl)
            default: break
            }
        }
        e.flags = flags
        if let c = ev["chars"] as? String, !c.isEmpty {
            let u = Array(c.utf16)
            e.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u)
        }
        e.postToPid(pid)
        usleep(4000)
    }
    out("sent \(list.count)")
default:
    out("usage: check | request | events <json>")
    exit(2)
}
