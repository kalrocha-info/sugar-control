import express, { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { getDb, initSchema } from './db/index.js';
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

  res.status(201).json({ id: result.lastID, date, time, type, glucose, notes, hba1c_estimated: hba1c });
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
  res.json({ id: idParsed.data, date, time, type, glucose, notes: notes ?? '', hba1c_estimated: hba1c });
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

  res.json({ data: rows, total, limit, offset });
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
  res.json(row);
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

  // Determine profile based on HbA1c: >= 6.5% = diabetic profile
  const isDiabetic = hba1cEstimated !== null && hba1cEstimated >= 6.5;

  // Dynamic target ranges based on profile
  const targetMin = 80;
  const targetMax = 140;

  const inTarget = isDiabetic
    ? await db.get(`
        SELECT COUNT(*) as c FROM measurements m
        ${whereM}
        AND m.glucose BETWEEN ? AND ?
      `, ...paramsM, targetMin, targetMax)
    : await db.get(`
        SELECT COUNT(*) as c FROM measurements m
        JOIN measurement_types mt ON m.type_id = mt.id
        ${whereM}
        AND ((mt.name = 'Jejum' AND m.glucose BETWEEN 70 AND 100) OR (mt.name != 'Jejum' AND m.glucose < 140))
      `, ...paramsM);

  // Alert counts (only for diabetic profile; hypoglycemia aligned to < 70 mg/dL)
  let alerts = { hipo_alerta: 0, hiper_alerta: 0, grave: 0, gravissimo: 0 };
  if (isDiabetic) {
    const alertData = await db.get(`
      SELECT
        SUM(CASE WHEN glucose < 70 THEN 1 ELSE 0 END) as hipo_alerta,
        SUM(CASE WHEN glucose > 180 AND glucose <= 250 THEN 1 ELSE 0 END) as hiper_alerta,
        SUM(CASE WHEN glucose > 250 AND glucose <= 300 THEN 1 ELSE 0 END) as grave,
        SUM(CASE WHEN glucose > 300 THEN 1 ELSE 0 END) as gravissimo
      FROM measurements ${where}
    `, ...params);
    alerts = {
      hipo_alerta: alertData?.hipo_alerta ?? 0,
      hiper_alerta: alertData?.hiper_alerta ?? 0,
      grave: alertData?.grave ?? 0,
      gravissimo: alertData?.gravissimo ?? 0,
    };
  }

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

  const pctInTarget = totalCount > 0 ? Math.round((inTarget?.c ?? 0) / totalCount * 100) : 0;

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
    alerts: {
      hipo_alerta: alerts?.hipo_alerta ?? 0,
      hiper_alerta: alerts?.hiper_alerta ?? 0,
      grave: alerts?.grave ?? 0,
      gravissimo: alerts?.gravissimo ?? 0,
    },
    last_measurement: lastMeasurement,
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

  const rows = await db.all(`
    SELECT
      CASE
        WHEN glucose < 70 THEN '<70'
        WHEN glucose BETWEEN 70 AND 100 THEN '70-100'
        WHEN glucose BETWEEN 101 AND 140 THEN '101-140'
        WHEN glucose BETWEEN 141 AND 180 THEN '141-180'
        WHEN glucose BETWEEN 181 AND 250 THEN '181-250'
        ELSE '>250'
      END as range,
      COUNT(*) as count
    FROM measurements
    ${where}
    GROUP BY range
    ORDER BY
      CASE range
        WHEN '<70' THEN 1
        WHEN '70-100' THEN 2
        WHEN '101-140' THEN 3
        WHEN '141-180' THEN 4
        WHEN '181-250' THEN 5
        ELSE 6
      END
  `, ...params);

  res.json({ data: rows });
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

  res.json({ data: rows });
}));

const PORT = Number(process.env.PORT || 3001);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint não encontrado' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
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