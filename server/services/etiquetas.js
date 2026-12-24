// Etiquetas do equipamento (a da ORCIM e a da empresa): sempre em maiúsculas e sem repetir.
//   (23/12/2026) saiu de routes/inventory.js para a entrega de pedidos usar a mesma regra.
const { query } = require('../db');

const etiquetaLimpa = (v) => { const s = String(v ?? '').trim().toUpperCase().slice(0, 60); return s || null; };

// a mesma etiqueta não pode estar em dois itens (a da ORCIM em lugar nenhum; a da empresa dentro da mesma empresa).
//   Devolve a frase do erro ou null. q: a da transação, quando houver
async function etiquetaRepetida({ tag, tagEmp, entId, id, q = query }) {
  if (tag) {
    const r = (await q('SELECT id, name FROM assets WHERE upper(asset_tag) = $1 AND id <> $2 LIMIT 1', [tag, id || 0])).rows[0];
    if (r) return `A etiqueta da ORCIM ${tag} já está no item ${r.name} (#${r.id}).`;
  }
  if (tagEmp && entId) {
    const r = (await q('SELECT id, name FROM assets WHERE entity_id = $1 AND upper(etiqueta_empresa) = $2 AND id <> $3 LIMIT 1', [entId, tagEmp, id || 0])).rows[0];
    if (r) return `A etiqueta da empresa ${tagEmp} já está no item ${r.name} (#${r.id}).`;
  }
  return null;
}

module.exports = { etiquetaLimpa, etiquetaRepetida };
