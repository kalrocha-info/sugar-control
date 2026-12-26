import type { Database } from 'sqlite';
import {
  BASE_CUSTOM_BOUNDS,
  BASE_CUSTOM_SCALE_NAME,
  ClinicalScaleError,
  STANDARD_BOUNDS,
  STANDARD_SCALE_NAME,
  describeBands,
  validateBounds,
  type ClinicalBand,
} from '../clinical.js';

/**
 * Persistência das escalas clínicas, com o mesmo schema e a mesma semântica
 * da versão Flet (clinical_scales/clinical_scale_bands), para uma base criada
 * numa versão ser importada na outra mantendo escalas, ativa e medições.
 */

export interface ClinicalScale {
  id: number;
  name: string;
  kind: 'standard' | 'custom';
  is_system: boolean;
  is_active: boolean;
  bounds: number[];
  bands: ClinicalBand[];
}

interface ScaleRow {
  id: number;
  name: string;
  kind: 'standard' | 'custom';
  is_system: number;
  is_active: number;
}

const SCALE_COLUMNS = 'id, name, kind, is_system, is_active';

function scaleBandRows(bounds: readonly number[]): Array<[number, number | null, number | null, number, number]> {
  const b = validateBounds(bounds);
  return [
    [0, null, b[0], 0, 0],
    [1, b[0], b[1], 1, 0],
    [2, b[1], b[2], 1, 0],
    [3, b[2], b[3], 1, 0],
    [4, b[3], b[4], 1, 1],
    [5, b[4], b[5], 0, 1],
    [6, b[5], b[6], 0, 1],
    [7, b[6], b[7], 0, 1],
    [8, b[7], null, 0, 0],
  ];
}

async function replaceScaleBands(db: Database, scaleId: number, bounds: readonly number[]): Promise<void> {
  await db.run('DELETE FROM clinical_scale_bands WHERE scale_id = ?', scaleId);
  for (const row of scaleBandRows(bounds)) {
    await db.run(
      'INSERT INTO clinical_scale_bands ' +
        '(scale_id, band_index, lower_value, upper_value, lower_inclusive, upper_inclusive) ' +
        'VALUES (?, ?, ?, ?, ?, ?)',
      scaleId,
      ...row
    );
  }
}

async function insertScale(
  db: Database,
  name: string,
  kind: 'standard' | 'custom',
  bounds: readonly number[],
  isActive = false
): Promise<number> {
  const result = await db.run(
    'INSERT INTO clinical_scales (name, kind, is_system, is_active) VALUES (?, ?, ?, ?)',
    name,
    kind,
    kind === 'standard' ? 1 : 0,
    isActive ? 1 : 0
  );
  const scaleId = Number(result.lastID);
  await replaceScaleBands(db, scaleId, bounds);
  return scaleId;
}

/**
 * Cria/migra as tabelas de escalas sem destruir dados existentes.
 * Idempotente: pode correr em cada arranque e após importar um backup
 * antigo (sem tabelas de escalas), preservando as medições.
 */
