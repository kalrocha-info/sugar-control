const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const isDev = process.env.NODE_ENV === 'development';

let mainWindow;
let serverProcess;
let backupInProgress = false;

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'sugar-control-settings.json');
}

function getSettings() {
  try {
    return JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8'));
  } catch {
    return {};
  }
}

function saveSettings(settings) {
  fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), 'utf8');
}

function getBackupDir() {
  const settings = getSettings();
  return settings.backupDir || path.join(app.getPath('appData'), 'Sugar Control', 'backups');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'default',
    show: false,
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isDev) mainWindow.webContents.openDevTools();
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    // In packaged app, dist is at the root of the asar (same level as electron folder)
    const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
    console.log('Loading index from:', indexPath);
    mainWindow.loadFile(indexPath).catch(err => {
      console.error('Failed to load index.html:', err);
      // Fallback: try app.getAppPath()
      const fallbackPath = path.join(app.getAppPath(), 'dist', 'index.html');
      console.log('Trying fallback:', fallbackPath);
      mainWindow.loadFile(fallbackPath);
    });
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function startServer() {
  const serverPath = isDev
    ? path.join(__dirname, '..', '..', 'server', 'dist', 'index.js')
    : path.join(process.resourcesPath, 'server', 'dist', 'index.js');
  const serverCwd = isDev
    ? path.join(__dirname, '..', '..', 'server')
    : path.join(process.resourcesPath, 'server');
  const userDataPath = app.getPath('userData');
  serverProcess = spawn('node', [serverPath], {
    cwd: serverCwd,
    env: { 
      ...process.env, 
      NODE_ENV: isDev ? 'development' : 'production',
      ELECTRON_USER_DATA: userDataPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.stdout.on('data', (data) => {
    console.log(`[Server] ${data}`);
  });

  serverProcess.stderr.on('data', (data) => {
    console.error(`[Server Error] ${data}`);
  });

  serverProcess.on('close', (code) => {
    console.log(`Server process exited with code ${code}`);
  });
}

async function apiDatabaseAction(action, payload) {
  const response = await fetch(`http://127.0.0.1:3001/api/database/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({ error: 'Erro desconhecido' }));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

ipcMain.handle('database-backup-now', async () => {
  const dir = getBackupDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destination = path.join(dir, `glucemia_backup_${stamp}.db`);
  return apiDatabaseAction('backup', { destination });
});

ipcMain.handle('database-export', async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar banco de dados',
    defaultPath: `Sugar-Control-${new Date().toISOString().slice(0, 10)}.db`,
    filters: [{ name: 'Banco SQLite', extensions: ['db'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  return apiDatabaseAction('export', { destination: result.filePath });
});

ipcMain.handle('database-import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar banco de dados',
    properties: ['openFile'],
    filters: [{ name: 'Banco SQLite', extensions: ['db'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  return apiDatabaseAction('import', { source: result.filePaths[0] });
});

ipcMain.handle('database-get-backup-dir', () => ({ dir: getBackupDir() }));

ipcMain.handle('database-set-backup-dir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Escolher pasta de backup',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  const settings = getSettings();
  settings.backupDir = result.filePaths[0];
  saveSettings(settings);
  fs.mkdirSync(settings.backupDir, { recursive: true });
  return { dir: settings.backupDir };
});

ipcMain.handle('database-report-pdf', async (_event, period) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Salvar relatório PDF',
    defaultPath: `Sugar-Control-${period}-${new Date().toISOString().slice(0, 10)}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };

  const today = new Date();
  const start = period === 'month'
    ? new Date(today.getFullYear(), today.getMonth(), 1)
    : new Date(today);
  if (period === 'week') start.setDate(today.getDate() - today.getDay());
  const toText = today.toISOString().slice(0, 10);
  const fromText = start.toISOString().slice(0, 10);
  const [summaryResponse, measurementsResponse] = await Promise.all([
    fetch(`http://127.0.0.1:3001/api/dashboard/summary?from=${fromText}&to=${toText}`),
    fetch(`http://127.0.0.1:3001/api/measurements?from=${fromText}&to=${toText}&limit=1000&sort=desc&sort_by=date`),
  ]);
  const summary = await summaryResponse.json();
  const measurements = await measurementsResponse.json();

  const rows = measurements.data.map((measurement) => {
    const comment = measurement.glucose < 70
      ? 'Valor abaixo de 70; verificar possível hipoglicemia.'
      : measurement.glucose > 250
        ? 'Valor elevado; acompanhar orientação médica.'
        : measurement.notes
          ? `Observação: ${measurement.notes}`
          : '';
    return `<tr><td>${measurement.date} ${measurement.time.slice(0, 5)}</td><td>${measurement.type}</td><td>${measurement.glucose} mg/dL</td><td>${measurement.notes || '—'}</td><td>${comment}</td></tr>`;
  }).join('');

  const reportWindow = new BrowserWindow({ show: false });
  await reportWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`
    <html><head><meta charset="utf-8"><style>
      body { font-family: Arial, sans-serif; color: #1f2937; padding: 24px; }
      h1 { color: #1d4ed8; } table { border-collapse: collapse; width: 100%; font-size: 11px; }
      th, td { border: 1px solid #d1d5db; padding: 6px; text-align: left; }
      th { background: #eff6ff; } .summary { display: flex; gap: 20px; margin-bottom: 18px; }
    </style></head><body>
      <h1>Sugar Control - Relatório ${period === 'month' ? 'mensal' : 'semanal'}</h1>
      <p>Período: ${fromText} a ${toText}</p>
      <div class="summary"><b>Medições:</b> ${summary.total} <b>Média:</b> ${summary.avg_glucose} mg/dL <b>HbA1c estimada:</b> ${summary.hba1c_estimated || '—'}% <b>No alvo:</b> ${summary.pct_in_target}%</div>
      <table><thead><tr><th>Data/Hora</th><th>Tipo</th><th>Valor</th><th>Observações</th><th>Comentário</th></tr></thead><tbody>${rows}</tbody></table>
    </body></html>
  `)}`);
  const pdf = await reportWindow.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
  });
  fs.writeFileSync(result.filePath, pdf);
  reportWindow.close();
  return { path: result.filePath };
});

app.whenReady().then(() => {
  startServer();
  setTimeout(createWindow, 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  if (backupInProgress) return;
  event.preventDefault();
  backupInProgress = true;
  const dir = getBackupDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  apiDatabaseAction('backup', { destination: path.join(dir, `glucemia_backup_${stamp}.db`) })
    .catch((error) => console.error('[Backup automático]', error))
    .finally(() => {
      if (serverProcess) serverProcess.kill();
      app.exit(0);
    });
});

ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('app-name', () => app.getName());