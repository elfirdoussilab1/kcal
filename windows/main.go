//go:build windows

// kcal.exe: the kcal journal as a native Windows app.
//
// The page (static/, embedded in the exe) is shown in a Microsoft Edge WebView2
// window and served from memory under https://kcal.localhost/ — nothing is
// listening on any network port. The journal is saved to %APPDATA%\kcal\kcal.json.
//
// Build with ./build.sh (cross-compiles from macOS or Linux).
package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"mime"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

//go:embed all:static
var staticFS embed.FS

var version = "dev" // set by build.sh

const (
	appOrigin   = "https://kcal.localhost/"
	className   = "kcalWindow" // the installer looks for this to close a running kcal
	webview2URL = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
)

var (
	dataDir   string // %APPDATA%\kcal (or KCAL_DATA_DIR)
	dataFile  string
	stateFile string // window position and theme
	logFile   *os.File

	hwnd     uintptr
	chromium *edge.Chromium
	closing  bool
	settings winSettings
	selftest = len(os.Args) > 1 && os.Args[1] == "--selftest"
	exitCode = 0
)

type winSettings struct {
	Placement *windowPlacement `json:"placement,omitempty"`
	Theme     string           `json:"theme,omitempty"` // "light", "dark" or "" (follow Windows)
}

func init() { runtime.LockOSThread() } // Win32 windows and COM live on one thread

func main() {
	setupPaths()
	defer logFile.Close()
	logf("kcal %s starting · data: %s", version, dataFile)

	// One kcal at a time: a second launch just brings the first window forward.
	if _, err := windows.CreateMutex(nil, false, windows.StringToUTF16Ptr("Local\\kcal-journal")); err == windows.ERROR_ALREADY_EXISTS {
		if w, _, _ := pFindWindowW.Call(uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(className))), 0); w != 0 {
			pShowWindow.Call(w, swRestore)
			pSetForegroundWindow.Call(w)
		}
		return
	}

	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		logf("WebView2 runtime missing (%v)", err)
		if messageBox("kcal needs the Microsoft Edge WebView2 Runtime, which is part of Windows 11 "+
			"and most up-to-date Windows 10 PCs.\n\nDownload it now? (It's free, from Microsoft.) "+
			"Then open kcal again.", mbYesNo|mbIconWarning) == idYes {
			shellOpen(webview2URL)
		}
		return
	}

	_ = windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	loadSettings()
	createWindow()

	chromium = edge.NewChromium()
	chromium.DataPath = filepath.Join(localAppData(), "kcal", "WebView2")
	chromium.MessageCallback = onMessage
	chromium.WebResourceRequestedCallback = onRequest
	if !chromium.Embed(hwnd) {
		messageBox("kcal couldn't start its window (WebView2). Details are in:\n"+filepath.Join(dataDir, "kcal.log"), mbIconError)
		return
	}
	chromium.Resize()
	if c2 := chromium.GetController().GetICoreWebView2Controller2(); c2 != nil {
		_ = c2.PutDefaultBackgroundColor(paperColor())
	}
	if s, err := chromium.GetSettings(); err == nil {
		debug := os.Getenv("KCAL_DEBUG") != ""
		_ = s.PutAreDevToolsEnabled(debug)
		_ = s.PutIsStatusBarEnabled(false)
	}
	chromium.AddWebResourceRequestedFilter(appOrigin+"*", edge.COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)
	chromium.Init(bridgeJS)
	chromium.Navigate(appOrigin)
	chromium.Focus()
	if selftest {
		pSetTimer.Call(hwnd, 2, 30000, 0) // give up after 30 s
	}

	var m msg
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	logf("kcal closed")
	if selftest {
		logFile.Close()
		os.Exit(exitCode)
	}
}

// ── paths, log, settings ───────────────────────────────────────────

func setupPaths() {
	dataDir = os.Getenv("KCAL_DATA_DIR")
	if dataDir == "" {
		dataDir = filepath.Join(os.Getenv("APPDATA"), "kcal")
	}
	_ = os.MkdirAll(dataDir, 0o755)
	dataFile = filepath.Join(dataDir, "kcal.json")
	stateFile = filepath.Join(dataDir, "window.json")
	logFile, _ = os.OpenFile(filepath.Join(dataDir, "kcal.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if logFile != nil {
		log.SetOutput(logFile) // the WebView2 package logs through the standard logger
	} else {
		log.SetOutput(io.Discard)
	}
}

func localAppData() string {
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return d
	}
	return dataDir
}

