// ---------------------------------------------------------------------
// Entregas (23/12/2026): a categoria Entregas do menu.
//   registrar(): a entrega feita sem chamado e sem rota. O técnico escolhe o local, põe os itens (pela etiqueta, pela busca ou
//     só escrevendo o nome), tira as fotos, diz quem recebeu e a pessoa assina com o dedo.
//     (24/12/2026) nada é obrigatório: só não grava a entrega totalmente em branco. Tudo o que é entregue fica no inventário
//     da empresa, em uso: o do Estoque da ORCIM sai de lá, o de outro local vem para este e o que ainda não existe é cadastrado
//     (com o nome do local, como no "Já entregue" dos pedidos). Sem local: vale a empresa, se houver só uma.
//     (24/12/2026) dá para dizer de qual chamado é a entrega (opcional) e marcar os itens dele que foram entregues: cada um passa
//     para Entregue, tudo num comprovante só, e o chamado mostra "Entregue e assinado". Quem muda o pedido é o entregarItem do
//     tickets.js, recebido em "ped" (a rota passa), o mesmo da janela do pedido.
//     Item de um pedido em andamento é recusado na busca: ele é marcado na lista do chamado, para o pedido mudar de etapa também.
//     (28/12/2026) quatro passos: o chamado, os itens (etiqueta, nome, modelo e fotos), com quem fica (o local, um setor, uma
//     pessoa, ou os dois) e quem recebeu. O item fica com a pessoa sem sair do local (services/comQuem.js).
//   lista() e uma(): todas as entregas (com e sem chamado). Quem vê: a equipe da ORCIM e o Gestor, só da empresa dele.
//   Valor e orçamento: só o Administrador Mestre (values.view).
// ---------------------------------------------------------------------
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const config = require('../config');
const { query, withTransaction } = require('../db');
const regrasArquivo = require('../uploadRules');
const inventario = require('./inventario');
const orcimEstoque = require('./orcimEstoque');
const selo = require('./entregaSelo');
const E = require('./entregas');
const InvCat = require('./invCategorias');
const ComQuem = require('./comQuem');
const { etiquetaLimpa, etiquetaRepetida } = require('./etiquetas');
const notify = require('./notify');
const { has, isManager, isMaster, ehEquipeOrcim, canAccessEntity, entityIdsOf, canViewTicket } = require('../middleware/auth');

const { erro, limpa } = E;
const podeVer = (u) => ehEquipeOrcim(u) || isMaster(u) || isManager(u);
const podeRegistrar = (u) => (ehEquipeOrcim(u) || isMaster(u)) && has(u, 'inventory.manage');
const veValor = (u) => has(u, 'values.view');
const numero = (v) => (/^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null);

async function local(id) {
  const n = numero(id);
  return n ? (await query('SELECT l.id, l.name, l.entity_id, e.name AS empresa FROM locations l JOIN entities e ON e.id = l.entity_id WHERE l.id = $1', [n])).rows[0] || null : null;
}
// sem local escolhido: se só há uma empresa com locais, a entrega é dela; com mais de uma não dá para saber
async function semLocal(user) {
  const r = (await query('SELECT e.id, e.name FROM entities e WHERE e.active AND EXISTS (SELECT 1 FROM locations l WHERE l.entity_id = e.id AND l.active) LIMIT 2')).rows;
  const e = r.length === 1 && canAccessEntity(user, r[0].id) ? r[0] : null;
  return { id: null, name: null, entity_id: e ? e.id : null, empresa: e ? e.name : null };
}

// ---------------- o chamado da entrega ----------------
const ESPERANDO = "('rota', 'chegou', 'comprado', 'solicitado')";
//   sem texto: primeiro os que têm item esperando, depois os outros em aberto (do local, se já foi escolhido); com texto: pelo número, pelo assunto ou por quem pediu
async function chamados(texto, locId, user) {
  const t = limpa(texto, 80); const num = t && /^#?\d{1,12}$/.test(t) ? t.replace('#', '') : null; const loc = numero(locId);
  const p = []; const v = (x) => { p.push(x); return `$${p.length}`; };
  const doLocal = () => (loc ? `EXISTS (SELECT 1 FROM ticket_materials m WHERE m.ticket_id = t.id AND m.status IN ${ESPERANDO} AND COALESCE(m.location_id, t.location_id) = ${v(loc)})` : `EXISTS (SELECT 1 FROM ticket_materials m WHERE m.ticket_id = t.id AND m.status IN ${ESPERANDO})`);
  let onde; let ordem = 't.id DESC';
  if (num) { const n = v(num); onde = `(t.id::text = ${n} OR t.id::text LIKE ${n} || '%')`; ordem = `(t.id::text = ${n}) DESC, t.id DESC`; }
  else if (t) { const c = v(`%${t.replace(/[\\%_]/g, '\\$&')}%`); onde = `(t.title ILIKE ${c} OR COALESCE(t.contato_nome, u.name) ILIKE ${c} OR EXISTS (SELECT 1 FROM ticket_materials m WHERE m.ticket_id = t.id AND m.name ILIKE ${c}))`; ordem = `${doLocal()} DESC, (t.status < 5) DESC, t.id DESC`; }
  else { const esperam = doLocal(); onde = `(${esperam} OR (t.status < 5${loc ? ` AND t.location_id = ${v(loc)}` : ''}))`; ordem = `${esperam} DESC, t.id DESC`; }
  const { rows } = await query(`SELECT t.id, t.title, t.status, t.entity_id, t.requester_id, t.assigned_user_id, t.created_at, t.location_id, l.name AS local, COALESCE(t.contato_nome, u.name) AS quem,
      COALESCE((SELECT array_agg(w.user_id) FROM ticket_watchers w WHERE w.ticket_id = t.id), '{}') AS watcher_ids,
      COALESCE((SELECT array_agg(m.name ORDER BY m.id) FROM ticket_materials m WHERE m.ticket_id = t.id AND m.status IN ${ESPERANDO}), '{}') AS esperando
    FROM tickets t LEFT JOIN locations l ON l.id = t.location_id LEFT JOIN users u ON u.id = t.requester_id
    WHERE t.status <> 7 AND ${onde} ORDER BY ${ordem} LIMIT 40`, p);
  return rows.filter((x) => canViewTicket(user, x)).slice(0, t ? 8 : 30).map((x) => ({ id: String(x.id), titulo: x.title, status: x.status, local: x.local, location_id: x.location_id ? String(x.location_id) : null, quem: x.quem, quando: x.created_at, esperando: x.esperando }));
}
async function acharChamado(id, user, ped) {
  const t = numero(id) ? await ped.loadTicket(numero(id)) : null;
  if (!t || !canViewTicket(user, t)) throw erro(422, 'Não achei este chamado. Confira o número, ou siga sem chamado.', { campo: 'chamado' });
  if (Number(t.status) === 7) throw erro(422, `O chamado #${t.id} foi cancelado. Escolha outro, ou siga sem chamado.`, { campo: 'chamado' });
  return t;
}
//   o chamado escolhido e os itens dele, com o que a tela precisa para marcar cada um
async function doChamado(t, user, comInv, ped) {
  const ms = (await query(`SELECT m.*, COALESCE(pu.name, m.para_nome) AS para, (pu.role = 'client' AND COALESCE(pu.conta_setor, FALSE)) AS para_setor, l.name AS local, (SELECT e.assinatura IS NOT NULL AND e.anulada_em IS NULL FROM entregas e WHERE e.id = m.entrega_id) AS assinada
    FROM ticket_materials m LEFT JOIN users pu ON pu.id = m.para_user_id LEFT JOIN locations l ON l.id = m.location_id WHERE m.ticket_id = $1 AND m.status <> 'cancelado' ORDER BY (m.status = 'entregue'), m.id LIMIT 60`, [t.id])).rows;
  const ids = ms.flatMap((m) => (m.asset_ids || []).map(String));
  const fichas = new Map((ids.length ? (await query('SELECT id, name, model, asset_tag, controle FROM assets WHERE id = ANY($1::bigint[])', [ids])).rows : []).map((a) => [String(a.id), a]));
  return {
    id: String(t.id), titulo: t.title, status: t.status, entity_id: t.entity_id, location_id: t.location_id ? String(t.location_id) : null, local: t.location_name || null,
    quem: t.contato_nome || t.requester_name || null, quando: t.created_at, pode_entregar: ped.podeEntregarPedido(user, t),
    itens: ms.map((m) => {
      const meus = (m.asset_ids || []).map((x) => fichas.get(String(x))).filter(Boolean); const destino = destinoDe(m, null);
      const porUnidade = comInv && destino !== 'nenhum' && E.contaPorUnidade(m, meus); const n = Math.min(Math.max(Number(m.quantity) || 1, 1), 40);
      return {
        id: String(m.id), nome: m.name, detalhe: m.detalhe || null, qtd: Number(m.quantity) || 1, un: m.unit || 'un', status: m.status, entregue: m.status === 'entregue', assinada: !!m.assinada, entrega_id: m.entrega_id, quando: m.status_at,
        location_id: m.location_id || t.location_id ? String(m.location_id || t.location_id) : null, local: m.local || t.location_name || null, para: m.para || null, destino, por_unidade: porUnidade,
        // para quem foi pedido: já vem escolhido em "com quem fica"
        fica: m.para_user_id ? { setor_id: m.para_setor ? String(m.para_user_id) : null, pessoa_id: m.para_setor ? null : String(m.para_user_id), pessoa_nome: m.para_setor ? null : m.para } : m.para_nome ? { setor_id: null, pessoa_id: null, pessoa_nome: m.para_nome } : null,
        unidades: porUnidade ? Array.from({ length: meus.length || n }, (_, i) => ({ etiqueta: (meus[i] && meus[i].asset_tag) || null, modelo: (meus[i] && meus[i].model) || null })) : [{ etiqueta: null, modelo: (meus[0] && meus[0].model) || null }],
      };
    }),
  };
}
// consumível só é entregue; o que o pedido já marcou para o estoque vai para lá; o resto segue o que o técnico escolheu na tela (null = ainda não sei)
const destinoDe = (m, escolhido) => (m.destino === 'nenhum' || (m.tipo === 'consumivel' && !m.destino) ? 'nenhum' : m.destino === 'estoque' ? 'estoque' : escolhido);

