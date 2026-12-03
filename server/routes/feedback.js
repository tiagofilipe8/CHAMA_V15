const express = require('express');
const { query } = require('../db');
const { requireAuth, isMaster } = require('../middleware/auth');
const notify = require('../services/notify');
const settingsStore = require('../services/settingsStore');
const versao = require('../versao');

// ---------------------------------------------------------------------
// Menu de feedback (semanas de teste, 02/12/2026): qualquer pessoa manda uma dúvida, reclamação, sugestão
//   ou algo que não funcionou, sobre o sistema. Só o administrador mestre lê (e é avisado a cada um).
//   Vai junto a tela em que a pessoa estava, para entender o contexto.
// (03/12/2026) O admin mestre liga e desliga o menu em Configurações (feedback.enabled). Cada feedback guarda a
//   versão do sistema e a data dessa atualização. O mestre marca a situação: lido, em análise, implementado ou
//   recusado (quem mandou não recebe resposta). Tudo fica no banco, na tabela feedbacks.
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const TIPOS = { duvida: 'Dúvida', reclamacao: 'Reclamação', sugestao: 'Sugestão', problema: 'Algo não funcionou', outro: 'Outro' };
const SITUACOES = { novo: 'Novo', lido: 'Lido', em_analise: 'Em análise', implementado: 'Implementado', recusado: 'Recusado' };
const perfilDe = (u) => (u.role === 'admin' ? 'Administrador' : u.role === 'moderator' ? 'Moderador' : u.role === 'technician' ? 'Técnico'
  : u.role === 'admin_local' ? 'Administrador local' : Number(u.client_level) === 2 ? 'Gestor' : 'Usuário');
const soMestre = (req, res, next) => (isMaster(req.user) ? next() : res.status(403).json({ error: 'Só o administrador mestre vê os feedbacks.' }));
const ligado = async () => (await settingsStore.getAll())['feedback.enabled'] !== false;

