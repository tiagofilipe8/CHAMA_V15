const express = require('express');
const { query } = require('../db');
const { requireAuth, seesAll, isClient, isManager, entityIdsOf, locaisPermitidos, atendeLocal, ehUsuarioDoLocal, ehContaPessoal, ehEquipeOrcim } = require('../middleware/auth');
const sefaz = require('../services/sefaz');
const rede = require('../services/rede');
const realtime = require('../services/realtime');
const crypto = require('crypto');

// ---------------------------------------------------------------------
// Consulta Operacional (09/12/2026): o que o posto confere antes de chamar a TI.
//   - Teste de internet: cada teste feito (no menu ou no Abrir chamado) fica gravado com a data, o local e quem fez.
//     Quem vê o histórico: a equipe da ORCIM vê tudo; o gestor, a empresa; o usuário, os locais que atende.
//     (09/12/2026) Cada teste confere se é a rede do posto (IP e operadora, services/rede.js); a TI vê a rede conhecida
//     de cada posto e pode confirmar ou esquecer (/rede).
//   - SEFAZ MG: a situação da NF-e no Portal Nacional e se o servidor da SEFAZ MG responde (services/sefaz.js).
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const NIVEIS = ['ruim', 'media', 'boa', 'rapida'];
// (09/12/2026) a conexão do aparelho: só vale o Wi-Fi do posto ou o cabo; nos dados móveis (4G/5G) o teste é desconsiderado
const CONEXOES = ['wifi', 'cabo', 'movel'];
// o aparelho: celular, notebook, PC ou computador (PC ou notebook, quando o navegador não deixa saber)
const APARELHOS = ['celular', 'notebook', 'pc', 'computador'];
const numOk = (v, max) => Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= max;

// (28/12/2026) O teste automático (ao entrar) vale para todas as contas. A do local e a do setor ficam no posto e contam como
//   antes. A de uma pessoa pode entrar de casa: só conta para o local quando a rede confere com a dele, e a operadora de
//   fora não é guardada. Quem é da empresa vê esse teste sem o nome (senão viraria um registro da hora em que cada colega
//   entrou) e só quando foi na rede do local; o próprio teste, a pessoa sempre vê. A equipe da ORCIM vê tudo.
const NA_REDE = ['confirmada', 'mesma_operadora'];
const foraDaConta = (conexao, rede_resultado, autoDePessoa) => conexao === 'movel' || rede_resultado === 'diferente' || (autoDePessoa && !NA_REDE.includes(rede_resultado));
// em SQL (t = teste, u = quem fez, lu = o local do cadastro dele): automático da conta de uma pessoa (o mesmo que ehContaPessoal)
const DE_PESSOA = "(t.origem = 'auto' AND NOT COALESCE(u.role = 'client' AND u.location_id IS NOT NULL AND (u.conta_setor OR trim(u.name) = trim(lu.name)), FALSE))";

// filtro do que a pessoa pode ver (null = tudo)
function escopo(u, params, a = 't') {
  if (seesAll(u)) return '';
  const ents = entityIdsOf(u) || [];
  if (isClient(u) && !isManager(u)) {
    const locs = locaisPermitidos(u);
    if (locs !== null) { params.push(locs, u.id); return ` AND (${a}.location_id = ANY($${params.length - 1}::bigint[]) OR ${a}.user_id = $${params.length})`; }
  }
  params.push(ents, u.id);
  return ` AND (${a}.entity_id = ANY($${params.length - 1}::bigint[]) OR ${a}.user_id = $${params.length})`;
}

