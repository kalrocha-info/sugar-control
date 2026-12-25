import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import { dirname, join } from 'path';
import { mkdirSync } from 'node:fs';
import { initClinicalScales } from './scales.js';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = join(__filename, '..');

// Use Electron's userData path if available (for packaged app), otherwise use relative path
const userDataPath = process.env.ELECTRON_USER_DATA;
const dbPath = userDataPath
  ? join(userDataPath, 'glucemia.db')
  : join(__dirname, '..', '..', 'data', 'glucemia.db');

let dbInstance: Database | null = null;

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;

  mkdirSync(dirname(dbPath), { recursive: true });
  dbInstance = await open({
    filename: dbPath,
    driver: sqlite3.Database,
  });

  await dbInstance.exec('PRAGMA journal_mode = WAL;');
  await dbInstance.exec('PRAGMA foreign_keys = ON;');

  return dbInstance;
}

export async function initSchema() {
  const db = await getDb();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS measurement_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      display_order INTEGER NOT NULL DEFAULT 0,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS hba1c_reference (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hba1c_pct REAL NOT NULL,
      avg_glucose_mgdl INTEGER NOT NULL,
      UNIQUE(hba1c_pct)
    );

    CREATE TABLE IF NOT EXISTS measurements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      type_id INTEGER NOT NULL,
      glucose INTEGER NOT NULL,
      notes TEXT,
      hba1c_estimated REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (type_id) REFERENCES measurement_types(id)
    );

    CREATE INDEX IF NOT EXISTS idx_measurements_date ON measurements(date);
    CREATE INDEX IF NOT EXISTS idx_measurements_type ON measurements(type_id);
  `);

  await db.exec(`
    INSERT OR IGNORE INTO measurement_types (name, display_order, description) VALUES
      ('Jejum', 1, 'Em jejum (mínimo 8h)'),
      ('2 hr após café', 2, '2 horas após café da manhã'),
      ('Almoço', 3, 'Antes do almoço'),
      ('2 hr após almoço', 4, '2 horas após almoço'),
      ('Almoço (2hr após)', 5, '2 horas após almoço (formato alternativo)'),
      ('Jantar', 6, 'Antes do jantar'),
      ('2 hr após jantar', 7, '2 horas após jantar'),
      ('Ceia', 8, 'Antes de dormir'),
      ('Madrugada', 9, 'Durante a madrugada (3h-5h)'),
      ('Controlo', 10, 'Medição de controlo genérica');

    INSERT OR IGNORE INTO hba1c_reference (hba1c_pct, avg_glucose_mgdl) VALUES
      (4.0, 68), (5.0, 97), (5.5, 111), (6.0, 126), (6.5, 140),
      (7.0, 154), (7.5, 169), (8.0, 183), (8.5, 197), (9.0, 212),
      (9.5, 226), (10.0, 240), (10.5, 255), (11.0, 269), (12.0, 298);
  `);
  await initClinicalScales(db);
  console.log('Schema inicializado');
}

export async function closeDb(): Promise<void> {
  if (dbInstance) {
    try {
      await dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore checkpoint failure if DB is closing or read-only
    }
    await dbInstance.close();
    dbInstance = null;
  }
}

export async function backupDatabase(destination: string): Promise<string> {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  await fs.mkdir(path.dirname(destination), { recursive: true });

  await closeDb();
  await fs.copyFile(dbPath, destination);
  await getDb();
  return destination;
}

export async function exportDatabase(destination: string): Promise<string> {
  return backupDatabase(destination);
}

async function assertValidSugarControlDb(source: string): Promise<void> {
  let candidate: Database | null = null;
  try {
    candidate = await open({
      filename: source,
      driver: sqlite3.Database,
      mode: sqlite3.OPEN_READONLY,
    });
    const rows = await candidate.all<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    );
    const tables = new Set(rows.map((row) => row.name));
    if (!tables.has('measurements') || !tables.has('measurement_types')) {
      throw new Error('Arquivo inválido: não é um banco de dados do Sugar Control.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Arquivo inválido:')) {
      throw err;
    }
    throw new Error('Arquivo inválido: não foi possível abrir como banco SQLite.');
  } finally {
    if (candidate) {
      await candidate.close().catch(() => undefined);
    }
  }
}

export async function importDatabase(source: string): Promise<void> {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  await fs.access(source);
  await assertValidSugarControlDb(source);

  const dbExists = await fs.access(dbPath).then(() => true).catch(() => false);
  if (dbExists) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safetyPath = path.join(path.dirname(dbPath), 'backups', `glucemia_pre_import_${stamp}.db`);
    await backupDatabase(safetyPath);
  }

  await closeDb();
  await fs.rm(`${dbPath}-wal`, { force: true });
  await fs.rm(`${dbPath}-shm`, { force: true });
  await fs.copyFile(source, dbPath);
  await getDb();
  // Migra bases antigas (ex.: cria as tabelas de escalas) sem apagar dados;
  // bases vindas do Flet já trazem escalas e a ativa é preservada.
  await initSchema();
}