// ---------------------------------------------------------------------
// Com quem o item fica (28/12/2026). O item é sempre de um LOCAL e, dentro dele, pode estar com:
//   um setor (a conta de setor), uma pessoa do setor, ou uma pessoa só. O local não sai: o item continua contando nele.
//   Como fica guardado em assets (o mesmo de sempre):
//     setor            responsible_user_id = conta do setor
//     setor e pessoa   responsible_user_id = conta do setor, dono_nome = a pessoa
//     pessoa com conta responsible_user_id = a conta dela
//     só o nome        dono_nome
//   Quem usa: a Nova entrega (services/entregaAvulsa.js), a entrega pela janela do pedido e o Inventário.
// ---------------------------------------------------------------------
const { query } = require('../db');

const erro = (status, msg, extra) => Object.assign(new Error(msg), { status, extra });
const limpa = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
const numero = (v) => (/^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null);
const chave = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// o que se copia quando algumas unidades de uma pilha vão para outro lugar ou pessoa
const COPIA_PILHA = ['name', 'type', 'manufacturer', 'model', 'description', 'location', 'department', 'purchase_date', 'warranty_expiration',
  'notes', 'price', 'controle', 'fornecedor', 'nota_fiscal', 'preco_proprio'];
const DO_LOCAL = Object.freeze({ uid: null, nome: null, setor: null, pessoa: null });

// "Setor X · Fulano" (ou só um dos dois)
const mostra = (c) => (c ? [c.setor, c.pessoa].filter(Boolean).join(' · ') : '') || null;
const naEmpresa = (n) => `(u.entity_id = ${n} OR EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id AND ue.entity_id = ${n}))`;

// O que a tela mandou: { setor_id, pessoa_id, pessoa_nome }. null ou vazio = fica com o local. undefined = a tela não disse (não mexe)
async function resolver(q, f, loc) {
  if (f === undefined) return undefined;
  const setorId = numero(f && f.setor_id); const pessoaId = numero(f && f.pessoa_id); const nome = limpa(f && f.pessoa_nome, 120);
  if (!setorId && !pessoaId && !nome) return { ...DO_LOCAL };
  if ((setorId || pessoaId) && !loc.entity_id) throw erro(422, 'Escolha o local antes de dizer com quem o item fica.', { campo: 'fica' });
  const conta = async (id) => (await q(`SELECT u.id, u.name, u.location_id, l.name AS local, (u.role = 'client' AND COALESCE(u.conta_setor, FALSE)) AS eh_setor
    FROM users u LEFT JOIN locations l ON l.id = u.location_id WHERE u.id = $1 AND u.active AND u.role = 'client' AND ${naEmpresa('$2')}`, [id, loc.entity_id])).rows[0];
  const s = setorId ? await conta(setorId) : null; const p = pessoaId ? await conta(pessoaId) : null;
  if (setorId && (!s || !s.eh_setor)) throw erro(422, 'Este setor não existe mais. Escolha de novo com quem o item fica.', { campo: 'fica' });
  if (s && loc.id && s.location_id && String(s.location_id) !== String(loc.id)) throw erro(422, `O setor ${s.name} é de ${s.local}. Escolha um setor deste local.`, { campo: 'fica' });
  if (pessoaId && (!p || p.eh_setor)) throw erro(422, 'Esta pessoa não está mais cadastrada. Escolha de novo, ou escreva o nome.', { campo: 'fica' });
  const pessoa = p ? p.name : nome;
  // o nome escrito na hora fica no setor, para a próxima vez
  if (s && !p && pessoa) await q('INSERT INTO setor_pessoas (setor_user_id, nome) VALUES ($1, $2) ON CONFLICT (setor_user_id, (lower(nome))) DO NOTHING', [s.id, pessoa]);
  if (s) return { uid: String(s.id), nome: pessoa, setor: s.name, pessoa };
  if (p) return { uid: String(p.id), nome: null, setor: null, pessoa };
  return { uid: null, nome: pessoa, setor: null, pessoa };
}

