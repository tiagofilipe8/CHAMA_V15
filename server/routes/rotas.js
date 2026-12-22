const express = require('express');
const { query, withTransaction, isPreview } = require('../db');
const { requireAuth, has, isMaster, entityIdsOf, locaisPermitidos } = require('../middleware/auth');
const notify = require('../services/notify');
const crypto = require('crypto');

// ---------------------------------------------------------------------
// Rotas da TI: o técnico planeja em que dia vai a quais locais.
//   - equipe (quem vê o painel): vê todas as rotas, monta, agenda, edita, começa, conclui e cancela
//   - gestor/usuário: vê as rotas que passam nos locais da empresa dele ("Visitas da TI")
//     e é avisado quando agendam ou mudam a rota
//   Situação: agendada -> em andamento (Começar rota) -> concluída (Concluir rota).
//   Rota de um dia que já passou e não foi concluída aparece como "não concluída" (calculado na tela).
//   Chamados da rota: todos os chamados abertos das paradas entram marcados; os que a pessoa desmarca na checklist
//   ficam em chamados_fora (não são atendidos nesta rota, nem os itens de pedido deles vão).
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const ehEquipe = (u) => has(u, 'dashboard.view') && (isMaster(u) || ['admin', 'moderator', 'technician'].includes(u.role));
const podeAgendar = (u) => isMaster(u) || (ehEquipe(u) && (has(u, 'ticket.work') || has(u, 'ticket.assign')));
const dono = (u, p) => isMaster(u) || (podeAgendar(u) && [p.created_by, p.technician_id].map(String).includes(String(u.id)));
const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dataBR = (d) => String(d).slice(0, 10).split('-').reverse().join('/');

// campos de uma rota (com as paradas); $1.. vêm de quem chama
const CAMPOS = `p.id, to_char(p.data, 'YYYY-MM-DD') AS data, p.nota, p.status, p.technician_id, p.created_by, p.created_at, p.itens_fora, p.itens_dentro, p.manut_fora, p.chamados_fora,
            p.started_at, p.concluded_at, p.fechada_em, t.name AS technician_name, c.name AS created_by_name,
            si.name AS started_by_name, co.name AS concluded_by_name,
            (SELECT COALESCE(json_agg(json_build_object('id', su.id, 'name', su.name, 'location_id', su.location_id, 'location_name', sl.name) ORDER BY su.name), '[]'::json)
               FROM users su LEFT JOIN locations sl ON sl.id = su.location_id WHERE su.id = ANY(p.setores)) AS setores,
            (SELECT json_agg(json_build_object('location_id', s.location_id, 'location_name', l.name, 'city', l.city, 'address', l.address,
                     'latitude', l.latitude, 'longitude', l.longitude, 'entity_id', l.entity_id, 'ordem', s.ordem) ORDER BY s.ordem)
               FROM route_plan_stops s JOIN locations l ON l.id = s.location_id WHERE s.plan_id = p.id) AS paradas`;
const JUNTA = `FROM route_plans p
     LEFT JOIN users t ON t.id = p.technician_id
     LEFT JOIN users c ON c.id = p.created_by
     LEFT JOIN users si ON si.id = p.started_by
     LEFT JOIN users co ON co.id = p.concluded_by`;
// chamados abertos e itens de pedido que ainda não chegaram nos locais da rota (para o cartão da agenda)
const CONTAS = `,
            (SELECT count(*)::int FROM tickets tk JOIN route_plan_stops s ON s.location_id = tk.location_id
               WHERE s.plan_id = p.id AND tk.status IN (1,2,3,4) AND NOT (tk.id = ANY(p.chamados_fora))) AS n_chamados,
            (SELECT COALESCE(sum(tm.quantity), 0)::int FROM ticket_materials tm JOIN tickets tk ON tk.id = tm.ticket_id
               JOIN route_plan_stops s ON s.location_id = COALESCE(tm.location_id, tk.location_id)
               WHERE s.plan_id = p.id AND tk.status IN (1,2,3) AND tm.status NOT IN ('entregue','cancelado')
                 AND NOT (tk.id = ANY(p.chamados_fora))) AS n_itens`;

