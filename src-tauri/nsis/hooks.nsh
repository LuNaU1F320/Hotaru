; Hotaru NSIS Installer & Uninstaller Hooks
!macro NSIS_HOOK_PREINSTALL
  ; Ensure bundled Node sidecar is not locking files during install or in-app update
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM hotaru-node.exe'
  Sleep 300
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Create Desktop shortcut cleanly on interactive wizard installs
  IfSilent +2
    CreateShortCut "$DESKTOP\Hotaru.lnk" "$INSTDIR\Hotaru.exe" "" "$INSTDIR\Hotaru.exe" 0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Ensure bundled Node sidecar is not locking files during uninstall or update
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM hotaru-node.exe'
  Sleep 300
  ; Preserve Desktop shortcut and user data during silent/passive in-app updates
  IfSilent +5
    Delete "$DESKTOP\Hotaru.lnk"
    MessageBox MB_YESNO|MB_ICONQUESTION "사용자 프로젝트 및 동기화 로컬 데이터(%LOCALAPPDATA%\Hotaru)도 함께 삭제하시겠습니까?" /SD IDNO IDNO +3
      RMDir /r "$LOCALAPPDATA\Hotaru"
      RMDir /r "$LOCALAPPDATA\com.hotaru.app"
!macroend
