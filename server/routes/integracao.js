// ---------------------------------------------------------------------
// Integração SGO: administração (só o administrador mestre)
//   GET    /api/integracao                 situação de cada origem (chave ativa, último uso, pedidos) e configurações
//   POST   /api/integracao/:origem/chave   gera uma chave nova (aparece uma única vez) ou guarda uma chave colada { chave }
//                                          trocar derruba a anterior na hora; só o hash SHA-256 fica no banco
//   DELETE /api/integracao/:origem/chave   desliga a origem (a chave para de funcionar)
//   PUT    /api/integracao/config          { notaMinima, prioridades: { critica, alta, normal, baixa } }
//   Origem "ti" (sistema de T.I. do Grupo Beija-flor): só a chave (gerar, colar, desligar). Ela só lê inventário e compras
//   em /api/publico/ti e não tem usuário da integração (não abre chamado).
// ---------------------------------------------------------------------
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { requireAuth, isMaster } = require('../middleware/auth');
const settings = require('../services/settingsStore');
const { ORIGENS, sha256, lerConfig, locaisSemUsuario } = require('./publicoSgo');

const NOME_TI = 'Sistema de T.I. do Grupo Beija-flor';
const COM_CHAVE = { ...ORIGENS, ti: NOME_TI }; // origens que têm chave nesta tela

const router = express.Router();
const seguro = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
router.use(requireAuth);
router.use((req, res, next) => (isMaster(req.user) ? next() : res.status(403).json({ error: 'Só o administrador mestre mexe na integração.' })));

// usuário da integração de cada origem: é em nome dele que os chamados do SGO são abertos (não faz login:
//   a senha é um valor aleatório que ninguém conhece). Quem pediu de verdade fica no próprio chamado.
async function garantirUsuario(origem) {
  const linha = (await query('SELECT user_id FROM integracao_chaves WHERE origem = $1', [origem])).rows[0];
  if (linha && linha.user_id && (await query('SELECT 1 FROM users WHERE id = $1', [linha.user_id])).rows.length) return linha.user_id;
  const existe = (await query('SELECT id FROM users WHERE username = $1', [origem])).rows[0];
  if (existe) return existe.id;
  const ent = (await query('SELECT id FROM entities WHERE active ORDER BY id LIMIT 1')).rows[0];
  const hash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
  const { rows } = await query(
    `INSERT INTO users (username, password_hash, name, role, client_level, entity_id, active)
     VALUES ($1, $2, $3, 'client', 2, $4, true) RETURNING id`, [origem, hash, ORIGENS[origem], ent ? ent.id : null]);
  return rows[0].id;
}

