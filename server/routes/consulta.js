const express = require('express');
const { query } = require('../db');
const { requireAuth, seesAll, isClient, isManager, entityIdsOf, locaisPermitidos, atendeLocal, ehUsuarioDoLocal } = require('../middleware/auth');
const sefaz = require('../services/sefaz');

// ---------------------------------------------------------------------
// Consulta Operacional (09/12/2026): o que o posto confere antes de chamar a TI.
//   - Teste de internet: cada teste feito (no menu ou no Abrir chamado) fica gravado com a data, o local e quem fez.
//     Quem vê o histórico: a equipe da ORCIM vê tudo; o gestor, a empresa; o usuário, os locais que atende.
//   - SEFAZ MG: a situação da NF-e no Portal Nacional e se o servidor da SEFAZ MG responde (services/sefaz.js).
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const NIVEIS = ['ruim', 'media', 'boa', 'rapida'];
// (09/12/2026) a conexão do aparelho: só vale o Wi-Fi do posto ou o cabo; nos dados móveis (4G/5G) o teste é desconsiderado
const CONEXOES = ['wifi', 'cabo', 'movel'];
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
    `SELECT t.id, t.down_mbps, t.up_mbps, t.ping_ms, t.nivel, t.aparelho, t.origem, t.conexao, t.conexao_como, t.desconsiderado, t.created_at,
            t.location_id, l.name AS location_name, t.entity_id, e.name AS entity_name, u.name AS user_name
       FROM testes_internet t
       LEFT JOIN locations l ON l.id = t.location_id
       LEFT JOIN entities e ON e.id = t.entity_id
       LEFT JOIN users u ON u.id = t.user_id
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
    if (!atendeLocal(u, l.id)) return res.status(403).json({ error: 'Você só grava testes dos locais que atende.' });
    entId = Number(l.entity_id);
  }
  const { rows: [t] } = await query(
    `INSERT INTO testes_internet (user_id, entity_id, location_id, down_mbps, up_mbps, ping_ms, nivel, aparelho, origem, conexao, conexao_como, desconsiderado)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id, created_at, location_id, conexao, desconsiderado`,
    [u.id, entId, locId, Number(b.down_mbps).toFixed(2), Number(b.up_mbps).toFixed(2), Math.round(Number(b.ping_ms)), b.nivel,
      ['computador', 'celular'].includes(b.aparelho) ? b.aparelho : null, b.origem === 'chamado' ? 'chamado' : 'menu',
      b.conexao || null, b.conexao ? (b.conexao_como === 'detectado' ? 'detectado' : 'informado') : null, b.conexao === 'movel']);
  res.status(201).json(t);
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
