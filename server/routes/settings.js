const express = require('express');
const path = require('path');
const multer = require('multer');
const regrasArquivo = require('../uploadRules');
const config = require('../config');
const { query } = require('../db');
const { requireAuth, requireRoles } = require('../middleware/auth');
const settingsStore = require('../services/settingsStore');
const inventario = require('../services/inventario');
const realtime = require('../services/realtime');

const router = express.Router();

// Publico: dados para a tela de login (logo/fundo/nome) e preferencias de voz
router.get('/public', async (req, res) => {
  const s = await settingsStore.getAll();
  res.json({
    app_name: s['app.name'],
    logo: s['app.logo'] ? (s['app.logo'].startsWith('http') ? s['app.logo'] : `${config.publicUrl}${s['app.logo']}`) : '',
    background: s['app.background'] ? (s['app.background'].startsWith('http') ? s['app.background'] : `${config.publicUrl}${s['app.background']}`) : '',
    'app.voice_enabled': s['app.voice_enabled'],
    'app.voice_new_ticket': s['app.voice_new_ticket'],
    chat_enabled: !!s['chat.enabled'],
    feedback_enabled: s['feedback.enabled'] !== false,
    inventario_enabled: s['inventario.enabled'] === true, // (22/12/2026)
    versao: require('../versao').texto,
    versao_data: require('../versao').data,
  });
});

// Público: os dados da Política de privacidade (LGPD), também para a página sem login (/privacidade.html)
router.get('/privacidade', async (req, res) => {
  const s = await settingsStore.getAll();
  const p = s.privacidade && typeof s.privacidade === 'object' ? s.privacidade : {};
  res.json({ app_name: s['app.name'] || 'Central de Serviços', controlador: p.controlador || '', encarregado: p.encarregado || '',
    contato: p.contato || '', atualizada_em: p.atualizada_em || '' });
});

router.use(requireAuth);

// Base da ORCIM (de onde a equipe sai para as rotas): qualquer pessoa logada lê; quem grava é o admin (POST /settings)
router.get('/base-orcim', async (req, res) => {
  const b = (await settingsStore.getAll())['orcim.base'];
  res.json(b && typeof b === 'object' && Number.isFinite(Number(b.latitude)) && Number.isFinite(Number(b.longitude)) ? b : null);
});

router.get('/', requireRoles('admin'), async (req, res) => {
  const s = await settingsStore.getAll(true);
  res.json(s);
});

// (22/12/2026) Inventário: ligar e desligar tem rota própria (vale na hora, para todos, e guarda quem mudou)
router.get('/inventario', requireRoles('admin'), async (req, res) => res.json(await inventario.resumo()));
router.post('/inventario', requireRoles('admin'), async (req, res) => {
  if (typeof (req.body || {}).ligado !== 'boolean') return res.status(422).json({ error: 'Diga se é para ligar ou desligar o inventário.' });
  await inventario.mudar(req.body.ligado, req.user);
  realtime.emitTodos('inventario:mudou', { ligado: req.body.ligado, por: String(req.user.id) });
  res.json(await inventario.resumo());
});

router.post('/', requireRoles('admin'), async (req, res) => {
  const entries = Object.entries(req.body || {}).filter(([k]) => !k.startsWith('inventario.'));
  if (!entries.length) return res.status(422).json({ error: 'Nada para salvar.' });
  // Reforca a lista permitida no servidor
  const clean = entries.filter(([k]) => k in settingsStore.ALLOWED_KEYS);
  try {
    await settingsStore.setMany(clean);
    const settings = await settingsStore.getAll(true);
    res.json(settings);
  } catch (err) {
    res.status(400).json({ error: 'Erro ao salvar configurações.', details: err.message });
  }
});

// Upload de logo/fundo (e futuras imagens do sistema)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadsDir),
  filename: (req, file, cb) => {
    const stamp = Date.now();
    const safe = file.originalname.replace(/\.[^.]*$/, '').replace(/[^\w\-]/g, '_').slice(-40) + regrasArquivo.extensaoSegura(file.originalname);
    cb(null, `${file.fieldname}-${stamp}-${safe}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = regrasArquivo.extensao(file.originalname);
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) && regrasArquivo.aceitaArquivo(file)) cb(null, true);
    else cb(new Error('Somente imagens são permitidas (PNG, JPG, WEBP ou GIF).'));
  },
});

router.post('/upload', requireRoles('admin'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(422).json({ error: 'Envie um arquivo de imagem.' });
  {
    const ruim = regrasArquivo.conferirGravados([req.file]);
    if (ruim) return res.status(422).json({ error: ruim });
  }
  const key = req.body?.key === 'background' ? 'app.background'
    : req.body?.key === 'logo' ? 'app.logo'
    : null;
  const url = `/uploads/${req.file.filename}`;
  if (key) {
    await query(`INSERT INTO settings (key, value, updated_at)
                 VALUES ($1, $2, now())
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, url]);
    await settingsStore.getAll(true);
  }
  res.json({ key, url });
});

module.exports = router;
