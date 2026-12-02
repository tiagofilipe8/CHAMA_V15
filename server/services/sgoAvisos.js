// ---------------------------------------------------------------------
// Aviso na hora para o SGO (opcional, 02/12/2026)
//   O SGO busca os avisos a cada 2 minutos (GET /api/publico/sgo/notificacoes). Se aquele SGO cadastrar um endereço
//   em Integração SGO > Aviso na hora, a Central também manda cada aviso para lá assim que ele acontece, com a chave
//   que o SGO informou no cabeçalho x-central-chave. A busca continua valendo: se o endereço falhar, nada se perde.
// ---------------------------------------------------------------------
const { query } = require('../db');

// endereço aceito: https (ou http só no próprio computador, para teste)
function enderecoValido(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

async function enviar(url, chave, corpo) {
  if (!enderecoValido(url)) return { ok: false, erro: 'endereço inválido' };
  const ctrl = new AbortController();
  const tempo = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, {
      method: 'POST', redirect: 'error', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(chave ? { 'x-central-chave': chave } : {}) },
      body: JSON.stringify(corpo),
    });
    return r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, erro: `o SGO respondeu ${r.status}` };
  } catch (e) {
    return { ok: false, erro: e.name === 'AbortError' ? 'o SGO não respondeu em 8 segundos' : `não deu para chegar no endereço (${e.message})` };
  } finally { clearTimeout(tempo); }
}

// chamado por notify.createInApp a cada aviso novo de um chamado: só segue se o chamado veio de uma origem do SGO,
//   o aviso é de quem abriu o chamado (o usuário do local; nos pedidos antigos, o da integração) e a origem tem endereço
async function empurrar(row) {
  if (!row || !row.ticket_id) return;
  const k = (await query(
    `SELECT k.origem, k.aviso_url, k.aviso_chave, t.id_externo FROM tickets t JOIN integracao_chaves k ON k.origem = t.origem
      WHERE t.id = $2 AND t.requester_id = $1 AND k.aviso_url IS NOT NULL AND k.chave_hash IS NOT NULL`, [row.user_id, row.ticket_id])).rows[0];
  if (!k) return;
  const { formatarAvisos } = require('../routes/publicoSgo');
  const [aviso] = await formatarAvisos([{ ...row, id_externo: k.id_externo }]);
  if (!aviso) return;
  const r = await enviar(k.aviso_url, k.aviso_chave, { evento: 'notificacao', notificacao: aviso });
  await query(
    `INSERT INTO notification_log (ticket_id, channel, event, recipient, subject, status, error) VALUES ($1, 'sgo', $2, $3, $4, $5, $6)`,
    [row.ticket_id, `aviso.${aviso.tipo}`, String(k.aviso_url).slice(0, 200), String(aviso.titulo || '').slice(0, 200), r.ok ? 'sent' : 'error', r.ok ? null : r.erro])
    .catch(() => {});
}

module.exports = { empurrar, enviar, enderecoValido };
