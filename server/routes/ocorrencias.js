// ---------------------------------------------------------------------
// Ocorrências (21/12/2026) — só a equipe da ORCIM
//   GET    /api/ocorrencias?q=&causa_id=&location_id=&de=&ate=&sem_chamado=1&ticket_id=   a lista (até 500)
//   POST   /api/ocorrencias           registrar { location_id, ocorrido_em, causa_id, pessoa_nome, pessoa_cargo,
//                                                descricao, providencia, gravidade, chamado (número ou id, opcional) }
//   PATCH  /api/ocorrencias/:id       editar (os mesmos campos; chamado: "" tira a ligação)
//   DELETE /api/ocorrencias/:id       apagar (só o administrador mestre)
//   GET    /api/ocorrencias/chamado/:ref  confere um chamado pelo número (para ligar): número, título, local e situação
//   Ligar ou tirar a ligação com um chamado fica no Histórico dele.
// ---------------------------------------------------------------------
const express = require('express');
const { query } = require('../db');
const { requireAuth, ehEquipeOrcim, isMaster } = require('../middleware/auth');
const { GRAVIDADES, limpa } = require('../services/ocorrencias');

const router = express.Router();
const seguro = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
router.use(requireAuth);
router.use((req, res, next) => (ehEquipeOrcim(req.user) ? next() : res.status(403).json({ error: 'Só a equipe da ORCIM vê e registra ocorrências.' })));

const SELECT = `
  SELECT o.*, rc.name AS causa_nome, rc.envolve_pessoa AS causa_pessoa, rc.grupo AS causa_grupo, l.name AS location_name, e.name AS entity_name,
         ('#' || t.id) AS ticket_number, t.title AS ticket_title, t.status AS ticket_status, -- (21/12/2026) o número que o sistema mostra (#3)
         uc.name AS criado_por_nome, ua.name AS alterado_por_nome
    FROM ocorrencias o
    LEFT JOIN resolution_causes rc ON rc.id = o.causa_id
    LEFT JOIN locations l ON l.id = o.location_id
    LEFT JOIN entities e ON e.id = COALESCE(o.entity_id, l.entity_id)
    LEFT JOIN tickets t ON t.id = o.ticket_id
    LEFT JOIN users uc ON uc.id = o.criado_por
    LEFT JOIN users ua ON ua.id = o.alterado_por`;

