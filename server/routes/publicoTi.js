// ---------------------------------------------------------------------
// Integração Central → sistema de T.I. do Grupo Beija-flor (Painel Beija-Flor): inventário e compras
//   Contrato da seção 9 de docs/integracao/Central-ORCIM-inventario-e-cotacoes.pdf. Só leitura.
//     GET /api/publico/ti/inventario?desde=<data ISO>&pagina=1  itens do inventário criados ou alterados desde a data
//     GET /api/publico/ti/compras?desde=<data ISO>&pagina=1     itens de pedido criados ou alterados desde a data
//     GET /api/publico/ti/catalogo                               categorias, situações, etapas e detalhes de origem
//     GET /api/publico/ti/locais                                 locais com CNPJ (para casar os locais dos dois sistemas)
//   Cabeçalho x-sge-chave com a chave da origem "ti" (Cadastros > Integração SGO); só o hash SHA-256 fica no banco.
//   Esta chave só abre estas rotas (e a do SGO só as do SGO). Erros sempre { "erro": "..." } em português.
//   Nunca saem: acessos e senhas (anydesk, usuário/senha mestre), IP e MAC, telefones e nomes de quem pediu.
//   Itens do Estoque da ORCIM (sem empresa) não saem: só o que já é da empresa.
// ---------------------------------------------------------------------
const express = require('express');
const crypto = require('crypto');
const { query } = require('../db');

const router = express.Router();
const ORIGEM = 'ti';
const POR_PAGINA = 500;
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const erro = (res, codigo, msg) => res.status(codigo).json({ erro: msg });
const seguro = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

const SITUACOES = {
  OPERATING: 'Operando', STOCK: 'No estoque', READY: 'Pronto para entrega', ORDERED: 'A caminho',
  REPAIR: 'Em conserto', BROKEN: 'Estragado', DISPOSED: 'Descartado', LOST: 'Extraviado',
};
// versões antigas da Central
const SITUACAO_ANTIGA = { ACTIVE: 'OPERATING', MAINTENANCE: 'REPAIR', INACTIVE: 'STOCK' };
const ETAPAS = {
  solicitado: 'Pedido', comprado: 'Comprado', chegou: 'Recebido na ORCIM', rota: 'A caminho do local',
  entregue: 'Entregue', cancelado: 'Cancelado',
};
const ORIGENS_DETALHE = {
  estoque_orcim: 'Saiu do Estoque da ORCIM',
  estoque_local: 'Atendido com o estoque do próprio local',
  compra_direta_local: 'Comprado pela ORCIM com entrega direto no local',
  compra_orcim: 'Comprado pela ORCIM',
  cadastro: 'Cadastrado direto no inventário, sem pedido',
};
const COMPRADO = ['comprado', 'chegou', 'rota', 'entregue'];

// detalhe da origem (seção 6 do documento), na ordem
function origemDetalhe(tm, semEmpresa) {
  if (semEmpresa || (tm && tm.origem_orcim)) return 'estoque_orcim';
  if (!tm) return 'cadastro';
  if (tm.origem_local) return 'estoque_local';
  if (tm.etapas && tm.etapas.direto) return 'compra_direta_local';
  if (COMPRADO.includes(tm.status)) return 'compra_orcim';
  return null; // ainda não comprado (pedido ou cancelado)
}

async function autenticar(req, res, next) {
  const chave = String(req.get('x-sge-chave') || '').trim();
  if (!chave) return erro(res, 401, 'Falta o cabeçalho x-sge-chave.');
  const linha = (await query('SELECT origem FROM integracao_chaves WHERE chave_hash = $1', [sha256(chave)])).rows[0];
  if (!linha || linha.origem !== ORIGEM) return erro(res, 401, 'Chave inválida.');
  query('UPDATE integracao_chaves SET ultimo_uso = now() WHERE origem = $1', [ORIGEM]).catch(() => {});
  return next();
}
router.use(seguro(autenticar));

// ?desde=<data ISO>&pagina=N
function paginacao(req, res) {
  let desde = null;
  if (req.query.desde !== undefined && String(req.query.desde).trim() !== '') {
    const d = new Date(String(req.query.desde).trim());
    if (Number.isNaN(d.getTime())) { erro(res, 400, 'desde: use uma data ISO 8601 (ex.: 2026-12-17T14:00:00Z).'); return null; }
    desde = d.toISOString();
  }
  const pagina = req.query.pagina === undefined ? 1 : Number(req.query.pagina);
  if (!Number.isInteger(pagina) || pagina < 1) { erro(res, 400, 'pagina: use um número inteiro a partir de 1.'); return null; }
  return { desde, pagina, offset: (pagina - 1) * POR_PAGINA };
}

