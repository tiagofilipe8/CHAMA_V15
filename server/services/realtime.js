const jwt = require('jsonwebtoken');
const config = require('../config');
const { currentContext, query } = require('../db');

// Na Visualizacao de cargos os avisos em tempo real ficam isolados: so os
// navegadores conectados com o token daquela previa recebem (salas com prefixo).
function room(name) {
  const ctx = currentContext();
  return ctx && ctx.preview ? `${ctx.schema}:${name}` : name;
}

let io = null;
// (14/12/2026) quem está com o sistema aberto agora: cada aba conectada (fora as prévias de cargo), com desde quando,
//   o aparelho e a conexão que o navegador informa e se a aba está à vista. Só na memória: some ao fechar a aba.
const conectados = new Map(); // socket.id -> { user_id, desde, aparelho, conexao, visivel }

function initSocket(server) {
  const { Server } = require('socket.io');
  io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('unauthorized'));
      const payload = jwt.verify(token, config.jwt.secret);
      socket.user = {
        id: payload.sub,
        role: payload.role,
        entity_id: payload.entity_id,
        client_level: payload.client_level,
        name: payload.name,
        preview: payload.preview || null,
      };
      // (21/12/2026) como no resto do sistema: confere o cadastro de agora (desativado não entra; perfil, nível e empresa atuais)
      if (!payload.preview) {
        const { rows: [u] } = await query('SELECT id, role, entity_id, client_level, name, active FROM users WHERE id = $1', [payload.sub]);
        if (!u || !u.active) return next(new Error('unauthorized'));
        Object.assign(socket.user, { role: u.role, entity_id: u.entity_id, client_level: u.client_level, name: u.name });
      }
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.user && !socket.user.preview) {
      conectados.set(socket.id, { user_id: String(socket.user.id), desde: new Date(), aparelho: null, conexao: null, visivel: true });
      socket.on('presenca', (d) => {
        const c = conectados.get(socket.id); if (!c || !d || typeof d !== 'object') return;
        if (['celular', 'notebook', 'pc', 'computador'].includes(d.aparelho)) c.aparelho = d.aparelho;
        c.conexao = ['wifi', 'cabo', 'movel'].includes(d.conexao) ? d.conexao : null;
        c.visivel = d.visivel !== false;
      });
      socket.on('disconnect', () => conectados.delete(socket.id));
    }
    if (socket.user) {
      const px = socket.user.preview ? `${socket.user.preview}:` : '';
      socket.join(`${px}user:${socket.user.id}`);
      if (socket.user.entity_id) socket.join(`${px}entity:${socket.user.entity_id}`);
      // (04/12/2026) quem vê os chamados da empresa toda (gestor, ou o perfil com "ver chamados da empresa") entra na
      //   sala da empresa para os eventos de chamado; o usuário do posto recebe só os dele (sala do usuário)
      //   (todas as empresas que a pessoa vê: a do cadastro e as outras ligadas ao gestor)
      if (socket.user.role === 'client') {
        if (socket.user.preview) { if (socket.user.entity_id) socket.join(`${px}vecompany:${socket.user.entity_id}`); }
        else empresasQueVe(socket.user.id).then((ids) => ids.forEach((id) => socket.join(`vecompany:${id}`))).catch(() => {});
      }
      socket.join(`${px}role:${socket.user.role}`);
      if (socket.user.role === 'client' && socket.user.client_level >= 2) {
        socket.join(`${px}managers:${socket.user.entity_id}`);
      }
    }
  });

  return io;
}

function getIO() {
  return io;
}

// (21/12/2026) quem foi desativado ou mudou de perfil sai do tempo real na hora (ao voltar, entra com o cadastro novo)
function desconectarUsuario(userId) {
  if (!io) return;
  try { io.in(`user:${userId}`).disconnectSockets(true); } catch { /* sem conexões */ }
}

function emitToUsers(userIds, event, payload) {
  if (!io) return;
  for (const id of new Set(userIds)) {
    io.to(room(`user:${id}`)).emit(event, payload);
  }
}

function emitToEntities(entityIds, event, payload) {
  if (!io) return;
  for (const id of new Set(entityIds)) {
    io.to(room(`entity:${id}`)).emit(event, payload);
  }
}

function emitToManagers(entityIds, event, payload) {
  if (!io) return;
  for (const id of new Set(entityIds)) {
    io.to(room(`managers:${id}`)).emit(event, payload);
  }
}

// empresas de que a pessoa vê todos os chamados (mesma regra da lista de chamados); [] = só os dela
async function empresasQueVe(userId) {
  const { query } = require('../db');
  const { USER_SELECT, has, entityIdsOf } = require('../middleware/auth');
  const { rows } = await query(`${USER_SELECT} WHERE u.id = $1`, [userId]);
  if (!rows[0] || !rows[0].active || !has(rows[0], 'ticket.view_company')) return [];
  return entityIdsOf(rows[0]) || [];
}

// Evento de chamado (ticket:new / ticket:update): UM envio só, para a equipe da TI, quem pediu, o técnico
//   e quem vê a empresa toda. Antes ia para a empresa inteira (todos os postos) e, em salas separadas,
//   a mesma pessoa recebia 2 ou 3 vezes: cada evento fazia cada navegador aberto recarregar a lista (04/12/2026).
function emitTicket(ticket, event, payload) {
  if (!io || !ticket) return;
  const salas = ['role:admin', 'role:moderator', 'role:technician'];
  [ticket.requester_id, ticket.assigned_user_id, ...(ticket.watcher_ids || [])].filter(Boolean).forEach((id) => salas.push(`user:${id}`));
  if (ticket.entity_id) salas.push(`vecompany:${ticket.entity_id}`);
  io.to([...new Set(salas)].map(room)).emit(event, payload);
}

// para todas as abas abertas (fora as prévias, que ignoram): uma configuração que muda o menu de todo mundo
function emitTodos(event, payload) { if (io) io.emit(event, payload); }

function emitBroadcastRoles(roles, event, payload) {
  if (!io) return;
  for (const r of roles) io.to(room(`role:${r}`)).emit(event, payload);
}

// por pessoa: as abas abertas juntas (desde a primeira; à vista se alguma está)
function onlineAgora() {
  const porUsuario = new Map();
  for (const c of conectados.values()) {
    const p = porUsuario.get(c.user_id) || { user_id: c.user_id, desde: c.desde, abas: 0, visivel: false, aparelho: null, conexao: null };
    p.abas += 1;
    if (c.desde < p.desde) p.desde = c.desde;
    if (c.visivel) p.visivel = true;
    p.aparelho = p.aparelho || c.aparelho; p.conexao = p.conexao || c.conexao;
    porUsuario.set(c.user_id, p);
  }
  return [...porUsuario.values()];
}
const estaOnline = (userId) => [...conectados.values()].some((c) => c.user_id === String(userId));

module.exports = {
  initSocket,
  onlineAgora,
  estaOnline,
  getIO,
  emitToUsers,
  emitToEntities,
  emitToManagers,
  emitBroadcastRoles,
  emitTodos,
  emitTicket, desconectarUsuario };
