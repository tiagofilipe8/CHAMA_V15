const express = require('express');
const { query } = require('../db');
const { requireAuth, ehEquipeOrcim, isMaster, isClient, isManager, ehUsuarioDoLocal } = require('../middleware/auth');
const settingsStore = require('../services/settingsStore');

// ---------------------------------------------------------------------
// Painel de UX (16/12/2026): onde as pessoas clicam, quanto tempo ficam em cada tela e os erros que aparecem para elas.
//   Anônimo: não guarda quem clicou nem o que foi digitado; só o tipo de perfil (ORCIM, Gestor, Pessoa, Local, Setor),
//   se é celular ou computador, a tela, o ponto do clique e o rótulo do botão (números longos e e-mails viram # e @).
//   (16/12/2026) Fica guardado sem prazo: a equipe da ORCIM exporta (CSV) e o admin mestre apaga. Quem vê o painel: a equipe da ORCIM.
//   O admin mestre liga e desliga a coleta. Cada clique tem a largura da janela e o zoom do navegador (80%, 100%...).
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const TIPOS = ['clique', 'visita', 'erro'];
const CAMADAS = ['tela', 'fixo', 'janela'];
const perfilDe = (u) => (ehEquipeOrcim(u) ? 'ORCIM' : !isClient(u) ? 'Outro'
  : (u.conta_setor && u.location_id) ? 'Setor' : ehUsuarioDoLocal(u) ? 'Local' : isManager(u) ? 'Gestor' : 'Pessoa');
const texto = (v, n) => String(v ?? '').replace(/\s+/g, ' ').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '@').replace(/\d{3,}/g, '#').trim().slice(0, n) || null;
// a tela e, quando tem, a aba (Meus pedidos > Entrega e Manutenção, Abertos por mim...)
const rotaOk = (v) => { const s = String(v || '').slice(0, 120); return /^#\/[\w\-/:]*(\?aba=[\w-]{1,30})?$/.test(s) ? s : null; };
const zoomOk = (v) => { const z = Number(v); return Number.isFinite(z) && z >= 0.25 && z <= 5 ? Math.round(z * 100) / 100 : null; };
const inteiro = (v, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
const dias = (v) => (v === 'tudo' ? 36500 : Math.min(Math.max(parseInt(v, 10) || 30, 1), 36500));
const soEquipe = (req, res, next) => (ehEquipeOrcim(req.user) ? next() : res.status(403).json({ error: 'Só a equipe da ORCIM vê o Painel de UX.' }));
const coletaLigada = async () => !(await settingsStore.get('ux.coleta_desligada'));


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
      !!e.morto, !!e.raiva, inteiro(e.ms, 30 * 60 * 1000), texto(e.detalhe, 160), zoomOk(e.zoom)];
    valores.push(`(${linha.map((v) => { params.push(v); return `$${params.length}`; }).join(', ')})`);
  }
  if (valores.length) {
    await query(`INSERT INTO ux_eventos (tipo, rota, caminho, perfil, dispositivo, vw, vh, dh, x, y, camada, alvo, rotulo, morto, raiva, ms, detalhe, zoom)
      VALUES ${valores.join(', ')}`, params);
  }
  res.json({ ok: true, gravados: valores.length });
});

// filtros comuns: período, celular/computador e perfil
function filtro(req) {
  const p = [dias(req.query.dias)];
  // o próprio Painel de UX não conta (quem olha o painel não é o uso do sistema)
  let w = "criado_em >= now() - make_interval(days => $1::int) AND rota NOT LIKE '#/sistema/ux%'";
  if (['celular', 'computador'].includes(req.query.dispositivo)) { p.push(req.query.dispositivo); w += ` AND dispositivo = $${p.length}`; }
  if (['ORCIM', 'Gestor', 'Pessoa', 'Local', 'Setor'].includes(req.query.perfil)) { p.push(req.query.perfil); w += ` AND perfil = $${p.length}`; }
  else if (req.query.perfil === 'Empresa') w += " AND perfil IN ('Gestor', 'Pessoa', 'Local', 'Setor')";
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
    query("SELECT min(criado_em) AS desde, count(*)::int AS eventos, pg_total_relation_size('ux_eventos')::bigint AS bytes FROM ux_eventos"),
  ]);
  res.json({
    totais: tot.rows[0], telas: telas.rows, erros: erros.rows, alvos: alvos.rows, dispositivos: disp.rows, perfis: perf.rows,
    coleta: { ligada: await coletaLigada(), desde: inicio.rows[0].desde, eventos: inicio.rows[0].eventos, bytes: Number(inicio.rows[0].bytes), pode_mudar: isMaster(req.user), pode_apagar: isMaster(req.user) },
  });
});

