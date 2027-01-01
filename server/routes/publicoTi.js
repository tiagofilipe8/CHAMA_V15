// ---------------------------------------------------------------------
// Integração Central → sistema de T.I. do Grupo Beija-flor (Painel Beija-Flor): inventário e compras
//   Contrato da seção 9 de docs/integracao/Central-ORCIM-inventario-e-cotacoes.pdf. Só leitura.
//     GET /api/publico/ti/inventario?desde=<data ISO>&pagina=1  itens do inventário criados ou alterados desde a data
//     GET /api/publico/ti/compras?desde=<data ISO>&pagina=1     itens de pedido criados ou alterados desde a data
//     GET /api/publico/ti/manutencoes?desde=&pagina=             manutenções dos itens (pedidos com etapas e registros feitos)
//     GET /api/publico/ti/movimentacoes?desde=&pagina=           entradas, retiradas, devoluções e transferências de estoque
//     GET /api/publico/ti/historico?desde=&pagina=               cada mudança de campo dos itens (quem, quando, de -> para)
//     GET /api/publico/ti/catalogo                               categorias, situações, etapas e detalhes de origem
//     GET /api/publico/ti/locais                                 locais com CNPJ (para casar os locais dos dois sistemas)
//   Cabeçalho x-sge-chave com a chave da origem "ti" (Cadastros > Integração SGO); só o hash SHA-256 fica no banco.
//   Esta chave só abre estas rotas (e a do SGO só as do SGO). Erros sempre { "erro": "..." } em português.
//   O inventário vai com a ficha técnica (processador, memória, disco, sistema, licença, toner...) e com quem o item está.
//   Nunca saem: acessos e senhas (anydesk, usuário/senha mestre, nem no histórico), IP e MAC, telefones e nomes de quem pediu.
//   Itens do Estoque da ORCIM (sem empresa) não saem: só o que já é da empresa.
// ---------------------------------------------------------------------
const express = require('express');
const crypto = require('crypto');
const { query } = require('../db');
const inventario = require('../services/inventario');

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
            a.cpu_info, a.memory_info, a.hd_info, a.os_info, a.license_info, a.webcam, a.eth_port, a.toner, a.cilindro,
            a.last_seen_at, a.next_maintenance_date::text AS proxima_manutencao, COALESCE(ru.name, a.dono_nome) AS responsavel,
            l.id AS l_id, l.name AS l_nome, l.cnpj AS l_cnpj, l.city AS l_cidade, l.state AS l_uf,
            c.nome AS cat_nome, c.grupo AS cat_grupo,
            tm.id AS tm_id, tm.ticket_id AS tm_ticket, tm.status AS tm_status, tm.etapas AS tm_etapas,
            tm.origem_orcim AS tm_origem_orcim, tm.origem_local AS tm_origem_local,
            count(*) OVER () AS total
     FROM assets a
     LEFT JOIN entities e ON e.id = a.entity_id
     LEFT JOIN locations l ON l.id = a.location_id
     LEFT JOIN inv_categorias c ON c.chave = a.type
     LEFT JOIN users ru ON ru.id = a.responsible_user_id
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
    // (22/12/2026) desligado na Central: os itens continuam aqui, mas não mudam enquanto ele não voltar
    inventario_ligado: await inventario.ligado(),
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
        responsavel: a.responsavel || null,
        ficha_tecnica: {
          processador: a.cpu_info || null, memoria: a.memory_info || null, disco: a.hd_info || null, sistema: a.os_info || null,
          licenca: a.license_info || null, webcam: a.webcam ?? null, porta_rede: a.eth_port ?? null, toner: a.toner || null, cilindro: a.cilindro || null,
        },
        visto_pelo_agente_em: a.last_seen_at || null, proxima_manutencao: a.proxima_manutencao || null,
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