async function carregar(id) {
  const { rows } = await query(`SELECT ${CAMPOS} ${JUNTA} WHERE p.id = $1`, [id]);
  return rows[0] || null;
}

// Rotas entre ?de= e ?ate= (padrão: de hoje até 60 dias)
// Rota que passou do dia sem ser concluída: o sistema fecha ("não concluída") e registra no histórico.
//   Roda quando alguém abre as rotas (não precisa de agendador). Dá para reagendar depois.
//   (04/12/2026) No máximo uma vez por minuto por dia: o contador do menu (/rotas/hoje) chama isto em todo navegador
//   aberto, e o UPDATE em cada chamada pesava no banco. Na prévia (cópia do banco) roda sempre.
let ultimaFechada = { dia: '', em: 0 };
async function fecharVencidas() {
  const dia = hojeSP();
  if (!isPreview() && ultimaFechada.dia === dia && Date.now() - ultimaFechada.em < 60000) return 0;
  if (!isPreview()) ultimaFechada = { dia, em: Date.now() };
  const { rows } = await query(`UPDATE route_plans SET status = 'nao_concluida', fechada_em = now()
     WHERE status IN ('agendada','em_andamento') AND data < $1::date
     RETURNING id, to_char(data, 'YYYY-MM-DD') AS data, started_at`, [hojeSP()]);
  for (const r of rows) {
    await query("INSERT INTO route_plan_eventos (plan_id, acao, detalhe) VALUES ($1, 'fechada', $2)",
      [r.id, `Não concluída: o dia ${dataBR(r.data)} passou sem concluir${r.started_at ? ' (a rota tinha começado)' : ''}. O sistema fechou a rota.`]);
  }
  return rows.length;
}

router.get('/', async (req, res) => {
  await fecharVencidas().catch(() => {});
  const hoje = hojeSP();
  const de = dataValida(req.query.de) ? req.query.de : hoje;
  const ate = dataValida(req.query.ate) ? req.query.ate : new Date(Date.parse(de) + 60 * 86400000).toISOString().slice(0, 10);
  const params = [de, ate];
  let filtro = '';
  const equipe = ehEquipe(req.user);
  if (!equipe) {
    const ents = entityIdsOf(req.user) || [];
    params.push(ents);
    filtro = `AND EXISTS (SELECT 1 FROM route_plan_stops s2 JOIN locations l2 ON l2.id = s2.location_id
                          WHERE s2.plan_id = p.id AND l2.entity_id::text = ANY($3::text[]))`;
  }
  const { rows } = await query(
    `SELECT ${CAMPOS}${equipe ? CONTAS : ''} ${JUNTA}
     WHERE p.data BETWEEN $1 AND $2 ${filtro}
     ORDER BY p.data, p.id`, params);
  // (21/12/2026) quem não é da equipe vê só as paradas (e as contas de setor) da sua empresa e, no perfil Usuário, dos seus locais
  let rotas = rows;
  if (!equipe) {
    const ents = (entityIdsOf(req.user) || []).map(String);
    const locais = locaisPermitidos(req.user);
    const vale = (s) => ents.includes(String(s.entity_id)) && (locais === null || locais.map(Number).includes(Number(s.location_id)));
    rotas = rows.map((r) => {
      const paradas = (r.paradas || []).filter(vale);
      const ids = new Set(paradas.map((s) => String(s.location_id)));
      return { ...r, paradas, setores: (r.setores || []).filter((s) => ids.has(String(s.location_id))) };
    }).filter((r) => r.paradas.length);
  }
  res.json({ de, ate, hoje, pode_agendar: podeAgendar(req.user), meu_id: req.user.id, meu_local: req.user.location_id || null, meus_locais: locaisPermitidos(req.user), rotas });
});

// Quantas rotas de hoje ainda não foram concluídas (contador do menu)
router.get('/hoje', async (req, res) => {
  if (!ehEquipe(req.user)) return res.json({ n: 0 });
  await fecharVencidas().catch(() => {});
  const { rows } = await query(`SELECT count(*)::int AS n FROM route_plans WHERE data = $1 AND status <> 'concluida'`, [hojeSP()]);
  res.json({ n: rows[0].n });
});

