const { query } = require('../db');

// (22/12/2026) O prazo (SLA) do chamado sai da urgência (impact_levels.sla_horas, em horas corridas).
//   Urgência sem prazo próprio usa o da empresa (dias + horas); sem nenhum dos dois, o chamado fica sem prazo.
//   tickets.prazo_inicio = desde quando o prazo automático conta. Vazio = prazo posto à mão, ou chamado de antes desta
//   regra: nesses, mudar a urgência não mexe no prazo.
const HORA = 3600000;

async function horasDoPrazo(impactId, entityId) {
  const { rows } = await query(
    `SELECT COALESCE((SELECT sla_horas FROM impact_levels WHERE id = $1),
                     (SELECT NULLIF(COALESCE(sla_days, 0) * 24 + COALESCE(sla_hours, 0), 0) FROM entities WHERE id = $2)) AS h`,
    [impactId || null, entityId || null]);
  return rows[0].h == null ? null : Number(rows[0].h);
}

async function prazoDeAbertura(impactId, entityId) {
  const h = await horasDoPrazo(impactId, entityId);
  if (!h) return { due_at: null, prazo_inicio: null };
  const inicio = new Date();
  return { due_at: new Date(inicio.getTime() + h * HORA).toISOString(), prazo_inicio: inicio.toISOString() };
}

// A urgência mudou com o chamado aberto:
//   ficou menos urgente = o prazo da nova urgência, contado da abertura;
//   ficou mais urgente  = o prazo novo conta de agora (quem recebe não fica devendo o que ainda não sabia), sem nunca
//                         passar do prazo que já existia.
// Em pausa, o tempo parado até aqui entra na conta. Devolve null quando não há o que mudar.
function prazoNaMudanca(t, horas, agora = new Date()) {
  if (!horas || !t.prazo_inicio || !t.due_at || Number(t.status) >= 5) return null;
  const parado = Number(t.status) === 4 && t.prazo_parado_em ? Math.max(0, agora - new Date(t.prazo_parado_em)) : 0;
  const inicio = new Date(t.prazo_inicio).getTime() + parado;
  const atual = new Date(t.due_at).getTime() + parado;
  const novo = inicio + horas * HORA;
  const due = novo < atual ? Math.min(atual, agora.getTime() + horas * HORA) : novo;
  if (Math.abs(due - atual) < 60000) return null;
  return { due_at: new Date(due).toISOString(), prazo_inicio: new Date(inicio).toISOString() };
}

module.exports = { horasDoPrazo, prazoDeAbertura, prazoNaMudanca };
