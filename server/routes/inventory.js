const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const regrasArquivo = require('../uploadRules');
const config = require('../config');
const { query, withTransaction } = require('../db');
const {
  requireAuth, scopeConditions, canAccessEntity, isStaff, isMaster, entityIdsOf, has, localFixo, locaisPermitidos, ehEquipeOrcim,
} = require('../middleware/auth');

// Inventario: ver exige "Ver o inventario"; criar/editar/excluir exige "Cadastrar e editar equipamentos"
//   perfil Usuário: qualquer coisa de um equipamento (ficha, fotos, histórico...) só se for do seu local
const requireInv = [requireAuth, async (req, res, next) => {
  const perm = req.method === 'GET' ? 'inventory.view' : 'inventory.manage';
  // a lista simples de equipamentos tambem serve para escolher o equipamento ao abrir chamado
  if (req.method === 'GET' && req.path === '/assets' && has(req.user, 'ticket.create')) return next();
  if (!has(req.user, perm)) return res.status(403).json({ error: 'Seu perfil não tem permissão para esta ação no inventário.' });
  const locais = locaisPermitidos(req.user);
  const assetId = req.params.assetId || (/^\/assets\/\d+/.test(req.path) ? req.params.id : null);
  if (locais !== null && assetId && /^\d+$/.test(String(assetId))) {
    const { rows } = await query('SELECT location_id, responsible_user_id FROM assets WHERE id = $1', [assetId]);
    // o item de um local que a pessoa atende ou o que está com ela (ex.: o notebook de quem roda os postos)
    if (rows.length && !locais.includes(Number(rows[0].location_id)) && String(rows[0].responsible_user_id || '') !== String(req.user.id)) return res.status(403).json({ error: 'Você vê só os equipamentos dos locais que atende e os que estão com você.' });
  }
  next();
}];

const router = express.Router();
const { cifrar, decifrar } = require('../services/segredo');

// Estados e categorias do equipamento
const ESTADOS = ['OPERATING', 'REPAIR', 'BROKEN', 'ORDERED', 'READY', 'STOCK', 'DISPOSED', 'LOST'];
// categorias: cadastradas em Cadastros > Materiais > Categorias (services/invCategorias.js)
const InvCat = require('../services/invCategorias');
const { etiquetaLimpa, etiquetaRepetida } = require('../services/etiquetas'); // (23/12/2026) a mesma regra na entrega de pedidos
const entregas = require('../services/entregas');
const ComQuem = require('../services/comQuem'); // (28/12/2026) o setor e a pessoa com quem o item fica
const { COPIA_PILHA, COMPLETAR } = ComQuem;
const veSegredos = (u) => has(u, 'inventory.secrets'); // senhas
const vePreco = (u) => has(u, 'values.view'); // (23/12/2026) dinheiro: só o Administrador Mestre
// (21/12/2026) endereços de rede (IP, MAC) do equipamento: só a equipe da ORCIM
const veRede = (u) => ehEquipeOrcim(u);
const CAMPOS_REDE = ['ip_address', 'mac_address', 'ip', 'mac'];
const semRede = (o, user) => (o && !veRede(user) ? { ...o, ip: undefined, mac: undefined, ip_address: undefined, mac_address: undefined } : o);

// Nunca manda as senhas (nem criptografadas). Preço só para quem pode ver.
function limpar(a, user) {
  const out = { ...a };
  out.tem_senha_anydesk = !!a.anydesk_password_enc;
  out.tem_acesso_mestre = !!(a.master_user_enc || a.master_password_enc);
  delete out.anydesk_password_enc; delete out.master_user_enc; delete out.master_password_enc;
  if (!vePreco(user)) delete out.price;
  // (21/12/2026) IP e MAC só para a equipe da ORCIM, nunca para o pessoal da empresa
  if (!veRede(user)) { delete out.ip_address; delete out.mac_address; }
  return out;
}

// Local (posto) precisa ser da empresa do equipamento
async function localDaEmpresa(locationId, entityId) {
  if (!locationId) return true;
  const { rows } = await query('SELECT 1 FROM locations WHERE id = $1 AND entity_id = $2', [locationId, entityId]);
  return rows.length > 0;
}

// etiquetas (da ORCIM e da empresa): sempre em maiúsculas, sem espaço nas pontas
const precoValido = (v) => v === null || v === undefined || v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) < 1e10);

// Storage para fotos de ativos — reutiliza config.uploadsDir
const assetPhotoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!/^\d+$/.test(String(req.params.id))) return cb(new Error('Equipamento inválido.'));
    const dir = path.join(config.uploadsDir, 'assets', String(req.params.id));
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = regrasArquivo.extensaoSegura(file.originalname);
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    cb(null, name);
  },
});
const assetPhotoUpload = multer({
  storage: assetPhotoStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = regrasArquivo.extensao(file.originalname);
    if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext) && regrasArquivo.aceitaArquivo(file)) cb(null, true);
    else cb(new Error('Apenas JPEG, PNG e WEBP são permitidos'));
  },
});

// canAccessEntity vem de ../middleware/auth (equipe: todas; admin local/gestor/usuario: as proprias empresas)