// Quem pode ir (técnicos e admin mestre)
// (14/12/2026) setores para a rota: as contas de setor ativas, com o local a que pertencem
router.get('/setores', async (req, res) => {
  if (!ehEquipe(req.user)) return res.status(403).json({ error: 'Acesso negado.' });
  const { rows } = await query(`SELECT u.id, u.name, u.location_id, l.name AS location_name, e.name AS entity_name
      FROM users u JOIN locations l ON l.id = u.location_id LEFT JOIN entities e ON e.id = l.entity_id
     WHERE u.active AND u.conta_setor AND l.active ORDER BY l.name, u.name`);
  res.json(rows);
});
router.get('/tecnicos', async (req, res) => {
  if (!ehEquipe(req.user)) return res.status(403).json({ error: 'Acesso negado.' });
  const { rows } = await query(`SELECT id, name FROM users WHERE active AND role IN ('technician','admin','moderator') ORDER BY (role = 'technician') DESC, name`);
  res.json(rows);
});

// Uma rota (página da rota)
router.get('/:id(\\d+)', async (req, res) => {
  if (!ehEquipe(req.user)) return res.status(403).json({ error: 'Só a equipe da TI abre as rotas.' });
  await fecharVencidas().catch(() => {});
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  const eventos = (await query(`SELECT e.acao, e.detalhe, e.created_at, u.name AS user_name FROM route_plan_eventos e
     LEFT JOIN users u ON u.id = e.user_id WHERE e.plan_id = $1 ORDER BY e.created_at, e.id`, [p.id])).rows;
  res.json({ ...p, eventos, hoje: hojeSP(), pode_agendar: podeAgendar(req.user), pode_editar: dono(req.user, p) });
});

// itens de pedido desmarcados no "O que levar" (ids de ticket_materials)
const lerItensFora = (v) => [...new Set((Array.isArray(v) ? v : []).map(String).filter((x) => /^\d+$/.test(x)))].slice(0, 500);

// Lê e confere { data, technician_id, nota, locais, itens_fora } (para agendar e para editar)
async function lerPlano(b, { dataAntiga } = {}) {
  if (!dataValida(b.data)) return { error: 'Escolha o dia da rota.' };
  if (b.data < hojeSP() && b.data !== dataAntiga) return { error: 'O dia da rota não pode ser no passado.' };
  const locais = [...new Set((Array.isArray(b.locais) ? b.locais : []).map(String).filter((x) => /^\d+$/.test(x)))];
  if (!locais.length) return { error: 'Escolha pelo menos um local.' };
  const achados = (await query('SELECT id, name, entity_id FROM locations WHERE id::text = ANY($1::text[])', [locais])).rows;
  if (achados.length !== locais.length) return { error: 'Algum local não existe.' };
  let tecnico = null;
  if (b.technician_id) {
    tecnico = (await query(`SELECT id, name FROM users WHERE id = $1 AND active AND role IN ('technician','admin','moderator')`, [b.technician_id])).rows[0];
    if (!tecnico) return { error: 'Técnico inválido.' };
  }
  // (14/12/2026) setores: o local de cada setor entra na rota (no fim, se ainda não estiver)
  const idsSetor = [...new Set((Array.isArray(b.setores) ? b.setores : []).map(String).filter((x) => /^\d+$/.test(x)))].slice(0, 30);
  const setores = idsSetor.length ? (await query(`SELECT u.id, u.location_id, l.name AS location_name FROM users u JOIN locations l ON l.id = u.location_id
      WHERE u.id::text = ANY($1::text[]) AND u.conta_setor`, [idsSetor])).rows : [];
  if (setores.length !== idsSetor.length) return { error: 'Algum setor não existe mais.' };
  for (const st of setores) {
    if (!locais.includes(String(st.location_id))) { locais.push(String(st.location_id)); achados.push({ id: st.location_id, name: st.location_name }); }
  }
  const nomes = locais.map((id) => achados.find((l) => String(l.id) === id).name);
  return { data: b.data, locais, nomes, tecnico, setores: setores.map((x) => x.id), nota: String(b.nota || '').trim().slice(0, 500) || null, itensFora: lerItensFora(b.itens_fora), itensDentro: lerItensFora(b.itens_dentro),
    manutFora: lerItensFora(b.manut_fora), chamadosFora: lerItensFora(b.chamados_fora) };
}

