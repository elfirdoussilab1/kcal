// kcal.app: a native macOS window around the kcal journal.
//
// The page is served straight from the project's static/ folder through a
// private kcal:// URL scheme, and the journal is read from and written to
// data/kcal.json by the app itself. No server, no network port.
// Built by tools/build-mac-app.sh.

import Cocoa
import UniformTypeIdentifiers
import WebKit

let info = Bundle.main.infoDictionary ?? [:]
let env = ProcessInfo.processInfo.environment
let projectDir = info["KcalProjectDir"] as? String ?? ""
let staticDir = URL(fileURLWithPath: projectDir).appendingPathComponent("static").standardizedFileURL
// KCAL_DATA_DIR lets a test run use a copy of the journal.
let dataDir = URL(fileURLWithPath: env["KCAL_DATA_DIR"] ?? projectDir + "/data").standardizedFileURL
let dataFile = dataDir.appendingPathComponent("kcal.json")
let home = URL(string: "kcal://app/")!
let logURL = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Logs/kcal.log")

func log(_ line: String) {
    let fm = FileManager.default
    try? fm.createDirectory(at: logURL.deletingLastPathComponent(), withIntermediateDirectories: true)
    if !fm.fileExists(atPath: logURL.path) { fm.createFile(atPath: logURL.path, contents: nil) }
    guard let h = try? FileHandle(forWritingTo: logURL) else { return }
    h.seekToEndOfFile()
    let stamp = ISO8601DateFormatter().string(from: Date())
    h.write("[\(stamp)] \(line)\n".data(using: .utf8)!)
    try? h.close()
}

// The page's paper colour, so the title bar and the first frame blend in.
let paperLight = NSColor(srgbRed: 0xf3 / 255, green: 0xec / 255, blue: 0xe0 / 255, alpha: 1)
let paperDark = NSColor(srgbRed: 0x14 / 255, green: 0x12 / 255, blue: 0x10 / 255, alpha: 1)
let paper = NSColor(name: nil) { appearance in
    appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? paperDark : paperLight
}

// ── the journal file ─────────────────────────────────────────────────

enum Store {
    static func read() throws -> Data? {
        guard FileManager.default.fileExists(atPath: dataFile.path) else { return nil }
        return try Data(contentsOf: dataFile)
    }

    /// Atomic write, with one backup per day taken before that day's first write.
    static func write(_ json: Data) throws {
        guard let obj = try JSONSerialization.jsonObject(with: json) as? [String: Any],
              obj["days"] != nil, obj["ingredients"] != nil else {
            throw NSError(domain: "kcal", code: 1, userInfo: [NSLocalizedDescriptionKey: "unexpected journal shape"])
        }
        let fm = FileManager.default
        try fm.createDirectory(at: dataDir, withIntermediateDirectories: true)
        if fm.fileExists(atPath: dataFile.path) {
            let backups = dataDir.appendingPathComponent("backups")
            try fm.createDirectory(at: backups, withIntermediateDirectories: true)
            let f = DateFormatter()
            f.dateFormat = "yyyy-MM-dd"
            let backup = backups.appendingPathComponent("kcal-\(f.string(from: Date())).json")
            if !fm.fileExists(atPath: backup.path) { try fm.copyItem(at: dataFile, to: backup) }
        }
        try json.write(to: dataFile, options: .atomic)   // exactly what the page sent
    }
}

// ── kcal:// : the page's files and GET /api/state ────────────────────

