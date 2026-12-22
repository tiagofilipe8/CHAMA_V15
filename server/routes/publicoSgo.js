// ---------------------------------------------------------------------
// Integração SGO → Central (pedidos de TI do SGO Operação Postos e do SGO Restaurantes)
//   Mesmo contrato que o SGE (engenharia) expõe para o SGO:
//     POST /api/publico/sgo/chamados                      criar (idempotente por origem + idExterno); o local sai do cnpj
//     GET  /api/publico/sgo/chamados?desde= | ?ids=        andamento
//     POST /api/publico/sgo/chamados/{idExterno}/encerrar  o próprio gerente encerra (motivos da Central)
//     POST /api/publico/sgo/chamados/{idExterno}/avaliacao nota de 1 a 5 (nota baixa reabre)
//     GET  /api/publico/sgo/chamados/{idExterno}/comentarios a conversa do chamado (as notas internas da TI nunca saem)
//     POST /api/publico/sgo/chamados/{idExterno}/comentarios qualquer pessoa do SGO ligada à unidade comenta
//     GET  /api/publico/sgo/catalogo                       categorias, prioridades, materiais e motivos de encerramento
//     GET  /api/publico/sgo/locais                         locais ativos com CNPJ
//     GET  /api/publico/sgo/locais/{cnpj}/equipamentos     equipamentos em uso no local (etiquetas)
//     GET  /api/publico/sgo/calendario?de=&ate=            quantos chamados precisam ficar prontos em cada dia
//     GET  /api/publico/sgo/notificacoes?desde=<id>        avisos dos chamados desta origem, com o número do chamado
//   Cabeçalho x-sge-chave: uma chave por origem (Cadastros > Integração SGO); só o hash SHA-256 fica no banco.
//   Erros sempre { "erro": "..." } em português. O pedido de TI pode trazer o bloco "ti" (categoria, equipamento,
//   itens com metros e impressora, prazo e melhor horário). O chamado é criado pelo MESMO caminho da tela
//   (POST /api/tickets), em nome do usuário do LOCAL (o pedido é da unidade, não da pessoa); quem pediu fica em
//   solicitante_nome. Todos do SGO ligados àquela unidade acompanham, comentam, encerram e avaliam os pedidos dela:
//   a Central age como o usuário do local e escreve "(comentário de Fulano pelo sistema do Grupo Beija-flor)". Sem usuário do
//   local, o chamado fica no usuário da integração daquela origem (como era antes de 02/12/2026).
// ---------------------------------------------------------------------
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('../config');
const { query } = require('../db');
const { USER_SELECT } = require('../middleware/auth');
const { perfilDaEmpresa } = require('./optionProfiles');
const settings = require('../services/settingsStore');
const inventario = require('../services/inventario');
const { lerFotos, ErroFoto, MAX_FOTOS, MAX_BYTES } = require('../services/sgoFotos');
const tickets = require('./tickets');
const cnpjUtil = require('../services/cnpj');

const router = express.Router();
const ORIGENS = { sgo_postos: 'SGO Operação Postos', sgo_restaurantes: 'SGO Restaurantes' };
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const erro = (res, codigo, msg) => res.status(codigo).json({ erro: msg });
// Express 4 não pega erro de função assíncrona: manda para o tratador de erros da integração
const seguro = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const normalEtq = (s) => String(s || '').toUpperCase().replace(/[\s\-_.]/g, '');
const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

const CATEGORIAS = ['computador', 'internet', 'sistema', 'impressora', 'acesso', 'fiscal', 'periferico', 'eletrico', 'outro', 'materiais', 'manutencao'];
const PEDE_EQUIP = ['computador', 'impressora', 'periferico', 'eletrico'];
const NOME_CATEGORIA = {
  computador: 'computador com problema', internet: 'internet ou rede', sistema: 'sistema ou programa',
  impressora: 'impressora ou impressao', acesso: 'acesso ou senha', fiscal: 'nota fiscal', periferico: 'equipamentos ou perifericos',
  eletrico: 'problemas eletricos', outro: 'outros',
};
const PADRAO_CONFIG = { notaMinima: 3, prioridades: { critica: 4, alta: 3, normal: 2, baixa: 1 } };
async function lerConfig() {
  const c = (await settings.get('integracao.sgo')) || {};
  return {
    notaMinima: Number.isInteger(Number(c.notaMinima)) && c.notaMinima >= 1 && c.notaMinima <= 5 ? Number(c.notaMinima) : PADRAO_CONFIG.notaMinima,
    prioridades: { ...PADRAO_CONFIG.prioridades, ...(c.prioridades || {}) },
  };
}

// ---------------- chave ----------------
async function autenticar(req, res, next) {
  const chave = req.get('x-sge-chave');
  if (!chave || !String(chave).trim()) return erro(res, 401, 'Falta o cabeçalho x-sge-chave.');
  const linha = (await query('SELECT origem, user_id FROM integracao_chaves WHERE chave_hash = $1', [sha256(String(chave).trim())])).rows[0];
  // só as chaves dos SGOs abrem estas rotas (a chave do sistema de T.I. só lê inventário e compras)
  if (!linha || !ORIGENS[linha.origem]) return erro(res, 401, 'Chave inválida.');
  req.integ = { origem: linha.origem, nome: ORIGENS[linha.origem] || linha.origem, userId: linha.user_id };
  query('UPDATE integracao_chaves SET ultimo_uso = now() WHERE origem = $1', [linha.origem]).catch(() => {});
  return next();
}

// corpo: JSON (até 32 MB por causa das fotos em base64) ou multipart (campo "dados" + arquivos em "fotos")
const multipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_FOTOS, fields: 5, fieldSize: 1024 * 1024 } });
function receberCorpo(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  return multipart.fields([{ name: 'fotos', maxCount: MAX_FOTOS }, { name: 'dados', maxCount: 1 }])(req, res, (e) => {
    if (!e) return next();
    if (e.code === 'LIMIT_FILE_SIZE') return erro(res, 400, 'Foto: passa de 5 MB.');
    if (e.code === 'LIMIT_FILE_COUNT' || e.code === 'LIMIT_UNEXPECTED_FILE') return erro(res, 400, `No máximo ${MAX_FOTOS} fotos por pedido, no campo "fotos".`);
    return erro(res, 400, 'Não foi possível ler o envio (multipart).');
  });
}