// Normaliza datas vindas do agente (evita /Date(...)/ e formatos WMI inválidos)
function sanitizeDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  const m = s.match(/^\/Date\((-?\d+)/);
  if (m) {
    const d = new Date(Number(m[1]));
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const dmtf = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (dmtf) return `${dmtf[1]}-${dmtf[2]}-${dmtf[3]}`;
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function sanitizeTz(v) {
  if (!v) return null;
  const s = String(v).trim();
  const m = s.match(/^\/Date\((-?\d+)/);
  if (m) {
    const d = new Date(Number(m[1]));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ------------------- ASSETS -------------------

// Pedido de material que trouxe o item (o mais recente não cancelado): etapa e chamado
//   (o selo da etapa aparece ao lado do nome do item em todas as telas)
const PEDIDO_DO_ITEM = `LEFT JOIN LATERAL (
       SELECT tm.status AS pedido_status, tm.ticket_id AS pedido_ticket_id FROM ticket_materials tm
       WHERE (tm.asset_id = a.id OR tm.asset_ids @> ARRAY[a.id]) AND tm.status <> 'cancelado'
       ORDER BY tm.id DESC LIMIT 1) pd ON TRUE
     LEFT JOIN LATERAL (
       SELECT mt.id AS manut_id, mt.status AS manut_status FROM manutencoes mt
       WHERE mt.asset_id = a.id AND mt.status NOT IN ('devolvida','sem_conserto','cancelada')
       ORDER BY mt.id DESC LIMIT 1) mt ON TRUE
     LEFT JOIN LATERAL (
       -- quantas vezes o item foi para a manutenção (todas as pedidas, menos as canceladas; conta a atual)
       SELECT count(*)::int AS manut_vezes FROM manutencoes mv
       WHERE mv.asset_id = a.id AND mv.status <> 'cancelada') mv ON TRUE`;

// Pessoas da empresa (para escolher com quem o item fica): usuários ativos da empresa ou com acesso a ela
router.get('/pessoas', requireInv, async (req, res) => {
  const ent = String(req.query.entity_id || '');
  if (!/^\d+$/.test(ent)) return res.json([]);
  if (!canAccessEntity(req.user, ent)) return res.status(403).json({ error: 'Acesso negado a esta entidade' });
  const { rows } = await query(
    `SELECT u.id, u.name, u.role, u.client_level, u.location_id, u.phone, l.name AS location_name,
            COALESCE((SELECT json_agg(sp.nome ORDER BY lower(sp.nome)) FROM setor_pessoas sp WHERE sp.setor_user_id = u.id), '[]'::json) AS pessoas_setor,
            EXISTS (SELECT 1 FROM setor_pessoas spx WHERE spx.user_id = u.id) AS pessoa_de_setor, u.conta_setor
       FROM users u LEFT JOIN locations l ON l.id = u.location_id
     WHERE u.active AND (u.entity_id = $1 OR EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id AND ue.entity_id = $1))
     ORDER BY u.name`, [ent]);
  res.json(rows);
});

// Inventário teste (estilo videogame): quantos itens cada local tem (em uso e no estoque) e quantos ficam com cada pessoa
//   ?entity_id= (opcional) · só o que a pessoa pode ver; o perfil Usuário vê só o seu local
router.get('/contagem', requireInv, async (req, res) => {
  const user = req.user;
  const params = []; const conds = ['a.entity_id IS NOT NULL'];
  const ents = entityIdsOf(user);
  if (ents !== null) { params.push(ents); conds.push(`a.entity_id::text = ANY($${params.length}::text[])`); }
  if (/^\d+$/.test(String(req.query.entity_id || ''))) {
    if (!canAccessEntity(user, req.query.entity_id)) return res.status(403).json({ error: 'Acesso negado a esta entidade' });
    params.push(req.query.entity_id); conds.push(`a.entity_id = $${params.length}`);
  }
  const locaisUser = locaisPermitidos(user);
  if (locaisUser !== null) { params.push(locaisUser); conds.push(`a.location_id = ANY($${params.length}::bigint[])`); }
  const UN = "(CASE WHEN a.controle = 'quantidade' THEN a.quantity ELSE 1 END)";
  const where = conds.join(' AND ');
  const [locais, pessoas] = await Promise.all([
    query(`SELECT a.entity_id, a.location_id,
                  COALESCE(sum(${UN}) FILTER (WHERE a.status IN ('OPERATING','REPAIR','BROKEN')),0)::int AS ativo,
                  COALESCE(sum(${UN}) FILTER (WHERE a.status IN ('STOCK','READY','ORDERED')),0)::int AS estoque
           FROM assets a WHERE ${where} GROUP BY 1, 2`, params),
    locaisUser !== null ? Promise.resolve({ rows: [] }) : query(
      `SELECT a.entity_id, a.responsible_user_id, CASE WHEN a.responsible_user_id IS NULL THEN a.dono_nome END AS dono_nome,
              COALESCE(u.name, a.dono_nome) AS nome, CASE WHEN a.responsible_user_id IS NOT NULL THEN a.dono_nome END AS pessoa_setor, count(*)::int AS n
       FROM assets a LEFT JOIN users u ON u.id = a.responsible_user_id
       WHERE ${where} AND (a.responsible_user_id IS NOT NULL OR a.dono_nome IS NOT NULL) AND a.status NOT IN ('DISPOSED','LOST')
       GROUP BY 1, 2, 3, 4, 5`, params),
  ]);
  // itens sem local e sem pessoa (precisam de arrumação): aparecem destacados na lista do Inventário
  const semLocal = locaisUser !== null ? { rows: [] } : await query(
    `SELECT a.entity_id, count(*)::int AS n FROM assets a
      WHERE ${where} AND a.location_id IS NULL AND a.responsible_user_id IS NULL AND a.dono_nome IS NULL AND a.status NOT IN ('DISPOSED','LOST')
      GROUP BY 1`, params);
  // chegaram por uma entrega sem a etiqueta ou sem o modelo (o botão Completar do Inventário)
  const comp = await query(`SELECT count(*)::int AS n FROM assets a WHERE ${where} AND ${COMPLETAR('a')}`, params);
  const veEstoque = has(user, 'stock.withdraw') || has(user, 'inventory.manage');
  res.json({ completar: comp.rows[0].n, locais: veEstoque ? locais.rows : locais.rows.map((l) => ({ ...l, estoque: 0 })), pessoas: pessoas.rows, sem_local: semLocal.rows });
});

// Dono do item: usuário cadastrado OU só o nome (um ou outro). Devolve { uid, nome } ou { erro }
async function lerDono(b, atual) {
  let uid = atual ? atual.responsible_user_id : null;
  let nome = atual ? atual.dono_nome : null;
  if (b.responsible_user_id !== undefined) uid = b.responsible_user_id || null;
  if (b.dono_nome !== undefined) nome = String(b.dono_nome || '').trim().slice(0, 120) || null;
  // (09/12/2026) pessoa do setor: o item fica com a conta do setor e com o nome de quem do setor está com ele
  const pessoaSetor = b.pessoa_setor !== undefined ? (String(b.pessoa_setor || '').trim().replace(/\s+/g, ' ').slice(0, 120) || null) : undefined;
  if (b.responsible_user_id) nome = null; else if (b.dono_nome && String(b.dono_nome).trim()) uid = null;
  if (uid) {
    if (!/^\d+$/.test(String(uid))) return { erro: 'Pessoa inválida.' };
    const u = (await query(`SELECT u.id, u.name, (u.role = 'client' AND u.conta_setor) AS eh_setor FROM users u WHERE u.id = $1`, [uid])).rows[0];
    if (!u) return { erro: 'Essa pessoa não está cadastrada.' };
    // mantém a pessoa do setor que já estava (se a conta não mudou), ou a que veio agora
    const pessoa = !u.eh_setor ? null : pessoaSetor !== undefined ? pessoaSetor
      : (atual && String(atual.responsible_user_id) === String(u.id) ? atual.dono_nome : null);
    if (pessoa) await query('INSERT INTO setor_pessoas (setor_user_id, nome) VALUES ($1, $2) ON CONFLICT (setor_user_id, (lower(nome))) DO NOTHING', [u.id, pessoa]).catch(() => {});
    return { uid: u.id, nome: pessoa, mostra: pessoa ? `${pessoa} · ${u.name}` : u.name };
  }
  return { uid: null, nome, mostra: nome };
}

// onde o item fica, numa chave só: o local e com quem está dentro dele
const ondeFica = (loc, uid, nome) => [loc ? `l${loc}` : '', uid ? `u${uid}` : '', nome ? `n${String(nome).toLowerCase()}` : ''].filter(Boolean).join('|');

// Lista ativos com filtros
router.get('/assets', requireInv, async (req, res) => {
  const { entity_id, type, status, q, limit } = req.query;
  const user = req.user;
  const conds = [];
  const params = [];
  const add = (sql, val) => { params.push(val); conds.push(sql.replace('?', `$${params.length}`)); };
  if (entity_id) {
    if (!canAccessEntity(user, entity_id)) return res.status(403).json({ error: 'Acesso negado a esta entidade' });
    add('a.entity_id = ?', entity_id);
  } else if (!isStaff(user)) {
    // fora da equipe: apenas as empresas do usuario
    add('a.entity_id::text = ANY(?::text[])', entityIdsOf(user));
  }
  // perfil Usuário: só os equipamentos dos locais que atende (e os que estão com ele)
  if (locaisPermitidos(user) !== null) {
    params.push(locaisPermitidos(user), user.id);
    conds.push(`(a.location_id = ANY($${params.length - 1}::bigint[]) OR a.responsible_user_id = $${params.length})`);
  }
  if (type) add('a.type = ?', type);
  // usuário comum (sem dar baixa nem cuidar do inventário) não vê o estoque: só o que está em uso
  if (!has(user, 'stock.withdraw') && !has(user, 'inventory.manage')) conds.push("a.status NOT IN ('STOCK','READY','ORDERED')");
  if (status) add('a.status = ?', status);
  if (req.query.location_id && /^\d+$/.test(req.query.location_id)) add('a.location_id = ?', req.query.location_id);
  // itens que ficam com uma pessoa (usuário cadastrado ou só o nome)
  if (req.query.responsible_user_id && /^\d+$/.test(req.query.responsible_user_id)) add('a.responsible_user_id = ?', req.query.responsible_user_id);
  // (09/12/2026) uma pessoa do setor: os itens da conta do setor que ficam com ela
  if (req.query.pessoa_setor && req.query.responsible_user_id) add('lower(a.dono_nome) = lower(?)', String(req.query.pessoa_setor));
  if (req.query.dono_nome) { add('a.dono_nome = ?', String(req.query.dono_nome)); conds.push('a.responsible_user_id IS NULL'); }
  // sem local e sem pessoa (para arrumar)
  if (req.query.completar === '1') conds.push(COMPLETAR('a')); // (28/12/2026) chegou por uma entrega sem a etiqueta ou sem o modelo
  if (req.query.sem_local === '1') conds.push('a.location_id IS NULL AND a.responsible_user_id IS NULL AND a.dono_nome IS NULL');
  if (q) {
    const like = `%${q}%`;
    params.push(like, like, like, like);
    conds.push(`(a.name ILIKE $${params.length-3} OR a.asset_tag ILIKE $${params.length-2} OR a.etiqueta_empresa ILIKE $${params.length-2} OR a.serial_number ILIKE $${params.length-1} OR a.model ILIKE $${params.length} OR a.anydesk_id ILIKE $${params.length})`);
  }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const lim = Math.min(parseInt(limit,10)||100, 500);
  const { rows } = await query(
    `SELECT a.*, e.name AS entity_name, CASE WHEN u.id IS NOT NULL AND a.dono_nome IS NOT NULL THEN a.dono_nome || ' · ' || u.name ELSE COALESCE(u.name, a.dono_nome) END AS responsible_name, COALESCE(a.dono_telefone, u.phone) AS dono_contato, lo.name AS location_name, ${COMPLETAR('a')} AS completar,
            (SELECT count(*) FROM asset_photos ap WHERE ap.asset_id=a.id)::int AS photos_count,
            COALESCE(
              a.primary_photo_id,
              (SELECT ap.id FROM asset_photos ap WHERE ap.asset_id=a.id ORDER BY ap.is_primary DESC, ap.created_at ASC LIMIT 1)
            ) AS display_photo_id,
            ag.status AS agent_status, ag.last_seen_at AS agent_last_seen, pd.pedido_status, pd.pedido_ticket_id, mt.manut_id, mt.manut_status, mv.manut_vezes
     FROM assets a
     JOIN entities e ON e.id=a.entity_id
     LEFT JOIN users u ON u.id=a.responsible_user_id
     LEFT JOIN agents ag ON ag.asset_id=a.id
     LEFT JOIN locations lo ON lo.id=a.location_id
     ${PEDIDO_DO_ITEM}
     ${where}
     ORDER BY a.updated_at DESC LIMIT ${lim}`, params);
  res.json(rows.map((a) => limpar(a, user)));
});

// Detalhe do ativo
router.get('/assets/:id', requireInv, async (req, res) => {
  const { rows } = await query(
    `SELECT a.*, e.name AS entity_name, CASE WHEN u.id IS NOT NULL AND a.dono_nome IS NOT NULL THEN a.dono_nome || ' · ' || u.name ELSE COALESCE(u.name, a.dono_nome) END AS responsible_name, COALESCE(a.dono_telefone, u.phone) AS dono_contato, lo.name AS location_name, ${COMPLETAR('a')} AS completar, pd.pedido_status, pd.pedido_ticket_id, mt.manut_id, mt.manut_status, mv.manut_vezes
     FROM assets a
     LEFT JOIN entities e ON e.id=a.entity_id
     LEFT JOIN users u ON u.id=a.responsible_user_id
     LEFT JOIN locations lo ON lo.id=a.location_id
     ${PEDIDO_DO_ITEM}
     WHERE a.id=$1`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  const asset = rows[0];
  // item do Estoque da ORCIM (sem empresa): só a equipe da ORCIM que cuida do inventário
  if (asset.entity_id === null && !(entityIdsOf(req.user) === null && has(req.user, 'inventory.manage'))) return res.status(403).json({ error: 'Acesso negado' });
  if (!canAccessEntity(req.user, asset.entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  // hardware
  const [details, mem, storage, gpu, net, software, photos, history, agent, tickets, maints, movs, entregues] = await Promise.all([
    query('SELECT * FROM computer_details WHERE asset_id=$1', [asset.id]),
    query('SELECT * FROM computer_memory WHERE asset_id=$1 ORDER BY slot', [asset.id]),
    query('SELECT * FROM computer_storage WHERE asset_id=$1', [asset.id]),
    query('SELECT * FROM computer_gpu WHERE asset_id=$1', [asset.id]),
    query('SELECT * FROM computer_network_interfaces WHERE asset_id=$1', [asset.id]),
    query('SELECT * FROM computer_software WHERE asset_id=$1 ORDER BY name', [asset.id]),
    query('SELECT ap.*, u.name AS uploaded_by_name FROM asset_photos ap LEFT JOIN users u ON u.id=ap.uploaded_by WHERE ap.asset_id=$1 ORDER BY ap.is_primary DESC, ap.created_at ASC', [asset.id]),
    query('SELECT h.*, u.name AS user_name FROM asset_history h LEFT JOIN users u ON u.id=h.user_id WHERE h.asset_id=$1 ORDER BY h.created_at DESC LIMIT 100', [asset.id]),
    query('SELECT * FROM agents WHERE asset_id=$1', [asset.id]),
    (() => { const sc = scopeConditions(req.user, 2); return query(`SELECT t.id, ('#' || t.id) AS number, t.title, t.status, t.priority FROM tickets t WHERE t.asset_id=$1${sc.sql ? ` AND ${sc.sql}` : ''} ORDER BY t.updated_at DESC LIMIT 20`, [asset.id, ...sc.params]); })(),
    query(`SELECT m.*, u.name AS created_by_name
           FROM asset_maintenances m
           LEFT JOIN users u ON u.id=m.created_by
           WHERE m.asset_id=$1
           ORDER BY m.performed_at DESC, m.created_at DESC`, [asset.id]),
    movimentacoes(asset.id),
    entregas.doItem(asset.id, req.user), // (23/12/2026) fotos, etiqueta e quem recebeu
  ]);
  res.json({
    ...limpar(asset, req.user),
    computer: details.rows[0] || null,
    memory: mem.rows,
    storage: storage.rows,
    gpu: gpu.rows,
    network: net.rows.map((n) => semRede(n, req.user)),
    software: software.rows,
    photos: photos.rows,
    entregas: entregues,
    history: mascararHistorico(history.rows, req.user),
    movements: movs.map((m) => (vePreco(req.user) ? m : { ...m, price: undefined })),
    agent: semRede(agent.rows[0], req.user) || null,
    tickets: tickets.rows,
    maintenances: maints.rows,
  });
});

// Movimentações de estoque do equipamento (log)
async function movimentacoes(assetId) {
  const { rows } = await query(
    `SELECT m.*, u.name AS user_name, lf.name AS from_location_name, lt.name AS to_location_name,
            ef.name AS from_entity_name, et.name AS to_entity_name
     FROM stock_movements m
     LEFT JOIN users u ON u.id = m.user_id
     LEFT JOIN locations lf ON lf.id = m.from_location_id LEFT JOIN locations lt ON lt.id = m.to_location_id
     LEFT JOIN entities ef ON ef.id = m.from_entity_id LEFT JOIN entities et ON et.id = m.to_entity_id
     WHERE m.asset_id = $1 ORDER BY m.created_at DESC LIMIT 200`, [assetId]);
  return rows;
}

// Preço no histórico: só para quem pode ver
function mascararHistorico(rows, user) {
  const segredo = vePreco(user); const rede = veRede(user);
  if (segredo && rede) return rows;
  const tapa = (h) => ({ ...h, old_value: h.old_value ? '•••' : '', new_value: h.new_value ? '•••' : '' });
  return rows.map((h) => ((h.field === 'price' && !segredo) || (CAMPOS_REDE.includes(h.field) && !rede) ? tapa(h) : h));
}

// Criar ativo
router.post('/assets', requireInv, async (req, res) => {
  const user = req.user;
  const { entity_id, asset_tag, name, type, status, manufacturer, model, serial_number, description, location, department, responsible_user_id, purchase_date, warranty_expiration, next_maintenance_date, next_maintenance_notes, notes, mac_address, memory_info, hd_info, cpu_info, os_info, license_info, ip_address, webcam, eth_port, toner, cilindro, location_id, anydesk_id } = req.body || {};
  let entId = entity_id;
  if (!isStaff(user) && !(entId && canAccessEntity(user, entId))) entId = user.entity_id;
  if (!entId) return res.status(422).json({ error: 'Entidade é obrigatória' });
  if (!canAccessEntity(user, entId)) return res.status(403).json({ error: 'Acesso negado a esta entidade' });
  if (!name) return res.status(422).json({ error: 'Nome do ativo é obrigatório' });
  if (next_maintenance_date && !(next_maintenance_notes && String(next_maintenance_notes).trim())) {
    return res.status(422).json({ error: 'Informe o que será feito na próxima manutenção (obrigatório com a data)' });
  }
  const t = String(type || 'OTHER');
  if (!InvCat.existe(t)) return res.status(422).json({ error: 'Categoria inválida' });
  const st = String(status || 'OPERATING');
  if (!ESTADOS.includes(st)) return res.status(422).json({ error: 'Estado inválido' });
  if (location_id && !(await localDaEmpresa(location_id, entId))) return res.status(422).json({ error: 'Esse local não é da empresa escolhida.' });
  const b = req.body || {};
  const informou = (k) => b[k] !== undefined && b[k] !== null && b[k] !== '';
  if (['anydesk_password', 'master_user', 'master_password'].some(informou) && !veSegredos(user)) return res.status(403).json({ error: 'Seu perfil não pode informar senhas.' });
  if (informou('price') && !vePreco(user)) return res.status(403).json({ error: 'Só o Administrador Mestre informa preço.' });
  if (!precoValido(b.price)) return res.status(422).json({ error: 'Preço inválido.' });
  const ctl = lerControle(b, null);
  if (ctl.erro) return res.status(422).json({ error: ctl.erro });
  const dono = await lerDono(b, null);
  if (dono.erro) return res.status(422).json({ error: dono.erro });
  if (!location_id && !dono.uid && !dono.nome) return res.status(422).json({ error: 'Diga onde o item fica: num local ou com uma pessoa.' });
  const donoTel = String(b.dono_telefone || '').trim().slice(0, 40) || null;
  const tag = etiquetaLimpa(asset_tag);
  const tagEmp = etiquetaLimpa(b.etiqueta_empresa);
  const repetida = await etiquetaRepetida({ tag, tagEmp, entId });
  if (repetida) return res.status(409).json({ error: repetida });
  try {
    const { rows } = await query(
      `INSERT INTO assets (entity_id, asset_tag, name, type, status, manufacturer, model, serial_number, description, location, department, responsible_user_id, purchase_date, warranty_expiration, next_maintenance_date, next_maintenance_notes, notes, mac_address, memory_info, hd_info, cpu_info, os_info, license_info, ip_address, webcam, eth_port, toner, cilindro, created_by,
                           location_id, price, anydesk_id, anydesk_password_enc, master_user_enc, master_password_enc, dono_nome)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36) RETURNING *`,
      [entId, tag, name, t, st, manufacturer||null, model||null, serial_number||null, description||null, location||null, department||null, dono.uid, purchase_date||null, warranty_expiration||null, next_maintenance_date||null, next_maintenance_notes||null, notes||null, mac_address||null, memory_info||null, hd_info||null, cpu_info||null, os_info||null, license_info||null, ip_address||null,
       webcam === true || webcam === false ? webcam : null,
       eth_port === true || eth_port === false ? eth_port : null,
       toner||null, cilindro||null, user.id,
       location_id||null, b.price === '' || b.price == null ? null : Number(b.price), anydesk_id||null,
       cifrar(b.anydesk_password), cifrar(b.master_user), cifrar(b.master_password), dono.nome]);
    if (ctl.controle !== 'unidade' || ctl.quantidade !== 1) {
      const up = await query('UPDATE assets SET controle = $2, quantity = $3 WHERE id = $1 RETURNING *', [rows[0].id, ctl.controle, ctl.quantidade]);
      rows[0] = up.rows[0];
    }
    if (donoTel) rows[0] = (await query('UPDATE assets SET dono_telefone = $2 WHERE id = $1 RETURNING *', [rows[0].id, donoTel])).rows[0];
    if (tagEmp) rows[0] = (await query('UPDATE assets SET etiqueta_empresa = $2 WHERE id = $1 RETURNING *', [rows[0].id, tagEmp])).rows[0];
    // compra: fornecedor e nota fiscal
    const compra = (v) => String(v ?? '').trim().slice(0, 120) || null;
    if (compra(b.fornecedor) || compra(b.nota_fiscal)) rows[0] = (await query('UPDATE assets SET fornecedor = $2, nota_fiscal = $3 WHERE id = $1 RETURNING *', [rows[0].id, compra(b.fornecedor), compra(b.nota_fiscal)])).rows[0];
    await query(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetCreated','name',$3)`, [rows[0].id, user.id, name]);
    if (st === 'STOCK') {
      await query(`INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, price, note, quantity)
                   VALUES ($1,'entry',$2,$3,$4,$5,'Cadastrado no estoque',$6)`, [rows[0].id, user.id, entId, location_id||null, rows[0].price, ctl.quantidade]);
    }
    res.status(201).json(limpar(rows[0], user));
  } catch (e) {
    if (String(e.message).includes('duplicate key') || String(e.message).includes('asset_tag')) return res.status(409).json({ error: 'Patrimônio já cadastrado' });
    res.status(400).json({ error: 'Erro ao criar ativo', details: e.message });
  }
});

// Controle do item: 'unidade' (com etiqueta, um registro por equipamento) ou 'quantidade' (sem etiqueta, contado junto)
function lerControle(b, atual) {
  const controle = b.controle !== undefined ? (b.controle === 'quantidade' ? 'quantidade' : 'unidade') : (atual ? atual.controle : 'unidade');
  let quantidade = atual ? atual.quantity : 1;
  if (b.quantity !== undefined && b.quantity !== null && b.quantity !== '') quantidade = parseInt(b.quantity, 10);
  if (controle === 'unidade') quantidade = 1;
  if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade > 100000) return { erro: 'Quantidade inválida.' };
  return { controle, quantidade };
}

// Atualizar ativo
router.patch('/assets/:id', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  const asset = rows[0];
  if (!canAccessEntity(req.user, asset.entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const b = req.body || {};
  if (b.status !== undefined && !ESTADOS.includes(String(b.status))) return res.status(422).json({ error: 'Estado inválido' });
  if (b.type !== undefined && !InvCat.existe(String(b.type))) return res.status(422).json({ error: 'Categoria inválida' });
  const segredos = ['anydesk_password', 'master_user', 'master_password'].filter((k) => b[k] !== undefined);
  if (segredos.length && !veSegredos(req.user)) return res.status(403).json({ error: 'Seu perfil não pode mudar senhas.' });
  if (b.price !== undefined && !vePreco(req.user)) return res.status(403).json({ error: 'Só o Administrador Mestre muda preço.' });
  if (!vePreco(req.user)) delete b.preco_proprio; // quem recebe o item sem ver o preço não mexe em como ele é calculado
  if (!precoValido(b.price)) return res.status(422).json({ error: 'Preço inválido.' });
  const entDestino = b.entity_id !== undefined ? b.entity_id : asset.entity_id;
  const locDestino = b.location_id !== undefined ? b.location_id : (String(entDestino) !== String(asset.entity_id) ? null : asset.location_id);
  if (locDestino && !(await localDaEmpresa(locDestino, entDestino))) return res.status(422).json({ error: 'Esse local não é da empresa do equipamento.' });
  // transferir (de posto para posto, de pessoa para pessoa, entre posto e pessoa ou de empresa) é só da equipe da ORCIM
  if (!has(req.user, 'stock.transfer')) {
    const donoDepois = (b.responsible_user_id !== undefined || b.dono_nome !== undefined) ? await lerDono(b, asset) : { uid: asset.responsible_user_id, nome: asset.dono_nome };
    const outroLocal = !!asset.location_id && String(locDestino || '') !== String(asset.location_id);
    const tinhaDono = !!(asset.responsible_user_id || asset.dono_nome);
    const outraPessoa = tinhaDono && ondeFica(null, donoDepois.uid, donoDepois.nome) !== ondeFica(null, asset.responsible_user_id, asset.dono_nome);
    if (outroLocal || outraPessoa || String(entDestino) !== String(asset.entity_id)) {
      return res.status(403).json({ error: 'Só a equipe da ORCIM transfere itens entre locais ou entre pessoas.' });
    }
  }
  // (28/12/2026) foi para outro local e a tela não disse com quem fica: quem estava com ele era do local de antes
  if (asset.location_id && String(locDestino || '') !== String(asset.location_id) && b.responsible_user_id === undefined && b.dono_nome === undefined && (asset.responsible_user_id || asset.dono_nome)) { b.responsible_user_id = null; b.dono_nome = null; b.dono_telefone = null; }
  // o item fica num local, com uma pessoa, ou com a pessoa no local (só cobra quando a mudança mexe em onde ele fica)
  if (entDestino && (b.location_id !== undefined || b.responsible_user_id !== undefined || b.dono_nome !== undefined)) {
    const donoFim = (b.responsible_user_id !== undefined || b.dono_nome !== undefined) ? await lerDono(b, asset) : { uid: asset.responsible_user_id, nome: asset.dono_nome };
    if (!donoFim.erro && !locDestino && !donoFim.uid && !donoFim.nome) return res.status(422).json({ error: 'Diga onde o item fica: num local ou com uma pessoa.' });
  }
  // etiquetas: maiúsculas e sem repetir
  if (b.asset_tag !== undefined) b.asset_tag = etiquetaLimpa(b.asset_tag);
  if (b.etiqueta_empresa !== undefined) b.etiqueta_empresa = etiquetaLimpa(b.etiqueta_empresa);
  if (b.asset_tag !== undefined || b.etiqueta_empresa !== undefined || String(entDestino) !== String(asset.entity_id)) {
    const repetida = await etiquetaRepetida({ tag: b.asset_tag || null, tagEmp: b.etiqueta_empresa !== undefined ? b.etiqueta_empresa : etiquetaLimpa(asset.etiqueta_empresa), entId: entDestino, id: asset.id });
    if (repetida) return res.status(409).json({ error: repetida });
  }
  const fields = ['name','asset_tag','etiqueta_empresa','fornecedor','nota_fiscal','type','status','manufacturer','model','serial_number','description','location','department','purchase_date','warranty_expiration','next_maintenance_date','next_maintenance_notes','notes','mac_address','memory_info','hd_info','cpu_info','os_info','license_info','ip_address','webcam','eth_port','toner','cilindro','price','anydesk_id','dono_telefone'];
  const params = [req.params.id];
  const sets = [];
  const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
  // preserva boolean false (nao vira null)
  for (const f of fields) if (req.body[f] !== undefined) add(f, req.body[f] === false ? false : (req.body[f] || null));
  // (14/12/2026) a unidade tem o preço dela (Recebido na ORCIM com valores diferentes): o pedido não regrava
  if (b.preco_proprio !== undefined) add('preco_proprio', !!b.preco_proprio);
  // controle por unidade / quantidade (0 é válido: esgotado)
  if (b.controle !== undefined || b.quantity !== undefined) {
    const ctl = lerControle(b, asset);
    if (ctl.erro) return res.status(422).json({ error: ctl.erro });
    if (ctl.controle !== asset.controle) add('controle', ctl.controle);
    if (ctl.quantidade !== asset.quantity) {
      add('quantity', ctl.quantidade);
      await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','quantity',$3,$4)`,
        [asset.id, req.user.id, String(asset.quantity), String(ctl.quantidade)]);
    }
  }
  const effDate = req.body.next_maintenance_date !== undefined ? req.body.next_maintenance_date : asset.next_maintenance_date;
  const effNotes = req.body.next_maintenance_notes !== undefined ? req.body.next_maintenance_notes : asset.next_maintenance_notes;
  if (effDate && !(effNotes && String(effNotes).trim())) {
    return res.status(422).json({ error: 'Informe o que será feito na próxima manutenção (obrigatório com a data)' });
  }
  if (req.body.next_maintenance_date !== undefined
      && String(asset.next_maintenance_date || '') !== String(req.body.next_maintenance_date || '')) {
    add('maintenance_alert_notified_date', null);
  }
  // transferência de entidade
  if (req.body.entity_id !== undefined && String(req.body.entity_id) !== String(asset.entity_id)) {
    if (!canAccessEntity(req.user, req.body.entity_id)) return res.status(403).json({ error: 'Acesso negado à nova entidade' });
    add('entity_id', req.body.entity_id);
    await query(`INSERT INTO asset_customer_history (asset_id, old_entity_id, new_entity_id, user_id, reason) VALUES ($1,$2,$3,$4,$5)`, [asset.id, asset.entity_id, req.body.entity_id, req.user.id, req.body.transfer_reason||null]);
    await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetTransferred','entity_id',$3,$4)`, [asset.id, req.user.id, asset.entity_id, req.body.entity_id]);
  }
  // local (posto): guarda o id e registra o nome no histórico
  if (String(locDestino || '') !== String(asset.location_id || '')) {
    add('location_id', locDestino || null);
    const nomes = await query('SELECT id, name FROM locations WHERE id = ANY($1::bigint[])', [[asset.location_id, locDestino].filter(Boolean)]);
    const nome = (id) => (nomes.rows.find((r) => String(r.id) === String(id)) || {}).name || '';
    await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','location_id',$3,$4)`, [asset.id, req.user.id, nome(asset.location_id), nome(locDestino)]);
  }
  // dono (usuário cadastrado ou só o nome): guarda um ou outro e registra o nome no histórico
  if (b.responsible_user_id !== undefined || b.dono_nome !== undefined) {
    const dono = await lerDono(b, asset);
    if (dono.erro) return res.status(422).json({ error: dono.erro });
    if (String(dono.uid || '') !== String(asset.responsible_user_id || '') || String(dono.nome || '') !== String(asset.dono_nome || '')) {
      add('responsible_user_id', dono.uid); add('dono_nome', dono.nome);
      const antes = asset.responsible_user_id ? (await query('SELECT name FROM users WHERE id = $1', [asset.responsible_user_id])).rows[0]?.name : asset.dono_nome;
      await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','dono',$3,$4)`, [asset.id, req.user.id, antes || '', dono.mostra || '']);
    }
  }
  // senhas: guarda criptografado; no histórico só "alterada" ou "apagada"
  const COLUNA = { anydesk_password: 'anydesk_password_enc', master_user: 'master_user_enc', master_password: 'master_password_enc' };
  for (const k of segredos) {
    add(COLUNA[k], cifrar(b[k]));
    await query(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'SecretChanged',$3,$4)`, [asset.id, req.user.id, k, b[k] ? 'alterada' : 'apagada']);
  }
  if (!sets.length) return res.status(422).json({ error: 'Nenhum campo para atualizar' });
  // registra histórico de mudanças
  for (const f of fields) if (req.body[f] !== undefined && String(req.body[f]||'') !== String(asset[f]||'')) {
    await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated',$3,$4,$5)`, [asset.id, req.user.id, f, String(asset[f]||''), String(req.body[f]||'')]);
  }
  // entrou no estoque: registra a entrada
  if (b.status === 'STOCK' && asset.status !== 'STOCK') {
    await query(`INSERT INTO stock_movements (asset_id, kind, user_id, from_entity_id, to_entity_id, from_location_id, to_location_id, price, note)
                 VALUES ($1,'entry',$2,$3,$4,$5,$6,$7,'Colocado no estoque')`,
      [asset.id, req.user.id, asset.entity_id, entDestino, asset.location_id, locDestino || null, b.price !== undefined ? (b.price === '' ? null : b.price) : asset.price]);
  }
  const { rows: updated } = await query(`UPDATE assets SET ${sets.join(', ')} WHERE id=$1 RETURNING *`, params);
  res.json(limpar(updated[0], req.user));
});

// (15/12/2026) Pilha (item contado por quantidade): muda o estado ou o lugar de SÓ ALGUMAS unidades.
//   { unidades, status?, location_id?, entity_id?, responsible_user_id?, dono_nome?, pessoa_setor?, dono_telefone? }
//   (28/12/2026) a pessoa não tira o item do local: o que não vier fica como está. Ir para outro local tira da pessoa
//   As unidades saem da pilha e somam numa pilha igual que já esteja nesse estado e lugar; se não houver, viram um registro novo
//   com o mesmo cadastro. Todas as unidades: a pilha muda inteira (ou soma toda na igual e a de origem fica zerada).
router.post('/assets/:id/separar', requireInv, async (req, res) => {
  const b = req.body || {};
  const asset = (await query(`SELECT a.*, l.name AS location_name, u.name AS responsible_name FROM assets a
    LEFT JOIN locations l ON l.id = a.location_id LEFT JOIN users u ON u.id = a.responsible_user_id WHERE a.id = $1`, [req.params.id])).rows[0];
  if (!asset) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, asset.entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  if (asset.controle !== 'quantidade') return res.status(422).json({ error: 'Só itens contados por quantidade se separam.' });
  if (asset.entity_id === null) return res.status(422).json({ error: 'Itens do Estoque da ORCIM mudam pela tela da ORCIM.' });
  const total = Number(asset.quantity) || 0;
  const n = parseInt(b.unidades, 10);
  if (!Number.isInteger(n) || n < 1 || n > total) return res.status(422).json({ error: total ? `Escolha de 1 a ${total} unidades.` : 'Essa pilha está zerada.' });
  const status = b.status !== undefined ? String(b.status) : asset.status;
  if (!ESTADOS.includes(status)) return res.status(422).json({ error: 'Estado inválido' });
  // onde ficam: num local (a empresa vem do local) ou com uma pessoa
  let loc = b.location_id !== undefined ? (b.location_id || null) : asset.location_id;
  let ent = asset.entity_id;
  if (b.location_id !== undefined && loc) {
    const l = (await query('SELECT id, entity_id FROM locations WHERE id = $1', [loc])).rows[0];
    if (!l) return res.status(422).json({ error: 'Local não encontrado.' });
    ent = l.entity_id;
  } else if (b.entity_id !== undefined && b.entity_id) ent = b.entity_id;
  if (String(ent) !== String(asset.entity_id) && !canAccessEntity(req.user, ent)) return res.status(403).json({ error: 'Você não pode mandar itens para essa empresa.' });
  if (loc && !(await localDaEmpresa(loc, ent))) return res.status(422).json({ error: 'Esse local não é da empresa do equipamento.' });
  const mexeDono = b.responsible_user_id !== undefined || b.dono_nome !== undefined;
  let dono = { uid: asset.responsible_user_id, nome: asset.dono_nome };
  if (mexeDono) { dono = await lerDono(b, asset); if (dono.erro) return res.status(422).json({ error: dono.erro }); }
  else if (asset.location_id && String(loc || '') !== String(asset.location_id)) dono = { uid: null, nome: null }; // foi para outro local: deixa de ter dono
  if (!loc && !dono.uid && !dono.nome) return res.status(422).json({ error: 'Diga onde as unidades ficam: num local ou com uma pessoa.' });
  const tel = b.dono_telefone !== undefined ? (String(b.dono_telefone || '').trim().slice(0, 40) || null) : (dono.uid || dono.nome ? asset.dono_telefone : null);
  const nota = String(b.note || '').trim().slice(0, 300);
  const mudaLugar = ondeFica(loc, dono.uid, dono.nome) !== ondeFica(asset.location_id, asset.responsible_user_id, asset.dono_nome) || String(ent) !== String(asset.entity_id);
  if (mudaLugar && !has(req.user, 'stock.transfer')) return res.status(403).json({ error: 'Só a equipe da ORCIM transfere itens entre locais ou entre pessoas.' });
  if (status === asset.status && !mudaLugar) return res.status(422).json({ error: 'Diga o que muda nessas unidades: o estado ou onde ficam.' });
  // textos do histórico
  const nomesLoc = (await query('SELECT id, name FROM locations WHERE id = ANY($1::bigint[])', [[asset.location_id, loc].filter(Boolean)])).rows;
  const nomeLoc = (id) => (nomesLoc.find((r) => String(r.id) === String(id)) || {}).name || '';
  const nomeDono = dono.uid ? ((await query('SELECT name FROM users WHERE id = $1', [dono.uid])).rows[0] || {}).name : null;
  const EST = { OPERATING: 'Operando', REPAIR: 'Em conserto', BROKEN: 'Estragado', ORDERED: 'A caminho', READY: 'Pronto para entrega', STOCK: 'No estoque', DISPOSED: 'Descartado', LOST: 'Extraviado' };
  const lugar = (l, conta, nm) => [l ? nomeLoc(l) : '', conta || nm ? `com ${[conta, nm].filter(Boolean).join(' · ')}` : ''].filter(Boolean).join(', ') || '—';
  const lugarAntes = lugar(asset.location_id, asset.responsible_name, asset.dono_nome);
  const lugarDepois = lugar(loc, nomeDono, dono.nome);
  const de = `${EST[asset.status] || asset.status} · ${lugarAntes}`;
  const para = `${EST[status] || status} · ${lugarDepois}`;
  try {
    const out = await withTransaction(async (q) => {
      const cur = (await q('SELECT * FROM assets WHERE id = $1 FOR UPDATE', [asset.id])).rows[0];
      if (!cur || Number(cur.quantity) < n) throw Object.assign(new Error(`A pilha tem ${cur ? cur.quantity : 0} agora. Escolha menos unidades.`), { status: 409 });
      const todas = Number(cur.quantity) === n;
      // pilha igual nesse estado e lugar: as unidades somam nela
      const igual = (await q(`SELECT * FROM assets WHERE id <> $1 AND controle = 'quantidade' AND COALESCE(asset_tag, '') = '' AND COALESCE(etiqueta_empresa, '') = ''
          AND entity_id IS NOT DISTINCT FROM $2 AND location_id IS NOT DISTINCT FROM $3 AND responsible_user_id IS NOT DISTINCT FROM $4
          AND lower(COALESCE(dono_nome, '')) = lower(COALESCE($5::text, '')) AND upper(name) = upper($6) AND type = $7 AND status = $8
        ORDER BY id LIMIT 1 FOR UPDATE`, [cur.id, ent, loc, dono.uid, dono.nome, cur.name, cur.type, status])).rows[0];
      let destino; let novo = false;
      const hist = (id, field, velho, novoTxt, acao = 'AssetSplit') => q(
        `INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,$3,$4,$5,$6)`, [id, req.user.id, acao, field, velho, novoTxt]);
      if (igual) {
        await q(`UPDATE assets SET price = CASE WHEN $3::numeric IS NULL THEN price WHEN price IS NULL OR quantity = 0 THEN $3::numeric
                   ELSE round((price * quantity + $3::numeric * $2) / (quantity + $2), 2) END, quantity = quantity + $2, updated_at = now() WHERE id = $1`, [igual.id, n, cur.price]);
        await hist(igual.id, 'quantity', String(igual.quantity), `${Number(igual.quantity) + n}: chegaram ${n} un (${de})`);
        if (todas) {
          // a pilha toda somou na igual: a de origem fica zerada (fora do inventário), com a anotação
          await q(`UPDATE assets SET quantity = 0, status = 'DISPOSED', updated_at = now(), notes = concat_ws(' · ', notes, $2::text) WHERE id = $1`, [cur.id, `Somado à pilha igual (${para})`]);
          await hist(cur.id, 'quantity', String(cur.quantity), `0: as ${n} un foram somadas à pilha igual (${para})`);
        } else {
          await q('UPDATE assets SET quantity = quantity - $2, updated_at = now() WHERE id = $1', [cur.id, n]);
          await hist(cur.id, 'quantity', String(cur.quantity), `${Number(cur.quantity) - n}: ${n} un foram para ${para}`);
        }
        destino = igual.id;
      } else if (todas) {
        // não há pilha igual: a pilha muda inteira
        await q(`UPDATE assets SET status = $2, entity_id = $3, location_id = $4, responsible_user_id = $5, dono_nome = $6, dono_telefone = $7, updated_at = now() WHERE id = $1`,
          [cur.id, status, ent, loc, dono.uid, dono.nome, tel]);
        if (status !== cur.status) await hist(cur.id, 'status', cur.status, status, 'AssetUpdated');
        if (mudaLugar) await hist(cur.id, 'location_id', lugarAntes, lugarDepois, 'AssetUpdated');
        destino = cur.id;
      } else {
        // registro novo com o mesmo cadastro; muda só o estado e o lugar
        const cols = COPIA_PILHA.join(', ');
        destino = (await q(`INSERT INTO assets (${cols}, quantity, status, entity_id, location_id, responsible_user_id, dono_nome, dono_telefone, created_by)
          SELECT ${cols}, $2, $3, $4, $5, $6, $7, $8, $9 FROM assets WHERE id = $1 RETURNING id`, [cur.id, n, status, ent, loc, dono.uid, dono.nome, tel, req.user.id])).rows[0].id;
        novo = true;
        await q('UPDATE assets SET quantity = quantity - $2, updated_at = now() WHERE id = $1', [cur.id, n]);
        await hist(cur.id, 'quantity', String(cur.quantity), `${Number(cur.quantity) - n}: ${n} un foram para ${para}`);
        await hist(destino, 'quantity', '', `${n} un separadas da pilha de ${cur.quantity} (${de})`);
      }
      // mudou de empresa ou de lugar: fica nas movimentações; entrou no estoque: registra a entrada
      if (String(ent) !== String(cur.entity_id)) {
        await q('INSERT INTO asset_customer_history (asset_id, old_entity_id, new_entity_id, user_id, reason) VALUES ($1,$2,$3,$4,$5)', [destino, cur.entity_id, ent, req.user.id, `${n} un`]);
      }
      const valor = cur.price === null || cur.price === undefined ? null : Number(cur.price) * n;
      if (mudaLugar) {
        await q(`INSERT INTO stock_movements (asset_id, kind, user_id, from_entity_id, to_entity_id, from_location_id, to_location_id, price, note, quantity)
                 VALUES ($1,'transfer',$2,$3,$4,$5,$6,$7,$8,$9)`, [destino, req.user.id, cur.entity_id, ent, cur.location_id, loc, valor, `${lugarAntes} → ${lugarDepois}${nota ? ` — ${nota}` : ''}`, n]);
      }
      if (status === 'STOCK' && cur.status !== 'STOCK') {
        await q(`INSERT INTO stock_movements (asset_id, kind, user_id, from_entity_id, to_entity_id, from_location_id, to_location_id, price, note, quantity)
                 VALUES ($1,'entry',$2,$3,$4,$5,$6,$7,'Colocado no estoque',$8)`, [destino, req.user.id, cur.entity_id, ent, cur.location_id, loc, valor, n]);
      }
      const resto = (await q('SELECT quantity FROM assets WHERE id = $1', [cur.id])).rows[0];
      return { ok: true, unidades: n, origem: { id: String(cur.id), quantity: Number(resto.quantity) }, destino: { id: String(destino), novo, somou: !!igual } };
    });
    res.json(out);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});

// Excluir ativo
router.delete('/assets/:id', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  await query('DELETE FROM assets WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// ------------------- FOTOS -------------------

router.post('/assets/:id/photos', requireInv, assetPhotoUpload.single('photo'), async (req, res) => {
  const assetId = req.params.id;
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [assetId]);
  if (!rows.length) { regrasArquivo.apagarGravados([req.file].filter(Boolean)); return res.status(404).json({ error: 'Ativo não encontrado' }); }
  if (!canAccessEntity(req.user, rows[0].entity_id)) { regrasArquivo.apagarGravados([req.file].filter(Boolean)); return res.status(403).json({ error: 'Acesso negado' }); }
  if (!req.file) return res.status(422).json({ error: 'Envie uma foto' });
  const ruim = regrasArquivo.conferirGravados([req.file]);
  if (ruim) return res.status(422).json({ error: ruim });
  const caption = req.body.caption || null;
  const isPrimary = req.body.is_primary === 'true' || req.body.is_primary === true;
  if (isPrimary) await query('UPDATE asset_photos SET is_primary=false WHERE asset_id=$1', [assetId]);
  const storagePath = path.join('uploads','assets',String(assetId), req.file.filename).replace(/\\/g,'/');
  const { rows: photo } = await query(
    `INSERT INTO asset_photos (asset_id, file_name, storage_path, mime_type, file_size, caption, is_primary, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [assetId, req.file.originalname, storagePath, req.file.mimetype, req.file.size, caption, isPrimary, req.user.id]);
  if (isPrimary) await query('UPDATE assets SET primary_photo_id=$1 WHERE id=$2', [photo[0].id, assetId]);
  await query(`INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'PhotoAdded','photo',$3)`, [assetId, req.user.id, caption||req.file.originalname]);
  res.status(201).json(photo[0]);
});

router.get('/assets/:id/photos', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { rows: photos } = await query('SELECT ap.*, u.name AS uploaded_by_name FROM asset_photos ap LEFT JOIN users u ON u.id=ap.uploaded_by WHERE ap.asset_id=$1 ORDER BY ap.is_primary DESC, ap.created_at ASC', [req.params.id]);
  res.json(photos);
});

router.delete('/assets/:assetId/photos/:photoId', requireInv, async (req, res) => {
  const { rows } = await query('SELECT a.* FROM assets a JOIN asset_photos ap ON ap.asset_id=a.id WHERE ap.id=$1 AND ap.asset_id=$2', [req.params.photoId, req.params.assetId]);
  if (!rows.length) return res.status(404).json({ error: 'Foto não encontrada' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { rows: p } = await query('SELECT * FROM asset_photos WHERE id=$1', [req.params.photoId]);
  if (!p.length) return res.status(404).json({ error: 'Foto não encontrada' });
  // (23/12/2026) a foto do comprovante faz parte do código da entrega: tirar daqui deixaria o comprovante sem conferir
  if (p[0].entrega_id) return res.status(422).json({ error: 'Esta foto é do comprovante de uma entrega e não pode ser excluída.' });
  try { fs.unlinkSync(path.join(config.uploadsDir, 'assets', String(req.params.assetId), path.basename(p[0].storage_path))); } catch {}
  await query('DELETE FROM asset_photos WHERE id=$1', [req.params.photoId]);
  await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value) VALUES ($1,$2,'PhotoRemoved','photo',$3)`, [req.params.assetId, req.user.id, p[0].caption||p[0].file_name]);
  res.json({ ok: true });
});

router.post('/assets/:assetId/photos/:photoId/primary', requireInv, async (req, res) => {
  const { rows } = await query('SELECT a.* FROM assets a JOIN asset_photos ap ON ap.asset_id=a.id WHERE ap.id=$1 AND ap.asset_id=$2', [req.params.photoId, req.params.assetId]);
  if (!rows.length) return res.status(404).json({ error: 'Foto não encontrada' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  await query('UPDATE asset_photos SET is_primary=false WHERE asset_id=$1', [req.params.assetId]);
  await query('UPDATE asset_photos SET is_primary=true WHERE id=$1', [req.params.photoId]);
  await query('UPDATE assets SET primary_photo_id=$1 WHERE id=$2', [req.params.photoId, req.params.assetId]);
  res.json({ ok: true });
});

// Servir foto com autorização (header Bearer ou ?token= — <img> nao envia header)
router.get('/assets/:assetId/photos/:photoId/file', async (req, res, next) => {
  if (!req.headers.authorization && req.query.token) {
    req.headers.authorization = 'Bearer ' + String(req.query.token);
  }
  return requireAuth(req, res, async () => {
    try {
      const { rows } = await query('SELECT a.entity_id, a.location_id, a.responsible_user_id, ap.storage_path, ap.mime_type FROM asset_photos ap JOIN assets a ON a.id=ap.asset_id WHERE ap.id=$1 AND ap.asset_id=$2', [req.params.photoId, req.params.assetId]);
      if (!rows.length) return res.status(404).json({ error: 'Foto não encontrada' });
      if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
      // (21/12/2026) a mesma regra do inventário: quem vê o inventário (ou escolhe o equipamento ao abrir chamado) e, no perfil Usuário, só do seu local
      if (!has(req.user, 'inventory.view') && !has(req.user, 'ticket.create')) return res.status(403).json({ error: 'Acesso negado' });
      const locais = locaisPermitidos(req.user);
      if (locais !== null && !locais.includes(Number(rows[0].location_id)) && String(rows[0].responsible_user_id || '') !== String(req.user.id)) return res.status(403).json({ error: 'Acesso negado' });
      const filePath = path.join(config.uploadsDir, 'assets', String(req.params.assetId), path.basename(rows[0].storage_path));
      if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Arquivo não encontrado' });
      res.type(rows[0].mime_type).sendFile(path.resolve(filePath));
    } catch (err) {
      next(err);
    }
  });
});

// ------------------- AGENTES -------------------

// Provisionamento - gera token para instalação
router.post('/agents/provision', requireInv, async (req, res) => {
  const { entity_id } = req.body || {};
  let entId = entity_id;
  if (!isStaff(req.user) && !(entId && canAccessEntity(req.user, entId))) entId = req.user.entity_id;
  if (!entId) return res.status(422).json({ error: 'Entidade é obrigatória' });
  if (!canAccessEntity(req.user, entId)) return res.status(403).json({ error: 'Acesso negado' });
  const token = `${entId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const expires = new Date(Date.now() + 24*3600*1000);
  // (21/12/2026) token_hash é obrigatório na tabela: nasce com um valor aleatório que ninguém conhece (o registro do agente troca por um de verdade)
  const reserva = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');
  await query(`INSERT INTO agent_credentials (entity_id, token_hash, provision_token_hash, provision_expires_at) VALUES ($1,$2,$3,$4)`, [entId, reserva, hash, expires]);
  res.json({ token, entity_id: entId, expires_at: expires });
});

// Listar agentes
router.get('/agents', requireInv, async (req, res) => {
  const user = req.user;
  const cond = [];
  const params = [];
  if (!isStaff(user)) {
    cond.push(`ag.entity_id::text = ANY($${params.length+1}::text[])`);
    params.push(entityIdsOf(user));
  } else if (req.query.entity_id) {
    cond.push(`ag.entity_id = $${params.length+1}`);
    params.push(req.query.entity_id);
  }
  // (21/12/2026) perfil Usuário: só os agentes dos equipamentos do seu local
  const locais = locaisPermitidos(user);
  if (locais !== null) { cond.push(`a.location_id = ANY($${params.length+1}::bigint[])`); params.push(locais); }
  const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const { rows } = await query(
    `SELECT ag.*, a.name AS asset_name, a.asset_tag, e.name AS entity_name
     FROM agents ag
     LEFT JOIN assets a ON a.id=ag.asset_id
     LEFT JOIN entities e ON e.id=ag.entity_id
     ${where}
     ORDER BY ag.last_seen_at DESC NULLS LAST`, params);
  res.json(rows.map((r) => semRede(r, user)));
});

// Agent auth middleware
async function requireAgentAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'').trim();
  if (!token) return res.status(401).json({ error: 'Token do agente não informado' });
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const { rows } = await query(
    `SELECT ac.id AS credential_id, ac.entity_id AS credential_entity_id, ag.*
     FROM agent_credentials ac
     JOIN agents ag ON ag.id=ac.agent_id
     WHERE ac.token_hash=$1 AND ac.revoked=false`, [hash]);
  if (!rows.length) return res.status(401).json({ error: 'Credencial inválida' });
  req.agent = rows[0];
  next();
}

// Registro do agente (via provision token)
router.post('/agents/register', async (req, res) => {
  const { provision_token, agent_id, machine_guid, hardware_fingerprint, hostname, ip, version } = req.body || {};
  if (!provision_token || !agent_id) return res.status(422).json({ error: 'provision_token e agent_id são obrigatórios' });
  const phash = crypto.createHash('sha256').update(provision_token).digest('hex');
  const { rows } = await query('SELECT * FROM agent_credentials WHERE provision_token_hash=$1 AND provision_expires_at > now() AND revoked=false', [phash]);
  if (!rows.length) return res.status(401).json({ error: 'Token de provisionamento inválido ou expirado' });
  const prov = rows[0];
  // verifica se agent já existe
  let agent;
  const existing = await query('SELECT * FROM agents WHERE agent_id=$1', [agent_id]);
  if (existing.rows.length) {
    agent = existing.rows[0];
    await query('UPDATE agents SET machine_guid=$1, hardware_fingerprint=$2, hostname=$3, ip=$4, version=$5, last_seen_at=now(), status=$6 WHERE id=$7',
      [machine_guid||agent.machine_guid, hardware_fingerprint||agent.hardware_fingerprint, hostname||agent.hostname, ip||agent.ip, version||agent.version, 'ONLINE', agent.id]);
  } else {
    const ins = await query(
      `INSERT INTO agents (agent_id, machine_guid, hardware_fingerprint, hostname, ip, version, status, last_seen_at, entity_id)
       VALUES ($1,$2,$3,$4,$5,$6,'ONLINE',now(),$7) RETURNING *`,
      [agent_id, machine_guid||null, hardware_fingerprint||null, hostname||null, ip||null, version||null, prov.entity_id]);
    agent = ins.rows[0];
    // cria asset automaticamente se não existir vínculo
    const assetIns = await query(
      `INSERT INTO assets (entity_id, name, type, status, last_seen_at, created_by)
       VALUES ($1,$2,'COMPUTER','OPERATING',now(),NULL) RETURNING *`,
      [prov.entity_id, hostname || `PC-${agent_id.slice(0,8)}`]);
    await query('UPDATE agents SET asset_id=$1 WHERE id=$2', [assetIns.rows[0].id, agent.id]);
    agent.asset_id = assetIns.rows[0].id;
  }
  // gera credencial permanente para o agente
  const agentToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(agentToken).digest('hex');
  await query('UPDATE agent_credentials SET token_hash=$1, agent_id=$2, entity_id=$3, provision_token_hash=NULL, provision_expires_at=NULL WHERE id=$4', [tokenHash, agent.id, prov.entity_id, prov.id]);
  res.json({ agent_token: agentToken, agent_id: agent.agent_id, asset_id: agent.asset_id, entity_id: prov.entity_id });
});

// Heartbeat
router.post('/agents/heartbeat', requireAgentAuth, async (req, res) => {
  const { version, hostname, ip } = req.body || {};
  await query('UPDATE agents SET last_seen_at=now(), status=$1, version=COALESCE($2, version), hostname=COALESCE($3, hostname), ip=COALESCE($4, ip) WHERE id=$5',
    ['ONLINE', version||null, hostname||null, ip||null, req.agent.id]);
  res.json({ ok: true, interval: 15*60 });
});

// Config para agente
router.get('/agents/config', requireAgentAuth, async (req, res) => {
  res.json({ interval: 15*60, version: '1.0.0' });
});

// Inventário (FULL ou INCREMENTAL)
router.post('/agents/inventory', requireAgentAuth, async (req, res) => {
  const agent = req.agent;
  const { type, hostname, os, cpu, memory, storage, gpu, motherboard, bios, network, software } = req.body || {};
  const assetId = agent.asset_id;
  if (!assetId) return res.status(422).json({ error: 'Agente sem ativo vinculado' });
  // atualiza last_seen e computer_details
  await query('UPDATE agents SET last_seen_at=now(), last_inventory_at=now(), status=$1 WHERE id=$2', ['ONLINE', agent.id]);
  await query('UPDATE assets SET last_seen_at=now() WHERE id=$1', [assetId]);

  // Upsert computer_details
  await query(
    `INSERT INTO computer_details (asset_id, hostname, domain, os_name, os_edition, os_version, os_build, os_arch, last_boot, cpu_manufacturer, cpu_model, cpu_cores, cpu_threads, cpu_frequency_mhz, cpu_arch, motherboard_manufacturer, motherboard_model, motherboard_serial, bios_manufacturer, bios_version, bios_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
     ON CONFLICT (asset_id) DO UPDATE SET hostname=EXCLUDED.hostname, domain=EXCLUDED.domain, os_name=EXCLUDED.os_name, os_edition=EXCLUDED.os_edition, os_version=EXCLUDED.os_version, os_build=EXCLUDED.os_build, os_arch=EXCLUDED.os_arch, last_boot=EXCLUDED.last_boot, cpu_manufacturer=EXCLUDED.cpu_manufacturer, cpu_model=EXCLUDED.cpu_model, cpu_cores=EXCLUDED.cpu_cores, cpu_threads=EXCLUDED.cpu_threads, cpu_frequency_mhz=EXCLUDED.cpu_frequency_mhz, cpu_arch=EXCLUDED.cpu_arch, motherboard_manufacturer=EXCLUDED.motherboard_manufacturer, motherboard_model=EXCLUDED.motherboard_model, motherboard_serial=EXCLUDED.motherboard_serial, bios_manufacturer=EXCLUDED.bios_manufacturer, bios_version=EXCLUDED.bios_version, bios_date=EXCLUDED.bios_date`,
    [assetId, hostname||null, os?.domain||null, os?.name||null, os?.edition||null, os?.version||null, os?.build?String(os.build):null, os?.arch||null, sanitizeTz(os?.last_boot),
     cpu?.manufacturer||null, cpu?.model||null, cpu?.cores||null, cpu?.threads||null, cpu?.frequency||null, cpu?.arch||null,
     motherboard?.manufacturer||null, motherboard?.model||null, motherboard?.serial||null,
     bios?.manufacturer||null, bios?.version||null, sanitizeDate(bios?.date)]);

  // Substitui coleções (simplificado: delete e reinsere) — para INCREMENTAL, compara e registra histórico
  const prevMem = await query('SELECT * FROM computer_memory WHERE asset_id=$1', [assetId]);
  await query('DELETE FROM computer_memory WHERE asset_id=$1', [assetId]);
  for (const m of (memory||[])) {
    await query('INSERT INTO computer_memory (asset_id, slot, manufacturer, part_number, serial, capacity_gb, speed_mhz, type) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [assetId, m.slot||null, m.manufacturer||null, m.part_number||null, m.serial||null, m.capacity_gb||null, m.speed_mhz||null, m.type||null]);
  }
  if (JSON.stringify(prevMem.rows) !== JSON.stringify(memory||[])) {
    await query(`INSERT INTO asset_history (asset_id, agent_id, action, field, old_value, new_value) VALUES ($1,$2,'HardwareChanged','memory',$3,$4)`, [assetId, agent.id, JSON.stringify(prevMem.rows).slice(0,2000), JSON.stringify(memory||[]).slice(0,2000)]);
  }

  await query('DELETE FROM computer_storage WHERE asset_id=$1', [assetId]);
  for (const s of (storage||[])) {
    await query('INSERT INTO computer_storage (asset_id, manufacturer, model, serial, capacity_gb, type, interface, firmware) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [assetId, s.manufacturer||null, s.model||null, s.serial||null, s.capacity_gb||null, s.type||null, s.interface||null, s.firmware||null]);
  }
  await query('DELETE FROM computer_gpu WHERE asset_id=$1', [assetId]);
  for (const g of (gpu||[])) {
    await query('INSERT INTO computer_gpu (asset_id, manufacturer, model, memory_gb, driver_version) VALUES ($1,$2,$3,$4,$5)',
      [assetId, g.manufacturer||null, g.model||null, g.memory_gb||null, g.driver_version||null]);
  }
  await query('DELETE FROM computer_network_interfaces WHERE asset_id=$1', [assetId]);
  for (const n of (network||[])) {
    await query('INSERT INTO computer_network_interfaces (asset_id, name, manufacturer, model, mac, ip, speed_mbps, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [assetId, n.name||null, n.manufacturer||null, n.model||null, n.mac||null, n.ip||null, n.speed_mbps||null, n.status||null]);
  }
  // Software — compara para histórico
  const prevSw = await query('SELECT name, version FROM computer_software WHERE asset_id=$1', [assetId]);
  const prevMap = new Map(prevSw.rows.map(r=> [r.name, r.version]));
  await query('DELETE FROM computer_software WHERE asset_id=$1', [assetId]);
  for (const sw of (software||[])) {
    try { await query('INSERT INTO computer_software (asset_id, name, publisher, version, arch, install_date, product_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [assetId, sw.name, sw.publisher||null, sw.version||null, sw.arch||null, sanitizeDate(sw.install_date), sw.product_id||null]); } catch {}
    if (!prevMap.has(sw.name)) await query(`INSERT INTO asset_history (asset_id, agent_id, action, field, new_value) VALUES ($1,$2,'SoftwareInstalled','software',$3)`, [assetId, agent.id, `${sw.name} ${sw.version||''}`.trim()]);
    else if (prevMap.get(sw.name) !== sw.version) await query(`INSERT INTO asset_history (asset_id, agent_id, action, field, old_value, new_value) VALUES ($1,$2,'SoftwareUpdated','software',$3,$4)`, [assetId, agent.id, `${sw.name} ${prevMap.get(sw.name)}`, `${sw.name} ${sw.version}`]);
  }
  for (const [name, ver] of prevMap) if (!(software||[]).find(s=>s.name===name)) {
    await query(`INSERT INTO asset_history (asset_id, agent_id, action, field, old_value) VALUES ($1,$2,'SoftwareRemoved','software',$3)`, [assetId, agent.id, `${name} ${ver}`]);
  }

  const payloadHash = crypto.createHash('sha256').update(JSON.stringify(req.body)).digest('hex');
  await query('INSERT INTO inventory_snapshots (asset_id, agent_id, type, payload_hash, payload) VALUES ($1,$2,$3,$4,$5)', [assetId, agent.id, type||'FULL', payloadHash, JSON.stringify(req.body)]);

  res.json({ ok: true });
});

// ------------------- HISTORICO DE MANUTENCOES -------------------

function canEditMaintenance(user, row) {
  return isMaster(user) || String(user.id) === String(row.created_by);
}

// Listar manutencoes do ativo
router.get('/assets/:id/maintenances', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { rows: list } = await query(
    `SELECT m.*, u.name AS created_by_name
     FROM asset_maintenances m
     LEFT JOIN users u ON u.id=m.created_by
     WHERE m.asset_id=$1
     ORDER BY m.performed_at DESC, m.created_at DESC`, [req.params.id]);
  res.json(list);
});

// Registrar manutencao realizada
router.post('/assets/:id/maintenances', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { performed_at, description } = req.body || {};
  const desc = (description || '').trim();
  if (!desc) return res.status(422).json({ error: 'Descreva o que foi feito na manutenção' });
  const when = performed_at || new Date().toISOString().slice(0, 10);
  try {
    const { rows: created } = await query(
      `INSERT INTO asset_maintenances (asset_id, performed_at, description, created_by)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.params.id, when, desc, req.user.id]);
    await query(
      `INSERT INTO asset_history (asset_id, user_id, action, field, new_value)
       VALUES ($1,$2,'MaintenancePerformed','maintenance',$3)`,
      [req.params.id, req.user.id, desc.slice(0, 500)]);
    const { rows: full } = await query(
      `SELECT m.*, u.name AS created_by_name
       FROM asset_maintenances m LEFT JOIN users u ON u.id=m.created_by
       WHERE m.id=$1`, [created[0].id]);
    res.status(201).json(full[0]);
  } catch (e) {
    res.status(400).json({ error: 'Erro ao registrar manutenção', details: e.message });
  }
});

// Alterar manutencao — somente quem criou ou admin
router.patch('/assets/:assetId/maintenances/:id', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.assetId]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { rows: m } = await query(
    'SELECT * FROM asset_maintenances WHERE id=$1 AND asset_id=$2',
    [req.params.id, req.params.assetId]);
  if (!m.length) return res.status(404).json({ error: 'Manutenção não encontrada' });
  if (!canEditMaintenance(req.user, m[0])) {
    return res.status(403).json({ error: 'Somente o autor da nota ou um administrador pode alterá-la' });
  }
  const { performed_at, description } = req.body || {};
  const sets = [];
  const params = [req.params.id];
  if (performed_at !== undefined) {
    if (!performed_at) return res.status(422).json({ error: 'Data da manutenção inválida' });
    params.push(performed_at);
    sets.push(`performed_at = $${params.length}`);
  }
  if (description !== undefined) {
    const desc = String(description || '').trim();
    if (!desc) return res.status(422).json({ error: 'Descreva o que foi feito na manutenção' });
    params.push(desc);
    sets.push(`description = $${params.length}`);
  }
  if (!sets.length) return res.status(422).json({ error: 'Nenhum campo para atualizar' });
  sets.push(`updated_at = now()`);
  const { rows: updated } = await query(
    `UPDATE asset_maintenances SET ${sets.join(', ')} WHERE id=$1 RETURNING *`, params);
  const { rows: full } = await query(
    `SELECT m.*, u.name AS created_by_name
     FROM asset_maintenances m LEFT JOIN users u ON u.id=m.created_by
     WHERE m.id=$1`, [updated[0].id]);
  res.json(full[0]);
});

// Senhas do equipamento (AnyDesk e acesso mestre): só quem pode ver; fica no histórico quem viu
router.get('/assets/:id/secrets', requireInv, async (req, res) => {
  if (!veSegredos(req.user)) return res.status(403).json({ error: 'Seu perfil não pode ver as senhas dos equipamentos.' });
  const { rows } = await query('SELECT id, entity_id, anydesk_id, anydesk_password_enc, master_user_enc, master_password_enc FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const a = rows[0];
  const quais = String(req.query.quais || 'anydesk,mestre').split(',');
  const out = {};
  if (quais.includes('anydesk')) out.anydesk_password = decifrar(a.anydesk_password_enc);
  if (quais.includes('mestre')) { out.master_user = decifrar(a.master_user_enc); out.master_password = decifrar(a.master_password_enc); }
  await query(`INSERT INTO asset_history (asset_id, user_id, action, field) VALUES ($1,$2,'SecretViewed',$3)`,
    [a.id, req.user.id, quais.filter((q) => ['anydesk', 'mestre'].includes(q)).join(',')]);
  res.json(out);
});

// Histórico do ativo
router.get('/assets/:id/history', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { rows: hist } = await query('SELECT h.*, u.name AS user_name FROM asset_history h LEFT JOIN users u ON u.id=h.user_id WHERE h.asset_id=$1 ORDER BY h.created_at DESC LIMIT 200', [req.params.id]);
  res.json(mascararHistorico(hist, req.user));
});

// Transferência de ativo entre entidades (histórico acompanha)
router.post('/assets/:id/transfer', requireInv, async (req, res) => {
  const { rows } = await query('SELECT * FROM assets WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Ativo não encontrado' });
  if (!canAccessEntity(req.user, rows[0].entity_id)) return res.status(403).json({ error: 'Acesso negado' });
  const { new_entity_id, reason } = req.body || {};
  if (!new_entity_id) return res.status(422).json({ error: 'Nova entidade é obrigatória' });
  if (String(new_entity_id) === String(rows[0].entity_id)) return res.status(422).json({ error: 'Ativo já está nesta entidade' });
  // (21/12/2026) as mesmas regras da edição: só a equipe que transfere, para uma empresa que a pessoa atende, e o local antigo sai
  if (!has(req.user, 'stock.transfer')) return res.status(403).json({ error: 'Só a equipe da ORCIM transfere itens entre empresas.' });
  if (!canAccessEntity(req.user, new_entity_id)) return res.status(403).json({ error: 'Acesso negado à empresa de destino' });
  await query('UPDATE assets SET entity_id=$1, location_id=NULL, responsible_user_id=NULL, dono_nome=NULL, dono_telefone=NULL WHERE id=$2', [new_entity_id, req.params.id]);
  await query('INSERT INTO asset_customer_history (asset_id, old_entity_id, new_entity_id, user_id, reason) VALUES ($1,$2,$3,$4,$5)', [req.params.id, rows[0].entity_id, new_entity_id, req.user.id, reason||null]);
  await query(`INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetTransferred','entity_id',$3,$4)`, [req.params.id, req.user.id, rows[0].entity_id, new_entity_id]);
  // atualiza agente
  await query('UPDATE agents SET entity_id=$1 WHERE asset_id=$2', [new_entity_id, req.params.id]);
  res.json({ ok: true });
});

module.exports = router;
