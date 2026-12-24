const { query } = require('../db');
const settingsStore = require('./settingsStore');

// (22/12/2026) Inventário ligado ou desligado (Configurações, só o Administrador Mestre).
//   Desligado, ele some das telas e as rotas dele respondem 409, mas nada é apagado: itens, estoque, manutenções, fotos e
//   histórico continuam no banco e voltam quando for ligado. Os pedidos de material seguem o caminho deles (cotar, comprar,
//   receber, rota, entregar) sem criar nada no inventário; o que um pedido já tinha posto lá continua acompanhando o pedido.
const CHAVE = 'inventario.enabled';
const MENSAGEM = 'O inventário está desligado. Os dados estão guardados e voltam quando ele for ligado em Configurações.';
let agora = false; // o último valor lido, para quem não pode esperar (decorate dos chamados)

async function ligado() {
  agora = (await settingsStore.getAll())[CHAVE] === true;
  return agora;
}
const ligadoAgora = () => agora;

// mantém o valor em dia a cada pedido à API (a leitura vem do cache de 5 s das configurações)
async function acompanhar(req, res, next) {
  try { await ligado(); } catch { /* sem banco: a própria rota responde o erro */ }
  next();
}

// as rotas do inventário. Continuam abertas: a lista de pessoas (Abrir chamado usa) e o que os agentes mandam
const LIVRES = /^\/(pessoas|agents\/(register|heartbeat|config|inventory))\/?$/;
function exigir(req, res, next) {
  if (agora || LIVRES.test(req.path)) return next();
  return res.status(409).json({ error: MENSAGEM, inventario_desligado: true });
}

// o que a tela de Configurações mostra antes de ligar ou desligar
async function resumo() {
  const [cfg, itens, manut, pedidos, fora] = await Promise.all([
    settingsStore.getAll(true),
    query("SELECT count(*)::int AS n FROM assets WHERE status <> 'DISPOSED'"),
    query("SELECT count(*)::int AS n FROM manutencoes WHERE status NOT IN ('devolvida','sem_conserto','cancelada')"),
    query("SELECT count(*)::int AS n FROM ticket_materials WHERE status IN ('comprado','chegou','rota')"),
    query(`SELECT m.ticket_id, m.name, m.quantity, m.unit, m.status_at, l.name AS local
             FROM ticket_materials m JOIN tickets t ON t.id = m.ticket_id LEFT JOIN locations l ON l.id = COALESCE(m.location_id, t.location_id)
            WHERE m.fora_inventario ORDER BY m.status_at DESC NULLS LAST LIMIT 100`),
  ]);
  return {
    ligado: cfg[CHAVE] === true, mudou: cfg['inventario.mudou'] || null,
    itens: itens.rows[0].n, manutencoes: manut.rows[0].n, pedidos: pedidos.rows[0].n, fora: fora.rows,
  };
}

async function mudar(ligar, user) {
  await settingsStore.setMany([[CHAVE, !!ligar], ['inventario.mudou', { por: user.name, em: new Date().toISOString(), ligado: !!ligar }]]);
  await ligado();
}

module.exports = { ligado, ligadoAgora, acompanhar, exigir, resumo, mudar, MENSAGEM };
