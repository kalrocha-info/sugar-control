import XLSX from 'xlsx';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { getDb } from '../db/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = join(__filename, '..');

const EXCEL_PATH = join(__dirname, '..', '..', '..', '00_MEDICAO-GLICEMIA.xlsm');

function excelSerialToDate(serial: number): string {
  const utcDays = Math.floor(serial - 25569);
  const date = new Date(utcDays * 86400 * 1000);
  return date.toISOString().split('T')[0];
}

function excelSerialToTime(serial: number): string {
  const fraction = serial - Math.floor(serial);
  const totalSeconds = Math.round(fraction * 86400);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function estimateHbA1c(glucose: number): number {
  return Math.round(((glucose + 46.7) / 28.7) * 10) / 10;
}

async function main() {
  const db = await getDb();

  console.log('Lendo arquivo Excel:', EXCEL_PATH);
  const wb = XLSX.readFile(EXCEL_PATH);
  const ws = wb.Sheets['Medicoes'];
  const data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  console.log(`Encontradas ${data.length - 1} linhas de dados`);

  const types = await db.all('SELECT id, name FROM measurement_types') as { id: number; name: string }[];
  const typeMap = new Map(types.map(t => [t.name, t.id]));

  let imported = 0;
  let skipped = 0;

  for (let i = 1; i < data.length; i++) {
    const row = data[i] as any[];
    if (!row || row.length < 5) continue;

    const [id, dateSerial, timeSerial, typeName, glucose, notes] = row;

    if (!dateSerial || !glucose) {
      skipped++;
      continue;
    }

    const typeId = typeMap.get(String(typeName).trim());
    if (!typeId) {
      console.warn(`Tipo desconhecido: "${typeName}" - linha ${i + 1}`);
      skipped++;
      continue;
    }

    const date = excelSerialToDate(Number(dateSerial));
    const time = excelSerialToTime(Number(timeSerial));
    const hba1c = estimateHbA1c(Number(glucose));

    await db.run(
      `INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated, created_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
      date, time, typeId, Number(glucose), String(notes || ''), hba1c
    );
    imported++;
  }

  console.log(`Importação concluída: ${imported} importados, ${skipped} ignorados`);
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });