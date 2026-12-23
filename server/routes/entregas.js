// (23/12/2026) Comprovante da entrega: a imagem da rubrica (o resto sai junto da ficha do item e do pedido)
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const entregas = require('../services/entregas');

const router = express.Router();
// <img> não manda cabeçalho: aceita ?token= (como as fotos do inventário)
router.get('/:id/rubrica', (req, res, next) => {
  if (!req.headers.authorization && req.query.token) req.headers.authorization = `Bearer ${String(req.query.token)}`;
  return requireAuth(req, res, async () => {
    try {
      const r = await entregas.rubrica(req.params.id, req.user);
      if (r.erro) return res.status(r.status).json({ error: r.erro });
      res.setHeader('Cache-Control', 'private, no-store');
      return res.type('image/png').sendFile(r.arquivo);
    } catch (e) { return next(e); }
  });
});

module.exports = router;