// ---------------- validação do pedido ----------------
function validar(b) {
  const idExterno = b.idExterno === undefined || b.idExterno === null ? '' : String(b.idExterno).trim();
  if (!idExterno) return { erro: 'Informe o idExterno.' };
  if (idExterno.length > 80) return { erro: 'idExterno com mais de 80 caracteres.' };
  // o local sai do CNPJ (ou, na transição, do nome da unidade). Sem os dois, ou sem local com esse CNPJ, o pedido entra
  //   mesmo assim, sem local ("chamado perdido"): a TI escolhe o local na Central
  const unidade = String(b.unidade || '').trim().slice(0, 200);
  const cnpj = b.cnpj === undefined || b.cnpj === null || b.cnpj === '' ? '' : cnpjUtil.normalizar(b.cnpj).slice(0, 20);
  const sol = b.solicitante && typeof b.solicitante === 'object' ? b.solicitante : {};
  const nome = String(sol.nome || '').trim();
  if (!nome) return { erro: 'Informe o solicitante.nome.' };
  const contato = sol.contato === undefined || sol.contato === null ? '' : String(sol.contato).trim();
  const descricao = String(b.descricao || '').trim();
  if (descricao.length < 10) return { erro: 'A descricao precisa ter pelo menos 10 caracteres.' };
  const prioridade = b.prioridade === undefined || b.prioridade === null || b.prioridade === '' ? 'normal' : String(b.prioridade);
  if (!['critica', 'alta', 'normal', 'baixa'].includes(prioridade)) return { erro: 'prioridade precisa ser critica, alta, normal ou baixa.' };
  if (b.fotos !== undefined && !Array.isArray(b.fotos)) return { erro: 'fotos precisa ser uma lista.' };
  const ti = b.ti && typeof b.ti === 'object' ? b.ti : {};
  const categoria = ti.categoria === undefined ? 'outro' : String(ti.categoria);
  if (!CATEGORIAS.includes(categoria)) return { erro: `ti.categoria inválida: use ${CATEGORIAS.join(', ')}.` };
  const eq = ti.equipamento && typeof ti.equipamento === 'object' ? ti.equipamento : null;
  const etiqueta = eq && eq.etiqueta ? String(eq.etiqueta).trim().toUpperCase().slice(0, 60) : '';
  // de quem é a etiqueta que o gerente leu no equipamento: 'orcim' ou 'empresa' (opcional; procura nas duas do mesmo jeito)
  const etiquetaDe = eq && eq.etiquetaDe !== undefined && eq.etiquetaDe !== null && eq.etiquetaDe !== '' ? String(eq.etiquetaDe).toLowerCase() : '';
  if (etiquetaDe && !['orcim', 'empresa'].includes(etiquetaDe)) return { erro: 'ti.equipamento.etiquetaDe precisa ser orcim ou empresa.' };
  if (categoria === 'manutencao' && !etiqueta) return { erro: 'Em manutencao, informe ti.equipamento.etiqueta (a etiqueta da ORCIM ou a da empresa colada no equipamento).' };
  let itens = [];
  if (categoria === 'materiais') {
    if (!Array.isArray(ti.itens) || !ti.itens.length) return { erro: 'Em materiais, informe ti.itens com pelo menos um item.' };
    if (ti.itens.length > 30) return { erro: 'No máximo 30 itens por pedido.' };
    for (const [i, it] of ti.itens.entries()) {
      const n = i + 1;
      const q = Number(it && it.quantidade);
      if (!Number.isInteger(q) || q < 1 || q > 999) return { erro: `Item ${n}: quantidade de 1 a 999.` };
      const material = it.material ? String(it.material).trim() : '';
      const sugestao = it.sugestao ? String(it.sugestao).trim().slice(0, 120) : '';
      if (!material && !sugestao) return { erro: `Item ${n}: informe material (do catálogo) ou sugestao.` };
      let metros = null;
      if (it.metros !== undefined && it.metros !== null && it.metros !== '') {
        metros = Number(String(it.metros).replace(',', '.'));
        if (!Number.isFinite(metros) || metros < 0.5 || metros > 300) return { erro: `Item ${n}: metros de 0,5 a 300.` };
      }
      const tipo = it.tipo ? String(it.tipo) : null;
      if (tipo && !['equipamento', 'periferico', 'consumivel'].includes(tipo)) return { erro: `Item ${n}: tipo precisa ser equipamento, periferico ou consumivel.` };
      itens.push({ n, material, sugestao, quantidade: q, metros, impressora: it.impressora ? String(it.impressora).trim() : '', tipo });
    }
  }
  const precisaAte = ti.precisaAte ? String(ti.precisaAte) : '';
  if (precisaAte && (!/^\d{4}-\d{2}-\d{2}$/.test(precisaAte) || Number.isNaN(Date.parse(precisaAte)))) return { erro: 'ti.precisaAte no formato AAAA-MM-DD.' };
  if (precisaAte && precisaAte < hojeSP()) return { erro: 'ti.precisaAte não pode ser no passado.' };
  return {
    dados: {
      idExterno, unidade, cnpj, nome: nome.slice(0, 120), contato: contato.slice(0, 40), descricao: descricao.slice(0, 8000), prioridade,
      local: String(b.local || '').trim().slice(0, 200), fotos: b.fotos || [], semTi: !b.ti,
      ti: { categoria, etiqueta, etiquetaDe, semEtiqueta: !!(eq && eq.semEtiqueta), naoEncontrei: !!(eq && eq.naoEncontrei), itens, precisaAte,
        melhorHorario: String(ti.melhorHorario || '').trim().slice(0, 120) },
    },
  };
}

// ---------------- do pedido para o chamado ----------------
async function acharUnidade(nome) {
  const alvo = normal(nome);
  const { rows } = await query('SELECT id, name, entity_id, cnpj FROM locations WHERE active ORDER BY id');
  return rows.find((l) => normal(l.name) === alvo) || null;
}
async function acharLocal(d) {
  if (d.cnpj) return (await query('SELECT id, name, entity_id, cnpj FROM locations WHERE active AND cnpj = $1', [d.cnpj])).rows[0] || null;
  return acharUnidade(d.unidade);
}
const naoAchouLocal = (d) => (d.cnpj ? `CNPJ ${cnpjUtil.formatar(d.cnpj)} não está em nenhum local da Central: o chamado entrou sem local e a TI escolhe o local.`
  : `Pedido sem CNPJ${d.unidade ? ` (unidade "${d.unidade}" não encontrada)` : ''}: o chamado entrou sem local e a TI escolhe o local.`);
// a categoria da Central para cada código do SGO (a mesma regra da abertura e do catálogo)
function acharCategoria(cats, cod) {
  let cat = null;
  if (cod === 'materiais') cat = cats.find((c) => c.is_material && c.kind === 'simple');
  else if (cod === 'manutencao') cat = cats.find((c) => c.is_manutencao && c.kind === 'simple');
  else cat = cats.find((c) => !c.is_material && !c.is_manutencao && normal(c.name).startsWith(NOME_CATEGORIA[cod]));
  if (!cat && cod === 'outro') cat = cats.find((c) => c.kind === 'simple' && normal(c.name).startsWith('sistema ou programa'));
  // "Equipamentos ou periféricos" saiu da tela (03/12/2026): o SGO que ainda mandar "periferico" entra em Computador com problema
  if (!cat && cod === 'periferico') cat = acharCategoria(cats, 'computador');
  return cat || null;
}
const categoriasDoPerfil = async (perfil) => (await query(
  `SELECT id, name, kind, is_material, is_manutencao, requires_asset FROM categories
   WHERE active AND COALESCE(profile_id, 0) = COALESCE($1::bigint, 0) ORDER BY (kind = 'simple') DESC, sort_order, id`, [perfil])).rows;
// o equipamento pela etiqueta: a da ORCIM ou a da empresa (de: 'orcim' | 'empresa' só diz qual procurar primeiro)
async function acharEquipamento(entityId, etiqueta, locId, de = '') {
  if (!etiqueta) return null;
  const { rows } = await query(
    `SELECT id, name, asset_tag, etiqueta_empresa, type, location_id,
            (asset_tag IS NOT NULL AND upper(regexp_replace(asset_tag, '[[:space:]._-]', '', 'g')) = $2) AS pela_orcim
       FROM assets
      WHERE entity_id = $1 AND status NOT IN ('DISPOSED','LOST')
        AND ((asset_tag IS NOT NULL AND upper(regexp_replace(asset_tag, '[[:space:]._-]', '', 'g')) = $2)
          OR (etiqueta_empresa IS NOT NULL AND upper(regexp_replace(etiqueta_empresa, '[[:space:]._-]', '', 'g')) = $2))
      ORDER BY (CASE WHEN $4 = 'empresa' THEN NOT (asset_tag IS NOT NULL AND upper(regexp_replace(asset_tag, '[[:space:]._-]', '', 'g')) = $2)
                     ELSE (asset_tag IS NOT NULL AND upper(regexp_replace(asset_tag, '[[:space:]._-]', '', 'g')) = $2) END) DESC,
               (location_id IS NOT DISTINCT FROM $3) DESC, id LIMIT 1`, [entityId, normalEtq(etiqueta), locId, de || 'orcim']);
  return rows[0] || null;
}