// grava as paradas e põe a previsão dos pedidos desses locais no dia da rota
async function gravarParadas(q, planoId, v) {
  await q('DELETE FROM route_plan_stops WHERE plan_id = $1', [planoId]);
  for (let i = 0; i < v.locais.length; i += 1) {
    await q('INSERT INTO route_plan_stops (plan_id, location_id, ordem) VALUES ($1, $2, $3)', [planoId, v.locais[i], i + 1]);
  }
  await q(`UPDATE ticket_materials tm SET previsao = $1
           FROM tickets t WHERE t.id = tm.ticket_id AND COALESCE(tm.location_id, t.location_id) = ANY($2::bigint[])
             AND tm.status NOT IN ('entregue','cancelado') AND t.status NOT IN (5,6,7)
             AND (tm.previsao IS NULL OR tm.previsao > $1 OR tm.previsao < CURRENT_DATE)`, [v.data, v.locais]);
}

// avisa quem é dos locais (e o técnico escolhido)
async function avisar(req, planoId, v, locais, titulo) {
  const chamadosFora = (v.chamadosFora || []).map(String);
  const pessoas = await query(
    `SELECT DISTINCT u.id, l.name AS local FROM users u JOIN locations l ON l.id = u.location_id
     WHERE u.active AND u.location_id::text = ANY($1::text[]) AND u.id <> $2`, [locais, req.user.id]);
  for (const p of pessoas.rows) {
    await notify.createInApp(p.id, `${titulo}: ${dataBR(v.data)}`,
      `${p.local}${v.tecnico ? ` · técnico: ${v.tecnico.name}` : ''}${v.nota ? ` · ${v.nota}` : ''}`, null, '#/visitas').catch(() => {});
  }
  // quem abriu chamado ainda aberto nesses locais e não é do local (ex.: o usuário do SGO, alguém de outro posto):
  //   um aviso por chamado, com o número, para acompanhar a visita pelo chamado
  const jaAvisados = new Set(pessoas.rows.map((p) => String(p.id)));
  const chamados = await query(
    `SELECT t.id, t.requester_id, l.name AS local FROM tickets t JOIN locations l ON l.id = t.location_id
     WHERE t.location_id::text = ANY($1::text[]) AND t.status NOT IN (5,6,7) AND t.requester_id IS NOT NULL AND t.requester_id <> $2
     ORDER BY t.id`, [locais, req.user.id]);
  for (const c of chamados.rows) {
    if (jaAvisados.has(String(c.requester_id))) continue;
    if (chamadosFora.includes(String(c.id))) continue; // chamado que não vai ser atendido nesta rota
    await notify.createInApp(c.requester_id, `${titulo.replace('o seu local', 'o local do chamado')}: ${dataBR(v.data)}`,
      `${c.local}${v.tecnico ? ` · técnico: ${v.tecnico.name}` : ''}${v.nota ? ` · ${v.nota}` : ''}`, c.id, `#/tickets/${c.id}`, 'visita').catch(() => {});
  }
}

// Agendar: { data, technician_id, nota, locais: [ids na ordem de visita] }
router.post('/', async (req, res) => {
  if (!podeAgendar(req.user)) return res.status(403).json({ error: 'Seu perfil não pode agendar rotas.' });
  const v = await lerPlano(req.body || {});
  if (v.error) return res.status(422).json({ error: v.error });
  const plano = await withTransaction(async (q) => {
    const { rows } = await q(`INSERT INTO route_plans (data, technician_id, nota, created_by, itens_fora, manut_fora, chamados_fora, itens_dentro, setores)
       VALUES ($1, $2, $3, $4, $5::bigint[], $6::bigint[], $7::bigint[], $8::bigint[], $9::bigint[]) RETURNING id`,
      [v.data, v.tecnico ? v.tecnico.id : null, v.nota, req.user.id, v.itensFora, v.manutFora, v.chamadosFora, v.itensDentro, v.setores]);
    await gravarParadas(q, rows[0].id, v);
    return rows[0];
  });
  await avisar(req, plano.id, v, v.locais, 'Rota da TI agendada para o seu local');
  if (v.tecnico && String(v.tecnico.id) !== String(req.user.id)) {
    await notify.createInApp(v.tecnico.id, `Você tem uma rota em ${dataBR(v.data)}`, v.nomes.join(' → '), null, `#/rotas/${plano.id}`).catch(() => {});
  }
  res.status(201).json({ id: plano.id });
});

