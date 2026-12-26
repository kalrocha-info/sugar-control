import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

const execFileAsync = promisify(execFile);
const tempDir = await mkdtemp(join(tmpdir(), 'sugar-control-compat-'));
process.env.ELECTRON_USER_DATA = join(tempDir, 'electron');
const apiToken = 'c'.repeat(64);
process.env.SUGAR_CONTROL_API_TOKEN = apiToken;

const { app } = await import('../dist/index.js');
const { initSchema, closeDb } = await import('../dist/db/index.js');

await initSchema();
const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}/api`;
const jsonFetch = async (url, options = {}) => {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiToken}`,
      ...options.headers,
    },
  });
  return { response, body: await response.json() };
};

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDb();
  await rm(tempDir, { recursive: true, force: true });
});

// Base com o schema exato que o Flet cria (inclui escalas e uma ativa
// personalizável com valores próprios), gerada sem dados reais.
async function createFletStyleDb(path) {
  const db = await open({ filename: path, driver: sqlite3.Database });
  await db.exec(`
    CREATE TABLE measurement_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      display_order INTEGER NOT NULL DEFAULT 0,
      description TEXT
    );
    CREATE TABLE hba1c_reference (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hba1c_pct REAL NOT NULL,
      avg_glucose_mgdl INTEGER NOT NULL,
      UNIQUE(hba1c_pct)
    );
    CREATE TABLE measurements (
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
    CREATE INDEX idx_measurements_date ON measurements(date);
    CREATE INDEX idx_measurements_type ON measurements(type_id);
    CREATE TABLE clinical_scales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('standard', 'custom')),
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE clinical_scale_bands (
      scale_id INTEGER NOT NULL REFERENCES clinical_scales(id) ON DELETE CASCADE,
      band_index INTEGER NOT NULL,
      lower_value INTEGER,
      upper_value INTEGER,
      lower_inclusive INTEGER NOT NULL DEFAULT 0,
      upper_inclusive INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (scale_id, band_index)
    );
    CREATE UNIQUE INDEX idx_clinical_scales_one_active
      ON clinical_scales(is_active) WHERE is_active = 1;
    INSERT INTO measurement_types (id, name, display_order, description)
      VALUES (1, 'Jejum', 1, 'Em jejum (mínimo 8h)');
    INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated)
      VALUES ('2026-12-16', '07:30', 1, 95, 'simulada', 4.9),
             ('2026-12-16', '12:00', 1, 210, NULL, 8.9);
  `);
  const scales = [
    { name: 'Padrão médica', kind: 'standard', system: 1, active: 0, bounds: [40, 50, 60, 70, 110, 140, 200, 300] },
    { name: 'A minha escala', kind: 'custom', system: 0, active: 1, bounds: [40, 50, 70, 85, 125, 190, 280, 340] },
  ];
  for (const scale of scales) {
    const result = await db.run(
      'INSERT INTO clinical_scales (name, kind, is_system, is_active) VALUES (?, ?, ?, ?)',
      scale.name, scale.kind, scale.system, scale.active
    );
    const b = scale.bounds;
    const rows = [
      [0, null, b[0], 0, 0], [1, b[0], b[1], 1, 0], [2, b[1], b[2], 1, 0],
      [3, b[2], b[3], 1, 0], [4, b[3], b[4], 1, 1], [5, b[4], b[5], 0, 1],
      [6, b[5], b[6], 0, 1], [7, b[6], b[7], 0, 1], [8, b[7], null, 0, 0],
    ];
    for (const row of rows) {
      await db.run(
        'INSERT INTO clinical_scale_bands (scale_id, band_index, lower_value, upper_value, lower_inclusive, upper_inclusive) VALUES (?, ?, ?, ?, ?, ?)',
        result.lastID, ...row
      );
    }
  }
  await db.close();
}

