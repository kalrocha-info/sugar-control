!macro customInstall
  SetShellVarContext current
  IfFileExists "$APPDATA\Sugar Control\glucemia.db" ExistingDatabase NoExistingDatabase

ExistingDatabase:
  MessageBox MB_YESNO|MB_ICONQUESTION "Foi detectada uma instalação existente. Deseja manter o banco de dados atual?" IDYES KeepDatabase IDNO RemoveDatabase

KeepDatabase:
  Goto DataDecisionDone

RemoveDatabase:
  CreateDirectory "$APPDATA\Sugar Control\backups"
  CopyFiles /SILENT "$APPDATA\Sugar Control\glucemia.db" "$APPDATA\Sugar Control\backups\glucemia_pre_update.db"
  Delete "$APPDATA\Sugar Control\glucemia.db"
  Delete "$APPDATA\Sugar Control\glucemia.db-wal"
  Delete "$APPDATA\Sugar Control\glucemia.db-shm"

DataDecisionDone:

NoExistingDatabase:
  SetShellVarContext all
!macroend
