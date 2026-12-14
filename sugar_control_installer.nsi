; Sugar Control - NSIS Installer Script
; Build: makensis sugar_control_installer.nsi
; Encoding: UTF-8

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "InstallOptions.nsh"
!include "WinMessages.nsh"

; ===== Configuration =====
!define APP_NAME "Sugar Control"
!define APP_VERSION "1.0.0"
!define APP_PUBLISHER "CASR-Solutions"
!define APP_EXE "Sugar Control.exe"
!define INSTALL_DIR "$PROGRAMFILES64\Sugar Control"
!define UNINSTALLER_NAME "uninstall.exe"
!define APPDATA_DIR "$APPDATA\Sugar Control"

; ===== General Settings =====
Name "${APP_NAME} ${APP_VERSION}"
OutFile "Sugar Control Setup ${APP_VERSION}.exe"
InstallDir "${INSTALL_DIR}"
RequestExecutionLevel admin
ShowInstDetails show

; ===== Modern UI =====
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Executar ${APP_NAME}"
!define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao Assistente de Instalação do ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente instalará o ${APP_NAME} ${APP_VERSION} no seu computador."
!define MUI_UNWELCOMEPAGE_TITLE "Desinstalar ${APP_NAME}"
!define MUI_UNWELCOMEPAGE_TEXT "Este assistente removerá o ${APP_NAME} do seu computador."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "LICENSE.txt"
Page custom InstallTypePageCreate InstallTypePageLeave
!insertmacro MUI_PAGE_DIRECTORY
Page custom DesktopShortcutPageCreate DesktopShortcutPageLeave
Page custom DataPreservationPageCreate DataPreservationPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_WELCOME
!insertmacro MUI_UNPAGE_CONFIRM
Page custom UninstallTypePageCreate UninstallTypePageLeave
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "PortugueseBR"

; ===== Variables =====
Var StartMenuFolder
Var CreateDesktopShortcut
Var DesktopShortcutCheckbox
Var InstallType
Var UninstallType
Var PreviousVersion
Var PreserveDatabase

; Install types
!define INSTALL_TYPE_FRESH 0
!define INSTALL_TYPE_REPAIR 1
!define INSTALL_TYPE_UPDATE 2

; Uninstall types
!define UNINSTALL_TYPE_KEEP_DATA 0
!define UNINSTALL_TYPE_REMOVE_ALL 1

; ===== Helper Functions =====
Function GetInstallType
    Push $0
    ClearErrors
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayVersion"
    StrCpy $PreviousVersion $0
    ${If} $PreviousVersion == ""
        StrCpy $InstallType ${INSTALL_TYPE_FRESH}
    ${ElseIf} $PreviousVersion != "${APP_VERSION}"
        StrCpy $InstallType ${INSTALL_TYPE_UPDATE}
    ${Else}
        StrCpy $InstallType ${INSTALL_TYPE_REPAIR}
    ${EndIf}
    Pop $0
FunctionEnd

; ===== Install Type Page =====
Function InstallTypePageCreate
    !insertmacro MUI_HEADER_TEXT "Tipo de Instalação" "Escolha o tipo de instalação"

    ; Detect install type BEFORE creating controls (GetInstallType uses $0)
    Call GetInstallType

    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateRadioButton} 20 20 100% 12u "Instalação Nova (recomendado para primeira instalação)"
    Pop $R0
    ${NSD_OnClick} $R0 InstallTypeFreshClick

    ${NSD_CreateRadioButton} 20 50 100% 12u "Reparar Instalação Existente (mantém configurações e dados)"
    Pop $R1
    ${NSD_OnClick} $R1 InstallTypeRepairClick

    ${NSD_CreateRadioButton} 20 80 100% 12u "Atualizar Versão Existente (mantém configurações e dados)"
    Pop $R2
    ${NSD_OnClick} $R2 InstallTypeUpdateClick

    ; Select default based on detection
    ${Switch} $InstallType
        ${Case} ${INSTALL_TYPE_FRESH}
            ${NSD_Check} $R0
        ${Case} ${INSTALL_TYPE_REPAIR}
            ${NSD_Check} $R1
        ${Case} ${INSTALL_TYPE_UPDATE}
            ${NSD_Check} $R2
    ${EndSwitch}

    nsDialogs::Show
FunctionEnd

Function InstallTypeFreshClick
    StrCpy $InstallType ${INSTALL_TYPE_FRESH}
