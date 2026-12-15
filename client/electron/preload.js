const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  apiRequest: (endpoint, options) => ipcRenderer.invoke('api-request', endpoint, options),
  getVersion: () => ipcRenderer.invoke('app-version'),
  getName: () => ipcRenderer.invoke('app-name'),
  databaseBackupNow: () => ipcRenderer.invoke('database-backup-now'),
  databaseExport: () => ipcRenderer.invoke('database-export'),
  databaseImport: () => ipcRenderer.invoke('database-import'),
  databaseGetBackupDir: () => ipcRenderer.invoke('database-get-backup-dir'),
  databaseSetBackupDir: () => ipcRenderer.invoke('database-set-backup-dir'),
  databaseReportPdf: (period) => ipcRenderer.invoke('database-report-pdf', period),
});