// Editar: dia, técnico, observação e paradas (quem agendou, o técnico da rota ou o admin mestre)
router.put('/:id(\\d+)', async (req, res) => {
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (!dono(req.user, p)) return res.status(403).json({ error: 'Só quem agendou, o técnico da rota ou o admin mestre editam.' });
  if (p.status === 'concluida') return res.status(422).json({ error: 'Essa rota já foi concluída.' });
  if (p.status === 'nao_concluida') return res.status(422).json({ error: 'Essa rota não foi concluída e está fechada. Reagende para outro dia primeiro.' });
  const v = await lerPlano(req.body || {}, { dataAntiga: p.data });
  if (v.error) return res.status(422).json({ error: v.error });
  await withTransaction(async (q) => {
    await q('UPDATE route_plans SET data = $2, technician_id = $3, nota = $4, itens_fora = $5::bigint[], manut_fora = $6::bigint[], chamados_fora = $7::bigint[], itens_dentro = $8::bigint[], setores = $9::bigint[] WHERE id = $1',
      [p.id, v.data, v.tecnico ? v.tecnico.id : null, v.nota, v.itensFora, v.manutFora, v.chamadosFora, v.itensDentro, v.setores]);
    await gravarParadas(q, p.id, v);
  });
  // avisa: todos os locais se o dia mudou; senão, só os locais que entraram agora
  const antes = (p.paradas || []).map((s) => String(s.location_id));
  const novos = v.data !== p.data ? v.locais : v.locais.filter((id) => !antes.includes(id));
  if (novos.length) await avisar(req, p.id, v, novos, v.data !== p.data ? 'A rota da TI para o seu local mudou de dia' : 'Rota da TI agendada para o seu local');
  if (v.tecnico && String(v.tecnico.id) !== String(req.user.id) && String(v.tecnico.id) !== String(p.technician_id || '')) {
    await notify.createInApp(v.tecnico.id, `Você tem uma rota em ${dataBR(v.data)}`, v.nomes.join(' → '), null, `#/rotas/${p.id}`).catch(() => {});
  }
  res.json({ ok: true });
});

// Só o "O que levar" e a checklist de chamados (marcar/desmarcar na página da rota): { itens_fora, manut_fora, chamados_fora }
router.put('/:id(\\d+)/itens', async (req, res) => {
  if (!podeAgendar(req.user)) return res.status(403).json({ error: 'Seu perfil não mexe nas rotas.' });
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (p.status === 'concluida') return res.status(422).json({ error: 'Essa rota já foi concluída.' });
  const b = req.body || {};
  await query('UPDATE route_plans SET itens_fora = $2::bigint[], manut_fora = $3::bigint[], chamados_fora = $4::bigint[], itens_dentro = $5::bigint[] WHERE id = $1',
    [p.id, lerItensFora(b.itens_fora), b.manut_fora !== undefined ? lerItensFora(b.manut_fora) : (p.manut_fora || []).map(String),
      b.chamados_fora !== undefined ? lerItensFora(b.chamados_fora) : (p.chamados_fora || []).map(String),
      b.itens_dentro !== undefined ? lerItensFora(b.itens_dentro) : (p.itens_dentro || []).map(String)]);
  res.json({ ok: true });
});

// Começar a rota (no dia, ou atrasada): "em andamento"
router.post('/:id(\\d+)/comecar', async (req, res) => {
  if (!podeAgendar(req.user)) return res.status(403).json({ error: 'Seu perfil não pode começar rotas.' });
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (p.status !== 'agendada') return res.status(422).json({ error: p.status === 'concluida' ? 'Essa rota já foi concluída.' : 'Essa rota já começou.' });
  if (p.data > hojeSP()) return res.status(422).json({ error: `Essa rota é para ${dataBR(p.data)}. Para sair hoje, mude o dia em Editar.` });
  await query(`UPDATE route_plans SET status = 'em_andamento', started_at = now(), started_by = $2 WHERE id = $1`, [p.id, req.user.id]);
  await avisarOQueNaoVai(p, req.user).catch(() => {});
  res.json({ ok: true });
});

