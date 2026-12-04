const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const regrasArquivo = require('../uploadRules');
const { query } = require('../db');
const { requireAuth, isMaster, has } = require('../middleware/auth');
const notify = require('../services/notify');

// Materiais que podem ser pedidos num chamado ("Pedido de material").
//  - leitura: todos os usuários logados (só os ativos; ?all=true para quem edita)
//  - criar/editar/desativar: quem tem a permissão "Editar a lista de materiais"
//    (Perfis e permissões; o Administrador Mestre sempre pode)
const router = express.Router();

// Foto do material (ajuda a identificar o item no catálogo da requisição). <img> não manda o cabeçalho: aceita ?token=
router.get('/:id(\\d+)/foto', (req, res, next) => {
  if (!req.headers.authorization && req.query.token) req.headers.authorization = 'Bearer ' + String(req.query.token);
  return requireAuth(req, res, async () => {
    try {
      const m = (await query('SELECT foto_path, foto_mime FROM materials WHERE id = $1', [req.params.id])).rows[0];
      if (!m || !m.foto_path) return res.status(404).json({ error: 'Esse material não tem foto.' });
      const arq = path.join(config.uploadsDir, 'materiais', path.basename(m.foto_path));
      if (!fs.existsSync(arq)) return res.status(404).json({ error: 'Arquivo não encontrado.' });
      res.set('Cache-Control', 'private, max-age=86400');
      res.type(m.foto_mime || 'image/jpeg').sendFile(path.resolve(arq));
    } catch (e) { next(e); }
  });
});

router.use(requireAuth);
const podeEditar = (u) => isMaster(u) || has(u, 'materials.manage');

// tipos de material: consumível (papel, toner), periférico (mouse, teclado) e equipamento (com etiqueta: notebook, monitor)
const TIPOS_MAT = ['consumivel', 'periferico', 'equipamento'];
// categoria no inventário: as de Cadastros > Materiais > Categorias (todo material tem uma, do mesmo tipo dele)
const InvCat = require('../services/invCategorias');

router.get('/', async (req, res) => {
  const todos = req.query.all === 'true' && podeEditar(req.user);
  const conds = []; const params = [];
  if (!todos) conds.push('m.active');
  if (TIPOS_MAT.includes(String(req.query.tipo || ''))) { params.push(req.query.tipo); conds.push(`m.tipo = $${params.length}`); }
  const { rows } = await query(
    `SELECT m.*, (SELECT count(*)::int FROM ticket_materials tm WHERE tm.material_id = m.id) AS pedidos
     FROM materials m ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''} ORDER BY CASE m.tipo WHEN 'equipamento' THEN 1 WHEN 'periferico' THEN 2 ELSE 3 END, m.sort_order, m.name`, params);
  res.json(rows);
});

const fotoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = path.join(config.uploadsDir, 'materiais'); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${req.params.id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${regrasArquivo.extensaoSegura(file.originalname)}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = regrasArquivo.extensao(file.originalname);
    if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext) && regrasArquivo.aceitaArquivo(file)) cb(null, true);
    else cb(new Error('Use uma foto JPG, PNG ou WEBP (até 5 MB).'));
  },
});
const apagarFoto = (p) => { if (p) { try { fs.unlinkSync(path.join(config.uploadsDir, 'materiais', path.basename(p))); } catch { /* já não existe */ } } };

// Colocar / trocar a foto (campo "foto")
router.post('/:id(\\d+)/foto', (req, res, next) => (podeEditar(req.user) ? next() : res.status(403).json({ error: 'Apenas administradores editam a lista de materiais.' })),
  (req, res, next) => fotoUpload.single('foto')(req, res, (err) => (err ? res.status(422).json({ error: err.message }) : next())),
  async (req, res) => {
    if (!req.file) return res.status(422).json({ error: 'Escolha a foto.' });
    const ruim = regrasArquivo.conferirGravados([req.file]);
    if (ruim) { regrasArquivo.apagarGravados([req.file]); return res.status(422).json({ error: ruim }); }
    const antes = (await query('SELECT foto_path FROM materials WHERE id = $1', [req.params.id])).rows[0];
    if (!antes) { regrasArquivo.apagarGravados([req.file]); return res.status(404).json({ error: 'Material não encontrado.' }); }
    await query('UPDATE materials SET foto_path = $2, foto_mime = $3, foto_em = now() WHERE id = $1', [req.params.id, `materiais/${req.file.filename}`, req.file.mimetype]);
    apagarFoto(antes.foto_path);
    res.json({ ok: true });
  });

