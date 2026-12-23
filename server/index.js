const http = require('http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');
const multer = require('multer');

const config = require('./config');
const { initSocket } = require('./services/realtime');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const entityRoutes = require('./routes/entities');
const categoryRoutes = require('./routes/categories');
const ticketRoutes = require('./routes/tickets');
const dashboardRoutes = require('./routes/dashboard');
const settingRoutes = require('./routes/settings');
const notificationRoutes = require('./routes/notifications');
const backupRoutes = require('./routes/backup');
const whatsappRoutes = require('./routes/whatsapp');
const inventoryRoutes = require('./routes/inventory');
const locationRoutes = require('./routes/locations');
const impactLevelRoutes = require('./routes/impactLevels');
const resolutionCauseRoutes = require('./routes/resolutionCauses');
const permissionRoutes = require('./routes/permissions');
const materialRoutes = require('./routes/materials');
const invCategoriaRoutes = require('./routes/invCategorias');
const InvCat = require('./services/invCategorias');
const optionProfileRoutes = require('./routes/optionProfiles');
const chatRoutes = require('./routes/chat');
const stockRoutes = require('./routes/stock');
const stockReasonRoutes = require('./routes/stockReasons');
const pedidoRoutes = require('./routes/pedidos');
const orcimRoutes = require('./routes/orcim');
const rotaRoutes = require('./routes/rotas');
const relatorioRoutes = require('./routes/relatorios');
const manutencaoRoutes = require('./routes/manutencoes');
const feedbackRoutes = require('./routes/feedback');
const avisoRoutes = require('./routes/avisos');
const consultaRoutes = require('./routes/consulta'); // Consulta Operacional (09/12/2026)
const backupService = require('./services/backup');
const maintenanceAlerts = require('./services/maintenanceAlerts');

const app = express();
const server = http.createServer(app);

