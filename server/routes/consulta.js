const express = require('express');
const { query } = require('../db');
const { requireAuth, seesAll, isClient, isManager, entityIdsOf, locaisPermitidos, atendeLocal, ehUsuarioDoLocal, ehEquipeOrcim } = require('../middleware/auth');
const sefaz = require('../services/sefaz');
const rede = require('../services/rede');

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

// filtro do que a pessoa pode ver (null = tudo)
function escopo(u, params) {
  if (seesAll(u)) return '';
  const ents = entityIdsOf(u) || [];
  if (isClient(u) && !isManager(u)) {
    const locs = locaisPermitidos(u);
    if (locs !== null) { params.push(locs, u.id); return ` AND (t.location_id = ANY($${params.length - 1}::bigint[]) OR t.user_id = $${params.length})`; }
  }
  params.push(ents, u.id);
  return ` AND (t.entity_id = ANY($${params.length - 1}::bigint[]) OR t.user_id = $${params.length})`;
}

// GET /api/consulta/internet?entity_id=&location_id=  (os 150 mais recentes)
router.get('/internet', async (req, res) => {
  const params = [];
  let where = 'WHERE 1=1' + escopo(req.user, params);
  if (req.query.entity_id) { params.push(req.query.entity_id); where += ` AND t.entity_id = $${params.length}`; }
  if (req.query.location_id) { params.push(req.query.location_id); where += ` AND t.location_id = $${params.length}`; }
  const { rows } = await query(
    `SELECT t.id, t.down_mbps, t.up_mbps, t.ping_ms, t.nivel, t.aparelho, t.origem, t.conexao, t.conexao_como, t.desconsiderado, t.rede_resultado, t.provedor, t.created_at,
            t.location_id, l.name AS location_name, t.entity_id, e.name AS entity_name, u.name AS user_name, t.editado_em, ed.name AS editado_por_nome
       FROM testes_internet t
       LEFT JOIN locations l ON l.id = t.location_id
       LEFT JOIN entities e ON e.id = t.entity_id
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN users ed ON ed.id = t.editado_por
      ${where}
      ORDER BY t.created_at DESC LIMIT 150`, params);
  res.json(rows);
});

// POST /api/consulta/internet  { down_mbps, up_mbps, ping_ms, nivel, aparelho, origem, location_id }
router.post('/internet', async (req, res) => {
  const u = req.user; const b = req.body || {};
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
  const confiavel = !!locId && (ehUsuarioDoLocal(u) || (isClient(u) && Number(u.location_id) === locId));
  const r = await rede.avaliar({ locId, ip: b.ip_publico, conexao: b.conexao, confiavel });
  const { rows: [t] } = await query(
    `INSERT INTO testes_internet (user_id, entity_id, location_id, down_mbps, up_mbps, ping_ms, nivel, aparelho, origem, conexao, conexao_como, desconsiderado, rede_resultado, provedor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id, created_at, location_id, conexao, desconsiderado, rede_resultado, provedor`,
    [u.id, entId, locId, Number(b.down_mbps).toFixed(2), Number(b.up_mbps).toFixed(2), Math.round(Number(b.ping_ms)), b.nivel,
      APARELHOS.includes(b.aparelho) ? b.aparelho : null, b.origem === 'chamado' ? 'chamado' : 'menu',
      b.conexao || null, b.conexao ? (b.conexao_como === 'detectado' ? 'detectado' : 'informado') : (b.conexao_como === 'nao_sei' ? 'nao_sei' : null),
      b.conexao === 'movel' || r.resultado === 'diferente', r.resultado, r.provedor]);
  res.status(201).json(t);
});

// PATCH /api/consulta/internet/:id  { conexao: wifi|cabo|movel|nao_sei, aparelho: celular|notebook|pc|computador }
//   (09/12/2026) só a equipe da ORCIM corrige um teste; fica marcado quem corrigiu e quando
router.patch('/internet/:id', async (req, res) => {
  if (!ehEquipeOrcim(req.user)) return res.status(403).json({ error: 'Só a equipe da ORCIM corrige um teste.' });
  const b = req.body || {};
  const { rows: [t] } = await query('SELECT id, conexao, conexao_como, aparelho, rede_resultado FROM testes_internet WHERE id = $1', [req.params.id]);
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
    `UPDATE testes_internet SET conexao = $2, conexao_como = $3, aparelho = $4, desconsiderado = (COALESCE($2::text, '') = 'movel' OR COALESCE(rede_resultado, '') = 'diferente'),
            editado_por = $5, editado_em = now() WHERE id = $1 RETURNING id, conexao, conexao_como, aparelho, desconsiderado`,
    [t.id, conexao, como, aparelho, req.user.id]);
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

module.exports = router;
