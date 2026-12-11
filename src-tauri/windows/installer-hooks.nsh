!macro NSIS_HOOK_POSTINSTALL
  ; ashPad per-user Explorer commands. No elevation is required.
  ; NOTE: These are legacy (classic) context-menu verbs. On Windows 11 they appear
  ; under "Show more options" (Shift+F10). Placement in the modern top-level menu
  ; requires a packaged IExplorerCommand handler (sparse/MSIX), not registry verbs.

  ; --- Files: "Edit in ashPad" -------------------------------------------------
  WriteRegStr HKCU "Software\Classes\*\shell\ashPad" "" "Edit in ashPad"
  WriteRegStr HKCU "Software\Classes\*\shell\ashPad" "Icon" '"$INSTDIR\ashpad.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\ashPad" "MultiSelectModel" "Player"
  ; Show right below the default openers, before the shell extensions.
  WriteRegStr HKCU "Software\Classes\*\shell\ashPad" "Position" "Top"
  WriteRegStr HKCU "Software\Classes\*\shell\ashPad\command" "" '"$INSTDIR\ashpad.exe" "%1"'

  ; --- Folder: "Open Folder in ashPad" ----------------------------------------
  WriteRegStr HKCU "Software\Classes\Directory\shell\ashPad" "" "Open Folder in ashPad"
  WriteRegStr HKCU "Software\Classes\Directory\shell\ashPad" "Icon" '"$INSTDIR\ashpad.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\ashPad\command" "" '"$INSTDIR\ashpad.exe" "%1"'

  ; Right-clicking empty space inside a folder opens that folder in ashPad.
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\ashPad" "" "Open Folder in ashPad"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\ashPad" "Icon" '"$INSTDIR\ashpad.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\ashPad\command" "" '"$INSTDIR\ashpad.exe" "%V"'

  ; Let Explorer refresh its association and context-menu cache.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\*\shell\ashPad"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\ashPad"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\ashPad"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