// ---------------- o que a tela "Nova entrega" precisa saber do local e do chamado ----------------
async function preparo({ location_id: locId, ticket_id: chamadoId }, user, ped) {
  const comInv = await inventario.ligado();
  const t = chamadoId ? await acharChamado(chamadoId, user, ped) : null;
  const chamado = t ? await doChamado(t, user, comInv, ped) : null;
  const loc = numero(locId) ? await local(locId) : null;
  if (numero(locId) && !loc) throw erro(404, 'Local não encontrado.');
  const espera = t ? [] : await chamados('', locId, user);
  if (!loc) { const s = t ? { entity_id: t.entity_id } : await semLocal(user); return { local: null, inventario: comInv, cadastra: comInv && !!s.entity_id, sugestoes: t ? await E.quemRecebe(t, {}, null) : [], ultima: null, chamados: espera, chamado, gente: await ComQuem.gente(s.entity_id, null) }; }
  return { local: loc, inventario: comInv, cadastra: comInv, sugestoes: await E.quemRecebe(t || {}, {}, loc), ultima: await E.ultimaRubrica(user, loc.id), chamados: espera, chamado, gente: await ComQuem.gente(loc.entity_id, loc.id) };
}

// ---------------- procurar o item (etiqueta exata primeiro, depois pelo nome) ----------------
const SITUACAO = { OPERATING: 'Operando', REPAIR: 'Em conserto', BROKEN: 'Estragado', ORDERED: 'A caminho', READY: 'Separado', STOCK: 'No estoque', DISPOSED: 'Descartado', LOST: 'Extraviado' };
async function procurar(texto, locId, user) {
  if (!(await inventario.ligado())) return [];
  const t = limpa(texto, 80);
  if (!t || t.length < 2) return [];
  const loc = (await local(locId)) || (await semLocal(user));
  const { rows } = await query(`SELECT a.id, a.name, a.model, a.asset_tag, a.etiqueta_empresa, a.serial_number, a.responsible_user_id, a.dono_nome, ru.name AS conta, (ru.role = 'client' AND COALESCE(ru.conta_setor, FALSE)) AS conta_setor, (ru.role = 'client') AS conta_cliente, a.status, a.controle, a.quantity, a.entity_id, a.location_id,
      l.name AS local, e.name AS empresa,
      (SELECT m.ticket_id FROM ticket_materials m WHERE a.id = ANY(m.asset_ids) AND m.status NOT IN ('entregue', 'cancelado') ORDER BY m.id LIMIT 1) AS pedido,
      (SELECT m.id FROM ticket_materials m WHERE a.id = ANY(m.asset_ids) AND m.status NOT IN ('entregue', 'cancelado') ORDER BY m.id LIMIT 1) AS pedido_item,
      (upper(a.asset_tag) = upper($1) OR upper(a.etiqueta_empresa) = upper($1)) AS exata
    FROM assets a LEFT JOIN locations l ON l.id = a.location_id LEFT JOIN entities e ON e.id = a.entity_id LEFT JOIN users ru ON ru.id = a.responsible_user_id
    WHERE a.status NOT IN ('DISPOSED', 'LOST') AND (a.controle <> 'quantidade' OR a.quantity > 0)
      AND (a.entity_id IS NULL OR a.entity_id = $3 OR upper(a.asset_tag) = upper($1))
      AND (upper(a.asset_tag) = upper($1) OR upper(a.etiqueta_empresa) = upper($1) OR a.name ILIKE $2 OR a.model ILIKE $2 OR a.asset_tag ILIKE $2 OR a.serial_number ILIKE $2)
    ORDER BY exata DESC NULLS LAST, (a.entity_id IS NULL) DESC, a.name, a.id LIMIT 12`, [t, `%${t.replace(/[\\%_]/g, '\\$&')}%`, loc.entity_id]);
  return rows.map((a) => ({
    id: String(a.id), nome: a.name, modelo: a.model || null, etiqueta: a.asset_tag || null, fica: comQuemEsta(a, loc), com: [a.conta, a.dono_nome].filter(Boolean).join(' · ') || null, exata: !!a.exata, controle: a.controle, quantidade: Number(a.quantity) || 0,
    situacao: SITUACAO[a.status] || a.status, onde: a.entity_id === null ? 'Estoque da ORCIM' : a.local || a.empresa, aviso: impede(a, loc), pedido: a.pedido ? String(a.pedido) : null, pedido_item: a.pedido_item ? String(a.pedido_item) : null,
  }));
}
// quem já está com o item neste mesmo local continua escolhido (em outro local, a entrega diz de novo com quem fica). Quem tirou do
//   estoque (alguém da ORCIM) não é quem usa
function comQuemEsta(a, loc) {
  if (!loc.id || String(a.location_id) !== String(loc.id)) return null;
  if (a.responsible_user_id && !a.conta_cliente) return null;
  if (!a.responsible_user_id) return a.dono_nome ? { setor_id: null, pessoa_id: null, pessoa_nome: a.dono_nome } : null;
  return a.conta_setor ? { setor_id: String(a.responsible_user_id), pessoa_id: null, pessoa_nome: a.dono_nome } : { setor_id: null, pessoa_id: String(a.responsible_user_id), pessoa_nome: a.conta };
}
// por que este item não entra numa entrega sem chamado (null = pode)
function impede(a, loc) {
  if (a.pedido) return `É do pedido do chamado #${a.pedido}. Escolha esse chamado e marque o item, para o pedido mudar de etapa também.`;
  if (a.entity_id !== null && loc && loc.entity_id && String(a.entity_id) !== String(loc.entity_id)) return `É de outra empresa (${a.empresa}). Transfira o item no Inventário antes.`;
  if (['DISPOSED', 'LOST'].includes(a.status)) return `Está como ${SITUACAO[a.status]} no inventário.`;
  if (a.entity_id === null && a.status !== 'STOCK') return 'Ainda não está disponível no Estoque da ORCIM.';
  return null;
}

