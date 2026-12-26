import { execFile } from 'node:child_process';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'node:util';
import { closeDb, getDb, initSchema } from '../db/index.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = join(__filename, '..');

// Caminho por argumento ou ambiente; por omissão, a planilha na raiz do
// projeto, como antes.
const EXCEL_PATH =
  process.argv[2] ||
  process.env.SUGAR_CONTROL_EXCEL_PATH ||
  join(__dirname, '..', '..', '..', '00_MEDICAO-GLICEMIA.xlsm');

function estimateHbA1c(glucose: number): number {
  return Math.round(((glucose + 46.7) / 28.7) * 10) / 10;
}

async function main() {
  await initSchema();
  const db = await getDb();

  console.log('Lendo arquivo Excel:', EXCEL_PATH);
  const parserPath = join(__dirname, 'read_excel_for_import.py');
  const { stdout } = await execFileAsync(
    process.env.SUGAR_CONTROL_PYTHON || 'python',
    [parserPath, EXCEL_PATH],
    { maxBuffer: 16 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout) as {
    rows: Array<{
      date: string;
      time: string;
      type: string;
      glucose: number | string;
      notes: string;
    }>;
  };
  if (!Array.isArray(parsed.rows)) {
    throw new Error('O importador Excel retornou dados inválidos.');
  }

  console.log(`Encontradas ${parsed.rows.length} linhas de dados`);

  const types = await db.all('SELECT id, name FROM measurement_types') as { id: number; name: string }[];
  const typeMap = new Map(types.map(t => [t.name, t.id]));

  let imported = 0;
  let skipped = 0;

  for (const [index, row] of parsed.rows.entries()) {
    // Arredondar (não truncar) e hora HH:MM, como no Flet, para a
    // deduplicação funcionar entre stacks.
    const glucose = Math.round(Number(row.glucose));
    const time = typeof row.time === 'string' ? row.time.slice(0, 5) : row.time;
    if (!row.date || !time || !row.type || !Number.isFinite(glucose) || glucose < 20 || glucose > 600) {
      skipped++;
      continue;
    }

    const typeId = typeMap.get(row.type);
    if (!typeId) {
      console.warn(`Tipo desconhecido: "${row.type}" - linha ${index + 2}`);
      skipped++;
      continue;
    }

    const exists = await db.get(
      'SELECT 1 FROM measurements WHERE date = ? AND substr(time, 1, 5) = ? AND type_id = ? AND glucose = ? LIMIT 1',
      row.date, time, typeId, glucose
    );
    if (exists) {
      skipped++;
      continue;
    }

    const hba1c = estimateHbA1c(glucose);

    await db.run(
      `INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated, created_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
      row.date, time, typeId, glucose, row.notes, hba1c
    );
    imported++;
  }

  console.log(`Importação concluída: ${imported} importados, ${skipped} ignorados`);
  await closeDb();
}

main().catch(e => { console.error(e); process.exit(1); });