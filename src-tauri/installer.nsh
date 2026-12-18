; CyberClock — NSIS installer hooks
;
; Adds a "Start with Windows" checkbox to the installer's Finish page, right
; next to the "Create desktop shortcut" and "Run CyberClock" checkboxes, and
; keeps the HKCU Run entry in sync with it. The registry value name and the
; command mirror exactly what the app's set_startup writes (Settings > General
; > Start with Windows), so the installer and the app manage the SAME entry
; instead of creating duplicates.
;
; The Finish page is the last screen of the wizard, so the Welcome page stays
; first. Tauri includes this file *before* the MUI page declarations, so a
; `Page custom` declared here would become the very first screen of the
; wizard. Tauri 2.13 exposes `NSIS_HOOK_PREFINISHPAGE`, called right before it
; inserts `MUI_PAGE_FINISH`, so the two page callbacks can be defined here and
; the stock template builds the page with them. Older Tauri versions have no
; such hook and needed a vendored template; this project no longer ships one.
;
; The uninstall hooks below also clear the installer's remembered install path
; from both registry hives, so a stale path can never override the install-mode
; choice on a later run.

!ifndef CC_STARTUP_NSH
!define CC_STARTUP_NSH

!include LogicLib.nsh
!include nsDialogs.nsh

; Test harnesses may predefine these registry keys to keep their writes
; isolated. The defaults are the real HKCU Run entry and uninstall record.
!ifndef CC_RUN_KEY
!define CC_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!endif
!ifndef CC_RUN_VALUE
!define CC_RUN_VALUE "CyberClock"
!endif
!ifndef CC_UNINSTALL_KEY
!define CC_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\CyberClock"
!endif

; Keep the header layout unchanged (text left, artwork right) now that a
; branded header bitmap replaces the default NSIS header icon control, which
; rendered the app icon distorted at non-default DPI settings.
!define MUI_HEADERIMAGE_RIGHT

; --- Option state ---
; NSIS variables initialize to 0.
; CcStartupDefault  1 = start with Windows by default for this run
; CcStartupState    1 = register the Run entry, 0 = remove it
; CcStartupApplied  1 = the Run entry has already been written
; CcInstalled       1 = the install section ran (installer, not uninstaller)
; CcNoPage          1 = the Finish page was skipped (silent / passive)
; CcPreviousInstall 1 = CyberClock was already installed before this run
; CcRunEntryExisted 1 = a Run entry existed before this run
Var CcStartupCheckbox
Var CcStartupDefault
Var CcStartupState
Var CcStartupApplied
Var CcInstalled
Var CcNoPage
Var CcPreviousInstall
Var CcRunEntryExisted
Var CcExePath

; Localized texts. NSIS language IDs: 1033 = English, 1034 = Spanish,
; 1031 = German, 1036 = French, 1040 = Italian, 1046 = Portuguese (Brazil).
; These match the names listed in tauri.conf.json's nsis.languages.
LangString CC_STARTUP_CHECKBOX 1033 "Start $(^NameDA) automatically when Windows starts"
LangString CC_STARTUP_CHECKBOX 1034 "Iniciar $(^NameDA) automáticamente al iniciar Windows"
LangString CC_STARTUP_CHECKBOX 1031 "Starte $(^NameDA) automatisch, wenn Windows startet"
LangString CC_STARTUP_CHECKBOX 1036 "Lancer $(^NameDA) automatiquement au démarrage de Windows"
LangString CC_STARTUP_CHECKBOX 1040 "Avvia $(^NameDA) automaticamente all'avvio di Windows"
LangString CC_STARTUP_CHECKBOX 1046 "Iniciar o $(^NameDA) automaticamente quando o Windows iniciar"