// mapa de calor de uma tela, num aparelho (computador ou celular) e numa largura de janela (com o zoom de cada um: em 80% a janela
//   "fica" mais larga, então cada largura tem o seu mapa). Volta as larguras que existem, os cliques em quadradinhos e os mais clicados.
router.get('/mapa', soEquipe, async (req, res) => {
  const rota = rotaOk(req.query.rota);
  if (!rota) return res.status(422).json({ error: 'Escolha a tela.' });
  const disp = req.query.dispositivo === 'celular' ? 'celular' : 'computador';
  const { p, w } = filtro({ query: { ...req.query, dispositivo: disp } });
  p.push(rota); const wr = `${w} AND rota = $${p.length}`;
  // cada grupo (de 10 em 10 px) leva o nome da largura mais comum dele (1366, não 1370)
  const larguras = (await query(`SELECT (mode() WITHIN GROUP (ORDER BY vw))::int AS vw, count(*)::int AS n, round(avg(zoom)::numeric, 2)::float AS zoom,
      percentile_disc(0.5) WITHIN GROUP (ORDER BY vh) AS vh FROM ux_eventos WHERE ${wr} AND tipo = 'clique' AND vw > 0 GROUP BY round(vw / 10.0) ORDER BY n DESC LIMIT 10`, p)).rows;
  const pedida = parseInt(req.query.vw, 10);
  // ?exato=1 (o mapa em cima da própria tela): a largura da janela de quem está vendo, mesmo que ainda não tenha cliques nela
  const exato = req.query.exato === '1' && pedida > 0;
  const alvo = larguras.find((l) => l.vw === pedida) || (exato ? null : larguras[0]) || null;
  const base = exato ? pedida : alvo ? alvo.vw : (disp === 'celular' ? 390 : 1366);
  const p2 = [...p, Math.round(base * 0.96), Math.round(base * 1.04)]; const wl = `${wr} AND vw BETWEEN $${p2.length - 1} AND $${p2.length}`;
  const [pontos, medidas, alvos] = await Promise.all([
    query(`SELECT round(x * 1000.0 / NULLIF(vw, 0) / 4) * 4 AS xm, round(y / 8.0) * 8 AS y, camada, count(*)::int AS n, count(*) FILTER (WHERE morto)::int AS mortos
           FROM ux_eventos WHERE ${wl} AND tipo = 'clique' AND camada IN ('tela', 'fixo') AND x IS NOT NULL AND y IS NOT NULL
           GROUP BY 1, 2, 3 ORDER BY n DESC LIMIT 4000`, p2),
    query(`SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY vh) AS vh, percentile_disc(0.5) WITHIN GROUP (ORDER BY dh) AS dh,
             count(*) FILTER (WHERE camada = 'janela')::int AS em_janelas, count(*)::int AS cliques, count(*) FILTER (WHERE morto)::int AS mortos,
             (array_agg(caminho ORDER BY criado_em DESC) FILTER (WHERE caminho IS NOT NULL))[1] AS caminho
           FROM ux_eventos WHERE ${wl} AND tipo = 'clique'`, p2),
    query(`SELECT COALESCE(rotulo, alvo, '—') AS alvo, count(*)::int AS n, count(*) FILTER (WHERE morto)::int AS mortos, count(*) FILTER (WHERE raiva)::int AS raiva
           FROM ux_eventos WHERE ${wl} AND tipo = 'clique' GROUP BY 1 ORDER BY n DESC LIMIT 12`, p2),
  ]);
  const visitas = (await query(`SELECT count(*)::int AS n, round(avg(ms) / 1000.0)::int AS tempo_medio_s FROM ux_eventos WHERE ${wr} AND tipo = 'visita'`, p)).rows[0];
  res.json({ rota, dispositivo: disp, vw: base, zoom: alvo ? alvo.zoom : null, larguras, visitas, ...medidas.rows[0],
    pontos: pontos.rows.map((r) => ({ x: Number(r.xm), y: Number(r.y), camada: r.camada, n: r.n, mortos: r.mortos })), alvos: alvos.rows });
});

