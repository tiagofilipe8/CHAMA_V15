const express = require('express');
const { query } = require('../db');
const { requireAuth, scopeConditions, has, entityIdsOf, ehEquipeOrcim } = require('../middleware/auth');
const avulsa = require('../services/entregaAvulsa');
const inventario = require('../services/inventario');

// ---------------------------------------------------------------------
// Relatórios para exportar em PDF (Atendimento > Relatórios em PDF)
//   GET /api/relatorios?de=2026-11-01&ate=2026-11-30&agrupar=mes&entity_id=&location_id=&secoes=a,b,c
//   O PDF é montado na tela (public/js/views/relatorios.js) e salvo pelo "Salvar como PDF" do navegador.
//   Cada seção só vem para quem tem a permissão dela:
//     - tudo precisa de dashboard.view
//     - notas dos postos e causas de fechamento: ticket.rating
//     - valores em dinheiro: values.view (só o Administrador Mestre, desde 23/12/2026)
//     - inventário e Estoque de T.I.: stock.report
//     - entregas com comprovante (23/12/2026): a equipe da ORCIM e o Gestor, só da empresa dele; o valor é só do Administrador Mestre
//     - ocorrências (23/12/2026): só a equipe da ORCIM, porque traz o nome de quem causou
//   (07/12/2026) Autoatendimento e pedidos junto: o checklist "Antes de abrir" (quem resolveu sem abrir chamado, por
//     categoria e por pessoa, os passos com "Não consegui" e por que pularam), os pedidos incluídos em outros chamados
//     (materiais e manutenção na abertura; itens que a TI adicionou depois), as manutenções com equipamento reserva e os
//     observadores.
//   Itens da ORCIM (sem empresa) ficam fora, como nas outras telas das empresas.
// ---------------------------------------------------------------------
const router = express.Router();
router.use(requireAuth);

const SECOES = [
  'abertos', 'fechados', 'fluxo', 'razoes', 'atraso', 'paradas',
  'req_posto', 'comprados', 'entregues', 'pendentes',
  'estrelas', 'problemas', 'custos',
  'inv_ativo', 'inv_periodo', 'estoque',
  'antes_abrir', 'incluidos', 'reserva', 'observadores',
  'ocorrencias',
  'comprovantes',
];

const UN = "(CASE WHEN a.controle = 'quantidade' THEN a.quantity ELSE 1 END)";
const dataOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
// (21/12/2026) "hoje" no horário de Brasília: em UTC, o relatório aberto depois das 21h pegava o dia seguinte (vazio)
const hojeISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

function lerPeriodo(q) {
  const ate = dataOk(q.ate) ? q.ate : hojeISO();
  let de = dataOk(q.de) ? q.de : `${ate.slice(0, 7)}-01`;
  if (de > ate) de = ate;
  const dias = Math.round((Date.parse(ate) - Date.parse(de)) / 86400000) + 1;
  // agrupar os gráficos: semana, mês ou ano (sem escolha: pelo tamanho do período)
  let agrupar = ['semana', 'mes', 'ano'].includes(q.agrupar) ? q.agrupar : null;
  if (!agrupar) agrupar = dias <= 62 ? 'semana' : dias <= 800 ? 'mes' : 'ano';
  return { de, ate, dias, agrupar, hoje: hojeISO(), trunc: { semana: 'week', mes: 'month', ano: 'year' }[agrupar] };
}