async function montarPayload(d, loc, cfg) {
  const avisos = [];
  const comInventario = await inventario.ligado();
  const perfil = await perfilDaEmpresa(loc.entity_id);
  const cats = await categoriasDoPerfil(perfil);
  let cod = d.ti.categoria;
  // (22/12/2026) inventário desligado na Central: a manutenção entra como problema de computador e a etiqueta vai escrita
  if (cod === 'manutencao' && !comInventario) { cod = 'computador'; avisos.push('Os pedidos de manutenção estão desligados na Central: entrou como Computador com problema.'); }
  const cat = acharCategoria(cats, cod);
  if (!cat) return { status: 422, erro: `A categoria "${cod}" não existe no sistema de TI. Avise a TI.` };
  const corpo = { entity_id: loc.entity_id, location_id: loc.id, description: d.descricao };
  if (cat.kind === 'simple') corpo.simple_category_id = cat.id; else corpo.category_id = cat.id;
  // urgência: prioridade do SGO -> nível de impacto da TI (editável em Integração SGO)
  const prio = Number(cfg.prioridades[d.prioridade]) || 2;
  const niveis = (await query(`SELECT id, priority FROM impact_levels WHERE active AND COALESCE(profile_id, 0) = COALESCE($1::bigint, 0) ORDER BY priority`, [perfil])).rows;
  const nivel = niveis.find((n) => n.priority === prio) || niveis.slice().sort((a, b) => Math.abs(a.priority - prio) - Math.abs(b.priority - prio))[0];
  if (!nivel) return { status: 422, erro: 'Nenhuma urgência cadastrada no sistema de TI. Avise a TI.' };
  corpo.impact_id = nivel.id;
  if (d.ti.precisaAte) corpo.needed_by = d.ti.precisaAte;
  // equipamento pela etiqueta (da ORCIM ou da empresa)
  if (!comInventario && d.ti.etiqueta) corpo.description = `${d.descricao}\n\nEtiqueta do equipamento: ${d.ti.etiqueta}`;
  const eq = comInventario && d.ti.etiqueta ? await acharEquipamento(loc.entity_id, d.ti.etiqueta, loc.id, d.ti.etiquetaDe) : null;
  if (cod === 'manutencao') {
    if (!eq) return { status: 422, erro: `Equipamento ${d.ti.etiqueta} não encontrado ${loc.name ? `no ${loc.name}` : 'na empresa'}. Confira a etiqueta ou peça como Computador com problema.` };
    corpo.asset_id = eq.id;
  } else if (eq) {
    corpo.asset_id = eq.id;
  } else if (comInventario) {
    if (d.ti.etiqueta) avisos.push(`Etiqueta ${d.ti.etiqueta} não encontrada: a TI confere na visita.`);
    else if (PEDE_EQUIP.includes(cod) && !d.ti.semEtiqueta && !d.ti.naoEncontrei) avisos.push('Equipamento não informado: a TI confere na visita.');
    corpo.asset_escolha = d.ti.semEtiqueta ? 'nao_aplica' : 'nao_encontrei';
  }
  // itens da requisição
  if (cod === 'materiais') {
    const mats = (await query('SELECT id, name FROM materials WHERE active')).rows;
    const porNome = new Map(mats.map((m) => [normal(m.name), m.id]));
    corpo.materials = []; corpo.sugestoes = [];
    for (const it of d.ti.itens) {
      const mid = it.material ? porNome.get(normal(it.material)) : null;
      if (!mid) {
        const nomeSug = it.sugestao || it.material;
        if (it.material) avisos.push(`${it.material} não está no catálogo: entrou como sugestão.`);
        if (corpo.sugestoes.length < 10) corpo.sugestoes.push({ name: nomeSug, quantity: it.quantidade, tipo: it.tipo || null });
        continue;
      }
      const linha = { material_id: mid, quantity: it.quantidade };
      if (it.metros) linha.metragem = it.metros;
      if (it.impressora) {
        if (/^nao[_ ]?sei$/i.test(it.impressora)) linha.para_asset_id = 'nao_sei';
        else if (!comInventario) linha.para_texto = String(it.impressora);
        else {
          const imp = await acharEquipamento(loc.entity_id, it.impressora, loc.id);
          if (imp) linha.para_asset_id = String(imp.id);
          else { linha.para_asset_id = 'nao_sei'; avisos.push(`Impressora ${it.impressora} não encontrada: a TI confere qual é.`); }
        }
      }
      corpo.materials.push(linha);
    }
    if (!corpo.materials.length) delete corpo.materials;
    if (!corpo.sugestoes.length) delete corpo.sugestoes;
  }
  if (d.semTi) avisos.push('Pedido sem o bloco "ti": entrou como assunto geral de TI.');
  // o equipamento que a etiqueta achou (para o SGO mostrar ao gerente qual ficha ficou no pedido)
  const equipamento = eq ? { nome: eq.name, etiquetaOrcim: eq.asset_tag || null, etiquetaEmpresa: eq.etiqueta_empresa || null, achouPela: eq.pela_orcim ? 'orcim' : 'empresa' } : null;
  return { corpo, avisos, equipamento };
}

// o usuário da integração (abre os chamados daquela origem; não faz login)
async function usuarioDaOrigem(userId, entityId) {
  const u = (await query(`${USER_SELECT} WHERE u.id = $1`, [userId])).rows[0];
  if (!u) return null;
  return { ...u, entity_id: entityId, location_id: null };
}

// ---------------- a unidade: o usuário do local ----------------
//   O usuário do local é o que se cria em Localizações junto com o local ("usuário do posto"): perfil Usuário, ligado ao
//   local e com o mesmo nome dele (ex.: "Posto Jardim Teresópolis"). Todo pedido do SGO daquele local fica no nome dele.
async function usuarioDoLocal(loc) {
  if (!loc || !loc.id) return null;
  const { rows } = await query(
    `SELECT id, name FROM users WHERE active AND role = 'client' AND COALESCE(client_level, 1) = 1 AND location_id = $1 ORDER BY id`, [loc.id]);
  const alvo = normal(loc.name);
  const achou = rows.find((u) => normal(u.name) === alvo);
  return achou ? (await query(`${USER_SELECT} WHERE u.id = $1`, [achou.id])).rows[0] || null : null;
}
// para a tela de Integração: os locais ativos que ainda não têm o usuário do local
async function locaisSemUsuario() {
  const locs = (await query('SELECT id, name FROM locations WHERE active ORDER BY name')).rows;
  const us = (await query(`SELECT name, location_id FROM users WHERE active AND role = 'client' AND COALESCE(client_level, 1) = 1 AND location_id IS NOT NULL`)).rows;
  const tem = new Set(us.map((u) => `${u.location_id}|${normal(u.name)}`));
  return { total: locs.length, sem: locs.filter((l) => !tem.has(`${l.id}|${normal(l.name)}`)).map((l) => l.name) };
}
// quem age por um pedido já aberto (comentar, encerrar): quem abriu o chamado na Central, ou seja, o usuário do local
//   (nos pedidos antigos, ou de local sem usuário, o usuário da integração)
async function quemAgePeloPedido(t, o) {
  if (String(t.requester_id) === String(o.userId)) return usuarioDaOrigem(o.userId, t.entity_id);
  return (await query(`${USER_SELECT} WHERE u.id = $1`, [t.requester_id])).rows[0] || null;
}
// quem escreveu no SGO: { "autor": { "nome": "Mauro" } }
const lerAutor = (b) => String((b && b.autor && typeof b.autor === 'object' && b.autor.nome) || '').trim().slice(0, 120);
const nomeDaEmpresa = async (entityId) => ((await query('SELECT name FROM entities WHERE id = $1', [entityId])).rows[0] || {}).name || 'empresa';
const assinatura = (autor, empresa) => `(comentário de ${autor} pelo sistema do ${empresa})`;
const RE_ASSINATURA = /\s*\(comentário de [^\n]+ pelo sistema d[oa] [^\n]+\)\s*$/;

// chama uma rota da Central pelo mesmo caminho da tela (as mesmas regras, avisos e histórico)
const pelaTela = require('../services/pelaTela');
// cria pelo mesmo caminho da tela (POST /api/tickets)
const criarPeloMesmoCaminho = (user, corpo, semLocal = false) => pelaTela(tickets.criarChamado, user, corpo, {}, { semLocalOk: semLocal });

