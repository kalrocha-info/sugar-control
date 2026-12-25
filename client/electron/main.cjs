const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { randomBytes } = require('node:crypto');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('node:url');
const { buildReportHtml, reportPeriod, toLocalDateString } = require('./report-html.cjs');
const isDev = process.env.NODE_ENV === 'development';
const API_BASE = 'http://127.0.0.1:3001/api';
const HEALTH_URL = 'http://127.0.0.1:3001/health';
const MAX_BACKUPS = 10;
const apiToken = randomBytes(32).toString('hex');
const allowedApiPath = /^\/(?:types|measurements(?:\/\d+)?|scales(?:\/active|\/\d+(?:\/(?:duplicate|activate|reset))?)?|dashboard\/(?:summary|trends|distribution|by-type|weekly))(?:\?[^#]*)?$/;

// Keep Electron client data isolated from the official Flet desktop database
app.setPath('userData', path.join(app.getPath('appData'), 'Sugar Control Electron'));

let mainWindow;
let serverProcess;
let backupInProgress = false;

function pruneOldBackups(dir, maxBackups = MAX_BACKUPS) {
  try {
    const files = fs.readdirSync(dir)
      .filter((name) => /^glucemia_backup_.*\.db$/.test(name))
      .sort();
    for (const oldFile of files.slice(0, Math.max(0, files.length - maxBackups))) {
      fs.rmSync(path.join(dir, oldFile), { force: true });
    }
  } catch (err) {
    console.error('[Prune Backups]', err);
  }
}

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
  return settings.backupDir || path.join(app.getPath('userData'), 'backups');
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
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'default',
    show: false,
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedAppUrl(url)) event.preventDefault();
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
    if (url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
}

function isTrustedAppUrl(url) {
  if (isDev) {
    return url === 'http://localhost:5173' || url.startsWith('http://localhost:5173/');
  }
  const appUrls = [
    pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href,
    pathToFileURL(path.join(app.getAppPath(), 'dist', 'index.html')).href,
  ];
  return appUrls.includes(url);
}

function isTrustedMainFrame(event) {
  return event.sender === mainWindow?.webContents && isTrustedAppUrl(event.senderFrame?.url ?? '');
}

function assertTrustedMainFrame(event) {
  if (!isTrustedMainFrame(event)) throw new Error('Origem não autorizada.');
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
      SUGAR_CONTROL_API_TOKEN: apiToken,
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
  const response = await fetch(`${API_BASE}/database/${action}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({ error: 'Erro desconhecido' }));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

ipcMain.handle('api-request', async (event, endpoint, options = {}) => {
  assertTrustedMainFrame(event);
  if (typeof endpoint !== 'string' || !allowedApiPath.test(endpoint)) {
    throw new Error('Endpoint da API não permitido.');
  }
  if (!options || typeof options !== 'object') {
    throw new Error('Opções da requisição inválidas.');
  }

  const pathname = endpoint.split('?', 1)[0];
  const method = options.method || 'GET';
  const methodAllowed = method === 'GET'
    || (method === 'POST' && (pathname === '/measurements' || pathname === '/scales'
      || /^\/scales\/\d+\/(?:duplicate|activate|reset)$/.test(pathname)))
    || ((method === 'PUT' || method === 'DELETE')
      && /^\/(?:measurements|scales)\/\d+$/.test(pathname));
  if (!methodAllowed) throw new Error('Método da API não permitido.');

  const body = options.body;
  if (body !== undefined && typeof body !== 'string') {
    throw new Error('Corpo da requisição inválido.');
  }
  if (body !== undefined && method !== 'POST' && method !== 'PUT') {
    throw new Error('Este método não aceita corpo.');
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body } : {}),
  });
  return {
    ok: response.ok,
    status: response.status,
    data: await response.json(),
  };
});

ipcMain.handle('database-backup-now', async (event) => {
  assertTrustedMainFrame(event);
  const dir = getBackupDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destination = path.join(dir, `glucemia_backup_${stamp}.db`);
  const result = await apiDatabaseAction('backup', { destination });
  pruneOldBackups(dir);
  return result;
});

ipcMain.handle('database-export', async (event) => {
  assertTrustedMainFrame(event);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar banco de dados',
    defaultPath: `Sugar-Control-${toLocalDateString()}.db`,
    filters: [{ name: 'Banco SQLite', extensions: ['db'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  return apiDatabaseAction('export', { destination: result.filePath });
});

ipcMain.handle('database-import', async (event) => {
  assertTrustedMainFrame(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar banco de dados',
    properties: ['openFile'],
    filters: [{ name: 'Banco SQLite', extensions: ['db'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  return apiDatabaseAction('import', { source: result.filePaths[0] });
});

ipcMain.handle('database-get-backup-dir', (event) => {
  assertTrustedMainFrame(event);
  return { dir: getBackupDir() };
});

ipcMain.handle('database-set-backup-dir', async (event) => {
  assertTrustedMainFrame(event);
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

ipcMain.handle('database-report-pdf', async (event, period) => {
  assertTrustedMainFrame(event);
  if (period !== 'week' && period !== 'month') {
    throw new Error('Período do relatório inválido.');
  }
  // Semana de segunda a hoje e nome em português, como no Flet.
  const { fromText, toText, title, filename } = reportPeriod(period);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Salvar relatório PDF',
    defaultPath: filename,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };

  const [summaryResponse, measurementsResponse] = await Promise.all([
    fetch(`${API_BASE}/dashboard/summary?from=${fromText}&to=${toText}`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    }),
    fetch(`${API_BASE}/measurements?from=${fromText}&to=${toText}&limit=1000&sort=asc&sort_by=date`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    }),
  ]);
  if (!summaryResponse.ok || !measurementsResponse.ok) {
    throw new Error('Não foi possível carregar os dados do relatório.');
  }
  const summary = await summaryResponse.json();
  const measurements = await measurementsResponse.json();

  const reportWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  reportWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  reportWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('data:text/html;charset=utf-8,')) event.preventDefault();
  });
  try {
    const html = buildReportHtml({
      period,
      fromText,
      toText,
      title,
      summary,
      measurements: measurements.data,
    });
    await reportWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdf = await reportWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
    });
    fs.writeFileSync(result.filePath, pdf);
  } finally {
    if (!reportWindow.isDestroyed()) reportWindow.close();
  }
  return { path: result.filePath };
});

async function waitForServerHealth(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(HEALTH_URL);
      if (response.ok) return;
    } catch {
      // Server still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  console.warn('[Server] Tempo limite ao aguardar /health; abrindo janela mesmo assim.');
}

app.whenReady().then(async () => {
  startServer();
  await waitForServerHealth();
  createWindow();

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
    .then(() => pruneOldBackups(dir))
    .catch((error) => console.error('[Backup automático]', error))
    .finally(() => {
      if (serverProcess) serverProcess.kill();
      app.exit(0);
    });
});

ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('app-name', () => app.getName());