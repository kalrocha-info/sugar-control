import express from 'express';
import cors from 'cors';
import { getDb } from './db/index.js';
import { z } from 'zod';
const app = express();
app.use(cors());
app.use(express.json());
const estimateHbA1c = (glucose) => Math.round(((glucose + 46.7) / 28.7) * 10) / 10;
async function getTypeId(db, name) {
    const row = await db.get('SELECT id FROM measurement_types WHERE name = ?', name);
    return row?.id ?? null;
}
const measurementCreateSchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    type: z.string().min(1),
    glucose: z.number().int().min(20).max(600),
    notes: z.string().optional(),
});
const measurementQuerySchema = z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    type: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(1000).default(100),
    offset: z.coerce.number().int().min(0).default(0),
});
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/api/types', asyncHandler(async (_req, res) => {
    const db = await getDb();
    const types = await db.all('SELECT id, name, display_order, description FROM measurement_types ORDER BY display_order');
    res.json(types);
}));
app.post('/api/measurements', asyncHandler(async (req, res) => {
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
    const result = await db.run(`INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`, date, time, typeId, glucose, notes ?? '', hba1c);
    res.status(201).json({ id: result.lastID, date, time, type, glucose, notes, hba1c_estimated: hba1c });
}));
app.get('/api/measurements', asyncHandler(async (req, res) => {
    const parsed = measurementQuerySchema.safeParse(req.query);
    if (!parsed.success) {
        return res.status(400).json({ error: 'Query inválida', details: parsed.error.flatten() });
    }
    const { from, to, type, limit, offset } = parsed.data;
    const db = await getDb();
    let where = 'WHERE 1=1';
    const params = [];
    if (from) {
        where += ' AND date >= ?';
        params.push(from);
    }
    if (to) {
        where += ' AND date <= ?';
        params.push(to);
    }
    if (type) {
        const typeId = await getTypeId(db, type);
        if (!typeId)
            return res.status(400).json({ error: `Tipo inválido: ${type}` });
        where += ' AND type_id = ?';
        params.push(typeId);
    }
    const rows = await db.all(`
    SELECT m.id, m.date, m.time, m.glucose, m.notes, m.hba1c_estimated, m.created_at,
           mt.name as type, mt.display_order
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${where}
    ORDER BY m.date DESC, m.time DESC
    LIMIT ? OFFSET ?
  `, ...params, limit, offset);
    const totalRow = await db.get(`SELECT COUNT(*) as c FROM measurements ${where}`, ...params);
    const total = totalRow?.c ?? 0;
    res.json({ data: rows, total, limit, offset });
}));
app.get('/api/measurements/:id', asyncHandler(async (req, res) => {
    const db = await getDb();
    const row = await db.get(`
    SELECT m.id, m.date, m.time, m.glucose, m.notes, m.hba1c_estimated, m.created_at,
           mt.name as type, mt.display_order
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    WHERE m.id = ?
  `, req.params.id);
    if (!row)
        return res.status(404).json({ error: 'Não encontrado' });
    res.json(row);
}));
app.delete('/api/measurements/:id', asyncHandler(async (req, res) => {
    const db = await getDb();
    const result = await db.run('DELETE FROM measurements WHERE id = ?', req.params.id);
    if (result.changes === 0)
        return res.status(404).json({ error: 'Não encontrado' });
    res.json({ ok: true });
}));
app.get('/api/dashboard/summary', asyncHandler(async (req, res) => {
    const { from, to } = req.query;
    const db = await getDb();
    let where = 'WHERE 1=1';
    const params = [];
    if (from) {
        where += ' AND date >= ?';
        params.push(from);
    }
    if (to) {
        where += ' AND date <= ?';
        params.push(to);
    }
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
    ${where}
    GROUP BY mt.id, mt.name, mt.display_order
    ORDER BY mt.display_order
  `, ...params);
    const lastMeasurement = await db.get(`
    SELECT m.glucose, m.date, m.time, mt.name as type
    FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${where}
    ORDER BY m.date DESC, m.time DESC
    LIMIT 1
  `, ...params);
    const avgGlucose = general?.avg_glucose ?? 0;
    const hba1cEstimated = avgGlucose > 0 ? estimateHbA1c(avgGlucose) : null;
    // Determine profile based on HbA1c: >= 6.5% = diabetic profile
    const isDiabetic = hba1cEstimated !== null && hba1cEstimated >= 6.5;
    // Dynamic target ranges based on profile
    const targetMin = isDiabetic ? 80 : 70;
    const targetMax = isDiabetic ? 140 : 100; // fasting target for non-diabetic
    const alertThreshold = isDiabetic ? 180 : 140;
    // In-target count (simplified: all measurements between targetMin and targetMax for diabetic, or fasting 70-100 / post-prandial <140 for non-diabetic)
    const inTarget = await db.get(`
    SELECT COUNT(*) as c FROM measurements m
    JOIN measurement_types mt ON m.type_id = mt.id
    ${where}
    AND (
      ${isDiabetic
        ? `glucose BETWEEN ${targetMin} AND ${targetMax}`
        : `(mt.name = 'Jejum' AND glucose BETWEEN 70 AND 100) OR (mt.name != 'Jejum' AND glucose < 140)`}
    )
  `, ...params);
    // Alert counts (only for diabetic profile)
    let alerts = { hipo_alerta: 0, hiper_alerta: 0, grave: 0, gravissimo: 0 };
    if (isDiabetic) {
        const alertData = await db.get(`
      SELECT
        SUM(CASE WHEN glucose < 80 THEN 1 ELSE 0 END) as hipo_alerta,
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
    const pctInTarget = (general?.total ?? 0) > 0 ? Math.round((inTarget?.c ?? 0) / (general?.total ?? 1) * 100) : 0;
    res.json({
        total: general?.total ?? 0,
        avg_glucose: Math.round(avgGlucose * 10) / 10,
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
app.get('/api/dashboard/trends', asyncHandler(async (req, res) => {
    const { from, to, interval = 'day' } = req.query;
    const db = await getDb();
    let where = 'WHERE 1=1';
    const params = [];
    if (from) {
        where += ' AND date >= ?';
        params.push(from);
    }
    if (to) {
        where += ' AND date <= ?';
        params.push(to);
    }
    let dateFormat = "date";
    if (interval === 'week')
        dateFormat = "strftime('%Y-%W', date)";
    else if (interval === 'month')
        dateFormat = "strftime('%Y-%m', date)";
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
app.get('/api/dashboard/distribution', asyncHandler(async (req, res) => {
    const { from, to } = req.query;
    const db = await getDb();
    let where = 'WHERE 1=1';
    const params = [];
    if (from) {
        where += ' AND date >= ?';
        params.push(from);
    }
    if (to) {
        where += ' AND date <= ?';
        params.push(to);
    }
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
app.get('/api/dashboard/by-type', asyncHandler(async (req, res) => {
    const { from, to } = req.query;
    const db = await getDb();
    let where = 'WHERE 1=1';
    const params = [];
    if (from) {
        where += ' AND date >= ?';
        params.push(from);
    }
    if (to) {
        where += ' AND date <= ?';
        params.push(to);
    }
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
            values: JSON.parse(r.glucose_values).sort((a, b) => a - b)
        }))
    });
}));
app.get('/api/dashboard/weekly', asyncHandler(async (req, res) => {
    const { from, to } = req.query;
    const db = await getDb();
    let where = 'WHERE 1=1';
    const params = [];
    if (from) {
        where += ' AND date >= ?';
        params.push(from);
    }
    if (to) {
        where += ' AND date <= ?';
        params.push(to);
    }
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
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
//# sourceMappingURL=index.js.map