// onde é o teste: o usuário do local fica no dele; os outros, qualquer local da empresa (padrão: o do cadastro)
async function resolverLocal(u, b) {
  const locId = ehUsuarioDoLocal(u) ? Number(u.location_id)
    : b.location_id ? Number(b.location_id) : (isClient(u) ? Number(u.location_id) || null : null);
  let entId = isClient(u) ? Number(u.entity_id) || null : null;
  if (locId) {
    const { rows: [l] } = await query('SELECT id, entity_id FROM locations WHERE id = $1', [locId]);
    if (!l) return { erro: [400, 'Local não encontrado.'] };
    const ents = entityIdsOf(u);
    if (ents !== null && !ents.includes(String(l.entity_id))) return { erro: [403, 'Esse local não é da sua empresa.'] };
    entId = Number(l.entity_id);
  }
  return { locId, entId };
}
const comoDaConexao = (b) => (b.conexao ? (b.conexao_como === 'detectado' ? 'detectado' : 'informado') : (b.conexao_como === 'nao_sei' ? 'nao_sei' : null));

// GET /api/consulta/internet/automatico — a tela pergunta antes de fazer o teste sozinha (uma Central antiga não tem esta
//   resposta: aí só a conta do local faz, como era)
router.get('/internet/automatico', (_req, res) => res.json({ todas: true }));

// GET /api/consulta/internet?entity_id=&location_id=&quem=auto|pessoa  (os últimos 7 dias e pelo menos os 150 mais recentes)
router.get('/internet', async (req, res) => {
  const params = [];
  let where = 'WHERE t.lote_id IS NULL' + escopo(req.user, params);
  if (req.query.entity_id) { params.push(req.query.entity_id); where += ` AND t.entity_id = $${params.length}`; }
  if (req.query.location_id) { params.push(req.query.location_id); where += ` AND t.location_id = $${params.length}`; }
  if (req.query.quem === 'auto') where += " AND t.origem = 'auto'"; else if (req.query.quem === 'pessoa') where += " AND t.origem <> 'auto'";
  let nome = 'u.name';
  if (!ehEquipeOrcim(req.user)) {
    params.push(req.user.id); const eu = `t.user_id = $${params.length}`;
    where += ` AND (NOT ${DE_PESSOA} OR ${eu} OR t.rede_resultado IN ('${NA_REDE.join("', '")}'))`;
    nome = `CASE WHEN ${DE_PESSOA} AND NOT COALESCE(${eu}, FALSE) THEN NULL ELSE u.name END`;
  }
  const { rows } = await query(
    `SELECT * FROM (SELECT row_number() OVER (ORDER BY t.created_at DESC) AS ordem, ${DE_PESSOA} AS de_pessoa, t.id, t.down_mbps, t.up_mbps, t.ping_ms, t.nivel, t.aparelho, t.origem, t.conexao, t.conexao_como, t.desconsiderado, t.rede_resultado, t.provedor, t.created_at,
            t.location_id, l.name AS location_name, t.entity_id, e.name AS entity_name, ${nome} AS user_name, t.editado_em, ed.name AS editado_por_nome,
            pp.name AS pedido_por_nome
       FROM testes_internet t
       LEFT JOIN users pp ON pp.id = t.pedido_por
       LEFT JOIN locations l ON l.id = t.location_id
       LEFT JOIN entities e ON e.id = t.entity_id
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN locations lu ON lu.id = u.location_id
       LEFT JOIN users ed ON ed.id = t.editado_por
      ${where}) x
      WHERE x.ordem <= 150 OR x.created_at > now() - interval '7 days'
      ORDER BY x.created_at DESC LIMIT 3000`, params);
  rows.forEach((r) => { delete r.ordem; });
  res.json(rows);
});

