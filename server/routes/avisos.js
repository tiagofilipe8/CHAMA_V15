// ---------------------------------------------------------------------
// Pop-ups de avisos (03/12/2026): Sistema > Configurar pop-up de avisos e Relatório de votos.
//   Só a equipe da ORCIM (Administrador Mestre, Moderador e Técnico) cadastra, testa, publica e vê o relatório.
//   Quando aparece (frequencia), sempre entre o início e o fim:
//     imediato  — na hora, para quem está logado (tempo real), e no próximo login de quem não estava; uma vez por pessoa
//     uma_vez   — no próximo login (ou enquanto logado), uma vez por pessoa
//     diario    — todo dia, uma vez por dia
//     semanal   — nos dias da semana escolhidos (0 = domingo), uma vez em cada um
//     mensal    — no dia do mês escolhido (no mês mais curto, no último dia), uma vez por mês
//   trava_segundos: quanto tempo fica na tela antes de poder fechar (0 = fecha na hora). votacao: joinha.
//   Anexos: fotos e PDF (até 10 MB cada). O relatório registra quem viu, fechou (em quantos segundos), votou e baixou.
// ---------------------------------------------------------------------
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('../config');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const regrasArquivo = require('../uploadRules');
const realtime = require('../services/realtime');

const router = express.Router();
// ?token= para abrir o anexo direto num link (a tag <a> não manda o cabeçalho Authorization)
router.use((req, res, next) => {
  if (!req.headers.authorization && req.query.token) req.headers.authorization = `Bearer ${String(req.query.token)}`;
  next();
});
router.use(requireAuth);

const ORCIM = ['admin', 'moderator', 'technician'];
const ehOrcim = (u) => !!u && ORCIM.includes(u.role);
const soOrcim = (req, res, next) => (ehOrcim(req.user) ? next() : res.status(403).json({ error: 'Só a equipe da ORCIM cuida dos pop-ups de avisos.' }));
const FREQ = ['imediato', 'uma_vez', 'diario', 'semanal', 'mensal'];
const PUBLICO = ['todos', 'orcim', 'empresa'];
const pastaAnexos = path.join(config.uploadsDir, 'avisos');
if (!fs.existsSync(pastaAnexos)) fs.mkdirSync(pastaAnexos, { recursive: true });

const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dataSP = (iso) => new Date(`${iso}T12:00:00Z`);
// o "período" de cada aparição: uma vez por pessoa, por dia ou por mês
function periodoDe(a, hoje = hojeSP()) {
  if (a.frequencia === 'imediato' || a.frequencia === 'uma_vez') return 'unico';
  if (a.frequencia === 'mensal') return hoje.slice(0, 7);
  return hoje;
}
// hoje é dia deste aviso?
function eDiaDele(a, hoje = hojeSP()) {
  const ini = String(a.inicio).slice(0, 10);
  const fim = a.fim ? String(a.fim).slice(0, 10) : null;
  if (hoje < ini || (fim && hoje > fim)) return false;
  const d = dataSP(hoje);
  if (a.frequencia === 'semanal') return (a.dias_semana || []).map(Number).includes(d.getUTCDay());
  if (a.frequencia === 'mensal') {
    const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return d.getUTCDate() === Math.min(Number(a.dia_mes) || 1, ultimo);
  }
  return true;
}
const doPublico = (a, u) => a.publico === 'todos' || (a.publico === 'orcim' ? ehOrcim(u) : !ehOrcim(u));
const CAMPOS = `a.id, a.titulo, a.mensagem, a.frequencia, a.dias_semana, a.dia_mes, to_char(a.inicio, 'YYYY-MM-DD') AS inicio,
  to_char(a.fim, 'YYYY-MM-DD') AS fim, a.trava_segundos, a.votacao, a.publico, a.status, a.publicado_em, a.criado_por,
  a.criado_por_nome, a.created_at, a.updated_at`;
async function anexosDe(ids) {
  if (!ids.length) return {};
  const { rows } = await query('SELECT id, aviso_id, nome, mime, tamanho FROM aviso_anexos WHERE aviso_id = ANY($1::bigint[]) ORDER BY id', [ids]);
  const por = {};
  rows.forEach((r) => { (por[r.aviso_id] = por[r.aviso_id] || []).push(r); });
  return por;
}