// (16/12/2026) exportar os eventos (CSV, separado por ponto e vírgula, para abrir no Excel): o período escolhido ou tudo
router.get('/exportar', soEquipe, async (req, res) => {
  const dataOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const de = dataOk(req.query.de); const ate = dataOk(req.query.ate);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="painel-ux-${new Date().toISOString().slice(0, 10)}.csv"`);
  const COLS = ['criado_em', 'tipo', 'rota', 'perfil', 'dispositivo', 'vw', 'vh', 'zoom', 'x', 'y', 'camada', 'rotulo', 'alvo', 'morto', 'raiva', 'ms', 'detalhe'];
  const cel = (v) => { if (v === null || v === undefined) return ''; const t = v instanceof Date ? v.toISOString() : String(v); return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  res.write('\ufeff' + COLS.join(';') + '\n');
  let ultimo = 0;
  for (;;) {
    const params = [ultimo]; let w = 'id > $1';
    if (de) { params.push(de); w += ` AND criado_em >= $${params.length}::date`; }
    if (ate) { params.push(ate); w += ` AND criado_em < ($${params.length}::date + 1)`; }
    const { rows } = await query(`SELECT id, ${COLS.join(', ')} FROM ux_eventos WHERE ${w} ORDER BY id LIMIT 20000`, params);
    if (!rows.length) break;
    res.write(rows.map((r) => COLS.map((c) => cel(r[c])).join(';')).join('\n') + '\n');
    ultimo = rows[rows.length - 1].id;
  }
  res.end();
});

// (16/12/2026) apagar: só o admin mestre. ?antes_de=AAAA-MM-DD (o que é de antes desse dia) ou ?tudo=1. GET /apagar/conta mostra quantos
const filtroApagar = (q) => (q.tudo === '1' ? { w: 'TRUE', p: [] } : /^\d{4}-\d{2}-\d{2}$/.test(String(q.antes_de || '')) ? { w: 'criado_em < $1::date', p: [q.antes_de] } : null);
router.get('/apagar/conta', soEquipe, async (req, res) => {
  const f = filtroApagar(req.query); if (!f) return res.status(422).json({ error: 'Escolha a data ou "tudo".' });
  res.json({ n: (await query(`SELECT count(*)::int AS n FROM ux_eventos WHERE ${f.w}`, f.p)).rows[0].n });
});
router.delete('/eventos', async (req, res) => {
  if (!isMaster(req.user)) return res.status(403).json({ error: 'Só o admin mestre apaga os dados do Painel de UX.' });
  const f = filtroApagar(req.query); if (!f) return res.status(422).json({ error: 'Escolha a data ou "tudo".' });
  const r = await query(`DELETE FROM ux_eventos WHERE ${f.w}`, f.p);
  console.log(`[ux] ${req.user.name || req.user.id} apagou ${r.rowCount} eventos do Painel de UX (${req.query.tudo === '1' ? 'tudo' : `antes de ${req.query.antes_de}`})`);
  res.json({ ok: true, apagados: r.rowCount });
});

// o admin mestre liga ou desliga a coleta
router.patch('/coleta', async (req, res) => {
  if (!isMaster(req.user)) return res.status(403).json({ error: 'Só o admin mestre liga ou desliga a coleta.' });
  await settingsStore.setMany([['ux.coleta_desligada', req.body?.ligada ? 'false' : 'true']]);
  res.json({ ok: true, ligada: !!req.body?.ligada });
});

module.exports = router;
