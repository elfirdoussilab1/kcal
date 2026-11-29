//go:build windows

package main

import "golang.org/x/sys/windows"

// The handful of Win32 calls kcal.exe needs.
var (
	user32 = windows.NewLazySystemDLL("user32.dll")
	gdi32  = windows.NewLazySystemDLL("gdi32.dll")
	dwmapi = windows.NewLazySystemDLL("dwmapi.dll")
	shell  = windows.NewLazySystemDLL("shell32.dll")

	pRegisterClassExW    = user32.NewProc("RegisterClassExW")
	pCreateWindowExW     = user32.NewProc("CreateWindowExW")
	pDefWindowProcW      = user32.NewProc("DefWindowProcW")
	pDestroyWindow       = user32.NewProc("DestroyWindow")
	pShowWindow          = user32.NewProc("ShowWindow")
	pUpdateWindow        = user32.NewProc("UpdateWindow")
	pGetMessageW         = user32.NewProc("GetMessageW")
	pTranslateMessage    = user32.NewProc("TranslateMessage")
	pDispatchMessageW    = user32.NewProc("DispatchMessageW")
	pPostMessageW        = user32.NewProc("PostMessageW")
	pPostQuitMessage     = user32.NewProc("PostQuitMessage")
	pLoadImageW          = user32.NewProc("LoadImageW")
	pLoadCursorW         = user32.NewProc("LoadCursorW")
	pMessageBoxW         = user32.NewProc("MessageBoxW")
	pFindWindowW         = user32.NewProc("FindWindowW")
	pSetForegroundWindow = user32.NewProc("SetForegroundWindow")
	pSetTimer            = user32.NewProc("SetTimer")
	pGetSystemMetrics    = user32.NewProc("GetSystemMetrics")
	pSetWindowPos        = user32.NewProc("SetWindowPos")
	pGetWindowPlacement  = user32.NewProc("GetWindowPlacement")
	pSetWindowPlacement  = user32.NewProc("SetWindowPlacement")
	pMonitorFromRect     = user32.NewProc("MonitorFromRect")
	pGetDpiForSystem     = user32.NewProc("GetDpiForSystem")
	pGetDpiForWindow     = user32.NewProc("GetDpiForWindow")

	pCreateSolidBrush      = gdi32.NewProc("CreateSolidBrush")
	pDwmSetWindowAttribute = dwmapi.NewProc("DwmSetWindowAttribute")
	pShellExecuteW         = shell.NewProc("ShellExecuteW")
)

const (
	wmDestroy       = 0x0002
	wmMove          = 0x0003
	wmSize          = 0x0005
	wmActivate      = 0x0006
	wmClose         = 0x0010
	wmSettingChange = 0x001A
	wmGetMinMaxInfo = 0x0024
	wmTimer         = 0x0113
	wmAppQuit       = 0x8000 + 1 // WM_APP + 1: the page has saved, close now

	wsOverlappedWindow = 0x00CF0000
	cwUseDefault       = 0x80000000

	swHide          = 0
	swShowMaximized = 3
	swShow          = 5
	swRestore       = 9

	swpNoSize   = 0x0001
	swpNoZOrder = 0x0004

	smCxScreen = 0
	smCyScreen = 1

	imageIcon     = 1
	lrDefaultSize = 0x0040
	lrShared      = 0x8000
	idcArrow      = 32512

	mbIconError   = 0x10
	mbYesNo       = 0x04
	mbIconWarning = 0x30
	idYes         = 6
)

type point struct{ X, Y int32 }

type rect struct{ Left, Top, Right, Bottom int32 }

type msg struct {
	Hwnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      point
	Private uint32
}

type wndClassEx struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     windows.Handle
	hIcon         windows.Handle
	hCursor       windows.Handle
	hbrBackground windows.Handle
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       windows.Handle
}

type minMaxInfo struct {
	PtReserved     point
	PtMaxSize      point
	PtMaxPosition  point
	PtMinTrackSize point
	PtMaxTrackSize point
}

type windowPlacement struct {
	Length           uint32 `json:"-"`
	Flags            uint32 `json:"flags"`
	ShowCmd          uint32 `json:"show"`
	PtMinPosition    point  `json:"min"`
	PtMaxPosition    point  `json:"max"`
	RcNormalPosition rect   `json:"normal"`
}