// ---- o que aparece para a pessoa agora ----
router.get('/pendentes', async (req, res) => {
  const u = req.user;
  const hoje = hojeSP();
  const { rows } = await query(`SELECT ${CAMPOS} FROM avisos a WHERE a.status = 'publicado' AND a.inicio <= $1::date
    AND (a.fim IS NULL OR a.fim >= $1::date) ORDER BY a.publicado_em NULLS LAST, a.id`, [hoje]);
  const candidatos = rows.filter((a) => doPublico(a, u) && eDiaDele(a, hoje));
  if (!candidatos.length) return res.json({ itens: [] });
  const vistos = (await query(`SELECT aviso_id, periodo FROM aviso_eventos WHERE user_id = $1 AND acao = 'exibido' AND aviso_id = ANY($2::bigint[])`,
    [u.id, candidatos.map((a) => a.id)])).rows;
  const visto = new Set(vistos.map((v) => `${v.aviso_id}|${v.periodo}`));
  const itens = candidatos.filter((a) => !visto.has(`${a.id}|${periodoDe(a, hoje)}`)).map((a) => ({ ...a, periodo: periodoDe(a, hoje) }));
  const anexos = await anexosDe(itens.map((a) => a.id));
  const votos = itens.length ? (await query('SELECT aviso_id, voto FROM aviso_votos WHERE user_id = $1 AND aviso_id = ANY($2::bigint[])',
    [u.id, itens.map((a) => a.id)])).rows : [];
  res.json({ itens: itens.map((a) => ({ ...a, anexos: anexos[a.id] || [], meu_voto: (votos.find((v) => String(v.aviso_id) === String(a.id)) || {}).voto || 0 })) });
});

