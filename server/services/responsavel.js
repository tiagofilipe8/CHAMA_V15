const { query } = require('../db');

// (22/12/2026) Técnico responsável por local (locations.tecnico_id): o chamado aberto no local já nasce com ele
//   (Novo -> Atribuído). Sem responsável, ou com ele desativado, o chamado abre como antes, sem técnico.
//   A equipe continua podendo passar o chamado para outra pessoa.
const PERFIS = "('technician', 'moderator', 'admin')";

async function atribuirResponsavel(ticketId) {
  const { rows } = await query(
    `UPDATE tickets t SET assigned_user_id = u.id, assigned_at = now(), status = 2
       FROM locations l JOIN users u ON u.id = l.tecnico_id AND u.active AND u.role IN ${PERFIS}
      WHERE t.id = $1 AND l.id = t.location_id AND t.assigned_user_id IS NULL AND t.status = 1
      RETURNING u.id, u.name, l.name AS local`, [ticketId]);
  const r = rows[0];
  if (!r) return null;
  await query(
    `INSERT INTO ticket_messages (ticket_id, user_id, kind, content, new_status) VALUES ($1, $2, 'system', $3, 2)`,
    [ticketId, r.id, `${r.name} ficou com o chamado: é o técnico responsável por ${r.local}.`]);
  await query('INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id) VALUES ($1, 1, 2, NULL)', [ticketId]);
  await query(`INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value) VALUES ($1, NULL, 'technician', NULL, $2)`, [ticketId, r.name]);
  return r;
}

async function ehDaEquipe(userId) {
  if (!/^\d{1,15}$/.test(String(userId || ''))) return false;
  return (await query(`SELECT 1 FROM users WHERE id = $1 AND active AND role IN ${PERFIS}`, [userId])).rows.length > 0;
}

module.exports = { atribuirResponsavel, ehDaEquipe, PERFIS };