// Remover a foto: o material volta para o ícone padrão
router.delete('/:id(\\d+)/foto', async (req, res) => {
  if (!podeEditar(req.user)) return res.status(403).json({ error: 'Apenas administradores editam a lista de materiais.' });
  const antes = (await query('SELECT foto_path FROM materials WHERE id = $1', [req.params.id])).rows[0];
  if (!antes) return res.status(404).json({ error: 'Material não encontrado.' });
  await query('UPDATE materials SET foto_path = NULL, foto_mime = NULL, foto_em = now() WHERE id = $1', [req.params.id]);
  apagarFoto(antes.foto_path);
  res.json({ ok: true });
});

// Ícones escolhidos no cadastro: o mesmo ícone aparece nos pedidos e no inventário (itens com o mesmo nome)
router.get('/icones', async (req, res) => {
  const { rows } = await query("SELECT name, icone FROM materials WHERE icone IS NOT NULL AND icone <> ''");
  res.json(rows);
});

// Reordenar a lista (por categoria no inventário, ícone ou ordem alfabética, escolhido na tela):
//   recebe os ids na ordem nova e grava 10, 20, 30... (a requisição mostra nessa ordem, dentro de cada tipo)
router.put('/ordem', async (req, res) => {
  if (!podeEditar(req.user)) return res.status(403).json({ error: 'Apenas administradores editam a lista de materiais.' });
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((x) => String(x)).filter((x) => /^\d+$/.test(x)) : [];
  if (!ids.length || ids.length > 2000 || new Set(ids).size !== ids.length) return res.status(422).json({ error: 'Lista de materiais inválida.' });
  const { rowCount } = await query(
    `UPDATE materials m SET sort_order = v.ord * 10
     FROM unnest($1::bigint[]) WITH ORDINALITY AS v(id, ord) WHERE m.id = v.id`, [ids]);
  res.json({ ok: true, atualizados: rowCount });
});

// Sugestões dos usuários: itens que não estavam na lista ao abrir a requisição (ainda sem cadastro)
router.get('/sugestoes', async (req, res) => {
  if (!podeEditar(req.user)) return res.status(403).json({ error: 'Apenas quem edita a lista de materiais vê as sugestões.' });
  const { rows } = await query(
    `SELECT tm.id, tm.name, tm.quantity, tm.tipo, tm.ticket_id, t.title, t.created_at, u.name AS pedido_por, l.name AS location_name
     FROM ticket_materials tm JOIN tickets t ON t.id = tm.ticket_id
     LEFT JOIN users u ON u.id = t.requester_id LEFT JOIN locations l ON l.id = COALESCE(tm.location_id, t.location_id)
     WHERE tm.sugestao AND tm.material_id IS NULL AND tm.status <> 'cancelado' AND t.status <> 7
     ORDER BY tm.id DESC LIMIT 100`);
  res.json(rows);
});

function ler(b = {}) {
  const txt = (v) => (v === undefined ? undefined : (v === null || String(v).trim() === '' ? null : String(v).trim()));
  return {
    name: txt(b.name), unit: txt(b.unit), description: txt(b.description),
    active: b.active === undefined ? undefined : !!b.active,
    sort_order: b.sort_order === undefined ? undefined : (parseInt(b.sort_order, 10) || 0),
    tipo: b.tipo === undefined ? undefined : (TIPOS_MAT.includes(String(b.tipo)) ? String(b.tipo) : 'periferico'),
    asset_type: b.asset_type === undefined ? undefined : (InvCat.existe(String(b.asset_type)) ? String(b.asset_type) : null),
    // ícone escolhido na lista (classe do Bootstrap Icons); vazio volta para o automático pelo nome
    icone: b.icone === undefined ? undefined : (/^bi-[a-z0-9-]{1,40}$/.test(String(b.icone || '')) ? String(b.icone) : null),
  };
}
const duplicado = (e) => String(e.message).includes('uq_materials_name');
// todo material tem categoria no inventário, do mesmo tipo dele (equipamento, periférico ou consumível)
const catDoTipo = (tipo, cat) => (cat && InvCat.grupo(cat) === tipo ? cat : InvCat.PADRAO_DO_TIPO[tipo] || 'PERIPHERAL');

