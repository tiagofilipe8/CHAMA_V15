// ---------------------------------------------------------------------
// Comprovante da entrega (23/12/2026): o que o técnico registra quando deixa o item no local.
//   fotos do item, a etiqueta da ORCIM (lida pela câmera ou digitada), quem recebeu (nome, cargo e telefone) e a rubrica.
//   Tudo é opcional: a entrega nunca para por falta de foto ou de rubrica.
//   Onde fica: na ficha do item (asset_photos + entrega_itens). O que não tem ficha (consumível, ou inventário desligado)
//   fica no próprio pedido, com as fotos nos anexos do chamado.
//   Telefone e rubrica são dados da pessoa: só a equipe da ORCIM e o Gestor da empresa veem (o Usuário vê nome e cargo).
// ---------------------------------------------------------------------
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const { query } = require('../db');
const regrasArquivo = require('../uploadRules');
const InvCat = require('./invCategorias');
const inventario = require('./inventario');
const { etiquetaLimpa, etiquetaRepetida } = require('./etiquetas');
const selo = require('./entregaSelo'); // (23/12/2026) o código de verificação do comprovante
const ComQuem = require('./comQuem'); // (28/12/2026) o setor e a pessoa com quem o item fica
const { isManager, isMaster, isClient, ehEquipeOrcim, ehContaPessoal, canAccessEntity, locaisPermitidos } = require('../middleware/auth');

const PASTA = path.join(config.uploadsDir, 'entregas');
const TEMP = path.join(PASTA, 'recebendo');
const IMAGEM = ['.jpg', '.jpeg', '.png', '.webp'];
const HORAS_MESMA_RUBRICA = 4;
const erro = (status, msg, extra) => Object.assign(new Error(msg), { status, extra });
const limpa = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;

