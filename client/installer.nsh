!macro customInstall
  SetShellVarContext current
  IfFileExists "$APPDATA\Sugar Control Electron\glucemia.db" ExistingDatabase NoExistingDatabase

ExistingDatabase:
  MessageBox MB_YESNO|MB_ICONQUESTION "Foi detectada uma instalação existente do cliente Electron. Deseja manter o banco de dados atual?" IDYES KeepDatabase IDNO RemoveDatabase

KeepDatabase:
  Goto DataDecisionDone

RemoveDatabase:
  CreateDirectory "$APPDATA\Sugar Control Electron\backups"
  CopyFiles /SILENT "$APPDATA\Sugar Control Electron\glucemia.db" "$APPDATA\Sugar Control Electron\backups\glucemia_pre_update.db"
  Delete "$APPDATA\Sugar Control Electron\glucemia.db"
  Delete "$APPDATA\Sugar Control Electron\glucemia.db-wal"
  Delete "$APPDATA\Sugar Control Electron\glucemia.db-shm"

DataDecisionDone:

NoExistingDatabase:
  SetShellVarContext all
!macroend
