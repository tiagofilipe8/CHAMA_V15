// ---------------------------------------------------------------------
// Entregas (23/12/2026)
//   Comprovante das entregas dos pedidos (a rubrica; o resto sai junto da ficha do item e do pedido) e a categoria Entregas:
//     GET  /api/entregas                lista (período, local, empresa, busca pelo nome, pela etiqueta ou pelo código)
//     GET  /api/entregas/preparo        o que a Nova entrega precisa do local e do chamado (quem recebe, última rubrica, itens do pedido)
//     GET  /api/entregas/chamados       os chamados com item esperando entrega, ou a busca pelo número, pelo assunto ou por quem pediu
//     GET  /api/entregas/procurar       itens do inventário pela etiqueta ou pelo nome
//     POST /api/entregas                registra a entrega (fotos + rubrica + dados), com ou sem chamado; os itens marcados do pedido passam para Entregue
//     GET  /api/entregas/:id            o comprovante, com o código já conferido
//     PUT  /api/entregas/:id/valor      só o Administrador Mestre
//     POST /api/entregas/:id/anular     só o Administrador Mestre, com o motivo (nada é apagado)
//   Quem vê: a equipe da ORCIM e o Gestor (só a empresa dele). O Usuário vê as dele em Meus pedidos.
// ---------------------------------------------------------------------
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const entregas = require('../services/entregas');
const avulsa = require('../services/entregaAvulsa');
const ped = require('./tickets'); // loadTicket, entregarItem e podeEntregarPedido: a entrega do item do chamado é a mesma da janela do pedido

const router = express.Router();
const falhou = (res, e) => {
  if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
  console.error('[entregas]', e.message);
  return res.status(500).json({ error: 'Não foi possível concluir. Tente de novo.' });
};
const seguro = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { falhou(res, e); } };
// <img> não manda cabeçalho: aceita ?token= (como as fotos do inventário)
const comToken = (req, res, next) => {
  if (!req.headers.authorization && req.query.token) req.headers.authorization = `Bearer ${String(req.query.token)}`;
  return requireAuth(req, res, next);
};
router.get('/:id(\\d+)/rubrica', comToken, seguro(async (req, res) => {
  const r = await entregas.rubrica(req.params.id, req.user);
  if (r.erro) return res.status(r.status).json({ error: r.erro });
  res.setHeader('Cache-Control', 'private, no-store');
  return res.type('image/png').sendFile(r.arquivo);
}));
router.get('/foto/:id(\\d+)', comToken, seguro(async (req, res) => {
  const f = await avulsa.foto(req.params.id, req.user);
  if (!f) return res.status(404).json({ error: 'Foto não encontrada.' });
  res.setHeader('Cache-Control', 'private, max-age=3600');
  return res.type(f.tipo || 'image/jpeg').sendFile(f.arquivo);
}));

router.use(requireAuth);
router.use((req, res, next) => (avulsa.podeVer(req.user) ? next() : res.status(403).json({ error: 'As entregas são da equipe da ORCIM e do Gestor. As suas estão em Meus pedidos.' })));
const soEquipe = (req, res, next) => (avulsa.podeRegistrar(req.user) ? next() : res.status(403).json({ error: 'Só a equipe da ORCIM registra entregas.' }));

router.get('/', seguro(async (req, res) => res.json(await avulsa.lista(req.query, req.user))));
router.get('/preparo', soEquipe, seguro(async (req, res) => res.json(await avulsa.preparo(req.query, req.user, ped))));
router.get('/chamados', soEquipe, seguro(async (req, res) => res.json(await avulsa.chamados(req.query.q, req.query.location_id, req.user))));
router.get('/procurar', soEquipe, seguro(async (req, res) => res.json(await avulsa.procurar(req.query.q, req.query.location_id, req.user))));
router.post('/', soEquipe, entregas.receber, async (req, res) => {
  try { res.status(201).json(await avulsa.registrar(req, req.user, ped)); } catch (e) { falhou(res, e); } finally { entregas.descartar(req); }
});
router.get('/:id(\\d+)', seguro(async (req, res) => {
  const e = await avulsa.uma(req.params.id, req.user, `${req.protocol}://${req.get('host')}`);
  return e ? res.json(e) : res.status(404).json({ error: 'Entrega não encontrada.' });
}));
// (24/12/2026) o chamado de uma entrega já registrada: { ticket_id, pedidos: [ids dos itens entregues] }
router.post('/:id(\\d+)/chamado', soEquipe, seguro(async (req, res) => res.json(await avulsa.ligarChamado(req.params.id, req.body || {}, req.user, ped))));
router.delete('/:id(\\d+)/chamado', soEquipe, seguro(async (req, res) => { await avulsa.tirarChamado(req.params.id, req.user, ped); res.json({ ok: true }); }));
router.put('/:id(\\d+)/valor', seguro(async (req, res) => { await avulsa.porValor(req.params.id, (req.body || {}).valor, req.user); res.json({ ok: true }); }));
router.post('/:id(\\d+)/anular', seguro(async (req, res) => { await avulsa.anular(req.params.id, (req.body || {}).motivo, req.user); res.json({ ok: true }); }));

module.exports = router;