async function guardarFotos(ticketId, userId, fotos) {
  if (!fotos.length) return;
  const pasta = path.join(config.uploadsDir, 'tickets', String(ticketId));
  fs.mkdirSync(pasta, { recursive: true });
  for (const f of fotos) {
    const arquivo = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${f.ext}`;
    fs.writeFileSync(path.join(pasta, arquivo), f.buf);
    await query(
      `INSERT INTO ticket_attachments (ticket_id, file_name, storage_path, mime_type, file_size, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6)`,
      [ticketId, f.nome, `uploads/tickets/${ticketId}/${arquivo}`, f.mime, f.buf.length, userId]);
  }
}

// ---------------- estado atual dos campos que o SGO também tem (para ele atualizar a cópia dele) ----------------
const diaIso = (d) => (!d ? null : d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10));
async function estadoAtual(ids) {
  const out = new Map();
  if (!ids.length) return out;
  const { rows } = await query(
    `SELECT t.id, t.title, t.description, t.priority, t.needed_by, t.entity_id, COALESCE(t.simple_category_id, t.category_id) AS cat_id,
            il.name AS urgencia, l.name AS local, l.cnpj, a.name AS asset_name, a.asset_tag, a.etiqueta_empresa
       FROM tickets t LEFT JOIN impact_levels il ON il.id = t.impact_id LEFT JOIN locations l ON l.id = t.location_id
       LEFT JOIN assets a ON a.id = t.asset_id
      WHERE t.id = ANY($1::bigint[])`, [ids.map(String)]);
  const cfg = await lerConfig();
  const porPerfil = new Map();
  const perfilDe = new Map(); // empresa -> perfil (era 1 consulta por chamado; o SGO pergunta por ~100 de uma vez)
  for (const t of rows) {
    if (!perfilDe.has(String(t.entity_id))) perfilDe.set(String(t.entity_id), await perfilDaEmpresa(t.entity_id));
    const perfil = perfilDe.get(String(t.entity_id));
    if (!porPerfil.has(String(perfil))) porPerfil.set(String(perfil), await categoriasDoPerfil(perfil));
    const cats = porPerfil.get(String(perfil));
    const categoria = CATEGORIAS.find((cod) => { const c = acharCategoria(cats, cod); return c && String(c.id) === String(t.cat_id); }) || null;
    const prioridade = (Object.entries(cfg.prioridades).find(([, p]) => Number(p) === Number(t.priority)) || [null])[0];
    out.set(String(t.id), {
      titulo: t.title, descricao: t.description || '', categoria, prioridade, urgencia: t.urgencia || null,
      local: t.local || null, cnpj: t.cnpj || null, precisaAte: diaIso(t.needed_by),
      equipamento: t.asset_name ? { nome: t.asset_name, etiquetaOrcim: t.asset_tag || null, etiquetaEmpresa: t.etiqueta_empresa || null } : null,
    });
  }
  return out;
}

// ---------------- andamento (situação no formato do SGO) ----------------
const ITEM_SITUACAO = { solicitado: 'PEDIDO', comprado: 'COMPRADO', chegou: 'NA_ORCIM', rota: 'A_CAMINHO', entregue: 'ENTREGUE', cancelado: 'CANCELADO' };
const MANUT_ETAPA = { pedida: 'PEDIDA', retirada: 'RETIRADA', em_conserto: 'EM_CONSERTO', pronta: 'PRONTA', rota: 'A_CAMINHO', devolvida: 'DEVOLVIDA', sem_conserto: 'SEM_CONSERTO', cancelada: 'CANCELADA' };
function situacaoSgo(t, itens) {
  if (t.status === 7) return 'CANCELADO';
  // fechado (pela TI, pela avaliação ou pelo próprio gerente) = ENCERRADO; resolvido esperando fechar = AGUARDANDO_AVALIACAO
  if (t.status === 6) return 'ENCERRADO';
  if (t.status === 5) return t.avaliacao_nota ? 'ENCERRADO' : 'AGUARDANDO_AVALIACAO';
  if (t.status === 4) return 'AGUARDANDO';
  // esperando o conserto (equipamento com a TI) ou a compra/chegada dos itens
  if (['retirada', 'em_conserto', 'pronta'].includes(t.manut_status)) return 'AGUARDANDO';
  const abertos = itens.filter((i) => !['entregue', 'cancelado'].includes(i.status));
  if (abertos.length && abertos.every((i) => ['comprado', 'chegou'].includes(i.status))) return 'AGUARDANDO';
  if (t.status === 3) return 'EM_ATENDIMENTO';
  if (t.assigned_user_id) return 'COM_TECNICO';
  return 'RECEBIDO';
}
const SQL_PEDIDOS = `
  SELECT * FROM (
    SELECT t.id, t.id_externo, t.status, t.assigned_user_id, ua.name AS tecnico, t.resolved_at, t.resolution_notes,
           t.avaliacao_nota, t.avaliacao_comentario, t.cancelamento_motivo, t.sgo_categoria, il.name AS urgencia,
           (SELECT min(h.created_at) FROM ticket_status_history h WHERE h.ticket_id = t.id AND h.new_status = 3) AS iniciado_em,
           (SELECT m.status FROM manutencoes m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) AS manut_status,
           ur.name AS em_nome_de,
           (SELECT count(*)::int FROM ticket_messages c WHERE c.ticket_id = t.id AND c.kind IN ('comment','note')
               AND c.id > (SELECT min(c0.id) FROM ticket_messages c0 WHERE c0.ticket_id = t.id)) AS comentarios,
           (SELECT to_char(m.previsao, 'YYYY-MM-DD') FROM manutencoes m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) AS manut_previsao,
           (SELECT to_char(min(rp.data), 'YYYY-MM-DD') FROM route_plans rp JOIN route_plan_stops s ON s.plan_id = rp.id
              WHERE s.location_id = t.location_id AND rp.status IN ('agendada','em_andamento') AND NOT (t.id = ANY(rp.chamados_fora))
                AND rp.data >= (now() AT TIME ZONE 'America/Sao_Paulo')::date) AS visita,
           GREATEST(t.created_at, t.updated_at, t.avaliado_em, t.resolved_at, t.closed_at,
             (SELECT max(h.created_at) FROM ticket_status_history h WHERE h.ticket_id = t.id),
             (SELECT max(h2.created_at) FROM ticket_history h2 WHERE h2.ticket_id = t.id),
             (SELECT max(tm.status_at) FROM ticket_materials tm WHERE tm.ticket_id = t.id),
             (SELECT max(m2.status_at) FROM manutencoes m2 WHERE m2.ticket_id = t.id),
             (SELECT max(c2.created_at) FROM ticket_messages c2 WHERE c2.ticket_id = t.id AND c2.kind <> 'internal')) AS atualizado_em
    FROM tickets t
    LEFT JOIN users ua ON ua.id = t.assigned_user_id
    LEFT JOIN users ur ON ur.id = t.requester_id
    LEFT JOIN impact_levels il ON il.id = t.impact_id
    WHERE t.origem = $1
  ) x`;
async function pedidosSgo(origem, filtro, params) {
  const { rows } = await query(`${SQL_PEDIDOS} WHERE ${filtro} ORDER BY atualizado_em, id LIMIT 1000`, [origem, ...params]);
  if (!rows.length) return [];
  const itensPor = new Map();
  (await query(`SELECT ticket_id, name, quantity, metragem, status, to_char(previsao, 'YYYY-MM-DD') AS previsao FROM ticket_materials
                WHERE ticket_id = ANY($1::bigint[]) ORDER BY id`, [rows.map((r) => r.id)])).rows
    .forEach((m) => { const k = String(m.ticket_id); if (!itensPor.has(k)) itensPor.set(k, []); itensPor.get(k).push(m); });
  const estados = await estadoAtual(rows.map((r) => String(r.id)));
  return rows.map((t) => {
    const itens = itensPor.get(String(t.id)) || [];
    const fim = [5, 6].includes(t.status);
    const atual = estados.get(String(t.id)) || {};
    return {
      idExterno: t.id_externo,
      numero: `#${t.id}`,
      os: null,
      situacao: situacaoSgo(t, itens),
      tecnico: t.tecnico || null,
      iniciadoEm: t.iniciado_em ? new Date(t.iniciado_em).toISOString() : null,
      executadoEm: fim && t.resolved_at ? new Date(t.resolved_at).toISOString() : null,
      servicoExecutado: fim ? (t.resolution_notes || null) : null,
      nota: t.avaliacao_nota ?? null,
      comentario: t.avaliacao_nota ? (t.avaliacao_comentario || null) : null,
      motivoCancelamento: t.status === 7 ? (t.cancelamento_motivo || 'Cancelado pela TI.') : null,
      atualizadoEm: new Date(t.atualizado_em).toISOString(),
      local: atual.local || null,
      cnpj: atual.cnpj || null,
      emNomeDe: t.em_nome_de || null,
      comentarios: t.comentarios || 0,
      ti: {
        categoria: atual.categoria || t.sgo_categoria || null,
        prioridade: atual.prioridade || null,
        urgencia: t.urgencia || null,
        precisaAte: atual.precisaAte || null,
        equipamento: atual.equipamento || null,
        visitaPrevista: t.visita || null,
        itens: itens.map((m) => ({ material: m.name, quantidade: m.quantity, ...(m.metragem ? { metros: Number(m.metragem) } : {}),
          situacao: ITEM_SITUACAO[m.status] || 'PEDIDO', previsao: m.previsao || null })),
        manutencao: t.manut_status ? { etapa: MANUT_ETAPA[t.manut_status] || 'PEDIDA', previsao: t.manut_previsao || null } : null,
      },
    };
  });
}