// Ao começar a rota: o gestor da empresa de cada parada fica sabendo o que NÃO vai nesta rota e por quê
//   (pedido que ainda não chegou na ORCIM, item ainda em conserto, pedido ou manutenção desmarcados, chamado desmarcado)
const SIT_PEDIDO = {
  solicitado: 'ainda está Pedido (a TI ainda não separou nem comprou)', comprado: 'ainda está aguardando chegar na ORCIM',
  chegou: 'está separado na ORCIM, mas não vai nesta rota',
};
const SIT_MANUT = {
  pedida: 'a TI ainda não vai buscar nesta rota', retirada: 'ainda está em manutenção (retirado pela TI)',
  em_conserto: 'ainda está em manutenção (em conserto)', pronta: 'já foi consertado, mas não volta nesta rota',
};
async function avisarOQueNaoVai(p, user) {
  const locais = (p.paradas || []).map((s) => String(s.location_id));
  if (!locais.length) return;
  // pedidos de material dos chamados abertos das paradas que não saíram (os marcados já estão "a caminho")
  const mats = (await query(
    `SELECT tm.name, tm.quantity, tm.unit, tm.status, tk.id AS ticket_id, COALESCE(tm.location_id, tk.location_id) AS location_id
     FROM ticket_materials tm JOIN tickets tk ON tk.id = tm.ticket_id
     WHERE COALESCE(tm.location_id, tk.location_id)::text = ANY($1::text[]) AND tk.status NOT IN (5,6,7)
       AND tm.status IN ('solicitado','comprado','chegou')`, [locais])).rows;
  // manutenções abertas das paradas: as que ainda estão no conserto e as desmarcadas (buscar ou devolver)
  const fora = (p.manut_fora || []).map(String);
  // chamados abertos das paradas que a pessoa desmarcou na checklist: ficam para outra visita
  const chsFora = (p.chamados_fora || []).length ? (await query(
    `SELECT id, title, location_id FROM tickets WHERE id = ANY($1::bigint[]) AND status NOT IN (5,6,7) AND location_id::text = ANY($2::text[])`,
    [p.chamados_fora, locais])).rows : [];
  const mans = !(await require('../services/inventario').ligado()) ? [] : (await query(
    `SELECT m.id, m.status, m.location_id, a.name, a.asset_tag FROM manutencoes m JOIN assets a ON a.id = m.asset_id
     WHERE m.location_id::text = ANY($1::text[]) AND m.status IN ('pedida','retirada','em_conserto','pronta')`, [locais])).rows
    .filter((m) => ['retirada', 'em_conserto'].includes(m.status) || fora.includes(String(m.id)));
  if (!mats.length && !mans.length && !chsFora.length) return;
  const nomes = new Map((p.paradas || []).map((s) => [String(s.location_id), s]));
  for (const loc of locais) {
    const linhas = [
      ...chsFora.filter((x) => String(x.location_id) === loc).map((x) => `Chamado #${x.id} (${x.title}): fica para outra visita`),
      ...mats.filter((x) => String(x.location_id) === loc).map((x) => `${x.quantity} ${x.unit || 'un'} ${x.name} (#${x.ticket_id}): ${SIT_PEDIDO[x.status]}`),
      ...mans.filter((x) => String(x.location_id) === loc).map((x) => `${x.name}${x.asset_tag ? ` (${x.asset_tag})` : ''}: ${SIT_MANUT[x.status]}`),
    ];
    if (!linhas.length) continue;
    const parada = nomes.get(loc);
    const gestores = (await query(
      `SELECT u.id FROM users u WHERE u.active AND u.role = 'client' AND u.client_level = 2 AND u.id <> $2
         AND (u.entity_id = $1 OR EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id AND ue.entity_id = $1))`, [parada.entity_id, user.id])).rows;
    const temManut = mans.some((x) => String(x.location_id) === loc);
    for (const g of gestores) {
      await notify.createInApp(g.id, `Rota da TI em ${parada.location_name}: o que ainda não vai hoje`,
        linhas.join(' · ').slice(0, 900), null, temManut ? '#/inventario-teste/manutencao' : '#/pedidos').catch(() => {});
    }
  }
}