// pode registrar algo neste aviso? (publicado e do público da pessoa)
async function avisoVisivel(id, u) {
  const a = (await query(`SELECT ${CAMPOS} FROM avisos a WHERE a.id = $1`, [id])).rows[0];
  if (!a || a.status === 'rascunho' || !doPublico(a, u)) return null;
  return a;
}
const registrar = (a, u, acao, extra = {}) => query(
  `INSERT INTO aviso_eventos (aviso_id, user_id, user_nome, acao, anexo_id, anexo_nome, segundos, periodo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [a.id, u.id, u.name, acao, extra.anexo_id || null, extra.anexo_nome || null, extra.segundos ?? null, extra.periodo || periodoDe(a)]);

// apareceu na tela / fechou (com quantos segundos ficou aberto)
router.post('/:id(\\d+)/evento', async (req, res) => {
  const a = await avisoVisivel(req.params.id, req.user);
  if (!a) return res.status(404).json({ error: 'Aviso não encontrado.' });
  const acao = String(req.body?.acao || '');
  if (!['exibido', 'fechado'].includes(acao)) return res.status(422).json({ error: 'Ação inválida.' });
  const segundos = Math.max(0, Math.min(86400, parseInt(req.body?.segundos, 10) || 0));
  if (acao === 'exibido') {
    const ja = await query(`SELECT 1 FROM aviso_eventos WHERE aviso_id = $1 AND user_id = $2 AND acao = 'exibido' AND periodo = $3`, [a.id, req.user.id, periodoDe(a)]);
    if (ja.rowCount) return res.json({ ok: true, repetido: true });
  }
  await registrar(a, req.user, acao, { segundos: acao === 'fechado' ? segundos : null });
  res.json({ ok: true });
});

// joinha: 1 (para cima) ou -1 (para baixo); a pessoa pode trocar o voto
router.post('/:id(\\d+)/voto', async (req, res) => {
  const a = await avisoVisivel(req.params.id, req.user);
  if (!a) return res.status(404).json({ error: 'Aviso não encontrado.' });
  if (!a.votacao) return res.status(422).json({ error: 'Este aviso não tem votação.' });
  const voto = Number(req.body?.voto) === -1 ? -1 : Number(req.body?.voto) === 1 ? 1 : 0;
  if (!voto) return res.status(422).json({ error: 'Vote com o joinha para cima ou para baixo.' });
  await query(`INSERT INTO aviso_votos (aviso_id, user_id, voto) VALUES ($1, $2, $3)
    ON CONFLICT (aviso_id, user_id) DO UPDATE SET voto = EXCLUDED.voto, updated_at = now()`, [a.id, req.user.id, voto]);
  await registrar(a, req.user, voto === 1 ? 'voto_cima' : 'voto_baixo');
  res.json({ ok: true, voto });
});

// o anexo (foto ou PDF). ?baixar=1 conta no relatório (a miniatura da foto no pop-up não conta); ?teste=1 não conta
router.get('/anexos/:anexoId(\\d+)', async (req, res) => {
  const an = (await query('SELECT * FROM aviso_anexos WHERE id = $1', [req.params.anexoId])).rows[0];
  if (!an) return res.status(404).json({ error: 'Anexo não encontrado.' });
  const a = ehOrcim(req.user) ? (await query(`SELECT ${CAMPOS} FROM avisos a WHERE a.id = $1`, [an.aviso_id])).rows[0] : await avisoVisivel(an.aviso_id, req.user);
  if (!a) return res.status(404).json({ error: 'Anexo não encontrado.' });
  const arquivo = path.join(pastaAnexos, path.basename(an.arquivo));
  if (!fs.existsSync(arquivo)) return res.status(404).json({ error: 'Arquivo não encontrado no servidor.' });
  const baixar = req.query.baixar === '1';
  if (baixar && req.query.teste !== '1' && a.status !== 'rascunho') {
    await registrar(a, req.user, 'baixou_anexo', { anexo_id: an.id, anexo_nome: an.nome }).catch(() => {});
  }
  const imagem = /^image\/(png|jpeg|webp|gif)$/.test(an.mime || '');
  res.type(an.mime || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Content-Disposition', `${baixar || !imagem ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(an.nome)}`);
  res.sendFile(path.resolve(arquivo));
});

// ---------------------------------------------------------------------
// Cadastro (só a equipe da ORCIM)
// ---------------------------------------------------------------------
function lerAviso(b) {
  const titulo = String(b.titulo || '').trim().slice(0, 160);
  const mensagem = String(b.mensagem || '').trim().slice(0, 4000);
  const frequencia = FREQ.includes(b.frequencia) ? b.frequencia : 'uma_vez';
  const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const inicio = dia(b.inicio) || hojeSP();
  const fim = dia(b.fim);
  const diasSemana = [...new Set([].concat(b.dias_semana || []).map((x) => parseInt(x, 10)).filter((x) => x >= 0 && x <= 6))].sort();
  const diaMes = parseInt(b.dia_mes, 10);
  const trava = Math.max(0, Math.min(600, parseInt(b.trava_segundos, 10) || 0));
  if (!titulo) return { erro: 'Dê um título ao aviso.' };
  if (fim && fim < inicio) return { erro: 'O fim não pode ser antes do início.' };
  if (frequencia === 'semanal' && !diasSemana.length) return { erro: 'Escolha pelo menos um dia da semana.' };
  if (frequencia === 'mensal' && !(diaMes >= 1 && diaMes <= 31)) return { erro: 'Escolha o dia do mês (1 a 31).' };
  return {
    titulo, mensagem, frequencia, inicio, fim, trava,
    diasSemana: frequencia === 'semanal' ? diasSemana : [],
    diaMes: frequencia === 'mensal' ? diaMes : null,
    votacao: b.votacao === true || b.votacao === 'true',
    publico: PUBLICO.includes(b.publico) ? b.publico : 'todos',
  };
}

// a lista, com os números de cada aviso
router.get('/', soOrcim, async (req, res) => {
  const { rows } = await query(`SELECT ${CAMPOS},
      (SELECT count(DISTINCT e.user_id)::int FROM aviso_eventos e WHERE e.aviso_id = a.id AND e.acao = 'exibido') AS viram,
      (SELECT count(*)::int FROM aviso_votos v WHERE v.aviso_id = a.id AND v.voto = 1) AS votos_cima,
      (SELECT count(*)::int FROM aviso_votos v WHERE v.aviso_id = a.id AND v.voto = -1) AS votos_baixo,
      (SELECT count(*)::int FROM aviso_eventos e WHERE e.aviso_id = a.id AND e.acao = 'baixou_anexo') AS downloads
    FROM avisos a ORDER BY (a.status = 'publicado') DESC, a.created_at DESC`);
  const anexos = await anexosDe(rows.map((a) => a.id));
  res.json({ hoje: hojeSP(), itens: rows.map((a) => ({ ...a, anexos: anexos[a.id] || [] })) });
});

router.get('/:id(\\d+)', soOrcim, async (req, res) => {
  const a = (await query(`SELECT ${CAMPOS} FROM avisos a WHERE a.id = $1`, [req.params.id])).rows[0];
  if (!a) return res.status(404).json({ error: 'Aviso não encontrado.' });
  res.json({ ...a, anexos: (await anexosDe([a.id]))[a.id] || [] });
});

router.post('/', soOrcim, async (req, res) => {
  const v = lerAviso(req.body || {});
  if (v.erro) return res.status(422).json({ error: v.erro });
  const { rows } = await query(`INSERT INTO avisos (titulo, mensagem, frequencia, dias_semana, dia_mes, inicio, fim, trava_segundos, votacao, publico,
      criado_por, criado_por_nome) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
  [v.titulo, v.mensagem, v.frequencia, v.diasSemana, v.diaMes, v.inicio, v.fim, v.trava, v.votacao, v.publico, req.user.id, req.user.name]);
  res.status(201).json({ id: rows[0].id });
});