// ---------------- receber o formulário (fotos + rubrica + dados) ----------------
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { fs.mkdirSync(TEMP, { recursive: true }); cb(null, TEMP); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${regrasArquivo.extensaoSegura(file.originalname)}`),
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: 41, fieldSize: 200 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = regrasArquivo.extensao(file.originalname);
    if (!/^(foto_\d{1,2}|foto_geral|foto_p\d{1,2}_\d{1,2}|assinatura)$/.test(file.fieldname) || !IMAGEM.includes(ext)) return cb(erro(422, 'Só fotos (JPG, PNG ou WebP) entram na entrega.'));
    cb(null, true);
  },
}).any();

function receber(req, res, next) {
  upload(req, res, (e) => {
    if (!e) return next();
    descartar(req);
    const msg = e.code === 'LIMIT_FILE_SIZE' ? 'Cada foto pode ter até 12 MB.' : e.code === 'LIMIT_FILE_COUNT' ? 'No máximo 40 fotos por entrega.' : e.status ? e.message : 'Não deu para receber as fotos. Tente de novo.';
    return res.status(422).json({ error: msg });
  });
}
// apaga o que chegou e não foi usado
const descartar = (req) => regrasArquivo.apagarGravados(req.files || []);

// a etiqueta e as fotos de cada unidade. As fotos vêm em campos com o mesmo começo: foto_0, foto_1… (ou foto_p2_0, na Nova entrega)
function lerUnidades(lista, files, comeco) {
  const unidades = (Array.isArray(lista) ? lista : []).slice(0, 40).map((u, i) => ({
    etiqueta: etiquetaLimpa(u && u.etiqueta), como: u && u.como === 'camera' ? 'camera' : 'digitada', modelo: (limpa(u && u.modelo, 120) || '').toUpperCase() || null,
    fotos: files.filter((f) => f.fieldname === `${comeco}${i}`),
  }));
  const vistas = new Set();
  unidades.forEach((u) => { if (u.etiqueta && vistas.has(u.etiqueta)) throw erro(422, `A etiqueta ${u.etiqueta} foi usada em duas unidades. Cada uma tem a sua.`, { campo: 'etiqueta', etiqueta: u.etiqueta }); if (u.etiqueta) vistas.add(u.etiqueta); });
  return unidades;
}

// Lê o comprovante do pedido (req). null = entrega sem comprovante (ex.: "Recebi" de quem pediu)
function ler(req) {
  if (!req.is('multipart/form-data')) return null;
  const files = req.files || [];
  let d;
  try { d = JSON.parse(req.body.dados || '{}'); } catch { throw erro(422, 'Os dados da entrega chegaram incompletos. Tente de novo.'); }
  const ruim = regrasArquivo.conferirGravados(files);
  if (ruim) throw erro(422, ruim);
  const unidades = lerUnidades(d.unidades, files, 'foto_');
  const r = d.recebeu || {};
  const telefone = String(r.telefone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (telefone && !/^\d{10,11}$/.test(telefone)) throw erro(422, 'O telefone precisa do DDD e do número (10 ou 11 dígitos).', { campo: 'telefone' });
  const comp = {
    destino: d.destino, orcim: d.orcim, unidades,
    recebeu: { nome: limpa(r.nome, 120), cargo: limpa(r.cargo, 80), telefone: telefone || null },
    assinatura: files.find((f) => f.fieldname === 'assinatura') || null,
    assinaturaDe: /^\d+$/.test(String(d.assinatura_de || '')) ? String(d.assinatura_de) : null,
  };
  comp.vazio = !unidades.some((u) => u.etiqueta || u.modelo || u.fotos.length) && !comp.recebeu.nome && !comp.assinatura && !comp.assinaturaDe;
  return comp;
}

// o arquivo da rubrica: a que veio agora, ou a que a mesma pessoa deu há pouco para o mesmo técnico, no mesmo local
async function rubricaDe(q, comp, user, locId) {
  if (comp.assinatura) return `${crypto.randomBytes(16).toString('hex')}.png`;
  if (!comp.assinaturaDe) return null;
  const a = (await q(`SELECT assinatura FROM entregas WHERE id = $1 AND assinatura IS NOT NULL AND anulada_em IS NULL AND entregue_por = $2 AND location_id IS NOT DISTINCT FROM $3
    AND lower(recebeu_nome) IS NOT DISTINCT FROM lower($4::text) AND created_at > now() - make_interval(hours => ${HORAS_MESMA_RUBRICA})`, [comp.assinaturaDe, user.id, locId, comp.recebeu.nome])).rows[0];
  if (!a) throw erro(422, 'Essa assinatura não vale mais para esta entrega. Peça para a pessoa assinar de novo.', { campo: 'assinatura' });
  return a.assinatura;
}
// os nomes daquele dia: ficam escritos no comprovante, mesmo que o local ou a pessoa mude de nome depois
async function nomesDoDia(q, entId, locId) {
  const r = (await q('SELECT (SELECT name FROM entities WHERE id = $1) AS empresa, (SELECT name FROM locations WHERE id = $2) AS local', [entId || null, locId || null])).rows[0];
  return { empresa: r.empresa || null, local: r.local || null };
}
// muda os arquivos de lugar e fecha o comprovante com o código; se algo falhar, nada fica pela metade
async function guardarESelar(q, id, mudar) {
  const mudados = [];
  const desfazer = () => mudados.forEach((p) => { try { fs.unlinkSync(p); } catch { /* já saiu */ } });
  try {
    for (const [de, para] of mudar) { fs.mkdirSync(path.dirname(para), { recursive: true }); fs.renameSync(de, para); mudados.push(para); }
  } catch (x) { desfazer(); console.error('[entrega] arquivos:', x.message); throw erro(500, 'Não deu para guardar as fotos no servidor. A entrega não foi registrada: tente de novo.'); }
  try { return { hash: await selo.selar(q, id), desfazer }; } catch (x) { desfazer(); throw x; }
}

// ---------------- a ficha de cada unidade do item do pedido ----------------
//   Põe as etiquetas no inventário e diz qual unidade é qual ficha. Devolve { itens, par (unidade → ficha), lista (linhas do comprovante), comTag }
//   (28/12/2026) também o nome e o modelo que o técnico escreveu, e com quem ficou (com), que vai em cada linha do comprovante
async function fichasDoItem(q, { ticket, m, ids = [], unidades, user, com = null, nome = null }) {
  const itens = ids.length ? (await q('SELECT id, name, model, asset_tag, controle, entity_id FROM assets WHERE id = ANY($1::bigint[]) ORDER BY array_position($1::bigint[], id) FOR UPDATE', [ids])).rows : [];
  // cada etiqueta vai para a unidade que já tem ela; senão, para uma que ainda não tem nenhuma
  const livres = [...itens]; const par = new Map();
  const tira = (a) => { livres.splice(livres.indexOf(a), 1); return a; };
  const comTag = unidades.filter((u) => u.etiqueta);
  if (itens.length) {
    comTag.forEach((u) => { const a = livres.find((x) => etiquetaLimpa(x.asset_tag) === u.etiqueta); if (a) par.set(u, tira(a)); });
    for (const u of comTag.filter((x) => !par.has(x))) {
      const a = livres.find((x) => !x.asset_tag && x.controle !== 'quantidade');
      if (!a) {
        const tem = livres.map((x) => x.asset_tag).filter(Boolean);
        if (tem.length) throw erro(409, `A etiqueta ${u.etiqueta} não é a do item deste pedido (${tem.join(', ')}). Confira se pegou o item certo.`, { campo: 'etiqueta', etiqueta: u.etiqueta });
        throw erro(422, `Este item é contado por quantidade e não usa etiqueta (${u.etiqueta}).`, { campo: 'etiqueta', etiqueta: u.etiqueta });
      }
      const repetida = await etiquetaRepetida({ tag: u.etiqueta, id: a.id, q });
      if (repetida) throw erro(409, repetida, { campo: 'etiqueta', etiqueta: u.etiqueta });
      par.set(u, tira(a));
      await q('UPDATE assets SET asset_tag = $2 WHERE id = $1', [a.id, u.etiqueta]);
      await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','asset_tag','',$3)", [a.id, user.id, `${u.etiqueta} (na entrega do pedido #${ticket.id})`]);
    }
    // unidade só com foto ou modelo: fica na próxima livre (item contado por quantidade: todas no mesmo registro)
    unidades.filter((u) => !par.has(u) && (u.fotos.length || u.modelo)).forEach((u) => par.set(u, livres.length ? tira(livres[0]) : itens[0]));
  }
  const lida = new Map([...par].map(([u, a]) => [String(a.id), u]));
  const nota = ` (na entrega do pedido #${ticket.id})`; const fica = { ...(com && com.setor ? { setor: com.setor } : {}), ...(com && com.pessoa ? { pessoa: com.pessoa } : {}) };
  const outroNome = nome && ComQuem.chave(nome) !== ComQuem.chave(m.name) ? nome : null;
  for (const a of itens) { const u = lida.get(String(a.id)); await ComQuem.completarFicha(q, a, { nome: outroNome, modelo: u ? u.modelo : null }, user, nota); }
  const semFicha = (unidades.find((u) => u.modelo) || {}).modelo || null;
  const lista = itens.length ? itens.map((a) => {
    const u = lida.get(String(a.id)); const lido = u && u.etiqueta;
    return { nome: a.name, qtd: a.controle === 'quantidade' ? Number(m.quantity) || 1 : 1, un: m.unit || 'un', etiqueta: lido || etiquetaLimpa(a.asset_tag), como: lido ? u.como : null, asset_id: String(a.id), ...(a.model ? { modelo: a.model } : {}), ...fica };
  }) : [{ nome: outroNome || m.name, qtd: Number(m.quantity) || 1, un: m.unit || 'un', etiqueta: comTag.map((u) => u.etiqueta).join(', ') || null, como: comTag.length ? comTag[0].como : null, asset_id: null, ...(semFicha ? { modelo: semFicha } : {}), ...fica }];
  return { itens, par, lista, comTag };
}

