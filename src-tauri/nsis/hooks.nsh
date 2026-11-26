; Hotaru NSIS Installer & Uninstaller Hooks
!macro NSIS_HOOK_POSTINSTALL
  ; Create Desktop shortcut cleanly on interactive wizard installs
  IfSilent +2
    CreateShortCut "$DESKTOP\Hotaru.lnk" "$INSTDIR\Hotaru.exe" "" "$INSTDIR\Hotaru.exe" 0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Remove Desktop shortcut if present
  Delete "$DESKTOP\Hotaru.lnk"
  ; Preserve user data in %LOCALAPPDATA%\com.hotaru.app and %LOCALAPPDATA%\Hotaru by default
  ; unless explicitly confirmed during interactive uninstall
  IfSilent +4
    MessageBox MB_YESNO|MB_ICONQUESTION "사용자 프로젝트 및 동기화 로컬 데이터(%LOCALAPPDATA%\Hotaru)도 함께 삭제하시겠습니까?" /SD IDNO IDNO +3
      RMDir /r "$LOCALAPPDATA\Hotaru"
      RMDir /r "$LOCALAPPDATA\com.hotaru.app"
!macroend
