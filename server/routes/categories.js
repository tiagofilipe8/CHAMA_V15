const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const config = require('../config');
const regrasArquivo = require('../uploadRules');
const { query } = require('../db');
const { requireAuth, requireRoles, isStaff, has, canAccessEntity } = require('../middleware/auth');
const { perfilDaEmpresa, lerPerfil, doPerfil, travaPadrao, PADRAO_TRAVADO } = require('./optionProfiles');

const router = express.Router();
router.use(requireAuth);

// Categorias:
//   kind = 'complex' -> arvore detalhada (ex.: Rede > Problemas de conexão > DNS)
//   kind = 'simple'  -> lista facil (com icone) que aponta para uma complexa (maps_to_id).
// O chamado sempre fica gravado na categoria complexa, entao os relatorios sao iguais
// para todas as empresas; a simples e so a forma de mostrar para o usuario.

const SELECT = `
  SELECT c.*, chama_category_path(c.id) AS path,
         chama_category_path(c.maps_to_id) AS maps_to_path,
         (SELECT count(*) FROM tickets t
          WHERE (t.category_id = c.id OR t.simple_category_id = c.id) AND t.status NOT IN (6,7)) AS open_tickets
  FROM categories c`;

// Lista de um perfil de opções (?profile_id=; sem ele = Padrão) e opcionalmente ?kind=simple|complex.
// As complexas (arvore antiga) so existem no Padrao.
router.get('/', async (req, res) => {
  const { kind } = req.query;
  const p = await lerPerfil(req.query.profile_id);
  if (p.error) return res.status(404).json({ error: p.error });
  const params = [p.id];
  const conds = [doPerfil('c', 1)];
  if (kind === 'simple' || kind === 'complex') { params.push(kind); conds.push(`c.kind = $${params.length}`); }
  const { rows } = await query(`${SELECT} WHERE ${conds.join(' AND ')} ORDER BY c.kind, c.sort_order, c.name`, params);
  res.json(rows);
});

// Categorias para abrir chamado numa empresa: devolve o modo da empresa e a lista certa.
// A equipe de suporte sempre ve as complexas.
router.get('/for-entity/:entityId', async (req, res) => {
  const { entityId } = req.params;
  if (!canAccessEntity(req.user, entityId)) return res.status(403).json({ error: 'Acesso negado a esta empresa.' });
  const ent = await query('SELECT category_mode FROM entities WHERE id = $1', [entityId]);
  if (!ent.rows.length) return res.status(404).json({ error: 'Empresa não encontrada.' });
  // Só categorias simples, para todos (equipe e usuários)
  // ... do perfil de opções que a empresa usa
  const mode = 'simple';
  const perfil = await perfilDaEmpresa(entityId);
  const { rows } = await query(
    `${SELECT} WHERE c.active AND c.kind = 'simple' AND ${doPerfil('c', 1)} ORDER BY c.sort_order, c.name`, [perfil]);
  res.json({ mode, entity_mode: ent.rows[0].category_mode, profile_id: perfil, categories: rows });
});

function readBody(b = {}) {
  const txt = (v) => (v === undefined ? undefined : (v === null || String(v).trim() === '' ? null : String(v).trim()));
  return {
    name: txt(b.name),
    parent_id: b.parent_id === undefined ? undefined : (b.parent_id || null),
    active: b.active === undefined ? undefined : !!b.active,
    kind: b.kind === undefined ? undefined : (b.kind === 'simple' ? 'simple' : 'complex'),
    maps_to_id: b.maps_to_id === undefined ? undefined : (b.maps_to_id || null),
    icon: txt(b.icon),
    description: txt(b.description),
    examples: txt(b.examples),
    sort_order: b.sort_order === undefined ? undefined : (parseInt(b.sort_order, 10) || 0),
    requires_asset: b.requires_asset === undefined ? undefined : !!b.requires_asset,
  };
}

async function validate(b, currentKind, selfId) {
  const kind = b.kind || currentKind || 'complex';
  if (kind === 'simple') {
    if (b.parent_id) return 'Categorias simples não têm categoria pai (são uma lista).';
    // categorias simples não apontam mais para complexas (o chamado grava direto nelas)
  } else {
    if (b.maps_to_id) return 'Somente categorias simples apontam para outra categoria.';
    if (b.parent_id) {
      if (selfId && String(b.parent_id) === String(selfId)) return 'Uma categoria não pode ser pai dela mesma.';
      const { rows } = await query('SELECT kind FROM categories WHERE id = $1', [b.parent_id]);
      if (!rows.length || rows[0].kind !== 'complex') return 'A categoria pai precisa ser complexa.';
      if (selfId) {
        // evita ciclos: a nova "mae" nao pode estar abaixo desta categoria
        const loop = await query(
          `WITH RECURSIVE d AS (SELECT id FROM categories WHERE id = $1
             UNION ALL SELECT c.id FROM categories c JOIN d ON c.parent_id = d.id)
           SELECT 1 FROM d WHERE id = $2`, [selfId, b.parent_id]);
        if (loop.rows.length) return 'A categoria pai não pode ser uma subcategoria desta.';
      }
    }
  }
  return null;
}