; --- Language selection dialog ---
; `MUI_LANGDLL_DISPLAY` runs from `.onInit`, after this file is included, and
; reads `MUI_LANGDLL_WINDOWTITLE` and `MUI_LANGDLL_INFO`.
;
; The title is a fixed literal, not a LangString. NSIS resolves `$(Name)` once
; when the installer starts and caches it, so a translated title would lock to
; the language detected at launch and keep that language even after the user
; picks another one in this very dialog. A product name needs no translation,
; so a literal is both correct and immune to that.
;
; LangDLL's dialog reserves a 140x27 text box above the dropdown at y=39, and
; draws its text at the top of that box. A single short line leaves a visible
; gap before the list, which reads as a misaligned label. Two short lines fill
; the box and put the dropdown right below the text, so the second line also
; carries the scope note. The box is 140 dialog units wide, so each line stays
; well under that.
!define MUI_LANGDLL_WINDOWTITLE "CyberClock"

LangString CC_LANGDLL_INFO 1033 "Select the installer language.$\r$\nIt applies to the installer only."
LangString CC_LANGDLL_INFO 1034 "Selecciona el idioma del instalador.$\r$\nSolo se aplica al instalador."
LangString CC_LANGDLL_INFO 1031 "Wählen Sie die Sprache des Installers.$\r$\nSie gilt nur für den Installer."
LangString CC_LANGDLL_INFO 1036 "Choisissez la langue de l'installateur.$\r$\nElle s'applique uniquement à l'installateur."
LangString CC_LANGDLL_INFO 1040 "Scegli la lingua del programma di installazione.$\r$\nVale solo per il programma di installazione."
LangString CC_LANGDLL_INFO 1046 "Selecione o idioma do instalador.$\r$\nAplica-se apenas ao instalador."
!define MUI_LANGDLL_INFO "$(CC_LANGDLL_INFO)"

; Without this, MUI remembers the chosen language under
; `MUI_LANGDLL_REGISTRY_*` and skips the dialog on every later run, including
; the next version. The choice then looks ignored: the user picks Spanish once
; and never sees the dialog again, with no way back except deleting a registry
; value. Always show it so each install, update included, can pick again.
; Updates are unaffected in practice: the updater runs the installer with /P,
; and MUI still skips the dialog for silent runs.
!define MUI_LANGDLL_ALWAYSSHOW

; --- Finish page checkbox ---
; MUI reads `MUI_PAGE_CUSTOMFUNCTION_*` when it inserts a page, so these defines
; have to exist at that moment and not earlier. This whole file is included
; before every page declaration, so a define at file level would be consumed by
; the Welcome page and the checkbox would appear there. Tauri calls
; `NSIS_HOOK_PREFINISHPAGE` immediately before its own `!insertmacro
; MUI_PAGE_FINISH`, which is the only point where the defines reach the Finish
; page and nothing else.
;
; MUI places the "Run" checkbox at 90u and the "Create desktop shortcut"
; checkbox at 110u, so the new one goes right below them at 130u.
!macro NSIS_HOOK_PREFINISHPAGE
  ; Only the two extra callbacks. The stock options above this hook in the
  ; template (NOAUTOCLOSE, SHOWREADME, RUN, PRE) are left untouched.
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW CcFinishPageShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE CcFinishPageLeave
!macroend

Function CcFinishPageShow
  ${NSD_CreateCheckbox} 120u 130u 195u 10u "$(CC_STARTUP_CHECKBOX)"
  Pop $CcStartupCheckbox

  ${If} $CcStartupDefault = 1
    ${NSD_SetState} $CcStartupCheckbox ${BST_CHECKED}
  ${Else}
    ${NSD_SetState} $CcStartupCheckbox ${BST_UNCHECKED}
  ${EndIf}
FunctionEnd

Function CcFinishPageLeave
  ${NSD_GetState} $CcStartupCheckbox $CcStartupState
  Call CcApplyStartup
FunctionEnd

; Writes (or removes) the HKCU Run entry. The value name and the command
; shape are the same as the app's own registration, so both agree.
Function CcApplyStartup
  StrCpy $CcStartupApplied 1
  ${If} $CcStartupState = 1
    WriteRegStr HKCU "${CC_RUN_KEY}" "${CC_RUN_VALUE}" '"$CcExePath" --startup'
  ${Else}
    DeleteRegValue HKCU "${CC_RUN_KEY}" "${CC_RUN_VALUE}"
  ${EndIf}