router.get('/', seguro(async (req, res) => {
  const linhas = (await query(`SELECT k.origem, k.chave_hash IS NOT NULL AS ativa, k.gerada_em, k.ultimo_uso, u.name AS gerada_por_nome, k.aviso_url, k.aviso_chave IS NOT NULL AS aviso_com_chave
                               FROM integracao_chaves k LEFT JOIN users u ON u.id = k.gerada_por`)).rows;
  const contas = (await query(`SELECT origem, count(*)::int AS pedidos, count(*) FILTER (WHERE status NOT IN (5, 6, 7))::int AS abertos,
                                      count(*) FILTER (WHERE avaliacao_nota IS NOT NULL)::int AS avaliados, max(created_at) AS ultimo_pedido
                               FROM tickets WHERE origem IS NOT NULL GROUP BY origem`)).rows;
  const origens = Object.entries(ORIGENS).map(([origem, nome]) => {
    const l = linhas.find((x) => x.origem === origem) || {};
    const c = contas.find((x) => x.origem === origem) || {};
    return { origem, nome, ativa: !!l.ativa, gerada_em: l.gerada_em || null, gerada_por_nome: l.gerada_por_nome || null, ultimo_uso: l.ultimo_uso || null,
      pedidos: c.pedidos || 0, abertos: c.abertos || 0, avaliados: c.avaliados || 0, ultimo_pedido: c.ultimo_pedido || null,
      aviso: l.aviso_url ? { url: l.aviso_url, comChave: !!l.aviso_com_chave } : null };
  });
  const urgencias = (await query(`SELECT DISTINCT ON (priority) priority, name FROM impact_levels WHERE active AND profile_id IS NULL ORDER BY priority, sort_order, id`)).rows;
  // CNPJ: o SGO acha o local do gerente por ele
  const locais = (await query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE cnpj IS NOT NULL)::int AS com_cnpj,
                                       string_agg(name, ', ' ORDER BY name) FILTER (WHERE cnpj IS NULL) AS sem_cnpj
                                FROM locations WHERE active`)).rows[0];
  // chamados perdidos: vieram do SGO com um CNPJ (ou sem) que não bate com nenhum local
  const perdidos = (await query(`SELECT id, origem, sgo_cnpj, sgo_unidade, solicitante_nome, created_at FROM tickets
                                  WHERE origem IS NOT NULL AND location_id IS NULL AND status NOT IN (6, 7) ORDER BY id DESC LIMIT 50`)).rows;
  // usuário do local: o pedido do SGO fica no nome dele (sem ele, no usuário da integração)
  const usuarios = await locaisSemUsuario();
  const lt = linhas.find((x) => x.origem === 'ti') || {};
  const ti = { origem: 'ti', nome: NOME_TI, ativa: !!lt.ativa, gerada_em: lt.gerada_em || null, gerada_por_nome: lt.gerada_por_nome || null, ultimo_uso: lt.ultimo_uso || null };
  res.json({ origens, ti, config: await lerConfig(), urgencias, locais, usuarios, perdidos });
}));

router.post('/:origem/chave', seguro(async (req, res) => {
  const { origem } = req.params;
  if (!COM_CHAVE[origem]) return res.status(404).json({ error: 'Origem desconhecida.' });
  const colada = req.body && req.body.chave ? String(req.body.chave).trim() : '';
  if (colada && (colada.length < 24 || colada.length > 200 || /\s/.test(colada))) {
    return res.status(422).json({ error: 'A chave precisa ter de 24 a 200 caracteres, sem espaços.' });
  }
  const chave = colada || `${origem}_${crypto.randomBytes(24).toString('base64url')}`;
  const hash = sha256(chave);
  if ((await query('SELECT 1 FROM integracao_chaves WHERE chave_hash = $1 AND origem <> $2', [hash, origem])).rows.length) {
    return res.status(422).json({ error: 'Essa chave já é usada por outra origem. Use uma chave diferente para cada sistema.' });
  }
  const userId = origem === 'ti' ? null : await garantirUsuario(origem);
  await query(
    `INSERT INTO integracao_chaves (origem, chave_hash, user_id, gerada_em, gerada_por) VALUES ($1, $2, $3, now(), $4)
     ON CONFLICT (origem) DO UPDATE SET chave_hash = EXCLUDED.chave_hash, user_id = EXCLUDED.user_id, gerada_em = now(),
                                         gerada_por = EXCLUDED.gerada_por, ultimo_uso = NULL`, [origem, hash, userId, req.user.id]);
  // a chave gerada aparece só nesta resposta; a colada não volta (quem colou já tem)
  res.json({ ok: true, ...(colada ? {} : { chave }) });
}));

// aviso na hora (opcional): o endereço do SGO que recebe cada aviso e a chave que a Central manda junto
const sgoAvisos = require('../services/sgoAvisos');
router.put('/:origem/aviso', seguro(async (req, res) => {
  const { origem } = req.params;
  if (!ORIGENS[origem]) return res.status(404).json({ error: 'Origem desconhecida.' });
  const url = String(req.body?.url || '').trim();
  if (!url || url.length > 300 || !sgoAvisos.enderecoValido(url)) return res.status(422).json({ error: 'Informe o endereço do SGO com https:// (até 300 caracteres).' });
  const chave = req.body?.chave === undefined || req.body?.chave === '' ? undefined : String(req.body.chave).trim();
  if (chave !== undefined && (chave.length < 8 || chave.length > 200 || /\s/.test(chave))) return res.status(422).json({ error: 'A chave do SGO precisa ter de 8 a 200 caracteres, sem espaços.' });
  await query(`INSERT INTO integracao_chaves (origem, aviso_url, aviso_chave) VALUES ($1, $2, $3)
               ON CONFLICT (origem) DO UPDATE SET aviso_url = EXCLUDED.aviso_url,
                 aviso_chave = CASE WHEN $4 THEN EXCLUDED.aviso_chave ELSE integracao_chaves.aviso_chave END`, [origem, url, chave || null, chave !== undefined]);
  res.json({ ok: true });
}));
router.post('/:origem/aviso/teste', seguro(async (req, res) => {
  const { origem } = req.params;
  const k = (await query('SELECT aviso_url, aviso_chave FROM integracao_chaves WHERE origem = $1', [origem])).rows[0];
  if (!k || !k.aviso_url) return res.status(422).json({ error: 'Cadastre o endereço primeiro.' });
  const r = await sgoAvisos.enviar(k.aviso_url, k.aviso_chave, { evento: 'teste', mensagem: 'Teste do aviso na hora da Central de Serviços', criadoEm: new Date().toISOString() });
  res.json({ ok: r.ok, erro: r.erro || null });
}));
router.delete('/:origem/aviso', seguro(async (req, res) => {
  await query('UPDATE integracao_chaves SET aviso_url = NULL, aviso_chave = NULL WHERE origem = $1', [req.params.origem]);
  res.json({ ok: true });
}));

router.delete('/:origem/chave', seguro(async (req, res) => {
  const { origem } = req.params;
  if (!COM_CHAVE[origem]) return res.status(404).json({ error: 'Origem desconhecida.' });
  await query('UPDATE integracao_chaves SET chave_hash = NULL WHERE origem = $1', [origem]);
  res.json({ ok: true });
}));

router.put('/config', seguro(async (req, res) => {
  const b = req.body || {};
  const atual = await lerConfig();
  const nota = b.notaMinima === undefined ? atual.notaMinima : Number(b.notaMinima);
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) return res.status(422).json({ error: 'A nota mínima vai de 1 a 5.' });
  const prioridades = { ...atual.prioridades };
  for (const k of ['critica', 'alta', 'normal', 'baixa']) {
    if (b.prioridades && b.prioridades[k] !== undefined) {
      const v = Number(b.prioridades[k]);
      if (![1, 2, 3, 4].includes(v)) return res.status(422).json({ error: 'Urgência inválida.' });
      prioridades[k] = v;
    }
  }
  await settings.setMany([['integracao.sgo', { notaMinima: nota, prioridades }]]);
  res.json({ ok: true, config: { notaMinima: nota, prioridades } });
}));

module.exports = router;