router.post('/', requireRoles('admin'), async (req, res) => {
  const b = readBody(req.body);
  if (!b.name) return res.status(422).json({ error: 'Informe o nome da categoria.' });
  // só dá para criar dentro de um perfil de opções (o Padrão não muda)
  const p = await lerPerfil(req.body?.profile_id);
  if (p.error) return res.status(422).json({ error: p.error });
  if (!p.id) return res.status(403).json({ error: PADRAO_TRAVADO });
  const err = await validate(b, null, null);
  if (err) return res.status(422).json({ error: err });
  const kind = 'simple';
  const { rows } = await query(
    `INSERT INTO categories (name, parent_id, active, kind, maps_to_id, icon, description, examples, sort_order, profile_id, requires_asset)
     VALUES ($1, NULL, COALESCE($2, TRUE), $3, NULL, $4, $5, $6, COALESCE($7, 0), $8, COALESCE($9, FALSE)) RETURNING id`,
    [b.name, b.active, kind, b.icon || null, b.description || null, b.examples || null, b.sort_order, p.id, b.requires_asset]);
  const full = await query(`${SELECT} WHERE c.id = $1`, [rows[0].id]);
  res.status(201).json(full.rows[0]);
});

router.patch('/:id', requireRoles('admin'), async (req, res) => {
  const cur = await query('SELECT * FROM categories WHERE id = $1', [req.params.id]);
  if (!cur.rows.length) return res.status(404).json({ error: 'Categoria não encontrada.' });
  if (cur.rows[0].profile_id == null) return res.status(403).json({ error: PADRAO_TRAVADO });
  const b = readBody(req.body);
  if (b.kind && b.kind !== cur.rows[0].kind) {
    return res.status(422).json({ error: 'Não é possível trocar o tipo de uma categoria existente. Crie uma nova.' });
  }
  const err = await validate(b, cur.rows[0].kind, req.params.id);
  if (err) return res.status(422).json({ error: err });
  const fields = [];
  const params = [req.params.id];
  for (const k of ['name', 'parent_id', 'active', 'icon', 'description', 'examples', 'sort_order', 'requires_asset']) {
    if (b[k] !== undefined) { params.push(b[k]); fields.push(`${k} = $${params.length}`); }
  }
  if (b.name === null) return res.status(422).json({ error: 'O nome não pode ficar vazio.' });
  if (!fields.length) return res.status(422).json({ error: 'Nenhum campo para atualizar.' });
  try {
    await query(`UPDATE categories SET ${fields.join(', ')} WHERE id = $1`, params);
    const full = await query(`${SELECT} WHERE c.id = $1`, [req.params.id]);
    res.json(full.rows[0]);
  } catch (e) {
    res.status(400).json({ error: 'Não foi possível atualizar.', details: e.message });
  }
});

router.delete('/:id', requireRoles('admin'), async (req, res) => {
  const trava = await travaPadrao('categories', req.params.id);
  if (trava) return res.status(403).json({ error: trava });
  const used = await query(
    `SELECT (SELECT count(*)::int FROM tickets WHERE category_id = $1 OR simple_category_id = $1) AS t,
            (SELECT count(*)::int FROM categories WHERE maps_to_id = $1 OR parent_id = $1) AS c`, [req.params.id]);
  if (used.rows[0].t > 0 || used.rows[0].c > 0) {
    await query(`UPDATE categories SET active = FALSE WHERE id = $1`, [req.params.id]);
    return res.json({ ok: true, message: 'Categoria em uso (chamados ou outras categorias ligadas a ela); foi desativada.' });
  }
  await query(`DELETE FROM categories WHERE id = $1`, [req.params.id]);
  res.json({ ok: true, message: 'Categoria removida.' });
});

