import { getDb } from './index.js';

const measurementTypes = [
  { name: 'Jejum', display_order: 1, description: 'Em jejum (mínimo 8h)' },
  { name: '2 hr após café', display_order: 2, description: '2 horas após café da manhã' },
  { name: 'Almoço', display_order: 3, description: 'Antes do almoço' },
  { name: '2 hr após almoço', display_order: 4, description: '2 horas após almoço' },
  { name: 'Almoço (2hr após)', display_order: 5, description: '2 horas após almoço (formato alternativo)' },
  { name: 'Jantar', display_order: 6, description: 'Antes do jantar' },
  { name: '2 hr após jantar', display_order: 7, description: '2 horas após jantar' },
  { name: 'Ceia', display_order: 8, description: 'Antes de dormir' },
  { name: 'Madrugada', display_order: 9, description: 'Durante a madrugada (3h-5h)' },
  { name: 'Controlo', display_order: 10, description: 'Medição de controlo genérica' },
];

const hba1cReference = [
  { hba1c_pct: 4.0, avg_glucose_mgdl: 68 },
  { hba1c_pct: 5.0, avg_glucose_mgdl: 97 },
  { hba1c_pct: 5.5, avg_glucose_mgdl: 111 },
  { hba1c_pct: 6.0, avg_glucose_mgdl: 126 },
  { hba1c_pct: 6.5, avg_glucose_mgdl: 140 },
  { hba1c_pct: 7.0, avg_glucose_mgdl: 154 },
  { hba1c_pct: 7.5, avg_glucose_mgdl: 169 },
  { hba1c_pct: 8.0, avg_glucose_mgdl: 183 },
  { hba1c_pct: 8.5, avg_glucose_mgdl: 197 },
  { hba1c_pct: 9.0, avg_glucose_mgdl: 212 },
  { hba1c_pct: 9.5, avg_glucose_mgdl: 226 },
  { hba1c_pct: 10.0, avg_glucose_mgdl: 240 },
  { hba1c_pct: 10.5, avg_glucose_mgdl: 255 },
  { hba1c_pct: 11.0, avg_glucose_mgdl: 269 },
  { hba1c_pct: 12.0, avg_glucose_mgdl: 298 },
];

async function main() {
  const db = await getDb();

  console.log('Seed: measurement_types...');
  for (const t of measurementTypes) {
    await db.run('INSERT OR IGNORE INTO measurement_types (name, display_order, description) VALUES (?, ?, ?)', t.name, t.display_order, t.description);
  }

  console.log('Seed: hba1c_reference...');
  for (const h of hba1cReference) {
    await db.run('INSERT OR IGNORE INTO hba1c_reference (hba1c_pct, avg_glucose_mgdl) VALUES (?, ?)', h.hba1c_pct, h.avg_glucose_mgdl);
  }

  console.log('Seed concluído!');
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });