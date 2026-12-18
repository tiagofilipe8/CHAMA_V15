// Compressão gzip das respostas (04/12/2026), sem pacote novo (zlib do próprio Node).
//   - JSON da API acima de 2 KB: a lista de chamados tinha ~450 KB por recarga e vira ~40 KB.
//   - Arquivos da tela (js, css, html, svg): comprimidos uma vez e guardados em memória até o arquivo mudar.
//     O login baixava ~2 MB (app.css, bootstrap, ~40 scripts); comprimido fica em ~0,5 MB.
//   Navegador que não aceita gzip recebe como antes. A compressão roda fora do event loop (zlib assíncrono).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const aceitaGzip = (req) => /\bgzip\b/i.test(req.headers['accept-encoding'] || '');

function jsonComprimido(req, res, next) {
  if (!aceitaGzip(req)) return next();
  const original = res.json.bind(res);
  res.json = (obj) => {
    let corpo;
    try { corpo = JSON.stringify(obj); } catch { return original(obj); }
    if (corpo === undefined || corpo.length < 2048 || res.headersSent) return original(obj);
    zlib.gzip(corpo, { level: 5 }, (err, buf) => {
      if (res.headersSent) return;
      if (err) { original(obj); return; }
      if (!res.get('Content-Type')) res.set('Content-Type', 'application/json; charset=utf-8');
      res.set('Content-Encoding', 'gzip');
      res.vary('Accept-Encoding');
      res.set('Content-Length', String(buf.length));
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
    return res;
  };
  next();
}

const TEXTO = /\.(js|css|html|svg|json|map|txt)$/i;
function estaticoComprimido(raiz, { index = 'index.html' } = {}) {
  const base = path.resolve(raiz);
  const cache = new Map(); // arquivo -> { mtimeMs, size, gz }
  return (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !aceitaGzip(req)) return next();
    let rel;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    if (rel.endsWith('/')) { if (!index) return next(); rel += index; }
    if (!TEXTO.test(rel) || rel.includes('\0')) return next();
    const arq = path.resolve(base, `.${rel}`);
    if (!arq.startsWith(base + path.sep) || path.basename(arq).startsWith('.')) return next();
    fs.stat(arq, (err, st) => {
      if (err || !st.isFile()) return next();
      const etag = `W/"gz-${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      const enviar = (gz) => {
        res.type(path.extname(arq));
        res.set('Content-Encoding', 'gzip');
        res.vary('Accept-Encoding');
        res.set('ETag', etag);
        res.set('Last-Modified', st.mtime.toUTCString());
        res.set('Cache-Control', 'public, max-age=0');
        if (req.headers['if-none-match'] === etag) { res.removeHeader('Content-Encoding'); return res.status(304).end(); }
        res.set('Content-Length', String(gz.length));
        return res.end(req.method === 'HEAD' ? undefined : gz);
      };
      const c = cache.get(arq);
      if (c && c.mtimeMs === st.mtimeMs && c.size === st.size) return enviar(c.gz);
      fs.readFile(arq, (e2, buf) => {
        if (e2) return next();
        zlib.gzip(buf, { level: 9 }, (e3, gz) => {
          if (e3) return next();
          cache.set(arq, { mtimeMs: st.mtimeMs, size: st.size, gz });
          enviar(gz);
        });
      });
    });
  };
}

module.exports = { jsonComprimido, estaticoComprimido };