export async function initClinicalScales(db: Database): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinical_scales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('standard', 'custom')),
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS clinical_scale_bands (
      scale_id INTEGER NOT NULL REFERENCES clinical_scales(id) ON DELETE CASCADE,
      band_index INTEGER NOT NULL,
      lower_value INTEGER,
      upper_value INTEGER,
      lower_inclusive INTEGER NOT NULL DEFAULT 0,
      upper_inclusive INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (scale_id, band_index)
    );
  `);

  // Escala padrão fixa: criar se faltar e repor sempre os valores oficiais.
  const standard = await db.get<{ id: number }>(
    "SELECT id FROM clinical_scales WHERE kind = 'standard' ORDER BY id LIMIT 1"
  );
  let standardId: number;
  if (!standard) {
    let name: string = STANDARD_SCALE_NAME;
    const clash = await db.get(
      'SELECT 1 AS found FROM clinical_scales WHERE name = ? COLLATE NOCASE',
      name
    );
    if (clash) name = `${name} (sistema)`;
    standardId = await insertScale(db, name, 'standard', STANDARD_BOUNDS);
  } else {
    standardId = standard.id;
    await db.run('UPDATE clinical_scales SET is_system = 1 WHERE id = ?', standardId);
    await replaceScaleBands(db, standardId, STANDARD_BOUNDS);
  }

  // Primeira personalizável (base de Carlos) só quando ainda não há nenhuma.
  const customRow = await db.get<{ total: number }>(
    "SELECT COUNT(*) AS total FROM clinical_scales WHERE kind = 'custom'"
  );
  let baseId: number | null = null;
  if ((customRow?.total ?? 0) === 0) {
    baseId = await insertScale(db, BASE_CUSTOM_SCALE_NAME, 'custom', BASE_CUSTOM_BOUNDS);
  }

  // Garantir exatamente uma escala ativa, sem trocar a escolha do utilizador.
  const activeRows = await db.all<Array<{ id: number }>>(
    'SELECT id FROM clinical_scales WHERE is_active = 1 ORDER BY id'
  );
  if (activeRows.length !== 1) {
    let keep: number;
    if (activeRows.length > 0) {
      keep = activeRows[0].id;
    } else if (baseId !== null) {
      keep = baseId;
    } else {
      const firstCustom = await db.get<{ id: number }>(
        "SELECT id FROM clinical_scales WHERE kind = 'custom' ORDER BY id LIMIT 1"
      );
      keep = firstCustom?.id ?? standardId;
    }
    await db.run('UPDATE clinical_scales SET is_active = 0');
    await db.run('UPDATE clinical_scales SET is_active = 1 WHERE id = ?', keep);
  }

  await db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_clinical_scales_one_active ' +
      'ON clinical_scales(is_active) WHERE is_active = 1'
  );
}

async function scaleDict(db: Database, row: ScaleRow): Promise<ClinicalScale> {
  const bandRows = await db.all<Array<{ upper_value: number }>>(
    'SELECT upper_value FROM clinical_scale_bands ' +
      'WHERE scale_id = ? AND upper_value IS NOT NULL ORDER BY band_index',
    row.id
  );
  const bounds = validateBounds(bandRows.map((bandRow) => bandRow.upper_value));
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    is_system: Boolean(row.is_system),
    is_active: Boolean(row.is_active),
    bounds,
    bands: describeBands(bounds),
  };
}

async function fetchScale(db: Database, scaleId: number): Promise<ClinicalScale> {
  const row = await db.get<ScaleRow>(
    `SELECT ${SCALE_COLUMNS} FROM clinical_scales WHERE id = ?`,
    scaleId
  );
  if (!row) throw new ClinicalScaleError('Escala não encontrada.', 404);
  return scaleDict(db, row);
}

async function validateScaleName(
  db: Database,
  name: unknown,
  excludeId?: number
): Promise<string> {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!clean) throw new ClinicalScaleError('Informe um nome para a escala.');
  if (clean.length > 80) {
    throw new ClinicalScaleError('O nome da escala deve ter no máximo 80 caracteres.');
  }
  if (clean.toLowerCase() === STANDARD_SCALE_NAME.toLowerCase() && excludeId === undefined) {
    throw new ClinicalScaleError(`O nome '${STANDARD_SCALE_NAME}' está reservado.`);
  }
  let query = 'SELECT id FROM clinical_scales WHERE name = ? COLLATE NOCASE';
  const params: Array<string | number> = [clean];
  if (excludeId !== undefined) {
    query += ' AND id != ?';
    params.push(excludeId);
  }
  const existing = await db.get(query, ...params);
  if (existing) {
    throw new ClinicalScaleError(`Já existe uma escala com o nome '${clean}'.`);
  }
  return clean;
}

export async function listScales(db: Database): Promise<ClinicalScale[]> {
  const rows = await db.all<ScaleRow[]>(
    `SELECT ${SCALE_COLUMNS} FROM clinical_scales ` +
      "ORDER BY CASE kind WHEN 'standard' THEN 0 ELSE 1 END, name COLLATE NOCASE"
  );
  const scales: ClinicalScale[] = [];
  for (const row of rows) scales.push(await scaleDict(db, row));
  return scales;
}

export async function getScale(db: Database, scaleId: number): Promise<ClinicalScale> {
  return fetchScale(db, scaleId);
}

export async function getActiveScale(db: Database): Promise<ClinicalScale> {
  await initClinicalScales(db);
  const row = await db.get<ScaleRow>(
    `SELECT ${SCALE_COLUMNS} FROM clinical_scales WHERE is_active = 1 LIMIT 1`
  );
  if (!row) throw new ClinicalScaleError('Nenhuma escala ativa encontrada.', 500);
  return scaleDict(db, row);
}

export async function createScale(
  db: Database,
  name: unknown,
  bounds?: unknown
): Promise<ClinicalScale> {
  const validBounds = validateBounds(bounds === undefined || bounds === null ? BASE_CUSTOM_BOUNDS : bounds);
  const cleanName = await validateScaleName(db, name);
  const scaleId = await insertScale(db, cleanName, 'custom', validBounds);
  return fetchScale(db, scaleId);
}

export async function updateScale(
  db: Database,
  scaleId: number,
  changes: { name?: unknown; bounds?: unknown }
): Promise<ClinicalScale> {
  if (changes.name === undefined && changes.bounds === undefined) {
    throw new ClinicalScaleError('Informe o nome ou os limites a atualizar.');
  }
  const scale = await fetchScale(db, scaleId);
  if (scale.kind === 'standard') {
    throw new ClinicalScaleError('A escala padrão médica é fixa e não pode ser editada.');
  }
  // Validar tudo antes de gravar, para não deixar a escala a meio.
  const cleanName =
    changes.name === undefined ? undefined : await validateScaleName(db, changes.name, scaleId);
  const validBounds = changes.bounds === undefined ? undefined : validateBounds(changes.bounds);
  if (cleanName !== undefined) {
    await db.run(
      "UPDATE clinical_scales SET name = ?, updated_at = datetime('now') WHERE id = ?",
      cleanName,
      scaleId
    );
  }
  if (validBounds !== undefined) {
    await replaceScaleBands(db, scaleId, validBounds);
    await db.run(
      "UPDATE clinical_scales SET updated_at = datetime('now') WHERE id = ?",
      scaleId
    );
  }
  return fetchScale(db, scaleId);
}

export async function deleteScale(db: Database, scaleId: number): Promise<boolean> {
  const scale = await fetchScale(db, scaleId);
  if (scale.kind === 'standard') {
    throw new ClinicalScaleError('A escala padrão médica não pode ser excluída.');
  }
  if (scale.is_active) {
    throw new ClinicalScaleError(
      'A escala ativa não pode ser excluída. Ative outra escala primeiro.'
    );
  }
  await db.run('DELETE FROM clinical_scales WHERE id = ?', scaleId);
  return true;
}

export async function duplicateScale(
  db: Database,
  scaleId: number,
  newName?: unknown
): Promise<ClinicalScale> {
  const scale = await fetchScale(db, scaleId);
  let cleanName: string;
  if (newName === undefined || newName === null) {
    const baseName = `Cópia de ${scale.name}`;
    let candidate = baseName;
    let suffix = 2;
    while (
      await db.get('SELECT 1 AS found FROM clinical_scales WHERE name = ? COLLATE NOCASE', candidate)
    ) {
      candidate = `${baseName} (${suffix})`;
      suffix += 1;
    }
    cleanName = candidate;
  } else {
    cleanName = await validateScaleName(db, newName);
  }
  const newId = await insertScale(db, cleanName, 'custom', scale.bounds);
  return fetchScale(db, newId);
}

export async function activateScale(db: Database, scaleId: number): Promise<ClinicalScale> {
  await fetchScale(db, scaleId);
  await db.run('UPDATE clinical_scales SET is_active = 0 WHERE is_active = 1');
  await db.run(
    "UPDATE clinical_scales SET is_active = 1, updated_at = datetime('now') WHERE id = ?",
    scaleId
  );
  return fetchScale(db, scaleId);
}

/** Repõe os valores base (personalização inicial) numa escala personalizável. */
export async function resetScale(db: Database, scaleId: number): Promise<ClinicalScale> {
  const scale = await fetchScale(db, scaleId);
  if (scale.kind === 'standard') {
    throw new ClinicalScaleError('A escala padrão médica já tem os valores oficiais fixos.');
  }
  await replaceScaleBands(db, scaleId, BASE_CUSTOM_BOUNDS);
  await db.run(
    "UPDATE clinical_scales SET updated_at = datetime('now') WHERE id = ?",
    scaleId
  );
  return fetchScale(db, scaleId);
}