func logf(format string, args ...interface{}) { log.Printf(format, args...) }

func loadSettings() {
	if b, err := os.ReadFile(stateFile); err == nil {
		_ = json.Unmarshal(b, &settings)
	}
}

func saveSettings() {
	if b, err := json.MarshalIndent(settings, "", " "); err == nil {
		_ = writeAtomic(stateFile, b)
	}
}

// ── the journal file ───────────────────────────────────────────────

func readState() ([]byte, error) {
	b, err := os.ReadFile(dataFile)
	if os.IsNotExist(err) {
		return nil, nil
	}
	return b, err
}

// writeState saves the journal atomically, keeping one backup per day.
func writeState(data []byte) error {
	var probe map[string]json.RawMessage
	if err := json.Unmarshal(data, &probe); err != nil {
		return fmt.Errorf("invalid JSON: %w", err)
	}
	if probe["days"] == nil || probe["ingredients"] == nil {
		return fmt.Errorf("unexpected journal shape")
	}
	if _, err := os.Stat(dataFile); err == nil {
		backups := filepath.Join(dataDir, "backups")
		_ = os.MkdirAll(backups, 0o755)
		backup := filepath.Join(backups, "kcal-"+time.Now().Format("2006-01-02")+".json")
		if _, err := os.Stat(backup); os.IsNotExist(err) {
			if old, err := os.ReadFile(dataFile); err == nil {
				_ = os.WriteFile(backup, old, 0o644)
			}
		}
	}
	return writeAtomic(dataFile, data)
}

func writeAtomic(name string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(name), ".kcal-*.tmp")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return os.Rename(tmp.Name(), name) // replaces the old file on Windows too
}

// ── page ⇄ app ─────────────────────────────────────────────────────

// bridgeJS runs before the page's own scripts. app.js uses window.kcalHost to
// save through the app (like the macOS app) instead of over the network.
const bridgeJS = `(() => {
  const pending = new Map();
  let next = 0;
  const send = (m) => window.chrome.webview.postMessage(JSON.stringify(m));
  window.__kcalReply = (id, err) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    err ? p.reject(new Error(err)) : p.resolve(true);
  };
  window.kcalHost = {
    platform: "windows",
    save: (data) => new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      send({ type: "save", id, data });
    }),
    post: (m) => send(m),
  };
})();`

// selftestJS (kcal.exe --selftest, used by CI): change the goal through the UI,
// let it save through the app, and report what the page shows.
const selftestJS = `(async () => {
  const report = (msg) => window.kcalHost.post({ type: "selftest", msg });
  try {
    document.querySelector("#goalBtn").click();
    document.querySelector("#goalInput").value = "1777";
    document.querySelector("#goalForm").requestSubmit();
    await new Promise((r) => setTimeout(r, 50));
    await window.kcalFlush();
    const saved = document.querySelector("#saveState").textContent;
    const font = getComputedStyle(document.body).fontFamily.split(",")[0];
    report((saved.includes("saved") ? "ok" : "fail") + " | " + location.href + " | " + saved + " | " + font +
      " | goal " + document.querySelector("#goalBtn").textContent);
  } catch (e) {
    report("fail | " + (e && e.stack || e));
  }
})()`

type pageMessage struct {
	Type  string `json:"type"`
	ID    int    `json:"id"`
	Data  string `json:"data"`
	Theme string `json:"theme"`
	Msg   string `json:"msg"`
}

func onMessage(raw string) {
	var m pageMessage
	if json.Unmarshal([]byte(raw), &m) != nil {
		return
	}
	switch m.Type {
	case "save":
		reply := "null"
		if err := writeState([]byte(m.Data)); err != nil {
			logf("save failed: %v", err)
			b, _ := json.Marshal(err.Error())
			reply = string(b)
		}
		chromium.Eval(fmt.Sprintf("window.__kcalReply(%d, %s)", m.ID, reply))
	case "theme":
		settings.Theme = map[string]string{"light": "light", "dark": "dark"}[m.Theme]
		applyTitleBarTheme()
		saveSettings()
	case "log":
		logf("page: %s", m.Msg)
		if selftest && strings.HasPrefix(m.Msg, "journal loaded") {
			chromium.Eval(selftestJS)
		}
	case "selftest":
		logf("selftest: %s", m.Msg)
		if !strings.HasPrefix(m.Msg, "ok") {
			exitCode = 2
		}
		pPostMessageW.Call(hwnd, wmClose, 0, 0)
	case "flushed":
		pPostMessageW.Call(hwnd, wmAppQuit, 0, 0)
	}
}

