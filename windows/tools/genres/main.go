// genres builds the Windows resources for kcal.exe (icon, version info and a
// manifest asking for per-monitor DPI awareness), plus kcal.ico for the
// installer. It runs on any OS: go run ./tools/genres -version 1.2.3
package main

import (
	"flag"
	"image"
	_ "image/png"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/tc-hib/winres"
	"github.com/tc-hib/winres/version"
)

func main() {
	iconPath := flag.String("icon", "../assets/icon.png", "1024×1024 PNG app icon")
	ver := flag.String("version", "1.0.0", "app version (x.y.z)")
	syso := flag.String("syso", "rsrc_windows_amd64.syso", "resource object for go build")
	ico := flag.String("ico", "build/kcal.ico", "icon file for the installer")
	flag.Parse()

	f, err := os.Open(*iconPath)
	check(err)
	img, _, err := image.Decode(f)
	check(err)
	f.Close()
	icon, err := winres.NewIconFromResizedImage(img, []int{256, 128, 64, 48, 40, 32, 24, 20, 16})
	check(err)

	rs := winres.ResourceSet{}
	check(rs.SetIcon(winres.ID(1), icon)) // main.go loads the window icon as resource #1

	n := [4]uint16{}
	for i, p := range strings.SplitN(*ver, ".", 4) {
		v, _ := strconv.Atoi(p)
		n[i] = uint16(v)
	}
	vi := version.Info{FileVersion: n, ProductVersion: n}
	check(vi.Set(0, version.ProductName, "kcal"))
	check(vi.Set(0, version.FileDescription, "kcal — calorie journal"))
	check(vi.Set(0, version.ProductVersion, *ver))
	check(vi.Set(0, version.FileVersion, *ver))
	check(vi.Set(0, version.OriginalFilename, "kcal.exe"))
	rs.SetVersionInfo(vi)

	rs.SetManifest(winres.AppManifest{
		Identity:            winres.AssemblyIdentity{Name: "kcal"},
		Compatibility:       winres.Win10AndAbove,
		ExecutionLevel:      winres.AsInvoker,
		DPIAwareness:        winres.DPIPerMonitorV2,
		UseCommonControlsV6: true,
	})

	out, err := os.Create(*syso)
	check(err)
	check(rs.WriteObject(out, winres.ArchAMD64))
	check(out.Close())

	check(os.MkdirAll(filepath.Dir(*ico), 0o755))
	icoFile, err := os.Create(*ico)
	check(err)
	check(icon.SaveICO(icoFile))
	check(icoFile.Close())
}

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