// ---------------------------------------------------------------------
// Antes de abrir o chamado (07/12/2026): o checklist de cada categoria (passos fáceis para a pessoa tentar sozinha).
//   Vale também nas categorias do perfil Padrão: não muda a lista de categorias, só o que aparece antes de abrir.
//   PUT  /categories/:id/antes-de-abrir          { ligado, intro, tempo_minimo, passos: [{ texto, espera, foto }] } (mestre)
//   POST /categories/:id/antes-de-abrir/foto     a foto de um passo (PNG, JPG, WEBP ou GIF, até 5 MB) (mestre)
//   GET  /categories/checklist-foto/:arquivo     a foto (quem está logado)
//   POST /categories/:id/antes-de-abrir/resultado { resultado: 'resolveu', passos, segundos } (quem abriu o pop-up)
//   GET  /categories/antes-de-abrir/resumo?dias=30 quantos resolveram sozinhos, abriram ou pularam, por categoria (mestre)
//   O "abriu" e o "pulou" são gravados junto com o chamado (POST /tickets, campo antes_de_abrir).
// ---------------------------------------------------------------------
const pastaFotos = path.join(config.uploadsDir, 'checklists');
fs.mkdirSync(pastaFotos, { recursive: true });
const FOTO_OK = /^chk-\d+-\d+-[a-z0-9]{6}\.(png|jpe?g|webp|gif)$/;
const EXT_FOTO = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];

function lerChecklist(b = {}) {
  const passos = (Array.isArray(b.passos) ? b.passos : []).slice(0, 15).map((p) => ({
    texto: String(p?.texto || '').replace(/\r/g, '').trim().slice(0, 400),
    espera: Math.min(900, Math.max(0, parseInt(p?.espera, 10) || 0)),
    foto: FOTO_OK.test(String(p?.foto || '')) && fs.existsSync(path.join(pastaFotos, String(p.foto))) ? String(p.foto) : null,
  })).filter((p) => p.texto.length >= 3);
  return {
    ligado: !!b.ligado && passos.length > 0,
    intro: String(b.intro || '').replace(/\r/g, '').trim().slice(0, 500),
    tempo_minimo: Math.min(600, Math.max(0, parseInt(b.tempo_minimo, 10) || 0)),
    passos,
  };
}

router.put('/:id(\\d+)/antes-de-abrir', requireRoles('admin'), async (req, res) => {
  const cur = (await query('SELECT id, antes_de_abrir FROM categories WHERE id = $1', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'Categoria não encontrada.' });
  const novo = lerChecklist(req.body);
  if (req.body?.ligado && !novo.passos.length) return res.status(422).json({ error: 'Escreva pelo menos um passo para ligar o checklist.' });
  await query('UPDATE categories SET antes_de_abrir = $2 WHERE id = $1', [cur.id, JSON.stringify(novo)]);
  // fotos que saíram do checklist: apaga o arquivo (se nenhuma outra categoria usa, ex.: a cópia num perfil de opções)
  const agora = new Set(novo.passos.map((p) => p.foto).filter(Boolean));
  for (const f of ((cur.antes_de_abrir || {}).passos || []).map((p) => p.foto).filter((f) => f && !agora.has(f))) {
    const usada = (await query("SELECT 1 FROM categories WHERE antes_de_abrir::text LIKE '%' || $1 || '%' LIMIT 1", [f])).rowCount;
    if (!usada && FOTO_OK.test(f)) { try { fs.unlinkSync(path.join(pastaFotos, f)); } catch { /* já não existe */ } }
  }
  res.json(novo);
});