router.put('/:id(\\d+)', soOrcim, async (req, res) => {
  const v = lerAviso(req.body || {});
  if (v.erro) return res.status(422).json({ error: v.erro });
  const { rowCount } = await query(`UPDATE avisos SET titulo = $2, mensagem = $3, frequencia = $4, dias_semana = $5, dia_mes = $6, inicio = $7,
      fim = $8, trava_segundos = $9, votacao = $10, publico = $11, updated_at = now() WHERE id = $1`,
  [req.params.id, v.titulo, v.mensagem, v.frequencia, v.diasSemana, v.diaMes, v.inicio, v.fim, v.trava, v.votacao, v.publico]);
  if (!rowCount) return res.status(404).json({ error: 'Aviso não encontrado.' });
  res.json({ ok: true });
});

// publicar, pausar ou encerrar. Publicar um aviso imediato manda na hora para quem está logado
router.post('/:id(\\d+)/situacao', soOrcim, async (req, res) => {
  const status = String(req.body?.status || '');
  if (!['publicado', 'pausado', 'encerrado', 'rascunho'].includes(status)) return res.status(422).json({ error: 'Situação inválida.' });
  const { rows } = await query(`UPDATE avisos SET status = $2, updated_at = now(),
      publicado_em = CASE WHEN $2 = 'publicado' THEN COALESCE(publicado_em, now()) ELSE publicado_em END
    WHERE id = $1 RETURNING id, frequencia, publico`, [req.params.id, status]);
  if (!rows.length) return res.status(404).json({ error: 'Aviso não encontrado.' });
  if (status === 'publicado') {
    // todos os avisos publicados chegam na hora para quem está logado; o imediato é o que foi feito para isso
    const papeis = rows[0].publico === 'orcim' ? ORCIM : rows[0].publico === 'empresa' ? ['client', 'admin_local'] : [...ORCIM, 'client', 'admin_local'];
    realtime.emitBroadcastRoles(papeis, 'aviso:novo', { id: rows[0].id });
  }
  res.json({ ok: true, status });
});

