; Sugar Control - machine-wide NSIS installer
; Build: makensis /INPUTCHARSET UTF8 /DAPP_VERSION=1.0.6 sugar_control_installer.nsi

Unicode true

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"

!define APP_NAME "Sugar Control"
!ifndef APP_VERSION
  !define APP_VERSION "0.0.0-dev"
!endif
!define APP_PUBLISHER "CASR-Solutions"
!define APP_EXE "Sugar Control.exe"
!define INSTALL_DIR "$PROGRAMFILES64\Sugar Control"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sugar Control"
!define UNINSTALLER_NAME "uninstall.exe"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "releases\Sugar Control Setup ${APP_VERSION}.exe"
InstallDir "${INSTALL_DIR}"
RequestExecutionLevel admin
ShowInstDetails show

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Executar ${APP_NAME}"
!define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao Assistente de Instalação do ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente atualizará a instalação existente. O Windows solicitará confirmação de administrador."
!define MUI_UNWELCOMEPAGE_TITLE "Desinstalar ${APP_NAME}"
!define MUI_UNWELCOMEPAGE_TEXT "Este assistente removerá a instalação do Sugar Control."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "LICENSE.txt"
Page custom InstallActionPageCreate InstallActionPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_WELCOME
!insertmacro MUI_UNPAGE_CONFIRM
Page custom UninstallDataPageCreate UninstallDataPageLeave
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "PortugueseBR"

Var InstallType
Var PreviousVersion
Var PreviousInstall
Var UpdateRadio
Var FreshRadio
Var RemoveRadio
Var ActionInfo
Var RemoveDataCheckbox
Var RemoveUserData
Var UserDataDir

!define INSTALL_TYPE_UPDATE 0
!define INSTALL_TYPE_FRESH 1
!define INSTALL_TYPE_REMOVE 2

Function UpdateActionInfo
    ${Switch} $InstallType
        ${Case} ${INSTALL_TYPE_UPDATE}
            ${NSD_SetText} $ActionInfo "Feche o aplicativo antes de continuar. Atualiza os arquivos do programa e mantém o banco de dados atual."
        ${Case} ${INSTALL_TYPE_FRESH}
            ${NSD_SetText} $ActionInfo "Feche o aplicativo antes de continuar. Reinstala os arquivos do programa e mantém o banco de dados atual."
        ${Case} ${INSTALL_TYPE_REMOVE}
            ${NSD_SetText} $ActionInfo "Remove o programa. O banco será mantido, salvo se você marcar a opção abaixo."
    ${EndSwitch}
FunctionEnd

Function InstallActionPageCreate
    !insertmacro MUI_HEADER_TEXT "Ação da instalação" "Atualize, reinstale do zero ou desinstale o programa"
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateRadioButton} 12u 4u 276u 12u "Atualizar instalação (manter o banco de dados)"
    Pop $UpdateRadio
    ${NSD_OnClick} $UpdateRadio SetUpdateAction

    ${NSD_CreateRadioButton} 12u 20u 276u 12u "Reinstalar do zero (manter o banco de dados)"
    Pop $FreshRadio
    ${NSD_OnClick} $FreshRadio SetFreshAction

    ${NSD_CreateRadioButton} 12u 36u 276u 12u "Remover / desinstalar o programa"
    Pop $RemoveRadio
    ${NSD_OnClick} $RemoveRadio SetRemoveAction

    ${NSD_CreateLabel} 12u 54u 276u 26u ""
    Pop $ActionInfo
    Call UpdateActionInfo

    ${NSD_CreateCheckbox} 12u 84u 276u 14u "Ao desinstalar, remover também o banco e os backups do usuário"
    Pop $RemoveDataCheckbox

    ${If} $InstallType == ${INSTALL_TYPE_UPDATE}
        ${NSD_Check} $UpdateRadio
    ${ElseIf} $InstallType == ${INSTALL_TYPE_FRESH}
        ${NSD_Check} $FreshRadio
    ${Else}
        ${NSD_Check} $RemoveRadio
    ${EndIf}

    ${If} $PreviousInstall != ""
        ${NSD_CreateLabel} 12u 102u 276u 34u "Instalação existente detectada em: $PreviousInstall. Atualizar ou reinstalar substituirá os arquivos do programa sem alterar o banco em %APPDATA%\Sugar Control."
        Pop $0
    ${EndIf}

    nsDialogs::Show
FunctionEnd

Function SetUpdateAction
    StrCpy $InstallType ${INSTALL_TYPE_UPDATE}
    Call UpdateActionInfo
FunctionEnd

Function SetFreshAction
    StrCpy $InstallType ${INSTALL_TYPE_FRESH}
    Call UpdateActionInfo
FunctionEnd

Function SetRemoveAction
    StrCpy $InstallType ${INSTALL_TYPE_REMOVE}
    Call UpdateActionInfo
FunctionEnd

Function InstallActionPageLeave
    ${NSD_GetState} $UpdateRadio $0
    ${If} $0 == ${BST_CHECKED}
        StrCpy $InstallType ${INSTALL_TYPE_UPDATE}
    ${Else}
        ${NSD_GetState} $FreshRadio $0
        ${If} $0 == ${BST_CHECKED}
            StrCpy $InstallType ${INSTALL_TYPE_FRESH}
        ${Else}
            StrCpy $InstallType ${INSTALL_TYPE_REMOVE}
        ${EndIf}
    ${EndIf}
    ${NSD_GetState} $RemoveDataCheckbox $RemoveUserData