// Concluir a rota (fim do dia)
router.post('/:id(\\d+)/concluir', async (req, res) => {
  if (!podeAgendar(req.user)) return res.status(403).json({ error: 'Seu perfil não pode concluir rotas.' });
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (p.status === 'concluida') return res.status(422).json({ error: 'Essa rota já foi concluída.' });
  if (p.data > hojeSP()) return res.status(422).json({ error: 'Só dá para concluir no dia da rota ou depois.' });
  await query(`UPDATE route_plans SET status = 'concluida', concluded_at = now(), concluded_by = $2,
                 started_at = COALESCE(started_at, now()), started_by = COALESCE(started_by, $2) WHERE id = $1`, [p.id, req.user.id]);
  if (p.status === 'nao_concluida') {
    await query("INSERT INTO route_plan_eventos (plan_id, user_id, acao, detalhe) VALUES ($1, $2, 'concluida', $3)", [p.id, req.user.id, `Concluída depois de fechada, por ${req.user.name}.`]);
  }
  res.json({ ok: true });
});

// Reagendar uma rota não concluída (fechada pelo sistema): { data } — volta a ser "agendada" no novo dia,
//   avisa quem é dos locais e fica no histórico. Quem agendou, o técnico da rota ou o admin mestre.
router.post('/:id(\\d+)/reagendar', async (req, res) => {
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (!dono(req.user, p)) return res.status(403).json({ error: 'Só quem agendou, o técnico da rota ou o admin mestre reagendam.' });
  if (p.status !== 'nao_concluida') return res.status(422).json({ error: 'Só a rota não concluída é reagendada. Para mudar o dia de uma rota agendada, use Editar.' });
  const data = String(req.body?.data || '');
  if (!dataValida(data) || data < hojeSP()) return res.status(422).json({ error: 'Escolha um dia de hoje em diante.' });
  await withTransaction(async (q) => {
    await q(`UPDATE route_plans SET status = 'agendada', data = $2, fechada_em = NULL, started_at = NULL, started_by = NULL WHERE id = $1`, [p.id, data]);
    await q("INSERT INTO route_plan_eventos (plan_id, user_id, acao, detalhe) VALUES ($1, $2, 'reagendada', $3)",
      [p.id, req.user.id, `Reagendada de ${dataBR(p.data)} para ${dataBR(data)} por ${req.user.name}.`]);
  });
  const locais = (p.paradas || []).map((s) => String(s.location_id));
  if (locais.length) await avisar(req, p.id, { data, tecnico: p.technician_id ? { id: p.technician_id, name: p.technician_name } : null, nota: p.nota }, locais, 'A rota da TI para o seu local foi reagendada');
  if (p.technician_id && String(p.technician_id) !== String(req.user.id)) {
    await notify.createInApp(p.technician_id, `Rota reagendada para ${dataBR(data)}`, (p.paradas || []).map((s) => s.location_name).join(' → '), null, `#/rotas/${p.id}`).catch(() => {});
  }
  res.json({ ok: true });
});

// Reabrir (concluiu por engano): volta para "em andamento"
router.post('/:id(\\d+)/reabrir', async (req, res) => {
  if (!podeAgendar(req.user)) return res.status(403).json({ error: 'Seu perfil não pode mexer nas rotas.' });
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (p.status !== 'concluida') return res.status(422).json({ error: 'Essa rota não está concluída.' });
  await query(`UPDATE route_plans SET status = 'em_andamento', concluded_at = NULL, concluded_by = NULL WHERE id = $1`, [p.id]);
  res.json({ ok: true });
});