// POST /api/consulta/internet  { down_mbps, up_mbps, ping_ms, nivel, aparelho, origem, location_id }
router.post('/internet', async (req, res) => {
  const u = req.user; const b = req.body || {};
  if (b.lote_id) return rodadaDoLote(req, res);
  if (!numOk(b.down_mbps, 100000) || !numOk(b.up_mbps, 100000) || !numOk(b.ping_ms, 600000) || !NIVEIS.includes(b.nivel)) {
    return res.status(400).json({ error: 'Resultado do teste inválido.' });
  }
  if (b.conexao != null && !CONEXOES.includes(b.conexao)) return res.status(400).json({ error: 'Conexão inválida.' });
  // o usuário do tipo Local testa sempre no próprio local (não escolhe outro)
  let locId = ehUsuarioDoLocal(u) ? Number(u.location_id)
    : b.location_id ? Number(b.location_id) : (isClient(u) ? Number(u.location_id) || null : null);
  let entId = isClient(u) ? Number(u.entity_id) || null : null;
  if (locId) {
    const { rows: [l] } = await query('SELECT id, entity_id FROM locations WHERE id = $1', [locId]);
    if (!l) return res.status(400).json({ error: 'Local não encontrado.' });
    const ents = entityIdsOf(u);
    if (ents !== null && !ents.includes(String(l.entity_id))) return res.status(403).json({ error: 'Esse local não é da sua empresa.' });
    // (09/12/2026) a pessoa diz onde está para testar: qualquer local da empresa (o usuário do local fica no dele, acima)
    entId = Number(l.entity_id);
  }
  // é a rede do posto? quem é do posto (o usuário do local ou quem tem o cadastro nele) ensina a rede na primeira vez
  // (23/12/2026) o automático (ao entrar) só confere: não ensina a rede, porque a conta pode ter entrado de casa
  const auto = b.origem === 'auto'; const autoDePessoa = auto && ehContaPessoal(u);
  const confiavel = !auto && !!locId && (ehUsuarioDoLocal(u) || (isClient(u) && Number(u.location_id) === locId));
  const r = await rede.avaliar({ locId, ip: b.ip_publico, conexao: b.conexao, confiavel });
  // (14/12/2026) teste pedido pela ORCIM (Quem está online): vale só com o pedido feito para esta pessoa
  const pedido = b.pedido_id ? pedidos.get(String(b.pedido_id)) : null;
  const doPedido = pedido && pedido.alvo === String(u.id) && !pedido.resultado ? pedido : null;
  const { rows: [t] } = await query(
    `INSERT INTO testes_internet (user_id, entity_id, location_id, down_mbps, up_mbps, ping_ms, nivel, aparelho, origem, conexao, conexao_como, desconsiderado, rede_resultado, provedor, pedido_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id, created_at, location_id, conexao, desconsiderado, rede_resultado, provedor`,
    [u.id, entId, locId, Number(b.down_mbps).toFixed(2), Number(b.up_mbps).toFixed(2), Math.round(Number(b.ping_ms)), b.nivel,
      APARELHOS.includes(b.aparelho) ? b.aparelho : null, doPedido ? 'orcim' : auto ? 'auto' : b.origem === 'chamado' ? 'chamado' : 'menu',
      b.conexao || null, b.conexao ? (b.conexao_como === 'detectado' ? 'detectado' : 'informado') : (b.conexao_como === 'nao_sei' ? 'nao_sei' : null),
      foraDaConta(b.conexao, r.resultado, autoDePessoa), r.resultado, autoDePessoa && r.resultado === 'diferente' ? null : r.provedor, doPedido ? doPedido.por : null]);
  if (doPedido) {
    doPedido.status = 'pronto';
    doPedido.resultado = { teste_id: t.id, down_mbps: Number(b.down_mbps), up_mbps: Number(b.up_mbps), ping_ms: Math.round(Number(b.ping_ms)), nivel: b.nivel,
      conexao: t.conexao, desconsiderado: t.desconsiderado, rede_resultado: t.rede_resultado, provedor: t.provedor, em: t.created_at };
    realtime.emitToUsers([doPedido.por], 'teste:andamento', publicoPedido(doPedido));
  }
  res.status(201).json(t);
});

