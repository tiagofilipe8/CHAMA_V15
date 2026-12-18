const express = require('express');
const { query, withTransaction, isPreview } = require('../db');
const { requireAuth, isMaster, has } = require('../middleware/auth');
const InvCat = require('../services/invCategorias');

// Categorias do inventário (03/12/2026): Cadastros > Materiais > Categorias.
//   - leitura: todos os usuários logados (as telas mostram o nome e o ícone da categoria de cada item)
//   - criar, mudar nome/ícone/tipo e excluir: quem edita a lista de materiais (o Administrador Mestre sempre pode)
//   Excluir uma categoria em uso pede para onde vão os itens (inventário, materiais e pedidos).
const router = express.Router();
router.use(requireAuth);
const podeEditar = (u) => isMaster(u) || has(u, 'materials.manage');
const ICONE_OK = /^bi-[a-z0-9-]{1,40}$/;
const negar = (res) => res.status(403).json({ error: 'Seu perfil não pode mudar as categorias do inventário.' });

router.get('/', async (req, res) => {
  const editor = podeEditar(req.user);
  try {
    const { rows } = await query(
      `SELECT c.chave, c.nome, c.icone, c.grupo, c.ordem${editor ? `,
              (SELECT count(*)::int FROM assets a WHERE a.type = c.chave) AS itens,
              (SELECT count(*)::int FROM materials m WHERE m.asset_type = c.chave) AS materiais` : ''}
       FROM inv_categorias c ORDER BY c.ordem, c.nome`);
    res.json(rows.map((r) => ({ ...r, protegida: InvCat.PROTEGIDAS.includes(r.chave) })));
  } catch (e) {
    // banco sem a tabela ainda (falta reiniciar o sistema para rodar a atualização do banco): lista padrão
    if (/inv_categorias/.test(e.message)) return res.json(InvCat.lista().map((c) => ({ ...c, protegida: InvCat.PROTEGIDAS.includes(c.chave) })));
    throw e;
  }
});