// onRequest answers every request to https://kcal.localhost/ from memory.
func onRequest(req *edge.ICoreWebView2WebResourceRequest, args *edge.ICoreWebView2WebResourceRequestedEventArgs) {
	uri, err := req.GetUri()
	if err != nil || !strings.HasPrefix(uri, appOrigin) {
		return
	}
	u, err := url.Parse(uri)
	if err != nil {
		return
	}
	status, ctype, body := 200, "", []byte(nil)
	switch p := u.Path; {
	case p == "/api/state":
		state, err := readState()
		if err != nil {
			logf("read failed: %v", err)
			status, ctype, body = 500, "application/json", []byte(`{"error":"read failed"}`)
			break
		}
		if state == nil {
			state = []byte("null")
		}
		ctype = "application/json; charset=utf-8"
		body = append(append([]byte(`{"state": `), state...), '}')
	default:
		if p == "/" || p == "" {
			p = "/index.html"
		}
		b, err := staticFS.ReadFile("static" + path.Clean(p))
		if err != nil {
			status, ctype, body = 404, "text/plain", []byte("not found")
			break
		}
		ctype = mime.TypeByExtension(path.Ext(p))
		if path.Ext(p) == ".js" {
			ctype = "text/javascript; charset=utf-8"
		}
		if ctype == "" {
			ctype = "application/octet-stream"
		}
		body = b
	}
	reason := map[int]string{200: "OK", 404: "Not Found", 500: "Internal Server Error"}[status]
	resp, err := chromium.Environment().CreateWebResourceResponse(body, status, reason,
		"Content-Type: "+ctype+"\r\nCache-Control: no-store")
	if err != nil {
		logf("response for %s failed: %v", uri, err)
		return
	}
	_ = args.PutResponse(resp)
}

// ── window ─────────────────────────────────────────────────────────

func createWindow() {
	var hinst windows.Handle
	_ = windows.GetModuleHandleEx(0, nil, &hinst)

	icon, _, _ := pLoadImageW.Call(uintptr(hinst), 1, imageIcon, 0, 0, lrDefaultSize|lrShared)
	smIcon, _, _ := pLoadImageW.Call(uintptr(hinst), 1, imageIcon, 16, 16, lrShared)
	cursor, _, _ := pLoadCursorW.Call(0, idcArrow)
	c := paperColor()
	brush, _, _ := pCreateSolidBrush.Call(uintptr(c.R) | uintptr(c.G)<<8 | uintptr(c.B)<<16)

	cls := windows.StringToUTF16Ptr(className)
	wc := wndClassEx{
		lpfnWndProc:   windows.NewCallback(wndProc),
		hInstance:     hinst,
		hIcon:         windows.Handle(icon),
		hIconSm:       windows.Handle(smIcon),
		hCursor:       windows.Handle(cursor),
		hbrBackground: windows.Handle(brush),
		lpszClassName: cls,
	}
	wc.cbSize = uint32(unsafe.Sizeof(wc))
	pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	scale := float64(systemDPI()) / 96
	w, h := int(1180*scale), int(840*scale)
	hwnd, _, _ = pCreateWindowExW.Call(0,
		uintptr(unsafe.Pointer(cls)),
		uintptr(unsafe.Pointer(windows.StringToUTF16Ptr("kcal"))),
		wsOverlappedWindow, cwUseDefault, cwUseDefault, uintptr(w), uintptr(h),
		0, 0, uintptr(hinst), 0)

	applyTitleBarTheme()
	show := uintptr(swShow)
	if p := settings.Placement; p != nil && onScreen(&p.RcNormalPosition) {
		p.Length = uint32(unsafe.Sizeof(*p))
		if p.ShowCmd == swShowMaximized {
			show = swShowMaximized
		}
		p.ShowCmd = swHide
		pSetWindowPlacement.Call(hwnd, uintptr(unsafe.Pointer(p)))
	} else {
		centerWindow(w, h)
	}
	pShowWindow.Call(hwnd, show)
	pUpdateWindow.Call(hwnd)
}

