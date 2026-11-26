// kcal.app: a native macOS window around the kcal journal.
//
// It starts the bundled Python server in the background (or reuses one that is
// already running), shows the journal in a WebKit view, and stops the server it
// started when you quit. Built by tools/build-mac-app.sh.

import Cocoa
import UniformTypeIdentifiers
import WebKit

let port = 8642
let base = URL(string: "http://127.0.0.1:\(port)/")!
let info = Bundle.main.infoDictionary ?? [:]
let projectDir = info["KcalProjectDir"] as? String ?? ""
let buildPython = info["KcalPython"] as? String ?? ""
let logURL = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Logs/kcal.log")

// The page's paper colour, so the title bar and the first frame blend in.
let paperLight = NSColor(srgbRed: 0xf3 / 255, green: 0xec / 255, blue: 0xe0 / 255, alpha: 1)
let paperDark = NSColor(srgbRed: 0x14 / 255, green: 0x12 / 255, blue: 0x10 / 255, alpha: 1)
let paper = NSColor(name: nil) { appearance in
    appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? paperDark : paperLight
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate,
    WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler
{
    var window: NSWindow!
    var webView: WKWebView!
    var server: Process?        // only set when this app started the server
    var terminating = false

    // ── launch ──────────────────────────────────────────────────────

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        buildWindow()
        NSApp.activate(ignoringOtherApps: true)

        ping { running in
            if running { return self.loadJournal() }   // e.g. started from kcal.command
            self.startServer()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    func buildWindow() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "kcal")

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

    func loadJournal() {
        webView.load(URLRequest(url: base))
    }

    // ── server ──────────────────────────────────────────────────────

    func ping(_ done: @escaping (Bool) -> Void) {
        var req = URLRequest(url: base.appendingPathComponent("api/state"))
        req.timeoutInterval = 1
        URLSession(configuration: .ephemeral).dataTask(with: req) { _, resp, _ in
            let ok = (resp as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.async { done(ok) }
        }.resume()
    }

    func startServer() {
        let fm = FileManager.default
        guard fm.fileExists(atPath: projectDir + "/server.py") else {
            return fail("Can't find the kcal project at:\n\(projectDir)\n\n"
                + "If you moved it, run tools/build-mac-app.sh again from the new location.")
        }
        let candidates = [buildPython,
                          "/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
                          "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]
        guard let python = candidates.first(where: { !$0.isEmpty && fm.isExecutableFile(atPath: $0) }) else {
            return fail("Python 3 is required. Install it from python.org, then open kcal again.")
        }

        try? fm.createDirectory(at: logURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !fm.fileExists(atPath: logURL.path) { fm.createFile(atPath: logURL.path, contents: nil) }
        let log = try? FileHandle(forWritingTo: logURL)
        log?.seekToEndOfFile()

        let p = Process()
        p.executableURL = URL(fileURLWithPath: python)
        p.arguments = ["server.py", "--no-browser", "--port", "\(port)",
                       "--parent-pid", "\(getpid())"]   // the server exits if this app dies
        p.currentDirectoryURL = URL(fileURLWithPath: projectDir)
        var env = ProcessInfo.processInfo.environment
        env["PYTHONUNBUFFERED"] = "1"
        p.environment = env
        p.standardOutput = log ?? FileHandle.nullDevice
        p.standardError = log ?? FileHandle.nullDevice
        do { try p.run() } catch {
            return fail("The kcal server didn't start:\n\(error.localizedDescription)")
        }
        server = p
        waitForServer(triesLeft: 60)
    }

    func waitForServer(triesLeft: Int) {
        ping { ok in
            if ok { return self.loadJournal() }
            if triesLeft <= 0 || !(self.server?.isRunning ?? false) {
                return self.fail("The kcal server didn't start. Details are in:\n\(logURL.path)")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                self.waitForServer(triesLeft: triesLeft - 1)
            }
        }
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

    // ── quitting: save the last edit, then stop our server ─────────

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        NSApp.terminate(nil)
        return false
    }

    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
        if terminating || webView.url == nil { return .terminateNow }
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

    func applicationWillTerminate(_ note: Notification) {
        if let p = server, p.isRunning { p.terminate() }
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
        default:
            break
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
        let local = ["127.0.0.1", "localhost"].contains(url.host ?? "")
            || ["about", "blob", "data"].contains(url.scheme ?? "")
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
        NSWorkspace.shared.open(URL(fileURLWithPath: projectDir).appendingPathComponent("data"))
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
            item("Show Server Log", #selector(openLog(_:)), target: self),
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
