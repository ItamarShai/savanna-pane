// SAFARI_APP: a small Mac app that hosts the engine's chat page in its own window.
// It starts the bundled engine (Node) and shows the page it serves. Setup happens in the page.
import AppKit
import SafariServices
import Security
import WebKit

// The name and repository come from Info.plist, which the build fills in from brand.json.
let appName = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "SAFARI_APP"
let appRepository = Bundle.main.object(forInfoDictionaryKey: "SafariAppRepository") as? String ?? ""
let bundleID = Bundle.main.bundleIdentifier ?? "SAFARI_APP"
let environment = ProcessInfo.processInfo.environment
// Used by the build's own checks: the window stays behind other apps and never takes focus.
let testMode = environment["SAFARI_APP_TEST"] == "1"
// Started by the Safari panel: run the chat server without showing this window.
let startHidden = CommandLine.arguments.contains("--background")
// The chat server's token, from the address the engine prints.
func chatToken(_ chat: URL) -> String? {
    URLComponents(url: chat, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "t" })?.value
}
let appGroup = Bundle.main.object(forInfoDictionaryKey: "SafariAppGroup") as? String ?? ""

// The engine's site permissions (sites.json in its Application Support folder, named by the id in
// brand.json): the menu bar menu shows and switches "Allow all websites".
enum SiteSettings {
    static var url: URL? {
        guard let brand = Bundle.main.resourceURL?.appendingPathComponent("engine/brand.json"),
              let data = try? Data(contentsOf: brand),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = json["id"] as? String, !id.isEmpty else { return nil }
        return FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/\(id)/sites.json")
    }
    static var allowAll: Bool {
        guard let file = url, let data = try? Data(contentsOf: file),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return json["all"] as? Bool == true
    }
}

// Where the Safari extension finds this app's chat server (shared with it through the app group).
enum ServerFile {
    static var url: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?.appendingPathComponent("server.json")
    }
    static func write(_ chat: URL) {
        guard let file = url, let port = chat.port, let token = chatToken(chat),
              let data = try? JSONSerialization.data(withJSONObject: ["port": port, "token": token]) else { return }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: file.path, contents: data, attributes: [.posixPermissions: 0o600])
    }
    static func remove() { if let file = url { try? FileManager.default.removeItem(at: file) } }
}