// ---------- teste de 15 minutos (09/12/2026) ----------
//   Várias rodadas curtas (30 em 15 minutos, uma a cada 30 s) que ficam juntas num lote: no histórico, uma linha de
//   resumo (média, mínimo, máximo e quedas) que abre e mostra as rodadas. A rede do posto é conferida uma vez, no começo.
const LOTE_SEL = `SELECT lt.id, lt.user_id, lt.location_id, lt.entity_id, lt.rodadas_planejadas, lt.aparelho, lt.conexao, lt.conexao_como, lt.rede_resultado,
         lt.provedor, lt.desconsiderado, lt.origem, lt.created_at, lt.concluido_em, lt.editado_em,
         CASE WHEN lt.status = 'rodando' AND now() - COALESCE(max(t.created_at), lt.created_at) > interval '3 minutes' THEN 'interrompido' ELSE lt.status END AS status,
         l.name AS location_name, e.name AS entity_name, u.name AS user_name, ed.name AS editado_por_nome,
         count(t.id) FILTER (WHERE NOT t.falhou)::int AS rodadas_ok, count(t.id) FILTER (WHERE t.falhou)::int AS falhas,
         round(avg(t.down_mbps) FILTER (WHERE NOT t.falhou), 2) AS down_media, round(avg(t.up_mbps) FILTER (WHERE NOT t.falhou), 2) AS up_media,
         round(avg(t.ping_ms) FILTER (WHERE NOT t.falhou))::int AS ping_media,
         min(t.down_mbps) FILTER (WHERE NOT t.falhou) AS down_min, max(t.down_mbps) FILTER (WHERE NOT t.falhou) AS down_max,
         max(t.ping_ms) FILTER (WHERE NOT t.falhou) AS ping_max
    FROM testes_internet_lotes lt
    LEFT JOIN testes_internet t ON t.lote_id = lt.id
    LEFT JOIN locations l ON l.id = lt.location_id
    LEFT JOIN entities e ON e.id = lt.entity_id
    LEFT JOIN users u ON u.id = lt.user_id
    LEFT JOIN users ed ON ed.id = lt.editado_por`;
const LOTE_GRUPO = 'GROUP BY lt.id, l.name, e.name, u.name, ed.name';

// GET /api/consulta/internet/lotes?entity_id=&location_id=  (os 50 mais recentes, com o resumo)
router.get('/internet/lotes', async (req, res) => {
  const params = [];
  let where = 'WHERE 1=1' + escopo(req.user, params, 'lt');
  if (req.query.entity_id) { params.push(req.query.entity_id); where += ` AND lt.entity_id = $${params.length}`; }
  if (req.query.location_id) { params.push(req.query.location_id); where += ` AND lt.location_id = $${params.length}`; }
  const { rows } = await query(`${LOTE_SEL} ${where} ${LOTE_GRUPO} ORDER BY lt.created_at DESC LIMIT 50`, params);
  res.json(rows);
});

// GET /api/consulta/internet/lote/:id — as rodadas (para abrir o acordeão)
router.get('/internet/lote/:id', async (req, res) => {
  const params = [req.params.id];
  const { rows: [lt] } = await query(`${LOTE_SEL} WHERE lt.id = $1${escopo(req.user, params, 'lt')} ${LOTE_GRUPO}`, params);
  if (!lt) return res.status(404).json({ error: 'Teste não encontrado.' });
  const { rows } = await query('SELECT id, down_mbps, up_mbps, ping_ms, falhou, created_at FROM testes_internet WHERE lote_id = $1 ORDER BY created_at', [lt.id]);
  res.json({ ...lt, rodadas: rows });
});

// POST /api/consulta/internet/lote  { location_id, aparelho, conexao, conexao_como, ip_publico, rodadas, origem } — começa
router.post('/internet/lote', async (req, res) => {
  const u = req.user; const b = req.body || {};
  if (b.conexao != null && !CONEXOES.includes(b.conexao)) return res.status(400).json({ error: 'Conexão inválida.' });
  if (b.conexao === 'movel') return res.status(400).json({ error: 'Nos dados móveis o teste não vale: use o Wi-Fi ou o cabo do posto.' });
  const lc = await resolverLocal(u, b);
  if (lc.erro) return res.status(lc.erro[0]).json({ error: lc.erro[1] });
  const confiavel = !!lc.locId && (ehUsuarioDoLocal(u) || (isClient(u) && Number(u.location_id) === lc.locId));
  const r = await rede.avaliar({ locId: lc.locId, ip: b.ip_publico, conexao: b.conexao, confiavel });
  const rodadas = Math.min(60, Math.max(2, Number(b.rodadas) || 30));
  const { rows: [lt] } = await query(
    `INSERT INTO testes_internet_lotes (user_id, entity_id, location_id, rodadas_planejadas, aparelho, conexao, conexao_como, rede_resultado, provedor, desconsiderado, origem)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, rede_resultado, provedor, desconsiderado, location_id`,
    [u.id, lc.entId, lc.locId, rodadas, APARELHOS.includes(b.aparelho) ? b.aparelho : null, b.conexao || null, comoDaConexao(b),
      r.resultado, r.provedor, r.resultado === 'diferente', b.origem === 'chamado' ? 'chamado' : 'menu']);
  res.status(201).json(lt);
});