// resposta paginada padrão (gerado_em, pagina, por_pagina, tem_mais, total, itens)
function pagina(p, rows, mapa) {
  const total = rows.length ? Number(rows[0].total) : 0;
  return {
    gerado_em: new Date().toISOString(), pagina: p.pagina, por_pagina: POR_PAGINA, tem_mais: p.offset + rows.length < total, total,
    itens: rows.map(mapa),
  };
}
const ETAPAS_MANUTENCAO = {
  pedida: 'A buscar para manutenção', retirada: 'Retirado pela TI', em_conserto: 'Em conserto', pronta: 'Pronto, na ORCIM',
  rota: 'Voltando para o local', devolvida: 'Devolvido', sem_conserto: 'Sem conserto', cancelada: 'Cancelada',
};
const MOVIMENTOS = { entry: 'Entrada', withdraw: 'Retirada', return: 'Devolução', transfer: 'Transferência' };
// histórico: nada de acesso, senha, IP, MAC nem telefone
const HIST_FORA_ACOES = ['SecretChanged', 'SecretViewed'];
const HIST_FORA_CAMPOS = '(anydesk|master_|password|senha|ip_address|mac_address|telefone)';

// manutenções: os pedidos de manutenção (com etapas) e os registros de manutenção feita no item
router.get('/manutencoes', seguro(async (req, res) => {
  const p = paginacao(req, res);
  if (!p) return;
  const { rows } = await query(
    `SELECT x.*, count(*) OVER () AS total FROM (
       SELECT 'ordem-' || m.id AS id, 'ordem' AS tipo, m.asset_id, a.name AS item, m.ticket_id, m.problema AS descricao, m.status,
              m.etapas, m.previsao::text AS previsao, m.solucao, NULL::text AS feita_em, m.created_at,
              GREATEST(m.created_at, COALESCE(m.status_at, m.created_at)) AS alterado
       FROM manutencoes m JOIN assets a ON a.id = m.asset_id WHERE a.entity_id IS NOT NULL
       UNION ALL
       SELECT 'registro-' || r.id, 'registro', r.asset_id, a.name, NULL, r.description, NULL,
              '{}'::jsonb, NULL, NULL, r.performed_at::text, r.created_at, GREATEST(r.created_at, COALESCE(r.updated_at, r.created_at))
       FROM asset_maintenances r JOIN assets a ON a.id = r.asset_id WHERE a.entity_id IS NOT NULL
     ) x
     WHERE ($1::timestamptz IS NULL OR x.alterado >= $1::timestamptz)
     ORDER BY x.alterado, x.id
     LIMIT ${POR_PAGINA} OFFSET $2`, [p.desde, p.offset]);
  res.json(pagina(p, rows, (m) => ({
    id_manutencao: m.id, tipo: m.tipo, id_central: Number(m.asset_id), item: m.item,
    chamado: m.ticket_id ? `#${m.ticket_id}` : null, descricao: m.descricao || null,
    etapa: m.status ? { valor: m.status, nome: ETAPAS_MANUTENCAO[m.status] || m.status } : null,
    etapas: m.etapas || {}, previsao: m.previsao || null, solucao: m.solucao || null, feita_em: m.feita_em || null,
    criado_em: m.created_at, alterado_em: m.alterado,
  })));
}));