// Um por vez para a mesma chave (o mesmo pedido do SGO).
//   (04/12/2026) Antes a trava era um pg_advisory_lock numa conexão do banco que ficava presa durante toda a criação,
//   enquanto a criação pedia outras conexões. Com 10 pedidos ao mesmo tempo as 10 conexões ficavam presas esperando
//   uma 11ª, e o sistema inteiro parava ~10 s (todas as telas esperando o banco). O servidor é um processo só, então
//   a trava fica na memória; o índice único (origem, id_externo) continua segurando duplicado no banco.
const travas = new Map();
async function umPorVez(chave, fn) {
  const antes = travas.get(chave) || Promise.resolve();
  let soltar;
  const minha = new Promise((r) => { soltar = r; });
  const fila = antes.then(() => minha);
  travas.set(chave, fila);
  await antes;
  try {
    return await fn();
  } finally {
    soltar();
    if (travas.get(chave) === fila) travas.delete(chave);
  }
}

// ---------------- rotas ----------------
router.use(seguro(autenticar));

router.post('/chamados', receberCorpo, seguro(async (req, res) => {
  let b = req.body || {};
  let arquivos = [];
  if (req.is('multipart/form-data')) {
    try { b = JSON.parse((req.body && req.body.dados) || '{}'); } catch { return erro(res, 400, 'O campo "dados" precisa ser um JSON.'); }
    arquivos = (req.files && req.files.fotos) || [];
  }
  const v = validar(b);
  if (v.erro) return erro(res, 400, v.erro);
  const d = v.dados;
  if ((d.fotos.length + arquivos.length) > MAX_FOTOS) return erro(res, 400, `No máximo ${MAX_FOTOS} fotos por pedido.`);
  const o = req.integ;
  // um pedido por vez para o mesmo idExterno (o SGO pode reenviar enquanto o primeiro ainda está sendo criado)
  return umPorVez(`sgo:${o.origem}:${d.idExterno}`, async () => {
    const ja = (await query('SELECT id FROM tickets WHERE origem = $1 AND id_externo = $2', [o.origem, d.idExterno])).rows[0];
    if (ja) {
      const [p] = await pedidosSgo(o.origem, 'id = $2', [ja.id]);
      return res.status(200).json({ ok: true, criado: false, numero: `#${ja.id}`, situacao: p ? p.situacao : 'RECEBIDO', acompanhamento: null });
    }
    let loc = await acharLocal(d);
    const perdido = !loc;
    if (perdido) {
      const ent = (await query('SELECT entity_id FROM users WHERE id = $1', [o.userId])).rows[0];
      if (!ent || !ent.entity_id) return erro(res, 500, 'Integração sem empresa configurada. Avise a TI.');
      loc = { id: null, name: null, entity_id: ent.entity_id, cnpj: null };
    }
    let fotos;
    try { fotos = await lerFotos(d.fotos, arquivos); } catch (e) { if (e instanceof ErroFoto) return erro(res, 400, e.message); throw e; }
    const cfg = await lerConfig();
    const m = await montarPayload(d, loc, cfg);
    if (m.erro) return erro(res, m.status || 400, m.erro);
    // o pedido é da unidade: abre como o usuário do local (sem ele, como o usuário da integração)
    const doLocal = perdido ? null : await usuarioDoLocal(loc);
    const user = doLocal || await usuarioDaOrigem(o.userId, loc.entity_id);
    if (!user) return erro(res, 500, 'Integração sem usuário configurado. Peça à TI para gerar a chave de novo.');
    const r = await criarPeloMesmoCaminho(user, m.corpo, perdido);
    if (r.status >= 400 || !r.body || !r.body.id) {
      const msg = (r.body && (r.body.error || r.body.erro)) || 'Não foi possível abrir o chamado.';
      // 403: regra do local (ex.: manutenção de um equipamento que está cadastrado em outro local)
      return erro(res, r.status === 409 ? 409 : r.status === 403 ? 422 : r.status >= 500 ? 500 : 400, msg);
    }
    const id = r.body.id;
    try {
      await query(`UPDATE tickets SET origem = $2, id_externo = $3, solicitante_nome = $4, solicitante_contato = $5, local_detalhe = $6,
                     melhor_horario = $7, sgo_categoria = $8, sgo_cnpj = $9, sgo_unidade = $10 WHERE id = $1`,
      [id, o.origem, d.idExterno, d.nome, d.contato || null, d.local || null, d.ti.melhorHorario || null, d.semTi ? null : d.ti.categoria,
        d.cnpj || null, d.unidade || null]);
      await query(`INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value) VALUES ($1, $2, 'integracao', $3, $4)`,
        [id, user.id, o.nome, `Criado pela API do ${o.nome} · pedido ${d.idExterno} · ${d.nome}${d.unidade ? ` · ${d.unidade}` : ''}${d.cnpj ? ` · CNPJ ${cnpjUtil.formatar(d.cnpj)}` : ''}${doLocal ? ` · em nome de ${doLocal.name}` : ''}`]);
      await guardarFotos(id, user.id, fotos);
    } catch (e) {
      // não fica chamado pela metade: desfaz e o SGO manda de novo
      await query('DELETE FROM tickets WHERE id = $1', [id]).catch(() => {});
      try { fs.rmSync(path.join(config.uploadsDir, 'tickets', String(id)), { recursive: true, force: true }); } catch { /* ok */ }
      throw e;
    }
    if (perdido) m.avisos.unshift(naoAchouLocal(d));
    return res.status(201).json({ ok: true, criado: true, numero: `#${id}`, situacao: 'RECEBIDO', acompanhamento: null, local: perdido ? null : { nome: loc.name, cnpj: loc.cnpj || null }, emNomeDe: user.name, ...(m.equipamento ? { equipamento: m.equipamento } : {}), ...(m.avisos.length ? { avisos: m.avisos } : {}) });
  });
}));