router.get('/', async (req, res) => {
  const user = req.user;
  if (!has(user, 'dashboard.view')) return res.status(403).json({ error: 'Seu perfil não vê os relatórios.' });
  const per = lerPeriodo(req.query);
  const pedidas = String(req.query.secoes || '').split(',').filter((s) => SECOES.includes(s));
  const querSecao = (s) => !pedidas.length || pedidas.includes(s);
  const veNota = has(user, 'ticket.rating');
  const veValor = has(user, 'values.view');
  const comInv = await inventario.ligado(); // (22/12/2026) desligado: sem inventário, estoque, reserva e manutenção
  const veInv = comInv && has(user, 'stock.report');
  const veOc = ehEquipeOrcim(user);
  const veEnt = avulsa.podeVer(user);
  const entityId = /^\d+$/.test(String(req.query.entity_id || '')) ? req.query.entity_id : null;
  const locationId = /^\d+$/.test(String(req.query.location_id || '')) ? req.query.location_id : null;

  // ---- filtros dos chamados (o que a pessoa pode ver + empresa + posto) ----
  const scope = scopeConditions(user, 1);
  const pT = [...scope.params];
  const cT = [];
  if (scope.sql) cT.push(scope.sql);
  if (entityId) { pT.push(entityId); cT.push(`t.entity_id = $${pT.length}`); }
  if (locationId) { pT.push(locationId); cT.push(`t.location_id = $${pT.length}`); }
  const pT0 = [...pT]; // sem as datas (para o que vale agora, não no período)
  pT.push(per.de); const iDe = pT.length;
  pT.push(per.ate); const iAte = pT.length;
  const fT = cT.length ? `AND ${cT.join(' AND ')}` : '';
  const noPeriodo = (col) => `${col} >= $${iDe}::date AND ${col} < ($${iAte}::date + 1)`;
  const balde = (col) => `to_char(date_trunc('${per.trunc}', ${col}), 'YYYY-MM-DD')`;
  const FECH = 'COALESCE(t.resolved_at, t.closed_at, t.updated_at)';
  const POSTO_T = `COALESCE(l.name, 'Sem local')`;
  const JOIN_T = 'JOIN entities e ON e.id = t.entity_id LEFT JOIN locations l ON l.id = t.location_id';
  // (14/12/2026) as notas vêm de ticket_avaliacoes: cada avaliação conta, na data em que foi dada
  const JOIN_AV = "JOIN ticket_avaliacoes av ON av.ticket_id = t.id AND av.tipo = 'equipe' AND av.nota IS NOT NULL";
  const AV_EM = 'av.em';

  // ---- filtros do inventário (empresas que a pessoa vê; sem itens da ORCIM) ----
  const pA = [];
  let fA = 'AND a.entity_id IS NOT NULL';
  const ents = entityIdsOf(user);
  if (ents !== null) { pA.push(ents); fA += ` AND a.entity_id::text = ANY($${pA.length}::text[])`; }
  if (entityId) { pA.push(entityId); fA += ` AND a.entity_id = $${pA.length}`; }
  if (locationId) { pA.push(locationId); fA += ` AND a.location_id = $${pA.length}`; }

  const tarefas = {};
  const vazio = (...nomes) => nomes.forEach((n) => { tarefas[n] = []; });
  const q = (nome, sql, params) => { tarefas[nome] = query(sql, params).then((r) => r.rows); };

  // ===================== Chamados =====================
  if (querSecao('abertos')) {
    q('abertos', `
      SELECT t.id, t.title, t.status, t.priority, t.created_at, e.name AS empresa, ${POSTO_T} AS posto,
             il.name AS urgencia, u.name AS tecnico, COALESCE(sc.name, c.name) AS categoria,
             round(extract(epoch FROM now() - t.created_at) / 3600)::int AS horas_aberto
      FROM tickets t ${JOIN_T}
      LEFT JOIN impact_levels il ON il.id = t.impact_id
      LEFT JOIN users u ON u.id = t.assigned_user_id
      LEFT JOIN categories sc ON sc.id = t.simple_category_id LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.status IN (1,2,3,4) ${fT}
      ORDER BY t.priority DESC, t.created_at LIMIT 400`, pT0);
  }
  if (querSecao('fechados')) {
    q('fechados', `
      SELECT t.id, t.title, t.created_at, ${FECH} AS fechado_em, e.name AS empresa, ${POSTO_T} AS posto,
             u.name AS tecnico, ${veNota ? 'rc.name' : 'NULL'} AS causa, ${veNota ? 't.requester_rating' : 'NULL'} AS nota,
             round(extract(epoch FROM ${FECH} - t.created_at) / 3600)::int AS horas
      FROM tickets t ${JOIN_T}
      LEFT JOIN users u ON u.id = COALESCE(t.resolved_by_id, t.assigned_user_id)
      LEFT JOIN resolution_causes rc ON rc.id = t.resolution_cause_id
      WHERE t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT}
      ORDER BY ${FECH} DESC LIMIT 400`, pT);
    q('fechados_serie', `
      SELECT ${balde('t.created_at')} AS balde, count(*)::int AS n FROM tickets t
      WHERE t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT} GROUP BY 1`, pT);
    q('fechados_serie2', `
      SELECT ${balde(FECH)} AS balde, count(*)::int AS n FROM tickets t
      WHERE t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT} GROUP BY 1`, pT);
  }
  // (22/12/2026) entrada e saída (fluxo cumulativo, Lei de Little): quantos entraram e saíram por dia, quantos já estavam abertos
  //   no começo e a soma do tempo que todos ficaram abertos dentro do período (area_h). Cancelados não entram na conta.
  if (querSecao('fluxo')) {
    const DE = `$${iDe}::date`; const ATE = `($${iAte}::date + 1)`;
    const SAIU = `(CASE WHEN t.status IN (5,6) THEN ${FECH} END)`; // vazio = ainda aberto
    const LIMITE = `LEAST(now(), ${ATE}::timestamptz)`; // o período não passa de agora
    q('fluxo_entradas', `SELECT to_char(t.created_at, 'YYYY-MM-DD') AS dia, count(*)::int AS n FROM tickets t
      WHERE t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT} GROUP BY 1 ORDER BY 1`, pT);
    q('fluxo_saidas', `SELECT to_char(${FECH}, 'YYYY-MM-DD') AS dia, count(*)::int AS n FROM tickets t
      WHERE t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT} GROUP BY 1 ORDER BY 1`, pT);
    q('fluxo_resumo', `SELECT count(*) FILTER (WHERE t.created_at < ${DE} AND (${SAIU} IS NULL OR ${SAIU} >= ${DE}))::int AS inicio,
        GREATEST(0, extract(epoch FROM ${LIMITE} - ${DE}::timestamptz) / 3600)::float AS janela_h,
        COALESCE(sum(GREATEST(0, extract(epoch FROM LEAST(COALESCE(${SAIU}, now()), ${LIMITE}) - GREATEST(t.created_at, ${DE}::timestamptz)))) / 3600, 0)::float AS area_h
      FROM tickets t WHERE t.status <> 7 AND t.created_at < ${ATE} ${fT}`, pT);
  }
  if (querSecao('razoes')) {
    q('razoes_abertura', `
      SELECT COALESCE(sc.name, c.name, 'Sem categoria') AS nome, count(*)::int AS total
      FROM tickets t LEFT JOIN categories sc ON sc.id = t.simple_category_id LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT}
      GROUP BY 1 ORDER BY total DESC, nome`, pT);
    if (veNota) {
      q('razoes_fechamento', `
        SELECT COALESCE(rc.name, 'Sem causa informada') AS nome, count(*)::int AS total
        FROM tickets t LEFT JOIN resolution_causes rc ON rc.id = t.resolution_cause_id
        WHERE t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT}
        GROUP BY 1 ORDER BY (min(rc.name) IS NULL), total DESC, nome`, pT);
    }
  }
  if (querSecao('atraso')) {
    // prazo = SLA (due_at); sem SLA, a previsão da TI; sem previsão, a data que o usuário precisava
    //   atrasados = fechados no período depois do prazo + abertos com o prazo já vencido
    // (22/12/2026) em pausa o relógio do SLA para: o tempo parado não conta como atraso
    const PRAZO = `COALESCE(t.due_at + CASE WHEN t.status = 4 AND t.prazo_parado_em IS NOT NULL THEN now() - t.prazo_parado_em ELSE interval '0' END, t.estimated_at, (t.needed_by + 1)::timestamptz)`;
    const FIM = `(CASE WHEN t.status IN (5,6) THEN ${FECH} ELSE now() END)`;
    q('atraso', `
      SELECT t.id, t.title, t.status, e.name AS empresa, ${POSTO_T} AS posto, u.name AS tecnico,
             ${PRAZO} AS prazo, ${FIM} AS fim,
             round(extract(epoch FROM ${FIM} - ${PRAZO}) / 3600)::int AS horas_atraso
      FROM tickets t ${JOIN_T} LEFT JOIN users u ON u.id = t.assigned_user_id
      WHERE t.status <> 7 AND ${PRAZO} IS NOT NULL AND ${FIM} > ${PRAZO}
        AND (t.status IN (1,2,3,4) OR ${noPeriodo(FECH)}) ${fT}
      ORDER BY horas_atraso DESC LIMIT 300`, pT);
    q('atraso_total', `
      SELECT count(*) FILTER (WHERE ${PRAZO} IS NOT NULL)::int AS com_prazo,
             count(*) FILTER (WHERE ${PRAZO} IS NOT NULL AND ${FECH} <= ${PRAZO})::int AS no_prazo
      FROM tickets t WHERE t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT}`, pT);
  }
  if (querSecao('paradas')) {
    // Operação parada = urgência de prioridade 4
    q('paradas', `
      SELECT t.id, t.title, t.created_at, ${FECH} AS fechado_em, e.name AS empresa, ${POSTO_T} AS posto, u.name AS tecnico,
             COALESCE(sc.name, c.name) AS categoria,
             round(extract(epoch FROM ${FECH} - t.created_at) / 60)::int AS minutos
      FROM tickets t ${JOIN_T}
      LEFT JOIN users u ON u.id = COALESCE(t.resolved_by_id, t.assigned_user_id)
      LEFT JOIN categories sc ON sc.id = t.simple_category_id LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.priority = 4 AND t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT}
      ORDER BY ${FECH} DESC LIMIT 300`, pT);
    q('paradas_abertas', `SELECT count(*)::int AS n FROM tickets t WHERE t.priority = 4 AND t.status IN (1,2,3,4) ${fT}`, pT0);
  }

  // ===================== Pedidos de material =====================
  //   posto do item = posto do pedido (ou o do chamado)
  const JOIN_M = `JOIN tickets t ON t.id = m.ticket_id JOIN entities e ON e.id = t.entity_id
                  LEFT JOIN locations l ON l.id = COALESCE(m.location_id, t.location_id)`;
  const VALOR_M = veValor ? '(m.price * m.quantity)::float' : 'NULL::float';
  if (querSecao('req_posto')) {
    q('req_posto', `
      SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, m.name AS item,
             sum(m.quantity)::int AS qtd, count(DISTINCT t.id)::int AS chamados,
             ${veValor ? 'sum(m.price * m.quantity)::float' : 'NULL::float'} AS valor,
             ${veValor ? 'count(*) FILTER (WHERE m.price IS NULL)::int' : '0'} AS sem_preco
      FROM ticket_materials m ${JOIN_M}
      WHERE m.status <> 'cancelado' AND t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT}
      GROUP BY 1, 2, 3 ORDER BY 1, 2, qtd DESC`, pT);
  }
  const listaEtapa = (nome, etapa) => q(nome, `
      SELECT m.id, m.name AS item, m.quantity AS qtd, m.unit, m.status, t.id AS ticket_id, e.name AS empresa,
             COALESCE(l.name, 'Sem local') AS posto, ${VALOR_M} AS valor,
             (m.etapas->>'${etapa}')::timestamptz AS quando
      FROM ticket_materials m ${JOIN_M}
      WHERE m.etapas ? '${etapa}' AND ${noPeriodo(`(m.etapas->>'${etapa}')::timestamptz`)} ${fT}
      ORDER BY quando DESC LIMIT 400`, pT);
  if (querSecao('comprados')) listaEtapa('comprados', 'comprado');
  if (querSecao('entregues')) listaEtapa('entregues', 'entregue');
  if (querSecao('pendentes')) {
    q('pendentes', `
      SELECT m.id, m.name AS item, m.quantity AS qtd, m.unit, m.status, m.previsao, t.id AS ticket_id, t.created_at,
             e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, ${VALOR_M} AS valor,
             (now()::date - t.created_at::date) AS dias
      FROM ticket_materials m ${JOIN_M}
      WHERE m.status NOT IN ('entregue','cancelado') AND t.status <> 7 ${fT}
      ORDER BY t.created_at LIMIT 400`, pT0);
  }

  // ===================== Postos =====================
  if (querSecao('estrelas') && veNota) {
    // média das estrelas por posto em cada semana/mês + mês atual (o do fim do período) x mês anterior
    q('estrelas_serie', `
      SELECT e.name AS empresa, ${POSTO_T} AS posto, ${balde(AV_EM)} AS balde,
             round(avg(av.nota)::numeric, 2)::float AS media, count(*)::int AS n
      FROM tickets t ${JOIN_T} ${JOIN_AV}
      WHERE ${noPeriodo(AV_EM)} ${fT}
      GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, pT);
    q('estrelas_mes', `
      SELECT e.name AS empresa, ${POSTO_T} AS posto,
             round(avg(av.nota) FILTER (WHERE ${AV_EM} >= date_trunc('month', $${iAte}::date)
                                                   AND ${AV_EM} < date_trunc('month', $${iAte}::date) + interval '1 month')::numeric, 2)::float AS mes_atual,
             count(*) FILTER (WHERE ${AV_EM} >= date_trunc('month', $${iAte}::date)
                              AND ${AV_EM} < date_trunc('month', $${iAte}::date) + interval '1 month')::int AS n_atual,
             round(avg(av.nota) FILTER (WHERE ${AV_EM} >= date_trunc('month', $${iAte}::date) - interval '1 month'
                                                   AND ${AV_EM} < date_trunc('month', $${iAte}::date))::numeric, 2)::float AS mes_anterior,
             count(*) FILTER (WHERE ${AV_EM} >= date_trunc('month', $${iAte}::date) - interval '1 month'
                              AND ${AV_EM} < date_trunc('month', $${iAte}::date))::int AS n_anterior
      FROM tickets t ${JOIN_T} ${JOIN_AV}
      WHERE TRUE
        AND ${AV_EM} >= date_trunc('month', $${iAte}::date) - interval '1 month'
        AND ${AV_EM} < date_trunc('month', $${iAte}::date) + interval '1 month' AND $${iDe}::date IS NOT NULL ${fT}
      GROUP BY 1, 2`, pT);
  }
  if (querSecao('problemas')) {
    q('problemas_cat', `
      SELECT e.name AS empresa, ${POSTO_T} AS posto, COALESCE(sc.name, c.name, 'Sem categoria') AS nome, count(*)::int AS total
      FROM tickets t ${JOIN_T}
      LEFT JOIN categories sc ON sc.id = t.simple_category_id LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT}
      GROUP BY 1, 2, 3`, pT);
    if (veNota) {
      q('problemas_causa', `
        SELECT e.name AS empresa, ${POSTO_T} AS posto, rc.name AS nome, count(*)::int AS total
        FROM tickets t ${JOIN_T} JOIN resolution_causes rc ON rc.id = t.resolution_cause_id
        WHERE t.status IN (5,6) AND ${noPeriodo(FECH)} ${fT}
        GROUP BY 1, 2, 3`, pT);
    }
  }
  if (querSecao('custos') && veValor) {
    // custo de T.I. por posto: compras (pedidos com preço), retiradas do Estoque de T.I. e prejuízo (estragado/perdido)
    const pM = [per.de, per.ate];
    let fM = ' AND m.to_entity_id IS NOT NULL';
    if (ents !== null) { pM.push(ents); fM += ` AND m.to_entity_id::text = ANY($${pM.length}::text[])`; }
    if (entityId) { pM.push(entityId); fM += ` AND m.to_entity_id = $${pM.length}`; }
    if (locationId) { pM.push(locationId); fM += ` AND m.to_location_id = $${pM.length}`; }
    const pP = [per.de, per.ate, ...pA];
    const fP = fA.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + 2}`);
    q('custo_compras', `
      SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, sum(m.price * m.quantity)::float AS valor, sum(m.quantity)::int AS n
      FROM ticket_materials m ${JOIN_M}
      WHERE m.price IS NOT NULL AND m.etapas ? 'comprado' AND ${noPeriodo(`(m.etapas->>'comprado')::timestamptz`)} ${fT}
      GROUP BY 1, 2`, pT);
    if (!comInv) vazio('custo_retiradas', 'custo_perdas');
    else q('custo_retiradas', `
      SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, COALESCE(sum(m.price), 0)::float AS valor, sum(m.quantity)::int AS n
      FROM stock_movements m LEFT JOIN locations l ON l.id = m.to_location_id LEFT JOIN entities e ON e.id = m.to_entity_id
      WHERE m.kind = 'withdraw' AND m.created_at >= $1::date AND m.created_at < ($2::date + 1) ${fM}
      GROUP BY 1, 2`, pM);
    if (comInv) q('custo_perdas', `
      SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, a.name AS item, a.status,
             COALESCE(a.price * ${UN}, 0)::float AS valor, ${UN}::int AS n
      FROM assets a JOIN entities e ON e.id = a.entity_id LEFT JOIN locations l ON l.id = a.location_id
      WHERE a.status IN ('BROKEN','LOST') ${fP}
        AND EXISTS (SELECT 1 FROM asset_history h WHERE h.asset_id = a.id
                    AND h.created_at >= $1::date AND h.created_at < ($2::date + 1)
                    AND ((h.field = 'status' AND h.new_value IN ('BROKEN','LOST')) OR h.action = 'StockReplaced'))
      ORDER BY valor DESC`, pP);
  }

  // ===================== Inventário e Estoque de T.I. =====================
  const valorA = veValor ? `COALESCE(sum(a.price * ${UN}), 0)::float` : 'NULL::float';
  if (veInv && querSecao('inv_ativo')) {
    // inventário ativo = equipamentos em uso nos postos (operando ou em conserto)
    q('inv_ativo', `
      SELECT a.type, COALESCE(sum(${UN}), 0)::int AS n, ${valorA} AS valor
      FROM assets a WHERE a.status IN ('OPERATING','REPAIR') ${fA} GROUP BY 1 ORDER BY 3 DESC NULLS LAST, 2 DESC`, pA);
    q('inv_ativo_posto', `
      SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, COALESCE(sum(${UN}), 0)::int AS n, ${valorA} AS valor
      FROM assets a JOIN entities e ON e.id = a.entity_id LEFT JOIN locations l ON l.id = a.location_id
      WHERE a.status IN ('OPERATING','REPAIR') ${fA} GROUP BY 1, 2 ORDER BY 4 DESC NULLS LAST, 3 DESC`, pA);
  }
  if (veInv && querSecao('inv_periodo')) {
    // custo do inventário no período: o que entrou em cada semana/mês/ano (data de compra; sem ela, a do cadastro)
    //   e quanto o inventário valia no fim de cada uma (itens que já existiam e não foram descartados/perdidos)
    const pI = [per.de, per.ate, ...pA];
    const fI = fA.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + 2}`);
    const DATA_A = 'COALESCE(a.purchase_date::timestamptz, a.created_at)';
    q('inv_entradas', `
      SELECT to_char(date_trunc('${per.trunc}', ${DATA_A}), 'YYYY-MM-DD') AS balde,
             COALESCE(sum(${UN}), 0)::int AS n, ${valorA} AS valor
      FROM assets a WHERE ${DATA_A} >= $1::date AND ${DATA_A} < ($2::date + 1) AND a.status <> 'DISPOSED' ${fI}
      GROUP BY 1 ORDER BY 1`, pI);
    q('inv_antes', `
      SELECT COALESCE(sum(${UN}), 0)::int AS n, ${valorA} AS valor
      FROM assets a WHERE ${DATA_A} < $1::date AND a.status NOT IN ('DISPOSED','LOST','BROKEN') AND $2::date IS NOT NULL ${fI}`, pI);
  }
  if (veInv && querSecao('estoque')) {
    // Estoque de T.I. = Em estoque, Na ORCIM (aguardando entrega) e Comprado (a caminho da ORCIM)
    q('estoque', `
      SELECT a.status, a.type, COALESCE(sum(${UN}), 0)::int AS n, ${valorA} AS valor
      FROM assets a WHERE a.status IN ('STOCK','READY','ORDERED') ${fA} GROUP BY 1, 2 ORDER BY 4 DESC NULLS LAST, 3 DESC`, pA);
    q('estoque_posto', `
      SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, COALESCE(sum(${UN}), 0)::int AS n, ${valorA} AS valor
      FROM assets a JOIN entities e ON e.id = a.entity_id LEFT JOIN locations l ON l.id = a.location_id
      WHERE a.status IN ('STOCK','READY','ORDERED') ${fA} GROUP BY 1, 2 ORDER BY 4 DESC NULLS LAST, 3 DESC`, pA);
    if (veValor) {
      const pM = [per.de, per.ate];
      let fM = ' AND m.to_entity_id IS NOT NULL';
      if (ents !== null) { pM.push(ents); fM += ` AND m.to_entity_id::text = ANY($${pM.length}::text[])`; }
      if (entityId) { pM.push(entityId); fM += ` AND m.to_entity_id = $${pM.length}`; }
      if (locationId) { pM.push(locationId); fM += ` AND m.to_location_id = $${pM.length}`; }
      q('estoque_retiradas', `
        SELECT to_char(date_trunc('${per.trunc}', m.created_at), 'YYYY-MM-DD') AS balde,
               sum(m.quantity)::int AS n, COALESCE(sum(m.price), 0)::float AS valor
        FROM stock_movements m WHERE m.kind = 'withdraw' AND m.created_at >= $1::date AND m.created_at < ($2::date + 1) ${fM}
        GROUP BY 1 ORDER BY 1`, pM);
    }
  }

  // ===================== Autoatendimento e pedidos junto (07/12/2026) =====================
  const PERFIL_U = `CASE WHEN u.role IN ('admin','moderator','technician') THEN 'ORCIM'
    WHEN u.role = 'admin_local' OR u.client_level >= 2 THEN 'Gestor' WHEN u.id IS NULL THEN '—' ELSE 'Usuário' END`;
  const CAT_T = 'LEFT JOIN categories sc ON sc.id = t.simple_category_id LEFT JOIN categories c ON c.id = t.category_id';
  if (querSecao('antes_abrir')) {
    // o checklist guarda a empresa e o local de quem fez: os filtros valem por eles
    const pR = []; let fR = '';
    if (ents !== null) { pR.push(ents); fR += ` AND r.entity_id::text = ANY($${pR.length}::text[])`; }
    if (entityId) { pR.push(entityId); fR += ` AND r.entity_id = $${pR.length}`; }
    if (locationId) { pR.push(locationId); fR += ` AND r.location_id = $${pR.length}`; }
    pR.push(per.de); const rDe = pR.length; pR.push(per.ate); const rAte = pR.length;
    const W = `r.created_at >= $${rDe}::date AND r.created_at < ($${rAte}::date + 1)${fR}`;
    const CONTA = `count(*) FILTER (WHERE r.resultado = 'resolveu')::int AS resolveu, count(*) FILTER (WHERE r.resultado = 'abriu')::int AS abriu,
      count(*) FILTER (WHERE r.resultado = 'pulou')::int AS pulou`;
    q('aa_categorias', `SELECT COALESCE(c.name, r.categoria_nome, '—') AS nome, ${CONTA}
      FROM checklist_resultados r LEFT JOIN categories c ON c.id = r.category_id WHERE ${W} GROUP BY 1 ORDER BY resolveu DESC, nome`, pR);
    q('aa_pessoas', `SELECT u.name AS pessoa, ${PERFIL_U} AS perfil, COALESCE(l.name, 'Sem local') AS posto, e.name AS empresa, ${CONTA}
      FROM checklist_resultados r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN locations l ON l.id = r.location_id LEFT JOIN entities e ON e.id = r.entity_id
      WHERE ${W} GROUP BY u.id, u.name, u.role, u.client_level, l.name, e.name ORDER BY resolveu DESC, pessoa LIMIT 150`, pR);
    q('aa_serie', `SELECT ${balde('r.created_at')} AS balde, r.resultado, count(*)::int AS n FROM checklist_resultados r WHERE ${W} GROUP BY 1, 2`, pR);
    q('aa_passos', `SELECT COALESCE(r.categoria_nome, '—') AS categoria, p->>'texto' AS passo, count(*)::int AS n
      FROM checklist_resultados r CROSS JOIN LATERAL jsonb_array_elements(r.passos) p
      WHERE p->>'resposta' = 'nao' AND ${W} GROUP BY 1, 2 ORDER BY n DESC, 1 LIMIT 12`, pR);
    q('aa_pulos', `SELECT r.created_at, u.name AS pessoa, COALESCE(l.name, 'Sem local') AS posto, e.name AS empresa, r.categoria_nome AS categoria, r.motivo, r.ticket_id
      FROM checklist_resultados r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN locations l ON l.id = r.location_id LEFT JOIN entities e ON e.id = r.entity_id
      WHERE r.resultado = 'pulou' AND ${W} ORDER BY r.created_at DESC LIMIT 40`, pR);
  }
  if (querSecao('incluidos')) {
    // materiais pedidos na abertura de um chamado comum: a lista entra na descrição ("Requisição de materiais:")
    q('inc_materiais', `SELECT t.id, t.title, t.created_at, e.name AS empresa, ${POSTO_T} AS posto, COALESCE(sc.name, c.name) AS categoria,
        (SELECT COALESCE(sum(tm.quantity), 0)::int FROM ticket_materials tm WHERE tm.ticket_id = t.id) AS itens,
        (SELECT string_agg(tm.quantity || '× ' || tm.name, ', ' ORDER BY tm.id) FROM ticket_materials tm WHERE tm.ticket_id = t.id) AS lista
      FROM tickets t ${JOIN_T} ${CAT_T}
      WHERE t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT} AND NOT COALESCE(sc.is_material, c.is_material, FALSE)
        AND position(E'\\n\\nRequisição de materiais:' IN COALESCE(t.description, '')) > 0
      ORDER BY t.created_at DESC LIMIT 300`, pT);
    if (!comInv) vazio('inc_manut');
    else q('inc_manut', `SELECT m.id, t.id AS ticket_id, t.title, m.created_at, m.status, m.precisa_reserva, e.name AS empresa, ${POSTO_T} AS posto,
        COALESCE(sc.name, c.name) AS categoria, a.name AS equipamento, a.asset_tag
      FROM manutencoes m JOIN tickets t ON t.id = m.ticket_id ${JOIN_T} ${CAT_T} JOIN assets a ON a.id = m.asset_id
      WHERE ${noPeriodo('m.created_at')} ${fT} AND NOT COALESCE(sc.is_manutencao, c.is_manutencao, FALSE)
      ORDER BY m.created_at DESC LIMIT 300`, pT);
    q('inc_adicionados', `SELECT h.created_at, t.id AS ticket_id, t.title, e.name AS empresa, ${POSTO_T} AS posto, u.name AS tecnico, h.new_value AS itens
      FROM ticket_history h JOIN tickets t ON t.id = h.ticket_id ${JOIN_T} LEFT JOIN users u ON u.id = h.user_id
      WHERE h.action = 'materials_added' AND ${noPeriodo('h.created_at')} ${fT}
      ORDER BY h.created_at DESC LIMIT 300`, pT);
  }
  if (querSecao('reserva') && comInv) {
    q('reserva', `SELECT m.id, m.ticket_id, m.created_at, m.status, e.name AS empresa, ${POSTO_T} AS posto, a.name AS equipamento, a.asset_tag
      FROM manutencoes m JOIN tickets t ON t.id = m.ticket_id ${JOIN_T} JOIN assets a ON a.id = m.asset_id
      WHERE m.precisa_reserva AND (${noPeriodo('m.created_at')} OR m.status NOT IN ('devolvida','sem_conserto','cancelada')) ${fT}
      ORDER BY m.created_at DESC LIMIT 300`, pT);
    q('reserva_total', `SELECT count(*)::int AS total, count(*) FILTER (WHERE m.precisa_reserva)::int AS com_reserva
      FROM manutencoes m JOIN tickets t ON t.id = m.ticket_id WHERE m.status <> 'cancelada' AND ${noPeriodo('m.created_at')} ${fT}`, pT);
  }
  if (querSecao('observadores')) {
    q('obs_total', `SELECT count(DISTINCT w.ticket_id)::int AS chamados, count(*)::int AS marcacoes,
        (SELECT count(*)::int FROM tickets t WHERE t.status <> 7 AND ${noPeriodo('t.created_at')} ${fT}) AS abertos
      FROM ticket_watchers w JOIN tickets t ON t.id = w.ticket_id WHERE ${noPeriodo('w.created_at')} ${fT}`, pT);
    q('obs_pessoas', `SELECT u.name AS pessoa, ${PERFIL_U} AS perfil, count(*)::int AS n
      FROM ticket_watchers w JOIN tickets t ON t.id = w.ticket_id JOIN users u ON u.id = w.user_id
      WHERE ${noPeriodo('w.created_at')} ${fT} GROUP BY u.id, u.name, u.role, u.client_level ORDER BY n DESC, pessoa LIMIT 30`, pT);
  }

  // ===================== Ocorrências (23/12/2026) =====================
  //   o que deu errado, pela data em que aconteceu. Os registros sem falha (pedidos, aberto por engano...) nascem em todo
  //   fechamento de chamado: ficam fora da conta e só a quantidade aparece
  if (veOc && querSecao('ocorrencias')) {
    const pO = [per.de, per.ate]; let fO = '';
    if (entityId) { pO.push(entityId); fO += ` AND COALESCE(o.entity_id, l.entity_id) = $${pO.length}`; }
    if (locationId) { pO.push(locationId); fO += ` AND o.location_id = $${pO.length}`; }
    const DE_O = `FROM ocorrencias o LEFT JOIN resolution_causes rc ON rc.id = o.causa_id LEFT JOIN locations l ON l.id = o.location_id
      LEFT JOIN entities e ON e.id = COALESCE(o.entity_id, l.entity_id)`;
    const W_O = `o.ocorrido_em >= $1::date AND o.ocorrido_em < ($2::date + 1)${fO}`;
    const SEM_FALHA = "(COALESCE(rc.neutral, FALSE) OR COALESCE(rc.grupo, '') IN ('pedido', 'sem_problema'))";
    const ERRADO = `${W_O} AND NOT ${SEM_FALHA}`;
    const PAROU = "count(*) FILTER (WHERE o.gravidade = 'parou')::int AS parou";
    q('oc_resumo', `SELECT count(*) FILTER (WHERE NOT ${SEM_FALHA})::int AS total, count(*) FILTER (WHERE ${SEM_FALHA})::int AS sem_falha,
        count(*) FILTER (WHERE NOT ${SEM_FALHA} AND o.gravidade = 'parou')::int AS parou, count(*) FILTER (WHERE NOT ${SEM_FALHA} AND rc.envolve_pessoa)::int AS por_pessoa,
        count(*) FILTER (WHERE NOT ${SEM_FALHA} AND o.ticket_id IS NULL)::int AS sem_chamado ${DE_O} WHERE ${W_O}`, pO);
    q('oc_serie', `SELECT ${balde('o.ocorrido_em')} AS balde, o.gravidade, count(*)::int AS n ${DE_O} WHERE ${ERRADO} GROUP BY 1, 2`, pO);
    q('oc_causas', `SELECT COALESCE(rc.name, 'Sem causa informada') AS nome, count(*)::int AS total, ${PAROU} ${DE_O} WHERE ${ERRADO} GROUP BY 1 ORDER BY total DESC, nome`, pO);
    q('oc_locais', `SELECT e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, count(*)::int AS total, ${PAROU}, mode() WITHIN GROUP (ORDER BY COALESCE(rc.name, 'Sem causa informada')) AS causa
      ${DE_O} WHERE ${ERRADO} GROUP BY 1, 2 ORDER BY total DESC, parou DESC, posto`, pO);
    // a mesma pessoa escrita com maiúsculas diferentes conta como uma só (no mesmo local)
    q('oc_pessoas', `SELECT max(btrim(o.pessoa_nome)) AS pessoa, max(o.pessoa_cargo) AS cargo, max(e.name) AS empresa, COALESCE(max(l.name), 'Sem local') AS posto, count(*)::int AS total, ${PAROU}, max(o.ocorrido_em) AS ultima
      ${DE_O} WHERE ${ERRADO} AND btrim(COALESCE(o.pessoa_nome, '')) <> '' GROUP BY lower(btrim(o.pessoa_nome)), o.location_id ORDER BY total DESC, parou DESC, pessoa LIMIT 100`, pO);
    q('oc_lista', `SELECT o.id, o.ocorrido_em, o.hora_informada, o.gravidade, o.descricao, o.providencia, o.pessoa_nome, o.pessoa_cargo, o.ticket_id,
        COALESCE(rc.name, 'Sem causa informada') AS causa, e.name AS empresa, COALESCE(l.name, 'Sem local') AS posto, u.name AS registrada_por
      ${DE_O} LEFT JOIN users u ON u.id = o.criado_por WHERE ${ERRADO} ORDER BY o.ocorrido_em DESC, o.id DESC LIMIT 400`, pO);
  }

  // ===================== Entregas com comprovante (23/12/2026) =====================
  if (veEnt && querSecao('comprovantes')) {
    const pE = [per.de, per.ate]; let fE = '';
    if (ents !== null) { pE.push(ents.map(String)); fE += ` AND e.entity_id::text = ANY($${pE.length}::text[])`; }
    if (entityId) { pE.push(entityId); fE += ` AND e.entity_id = $${pE.length}`; }
    if (locationId) { pE.push(locationId); fE += ` AND e.location_id = $${pE.length}`; }
    const W_E = `e.created_at >= $1::date AND e.created_at < ($2::date + 1)${fE}`; const VALE = `${W_E} AND e.anulada_em IS NULL`;
    const V_E = veValor ? `COALESCE(sum(${avulsa.VALOR}), 0)::float` : 'NULL::float';
    const NOMES_E = "COALESCE(e.empresa_nome, en.name) AS empresa, COALESCE(e.local_nome, l.name, 'Sem local') AS posto";
    q('en_resumo', `SELECT count(*) FILTER (WHERE e.anulada_em IS NULL)::int AS total, COALESCE(sum(e.quantity) FILTER (WHERE e.anulada_em IS NULL), 0)::int AS itens,
        count(*) FILTER (WHERE e.anulada_em IS NULL AND e.assinatura IS NOT NULL)::int AS com_rubrica, count(*) FILTER (WHERE e.anulada_em IS NULL AND (${avulsa.FOTOS}) > 0)::int AS com_foto,
        count(*) FILTER (WHERE e.anulada_em IS NOT NULL)::int AS anuladas ${avulsa.DE} WHERE ${W_E}`, pE);
    q('en_total', `SELECT ${V_E} AS valor, ${veValor ? `count(*) FILTER (WHERE ${avulsa.VALOR} IS NULL)::int` : '0'} AS sem_valor ${avulsa.DE} WHERE ${VALE}`, pE);
    q('en_serie', `SELECT ${balde('e.created_at')} AS balde, count(*)::int AS n ${avulsa.DE} WHERE ${VALE} GROUP BY 1`, pE);
    q('en_locais', `SELECT ${NOMES_E}, count(*)::int AS total, sum(e.quantity)::int AS itens, count(e.assinatura)::int AS com_rubrica, ${V_E} AS valor ${avulsa.DE} WHERE ${VALE} GROUP BY 1, 2 ORDER BY total DESC, posto`, pE);
    q('en_tecnicos', `SELECT COALESCE(e.entregue_por_nome, u.name, 'Sem nome') AS tecnico, count(*)::int AS total, sum(e.quantity)::int AS itens, count(e.assinatura)::int AS com_rubrica ${avulsa.DE} WHERE ${VALE} GROUP BY 1 ORDER BY total DESC, tecnico`, pE);
    q('en_lista', `SELECT e.id, e.created_at AS quando, ${NOMES_E}, ${avulsa.ITENS} AS itens, e.ticket_id, e.recebeu_nome, e.recebeu_cargo, COALESCE(e.entregue_por_nome, u.name) AS tecnico, (e.assinatura IS NOT NULL) AS tem_rubrica,
        (${avulsa.FOTOS})::int AS fotos, e.hash${veValor ? `, (${avulsa.VALOR})::float AS valor` : ''} ${avulsa.DE} WHERE ${VALE} ORDER BY e.created_at DESC, e.id DESC LIMIT 400`, pE);
    // pedidos entregues sem nada registrado: sem isto o relatório parece completo e não é
    q('en_sem', `SELECT count(*)::int AS n FROM ticket_materials m JOIN tickets t ON t.id = m.ticket_id
      WHERE m.status = 'entregue' AND m.entrega_id IS NULL AND (m.etapas->>'entregue')::timestamptz >= $1::date AND (m.etapas->>'entregue')::timestamptz < ($2::date + 1)${fE.replaceAll('e.entity_id', 't.entity_id').replaceAll('e.location_id', 'COALESCE(m.location_id, t.location_id)')}`, pE);
  }

  try {
    const nomes = Object.keys(tarefas);
    const valores = await Promise.all(nomes.map((n) => tarefas[n]));
    const dados = {};
    nomes.forEach((n, i) => { dados[n] = valores[i]; });
    // nomes da empresa e do posto escolhidos (para o cabeçalho do PDF)
    const filtro = {};
    if (entityId) filtro.empresa = (await query('SELECT name FROM entities WHERE id = $1', [entityId])).rows[0]?.name || null;
    if (locationId) filtro.posto = (await query('SELECT name FROM locations WHERE id = $1', [locationId])).rows[0]?.name || null;
    res.json({
      periodo: per, filtro, gerado_em: new Date().toISOString(), gerado_por: user.name,
      pode: { notas: veNota, valores: veValor, inventario: veInv, orcim: veOc, entregas: veEnt },
      dados,
    });
  } catch (err) {
    res.status(500).json({ error: 'Não foi possível montar o relatório.', details: err.message });
  }
});

module.exports = router;
module.exports.SECOES = SECOES;
