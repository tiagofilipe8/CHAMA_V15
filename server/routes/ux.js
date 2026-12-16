const express = require('express');
const { query } = require('../db');
const { requireAuth, ehEquipeOrcim, isMaster, isClient, isManager, ehUsuarioDoLocal } = require('../middleware/auth');
const settingsStore = require('../services/settingsStore');

// ---------------------------------------------------------------------
// Painel de UX (16/12/2026): onde as pessoas clicam, quanto tempo ficam em cada tela e os erros que aparecem para elas.
//   Anônimo: não guarda quem clicou nem o que foi digitado; só o tipo de perfil (ORCIM, Gestor, Pessoa, Local, Setor),
//   se é celular ou computador, a tela, o ponto do clique e o rótulo do botão (números longos e e-mails viram # e @).
//   Fica 90 dias. Quem vê o painel: a equipe da ORCIM. O admin mestre liga e desliga a coleta.
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const DIAS_GUARDA = 90;
const TIPOS = ['clique', 'visita', 'erro'];
const CAMADAS = ['tela', 'fixo', 'janela'];
const perfilDe = (u) => (ehEquipeOrcim(u) ? 'ORCIM' : !isClient(u) ? 'Outro'
  : (u.conta_setor && u.location_id) ? 'Setor' : ehUsuarioDoLocal(u) ? 'Local' : isManager(u) ? 'Gestor' : 'Pessoa');