// movimentações de estoque dos itens da empresa (inclusive o que saiu do Estoque da ORCIM para ela)
router.get('/movimentacoes', seguro(async (req, res) => {
  const p = paginacao(req, res);
  if (!p) return;
  const { rows } = await query(
    `SELECT sm.id, sm.asset_id, a.name AS item, sm.kind, sm.quantity, sm.reason_name, sm.price, sm.note, sm.created_at, sm.replaced_asset_id,
            fl.name AS de_local, tl.name AS para_local, fe.name AS de_empresa, te.name AS para_empresa,
            sm.from_entity_id, sm.to_entity_id, u.name AS feito_por, count(*) OVER () AS total
     FROM stock_movements sm
     LEFT JOIN assets a ON a.id = sm.asset_id
     LEFT JOIN locations fl ON fl.id = sm.from_location_id LEFT JOIN locations tl ON tl.id = sm.to_location_id
     LEFT JOIN entities fe ON fe.id = sm.from_entity_id LEFT JOIN entities te ON te.id = sm.to_entity_id
     LEFT JOIN users u ON u.id = sm.user_id
     WHERE (a.entity_id IS NOT NULL OR sm.from_entity_id IS NOT NULL OR sm.to_entity_id IS NOT NULL)
       AND ($1::timestamptz IS NULL OR sm.created_at >= $1::timestamptz)
     ORDER BY sm.created_at, sm.id
     LIMIT ${POR_PAGINA} OFFSET $2`, [p.desde, p.offset]);
  const lado = (local, empresa, idEmpresa) => ({ local: local || null, empresa: empresa || (idEmpresa ? null : 'Estoque da ORCIM') });
  res.json(pagina(p, rows, (m) => ({
    id_movimentacao: Number(m.id), id_central: m.asset_id ? Number(m.asset_id) : null, item: m.item || null,
    tipo: { valor: m.kind, nome: MOVIMENTOS[m.kind] || m.kind }, quantidade: Number(m.quantity || 1), motivo: m.reason_name || null,
    de: lado(m.de_local, m.de_empresa, m.from_entity_id), para: lado(m.para_local, m.para_empresa, m.to_entity_id),
    preco_unitario: num(m.price), observacao: m.note || null, feito_por: m.feito_por || null,
    substituiu_id_central: m.replaced_asset_id ? Number(m.replaced_asset_id) : null,
    em: m.created_at, alterado_em: m.created_at,
  })));
}));

// histórico de mudanças de cada item (ids de local, empresa e responsável viram nomes)
router.get('/historico', seguro(async (req, res) => {
  const p = paginacao(req, res);
  if (!p) return;
  const valor = (col) => `CASE
      WHEN h.field = 'location_id' AND h.${col} ~ '^[0-9]+$' THEN (SELECT name FROM locations WHERE id = h.${col}::bigint)
      WHEN h.field = 'entity_id' AND h.${col} ~ '^[0-9]+$' THEN (SELECT name FROM entities WHERE id = h.${col}::bigint)
      WHEN h.field = 'responsible_user_id' AND h.${col} ~ '^[0-9]+$' THEN (SELECT name FROM users WHERE id = h.${col}::bigint)
      ELSE h.${col} END`;
  const { rows } = await query(
    `SELECT h.id, h.asset_id, a.name AS item, h.action, h.field, ${valor('old_value')} AS antes, ${valor('new_value')} AS depois,
            h.created_at, u.name AS quem, h.agent_id, count(*) OVER () AS total
     FROM asset_history h
     JOIN assets a ON a.id = h.asset_id
     LEFT JOIN users u ON u.id = h.user_id
     WHERE a.entity_id IS NOT NULL
       AND NOT (h.action = ANY($3::text[])) AND (h.field IS NULL OR h.field !~* '${HIST_FORA_CAMPOS}')
       AND ($1::timestamptz IS NULL OR h.created_at >= $1::timestamptz)
     ORDER BY h.created_at, h.id
     LIMIT ${POR_PAGINA} OFFSET $2`, [p.desde, p.offset, HIST_FORA_ACOES]);
  res.json(pagina(p, rows, (h) => ({
    id_historico: Number(h.id), id_central: Number(h.asset_id), item: h.item, acao: h.action, campo: h.field || null,
    antes: h.antes ?? null, depois: h.depois ?? null,
    quem: h.quem || (h.agent_id ? 'Agente do computador' : null), em: h.created_at, alterado_em: h.created_at,
  })));
}));

router.get('/catalogo', seguro(async (req, res) => {
  const { rows } = await query('SELECT chave, nome, grupo FROM inv_categorias ORDER BY ordem, nome');
  res.json({
    categorias: rows,
    situacoes: Object.entries(SITUACOES).map(([valor, nome]) => ({ valor, nome })),
    etapas: Object.entries(ETAPAS).map(([valor, nome]) => ({ valor, nome })),
    origens_detalhe: Object.entries(ORIGENS_DETALHE).map(([valor, nome]) => ({ valor, nome })),
    etapas_manutencao: Object.entries(ETAPAS_MANUTENCAO).map(([valor, nome]) => ({ valor, nome })),
    tipos_movimentacao: Object.entries(MOVIMENTOS).map(([valor, nome]) => ({ valor, nome })),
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