FunctionEnd

Section "Sugar Control"
    SetShellVarContext all

    ${If} $InstallType == ${INSTALL_TYPE_REMOVE}
        Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
        Delete "$SMPROGRAMS\${APP_NAME}\Desinstalar.lnk"
        RMDir "$SMPROGRAMS\${APP_NAME}"
        Delete "$DESKTOP\${APP_NAME}.lnk"
        RMDir /r "$INSTDIR"
        DeleteRegKey HKLM "${UNINSTALL_KEY}"
        DeleteRegKey HKLM "Software\${APP_NAME}"

        ${If} $RemoveUserData == ${BST_CHECKED}
            RMDir /r "$UserDataDir"
        ${EndIf}

        Quit
    ${EndIf}

    ${If} $InstallType == ${INSTALL_TYPE_FRESH}
        RMDir /r "$INSTDIR"
    ${EndIf}

    CreateDirectory "$INSTDIR"
    SetOutPath "$INSTDIR"
    File "${APP_EXE}"
    File "icon.ico"
    WriteUninstaller "$INSTDIR\${UNINSTALLER_NAME}"

    WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\${UNINSTALLER_NAME}"'
    WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1
    WriteRegStr HKLM "Software\${APP_NAME}" "Install_Dir" "$INSTDIR"

    CreateDirectory "$SMPROGRAMS\${APP_NAME}"
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\icon.ico" 0
    CreateShortCut "$SMPROGRAMS\${APP_NAME}\Desinstalar.lnk" "$INSTDIR\${UNINSTALLER_NAME}" "" "$INSTDIR\icon.ico" 0
    CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\icon.ico" 0
SectionEnd

Function UninstallDataPageCreate
    !insertmacro MUI_HEADER_TEXT "Dados do aplicativo" "Escolha se os dados também devem ser removidos ao desinstalar"
    nsDialogs::Create 1018
    Pop $0

    ${NSD_CreateLabel} 12u 16u 276u 32u "Atualizar ou reinstalar mantém o banco. Ao desinstalar, os dados em %APPDATA%\Sugar Control também são mantidos por padrão."
    Pop $0
    ${NSD_CreateCheckbox} 12u 56u 276u 16u "Remover também o banco de dados, backups e configurações"
    Pop $RemoveDataCheckbox
    nsDialogs::Show
FunctionEnd

Function UninstallDataPageLeave
    ${NSD_GetState} $RemoveDataCheckbox $RemoveUserData
FunctionEnd

Section "Uninstall"
    SetShellVarContext all
    Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
    Delete "$SMPROGRAMS\${APP_NAME}\Desinstalar.lnk"
    RMDir "$SMPROGRAMS\${APP_NAME}"
    Delete "$DESKTOP\${APP_NAME}.lnk"
    Delete "$INSTDIR\${APP_EXE}"
    Delete "$INSTDIR\icon.ico"
    Delete "$INSTDIR\${UNINSTALLER_NAME}"
    RMDir "$INSTDIR"

    ${If} $RemoveUserData == ${BST_CHECKED}
        RMDir /r "$UserDataDir"
    ${EndIf}

    DeleteRegKey HKLM "${UNINSTALL_KEY}"
    DeleteRegKey HKLM "Software\${APP_NAME}"
SectionEnd

Function .onInit
    SetRegView 64
    SetShellVarContext current
    StrCpy $UserDataDir "$APPDATA\${APP_NAME}"
    SetShellVarContext all
    ReadRegStr $INSTDIR HKLM "Software\${APP_NAME}" "Install_Dir"
    ${If} $INSTDIR == ""
        StrCpy $INSTDIR "${INSTALL_DIR}"
    ${EndIf}
    StrCpy $RemoveUserData ${BST_UNCHECKED}

    ReadRegStr $PreviousVersion HKLM "${UNINSTALL_KEY}" "DisplayVersion"
    ReadRegStr $0 HKLM "${UNINSTALL_KEY}" "InstallLocation"
    ${If} $0 != ""
        StrCpy $INSTDIR $0
    ${EndIf}
    ${If} $PreviousVersion != ""
        StrCpy $InstallType ${INSTALL_TYPE_UPDATE}
    ${ElseIf} ${FileExists} "$UserDataDir\glucemia.db"
        StrCpy $InstallType ${INSTALL_TYPE_UPDATE}
    ${Else}
        StrCpy $InstallType ${INSTALL_TYPE_FRESH}
    ${EndIf}

    StrCpy $PreviousInstall $0
    ${If} $PreviousInstall == ""
        ReadRegStr $PreviousInstall HKLM "Software\${APP_NAME}" "Install_Dir"
    ${EndIf}
FunctionEnd

Function un.onInit
    SetRegView 64
    SetShellVarContext current
    StrCpy $UserDataDir "$APPDATA\${APP_NAME}"
    SetShellVarContext all
    StrCpy $RemoveUserData ${BST_UNCHECKED}
FunctionEnd