router.get('/chamados', seguro(async (req, res) => {
  const o = req.integ;
  if (req.query.desde) {
    const t = Date.parse(String(req.query.desde));
    if (Number.isNaN(t)) return erro(res, 400, 'desde precisa ser uma data ISO 8601 (ex.: 2026-11-30T10:00:00-03:00).');
    return res.json({ ok: true, pedidos: await pedidosSgo(o.origem, 'atualizado_em >= $2', [new Date(t).toISOString()]) });
  }
  if (req.query.ids) {
    const ids = [...new Set(String(req.query.ids).split(',').map((s) => s.trim()).filter(Boolean))];
    if (ids.length > 500) return erro(res, 400, 'No máximo 500 ids por consulta.');
    return res.json({ ok: true, pedidos: await pedidosSgo(o.origem, 'id_externo = ANY($2::text[])', [ids]) });
  }
  return erro(res, 400, 'Informe ?desde= ou ?ids=.');
}));

router.post('/chamados/:idExterno/avaliacao', seguro(async (req, res) => {
  const o = req.integ;
  const b = req.body || {};
  const nota = Number(b.nota);
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) return erro(res, 400, 'nota precisa ser um inteiro de 1 a 5.');
  const comentario = String(b.comentario || '').trim().slice(0, 2000);
  const cfg = await lerConfig();
  if (nota < cfg.notaMinima && !comentario) return erro(res, 400, `Com nota abaixo de ${cfg.notaMinima}, o comentário é obrigatório.`);
  const t = (await query('SELECT id, status, assigned_user_id, avaliacao_nota, requester_id, entity_id FROM tickets WHERE origem = $1 AND id_externo = $2',
    [o.origem, String(req.params.idExterno)])).rows[0];
  if (!t) return erro(res, 404, 'Pedido não encontrado para esta origem.');
  if (![5, 6].includes(t.status)) return erro(res, 409, 'O chamado ainda não foi finalizado pela TI.');
  if (t.avaliacao_nota) return erro(res, 409, 'Este chamado já foi avaliado.');
  // qualquer pessoa da unidade avalia; "autor" diz quem foi (opcional)
  const autor = lerAutor(b);
  const quem = autor ? `Avaliação de ${autor} pelo sistema do ${await nomeDaEmpresa(t.entity_id)}` : `Avaliação do ${o.nome}`;
  const texto = `${quem}: nota ${nota}${comentario ? ` — "${comentario}"` : ''}`;
  // (14/12/2026) toda avaliação do gerente fica guardada, também a nota baixa que reabre o chamado (ela conta nos relatórios)
  await query(`INSERT INTO ticket_avaliacoes (ticket_id, tipo, ciclo, nota, comentario, autor_nome, reabriu)
     VALUES ($1, 'sgo', (SELECT count(*) + 1 FROM ticket_avaliacoes WHERE ticket_id = $1 AND tipo = 'sgo'), $2, $3, $4, $5)`,
    [t.id, nota, comentario || null, autor || o.nome || null, nota < cfg.notaMinima]);
  if (nota >= cfg.notaMinima) {
    await query(`UPDATE tickets SET avaliacao_nota = $2, avaliacao_comentario = $3, avaliado_em = now(),
                   status = 6, closed_at = COALESCE(closed_at, now()), updated_at = now(),
                   reopen_until = NULL, awaiting_evaluation = FALSE, closed_by_requester = TRUE WHERE id = $1`, [t.id, nota, comentario || null]); // (21/12/2026) como o fechamento normal
    if (t.status !== 6) await query('INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id) VALUES ($1, $2, 6, $3)', [t.id, t.status, t.requester_id]);
    await query(`INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value) VALUES ($1, $2, 'avaliacao_sgo', NULL, $3)`, [t.id, t.requester_id, texto]);
    await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)", [t.id, t.requester_id, `${texto}. Chamado encerrado.`]);
    return res.json({ ok: true, situacao: 'ENCERRADO' });
  }
  // nota baixa: o chamado volta para a fila da TI; a nota e o comentário ficam no histórico
  const novo = t.assigned_user_id ? 2 : 1;
  await query(`UPDATE tickets SET status = $2, resolved_at = NULL, closed_at = NULL, avaliacao_nota = NULL, avaliacao_comentario = NULL,
                 avaliado_em = NULL, updated_at = now(), reopen_until = NULL, awaiting_evaluation = FALSE, closed_by_requester = FALSE WHERE id = $1`, [t.id, novo]); // (21/12/2026) como a reabertura normal
  await query('INSERT INTO ticket_status_history (ticket_id, old_status, new_status, user_id) VALUES ($1, $2, $3, $4)', [t.id, t.status, novo, t.requester_id]);
  await query(`INSERT INTO ticket_history (ticket_id, user_id, action, old_value, new_value) VALUES ($1, $2, 'reaberto_sgo', $3, $4)`, [t.id, t.requester_id, String(nota), texto]);
  await query("INSERT INTO ticket_messages (ticket_id, user_id, kind, content) VALUES ($1, $2, 'system', $3)",
    [t.id, t.requester_id, `${texto}. Nota abaixo de ${cfg.notaMinima}: o chamado voltou para a fila da TI.`]);
  if (t.assigned_user_id) {
    const notify = require('../services/notify');
    await notify.createInApp(t.assigned_user_id, `#${t.id} reaberto pelo ${o.nome}`, texto, t.id).catch(() => {});
  }
  return res.json({ ok: true, situacao: 'REABERTO' });
}));

// ---------------- consultas para montar a tela do gerente ----------------
const NOME_TELA = {
  computador: 'Computador com problema', internet: 'Internet ou rede', sistema: 'Sistema ou programa', impressora: 'Impressora ou impressão',
  acesso: 'Acesso ou senha', fiscal: 'Nota fiscal / certificado', periferico: 'Equipamentos ou periféricos', eletrico: 'Problemas elétricos',
  materiais: 'Requisição de materiais', manutencao: 'Solicitar manutenção', outro: 'Outro assunto de TI',
};
const PEDE_TEXTO = { outro: 'obrigatorio', sozinho: 'recomendado' };
router.get('/catalogo', seguro(async (req, res) => {
  const cats = await categoriasDoPerfil(null);
  const comInventario = await inventario.ligado();
  const categorias = CATEGORIAS.filter((cod) => comInventario || cod !== 'manutencao').map((cod) => {
    // a categoria desligada não aparece no catálogo (mesmo que o código ainda seja aceito)
    const c = cod === 'periferico' && !cats.some((x) => normal(x.name).startsWith(NOME_CATEGORIA.periferico)) ? null : acharCategoria(cats, cod);
    return c ? { codigo: cod, nome: cod === 'outro' ? NOME_TELA.outro : c.name, pedeEquipamento: !comInventario ? 'nao' : cod === 'manutencao' ? 'obrigatorio' : PEDE_EQUIP.includes(cod) ? 'sim' : 'nao' } : null;
  }).filter(Boolean);
  const cfg = await lerConfig();
  const niveis = (await query('SELECT name, description, priority FROM impact_levels WHERE active AND profile_id IS NULL ORDER BY priority')).rows;
  const prioridades = ['critica', 'alta', 'normal', 'baixa'].map((cod) => {
    const p = Number(cfg.prioridades[cod]);
    const n = niveis.find((x) => x.priority === p) || niveis.slice().sort((a, b) => Math.abs(a.priority - p) - Math.abs(b.priority - p))[0];
    return { codigo: cod, urgencia: n ? n.name : null, descricao: n ? n.description || null : null };
  });
  const materiais = (await query(`SELECT name, unit, tipo FROM materials WHERE active
    ORDER BY CASE tipo WHEN 'equipamento' THEN 1 WHEN 'periferico' THEN 2 ELSE 3 END, sort_order, name`)).rows.map((m) => {
    const n = normal(m.name);
    return { nome: m.name, tipo: m.tipo || 'periferico', unidade: m.unit || 'un',
      pedeMetros: m.tipo === 'periferico' && /\bcabo/.test(n), pedeImpressora: /toner|cartucho|cilindro|drum|unidade de imagem|fotocondutor/.test(n) };
  });
  const motivosEncerramento = Object.entries(tickets.MOTIVOS_USUARIO).map(([codigo, nome]) => ({
    codigo, nome, pedeTexto: PEDE_TEXTO[codigo] || 'nao', pedeRef: codigo === 'repetido', precisaTecnico: codigo === 'resolvido' }));
  res.json({ ok: true, categorias, prioridades, materiais, motivosEncerramento });
}));