// de quem o pedido do chamado diz que é o item (null = de ninguém: fica com o local)
async function doPedido(q, m) {
  if (m.para_user_id) {
    const u = (await q("SELECT id, name, (role = 'client' AND COALESCE(conta_setor, FALSE)) AS eh_setor FROM users WHERE id = $1", [m.para_user_id])).rows[0];
    if (u) return { uid: String(u.id), nome: null, setor: u.eh_setor ? u.name : null, pessoa: u.eh_setor ? null : u.name };
  }
  return m.para_nome ? { uid: null, nome: m.para_nome, setor: null, pessoa: m.para_nome } : null;
}

// Deixa o item com essa pessoa ou setor, sem tirar do local. n: quantas unidades de uma pilha (as outras continuam como estavam).
//   Devolve o id do registro que ficou com ela (o mesmo, a pilha igual que ela já tinha, ou um registro novo)
async function deixar(q, id, n, com, user, { nota = '', telefone = null } = {}) {
  if (!com) return String(id);
  const a = (await q('SELECT a.*, u.name AS conta FROM assets a LEFT JOIN users u ON u.id = a.responsible_user_id WHERE a.id = $1 FOR UPDATE OF a', [id])).rows[0];
  if (!a) return String(id);
  const tel = com.uid || com.nome ? telefone : null;
  if (String(a.responsible_user_id || '') === String(com.uid || '') && chave(a.dono_nome) === chave(com.nome)) {
    if (tel && !a.dono_telefone) await q('UPDATE assets SET dono_telefone = $2 WHERE id = $1', [a.id, tel]);
    return String(a.id);
  }
  const antes = [a.conta, a.dono_nome].filter(Boolean).join(' · '); const depois = mostra(com) || ''; const tem = Number(a.quantity) || 0;
  const hist = (x, campo, velho, novo) => q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated',$3,$4,$5)", [x, user.id, campo, velho, novo]);
  if (a.controle !== 'quantidade' || n >= tem) {
    await q('UPDATE assets SET responsible_user_id = $2, dono_nome = $3, dono_telefone = $4, updated_at = now() WHERE id = $1', [a.id, com.uid, com.nome, tel]);
    await hist(a.id, 'dono', antes, `${depois}${nota}`);
    return String(a.id);
  }
  // só algumas da pilha: somam na pilha igual que já está com essa pessoa, ou viram um registro separado
  const igual = (await q(`SELECT id, quantity FROM assets WHERE id <> $1 AND controle = 'quantidade' AND COALESCE(asset_tag, '') = '' AND COALESCE(etiqueta_empresa, '') = ''
      AND entity_id IS NOT DISTINCT FROM $2 AND location_id IS NOT DISTINCT FROM $3 AND responsible_user_id IS NOT DISTINCT FROM $4::bigint AND lower(COALESCE(dono_nome, '')) = lower(COALESCE($5::text, ''))
      AND upper(name) = upper($6) AND type = $7 AND status = $8 AND upper(COALESCE(model, '')) = upper(COALESCE($9::text, '')) ORDER BY id LIMIT 1 FOR UPDATE`,
  [a.id, a.entity_id, a.location_id, com.uid, com.nome, a.name, a.type, a.status, a.model])).rows[0];
  let alvo;
  if (igual) {
    alvo = igual.id;
    await q(`UPDATE assets SET price = CASE WHEN $3::numeric IS NULL THEN price WHEN price IS NULL OR quantity = 0 THEN $3::numeric
      ELSE round((price * quantity + $3::numeric * $2) / (quantity + $2), 2) END, quantity = quantity + $2, updated_at = now() WHERE id = $1`, [igual.id, n, a.price]);
    await hist(igual.id, 'quantity', String(igual.quantity), `${Number(igual.quantity) + n}: chegaram ${n} un${nota}`);
  } else {
    const cols = COPIA_PILHA.join(', ');
    alvo = (await q(`INSERT INTO assets (${cols}, quantity, status, entity_id, location_id, responsible_user_id, dono_nome, dono_telefone, created_by)
      SELECT ${cols}, $2, status, entity_id, location_id, $3, $4, $5, $6 FROM assets WHERE id = $1 RETURNING id`, [a.id, n, com.uid, com.nome, tel, user.id])).rows[0].id;
    await hist(alvo, 'dono', antes, `${depois} (${n} de ${tem} un)${nota}`);
  }
  await q('UPDATE assets SET quantity = quantity - $2, updated_at = now() WHERE id = $1', [a.id, n]);
  await hist(a.id, 'quantity', String(tem), `${tem - n}: ${n} un ficaram ${depois ? `com ${depois}` : 'com o local'}${nota}`);
  return String(alvo);
}