// uma rodada: { lote_id, down_mbps, up_mbps, ping_ms, nivel } ou { lote_id, falhou: true } (sem internet nessa rodada)
async function rodadaDoLote(req, res) {
  const u = req.user; const b = req.body || {};
  const { rows: [lt] } = await query('SELECT * FROM testes_internet_lotes WHERE id = $1', [b.lote_id]);
  if (!lt || Number(lt.user_id) !== Number(u.id)) return res.status(404).json({ error: 'Teste de 15 minutos não encontrado.' });
  if (lt.status !== 'rodando') return res.status(409).json({ error: 'Este teste de 15 minutos já terminou.' });
  const falhou = b.falhou === true;
  if (!falhou && (!numOk(b.down_mbps, 100000) || !numOk(b.up_mbps, 100000) || !numOk(b.ping_ms, 600000) || !NIVEIS.includes(b.nivel))) {
    return res.status(400).json({ error: 'Resultado da rodada inválido.' });
  }
  const { rows: [t] } = await query(
    `INSERT INTO testes_internet (user_id, entity_id, location_id, down_mbps, up_mbps, ping_ms, nivel, aparelho, origem, conexao, conexao_como,
                                  desconsiderado, rede_resultado, provedor, lote_id, falhou)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id, created_at, falhou`,
    [u.id, lt.entity_id, lt.location_id, falhou ? 0 : Number(b.down_mbps).toFixed(2), falhou ? 0 : Number(b.up_mbps).toFixed(2),
      falhou ? 0 : Math.round(Number(b.ping_ms)), falhou ? 'ruim' : b.nivel, lt.aparelho, lt.origem, lt.conexao, lt.conexao_como,
      lt.desconsiderado, lt.rede_resultado, lt.provedor, lt.id, falhou]);
  res.status(201).json(t);
}

// POST /api/consulta/internet/lote/:id/fim  { status: concluido | interrompido }
router.post('/internet/lote/:id/fim', async (req, res) => {
  const status = req.body && req.body.status === 'interrompido' ? 'interrompido' : 'concluido';
  const { rows: [lt] } = await query(
    "UPDATE testes_internet_lotes SET status = $3, concluido_em = now() WHERE id = $1 AND user_id = $2 AND status = 'rodando' RETURNING id, status",
    [req.params.id, req.user.id, status]);
  if (!lt) return res.status(404).json({ error: 'Teste de 15 minutos não encontrado.' });
  res.json(lt);
});