// chamado pelo número que a pessoa digita: "19", "#19" ou "2026-00019"
async function acharChamado(ref) {
  const s = String(ref === undefined || ref === null ? '' : ref).trim().replace(/^#/, '');
  if (!s) return null;
  const { rows } = await query(`SELECT t.id, ('#' || t.id) AS number, t.title, t.status, t.entity_id, t.location_id, l.name AS location_name
      FROM tickets t LEFT JOIN locations l ON l.id = t.location_id
     WHERE ($1 ~ '^[0-9]+$' AND t.id = $1::bigint) OR t.number = $1 LIMIT 1`, [s]);
  return rows[0] || null;
}
const nomeOc = (id) => `OC-${id}`;
const historico = (ticketId, userId, acao, antes, depois) => query(
  'INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value) VALUES ($1, $2, $3, $4, $5)',
  [ticketId, userId, acao, antes, depois]).catch(() => {});

router.get('/', seguro(async (req, res) => {
  const w = []; const p = [];
  const add = (sql, v) => { p.push(v); w.push(sql.replace('?', `$${p.length}`)); };
  if (/^\d+$/.test(String(req.query.ticket_id || ''))) add('o.ticket_id = ?', req.query.ticket_id);
  if (/^\d+$/.test(String(req.query.causa_id || ''))) add('o.causa_id = ?', req.query.causa_id);
  if (/^\d+$/.test(String(req.query.location_id || ''))) add('o.location_id = ?', req.query.location_id);
  if (/^\d{4}-\d\d-\d\d$/.test(String(req.query.de || ''))) add("o.ocorrido_em >= (?::date)", req.query.de);
  if (/^\d{4}-\d\d-\d\d$/.test(String(req.query.ate || ''))) add("o.ocorrido_em < (?::date + 1)", req.query.ate);
  if (req.query.sem_chamado === '1') w.push('o.ticket_id IS NULL');
  const q = String(req.query.q || '').trim();
  if (q) {
    p.push(`%${q}%`);
    const i = p.length;
    w.push(`(o.descricao ILIKE $${i} OR o.providencia ILIKE $${i} OR o.pessoa_nome ILIKE $${i} OR o.pessoa_cargo ILIKE $${i} OR l.name ILIKE $${i} OR t.title ILIKE $${i} OR t.number ILIKE $${i} OR ('#' || t.id) = $${i + 1} OR ('OC-' || o.id) ILIKE $${i})`);
    p.push(q.replace(/^#?/, '#'));
  }
  const { rows } = await query(`${SELECT} ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY o.ocorrido_em DESC, o.id DESC LIMIT 500`, p);
  res.json(rows);
}));

router.get('/chamado/:ref', seguro(async (req, res) => {
  const t = await acharChamado(req.params.ref);
  if (!t) return res.status(404).json({ error: 'Não achei esse chamado. Confira o número.' });
  const ja = (await query('SELECT id FROM ocorrencias WHERE ticket_id = $1 ORDER BY id', [t.id])).rows.map((r) => r.id);
  res.json({ ...t, ocorrencias: ja });
}));

// lê e confere o que veio da tela
async function lerCorpo(b, atual = null) {
  const o = {};
  const tem = (k) => b[k] !== undefined;
  if (tem('location_id') || !atual) {
    if (!/^\d+$/.test(String(b.location_id || ''))) return { error: 'Escolha o local onde aconteceu.', campo: 'location_id' };
    const l = (await query('SELECT id, entity_id FROM locations WHERE id = $1', [b.location_id])).rows[0];
    if (!l) return { error: 'Local não encontrado.', campo: 'location_id' };
    o.location_id = l.id; o.entity_id = l.entity_id;
  }
  // quando: o dia (obrigatório) e a hora (opcional), no horário de Brasília; ou ocorrido_em (data e hora juntas)
  if (tem('ocorrido_data') || tem('ocorrido_em') || !atual) {
    let d; let comHora = true;
    if (tem('ocorrido_data')) {
      const dia = String(b.ocorrido_data || '').trim(); const h = String(b.ocorrido_hora || '').trim();
      if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return { error: 'Escolha o dia em que aconteceu.', campo: 'ocorrido_data' };
      if (h && !/^\d\d:\d\d$/.test(h)) return { error: 'A hora está inválida.', campo: 'ocorrido_hora' };
      comHora = !!h;
      d = new Date(`${dia}T${h || '12:00'}:00-03:00`);
      const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
      if (!comHora && dia > hoje) return { error: 'O dia de quando aconteceu não pode ser no futuro.', campo: 'ocorrido_data' };
    } else d = b.ocorrido_em ? new Date(b.ocorrido_em) : new Date();
    if (Number.isNaN(d.getTime())) return { error: 'A data de quando aconteceu está inválida.', campo: 'ocorrido_data' };
    if (comHora && d.getTime() > Date.now() + 5 * 60000) return { error: 'A data de quando aconteceu não pode ser no futuro.', campo: 'ocorrido_data' };
    o.ocorrido_em = d.toISOString(); o.hora_informada = comHora;
  }
  let causa = null;
  if (tem('causa_id') || !atual) {
    if (!/^\d+$/.test(String(b.causa_id || ''))) return { error: 'Escolha o que causou.', campo: 'causa_id' };
    causa = (await query('SELECT id, name, envolve_pessoa FROM resolution_causes WHERE id = $1', [b.causa_id])).rows[0];
    if (!causa) return { error: 'Causa inválida.', campo: 'causa_id' };
    o.causa_id = causa.id;
  } else causa = (await query('SELECT id, name, envolve_pessoa FROM resolution_causes WHERE id = $1', [atual.causa_id])).rows[0] || null;
  if (tem('pessoa_nome')) o.pessoa_nome = limpa(b.pessoa_nome, 120);
  if (tem('pessoa_cargo')) o.pessoa_cargo = limpa(b.pessoa_cargo, 80);
  if (tem('descricao') || !atual) {
    o.descricao = limpa(b.descricao, 4000);
    if (!o.descricao || o.descricao.length < 5) return { error: 'Conte o que aconteceu (uma frase curta já serve).', campo: 'descricao' };
  }
  if (tem('providencia')) o.providencia = limpa(b.providencia, 4000);
  if (tem('gravidade') || !atual) {
    if (!GRAVIDADES[b.gravidade]) return { error: 'Diga se atrapalhou a operação.', campo: 'gravidade' };
    o.gravidade = b.gravidade;
  }
  // chamado: número ou id; "" tira a ligação
  if (tem('chamado')) {
    if (String(b.chamado || '').trim() === '') o.ticket_id = null;
    else {
      const t = await acharChamado(b.chamado);
      if (!t) return { error: 'Não achei esse chamado. Confira o número.', campo: 'chamado' };
      o.ticket_id = t.id; o._chamado = t;
    }
  }
  return { dados: o, causa };
}

router.post('/', seguro(async (req, res) => {
  const r = await lerCorpo(req.body || {});
  if (r.error) return res.status(422).json(r);
  const d = r.dados;
  const { rows } = await query(`INSERT INTO ocorrencias (ticket_id, entity_id, location_id, ocorrido_em, hora_informada, causa_id, pessoa_nome, pessoa_cargo, descricao, providencia, gravidade, origem, criado_por, alterado_por)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'manual', $12, $12) RETURNING id`,
  [d.ticket_id || null, d.entity_id, d.location_id, d.ocorrido_em, d.hora_informada !== false, d.causa_id, d.pessoa_nome || null, d.pessoa_cargo || null, d.descricao, d.providencia || null, d.gravidade, req.user.id]);
  const id = rows[0].id;
  if (d.ticket_id) await historico(d.ticket_id, req.user.id, 'ocorrencia_ligada', null, `${nomeOc(id)} · ${r.causa.name}`);
  res.status(201).json((await query(`${SELECT} WHERE o.id = $1`, [id])).rows[0]);
}));

router.patch('/:id', seguro(async (req, res) => {
  const atual = (await query('SELECT * FROM ocorrencias WHERE id = $1', [req.params.id])).rows[0];
  if (!atual) return res.status(404).json({ error: 'Ocorrência não encontrada.' });
  const r = await lerCorpo(req.body || {}, atual);
  if (r.error) return res.status(422).json(r);
  const d = r.dados; delete d._chamado;
  const campos = Object.keys(d);
  if (campos.length) {
    const sets = campos.map((k, i) => `${k} = $${i + 2}`);
    await query(`UPDATE ocorrencias SET ${sets.join(', ')}, alterado_por = $${campos.length + 2} WHERE id = $1`, [atual.id, ...campos.map((k) => d[k]), req.user.id]);
  }
  // ligou, trocou ou tirou o chamado: fica no Histórico de cada um
  if (campos.includes('ticket_id') && String(d.ticket_id || '') !== String(atual.ticket_id || '')) {
    const causa = r.causa ? r.causa.name : '';
    if (atual.ticket_id) await historico(atual.ticket_id, req.user.id, 'ocorrencia_desligada', `${nomeOc(atual.id)}${causa ? ` · ${causa}` : ''}`, null);
    if (d.ticket_id) await historico(d.ticket_id, req.user.id, 'ocorrencia_ligada', null, `${nomeOc(atual.id)}${causa ? ` · ${causa}` : ''}`);
  }
  res.json((await query(`${SELECT} WHERE o.id = $1`, [atual.id])).rows[0]);
}));

router.delete('/:id', seguro(async (req, res) => {
  if (!isMaster(req.user)) return res.status(403).json({ error: 'Só o administrador mestre apaga ocorrências.' });
  const atual = (await query('SELECT id, ticket_id FROM ocorrencias WHERE id = $1', [req.params.id])).rows[0];
  if (!atual) return res.status(404).json({ error: 'Ocorrência não encontrada.' });
  await query('DELETE FROM ocorrencias WHERE id = $1', [atual.id]);
  if (atual.ticket_id) await historico(atual.ticket_id, req.user.id, 'ocorrencia_apagada', nomeOc(atual.id), null);
  res.json({ ok: true });
}));

module.exports = router;