router.get('/locais', seguro(async (req, res) => {
  const { rows } = await query('SELECT cnpj, name, city, state FROM locations WHERE active AND cnpj IS NOT NULL ORDER BY name');
  res.json({ ok: true, locais: rows.map((l) => ({ cnpj: l.cnpj, cnpjFormatado: cnpjUtil.formatar(l.cnpj), nome: l.name, cidade: l.city || null, uf: l.state || null })) });
}));

router.get('/locais/:cnpj/equipamentos', seguro(async (req, res) => {
  const comInventario = await inventario.ligado(); // desligado: a lista vem vazia (o gerente segue sem escolher o equipamento)
  const c = cnpjUtil.normalizar(req.params.cnpj);
  if (!cnpjUtil.valido(c)) return erro(res, 400, 'cnpj inválido: confira os 14 caracteres.');
  const loc = (await query('SELECT id, name FROM locations WHERE active AND cnpj = $1', [c])).rows[0];
  if (!loc) return erro(res, 404, `CNPJ ${cnpjUtil.formatar(c)} não está cadastrado na Central de Serviços. Avise a TI.`);
  const { rows } = !comInventario ? { rows: [] } : await query(
    `SELECT name, type, asset_tag, etiqueta_empresa FROM assets
      WHERE location_id = $1 AND status NOT IN ('DISPOSED','LOST','STOCK','READY','ORDERED')
        AND (asset_tag IS NOT NULL OR etiqueta_empresa IS NOT NULL)
      ORDER BY type, name, asset_tag`, [loc.id]);
  res.json({ ok: true, local: { nome: loc.name, cnpj: c }, equipamentos: rows.map((a) => ({
    nome: a.name, tipo: a.type, etiquetaOrcim: a.asset_tag || null, etiquetaEmpresa: a.etiqueta_empresa || null,
    impressora: a.type === 'PRINTER' || /impressora|multifuncional/.test(normal(a.name)) })) });
}));

router.get('/calendario', seguro(async (req, res) => {
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
  const de = req.query.de === undefined ? hojeSP() : String(req.query.de);
  const ate = req.query.ate === undefined ? new Date(Date.parse(de) + 60 * 86400000).toISOString().slice(0, 10) : String(req.query.ate);
  if (!ok(de) || !ok(ate)) return erro(res, 400, 'de e ate no formato AAAA-MM-DD.');
  const dias = (Date.parse(ate) - Date.parse(de)) / 86400000;
  if (dias < 0 || dias > 120) return erro(res, 400, 'Período de até 120 dias, com de antes de ate.');
  const { rows } = await query(
    `SELECT to_char(needed_by, 'YYYY-MM-DD') AS dia, count(*)::int AS n FROM tickets
      WHERE needed_by BETWEEN $1 AND $2 AND status IN (1,2,3,4) GROUP BY 1 ORDER BY 1`, [de, ate]);
  const porDia = {};
  rows.forEach((r) => { porDia[r.dia] = r.n; });
  res.json({ ok: true, de, ate, dias: porDia });
}));

// ---------------- notificações dos chamados desta origem ----------------
//   Saem os avisos de quem abriu o chamado na Central (o usuário do local; nos pedidos antigos, o da integração),
//   só dos chamados que vieram deste SGO, em ordem de id. Os de gestor que o usuário da integração recebe ficam de fora.
const TIPOS_AVISO = ['aberto', 'tecnico', 'situacao', 'comentario', 'item', 'previsao', 'manutencao', 'visita', 'alteracao'];
function tipoDoAviso(n) {
  if (TIPOS_AVISO.includes(n.tipo)) return n.tipo;
  const s = normal(n.title);
  if (/aberto com sucesso/.test(s)) return 'aberto';
  if (/previsao/.test(s)) return 'previsao';
  if (/manutencao/.test(s)) return 'manutencao';
  if (/rota da ti/.test(s)) return 'visita';
  if (/seu pedido/.test(s)) return 'item';
  if (/mensagem|citou voce/.test(s)) return 'comentario';
  if (/atribuido/.test(s)) return 'tecnico';
  return 'situacao';
}
// o formato de cada aviso (a consulta e o aviso na hora usam o mesmo): rows com id, title, message, tipo, dados,
//   created_at, ticket_id e id_externo
async function formatarAvisos(rows) {
  const comAlteracao = [...new Set(rows.filter((n) => tipoDoAviso(n) === 'alteracao').map((n) => String(n.ticket_id)))];
  const estados = await estadoAtual(comAlteracao);
  return rows.map((n) => {
    const tipo = tipoDoAviso(n);
    return { id: Number(n.id), numero: `#${n.ticket_id}`, idExterno: n.id_externo, tipo,
      titulo: n.title, texto: n.message || '', criadoEm: new Date(n.created_at).toISOString(),
      ...(tipo === 'alteracao' ? { campos: (n.dados && n.dados.campos) || [], atual: estados.get(String(n.ticket_id)) || null } : {}) };
  });
}
router.get('/notificacoes', seguro(async (req, res) => {
  const o = req.integ;
  const desde = req.query.desde === undefined || req.query.desde === '' ? 0 : Number(req.query.desde);
  if (!Number.isInteger(desde) || desde < 0) return erro(res, 400, 'desde precisa ser o id da última notificação recebida (0 na primeira vez).');
  const { rows } = await query(
    `SELECT n.id, n.title, n.message, n.tipo, n.dados, n.created_at, t.id AS ticket_id, t.id_externo
       FROM inapp_notifications n JOIN tickets t ON t.id = n.ticket_id
      WHERE t.origem = $1 AND n.user_id = t.requester_id AND n.id > $2
      ORDER BY n.id LIMIT 500`, [o.origem, desde]);
  const notificacoes = await formatarAvisos(rows);
  res.json({ ok: true, notificacoes, ultimoId: notificacoes.length ? notificacoes.at(-1).id : desde });
}));