// ---------------- registrar ----------------
function lerItens(req) {
  let d; try { d = JSON.parse(req.body.dados || '{}'); } catch { d = {}; }
  const brutos = Array.isArray(d.itens) ? d.itens : [];
  if (brutos.length > 40) throw erro(422, 'Até 40 itens por entrega. Faça outra entrega com o resto.');
  const itens = brutos.map((i, n) => {
    const qtd = parseInt(i && i.qtd, 10) || 1;
    if (qtd < 1 || qtd > 9999) throw erro(422, 'A quantidade vai de 1 a 9999.', { campo: 'item' });
    return { nome: limpa(i && i.nome, 160), modelo: (limpa(i && i.modelo, 120) || '').toUpperCase() || null, fica: i && i.fica !== undefined ? i.fica : d.fica, qtd, un: limpa(i && i.un, 12) || 'un', asset_id: numero(i && i.asset_id), etiqueta: etiquetaLimpa(i && i.etiqueta), como: i && i.como === 'camera' ? 'camera' : 'digitada', fotos: (req.files || []).filter((f) => f.fieldname === `foto_${n}`) };
  }).filter((i) => i.nome || i.asset_id || i.etiqueta);
  const vistos = new Set();
  itens.forEach((i) => { if (i.asset_id && vistos.has(i.asset_id)) throw erro(422, `${i.nome || 'O mesmo item'} está duas vezes na lista.`, { campo: 'item' }); vistos.add(i.asset_id);
    const e = i.etiqueta && !i.asset_id ? `#${i.etiqueta}` : null; if (e && vistos.has(e)) throw erro(422, `A etiqueta ${i.etiqueta} está duas vezes na lista.`, { campo: 'etiqueta', etiqueta: i.etiqueta }); if (e) vistos.add(e); });
  // os itens do chamado que foram marcados, com a etiqueta e as fotos de cada unidade
  const marcados = (Array.isArray(d.pedidos) ? d.pedidos : []).slice(0, 60).map((x, n) => ({ id: numero(x && x.id), nome: limpa(x && x.nome, 160), fica: x && x.fica !== undefined ? x.fica : d.fica, unidades: E.lerUnidades(x && x.unidades, req.files || [], `foto_p${n}_`) })).filter((x) => x.id);
  if (new Set(marcados.map((x) => x.id)).size !== marcados.length) throw erro(422, 'O mesmo item do chamado foi marcado duas vezes.', { campo: 'chamado' });
  marcados.flatMap((x) => x.unidades).forEach((u) => { if (!u.etiqueta) return; if (vistos.has(`#${u.etiqueta}`)) throw erro(422, `A etiqueta ${u.etiqueta} está em dois itens. Cada um tem a sua.`, { campo: 'etiqueta', etiqueta: u.etiqueta }); vistos.add(`#${u.etiqueta}`); });
  return { itens, marcados, ticketId: numero(d.ticket_id), gerais: (req.files || []).filter((f) => f.fieldname === 'foto_geral'), locationId: numero(d.location_id), destino: d.destino === 'estoque' ? 'estoque' : 'uso', observacao: limpa(d.observacao, 500) };
}