// PATCH /api/consulta/internet/lote/:id  { conexao, aparelho } — a equipe da ORCIM corrige o lote (e as rodadas)
router.patch('/internet/lote/:id', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM corrige um teste.' });
  const b = req.body || {};
  const { rows: [lt] } = await query('SELECT * FROM testes_internet_lotes WHERE id = $1', [req.params.id]);
  if (!lt) return res.status(404).json({ error: 'Teste não encontrado.' });
  let { conexao, conexao_como: como, aparelho } = lt;
  if (b.conexao !== undefined) {
    if (b.conexao === 'nao_sei') { conexao = null; como = 'nao_sei'; } else if (CONEXOES.includes(b.conexao)) { conexao = b.conexao; como = 'corrigido'; } else return res.status(400).json({ error: 'Conexão inválida.' });
  }
  if (b.aparelho !== undefined) { if (!APARELHOS.includes(b.aparelho)) return res.status(400).json({ error: 'Aparelho inválido.' }); aparelho = b.aparelho; }
  const des = conexao === 'movel' || lt.rede_resultado === 'diferente';
  await query('UPDATE testes_internet_lotes SET conexao = $2, conexao_como = $3, aparelho = $4, desconsiderado = $5, editado_por = $6, editado_em = now() WHERE id = $1',
    [lt.id, conexao, como, aparelho, des, req.user.id]);
  await query('UPDATE testes_internet SET conexao = $2, conexao_como = $3, aparelho = $4, desconsiderado = $5 WHERE lote_id = $1', [lt.id, conexao, como, aparelho, des]);
  res.json({ id: lt.id, conexao, conexao_como: como, aparelho, desconsiderado: des });
});

// DELETE /api/consulta/internet/lote/:id — a equipe da ORCIM exclui o teste de 15 minutos (com as rodadas)
router.delete('/internet/lote/:id', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM exclui um teste.' });
  const { rows: [lt] } = await query('DELETE FROM testes_internet_lotes WHERE id = $1 RETURNING id', [req.params.id]);
  if (!lt) return res.status(404).json({ error: 'Teste não encontrado.' });
  res.json({ ok: true });
});

// PATCH /api/consulta/internet/:id  { conexao: wifi|cabo|movel|nao_sei, aparelho: celular|notebook|pc|computador }
//   (09/12/2026) só a equipe da ORCIM corrige um teste; fica marcado quem corrigiu e quando
router.patch('/internet/:id', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM corrige um teste.' });
  const b = req.body || {};
  const { rows: [t] } = await query(
    `SELECT t.id, t.conexao, t.conexao_como, t.aparelho, t.rede_resultado, ${DE_PESSOA} AS de_pessoa FROM testes_internet t
       LEFT JOIN users u ON u.id = t.user_id LEFT JOIN locations lu ON lu.id = u.location_id WHERE t.id = $1`, [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Teste não encontrado.' });
  let { conexao, conexao_como: como, aparelho } = t;
  if (b.conexao !== undefined) {
    if (b.conexao === 'nao_sei') { conexao = null; como = 'nao_sei'; } else if (CONEXOES.includes(b.conexao)) { conexao = b.conexao; como = 'corrigido'; } else return res.status(400).json({ error: 'Conexão inválida.' });
  }
  if (b.aparelho !== undefined) {
    if (!APARELHOS.includes(b.aparelho)) return res.status(400).json({ error: 'Aparelho inválido.' });
    aparelho = b.aparelho;
  }
  const { rows: [n] } = await query(
    `UPDATE testes_internet SET conexao = $2, conexao_como = $3, aparelho = $4, desconsiderado = $6,
            editado_por = $5, editado_em = now() WHERE id = $1 RETURNING id, conexao, conexao_como, aparelho, desconsiderado`,
    [t.id, conexao, como, aparelho, req.user.id, foraDaConta(conexao, t.rede_resultado, t.de_pessoa)]);
  res.json(n);
});

// DELETE /api/consulta/internet/:id — (09/12/2026) só a equipe da ORCIM exclui um teste
router.delete('/internet/:id', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM exclui um teste.' });
  const { rows: [t] } = await query('DELETE FROM testes_internet WHERE id = $1 RETURNING id', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Teste não encontrado.' });
  res.json({ ok: true });
});

// ---------- a rede conhecida de cada posto (09/12/2026) ----------
// pode ver a rede deste local? (o mesmo escopo do teste)
async function localVisivel(u, locId) {
  const { rows: [l] } = await query('SELECT id, entity_id FROM locations WHERE id = $1', [locId]);
  if (!l) return false;
  const ents = entityIdsOf(u);
  if (ents !== null && !ents.includes(String(l.entity_id))) return false;
  return atendeLocal(u, l.id);
}

// GET /api/consulta/rede?location_id=  — a rede conhecida do posto
//   (09/12/2026) o IP só é visto pelos funcionários da ORCIM, NUNCA pelo pessoal da empresa: para Gestor, Usuário e o
//   usuário do local o campo ip nem vai na resposta (a operadora e o resultado continuam).
router.get('/rede', async (req, res) => {
  const locId = Number(req.query.location_id);
  if (!locId) return res.status(400).json({ error: 'Informe o local.' });
  if (!(await localVisivel(req.user, locId))) return res.status(403).json({ error: 'Sem acesso a este local.' });
  const { rows } = await query(
    `SELECT r.id, r.ip, r.asn, r.provedor, r.primeiro_visto, r.ultimo_visto, r.testes, r.confirmado_ti, r.confirmado_em, u.name AS confirmado_por_nome
       FROM locais_rede r LEFT JOIN users u ON u.id = r.confirmado_por WHERE r.location_id = $1 ORDER BY r.id`, [locId]);
  const equipe = ehEquipeOrcim(req.user);
  res.json({ equipe, redes: rows.map((r) => { if (equipe) return r; const { ip, ...semIp } = r; return semIp; }) });
});

// POST /api/consulta/rede/:id/confirmar — a TI confirma que é a rede do posto
router.post('/rede/:id/confirmar', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM confirma a rede do posto.' });
  const { rows: [r] } = await query('UPDATE locais_rede SET confirmado_ti = true, confirmado_por = $2, confirmado_em = now() WHERE id = $1 RETURNING id', [req.params.id, req.user.id]);
  if (!r) return res.status(404).json({ error: 'Rede não encontrada.' });
  res.json({ ok: true });
});

