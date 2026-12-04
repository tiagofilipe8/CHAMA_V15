// Categorias do inventário (Computador, Notebook, Periférico, Consumível...), cadastradas em Cadastros > Materiais > Categorias.
//   Cada categoria é de um dos 3 tipos de item: equipamento, periférico ou consumível, e tem um ícone.
//   As telas e as rotas conferem a categoria por aqui (lista em memória, recarregada quando alguém muda uma categoria).
//   (03/12/2026) Antes era uma lista fixa repetida em inventory.js, orcim.js, materials.js e tickets.js.
const { pool } = require('../db');

// as de antes (o sistema usa algumas pelo nome da chave: não dá para excluir, só mudar o nome e o ícone)
const PADRAO = [
  ['COMPUTER', 'Computador', 'bi-pc-display', 'equipamento'],
  ['NOTEBOOK', 'Notebook', 'bi-laptop', 'equipamento'],
  ['SERVER', 'Servidor', 'bi-hdd-rack', 'equipamento'],
  ['PRINTER', 'Impressora', 'bi-printer', 'equipamento'],
  ['MONITOR', 'Monitor', 'bi-display', 'equipamento'],
  ['UPS', 'Nobreak', 'bi-battery-charging', 'equipamento'],
  ['NETWORK_DEVICE', 'Rede', 'bi-router', 'equipamento'],
  ['MOBILE_DEVICE', 'Celular / tablet', 'bi-phone', 'equipamento'],
  ['OTHER', 'Outro', 'bi-box', 'equipamento'],
  ['PERIPHERAL', 'Periférico / acessório', 'bi-mouse2', 'periferico'],
  ['CONSUMIVEL', 'Consumível', 'bi-droplet-half', 'consumivel'],
];
// chaves que o código usa direto (padrão de cada tipo, campos técnicos, contagens da empresa)
const PROTEGIDAS = ['COMPUTER', 'NOTEBOOK', 'SERVER', 'PRINTER', 'OTHER', 'PERIPHERAL', 'CONSUMIVEL'];
const GRUPOS = ['equipamento', 'periferico', 'consumivel'];
// categoria padrão de cada tipo de material (quando o material não tem categoria escolhida)
const PADRAO_DO_TIPO = { equipamento: 'OTHER', periferico: 'PERIPHERAL', consumivel: 'CONSUMIVEL' };

let porChave = new Map(PADRAO.map(([chave, nome, icone, grupo], i) => [chave, { chave, nome, icone, grupo, ordem: (i + 1) * 10 }]));

async function carregar() {
  try {
    const { rows } = await pool.query('SELECT chave, nome, icone, grupo, ordem FROM inv_categorias ORDER BY ordem, nome');
    if (rows.length) porChave = new Map(rows.map((r) => [r.chave, r]));
  } catch (e) {
    // tabela ainda não criada (falta rodar o "npm run init"): segue com a lista padrão
    if (!/inv_categorias/.test(e.message)) console.error('[categorias] erro ao carregar:', e.message);
  }
  return lista();
}

const existe = (chave) => porChave.has(String(chave || ''));
const grupo = (chave) => (porChave.get(String(chave || '')) || {}).grupo || null;
const lista = () => [...porChave.values()];
// a categoria que o material leva para o inventário: a escolhida (se existe) ou a padrão do tipo dele
const doMaterial = (tipo, assetType) => (existe(assetType) ? assetType : PADRAO_DO_TIPO[tipo] || 'PERIPHERAL');

module.exports = { carregar, existe, grupo, lista, doMaterial, PADRAO, PROTEGIDAS, GRUPOS, PADRAO_DO_TIPO };
