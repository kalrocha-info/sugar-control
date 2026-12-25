import express, { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { getDb, initSchema } from './db/index.js';
import {
  activateScale,
  createScale,
  deleteScale,
  duplicateScale,
  getActiveScale,
  getScale,
  listScales,
  resetScale,
  updateScale,
} from './db/scales.js';
import {
  BAND_COUNT,
  ClinicalScaleError,
  bandIndexFor,
  classify,
  describeBands,
} from './clinical.js';
import { z } from 'zod';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const app = express();
const apiToken = process.env.SUGAR_CONTROL_API_TOKEN ?? '';

app.use((req: Request, res: Response, next: NextFunction) => {
  if (!['127.0.0.1', 'localhost'].includes(req.hostname.toLowerCase())) {
    return res.status(403).json({ error: 'Host não permitido' });
  }
  if (req.path === '/health') return next();
  if (!apiToken) {
    return res.status(503).json({ error: 'Token da API não configurado' });
  }

  const authorization = req.get('authorization') ?? '';
  const suppliedToken = Buffer.from(authorization.replace(/^Bearer\s+/i, ''));
  const expectedToken = Buffer.from(apiToken);
  if (
    !authorization.toLowerCase().startsWith('bearer ') ||
    suppliedToken.length !== expectedToken.length ||
    !timingSafeEqual(suppliedToken, expectedToken)
  ) {
    return res.status(401).json({ error: 'Não autorizado' });
  }
  next();
});
app.use(express.json());

const estimateHbA1c = (glucose: number): number =>
  Math.round(((glucose + 46.7) / 28.7) * 10) / 10;

// Distribuição pelas 9 faixas da escala ativa (rótulos médicos iguais na
// padrão e nas personalizáveis; só os valores dos intervalos mudam).
function computeDistribution(glucoseValues: number[], bounds: number[]) {
  const bandCounts = new Array<number>(BAND_COUNT).fill(0);
  for (const value of glucoseValues) {
    bandCounts[bandIndexFor(value, bounds)] += 1;
  }
  const distribution = describeBands(bounds).map((band) => ({
    ...band,
    count: bandCounts[band.index],
  }));
  const severityCounts = (indexes: number[]) => {
    const counts: Record<string, number> = { Alerta: 0, 'Crítico': 0, Grave: 0, Extremo: 0 };
    for (const index of indexes) {
      counts[distribution[index].severity] += bandCounts[index];
    }
    counts.total = Object.values(counts).reduce((acc, value) => acc + value, 0);
    return counts;
  };
  return {
    distribution,
    bandCounts,
    alerts: {
      hypoglycemia: severityCounts([0, 1, 2, 3]),
      hyperglycemia: severityCounts([5, 6, 7, 8]),
    },
  };
}

function withClassification<T extends { glucose: number }>(row: T, bounds: number[]) {
  return { ...row, classification: classify(row.glucose, bounds) };
}

async function getTypeId(db: any, name: string): Promise<number | null> {
  const row = await db.get('SELECT id FROM measurement_types WHERE name = ?', name);
  return row?.id ?? null;
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function isValidTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = match[3] ? Number(match[3]) : 0;
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 && s >= 0 && s <= 59;
}

const isoDateSchema = z.string().refine(isValidIsoDate, { message: 'Data inválida (use AAAA-MM-DD)' });
const timeSchema = z.string().refine(isValidTime, { message: 'Hora inválida (use HH:MM)' });
const idParamSchema = z.coerce.number().int().positive();

const measurementCreateSchema = z.object({
  date: isoDateSchema,
  time: timeSchema,
  type: z.string().min(1),
  glucose: z.number().int().min(20).max(600),
  notes: z.string().optional(),
});

const dateRangeQuerySchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

const trendsQuerySchema = dateRangeQuerySchema.extend({
  interval: z.enum(['hour', 'day', 'week', 'month', 'year']).default('day'),
});

const measurementQuerySchema = dateRangeQuerySchema.extend({
  type: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  sort: z.enum(['asc', 'desc']).default('desc'),
  sort_by: z.enum(['date', 'type', 'glucose']).default('date'),
});

function buildDateWhere(from?: string, to?: string, alias = ''): { where: string; params: string[] } {
  const col = alias ? `${alias}.date` : 'date';
  let where = 'WHERE 1=1';
  const params: string[] = [];
  if (from) { where += ` AND ${col} >= ?`; params.push(from); }
  if (to) { where += ` AND ${col} <= ?`; params.push(to); }
  return { where, params };
}

const asyncHandler = (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

app.get('/health', (_req: Request, res: Response) => res.json({ ok: true }));

app.post('/api/database/backup', asyncHandler(async (req: Request, res: Response) => {
  const destination = typeof req.body?.destination === 'string' ? req.body.destination : '';
  if (!destination) return res.status(400).json({ error: 'Destino obrigatório' });
  const { backupDatabase } = await import('./db/index.js');
  const result = await backupDatabase(destination);
  res.status(201).json({ path: result });
}));

app.post('/api/database/export', asyncHandler(async (req: Request, res: Response) => {
  const destination = typeof req.body?.destination === 'string' ? req.body.destination : '';
  if (!destination) return res.status(400).json({ error: 'Destino obrigatório' });
  const { exportDatabase } = await import('./db/index.js');
  const result = await exportDatabase(destination);
  res.status(201).json({ path: result });
}));

app.post('/api/database/import', asyncHandler(async (req: Request, res: Response) => {
  const source = typeof req.body?.source === 'string' ? req.body.source : '';
  if (!source) return res.status(400).json({ error: 'Arquivo obrigatório' });
  const { importDatabase } = await import('./db/index.js');
  await importDatabase(source);
  await initSchema();
  res.json({ ok: true });
}));

app.get('/api/types', asyncHandler(async (_req: Request, res: Response) => {
  const db = await getDb();
  const types = await db.all('SELECT id, name, display_order, description FROM measurement_types ORDER BY display_order');
  res.json(types);
}));

// Escalas clínicas: mesma autenticação/token das restantes rotas; o IPC do
// Electron só encaminha estes endpoints/métodos (allowlist em main.cjs).
app.get('/api/scales', asyncHandler(async (_req: Request, res: Response) => {
  const db = await getDb();
  res.json({ data: await listScales(db) });
}));

app.get('/api/scales/active', asyncHandler(async (_req: Request, res: Response) => {
  const db = await getDb();
  res.json(await getActiveScale(db));
}));

app.post('/api/scales', asyncHandler(async (req: Request, res: Response) => {
  const db = await getDb();
  const scale = await createScale(db, req.body?.name, req.body?.bounds);
  res.status(201).json(scale);
}));

app.get('/api/scales/:id', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'ID inválido' });
  const db = await getDb();
  res.json(await getScale(db, idParsed.data));
}));