FunctionEnd

; --- Install / uninstall hooks ---

; Capture the state before the installer touches the registry, so an update
; never overrides a choice the user made inside the app.
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 SHCTX "${CC_UNINSTALL_KEY}" "DisplayVersion"
  ${If} $R0 != ""
    StrCpy $CcPreviousInstall 1
  ${EndIf}

  ReadRegStr $R0 HKCU "${CC_RUN_KEY}" "${CC_RUN_VALUE}"
  ${If} $R0 != ""
    StrCpy $CcRunEntryExisted 1
  ${EndIf}

  StrCpy $CcExePath "$INSTDIR\${MAINBINARYNAME}.exe"
  StrCpy $CcInstalled 1

  ; A fresh install starts with Windows (the app's own default); an update
  ; keeps whatever the user already had.
  ${If} $CcPreviousInstall = 1
    StrCpy $CcStartupDefault $CcRunEntryExisted
  ${Else}
    StrCpy $CcStartupDefault 1
  ${EndIf}
!macroend

; The Finish page is skipped on silent and passive installs (the in-app
; updater runs the installer with /P), so the default is applied there. In
; interactive installs the user's choice is applied when the Finish page is
; left.
!macro NSIS_HOOK_POSTINSTALL
  ; Add/Remove Programs "Comments": the Tauri NSIS template does not write it.
  ; Keep this line in sync with description in package.json.
  WriteRegStr SHCTX "${UNINSTKEY}" "Comments" "Clock, calendar, timers and recorded soundscapes in one lightweight app."
  ${If} ${Silent}
    StrCpy $CcNoPage 1
  ${EndIf}

  ClearErrors
  ${GetOptions} $CMDLINE "/P" $R0
  ${IfNot} ${Errors}
    StrCpy $CcNoPage 1
  ${EndIf}

  ${If} $CcNoPage = 1
    StrCpy $CcStartupState $CcStartupDefault
    Call CcApplyStartup
  ${EndIf}
!macroend

; If the wizard is closed without pressing Finish, the choice is never
; applied, so fall back to the state of the checkbox (it may still be alive
; here) or to the default. The uninstaller shares this script, hence the
; CcInstalled guard.
Function .onGUIEnd
  ${If} $CcInstalled = 1
  ${AndIf} $CcStartupApplied = 0
    System::Call 'user32::IsWindow(i $CcStartupCheckbox) i.r0'
    ${If} $r0 == 0
      StrCpy $CcStartupState $CcStartupDefault
    ${Else}
      ${NSD_GetState} $CcStartupCheckbox $CcStartupState
    ${EndIf}
    Call CcApplyStartup
  ${EndIf}
FunctionEnd

; The uninstaller never leaves a Run entry behind.
!macro NSIS_HOOK_PREUNINSTALL
  ; The old uninstaller can run with /UPDATE during an update; that path must
  ; not clear the user's registration. Only a real uninstall removes it.
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "${CC_RUN_KEY}" "${CC_RUN_VALUE}"
  ${EndIf}
!macroend

; The installer remembers the last install path as the default value of
; ${MANUPRODUCTKEY} so a reinstall lands in the same folder. The template
; clears it only when the uninstaller's "Delete app data" checkbox is ticked
; AND only under the uninstaller's own shell context (SHCTX), so a plain
; uninstall leaves the value behind in both hives. A stale value then
; overrides the install-mode choice on every later run, which is why "only for
; me" could still be forced to Program Files. Clear it in both hives here; the
; /ifempty pass drops the key only when nothing else remains in it. Updates are
; skipped, matching the template, so an update keeps the current folder.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKLM "${MANUPRODUCTKEY}" ""
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" ""
    DeleteRegKey /ifempty HKLM "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
  ${EndIf}
!macroend

!endif ; CC_STARTUP_NSH
