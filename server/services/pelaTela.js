// Chama uma rota da Central por dentro, pelo mesmo caminho da tela (as mesmas regras, avisos e histórico).
//   Usado pela integração do SGO e pela manutenção programada (22/12/2026).
module.exports = function pelaTela(fn, user, corpo, params = {}, extra = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); return this; },
      setHeader() {}, set() { return this; },
    };
    Promise.resolve(fn({ user, body: corpo, params, query: {}, headers: {}, get: () => undefined, is: () => false, ip: '', ...extra }, res)).catch(reject);
  });
};