FunctionEnd

Function InstallTypeRepairClick
    StrCpy $InstallType ${INSTALL_TYPE_REPAIR}
FunctionEnd

Function InstallTypeUpdateClick
    StrCpy $InstallType ${INSTALL_TYPE_UPDATE}
FunctionEnd

Function InstallTypePageLeave
    ${Switch} $InstallType
        ${Case} ${INSTALL_TYPE_FRESH}
            ; Fresh install - use default directory
            StrCpy $INSTDIR "${INSTALL_DIR}"
        ${Case} ${INSTALL_TYPE_REPAIR}
            ; Repair - read existing install dir (fallback to default if empty)
            ReadRegStr $0 HKLM "Software\${APP_NAME}" "Install_Dir"
            ${If} $0 != ""
                StrCpy $INSTDIR $0
            ${Else}
                StrCpy $INSTDIR "${INSTALL_DIR}"
            ${EndIf}
        ${Case} ${INSTALL_TYPE_UPDATE}
            ; Update - read existing install dir (fallback to default if empty)
            ReadRegStr $0 HKLM "Software\${APP_NAME}" "Install_Dir"
            ${If} $0 != ""
                StrCpy $INSTDIR $0
            ${Else}
                StrCpy $INSTDIR "${INSTALL_DIR}"
            ${EndIf}
        ${Default}
            StrCpy $INSTDIR "${INSTALL_DIR}"
    ${EndSwitch}
FunctionEnd

; ===== Uninstall Type Page =====
Function UninstallTypePageCreate
    !insertmacro MUI_HEADER_TEXT "Tipo de Desinstalação" "Escolha o que remover"
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateRadioButton} 20 20 100% 12u "Remover apenas o programa (manter dados e configurações em %APPDATA%)"
    Pop $0
    ${NSD_OnClick} $0 UninstallKeepDataClick

    ${NSD_CreateRadioButton} 20 50 100% 12u "Remover tudo (programa + dados + configurações + banco de dados)"
    Pop $1
    ${NSD_OnClick} $1 UninstallRemoveAllClick

    ${NSD_Check} $0
    StrCpy $UninstallType ${UNINSTALL_TYPE_KEEP_DATA}

    nsDialogs::Show
FunctionEnd

Function UninstallKeepDataClick
    StrCpy $UninstallType ${UNINSTALL_TYPE_KEEP_DATA}
FunctionEnd

Function UninstallRemoveAllClick
    StrCpy $UninstallType ${UNINSTALL_TYPE_REMOVE_ALL}
FunctionEnd

Function UninstallTypePageLeave
FunctionEnd

; ===== Install =====
Section "MainSection" SEC01
    SetShellVarContext all
    SetOutPath "$INSTDIR"

    ${Switch} $InstallType
        ${Case} ${INSTALL_TYPE_FRESH}
            File "${APP_EXE}"
            File "icon.ico"
        ${Case} ${INSTALL_TYPE_REPAIR}
            ; Always replace exe and icon for repair
            File "${APP_EXE}"
            File "icon.ico"
        ${Case} ${INSTALL_TYPE_UPDATE}
            File "${APP_EXE}"
            File "icon.ico"
    ${EndSwitch}

    ; Create uninstaller
    WriteUninstaller "$INSTDIR\${UNINSTALLER_NAME}"

    ; Registry for uninstall
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayName" "${APP_NAME}"
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "Publisher" "${APP_PUBLISHER}"
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "UninstallString" '"$INSTDIR\${UNINSTALLER_NAME}"'
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "InstallLocation" "$INSTDIR"
    WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "NoModify" 0
    WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "NoRepair" 0

    ; Install dir registry
    WriteRegStr HKLM "Software\${APP_NAME}" "Install_Dir" "$INSTDIR"

    ; Database preservation for updates
    ${If} $InstallType == ${INSTALL_TYPE_UPDATE}
        ${AndIf} $PreserveDatabase == 0
        CreateDirectory "${APPDATA_DIR}\backups"
        CopyFiles /SILENT "${APPDATA_DIR}\glucemia.db" "${APPDATA_DIR}\backups\glucemia_pre_update.db"
        Delete "${APPDATA_DIR}\glucemia.db"
        Delete "${APPDATA_DIR}\glucemia.db-wal"
        Delete "${APPDATA_DIR}\glucemia.db-shm"
    ${EndIf}

    ; Start Menu shortcuts
    CreateDirectory "$SMPROGRAMS\${APP_NAME}"
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\icon.ico" 0
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\Desinstalar.lnk" "$INSTDIR\${UNINSTALLER_NAME}" "" "$INSTDIR\icon.ico" 0

    ; Desktop shortcut (optional)
    ${If} $CreateDesktopShortcut == 1
        CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\icon.ico" 0
    ${EndIf}

    ; The application creates its own %APPDATA% data directory on first run.
    ; Do not create it here: the elevated installer's $APPDATA differs from the user's.

    ; Write install type to registry for uninstaller reference
    WriteRegDWORD HKLM "Software\${APP_NAME}" "Install_Type" $InstallType