// ---------------- gravar (dentro da transação da entrega) ----------------
//   ids: os itens do inventário que receberam a entrega (vazio = consumível ou inventário desligado)
//   sempre: a entrega feita pela janela gera o comprovante com o código mesmo sem nada preenchido (24/12/2026)
//   Devolve { id, fotos, etiquetas, recebeu, rubrica, desfazer() } ou null (nada para guardar)
async function gravar(q, { ticket, m, ids = [], comp, user, sempre = false }) {
  if (!comp || (comp.vazio && !sempre)) return null;
  const locId = m.location_id || ticket.location_id || null;
  const { itens, par, lista, comTag } = await fichasDoItem(q, { ticket, m, ids, unidades: comp.unidades, user, com: await ComQuem.doPedido(q, m) });
  const rubrica = await rubricaDe(q, comp, user, locId);
  const lida = new Map([...par].map(([u, a]) => [String(a.id), u]));
  const nomes = await nomesDoDia(q, ticket.entity_id, locId);
  const e = (await q(`INSERT INTO entregas (ticket_id, ticket_material_id, entity_id, location_id, item_nome, quantity, recebeu_nome, recebeu_cargo, recebeu_telefone, assinatura, entregue_por,
      itens, empresa_nome, local_nome, entregue_por_nome, pedido_num)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16) RETURNING id`,
  [ticket.id, m.id, ticket.entity_id || null, locId, m.name, m.quantity || 1, comp.recebeu.nome, comp.recebeu.cargo, comp.recebeu.telefone, rubrica, user.id,
    JSON.stringify(lista), nomes.empresa, nomes.local, user.name || null, String(ticket.id)])).rows[0];
  await q('UPDATE ticket_materials SET entrega_id = $2 WHERE id = $1', [m.id, e.id]);
  for (const a of itens) {
    const u = lida.get(String(a.id));
    await q('INSERT INTO entrega_itens (entrega_id, asset_id, etiqueta, etiqueta_como) VALUES ($1,$2,$3,$4)', [e.id, a.id, u && u.etiqueta ? u.etiqueta : null, u && u.etiqueta ? u.como : null]);
  }

  // arquivos: grava as linhas e só no fim muda os arquivos de lugar (se algo falhar, nada fica pela metade)
  const mudar = []; let nFotos = 0;
  if (comp.assinatura) mudar.push([comp.assinatura.path, path.join(PASTA, rubrica)]);
  for (const u of comp.unidades) {
    const a = par.get(u);
    for (const f of u.fotos) {
      nFotos += 1;
      const nome = path.basename(f.path); const mostra = `Entrega do pedido ${ticket.id} - foto ${nFotos}${path.extname(nome)}`;
      const sub = a ? ['assets', String(a.id)] : ['tickets', String(ticket.id)];
      const caminho = ['uploads', ...sub, nome].join('/');
      if (a) await q(`INSERT INTO asset_photos (asset_id, file_name, storage_path, mime_type, file_size, caption, uploaded_by, entrega_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [a.id, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size, `Entrega do pedido #${ticket.id}`, user.id, e.id]);
      else await q(`INSERT INTO ticket_attachments (ticket_id, file_name, storage_path, mime_type, file_size, uploaded_by, entrega_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [ticket.id, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size, user.id, e.id]);
      mudar.push([f.path, path.join(config.uploadsDir, ...sub, nome)]);
    }
  }
  const { hash, desfazer } = await guardarESelar(q, e.id, mudar);
  return { id: String(e.id), hash, fotos: nFotos, etiquetas: comTag.map((u) => u.etiqueta), recebeu: comp.recebeu, rubrica: !!rubrica, desfazer };
}

// o começo do código, em dois blocos fáceis de ditar: 9F2C-41AB
const codigoCurto = (h) => (h ? `${h.slice(0, 4)}-${h.slice(4, 8)}`.toUpperCase() : null);
// o que vai na conversa do chamado (sem telefone: todos do chamado leem)
function resumo(g) {
  if (!g) return '';
  const p = [];
  if (g.recebeu.nome) p.push(`recebido por ${g.recebeu.nome}${g.recebeu.cargo ? ` (${g.recebeu.cargo})` : ''}${g.rubrica ? ', com assinatura' : ''}`);
  if (g.etiquetas.length) p.push(`etiqueta${g.etiquetas.length > 1 ? 's' : ''} ${g.etiquetas.join(', ')}`);
  if (g.fotos) p.push(`${g.fotos} foto${g.fotos > 1 ? 's' : ''}`);
  if (g.hash) p.push(`código ${codigoCurto(g.hash)}`);
  return p.length ? ` · ${p.join(' · ')}` : '';
}

// equipamento é um por unidade, com etiqueta em cada; periférico e consumível são por quantidade. itens: as fichas que o pedido já tem
function contaPorUnidade(m, itens = []) {
  if (itens.length) return itens[0].controle !== 'quantidade';
  const tipo = InvCat.existe(m.asset_type) ? m.asset_type : InvCat.doMaterial(m.tipo, null);
  return !(m.tipo === 'consumivel' || ['periferico', 'consumivel'].includes(InvCat.grupo(tipo)));
}

// ---------------- o que a janela de entrega precisa saber ----------------
async function preparo(ticket, m, user) {
  const comInv = await inventario.ligado();
  const locId = m.location_id || ticket.location_id || null;
  const ids = (m.asset_ids || []).map(String);
  const itens = ids.length ? (await query('SELECT id, name, model, asset_tag, controle FROM assets WHERE id = ANY($1::bigint[]) ORDER BY array_position($1::bigint[], id)', [ids])).rows : [];
  const porUnidade = contaPorUnidade(m, itens);
  const loc = locId ? (await query('SELECT id, name FROM locations WHERE id = $1', [locId])).rows[0] : null;
  const n = Math.min(Math.max(Number(m.quantity) || 1, 1), 40);
  return {
    item: { nome: m.name, detalhe: m.detalhe || null, quantity: m.quantity, unit: m.unit || 'un' },
    local: loc || null, inventario: comInv, por_unidade: comInv && porUnidade,
    destino: m.destino || (m.tipo === 'consumivel' ? 'nenhum' : 'inventario'), para_pessoa: m.para_nome || null,
    sai_da_orcim: comInv && !!m.origem_orcim && !ids.length, entregue: m.status === 'entregue',
    unidades: comInv && porUnidade ? Array.from({ length: itens.length || n }, (_, i) => ({ etiqueta: (itens[i] && itens[i].asset_tag) || null, modelo: (itens[i] && itens[i].model) || null })) : [{ etiqueta: null, modelo: (itens[0] && itens[0].model) || null }],
    sugestoes: await quemRecebe(ticket, m, loc), ultima: await ultimaRubrica(user, locId),
  };
}

// quem costuma receber no local: o gerente (Gestor do local) vem primeiro e já entra preenchido
async function quemRecebe(ticket, m, loc) {
  const out = []; const chave = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const fone = (v) => { const z = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return /^\d{10,11}$/.test(z) ? z : null; };
  const por = (quem, nome, cargo, tel) => { const k = chave(nome); if (k && (!loc || k !== chave(loc.name)) && !out.some((x) => chave(x.nome) === k)) out.push({ quem, nome: String(nome).trim(), cargo: cargo || null, telefone: fone(tel) }); };
  if (loc) {
    const { rows } = await query(`SELECT u.name, u.phone FROM users u WHERE u.active AND u.role = 'client' AND u.client_level = 2 AND NOT COALESCE(u.conta_setor, FALSE)
      AND (u.location_id = $1 OR (u.locais_alcance = 'lista' AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id = u.id AND ul.location_id = $1)))
      ORDER BY (u.location_id = $1) DESC NULLS LAST, u.name LIMIT 3`, [loc.id]);
    rows.forEach((g) => por('Gerente', g.name, 'Gerente', g.phone));
  }
  if (m.para_nome) por('Para quem é', m.para_nome, null, null);
  if (ticket.contato_nome) por('Quem pediu', ticket.contato_nome, ticket.contato_cargo, ticket.contato_whatsapp);
  else if (ticket.requester_id) {
    const u = (await query('SELECT u.*, l.name AS location_name FROM users u LEFT JOIN locations l ON l.id = u.location_id WHERE u.id = $1', [ticket.requester_id])).rows[0];
    if (u && isClient(u) && ehContaPessoal(u)) por('Quem pediu', u.name, null, u.phone);
  }
  if (loc) {
    const { rows } = await query(`SELECT DISTINCT ON (lower(recebeu_nome)) recebeu_nome, recebeu_cargo, recebeu_telefone, created_at FROM entregas
      WHERE location_id = $1 AND recebeu_nome IS NOT NULL ORDER BY lower(recebeu_nome), created_at DESC`, [loc.id]);
    rows.sort((a, b) => b.created_at - a.created_at).slice(0, 3).forEach((r) => {
      const ja = out.find((x) => chave(x.nome) === chave(r.recebeu_nome));
      // o que foi escrito na última vez completa o que falta no cadastro
      if (ja) { ja.cargo = ja.cargo || r.recebeu_cargo; ja.telefone = ja.telefone || r.recebeu_telefone; } else por('Já recebeu aqui', r.recebeu_nome, r.recebeu_cargo, r.recebeu_telefone);
    });
  }
  return out.slice(0, 5);
}

async function ultimaRubrica(user, locId) {
  if (!locId) return null;
  return (await query(`SELECT id, recebeu_nome AS nome, recebeu_cargo AS cargo, recebeu_telefone AS telefone, created_at AS quando FROM entregas
    WHERE entregue_por = $1 AND location_id = $2 AND assinatura IS NOT NULL AND recebeu_nome IS NOT NULL AND anulada_em IS NULL AND created_at > now() - make_interval(hours => ${HORAS_MESMA_RUBRICA}) ORDER BY created_at DESC LIMIT 1`, [user.id, locId])).rows[0] || null;
}

// ---------------- mostrar ----------------
const veDadosDeQuemRecebeu = (u) => ehEquipeOrcim(u) || isMaster(u) || isManager(u);
const SELECT = `SELECT e.id, e.ticket_id, e.ticket_material_id, e.item_nome, e.quantity, e.created_at AS quando, l.name AS local, u.name AS entregue_por,
    e.recebeu_nome, e.recebeu_cargo, e.recebeu_telefone, (e.assinatura IS NOT NULL) AS tem_rubrica, e.hash, e.anulada_em,
    COALESCE((SELECT json_agg(json_build_object('asset_id', i.asset_id, 'nome', a.name, 'etiqueta', i.etiqueta, 'como', i.etiqueta_como) ORDER BY i.asset_id) FROM entrega_itens i JOIN assets a ON a.id = i.asset_id WHERE i.entrega_id = e.id), '[]') AS itens,
    COALESCE((SELECT json_agg(json_build_object('id', p.id, 'asset_id', p.asset_id) ORDER BY p.id) FROM asset_photos p WHERE p.entrega_id = e.id), '[]') AS fotos_item,
    COALESCE((SELECT json_agg(json_build_object('id', x.id, 'ticket_id', x.ticket_id) ORDER BY x.id) FROM ticket_attachments x WHERE x.entrega_id = e.id), '[]') AS fotos_chamado
    , e.itens AS lista
  FROM entregas e LEFT JOIN locations l ON l.id = e.location_id LEFT JOIN users u ON u.id = e.entregue_por`;
const paraQuem = (e, user) => (veDadosDeQuemRecebeu(user) ? e : { ...e, recebeu_telefone: null, tem_rubrica: false, rubrica_oculta: e.tem_rubrica });
const doItem = async (assetId, user) => (await query(`${SELECT} WHERE EXISTS (SELECT 1 FROM entrega_itens i WHERE i.entrega_id = e.id AND i.asset_id = $1) ORDER BY e.created_at DESC LIMIT 10`, [assetId])).rows
  .map((e) => paraQuem({ ...e, itens: e.itens.filter((i) => String(i.asset_id) === String(assetId)), fotos_item: e.fotos_item.filter((f) => String(f.asset_id) === String(assetId)) }, user));
// (24/12/2026) uma entrega pode ter vários itens do chamado: quem manda é o entrega_id do item
const doMaterial = async (mid, user) => (await query(`${SELECT} WHERE e.id = COALESCE((SELECT entrega_id FROM ticket_materials WHERE id = $1), (SELECT max(id) FROM entregas WHERE ticket_material_id = $1))`, [mid])).rows.map((e) => paraQuem(e, user))[0] || null;

// (24/12/2026) as entregas de um chamado: o que foi entregue, quando, a quem e se foi assinado. Sem telefone, porque todos do chamado veem
// (24/12/2026) itens do chamado marcados depois de a entrega estar pronta: não estão no comprovante assinado (nem no código dele)
const DEPOIS = "mz.entrega_id = e.id AND mz.id IS DISTINCT FROM e.ticket_material_id AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(e.itens, '[]'::jsonb)) y WHERE y->>'material_id' = mz.id::text)";
const ITENS_DEPOIS = `COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', mz.name, 'qtd', mz.quantity, 'un', COALESCE(mz.unit, 'un')) ORDER BY mz.id) FROM ticket_materials mz WHERE ${DEPOIS}), '[]'::jsonb)`;
const doChamado = async (ticketId) => (await query(`SELECT e.id, e.created_at AS quando, COALESCE(e.entregue_por_nome, u.name) AS entregue_por, COALESCE(e.local_nome, l.name) AS local,
    e.recebeu_nome, e.recebeu_cargo, (e.assinatura IS NOT NULL) AS assinada, e.hash, e.anulada_em,
    (CASE WHEN e.itens IS NOT NULL THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', x->>'nome', 'qtd', COALESCE((x->>'qtd')::int, 1), 'un', COALESCE(x->>'un', 'un'), 'modelo', x->>'modelo', 'setor', x->>'setor', 'pessoa', x->>'pessoa') ORDER BY n) FROM jsonb_array_elements(e.itens) WITH ORDINALITY AS y(x, n)), '[]'::jsonb)
      ELSE jsonb_build_array(jsonb_build_object('nome', e.item_nome, 'qtd', e.quantity, 'un', 'un')) END) || ${ITENS_DEPOIS} AS itens,
    ((SELECT count(*) FROM asset_photos p WHERE p.entrega_id = e.id) + (SELECT count(*) FROM ticket_attachments x WHERE x.entrega_id = e.id) + (SELECT count(*) FROM entrega_fotos f WHERE f.entrega_id = e.id))::int AS fotos
  FROM entregas e LEFT JOIN locations l ON l.id = e.location_id LEFT JOIN users u ON u.id = e.entregue_por WHERE e.ticket_id = $1 ORDER BY e.created_at DESC, e.id DESC LIMIT 50`, [ticketId])).rows;

// o arquivo da rubrica: { erro, status } ou { arquivo }
async function rubrica(id, user) {
  const e = /^\d+$/.test(String(id)) ? (await query('SELECT entity_id, location_id, assinatura FROM entregas WHERE id = $1', [id])).rows[0] : null;
  if (!e || !e.assinatura) return { status: 404, erro: 'Assinatura não encontrada.' };
  const locais = locaisPermitidos(user);
  if (!veDadosDeQuemRecebeu(user) || !canAccessEntity(user, e.entity_id) || (locais !== null && !locais.includes(Number(e.location_id)))) return { status: 403, erro: 'Acesso negado.' };
  const arquivo = path.join(PASTA, path.basename(e.assinatura));
  return fs.existsSync(arquivo) ? { arquivo } : { status: 404, erro: 'O arquivo da assinatura não está no servidor.' };
}

module.exports = {
  receber, descartar, ler, gravar, resumo, preparo, doItem, doMaterial, doChamado, rubrica,
  // para a entrega sem chamado (services/entregaAvulsa.js)
  PASTA, erro, limpa, lerUnidades, fichasDoItem, contaPorUnidade, rubricaDe, nomesDoDia, guardarESelar, quemRecebe, ultimaRubrica, veDadosDeQuemRecebeu, codigoCurto, DEPOIS, ITENS_DEPOIS,
};
