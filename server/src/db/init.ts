import { initSchema } from './index.js';

async function main() {
  console.log('Inicializando banco de dados...');
  await initSchema();
  console.log('Schema criado com sucesso!');
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });