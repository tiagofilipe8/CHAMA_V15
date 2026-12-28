const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const { query, queryListas, withTransaction } = require('../db');
// categorias do inventário: Cadastros > Materiais > Categorias (services/invCategorias.js)
const InvCat = require('../services/invCategorias');
const {
  requireAuth, scopeConditions, canViewTicket, canTriage, canAccessEntity, seesAll, has,
  isMaster, isLocalAdmin, isModerator, canAssign, canTake, canManageWatchers, canRemoveWatchers, canAddItems, canWork,
  canStatusAny, canResolve, needsApproval, canApprove, canCancel, canReopen, reopenEquipe, canEditTicket, canAlterarProprio, canMessage,
  canInternal, inScope, ticketAbilities, isRequester, entityIdsOf, localFixo, locaisPermitidos, ehContaPessoal, ehEquipeOrcim,
} = require('../middleware/auth');
const notify = require('../services/notify');
const orcimEstoque = require('../services/orcimEstoque');
const settingsStore = require('../services/settingsStore');
const realtime = require('../services/realtime');
const { perfilDaEmpresa } = require('./optionProfiles');
const regrasArquivo = require('../uploadRules');
const avaliacao = require('../services/avaliacao');
const pausas = require('../services/pausas');
const Ocorrencias = require('../services/ocorrencias'); // (21/12/2026) toda finalização registra a ocorrência do chamado

// Quem abriu pode encerrar o próprio chamado ("resolvido" fica para o técnico avaliar e fechar)
const MOTIVOS_USUARIO = {
  resolvido: 'Já foi resolvido',
  sozinho: 'Resolvi sozinho',
  engano: 'Aberto por engano',
  repetido: 'Chamado repetido',
  nao_preciso: 'Não preciso mais',
  outro: 'Outro motivo',
};
const fechamento = require('../services/fechamento'); // (22/12/2026) resolvido vira fechado sozinho
const { DIAS_PARA_REABRIR } = fechamento;
const prazo = require('../services/prazo'); // (22/12/2026) o prazo sai da urgência
const entregas = require('../services/entregas'); // (23/12/2026) fotos, etiqueta, quem recebeu e rubrica
const inventario = require('../services/inventario'); // (22/12/2026) inventário ligado ou desligado (Configurações)
const { atribuirResponsavel } = require('../services/responsavel'); // (22/12/2026) técnico responsável por local

// A opção (categoria, urgência ou causa) é do perfil de opções da empresa?
// perfil undefined = não confere (compatibilidade); null = Padrão.
const mesmoPerfil = (linha, perfil) => perfil === undefined
  || String(linha.profile_id ?? '') === String(perfil ?? '');

const router = express.Router();
// ?token= para links de arquivo (a tag <a>/<img> nao envia Authorization)
router.use((req, res, next) => {
  if (!req.headers.authorization && req.query.token) {
    req.headers.authorization = 'Bearer ' + String(req.query.token);
  }
  next();
});
router.use(requireAuth);

// Empresa temporaria usada pelos chamados abertos pelo WhatsApp. Enquanto o
// chamado estiver nela, o encerramento exige que a empresa seja atribuida.
const EMPRESA_PADRAO_WHATSAPP = 'WhatsApp - não identificado';

function empresaPadraoWhatsApp(ticket) {
  return !!ticket && !!ticket.via_whatsapp
    && String(ticket.entity_name || '').trim() === EMPRESA_PADRAO_WHATSAPP;
}

// Chamado do WhatsApp ainda sem empresa real nao pode ser resolvido/fechado.
function exigeEmpresaNoEncerramento(ticket) {
  return empresaPadraoWhatsApp(ticket);
}

// Quem pode trocar a empresa: triagem, ou o tecnico que assumiu um chamado
// do WhatsApp ainda na empresa padrao (obrigatorio antes de resolver).
function podeAtribuirEmpresa(ticket, user) {
  return canTriage(user, ticket)
    || (empresaPadraoWhatsApp(ticket) && canWork(user, ticket));
}

// Storage para anexos de chamados
const attStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(config.uploadsDir, 'tickets', String(req.params.id));
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = regrasArquivo.extensaoSegura(file.originalname);
    const base = path.basename(file.originalname, path.extname(file.originalname))
      .replace(/[^\w\-À-ÿ ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'arquivo';
    cb(null, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${base}${ext}`);
  },
});
const attUpload = multer({
  storage: attStorage,
  limits: { fileSize: 15 * 1024 * 1024, files: 10 },
  // so fotos, PDF, Word e Excel sem macro (ver server/uploadRules.js)
  fileFilter: regrasArquivo.fileFilter,

});

const TICKET_SELECT = `
  SELECT t.*,
         COALESCE(t.solicitante_nome, u_req.name) AS requester_name, u_req.email AS requester_email,
         u_asg.name AS assigned_name, u_asg.role AS assigned_role,
         u_req.role AS requester_role, u_req.client_level AS requester_level, (SELECT re.name FROM entities re WHERE re.id = u_req.entity_id) AS requester_entity,
         u_req.phone AS requester_phone, u_req.conta_setor AS requester_conta_setor, u_req.location_id AS requester_location_id, u_req.name AS requester_conta_nome,
         (SELECT rl.name FROM locations rl WHERE rl.id = u_req.location_id) AS requester_local,
         (SELECT su.name FROM setor_pessoas sp JOIN users su ON su.id = sp.setor_user_id WHERE sp.user_id = u_req.id LIMIT 1) AS requester_setor_nome,
         u_mod.name AS moderator_name,
         (SELECT fu.name FROM users fu WHERE fu.id = t.fechamento_pedido_por) AS fechamento_pedido_por_nome,
         e.name AS entity_name, e.category_mode,
         c.name AS category_name, chama_category_path(t.category_id) AS category_path,
         sc.id AS display_simple_id, sc.name AS simple_category_name, sc.icon AS simple_category_icon,
         l.name AS location_name, l.code AS location_code,
         il.name AS impact_name, il.description AS impact_description,
         rc.name AS resolution_cause_name, u_res.name AS resolved_by_name,
         a.name AS asset_name, a.asset_tag, a.type AS asset_type, a.status AS asset_status, a.location_id AS asset_location_id,
         (SELECT alo.name FROM locations alo WHERE alo.id = a.location_id) AS asset_location_name,
         tA.name AS approval_requested_by_name,
         tB.name AS approval_responded_by_name,
         COALESCE((SELECT array_agg(w.user_id ORDER BY w.created_at)
                   FROM ticket_watchers w WHERE w.ticket_id = t.id), '{}') AS watcher_ids,
         -- ícones da lista de chamados: itens do pedido que ainda não chegaram ao local (a caixinha) e a manutenção aberta (a chave)
         (SELECT count(*)::int FROM ticket_materials tm WHERE tm.ticket_id = t.id AND tm.status IN ('solicitado','comprado','chegou','rota')) AS entregas_pendentes,
         (SELECT mt.status FROM manutencoes mt WHERE mt.ticket_id = t.id AND mt.status NOT IN ('devolvida','sem_conserto','cancelada')
            ORDER BY mt.id DESC LIMIT 1) AS manut_chamado,
         -- (21/12/2026) pedido de manutenção (pela categoria ou por ter manutenção): o fechamento pergunta do equipamento
         (COALESCE(sc.is_manutencao, FALSE) OR EXISTS (SELECT 1 FROM manutencoes mt2 WHERE mt2.ticket_id = t.id)) AS pede_equipamento,
         COALESCE(sc.is_material, FALSE) AS categoria_material
  FROM tickets t
  JOIN entities e ON e.id = t.entity_id
  LEFT JOIN users u_req ON u_req.id = t.requester_id
  LEFT JOIN users u_asg ON u_asg.id = t.assigned_user_id
  LEFT JOIN users u_mod ON u_mod.id = t.assigned_moderator_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories sc ON sc.id = COALESCE(t.simple_category_id, chama_simple_for(t.category_id))
  LEFT JOIN locations l ON l.id = t.location_id
  LEFT JOIN impact_levels il ON il.id = t.impact_id
  LEFT JOIN resolution_causes rc ON rc.id = t.resolution_cause_id
  LEFT JOIN users u_res ON u_res.id = t.resolved_by_id
  LEFT JOIN assets a ON a.id = t.asset_id
  LEFT JOIN users tA ON tA.id = t.approval_requested_by_id
  LEFT JOIN users tB ON tB.id = t.approval_responded_by_id`;

// (04/12/2026) Listas de chamados (lista, "Em atendimento", calendário). Medido no teste de carga:
//   - o Postgres gastava ~55 ms só escolhendo a ordem dos 14 JOINs, a cada consulta (a execução era ~25 ms). A ordem escrita
//     já é a melhor (o chamado primeiro, depois as tabelas pequenas pela chave), então elas vão pelo queryListas (db.js),
//     que segue a ordem escrita;
//   - o caminho da categoria e a categoria simples eram 2 funções por chamado (~20 ms a cada 500); agora saem de uma
//     tabelinha montada uma vez por consulta (uma linha por categoria).
//   Mesmas colunas e mesmos valores do TICKET_SELECT; loadTicket (um chamado só) continua com ele.
const TICKET_SELECT_LISTA = `WITH cat_info AS MATERIALIZED (
    SELECT id, chama_category_path(id) AS path, chama_simple_for(id) AS simple_id FROM categories)${TICKET_SELECT
  .replace('chama_category_path(t.category_id) AS category_path', 'ci.path AS category_path')
  .replace('LEFT JOIN categories c ON c.id = t.category_id', 'LEFT JOIN categories c ON c.id = t.category_id\n  LEFT JOIN cat_info ci ON ci.id = t.category_id')
  .replace('COALESCE(t.simple_category_id, chama_simple_for(t.category_id))', 'COALESCE(t.simple_category_id, ci.simple_id)')}`;
if ((TICKET_SELECT_LISTA.match(/\bci\./g) || []).length !== 3) throw new Error('TICKET_SELECT_LISTA: o TICKET_SELECT mudou, ajuste as trocas.');

async function loadTicket(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await query(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
  return rows[0] || null;
}

// Categoria exibida para quem esta vendo o chamado:
// usuarios de empresa no modo simples veem a categoria simples (ex.: "Internet ou rede");
// a equipe ve a categoria complexa completa (ex.: "Rede > Problemas de conexão > DNS").
function decorate(ticket, user) {
  // quem faz triagem ou ve todas as empresas ve a categoria complexa (detalhada)
  const simpleView = !(seesAll(user) || has(user, 'ticket.triage'))
    && ticket.category_mode === 'simple' && ticket.simple_category_name;
  const out = { ...ticket };
  // (22/12/2026) inventário desligado: o chamado não mostra equipamento nem manutenção (os dados continuam no banco)
  if (!inventario.ligadoAgora()) {
    ['asset_id', 'asset_name', 'asset_tag', 'asset_type', 'asset_status', 'asset_location_id', 'asset_location_name', 'manut_chamado'].forEach((k) => { if (k in out) out[k] = null; });
    ['asset_pendente', 'asset_nao_aplica', 'manut_pendente', 'pede_equipamento'].forEach((k) => { if (k in out) out[k] = false; });
  }
  // telefone de quem pediu pelo SGO: dado pessoal, só a equipe de TI vê
  if (!canInternal(user)) { delete out.solicitante_contato; delete out.requester_phone; }
  // (21/12/2026) o motivo do "Fechamento solicitado" é nota interna: só a equipe da ORCIM vê (o selo com o nome continua)
  if (!ehEquipeOrcim(user)) delete out.fechamento_motivo;
  if (!has(user, 'ticket.rating')) {
    // a nota dada ao usuario e a causa sao informacoes internas da equipe
    delete out.requester_rating;
    delete out.requester_rating_comment;
    delete out.requester_rating_criteria;
    delete out.resolution_cause_id;
    delete out.resolution_cause_name;
  }
  return {
    ...out,
    // numeração simples: "#16" (o número antigo, ex. 2026-00016, fica em numero_antigo)
    number: `#${ticket.id}`,
    numero_antigo: ticket.number,
    fecha_sozinho_em: fechamento.quandoFecha(ticket), // (22/12/2026) resolvido: quando vira Fechado sozinho
    approval: notify.APPROVAL_LABELS[ticket.approval_status],
    // (14/12/2026) quem abriu tem conta própria (não é a conta do local nem a do setor): o nome de quem pediu é o da conta
    requester_pessoal: !!ticket.requester_id && ehContaPessoal(dadosDoSolicitante(ticket)),
    display_category: simpleView
      ? `${ticket.simple_category_icon ? ticket.simple_category_icon + ' ' : ''}${ticket.simple_category_name}`
      : (ticket.category_path || ticket.category_name || null),
  };
}

// (14/12/2026) quem abriu o chamado, no formato que ehContaPessoal entende
const dadosDoSolicitante = (t) => ({ role: t.requester_role, conta_setor: t.requester_conta_setor, location_id: t.requester_location_id,
  location_name: t.requester_local, name: t.requester_conta_nome });

async function addHistory(ticketId, userId, action, oldValue = null, newValue = null) {
  await query(
    `INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value)
     VALUES ($1, $2, $3, $4, $5)`,
    [ticketId, userId || null, action,
      oldValue === null || oldValue === undefined ? null : String(oldValue),
      newValue === null || newValue === undefined ? null : String(newValue)]);
}

function emitUpdate(ticket, s) {
  realtime.emitTicket(ticket, 'ticket:update', s);
}

// ---------------------------------------------------------------------
// Observadores (voltaram em 07/12/2026): pessoas marcadas para acompanhar o chamado. Recebem os mesmos avisos
//   de quem está envolvido (mensagens, técnico, situação, previsão) e conseguem abrir o chamado e conversar nele.
//   Pode ser alguém da empresa do chamado (usuário ou gestor) ou da equipe da ORCIM.
//   Não é perfil nem permissão: qualquer pessoa marca, ao abrir o chamado ou depois, na página dele.
// ---------------------------------------------------------------------
const EQUIPE_ORCIM = ['admin', 'moderator', 'technician'];
const papelObservador = (u) => (u.role === 'admin' ? 'ORCIM' : u.role === 'moderator' ? 'ORCIM · Moderador'
  : u.role === 'technician' ? 'ORCIM · Técnico' : (u.role === 'admin_local' || Number(u.client_level) >= 2) ? 'Gestor' : 'Usuário');
// quem pode ser observador de um chamado da empresa: gente da empresa e a equipe da ORCIM (ids: só esses)
async function candidatosObservador(entityId, ids = null) {
  const { rows } = await query(
    `SELECT u.id, u.name, u.role, u.client_level, l.name AS location_name
       FROM users u LEFT JOIN locations l ON l.id = u.location_id
      WHERE u.active AND ($2::bigint[] IS NULL OR u.id = ANY($2::bigint[]))
        AND u.id NOT IN (SELECT user_id FROM integracao_chaves WHERE user_id IS NOT NULL)
        AND (u.entity_id = $1 OR u.id IN (SELECT user_id FROM user_entities WHERE entity_id = $1)
             OR u.role = ANY($3::text[]))
      ORDER BY (u.role = ANY($3::text[])), (u.role = 'admin_local' OR (u.role = 'client' AND u.client_level >= 2)) DESC, u.name
      LIMIT 500`, [entityId, ids, EQUIPE_ORCIM]);
  return rows.map((u) => ({ id: u.id, name: u.name, location_name: u.location_name, papel: papelObservador(u), orcim: EQUIPE_ORCIM.includes(u.role) }));
}
// grava os observadores (só os válidos; quem abriu o chamado já recebe tudo) e deixa escrito no chamado
// (14/12/2026) a conta do local (perfil Local: usuário da empresa ligado ao local e com o nome dele) acompanha
//   sozinha os chamados daquele local, como observadora
async function contasDoLocal(locationId) {
  if (!locationId) return [];
  const { rows } = await query(
    `SELECT u.id FROM users u JOIN locations l ON l.id = u.location_id
      WHERE u.location_id = $1 AND u.active AND u.role = 'client' AND lower(trim(u.name)) = lower(trim(l.name))`, [locationId]);
  return rows.map((r) => r.id);
}
async function adicionarObservadores(ticket, ids, actor, opcoes = {}) {
  const validos = ids.length ? await candidatosObservador(ticket.entity_id, ids) : [];
  const novos = [];
  for (const w of validos) {
    if (String(w.id) === String(ticket.requester_id)) continue;
    const ins = await query(
      `INSERT INTO ticket_watchers (ticket_id, user_id, added_by) VALUES ($1, $2, $3)
       ON CONFLICT (ticket_id, user_id) DO NOTHING RETURNING id`, [ticket.id, w.id, actor.id]);
    if (ins.rows.length) novos.push(w);
  }
  if (novos.length) {
    const nomes = novos.map((w) => w.name).join(', ');
    await addHistory(ticket.id, actor.id, 'watcher_added', null, nomes);
    await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`,
      [ticket.id, actor.id, opcoes.doLocal
        ? `${nomes} passou a acompanhar o chamado (observador), por ser a conta do local do chamado.`
        : `${actor.name} marcou ${nomes} para acompanhar o chamado (observador).`]);
  }
  return novos;
}

// Quem coordena (Administrador Mestre ou Moderador da ORCIM) vira o moderador do chamado ao fazer a triagem.
//   O Técnico também faz triagem, mas não vira o moderador; o Gestor (empresa cliente) não faz triagem (02/12/2026)
async function claimModerator(ticket, user) {
  if (!ticket.assigned_moderator_id && (isModerator(user) || isMaster(user))) {
    await query('UPDATE tickets SET assigned_moderator_id = $1 WHERE id = $2', [user.id, ticket.id]);
    await addHistory(ticket.id, user.id, 'moderator', null, user.name);
  }
}

// ----------------------------- validacoes -----------------------------

// Resolve a categoria: aceita uma simples (grava na complexa correspondente)
// ou uma complexa. Retorna { category_id, simple_category_id } ou { error }.
async function resolveCategory(categoryId, simpleCategoryId, perfil) {
  const id = simpleCategoryId || categoryId;
  if (!id) return { category_id: null, simple_category_id: null };
  const { rows } = await query('SELECT id, kind, maps_to_id, active, profile_id FROM categories WHERE id = $1', [id]);
  if (!rows.length || !rows[0].active) return { error: 'Categoria inválida.' };
  const c = rows[0];
  if (!mesmoPerfil(c, perfil)) return { error: 'Essa categoria não é do perfil de opções desta empresa.' };
  // Só categorias simples: o chamado grava direto na simples escolhida
  if (c.kind === 'simple') return { category_id: c.id, simple_category_id: c.id };
  return { category_id: c.id, simple_category_id: null };
}

async function resolveImpact(impactId, perfil) {
  if (!impactId) return null;
  const { rows } = await query('SELECT id, name, priority, profile_id FROM impact_levels WHERE id = $1 AND active', [impactId]);
  if (!rows.length || !mesmoPerfil(rows[0], perfil)) return null;
  return rows[0];
}

async function resolveLocation(locationId, entityId) {
  const { rows } = await query('SELECT id, name, entity_id, active FROM locations WHERE id = $1', [locationId]);
  if (!rows.length || !rows[0].active) return { error: 'Localização inválida.' };
  if (String(rows[0].entity_id) !== String(entityId)) return { error: 'A localização não pertence à empresa do chamado.' };
  return { location: rows[0] };
}

function validDate(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(Date.parse(v));
}

// ----------------------------- encerramento -----------------------------
const EQUIPMENT_ACTIONS = {
  repaired: 'Reparado / consertado no local',
  adjusted: 'Configurado / ajustado (sem troca de peça)',
  part_replaced: 'Peça trocada',
  replaced: 'Equipamento substituído por outro',
  sent_external: 'Enviado para manutenção externa',
  no_change: 'Nenhuma alteração no equipamento',
  discarded: 'Equipamento descartado / sem conserto',
  no_equipment: 'Não envolveu equipamento',
};

// Formulario de encerramento: o que aconteceu, causa, acao no equipamento e nota do usuario
// (21/12/2026) o fechamento só pergunta do equipamento no pedido de manutenção
async function pedeEquipamento(ticket) {
  if (!(await inventario.ligado())) return false;
  const { rows } = await query(`SELECT (COALESCE(sc.is_manutencao, FALSE) OR EXISTS (SELECT 1 FROM manutencoes mt WHERE mt.ticket_id = t.id)) AS sim
      FROM tickets t LEFT JOIN categories sc ON sc.id = COALESCE(t.simple_category_id, chama_simple_for(t.category_id)) WHERE t.id = $1`, [ticket.id]);
  return !!(rows[0] && rows[0].sim);
}

async function readResolution(body = {}, perfil, opts = {}) {
  // A causa e sempre obrigatoria
  const causeId = body.resolution_cause_id;
  if (!causeId || !/^\d+$/.test(String(causeId))) return { error: 'Escolha a causa do problema.' };
  const c = await query('SELECT id, name, profile_id, neutral, envolve_pessoa, grupo FROM resolution_causes WHERE id = $1 AND active', [causeId]);
  if (!c.rows.length || !mesmoPerfil(c.rows[0], perfil)) return { error: 'Causa inválida.' };
  const cause = c.rows[0];
  let notes = String(body.resolution_notes || body.comment || '').trim();
  let action = String(body.equipment_action || '');
  // nota: checklist de 5 itens (cada "sim" = 1 estrela); sem checklist, aceita a nota direta
  let rating = body.requester_rating;
  let criterios = null;
  if (body.requester_rating_criteria !== undefined && body.requester_rating_criteria !== null) {
    const c = avaliacao.lerChecklist(body.requester_rating_criteria);
    if (c.error) return { error: c.error };
    criterios = c.criterios; rating = c.nota;
  }
  const semNota = rating === undefined || rating === null || rating === '';
  const ratingComment = String(body.requester_rating_comment || '').trim() || null;
  // (21/12/2026) a ocorrência do chamado: quem causou (obrigatório nas causas de pessoa) e se atrapalhou a operação
  const ocorrencia = Ocorrencias.lerDoEncerramento(body, cause);
  if (ocorrencia.error) return { error: ocorrencia.error, campo: ocorrencia.campo };

  // Causa neutra (aberto por engano, duplicado...): o resto e opcional
  if (cause.neutral) {
    if (!notes) notes = `Encerrado sem atendimento: ${cause.name}.`;
    if (!EQUIPMENT_ACTIONS[action]) action = 'no_equipment';
    if (!semNota && !/^[0-5]$/.test(String(rating))) return { error: 'A nota vai de 0 a 5 estrelas.' };
    return { notes, cause, action, rating: semNota ? null : parseInt(rating, 10), ratingComment, criterios: semNota ? null : criterios, ocorrencia };
  }

  // (21/12/2026) o que aconteceu e o que foi feito é opcional; o equipamento só é obrigatório no pedido de manutenção
  if (!EQUIPMENT_ACTIONS[action]) {
    if (opts.equipamento) return { error: 'Informe o que aconteceu com o equipamento.', campo: 'equipment_action' };
    action = 'no_equipment';
  }
  if (semNota || !/^[0-5]$/.test(String(rating))) {
    return { error: 'Dê uma nota de 0 a 5 estrelas para o usuário.' };
  }
  return { notes, cause, action, rating: parseInt(rating, 10), ratingComment, criterios, ocorrencia };
}

async function saveResolution(ticket, user, r) {
  await query(
    `UPDATE tickets SET resolution_notes = $2, resolution_cause_id = $3, equipment_action = $4,
            requester_rating = $5, requester_rating_comment = $6, resolved_by_id = $7,
            requester_rating_criteria = $8, awaiting_evaluation = FALSE
     WHERE id = $1`,
    [ticket.id, r.notes || null, r.cause.id, r.action, r.rating, r.ratingComment, user.id, r.criterios ? JSON.stringify(r.criterios) : null]);
  // (14/12/2026) cada resolução guarda a sua avaliação (reaberto e resolvido de novo = 2ª avaliação; as duas contam)
  if (r.rating !== null && r.rating !== undefined) {
    await query(`INSERT INTO ticket_avaliacoes (ticket_id, tipo, ciclo, nota, comentario, criterios, por)
       VALUES ($1, 'equipe', (SELECT count(*) + 1 FROM ticket_avaliacoes WHERE ticket_id = $1 AND tipo = 'equipe'), $2, $3, $4, $5)`,
      [ticket.id, r.rating, r.ratingComment, r.criterios ? JSON.stringify(r.criterios) : null, user.id]);
  }
  await addHistory(ticket.id, user.id, 'resolution', null, `${r.cause.name} · ${EQUIPMENT_ACTIONS[r.action]}`);
  // (21/12/2026) a ocorrência do chamado (a que já estava ligada é atualizada; senão, nasce uma)
  const ocId = await Ocorrencias.registrarDoEncerramento(ticket, user, r);
  await addHistory(ticket.id, user.id, 'ocorrencia_registrada', null, `OC-${ocId} · ${r.cause.name}${r.ocorrencia && r.ocorrencia.pessoa_nome ? ` · ${r.ocorrencia.pessoa_nome}` : ''}`);
  // registra no historico de manutencoes do equipamento vinculado
  if (ticket.asset_id && !['no_change', 'no_equipment'].includes(r.action)) {
    await query(
      `INSERT INTO asset_maintenances (asset_id, description, created_by) VALUES ($1, $2, $3)`,
      [ticket.asset_id, `#${ticket.id}: ${EQUIPMENT_ACTIONS[r.action]}${r.notes ? ` — ${r.notes}` : ''}`, user.id]).catch(() => {});
  }
}

// ---------------------------------------------------------------------
// Lista de chamados (painel, filtros e portal do cliente)
// ---------------------------------------------------------------------
router.get('/', async (req, res) => {
  const {
    status, priority, entity_id, assigned, requester, q, limit,
    watching, location_id, impact_id, category_id,
  } = req.query;
  const scope = scopeConditions(req.user, 1);
  const conds = [];
  const params = [...scope.params];
  const frag = (sql, val) => {
    const parts = Array.isArray(val) ? val : [val];
    const offset = params.length;
    parts.forEach((v) => params.push(v));
    let i = offset;
    conds.push(sql.replace(/\?/g, () => `$${++i}`));
  };

  if (status === 'open') frag(`t.status NOT IN (6,7)`, []);
  else if (status === 'closed') frag(`t.status IN (6,7)`, []);
  else if (status && /^\d+$/.test(status)) frag(`t.status = ?`, parseInt(status, 10));
  // (14/12/2026) resolvidos nos últimos N dias (o carrossel do topo do chamado)
  const diasResolvidos = parseInt(req.query.resolvidos_dias, 10);
  if (diasResolvidos > 0 && diasResolvidos <= 90) frag(`t.status IN (5,6) AND COALESCE(t.resolved_at, t.closed_at) >= now() - make_interval(days => ?::int)`, diasResolvidos);

  if (priority && /^\d+$/.test(priority)) frag(`t.priority = ?`, parseInt(priority, 10));
  if (impact_id && /^\d+$/.test(impact_id)) frag(`t.impact_id = ?`, impact_id);
  if (entity_id && /^\d+$/.test(entity_id)) frag(`t.entity_id = ?`, parseInt(entity_id, 10));
  if (location_id && /^\d+$/.test(location_id)) frag(`t.location_id = ?`, location_id);
  if (category_id && /^\d+$/.test(category_id)) {
    // inclui as subcategorias
    frag(`t.category_id IN (WITH RECURSIVE d AS (SELECT id FROM categories WHERE id = ?
           UNION ALL SELECT c.id FROM categories c JOIN d ON c.parent_id = d.id) SELECT id FROM d)`, category_id);
  }
  // (14/12/2026) os que eu resolvi também contam como meus (mesmo se o técnico do chamado for outro)
  if (assigned === 'me') frag(`(t.assigned_user_id = ? OR t.resolved_by_id = ?)`, [req.user.id, req.user.id]);
  else if (assigned && /^\d+$/.test(assigned)) frag(`t.assigned_user_id = ?`, parseInt(assigned, 10));
  else if (assigned === 'none') frag(`t.assigned_user_id IS NULL`, []);
  if (requester === 'me') frag(`t.requester_id = ?`, req.user.id);
  else if (requester && /^\d+$/.test(requester)) frag(`t.requester_id = ?`, parseInt(requester, 10));
  // "Meus chamados": os que eu abri, os que estao comigo (tecnico) e os que acompanho (observador)
  if (req.query.mine === 'me') {
    frag(`(t.requester_id = ? OR t.assigned_user_id = ? OR t.resolved_by_id = ?
           OR EXISTS (SELECT 1 FROM ticket_watchers w3 WHERE w3.ticket_id = t.id AND w3.user_id = ?))`, [req.user.id, req.user.id, req.user.id, req.user.id]);
  }
  if (watching === 'me') frag(`EXISTS (SELECT 1 FROM ticket_watchers w2 WHERE w2.ticket_id = t.id AND w2.user_id = ?)`, req.user.id);
  if (q && /^#?\d+$/.test(String(q).trim())) {
    frag(`(t.id = ? OR t.number ILIKE ?)`, [parseInt(String(q).replace('#', ''), 10), `%${String(q).replace('#', '')}%`]);
  } else if (q) {
    frag(`(t.title ILIKE ? OR t.description ILIKE ? OR t.number ILIKE ?)`,
      [`%${q}%`, `%${q}%`, `%${q}%`]);
  }

  const where = ['TRUE', ...conds].join(' AND ');
  const lim = Math.min(parseInt(limit, 10) || 200, 500);
  const { rows } = await queryListas(
    `${TICKET_SELECT_LISTA} WHERE (${where}) ${scope.sql ? 'AND ' + scope.sql : ''}
     ORDER BY ${req.query.sort === 'number' ? 't.id DESC' : 't.updated_at DESC'} LIMIT ${lim}`, params);
  res.json(rows.map((r) => decorate(r, req.user)));
});

// ---------------------------------------------------------------------
// (09/12/2026) Meus chamados em abas: quantos chamados em aberto em cada aba (abertos por mim, como observador,
//   atribuídos a mim, todos os meus e, para o gestor, os da equipe = tudo o que ele vê das empresas dele)
// ---------------------------------------------------------------------
// (22/12/2026) Chamado parecido: ao abrir, o mesmo tipo de problema já aberto no mesmo local. É só um aviso, não impede.
//   O que a pessoa não pode ver (de um colega) volta sem número, título nem nome: só que existe e desde quando.
//   Fora: pedidos (material e manutenção) e os tipos que são de cada pessoa (acesso, funcionário novo) ou vagos (Outros).
const SEM_PARECIDO = /^outr|funcion[aá]ri|senha/i;
router.get('/parecidos', async (req, res) => {
  const u = req.user;
  const loc = String(req.query.location_id || ''); const cat = String(req.query.categoria || '');
  if (!/^\d{1,15}$/.test(loc) || !/^\d{1,15}$/.test(cat)) return res.status(422).json({ error: 'Informe o local e o tipo do problema.' });
  const local = (await query('SELECT entity_id FROM locations WHERE id = $1', [loc])).rows[0];
  const permitidos = locaisPermitidos(u);
  if (!local || !canAccessEntity(u, local.entity_id) || (permitidos && !permitidos.includes(Number(loc)))) return res.status(403).json({ error: 'Você não abre chamado para este local.' });
  const tipo = (await query('SELECT name, is_material, is_manutencao FROM categories WHERE id = $1', [cat])).rows[0];
  if (!tipo || tipo.is_material || tipo.is_manutencao || SEM_PARECIDO.test(tipo.name)) return res.json({ tipo: tipo ? tipo.name : null, itens: [] });
  const { rows } = await query(
    `${TICKET_SELECT} WHERE t.location_id = $1 AND t.status IN (1,2,3,4) AND COALESCE(t.simple_category_id, chama_simple_for(t.category_id)) = $2
      ORDER BY t.created_at DESC LIMIT 5`, [loc, cat]);
  res.json({ tipo: tipo.name, itens: rows.map((t) => (canViewTicket(u, t)
    ? { id: t.id, title: t.title, status: t.status, created_at: t.created_at, tecnico: t.assigned_name || null, meu: String(t.requester_id) === String(u.id) }
    : { id: null, status: t.status, created_at: t.created_at })) });
});

router.get('/contagem-abas', async (req, res) => {
  const scope = scopeConditions(req.user, 2);
  const obs = (a) => `EXISTS (SELECT 1 FROM ticket_watchers ${a} WHERE ${a}.ticket_id = t.id AND ${a}.user_id = $1)`;
  const { rows: [c] } = await query(
    `SELECT count(*) FILTER (WHERE t.requester_id = $1)::int AS abertos,
            count(*) FILTER (WHERE ${obs('wa')})::int AS observador,
            count(*) FILTER (WHERE t.assigned_user_id = $1 OR t.resolved_by_id = $1)::int AS comigo,
            count(*) FILTER (WHERE t.requester_id = $1 OR t.assigned_user_id = $1 OR t.resolved_by_id = $1 OR ${obs('wb')})::int AS todos,
            count(*)::int AS equipe
       FROM tickets t
      WHERE t.status NOT IN (6,7) ${scope.sql ? 'AND ' + scope.sql : ''}`, [req.user.id, ...scope.params]);
  res.json(c);
});

// ---------------------------------------------------------------------
// Calendario (data em que o solicitante precisa do chamado resolvido)
// ---------------------------------------------------------------------
function rangeFrom(req) {
  const { from, to } = req.query;
  if (!validDate(from) || !validDate(to)) return null;
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (days < 0 || days > 62) return null;
  return [from, to];
}

// Carga por dia, para o calendario de "Novo chamado": quantos chamados ainda
// nao resolvidos (de todas as empresas) precisam ficar prontos em cada dia.
// So numeros: nenhum detalhe dos chamados de outras pessoas.
router.get('/calendar/load', async (req, res) => {
  const range = rangeFrom(req);
  if (!range) return res.status(422).json({ error: 'Período inválido.' });
  const { rows } = await query(
    `SELECT to_char(needed_by, 'YYYY-MM-DD') AS day, count(*)::int AS n
     FROM tickets WHERE needed_by BETWEEN $1 AND $2 AND status IN (1,2,3,4)
     GROUP BY 1`, range);
  const out = {};
  rows.forEach((r) => { out[r.day] = r.n; });
  res.json(out);
});

// Chamados que o usuario ve, pela data de necessidade (painel)
// ---------------------------------------------------------------------
// Em atendimento: o chamado que o técnico (ou o Administrador Mestre) está atendendo agora.
//   GET  /tickets/atendimento          -> o meu atual + os meus chamados em aberto (por urgência)
//   POST /tickets/:id/atender          -> passa a atender este (troca o anterior)
//   POST /tickets/atendimento/parar    -> para de atender (pausa)
// Começar a atender um chamado Novo/Atribuído muda o status para "Em andamento".
// Ao resolver, fechar, cancelar ou trocar o técnico, o "em atendimento" é limpo sozinho.
// ---------------------------------------------------------------------
const podeAtender = (u) => isMaster(u) || has(u, 'ticket.work');

router.get('/atendimento', async (req, res) => {
  const u = req.user;
  if (!podeAtender(u)) return res.json({ pode: false, atual: null, meus: [] });
  const me = await query('SELECT working_ticket_id, working_since FROM users WHERE id = $1', [u.id]);
  const atualId = me.rows[0]?.working_ticket_id || null;
  const { rows } = await queryListas(
    `${TICKET_SELECT_LISTA} WHERE t.assigned_user_id = $1 AND t.status NOT IN (5,6,7)
     ORDER BY t.priority DESC, t.needed_by NULLS LAST, t.created_at`, [u.id]);
  let atual = atualId ? rows.find((r) => String(r.id) === String(atualId)) : null;
  if (atualId && !atual) {
    const t = await loadTicket(atualId);
    atual = t && ![5, 6, 7].includes(t.status) && canViewTicket(u, t) ? t : null;
    if (!atual) await query('UPDATE users SET working_ticket_id = NULL, working_since = NULL WHERE id = $1', [u.id]);
  }
  res.json({
    pode: true,
    desde: atual ? me.rows[0].working_since : null,
    atual: atual ? decorate(atual, u) : null,
    meus: rows.map((r) => decorate(r, u)),
  });
});

router.post('/atendimento/parar', async (req, res) => {
  await query('UPDATE users SET working_ticket_id = NULL, working_since = NULL WHERE id = $1', [req.user.id]);
  realtime.emitBroadcastRoles(['admin', 'moderator', 'technician'], 'equipe:atendimento', { user_id: req.user.id });
  res.json({ ok: true });
});

// (17/12/2026) Solicitar fechamento: alguém da equipe da ORCIM pede o fechamento, com o motivo. O chamado continua aberto
//   para o técnico responsável (recebe o aviso e fecha, ou não). Sai sozinho ao resolver, fechar ou cancelar (gatilho no banco).
const MOTIVOS_FECHAMENTO = ['Já resolvido', 'Resolvido em outro chamado (duplicado)', 'Sem retorno de quem pediu', 'Não é com a T.I.', 'Outro'];
router.post('/:id/fechamento-solicitado', async (req, res) => {
  const user = req.user;
  if (!ehEquipeOrcim(user)) return res.status(403).json({ error: 'Só a equipe da ORCIM pode solicitar o fechamento.' });
  const ticket = await loadTicket(req.params.id);
  if (!ticket || !canViewTicket(user, ticket)) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (![1, 2, 3, 4].includes(ticket.status)) return res.status(422).json({ error: 'Este chamado já foi resolvido, fechado ou cancelado.' });
  const motivo = String((req.body && req.body.motivo) || '').trim();
  const detalhe = String((req.body && req.body.detalhe) || '').trim().replace(/\s+/g, ' ').slice(0, 300);
  if (!MOTIVOS_FECHAMENTO.includes(motivo)) return res.status(422).json({ error: 'Escolha o motivo.' });
  if (motivo === 'Outro' && detalhe.length < 3) return res.status(422).json({ error: 'Conte o motivo.', campo: 'detalhe' });
  const texto = detalhe ? `${motivo}: ${detalhe}` : motivo;
  await query('UPDATE tickets SET fechamento_pedido_por = $2, fechamento_pedido_em = now(), fechamento_motivo = $3 WHERE id = $1', [ticket.id, user.id, texto]);
  await addHistory(ticket.id, user.id, 'fechamento_solicitado', null, texto);
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'internal', $3)",
    [ticket.id, user.id, `${user.name} solicitou o fechamento do chamado. Motivo: ${texto}`]);
  if (ticket.assigned_user_id && String(ticket.assigned_user_id) !== String(user.id)) {
    await notify.createInApp(ticket.assigned_user_id, `#${ticket.id}: fechamento solicitado`, `${user.name} pediu para fechar o chamado. Motivo: ${texto}`, ticket.id).catch(() => {});
  }
  const updated = await loadTicket(ticket.id);
  emitUpdate(updated, await notify.summary(updated));
  res.json({ ok: true, ticket: decorate(updated, user) });
});
// retirar a solicitação (qualquer pessoa da equipe da ORCIM)
router.delete('/:id/fechamento-solicitado', async (req, res) => {
  const user = req.user;
  if (!ehEquipeOrcim(user)) return res.status(403).json({ error: 'Só a equipe da ORCIM mexe na solicitação de fechamento.' });
  const ticket = await loadTicket(req.params.id);
  if (!ticket || !canViewTicket(user, ticket)) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!ticket.fechamento_pedido_em) return res.status(422).json({ error: 'Este chamado não tem fechamento solicitado.' });
  await query('UPDATE tickets SET fechamento_pedido_por = NULL, fechamento_pedido_em = NULL, fechamento_motivo = NULL WHERE id = $1', [ticket.id]);
  await addHistory(ticket.id, user.id, 'fechamento_retirado', ticket.fechamento_motivo, null);
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'internal', $3)",
    [ticket.id, user.id, `${user.name} retirou a solicitação de fechamento.`]);
  const updated = await loadTicket(ticket.id);
  emitUpdate(updated, await notify.summary(updated));
  res.json({ ok: true, ticket: decorate(updated, user) });
});

router.post('/:id/atender', async (req, res) => {
  const u = req.user;
  if (!podeAtender(u)) return res.status(403).json({ error: 'Seu perfil não atende chamados.' });
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if ([5, 6, 7].includes(ticket.status)) return res.status(422).json({ error: 'Este chamado já foi resolvido, fechado ou cancelado.' });
  // só o técnico do chamado (o Administrador Mestre pode atender qualquer um que esteja com ele)
  if (String(ticket.assigned_user_id || '') !== String(u.id)) {
    return res.status(422).json({ error: 'Só dá para atender um chamado que está com você. Assuma ou peça a atribuição antes.' });
  }
  await query('UPDATE users SET working_ticket_id = $1, working_since = now() WHERE id = $2', [ticket.id, u.id]);
  if ([1, 2].includes(ticket.status)) {
    await query('UPDATE tickets SET status = 3 WHERE id = $1', [ticket.id]);
    await query('INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id) VALUES ($1, $2, 3, $3)',
      [ticket.id, ticket.status, u.id]);
    await addHistory(ticket.id, u.id, 'status', notify.STATUS_LABELS[ticket.status], notify.STATUS_LABELS[3]);
    await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content, new_status) VALUES ($1, $2, 'system', $3, 3)`,
      [ticket.id, u.id, `${u.name} começou a atender o chamado.`]);
  }
  const updated = await loadTicket(ticket.id);
  emitUpdate(updated, await notify.summary(updated));
  realtime.emitBroadcastRoles(['admin', 'moderator', 'technician'], 'equipe:atendimento', { user_id: u.id, ticket_id: ticket.id });
  res.json({ ok: true, ticket: decorate(updated, u) });
});

// Ultimos comentarios de varios chamados (previa no calendario: passar o mouse num dia).
// So chamados que a pessoa pode ver; notas internas so para quem pode le-las.
router.get('/comments-preview', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter((x) => /^\d+$/.test(x)).slice(0, 500).map(Number);
  if (!ids.length) return res.json({});
  const scope = scopeConditions(req.user, 2);
  const kinds = canInternal(req.user) ? "'comment','note','internal'" : "'comment','note'";
  const { rows } = await query(
    `SELECT ticket_id, quem, texto, quando FROM (
       SELECT m.ticket_id, u.name AS quem, m.content AS texto, m.created_at AS quando,
              row_number() OVER (PARTITION BY m.ticket_id ORDER BY m.created_at DESC) AS n
       FROM ticket_messages m
       JOIN users u ON u.id = m.user_id
       JOIN tickets t ON t.id = m.ticket_id
       WHERE m.ticket_id = ANY($1::bigint[]) AND m.kind IN (${kinds})
       ${scope.sql ? 'AND ' + scope.sql : ''}
     ) x WHERE n <= 3 ORDER BY ticket_id, quando DESC`, [ids, ...scope.params]);
  const out = {};
  rows.forEach((r) => { (out[r.ticket_id] = out[r.ticket_id] || []).push({ quem: r.quem, texto: r.texto, quando: r.quando }); });
  res.json(out);
});

router.get('/calendar', async (req, res) => {
  const range = rangeFrom(req);
  if (!range) return res.status(422).json({ error: 'Período inválido.' });
  const scope = scopeConditions(req.user, 3);
  const params = [...range, ...scope.params];
  const conds = ['t.needed_by IS NOT NULL', 't.status NOT IN (7)'];
  if (req.query.entity_id && /^\d+$/.test(req.query.entity_id)) {
    params.push(parseInt(req.query.entity_id, 10)); conds.push(`t.entity_id = $${params.length}`);
  }
  const scopeSql = scope.sql ? `AND ${scope.sql}` : '';
  const { rows } = await queryListas(
    `${TICKET_SELECT_LISTA} WHERE ${conds.join(' AND ')}
       AND ((t.needed_by BETWEEN $1 AND $2) OR (t.needed_by < $1 AND t.status IN (1,2,3,4) AND $1 <= CURRENT_DATE))
       ${scopeSql}
     ORDER BY t.needed_by, t.priority DESC LIMIT 1000`, params);
  res.json(rows.map((r) => decorate(r, req.user)));
});

// ---------------------------------------------------------------------
// Abertura de chamado
// ---------------------------------------------------------------------
// Equipamento (com etiqueta): tem etiqueta, ou é contado por unidade e não é periférico nem consumível
const CONSUMIVEL_NOME = /(toner|cartucho|tinta|cilindro|drum|papel|bobina|etiqueta|pilha|bateria|fita|refil)/i;
const ehEquipamento = (a) => !!a.asset_tag || (a.controle !== 'quantidade' && !['periferico', 'consumivel'].includes(InvCat.grupo(a.type)) && !CONSUMIVEL_NOME.test(a.name || ''));

// Abrir chamado: o mesmo caminho para a tela e para a integração do SGO (publicoSgo.js chama criarChamado)
// WhatsApp com DDD: só os números do celular, sem o 55 do Brasil ('' = vazio; false = sem o DDD ou incompleto).
//   Sempre 11 números, como (31) 9xxxx-xxxx. O mesmo do ui.js
function zapDigitos(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 12 && d.startsWith('0')) d = d.slice(1);
  return /^[1-9][1-9]9\d{8}$/.test(d) ? d : false;
}

async function criarChamado(req, res) {
  const {
    title, category_id, simple_category_id, priority, entity_id, due_at,
    impact_id, needed_by, location_id, materials,
  } = req.body || {};
  // (22/12/2026) inventário desligado: o chamado abre sem equipamento e sem manutenção
  const comInventario = await inventario.ligado();
  const asset_id = comInventario ? (req.body || {}).asset_id : null;
  // Pedido de material: itens da lista (o texto vira opcional)
  //   cada linha pode trazer a metragem (cabos) e a impressora (toner / cilindro); o mesmo material pode vir
  //   em mais de uma linha (ex.: 2 cabos de 3 m e 1 de 10 m)
  const itensPedidos = Array.isArray(materials)
    ? materials.map((m) => {
      const met = Number(String(m.metragem ?? '').replace(',', '.'));
      const imp = String(m.para_asset_id ?? '');
      return { id: parseInt(m.material_id, 10), qtd: parseInt(m.quantity, 10),
        metragem: Number.isFinite(met) && met > 0 && met <= 300 ? Math.round(met * 10) / 10 : null,
        para_asset_id: comInventario && /^\d+$/.test(imp) ? imp : null, impNaoSei: imp === 'nao_sei',
        // sem o inventário, a impressora do toner vai escrita (modelo ou onde fica)
        impTexto: String(m.para_texto ?? '').trim().replace(/\s+/g, ' ').slice(0, 80) || null };
    }).filter((m) => m.id > 0 && m.qtd > 0 && m.qtd <= 999).slice(0, 60)
    : [];
  let description = req.body?.description;
  let materiaisOk = [];
  if (itensPedidos.length) {
    const { rows } = await query('SELECT id, name, unit, tipo, asset_type FROM materials WHERE active AND id = ANY($1::bigint[])',
      [itensPedidos.map((m) => m.id)]);
    const mapa = new Map(rows.map((r) => [r.id, r]));
    materiaisOk = itensPedidos.filter((m) => mapa.has(String(m.id)) || mapa.has(m.id))
      .map((m) => ({ ...(mapa.get(String(m.id)) || mapa.get(m.id)), qtd: m.qtd, metragem: m.metragem, para_asset_id: m.para_asset_id, impNaoSei: m.impNaoSei, impTexto: m.impTexto }));
  }
  // o texto do detalhe (a impressora entra depois de conferir que é da empresa do chamado)
  const detalheDe = (m, imp) => [m.metragem ? `${String(m.metragem).replace('.', ',')} m` : '',
    imp ? `impressora ${imp.asset_tag ? `${imp.asset_tag} · ` : ''}${imp.name}${imp.model && !String(imp.name).includes(imp.model) ? ` ${imp.model}` : ''}`
      : m.impTexto ? `impressora: ${m.impTexto}` : m.impNaoSei ? 'impressora: não sei qual (a TI confere)' : ''].filter(Boolean).join(' · ') || null;
  materiaisOk.forEach((m) => { m.detalhe = detalheDe(m, null); });
  // itens que a pessoa não achou na lista e sugeriu (a ORCIM cadastra o material e ele entra no pedido)
  const TIPOS_MAT = ['consumivel', 'periferico', 'equipamento'];
  const sugestoes = Array.isArray(req.body?.sugestoes) ? req.body.sugestoes.slice(0, 10).map((s) => ({
    name: String(s?.name || '').trim().slice(0, 120), qtd: Math.min(999, Math.max(1, parseInt(s?.quantity, 10) || 1)),
    tipo: TIPOS_MAT.includes(String(s?.tipo)) ? String(s.tipo) : null,
  })).filter((s) => s.name) : [];
  if (materiaisOk.length || sugestoes.length) {
    const NOME_TIPO = { consumivel: 'consumível', periferico: 'periférico', equipamento: 'equipamento' };
    const lista = [
      ...materiaisOk.map((m) => `- ${m.qtd} ${m.unit || 'un'} · ${m.name}${m.detalhe ? ` — ${m.detalhe}` : ''} (${NOME_TIPO[m.tipo] || 'periférico'})`),
      ...sugestoes.map((s) => `- ${s.qtd} un · ${s.name} (sugestão: ainda não está na lista${s.tipo ? `; ${NOME_TIPO[s.tipo]}` : ''})`),
    ].join('\n');
    const obs = String(description || '').trim();
    description = `Requisição de materiais:\n${lista}${obs ? `\n\nObservações: ${obs}` : ''}`;
  }
  const obsOriginal = String(req.body?.description || '').trim();
  if (!description || !String(description).trim()) {
    const cid = parseInt(simple_category_id || category_id, 10);
    const mat = cid ? (await query('SELECT is_material FROM categories WHERE id = $1', [cid])).rows[0] : null;
    return res.status(422).json({ error: mat?.is_material ? 'Escolha pelo menos um material da lista.' : 'Conte o que está acontecendo.' });
  }
  const user = req.user;
  if (!has(user, 'ticket.create')) return res.status(403).json({ error: 'Seu perfil não pode abrir chamados.' });
  // observadores (opcional): pessoas da empresa ou da ORCIM que vão acompanhar este chamado
  const idsObservadores = Array.isArray(req.body?.observadores)
    ? [...new Set(req.body.observadores.map(String).filter((x) => /^\d+$/.test(x) && x !== String(user.id)))].slice(0, 20) : [];
  // Quem está pedindo (03/12/2026, opcionais): o nome e o WhatsApp com DDD de quem abriu. A conta do local é usada
  //   por várias pessoas; o técnico chama no WhatsApp pelo botão do chamado
  // (14/12/2026) conta de uma pessoa só: o nome vem preenchido com o da conta. (16/12/2026) Dá para trocar (abrir para um
  //   gerente, por exemplo); sem nome, fica o da conta
  const contatoNome = String(req.body?.contato_nome || '').trim().replace(/\s+/g, ' ').slice(0, 120)
    || (ehContaPessoal(user) ? (String(user.name || '').trim() || null) : null);
  // (10/12/2026) notebook para colaborador novo: nome completo e WhatsApp com DDD + 9 dígitos (obrigatórios quando vem)
  let novoColab = null;
  if (req.body?.novo_colaborador) {
    const nc = req.body.novo_colaborador;
    const ncNome = String(nc.nome || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    const ncZap = String(nc.whatsapp || '').replace(/\D/g, '').replace(/^55(?=\d{11}$)/, '');
    if (ncNome.split(' ').length < 2) return res.status(422).json({ error: 'Escreva o nome completo do colaborador novo.' });
    if (!/^\d{2}9\d{8}$/.test(ncZap)) return res.status(422).json({ error: 'O WhatsApp do colaborador novo precisa do DDD e dos 9 dígitos do celular, ex.: (31) 98765-4321.' });
    novoColab = { nome: ncNome, zap: ncZap };
  }
  const contatoCargo = String(req.body?.contato_cargo || '').trim().replace(/\s+/g, ' ').slice(0, 80) || null;
  const contatoZap = zapDigitos(req.body?.contato_whatsapp);
  if (contatoZap === false) return res.status(422).json({ error: 'WhatsApp: o DDD e o número do celular, 11 números, como (31) 98765-4321. Ou deixe em branco.' });

  // Empresa do chamado: a equipe escolhe; os demais abrem para a propria empresa
  // (o gestor pode escolher entre as empresas que acompanha)
  let entId = entity_id || null;
  if (!seesAll(user)) {
    entId = entId && canAccessEntity(user, entId) ? entId : user.entity_id;
  }
  if (!entId) return res.status(422).json({ error: 'Informe a empresa do chamado.' });
  // impressora do toner / cilindro: só vale uma impressora da empresa do chamado
  const idsImp = [...new Set(materiaisOk.map((m) => m.para_asset_id).filter(Boolean))];
  if (idsImp.length) {
    const imps = (await query('SELECT id, name, asset_tag, model FROM assets WHERE id = ANY($1::bigint[]) AND entity_id = $2', [idsImp, entId])).rows;
    const porId = new Map(imps.map((a) => [String(a.id), a]));
    materiaisOk.forEach((m) => {
      const a = m.para_asset_id ? porId.get(String(m.para_asset_id)) : null;
      if (!a) m.para_asset_id = null;
      m.detalhe = detalheDe(m, a);
    });
    const NOME_TIPO2 = { consumivel: 'consumível', periferico: 'periférico', equipamento: 'equipamento' };
    const linhas = description.split('\n');
    const ini = linhas.indexOf('Requisição de materiais:');
    if (ini >= 0) {
      materiaisOk.forEach((m, i) => { linhas[ini + 1 + i] = `- ${m.qtd} ${m.unit || 'un'} · ${m.name}${m.detalhe ? ` — ${m.detalhe}` : ''} (${NOME_TIPO2[m.tipo] || 'periférico'})`; });
      description = linhas.join('\n');
    }
  }
  void obsOriginal;

  // Categoria (obrigatoria), do perfil de opções da empresa
  const perfilEnt = await perfilDaEmpresa(entId);
  const cat = await resolveCategory(category_id, simple_category_id, perfilEnt);
  if (cat.error) return res.status(422).json({ error: cat.error });
  if (!cat.category_id) return res.status(422).json({ error: 'Escolha a categoria do chamado.' });
  const catFlags = (await query('SELECT is_material, requires_asset, is_manutencao, extras FROM categories WHERE id = $1', [cat.simple_category_id || cat.category_id])).rows[0] || {};
  if (!comInventario) {
    if (catFlags.is_manutencao) return res.status(422).json({ error: 'Os pedidos de manutenção estão desligados junto com o inventário. Escolha o tipo do problema (ex.: Computador com problema).' });
    catFlags.requires_asset = false;
    if (catFlags.extras) catFlags.extras = { ...catFlags.extras, manutencao: false };
  }
  // (07/12/2026) Materiais junto: categoria comum com a chave "Pedido de materiais" ligada (ex.: funcionário novo + o que ele vai usar).
  //   O texto da pessoa continua sendo a descrição e a lista dos itens vai embaixo; sem a opção, os itens são ignorados.
  const materiaisJunto = !catFlags.is_material && !catFlags.is_manutencao && (materiaisOk.length > 0 || sugestoes.length > 0);
  if (materiaisJunto) {
    if (!(catFlags.extras && catFlags.extras.materiais)) {
      materiaisOk = []; sugestoes.length = 0; description = obsOriginal;
    } else {
      if (!obsOriginal) return res.status(422).json({ error: 'Conte o que você precisa (os materiais vão junto).' });
      const corte = description.lastIndexOf(`\n\nObservações: ${obsOriginal}`);
      description = `${obsOriginal}\n\n${corte >= 0 ? description.slice(0, corte) : description}`;
    }
    if (!String(description || '').trim()) return res.status(422).json({ error: 'Conte o que está acontecendo.' });
  }
  if (catFlags.is_material && !materiaisOk.length && !sugestoes.length) {
    return res.status(422).json({ error: 'Escolha pelo menos um material da lista.' });
  }
  // Categoria que pede equipamento: o item pela etiqueta, "não se aplica" ou "não encontrei a etiqueta". Sem nada
  //   (a escolha neutra "Clique caso deseje marcar a etiqueta", 07/12/2026), o chamado segue sem equipamento.
  const escolhaEquip = String(req.body?.asset_escolha || '');
  let assetPendente = false; let assetNaoAplica = false;
  // Solicitar manutenção: só equipamento com etiqueta (periféricos e consumíveis não entram).
  //   Vale o equipamento do local ou o que está com a própria pessoa (ex.: notebook de quem roda os postos).
  let manutAsset = null;
  // (07/12/2026) Manutenção junto: categoria comum com a chave "Manutenção" ligada (o equipamento vem em manutencao_junto)
  const idManut = catFlags.is_manutencao ? asset_id
    : (catFlags.extras && catFlags.extras.manutencao && !catFlags.is_material ? req.body?.manutencao_junto?.asset_id : null);
  // (10/12/2026) não sabe o número da etiqueta: abre sem o equipamento; a TI marca depois e aí a manutenção abre
  const manutNaoSei = catFlags.is_manutencao ? (!asset_id && escolhaEquip === 'nao_sei')
    : !!(catFlags.extras && catFlags.extras.manutencao && !catFlags.is_material && req.body?.manutencao_junto?.nao_sei);
  if ((catFlags.is_manutencao || idManut) && !manutNaoSei) {
    const a = /^\d+$/.test(String(idManut || '')) ? (await query('SELECT id, name, asset_tag, status, entity_id, location_id, controle, type, responsible_user_id FROM assets WHERE id = $1', [idManut])).rows[0] : null;
    if (!a) return res.status(422).json({ error: 'Escolha o equipamento que precisa de manutenção.', asset_obrigatorio: true });
    if (!catFlags.is_manutencao && String(a.entity_id) !== String(entId)) return res.status(422).json({ error: 'Esse equipamento não é da empresa do chamado.' });
    if (!ehEquipamento(a)) return res.status(422).json({ error: 'Só equipamentos com etiqueta (computador, notebook, impressora...) entram em manutenção. Periféricos e consumíveis você pede em Requisição de materiais.' });
    if (['DISPOSED', 'LOST', 'ORDERED'].includes(a.status)) return res.status(422).json({ error: 'Esse equipamento não está em uso (descartado, extraviado ou ainda não chegou).' });
    const locaisManut = locaisPermitidos(user);
    if (locaisManut !== null && !locaisManut.includes(Number(a.location_id)) && String(a.responsible_user_id || '') !== String(user.id)) {
      return res.status(403).json({ error: 'Você só pede manutenção dos equipamentos dos locais que atende ou que estão com você.' });
    }
    const aberta = (await query(`SELECT id FROM manutencoes WHERE asset_id = $1 AND status NOT IN ('devolvida','sem_conserto','cancelada')`, [a.id])).rows[0];
    if (aberta) return res.status(409).json({ error: 'Esse equipamento já está em manutenção. Acompanhe em Itens em manutenção.', manutencao_id: aberta.id });
    manutAsset = a;
  }
  if (manutNaoSei) assetPendente = true;
  if (catFlags.requires_asset && !catFlags.is_manutencao && !asset_id) {
    if (escolhaEquip === 'nao_encontrei') assetPendente = true;
    else if (escolhaEquip === 'nao_aplica') assetNaoAplica = true;
  }

  // Urgencia (obrigatoria). Compatibilidade: se vier so a prioridade antiga, converte.
  let impact = await resolveImpact(impact_id, perfilEnt);
  if (!impact && priority) {
    const { rows } = await query(
      `SELECT id, name, priority FROM impact_levels
       WHERE active AND priority = $1 AND COALESCE(profile_id, 0) = COALESCE($2::bigint, 0)
       ORDER BY sort_order LIMIT 1`,
      [Math.min(Math.max(parseInt(priority, 10) || 2, 1), 4), perfilEnt]);
    impact = rows[0] || null;
  }
  if (!impact) return res.status(422).json({ error: 'Informe se isso está afetando a operação (urgência).' });

  // Localizacao: informada, ou o posto do usuario; obrigatoria se a empresa tem postos
  let locId = location_id || null;
  if (!locId && user.location_id && String(user.entity_id) === String(entId)) locId = user.location_id;
  if (locId) {
    const loc = await resolveLocation(locId, entId);
    if (loc.error) return res.status(422).json({ error: loc.error });
  } else if (!req.semLocalOk) { // a integração do SGO abre o "chamado perdido" sem local (o CNPJ não bateu): a TI escolhe depois
    const { rows } = await query('SELECT 1 FROM locations WHERE entity_id = $1 AND active LIMIT 1', [entId]);
    if (rows.length) return res.status(422).json({ error: 'Informe onde está acontecendo (localização).' });
  }

  // (03/12/2026) Requisição de materiais: o perfil Usuário só pede itens para entrega nos locais que atende
  //   (o do cadastro e, desde 09/12/2026, os de "Locais que atende" no cadastro). O gestor e a equipe da TI pedem para
  //   qualquer local da empresa.
  const locaisPedido = catFlags.is_material ? locaisPermitidos(user) : null;
  if (locaisPedido !== null) {
    if (!locaisPedido.length) return res.status(403).json({ error: 'Seu usuário não está ligado a um local. Peça ao gestor para escolher o local no seu cadastro.' });
    if (locId && !locaisPedido.includes(Number(locId))) {
      return res.status(403).json({ error: locaisPedido.length > 1 ? 'Você só pode pedir itens para entrega nos locais que atende.' : 'Você só pode pedir itens para entrega no seu local. Para outro local, peça ao gestor.' });
    }
    if (!locId && String(user.entity_id) === String(entId)) locId = locaisPedido.includes(Number(user.location_id)) ? user.location_id : locaisPedido[0];
  }
  // requisição: para quem é (o local do chamado, a própria pessoa, outra pessoa ou outro local)
  const dp = req.body && typeof req.body.destino_pedido === 'object' && req.body.destino_pedido ? req.body.destino_pedido : {};
  if (locaisPedido !== null && dp.tipo && !['local', 'eu'].includes(dp.tipo)
      && !(dp.tipo === 'outro_local' && locaisPedido.includes(Number(dp.location_id)))) {
    return res.status(403).json({ error: 'Você só pode pedir itens para entrega nos locais que atende.' });
  }
  let paraLoc = null; let paraUid = null; let paraNome = null;
  if (catFlags.is_material && dp.tipo && dp.tipo !== 'local') {
    if (dp.tipo === 'outro_local') {
      const l = /^\d+$/.test(String(dp.location_id || '')) ? (await query('SELECT id FROM locations WHERE id = $1 AND entity_id = $2 AND active', [dp.location_id, entId])).rows[0] : null;
      if (!l) return res.status(422).json({ error: 'Escolha para qual local vai o pedido.' });
      paraLoc = l.id;
    } else if (dp.tipo === 'eu' || dp.tipo === 'pessoa') {
      const uid = dp.tipo === 'eu' ? user.id : dp.user_id;
      if (uid && /^\d+$/.test(String(uid))) {
        const p = (await query(`SELECT u.id, u.location_id, (u.entity_id = $2 OR EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id AND ue.entity_id = $2)) AS da_empresa
                                FROM users u WHERE u.id = $1 AND u.active`, [uid, entId])).rows[0];
        if (!p || (dp.tipo === 'pessoa' && !p.da_empresa)) return res.status(422).json({ error: 'Essa pessoa não é da empresa do chamado.' });
        paraUid = p.id;
        // o item vai até o local da pessoa (para a rota); na entrega fica com ela
        if (p.location_id && p.da_empresa && (await query('SELECT 1 FROM locations WHERE id = $1 AND entity_id = $2', [p.location_id, entId])).rows.length) paraLoc = p.location_id;
      } else if (dp.tipo === 'pessoa' && String(dp.nome || '').trim()) paraNome = String(dp.nome).trim().slice(0, 120);
      else return res.status(422).json({ error: 'Diga para quem é o pedido.' });
    } else return res.status(422).json({ error: 'Destino do pedido inválido.' });
  }

  // Data de necessidade e opcional ("sem pressa" = sem data)
  if (needed_by) {
    if (!validDate(needed_by)) return res.status(422).json({ error: 'Data de necessidade inválida.' });
    if (String(needed_by) < new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)) {
      return res.status(422).json({ error: 'A data de necessidade não pode ser no passado.' });
    }
  }

  // Prazo (SLA): o que a equipe informar; sem isso, o da urgência (ou o da empresa, se a urgência não tiver) (22/12/2026)
  let finalDueAt = ((seesAll(user) || has(user, 'ticket.triage')) && due_at) || null;
  let prazoInicio = null;
  if (!finalDueAt) ({ due_at: finalDueAt, prazo_inicio: prazoInicio } = await prazo.prazoDeAbertura(impact.id, entId));
  let finalAssetId = null;
  if (asset_id) {
    const a = await query('SELECT id, entity_id FROM assets WHERE id=$1', [asset_id]);
    if (!a.rows.length) return res.status(422).json({ error: 'Ativo não encontrado' });
    if (String(a.rows[0].entity_id) !== String(entId)) return res.status(422).json({ error: 'Ativo não pertence à entidade do chamado' });
    finalAssetId = asset_id;
  }
  if (!finalAssetId && manutAsset) finalAssetId = manutAsset.id; // manutenção junto: o chamado fica com o equipamento
  // Titulo opcional: sem titulo, usa a categoria + o inicio da descricao
  let finalTitle = String(title || '').trim().slice(0, 200);
  if (!finalTitle) {
    const { rows: cn } = await query('SELECT name FROM categories WHERE id = $1',
      [cat.simple_category_id || cat.category_id]);
    const first = materiaisOk.length && !materiaisJunto
      ? materiaisOk.map((m) => `${m.qtd}x ${m.name}`).join(', ')
      : String(description).trim().split(/\r?\n/)[0];
    finalTitle = `${cn[0] ? cn[0].name + ': ' : ''}${first.length > 70 ? first.slice(0, 70) + '…' : first}`.slice(0, 200);
  }
  try {
    const { rows } = await query(
      `INSERT INTO tickets (title, description, category_id, simple_category_id, entity_id, requester_id,
                            priority, impact_id, due_at, asset_id, location_id, needed_by, contato_nome, contato_whatsapp, contato_cargo, prazo_inicio)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING id`, [
        finalTitle, String(description), cat.category_id, cat.simple_category_id,
        entId, user.id, impact.priority, impact.id,
        finalDueAt, finalAssetId, locId, needed_by || null, contatoNome, contatoZap || null, contatoCargo, prazoInicio,
      ]);
    const ticketId = rows[0].id;
    // (09/12/2026) conta de setor: quem pediu entra nas pessoas do setor (se ainda não estiver)
    if (contatoNome && contatoNome.length >= 2 && user.role === 'client' && user.conta_setor && user.location_id) {
      await query(`INSERT INTO setor_pessoas (setor_user_id, nome) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM setor_pessoas WHERE user_id = $1)
                   ON CONFLICT (setor_user_id, (lower(nome))) DO NOTHING`, [user.id, contatoNome]).catch(() => {});
    }
    await query(
      `UPDATE tickets SET number = to_char(created_at,'YYYY') || '-' || lpad(id::text,5,'0')
       WHERE id = $1 RETURNING number`, [ticketId]);

    await query(
      `INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id)
       VALUES ($1, NULL, 1, $2)`, [ticketId, user.id]);
    // (10/12/2026) a descrição não vira o primeiro comentário: ela já aparece no topo do chamado
    if (assetPendente || assetNaoAplica) {
      await query('UPDATE tickets SET asset_pendente = $2, asset_nao_aplica = $3 WHERE id = $1', [ticketId, assetPendente, assetNaoAplica]);
    }
    if (novoColab) {
      await query('UPDATE tickets SET novo_colab_nome = $2, novo_colab_whatsapp = $3 WHERE id = $1', [ticketId, novoColab.nome, novoColab.zap]);
      await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`,
        [ticketId, user.id, `O notebook é para um colaborador novo: ${novoColab.nome}, WhatsApp (${novoColab.zap.slice(0, 2)}) ${novoColab.zap.slice(2, 7)}-${novoColab.zap.slice(7)}.`]);
    }
    // (10/12/2026) manutenção sem a etiqueta: guarda o pedido (e o reserva) para abrir quando a TI marcar o equipamento
    if (manutNaoSei) {
      const reservaNs = catFlags.is_manutencao ? req.body?.reserva === true : req.body?.manutencao_junto?.reserva === true;
      await query('UPDATE tickets SET manut_pendente = true, manut_pendente_reserva = $2 WHERE id = $1', [ticketId, reservaNs]);
      const equipeNs = await query(`SELECT id FROM users WHERE active AND role IN ('admin','moderator','technician') AND id <> $1`, [user.id]);
      for (const r of equipeNs.rows) {
        await notify.createInApp(r.id, `#${ticketId}: falta marcar o equipamento da manutenção`,
          `${user.name} pediu manutenção mas não sabe o número da etiqueta${reservaNs ? ' (precisa de reserva)' : ''}. Veja qual é o equipamento e marque no chamado: a manutenção abre quando você marcar.`, ticketId).catch(() => {});
      }
    }
    // não achou a etiqueta: a equipe é avisada para marcar depois qual é o equipamento
    if (assetPendente && !manutNaoSei) {
      const equipe = await query(`SELECT id FROM users WHERE active AND role IN ('admin','moderator','technician') AND id <> $1`, [user.id]);
      for (const r of equipe.rows) {
        await notify.createInApp(r.id, `#${ticketId}: falta marcar o equipamento`, `${user.name} não encontrou a etiqueta. Veja qual é o equipamento e marque no chamado.`, ticketId).catch(() => {});
      }
    }
    // cada material guarda o tipo; consumível já vai como "só entregar" (sem controle no inventário)
    //   e equipamento já vem com a categoria do inventário (Notebook, Monitor...)
    for (const m of materiaisOk) {
      const tipo = m.tipo || 'periferico';
      const tipoInv = InvCat.doMaterial(tipo, m.asset_type);
      await query(`INSERT INTO ticket_materials (ticket_id, material_id, name, unit, quantity, tipo, asset_type, destino, detalhe, metragem, para_asset_id, location_id, para_user_id, para_nome)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [ticketId, m.id, m.name, m.unit || null, m.qtd, tipo, tipoInv, tipo === 'consumivel' ? 'nenhum' : null, m.detalhe || null, m.metragem || null, m.para_asset_id || null, paraLoc, paraUid, paraNome]);
    }
    // sugestões: entram no pedido como item ainda sem cadastro; a ORCIM é avisada para cadastrar
    for (const s of sugestoes) {
      await query(`INSERT INTO ticket_materials (ticket_id, material_id, name, unit, quantity, tipo, asset_type, destino, sugestao, location_id, para_user_id, para_nome) VALUES ($1, NULL, $2, 'un', $3, $4, $5, $6, TRUE, $7, $8, $9)`,
        [ticketId, s.name, s.qtd, s.tipo, InvCat.doMaterial(s.tipo || 'periferico', null), s.tipo === 'consumivel' ? 'nenhum' : null, paraLoc, paraUid, paraNome]);
    }
    if (sugestoes.length) {
      const orcim = await query(`SELECT id FROM users WHERE active AND role = 'admin' AND id <> $1`, [user.id]);
      for (const r of orcim.rows) {
        await notify.createInApp(r.id, `Sugestão de material no chamado #${ticketId}`,
          `${user.name} não achou na lista: ${sugestoes.map((s) => s.name).join(', ')}. Cadastre em Materiais para entrar no pedido.`, ticketId, '#/admin/materials?sugestoes=1').catch(() => {});
      }
    }
    // Solicitar manutenção: a manutenção do equipamento abre junto com o chamado
    let manutencaoId = null;
    if (manutAsset) {
      const problema = String(req.body?.description || description || '').trim().slice(0, 2000) || 'Manutenção pedida pelo chamado';
      // (07/12/2026) precisa de um equipamento reserva enquanto este está no conserto? (Solicitar manutenção ou manutenção junto)
      const precisaReserva = catFlags.is_manutencao ? req.body?.reserva === true : req.body?.manutencao_junto?.reserva === true;
      const mt = await query(
        `INSERT INTO manutencoes (asset_id, ticket_id, entity_id, location_id, problema, estado_antes, pedido_por, etapas, status_at, status_by, precisa_reserva)
         VALUES ($1, $2, $3, $4, $5, $6, $7, jsonb_build_object('pedida', now()), now(), $7, $8) RETURNING id`,
        [manutAsset.id, ticketId, manutAsset.entity_id, manutAsset.location_id, problema, manutAsset.status, user.id, precisaReserva]);
      if (precisaReserva) {
        await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`,
          [ticketId, user.id, `${user.name} precisa de um equipamento reserva enquanto o ${manutAsset.name}${manutAsset.asset_tag ? ` (${manutAsset.asset_tag})` : ''} estiver no conserto.`]);
      }
      manutencaoId = mt.rows[0].id;
      await query(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'Maintenance','manutencao',$3)`,
        [manutAsset.id, user.id, `Manutenção pedida (chamado #${ticketId}): ${problema.slice(0, 200)}`]);
      const equipe = await query(`SELECT id FROM users WHERE active AND role IN ('admin','moderator','technician') AND id <> $1`, [user.id]);
      for (const r of equipe.rows) {
        await notify.createInApp(r.id, `Pedido de manutenção: ${manutAsset.name}${manutAsset.asset_tag ? ` (${manutAsset.asset_tag})` : ''}${precisaReserva ? ' · precisa de reserva' : ''}`,
          `${precisaReserva ? 'Precisa de um equipamento reserva enquanto este estiver no conserto. ' : ''}${problema.slice(0, 200)}`, ticketId, '#/inventario-teste/manutencao').catch(() => {});
      }
    }
    await addHistory(ticketId, user.id, 'created', null, impact.name);
    // (07/12/2026) Antes de abrir: o checklist da categoria que a pessoa fez (ou pulou, com o motivo). Os passos vêm
    //   do cadastro da categoria (não do navegador); do navegador só a resposta de cada um. Aparece no chamado para o técnico.
    const ad = req.body?.antes_de_abrir;
    if (ad && typeof ad === 'object' && ['abriu', 'pulou'].includes(ad.resultado)) {
      try {
        const cc = (await query('SELECT id, name, antes_de_abrir FROM categories WHERE id = $1', [cat.simple_category_id || cat.category_id])).rows[0];
        if (cc && ((cc.antes_de_abrir || {}).passos || []).length) {
          const resp = Array.isArray(ad.passos) ? ad.passos : [];
          const passos = cc.antes_de_abrir.passos.map((p, i) => ({ texto: p.texto, resposta: ['fiz', 'nao'].includes(resp[i]?.resposta) ? resp[i].resposta : null }));
          await query(
            `INSERT INTO checklist_resultados (category_id, categoria_nome, user_id, entity_id, location_id, resultado, passos, motivo, segundos, ticket_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [cc.id, cc.name, user.id, entId, locId || null, ad.resultado, JSON.stringify(passos),
              ad.resultado === 'pulou' ? (String(ad.motivo || '').trim().slice(0, 300) || null) : null,
              Math.min(36000, Math.max(0, parseInt(ad.segundos, 10) || 0)), ticketId]);
        }
      } catch { /* o chamado abre mesmo assim */ }
    }
    const observadores = idsObservadores.length
      ? await adicionarObservadores({ id: ticketId, entity_id: entId, requester_id: user.id }, idsObservadores, user) : [];
    // (14/12/2026) a conta do local do chamado acompanha sozinha (se não foi ela quem abriu)
    const idsDoLocal = (await contasDoLocal(locId)).filter((i) => !idsObservadores.map(String).includes(String(i)));
    if (idsDoLocal.length) observadores.push(...await adicionarObservadores({ id: ticketId, entity_id: entId, requester_id: user.id }, idsDoLocal, user, { doLocal: true }));

    await atribuirResponsavel(ticketId); // (22/12/2026) o local tem técnico responsável: já nasce com ele
    const ticket = await loadTicket(ticketId);
    await notify.ticketCreated(ticket, await notify.summary(ticket));
    for (const w of observadores) await notify.watcherAdded(ticket, w, user).catch(() => {});

    res.status(201).json({ ...decorate(ticket, user), manutencao_id: manutencaoId });
  } catch (err) {
    res.status(400).json({ error: 'Não foi possível abrir o chamado.', details: err.message });
  }
}
router.post('/', criarChamado);

// ---------------------------------------------------------------------
// Observadores (07/12/2026)
//   GET    /tickets/observadores/candidatos?entity_id=  -> quem pode ser marcado ao abrir um chamado dessa empresa
//   GET    /tickets/:id/observadores/candidatos          -> o mesmo, para um chamado (sem quem já acompanha)
//   POST   /tickets/:id/watchers { user_ids: [...] }     -> marca para acompanhar (avisa cada um)
//   DELETE /tickets/:id/watchers/:userId                 -> tira (a própria pessoa também pode sair)
// ---------------------------------------------------------------------
router.get('/observadores/candidatos', async (req, res) => {
  const ent = String(req.query.entity_id || req.user.entity_id || '');
  if (!/^\d+$/.test(ent)) return res.json([]);
  if (!canAccessEntity(req.user, ent)) return res.status(403).json({ error: 'Acesso negado a esta empresa.' });
  res.json((await candidatosObservador(ent)).filter((u) => String(u.id) !== String(req.user.id)));
});

router.get('/:id/observadores/candidatos', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canManageWatchers(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
  const fora = new Set([ticket.requester_id, ...(ticket.watcher_ids || [])].filter(Boolean).map(String));
  res.json((await candidatosObservador(ticket.entity_id)).filter((u) => !fora.has(String(u.id))));
});

router.post('/:id/watchers', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  if (!canManageWatchers(user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
  const ids = [...new Set([...(Array.isArray(req.body?.user_ids) ? req.body.user_ids : []), req.body?.user_id]
    .filter((x) => x != null).map(String).filter((x) => /^\d+$/.test(x)))].slice(0, 20);
  if (!ids.length) return res.status(422).json({ error: 'Escolha quem vai acompanhar.' });
  const novos = await adicionarObservadores(ticket, ids, user);
  if (!novos.length) return res.status(422).json({ error: 'Essa pessoa já acompanha o chamado ou não pode acompanhá-lo (precisa ser da empresa do chamado ou da ORCIM).' });
  const updated = await loadTicket(ticket.id);
  for (const w of novos) await notify.watcherAdded(updated, w, user).catch(() => {});
  emitUpdate(updated, await notify.summary(updated));
  res.status(201).json({ ok: true, adicionados: novos });
});

router.delete('/:id/watchers/:userId', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  const proprio = String(req.params.userId) === String(user.id);
  // tira: a própria pessoa (sai), quem a marcou, quem abriu o chamado, quem vê pela empresa e o mestre
  const marcouEle = !proprio && /^\d+$/.test(String(req.params.userId)) && (await query(
    'SELECT 1 FROM ticket_watchers WHERE ticket_id = $1 AND user_id = $2 AND added_by = $3', [ticket.id, req.params.userId, user.id])).rows.length > 0;
  if (!proprio && !marcouEle && !canRemoveWatchers(user, ticket)) return res.status(403).json({ error: 'Só quem abriu o chamado ou quem marcou essa pessoa pode tirá-la.' });
  if (!/^\d+$/.test(String(req.params.userId))) return res.status(404).json({ error: 'Observador não encontrado.' });
  const { rows } = await query(
    `DELETE FROM ticket_watchers w USING users u
     WHERE w.ticket_id = $1 AND w.user_id = $2 AND u.id = w.user_id RETURNING u.name`, [ticket.id, req.params.userId]);
  if (!rows.length) return res.status(404).json({ error: 'Observador não encontrado.' });
  await addHistory(ticket.id, user.id, 'watcher_removed', rows[0].name, null);
  await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`,
    [ticket.id, user.id, proprio ? `${user.name} deixou de acompanhar o chamado.` : `${user.name} tirou ${rows[0].name} dos observadores.`]);
  // a tela de quem saiu também atualiza (o chamado carregado antes ainda tem a pessoa)
  emitUpdate(ticket, await notify.summary(await loadTicket(ticket.id)));
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Detalhe do chamado
// ---------------------------------------------------------------------
router.get('/:id', async (req, res) => {
  const id = req.params.id;
  const ticket = await loadTicket(id);
  if (!ticket) {
    // (09/12/2026) foi excluído: avisa (o número não volta a ser usado)
    if (/^\d{1,12}$/.test(String(id))) {
      const { rows: [x] } = await query(
        'SELECT x.id, x.excluido_em, u.name AS excluido_por FROM tickets_excluidos x LEFT JOIN users u ON u.id = x.excluido_por WHERE x.id = $1', [id]);
      if (x) return res.status(410).json({ error: `O chamado #${x.id} foi excluído.`, excluido: { id: x.id, em: x.excluido_em, por: x.excluido_por || null } });
    }
    return res.status(404).json({ error: 'Chamado não encontrado.' });
  }
  if (!canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado a este chamado.' });

  const team = canInternal(req.user);
  const seesRating = has(req.user, 'ticket.rating');
  const [messages, history, atts, events, watchers, mats] = await Promise.all([
    query(`SELECT m.*, u.name AS author_name, u.role AS author_role, u.client_level AS author_level, ae.name AS author_entity, al.name AS author_local
           FROM ticket_messages m JOIN users u ON u.id = m.user_id LEFT JOIN entities ae ON ae.id = u.entity_id LEFT JOIN locations al ON al.id = u.location_id
           WHERE m.ticket_id = $1 ${team ? '' : "AND m.kind <> 'internal'"}
           ORDER BY m.created_at ASC`, [id]),
    query(`SELECT * FROM ticket_status_history WHERE ticket_id = $1 ORDER BY created_at ASC`, [id]),
    query(`SELECT ta.*, u.name AS uploaded_by_name
           FROM ticket_attachments ta LEFT JOIN users u ON u.id = ta.uploaded_by
           WHERE ta.ticket_id = $1 ORDER BY ta.created_at ASC`, [id]),
    query(`SELECT h.*, u.name AS user_name FROM ticket_history h
           LEFT JOIN users u ON u.id = h.user_id
           WHERE h.ticket_id = $1 ${seesRating ? '' : "AND h.action <> 'resolution'"}
             ${ehEquipeOrcim(req.user) ? '' : "AND h.action NOT IN ('ocorrencia_registrada', 'ocorrencia_ligada', 'ocorrencia_desligada', 'ocorrencia_apagada', 'fechamento_solicitado', 'fechamento_retirado')"}
           ORDER BY h.created_at ASC, h.id ASC`, [id]),
    query(`SELECT w.user_id AS id, u.name, u.role, u.client_level, u.active, l.name AS location_name, w.created_at, w.added_by, ab.name AS added_by_name
           FROM ticket_watchers w JOIN users u ON u.id = w.user_id
           LEFT JOIN locations l ON l.id = u.location_id LEFT JOIN users ab ON ab.id = w.added_by
           WHERE w.ticket_id = $1 ORDER BY w.created_at`, [id]),
    query(`SELECT m.id, m.name, m.unit, m.quantity, m.status, m.status_at, m.destino, m.asset_id, m.asset_ids, m.asset_type,
                  m.price, m.cotacoes, m.location_id, l.name AS location_name, u.name AS status_by_name, m.status_by,
                  m.etapas, m.previsao, m.origem_orcim, m.origem_local, m.confirmado_por, m.entrega_id, (SELECT en.assinatura IS NOT NULL AND en.anulada_em IS NULL FROM entregas en WHERE en.id = m.entrega_id) AS entrega_assinada, m.tipo, m.sugestao, m.detalhe, m.metragem, m.para_asset_id,
                  m.para_user_id, COALESCE(up.name, m.para_nome) AS para_nome,
                  (SELECT json_build_object('id', r.id, 'data', to_char(r.data, 'YYYY-MM-DD'), 'status', r.status)
                     FROM route_plans r JOIN route_plan_stops s ON s.plan_id = r.id
                    WHERE s.location_id = COALESCE(m.location_id, (SELECT tk.location_id FROM tickets tk WHERE tk.id = m.ticket_id))
                      AND r.status IN ('agendada','em_andamento') AND r.data >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
                      AND NOT (m.id = ANY(r.itens_fora)) AND NOT (m.ticket_id = ANY(r.chamados_fora)) ORDER BY r.data, r.id LIMIT 1) AS rota
           FROM ticket_materials m LEFT JOIN users u ON u.id = m.status_by LEFT JOIN locations l ON l.id = m.location_id LEFT JOIN users up ON up.id = m.para_user_id
           WHERE m.ticket_id = $1 ORDER BY m.id`, [id]),
  ]);
  // manutenção do item pedida por este chamado: a linha do tempo aparece na página do chamado
  const manuts = (await query(
    `SELECT m.id, m.status, m.etapas, m.previsao, m.solucao, m.problema, m.created_at, m.status_at, m.asset_id, m.location_id, m.precisa_reserva,
            a.name, a.asset_tag, a.type, a.status AS asset_status, a.controle, a.quantity, l.name AS location_name,
            (SELECT count(*)::int FROM manutencoes mv WHERE mv.asset_id = m.asset_id AND mv.status <> 'cancelada') AS manut_vezes
     FROM manutencoes m JOIN assets a ON a.id = m.asset_id LEFT JOIN locations l ON l.id = m.location_id
     WHERE m.ticket_id = $1 ORDER BY m.id`, [id])).rows;
  // (07/12/2026) o que o solicitante tentou antes de abrir (checklist da categoria)
  const antesDeAbrir = (await query(
    `SELECT r.resultado, r.passos, r.motivo, r.segundos, r.categoria_nome, r.created_at, u.name AS user_name
       FROM checklist_resultados r LEFT JOIN users u ON u.id = r.user_id WHERE r.ticket_id = $1 ORDER BY r.id DESC LIMIT 1`, [id])).rows[0] || null;
  let requesterRating = null;
  if (seesRating) {
    const { rows } = await query(
      `SELECT round(avg(av.nota)::numeric, 1) AS avg, count(*)::int AS count
       FROM ticket_avaliacoes av JOIN tickets tk ON tk.id = av.ticket_id
      WHERE tk.requester_id = $1 AND av.tipo = 'equipe' AND av.nota IS NOT NULL`, [ticket.requester_id]);
    requesterRating = rows[0];
  }
  // (14/12/2026) todas as avaliações do chamado (a da TI só para quem vê notas; a do SGO para todos)
  const avaliacoes = (await query(`SELECT av.id, av.tipo, av.ciclo, av.nota, av.comentario, av.criterios, av.reabriu, av.em, COALESCE(u.name, av.autor_nome) AS por_nome
       FROM ticket_avaliacoes av LEFT JOIN users u ON u.id = av.por
      WHERE av.ticket_id = $1 AND (av.tipo = 'sgo' OR $2) ORDER BY av.em`, [ticket.id, !!seesRating])).rows;
  res.json({
    ...decorate(ticket, req.user),
    equipment_action_label: EQUIPMENT_ACTIONS[ticket.equipment_action] || null,
    requester_rating_summary: requesterRating,
    avaliacoes,
    messages: messages.rows,
    status_history: history.rows,
    history: events.rows,
    watchers: watchers.rows.map((w) => ({ id: w.id, name: w.name, location_name: w.location_name, papel: papelObservador(w),
      active: w.active, created_at: w.created_at, added_by: w.added_by, added_by_name: w.added_by_name })),
    materials: has(req.user, 'values.view') ? mats.rows : mats.rows.map(({ price, cotacoes, ...m }) => m), // preço só para quem pode ver
    manutencoes: inventario.ligadoAgora() ? manuts : [],
    entregas: await entregas.doChamado(ticket.id), // (24/12/2026) o que foi entregue e assinado neste chamado
    antes_de_abrir: antesDeAbrir,
    attachments: atts.rows,
    can: ticketAbilities(req.user, ticket),
  });
});

// ---------------------------------------------------------------------
// Atualiza o chamado (titulo, descricao, categoria, urgencia, posto, datas, ativo)
// ---------------------------------------------------------------------
router.patch('/:id', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });

  const user = req.user;
  const triage = canTriage(user, ticket);
  const isAssignedTech = canWork(user, ticket);

  // (14/12/2026) a equipe edita o chamado; quem abriu só altera o que ele mesmo informou (o resto que vier é ignorado)
  const equipeEdita = canEditTicket(user, ticket);
  if (!equipeEdita && !canAlterarProprio(user, ticket)) {
    return res.status(403).json({ error: 'Você não pode alterar este chamado.' });
  }
  if (!equipeEdita) {
    const DO_SOLICITANTE = ['title', 'description', 'needed_by', 'contato_nome', 'contato_cargo', 'contato_whatsapp', 'novo_colab_nome', 'novo_colab_whatsapp'];
    req.body = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => DO_SOLICITANTE.includes(k)));
  }
  const support = triage || isAssignedTech; // pode mexer em previsao e prazo (SLA)

  const {
    title, description, priority, category_id, simple_category_id, due_at,
    impact_id, location_id, needed_by, estimated_at, entity_id,
    contato_nome, contato_cargo, contato_whatsapp, novo_colab_nome, novo_colab_whatsapp,
  } = req.body || {};
  const asset_id = (await inventario.ligado()) ? (req.body || {}).asset_id : undefined; // (22/12/2026) desligado: o equipamento do chamado não muda
  const fields = [];
  const params = [req.params.id];
  const changes = []; // [acao, antes, depois]
  const add = (sql, val) => { params.push(val); fields.push(sql.replace('?', `$${params.length}`)); };

  if (title !== undefined && String(title) !== ticket.title) {
    add('title = ?', String(title).slice(0, 200));
    changes.push(['title', ticket.title, String(title).slice(0, 200)]);
  }
  if (description !== undefined && String(description) !== ticket.description) {
    add('description = ?', String(description));
    changes.push(['description', ticket.description, String(description)]); // (14/12/2026) o texto de antes e o novo
  }
  // (14/12/2026) Editar tudo: quem pediu (nome, cargo e WhatsApp) e o colaborador novo do notebook. O nome
  //   também muda na conta de uma pessoa só: dá para abrir em nome de outro (16/12/2026).
  const textoCurto = (v, n) => String(v === null || v === undefined ? '' : v).trim().replace(/\s+/g, ' ').slice(0, n) || null;
  if (contato_nome !== undefined) {
    const v = textoCurto(contato_nome, 120);
    if ((v || '') !== (ticket.contato_nome || '')) { add('contato_nome = ?', v); changes.push(['contato_nome', ticket.contato_nome, v]); }
  }
  if (contato_cargo !== undefined) {
    const v = textoCurto(contato_cargo, 80);
    if ((v || '') !== (ticket.contato_cargo || '')) { add('contato_cargo = ?', v); changes.push(['contato_cargo', ticket.contato_cargo, v]); }
  }
  if (contato_whatsapp !== undefined) {
    const z = zapDigitos(contato_whatsapp);
    if (z === false) return res.status(422).json({ error: 'WhatsApp de quem pediu: o DDD e o número do celular, 11 números, como (31) 98765-4321. Ou deixe em branco.' });
    if ((z || '') !== (ticket.contato_whatsapp || '')) { add('contato_whatsapp = ?', z || null); changes.push(['contato_whatsapp', ticket.contato_whatsapp, z || null]); }
  }
  if (novo_colab_nome !== undefined && ticket.novo_colab_nome) {
    const v = textoCurto(novo_colab_nome, 120);
    if (!v || v.split(' ').length < 2) return res.status(422).json({ error: 'Escreva o nome completo do colaborador novo (nome e sobrenome).' });
    if (v !== ticket.novo_colab_nome) { add('novo_colab_nome = ?', v); changes.push(['novo_colab_nome', ticket.novo_colab_nome, v]); }
  }
  if (novo_colab_whatsapp !== undefined && ticket.novo_colab_nome) {
    const z = String(novo_colab_whatsapp || '').replace(/\D/g, '').replace(/^55(?=\d{11}$)/, '');
    if (!/^\d{2}9\d{8}$/.test(z)) return res.status(422).json({ error: 'O WhatsApp do colaborador novo precisa do DDD e dos 9 dígitos do celular, ex.: (31) 98765-4321.' });
    if (z !== ticket.novo_colab_whatsapp) { add('novo_colab_whatsapp = ?', z); changes.push(['novo_colab_whatsapp', ticket.novo_colab_whatsapp, z]); }
  }
  // categoria e urgência: do perfil de opções da empresa (a nova, se a triagem trocar a empresa agora)
  const perfilAlvo = (category_id !== undefined || simple_category_id !== undefined || impact_id !== undefined)
    ? await perfilDaEmpresa(req.body?.entity_id || ticket.entity_id) : undefined;
  if (category_id !== undefined || simple_category_id !== undefined) {
    const cat = await resolveCategory(category_id, simple_category_id, perfilAlvo);
    if (cat.error) return res.status(422).json({ error: cat.error });
    if (!cat.category_id) return res.status(422).json({ error: 'O chamado precisa de uma categoria.' });
    if (String(cat.category_id) !== String(ticket.category_id)
        || String(cat.simple_category_id || '') !== String(ticket.simple_category_id || '')) {
      add('category_id = ?', cat.category_id);
      add('simple_category_id = ?', cat.simple_category_id);
      const np = (await query('SELECT chama_category_path($1) AS p', [cat.category_id])).rows[0].p;
      if (String(cat.category_id) !== String(ticket.category_id)) {
        changes.push(['category', ticket.category_path, np]);
      }
    }
  }
  let urgenciaNova = null;
  if (impact_id !== undefined) {
    const impact = await resolveImpact(impact_id, perfilAlvo);
    if (!impact) return res.status(422).json({ error: 'Urgência inválida.' });
    if (String(impact.id) !== String(ticket.impact_id)) {
      urgenciaNova = impact;
      add('impact_id = ?', impact.id);
      add('priority = ?', impact.priority);
      changes.push(['impact', ticket.impact_name, impact.name]);
    }
  } else if (priority !== undefined && support) {
    const p = Math.min(Math.max(parseInt(priority, 10) || 2, 1), 4);
    if (p !== ticket.priority) {
      add('priority = ?', p);
      changes.push(['priority', notify.PRIORITY_LABELS[ticket.priority], notify.PRIORITY_LABELS[p]]);
    }
  }
  // ---------------------- empresa do chamado (triagem) ----------------------
  // Usado pelo botao "Atribuir empresa" da barra superior do chamado.
  let entAlvo = ticket.entity_id;
  if (entity_id !== undefined) {
    if (!podeAtribuirEmpresa(ticket, user)) {
      return res.status(403).json({ error: 'Somente a equipe de triagem pode mudar a empresa do chamado.' });
    }
    const ent = await query('SELECT id, name FROM entities WHERE id = $1 AND active',
      [parseInt(entity_id, 10)]);
    if (!ent.rows.length) return res.status(422).json({ error: 'Empresa inválida.' });
    if (exigeEmpresaNoEncerramento(ticket)
        && String(ent.rows[0].name).trim() === EMPRESA_PADRAO_WHATSAPP) {
      return res.status(422).json({ error: 'Escolha uma empresa real para este chamado do WhatsApp.' });
    }
    if (String(ent.rows[0].id) !== String(ticket.entity_id)) {
      add('entity_id = ?', ent.rows[0].id);
      changes.push(['entity', ticket.entity_name, ent.rows[0].name]);
      entAlvo = ent.rows[0].id;
      // localizacao e equipamento so permanecem se pertencerem a nova empresa
      if (ticket.location_id) {
        const loc = await query(
          'SELECT id FROM locations WHERE id = $1 AND entity_id = $2 AND active',
          [ticket.location_id, entAlvo]);
        if (!loc.rows.length) {
          add('location_id = ?', null);
          changes.push(['location', ticket.location_name, null]);
        }
      }
      if (ticket.asset_id) {
        const a = await query('SELECT id FROM assets WHERE id = $1 AND entity_id = $2',
          [ticket.asset_id, entAlvo]);
        if (!a.rows.length) {
          add('asset_id = ?', null);
          changes.push(['asset', ticket.asset_name, null]);
        }
      }
    }
  }
  if (location_id !== undefined) {
    if (location_id) {
      const loc = await resolveLocation(location_id, entAlvo);
      if (loc.error) return res.status(422).json({ error: loc.error });
      if (String(location_id) !== String(ticket.location_id)) {
        add('location_id = ?', location_id);
        changes.push(['location', ticket.location_name, loc.location.name]);
      }
    } else if (ticket.location_id) {
      add('location_id = ?', null);
      changes.push(['location', ticket.location_name, null]);
    }
  }
  if (needed_by !== undefined) {
    if (needed_by && !validDate(needed_by)) return res.status(422).json({ error: 'Data de necessidade inválida.' });
    const old = ticket.needed_by ? new Date(ticket.needed_by).toISOString().slice(0, 10) : null;
    if ((needed_by || null) !== old) {
      // (14/12/2026) a data de necessidade é de quem abriu: só ele muda
      if (!isRequester(user, ticket)) return res.status(403).json({ error: 'A data de necessidade só quem abriu o chamado muda.' });
      add('needed_by = ?', needed_by || null);
      changes.push(['needed_by', old, needed_by || null]);
    }
  }
  if (estimated_at !== undefined) {
    if (!support) return res.status(403).json({ error: 'Somente a equipe de suporte define a previsão.' });
    if (estimated_at && Number.isNaN(Date.parse(estimated_at))) return res.status(422).json({ error: 'Previsão inválida.' });
    const nv = estimated_at ? new Date(estimated_at).toISOString() : null;
    const ov = ticket.estimated_at ? new Date(ticket.estimated_at).toISOString() : null;
    if (nv !== ov) {
      add('estimated_at = ?', nv);
      changes.push(['estimated_at', ov, nv]);
    }
  }
  if (due_at !== undefined && support) {
    const nv = due_at ? new Date(due_at).toISOString() : null;
    const ov = ticket.due_at ? new Date(ticket.due_at).toISOString() : null;
    if (nv !== ov) {
      add('due_at = ?', nv);
      add('prazo_inicio = ?', null); // prazo posto à mão: a urgência não mexe mais nele
      changes.push(['due_at', ov, nv]);
      urgenciaNova = null;
    }
  }
  // (22/12/2026) a urgência mudou: o prazo acompanha (as regras estão em services/prazo.js)
  if (urgenciaNova) {
    const p = prazo.prazoNaMudanca(ticket, await prazo.horasDoPrazo(urgenciaNova.id, entAlvo));
    if (p) {
      add('due_at = ?', p.due_at);
      add('prazo_inicio = ?', p.prazo_inicio);
      changes.push(['prazo_urgencia', new Date(ticket.due_at).toISOString(), p.due_at]);
    }
  }
  if (asset_id !== undefined) {
    if (asset_id) {
      const a = await query('SELECT id, entity_id, name FROM assets WHERE id=$1', [asset_id]);
      if (!a.rows.length) return res.status(422).json({ error: 'Ativo não encontrado' });
      if (String(a.rows[0].entity_id) !== String(entAlvo)) return res.status(422).json({ error: 'Ativo não pertence à entidade do chamado' });
      if (String(asset_id) !== String(ticket.asset_id)) {
        add('asset_id = ?', asset_id);
        changes.push(['asset', ticket.asset_name, a.rows[0].name]);
      }
      // (10/12/2026) manutenção esperando o equipamento: só equipamento em uso e sem outra manutenção aberta
      if (ticket.manut_pendente) {
        const ea = (await query('SELECT id, name, asset_tag, status, controle, type FROM assets WHERE id = $1', [asset_id])).rows[0];
        if (!ehEquipamento(ea)) return res.status(422).json({ error: 'Para a manutenção, marque um equipamento com etiqueta (computador, notebook, impressora...).' });
        if (['DISPOSED', 'LOST', 'ORDERED'].includes(ea.status)) return res.status(422).json({ error: 'Esse equipamento não está em uso (descartado, extraviado ou ainda não chegou).' });
        const abertaM = (await query(`SELECT id FROM manutencoes WHERE asset_id = $1 AND status NOT IN ('devolvida','sem_conserto','cancelada')`, [asset_id])).rows[0];
        if (abertaM) return res.status(409).json({ error: 'Esse equipamento já está em outra manutenção aberta.', manutencao_id: abertaM.id });
      }
      if (ticket.asset_pendente) add('asset_pendente = ?', false); // o técnico marcou o equipamento
      if (ticket.asset_nao_aplica) add('asset_nao_aplica = ?', false);
    } else if (ticket.asset_id) {
      add('asset_id = ?', null);
      changes.push(['asset', ticket.asset_name, null]);
    }
  }
  if (!fields.length) return res.status(422).json({ error: 'Nenhuma alteração para salvar.' });

  await query(`UPDATE tickets SET ${fields.join(', ')} WHERE id = $1`, params);
  for (const [action, oldV, newV] of changes) await addHistory(ticket.id, user.id, action, oldV, newV);
  if (triage) await claimModerator(ticket, user);
  // (14/12/2026) local novo no chamado: a conta do local passa a acompanhar (observador)
  let observadoresDoLocal = [];
  if (location_id && changes.some((c) => c[0] === 'location')) {
    const ids = await contasDoLocal(location_id);
    if (ids.length) observadoresDoLocal = await adicionarObservadores(ticket, ids, user, { doLocal: true });
  }
  await query(
    `INSERT INTO ticket_messages (ticket_id, user_id, kind, content)
     VALUES ($1, $2, 'system', $3)`,
    [req.params.id, user.id, `${user.name} atualizou os dados do chamado.`]);

  // (10/12/2026) a manutenção que esperava o equipamento (a pessoa não sabia a etiqueta) abre agora
  if (ticket.manut_pendente && asset_id) {
    const ea = (await query('SELECT id, name, asset_tag, status, entity_id, location_id FROM assets WHERE id = $1', [asset_id])).rows[0];
    const desc = (await query(`SELECT content FROM ticket_messages WHERE ticket_id = $1 AND kind = 'comment' ORDER BY id LIMIT 1`, [ticket.id])).rows[0];
    // (21/12/2026) o problema é a descrição do chamado (desde 10/12 ela não é mais a 1ª mensagem); a 1ª mensagem só se não houver descrição
    const problema = String(ticket.description || (desc && desc.content) || '').trim().slice(0, 2000) || 'Manutenção pedida pelo chamado';
    await query(
      `INSERT INTO manutencoes (asset_id, ticket_id, entity_id, location_id, problema, estado_antes, pedido_por, etapas, status_at, status_by, precisa_reserva)
       VALUES ($1, $2, $3, $4, $5, $6, $7, jsonb_build_object('pedida', now()), now(), $8, $9)`,
      [ea.id, ticket.id, ea.entity_id, ea.location_id, problema, ea.status, ticket.requester_id, user.id, !!ticket.manut_pendente_reserva]);
    await query('UPDATE tickets SET manut_pendente = false WHERE id = $1', [ticket.id]);
    await query(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'Maintenance','manutencao',$3)`,
      [ea.id, user.id, `Manutenção pedida (chamado #${ticket.id}): ${problema.slice(0, 200)}`]);
    await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`,
      [ticket.id, user.id, `${user.name} marcou o equipamento ${ea.name}${ea.asset_tag ? ` (${ea.asset_tag})` : ''}: a manutenção foi aberta${ticket.manut_pendente_reserva ? ', com o pedido de reserva' : ''}.`]);
    if (ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
      await notify.createInApp(ticket.requester_id, `#${ticket.id}: a TI identificou o equipamento`,
        `${ea.name}${ea.asset_tag ? ` (${ea.asset_tag})` : ''}: a manutenção foi aberta. Acompanhe em Meus pedidos > Manutenção.`, ticket.id, '#/meus-pedidos?aba=manutencoes').catch(() => {});
    }
  }

  const updated = await loadTicket(req.params.id);
  for (const w of observadoresDoLocal) await notify.watcherAdded(updated, w, user).catch(() => {});
  if (changes.some((c) => c[0] === 'estimated_at')) {
    await notify.estimateChanged(updated, user);
  }
  // pedido do SGO: o que mudou aqui e também existe lá volta como aviso "alteracao" (a API manda os campos e o estado atual)
  const CAMPO_SGO = { category: 'categoria', impact: 'urgencia', priority: 'urgencia', location: 'local', needed_by: 'precisaAte', asset: 'equipamento', title: 'titulo', description: 'descricao' };
  const NOME_CAMPO = { categoria: 'categoria', urgencia: 'urgência', local: 'local', precisaAte: 'precisa até', equipamento: 'equipamento', titulo: 'título', descricao: 'descrição' };
  const paraSgo = changes.filter((c) => CAMPO_SGO[c[0]]);
  if (updated.origem && updated.requester_id && paraSgo.length && String(updated.requester_id) !== String(user.id)) {
    const valor = (a, v) => (a === 'description' || v === null || v === undefined || v === '' ? null : a === 'needed_by' ? dataBR(v) : String(v));
    const campos = paraSgo.map(([a, de, para]) => ({ campo: CAMPO_SGO[a], de: valor(a, de), para: valor(a, para) }));
    const nomes = [...new Set(campos.map((c) => NOME_CAMPO[c.campo]))];
    const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0];
    await notify.createInApp(updated.requester_id, `Chamado #${updated.id} alterado: ${lista}`,
      campos.map((c) => (c.campo === 'descricao' ? 'Descrição alterada' : `${NOME_CAMPO[c.campo][0].toUpperCase()}${NOME_CAMPO[c.campo].slice(1)}: ${c.de || '—'} → ${c.para || '—'}`)).join(' · '),
      updated.id, null, 'alteracao', { campos }).catch(() => {});
  }
  emitUpdate(updated, await notify.summary(updated));
  res.json(decorate(updated, user));
});

// ---------------------------------------------------------------------
// Atribuicao de tecnico
// ---------------------------------------------------------------------
router.post('/:id/assign', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  const triage = canAssign(user, ticket);
  if (!triage && !canTake(user, ticket)) {
    return res.status(403).json({ error: 'Seu perfil não pode atribuir técnicos neste chamado.' });
  }

  // "Assumir chamado" (assumir: true) = fica com quem clicou. Antes, quem tinha permissão de
  // atribuir e clicava em Assumir mandava "sem técnico" e acabava TIRANDO o técnico do chamado.
  const assumir = req.body?.assumir === true;
  let techId = assumir ? user.id : (req.body?.user_id || null);
  if (!triage) {
    // so pode assumir para si um chamado sem responsavel
    techId = user.id;
    if (ticket.assigned_user_id && String(ticket.assigned_user_id) !== String(user.id)) {
      return res.status(403).json({ error: 'Chamado já está atribuído a outro técnico.' });
    }
  }
  let techName = null;
  if (techId) {
    // quem pode ficar com chamados: a equipe da ORCIM (Técnico, Moderador e Administrador Mestre). O Moderador também
    //   atende desde 02/12/2026 (marco perfis_orcim_empresa): pode assumir e receber chamados (03/12/2026)
    const { rows } = await query(
      `SELECT name FROM users WHERE id = $1 AND role IN ('technician', 'moderator', 'admin') AND active = TRUE`, [techId]);
    if (!rows.length) return res.status(422).json({ error: 'Só a equipe da ORCIM (Técnico, Moderador ou Administrador Mestre) pode ficar com o chamado.' });
    techName = rows[0].name;
  }
  if (String(techId || '') === String(ticket.assigned_user_id || '')) {
    return res.json(decorate(ticket, user)); // nada mudou: não grava nem avisa ninguém
  }

  // Novo + técnico = Atribuído; Atribuído sem técnico volta a Novo
  const newStatus = ticket.status === 1 && techId ? 2 : (ticket.status === 2 && !techId ? 1 : ticket.status);
  const changed = String(techId || '') !== String(ticket.assigned_user_id || '');
  await query(
    `UPDATE tickets SET assigned_user_id = $2::bigint,
       status = $3::smallint,
       assigned_at = CASE WHEN $4::boolean THEN (CASE WHEN $2::bigint IS NULL THEN NULL ELSE now() END)
                          ELSE assigned_at END
     WHERE id = $1`, [req.params.id, techId, newStatus, changed]);

  const changeText = !techId ? `${user.name} tirou o técnico do chamado.`
    : String(techId) === String(user.id) ? `${user.name} assumiu o chamado.`
      : `${user.name} atribuiu o chamado a ${techName}.`;
  await query(
    `INSERT INTO ticket_messages (ticket_id, user_id, kind, content, new_status)
     VALUES ($1, $2, 'system', $3, $4)`,
    [req.params.id, user.id, changeText, newStatus !== ticket.status ? newStatus : null]);
  if (newStatus !== ticket.status) {
    await query(
      `INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id)
       VALUES ($1, $2, $3, $4)`, [req.params.id, ticket.status, newStatus, user.id]);
    await addHistory(ticket.id, user.id, 'status', notify.STATUS_LABELS[ticket.status], notify.STATUS_LABELS[newStatus]);
  }
  if (changed) await addHistory(ticket.id, user.id, 'technician', ticket.assigned_name, techName);
  if (triage) await claimModerator(ticket, user);

  const updated = await loadTicket(req.params.id);
  await notify.ticketAssigned(updated, user);
  res.json(decorate(updated, user));
});

// Quem pode ficar com este chamado (Técnicos, Moderadores e Administrador Mestre), com a carga de cada um:
// chamados em aberto por urgência e o que está atendendo agora. Usado na janela "Atribuir técnico".
// Para quem abriu o chamado escolher "qual técnico resolveu" (só nomes)
router.get('/:id/quem-pode-ter-resolvido', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
  const { rows } = await query(
    `SELECT id, name FROM users WHERE active AND role IN ('technician','admin','moderator')
     ORDER BY (id = $1) DESC, (role = 'technician') DESC, name`, [ticket.assigned_user_id || 0]);
  res.json(rows);
});

router.get('/:id/tecnicos', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canAssign(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não pode atribuir técnicos neste chamado.' });
  const { rows } = await query(
    `SELECT u.id, u.name, u.role,
            count(t.id)::int AS total,
            count(t.id) FILTER (WHERE t.priority = 4)::int AS p4,
            count(t.id) FILTER (WHERE t.priority = 3)::int AS p3,
            count(t.id) FILTER (WHERE t.priority = 2)::int AS p2,
            count(t.id) FILTER (WHERE t.priority = 1)::int AS p1,
            (SELECT json_build_object('id', w.id, 'title', w.title) FROM tickets w
              WHERE w.id = u.working_ticket_id AND w.status NOT IN (5,6,7)) AS atendendo
     FROM users u
     LEFT JOIN tickets t ON t.assigned_user_id = u.id AND t.status NOT IN (5,6,7)
     WHERE u.active AND u.role IN ('technician', 'moderator', 'admin')
     GROUP BY u.id
     ORDER BY CASE u.role WHEN 'technician' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END, count(t.id), u.name`);
  res.json(rows);
});

// ---------------------------------------------------------------------
// Mudanca de status
// ---------------------------------------------------------------------
router.post('/:id/status', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  const { status, comment } = req.body || {};
  const toStatus = parseInt(status, 10);
  if (![1, 2, 3, 4, 5, 6, 7].includes(toStatus)) {
    return res.status(422).json({ error: 'Status inválido.' });
  }
  if (toStatus === ticket.status) {
    return res.status(422).json({ error: 'O chamado já está neste status.' });
  }
  // chamado do SGO: cancelar sempre com motivo (o gerente lê no SGO)
  if (toStatus === 7 && ticket.origem && !String(comment || '').trim()) {
    return res.status(422).json({ error: 'Conte o motivo do cancelamento: ele aparece para quem pediu no SGO.', cancel_reason: true });
  }
  const triage = canTriage(user, ticket);
  const full = canStatusAny(user, ticket) || canWork(user, ticket);
  // (14/12/2026) reabrir (resolvido ou fechado -> em andamento): o técnico e quem pediu, sempre contando o motivo
  const reabrindo = toStatus === 3 && [5, 6].includes(Number(ticket.status));
  if (reabrindo && !full && reopenEquipe(user, ticket)) {
    if (!String(comment || '').trim()) return res.status(422).json({ error: 'Conte por que o chamado está sendo reaberto.', reopen_reason: true });
  } else if (reabrindo && !full && canReopen(user, ticket)) {
    if (ticket.reopen_until && new Date(ticket.reopen_until) < new Date()) {
      return res.status(403).json({ error: `O prazo para reabrir (${DIAS_PARA_REABRIR} dias depois do fechamento) acabou. Abra um chamado novo e cite o #${ticket.id}.` });
    }
    if (!String(comment || '').trim()) return res.status(422).json({ error: 'Conte o que não ficou resolvido.', reopen_reason: true });
  } else if (!full) {
    // quem so pode cancelar/reabrir os proprios chamados
    const allowed = canCancel(user, ticket) && (
      (toStatus === 7 && ![5, 6, 7].includes(ticket.status)) || // cancelar
      (toStatus === 3 && [5, 6].includes(ticket.status)));      // reabrir
    if (!allowed) {
      return res.status(403).json({ error: 'Você não pode alterar o status deste chamado.' });
    }
    // reabrir: só até 3 dias depois que o técnico fechou, e contando o que não resolveu
    if (toStatus === 3) {
      if (ticket.reopen_until && new Date(ticket.reopen_until) < new Date()) {
        return res.status(403).json({ error: `O prazo para reabrir (${DIAS_PARA_REABRIR} dias depois do fechamento) acabou. Abra um chamado novo e cite o #${ticket.id}.` });
      }
      if (!String(comment || '').trim()) return res.status(422).json({ error: 'Conte o que não ficou resolvido.', reopen_reason: true });
    }
  }

  // Em pausa: sempre com motivo e data para retomar
  let pausa = null;
  if (toStatus === 4) {
    pausa = pausas.lerPausa(req.body);
    if (pausa.error) return res.status(422).json({ error: pausa.error, pause_form: true });
  }

  // Chamado do WhatsApp sem empresa real: atribuir empresa antes de resolver.
  if ([5, 6].includes(toStatus) && exigeEmpresaNoEncerramento(ticket)) {
    return res.status(422).json({
      error: 'Este chamado veio pelo WhatsApp e ainda está sem empresa. Atribua uma empresa antes de resolver.',
      entity_required: true,
    });
  }

  const settings = await settingsStore.getAll();

  // Encerrar (Resolvido ou Fechado) sempre passa pelo formulario de encerramento.
  // Fechar um chamado que ja foi resolvido (com causa registrada) nao pede de novo.
  const jaTemEncerramento = ticket.status === 5 && !!ticket.resolution_cause_id;
  const precisaFormulario = toStatus === 5 || (toStatus === 6 && !jaTemEncerramento);

  // Quem nao pode resolver direto -> solicita aprovacao do solicitante (modelo GLPI)
  if (precisaFormulario && needsApproval(user) && settings['app.approval_on_solve']) {
    return res.status(409).json({
      error: 'Para encerrar, registre a solução e peça a aprovação do cliente.',
      request_approval: true,
    });
  }
  let resolution = null;
  if (precisaFormulario) {
    resolution = await readResolution(req.body, await perfilDaEmpresa(ticket.entity_id), { equipamento: await pedeEquipamento(ticket) });
    if (resolution.error) return res.status(422).json({ error: resolution.error, resolution_form: true, campo: resolution.campo });
  }

  const closedAt = toStatus === 6 ? new Date() : null;
  await query(
    `UPDATE tickets SET status = $1::smallint, closed_at = $2,
       resolved_at = CASE WHEN $1::smallint = 5 THEN now()
                          WHEN $1::smallint = 6 THEN COALESCE(resolved_at, now())
                          WHEN $1::smallint IN (1,2,3,4) THEN NULL ELSE resolved_at END
     WHERE id = $3`, [toStatus, closedAt, req.params.id]);
  await query(
    `INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id)
     VALUES ($1, $2, $3, $4)`, [req.params.id, ticket.status, toStatus, user.id]);
  if (resolution) await saveResolution(ticket, user, resolution);
  // chamado cancelado: os pedidos de material que não foram entregues são cancelados junto
  //   (o que já tinha sido comprado vai para o Estoque da ORCIM)
  if (toStatus === 7) await cancelarPedidosDoChamado(ticket, user);
  // (16/12/2026) chamado resolvido ou fechado: o que foi comprado direto para o local e ainda está a caminho conta como entregue
  if ([5, 6].includes(toStatus)) await entregarDiretosAoFechar(ticket, user);
  if (toStatus === 7 && String(comment || '').trim()) await query('UPDATE tickets SET cancelamento_motivo = $2 WHERE id = $1', [ticket.id, String(comment).trim().slice(0, 1000)]);
  if (pausa) {
    await query(
      `UPDATE tickets SET pause_reason = $2, pause_until = $3, pause_prev_status = $4, paused_at = now(), paused_by = $5 WHERE id = $1`,
      [ticket.id, pausa.motivo, pausa.ate, [1, 2, 3].includes(ticket.status) ? ticket.status : null, user.id]);
  } else if (ticket.status === 4) {
    await query('UPDATE tickets SET pause_reason = NULL, pause_until = NULL, pause_prev_status = NULL, paused_at = NULL WHERE id = $1', [ticket.id]);
  }
  // técnico (ou a equipe) fechou: o solicitante ainda pode reabrir por 3 dias
  const fechouPelaEquipe = toStatus === 6 && String(user.id) !== String(ticket.requester_id);
  // (22/12/2026) resolvido pela equipe: o mesmo prazo; passou, o chamado fecha sozinho (o do SGO fecha com a nota do gerente)
  const resolveuPelaEquipe = toStatus === 5 && !ticket.origem && String(user.id) !== String(ticket.requester_id);
  if (fechouPelaEquipe) {
    await query(`UPDATE tickets SET reopen_until = now() + ($2::int * interval '1 day'), awaiting_evaluation = FALSE WHERE id = $1`, [ticket.id, DIAS_PARA_REABRIR]);
  } else if (resolveuPelaEquipe) {
    await query(`UPDATE tickets SET reopen_until = now() + ($2::int * interval '1 day') WHERE id = $1`, [ticket.id, DIAS_PARA_REABRIR]);
  } else if ([1, 2, 3, 4].includes(toStatus)) {
    await query('UPDATE tickets SET reopen_until = NULL, awaiting_evaluation = FALSE, closed_by_requester = FALSE WHERE id = $1', [ticket.id]);
  }
  const reopened = [5, 6].includes(ticket.status) && toStatus === 3;
  await addHistory(ticket.id, user.id, reopened ? 'reopened' : 'status',
    notify.STATUS_LABELS[ticket.status], notify.STATUS_LABELS[toStatus]);
  await query(
    `INSERT INTO ticket_messages (ticket_id, user_id, kind, content, new_status)
     VALUES ($1, $2, $3, $4, $5)`,
    [req.params.id, user.id, (comment || resolution || pausa) ? 'comment' : 'system',
     resolution ? `Chamado ${toStatus === 6 ? 'fechado' : 'resolvido'}.${String(resolution.notes || '').trim() ? `\n\nO que foi feito: ${resolution.notes}` : ''}`
       : pausa ? `Chamado em pausa: ${pausas.MOTIVOS_PAUSA[pausa.motivo]}. Volta para a fila em ${pausa.ate.split('-').reverse().join('/')}.${comment ? `\n\n${comment}` : ''}`
         : reopened && comment ? `Chamado reaberto. O que não ficou resolvido: ${comment}`
           : toStatus === 7 && comment ? `Chamado cancelado. Motivo: ${comment}`
           : comment || `${user.name} alterou o status de "${notify.STATUS_LABELS[ticket.status]}" para "${notify.STATUS_LABELS[toStatus]}".`,
     toStatus]);
  if (triage) await claimModerator(ticket, user);

  const updated = await loadTicket(req.params.id);
  await notify.statusChanged(updated, user, toStatus);
  if ((fechouPelaEquipe || resolveuPelaEquipe) && ticket.requester_id) {
    const ate = new Date(Date.now() + DIAS_PARA_REABRIR * 86400000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    await notify.createInApp(ticket.requester_id, `Chamado #${ticket.id} ${fechouPelaEquipe ? 'fechado' : 'resolvido'}`,
      `Se o problema não foi resolvido, você pode reabrir até ${ate}.${fechouPelaEquipe ? '' : ' Depois disso o chamado fecha sozinho.'}`, ticket.id, null, 'situacao').catch(() => {});
  }
  if (resolution) {
    await notify.solutionToWhatsApp(updated, resolution.notes).catch((e) =>
      console.log('[tickets] aviso whatsapp da solucao falhou:', e.message));
  }
  res.json(decorate(updated, user));
});

// ---------------------------------------------------------------------
// Quem abriu encerra o próprio chamado, com motivo
//   resolvido -> fica "Resolvido" esperando o técnico avaliar (causa + checklist) e fechar
//   os outros -> fecha na hora, marcado como "fechado pelo usuário" (sem nota)
// ---------------------------------------------------------------------
// também chamado pela integração do SGO (o gerente encerra pelo SGO): publicoSgo.js
router.post('/:id/encerrar-usuario', (req, res) => encerrarPeloUsuario(req, res));
async function encerrarPeloUsuario(req, res) {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  if (String(ticket.requester_id) !== String(user.id) || !canCancel(user, ticket)) {
    return res.status(403).json({ error: 'Só quem abriu o chamado pode encerrá-lo por aqui.' });
  }
  if (![1, 2, 3, 4].includes(ticket.status)) return res.status(422).json({ error: 'Esse chamado já está encerrado.' });
  const motivo = String(req.body?.motivo || '');
  if (!MOTIVOS_USUARIO[motivo]) return res.status(422).json({ error: 'Escolha o motivo.' });
  const nota = String(req.body?.nota || '').trim().slice(0, 1000) || null;
  if (motivo === 'outro' && !nota) return res.status(422).json({ error: 'Explique o motivo.' });
  let ref = null;
  if (motivo === 'repetido') {
    const n = parseInt(String(req.body?.ref || '').replace('#', ''), 10);
    const outro = n && n !== Number(ticket.id) ? await loadTicket(n) : null;
    if (!outro || !canViewTicket(user, outro)) return res.status(422).json({ error: 'Informe o número do outro chamado (ex.: #12).' });
    ref = outro.id;
  }
  // técnico atendendo agora (pode estar a caminho): avisa antes
  const atendendo = (await query('SELECT name FROM users WHERE working_ticket_id = $1', [ticket.id])).rows[0];
  if (atendendo && !req.body?.confirmar) {
    return res.status(409).json({ error: `${atendendo.name} está atendendo este chamado agora (pode já estar a caminho).`, em_atendimento: true, tecnico: atendendo.name });
  }
  // "Já foi resolvido": quem abriu diz qual técnico resolveu (ele fica com o chamado para avaliar e fechar)
  let resolveu = null;
  if (motivo === 'resolvido') {
    const rid = String(req.body?.tecnico_id || '');
    resolveu = /^\d+$/.test(rid) ? (await query(
      `SELECT id, name FROM users WHERE id = $1 AND active AND role IN ('technician','admin','moderator')`, [rid])).rows[0] : null;
    if (!resolveu) return res.status(422).json({ error: 'Escolha o técnico que resolveu.', tecnico_obrigatorio: true });
  }
  // "Resolvi sozinho" dito por alguém da equipe (técnico, moderador ou admin mestre): ele mesmo vira o
  // técnico do chamado e fecha na hora, sem avaliação
  if (motivo === 'sozinho' && ['technician', 'moderator', 'admin'].includes(user.role)) {
    resolveu = { id: user.id, name: user.name };
    await query('UPDATE tickets SET resolved_by_id = $2 WHERE id = $1', [ticket.id, user.id]);
  }
  const novo = motivo === 'resolvido' ? 5 : 6;
  if (resolveu && String(resolveu.id) !== String(ticket.assigned_user_id || '')) {
    await query('UPDATE tickets SET assigned_user_id = $2, assigned_at = COALESCE(assigned_at, now()) WHERE id = $1', [ticket.id, resolveu.id]);
    await addHistory(ticket.id, user.id, 'technician', ticket.assigned_name || null, resolveu.name);
  }
  await query(
    `UPDATE tickets SET status = $2::smallint, closed_at = CASE WHEN $2::smallint = 6 THEN now() ELSE NULL END,
            resolved_at = COALESCE(resolved_at, now()),
            closed_by_requester = ($2::smallint = 6), awaiting_evaluation = ($2::smallint = 5),
            requester_close_reason = $3, requester_close_note = $4, requester_close_ref = $5, reopen_until = NULL,
            approval_status = CASE WHEN approval_status = 'pending' THEN 'none' ELSE approval_status END,
            pause_reason = NULL, pause_until = NULL, pause_prev_status = NULL, paused_at = NULL
     WHERE id = $1`, [ticket.id, novo, motivo, nota, ref]);
  await query(`INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id) VALUES ($1, $2, $3, $4)`,
    [ticket.id, ticket.status, novo, user.id]);
  await addHistory(ticket.id, user.id, novo === 5 ? 'marked_resolved' : 'closed_by_requester', notify.STATUS_LABELS[ticket.status], MOTIVOS_USUARIO[motivo]);
  const rotuloNota = motivo === 'sozinho' ? 'Como resolveu' : 'Observação';
  const texto = novo === 5
    ? `${user.name} avisou que ${resolveu.name} resolveu o problema. Falta o técnico avaliar para fechar.${nota ? `\n\n${rotuloNota}: ${nota}` : ''}`
    : `${user.name} encerrou o chamado: ${MOTIVOS_USUARIO[motivo]}${ref ? ` (é o mesmo do #${ref})` : ''}.${nota ? `\n\n${rotuloNota}: ${nota}` : ''}`;
  await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content, new_status) VALUES ($1, $2, 'comment', $3, $4)`,
    [ticket.id, user.id, texto, novo]);
  const updated = await loadTicket(ticket.id);
  await notify.statusChanged(updated, user, novo);
  // quem cuida do chamado: o técnico; sem técnico, a coordenação (admin e moderadores)
  // (equipe que resolveu sozinha: só avisa o técnico que estava antes, se tinha outro)
  const equipeSozinha = motivo === 'sozinho' && resolveu;
  const responsavel = equipeSozinha ? ticket.assigned_user_id : (resolveu ? resolveu.id : ticket.assigned_user_id);
  const quem = responsavel
    ? [responsavel]
    : equipeSozinha ? [] : (await query(`SELECT id FROM users WHERE active AND role IN ('admin','moderator')`)).rows.map((r) => r.id);
  for (const id of quem) {
    if (String(id) === String(user.id)) continue;
    await notify.createInApp(id, novo === 5 ? `#${ticket.id}: o usuário avisou que resolveu. Avalie para fechar` : `#${ticket.id} encerrado pelo usuário`,
      `${MOTIVOS_USUARIO[motivo]}${nota ? ` — ${nota}` : ''}`, ticket.id).catch(() => {});
  }
  res.json(decorate(updated, user));
}

// Excluir o chamado (só o administrador mestre; ex.: um chamado de teste). Só chamado simples: sem pedido de material
//   e sem manutenção (esses mexem no inventário: cancele). Apaga tudo dele (conversa, alterações, anexos, avisos).
//   (09/12/2026) O número nunca volta a ser usado: fica só o registro mínimo em tickets_excluidos (o número, a empresa,
//   quem excluiu e quando, sem o conteúdo), para quem abrir "#número" ver que ele foi excluído.
router.delete('/:id', async (req, res) => {
  if (!isMaster(req.user)) return res.status(403).json({ error: 'Só o administrador mestre exclui chamados.' });
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (String(req.body?.confirmar || '') !== String(ticket.id)) return res.status(422).json({ error: `Para excluir, confirme o número do chamado (${ticket.id}).` });
  const extra = (await query(`SELECT (SELECT count(*) FROM ticket_materials WHERE ticket_id = $1)::int AS mats,
                                      (SELECT count(*) FROM manutencoes WHERE ticket_id = $1)::int AS mans`, [ticket.id])).rows[0];
  if (extra.mats || extra.mans) {
    return res.status(409).json({ error: 'Este chamado tem pedido de material ou manutenção (mexem no inventário): cancele em vez de excluir.' });
  }
  await withTransaction(async (q) => {
    await q('UPDATE users SET working_ticket_id = NULL WHERE working_ticket_id = $1', [ticket.id]);
    await q('DELETE FROM inapp_notifications WHERE ticket_id = $1', [ticket.id]);
    await q('DELETE FROM notification_log WHERE ticket_id = $1', [ticket.id]);
    await q('DELETE FROM tickets WHERE id = $1', [ticket.id]);
    await q('INSERT INTO tickets_excluidos (id, entity_id, excluido_por) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [ticket.id, ticket.entity_id || null, req.user.id]);
  });
  try { fs.rmSync(path.join(config.uploadsDir, 'tickets', String(ticket.id)), { recursive: true, force: true }); } catch { /* sem anexos */ }
  realtime.emitBroadcastRoles(['admin', 'moderator', 'technician'], 'ticket:update', { id: ticket.id, excluido: true });
  res.json({ ok: true });
});

// Sugestões para o checklist da nota (o que dá para saber pelo próprio chamado)
router.get('/:id/avaliacao-sugestoes', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canResolve(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
  res.json({ criterios: avaliacao.CRITERIOS, sugestoes: await avaliacao.sugestoes(ticket) });
});

// ---------------------------------------------------------------------
// Solicitacao de aprovacao (solucao proposta)
// ---------------------------------------------------------------------
router.post('/:id/approval', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  if (!canResolve(user, ticket)) {
    return res.status(403).json({ error: 'Apenas o técnico responsável ou a triagem pode registrar a solução.' });
  }
  if (ticket.approval_status === 'pending') {
    return res.status(422).json({ error: 'Já existe aprovação pendente.' });
  }
  if (exigeEmpresaNoEncerramento(ticket)) {
    return res.status(422).json({
      error: 'Este chamado veio pelo WhatsApp e ainda está sem empresa. Atribua uma empresa antes de resolver.',
      entity_required: true,
    });
  }
  const resolution = await readResolution(req.body, await perfilDaEmpresa(ticket.entity_id), { equipamento: await pedeEquipamento(ticket) });
  if (resolution.error) return res.status(422).json({ error: resolution.error, resolution_form: true, campo: resolution.campo });
  const solution = resolution.notes || 'Chamado resolvido.';

  await query(
    `UPDATE tickets SET approval_status = 'pending', approval_requested_by_id = $1,
            approval_comment = $2, approval_requested_at = now(),
            approval_responded_by_id = NULL, approval_responded_at = NULL
     WHERE id = $3`, [user.id, solution, req.params.id]);
  await query(
    `INSERT INTO ticket_messages (ticket_id, user_id, kind, content)
     VALUES ($1, $2, 'approval', $3)`,
    [req.params.id, user.id, `Solicitação de aprovação enviada ao cliente.\n\nSolução proposta: ${solution}`]);
  await addHistory(ticket.id, user.id, 'solution', null, solution);
  await saveResolution(ticket, user, resolution);

  const updated = await loadTicket(req.params.id);
  await notify.approvalRequested(updated, user);
  res.json(decorate(updated, user));
});

// ---------------------------------------------------------------------
// Resposta do cliente a aprovacao (aprovar / reprovar)
// ---------------------------------------------------------------------
router.post('/:id/approval/respond', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  if (!canApprove(user, ticket)) {
    return res.status(403).json({ error: 'Você não pode aprovar/reprovar este chamado.' });
  }
  if (ticket.approval_status !== 'pending') {
    return res.status(422).json({ error: 'Não há aprovação pendente neste chamado.' });
  }
  const decision = req.body?.decision;
  if (!['approved', 'rejected'].includes(decision)) {
    return res.status(422).json({ error: 'Decisão inválida.' });
  }
  if (decision === 'approved' && exigeEmpresaNoEncerramento(ticket)) {
    return res.status(422).json({
      error: 'Este chamado veio pelo WhatsApp e ainda está sem empresa. A equipe precisa atribuir uma empresa antes de fechar.',
      entity_required: true,
    });
  }
  const note = String(req.body?.comment || '').trim();

  const newStatus = decision === 'approved' ? 6 : 3;
  const closedAt = newStatus === 6 ? new Date() : null;
  await query(
    `UPDATE tickets SET approval_status = $1, approval_responded_by_id = $2,
            approval_responded_at = now(), approval_comment = $3,
            status = $4::smallint, closed_at = $5,
            resolved_at = CASE WHEN $4::smallint = 6 THEN COALESCE(resolved_at, now()) ELSE NULL END
     WHERE id = $6`,
    [decision, user.id, note, newStatus, closedAt, req.params.id]);
  await query(
    `INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id)
     VALUES ($1, $2, $3, $4)`, [req.params.id, ticket.status, newStatus, user.id]);
  await addHistory(ticket.id, user.id, decision === 'approved' ? 'approved' : 'rejected',
    notify.STATUS_LABELS[ticket.status], notify.STATUS_LABELS[newStatus]);
  await query(
    `INSERT INTO ticket_messages (ticket_id, user_id, kind, content, new_status)
     VALUES ($1, $2, 'approval', $3, $4)`,
    [req.params.id, user.id,
     `${user.name} ${decision === 'approved' ? 'APROVOU' : 'REPROVOU'} a solução proposta.` +
     `${note ? `\n\n${note}` : ''}`,
     newStatus]);

  const updated = await loadTicket(req.params.id);
  await notify.approvalResponded(updated, decision, user.name);
  if (decision === 'approved' && updated.resolution_notes) {
    await notify.solutionToWhatsApp(updated, updated.resolution_notes).catch((e) =>
      console.log('[tickets] aviso whatsapp da solucao aprovada falhou:', e.message));
  }
  res.json(decorate(updated, user));
});

// ---------------------------------------------------------------------
// Citações na conversa:  @[Nome](u12) = pessoa citada · #16 = outro chamado
//   GET /tickets/:id/mencionaveis -> quem pode ser citado (quem consegue abrir o chamado:
//   equipe da Orcim, solicitante, técnico e gestores da empresa)
// ---------------------------------------------------------------------
const RE_MENCAO = /@\[([^\]\n]{1,80})\]\(u(\d+)\)/g;
async function mencionaveis(ticket) {
  const { rows } = await query(
    `SELECT u.id, u.name, u.role, u.client_level, l.name AS location_name
     FROM users u LEFT JOIN locations l ON l.id = u.location_id
     WHERE u.active AND (
       u.role IN ('admin', 'moderator', 'technician')
       OR u.id = $1 OR u.id = $2
       OR (u.role = 'client' AND u.client_level >= 2 AND (u.entity_id = $3
           OR u.id IN (SELECT user_id FROM user_entities WHERE entity_id = $3))))
     ORDER BY (u.id = $2) DESC, (u.id = $1) DESC, u.name`,
    [ticket.requester_id, ticket.assigned_user_id || 0, ticket.entity_id]);
  return rows;
}
router.get('/:id/mencionaveis', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
  const lista = await mencionaveis(ticket);
  res.json(lista.filter((u) => String(u.id) !== String(req.user.id)).map((u) => ({
    id: u.id, name: u.name, location_name: u.location_name,
    papel: u.role === 'admin' ? 'Admin Mestre' : u.role === 'moderator' ? 'Moderador' : u.role === 'technician' ? 'Técnico'
      : Number(u.client_level) === 2 ? 'Gestor' : 'Solicitante',
  })));
});

// ---------------------------------------------------------------------
// Mensagens / notas no chamado
//   - equipe (admin, admin local, moderador, tecnico): kind 'internal' = nota interna
//   - cliente gestor: kind 'note' (instrucao/solicitacao)
//   - demais: kind 'comment'
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// Pedido de material ligado ao inventário e ao Estoque de T.I.
//   cada item pedido tem: preço unitário, posto de destino e situação
//   pedido    -> nada no inventário ainda
//   comprado  -> cada unidade entra no inventário como "Comprado - aguardando chegar", com preço e posto
//   chegou    -> "Na ORCIM" (READY: já está na ORCIM, pronto para sair para o local)
//   entregue  -> "Em estoque" (Estoque de T.I. do posto) ou "Operando" (inventário do posto),
//                ou sai do inventário se for "só marcar entregue" (consumível)
//   cancelado -> sai do inventário (o que ainda não tinha sido entregue)
//   O solicitante é avisado a cada mudança (sem o preço).
// ---------------------------------------------------------------------
const SITUACAO_MATERIAL = {
  solicitado: 'Pedido', comprado: 'Comprado (a caminho da ORCIM)', chegou: 'Separado para rota',
  rota: 'A caminho do local', entregue: 'Entregue', cancelado: 'Cancelado',
};
const ESTADO_DO_PEDIDO = { comprado: 'ORDERED', chegou: 'READY', rota: 'READY' };
const podeMexerPedido = (user, ticket) => canResolve(user, ticket) || (has(user, 'inventory.manage') && canViewTicket(user, ticket));

// Pedido cancelado com item já comprado: o item existe (está chegando ou já chegou na ORCIM),
//   então vai para o Estoque da ORCIM em vez de sumir (Comprado continua "a caminho"; Na ORCIM / a caminho do local = em estoque)
async function devolverParaOrcim(q, ticket, vivos, user, motivo = 'cancelado') {
  for (const a of vivos.filter((x) => ['ORDERED', 'READY'].includes(x.status))) {
    const estado = a.status === 'ORDERED' ? 'ORDERED' : 'STOCK';
    // contado por quantidade (cabo, papel...): soma de volta no mesmo item do Estoque da ORCIM, se tiver
    const igual = estado === 'STOCK' && a.controle === 'quantidade' && a.name ? (await q(
      `SELECT id FROM assets WHERE entity_id IS NULL AND status = 'STOCK' AND controle = 'quantidade' AND upper(name) = upper($1) AND id <> $2 ORDER BY id LIMIT 1`,
      [a.name, a.id])).rows[0] : null;
    if (igual) {
      await q('UPDATE assets SET quantity = quantity + $2, updated_at = now() WHERE id = $1', [igual.id, Number(a.quantity) || 0]);
      await q(`UPDATE assets SET quantity = 0, status = 'DISPOSED', entity_id = NULL, location_id = NULL, updated_at = now(), notes = concat_ws(' · ', notes, $2::text) WHERE id = $1`,
        [a.id, `Pedido #${ticket.id} ${motivo}: somado de volta ao Estoque da ORCIM`]);
      await q(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetUpdated','quantity',$3)`, [igual.id, user.id, `+${a.quantity} (pedido #${ticket.id} ${motivo})`]);
      continue;
    }
    await q(`UPDATE assets SET entity_id = NULL, location_id = NULL, status = $2, updated_at = now(),
               notes = concat_ws(' · ', notes, $3::text) WHERE id = $1`, [a.id, estado, `Pedido #${ticket.id} ${motivo}: voltou para o Estoque da ORCIM`]);
    await q(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','entity_id',$3,'Estoque da ORCIM')`,
      [a.id, user.id, `pedido #${ticket.id} ${motivo}`]);
  }
}

async function cancelarPedidosDoChamado(ticket, user) {
  const { rows } = await query("SELECT * FROM ticket_materials WHERE ticket_id = $1 AND status NOT IN ('entregue','cancelado')", [ticket.id]);
  if (!rows.length) return;
  await withTransaction(async (q) => {
    for (const m of rows) {
      await sincronizarEquipamentos(q, ticket, m, 'cancelado', user);
      await q(`UPDATE ticket_materials SET status = 'cancelado', asset_ids = '{}', asset_id = NULL, status_at = now(), status_by = $2,
                      etapas = etapas || jsonb_build_object('cancelado', now()) WHERE id = $1`, [m.id, user.id]);
    }
  });
  const comprados = rows.filter((m) => (m.asset_ids || []).length).length;
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [ticket.id, user.id,
    `Pedido de material cancelado junto com o chamado (${rows.length} item(ns))${comprados ? ` · ${comprados} já comprado(s) foram para o Estoque da ORCIM` : ''}`]);
}

// Itens separados do Estoque da ORCIM (reservados para o pedido) acompanham a etapa do pedido
async function seguirItensDaOrcim(q, ticket, m, vivos, situacao, user) {
  if (situacao === 'solicitado') { await devolverParaOrcim(q, ticket, vivos, user, 'separação desfeita'); return []; }
  if (situacao === 'entregue' && m.destino === 'nenhum') {
    for (const a of vivos) {
      await q(`UPDATE assets SET status = 'DISPOSED', updated_at = now(), notes = concat_ws(' · ', notes, $2::text) WHERE id = $1`, [a.id, `Consumível entregue pelo pedido #${ticket.id}`]);
      await q(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','status',$3,'DISPOSED')`, [a.id, user.id, a.status]);
    }
    return [];
  }
  const local = m.location_id || ticket.location_id || null;
  const estado = situacao === 'entregue' ? (m.destino === 'estoque' ? 'STOCK' : 'OPERATING') : 'READY';
  const out = [];
  for (const a of vivos) {
    // guardado no Estoque de T.I. do posto: o contado por quantidade soma com o mesmo item de lá
    const igual = estado === 'STOCK' && a.controle === 'quantidade' ? (await q(
      `SELECT id FROM assets WHERE entity_id = $1 AND location_id IS NOT DISTINCT FROM $2 AND controle = 'quantidade' AND status = 'STOCK' AND responsible_user_id IS NULL AND dono_nome IS NULL
         AND upper(name) = upper($3) AND id <> $4 ORDER BY id LIMIT 1`, [ticket.entity_id, local, a.name, a.id])).rows[0] : null;
    if (igual) {
      await q(`UPDATE assets SET price = CASE WHEN $3::numeric IS NULL THEN price WHEN price IS NULL OR quantity = 0 THEN $3::numeric
                 ELSE round((price * quantity + $3::numeric * $2) / (quantity + $2), 2) END, quantity = quantity + $2 WHERE id = $1`, [igual.id, Number(a.quantity) || 0, a.price]);
      await q(`UPDATE assets SET quantity = 0, status = 'DISPOSED', updated_at = now(), notes = concat_ws(' · ', notes, $2::text) WHERE id = $1`, [a.id, `Somado ao estoque do posto (pedido #${ticket.id})`]);
      await q(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetUpdated','quantity',$3)`, [igual.id, user.id, `+${a.quantity} (pedido #${ticket.id})`]);
      out.push(String(igual.id));
      continue;
    }
    await q('UPDATE assets SET status = $2, location_id = $3, updated_at = now() WHERE id = $1', [a.id, estado, local]);
    if (a.status !== estado) {
      await q(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','status',$3,$4)`, [a.id, user.id, a.status, estado]);
    }
    if (estado === 'STOCK') {
      await q(`INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, price, note, quantity) VALUES ($1,'entry',$2,$3,$4,$5,$6,$7)`,
        [a.id, user.id, ticket.entity_id, local, a.price == null ? null : Number(a.price) * (a.controle === 'quantidade' ? Number(a.quantity) : 1), `Entregue pelo pedido #${ticket.id}`, a.controle === 'quantidade' ? Number(a.quantity) : 1]);
    }
    out.push(String(a.id));
  }
  return out;
}

// Deixa os equipamentos do item iguais à situação do pedido (dentro de uma transação)
async function sincronizarEquipamentos(q, ticket, m, situacao, user) {
  const ids = (m.asset_ids || []).map(String);
  let vivos = ids.length ? (await q('SELECT id, status, controle, name, quantity, price, preco_proprio FROM assets WHERE id = ANY($1::bigint[]) AND entity_id IS NOT NULL', [ids])).rows : [];
  const apagar = async (lista) => { if (lista.length) await q('DELETE FROM assets WHERE id = ANY($1::bigint[])', [lista.map((a) => a.id)]); };
  if (situacao === 'cancelado') { await devolverParaOrcim(q, ticket, vivos, user); return []; }
  // (22/12/2026) inventário desligado: o pedido anda sem criar nada lá. O que este pedido já tinha posto no inventário
  //   (antes de desligar) continua acompanhando a etapa, para os dados não ficarem errados quando ele voltar
  if (!vivos.length && !(await inventario.ligado())) return [];
  // separado do Estoque da ORCIM: são os itens de verdade (com etiqueta, série, quantidade). Não viram outro registro:
  //   só acompanham a etapa; voltar para "Pedido" devolve para a ORCIM; consumível entregue sai do inventário (usado)
  if (m.origem_orcim && vivos.length) return seguirItensDaOrcim(q, ticket, m, vivos, situacao, user);
  if (situacao === 'solicitado' || (situacao === 'entregue' && m.destino === 'nenhum')) {
    // voltou para "Pedido" (a compra foi desfeita) ou é consumível: não fica no inventário
    await apagar(vivos.filter((a) => ['ORDERED', 'READY'].includes(a.status) || situacao === 'entregue'));
    return [];
  }
  // vai sair do Estoque da ORCIM e não foi comprado: nada na empresa até a entrega (a entrega tira de lá)
  if (m.origem_orcim && !vivos.length && situacao !== 'entregue') return [];
  const estado = situacao === 'entregue' ? (m.destino === 'estoque' ? 'STOCK' : 'OPERATING') : ESTADO_DO_PEDIDO[situacao];
  const qtd = Math.min(Math.max(Number(m.quantity) || 1, 1), 200);
  const local = m.location_id || ticket.location_id || null;
  const tipo = InvCat.existe(m.asset_type) ? m.asset_type : InvCat.doMaterial(m.tipo, null);
  // sem etiqueta, um registro só com a quantidade: periférico (mouse, cabo...) e consumível (papel, bobina, toner...).
  //   Só equipamento (notebook, monitor...) vira um item por unidade. (Antes o consumível, que chega como "Outro",
  //   virava uma linha por unidade: 20 bobinas = 20 itens.)
  //   (03/12/2026) vale o tipo da categoria: periférico e consumível são por quantidade, equipamento é por unidade
  const porQuantidade = m.tipo === 'consumivel' || InvCat.grupo(tipo) === 'periferico' || InvCat.grupo(tipo) === 'consumivel';
  // deixou de ser periférico: o registro único "por quantidade" sai e entram os itens com etiqueta
  if (!porQuantidade && vivos.some((a) => a.controle === 'quantidade')) {
    await apagar(vivos.filter((a) => a.controle === 'quantidade'));
    vivos = vivos.filter((a) => a.controle !== 'quantidade');
  }
  // periférico ou consumível: sem etiqueta, um registro só com a quantidade
  if (porQuantidade) {
    const n = Math.max(Number(m.quantity) || 1, 1);
    const extras = vivos.slice(1);
    await apagar(extras);
    let a = vivos[0];
    if (a) {
      await q(`UPDATE assets SET status = $2, price = $3, location_id = $4, type = $5, controle = 'quantidade', quantity = $6 WHERE id = $1`, [a.id, estado, m.price, local, tipo, n]);
      if (a.status !== estado) {
        await q(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','status',$3,$4)`, [a.id, user.id, a.status, estado]);
      }
    } else {
      const { rows } = await q(
        `INSERT INTO assets (entity_id, name, type, status, location_id, price, notes, created_by, controle, quantity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'quantidade', $9) RETURNING id, status`,
        [ticket.entity_id, String(m.name).toUpperCase(), tipo, estado, local, m.price, `Pedido #${ticket.id}`, user.id, n]);
      a = rows[0];
      await q(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetCreated','name',$3)`, [a.id, user.id, `pedido #${ticket.id} (${n} un)`]);
    }
    if (estado === 'STOCK') {
      // chegou no estoque: soma com o mesmo item que já está no estoque do posto (contado junto)
      const igual = (await q(
        `SELECT id FROM assets WHERE entity_id = $1 AND location_id IS NOT DISTINCT FROM $2 AND controle = 'quantidade' AND status = 'STOCK' AND responsible_user_id IS NULL AND dono_nome IS NULL
           AND upper(name) = upper($3) AND id <> $4 ORDER BY id LIMIT 1`, [ticket.entity_id, local, m.name, a.id])).rows[0];
      const alvo = igual ? igual.id : a.id;
      if (igual) {
        // custo médio: (qtd antiga × preço antigo + qtd nova × preço novo) / total
        await q(`UPDATE assets SET price = CASE WHEN $3::numeric IS NULL THEN price WHEN price IS NULL OR quantity = 0 THEN $3::numeric
                   ELSE round((price * quantity + $3::numeric * $2) / (quantity + $2), 2) END,
                   quantity = quantity + $2 WHERE id = $1`, [igual.id, n, m.price]);
        await q(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetUpdated','quantity',$3)`, [igual.id, user.id, `+${n} (pedido #${ticket.id})`]);
        await q('DELETE FROM assets WHERE id = $1', [a.id]);
      }
      await q(`INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, price, note, quantity) VALUES ($1,'entry',$2,$3,$4,$5,$6,$7)`,
        [alvo, user.id, ticket.entity_id, local, m.price === null || m.price === undefined ? null : Number(m.price) * n, `Entregue pelo pedido #${ticket.id}`, n]);
      if (igual) m.somado_em = String(igual.id);
      return igual ? [] : [String(a.id)];
    }
    return [String(a.id)];
  }
  const atuais = vivos.map((a) => String(a.id));
  for (const a of vivos) {
    // (14/12/2026) unidade com preço próprio (Recebido com valores diferentes) fica com o dela
    await q(`UPDATE assets SET status = $2, price = CASE WHEN preco_proprio THEN price ELSE $3 END, location_id = $4, type = $5 WHERE id = $1`, [a.id, estado, m.price, local, tipo]);
    if (a.status !== estado) {
      await q(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','status',$3,$4)`,
        [a.id, user.id, a.status, estado]);
      if (estado === 'STOCK') {
        await q(`INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, price, note) VALUES ($1,'entry',$2,$3,$4,$5,$6)`,
          [a.id, user.id, ticket.entity_id, local, a.preco_proprio ? a.price : m.price, `Entregue pelo pedido #${ticket.id}`]);
      }
    }
  }
  for (let i = atuais.length; i < qtd; i += 1) {
    const { rows } = await q(
      `INSERT INTO assets (entity_id, name, type, status, location_id, price, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [ticket.entity_id, String(m.name).toUpperCase(), tipo, estado, local, m.price, `Pedido #${ticket.id}`, user.id]);
    atuais.push(String(rows[0].id));
    await q(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetCreated','name',$3)`,
      [rows[0].id, user.id, `pedido #${ticket.id}`]);
    if (estado === 'STOCK') {
      await q(`INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, price, note) VALUES ($1,'entry',$2,$3,$4,$5,$6)`,
        [rows[0].id, user.id, ticket.entity_id, local, m.price, `Entregue pelo pedido #${ticket.id}`]);
    }
  }
  return atuais;
}

const semPermissaoItens = async () => ((await inventario.ligado()) ? 'Seu perfil não cadastra itens no inventário. Peça a quem cuida do inventário.' : 'Seu perfil não muda a etapa dos pedidos. Peça a quem cuida das compras.');

// Muda o item: { status?, price?, location_id?, destino?, asset_type? } — o que vier é gravado e o inventário acompanha
async function atualizarItemPedido(req, res, forcar = {}) {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  if (!podeMexerPedido(user, ticket)) return res.status(403).json({ error: 'Seu perfil não pode mudar os pedidos de material.' });
  const b = { ...(req.body || {}), ...forcar };
  const { rows } = await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id]);
  if (!rows.length) return res.status(404).json({ error: 'Material não encontrado.' });
  const atual = rows[0];
  const novo = { ...atual };
  if (b.status !== undefined) {
    if (!SITUACAO_MATERIAL[b.status]) return res.status(422).json({ error: 'Situação inválida.' });
    // entregue = o item já vive no inventário (pode ter sido retirado, transferido, somado ao estoque do posto):
    //   voltar a etapa aqui duplicaria ou apagaria itens de lá
    if (atual.status === 'entregue' && b.status !== 'entregue') {
      return res.status(422).json({ error: (await inventario.ligado()) ? 'Este item já foi entregue e está no inventário. Para mudar, ajuste o item no Inventário (devolver, transferir ou dar baixa).' : 'Este item já foi entregue: a etapa não muda mais.' });
    }
    novo.status = b.status;
  }
  if (b.price !== undefined) {
    if (!has(user, 'values.view')) return res.status(403).json({ error: 'Só o Administrador Mestre informa preço e cotação.' });
    const p = b.price === null || b.price === '' ? null : Number(String(b.price).replace(',', '.'));
    if (p !== null && (!Number.isFinite(p) || p < 0 || p >= 1e10)) return res.status(422).json({ error: 'Preço inválido.' });
    novo.price = p;
  }
  // (04/12/2026) cotações (equipamento): várias lojas com o preço de cada unidade; a marcada como escolhida vira o preço
  novo.cotacoes = Array.isArray(atual.cotacoes) ? atual.cotacoes : [];
  if (b.cotacoes !== undefined) {
    if (!has(user, 'values.view')) return res.status(403).json({ error: 'Só o Administrador Mestre informa preço e cotação.' });
    if (!Array.isArray(b.cotacoes) || b.cotacoes.length > 8) return res.status(422).json({ error: 'Até 8 cotações por item.' });
    const lista = [];
    // (17/12/2026) quem fez cada cotação: a tela manda o id de cada uma; a que já existe mantém o autor (e a data),
    //   a nova fica com quem está salvando. As de antes (sem id) continuam sem autor
    const antigas = Array.isArray(atual.cotacoes) ? atual.cotacoes : [];
    const porId = new Map(antigas.filter((x) => x && x.id).map((x) => [String(x.id), x]));
    let semAutor = antigas.filter((x) => x && !x.id).length;
    for (const c of b.cotacoes) {
      const loja = String((c && c.loja) || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      const bruto = c && c.preco;
      const preco = bruto === null || bruto === undefined || bruto === '' ? null : Number(String(bruto).replace(',', '.'));
      if (preco !== null && (!Number.isFinite(preco) || preco < 0 || preco >= 1e10)) return res.status(422).json({ error: 'Preço inválido numa cotação.' });
      let link = String((c && c.link) || '').trim().slice(0, 500);
      if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`;
      if (!loja && preco === null && !link && !String((c && c.modelo) || '').trim()) continue; // linha vazia
      const modelo = String((c && c.modelo) || '').trim().replace(/\s+/g, ' ').slice(0, 120); // (14/12/2026) o modelo cotado
      // (15/12/2026) mais de uma unidade com preços diferentes: um preço para cada (o preço da cotação vira a média)
      let precosUn = null; let precoFinal = preco;
      if (Array.isArray(c && c.precos_un) && c.precos_un.length) {
        if (c.precos_un.length > 999) return res.status(422).json({ error: 'Unidades demais na cotação.' });
        precosUn = c.precos_un.map((v) => (v === null || v === undefined || v === '' ? NaN : Number(String(v).replace(',', '.'))));
        if (precosUn.some((v) => !Number.isFinite(v) || v < 0 || v >= 1e10)) return res.status(422).json({ error: 'Preencha o preço de cada unidade da cotação.' });
        precosUn = precosUn.map((v) => Math.round(v * 100) / 100);
        precoFinal = Math.round((precosUn.reduce((a, v) => a + v, 0) / precosUn.length) * 100) / 100;
      }
      const idCot = /^[\w-]{6,40}$/.test(String((c && c.id) || '')) ? String(c.id) : null;
      let autor = {};
      if (idCot && porId.has(idCot)) { const a = porId.get(idCot); autor = { id: idCot, por_id: a.por_id || null, por_nome: a.por_nome || null, em: a.em || null }; }
      else if (!idCot && semAutor > 0) semAutor -= 1;
      else autor = { id: idCot || `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, por_id: user.id, por_nome: user.name || null, em: new Date().toISOString() };
      lista.push({ ...autor, loja, modelo, preco: precoFinal, ...(precosUn ? { precos_un: precosUn } : {}), link: link || null, escolhida: !!(c && c.escolhida) });
    }
    let marcada = false;
    lista.forEach((c) => { if (c.escolhida) { if (marcada) c.escolhida = false; marcada = true; } });
    novo.cotacoes = lista;
    const escolhida = lista.find((c) => c.escolhida && c.preco !== null);
    if (escolhida && b.price === undefined) novo.price = escolhida.preco;
  }
  if (b.location_id !== undefined) {
    if (b.location_id) {
      const ok = await query('SELECT id FROM locations WHERE id = $1 AND entity_id = $2', [b.location_id, ticket.entity_id]);
      if (!ok.rows.length) return res.status(422).json({ error: 'Esse posto não é da empresa do chamado.' });
      novo.location_id = ok.rows[0].id;
    } else novo.location_id = null;
  }
  if (b.destino !== undefined) {
    if (!['estoque', 'inventario', 'nenhum'].includes(b.destino)) return res.status(422).json({ error: 'Destino inválido.' });
    novo.destino = b.destino;
  }
  if (b.asset_type !== undefined && InvCat.existe(b.asset_type)) novo.asset_type = b.asset_type;
  if (b.previsao !== undefined) {
    if (b.previsao && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.previsao))) return res.status(422).json({ error: 'Data prevista inválida.' });
    novo.previsao = b.previsao || null;
  }
  // item já comprado (tem equipamento próprio) é entregue ele mesmo: não sai do Estoque da ORCIM
  if (b.orcim !== undefined) novo.origem_orcim = !!b.orcim && !(atual.asset_ids || []).length;
  // (16/12/2026) rápido: a ORCIM comprou (ou já entregou) e o sistema não foi atualizado. Vai direto de Pedido para Comprado
  //   ou para Entregue, sem cotação e sem preço, e o item entra no inventário com o nome do local ou do setor no fim:
  //   "ROTEADOR (POSTO PALHA SECA)"
  // (16/12/2026) comprado direto para o local: a loja entrega lá, sem passar pela ORCIM. Vai de Pedido para "A caminho do local";
  //   quem pediu confirma quando chegar ("Recebi") ou conta como entregue quando o chamado é fechado
  const direto = !!b.direto;
  if (direto && (b.status !== 'rota' || atual.status !== 'solicitado' || atual.origem_orcim || atual.origem_local)) {
    return res.status(422).json({ error: 'Comprado direto para o local é só para itens que ainda estão em Pedido.' });
  }
  let nomeRapido = null;
  if (b.rapido) {
    if (!['comprado', 'entregue', 'rota'].includes(b.status) || (b.status === 'rota' && !b.direto) || atual.status !== 'solicitado' || atual.origem_orcim) return res.status(422).json({ error: 'O rápido (já comprado ou já entregue) é só para itens que ainda estão em Pedido.' });
    let destino = null;
    if (novo.para_user_id) destino = ((await query('SELECT name FROM users WHERE id = $1', [novo.para_user_id])).rows[0] || {}).name || null;
    if (!destino && novo.para_nome) destino = novo.para_nome;
    if (!destino && ticket.requester_id) {
      const r = (await query('SELECT name, conta_setor, location_id FROM users WHERE id = $1', [ticket.requester_id])).rows[0];
      if (r && r.conta_setor && r.location_id) destino = r.name; // pedido da conta de um setor: o nome do setor
    }
    const lid = novo.location_id || ticket.location_id;
    if (!destino && lid) destino = ((await query('SELECT name FROM locations WHERE id = $1', [lid])).rows[0] || {}).name || null;
    nomeRapido = `${String(novo.name || '').toUpperCase()}${destino ? ` (${String(destino).toUpperCase()})` : ''}`.slice(0, 200);
  }
  if (novo.status === 'entregue' && !novo.destino) novo.destino = 'inventario';
  // entregue pela tela de pedidos = o técnico confirmou a entrega
  if (novo.status === 'entregue' && atual.status !== 'entregue') {
    if (!podeEntregarPedido(user, ticket) && novo.destino !== 'nenhum') return res.status(403).json({ error: await semPermissaoItens() });
    await query('UPDATE ticket_materials SET price = $2, location_id = $3, asset_type = $4, previsao = $5, cotacoes = $6::jsonb WHERE id = $1',
      [atual.id, novo.price, novo.location_id, novo.asset_type || null, novo.previsao || null, JSON.stringify(novo.cotacoes || [])]);
    try {
      const r2 = await concluirEntrega(ticket, { ...atual, ...novo, status: atual.status }, { destino: novo.destino, orcim: !!novo.origem_orcim }, user);
      if (nomeRapido) {
        if (r2.ids.length) await query('UPDATE assets SET name = $2 WHERE id = ANY($1::bigint[])', [r2.ids, nomeRapido]);
        await addHistory(ticket.id, user.id, 'material_campos', `${atual.quantity} ${atual.unit || 'un'} · ${atual.name}`,
          `já entregue, sem passar pelas etapas e sem preço${!r2.comInventario ? '' : r2.ids.length ? ` · no inventário como ${nomeRapido}` : novo.destino === 'nenhum' ? ' · só entrega (não entra no inventário)' : ' · somado ao estoque do local'}`);
      }
      return res.json({ ok: true, asset_ids: r2.ids });
    }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
  }
  const mexeInventario = ['comprado', 'chegou', 'rota'].includes(novo.status) || (novo.status === 'entregue' && novo.destino !== 'nenhum');
  if (mexeInventario && !has(user, 'inventory.manage')) {
    return res.status(403).json({ error: await semPermissaoItens() });
  }
  const mudouSituacao = novo.status !== atual.status;
  let ids = atual.asset_ids || [];
  try {
  await withTransaction(async (q) => {
    // trava a linha: outra pessoa pode ter mudado o pedido agora há pouco
    const agora = (await q('SELECT status FROM ticket_materials WHERE id = $1 FOR UPDATE', [atual.id])).rows[0];
    if (!agora || agora.status !== atual.status) throw Object.assign(new Error('Esse pedido mudou agora há pouco. Recarregue a página.'), { status: 409 });
    // o inventário acompanha (também quando só o preço, o posto ou o destino mudam)
    // item já entregue: o que está no inventário segue a vida dele (baixas, transferências, conserto);
    //   mudar preço, posto ou previsão do pedido não mexe mais lá
    const jaEntregue = !mudouSituacao && atual.status === 'entregue';
    if (!jaEntregue && (mudouSituacao || ids.length || mexeInventario)) ids = await sincronizarEquipamentos(q, ticket, novo, novo.status, user);
    if (nomeRapido && ids.length) await q('UPDATE assets SET name = $2 WHERE id = ANY($1::bigint[])', [ids, nomeRapido]);
    await q(`UPDATE ticket_materials SET status = $2, price = $3, location_id = $4, destino = $5, asset_type = $6, asset_ids = $7::bigint[],
                    asset_id = $8, status_at = CASE WHEN $9 THEN now() ELSE status_at END,
                    status_by = CASE WHEN $9 THEN $10 ELSE status_by END,
                    etapas = CASE WHEN $9 THEN etapas || jsonb_build_object($2::text, now()) ELSE etapas END,
                    previsao = $11, origem_orcim = $12, cotacoes = $13::jsonb WHERE id = $1`,
      [atual.id, novo.status, novo.price, novo.location_id, novo.destino || null, novo.asset_type || null, ids, ids[0] || null, mudouSituacao, user.id,
        novo.previsao || null, !!novo.origem_orcim, JSON.stringify(novo.cotacoes || [])]);
  });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  // (15/12/2026) voltou uma etapa: as datas das etapas desfeitas saem (a linha do tempo não mostra o que não vale mais)
  //   e fica no Histórico do chamado, com quem fez
  if (forcar.voltou && mudouSituacao) {
    const ORDEM = ['solicitado', 'comprado', 'chegou', 'rota', 'entregue'];
    const depois = [...ORDEM.slice(ORDEM.indexOf(novo.status) + 1), ...(novo.status === 'solicitado' ? ['direto'] : [])];
    await query('UPDATE ticket_materials SET etapas = etapas - $2::text[] WHERE id = $1', [atual.id, depois]);
    await addHistory(ticket.id, user.id, 'material_volta', `${atual.quantity} ${atual.unit || 'un'} · ${atual.name}: ${SITUACAO_MATERIAL[atual.status]}`,
      `${SITUACAO_MATERIAL[novo.status]}${forcar.motivo ? ` (${forcar.motivo})` : ''}`);
  }
  if (direto && mudouSituacao) {
    await query("UPDATE ticket_materials SET etapas = etapas || jsonb_build_object('comprado', now(), 'direto', now()) WHERE id = $1", [atual.id]);
    await addHistory(ticket.id, user.id, 'material_campos', `${atual.quantity} ${atual.unit || 'un'} · ${atual.name}`, 'comprado direto para o local (a loja entrega lá; quem pediu confirma quando chegar)');
  }
  if (nomeRapido && mudouSituacao) {
    await addHistory(ticket.id, user.id, 'material_campos', `${atual.quantity} ${atual.unit || 'un'} · ${atual.name}`, `comprado sem cotação e sem preço${ids.length ? ` · no inventário como ${nomeRapido}` : ''}`);
  }
  // compra: fornecedor e nota fiscal da linha (preenchidos ao receber na ORCIM)
  const txtCompra = (v) => String(v ?? '').trim().slice(0, 120) || null;
  if (b.fornecedor !== undefined) await query('UPDATE ticket_materials SET fornecedor = $2 WHERE id = $1', [atual.id, txtCompra(b.fornecedor)]);
  if (b.nota_fiscal !== undefined) await query('UPDATE ticket_materials SET nota_fiscal = $2 WHERE id = $1', [atual.id, txtCompra(b.nota_fiscal)]);
  // só a previsão de entrega mudou: quem pediu fica sabendo do novo dia
  const diaIso = (d) => (!d ? null : d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10));
  if (!mudouSituacao && b.previsao !== undefined && novo.previsao && diaIso(novo.previsao) !== diaIso(atual.previsao)
    && !['entregue', 'cancelado'].includes(novo.status) && ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
    await notify.createInApp(ticket.requester_id, `Seu pedido #${ticket.id}: nova previsão de entrega`,
      `${atual.quantity} ${atual.unit || 'un'} · ${atual.name}: entrega prevista para ${diaIso(novo.previsao) === hojeSP() ? 'hoje' : dataBR(diaIso(novo.previsao))}`, ticket.id, '#/meus-pedidos', 'previsao').catch(() => {});
  }
  // (14/12/2026) o que mudou no item fora a situação fica no Histórico do chamado (o preço não aparece: é da equipe)
  {
    const antes = [];
    const depois = [];
    if (b.previsao !== undefined && diaIso(novo.previsao) !== diaIso(atual.previsao)) {
      antes.push('previsão ' + (atual.previsao ? dataBR(diaIso(atual.previsao)) : 'sem data'));
      depois.push('previsão ' + (novo.previsao ? dataBR(diaIso(novo.previsao)) : 'sem data'));
    }
    if (b.location_id !== undefined && String(atual.location_id || '') !== String(novo.location_id || '')) {
      const nomeLoc = async (id) => (id ? ((await query('SELECT name FROM locations WHERE id = $1', [id])).rows[0] || {}).name || '—' : 'sem local');
      antes.push('vai para ' + await nomeLoc(atual.location_id));
      depois.push('vai para ' + await nomeLoc(novo.location_id));
    }
    const DESTINO = { estoque: 'Estoque de T.I.', inventario: 'inventário do local', nenhum: 'só entrega' };
    if (!mudouSituacao && b.destino !== undefined && (atual.destino || '') !== (novo.destino || '')) {
      antes.push('destino ' + (DESTINO[atual.destino] || '—'));
      depois.push('destino ' + (DESTINO[novo.destino] || '—'));
    }
    const precoAntes = atual.price === null || atual.price === undefined ? null : Number(atual.price);
    const precoDepois = novo.price === null || novo.price === undefined ? null : Number(novo.price);
    if ((b.price !== undefined && precoAntes !== precoDepois)
      || (b.fornecedor !== undefined && (atual.fornecedor || '') !== (txtCompra(b.fornecedor) || ''))
      || (b.nota_fiscal !== undefined && (atual.nota_fiscal || '') !== (txtCompra(b.nota_fiscal) || ''))) depois.push('dados da compra atualizados');
    if (depois.length) {
      await addHistory(ticket.id, user.id, 'material_campos', atual.quantity + ' ' + (atual.unit || 'un') + ' · ' + atual.name,
        antes.length ? antes.join(' · ') + ' → ' + depois.join(' · ') : depois.join(' · '));
    }
  }
  if (mudouSituacao) {
    const posto = novo.location_id ? (await query('SELECT name FROM locations WHERE id = $1', [novo.location_id])).rows[0]?.name : ticket.location_name;
    const onde = novo.status === 'entregue' && novo.destino === 'estoque' ? ' (Estoque de T.I.)' : '';
    const prev = novo.previsao && !['entregue', 'cancelado'].includes(novo.status) ? ` · entrega prevista para ${novo.previsao === hojeSP() ? 'hoje' : dataBR(novo.previsao)}` : '';
    const texto = `${atual.quantity} ${atual.unit || 'un'} · ${atual.name}: ${SITUACAO_MATERIAL[novo.status]}${posto && novo.status !== 'cancelado' ? ` · vai para ${posto}${onde}` : ''}${prev}${forcar.nota ? ` · ${forcar.nota}` : ''}`;
    await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`, [ticket.id, user.id, `Pedido de material — ${texto}`]);
    if (ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
      await notify.createInApp(ticket.requester_id, `Seu pedido #${ticket.id}: ${forcar.voltou ? 'voltou para ' : ''}${SITUACAO_MATERIAL[novo.status].toLowerCase()}`, texto, ticket.id, '#/meus-pedidos', 'item').catch(() => {});
    }
  }
  res.json({ ok: true, asset_ids: ids, asset_id: ids[0] || null });
}

// Situação (e o que mais vier junto: preço, posto, destino)
// ---------------------------------------------------------------------
// (07/12/2026) Adicionar item a um chamado já aberto: a TI viu que o problema precisa de uma peça (o mouse falhando
//   precisa de outro, o PDV de um leitor novo) e pede no próprio chamado, sem o usuário abrir outro. O item entra no
//   pedido deste chamado e segue o caminho normal (comprar, separar, rota, entrega); o solicitante é avisado e acompanha
//   em Meus pedidos, e o administrador mestre vê em Pedidos.
//   POST /tickets/:id/materials { itens: [{ material_id, quantity }] }
// ---------------------------------------------------------------------
// (14/12/2026) Cotação: lê a página do link da loja e devolve o preço, o modelo (título do produto) e a loja, quando a
//   página informa (dados estruturados de produto ou as etiquetas de preço). Muitas lojas bloqueiam leitura automática:
//   aí volta vazio e a pessoa digita. Só endereços públicos (não lê a rede interna), até 3 redirecionamentos, 8 s e 3 MB.
const dnsP = require('dns').promises;
const netMod = require('net');
const ipPrivado = (ip) => {
  if (netMod.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const x = ip.toLowerCase();
  return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || (x.startsWith('::ffff:') && ipPrivado(x.slice(7)));
};
async function urlPublica(u) {
  let url; try { url = new URL(u); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  if (url.port && !['80', '443'].includes(url.port)) return null;
  const ends = await dnsP.lookup(url.hostname, { all: true }).catch(() => []);
  if (!ends.length || ends.some((e) => ipPrivado(e.address))) return null;
  return url;
}
const numPreco = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  let t = String(v).replace(/[^\d.,]/g, '');
  if (!t) return null;
  const ult = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  if (ult >= 0 && t.length - ult - 1 === 2) t = t.slice(0, ult).replace(/[.,]/g, '') + '.' + t.slice(ult + 1);
  else t = t.replace(/[.,]/g, '');
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
};
const desHtml = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function lerProduto(html, host) {
  const meta = (nome) => {
    const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${nome}["'][^>]*>`, 'i');
    const tag = (html.match(re) || [])[0]; if (!tag) return null;
    return desHtml((tag.match(/content=["']([^"']*)["']/i) || [])[1]);
  };
  let preco = null; let nome = null; let marca = null;
  // 1) dados estruturados (JSON-LD) de produto
  const blocos = html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || [];
  const visita = (o) => {
    if (!o || typeof o !== 'object' || (preco && nome)) return;
    if (Array.isArray(o)) { o.forEach(visita); return; }
    const tipo = [].concat(o['@type'] || []).map(String);
    if (tipo.some((x) => /Product/i.test(x))) {
      nome = nome || (o.name ? desHtml(o.name) : null);
      marca = marca || (o.brand ? desHtml(typeof o.brand === 'object' ? o.brand.name : o.brand) : null);
      for (const of of [].concat(o.offers || [])) {
        const p = numPreco(of && (of.price ?? of.lowPrice ?? (of.priceSpecification && [].concat(of.priceSpecification)[0] && [].concat(of.priceSpecification)[0].price)));
        if (p) { preco = preco || p; break; }
      }
    }
    if (o['@graph']) visita(o['@graph']);
  };
  for (const b of blocos) { try { visita(JSON.parse(b.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim())); } catch { /* bloco inválido */ } }
  // 2) etiquetas de preço da página
  preco = preco || numPreco(meta('product:price:amount')) || numPreco(meta('og:price:amount')) || numPreco(meta('price')) || numPreco(meta('twitter:data1'));
  // (15/12/2026) as lojas que não usam dados de produto: Amazon (o preço a pagar e o título do produto) e Mercado Livre
  //   (o valor em "andes-money-amount", quando a página vem)
  if (/amazon\./i.test(host)) {
    // o preço a pagar (o valor grande da página); senão, o primeiro "R$ 0,00" escondido para leitor de tela
    const bloco = (html.match(/data-a-size="xl"[\s\S]{0,300}?class="a-offscreen">\s*(R\$\s?[\d.]+,\d{2})\s*</) || html.match(/(?:aok|a)-offscreen">\s*(R\$\s?[\d.]+,\d{2})\s*</) || [])[1];
    preco = preco || numPreco(bloco);
    const tit = (html.match(/id="productTitle"[^>]*>([^<]+)</) || [])[1];
    if (tit) nome = nome || desHtml(tit);
  }
  if (/mercadoli[vb]re\./i.test(host) && !preco) {
    const fr = (html.match(/andes-money-amount__fraction[^>]*>([\d.]+)</) || [])[1];
    const ct = (html.match(/andes-money-amount__cents[^>]*>(\d{2})</) || [])[1];
    if (fr) preco = numPreco(`${fr},${ct || '00'}`);
  }
  nome = nome || meta('og:title') || desHtml((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1]) || null;
  // o nome sem o pedaço da loja no fim (" | KaBuM!", " : Amazon.com.br", " - Mercado Livre")
  if (nome) nome = nome.replace(/\s*[|:\-–]\s*(KaBuM!?|Amazon\.com\.br|Amazon|Mercado Livre|MercadoLivre)\s*$/i, '').trim();
  const loja = LOJA_NOME(host) || meta('og:site_name') || host.replace(/^www\./, '').split('.')[0].replace(/^./, (c) => c.toUpperCase());
  return { preco, modelo: nome ? nome.slice(0, 120) : null, marca, loja: loja ? loja.slice(0, 80) : null };
}
const LOJA_NOME = (host) => (/kabum\./i.test(host) ? 'KaBuM!' : /amazon\./i.test(host) ? 'Amazon' : /mercadoli[vb]re\./i.test(host) ? 'Mercado Livre' : null);
// a loja respondeu com a página de verificação de robô (não tentamos passar por ela: a pessoa digita o preço)
const paginaDeBloqueio = (status, html) => [202, 403, 429, 503].includes(status)
  || /suspicious-traffic|validateCaptcha|captcha|robot check|Digite os caracteres|account-verification/i.test(String(html).slice(0, 200000));
const leiturasLink = new Map(); // user -> [horários] (no máximo 20 por minuto)
router.post('/cotacao/ler-link', async (req, res) => {
  if (!has(req.user, 'values.view')) return res.status(403).json({ error: 'Só o Administrador Mestre informa preço e cotação.' });
  const agoraMs = Date.now();
  const recentes = (leiturasLink.get(String(req.user.id)) || []).filter((x) => agoraMs - x < 60000);
  if (recentes.length >= 20) return res.status(429).json({ error: 'Muitos links lidos em pouco tempo. Espere um minuto.' });
  recentes.push(agoraMs); leiturasLink.set(String(req.user.id), recentes);
  let atual = String((req.body || {}).url || '').trim().slice(0, 500);
  if (atual && !/^https?:\/\//i.test(atual)) atual = `https://${atual}`;
  try {
    for (let i = 0; i < 4; i += 1) {
      const url = await urlPublica(atual);
      if (!url) return res.json({ ok: false, motivo: 'Link inválido ou de endereço interno.' });
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000),
        credentials: 'omit', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'pt-BR,pt;q=0.9' } });
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.get('location')) { atual = new URL(r.headers.get('location'), url).toString(); continue; }
      if (!r.ok || r.status === 202) return res.json({ ok: false, bloqueio: true, loja: LOJA_NOME(url.hostname), motivo: `${LOJA_NOME(url.hostname) || 'Essa loja'} não deixa ler o preço automaticamente.` });
      if (!/html/i.test(r.headers.get('content-type') || '')) return res.json({ ok: false, motivo: 'O link não é uma página de produto.' });
      if (Number(r.headers.get('content-length') || 0) > 3e6) return res.json({ ok: false, motivo: 'A página é grande demais para ler.' });
      let html = ''; const dec = new TextDecoder();
      for await (const pedaco of r.body) { html += dec.decode(pedaco, { stream: true }); if (html.length > 3e6) break; }
      const p = lerProduto(html, url.hostname);
      if (!p.preco && paginaDeBloqueio(r.status, html)) return res.json({ ok: false, bloqueio: true, loja: LOJA_NOME(url.hostname), motivo: `${LOJA_NOME(url.hostname) || 'Essa loja'} não deixa ler o preço automaticamente.` });
      return res.json({ ok: !!p.preco, ...p, motivo: p.preco ? null : 'A página não informa o preço de um jeito que dê para ler.' });
    }
    return res.json({ ok: false, motivo: 'Redirecionamentos demais.' });
  } catch (e) {
    return res.json({ ok: false, motivo: 'Não consegui abrir o link (demorou ou a loja bloqueou).' });
  }
});

router.post('/:id/materials', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  // (14/12/2026) quem abriu também inclui itens que esqueceu de pedir, enquanto o chamado está aberto
  if (!canAddItems(user, ticket) && !canAlterarProprio(user, ticket)) {
    return res.status(403).json({ error: [6, 7].includes(Number(ticket.status)) ? 'O chamado já foi fechado ou cancelado.' : 'Só a equipe de TI que atende o chamado adiciona itens.' });
  }
  const pedidos = (Array.isArray(req.body?.itens) ? req.body.itens : [])
    .map((i) => ({ id: parseInt(i?.material_id, 10), qtd: parseInt(i?.quantity, 10) }))
    .filter((i) => i.id > 0 && i.qtd > 0 && i.qtd <= 999).slice(0, 30);
  if (!pedidos.length) return res.status(422).json({ error: 'Escolha pelo menos um item do catálogo.' });
  const { rows: mats } = await query('SELECT id, name, unit, tipo, asset_type FROM materials WHERE active AND id = ANY($1::bigint[])', [pedidos.map((p) => p.id)]);
  const porId = new Map(mats.map((m) => [String(m.id), m]));
  const itens = pedidos.filter((p) => porId.has(String(p.id))).map((p) => ({ ...porId.get(String(p.id)), qtd: p.qtd }));
  if (!itens.length) return res.status(422).json({ error: 'Esses itens não estão mais no catálogo.' });
  for (const m of itens) {
    const tipo = m.tipo || 'periferico';
    await query(
      `INSERT INTO ticket_materials (ticket_id, material_id, name, unit, quantity, tipo, asset_type, destino, status_at, status_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9)`,
      [ticket.id, m.id, m.name, m.unit || null, m.qtd, tipo, InvCat.doMaterial(tipo, m.asset_type), tipo === 'consumivel' ? 'nenhum' : null, user.id]);
  }
  const lista = itens.map((m) => `${m.qtd} ${m.unit || 'un'} · ${m.name}`).join(', ');
  await addHistory(ticket.id, user.id, 'materials_added', null, lista);
  await query(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)`,
    [ticket.id, user.id, `${user.name} pediu para este chamado: ${lista}. Acompanhe a entrega em Meus pedidos.`]);
  // o solicitante (no sininho de Meus pedidos) e o administrador mestre, que cuida das compras
  if (String(ticket.requester_id) !== String(user.id)) {
    await notify.createInApp(ticket.requester_id, `Item pedido para o seu chamado #${ticket.id}`,
      `${user.name} pediu: ${lista}. Você acompanha a entrega em Meus pedidos.`, ticket.id, '#/meus-pedidos').catch(() => {});
  }
  const mestres = await query(`SELECT id FROM users WHERE active AND role = 'admin' AND id <> $1 AND id <> $2`, [user.id, ticket.requester_id]);
  for (const r of mestres.rows) {
    await notify.createInApp(r.id, `Item novo no pedido do chamado #${ticket.id}`, `${user.name} pediu: ${lista}.`, ticket.id, '#/pedidos').catch(() => {});
  }
  const updated = await loadTicket(ticket.id);
  emitUpdate(updated, await notify.summary(updated));
  res.status(201).json({ ok: true, adicionados: itens.length });
});

// (10/12/2026) Triagem/editar: mudar a quantidade de um item ou tirar o item do pedido. Só enquanto está "Pedido"
//   (depois de comprado, cada unidade já virou item no inventário: aí muda pela situação). Fica em Alterações, com quem.
const linhaItem = (m, q) => `${q} ${m.unit || 'un'} · ${m.name}`;
// (14/12/2026) quem abriu o chamado mexe só nos itens que ele mesmo pediu (os da equipe da ORCIM, não)
const itemDeQuemAbriu = (m, ticket) => !m.status_by || String(m.status_by) === String(ticket.requester_id);
const podeMexerNoItem = (user, ticket, m) => podeMexerPedido(user, ticket) || (canAlterarProprio(user, ticket) && itemDeQuemAbriu(m, ticket));
router.patch('/:id/materials/:mid/quantidade', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeMexerPedido(req.user, ticket) && !canAlterarProprio(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não pode mudar os pedidos de material.' });
  const q = parseInt(req.body && req.body.quantity, 10);
  if (!(q > 0 && q <= 999)) return res.status(422).json({ error: 'Quantidade inválida (de 1 a 999).' });
  const { rows: [m] } = await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id]);
  if (!m) return res.status(404).json({ error: 'Item não encontrado.' });
  if (!podeMexerNoItem(req.user, ticket, m)) return res.status(403).json({ error: 'Esse item foi a equipe da ORCIM que pediu: só ela muda.' });
  if (m.status !== 'solicitado') return res.status(422).json({ error: `"${m.name}" já está como ${SITUACAO_MATERIAL[m.status] || m.status}: a quantidade só muda enquanto o item está como Pedido.` });
  if (Number(m.quantity) === q) return res.json({ ok: true, igual: true });
  await query('UPDATE ticket_materials SET quantity = $2 WHERE id = $1', [m.id, q]);
  await addHistory(ticket.id, req.user.id, 'material_qtd', linhaItem(m, m.quantity), linhaItem(m, q));
  const updated = await loadTicket(ticket.id);
  emitUpdate(updated, await notify.summary(updated));
  res.json({ ok: true });
});
router.delete('/:id/materials/:mid', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeMexerPedido(req.user, ticket) && !canAlterarProprio(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não pode mudar os pedidos de material.' });
  const { rows: [m] } = await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id]);
  if (!m) return res.status(404).json({ error: 'Item não encontrado.' });
  if (!podeMexerNoItem(req.user, ticket, m)) return res.status(403).json({ error: 'Esse item foi a equipe da ORCIM que pediu: só ela tira.' });
  if (m.status !== 'solicitado') return res.status(422).json({ error: `"${m.name}" já está como ${SITUACAO_MATERIAL[m.status] || m.status}: para tirar, cancele o item na situação.` });
  await query('DELETE FROM ticket_materials WHERE id = $1', [m.id]);
  await addHistory(ticket.id, req.user.id, 'material_removed', linhaItem(m, m.quantity), null);
  const updated = await loadTicket(ticket.id);
  emitUpdate(updated, await notify.summary(updated));
  res.json({ ok: true });
});

// (16/12/2026) Separar unidades: um item com várias unidades vira duas linhas (ex.: 2 monitores -> 1 + 1), cada uma com as suas
//   cotações, o seu "Comprar esta", as suas etapas e o seu carrinho. Só enquanto o item está em Pedido (ou em cotação).
//   As cotações vão para as duas linhas; quem tinha um preço por unidade fica com os preços das suas unidades.
router.post('/:id/materials/:mid/separar-unidades', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeMexerPedido(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não pode mudar os pedidos de material.' });
  const n = parseInt(req.body && req.body.quantidade, 10);
  try {
    const out = await withTransaction(async (q) => {
      const m = (await q('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2 FOR UPDATE', [req.params.mid, ticket.id])).rows[0];
      if (!m) throw Object.assign(new Error('Item não encontrado.'), { status: 404 });
      if (m.status !== 'solicitado' || m.origem_orcim || m.origem_local) throw Object.assign(new Error('Só dá para separar as unidades enquanto o item está em Pedido.'), { status: 422 });
      const total = Number(m.quantity) || 1;
      if (total < 2) throw Object.assign(new Error('O item tem uma unidade só.'), { status: 422 });
      if (!Number.isInteger(n) || n < 1 || n >= total) throw Object.assign(new Error(`Escolha de 1 a ${total - 1} unidades para a linha nova.`), { status: 422 });
      const fica = total - n;
      // as cotações: cada linha com os preços das suas unidades (a média vira o preço da cotação)
      const partir = (lista, de, ate) => (Array.isArray(lista) ? lista : []).map((c) => {
        if (!Array.isArray(c.precos_un) || !c.precos_un.length) return { ...c };
        const p = c.precos_un.slice(de, ate);
        return { ...c, precos_un: p, preco: p.length ? Math.round((p.reduce((a, v) => a + Number(v), 0) / p.length) * 100) / 100 : c.preco };
      });
      const cotFica = partir(m.cotacoes, 0, fica); const cotNova = partir(m.cotacoes, fica, total);
      const precoDe = (cots) => { const e = cots.find((c) => c.escolhida && c.preco !== null && c.preco !== undefined); return e ? e.preco : m.price; };
      await q('UPDATE ticket_materials SET quantity = $2, cotacoes = $3::jsonb, price = $4 WHERE id = $1', [m.id, fica, JSON.stringify(cotFica), precoDe(cotFica)]);
      const nova = (await q(`INSERT INTO ticket_materials (ticket_id, material_id, name, unit, quantity, status, status_at, status_by, destino, price, location_id, asset_type,
          etapas, previsao, origem_orcim, origem_local, tipo, sugestao, detalhe, metragem, para_asset_id, para_user_id, para_nome, cotacoes)
        SELECT ticket_id, material_id, name, unit, $2, status, status_at, status_by, destino, $3, location_id, asset_type,
          etapas, previsao, origem_orcim, origem_local, tipo, sugestao, detalhe, metragem, para_asset_id, para_user_id, para_nome, $4::jsonb
        FROM ticket_materials WHERE id = $1 RETURNING id`, [m.id, n, precoDe(cotNova), JSON.stringify(cotNova)])).rows[0];
      return { m, fica, nova: nova.id };
    });
    await addHistory(ticket.id, req.user.id, 'material_campos', linhaItem(out.m, Number(out.m.quantity)), `unidades separadas: ${out.fica} + ${n} ${out.m.unit || 'un'} (cada parte com a sua cotação e as suas etapas)`);
    const updated = await loadTicket(ticket.id);
    emitUpdate(updated, await notify.summary(updated));
    res.json({ ok: true, fica: out.fica, nova: { id: String(out.nova), quantidade: n } });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});
router.post('/:id/materials/:mid/status', (req, res) => atualizarItemPedido(req, res));
// (15/12/2026) Voltar uma etapa (não só avançar): Comprado -> Pedido (as unidades "a caminho" saem do inventário),
//   Recebido na ORCIM -> Comprado (voltam a "a caminho"), A caminho do local -> Recebido/Separado. Saiu do Estoque da ORCIM:
//   Separado -> Pedido (o item volta para o Estoque da ORCIM). Entregue não volta (o item já vive no inventário do local).
//   Quem pediu recebe o aviso da etapa, como sempre; fica no Histórico com quem fez e o motivo (opcional).
router.post('/:id/materials/:mid/voltar', async (req, res) => {
  const { rows: [m] } = await query('SELECT status, origem_orcim, origem_local, etapas FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, req.params.id]);
  if (!m) return res.status(404).json({ error: 'Item não encontrado.' });
  if (m.status === 'entregue') return res.status(422).json({ error: (await inventario.ligado()) ? 'O item já foi entregue e está no inventário do local: não volta de etapa. Ajuste pelo Inventário (devolver, transferir ou dar baixa).' : 'O item já foi entregue: não volta de etapa.' });
  if (m.status === 'cancelado') return res.status(422).json({ error: 'O item foi cancelado.' });
  const ANTERIOR = m.origem_orcim ? { chegou: 'solicitado', rota: 'chegou' }
    : (m.etapas || {}).direto ? { rota: 'solicitado' } // comprado direto para o local: volta para Pedido (desfaz a compra)
      : { comprado: 'solicitado', chegou: 'comprado', rota: 'chegou' };
  const anterior = ANTERIOR[m.status];
  if (!anterior) return res.status(422).json({ error: 'O item já está na primeira etapa.' });
  const motivo = String((req.body || {}).motivo || '').trim().replace(/\s+/g, ' ').slice(0, 300) || null;
  return atualizarItemPedido(req, res, { status: anterior, voltou: true, motivo, nota: `voltou de "${SITUACAO_MATERIAL[m.status]}"${motivo ? `: ${motivo}` : ''}` });
});
// Só preço, posto, destino ou categoria do equipamento (sem mudar a situação)
router.patch('/:id/materials/:mid', (req, res) => { const { status, ...resto } = req.body || {}; req.body = resto; return atualizarItemPedido(req, res); });
// ---------------------------------------------------------------------
// Entrega do pedido: a TI marca "a caminho do local" (levar na rota) e a entrega é confirmada
// por quem pediu ("Recebi") ou pelo técnico. Ao confirmar, o item entra no inventário da empresa
// (em uso ou no Estoque de T.I. do posto); se veio do Estoque da ORCIM, sai de lá.
// ---------------------------------------------------------------------
const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

// (16/12/2026) chamado fechado: as compras diretas para o local que ainda estão "a caminho" ficam como entregues (no inventário do local)
async function entregarDiretosAoFechar(ticket, user) {
  const { rows } = await query("SELECT * FROM ticket_materials WHERE ticket_id = $1 AND status = 'rota' AND etapas ? 'direto'", [ticket.id]);
  for (const m of rows) {
    try { await concluirEntrega(ticket, m, { destino: m.destino || 'inventario', orcim: false }, user); } catch (e) { console.error('[pedido] entrega ao fechar o chamado:', e.message); }
  }
}

// tira o item do Estoque da ORCIM (sem checar perfil: quem chama já checou)
async function entregaDaOrcim(q, ticket, m, destino, user, etiquetas = []) {
  const locId = m.location_id || ticket.location_id;
  const loc = locId ? (await q('SELECT id, name FROM locations WHERE id = $1 AND entity_id = $2', [locId, ticket.entity_id])).rows[0] : null;
  if (!loc) throw Object.assign(new Error('O pedido não tem posto de destino. Escolha o posto no pedido.'), { status: 422 });
  const ent = (await q('SELECT id, name FROM entities WHERE id = $1', [ticket.entity_id])).rows[0];
  const achados = (await orcimEstoque.procurar([{ id: m.id, name: m.name }]))[m.id] || { itens: [], disponivel: 0 };
  const precisa = Math.max(Number(m.quantity) || 1, 1);
  // (24/12/2026) os de etiqueta lida entram mesmo com outro nome no estoque
  const daMao = etiquetas.length ? (await q("SELECT id, asset_tag FROM assets WHERE entity_id IS NULL AND status = 'STOCK' AND controle <> 'quantidade' AND upper(asset_tag) = ANY($1::text[])", [etiquetas])).rows
    .filter((a) => !achados.itens.some((x) => String(x.id) === String(a.id))) : [];
  if (achados.disponivel + daMao.length < precisa) return null; // não tem o bastante: quem chamou decide
  // tira o que o pedido tinha criado (comprado / chegou): o item de verdade vem da ORCIM
  const antigos = (m.asset_ids || []).map(String);
  if (antigos.length) {
    const vivos = (await q("SELECT id FROM assets WHERE id = ANY($1::bigint[]) AND status IN ('ORDERED','READY')", [antigos])).rows.map((r) => r.id);
    if (vivos.length) {
      await q('DELETE FROM stock_movements WHERE asset_id = ANY($1::bigint[])', [vivos]);
      await q('DELETE FROM asset_history WHERE asset_id = ANY($1::bigint[])', [vivos]);
      await q('DELETE FROM assets WHERE id = ANY($1::bigint[])', [vivos]);
    }
  }
  const ids = []; let valor = 0; let temPreco = false; let falta = precisa;
  // (23/12/2026) o técnico leu a etiqueta: sai do estoque justamente o item que está na mão dele
  const lida = (a) => (a.asset_tag && etiquetas.includes(String(a.asset_tag).trim().toUpperCase()) ? 0 : 1);
  for (const a of [...achados.itens, ...daMao].sort((x, y) => lida(x) - lida(y))) {
    if (falta <= 0) break;
    const item = (await q("SELECT * FROM assets WHERE id = $1 AND entity_id IS NULL AND status = 'STOCK' FOR UPDATE", [a.id])).rows[0];
    if (!item) continue;
    const qtd = item.controle === 'quantidade' ? Math.min(falta, Number(item.quantity)) : 1;
    if (qtd <= 0) continue;
    const alvo = await orcimEstoque.transferir(q, {
      item, ent, loc, destino: destino === 'inventario' ? 'uso' : 'estoque', qtd, userId: user.id,
      nota: `Entregue pelo pedido #${ticket.id} (do Estoque da ORCIM)`,
    });
    ids.push(String(alvo));
    if (item.price != null) { valor += Number(item.price) * qtd; temPreco = true; }
    falta -= qtd;
  }
  if (falta > 0) throw Object.assign(new Error('O Estoque da ORCIM mudou agora há pouco. Tente de novo.'), { status: 409 });
  return { ids, unit: temPreco ? Math.round((valor / precisa) * 100) / 100 : null, loc };
}

// (24/12/2026) O miolo da entrega de um item do pedido, dentro de uma transação aberta. Serve à janela do pedido (concluirEntrega)
//   e à Nova entrega (services/entregaAvulsa.js), que entrega vários itens do mesmo chamado num comprovante só.
//   localId: onde foi entregue de verdade (se não era o do pedido, o item passa a ser de lá)
//   tolera: sem saldo no Estoque da ORCIM, entrega assim mesmo e avisa para conferir
//   Devolve { ids, fichas (os ids mais o item do estoque onde a quantidade foi somada), destino, daOrcim, faltouNaOrcim, comInventario }
async function entregarItem(q, ticket, item, { destino, orcim, tolera = false, localId = null, etiquetas = [] }, user) {
  let m = item; let ids = []; let unit = null; let daOrcim = false; let faltouNaOrcim = false;
  // item já comprado é entregue ele mesmo (não tira do Estoque da ORCIM)
  if ((m.asset_ids || []).length) orcim = false;
  // (22/12/2026) inventário desligado: a entrega fica registrada no pedido e marcada, para saber o que não entrou no inventário
  const comInventario = await inventario.ligado();
  if (!comInventario) orcim = false;
  // pedido para uma pessoa: fica em uso com ela (não vai para o estoque do posto); consumível continua só entregue
  const paraPessoa = !!(m.para_user_id || m.para_nome);
  if (paraPessoa && destino !== 'nenhum') destino = 'inventario';
  // trava a linha: "Recebi" de quem pediu e a confirmação do técnico ao mesmo tempo não entregam duas vezes
  const agora = (await q('SELECT status FROM ticket_materials WHERE id = $1 FOR UPDATE', [m.id])).rows[0];
  if (!agora || ['entregue', 'cancelado'].includes(agora.status) || agora.status !== m.status) {
    throw Object.assign(new Error('Esse item já foi entregue ou mudou agora há pouco. Recarregue a página.'), { status: 409 });
  }
  if (localId && String(localId) !== String(m.location_id || ticket.location_id || '')) {
    await q('UPDATE ticket_materials SET location_id = $2 WHERE id = $1', [m.id, localId]);
    m = { ...m, location_id: localId };
  }
  // a etiqueta lida é de um item que está no Estoque da ORCIM: é ele que está sendo entregue, mesmo sem ter sido separado antes
  if (comInventario && !orcim && !(m.asset_ids || []).length && etiquetas.length && entityIdsOf(user) === null) {
    orcim = (await q("SELECT 1 FROM assets WHERE entity_id IS NULL AND status = 'STOCK' AND controle <> 'quantidade' AND upper(asset_tag) = ANY($1::text[]) LIMIT 1", [etiquetas])).rows.length > 0;
  }
  if (orcim && destino !== 'nenhum') {
    const r = await entregaDaOrcim(q, ticket, m, destino, user, etiquetas);
    if (r) { ids = r.ids; unit = r.unit; daOrcim = true; }
    else if (!tolera) throw Object.assign(new Error(`O Estoque da ORCIM não tem a quantidade de "${m.name}".`), { status: 422 });
    else faltouNaOrcim = true; // o item foi entregue: registra e avisa a TI para conferir o Estoque da ORCIM
  }
  const entregue = { ...m, status: 'entregue', destino };
  if (!daOrcim) ids = await sincronizarEquipamentos(q, ticket, entregue, 'entregue', user);
  // (28/12/2026) o item fica com a pessoa e continua contando no local
  if (paraPessoa && destino !== 'nenhum' && ids.length) {
    await q(`UPDATE assets SET responsible_user_id = $2, dono_nome = $3, status = 'OPERATING' WHERE id = ANY($1::bigint[])`,
      [ids, m.para_user_id || null, m.para_user_id ? null : m.para_nome]);
  }
  const fora = !comInventario && destino !== 'nenhum' && !ids.length;
  await q(`UPDATE ticket_materials SET fora_inventario = $8, status = 'entregue', destino = $2, asset_ids = $3::bigint[], asset_id = $4, price = COALESCE(price, $5),
                  status_at = now(), status_by = $6, confirmado_por = $6, origem_orcim = (origem_orcim OR $7),
                  etapas = etapas || jsonb_build_object('entregue', now()) WHERE id = $1`,
    [m.id, destino, ids, ids[0] || null, unit, user.id, daOrcim, fora]);
  return { ids, fichas: ids.length ? ids : [entregue.somado_em].filter(Boolean), destino, daOrcim, faltouNaOrcim, comInventario };
}

// Conclui a entrega (Entregue): registra no inventário, grava a etapa, avisa quem precisa saber
async function concluirEntrega(ticket, m, { destino: pedidoDestino, orcim, porQuemPediu, comp = null }, user) {
  let prova = null; let r = null;
  try { await withTransaction(async (q) => {
    r = await entregarItem(q, ticket, m, { destino: pedidoDestino, orcim, tolera: !!porQuemPediu, etiquetas: comp ? comp.unidades.map((u) => u.etiqueta).filter(Boolean) : [] }, user);
    prova = await entregas.gravar(q, { ticket, m, ids: r.fichas, comp, user, sempre: true });
  }); } catch (e) { if (prova) prova.desfazer(); throw e; }
  const { ids, destino, daOrcim, faltouNaOrcim, comInventario } = r;
  const posto = m.location_id ? (await query('SELECT name FROM locations WHERE id = $1', [m.location_id])).rows[0]?.name : ticket.location_name;
  const onde = destino === 'estoque' ? 'Estoque de T.I.' : destino === 'inventario' ? 'Inventário da Empresa' : 'consumível';
  const quem = porQuemPediu ? `${user.name} (quem pediu)` : user.name;
  const texto = `${m.quantity} ${m.unit || 'un'} · ${m.name}: Entregue${posto ? ` em ${posto}` : ''}${comInventario ? ` (${onde})` : ''}${entregas.resumo(prova)}${daOrcim ? ' · saiu do Estoque da ORCIM' : ''}${faltouNaOrcim ? ' · o Estoque da ORCIM não tinha esse item no sistema: confira lá' : ''} · confirmado por ${quem}`;
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [ticket.id, user.id, `Pedido de material — ${texto}`]);
  if (ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
    await notify.createInApp(ticket.requester_id, `Seu pedido #${ticket.id}: entregue`, texto, ticket.id, '#/meus-pedidos', 'item').catch(() => {});
  }
  // quem pediu confirmou: avisa quem levou (técnico que marcou "a caminho do local")
  if ((porQuemPediu || faltouNaOrcim) && m.status_by && String(m.status_by) !== String(user.id)) {
    await notify.createInApp(m.status_by, `Entrega confirmada · #${ticket.id}`, texto, ticket.id).catch(() => {});
  }
  return { ids, daOrcim, comInventario, entrega: prova ? prova.id : null };
}

const podeEntregarPedido = (user, ticket) => podeMexerPedido(user, ticket) && has(user, 'inventory.manage');

// Levar na rota: "a caminho do local" { destino, orcim, previsao }
router.post('/:id/materials/:mid/rota', (req, res) => {
  const b = req.body || {};
  if (b.destino !== undefined && !['estoque', 'inventario', 'nenhum'].includes(String(b.destino))) return res.status(422).json({ error: 'Destino inválido.' });
  return atualizarItemPedido(req, res, { status: 'rota', destino: b.destino || 'inventario', previsao: b.previsao || hojeSP(), ...(b.orcim !== undefined ? { orcim: !!b.orcim } : {}) });
});

// Separar do Estoque da ORCIM: o item sai de lá agora e fica "Separado para rota", reservado para este pedido
//   (aparece em Separado p/ chamados e no "a caminho" do posto). Na entrega, é ele mesmo que vai para o posto.
//   Só a equipe da ORCIM. { asset_ids? } itens da ORCIM escolhidos (senão, os que combinam com o nome)
router.post('/:id/materials/:mid/separar', inventario.exigir, async (req, res) => {
  const user = req.user;
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeEntregarPedido(user, ticket) || entityIdsOf(user) !== null) return res.status(403).json({ error: 'Só a equipe da ORCIM separa itens do Estoque da ORCIM.' });
  const m = (await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id])).rows[0];
  if (!m) return res.status(404).json({ error: 'Material não encontrado.' });
  if (m.status !== 'solicitado') return res.status(422).json({ error: 'Só dá para separar um item que ainda está como Pedido.' });
  const locId = m.location_id || ticket.location_id;
  const loc = locId ? (await query('SELECT id, name FROM locations WHERE id = $1 AND entity_id = $2', [locId, ticket.entity_id])).rows[0] : null;
  if (!loc) return res.status(422).json({ error: 'O pedido não tem posto de destino. Escolha o posto no pedido.' });
  const ent = (await query('SELECT id, name FROM entities WHERE id = $1', [ticket.entity_id])).rows[0];
  const precisa = Math.max(Number(m.quantity) || 1, 1);
  const achados = (await orcimEstoque.procurar([{ id: m.id, name: m.name }]))[m.id];
  let candidatos = achados ? achados.itens : [];
  const escolhidos = Array.isArray(req.body?.asset_ids) ? req.body.asset_ids.map(String).filter((x) => /^\d+$/.test(x)) : [];
  if (escolhidos.length) candidatos = candidatos.filter((a) => escolhidos.includes(String(a.id)));
  const tem = candidatos.reduce((s, a) => s + (a.controle === 'quantidade' ? Number(a.quantity) : 1), 0);
  if (tem < precisa) return res.status(422).json({ error: tem ? `O Estoque da ORCIM tem só ${tem} — o pedido é de ${precisa}.` : `Não achei "${m.name}" no Estoque da ORCIM.` });
  const ids = []; let valor = 0; let temPreco = false;
  try {
    await withTransaction(async (q) => {
      const agora = (await q('SELECT status FROM ticket_materials WHERE id = $1 FOR UPDATE', [m.id])).rows[0];
      if (!agora || agora.status !== 'solicitado') throw Object.assign(new Error('Esse pedido mudou agora há pouco. Recarregue a página.'), { status: 409 });
      let falta = precisa;
      for (const c of candidatos) {
        if (falta <= 0) break;
        const item = (await q("SELECT * FROM assets WHERE id = $1 AND entity_id IS NULL AND status = 'STOCK' FOR UPDATE", [c.id])).rows[0];
        if (!item) continue;
        const qtd = item.controle === 'quantidade' ? Math.min(falta, Number(item.quantity)) : 1;
        if (qtd <= 0) continue;
        const alvo = await orcimEstoque.transferir(q, { item, ent, loc, destino: 'separado', qtd, userId: user.id, nota: `Separado para o pedido #${ticket.id} (vai para ${loc.name})` });
        ids.push(String(alvo));
        if (item.price != null) { valor += Number(item.price) * qtd; temPreco = true; }
        falta -= qtd;
      }
      if (falta > 0) throw Object.assign(new Error('O Estoque da ORCIM mudou agora há pouco. Tente de novo.'), { status: 409 });
      await q(`UPDATE ticket_materials SET status = 'chegou', origem_orcim = TRUE, asset_ids = $2::bigint[], asset_id = $3, price = COALESCE(price, $4),
                 status_at = now(), status_by = $5, etapas = etapas || jsonb_build_object('chegou', now()) WHERE id = $1`,
        [m.id, ids, ids[0] || null, temPreco ? Math.round((valor / precisa) * 100) / 100 : null, user.id]);
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  const texto = `${m.quantity} ${m.unit || 'un'} · ${m.name}: Separado para rota (saiu do Estoque da ORCIM) · vai para ${loc.name}`;
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [ticket.id, user.id, `Pedido de material — ${texto}`]);
  if (ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
    await notify.createInApp(ticket.requester_id, `Seu pedido #${ticket.id}: separado para rota`, texto, ticket.id, '#/meus-pedidos', 'item').catch(() => {});
  }
  res.json({ ok: true, asset_ids: ids });
});

// Não entregue (na parada da rota): volta para "Separado para rota" e vai na próxima rota. { motivo }
router.post('/:id/materials/:mid/nao-entregue', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeEntregarPedido(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não mexe nas entregas.' });
  const m = (await query('SELECT status FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id])).rows[0];
  if (!m) return res.status(404).json({ error: 'Material não encontrado.' });
  if (m.status !== 'rota') return res.status(422).json({ error: 'Só o que está a caminho do local volta para separado.' });
  const motivo = String(req.body?.motivo || '').trim().slice(0, 200);
  req.body = {};
  return atualizarItemPedido(req, res, { status: 'chegou', previsao: null, nota: `não foi entregue${motivo ? ` (${motivo})` : ''}; vai na próxima rota` });
});

// Confirmar a entrega: quem abriu o chamado (só quando está a caminho do local) ou o técnico
//   técnico pode mandar { destino, orcim }; quem pediu usa o que a TI deixou marcado
//   (23/12/2026) o técnico pode mandar o comprovante junto (multipart): "dados" (JSON com destino, orcim, unidades [{ etiqueta, como }],
//   recebeu { nome, cargo, telefone } e assinatura_de), foto_0, foto_1... (as fotos de cada unidade) e assinatura (PNG)
async function recebeComprovante(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeEntregarPedido(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não mexe nas entregas.' });
  return entregas.receber(req, res, next);
}
const erroDaEntrega = (res, e) => { if (!e.status) throw e; return res.status(e.status).json({ error: e.message, ...(e.extra || {}) }); };
// o que a janela de entrega precisa: unidades, etiquetas, quem costuma receber no local (o gerente primeiro) e a última rubrica
router.get('/:id/materials/:mid/entrega/preparo', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeEntregarPedido(req.user, ticket)) return res.status(403).json({ error: 'Seu perfil não mexe nas entregas.' });
  const m = (await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id])).rows[0];
  if (!m) return res.status(404).json({ error: 'Material não encontrado.' });
  return res.json(await entregas.preparo(ticket, m, req.user));
});
// o comprovante de um item entregue (quem vê o chamado vê; telefone e rubrica só a equipe e o Gestor)
router.get('/:id/materials/:mid/entrega', async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
  const m = (await query('SELECT id FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id])).rows[0];
  const e = m ? await entregas.doMaterial(m.id, req.user) : null;
  return e ? res.json(e) : res.status(404).json({ error: 'Esta entrega não tem comprovante.' });
});
// já entregue sem comprovante (quem pediu confirmou, ou foi marcado depois): o técnico junta as fotos, a etiqueta e a rubrica
router.post('/:id/materials/:mid/comprovante', recebeComprovante, async (req, res) => {
  try {
    const comp = entregas.ler(req);
    if (!comp || comp.vazio) return res.status(422).json({ error: 'Ponha pelo menos uma foto, a etiqueta, quem recebeu ou a assinatura.' });
    const ticket = await loadTicket(req.params.id); let prova = null; let m;
    try {
      await withTransaction(async (q) => {
        m = (await q('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2 FOR UPDATE', [req.params.mid, ticket.id])).rows[0];
        if (!m) throw Object.assign(new Error('Material não encontrado.'), { status: 404 });
        if (m.status !== 'entregue') throw Object.assign(new Error('O comprovante é de um item já entregue.'), { status: 422 });
        if (m.entrega_id) throw Object.assign(new Error('Esta entrega já tem comprovante.'), { status: 409 });
        prova = await entregas.gravar(q, { ticket, m, ids: (m.asset_ids || []).map(String), comp, user: req.user });
      });
    } catch (e) { if (prova) prova.desfazer(); throw e; }
    await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [ticket.id, req.user.id, `Pedido de material — ${m.quantity} ${m.unit || 'un'} · ${m.name}: comprovante da entrega${entregas.resumo(prova)}`]);
    return res.json({ ok: true, entrega_id: prova.id });
  } catch (e) { return erroDaEntrega(res, e); } finally { entregas.descartar(req); }
});
router.post('/:id/materials/:mid/confirmar', recebeComprovante, (req, res) => confirmarEntrega(req, res));
async function confirmarEntrega(req, res) {
  try { return await fazerEntrega(req, res); } catch (e) { return erroDaEntrega(res, e); } finally { entregas.descartar(req); }
}
async function fazerEntrega(req, res) {
  const user = req.user;
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const m = (await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id])).rows[0];
  if (!m) return res.status(404).json({ error: 'Material não encontrado.' });
  if (['entregue', 'cancelado'].includes(m.status)) return res.status(422).json({ error: 'Esse item já foi entregue ou cancelado.' });
  const ehTecnico = podeEntregarPedido(user, ticket);
  const ehQuemPediu = String(ticket.requester_id) === String(user.id);
  if (!ehTecnico && !ehQuemPediu) return res.status(403).json({ error: 'Só quem pediu ou o técnico confirmam a entrega.' });
  if (!ehTecnico && m.status !== 'rota') return res.status(422).json({ error: 'Você confirma quando o item estiver a caminho do local.' });
  const comp = ehTecnico ? entregas.ler(req) : null;
  const b = comp || req.body || {};
  const destino = ehTecnico && ['estoque', 'inventario', 'nenhum'].includes(String(b.destino)) ? b.destino : (m.destino || 'inventario');
  let orcim = ehTecnico && b.orcim !== undefined ? !!b.orcim : !!m.origem_orcim;
  if (orcim && ehTecnico && !ehQuemPediu && entityIdsOf(user) !== null) orcim = false; // só a equipe da ORCIM mexe no estoque dela
  const r = await concluirEntrega(ticket, m, { destino, orcim, porQuemPediu: !ehTecnico || (ehQuemPediu && !b.destino), comp }, user);
  return res.json({ ok: true, asset_ids: r.ids, da_orcim: r.daOrcim, entrega_id: r.entrega });
}

// Entregar direto (técnico): mesmo que confirmar
router.post('/:id/materials/:mid/entregar', recebeComprovante, (req, res) => {
  if (!req.is('multipart/form-data') && !['estoque', 'inventario', 'nenhum'].includes(String(req.body?.destino || ''))) return res.status(422).json({ error: 'Escolha para onde vai o item.' });
  return confirmarEntrega(req, res);
});

// Tem no Estoque de T.I. do local do pedido: usa de lá. Dá baixa no estoque (motivo "Pedido de material #N"),
//   o pedido fica Entregue e quem pediu é avisado para pegar o item no estoque do local.
//   { asset_ids: [...] } itens do Estoque de T.I. do posto de destino do pedido (o gestor pode pedir para qualquer posto)
router.post('/:id/materials/:mid/do-local', inventario.exigir, async (req, res) => {
  const user = req.user;
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!podeEntregarPedido(user, ticket)) return res.status(403).json({ error: 'Seu perfil não mexe no estoque dos pedidos.' });
  const m = (await query('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2', [req.params.mid, ticket.id])).rows[0];
  if (!m) return res.status(404).json({ error: 'Material não encontrado.' });
  if (m.status !== 'solicitado') return res.status(422).json({ error: 'Só dá para usar o estoque do local em itens que ainda não foram comprados nem separados.' });
  const locId = m.location_id || ticket.location_id;
  if (!locId) return res.status(422).json({ error: 'O pedido não tem posto de destino. Escolha o posto no pedido.' });
  const ids = [...new Set((Array.isArray(req.body?.asset_ids) ? req.body.asset_ids : []).map(String).filter((x) => /^\d+$/.test(x)))];
  if (!ids.length) return res.status(422).json({ error: 'Escolha o item do estoque do local.' });
  const itens = (await query(`SELECT id, name, asset_tag, status, entity_id, location_id, controle, quantity, price FROM assets WHERE id = ANY($1::bigint[])`, [ids])).rows;
  if (itens.length !== ids.length || itens.some((a) => String(a.entity_id) !== String(ticket.entity_id) || String(a.location_id) !== String(locId) || a.status !== 'STOCK')) {
    return res.status(422).json({ error: 'Escolha itens que estão no Estoque de T.I. do posto do pedido.' });
  }
  const presos = (await query(`SELECT 1 FROM ticket_materials tm WHERE tm.status IN ('comprado','chegou','rota') AND (tm.asset_id = ANY($1::bigint[]) OR tm.asset_ids && $1::bigint[])
                               UNION ALL SELECT 1 FROM manutencoes mt WHERE mt.asset_id = ANY($1::bigint[]) AND mt.status NOT IN ('devolvida','sem_conserto','cancelada')`, [ids])).rows.length;
  if (presos) return res.status(422).json({ error: 'Algum desses itens está reservado para outro pedido ou em manutenção.' });
  // quanto sai de cada um: primeiro os itens com etiqueta (1 cada), depois os contados por quantidade
  const precisa = Math.max(Number(m.quantity) || 1, 1);
  const ordem = [...itens.filter((a) => a.controle !== 'quantidade'), ...itens.filter((a) => a.controle === 'quantidade')];
  const tem = ordem.reduce((s, a) => s + (a.controle === 'quantidade' ? Number(a.quantity) : 1), 0);
  if (tem < precisa) return res.status(422).json({ error: `O estoque do local tem ${tem} — o pedido é de ${precisa}.` });
  let falta = precisa; const usados = [];
  for (const a of ordem) { if (falta <= 0) break; const n = a.controle === 'quantidade' ? Math.min(falta, Number(a.quantity)) : 1; usados.push({ a, n }); falta -= n; }
  const posto = (await query('SELECT name FROM locations WHERE id = $1', [locId])).rows[0]?.name || 'o local';
  const motivo = `Pedido de material #${ticket.id}`;
  try {
    await withTransaction(async (q) => {
      const agora = (await q('SELECT status FROM ticket_materials WHERE id = $1 FOR UPDATE', [m.id])).rows[0];
      if (!agora || agora.status !== 'solicitado') throw Object.assign(new Error('Esse pedido mudou agora há pouco. Recarregue a página.'), { status: 409 });
      for (const { a, n } of usados) {
        const upd = a.controle === 'quantidade'
          ? await q('UPDATE assets SET quantity = quantity - $2, updated_at = now() WHERE id = $1 AND quantity >= $2 RETURNING id', [a.id, n])
          : await q(`UPDATE assets SET status = 'OPERATING', responsible_user_id = $2, updated_at = now() WHERE id = $1 AND status = 'STOCK' RETURNING id`, [a.id, ticket.requester_id]);
        if (!upd.rows.length) throw Object.assign(new Error('Outra pessoa acabou de pegar esse item do estoque.'), { status: 409 });
        await q(`INSERT INTO stock_movements (asset_id, kind, user_id, reason_name, from_entity_id, to_entity_id, from_location_id, to_location_id, price, note, quantity)
                 VALUES ($1,'withdraw',$2,$3,$4,$4,$5,$5,$6,$7,$8)`,
          [a.id, user.id, motivo, a.entity_id, locId, a.price == null ? null : Number(a.price) * n, `Usado para o pedido #${ticket.id} (${m.name})`, n]);
        await q(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'StockWithdraw','status',$3,$4)`,
          [a.id, user.id, a.status, `${a.controle === 'quantidade' ? `${n} un · ` : ''}Motivo: ${motivo}`]);
      }
      const unidades = usados.filter((u) => u.a.controle !== 'quantidade').map((u) => u.a.id);
      const comPreco = usados.filter((u) => u.a.price != null);
      const precoMedio = comPreco.length ? Math.round((comPreco.reduce((s, u) => s + Number(u.a.price) * u.n, 0) / comPreco.reduce((s, u) => s + u.n, 0)) * 100) / 100 : null;
      await q(`UPDATE ticket_materials SET status = 'entregue', destino = 'inventario', origem_local = TRUE, asset_ids = $2::bigint[], asset_id = $3,
                 price = COALESCE(price, $4), location_id = $5, status_at = now(), status_by = $6, confirmado_por = $6,
                 etapas = etapas || jsonb_build_object('entregue', now()) WHERE id = $1`,
      [m.id, unidades, unidades[0] || null, precoMedio, locId, user.id]);
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  const texto = `${m.quantity} ${m.unit || 'un'} · ${m.name}: tinha no Estoque de T.I. de ${posto}. Já separamos de lá: é só pegar no estoque do local.`;
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [ticket.id, user.id, `Pedido de material — ${texto}`]);
  if (ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
    await notify.createInApp(ticket.requester_id, `Seu pedido #${ticket.id}: tem no estoque do local`, texto, ticket.id, '#/meus-pedidos', 'item').catch(() => {});
  }
  res.json({ ok: true });
});

// a integração do SGO usa o mesmo caminho: comenta em nome do usuário do local (publicoSgo.js)
async function enviarMensagem(req, res) {
  const ticket = await loadTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  const user = req.user;
  if (!canMessage(user, ticket)) {
    return res.status(403).json({ error: 'Você não pode interagir neste chamado.' });
  }
  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(422).json({ error: 'Escreva a mensagem.' });

  let kind = 'comment';
  if (req.body?.kind === 'internal') {
    if (!canInternal(user)) return res.status(403).json({ error: 'Seu perfil não pode escrever notas internas.' });
    kind = 'internal';
  } else if (has(user, 'ticket.manager_note') && inScope(user, ticket) && req.body?.kind === 'note') {
    kind = 'note';
  }

  // (15/12/2026) clique repetido ou o navegador reenviando depois de uma travada: a mesma mensagem da mesma pessoa no
  //   mesmo chamado em até 15 segundos não é gravada de novo (volta a que já foi gravada, sem avisar ninguém de novo).
  //   A trava (advisory lock) por pessoa e chamado faz dois envios ao mesmo tempo esperarem um pelo outro.
  const { linha, repetida } = await withTransaction(async (q) => {
    await q('SELECT pg_advisory_xact_lock(hashtext($1))', [`msg:${ticket.id}:${user.id}`]);
    const igual = (await q(`SELECT * FROM ticket_messages WHERE ticket_id = $1 AND user_id = $2 AND kind = $3 AND content = $4
        AND created_at > now() - interval '15 seconds' ORDER BY id DESC LIMIT 1`, [ticket.id, user.id, kind, content])).rows[0];
    if (igual) return { linha: igual, repetida: true };
    const nova = (await q(`INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, $3, $4) RETURNING *`,
      [ticket.id, user.id, kind, content])).rows[0];
    return { linha: nova, repetida: false };
  });
  const message = { ...linha, user: { id: user.id, name: user.name, role: user.role } };
  if (repetida) return res.status(200).json({ ...message, repetida: true });

  // Notifica envolvidos + atualiza painel em tempo real
  const updated = await loadTicket(req.params.id);
  const s = await notify.summary(updated);
  let participants = await notify.getParticipants(ticket.id, ticket.entity_id, user.id);

  // Citações (@): só quem pode abrir o chamado; nota interna, só quem lê notas internas
  const citadosIds = [...new Set([...content.matchAll(RE_MENCAO)].map((m) => m[2]))].filter((id) => String(id) !== String(user.id));
  let citados = [];
  if (citadosIds.length) {
    const validos = await mencionaveis(ticket);
    citados = validos.filter((u) => citadosIds.includes(String(u.id))
      && (kind !== 'internal' || ['admin', 'moderator', 'technician'].includes(u.role)));
    const textoLimpo = content.replace(RE_MENCAO, '@$1');
    for (const u of citados) {
      await notify.createInApp(u.id, `${user.name} citou você no chamado ${s.number}`,
        textoLimpo.length > 240 ? `${textoLimpo.slice(0, 239)}…` : textoLimpo, ticket.id, null, 'comentario').catch(() => {});
    }
    // quem foi citado já recebeu o aviso de citação: não recebe o de "nova mensagem" também
    const jaAvisados = new Set(citados.map((u) => String(u.id)));
    participants = participants.filter((p) => !jaAvisados.has(String(p.id)));
  }
  if (kind === 'internal') {
    // nota interna: so quem tem a permissao de notas internas recebe o aviso
    const { rows: allowedRoles } = await query(
      `SELECT role_key FROM role_permissions WHERE permission = 'ticket.internal' AND allowed`);
    const keys = new Set(allowedRoles.map((r) => r.role_key));
    const keyOf = (p) => (p.role === 'client' ? (Number(p.client_level) === 2 ? 'manager' : 'user') : p.role);
    participants = participants.filter((p) => p.role === 'admin' || keys.has(keyOf(p)));
  }
  await notify.deliver({
    ticket: updated, event: 'comment.added', recipients: participants,
    title: () => `${kind === 'internal' ? 'Nota interna' : 'Nova mensagem'} em ${s.number}`,
    subject: () => `[Mensagem] ${s.number}`,
    message: () => `${user.name} escreveu: ${content.replace(RE_MENCAO, '@$1')}`,
  });
  if (kind === 'internal') {
    realtime.emitBroadcastRoles(['admin', 'moderator', 'technician'], 'ticket:update', s);
  } else {
    emitUpdate(updated, s);
  }

  res.status(201).json(message);
}
router.post('/:id/messages', enviarMensagem);

// ---------------------------------------------------------------------
// Anexos
// ---------------------------------------------------------------------
router.post('/:id/attachments', async (req, res, next) => {
  // Confere o chamado e o acesso ANTES de gravar qualquer arquivo no disco
  if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ error: 'Chamado não encontrado.' });
  let ticket;
  try {
    ticket = await loadTicket(req.params.id);
  } catch (e) { return next(e); }
  if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
  if (!canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });

  attUpload.array('files', 10)(req, res, async (err) => {
    if (err) {
      regrasArquivo.apagarGravados(req.files);
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo grande demais (máximo 15 MB).' : err.message;
      return res.status(422).json({ error: msg });
    }
    try {
      if (!req.files?.length) return res.status(422).json({ error: 'Envie ao menos um arquivo.' });
      const ruim = regrasArquivo.conferirGravados(req.files);
      if (ruim) return res.status(422).json({ error: ruim });
      const inserted = [];
      for (const f of req.files) {
        const storagePath = path.join('uploads', 'tickets', String(ticket.id), f.filename).replace(/\\/g, '/');
        const { rows } = await query(
          `INSERT INTO ticket_attachments (ticket_id, file_name, storage_path, mime_type, file_size, uploaded_by)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [ticket.id, f.originalname, storagePath, regrasArquivo.tipoCanonico(f.originalname), f.size, req.user.id]);
        inserted.push(rows[0]);
      }
      await query(
        `INSERT INTO ticket_messages (ticket_id, user_id, kind, content)
         VALUES ($1, $2, 'system', $3)`,
        [ticket.id, req.user.id, `${req.user.name} anexou ${inserted.length} arquivo(s): ${inserted.map(i => i.file_name).join(', ')}`]);
      const s = await notify.summary(await loadTicket(ticket.id));
      emitUpdate(ticket, s);
      res.status(201).json(inserted);
    } catch (e) {
      regrasArquivo.apagarGravados(req.files);
      next(e);
    }
  });
});

router.get('/:id/attachments/:attId/file', async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT ta.*, t.entity_id FROM ticket_attachments ta JOIN tickets t ON t.id=ta.ticket_id WHERE ta.id=$1 AND ta.ticket_id=$2',
      [req.params.attId, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Anexo não encontrado.' });
    const ticket = await loadTicket(req.params.id);
    if (!ticket || !canViewTicket(req.user, ticket)) return res.status(403).json({ error: 'Acesso negado.' });
    const filePath = path.join(config.uploadsDir, 'tickets', String(req.params.id), path.basename(rows[0].storage_path));
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Arquivo não encontrado no servidor.' });
    const inline = req.query.inline === '1' && /^image\/(png|jpeg|webp|gif)$/.test(rows[0].mime_type || '');
    // arquivo antigo de tipo nao permitido: so baixa, nunca abre no navegador
    const tipoSeguro = /^(image\/(png|jpeg|webp|gif|heic|heif)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet))$/.test(rows[0].mime_type || '');
    res.type(tipoSeguro ? rows[0].mime_type : 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(rows[0].file_name)}`);
    res.sendFile(path.resolve(filePath));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/attachments/:attId', async (req, res, next) => {
  try {
    const ticket = await loadTicket(req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Chamado não encontrado.' });
    if (!(canEditTicket(req.user, ticket) || isRequester(req.user, ticket))) {
      return res.status(403).json({ error: 'Você não pode remover anexos deste chamado.' });
    }
    const { rows } = await query('SELECT * FROM ticket_attachments WHERE id=$1 AND ticket_id=$2', [req.params.attId, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Anexo não encontrado.' });
    if (rows[0].entrega_id) return res.status(422).json({ error: 'Esta foto é do comprovante de uma entrega e não pode ser excluída.' });
    try { fs.unlinkSync(path.join(config.uploadsDir, 'tickets', String(req.params.id), path.basename(rows[0].storage_path))); } catch {}
    await query('DELETE FROM ticket_attachments WHERE id=$1', [req.params.attId]);
    await query(
      `INSERT INTO ticket_messages (ticket_id, user_id, kind, content)
       VALUES ($1, $2, 'system', $3)`,
      [ticket.id, req.user.id, `${req.user.name} removeu o anexo "${rows[0].file_name}".`]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
module.exports.criarChamado = criarChamado;
// para a Nova entrega (services/entregaAvulsa.js)
const avisarTelas = async (id) => { const t = await loadTicket(id); emitUpdate(t, await notify.summary(t)); }; // quem está com o chamado aberto vê na hora
Object.assign(module.exports, { loadTicket, entregarItem, podeEntregarPedido, avisarTelas });
module.exports.encerrarPeloUsuario = encerrarPeloUsuario;
module.exports.enviarMensagem = enviarMensagem;
module.exports.MOTIVOS_USUARIO = MOTIVOS_USUARIO;
