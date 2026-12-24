// ---------------------------------------------------------------------
// Fotos dos pedidos que chegam do SGO (integração /api/publico/sgo)
//   Três formas: link (baixa na hora e guarda uma cópia), base64 e arquivo (multipart).
//   Regras do contrato: JPG, PNG, WEBP e HEIC/HEIF conferidos pelos primeiros bytes; até 5 MB; até 4 fotos.
//   Download por link protegido contra acesso à rede interna (SSRF): só https, DNS resolvido e IP interno
//   recusado (inclusive depois de cada redirecionamento, no máximo 3), 15 s no total e corte em 5 MB.
// ---------------------------------------------------------------------
const dns = require('dns').promises;
const net = require('net');
const https = require('https');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_FOTOS = 4;
const TEMPO_MS = 15000;
const MAX_REDIRECIONA = 3;

class ErroFoto extends Error {}

// tipo pelo conteúdo (nunca pela extensão nem pelo Content-Type)
function tipoDaImagem(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.toString('latin1', 4, 8) === 'ftyp') {
    const marca = buf.toString('latin1', 8, 12);
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].includes(marca)) return { mime: 'image/heic', ext: 'heic' };
    if (['mif1', 'msf1'].includes(marca)) return { mime: 'image/heif', ext: 'heif' };
  }
  return null;
}