const texto = (v, n) => String(v ?? '').replace(/\s+/g, ' ').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '@').replace(/\d{3,}/g, '#').trim().slice(0, n) || null;
const rotaOk = (v) => { const s = String(v || '').slice(0, 120); return /^#\/[\w\-/:]*$/.test(s) ? s : null; };
const inteiro = (v, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
const dias = (v) => Math.min(Math.max(parseInt(v, 10) || 30, 1), DIAS_GUARDA);
const soEquipe = (req, res, next) => (ehEquipeOrcim(req.user) ? next() : res.status(403).json({ error: 'Só a equipe da ORCIM vê o Painel de UX.' }));
const coletaLigada = async () => !(await settingsStore.get('ux.coleta_desligada'));

// apaga o que passou de 90 dias (ao subir e a cada 12 horas)
const limpar = () => query(`DELETE FROM ux_eventos WHERE criado_em < now() - make_interval(days => ${DIAS_GUARDA})`).catch(() => {});
setTimeout(limpar, 60 * 1000).unref();
setInterval(limpar, 12 * 60 * 60 * 1000).unref();

// no máximo 60 lotes por minuto por pessoa
const ritmo = new Map();
const podeMandar = (id) => {
  const agora = Date.now();
  const l = (ritmo.get(id) || []).filter((t) => agora - t < 60000);
  if (l.length >= 60) { ritmo.set(id, l); return false; }
  l.push(agora); ritmo.set(id, l);
  if (ritmo.size > 5000) ritmo.clear();
  return true;
};

// recebe um lote de eventos da tela (uxColeta.js)
router.post('/eventos', async (req, res) => {
  if (!(await coletaLigada())) return res.json({ ok: true, desligada: true });
  if (!podeMandar(String(req.user.id))) return res.status(429).json({ error: 'Muitos envios.' });
  const lista = Array.isArray(req.body?.eventos) ? req.body.eventos.slice(0, 200) : [];
  const perfil = perfilDe(req.user);
  const valores = []; const params = [];
  for (const e of lista) {
    const tipo = TIPOS.includes(e?.tipo) ? e.tipo : null;
    const rota = rotaOk(e?.rota);
    if (!tipo || !rota) continue;
    const vw = inteiro(e.vw, 10000) || 0;
    const linha = [tipo, rota, rotaOk(e.caminho), perfil, vw && vw < 768 ? 'celular' : 'computador', vw || null, inteiro(e.vh, 10000), inteiro(e.dh, 200000),
      inteiro(e.x, 200000), inteiro(e.y, 200000), CAMADAS.includes(e.camada) ? e.camada : 'tela', texto(e.alvo, 80), texto(e.rotulo, 60),
      !!e.morto, !!e.raiva, inteiro(e.ms, 30 * 60 * 1000), texto(e.detalhe, 160)];
    valores.push(`(${linha.map((v) => { params.push(v); return `$${params.length}`; }).join(', ')})`);
  }
  if (valores.length) {
    await query(`INSERT INTO ux_eventos (tipo, rota, caminho, perfil, dispositivo, vw, vh, dh, x, y, camada, alvo, rotulo, morto, raiva, ms, detalhe)
      VALUES ${valores.join(', ')}`, params);
  }
  res.json({ ok: true, gravados: valores.length });
});

// filtros comuns: período, celular/computador e perfil
function filtro(req) {
  const p = [dias(req.query.dias)];
  let w = 'criado_em >= now() - make_interval(days => $1::int)';
  if (['celular', 'computador'].includes(req.query.dispositivo)) { p.push(req.query.dispositivo); w += ` AND dispositivo = $${p.length}`; }
  if (['ORCIM', 'Gestor', 'Pessoa', 'Local', 'Setor'].includes(req.query.perfil)) { p.push(req.query.perfil); w += ` AND perfil = $${p.length}`; }
  return { p, w };
}

// resumo: números do período, cada tela, erros, mais clicados, celular x computador e perfis
router.get('/resumo', soEquipe, async (req, res) => {
  const { p, w } = filtro(req);
  const [tot, telas, erros, alvos, disp, perf, inicio] = await Promise.all([
    query(`SELECT count(*) FILTER (WHERE tipo = 'visita')::int AS visitas, count(*) FILTER (WHERE tipo = 'clique')::int AS cliques,
             count(*) FILTER (WHERE tipo = 'clique' AND morto)::int AS mortos, count(*) FILTER (WHERE tipo = 'clique' AND raiva)::int AS raiva,
             count(*) FILTER (WHERE tipo = 'erro')::int AS erros, round(avg(ms) FILTER (WHERE tipo = 'visita') / 1000.0)::int AS tempo_medio_s
           FROM ux_eventos WHERE ${w}`, p),
    query(`SELECT rota, count(*) FILTER (WHERE tipo = 'visita')::int AS visitas, count(*) FILTER (WHERE tipo = 'clique')::int AS cliques,
             count(*) FILTER (WHERE tipo = 'clique' AND morto)::int AS mortos, count(*) FILTER (WHERE tipo = 'clique' AND raiva)::int AS raiva,
             count(*) FILTER (WHERE tipo = 'erro')::int AS erros, round(avg(ms) FILTER (WHERE tipo = 'visita') / 1000.0)::int AS tempo_medio_s,
             (array_agg(caminho ORDER BY criado_em DESC) FILTER (WHERE caminho IS NOT NULL))[1] AS caminho
           FROM ux_eventos WHERE ${w} GROUP BY rota ORDER BY count(*) FILTER (WHERE tipo = 'visita') DESC, count(*) DESC LIMIT 80`, p),
    query(`SELECT detalhe, rota, count(*)::int AS n FROM ux_eventos WHERE ${w} AND tipo = 'erro' AND detalhe IS NOT NULL
           GROUP BY detalhe, rota ORDER BY n DESC LIMIT 25`, p),
    query(`SELECT COALESCE(rotulo, alvo, '—') AS alvo, rota, count(*)::int AS n, count(*) FILTER (WHERE morto)::int AS mortos, count(*) FILTER (WHERE raiva)::int AS raiva
           FROM ux_eventos WHERE ${w} AND tipo = 'clique' GROUP BY 1, rota ORDER BY n DESC LIMIT 25`, p),
    query(`SELECT dispositivo AS nome, count(*) FILTER (WHERE tipo = 'visita')::int AS visitas, count(*) FILTER (WHERE tipo = 'clique')::int AS cliques
           FROM ux_eventos WHERE ${w} GROUP BY 1 ORDER BY 2 DESC`, p),
    query(`SELECT perfil AS nome, count(*) FILTER (WHERE tipo = 'visita')::int AS visitas, count(*) FILTER (WHERE tipo = 'clique')::int AS cliques
           FROM ux_eventos WHERE ${w} GROUP BY 1 ORDER BY 2 DESC`, p),
    query('SELECT min(criado_em) AS desde FROM ux_eventos'),
  ]);
  res.json({
    totais: tot.rows[0], telas: telas.rows, erros: erros.rows, alvos: alvos.rows, dispositivos: disp.rows, perfis: perf.rows,
    coleta: { ligada: await coletaLigada(), desde: inicio.rows[0].desde, guarda_dias: DIAS_GUARDA, pode_mudar: isMaster(req.user) },
  });
});

// mapa de calor de uma tela: os cliques juntados em quadradinhos (x em milésimos da largura, y em px), a largura e a altura típicas
router.get('/mapa', soEquipe, async (req, res) => {
  const rota = rotaOk(req.query.rota);
  if (!rota) return res.status(422).json({ error: 'Escolha a tela.' });
  const { p, w } = filtro(req);
  p.push(rota); const wr = `${w} AND rota = $${p.length}`;
  const [pontos, medidas, alvos] = await Promise.all([
    query(`SELECT round(x * 1000.0 / NULLIF(vw, 0) / 4) * 4 AS xm, round(y / 8.0) * 8 AS y, camada, count(*)::int AS n, count(*) FILTER (WHERE morto)::int AS mortos
           FROM ux_eventos WHERE ${wr} AND tipo = 'clique' AND camada IN ('tela', 'fixo') AND vw > 0 AND x IS NOT NULL AND y IS NOT NULL
           GROUP BY 1, 2, 3 ORDER BY n DESC LIMIT 4000`, p),
    query(`SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY vw) AS vw, percentile_disc(0.5) WITHIN GROUP (ORDER BY vh) AS vh,
             percentile_disc(0.5) WITHIN GROUP (ORDER BY dh) AS dh, count(*) FILTER (WHERE camada = 'janela')::int AS em_janelas,
             count(*)::int AS cliques, (array_agg(caminho ORDER BY criado_em DESC) FILTER (WHERE caminho IS NOT NULL))[1] AS caminho
           FROM ux_eventos WHERE ${wr} AND tipo = 'clique'`, p),
    query(`SELECT COALESCE(rotulo, alvo, '—') AS alvo, count(*)::int AS n, count(*) FILTER (WHERE morto)::int AS mortos, count(*) FILTER (WHERE raiva)::int AS raiva
           FROM ux_eventos WHERE ${wr} AND tipo = 'clique' GROUP BY 1 ORDER BY n DESC LIMIT 15`, p),
  ]);
  res.json({ rota, ...medidas.rows[0], pontos: pontos.rows.map((r) => ({ x: Number(r.xm), y: Number(r.y), camada: r.camada, n: r.n, mortos: r.mortos })), alvos: alvos.rows });
});

// o admin mestre liga ou desliga a coleta
router.patch('/coleta', async (req, res) => {
  if (!isMaster(req.user)) return res.status(403).json({ error: 'Só o admin mestre liga ou desliga a coleta.' });
  await settingsStore.setMany([['ux.coleta_desligada', req.body?.ligada ? 'false' : 'true']]);
  res.json({ ok: true, ligada: !!req.body?.ligada });
});

module.exports = router;