router.post('/', async (req, res) => {
  if (!podeEditar(req.user)) return res.status(403).json({ error: 'Apenas administradores editam a lista de materiais.' });
  const b = ler(req.body);
  if (!b.name) return res.status(422).json({ error: 'Informe o nome do material.' });
  b.asset_type = catDoTipo(b.tipo || 'periferico', b.asset_type);
  try {
    const { rows } = await query(
      `INSERT INTO materials (name, unit, description, active, sort_order, tipo, asset_type, icone)
       VALUES ($1, $2, $3, COALESCE($4, TRUE), COALESCE($5, 0), COALESCE($6, 'periferico'), $7, $8) RETURNING *`,
      [b.name, b.unit || null, b.description || null, b.active, b.sort_order, b.tipo, b.asset_type, b.icone || null]);
    // veio de uma sugestão: o material novo entra no pedido de quem sugeriu, e a pessoa é avisada
    if (/^\d+$/.test(String(req.body?.de_sugestao || ''))) await ligarSugestao(req.body.de_sugestao, rows[0], req.user);
    res.status(201).json(rows[0]);
  } catch (e) {
    if (duplicado(e)) return res.status(409).json({ error: 'Já existe um material com esse nome.' });
    res.status(400).json({ error: 'Não foi possível salvar.', details: e.message });
  }
});

router.patch('/:id', async (req, res) => {
  if (!podeEditar(req.user)) return res.status(403).json({ error: 'Apenas administradores editam a lista de materiais.' });
  const b = ler(req.body);
  if (b.name === null) return res.status(422).json({ error: 'O nome não pode ficar vazio.' });
  if (b.tipo !== undefined || b.asset_type !== undefined) {
    const cur = (await query('SELECT tipo, asset_type FROM materials WHERE id = $1', [req.params.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Material não encontrado.' });
    b.asset_type = catDoTipo(b.tipo || cur.tipo, b.asset_type !== undefined ? b.asset_type : cur.asset_type);
  }
  const sets = []; const params = [req.params.id];
  for (const k of ['name', 'unit', 'description', 'active', 'sort_order', 'tipo', 'asset_type', 'icone']) {
    if (b[k] !== undefined) { params.push(b[k]); sets.push(`${k} = $${params.length}`); }
  }
  if (!sets.length) return res.status(422).json({ error: 'Nada para alterar.' });
  try {
    const { rows } = await query(`UPDATE materials SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
    if (!rows.length) return res.status(404).json({ error: 'Material não encontrado.' });
    res.json(rows[0]);
  } catch (e) {
    if (duplicado(e)) return res.status(409).json({ error: 'Já existe um material com esse nome.' });
    res.status(400).json({ error: 'Não foi possível salvar.', details: e.message });
  }
});

// Material já pedido em algum chamado é só desativado (o histórico continua)
router.delete('/:id', async (req, res) => {
  if (!podeEditar(req.user)) return res.status(403).json({ error: 'Apenas administradores editam a lista de materiais.' });
  const usado = await query('SELECT 1 FROM ticket_materials WHERE material_id = $1 LIMIT 1', [req.params.id]);
  if (usado.rows.length) {
    await query('UPDATE materials SET active = FALSE WHERE id = $1', [req.params.id]);
    return res.json({ ok: true, message: 'Material já foi pedido antes; ficou inativo.' });
  }
  await query('DELETE FROM materials WHERE id = $1', [req.params.id]);
  res.json({ ok: true, message: 'Material removido.' });
});

async function ligarSugestao(tmId, mat, user) {
  const tipoInv = InvCat.doMaterial(mat.tipo, mat.asset_type);
  const tm = (await query(
    `UPDATE ticket_materials SET material_id = $2, name = $3, unit = COALESCE($4, unit), tipo = $5,
            asset_type = CASE WHEN status = 'solicitado' THEN $6 ELSE asset_type END,
            destino = CASE WHEN $5 = 'consumivel' AND destino IS NULL THEN 'nenhum' ELSE destino END
     WHERE id = $1 AND sugestao AND material_id IS NULL RETURNING ticket_id, quantity`,
    [tmId, mat.id, mat.name, mat.unit, mat.tipo, tipoInv])).rows[0];
  if (!tm) return;
  const t = (await query('SELECT id, requester_id FROM tickets WHERE id = $1', [tm.ticket_id])).rows[0];
  const texto = `A sugestão virou material cadastrado: ${tm.quantity} ${mat.unit || 'un'} · ${mat.name}. Já está no pedido.`;
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [t.id, user.id, `Requisição de materiais — ${texto}`]);
  if (t.requester_id && String(t.requester_id) !== String(user.id)) {
    await notify.createInApp(t.requester_id, `Seu pedido #${t.id}: o item que você sugeriu foi cadastrado`, texto, t.id, '#/meus-pedidos', 'item').catch(() => {});
  }
}

module.exports = router;