// ---------------- o próprio gerente encerra ----------------
//   Mesmos motivos e regras de quem abriu o chamado pela Central (encerrar-usuario): o texto vai para a conversa do chamado
//   e o técnico (ou a coordenação) é avisado.
router.post('/chamados/:idExterno/encerrar', seguro(async (req, res) => {
  const o = req.integ;
  const b = req.body || {};
  const t = (await query('SELECT id, status, assigned_user_id, requester_id, entity_id, solicitante_nome FROM tickets WHERE origem = $1 AND id_externo = $2',
    [o.origem, String(req.params.idExterno)])).rows[0];
  if (!t) return erro(res, 404, 'Pedido não encontrado para esta origem.');
  if (![1, 2, 3, 4].includes(Number(t.status))) return erro(res, 409, 'Este pedido já foi encerrado.');
  const motivo = String(b.motivo || '');
  if (!tickets.MOTIVOS_USUARIO[motivo]) return erro(res, 400, `motivo inválido: use ${Object.keys(tickets.MOTIVOS_USUARIO).join(', ')}.`);
  const texto = String(b.texto || '').trim().slice(0, 1000);
  if (motivo === 'outro' && !texto) return erro(res, 400, 'Em outro, informe o texto.');
  const corpo = { motivo, nota: texto, confirmar: !!b.confirmar };
  if (motivo === 'resolvido') {
    if (!t.assigned_user_id) return erro(res, 422, 'Este pedido ainda não tem técnico: use outro motivo (ex.: sozinho).');
    corpo.tecnico_id = String(t.assigned_user_id);
  }
  if (motivo === 'repetido') {
    const ref = String(b.ref || '').trim();
    if (!ref) return erro(res, 400, 'Em repetido, informe ref: o idExterno ou o número (#12) do outro pedido.');
    const porId = (await query('SELECT id FROM tickets WHERE origem = $1 AND id_externo = $2', [o.origem, ref])).rows[0];
    corpo.ref = porId ? `#${porId.id}` : ref;
  }
  // qualquer pessoa da unidade encerra: a Central age como o usuário do local e diz quem foi
  const base = await quemAgePeloPedido(t, o);
  if (!base) return erro(res, 500, 'Integração sem usuário configurado. Peça à TI para gerar a chave de novo.');
  const autor = lerAutor(b) || String(t.solicitante_nome || '').trim().slice(0, 120);
  const doLocal = String(t.requester_id) !== String(o.userId);
  const user = { ...base, name: doLocal ? `${base.name}${autor ? ` (${autor} pelo sistema do ${await nomeDaEmpresa(t.entity_id)})` : ''}` : (autor ? `${autor} (${o.nome})` : o.nome) };
  const antes = (await query('SELECT COALESCE(max(id), 0) AS id FROM ticket_messages WHERE ticket_id = $1', [t.id])).rows[0].id;
  const r = await pelaTela(tickets.encerrarPeloUsuario, user, corpo, { id: String(t.id) });
  // a mensagem do encerramento também guarda quem foi no SGO (para a conversa que o SGO lê)
  if (r.status < 400 && autor) {
    await query('UPDATE ticket_messages SET autor_externo = $3 WHERE ticket_id = $1 AND user_id = $2 AND id > $4', [t.id, base.id, autor, antes]).catch(() => {});
  }
  if (r.status === 409 && r.body && r.body.em_atendimento) {
    return res.status(409).json({ erro: r.body.error, emAtendimento: true, tecnico: r.body.tecnico || null });
  }
  if (r.status >= 400) {
    const msg = (r.body && (r.body.error || r.body.erro)) || 'Não foi possível encerrar.';
    return erro(res, r.status === 403 ? 403 : r.status >= 500 ? 500 : 422, msg);
  }
  const novo = Number(r.body && r.body.status);
  return res.json({ ok: true, numero: `#${t.id}`, situacao: novo === 5 ? 'AGUARDANDO_AVALIACAO' : 'ENCERRADO' });
}));

// ---------------- comentários: a conversa do chamado ----------------
//   Qualquer pessoa do SGO ligada à unidade lê e comenta. O comentário entra como o usuário do local, com
//   "(comentário de Fulano pelo sistema do Grupo Beija-flor)" no fim; a TI é avisada como em qualquer mensagem.
const EQUIPE_TI = ['admin', 'moderator', 'technician'];
const TIPO_MSG = { comment: 'comentario', note: 'instrucao', system: 'sistema', approval: 'sistema' };
const RE_MENCAO = /@\[([^\]\n]{1,80})\]\(u(\d+)\)/g;
function formatarComentario(m, t, primeiroId) {
  const abertura = String(m.id) === String(primeiroId) && m.kind === 'comment';
  const peloSgo = !!m.autor_externo || (abertura && !!t.origem && !!t.solicitante_nome);
  const limpo = String(m.content || '').replace(RE_MENCAO, '@$1');
  return {
    id: Number(m.id),
    tipo: TIPO_MSG[m.kind] || 'sistema',
    abertura,
    autor: m.autor_externo || (abertura && peloSgo ? t.solicitante_nome : m.autor_nome),
    equipe: EQUIPE_TI.includes(m.autor_role) ? 'ti' : 'unidade',
    peloSgo,
    emNomeDe: peloSgo ? m.autor_nome : null,
    texto: m.autor_externo ? limpo.replace(RE_ASSINATURA, '') : limpo,
    criadoEm: new Date(m.created_at).toISOString(),
  };
}
const pedidoPorId = async (o, idExterno) => (await query(
  'SELECT id, status, requester_id, entity_id, origem, solicitante_nome FROM tickets WHERE origem = $1 AND id_externo = $2', [o.origem, String(idExterno)])).rows[0];
async function conversa(t) {
  const { rows } = await query(
    `SELECT m.id, m.kind, m.content, m.autor_externo, m.created_at, u.name AS autor_nome, u.role AS autor_role
       FROM ticket_messages m JOIN users u ON u.id = m.user_id
      WHERE m.ticket_id = $1 AND m.kind <> 'internal' ORDER BY m.created_at, m.id`, [t.id]);
  const primeiro = (await query('SELECT min(id) AS id FROM ticket_messages WHERE ticket_id = $1', [t.id])).rows[0].id;
  return rows.map((m) => formatarComentario(m, t, primeiro));
}
router.get('/chamados/:idExterno/comentarios', seguro(async (req, res) => {
  const t = await pedidoPorId(req.integ, req.params.idExterno);
  if (!t) return erro(res, 404, 'Pedido não encontrado para esta origem.');
  res.json({ ok: true, numero: `#${t.id}`, comentarios: await conversa(t) });
}));
router.post('/chamados/:idExterno/comentarios', seguro(async (req, res) => {
  const o = req.integ;
  const b = req.body || {};
  const autor = lerAutor(b);
  if (!autor) return erro(res, 400, 'Informe autor.nome: quem escreveu no SGO.');
  const texto = String(b.texto || '').trim();
  if (!texto) return erro(res, 400, 'Informe o texto do comentário.');
  if (texto.length > 4000) return erro(res, 400, 'O comentário passa de 4000 caracteres.');
  // idComentario (opcional): o id do comentário no SGO. Mandar de novo o mesmo não duplica
  const idComentario = b.idComentario === undefined || b.idComentario === null ? '' : String(b.idComentario).trim().slice(0, 80);
  const t = await pedidoPorId(o, req.params.idExterno);
  if (!t) return erro(res, 404, 'Pedido não encontrado para esta origem.');
  if (idComentario) {
    const ja = (await query(
      `SELECT m.id, m.kind, m.content, m.autor_externo, m.created_at, u.name AS autor_nome, u.role AS autor_role
         FROM ticket_messages m JOIN users u ON u.id = m.user_id WHERE m.ticket_id = $1 AND m.id_externo = $2`, [t.id, idComentario])).rows[0];
    if (ja) return res.status(200).json({ ok: true, criado: false, numero: `#${t.id}`, comentario: formatarComentario(ja, t, null) });
  }
  const user = await quemAgePeloPedido(t, o);
  if (!user) return erro(res, 500, 'Integração sem usuário configurado. Peça à TI para gerar a chave de novo.');
  // texto com @[...](u..) não vira citação de ninguém na Central
  const conteudo = `${texto.replace(/@\[/g, '@ [')}\n\n${assinatura(autor, await nomeDaEmpresa(t.entity_id))}`;
  const r = await pelaTela(tickets.enviarMensagem, user, { content: conteudo }, { id: String(t.id) });
  if (r.status >= 400 || !r.body || !r.body.id) {
    const msg = (r.body && (r.body.error || r.body.erro)) || 'Não foi possível comentar.';
    return erro(res, r.status === 403 ? 403 : r.status >= 500 ? 500 : 422, msg);
  }
  await query('UPDATE ticket_messages SET autor_externo = $2, id_externo = $3 WHERE id = $1', [r.body.id, autor, idComentario || null]);
  const m = { ...r.body, autor_externo: autor, autor_nome: user.name, autor_role: user.role };
  return res.status(201).json({ ok: true, criado: true, numero: `#${t.id}`, comentario: formatarComentario(m, t, null) });
}));

// erros inesperados: resposta curta em português (sem detalhes internos)
// eslint-disable-next-line no-unused-vars
router.use((e, req, res, next) => { console.error('[publico/sgo]', e.message); erro(res, 500, 'Falha interna no sistema de TI. Tente de novo.'); });

module.exports = router;
module.exports.ORIGENS = ORIGENS;
module.exports.sha256 = sha256;
module.exports.lerConfig = lerConfig;
module.exports.PADRAO_CONFIG = PADRAO_CONFIG;
module.exports.formatarAvisos = formatarAvisos;
module.exports.locaisSemUsuario = locaisSemUsuario;
