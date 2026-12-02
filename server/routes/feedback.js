const express = require('express');
const { query } = require('../db');
const { requireAuth, isMaster } = require('../middleware/auth');
const notify = require('../services/notify');

// ---------------------------------------------------------------------
// Menu de feedback (semanas de teste, 02/12/2026): qualquer pessoa manda uma dúvida, reclamação, sugestão
//   ou algo que não funcionou, sobre o sistema. Só o administrador mestre lê (e é avisado a cada um).
//   Vai junto a tela em que a pessoa estava, para entender o contexto.
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const TIPOS = { duvida: 'Dúvida', reclamacao: 'Reclamação', sugestao: 'Sugestão', problema: 'Algo não funcionou', outro: 'Outro' };
const perfilDe = (u) => (u.role === 'admin' ? 'Administrador' : u.role === 'moderator' ? 'Moderador' : u.role === 'technician' ? 'Técnico'
  : u.role === 'admin_local' ? 'Administrador local' : Number(u.client_level) === 2 ? 'Gestor' : 'Usuário');
const soMestre = (req, res, next) => (isMaster(req.user) ? next() : res.status(403).json({ error: 'Só o administrador mestre vê os feedbacks.' }));

// Mandar: { tipo, texto, tela, tela_nome }
router.post('/', async (req, res) => {
  const b = req.body || {};
  const texto = String(b.texto || '').trim();
  if (texto.length < 3) return res.status(422).json({ error: 'Escreva o seu feedback.' });
  const tipo = TIPOS[b.tipo] ? b.tipo : 'outro';
  const tela = String(b.tela || '').trim().slice(0, 200) || null;
  const telaNome = String(b.tela_nome || '').trim().slice(0, 120) || null;
  const u = req.user;
  const { rows } = await query(
    `INSERT INTO feedbacks (user_id, user_nome, perfil, local_nome, tipo, texto, tela, tela_nome)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [u.id, u.name, perfilDe(u), u.location_name || null, tipo, texto.slice(0, 4000), tela, telaNome]);
  const mestres = (await query("SELECT id FROM users WHERE active AND role = 'admin' AND id <> $1", [u.id])).rows;
  for (const m of mestres) {
    await notify.createInApp(m.id, `Feedback de ${u.name}: ${TIPOS[tipo].toLowerCase()}`, texto.slice(0, 160), null, '#/feedback').catch(() => {});
  }
  res.status(201).json({ id: rows[0].id });
});

// Quantos ainda não foram lidos (para o número no menu); quem não é mestre recebe 0
router.get('/contagem', async (req, res) => {
  if (!isMaster(req.user)) return res.json({ nao_lidos: 0 });
  const { rows } = await query('SELECT count(*)::int AS n FROM feedbacks WHERE NOT lido');
  res.json({ nao_lidos: rows[0].n });
});

// Todos (só o mestre): ?situacao=nao_lidos | todos
router.get('/', soMestre, async (req, res) => {
  const filtro = req.query.situacao === 'todos' ? '' : 'WHERE NOT f.lido';
  const { rows } = await query(
    `SELECT f.id, f.user_id, f.user_nome, f.perfil, f.local_nome, f.tipo, f.texto, f.tela, f.tela_nome, f.lido, f.lido_em, f.created_at
     FROM feedbacks f ${filtro} ORDER BY f.created_at DESC LIMIT 500`);
  const total = (await query('SELECT count(*)::int AS todos, count(*) FILTER (WHERE NOT lido)::int AS nao_lidos FROM feedbacks')).rows[0];
  res.json({ itens: rows, ...total });
});

// Marcar como lido (ou voltar para não lido): { lido }
router.patch('/:id(\\d+)', soMestre, async (req, res) => {
  const lido = !!(req.body && req.body.lido);
  const { rowCount } = await query('UPDATE feedbacks SET lido = $2, lido_em = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1', [req.params.id, lido]);
  if (!rowCount) return res.status(404).json({ error: 'Feedback não encontrado.' });
  res.json({ ok: true });
});

module.exports = router;