// o nome e o modelo que o técnico escreveu na entrega vão para a ficha
async function completarFicha(q, a, { nome = null, modelo = null }, user, nota = '') {
  const muda = [['name', nome, a.name], ['model', modelo, a.model]].map(([k, v, tem]) => [k, limpa(v, k === 'name' ? 200 : 120)?.toUpperCase() || null, tem]).filter(([, v, tem]) => v && v !== String(tem || '').toUpperCase());
  for (const [campo, v, tem] of muda) {
    await q(`UPDATE assets SET ${campo} = $2, updated_at = now() WHERE id = $1`, [a.id, v]);
    await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated',$3,$4,$5)", [a.id, user.id, campo, tem || '', `${v}${nota}`]);
    a[campo] = v;
  }
}

// ---------------- quem pode ficar com o item, para a tela escolher ----------------
//   setores do local (com as pessoas de cada um) e as pessoas do local. Sem local escolhido: os da empresa
async function gente(entId, locId) {
  if (!entId) return { setores: [], pessoas: [] };
  const [s, p, n] = await Promise.all([
    query(`SELECT u.id, u.name, l.name AS local, COALESCE((SELECT json_agg(sp.nome ORDER BY lower(sp.nome)) FROM setor_pessoas sp WHERE sp.setor_user_id = u.id), '[]'::json) AS pessoas
      FROM users u LEFT JOIN locations l ON l.id = u.location_id WHERE u.active AND u.role = 'client' AND u.conta_setor AND ${naEmpresa('$1')} AND ($2::bigint IS NULL OR u.location_id = $2) ORDER BY u.name LIMIT 200`, [entId, locId || null]),
    // as contas de pessoa (a conta do próprio local não é uma pessoa)
    query(`SELECT u.id, u.name, u.phone, u.client_level, u.location_id, l.name AS local FROM users u LEFT JOIN locations l ON l.id = u.location_id
      WHERE u.active AND u.role = 'client' AND NOT COALESCE(u.conta_setor, FALSE) AND ${naEmpresa('$1')} AND trim(u.name) IS DISTINCT FROM trim(l.name)
      ORDER BY (u.location_id IS NOT DISTINCT FROM $2::bigint) DESC, u.name LIMIT 300`, [entId, locId || null]),
    query('SELECT DISTINCT dono_nome AS nome FROM assets WHERE entity_id = $1 AND responsible_user_id IS NULL AND dono_nome IS NOT NULL AND ($2::bigint IS NULL OR location_id = $2) ORDER BY 1 LIMIT 100', [entId, locId || null]),
  ]);
  return {
    setores: s.rows.map((x) => ({ id: String(x.id), nome: x.name, local: x.local, pessoas: x.pessoas })),
    pessoas: [...p.rows.map((x) => ({ id: String(x.id), nome: x.name, telefone: x.phone || null, cargo: Number(x.client_level) === 2 ? 'Gerente' : null, daqui: !!locId && String(x.location_id) === String(locId), local: x.local })),
      ...n.rows.filter((x) => !p.rows.some((y) => chave(y.name) === chave(x.nome))).map((x) => ({ id: null, nome: x.nome, telefone: null, cargo: null, daqui: true, local: null }))],
  };
}

// o que falta na ficha de um equipamento que chegou por uma entrega: a etiqueta da ORCIM ou o modelo
const FALTA = (a = 'a') => `(${a}.controle <> 'quantidade' AND ${a}.status NOT IN ('DISPOSED', 'LOST') AND (COALESCE(${a}.asset_tag, '') = '' OR COALESCE(${a}.model, '') = ''))`;
const COMPLETAR = (a = 'a') => `(${FALTA(a)} AND EXISTS (SELECT 1 FROM entrega_itens eix WHERE eix.asset_id = ${a}.id))`;

module.exports = { resolver, doPedido, deixar, completarFicha, gente, mostra, chave, COPIA_PILHA, DO_LOCAL, FALTA, COMPLETAR };