// Mandar: { tipo, texto, tela, tela_nome }. Desligado: só o mestre ainda manda (para testar)
router.post('/', async (req, res) => {
  if (!isMaster(req.user) && !(await ligado())) return res.status(403).json({ error: 'O menu de feedback está desligado.', desligado: true });
  const b = req.body || {};
  const texto = String(b.texto || '').trim();
  if (texto.length < 3) return res.status(422).json({ error: 'Escreva o seu feedback.' });
  const tipo = TIPOS[b.tipo] ? b.tipo : 'outro';
  const tela = String(b.tela || '').trim().slice(0, 200) || null;
  const telaNome = String(b.tela_nome || '').trim().slice(0, 120) || null;
  const u = req.user;
  const { rows } = await query(
    `INSERT INTO feedbacks (user_id, user_nome, perfil, local_nome, tipo, texto, tela, tela_nome, versao, versao_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [u.id, u.name, perfilDe(u), u.location_name || null, tipo, texto.slice(0, 4000), tela, telaNome, versao.texto, versao.data]);
  const mestres = (await query("SELECT id FROM users WHERE active AND role = 'admin' AND id <> $1", [u.id])).rows;
  for (const m of mestres) {
    await notify.createInApp(m.id, `Feedback de ${u.name}: ${TIPOS[tipo].toLowerCase()}`, texto.slice(0, 160), null, '#/feedback').catch(() => {});
  }
  res.status(201).json({ id: rows[0].id });
});

// Quantos ainda não foram vistos (situação "novo", para o número no menu); quem não é mestre recebe 0
router.get('/contagem', async (req, res) => {
  if (!isMaster(req.user)) return res.json({ nao_lidos: 0 });
  const { rows } = await query("SELECT count(*)::int AS n FROM feedbacks WHERE situacao = 'novo'");
  res.json({ nao_lidos: rows[0].n });
});

// Todos (só o mestre): ?situacao=novo | lido | em_analise | implementado | recusado | todos ("nao_lidos" = novo)
router.get('/', soMestre, async (req, res) => {
  const pedida = req.query.situacao === 'nao_lidos' ? 'novo' : String(req.query.situacao || 'novo');
  const params = [];
  let filtro = '';
  if (SITUACOES[pedida]) { params.push(pedida); filtro = 'WHERE f.situacao = $1'; }
  const { rows } = await query(
    `SELECT f.id, f.user_id, f.user_nome, f.perfil, f.local_nome, f.tipo, f.texto, f.tela, f.tela_nome, f.lido, f.lido_em,
            f.situacao, f.situacao_em, us.name AS situacao_por_nome, f.versao, f.versao_data, f.created_at
     FROM feedbacks f LEFT JOIN users us ON us.id = f.situacao_por ${filtro} ORDER BY f.created_at DESC LIMIT 500`, params);
  const contas = (await query('SELECT situacao, count(*)::int AS n FROM feedbacks GROUP BY situacao')).rows;
  const porSituacao = Object.fromEntries(Object.keys(SITUACOES).map((k) => [k, (contas.find((c) => c.situacao === k) || {}).n || 0]));
  const todos = contas.reduce((s, c) => s + c.n, 0);
  res.json({ itens: rows, todos, nao_lidos: porSituacao.novo, por_situacao: porSituacao, situacoes: SITUACOES, ligado: await ligado(), versao_atual: versao });
});

// ---------------------------------------------------------------------
// Relatório de feedback em PDF (só o mestre, 03/12/2026): a tela monta o documento e o navegador salva em PDF.
//   GET /relatorio/opcoes → as versões que têm feedback (com quantos e a data da atualização) e o primeiro e o último dia
//   GET /relatorio?de=AAAA-MM-DD&ate=AAAA-MM-DD&versao=<texto>&versao=...&situacoes=implementado,recusado&tipos=sugestao
//     de/ate: dias no horário de Brasília; versao: uma ou mais ("sem" = feedbacks sem a versão registrada); sem filtro = tudo
// ---------------------------------------------------------------------
const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const lista = (v) => [].concat(v || []).flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter(Boolean);

router.get('/relatorio/opcoes', soMestre, async (req, res) => {
  const versoes = (await query(
    `SELECT f.versao, max(f.versao_data) AS versao_data, count(*)::int AS n,
            min(f.created_at) AS primeiro, max(f.created_at) AS ultimo
     FROM feedbacks f GROUP BY f.versao ORDER BY max(f.created_at) DESC`)).rows;
  const dias = (await query(
    `SELECT to_char(min(created_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS de,
            to_char(max(created_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS ate, count(*)::int AS n FROM feedbacks`)).rows[0];
  res.json({ versoes, periodo: dias, situacoes: SITUACOES, tipos: TIPOS, versao_atual: versao });
});

router.get('/relatorio', soMestre, async (req, res) => {
  const q = req.query || {};
  const conds = [];
  const params = [];
  const add = (sql, v) => { params.push(v); conds.push(sql.replace('$?', `$${params.length}`)); };
  const de = dia(q.de);
  const ate = dia(q.ate);
  if (de) add("(f.created_at AT TIME ZONE 'America/Sao_Paulo')::date >= $?::date", de);
  if (ate) add("(f.created_at AT TIME ZONE 'America/Sao_Paulo')::date <= $?::date", ate);
  const versoes = lista(q.versao);
  if (versoes.length) {
    const comTexto = versoes.filter((v) => v !== 'sem');
    params.push(comTexto);
    conds.push(`(f.versao = ANY($${params.length}::text[])${versoes.includes('sem') ? ' OR f.versao IS NULL' : ''})`);
  }
  const situacoes = lista(q.situacoes).filter((s) => SITUACOES[s]);
  if (situacoes.length) add('f.situacao = ANY($?::text[])', situacoes);
  const tipos = lista(q.tipos).filter((t) => TIPOS[t]);
  if (tipos.length) add('f.tipo = ANY($?::text[])', tipos);
  const { rows } = await query(
    `SELECT f.id, f.user_nome, f.perfil, f.local_nome, f.tipo, f.texto, f.tela, f.tela_nome, f.situacao, f.situacao_em,
            us.name AS situacao_por_nome, f.versao, f.versao_data, f.created_at
     FROM feedbacks f LEFT JOIN users us ON us.id = f.situacao_por
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
     ORDER BY f.created_at ASC LIMIT 5000`, params);
  res.json({
    itens: rows,
    filtro: { de, ate, versoes, situacoes, tipos },
    situacoes: SITUACOES,
    tipos: TIPOS,
    versao_atual: versao,
    gerado_em: new Date().toISOString(),
    gerado_por: req.user.name,
  });
});

// Situação (só o mestre): { situacao } — ou o antigo { lido: true|false } (lido / novo)
router.patch('/:id(\\d+)', soMestre, async (req, res) => {
  const b = req.body || {};
  const situacao = SITUACOES[b.situacao] ? b.situacao : b.lido !== undefined ? (b.lido ? 'lido' : 'novo') : null;
  if (!situacao) return res.status(422).json({ error: 'Escolha a situação: novo, lido, em análise, implementado ou recusado.' });
  const { rowCount } = await query(
    `UPDATE feedbacks SET situacao = $2, situacao_em = now(), situacao_por = $3,
            lido = ($2 <> 'novo'), lido_em = CASE WHEN $2 = 'novo' THEN NULL ELSE COALESCE(lido_em, now()) END
     WHERE id = $1`, [req.params.id, situacao, req.user.id]);
  if (!rowCount) return res.status(404).json({ error: 'Feedback não encontrado.' });
  res.json({ ok: true, situacao });
});

module.exports = router;