// DELETE /api/consulta/rede/:id — a TI esquece a rede (o próximo teste de quem é do posto registra de novo)
router.delete('/rede/:id', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM muda a rede do posto.' });
  const { rows: [r] } = await query('DELETE FROM locais_rede WHERE id = $1 RETURNING id', [req.params.id]);
  if (!r) return res.status(404).json({ error: 'Rede não encontrada.' });
  res.json({ ok: true });
});

// GET /api/consulta/sefaz — a última situação; se a última leitura tem mais de 6 min (servidor acabou de ligar), lê agora
router.get('/sefaz', async (req, res) => {
  let r = await sefaz.resumo();
  const ultimas = Object.values(r.alvos).map((a) => (a.ultima ? new Date(a.ultima.em).getTime() : 0));
  if (Date.now() - Math.min(...ultimas) > 6 * 60 * 1000) { await sefaz.checar(); r = await sefaz.resumo(); }
  res.json(r);
});

// POST /api/consulta/sefaz/verificar — "Verificar agora" (no máximo uma leitura por minuto para todo mundo)
router.post('/sefaz/verificar', async (req, res) => {
  const r0 = await sefaz.resumo();
  const maisNova = Math.max(0, ...Object.values(r0.alvos).map((a) => (a.ultima ? new Date(a.ultima.em).getTime() : 0)));
  if (Date.now() - maisNova < 60 * 1000) return res.json({ ...r0, recente: true });
  await sefaz.checar();
  res.json(await sefaz.resumo());
});

// ---------- Quem está online (14/12/2026) ----------
//   Só a equipe da ORCIM: vê quem está com o sistema aberto agora e pode mandar testar a internet do navegador da pessoa.
//   O navegador dela roda o mesmo teste (mostra um aviso "A TI está testando a sua internet") e grava no histórico como
//   origem 'orcim'. Os pedidos ficam na memória (os últimos 30 minutos): o resultado mesmo fica no histórico.
const pedidos = new Map(); // id -> { id, alvo, por, por_nome, em, status: enviado|rodando|pronto|falhou|sem_resposta, resultado, erro }
const publicoPedido = (p) => ({ id: p.id, alvo: p.alvo, status: p.status, em: p.em, resultado: p.resultado || null, erro: p.erro || null });
function limparPedidos() {
  const agora = Date.now();
  for (const [id, p] of pedidos) {
    if (agora - p.em > 30 * 60000) pedidos.delete(id);
    else if (['enviado', 'rodando'].includes(p.status) && agora - p.em > 3 * 60000) { p.status = 'sem_resposta'; }
  }
}
const soEquipe = (req, res, next) => (ehEquipeOrcim(req.user) ? next() : res.status(403).json({ error: 'Só a equipe da ORCIM vê quem está online.' }));