app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: false, // ajustavel conforme necessidade do dept
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors());
// (04/12/2026) gzip: JSON da API acima de 2 KB e os arquivos da tela (services/compressao.js)
const { jsonComprimido, estaticoComprimido } = require('./services/compressao');
app.use('/api', jsonComprimido);
// Integração SGO (pedidos de TI): rota pública com chave própria (x-sge-chave), corpo maior por causa das fotos
const publicoSgoRoutes = require('./routes/publicoSgo');
const integracaoRoutes = require('./routes/integracao');
app.use('/api/publico', rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas requisições. Tente de novo em 1 minuto.' } }));
app.use('/api/publico/sgo', express.json({ limit: '32mb' }), (err, req, res, next) => {
  if (err) return res.status(err.type === 'entity.too.large' ? 413 : 400).json({ erro: err.type === 'entity.too.large' ? 'Pedido grande demais (até 32 MB).' : 'O corpo precisa ser um JSON válido.' });
  return next();
}, publicoSgoRoutes);
// Integração com o sistema de T.I. do Grupo Beija-flor: inventário e compras, só leitura, chave da origem "ti"
app.use('/api/publico/ti', require('./routes/publicoTi'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
if (config.env !== 'production') app.use(morgan('dev'));

// Limite de tentativas no login
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas de login. Tente novamente em 15 minutos.' },
});
app.use('/api/auth/login', loginLimiter);

// (22/12/2026) inventário ligado ou desligado em Configurações: as rotas dele só respondem com ele ligado
const inventario = require('./services/inventario');
app.use('/api', inventario.acompanhar);
app.use(['/api/inventory', '/api/stock', '/api/stock-reasons', '/api/orcim', '/api/manutencoes'], inventario.exigir);

// Rotas da API
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/entities', entityRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/integracao', integracaoRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/settings', settingRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/impact-levels', impactLevelRoutes);
app.use('/api/resolution-causes', resolutionCauseRoutes);
app.use('/api/permissions', permissionRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/inv-categorias', invCategoriaRoutes);
app.use('/api/option-profiles', optionProfileRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/stock-reasons', stockReasonRoutes);
app.use('/api/pedidos', pedidoRoutes);
app.use('/api/orcim', orcimRoutes);
app.use('/api/rotas', rotaRoutes);
app.use('/api/relatorios', relatorioRoutes);
app.use('/api/manutencoes', manutencaoRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/avisos', avisoRoutes);
app.use('/api/entregas', require('./routes/entregas')); // (23/12/2026) rubrica de quem recebeu o item
app.use('/api/ocorrencias', require('./routes/ocorrencias')); // (21/12/2026) Ocorrências: só a equipe da ORCIM
app.use('/api/consulta', consultaRoutes);
app.use('/api/ux', require('./routes/ux'));

// Garante que handlers assincronos lancados virem resposta 500 (nao crash)
const wrapAsync = (fn) => {
  if (fn.__protegido) return fn;
  const w = (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  w.__protegido = true;
  return w;
};
function wrapRouter(r) {
  (r.stack || []).forEach((layer) => {
    if (layer.route && Array.isArray(layer.route.stack)) {
      layer.route.stack.forEach((h) => {
        if (h.method && h.handle) h.handle = wrapAsync(h.handle);
      });
    } else if (layer.handle && layer.handle.stack) {
      wrapRouter(layer.handle);
    }
  });
}
// (21/12/2026) todas as rotas montadas em /api (antes só 18 de 31: um erro no chat, estoque, pedidos, rotas,
//   relatórios, manutenções, avisos, feedback, consulta, UX ou integração deixava a tela esperando para sempre)
(app._router && app._router.stack ? app._router.stack : []).forEach((layer) => {
  if (layer.name === 'router' && layer.handle) wrapRouter(layer.handle);
});

process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err?.message || err);
});


// Arquivos estaticos
// /uploads publico serve SO as imagens do sistema (logo e fundo), que ficam
// na raiz da pasta. Anexos de chamados e fotos de equipamentos ficam em
// subpastas e so saem pelas rotas com login (que conferem o acesso).
app.use('/uploads', (req, res, next) => {
  const nome = decodeURIComponent(req.path || '');
  if (nome.slice(1).includes('/') || nome.includes('\\') || !/\.(png|jpe?g|webp|gif)$/i.test(nome)) {
    return res.status(404).json({ error: 'Arquivo não encontrado.' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(config.uploadsDir, { fallthrough: false, index: false, dotfiles: 'deny' }));
app.use('/vendor', estaticoComprimido(path.join(config.publicDir, 'vendor'), { index: false }));
app.use('/vendor', express.static(path.join(config.publicDir, 'vendor'), { index: false }));
app.use(estaticoComprimido(config.publicDir));
app.use(express.static(config.publicDir));

// API 404
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// Healthcheck
app.get('/healthz', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Erros gerais
app.use((err, req, res, next) => {
  console.error('[error]', err.message, err.stack);
  if (err instanceof multer?.MulterError) {
    return res.status(400).json({ error: err.message });
  }
  // (21/12/2026) erro do banco ou do código: uma mensagem em português, sem o texto técnico (que fica só no registro acima)
  const doBanco = typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code);
  if (doBanco && ['22P02', '22003', '22007', '22008'].includes(err.code)) return res.status(400).json({ error: 'Algum dado enviado está num formato inválido.' });
  if (doBanco && err.code === '23505') return res.status(409).json({ error: 'Já existe um cadastro com esses dados.' });
  if (doBanco || err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError) {
    return res.status(500).json({ error: 'Não foi possível concluir agora. Tente de novo.' });
  }
  res.status(err.status || 500).json({ error: err.message || 'Erro interno do servidor.' });
});

// SPA fallback para paginas estaticas
app.get(/^\/(?!api|uploads|vendor|healthz).*/, (req, res) => {
  res.sendFile(path.join(config.publicDir, 'app.html'));
});

initSocket(server);
backupService.startScheduler();
require('./services/pausas').startScheduler(); // chamados em pausa voltam para a fila na data marcada
require('./services/fechamento').startScheduler(); // resolvido vira fechado quando acaba o prazo para reabrir
require('./services/sefaz').startScheduler(); // SEFAZ MG no ar? a cada 5 min (Consulta Operacional)
maintenanceAlerts.startScheduler();

server.listen(config.port, () => {
  // (22/12/2026) o banco está na versão que este sistema usa? (depois de atualizar o código sem rodar o npm run init, não está)
  backupService.versoes().then((v) => {
    if (!v.confere) console.warn(`[banco] o banco está na versão ${v.aplicada ? v.aplicada.numero : 'sem número'} e o sistema ${v.sistema} usa a ${v.banco}: rode npm run init.`);
  }).catch(() => {});
  console.log('==============================================================');
  console.log(` Central de Serviços - rodando em ${config.publicUrl}`);
  console.log(` Modo: ${config.env}  |  Banco: ${config.db.name}@${config.db.host}`);
  console.log('==============================================================');
  // categorias do inventário (nome, ícone e tipo de cada uma): carrega do banco para as rotas conferirem
  InvCat.carregar().catch(() => {});
});