const local = (r, p = 'l_') => (r[`${p}id`] ? {
  id: Number(r[`${p}id`]), nome: r[`${p}nome`], cnpj: r[`${p}cnpj`] || null, cidade: r[`${p}cidade`] || null, uf: r[`${p}uf`] || null,
} : null);

router.get('/inventario', seguro(async (req, res) => {
  const p = paginacao(req, res);
  if (!p) return;
  const { rows } = await query(
    `SELECT a.id, a.entity_id, e.name AS empresa_nome, a.name, a.type, a.status, a.controle, a.quantity,
            a.asset_tag, a.etiqueta_empresa, a.manufacturer, a.model, a.serial_number, a.price, a.preco_proprio,
            a.fornecedor, a.nota_fiscal, a.purchase_date::text AS purchase_date, a.warranty_expiration::text AS warranty_expiration,
            a.department, a.description, a.notes, a.created_at, a.updated_at,
            l.id AS l_id, l.name AS l_nome, l.cnpj AS l_cnpj, l.city AS l_cidade, l.state AS l_uf,
            c.nome AS cat_nome, c.grupo AS cat_grupo,
            tm.id AS tm_id, tm.ticket_id AS tm_ticket, tm.status AS tm_status, tm.etapas AS tm_etapas,
            tm.origem_orcim AS tm_origem_orcim, tm.origem_local AS tm_origem_local,
            count(*) OVER () AS total
     FROM assets a
     LEFT JOIN entities e ON e.id = a.entity_id
     LEFT JOIN locations l ON l.id = a.location_id
     LEFT JOIN inv_categorias c ON c.chave = a.type
     LEFT JOIN LATERAL (
       SELECT x.id, x.ticket_id, x.status, x.etapas, x.origem_orcim, x.origem_local FROM ticket_materials x
       WHERE x.asset_id = a.id OR a.id = ANY(x.asset_ids) ORDER BY x.id DESC LIMIT 1
     ) tm ON true
     WHERE a.entity_id IS NOT NULL AND ($1::timestamptz IS NULL OR a.updated_at >= $1::timestamptz)
     ORDER BY a.updated_at, a.id
     LIMIT ${POR_PAGINA} OFFSET $2`, [p.desde, p.offset]);
  const total = rows.length ? Number(rows[0].total) : 0;
  res.json({
    gerado_em: new Date().toISOString(), pagina: p.pagina, por_pagina: POR_PAGINA, tem_mais: p.offset + rows.length < total, total,
    itens: rows.map((a) => {
      const situacao = SITUACOES[a.status] ? a.status : (SITUACAO_ANTIGA[a.status] || a.status);
      const tm = a.tm_id ? { status: a.tm_status, etapas: a.tm_etapas, origem_orcim: a.tm_origem_orcim, origem_local: a.tm_origem_local } : null;
      return {
        id_central: Number(a.id),
        origem: 'Orcim',
        origem_detalhe: origemDetalhe(tm, false) || 'compra_orcim',
        empresa: { id: Number(a.entity_id), nome: a.empresa_nome },
        local: local(a),
        setor: a.department || null,
        nome: a.name,
        categoria: { chave: a.type, nome: a.cat_nome || a.type, grupo: a.cat_grupo || 'equipamento' },
        situacao: { valor: situacao, nome: SITUACOES[situacao] || a.status },
        controle: a.controle || 'unidade',
        quantidade: a.controle === 'quantidade' ? Number(a.quantity || 1) : 1,
        etiqueta_orcim: a.asset_tag || null,
        etiqueta_empresa: a.etiqueta_empresa || null,
        fabricante: a.manufacturer || null, modelo: a.model || null, numero_serie: a.serial_number || null,
        preco_unitario: num(a.price), fornecedor: a.fornecedor || null, nota_fiscal: a.nota_fiscal || null,
        data_compra: a.purchase_date || null, garantia_ate: a.warranty_expiration || null,
        descricao: a.description || null, observacoes: a.notes || null,
        pedido: a.tm_id ? { id_item_pedido: Number(a.tm_id), chamado: `#${a.tm_ticket}` } : null,
        criado_em: a.created_at, alterado_em: a.updated_at,
      };
    }),
  });
}));

