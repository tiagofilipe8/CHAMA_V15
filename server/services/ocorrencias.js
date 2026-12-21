// ---------------------------------------------------------------------
// Ocorrências (21/12/2026): regras comuns ao menu Ocorrências e ao encerramento do chamado.
//   gravidade: 'nenhuma' (não atrapalhou), 'prejudicou' (atrapalhou o trabalho), 'parou' (parou a operação)
// ---------------------------------------------------------------------
const { query } = require('../db');

const GRAVIDADES = { nenhuma: 'Não atrapalhou', prejudicou: 'Atrapalhou o trabalho', parou: 'Parou a operação' };
// a urgência do chamado vira a gravidade padrão (4 = operação parada)
const gravidadeDoChamado = (t) => (Number(t && t.priority) >= 4 ? 'parou' : Number(t && t.priority) >= 2 ? 'prejudicou' : 'nenhuma');
const limpa = (v, n) => { const s = String(v === undefined || v === null ? '' : v).trim().replace(/[ \t]+/g, ' ').slice(0, n); return s || null; };

// o que a tela manda junto do encerramento: { pessoa_nome, pessoa_cargo, gravidade }
function lerDoEncerramento(body, causa) {
  const o = (body && typeof body.ocorrencia === 'object' && body.ocorrencia) || {};
  const pessoaNome = limpa(o.pessoa_nome, 120);
  if (causa && causa.envolve_pessoa && !pessoaNome) return { error: 'Diga quem causou (o nome de quem fez). Se não souber, escreva "não identificado".', campo: 'pessoa_nome' };
  const gravidade = GRAVIDADES[o.gravidade] ? o.gravidade : null;
  return { pessoa_nome: pessoaNome, pessoa_cargo: limpa(o.pessoa_cargo, 80), gravidade };
}

// no encerramento: atualiza a ocorrência que já está ligada ao chamado (a mais recente) ou cria uma nova
async function registrarDoEncerramento(ticket, user, r) {
  const o = r.ocorrencia || {};
  // sem problema (aberto por engano...): não atrapalhou, a menos que o técnico diga outra coisa
  const gravidade = o.gravidade || (r.cause && r.cause.neutral ? 'nenhuma' : gravidadeDoChamado(ticket));
  const pessoa = r.cause && r.cause.envolve_pessoa ? o.pessoa_nome : (o.pessoa_nome || null);
  const texto = r.notes || `${r.cause.name}.`;
  const atual = (await query('SELECT id FROM ocorrencias WHERE ticket_id = $1 ORDER BY id DESC LIMIT 1', [ticket.id])).rows[0];
  if (atual) {
    // a que já existia (registrada pelo menu): o que aconteceu continua o dela; o fechamento entra como o que foi feito
    await query(`UPDATE ocorrencias SET causa_id = $2, pessoa_nome = COALESCE($3, pessoa_nome), pessoa_cargo = COALESCE($4, pessoa_cargo), providencia = COALESCE($5, providencia), gravidade = $6, alterado_por = $7,
                   entity_id = COALESCE(entity_id, $8), location_id = COALESCE(location_id, $9) WHERE id = $1`,
    [atual.id, r.cause.id, pessoa, o.pessoa_cargo || null, r.notes || null, gravidade, user.id, ticket.entity_id || null, ticket.location_id || null]);
    return atual.id;
  }
  const { rows } = await query(`INSERT INTO ocorrencias (ticket_id, entity_id, location_id, ocorrido_em, causa_id, pessoa_nome, pessoa_cargo, descricao, gravidade, origem, criado_por, alterado_por)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'fechamento', $10, $10) RETURNING id`,
  [ticket.id, ticket.entity_id || null, ticket.location_id || null, ticket.created_at || new Date(), r.cause.id, pessoa, o.pessoa_cargo || null, texto, gravidade, user.id]);
  return rows[0].id;
}

module.exports = { GRAVIDADES, gravidadeDoChamado, lerDoEncerramento, registrarDoEncerramento, limpa };
