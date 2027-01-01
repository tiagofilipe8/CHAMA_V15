// Versão do banco de dados (22/12/2026), para bater com a versão do sistema.
//   O número do meio da versão do sistema é a versão do banco: o sistema v1.4.0 usa o banco 4. A lista fica em
//   banco-versoes.json, com a data, a nota do que mudou e a impressão (hash) da estrutura naquele número.
//   Mudou o schema.sql ou o migrations_inventory.js? Antes do commit:  npm run versionar-banco -- "o que mudou"
//   Cada banco guarda em qual versão está na tabela banco_versoes (gravada pelo npm run init).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ARQUIVO = path.join(__dirname, 'banco-versoes.json');
const ESTRUTURA = ['schema.sql', 'migrations_inventory.js'];
const ler = () => JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));

function impressao() {
  const h = crypto.createHash('sha256');
  // sem diferença entre CRLF e LF: o mesmo arquivo dá a mesma impressão em qualquer computador
  for (const f of ESTRUTURA) h.update(fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n'));
  return h.digest('hex').slice(0, 12);
}

function atual() {
  const lista = ler();
  const u = lista[lista.length - 1];
  const imp = impressao();
  return { numero: u.numero, nota: u.nota, data: u.data, impressao: imp, registrada: u.impressao === imp };
}

// em que versão o banco está. query: a do db.js ou a de uma conexão; null = banco de antes das versões
async function doBanco(query) {
  try {
    const { rows } = await query('SELECT numero, impressao, sistema, nota, aplicada_em FROM banco_versoes ORDER BY id DESC LIMIT 1');
    return rows[0] || null;
  } catch { return null; }
}

// depois de aplicar a estrutura (npm run init): anota a versão no próprio banco, uma linha por mudança
async function anotarNoBanco(query, sistema) {
  const v = atual();
  const u = await doBanco(query);
  if (u && u.numero === v.numero && u.impressao === v.impressao) return { ...v, nova: false };
  const nota = v.registrada ? v.nota : 'Estrutura mudada sem número novo (falta npm run versionar-banco)';
  await query('INSERT INTO banco_versoes (numero, impressao, sistema, nota) VALUES ($1, $2, $3, $4)', [v.numero, v.impressao, sistema, nota]);
  return { ...v, nova: true };
}

module.exports = { atual, impressao, doBanco, anotarNoBanco, ler, ARQUIVO };