SectionEnd

; ===== Database Preservation Page =====
Function DataPreservationPageCreate
    !insertmacro MUI_HEADER_TEXT "Dados do Aplicativo" "Escolha como tratar o banco de dados existente"
    nsDialogs::Create 1018
    Pop $0

    ${If} $InstallType == ${INSTALL_TYPE_FRESH}
        ${NSD_CreateLabel} 20 20 100% 30u "Nenhuma instalação anterior foi detectada. Os dados existentes, se houverem, serão mantidos."
    ${Else}
        ${NSD_CreateLabel} 20 20 100% 30u "Instalação existente detectada. Escolha manter ou substituir o banco de dados local."
    ${EndIf}

    ${NSD_CreateCheckbox} 20 70 100% 14u "Manter banco de dados existente"
    Pop $R0
    ${NSD_Check} $R0
    StrCpy $PreserveDatabase 1

    ${NSD_CreateLabel} 20 95 100% 38u "Manter preserva medições e configurações. Se não manter, será criado um backup automático antes da substituição."
    Pop $R1

    nsDialogs::Show
FunctionEnd

Function DataPreservationPageLeave
    ${NSD_GetState} $R0 $0
    StrCpy $PreserveDatabase $0
FunctionEnd

; ===== Desktop Shortcut Page =====
Function DesktopShortcutPageCreate
    !insertmacro MUI_HEADER_TEXT "Atalhos" "Escolha onde criar atalhos"
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateCheckbox} 20 20 100% 12u "Criar atalho na Área de Trabalho"
    Pop $DesktopShortcutCheckbox
    ${If} $CreateDesktopShortcut != 0
        ${NSD_Check} $DesktopShortcutCheckbox
    ${EndIf}

    nsDialogs::Show
FunctionEnd

Function DesktopShortcutPageLeave
    ${NSD_GetState} $DesktopShortcutCheckbox $0
    StrCpy $CreateDesktopShortcut $0
FunctionEnd

; ===== Uninstall =====
Section "Uninstall"
    ; $UninstallType is set by the uninstall type page (default KEEP_DATA in un.onInit)
    SetShellVarContext all

    Delete "$INSTDIR\${APP_EXE}"
    Delete "$INSTDIR\icon.ico"
    Delete "$INSTDIR\${UNINSTALLER_NAME}"

    RMDir /r "$SMPROGRAMS\${APP_NAME}"
    Delete "$DESKTOP\${APP_NAME}.lnk"

    ${If} $UninstallType == ${UNINSTALL_TYPE_REMOVE_ALL}
        ; Remove all user data including database
        RMDir /r "${APPDATA_DIR}"
    ${EndIf}

    DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}"
    DeleteRegKey HKLM "Software\${APP_NAME}"

    RMDir "$INSTDIR"
SectionEnd

; ===== Language =====
Function .onInit
    SetRegView 64
    ; Always start with the default installation directory
    StrCpy $INSTDIR "${INSTALL_DIR}"
    ; Default install type = fresh
    StrCpy $InstallType ${INSTALL_TYPE_FRESH}
    ; Default: create desktop shortcut
    StrCpy $CreateDesktopShortcut 1
    StrCpy $PreserveDatabase 1
FunctionEnd

; ===== Uninstall Init =====
Function un.onInit
    SetRegView 64
    ; Safe default when uninstalling silently: keep user data
    StrCpy $UninstallType ${UNINSTALL_TYPE_KEEP_DATA}
FunctionEnd

; ===== Helper =====
Function CreateUninstallReg
    WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}" "DisplayIcon" "${INSTALL_DIR}\icon.ico"
FunctionEnd

; ===== Build =====
; Save as: sugar_control_installer.nsi
; Run: makensis sugar_control_installer.nsi