test('imports a Flet-created database keeping scales, active scale and measurements', async () => {
  const fletDb = join(tempDir, 'flet-glucemia.db');
  await createFletStyleDb(fletDb);

  const imported = await jsonFetch(`${baseUrl}/database/import`, {
    method: 'POST',
    body: JSON.stringify({ source: fletDb }),
  });
  assert.equal(imported.response.status, 200);

  const { body: listed } = await jsonFetch(`${baseUrl}/scales`);
  assert.equal(listed.data.length, 2);
  const active = listed.data.find((scale) => scale.is_active);
  assert.equal(active.name, 'A minha escala');
  assert.deepEqual(active.bounds, [40, 50, 70, 85, 125, 190, 280, 340]);

  const { body: summary } = await jsonFetch(`${baseUrl}/dashboard/summary`);
  assert.equal(summary.total, 2);
  assert.equal(summary.active_scale.name, 'A minha escala');
  assert.equal(summary.in_target_count, 1); // 95 dentro de 85–125; 210 fora
  assert.equal(summary.pct_in_target, 50);
});

test('exported Electron database is readable with the Flet clinical rules', async () => {
  const exported = join(tempDir, 'electron-export.db');
  const result = await jsonFetch(`${baseUrl}/database/export`, {
    method: 'POST',
    body: JSON.stringify({ destination: exported }),
  });
  assert.equal(result.response.status, 201);

  // Schema das escalas idêntico ao do Flet.
  const db = await open({ filename: exported, driver: sqlite3.Database, mode: sqlite3.OPEN_READONLY });
  const scaleColumns = await db.all("SELECT name FROM pragma_table_info('clinical_scales') ORDER BY cid");
  assert.deepEqual(scaleColumns.map((row) => row.name), [
    'id', 'name', 'kind', 'is_system', 'is_active', 'created_at', 'updated_at',
  ]);
  const bandColumns = await db.all("SELECT name FROM pragma_table_info('clinical_scale_bands') ORDER BY cid");
  assert.deepEqual(bandColumns.map((row) => row.name), [
    'scale_id', 'band_index', 'lower_value', 'upper_value', 'lower_inclusive', 'upper_inclusive',
  ]);
  await db.close();

  // O clinical.py do Flet lê a base exportada e classifica da mesma forma.
  const repoRoot = new URL('../../', import.meta.url).pathname;
  const script = [
    'import json, sqlite3, sys',
    `sys.path.insert(0, ${JSON.stringify(repoRoot)})`,
    'import clinical',
    `conn = sqlite3.connect(${JSON.stringify(exported)})`,
    "row = conn.execute('SELECT id, name FROM clinical_scales WHERE is_active = 1').fetchone()",
    "bounds = [r[0] for r in conn.execute('SELECT upper_value FROM clinical_scale_bands WHERE scale_id = ? AND upper_value IS NOT NULL ORDER BY band_index', (row[0],))]",
    "values = [r[0] for r in conn.execute('SELECT glucose FROM measurements ORDER BY glucose')]",
    'print(json.dumps({"active": row[1], "bounds": bounds,',
    '  "labels": [clinical.classify(v, bounds)["label"] for v in values]}))',
  ].join('\n');
  const { stdout } = await execFileAsync('python3', ['-c', script]);
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.active, 'A minha escala');
  assert.deepEqual(parsed.bounds, [40, 50, 70, 85, 125, 190, 280, 340]);
  assert.deepEqual(parsed.labels, ['Normoglicemia / No alvo', 'Hiperglicemia moderada']);
});

test('migration over an old database without scales keeps measurements', async () => {
  const oldDb = join(tempDir, 'old-glucemia.db');
  const db = await open({ filename: oldDb, driver: sqlite3.Database });
  await db.exec(`
    CREATE TABLE measurement_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      display_order INTEGER NOT NULL DEFAULT 0,
      description TEXT
    );
    CREATE TABLE measurements (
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
    INSERT INTO measurement_types (id, name, display_order) VALUES (1, 'Jejum', 1);
    INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated)
      VALUES ('2026-12-16', '07:30', 1, 95, 'antiga simulada', 4.9);
  `);
  await db.close();

  const imported = await jsonFetch(`${baseUrl}/database/import`, {
    method: 'POST',
    body: JSON.stringify({ source: oldDb }),
  });
  assert.equal(imported.response.status, 200);

  const { body: listed } = await jsonFetch(`${baseUrl}/scales`);
  assert.equal(listed.data.length, 2);
  const active = listed.data.find((scale) => scale.is_active);
  assert.equal(active.kind, 'custom');
  assert.deepEqual(active.bounds, [40, 50, 70, 80, 130, 200, 300, 350]);

  const { body: summary } = await jsonFetch(`${baseUrl}/dashboard/summary`);
  assert.equal(summary.total, 1);
});