// Cancelar (quem agendou, o técnico da rota ou o admin mestre); rota concluída fica no histórico
router.delete('/:id(\\d+)', async (req, res) => {
  const p = await carregar(req.params.id);
  if (!p) return res.status(404).json({ error: 'Rota não encontrada.' });
  if (!dono(req.user, p)) return res.status(403).json({ error: 'Só quem agendou, o técnico da rota ou o admin mestre cancelam.' });
  if (p.status === 'concluida') return res.status(422).json({ error: 'Rota concluída fica no histórico e não pode ser cancelada.' });
  await query('DELETE FROM route_plans WHERE id = $1', [p.id]);
  // quem é dos locais tinha sido avisado da visita: avisa que não vai mais (só rota de hoje em diante)
  if (p.data >= hojeSP()) {
    const locais = (p.paradas || []).map((s) => String(s.location_id));
    if (locais.length) await avisar(req, p.id, { data: p.data, tecnico: null, nota: null }, locais, 'A rota da TI para o seu local foi cancelada');
  }
  res.json({ ok: true });
});

// Traçado pelas ruas (OSRM público, sem chave), guardado por sequência de pontos: a mesma sequência não é pedida de novo.
//   { pontos: [[lat, lng], ...] } (2 a 25): só locais e a Base da ORCIM; a localização do técnico não sai daqui (a tela desenha esse trecho reto).
//   Responde { geometria: [[lat, lng]...], distancia_m, duracao_s, trechos: [{ distancia_m, duracao_s }], guardado }; 503 se o serviço não responder.
let ultimoOsrm = 0;
const r5 = (v) => Math.round(v * 1e5) / 1e5;
router.post('/tracado', async (req, res) => {
  if (!ehEquipe(req.user)) return res.status(403).json({ error: 'Só a equipe da TI.' });
  const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v)); // vazio não vira 0,0
  const pts = (Array.isArray(req.body?.pontos) ? req.body.pontos : []).map((p) => [num(p && p[0]), num(p && p[1])])
    .filter(([la, ln]) => Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180).map(([la, ln]) => [r5(la), r5(ln)]);
  if (pts.length < 2 || pts.length > 25) return res.status(422).json({ error: 'Mande de 2 a 25 pontos.' });
  const chave = crypto.createHash('sha1').update(pts.map((p) => p.join(',')).join(';')).digest('hex');
  const g = (await query('SELECT geometria, distancia_m, duracao_s, trechos FROM rota_tracados WHERE chave = $1', [chave])).rows[0];
  if (g) return res.json({ geometria: g.geometria, distancia_m: Number(g.distancia_m), duracao_s: Number(g.duracao_s), trechos: g.trechos, guardado: true });
  // o servidor de demonstração do OSRM pede no máximo 1 pedido por segundo
  const espera = Math.max(0, ultimoOsrm + 1100 - Date.now());
  ultimoOsrm = Date.now() + espera;
  if (espera) await new Promise((r) => setTimeout(r, espera));
  let j = null;
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${pts.map(([la, ln]) => `${ln},${la}`).join(';')}?overview=full&geometries=geojson&steps=false`;
    const r = await fetch(url, { headers: { 'User-Agent': 'CentralDeServicos-rotas/1.0' }, signal: AbortSignal.timeout(12000) });
    j = await r.json();
  } catch { return res.status(503).json({ error: 'O serviço de rotas não respondeu agora.' }); }
  const rota = j && j.code === 'Ok' && Array.isArray(j.routes) && j.routes[0];
  if (!rota || !rota.geometry) return res.status(503).json({ error: 'O serviço de rotas não achou o caminho.' });
  const geometria = rota.geometry.coordinates.map(([ln, la]) => [r5(la), r5(ln)]);
  const trechos = (rota.legs || []).map((l) => ({ distancia_m: Math.round(l.distance), duracao_s: Math.round(l.duration) }));
  const out = { geometria, distancia_m: Math.round(rota.distance), duracao_s: Math.round(rota.duration), trechos };
  await query(`INSERT INTO rota_tracados (chave, pontos, geometria, distancia_m, duracao_s, trechos) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (chave) DO NOTHING`,
    [chave, JSON.stringify(pts), JSON.stringify(geometria), out.distancia_m, out.duracao_s, JSON.stringify(trechos)]);
  res.json({ ...out, guardado: false });
});

module.exports = router;
