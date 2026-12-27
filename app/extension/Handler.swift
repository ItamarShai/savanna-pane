// The Safari extension's native half. It opens the app, and relays the panel's requests to the
// app's local chat server, which Safari does not let web content reach directly.
import AppKit
import SafariServices

private let appURL = Bundle.main.bundleURL
    .deletingLastPathComponent()  // PlugIns
    .deletingLastPathComponent()  // Contents
    .deletingLastPathComponent()  // the app (SAFARI_APP.app)
// The name, filled in from brand.json by the build.
private let appName = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "SAFARI_APP"
private let group = Bundle.main.object(forInfoDictionaryKey: "SafariAppGroup") as? String ?? ""

// A short log in the extension's own sandbox (~/Library/Containers/<bundle id>.extension/Data/
// Library/Caches/bridge.log), so a failing connection can be diagnosed from outside. Kept small.
func trace(_ line: String) {
    guard let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
    let url = dir.appendingPathComponent("bridge.log")
    let stamp = ISO8601DateFormatter().string(from: Date())
    let data = Data("\(stamp) \(line)\n".utf8)
    if let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int, size > 200_000 {
        try? FileManager.default.removeItem(at: url)
    }
    if let h = try? FileHandle(forWritingTo: url) {
        h.seekToEndOfFile(); h.write(data); try? h.close()
    } else {
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? data.write(to: url)
    }
}

@objc(SafariWebExtensionHandler)
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        let reply: ([String: Any]) -> Void = { body in
            let out = NSExtensionItem()
            out.userInfo = [SFExtensionMessageKey: body]
            context.completeRequest(returningItems: [out], completionHandler: nil)
        }
        // The panel's frequent checks for chat events would crowd everything else out of the log.
        let path = message["path"] as? String ?? ""
        if !path.hasPrefix("/api/poll") { trace("request \(message["action"] as? String ?? "-") \(path)") }
        switch message["action"] as? String {
        case "api":
            Relay.request(message, reply: reply)
        case "server":
            // Where the running app's server is, so the background script can talk to it directly.
            Relay.withServer(launch: false) { s in reply(s.map { ["port": $0.port, "token": $0.token] } ?? ["error": "not running"]) }
        default:
            // "start" (the toolbar button) and "open" (the panel's button when the app is not
            // running): start the app in the background. It has no window to show.
            Relay.withServer(launch: true) { s in reply(["ok": s != nil, "port": s?.port ?? 0]) }
        }
    }
}

func open(activate: Bool, done: @escaping (Error?) -> Void) {
    let config = NSWorkspace.OpenConfiguration()
    config.activates = activate
    config.addsToRecentItems = false
    // Started for the panel: run in the background, without opening the panel again.
    config.arguments = ["--background"]
    NSWorkspace.shared.openApplication(at: appURL, configuration: config) { _, error in
        if let error { trace("could not open the app: \(error.localizedDescription)") }
        done(error)
    }
}

enum Relay {
    struct Server { let port: Int; let token: String }

    // The app writes its server's port and token here when it starts.
    static func server() -> Server? {
        guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            trace("no group container for \(group)"); return nil
        }
        let file = dir.appendingPathComponent("server.json")
        let data: Data
        do { data = try Data(contentsOf: file) } catch { trace("cannot read \(file.path): \(error.localizedDescription)"); return nil }
        guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let port = j["port"] as? Int, let token = j["token"] as? String else { trace("server.json is not valid"); return nil }
        return Server(port: port, token: token)
    }

    static func alive(_ s: Server, _ done: @escaping (Bool) -> Void) {
        var r = URLRequest(url: URL(string: "http://127.0.0.1:\(s.port)/ui.js")!)
        r.timeoutInterval = 2
        URLSession.shared.dataTask(with: r) { _, resp, error in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if code != 200 { trace("app at port \(s.port) not answering: \(error?.localizedDescription ?? "status \(code)")") }
            done(code == 200)
        }.resume()
    }

    // Finds the running app, or (when launch is true) starts it in the background and waits up to
    // 20 seconds. Background polling passes launch: false, so quitting the app keeps it quit.
    static func withServer(launch: Bool, _ done: @escaping (Server?) -> Void) {
        if let s = server() {
            alive(s) { ok in ok ? done(s) : (launch ? start(done) : done(nil)) }
        } else if launch {
            start(done)
        } else {
            done(nil)
        }
    }

    static func start(_ done: @escaping (Server?) -> Void) {
        open(activate: false) { _ in
            var tries = 0
            func wait() {
                tries += 1
                if let s = server() {
                    alive(s) { ok in
                        if ok { done(s) } else if tries < 40 { DispatchQueue.global().asyncAfter(deadline: .now() + 0.5, execute: wait) } else { done(nil) }
                    }
                } else if tries < 40 {
                    DispatchQueue.global().asyncAfter(deadline: .now() + 0.5, execute: wait)
                } else {
                    done(nil)
                }
            }
            wait()
        }
    }

    static func request(_ m: [String: Any], reply: @escaping ([String: Any]) -> Void) {
        guard let path = m["path"] as? String, path.hasPrefix("/api/") else { return reply(["error": "Bad request."]) }
        let method = (m["method"] as? String) == "POST" ? "POST" : "GET"
        let launch = m["launch"] as? Bool ?? true
        withServer(launch: launch) { s in
            guard let s, let url = URL(string: "http://127.0.0.1:\(s.port)\(path)") else {
                return reply(launch
                    ? ["error": "\(appName) did not start. Open it from your Applications folder.", "code": "NOT_RUNNING"]
                    : ["error": "\(appName) is not running.", "code": "NOT_RUNNING"])
            }
            var r = URLRequest(url: url)
            r.httpMethod = method
            r.timeoutInterval = 60
            r.setValue(s.token, forHTTPHeaderField: "x-chat-token")
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            if method == "POST" {
                let body = m["body"] ?? [String: Any]()
                r.httpBody = (try? JSONSerialization.data(withJSONObject: body)) ?? Data("{}".utf8)
            }
            URLSession.shared.dataTask(with: r) { data, resp, error in
                if let error { trace("\(path) failed: \(error.localizedDescription)"); return reply(["error": error.localizedDescription]) }
                reply(["status": (resp as? HTTPURLResponse)?.statusCode ?? 0, "body": String(data: data ?? Data(), encoding: .utf8) ?? ""])
            }.resume()
        }
    }
}
