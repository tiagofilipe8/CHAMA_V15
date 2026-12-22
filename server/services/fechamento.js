// ---------------------------------------------------------------------
// (22/12/2026) Resolvido vira Fechado sozinho quando acaba o prazo para reabrir.
//   Antes o chamado ficava "Resolvido" para sempre, esperando alguém clicar em Fechar.
//   Não fecha sozinho o que ainda depende de alguém:
//     - quem abriu avisou que resolveu: falta o técnico avaliar (causa e ocorrência);
//     - resolvido sem causa registrada;
//     - aprovação pendente;
//     - veio do SGO: fecha com a nota do gerente (publicoSgo.js).
//   Sem aviso na hora de fechar: quem abriu já soube do prazo quando o chamado foi resolvido. Fica no Histórico.
// ---------------------------------------------------------------------
const { query, withTransaction } = require('../db');

const DIAS_PARA_REABRIR = 3;
const QUANDO = `COALESCE(t.reopen_until, t.resolved_at + interval '${DIAS_PARA_REABRIR} days')`;
const PODE = `t.status = 5 AND t.resolved_at IS NOT NULL AND t.resolution_cause_id IS NOT NULL
  AND NOT COALESCE(t.awaiting_evaluation, FALSE) AND t.origem IS NULL AND COALESCE(t.approval_status::text, 'none') <> 'pending'`;

// A mesma regra para um chamado já lido: quando ele fecha sozinho (ISO) ou null
function quandoFecha(t) {
  if (!t || Number(t.status) !== 5 || !t.resolved_at || !t.resolution_cause_id || t.awaiting_evaluation || t.origem || t.approval_status === 'pending') return null;
  const base = t.reopen_until ? new Date(t.reopen_until) : new Date(new Date(t.resolved_at).getTime() + DIAS_PARA_REABRIR * 86400000);
  return Number.isNaN(base.getTime()) ? null : base.toISOString();
}

let timer = null;
let rodando = false;
async function fecharVencidos() {
  if (rodando) return 0;
  rodando = true;
  let n = 0;
  try {
    const { rows } = await query(`SELECT t.id FROM tickets t WHERE ${PODE} AND ${QUANDO} < now() ORDER BY t.id LIMIT 500`);
    for (const { id } of rows) {
      // confere de novo na hora: alguém pode ter reaberto ou fechado nesse meio-tempo
      const ok = await withTransaction(async (q) => {
        const r = await q(`UPDATE tickets t SET status = 6, closed_at = now(), reopen_until = ${QUANDO} WHERE t.id = $1 AND ${PODE} AND ${QUANDO} < now() RETURNING t.id`, [id]);
        if (!r.rows.length) return false;
        await q('INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id) VALUES ($1, 5, 6, NULL)', [id]);
        await q(`INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value) VALUES ($1, NULL, 'fechado_sozinho', 'Resolvido', 'Fechado')`, [id]);
        return true;
      });
      if (ok) n += 1;
    }
    if (n) console.log(`[fechamento] ${n} chamado(s) resolvido(s) fechado(s) sozinho(s)`);
  } catch (err) {
    console.error('[fechamento] erro ao fechar os resolvidos:', err.message);
  } finally { rodando = false; }
  return n;
}

function startScheduler() {
  if (timer) return;
  const primeiro = setTimeout(fecharVencidos, 30 * 1000);
  timer = setInterval(fecharVencidos, 10 * 60 * 1000);
  if (timer.unref) timer.unref();
  if (primeiro.unref) primeiro.unref();
}

module.exports = { DIAS_PARA_REABRIR, quandoFecha, fecharVencidos, startScheduler };
