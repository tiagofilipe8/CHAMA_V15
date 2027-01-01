// npm run backup -- "nota": o mesmo backup do botão de Configurações, pela linha de comando (antes de atualizar o servidor)
const backup = require('./services/backup');
const { pool } = require('./db');

(async () => {
  const nota = process.argv.slice(2).join(' ').trim();
  const b = await backup.createBackup({ motivo: 'atualizacao', nota });
  console.log(`Backup: ${b.name} (${(b.size / 1024).toFixed(0)} KB) · sistema ${b.anotacao.sistema} · banco ${b.anotacao.banco ?? 'sem número'}`);
  await pool.end();
})().catch((e) => { console.error('Falha no backup:', e.message); process.exit(1); });
