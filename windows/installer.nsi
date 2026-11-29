; kcal-setup.exe: installs kcal for the current Windows user, no admin rights needed.
; Built by build.sh:  makensis -DVERSION=x.y.z installer.nsi

Unicode true
!include "MUI2.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!define APP "kcal"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\kcal"

Name "${APP}"
OutFile "dist/kcal-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\kcal"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "kcal ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "kcal"
VIAddVersionKey "FileDescription" "kcal setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "kcal"

!define MUI_ICON "build/kcal.ico"
!define MUI_UNICON "build/kcal.ico"
!define MUI_ABORTWARNING

; One click: install, then a finish page that opens kcal.
!define MUI_FINISHPAGE_TITLE "kcal is ready"
!define MUI_FINISHPAGE_TEXT "kcal is installed. You'll find it in the Start menu and on your desktop.$\r$\n$\r$\nYour journal is saved on this PC, in your user folder."
!define MUI_FINISHPAGE_RUN "$INSTDIR\kcal.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open kcal now"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; Ask a running kcal to save and close (used before updating or uninstalling).
!macro CloseKcal
  StrCpy $1 0
  loop:
    FindWindow $0 "kcalWindow"
    StrCmp $0 0 done
    SendMessage $0 ${WM_CLOSE} 0 0
    Sleep 250
    IntOp $1 $1 + 1
    IntCmp $1 20 done loop done
  done:
!macroend

Section "kcal"
  !insertmacro CloseKcal
  SetOutPath "$INSTDIR"
  File "dist/kcal.exe"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  CreateShortcut "$SMPROGRAMS\kcal.lnk" "$INSTDIR\kcal.exe"
  CreateShortcut "$DESKTOP\kcal.lnk" "$INSTDIR\kcal.exe"

  ; Settings → Apps lists kcal so it can be uninstalled like any other app.
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "kcal"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "kcal"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\kcal.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" 12000
SectionEnd

Section "Uninstall"
  !insertmacro CloseKcal
  Delete "$INSTDIR\kcal.exe"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\kcal.lnk"
  Delete "$DESKTOP\kcal.lnk"
  DeleteRegKey HKCU "${UNINST_KEY}"
  RMDir /r "$LOCALAPPDATA\kcal" ; the window's web cache, not the journal

  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
    "Also delete your journal (meals, ingredients and backups)?$\r$\n$\r$\nChoose No to keep it for next time." \
    /SD IDNO IDNO keep
    RMDir /r "$APPDATA\kcal"
  keep:
SectionEnd