async function registrar(req, user, ped) {
  if (!podeRegistrar(user)) throw erro(403, 'Só a equipe da ORCIM registra entregas.');
  const comp = E.ler(req);
  if (!comp) throw erro(422, 'Os dados da entrega chegaram incompletos. Tente de novo.');
  const d = lerItens(req);
  const vazia = !d.itens.length && !d.marcados.length && !d.gerais.length && !d.observacao && !comp.recebeu.nome && !comp.assinatura && !comp.assinaturaDe;
  if (vazia && (d.ticketId || !d.locationId)) throw erro(422, d.ticketId ? 'Marque o que foi entregue, ou ponha uma foto ou a assinatura.' : 'A entrega está em branco. Ponha uma foto, um item ou a assinatura.');
  const ticket = d.ticketId ? await acharChamado(d.ticketId, user, ped) : null;
  if (d.marcados.length && !ticket) throw erro(422, 'Escolha o chamado dos itens marcados.', { campo: 'chamado' });
  if (d.marcados.length && !ped.podeEntregarPedido(user, ticket)) throw erro(403, 'Seu perfil não entrega os itens deste chamado.');
  // sem local na tela, vale o do chamado (se ele ainda estiver em uso)
  const loc = d.locationId ? await local(d.locationId) : (ticket && ticket.location_id && await local(ticket.location_id))
    || (ticket ? { id: null, name: null, entity_id: ticket.entity_id, empresa: ticket.entity_name } : await semLocal(user));
  if (!loc || (d.locationId && !canAccessEntity(user, loc.entity_id))) throw erro(422, 'Este local não existe mais. Escolha outro, ou deixe sem local.', { campo: 'local' });
  if (ticket && loc.entity_id && String(ticket.entity_id) !== String(loc.entity_id)) throw erro(422, `O chamado #${ticket.id} é de outra empresa (${ticket.entity_name}). Escolha o local dela, ou tire o chamado.`, { campo: 'chamado' });
  const comInv = await inventario.ligado();
  // no Estoque de T.I. o item não está com ninguém: quem usa é escolhido quando ele sai de lá
  const ficaCom = (q, f) => ComQuem.resolver(q, d.destino === 'estoque' && f !== undefined ? null : f, loc);
  // a pessoa que recebeu é a mesma que fica com o item: o telefone dela vai para a ficha
  const telDe = (com) => (com && com.pessoa && ComQuem.chave(com.pessoa) === ComQuem.chave(comp.recebeu.nome) ? comp.recebeu.telefone : null);
  const naLinha = (com) => ({ ...(com && com.setor ? { setor: com.setor } : {}), ...(com && com.pessoa ? { pessoa: com.pessoa } : {}) });
  let prova = null; let feito = null;
  try {
    feito = await withTransaction(async (q) => {
      const lista = []; const ligados = []; const posicao = []; const todos = []; const criados = [];
      for (const i of d.itens) {
        let a = null;
        if (comInv && (i.asset_id || i.etiqueta)) {
          a = (await q(`SELECT a.*, e.name AS empresa, (SELECT m.ticket_id FROM ticket_materials m WHERE a.id = ANY(m.asset_ids) AND m.status NOT IN ('entregue', 'cancelado') LIMIT 1) AS pedido
            FROM assets a LEFT JOIN entities e ON e.id = a.entity_id WHERE ${i.asset_id ? 'a.id = $1' : 'upper(a.asset_tag) = $1'} ORDER BY a.id LIMIT 1 FOR UPDATE OF a`, [i.asset_id || i.etiqueta])).rows[0] || null;
          if (i.asset_id && !a) throw erro(409, `${i.nome || 'Um item'} não está mais no inventário. Tire da lista e procure de novo.`, { campo: 'item' });
        }
        const nao = a && impede(a, loc);
        if (nao) throw erro(409, `${a.name}: ${nao}`, { campo: 'item' });
        const nome = a ? a.name : i.nome || `Item com a etiqueta ${i.etiqueta}`;
        const com = await ficaCom(q, i.fica); const nota = { nota: ' (entrega)', telefone: telDe(com) };
        let ids = []; let modelo = i.modelo;
        if (a) {
          const id = await ComQuem.deixar(q, await mover(q, a, i, { loc, destino: d.destino, user }), a.controle === 'quantidade' ? i.qtd : 1, com, user, nota); ids = [id];
          const ficha = (await q('SELECT id, name, model FROM assets WHERE id = $1', [id])).rows[0];
          await ComQuem.completarFicha(q, ficha, { modelo: i.modelo }, user, ' (na entrega)'); modelo = ficha.model;
          // a que o técnico leu num item que ainda não tinha vai para a ficha (a etiqueta da empresa não é a da ORCIM)
          if (i.etiqueta && a.controle !== 'quantidade' && !a.asset_tag && i.etiqueta !== etiquetaLimpa(a.etiqueta_empresa)) {
            const ja = await etiquetaRepetida({ tag: i.etiqueta, id, q }); if (ja) throw erro(409, ja, { campo: 'etiqueta', etiqueta: i.etiqueta });
            await q('UPDATE assets SET asset_tag = $2, updated_at = now() WHERE id = $1', [id, i.etiqueta]);
            await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','asset_tag','',$3)", [id, user.id, `${i.etiqueta} (na entrega)`]);
          }
        } else if (comInv && loc.entity_id) { ids = await cadastrar(q, { ...i, nome }, { loc, destino: d.destino, user, com, telefone: telDe(com) }); criados.push(...ids); }
        const ficou = { ...(modelo ? { modelo } : {}), ...naLinha(com) };
        posicao.push(lista.length); ligados.push(ids[0] || null); todos.push(...ids);
        const etiqueta = i.etiqueta || (a ? etiquetaLimpa(a.asset_tag) : null); const como = i.etiqueta ? i.como : null;
        // um equipamento por linha, com a ficha de cada um; o resto é uma linha com a quantidade
        if (ids.length > 1) ids.forEach((id, k) => lista.push({ nome, qtd: 1, un: i.un, etiqueta: k ? null : etiqueta, como: k ? null : como, asset_id: id, ...ficou }));
        else lista.push({ nome, qtd: (a ? a.controle !== 'quantidade' : ids.length && i.etiqueta) ? 1 : i.qtd, un: i.un, etiqueta, como, asset_id: ids[0] || null, ...ficou });
      }
      // os itens marcados do chamado: cada um passa para Entregue pelo mesmo caminho da janela do pedido. No comprovante, vêm primeiro
      const doPedido = []; const linhas = []; const avisos = [];
      for (const x of d.marcados) {
        const m = (await q('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2 FOR UPDATE', [x.id, ticket.id])).rows[0];
        if (!m || ['entregue', 'cancelado'].includes(m.status)) throw erro(409, m ? `${m.name} já foi ${m.status === 'entregue' ? 'entregue' : 'cancelado'}. Desmarque e tente de novo.` : 'Um dos itens marcados saiu do chamado. Escolha o chamado de novo.', { campo: 'chamado', mudou: true });
        const r = await ped.entregarItem(q, ticket, m, { destino: destinoDe(m, d.destino === 'estoque' ? 'estoque' : 'inventario'), orcim: !!m.origem_orcim && entityIdsOf(user) === null, tolera: true, localId: loc.id, etiquetas: x.unidades.map((u) => u.etiqueta).filter(Boolean) }, user);
        // com quem fica: o que o técnico escolheu; se a tela não disse, para quem foi pedido
        const escolheu = r.destino === 'estoque' && x.fica !== undefined ? { ...ComQuem.DO_LOCAL } : await ficaCom(q, x.fica); const fichas = [];
        for (const id of r.fichas) fichas.push(await ComQuem.deixar(q, id, r.ids.length ? Infinity : Number(m.quantity) || 1, escolheu, user, { nota: ` (entrega do pedido #${ticket.id})`, telefone: telDe(escolheu) }));
        const f = await E.fichasDoItem(q, { ticket, m, ids: fichas, unidades: x.unidades, user, com: escolheu === undefined ? await ComQuem.doPedido(q, m) : escolheu, nome: x.nome });
        doPedido.push({ m, unidades: x.unidades, par: f.par }); f.lista.forEach((i) => linhas.push({ ...i, material_id: String(m.id) })); todos.push(...f.itens.map((a) => String(a.id)));
        if (r.faltouNaOrcim) avisos.push(m.name);
      }
      posicao.forEach((n, k) => { posicao[k] = n + linhas.length; }); lista.unshift(...linhas);
      const rubrica = await E.rubricaDe(q, comp, user, loc.id);
      const total = lista.reduce((s, i) => s + i.qtd, 0);
      const e = (await q(`INSERT INTO entregas (entity_id, location_id, item_nome, quantity, recebeu_nome, recebeu_cargo, recebeu_telefone, assinatura, entregue_por, itens, empresa_nome, local_nome, entregue_por_nome, observacao, ticket_id, ticket_material_id, pedido_num)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [loc.entity_id, loc.id, lista.length ? lista[0].nome + (lista.length > 1 ? ` e mais ${lista.length - 1}` : '') : 'Entrega sem item escrito', total, comp.recebeu.nome, comp.recebeu.cargo, comp.recebeu.telefone, rubrica, user.id,
        JSON.stringify(lista), loc.empresa, loc.name, user.name || null, d.observacao, ticket ? ticket.id : null, doPedido.length === 1 && !d.itens.length ? doPedido[0].m.id : null, ticket ? String(ticket.id) : null])).rows[0];
      if (doPedido.length) await q('UPDATE ticket_materials SET entrega_id = $2 WHERE id = ANY($1::bigint[])', [doPedido.map((x) => x.m.id), e.id]);
      for (const id of new Set(todos)) {
        const i = lista.find((x) => x.asset_id === id);
        await q('INSERT INTO entrega_itens (entrega_id, asset_id, etiqueta, etiqueta_como) VALUES ($1,$2,$3,$4)', [e.id, id, i && i.como ? i.etiqueta : null, i ? i.como : null]);
      }
      for (const id of new Set(criados)) await q("INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetCreated','name',$3)", [id, user.id, `entrega ${e.id}`]);
      if (criados.length) await q('UPDATE assets SET notes = $2 WHERE id = ANY($1::bigint[]) AND notes IS NULL', [criados, `Entrega ${e.id}`]);
      const mudar = []; let n = 0;
      if (comp.assinatura) mudar.push([comp.assinatura.path, path.join(E.PASTA, rubrica)]);
      // as fotos tiradas sem item nenhum ficam só na entrega (posição -1). Com chamado, o que não tem ficha vai para os anexos dele
      const comFoto = [...doPedido.flatMap((x) => x.unidades.map((u) => ({ fotos: u.fotos, id: x.par.get(u) ? String(x.par.get(u).id) : null, pos: -1 }))),
        ...d.itens.map((i, k) => ({ fotos: i.fotos, id: ligados[k], pos: posicao[k] })), { fotos: d.gerais, id: null, pos: -1 }];
      for (const g of comFoto) {
        for (const f of g.fotos) {
          n += 1;
          const nome = path.basename(f.path); const mostra = `Entrega ${e.id} - foto ${n}${path.extname(nome)}`;
          const sub = g.id ? ['assets', g.id] : ticket ? ['tickets', String(ticket.id)] : ['entregas', 'fotos']; const caminho = ['uploads', ...sub, nome].join('/');
          if (g.id) await q('INSERT INTO asset_photos (asset_id, file_name, storage_path, mime_type, file_size, caption, uploaded_by, entrega_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [g.id, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size, `Entrega em ${loc.name || loc.empresa || 'sem local'}${ticket ? ` (chamado #${ticket.id})` : ''}`, user.id, e.id]);
          else if (ticket) await q('INSERT INTO ticket_attachments (ticket_id, file_name, storage_path, mime_type, file_size, uploaded_by, entrega_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [ticket.id, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size, user.id, e.id]);
          else await q('INSERT INTO entrega_fotos (entrega_id, item, file_name, storage_path, mime_type, file_size) VALUES ($1,$2,$3,$4,$5,$6)', [e.id, g.pos, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size]);
          mudar.push([f.path, path.join(config.uploadsDir, ...sub, nome)]);
        }
      }
      prova = await E.guardarESelar(q, e.id, mudar);
      return { id: String(e.id), hash: prova.hash, codigo: E.codigoCurto(prova.hash), itens: lista.length, fotos: n, pedidos: doPedido.map((x) => x.m), lista, avisos, assinou: !!rubrica };
    });
  } catch (e) { if (prova) prova.desfazer(); throw e; }
  const { pedidos, lista, avisos, assinou, ...out } = feito;
  // a entrega já está gravada: se o aviso falhar, ela vale do mesmo jeito
  if (ticket) await contarNoChamado(ticket, ped, { ...out, pedidos, lista, avisos, assinou, loc, recebeu: comp.recebeu }, user).catch((e) => console.error('[entregas] aviso no chamado:', e.message));
  return { ...out, chamado: ticket ? String(ticket.id) : null, pedidos: pedidos.length };
}

// no chamado: uma linha no Histórico e o aviso para quem pediu (sem telefone, porque todos do chamado leem)
async function contarNoChamado(ticket, ped, f, user) {
  const com = [...new Set(f.lista.map((i) => ComQuem.mostra(i) || ''))]; const umSo = com.length === 1 ? com[0] : ''; const de = (i) => (com.length > 1 && i && ComQuem.mostra(i) ? ` (com ${ComQuem.mostra(i)})` : '');
  const nomes = [...f.pedidos.map((m) => `${m.quantity} ${m.unit || 'un'} · ${m.name}${de(f.lista.find((i) => i.material_id === String(m.id)))}`), ...f.lista.filter((i) => !i.material_id).map((i) => `${i.qtd} ${i.un || 'un'} · ${i.nome}${de(i)}`)];
  const como = f.assinou ? 'entregue e assinado' : 'entregue, sem assinatura';
  const texto = `${nomes.length ? `${nomes.slice(0, 12).join(', ')}${nomes.length > 12 ? ` e mais ${nomes.length - 12}` : ''}: ${como}` : `${como[0].toUpperCase()}${como.slice(1)}`}${f.loc.name ? ` em ${f.loc.name}` : ''}${umSo ? ` · fica com ${umSo}` : ''}${f.recebeu.nome ? ` · recebido por ${f.recebeu.nome}${f.recebeu.cargo ? ` (${f.recebeu.cargo})` : ''}` : ''}${f.fotos ? ` · ${f.fotos} foto${f.fotos > 1 ? 's' : ''}` : ''} · código ${f.codigo}${f.avisos.length ? ` · o Estoque da ORCIM não tinha ${f.avisos.join(', ')} no sistema: confira lá` : ''} · entregue por ${user.name}`;
  await avisarChamado(ticket, ped, texto, f.pedidos.length, user);
}
async function avisarChamado(ticket, ped, texto, n, user) {
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [ticket.id, user.id, `Entrega — ${texto}`]);
  if (ticket.requester_id && String(ticket.requester_id) !== String(user.id)) {
    if (n) await notify.createInApp(ticket.requester_id, `Seu pedido #${ticket.id}: entregue`, texto, ticket.id, '#/meus-pedidos', 'item');
    else await notify.createInApp(ticket.requester_id, `Entrega no seu chamado #${ticket.id}`, texto, ticket.id);
  }
  await ped.avisarTelas(ticket.id);
}

// ---------------- (24/12/2026) ligar um chamado a uma entrega já registrada ----------------
//   Também marca os itens do chamado que ela levou: passam para Entregue, com esta entrega. O comprovante assinado não muda (o
//   código dele continua conferindo): o chamado aparece como "ligado depois da entrega". Quem ligou fica no Histórico do chamado.
const LIGADO_DEPOIS = 'e.ticket_id IS NOT NULL AND e.pedido_num IS NULL AND e.ticket_material_id IS NULL';
async function paraMudar(q, id) {
  const e = (await q(`SELECT e.*, (${LIGADO_DEPOIS}) AS ligado_depois FROM entregas e WHERE e.id = $1 FOR UPDATE`, [numero(id) || 0])).rows[0];
  if (!e) throw erro(404, 'Entrega não encontrada.');
  if (e.anulada_em) throw erro(409, 'Esta entrega foi anulada. Registre outra.');
  return e;
}
async function ligarChamado(id, corpo, user, ped) {
  if (!podeRegistrar(user)) throw erro(403, 'Só a equipe da ORCIM liga um chamado à entrega.');
  const ids = [...new Set((Array.isArray(corpo.pedidos) ? corpo.pedidos : []).slice(0, 60).map(numero).filter(Boolean))];
  let ticket = null;
  const feito = await withTransaction(async (q) => {
    const e = await paraMudar(q, id); const novo = !e.ticket_id;
    if (!novo && numero(corpo.ticket_id) && String(corpo.ticket_id) !== String(e.ticket_id)) throw erro(409, `Esta entrega já é do chamado #${e.ticket_id}.`, { campo: 'chamado', mudou: true });
    ticket = await acharChamado(e.ticket_id || corpo.ticket_id, user, ped);
    if (e.entity_id && String(ticket.entity_id) !== String(e.entity_id)) throw erro(422, `O chamado #${ticket.id} é de outra empresa (${ticket.entity_name}).`, { campo: 'chamado' });
    if (!novo && !ids.length) throw erro(422, 'Marque o que foi entregue.', { campo: 'chamado' });
    if (ids.length && !ped.podeEntregarPedido(user, ticket)) throw erro(403, 'Seu perfil não entrega os itens deste chamado.');
    // o que foi escrito na entrega já entrou no inventário: o item do pedido só muda de etapa, para não entrar duas vezes
    const jaEntrou = (await q('SELECT 1 FROM entrega_itens WHERE entrega_id = $1 LIMIT 1', [e.id])).rows.length > 0;
    const pedidos = []; const avisos = [];
    for (const mid of ids) {
      const m = (await q('SELECT * FROM ticket_materials WHERE id = $1 AND ticket_id = $2 FOR UPDATE', [mid, ticket.id])).rows[0];
      if (!m || ['entregue', 'cancelado'].includes(m.status)) throw erro(409, m ? `${m.name} já foi ${m.status === 'entregue' ? 'entregue' : 'cancelado'}. Desmarque e tente de novo.` : 'Um dos itens marcados saiu do chamado. Escolha o chamado de novo.', { campo: 'chamado', mudou: true });
      const soEtapa = jaEntrou && !(m.asset_ids || []).length;
      const r = await ped.entregarItem(q, ticket, m, { destino: soEtapa ? 'nenhum' : destinoDe(m, 'inventario'), orcim: !soEtapa && !!m.origem_orcim && entityIdsOf(user) === null, tolera: true, localId: e.location_id, etiquetas: [] }, user);
      const f = await E.fichasDoItem(q, { ticket, m, ids: r.fichas, unidades: [], user });
      for (const a of f.itens) if (!(await q('SELECT 1 FROM entrega_itens WHERE entrega_id = $1 AND asset_id = $2', [e.id, a.id])).rows.length) await q('INSERT INTO entrega_itens (entrega_id, asset_id) VALUES ($1,$2)', [e.id, a.id]);
      pedidos.push(m); if (r.faltouNaOrcim) avisos.push(m.name);
    }
    if (ids.length) await q('UPDATE ticket_materials SET entrega_id = $2 WHERE id = ANY($1::bigint[])', [ids, e.id]);
    if (novo) await q('UPDATE entregas SET ticket_id = $2, entity_id = COALESCE(entity_id, $3) WHERE id = $1', [e.id, ticket.id, ticket.entity_id]);
    return { e, novo, pedidos, avisos };
  });
  const { e, novo, pedidos, avisos } = feito; const como = e.assinatura ? 'entregue e assinado' : 'entregue, sem assinatura';
  const nomes = pedidos.map((m) => `${m.quantity} ${m.unit || 'un'} · ${m.name}`);
  const texto = `${novo ? 'ligada a este chamado depois' : 'itens marcados depois'}${nomes.length ? `. ${nomes.slice(0, 12).join(', ')}${nomes.length > 12 ? ` e mais ${nomes.length - 12}` : ''}: ${como}` : `: ${como}`}${e.local_nome ? ` em ${e.local_nome}` : ''}${e.recebeu_nome ? ` · recebido por ${e.recebeu_nome}` : ''}${e.hash ? ` · código ${E.codigoCurto(e.hash)}` : ''}${avisos.length ? `. Sem saldo no Estoque da ORCIM: ${avisos.join(', ')}. Confira lá` : ''}`;
  await avisarChamado(ticket, ped, texto, pedidos.length, user).catch((x) => console.error('[entregas] aviso no chamado:', x.message));
  return { ok: true, chamado: String(ticket.id), pedidos: pedidos.length };
}
// só o que foi ligado depois e não mudou item nenhum: o chamado escrito na hora da entrega faz parte do código
async function tirarChamado(id, user, ped) {
  if (!podeRegistrar(user)) throw erro(403, 'Só a equipe da ORCIM muda o chamado da entrega.');
  const t = await withTransaction(async (q) => {
    const e = await paraMudar(q, id);
    if (!e.ticket_id) throw erro(409, 'Esta entrega não está ligada a nenhum chamado.', { mudou: true });
    if (!e.ligado_depois) throw erro(409, 'O chamado foi escrito na hora da entrega e faz parte do código. Se estiver errado, anule e registre outra.');
    if ((await q('SELECT 1 FROM ticket_materials WHERE entrega_id = $1 LIMIT 1', [e.id])).rows.length) throw erro(409, 'Itens deste chamado já passaram para Entregue por esta entrega, e isso não volta. O chamado fica.');
    await q('UPDATE entregas SET ticket_id = NULL WHERE id = $1', [e.id]);
    return { id: String(e.ticket_id), codigo: e.hash ? E.codigoCurto(e.hash) : null };
  });
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [t.id, user.id, `Entrega — saiu deste chamado: tinha sido ligada por engano${t.codigo ? ` · código ${t.codigo}` : ''}`]);
  await ped.avisarTelas(t.id);
}

// o item vai para o local da entrega. Devolve o id do registro que ficou lá
async function mover(q, a, i, { loc, destino, user }) {
  const porQtd = a.controle === 'quantidade'; const tem = Number(a.quantity) || 0; const n = porQtd ? i.qtd : 1; const lugar = loc.name || loc.empresa || 'sem local';
  if (porQtd && n > tem) throw erro(409, `${a.name}: tem ${tem} ${tem === 1 ? 'unidade' : 'unidades'}, e a entrega pede ${n}.`, { campo: 'item' });
  if (a.entity_id === null) {
    if (!loc.entity_id) throw erro(422, `${a.name} sai do Estoque da ORCIM. Escolha o local, para saber para qual empresa vai.`, { campo: 'local' });
    return String(await orcimEstoque.transferir(q, { item: a, ent: { id: loc.entity_id, name: loc.empresa }, loc, destino, qtd: n, userId: user.id, nota: `Entregue em ${lugar} (do Estoque da ORCIM)` }));
  }
  // em conserto ou estragado continua assim: quem muda é a Manutenção
  const estado = ['REPAIR', 'BROKEN'].includes(a.status) ? a.status : destino === 'estoque' ? 'STOCK' : 'OPERATING';
  const onde = loc.id || a.location_id; const mesmo = String(a.location_id) === String(onde);
  // já está no local e como deve ficar: só fica o comprovante. Do Estoque de T.I. do próprio local, passa a ficar em uso
  if (mesmo && a.status === estado) return String(a.id);
  const de = a.location_id ? ((await q('SELECT name FROM locations WHERE id = $1', [a.location_id])).rows[0] || {}).name || '' : a.dono_nome ? `com ${a.dono_nome}` : '';
  let id = a.id;
  if (porQtd && n < tem) {
    await q('UPDATE assets SET quantity = quantity - $2 WHERE id = $1', [a.id, n]);
    id = (await q(`INSERT INTO assets (entity_id, location_id, name, type, status, manufacturer, model, notes, price, controle, quantity, created_by)
      SELECT entity_id, $2, name, type, $3, manufacturer, model, notes, price, 'quantidade', $4, $5 FROM assets WHERE id = $1 RETURNING id`, [a.id, onde, estado, n, user.id])).rows[0].id;
  } else {
    await q('UPDATE assets SET location_id = $2, status = $3, responsible_user_id = CASE WHEN $4 THEN responsible_user_id END, dono_nome = CASE WHEN $4 THEN dono_nome END, updated_at = now() WHERE id = $1', [a.id, onde, estado, mesmo]);
  }
  const un = porQtd ? ` de ${n} un` : '';
  if (mesmo) await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','status',$3,$4)", [id, user.id, a.status, estado]);
  else await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','location_id',$3,$4)", [id, user.id, de, `${lugar} (entrega${un})`]);
  await q(`INSERT INTO stock_movements (asset_id, kind, user_id, reason_name, from_entity_id, to_entity_id, from_location_id, to_location_id, price, note, quantity) VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10)`,
    [id, mesmo && a.status === 'STOCK' ? 'withdraw' : 'transfer', user.id, mesmo ? 'Entrega' : null, a.entity_id, a.location_id, onde, a.price == null ? null : Number(a.price) * n, `Entregue em ${lugar}`, n]);
  return String(id);
}

// ---------------- o que ainda não existe no inventário é cadastrado na entrega ----------------
// a categoria pelo nome: primeiro o catálogo de materiais, depois a primeira palavra. Dá para corrigir na ficha
const PELA_PALAVRA = [
  [/^(monitor|tela)\b/, 'MONITOR'], [/^(notebook|laptop|note)\b/, 'NOTEBOOK'], [/^(computador|pc|cpu|gabinete|desktop|mini pc|totem)\b/, 'COMPUTER'], [/^servidor\b/, 'SERVER'],
  [/^(impressora|multifuncional)\b/, 'PRINTER'], [/^(nobreak|no break)\b/, 'UPS'], [/^(roteador|switch|modem|access point|antena|repetidor|onu)\b/, 'NETWORK_DEVICE'], [/^(celular|tablet|smartphone|telefone)\b/, 'MOBILE_DEVICE'],
  [/^(mouse|teclado|cabo|fonte|adaptador|headset|fone|webcam|hub|suporte|pen ?drive|carregador|mousepad|filtro|extensao|bateria|memoria|ssd|hd|conector|leitor|caixa de som|kit)\b/, 'PERIPHERAL'],
  [/^(toner|bobina|papel|cartucho|tinta|etiqueta|ribbon|cilindro|pilha)s?\b/, 'CONSUMIVEL'],
];
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
async function categoria(q, nome) {
  const n = semAcento(nome);
  const cat = (await q('SELECT name, tipo, asset_type FROM materials')).rows.map((m) => ({ ...m, k: semAcento(m.name) })).filter((m) => m.k);
  const m = cat.find((x) => x.k === n) || cat.filter((x) => n.startsWith(`${x.k} `)).sort((a, b) => b.k.length - a.k.length)[0] || cat.find((x) => x.k.startsWith(`${n} `));
  if (m) return InvCat.doMaterial(m.tipo, m.asset_type);
  const p = PELA_PALAVRA.find(([re]) => re.test(n));
  return p && InvCat.existe(p[1]) ? p[1] : 'OTHER';
}
// Devolve os ids: equipamento é um por unidade; periférico e consumível, um registro com a quantidade
async function cadastrar(q, i, { loc, destino, user, com = null, telefone = null }) {
  const tipo = await categoria(q, i.nome); const estado = destino === 'estoque' ? 'STOCK' : 'OPERATING';
  const nome = `${i.nome.toUpperCase()}${loc.name ? ` (${loc.name.toUpperCase()})` : ''}`.slice(0, 200);
  if (i.etiqueta) { const ja = await etiquetaRepetida({ tag: i.etiqueta, q }); if (ja) throw erro(409, ja, { campo: 'etiqueta', etiqueta: i.etiqueta }); }
  const porQtd = !i.etiqueta && (InvCat.grupo(tipo) !== 'equipamento' || i.qtd > 40 || (tipo === 'OTHER' && i.qtd > 1));
  const ids = [];
  for (let k = 0; k < (porQtd || i.etiqueta ? 1 : i.qtd); k += 1) {
    const r = await q('INSERT INTO assets (entity_id, location_id, name, type, status, asset_tag, controle, quantity, created_by, model, responsible_user_id, dono_nome, dono_telefone) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id',
      [loc.entity_id, loc.id, nome, tipo, estado, i.etiqueta, porQtd ? 'quantidade' : 'unidade', porQtd ? i.qtd : 1, user.id, i.modelo, com ? com.uid : null, com ? com.nome : null, com && (com.uid || com.nome) ? telefone : null]);
    const id = String(r.rows[0].id); ids.push(id);
    if (estado === 'STOCK') await q("INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, note, quantity) VALUES ($1,'entry',$2,$3,$4,$5,$6)", [id, user.id, loc.entity_id, loc.id, `Entregue em ${loc.name || loc.empresa}`, porQtd ? i.qtd : 1]);
  }
  return ids;
}

// ---------------- mostrar ----------------
// o valor: o que o administrador escreveu; senão o preço do pedido; senão o preço dos itens no inventário
const PRECO_DEPOIS = `(SELECT sum(mz.price * COALESCE(mz.quantity, 1)) FROM ticket_materials mz WHERE ${E.DEPOIS})`;
const VALOR = `COALESCE(e.valor, tm.price * e.quantity + COALESCE(${PRECO_DEPOIS}, 0), (SELECT sum(v) FROM (SELECT COALESCE(CASE WHEN a.preco_proprio THEN a.price END, mx.price, a.price) * COALESCE((x->>'qtd')::int, 1) AS v FROM jsonb_array_elements(COALESCE(e.itens, '[]'::jsonb)) x LEFT JOIN assets a ON a.id = NULLIF(x->>'asset_id', '')::bigint LEFT JOIN ticket_materials mx ON mx.id = NULLIF(x->>'material_id', '')::bigint UNION ALL SELECT ${PRECO_DEPOIS}) soma))`;
const DE = 'FROM entregas e LEFT JOIN ticket_materials tm ON tm.id = e.ticket_material_id LEFT JOIN locations l ON l.id = e.location_id LEFT JOIN entities en ON en.id = e.entity_id LEFT JOIN users u ON u.id = e.entregue_por';
const FOTOS = '(SELECT count(*) FROM asset_photos p WHERE p.entrega_id = e.id) + (SELECT count(*) FROM ticket_attachments x WHERE x.entrega_id = e.id) + (SELECT count(*) FROM entrega_fotos f WHERE f.entrega_id = e.id)';
const ITENS = "COALESCE(e.itens, jsonb_build_array(jsonb_build_object('nome', e.item_nome, 'qtd', e.quantity, 'un', 'un')))";
const campos = (user) => `e.id, e.ticket_id, e.ticket_material_id, e.created_at AS quando, e.quantity, ${ITENS} AS itens, e.location_id, e.entity_id, COALESCE(e.local_nome, l.name) AS local, COALESCE(e.empresa_nome, en.name) AS empresa,
  e.entregue_por AS tecnico_id, COALESCE(e.entregue_por_nome, u.name) AS entregue_por, e.recebeu_nome, e.recebeu_cargo, (e.assinatura IS NOT NULL) AS tem_rubrica, (${FOTOS})::int AS fotos, e.hash, e.anulada_em, e.observacao, ${E.ITENS_DEPOIS} AS depois, (${LIGADO_DEPOIS}) AS ligado_depois
  ${veValor(user) ? `, (${VALOR})::float AS valor` : ''}`;

// o que a pessoa pode ver: a ORCIM tudo; o Gestor só a empresa dele
function alcance(user, p) {
  const ents = entityIdsOf(user);
  if (ents === null) return '';
  p.push(ents.map(String)); return ` AND e.entity_id::text = ANY($${p.length}::text[])`;
}
const dia = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s)) ? s : null);