app.put('/api/scales/:id', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'ID inválido' });
  const db = await getDb();
  const scale = await updateScale(db, idParsed.data, {
    name: req.body?.name,
    bounds: req.body?.bounds,
  });
  res.json(scale);
}));

app.delete('/api/scales/:id', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'ID inválido' });
  const db = await getDb();
  await deleteScale(db, idParsed.data);
  res.json({ ok: true });
}));

app.post('/api/scales/:id/duplicate', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'ID inválido' });
  const db = await getDb();
  const scale = await duplicateScale(db, idParsed.data, req.body?.name);
  res.status(201).json(scale);
}));

app.post('/api/scales/:id/activate', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'ID inválido' });
  const db = await getDb();
  res.json(await activateScale(db, idParsed.data));
}));

app.post('/api/scales/:id/reset', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) return res.status(400).json({ error: 'ID inválido' });
  const db = await getDb();
  res.json(await resetScale(db, idParsed.data));
}));

app.post('/api/measurements', asyncHandler(async (req: Request, res: Response) => {
  const parsed = measurementCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Dados inválidos', details: parsed.error.flatten() });
  }
  const { date, time, type, glucose, notes } = parsed.data;

  const db = await getDb();
  const typeId = await getTypeId(db, type);
  if (!typeId) {
    return res.status(400).json({ error: `Tipo de medição inválido: ${type}` });
  }

  const hba1c = estimateHbA1c(glucose);
  const result = await db.run(
    `INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
    date, time, typeId, glucose, notes ?? '', hba1c
  );

  const activeScale = await getActiveScale(db);
  res.status(201).json(withClassification(
    { id: result.lastID, date, time, type, glucose, notes, hba1c_estimated: hba1c },
    activeScale.bounds
  ));
}));

app.put('/api/measurements/:id', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) {
    return res.status(400).json({ error: 'ID inválido' });
  }
  const parsed = measurementCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Dados inválidos', details: parsed.error.flatten() });
  }
  const { date, time, type, glucose, notes } = parsed.data;
  const db = await getDb();
  const typeId = await getTypeId(db, type);
  if (!typeId) return res.status(400).json({ error: `Tipo de medição inválido: ${type}` });

  const hba1c = estimateHbA1c(glucose);
  const result = await db.run(
    `UPDATE measurements
     SET date = ?, time = ?, type_id = ?, glucose = ?, notes = ?, hba1c_estimated = ?
     WHERE id = ?`,
    date, time, typeId, glucose, notes ?? '', hba1c, idParsed.data
  );
  if (result.changes === 0) return res.status(404).json({ error: 'Não encontrado' });
  const activeScale = await getActiveScale(db);
  res.json(withClassification(
    { id: idParsed.data, date, time, type, glucose, notes: notes ?? '', hba1c_estimated: hba1c },
    activeScale.bounds
  ));
}));

app.get('/api/measurements', asyncHandler(async (req: Request, res: Response) => {
  const parsed = measurementQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
  }
  const { from, to, type, limit, offset, sort, sort_by } = parsed.data;

  const db = await getDb();
  let where = 'WHERE 1=1';
  const params: any[] = [];

  if (from) { where += ' AND date >= ?'; params.push(from); }
  if (to) { where += ' AND date <= ?'; params.push(to); }
  if (type) {
    const typeId = await getTypeId(db, type);
    if (!typeId) return res.status(400).json({ error: `Tipo inválido: ${type}` });
    where += ' AND type_id = ?'; params.push(typeId);
  }

  const orderBy = sort_by === 'type'
    ? 'mt.display_order'
    : sort_by === 'glucose'
      ? 'm.glucose'
      : 'm.date, m.time';
  const rows = await db.all(`
    SELECT m.id, m.date, m.time, m.glucose, m.notes, m.hba1c_estimated, m.created_at,
           mt.name as type, mt.display_order
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${where}
    ORDER BY ${orderBy} ${sort === 'asc' ? 'ASC' : 'DESC'}
    LIMIT ? OFFSET ?
  `, ...params, limit, offset);

  const totalRow = await db.get(`SELECT COUNT(*) as c FROM measurements ${where}`, ...params);
  const total = totalRow?.c ?? 0;

  const activeScale = await getActiveScale(db);
  res.json({
    data: rows.map((row: any) => withClassification(row, activeScale.bounds)),
    total,
    limit,
    offset,
    active_scale: {
      id: activeScale.id,
      name: activeScale.name,
      kind: activeScale.kind,
      bounds: activeScale.bounds,
      bands: activeScale.bands,
    },
  });
}));

app.get('/api/measurements/:id', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) {
    return res.status(400).json({ error: 'ID inválido' });
  }
  const db = await getDb();
  const row = await db.get(`
    SELECT m.id, m.date, m.time, m.glucose, m.notes, m.hba1c_estimated, m.created_at,
           mt.name as type, mt.display_order
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    WHERE m.id = ?
  `, idParsed.data);
  if (!row) return res.status(404).json({ error: 'Não encontrado' });
  const activeScale = await getActiveScale(db);
  res.json(withClassification(row, activeScale.bounds));
}));

app.delete('/api/measurements/:id', asyncHandler(async (req: Request, res: Response) => {
  const idParsed = idParamSchema.safeParse(req.params.id);
  if (!idParsed.success) {
    return res.status(400).json({ error: 'ID inválido' });
  }
  const db = await getDb();
  const result = await db.run('DELETE FROM measurements WHERE id = ?', idParsed.data);
  if (result.changes === 0) return res.status(404).json({ error: 'Não encontrado' });
  res.json({ ok: true });
}));

app.get('/api/dashboard/summary', asyncHandler(async (req: Request, res: Response) => {
  const parsed = dateRangeQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
  }
  const { from, to } = parsed.data;
  const db = await getDb();
  const { where, params } = buildDateWhere(from, to);
  const { where: whereM, params: paramsM } = buildDateWhere(from, to, 'm');

  const general = await db.get(`
    SELECT COUNT(*) as total, AVG(glucose) as avg_glucose,
           MIN(glucose) as min_glucose, MAX(glucose) as max_glucose,
           MAX(date) as last_date
    FROM measurements ${where}
  `, ...params);

  const byType = await db.all(`
    SELECT mt.name as type, COUNT(*) as count, AVG(glucose) as avg_glucose,
           MIN(glucose) as min_glucose, MAX(glucose) as max_glucose
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${whereM}
    GROUP BY mt.id, mt.name, mt.display_order
    ORDER BY mt.display_order
  `, ...paramsM);

  const lastMeasurement = await db.get(`
    SELECT m.glucose, m.date, m.time, mt.name as type
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${whereM}
    ORDER BY m.date DESC, m.time DESC
    LIMIT 1
  `, ...paramsM);

  const avgGlucose = general?.avg_glucose ?? 0;
  const hba1cEstimated = avgGlucose > 0 ? estimateHbA1c(avgGlucose) : null;

  // Apenas informativo; já não define alvo nem alertas (como no Flet).
  const isDiabetic = hba1cEstimated !== null && hba1cEstimated >= 6.5;

  // Uma só escala ativa classifica tudo: % no alvo, alertas e distribuição
  // seguem as suas faixas e os mesmos rótulos médicos, seja a padrão
  // internacional ou uma personalizável.
  const activeScale = await getActiveScale(db);
  const glucoseRows = await db.all<Array<{ glucose: number }>>(
    `SELECT glucose FROM measurements ${where}`,
    ...params
  );
  const { distribution, bandCounts, alerts } = computeDistribution(
    glucoseRows.map((row) => row.glucose),
    activeScale.bounds
  );
  // "% no alvo" é a faixa Ideal (Normoglicemia) da escala ativa,
  // inclusiva nos dois extremos.
  const inTargetCount = bandCounts[4];

  const dailyRows = await db.all(`
    SELECT date, AVG(glucose) as avg_glucose, COUNT(*) as count
    FROM measurements ${where}
    GROUP BY date
  `, ...params);

  const totalCount = general?.total ?? 0;
  const daysWithMeasurements = dailyRows.length;
  const avgMeasurementsPerDay = daysWithMeasurements > 0
    ? Math.round((totalCount / daysWithMeasurements) * 10) / 10
    : 0;
  const avgDailyGlucose = daysWithMeasurements > 0
    ? Math.round((dailyRows.reduce((acc, row) => acc + (row.avg_glucose ?? 0), 0) / daysWithMeasurements) * 10) / 10
    : 0;

  const pctInTarget = totalCount > 0 ? Math.round(inTargetCount / totalCount * 100) : 0;

  res.json({
    total: totalCount,
    avg_glucose: Math.round(avgGlucose * 10) / 10,
    days_with_measurements: daysWithMeasurements,
    avg_measurements_per_day: avgMeasurementsPerDay,
    avg_daily_glucose: avgDailyGlucose,
    min_glucose: general?.min_glucose,
    max_glucose: general?.max_glucose,
    hba1c_estimated: hba1cEstimated,
    is_diabetic: isDiabetic,
    pct_in_target: pctInTarget,
    in_target_count: inTargetCount,
    active_scale: {
      id: activeScale.id,
      name: activeScale.name,
      kind: activeScale.kind,
      bounds: activeScale.bounds,
      bands: activeScale.bands,
    },
    alerts,
    distribution,
    last_measurement: lastMeasurement
      ? withClassification(lastMeasurement, activeScale.bounds)
      : lastMeasurement,
    by_type: byType,
  });
}));

app.get('/api/dashboard/trends', asyncHandler(async (req: Request, res: Response) => {
  const parsed = trendsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
  }
  const { from, to, interval } = parsed.data;
  const db = await getDb();
  const { where, params } = buildDateWhere(from, to);

  let dateFormat = "date";
  if (interval === 'hour') dateFormat = "date || ' ' || substr(time,1,2) || ':00'";
  else if (interval === 'week') dateFormat = "strftime('%Y-%W', date)";
  else if (interval === 'month') dateFormat = "strftime('%Y-%m', date)";
  else if (interval === 'year') dateFormat = "strftime('%Y', date)";

  const rows = await db.all(`
    SELECT ${dateFormat} as period,
           AVG(glucose) as avg_glucose,
           COUNT(*) as count
    FROM measurements
    ${where}
    GROUP BY ${dateFormat}
    ORDER BY period
  `, ...params);

  res.json({ interval, data: rows });
}));

app.get('/api/dashboard/distribution', asyncHandler(async (req: Request, res: Response) => {
  const parsed = dateRangeQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
  }
  const { from, to } = parsed.data;
  const db = await getDb();
  const { where, params } = buildDateWhere(from, to);
  const activeScale = await getActiveScale(db);
  const glucoseRows = await db.all<Array<{ glucose: number }>>(
    `SELECT glucose FROM measurements ${where}`,
    ...params
  );
  const { distribution } = computeDistribution(
    glucoseRows.map((row) => row.glucose),
    activeScale.bounds
  );
  res.json({
    data: distribution,
    active_scale: {
      id: activeScale.id,
      name: activeScale.name,
      kind: activeScale.kind,
      bounds: activeScale.bounds,
      bands: activeScale.bands,
    },
  });
}));

app.get('/api/dashboard/by-type', asyncHandler(async (req: Request, res: Response) => {
  const parsed = dateRangeQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
  }
  const { from, to } = parsed.data;
  const db = await getDb();
  const { where, params } = buildDateWhere(from, to, 'm');

  const rows = await db.all(`
    SELECT mt.name as type, mt.display_order,
           json_group_array(glucose) as glucose_values,
           COUNT(*) as count,
           AVG(glucose) as avg_glucose,
           MIN(glucose) as min_glucose,
           MAX(glucose) as max_glucose
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${where}
    GROUP BY mt.id, mt.name, mt.display_order
    ORDER BY mt.display_order
  `, ...params);

  res.json({
    data: rows.map(r => ({
      ...r,
      values: JSON.parse(r.glucose_values as string).sort((a: number, b: number) => a - b)
    }))
  });
}));

app.get('/api/dashboard/weekly', asyncHandler(async (req: Request, res: Response) => {
  const parsed = dateRangeQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
  }
  const { from, to } = parsed.data;
  const db = await getDb();
  const { where, params } = buildDateWhere(from, to);

  const rows = await db.all(`
    SELECT
      CAST(strftime('%w', date) AS INTEGER) as dow,
      CAST(strftime('%H', time) AS INTEGER) as hour,
      AVG(glucose) as avg_glucose,
      COUNT(*) as count
    FROM measurements
    ${where}
    GROUP BY dow, hour
    ORDER BY dow, hour
  `, ...params);

  const activeScale = await getActiveScale(db);
  res.json({
    data: rows.map((row: any) => ({
      ...row,
      classification: classify(row.avg_glucose, activeScale.bounds),
    })),
    active_scale: {
      id: activeScale.id,
      name: activeScale.name,
      kind: activeScale.kind,
      bounds: activeScale.bounds,
      bands: activeScale.bands,
    },
  });
}));

const PORT = Number(process.env.PORT || 3001);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint não encontrado' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ClinicalScaleError) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor' });
});

export { app };

async function start() {
  await initSchema();
  app.listen(PORT, '127.0.0.1', () =>
    console.log(`Server running on http://127.0.0.1:${PORT}`)
  );
}

const currentFile = resolve(fileURLToPath(import.meta.url));
const entryFile = process.argv[1] ? resolve(process.argv[1]) : '';
if (currentFile === entryFile) {
  start().catch((error) => {
    console.error('Falha ao iniciar o servidor:', error);
    process.exit(1);
  });
}