const uploadFoto = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, pastaFotos),
    filename: (req, file, cb) => cb(null, `chk-${req.params.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}${regrasArquivo.extensao(file.originalname) === '.jpeg' ? '.jpg' : regrasArquivo.extensao(file.originalname)}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (EXT_FOTO.includes(regrasArquivo.extensao(file.originalname)) && regrasArquivo.aceitaArquivo(file)) cb(null, true);
    else cb(new Error('A foto do passo pode ser PNG, JPG, WEBP ou GIF.'));
  },
});
router.post('/:id(\\d+)/antes-de-abrir/foto', requireRoles('admin'), (req, res, next) => {
  uploadFoto.single('foto')(req, res, async (err) => {
    if (err) return res.status(422).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'A foto pode ter até 5 MB.' : err.message });
    try {
      if (!req.file) return res.status(422).json({ error: 'Escolha a foto.' });
      const ruim = regrasArquivo.conferirGravados([req.file]);
      if (ruim) return res.status(422).json({ error: ruim });
      if (!(await query('SELECT 1 FROM categories WHERE id = $1', [req.params.id])).rowCount) {
        regrasArquivo.apagarGravados([req.file]);
        return res.status(404).json({ error: 'Categoria não encontrada.' });
      }
      res.status(201).json({ foto: path.basename(req.file.path) });
    } catch (e) { regrasArquivo.apagarGravados([req.file]); next(e); }
  });
});

router.get('/checklist-foto/:arquivo', async (req, res) => {
  const f = String(req.params.arquivo || '');
  if (!FOTO_OK.test(f)) return res.status(404).json({ error: 'Foto não encontrada.' });
  const arq = path.join(pastaFotos, f);
  if (!fs.existsSync(arq)) return res.status(404).json({ error: 'Foto não encontrada.' });
  res.type(regrasArquivo.tipoCanonico(f));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.resolve(arq));
});

router.post('/:id(\\d+)/antes-de-abrir/resultado', async (req, res) => {
  const c = (await query('SELECT id, name, antes_de_abrir FROM categories WHERE id = $1', [req.params.id])).rows[0];
  if (!c || !((c.antes_de_abrir || {}).passos || []).length) return res.status(404).json({ error: 'Esta categoria não tem checklist.' });
  if (req.body?.resultado !== 'resolveu') return res.status(422).json({ error: 'Aqui só entra o "Resolveu!" (abrir e pular vão com o chamado).' });
  const resp = Array.isArray(req.body?.passos) ? req.body.passos : [];
  const passos = c.antes_de_abrir.passos.map((p, i) => ({ texto: p.texto, resposta: ['fiz', 'nao'].includes(resp[i]?.resposta) ? resp[i].resposta : null }));
  await query(
    `INSERT INTO checklist_resultados (category_id, categoria_nome, user_id, entity_id, location_id, resultado, passos, segundos)
     VALUES ($1, $2, $3, $4, $5, 'resolveu', $6, $7)`,
    [c.id, c.name, req.user.id, req.user.entity_id || null, req.user.location_id || null, JSON.stringify(passos),
      Math.min(36000, Math.max(0, parseInt(req.body?.segundos, 10) || 0))]);
  res.status(201).json({ ok: true });
});

// ---------------------------------------------------------------------
// Opções extras (07/12/2026): "Pedir materiais junto" (botão abaixo da categoria no Abrir chamado) e o kit sugerido.
//   Vale também no Padrão, como o checklist. PUT /categories/:id/extras { materiais, texto, kit: [{ material_id, quantity }] }
// ---------------------------------------------------------------------
router.put('/:id(\\d+)/extras', requireRoles('admin'), async (req, res) => {
  const c = (await query('SELECT id, is_material, is_manutencao FROM categories WHERE id = $1', [req.params.id])).rows[0];
  if (!c) return res.status(404).json({ error: 'Categoria não encontrada.' });
  if (c.is_material || c.is_manutencao) return res.status(422).json({ error: 'Requisição de materiais e Solicitar manutenção já são pedidos: não precisam da opção.' });
  const b = req.body || {};
  const pedidos = (Array.isArray(b.kit) ? b.kit : []).map((k) => ({ material_id: parseInt(k?.material_id, 10), quantity: Math.min(99, Math.max(1, parseInt(k?.quantity, 10) || 1)) }))
    .filter((k) => k.material_id > 0).slice(0, 20);
  const ativos = pedidos.length ? new Set((await query('SELECT id FROM materials WHERE active AND id = ANY($1::bigint[])', [pedidos.map((k) => k.material_id)])).rows.map((r) => String(r.id))) : new Set();
  const vistos = new Set();
  const kit = pedidos.filter((k) => ativos.has(String(k.material_id)) && !vistos.has(k.material_id) && vistos.add(k.material_id));
  const extras = { materiais: !!b.materiais, texto: String(b.texto || '').replace(/\r/g, '').trim().slice(0, 160), kit };
  await query('UPDATE categories SET extras = $2 WHERE id = $1', [c.id, JSON.stringify(extras)]);
  res.json(extras);
});

router.get('/antes-de-abrir/resumo', requireRoles('admin'), async (req, res) => {
  const dias = Math.min(365, Math.max(1, parseInt(req.query.dias, 10) || 30));
  const { rows } = await query(
    `SELECT category_id, count(*) FILTER (WHERE resultado = 'resolveu')::int AS resolveu,
            count(*) FILTER (WHERE resultado = 'abriu')::int AS abriu, count(*) FILTER (WHERE resultado = 'pulou')::int AS pulou
       FROM checklist_resultados WHERE created_at > now() - make_interval(days => $1) GROUP BY category_id`, [dias]);
  res.json({ dias, categorias: Object.fromEntries(rows.map((r) => [String(r.category_id), r])) });
});

module.exports = router;