// apagar: só se ninguém viu ainda (depois de publicado e visto, encerra; o relatório fica)
router.delete('/:id(\\d+)', soOrcim, async (req, res) => {
  const visto = await query('SELECT 1 FROM aviso_eventos WHERE aviso_id = $1 LIMIT 1', [req.params.id]);
  if (visto.rowCount) return res.status(409).json({ error: 'Este aviso já foi visto: encerre em vez de apagar, para o relatório continuar.' });
  const an = (await query('SELECT arquivo FROM aviso_anexos WHERE aviso_id = $1', [req.params.id])).rows;
  const { rowCount } = await query('DELETE FROM avisos WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'Aviso não encontrado.' });
  an.forEach((x) => { try { fs.unlinkSync(path.join(pastaAnexos, path.basename(x.arquivo))); } catch { /* já não existe */ } });
  res.json({ ok: true });
});

// anexos: fotos (PNG, JPG, WEBP, GIF) e PDF, até 10 MB cada
const EXT_OK = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf'];
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, pastaAnexos),
    filename: (req, file, cb) => cb(null, `aviso-${req.params.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${regrasArquivo.extensaoSegura(file.originalname)}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    if (EXT_OK.includes(regrasArquivo.extensao(file.originalname)) && regrasArquivo.aceitaArquivo(file)) cb(null, true);
    else cb(new Error('No aviso entram fotos (PNG, JPG, WEBP ou GIF) e PDF.'));
  },
});
router.post('/:id(\\d+)/anexos', soOrcim, (req, res, next) => {
  upload.array('files', 10)(req, res, async (err) => {
    if (err) return res.status(422).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Cada arquivo pode ter até 10 MB.' : err.message });
    try {
      const existe = (await query('SELECT 1 FROM avisos WHERE id = $1', [req.params.id])).rowCount;
      if (!existe) { regrasArquivo.apagarGravados(req.files); return res.status(404).json({ error: 'Aviso não encontrado.' }); }
      const ruim = regrasArquivo.conferirGravados(req.files);
      if (ruim) return res.status(422).json({ error: ruim });
      const out = [];
      for (const f of req.files || []) {
        const { rows } = await query('INSERT INTO aviso_anexos (aviso_id, nome, arquivo, mime, tamanho) VALUES ($1, $2, $3, $4, $5) RETURNING id, nome, mime, tamanho',
          [req.params.id, String(f.originalname).slice(0, 200), path.basename(f.path), regrasArquivo.tipoCanonico(f.originalname), f.size]);
        out.push(rows[0]);
      }
      res.status(201).json(out);
    } catch (e) { regrasArquivo.apagarGravados(req.files); next(e); }
  });
});
router.delete('/anexos/:anexoId(\\d+)', soOrcim, async (req, res) => {
  const { rows } = await query('DELETE FROM aviso_anexos WHERE id = $1 RETURNING arquivo', [req.params.anexoId]);
  if (!rows.length) return res.status(404).json({ error: 'Anexo não encontrado.' });
  try { fs.unlinkSync(path.join(pastaAnexos, path.basename(rows[0].arquivo))); } catch { /* já não existe */ }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Relatório de votos: cada aviso com quem criou, quando, o tempo de trava, quantos viram, votos e downloads,
//   e as ações de cada pessoa (viu, fechou em X s, votou, baixou o anexo)
// ---------------------------------------------------------------------
router.get('/:id(\\d+)/relatorio', soOrcim, async (req, res) => {
  const a = (await query(`SELECT ${CAMPOS} FROM avisos a WHERE a.id = $1`, [req.params.id])).rows[0];
  if (!a) return res.status(404).json({ error: 'Aviso não encontrado.' });
  const eventos = (await query(`SELECT e.id, e.user_id, COALESCE(u.name, e.user_nome) AS user_nome, u.role, u.client_level,
      l.name AS local_nome, e.acao, e.anexo_id, e.anexo_nome, e.segundos, e.periodo, e.created_at
    FROM aviso_eventos e LEFT JOIN users u ON u.id = e.user_id LEFT JOIN locations l ON l.id = u.location_id
    WHERE e.aviso_id = $1 ORDER BY e.created_at`, [a.id])).rows;
  const votos = (await query(`SELECT v.user_id, u.name AS user_nome, v.voto, v.updated_at FROM aviso_votos v
    LEFT JOIN users u ON u.id = v.user_id WHERE v.aviso_id = $1 ORDER BY v.updated_at DESC`, [a.id])).rows;
  const anexos = (await anexosDe([a.id]))[a.id] || [];
  const downloads = anexos.map((an) => ({ ...an, vezes: eventos.filter((e) => e.acao === 'baixou_anexo' && String(e.anexo_id) === String(an.id)).length,
    pessoas: new Set(eventos.filter((e) => e.acao === 'baixou_anexo' && String(e.anexo_id) === String(an.id)).map((e) => e.user_id)).size }));
  const fechados = eventos.filter((e) => e.acao === 'fechado' && e.segundos != null);
  res.json({
    aviso: { ...a, anexos },
    resumo: {
      viram: new Set(eventos.filter((e) => e.acao === 'exibido').map((e) => e.user_id)).size,
      exibicoes: eventos.filter((e) => e.acao === 'exibido').length,
      fecharam: fechados.length,
      tempo_medio: fechados.length ? Math.round(fechados.reduce((s, e) => s + e.segundos, 0) / fechados.length) : null,
      votos_cima: votos.filter((v) => v.voto === 1).length,
      votos_baixo: votos.filter((v) => v.voto === -1).length,
      downloads: eventos.filter((e) => e.acao === 'baixou_anexo').length,
    },
    downloads, votos, eventos,
  });
});

module.exports = router;