async function lista(f, user) {
  const p = []; let w = `WHERE TRUE${alcance(user, p)}`;
  const mais = (sql, v) => { p.push(v); w += ` AND ${sql.replaceAll('?', `$${p.length}`)}`; };
  if (dia(f.de)) mais('e.created_at >= ?::date', f.de);
  if (dia(f.ate)) mais('e.created_at < (?::date + 1)', f.ate);
  if (numero(f.location_id)) mais('e.location_id = ?', f.location_id);
  if (numero(f.entity_id)) mais('e.entity_id = ?', f.entity_id);
  const texto = limpa(f.q, 80);
  if (texto) {
    const cod = texto.replace(/[-\s]/g, '').toLowerCase();
    const como = `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
    if (/^[0-9a-f]{8,64}$/.test(cod)) { p.push(`${cod}%`, como); w += ` AND (e.hash LIKE $${p.length - 1} OR ${ITENS}::text ILIKE $${p.length})`; }
    else {
      p.push(como); const n = `$${p.length}`; let ou = '';
      const num = texto.replace(/^#/, ''); // o número do chamado
      if (/^\d{1,12}$/.test(num)) { p.push(num); ou = ` OR e.ticket_id::text = $${p.length} OR e.pedido_num = $${p.length}`; }
      w += ` AND (${ITENS}::text ILIKE ${n} OR e.recebeu_nome ILIKE ${n} OR COALESCE(e.local_nome, l.name) ILIKE ${n} OR COALESCE(e.entregue_por_nome, u.name) ILIKE ${n}${ou})`;
    }
  }
  const { rows } = await query(`SELECT ${campos(user)} ${DE} ${w} ORDER BY e.created_at DESC, e.id DESC LIMIT 501`, p);
  return { entregas: rows.slice(0, 500), mais: rows.length > 500, ve_valor: veValor(user), registra: podeRegistrar(user) };
}

async function uma(id, user, base) {
  if (!numero(id)) return null;
  const p = [id]; const w = alcance(user, p);
  const e = (await query(`SELECT ${campos(user)}, e.recebeu_telefone, e.valor AS valor_posto, e.anulada_motivo, ua.name AS anulada_por, t.title AS chamado_titulo, t.status AS chamado_status
    ${DE} LEFT JOIN users ua ON ua.id = e.anulada_por LEFT JOIN tickets t ON t.id = e.ticket_id WHERE e.id = $1${w}`, p)).rows[0];
  if (!e) return null;
  const [doItem, doChamado, soltas] = await Promise.all([
    query('SELECT id, asset_id FROM asset_photos WHERE entrega_id = $1 ORDER BY id', [id]),
    query('SELECT id, ticket_id FROM ticket_attachments WHERE entrega_id = $1 ORDER BY id', [id]),
    query('SELECT id, item FROM entrega_fotos WHERE entrega_id = $1 ORDER BY id', [id]),
  ]);
  const { valor_posto: valorPosto, ...x } = e;
  // quem registra pode ligar um chamado, ou marcar mais itens do que já está ligado
  const mexe = podeRegistrar(user) && !e.anulada_em;
  const faltam = mexe && e.ticket_id && Number(e.chamado_status) !== 7 ? (await query(`SELECT count(*)::int AS n FROM ticket_materials WHERE ticket_id = $1 AND status IN ${ESPERANDO}`, [e.ticket_id])).rows[0].n : 0;
  // os itens do chamado que esta entrega levou (um, pela janela do pedido, ou vários, pela Nova entrega)
  const doPedido = veValor(user) ? (await query('SELECT id, name, price, quantity, cotacoes FROM ticket_materials WHERE entrega_id = $1 OR id = $2 ORDER BY id', [id, e.ticket_material_id])).rows : [];
  // o que ficou faltando na ficha: a tela mostra "Completar"
  const faltaFicha = mexe && (await inventario.ligado()) ? (await query(`SELECT a.id, a.name, a.asset_tag, a.model FROM entrega_itens i JOIN assets a ON a.id = i.asset_id WHERE i.entrega_id = $1 AND ${ComQuem.FALTA('a')} ORDER BY a.id LIMIT 60`, [id])).rows : [];
  const comPreco = doPedido.filter((m) => m.price !== null); const varios = doPedido.length > 1;
  const out = {
    ...x, codigo: E.codigoCurto(e.hash), lista_fotos: [
      ...doItem.rows.map((f) => ({ url: `/api/inventory/assets/${f.asset_id}/photos/${f.id}/file`, asset_id: String(f.asset_id) })),
      ...doChamado.rows.map((f) => ({ url: `/api/tickets/${f.ticket_id}/attachments/${f.id}/file`, asset_id: null })),
      ...soltas.rows.map((f) => ({ url: `/api/entregas/foto/${f.id}`, item: f.item }))],
    completar: faltaFicha.map((a) => ({ id: String(a.id), nome: a.name, falta: [a.asset_tag ? '' : 'etiqueta', a.model ? '' : 'modelo'].filter(Boolean) })),
    pode_ligar: mexe, chamado_faltam: faltam, chamado_aberto: mexe && !!e.ticket_id && Number(e.chamado_status) < 5, pode_tirar: mexe && e.ligado_depois && !e.depois.length,
    conferencia: await selo.conferir(id), pode_anular: isMaster(user) && !e.anulada_em, ve_valor: veValor(user),
  };
  // o QR do comprovante leva para esta página, com o código que saiu no papel: se um dia forem diferentes, a tela avisa
  if (e.hash) { out.link = `${base}/app.html#/entregas/${e.id}?codigo=${e.hash.slice(0, 16)}`; out.qr = await QRCode.toString(out.link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }); }
  if (veValor(user)) out.orcamento = { posto: valorPosto === null ? null : Number(valorPosto), preco_pedido: comPreco.length ? comPreco.reduce((s, m) => s + Number(m.price) * (varios ? Number(m.quantity) || 1 : 1), 0) : null, cotacoes: doPedido.flatMap((m) => (m.cotacoes || []).map((c) => ({ ...c, item: varios ? m.name : null }))).map((c) => ({ item: c.item, loja: c.loja, modelo: c.modelo, preco: c.preco, link: c.link, escolhida: !!c.escolhida, por_nome: c.por_nome || null })) };
  return out;
}

async function foto(id, user) {
  const p = [numero(id) || 0]; const w = alcance(user, p);
  const f = (await query(`SELECT f.storage_path, f.mime_type FROM entrega_fotos f JOIN entregas e ON e.id = f.entrega_id WHERE f.id = $1${w}`, p)).rows[0];
  if (!f || !podeVer(user)) return null;
  const arquivo = path.join(config.uploadsDir, 'entregas', 'fotos', path.basename(f.storage_path));
  return fs.existsSync(arquivo) ? { arquivo, tipo: f.mime_type } : null;
}

async function porValor(id, v, user) {
  if (!veValor(user)) throw erro(403, 'Só o Administrador Mestre vê e muda o valor.');
  const n = v === null || v === undefined || v === '' ? null : Number(String(v).replace(',', '.'));
  if (n !== null && (!Number.isFinite(n) || n < 0 || n >= 1e10)) throw erro(422, 'Valor inválido.', { campo: 'valor' });
  const r = await query('UPDATE entregas SET valor = $2 WHERE id = $1 RETURNING id', [numero(id) || 0, n]);
  if (!r.rows.length) throw erro(404, 'Entrega não encontrada.');
}

async function anular(id, motivo, user) {
  if (!isMaster(user)) throw erro(403, 'Só o Administrador Mestre anula uma entrega.');
  const m = limpa(motivo, 300);
  if (!m) throw erro(422, 'Escreva por que a entrega está sendo anulada.', { campo: 'motivo' });
  const r = await query('UPDATE entregas SET anulada_em = now(), anulada_por = $2, anulada_motivo = $3 WHERE id = $1 AND anulada_em IS NULL RETURNING id', [numero(id) || 0, user.id, m]);
  if (!r.rows.length) throw erro(409, 'Esta entrega não existe ou já foi anulada.');
}

module.exports = { podeVer, podeRegistrar, preparo, chamados, procurar, registrar, lista, uma, foto, porValor, anular, ligarChamado, tirarChamado, VALOR, ITENS, FOTOS, DE };