func wndProc(h, m, wp, lp uintptr) uintptr {
	switch m {
	case wmSize:
		if chromium != nil {
			chromium.Resize()
		}
		return 0
	case wmMove:
		if chromium != nil {
			_ = chromium.NotifyParentWindowPositionChanged()
		}
		return 0
	case wmActivate:
		if wp&0xffff != 0 && chromium != nil {
			chromium.Focus()
		}
		return 0
	case wmGetMinMaxInfo:
		mmi := (*minMaxInfo)(unsafe.Pointer(lp))
		scale := float64(windowDPI(h)) / 96
		mmi.PtMinTrackSize = point{int32(380 * scale), int32(520 * scale)}
		return 0
	case wmSettingChange:
		applyTitleBarTheme() // Windows switched between light and dark
	case wmClose:
		// Let the page save its last edit first (at most 1.5 s), then close.
		if closing {
			pDestroyWindow.Call(h)
			return 0
		}
		closing = true
		rememberPlacement()
		if chromium != nil {
			chromium.Eval(`(async () => { try { if (window.kcalFlush) await window.kcalFlush(); } finally { window.kcalHost?.post({ type: "flushed" }); } })()`)
			pSetTimer.Call(h, 1, 1500, 0)
			return 0
		}
		pDestroyWindow.Call(h)
		return 0
	case wmTimer:
		if wp == 2 { // self-test timed out
			logf("selftest: timed out")
			exitCode = 3
		}
		pDestroyWindow.Call(h)
		return 0
	case wmAppQuit:
		pDestroyWindow.Call(h)
		return 0
	case wmDestroy:
		pPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(h, m, wp, lp)
	return r
}

func rememberPlacement() {
	var p windowPlacement
	p.Length = uint32(unsafe.Sizeof(p))
	if r, _, _ := pGetWindowPlacement.Call(hwnd, uintptr(unsafe.Pointer(&p))); r != 0 {
		settings.Placement = &p
		saveSettings()
	}
}

func centerWindow(w, h int) {
	sw, _, _ := pGetSystemMetrics.Call(smCxScreen)
	sh, _, _ := pGetSystemMetrics.Call(smCyScreen)
	x, y := (int(sw)-w)/2, (int(sh)-h)/2
	if x < 0 {
		x = 0
	}
	if y < 0 {
		y = 0
	}
	pSetWindowPos.Call(hwnd, 0, uintptr(x), uintptr(y), 0, 0, swpNoSize|swpNoZOrder)
}

func onScreen(r *rect) bool {
	mon, _, _ := pMonitorFromRect.Call(uintptr(unsafe.Pointer(r)), 0 /* MONITOR_DEFAULTTONULL */)
	return mon != 0 && r.Right-r.Left > 200 && r.Bottom-r.Top > 200
}

// ── light & dark ───────────────────────────────────────────────────

func darkMode() bool {
	switch settings.Theme {
	case "dark":
		return true
	case "light":
		return false
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	v, _, err := k.GetIntegerValue("AppsUseLightTheme")
	return err == nil && v == 0
}

// paperColor matches the page background, so nothing flashes white while loading.
func paperColor() edge.COREWEBVIEW2_COLOR {
	if darkMode() {
		return edge.COREWEBVIEW2_COLOR{A: 255, R: 0x14, G: 0x12, B: 0x10}
	}
	return edge.COREWEBVIEW2_COLOR{A: 255, R: 0xf3, G: 0xec, B: 0xe0}
}

func applyTitleBarTheme() {
	if hwnd == 0 {
		return
	}
	var on int32
	if darkMode() {
		on = 1
	}
	// DWMWA_USE_IMMERSIVE_DARK_MODE is 20 on current Windows, 19 on early Windows 10 builds.
	if r, _, _ := pDwmSetWindowAttribute.Call(hwnd, 20, uintptr(unsafe.Pointer(&on)), 4); r != 0 {
		pDwmSetWindowAttribute.Call(hwnd, 19, uintptr(unsafe.Pointer(&on)), 4)
	}
}

// ── small helpers ──────────────────────────────────────────────────

func systemDPI() uint32 {
	if pGetDpiForSystem.Find() == nil {
		if d, _, _ := pGetDpiForSystem.Call(); d > 0 {
			return uint32(d)
		}
	}
	return 96
}

func windowDPI(h uintptr) uint32 {
	if pGetDpiForWindow.Find() == nil {
		if d, _, _ := pGetDpiForWindow.Call(h); d > 0 {
			return uint32(d)
		}
	}
	return systemDPI()
}

func messageBox(text string, flags uintptr) uintptr {
	r, _, _ := pMessageBoxW.Call(hwnd,
		uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(text))),
		uintptr(unsafe.Pointer(windows.StringToUTF16Ptr("kcal"))), flags)
	return r
}

func shellOpen(target string) {
	pShellExecuteW.Call(0,
		uintptr(unsafe.Pointer(windows.StringToUTF16Ptr("open"))),
		uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(target))), 0, 0, swShow)
}