// GET /api/consulta/online — quem está com o sistema aberto agora (e os pedidos de teste recentes)
router.get('/online', soEquipe, async (req, res) => {
  limparPedidos();
  const lista = realtime.onlineAgora();
  const ids = lista.map((x) => x.user_id);
  const { rows } = ids.length ? await query(
    `SELECT u.id, u.name, u.role, u.client_level, u.conta_setor, l.name AS location_name, e.name AS entity_name
       FROM users u LEFT JOIN locations l ON l.id = u.location_id LEFT JOIN entities e ON e.id = u.entity_id
      WHERE u.id::text = ANY($1::text[])`, [ids]) : { rows: [] };
  const porId = Object.fromEntries(rows.map((r) => [String(r.id), r]));
  const ultimoPedido = {};
  for (const p of pedidos.values()) if (!ultimoPedido[p.alvo] || p.em > ultimoPedido[p.alvo].em) ultimoPedido[p.alvo] = p;
  const pessoas = lista.filter((x) => porId[x.user_id]).map((x) => ({
    ...porId[x.user_id], desde: x.desde, abas: x.abas, visivel: x.visivel, aparelho: x.aparelho, conexao: x.conexao,
    eu: x.user_id === String(req.user.id), pedido: ultimoPedido[x.user_id] ? publicoPedido(ultimoPedido[x.user_id]) : null,
  })).sort((a, b) => Number(['admin', 'moderator', 'technician'].includes(a.role)) - Number(['admin', 'moderator', 'technician'].includes(b.role))
    || String(a.entity_name || '').localeCompare(String(b.entity_name || '')) || String(a.name).localeCompare(String(b.name)));
  res.json({ pessoas, agora: new Date() });
});

// POST /api/consulta/online/:userId/testar — manda o navegador da pessoa testar a internet
router.post('/online/:userId(\\d+)/testar', soEquipe, async (req, res) => {
  limparPedidos();
  const alvo = String(req.params.userId);
  if (!realtime.estaOnline(alvo)) return res.status(409).json({ error: 'Essa pessoa não está mais com o sistema aberto.' });
  const rodando = [...pedidos.values()].find((p) => p.alvo === alvo && ['enviado', 'rodando'].includes(p.status));
  if (rodando) return res.status(409).json({ error: 'Já tem um teste rodando no navegador dessa pessoa. Espere terminar.' });
  const p = { id: crypto.randomBytes(8).toString('hex'), alvo, por: String(req.user.id), por_nome: req.user.name, em: Date.now(), status: 'enviado' };
  pedidos.set(p.id, p);
  realtime.emitToUsers([alvo], 'teste:pedido', { pedido_id: p.id, por_nome: req.user.name });
  res.status(201).json(publicoPedido(p));
});

// POST /api/consulta/online/pedido/:id  { status: rodando|falhou, erro } — o navegador da pessoa conta o andamento
router.post('/online/pedido/:id', (req, res) => {
  const p = pedidos.get(String(req.params.id));
  if (!p || p.alvo !== String(req.user.id)) return res.status(404).json({ error: 'Pedido não encontrado.' });
  const st = (req.body || {}).status;
  if (!['rodando', 'falhou'].includes(st) || p.resultado) return res.json({ ok: true });
  p.status = st;
  if (st === 'falhou') p.erro = String((req.body || {}).erro || 'O teste não conseguiu falar com o servidor de medição.').slice(0, 200);
  realtime.emitToUsers([p.por], 'teste:andamento', publicoPedido(p));
  res.json({ ok: true });
});

module.exports = router;