// IP de rede interna, local ou reservado (recusado)
function ipInterno(ip) {
  let v = String(ip || '').toLowerCase();
  if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1);
  const mapeado = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/) || v.match(/^0:0:0:0:0:ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapeado) v = mapeado[1];
  const hexMapeado = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapeado) {
    const a = parseInt(hexMapeado[1], 16); const b = parseInt(hexMapeado[2], 16);
    v = `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  if (net.isIPv4(v)) {
    const [a, b] = v.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224 || (a === 192 && b === 0);
  }
  if (net.isIPv6(v)) {
    if (v === '::' || v === '::1') return true;
    const primeiro = parseInt(v.split(':')[0] || '0', 16);
    if ((primeiro & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((primeiro & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((primeiro & 0xff00) === 0xff00) return true; // multicast
    if (v.startsWith('::ffff:') || v.startsWith('64:ff9b:')) return true; // mapeado/traduzido que não deu para ler
    return false;
  }
  return true; // não é IP: não arrisca
}

// resolve o nome e recusa se QUALQUER endereço for interno; devolve o endereço que será usado (fixo: sem troca de DNS no meio)
async function enderecoSeguro(host) {
  const h = host.startsWith('[') ? host.slice(1, -1) : host;
  if (/^localhost$/i.test(h) || /\.localhost$/i.test(h)) throw new ErroFoto('o link aponta para a rede interna.');
  if (net.isIP(h)) {
    if (ipInterno(h)) throw new ErroFoto('o link aponta para a rede interna.');
    return { address: h, family: net.isIPv6(h) ? 6 : 4 };
  }
  let lista;
  try { lista = await dns.lookup(h, { all: true, verbatim: true }); } catch { throw new ErroFoto('o endereço do link não existe.'); }
  if (!lista.length) throw new ErroFoto('o endereço do link não existe.');
  if (lista.some((x) => ipInterno(x.address))) throw new ErroFoto('o link aponta para a rede interna.');
  return lista[0];
}

function pedir(url, alvo, fimEm) {
  return new Promise((resolve, reject) => {
    const resta = fimEm - Date.now();
    if (resta <= 0) { reject(new ErroFoto('o link não respondeu em 15 s.')); return; }
    const req = https.get(url, {
      headers: { 'User-Agent': 'CentralDeServicos-Integracao/1.0', Accept: 'image/*' },
      // endereço já conferido (sem nova consulta de DNS no meio); o Node novo pede a lista ({ all: true })
      lookup: (_h, o, cb) => (o && o.all ? cb(null, [{ address: alvo.address, family: alvo.family }]) : cb(null, alvo.address, alvo.family)),
      timeout: resta,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); resolve({ redireciona: res.headers.location }); return; }
      if (res.statusCode !== 200) { res.resume(); reject(new ErroFoto(`o link respondeu ${res.statusCode}.`)); return; }
      const tam = Number(res.headers['content-length'] || 0);
      if (tam > MAX_BYTES) { res.destroy(); reject(new ErroFoto('passa de 5 MB.')); return; }
      const partes = []; let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > MAX_BYTES) { res.destroy(); reject(new ErroFoto('passa de 5 MB.')); return; }
        partes.push(c);
      });
      res.on('end', () => resolve({ buf: Buffer.concat(partes) }));
      res.on('error', () => reject(new ErroFoto('o download foi interrompido.')));
    });
    const relogio = setTimeout(() => { req.destroy(); reject(new ErroFoto('o link não respondeu em 15 s.')); }, resta);
    req.on('timeout', () => { req.destroy(); reject(new ErroFoto('o link não respondeu em 15 s.')); });
    req.on('error', (e) => reject(e instanceof ErroFoto ? e : new ErroFoto('não foi possível baixar o link.')));
    req.on('close', () => clearTimeout(relogio));
  });
}

async function baixar(link) {
  const fimEm = Date.now() + TEMPO_MS;
  let url;
  try { url = new URL(String(link)); } catch { throw new ErroFoto('link inválido.'); }
  for (let salto = 0; salto <= MAX_REDIRECIONA; salto += 1) {
    if (url.protocol !== 'https:') throw new ErroFoto('o link precisa ser https.');
    if (url.username || url.password) throw new ErroFoto('link com usuário e senha não é aceito.');
    const alvo = await enderecoSeguro(url.hostname);
    const r = await pedir(url, alvo, fimEm);
    if (r.buf) return r.buf;
    try { url = new URL(r.redireciona, url); } catch { throw new ErroFoto('redirecionamento inválido.'); }
  }
  throw new ErroFoto('redirecionamentos demais (mais de 3).');
}

// Lê as fotos do pedido (lista do JSON e/ou arquivos do multipart) e devolve [{ buf, mime, ext, nome }].
//   Qualquer problema: lança ErroFoto com "Foto N: motivo".
async function lerFotos(lista, arquivos) {
  const itens = [];
  (Array.isArray(lista) ? lista : []).forEach((f) => itens.push({ tipo: 'json', f }));
  (Array.isArray(arquivos) ? arquivos : []).forEach((a) => itens.push({ tipo: 'arquivo', a }));
  if (itens.length > MAX_FOTOS) throw new ErroFoto(`No máximo ${MAX_FOTOS} fotos por pedido.`);
  const saida = [];
  for (const [i, it] of itens.entries()) {
    const n = i + 1;
    let buf; let nome = `foto-${n}`;
    try {
      if (it.tipo === 'arquivo') {
        buf = it.a.buffer; nome = it.a.originalname || nome;
        if (it.a.size > MAX_BYTES || (buf && buf.length > MAX_BYTES)) throw new ErroFoto('passa de 5 MB.');
      } else {
        const f = it.f || {};
        if (f.nome) nome = String(f.nome).slice(0, 120);
        if (f.url) {
          buf = await baixar(f.url);
        } else if (f.base64) {
          const limpo = String(f.base64).replace(/^data:[^;,]+;base64,/i, '').replace(/\s+/g, '');
          if (!/^[A-Za-z0-9+/=_-]+$/.test(limpo)) throw new ErroFoto('base64 inválido.');
          if (limpo.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) throw new ErroFoto('passa de 5 MB.');
          buf = Buffer.from(limpo, 'base64');
          if (buf.length > MAX_BYTES) throw new ErroFoto('passa de 5 MB.');
        } else throw new ErroFoto('mande "url" ou "base64".');
      }
      const tipo = tipoDaImagem(buf);
      if (!tipo) throw new ErroFoto('não é uma imagem JPG, PNG, WEBP ou HEIC.');
      const base = nome.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\w.\- ]+/g, '_').slice(0, 80) || `foto-${n}`;
      saida.push({ buf, mime: tipo.mime, ext: tipo.ext, nome: `${base}.${tipo.ext}` });
    } catch (e) {
      throw new ErroFoto(`Foto ${n}: ${e instanceof ErroFoto ? e.message : 'não foi possível ler.'}`);
    }
  }
  return saida;
}

module.exports = { lerFotos, tipoDaImagem, ipInterno, ErroFoto, MAX_FOTOS, MAX_BYTES };