function ler(b = {}) {
  const out = {};
  if (b.nome !== undefined) out.nome = String(b.nome || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (b.icone !== undefined) out.icone = String(b.icone || '').trim();
  if (b.grupo !== undefined) out.grupo = String(b.grupo || '');
  return out;
}
function conferir(c, novo) {
  if (novo && !c.nome) return 'Informe o nome da categoria.';
  if (c.nome !== undefined && !c.nome) return 'O nome não pode ficar vazio.';
  if (c.icone !== undefined && !ICONE_OK.test(c.icone)) return 'Escolha um ícone da lista.';
  if (c.grupo !== undefined && !InvCat.GRUPOS.includes(c.grupo)) return 'Escolha se é equipamento, periférico ou consumível.';
  return null;
}
const duplicada = (e) => String(e.message).includes('uq_inv_categorias_nome');
// chave nova a partir do nome: CAT_CADEIRAS, CAT_CABOS_2...
async function chaveNova(nome) {
  const base = `CAT_${String(nome).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'NOVA'}`;
  const usadas = new Set((await query('SELECT chave FROM inv_categorias WHERE chave LIKE $1', [`${base}%`])).rows.map((r) => r.chave));
  if (!usadas.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!usadas.has(`${base}_${i}`)) return `${base}_${i}`;
  return `${base}_${Date.now()}`;
}
const recarregar = () => { if (!isPreview()) InvCat.carregar().catch(() => {}); };

router.post('/', async (req, res) => {
  if (!podeEditar(req.user)) return negar(res);
  const c = ler(req.body);
  if (!c.grupo) c.grupo = 'equipamento';
  if (!c.icone) c.icone = 'bi-box';
  const erro = conferir(c, true);
  if (erro) return res.status(422).json({ error: erro });
  try {
    const chave = await chaveNova(c.nome);
    const { rows } = await query(
      `INSERT INTO inv_categorias (chave, nome, icone, grupo, ordem)
       VALUES ($1, $2, $3, $4, COALESCE((SELECT max(ordem) FROM inv_categorias), 0) + 10) RETURNING *`,
      [chave, c.nome, c.icone, c.grupo]);
    recarregar();
    res.status(201).json({ ...rows[0], protegida: false, itens: 0, materiais: 0 });
  } catch (e) {
    if (duplicada(e)) return res.status(409).json({ error: 'Já existe uma categoria com esse nome nesse tipo.' });
    throw e;
  }
});

router.patch('/:chave', async (req, res) => {
  if (!podeEditar(req.user)) return negar(res);
  const atual = (await query('SELECT * FROM inv_categorias WHERE chave = $1', [req.params.chave])).rows[0];
  if (!atual) return res.status(404).json({ error: 'Categoria não encontrada.' });
  const c = ler(req.body);
  const erro = conferir(c, false);
  if (erro) return res.status(422).json({ error: erro });
  if (c.grupo !== undefined && c.grupo !== atual.grupo) {
    // as do sistema são o padrão de cada tipo: o tipo delas não muda
    if (InvCat.PROTEGIDAS.includes(atual.chave)) return res.status(422).json({ error: 'Essa categoria é do sistema: dá para mudar o nome e o ícone, mas não o tipo.' });
    const mats = (await query('SELECT count(*)::int AS n FROM materials WHERE asset_type = $1', [atual.chave])).rows[0].n;
    if (mats) return res.status(422).json({ error: `Há ${mats} material(is) nesta categoria. Mude a categoria deles antes de trocar o tipo.` });
  }
  const sets = []; const params = [atual.chave];
  for (const k of ['nome', 'icone', 'grupo']) if (c[k] !== undefined) { params.push(c[k]); sets.push(`${k} = $${params.length}`); }
  if (!sets.length) return res.status(422).json({ error: 'Nada para alterar.' });
  try {
    const { rows } = await query(`UPDATE inv_categorias SET ${sets.join(', ')}, updated_at = now() WHERE chave = $1 RETURNING *`, params);
    recarregar();
    res.json({ ...rows[0], protegida: InvCat.PROTEGIDAS.includes(rows[0].chave) });
  } catch (e) {
    if (duplicada(e)) return res.status(409).json({ error: 'Já existe uma categoria com esse nome nesse tipo.' });
    throw e;
  }
});

// Excluir: os itens do inventário, os materiais e as linhas de pedido que usam a categoria vão para ?mover_para=
router.delete('/:chave', async (req, res) => {
  if (!podeEditar(req.user)) return negar(res);
  const atual = (await query('SELECT * FROM inv_categorias WHERE chave = $1', [req.params.chave])).rows[0];
  if (!atual) return res.status(404).json({ error: 'Categoria não encontrada.' });
  if (InvCat.PROTEGIDAS.includes(atual.chave)) return res.status(422).json({ error: 'Essa categoria é do sistema: dá para mudar o nome e o ícone, mas não excluir.' });
  const uso = (await query(
    `SELECT (SELECT count(*)::int FROM assets WHERE type = $1) AS itens,
            (SELECT count(*)::int FROM materials WHERE asset_type = $1) AS materiais,
            (SELECT count(*)::int FROM ticket_materials WHERE asset_type = $1) AS pedidos`, [atual.chave])).rows[0];
  const emUso = uso.itens + uso.materiais + uso.pedidos > 0;
  const destino = String(req.query.mover_para || '');
  if (emUso) {
    if (!destino) return res.status(422).json({ error: 'Essa categoria está em uso: escolha para qual categoria vão os itens.', uso });
    const dest = (await query('SELECT chave, grupo FROM inv_categorias WHERE chave = $1', [destino])).rows[0];
    if (!dest || dest.chave === atual.chave) return res.status(422).json({ error: 'Escolha outra categoria para receber os itens.' });
    if (dest.grupo !== atual.grupo) return res.status(422).json({ error: 'Os itens só podem ir para uma categoria do mesmo tipo.' });
  }
  await withTransaction(async (q) => {
    if (emUso) {
      await q('UPDATE assets SET type = $2 WHERE type = $1', [atual.chave, destino]);
      await q('UPDATE materials SET asset_type = $2 WHERE asset_type = $1', [atual.chave, destino]);
      await q('UPDATE ticket_materials SET asset_type = $2 WHERE asset_type = $1', [atual.chave, destino]);
    }
    await q('DELETE FROM inv_categorias WHERE chave = $1', [atual.chave]);
  });
  recarregar();
  res.json({ ok: true, movidos: emUso ? uso : null });
});

module.exports = router;