final class SchemeHandler: NSObject, WKURLSchemeHandler {
    static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css",
                        "json": "application/json", "svg": "image/svg+xml", "png": "image/png",
                        "ico": "image/x-icon", "woff2": "font/woff2"]

    func webView(_ wv: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path == "/api/state" {
            do {
                let state = try Store.read()
                var body = "{\"state\": ".data(using: .utf8)!
                body.append(state ?? "null".data(using: .utf8)!)
                body.append("}".data(using: .utf8)!)
                return respond(task, url, 200, "application/json; charset=utf-8", body)
            } catch {
                log("read failed: \(error.localizedDescription)")
                return respond(task, url, 500, "application/json", "{\"error\": \"read failed\"}".data(using: .utf8)!)
            }
        }
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = staticDir.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(staticDir.path + "/"), let data = try? Data(contentsOf: file) else {
            return respond(task, url, 404, "text/plain", "not found".data(using: .utf8)!)
        }
        let type = SchemeHandler.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        respond(task, url, 200, type.hasPrefix("text/") ? type + "; charset=utf-8" : type, data)
    }

    func webView(_ wv: WKWebView, stop task: WKURLSchemeTask) {}

    func respond(_ task: WKURLSchemeTask, _ url: URL, _ status: Int, _ type: String, _ body: Data) {
        let resp = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                   headerFields: ["Content-Type": type, "Content-Length": "\(body.count)",
                                                  "Cache-Control": "no-store"])!
        task.didReceive(resp)
        task.didReceive(body)
        task.didFinish()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate,
    WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply
{
    var window: NSWindow!
    var webView: WKWebView!
    var terminating = false
    let schemeHandler = SchemeHandler()

    // ── launch ──────────────────────────────────────────────────────

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        guard FileManager.default.fileExists(atPath: staticDir.appendingPathComponent("index.html").path) else {
            return fail("Can't find the kcal project at:\n\(projectDir)\n\n"
                + "If you moved it, run tools/build-mac-app.sh again from the new location.")
        }
        buildWindow()
        NSApp.activate(ignoringOtherApps: true)
        log("kcal started · data: \(dataFile.path)")
        webView.load(URLRequest(url: home))
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    func buildWindow() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "kcal")
        config.userContentController.add(self, name: "kcal")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "store")

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.allowsMagnification = true
        webView.alphaValue = 0

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1180, height: 840),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "kcal"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = paper
        window.minSize = NSSize(width: 380, height: 520)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("kcal.main")   // remembers size and position
        window.makeKeyAndOrderFront(nil)
    }

    func fail(_ message: String) {
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = "kcal"
        alert.informativeText = message
        alert.runModal()
        terminating = true
        NSApp.terminate(nil)
    }

    // ── quitting: save the last edit first ──────────────────────────

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        NSApp.terminate(nil)
        return false
    }

    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
        if terminating || webView == nil || webView.url == nil { return .terminateNow }
        terminating = true
        var replied = false
        let reply = {
            if replied { return }
            replied = true
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        webView.callAsyncJavaScript("if (window.kcalFlush) await window.kcalFlush();",
                                    arguments: [:], in: nil, in: .page) { _ in reply() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: reply)
        return .terminateLater
    }

    // ── saving: the page hands over the whole journal as JSON ──────

    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let json = (message.body as? String)?.data(using: .utf8) else {
            return replyHandler(nil, "expected the journal as a JSON string")
        }
        do {
            try Store.write(json)
            replyHandler(true, nil)
        } catch {
            log("save failed: \(error.localizedDescription)")
            replyHandler(nil, error.localizedDescription)
        }
    }

    // ── messages from the page ─────────────────────────────────────

    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "theme":
            // "light" / "dark" pin the window's look; anything else follows the system.
            switch body["theme"] as? String {
            case "light": window.appearance = NSAppearance(named: .aqua)
            case "dark": window.appearance = NSAppearance(named: .darkAqua)
            default: window.appearance = nil
            }
        case "export":
            let panel = NSSavePanel()
            panel.nameFieldStringValue = body["name"] as? String ?? "kcal-backup.json"
            panel.allowedContentTypes = [.json]
            let data = (body["data"] as? String ?? "").data(using: .utf8) ?? Data()
            panel.beginSheetModal(for: window) { response in
                guard response == .OK, let url = panel.url else { return }
                do { try data.write(to: url, options: .atomic) } catch {
                    NSAlert(error: error).beginSheetModal(for: self.window)
                }
            }
        case "log":
            log("page: \(body["msg"] as? String ?? "")")
            if let js = env["KCAL_EVAL"], (body["msg"] as? String ?? "").hasPrefix("journal loaded") {
                runSelfTest(js)
            }
        default:
            break
        }
    }

    /// Developer check: KCAL_EVAL="<js>" runs that script once the journal has loaded,
    /// logs the result and quits. Used to test a build without touching the real journal.
    func runSelfTest(_ js: String) {
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let v): log("selftest: \(String(describing: v))")
            case .failure(let e): log("selftest failed: \(e)")
            }
            NSApp.terminate(nil)
        }
    }

    // ── web view plumbing ──────────────────────────────────────────

    func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
        if wv.alphaValue < 1 {
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = 0.25
                wv.animator().alphaValue = 1
            }
        }
    }

    func webViewWebContentProcessDidTerminate(_ wv: WKWebView) { wv.reload() }

    // Links that leave the app open in the default browser.
    func webView(_ wv: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let local = ["kcal", "about", "blob", "data"].contains(url.scheme ?? "")
        if local { return decisionHandler(.allow) }
        NSWorkspace.shared.open(url)
        decisionHandler(.cancel)
    }

    func webView(_ wv: WKWebView, createWebViewWith config: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    func webView(_ wv: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = dialog(message)
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ wv: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = dialog(message)
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ wv: WKWebView, runOpenPanelWith params: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = params.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.json]
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    /// First line becomes the bold title, the rest the explanation.
    func dialog(_ message: String) -> NSAlert {
        let alert = NSAlert()
        let parts = message.components(separatedBy: "\n\n")
        alert.messageText = parts[0]
        alert.informativeText = parts.dropFirst().joined(separator: "\n\n")
        alert.addButton(withTitle: "OK")
        return alert
    }

    // ── menus ──────────────────────────────────────────────────────

    @objc func reloadPage(_ sender: Any?) { webView.reload() }
    @objc func zoomIn(_ sender: Any?) { webView.pageZoom = min(webView.pageZoom + 0.1, 2) }
    @objc func zoomOut(_ sender: Any?) { webView.pageZoom = max(webView.pageZoom - 0.1, 0.6) }
    @objc func zoomReset(_ sender: Any?) { webView.pageZoom = 1 }
    @objc func openLog(_ sender: Any?) { NSWorkspace.shared.open(logURL) }
    @objc func openData(_ sender: Any?) {
        NSWorkspace.shared.open(dataDir)
    }

    func buildMenu() {
        let main = NSMenu()

        @discardableResult func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let holder = NSMenuItem()
            let menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            holder.submenu = menu
            main.addItem(holder)
            return menu
        }
        func item(_ title: String, _ action: Selector?, _ key: String = "",
                  _ mods: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
            let it = NSMenuItem(title: title, action: action, keyEquivalent: key)
            it.keyEquivalentModifierMask = mods
            it.target = target
            return it
        }

        submenu("kcal", [
            item("About kcal", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("Hide kcal", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quit kcal", #selector(NSApplication.terminate(_:)), "q"),
        ])
        submenu("File", [
            item("Show Data Folder", #selector(openData(_:)), target: self),
            item("Show Log", #selector(openLog(_:)), target: self),
            .separator(),
            item("Close Window", #selector(NSWindow.performClose(_:)), "w"),
        ])
        // Without these, ⌘C / ⌘V / ⌘Z don't reach text fields in a web view.
        submenu("Edit", [
            item("Undo", Selector(("undo:")), "z"),
            item("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        submenu("View", [
            item("Reload", #selector(reloadPage(_:)), "r", target: self),
            .separator(),
            item("Actual Size", #selector(zoomReset(_:)), "0", target: self),
            item("Zoom In", #selector(zoomIn(_:)), "+", target: self),
            item("Zoom Out", #selector(zoomOut(_:)), "-", target: self),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        let windowMenu = submenu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
        ])
        NSApp.windowsMenu = windowMenu
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