enum Keychain {
    static func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: bundleID, kSecAttrAccount as String: account]
    }
    static func get(_ account: String) -> String? {
        var q = query(account)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    @discardableResult static func set(_ account: String, _ value: String) -> Bool {
        SecItemDelete(query(account) as CFDictionary)
        var q = query(account)
        q[kSecValueData as String] = Data(value.utf8)
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
    @discardableResult static func delete(_ account: String) -> Bool {
        let s = SecItemDelete(query(account) as CFDictionary)
        return s == errSecSuccess || s == errSecItemNotFound
    }
}

let keyAccount = "anthropic-api-key"

final class Engine {
    private var process: Process?
    private var stdinPipe: Pipe?
    private var buffer = Data()
    private var stopping = false
    private var restarts = 0
    var onURL: ((URL) -> Void)?
    var onFailure: ((String) -> Void)?
    var onAskKey: (() -> Void)?
    var onShowExtension: (() -> Void)?

    func start() {
        stopping = false
        guard let res = Bundle.main.resourceURL else { return }
        let node = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node")
        let script = res.appendingPathComponent("engine/bin/safari-app.js")
        let p = Process()
        p.executableURL = node
        p.arguments = [script.path, "chat", "--no-open", "--app"]
        p.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
        var env = environment
        env["SAFARI_APP_HOST_APP"] = appName
        // The helper that sends real key presses (app/keys/main.swift); see src/keys.js.
        env["SAFARI_APP_KEYS"] = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/\(appName) Keys.app").path
        if let key = Keychain.get(keyAccount), !key.isEmpty { env["ANTHROPIC_API_KEY"] = key }
        p.environment = env
        let out = Pipe(), input = Pipe()
        p.standardOutput = out
        p.standardInput = input
        stdinPipe = input
        buffer = Data()
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            guard !d.isEmpty else { h.readabilityHandler = nil; return }
            DispatchQueue.main.async { self?.read(d) }
        }
        p.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async { self?.ended(proc) }
        }
        do {
            try p.run()
            process = p
        } catch {
            onFailure?("The app could not start its helper: \(error.localizedDescription)")
        }
    }

    private func read(_ d: Data) {
        buffer.append(d)
        while let nl = buffer.firstIndex(of: 10) {
            let line = String(data: buffer.subdata(in: buffer.startIndex..<nl), encoding: .utf8) ?? ""
            buffer.removeSubrange(buffer.startIndex...nl)
            let mark = "Chat is running at "
            if line.hasPrefix(mark), let url = URL(string: String(line.dropFirst(mark.count))) {
                restarts = 0
                onURL?(url)
            }
            if line == "Ask for an API key" { onAskKey?() }
            if line == "Show extension settings" { onShowExtension?() }
        }
    }

    private func ended(_ proc: Process) {
        guard proc === process else { return }
        process = nil
        if stopping { return }
        restarts += 1
        if restarts > 3 { onFailure?("The app's helper keeps stopping. Quit and open the app again."); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.start() }
    }

    func stop() {
        stopping = true
        // Closing stdin tells the engine to shut down; terminate() covers a stuck one.
        try? stdinPipe?.fileHandleForWriting.close()
        process?.terminate()
        process = nil
    }

    func restart() {
        stop()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.start() }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSMenuItemValidation {
    var window: NSWindow!
    var web: WKWebView!
    let engine = Engine()
    var chatURL: URL?
    // Opening the app opens the Safari side panel; this waits for the engine's address.
    var panelWanted = false

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 860)
        // The engine places the Safari window to the right of this width, so keep the two in step.
        let width = min(440, (screen.width * 0.34).rounded())
        let frame = NSRect(x: screen.minX, y: screen.minY, width: width, height: screen.height)
        window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "\(appName)"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.minSize = NSSize(width: 320, height: 420)
        window.isReleasedWhenClosed = false
        window.backgroundColor = NSColor(name: nil) { a in
            a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                ? NSColor(srgbRed: 0x26 / 255, green: 0x26 / 255, blue: 0x24 / 255, alpha: 1)
                : NSColor(srgbRed: 0xfa / 255, green: 0xf9 / 255, blue: 0xf5 / 255, alpha: 1)
        }

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "app")
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.translatesAutoresizingMaskIntoConstraints = false
        let content = NSView()
        content.addSubview(web)
        window.contentView = content
        // Leave the title bar strip free so the window buttons do not sit on the page's header.
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: content.topAnchor, constant: 28),
            web.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: content.trailingAnchor)
        ])
        window.setFrame(frame, display: true)

        engine.onURL = { [weak self] url in
            self?.chatURL = url
            self?.web.load(URLRequest(url: url))
            if !testMode { ServerFile.write(url) }
            if testMode, let path = environment["SAFARI_APP_URL_FILE"] { try? url.absoluteString.write(toFile: path, atomically: true, encoding: .utf8) }
            if self?.panelWanted == true { self?.panelWanted = false; self?.openPanelOrSetup() }
        }
        engine.onFailure = { [weak self] text in self?.fail(text) }
        engine.onAskKey = { [weak self] in self?.askForKey() }
        engine.onShowExtension = { [weak self] in self?.showExtension(nil) }
        engine.start()

        // The window is only for the build's own checks. Everyone else gets the Safari panel, with
        // this app in the menu bar.
        if testMode {
            window.orderBack(nil)
        } else {
            buildStatusItem()
            if !startHidden { panelWanted = true }
            // Tell the engine how the extension stands, for the welcome page's checklist.
            Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.reportExtension() }
        }
    }

    // How Safari sees the extension: missing (not listed, usually because unsigned extensions aren't
    // allowed), off, or on.
    func extensionState(_ done: @escaping (String) -> Void) {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: bundleID + ".extension") { state, error in
            let s = error != nil || state == nil ? "missing" : (state!.isEnabled ? "on" : "off")
            DispatchQueue.main.async { done(s) }
        }
    }
    func reportExtension() {
        guard let chat = chatURL, let port = chat.port, let token = chatToken(chat),
              let url = URL(string: "http://127.0.0.1:\(port)/api/setup") else { return }
        extensionState { s in
            var r = URLRequest(url: url)
            r.httpMethod = "POST"
            r.timeoutInterval = 5
            r.setValue(token, forHTTPHeaderField: "x-chat-token")
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.httpBody = Data("{\"extension\":\"\(s)\"}".utf8)
            URLSession.shared.dataTask(with: r).resume()
        }
    }

    // Opening the app: the panel if the extension is on, otherwise the setup checklist in Safari.
    func openPanelOrSetup() {
        extensionState { [weak self] s in
            if s == "on" { self?.openSafariPanel() } else { self?.openWelcome(nil) }
        }
    }

    // The first-run checklist, a page the engine serves, opened in Safari: it walks through allowing
    // the extension, turning it on and opening the panel, and ticks each step off as it happens.
    @objc func openWelcome(_ sender: Any?) {
        guard let chat = chatURL, let port = chat.port, let url = URL(string: "http://127.0.0.1:\(port)/welcome"),
              let safari = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Safari") else { panelWanted = true; return }
        reportExtension()
        let c = NSWorkspace.OpenConfiguration()
        c.activates = true
        c.addsToRecentItems = false
        NSWorkspace.shared.open([url], withApplicationAt: safari, configuration: c) { _, _ in }
    }

    // Registers the engine's MCP server with Claude Code (`claude mcp add`), so Claude Code sessions
    // can use Safari too.
    @objc func addToClaudeCode(_ sender: Any?) {
        guard let res = Bundle.main.resourceURL else { return }
        let p = Process()
        p.executableURL = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node")
        p.arguments = [res.appendingPathComponent("engine/bin/safari-app.js").path, "install", "--scope", "user"]
        var env = environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        env["PATH"] = ["\(home)/.local/bin", "\(home)/.claude/local", "/opt/homebrew/bin", "/usr/local/bin", env["PATH"] ?? "/usr/bin:/bin"].joined(separator: ":")
        p.environment = env
        let out = Pipe()
        p.standardOutput = out
        p.standardError = out
        p.terminationHandler = { proc in
            let text = String(data: out.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                NSApp.activate(ignoringOtherApps: true)
                let a = NSAlert()
                if proc.terminationStatus == 0 {
                    a.messageText = "Added to Claude Code"
                    a.informativeText = "Start a new Claude Code session and ask it to do something in Safari."
                } else if text.contains("already exists") {
                    a.messageText = "Already in Claude Code"
                    a.informativeText = "Claude Code already has a server named safari. To replace it, run: claude mcp remove safari --scope user, then choose this again."
                } else if text.contains("was not found") {
                    a.messageText = "Claude Code isn't installed"
                    a.informativeText = "Open the side panel in Safari to install it, then choose this again."
                } else {
                    a.messageText = "Couldn't add it to Claude Code"
                    a.informativeText = String(text.suffix(600))
                }
                a.runModal()
            }
        }
        do { try p.run() } catch { fail("Couldn't run the installer: \(error.localizedDescription)") }
    }

    // The app is plumbing for the Safari panel: closing its window keeps it running for the panel.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    // Opening the app again (Dock, Finder, Spotlight) opens the Safari panel, unless this window is
    // already up (during setup, say).
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !testMode { openPanelOrSetup() }
        return false
    }

    var statusItem: NSStatusItem?
    // The menu bar icon: the toolbar button's own picture, drawn by macOS in the menu bar's colors.
    func buildStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let icon = Bundle.main.builtInPlugInsURL?.appendingPathComponent("SafariAppExtension.appex/Contents/Resources/icons/toolbar-38.png")
        if let icon, let image = NSImage(contentsOf: icon) {
            image.size = NSSize(width: 18, height: 18)
            image.isTemplate = true
            item.button?.image = image
        } else {
            item.button?.image = NSImage(systemSymbolName: "sidebar.right", accessibilityDescription: appName)
        }
        item.button?.toolTip = appName
        let menu = NSMenu()
        func add(_ title: String, _ action: Selector) {
            let m = NSMenuItem(title: title, action: action, keyEquivalent: "")
            m.target = self
            menu.addItem(m)
        }
        add("Open Side Panel in Safari", #selector(openSafariPanel(_:)))
        add("Setup Guide…", #selector(openWelcome(_:)))
        menu.addItem(.separator())
        add("Use an API Key…", #selector(askForKey(_:)))
        add("Remove API Key…", #selector(removeKey(_:)))
        add("Allow Screenshots…", #selector(allowScreenshots(_:)))
        add("Allow Real Key Presses…", #selector(allowKeys(_:)))
        add("Allow All Websites", #selector(toggleAllSites(_:)))
        add("Safari Extension Settings…", #selector(showExtension(_:)))
        add("Add to Claude Code…", #selector(addToClaudeCode(_:)))
        add("Report a Problem…", #selector(reportProblem(_:)))
        menu.addItem(.separator())
        add("About \(appName)", #selector(about(_:)))
        add("Quit \(appName)", #selector(quit(_:)))
        item.menu = menu
        statusItem = item
    }
    @objc func about(_ sender: Any?) {
        NSApp.activate(ignoringOtherApps: true)
        NSApp.orderFrontStandardAboutPanel(nil)
    }
    @objc func quit(_ sender: Any?) { NSApp.terminate(nil) }

    // A small dialog, not a window: the key goes to the keychain, and the engine restarts with it.
    @objc func askForKey(_ sender: Any? = nil) {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Use an Anthropic API key"
        a.informativeText = "Claude will use this key instead of your Claude Code sign-in. It is kept in your Mac's keychain."
        let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.placeholderString = "sk-ant-…"
        a.accessoryView = field
        a.addButton(withTitle: "Save")
        a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = field
        guard a.runModal() == .alertFirstButtonReturn else { return }
        let key = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty, key.count < 500 else { return }
        if Keychain.set(keyAccount, key) { engine.restart() } else { fail("The key could not be saved in your keychain.") }
    }

    // Real key presses need Accessibility permission for the key helper. macOS asks, or System
    // Settings opens at the list, where "\(appName) Keys" is switched on.
    @objc func allowKeys(_ sender: Any?) {
        let helper = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/\(appName) Keys.app")
        let c = NSWorkspace.OpenConfiguration()
        c.activates = false
        c.addsToRecentItems = false
        c.createsNewApplicationInstance = true
        c.arguments = ["request"]
        NSWorkspace.shared.openApplication(at: helper, configuration: c) { _, _ in }
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
    }

    // Says what stopped the panel from opening, with a way to fix it.
    func panelProblem(_ code: String) {
        // Setup isn't finished: the checklist in Safari says what's left.
        if code == "NO_EXTENSION" { openWelcome(nil); return }
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Safari did not answer"
        a.informativeText = "Click the \(appName) button in Safari's toolbar on any web page to open the side panel. If Safari seems stuck, quit it and open it again."
        a.runModal()
    }

    // Brings Safari forward (starting it if needed) and has the extension show the side panel in the
    // front tab. If setup is not finished, the extension is off or Safari is not answering, this
    // window opens instead, where setup explains what to do.
    @objc func openSafariPanel(_ sender: Any? = nil) {
        guard let chat = chatURL, let port = chat.port, let token = chatToken(chat),
              let url = URL(string: "http://127.0.0.1:\(port)/api/panel") else { panelWanted = true; return }
        if let safari = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Safari") {
            let c = NSWorkspace.OpenConfiguration()
            c.activates = true
            c.addsToRecentItems = false
            NSWorkspace.shared.openApplication(at: safari, configuration: c) { _, _ in }
        }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.timeoutInterval = 30
        r.setValue(token, forHTTPHeaderField: "x-chat-token")
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.httpBody = Data("{\"wait\":15000}".utf8)
        URLSession.shared.dataTask(with: r) { [weak self] data, _, _ in
            let j = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let ok = j?["ok"] as? Bool == true
            let code = j?["code"] as? String ?? ""
            DispatchQueue.main.async { if !ok { self?.panelProblem(code) } }
        }.resume()
    }

    // "Allow all websites": Claude stops asking before working on a new site. The engine keeps the
    // setting; turning it off brings back the question, and the sites already always allowed stay.
    @objc func toggleAllSites(_ sender: Any?) {
        guard let chat = chatURL, let port = chat.port, let token = chatToken(chat),
              let url = URL(string: "http://127.0.0.1:\(port)/api/site/all") else { return }
        let on = !SiteSettings.allowAll
        if on {
            NSApp.activate(ignoringOtherApps: true)
            let a = NSAlert()
            a.messageText = "Allow Claude on all websites?"
            a.informativeText = "Claude won't ask before reading a site or clicking, typing and filling in forms there. Safari may still ask once per site; to stop that too, set Other Websites to Allow in Safari Settings › Websites › \(appName)."
            a.addButton(withTitle: "Allow All Websites")
            a.addButton(withTitle: "Cancel")
            guard a.runModal() == .alertFirstButtonReturn else { return }
        }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.timeoutInterval = 5
        r.setValue(token, forHTTPHeaderField: "x-chat-token")
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.httpBody = Data("{\"on\":\(on)}".utf8)
        URLSession.shared.dataTask(with: r) { [weak self] _, _, error in
            guard error != nil else { return }
            DispatchQueue.main.async { self?.fail("The setting could not be changed: \(error!.localizedDescription)") }
        }.resume()
    }

    // Opens Safari's settings at this app's extension, where the toolbar button is switched on.
    @objc func showExtension(_ sender: Any?) {
        SFSafariApplication.showPreferencesForExtension(withIdentifier: bundleID + ".extension") { [weak self] error in
            guard let error else { return }
            DispatchQueue.main.async { self?.fail("Safari could not show the extension: \(error.localizedDescription)") }
        }
    }
    func applicationWillTerminate(_ note: Notification) {
        if !testMode { ServerFile.remove() }
        engine.stop()
    }

    func fail(_ text: String) {
        if testMode { FileHandle.standardError.write(Data((text + "\n").utf8)); return }
        let a = NSAlert()
        a.messageText = "\(appName) ran into a problem"
        a.informativeText = text
        a.runModal()
    }

    // The page asks the app to keep an API key. It goes to the keychain, and the engine restarts with it.
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let url = message.frameInfo.request.url, url.host == "127.0.0.1", url.port == chatURL?.port,
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if type == "setKey", let key = body["key"] as? String {
            let trimmed = key.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, trimmed.count < 500 else { return }
            if Keychain.set(keyAccount, trimmed) { engine.restart() } else { fail("The key could not be saved in your keychain.") }
        }
    }

    // Only the local chat page loads here. Every other link opens in the default browser.
    // Test runs only (SAFARI_APP_TEST=1): run a script in the page after it loads, to drive the UI.
    func webView(_ w: WKWebView, didFinish navigation: WKNavigation!) {
        guard testMode, let js = environment["SAFARI_APP_TEST_JS"], !js.isEmpty else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { w.evaluateJavaScript(js, completionHandler: nil) }
    }

    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.host == "127.0.0.1" && url.port == chatURL?.port { return decisionHandler(.allow) }
        if url.scheme == "http" || url.scheme == "https" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "http" || url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }

    // Screenshots need Screen Recording permission. Asking adds the app to the list in System Settings.
    @objc func allowScreenshots(_ sender: Any?) {
        if CGPreflightScreenCaptureAccess() {
            let a = NSAlert()
            a.messageText = "Screenshots are already allowed"
            a.informativeText = "\(appName) has Screen Recording permission."
            a.runModal()
            return
        }
        CGRequestScreenCaptureAccess()
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")!)
    }

    @objc func reportProblem(_ sender: Any?) {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        let os = ProcessInfo.processInfo.operatingSystemVersionString
        guard !appRepository.isEmpty, var c = URLComponents(string: appRepository + "/issues/new") else { return }
        c.queryItems = [
            URLQueryItem(name: "template", value: "bug_report.md"),
            URLQueryItem(name: "body", value: "**What happened**\n\n\n**What you expected**\n\n\n**Steps**\n1. \n\n---\n\(appName) \(version), macOS \(os)\n")
        ]
        if let url = c.url { NSWorkspace.shared.open(url) }
    }

    @objc func removeKey(_ sender: Any?) {
        let a = NSAlert()
        a.messageText = "Remove the saved API key?"
        a.informativeText = "The chat goes back to your Claude sign-in. The key itself stays valid until you delete it in the Anthropic Console."
        a.addButton(withTitle: "Remove")
        a.addButton(withTitle: "Cancel")
        guard a.runModal() == .alertFirstButtonReturn else { return }
        Keychain.delete(keyAccount)
        engine.restart()
    }
    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(removeKey(_:)) { return Keychain.get(keyAccount) != nil }
        if item.action == #selector(toggleAllSites(_:)) { item.state = SiteSettings.allowAll ? .on : .off; return chatURL != nil }
        return true
    }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(), app = NSMenu()
        app.addItem(withTitle: "About \(appName)", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        let panel = NSMenuItem(title: "Open Side Panel in Safari", action: #selector(openSafariPanel(_:)), keyEquivalent: "")
        panel.target = self
        app.addItem(panel)
        let ext = NSMenuItem(title: "Add Toolbar Button to Safari…", action: #selector(showExtension(_:)), keyEquivalent: "")
        ext.target = self
        app.addItem(ext)
        let shots = NSMenuItem(title: "Allow Screenshots…", action: #selector(allowScreenshots(_:)), keyEquivalent: "")
        shots.target = self
        app.addItem(shots)
        let report = NSMenuItem(title: "Report a Problem…", action: #selector(reportProblem(_:)), keyEquivalent: "")
        report.target = self
        app.addItem(report)
        let remove = NSMenuItem(title: "Remove API Key…", action: #selector(removeKey(_:)), keyEquivalent: "")
        remove.target = self
        app.addItem(remove)
        app.addItem(.separator())
        app.addItem(withTitle: "Hide \(appName)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit \(appName)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = app
        main.addItem(appItem)

        let editItem = NSMenuItem(), edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)

        let winItem = NSMenuItem(), win = NSMenu(title: "Window")
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        winItem.submenu = win
        main.addItem(winItem)
        NSApp.mainMenu = main
        NSApp.windowsMenu = win
    }
}

if CommandLine.arguments.contains("--selftest") {
    // Checks keychain storage with a throwaway value, without opening a window.
    let ok = Keychain.set("selftest", "value-123") && Keychain.get("selftest") == "value-123" && Keychain.delete("selftest") && Keychain.get("selftest") == nil
    print(ok ? "keychain ok" : "keychain FAILED")
    exit(ok ? 0 : 1)
}

let application = NSApplication.shared
let delegate = AppDelegate()
application.delegate = delegate
// No Dock icon: the app lives in the menu bar (the build's checks keep a regular app).
application.setActivationPolicy(testMode ? .regular : .accessory)
application.run()