router.get('/compras', seguro(async (req, res) => {
  const p = paginacao(req, res);
  if (!p) return;
  const { rows } = await query(
    `SELECT tm.id, tm.ticket_id, t.created_at AS aberto_em, tm.name, tm.tipo, tm.asset_type, tm.quantity, tm.unit, tm.detalhe,
            tm.metragem, tm.status, tm.etapas, tm.price, tm.fornecedor, tm.nota_fiscal, tm.previsao::text AS previsao,
            tm.cotacoes, tm.asset_id, tm.asset_ids, tm.origem_orcim, tm.origem_local, tm.destino, tm.updated_at,
            l.id AS l_id, l.name AS l_nome, l.cnpj AS l_cnpj, l.city AS l_cidade, l.state AS l_uf,
            count(*) OVER () AS total
     FROM ticket_materials tm
     JOIN tickets t ON t.id = tm.ticket_id
     LEFT JOIN locations l ON l.id = COALESCE(tm.location_id, t.location_id)
     WHERE ($1::timestamptz IS NULL OR tm.updated_at >= $1::timestamptz)
     ORDER BY tm.updated_at, tm.id
     LIMIT ${POR_PAGINA} OFFSET $2`, [p.desde, p.offset]);
  const total = rows.length ? Number(rows[0].total) : 0;
  res.json({
    gerado_em: new Date().toISOString(), pagina: p.pagina, por_pagina: POR_PAGINA, tem_mais: p.offset + rows.length < total, total,
    itens: rows.map((m) => {
      const cotacoes = Array.isArray(m.cotacoes) ? m.cotacoes : [];
      const ids = [...new Set([...(m.asset_ids || []), ...(m.asset_id ? [m.asset_id] : [])].map(Number))];
      return {
        id_item_pedido: Number(m.id),
        chamado: { id: Number(m.ticket_id), numero: `#${m.ticket_id}`, aberto_em: m.aberto_em },
        origem: 'Orcim',
        origem_detalhe: origemDetalhe(m, false),
        local_entrega: local(m),
        item: m.name, tipo: m.tipo || null, categoria: m.asset_type || null,
        quantidade: Number(m.quantity), unidade: m.unit || null, detalhe: m.detalhe || null, metragem: num(m.metragem),
        etapa: { valor: m.status, nome: m.status === 'solicitado' && cotacoes.length ? 'Em cotação' : (ETAPAS[m.status] || m.status) },
        etapas: m.etapas || {},
        destino: m.destino || null,
        preco_unitario: num(m.price), fornecedor: m.fornecedor || null, nota_fiscal: m.nota_fiscal || null,
        previsao_chegada: m.previsao || null,
        cotacoes: cotacoes.map((c) => ({
          id: c.id || null, por: c.por_nome || null, em: c.em || null, loja: c.loja || null, modelo: c.modelo || null,
          preco_unitario: num(c.preco), link: c.link || null, escolhida: !!c.escolhida,
        })),
        ids_inventario: ids,
        alterado_em: m.updated_at,
      };
    }),
  });
}));

router.get('/catalogo', seguro(async (req, res) => {
  const { rows } = await query('SELECT chave, nome, grupo FROM inv_categorias ORDER BY ordem, nome');
  res.json({
    categorias: rows,
    situacoes: Object.entries(SITUACOES).map(([valor, nome]) => ({ valor, nome })),
    etapas: Object.entries(ETAPAS).map(([valor, nome]) => ({ valor, nome })),
    origens_detalhe: Object.entries(ORIGENS_DETALHE).map(([valor, nome]) => ({ valor, nome })),
  });
}));

router.get('/locais', seguro(async (req, res) => {
  const { rows } = await query(
    `SELECT l.id, l.name, l.code, l.cnpj, l.city, l.state, l.active, e.name AS empresa
     FROM locations l LEFT JOIN entities e ON e.id = l.entity_id ORDER BY l.name`);
  res.json({
    locais: rows.map((l) => ({
      id: Number(l.id), nome: l.name, codigo: l.code || null, cnpj: l.cnpj || null, cidade: l.city || null, uf: l.state || null,
      ativo: !!l.active, empresa: l.empresa || null,
    })),
  });
}));

// erros sempre em JSON e em português (nada de página HTML nem detalhe do banco)
router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('[publico/ti]', err && err.message);
  erro(res, 500, 'Erro interno na Central. Tente de novo em alguns minutos.');
});
router.use((req, res) => erro(res, 404, 'Rota não encontrada.'));

module.exports = router;
module.exports.ORIGEM_TI = ORIGEM;
