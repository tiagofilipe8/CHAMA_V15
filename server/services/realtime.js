const jwt = require('jsonwebtoken');
const config = require('../config');
const { currentContext } = require('../db');

// Na Visualizacao de cargos os avisos em tempo real ficam isolados: so os
// navegadores conectados com o token daquela previa recebem (salas com prefixo).
function room(name) {
  const ctx = currentContext();
  return ctx && ctx.preview ? `${ctx.schema}:${name}` : name;
}

let io = null;

function initSocket(server) {
  const { Server } = require('socket.io');
  io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  io.use((socket, next) => {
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
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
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

function emitBroadcastRoles(roles, event, payload) {
  if (!io) return;
  for (const r of roles) io.to(room(`role:${r}`)).emit(event, payload);
}

module.exports = {
  initSocket,
  getIO,
  emitToUsers,
  emitToEntities,
  emitToManagers,
  emitBroadcastRoles,
  emitTicket,
};
