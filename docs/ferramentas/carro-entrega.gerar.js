// Para refazer: node docs/ferramentas/carro-entrega.gerar.js public/img/carro-entrega.gif <folha.png> public/img/carro-entrega-parado.png
// Carrinho de entrega em pixel art (esportivo anos 80 em cunha, original), na cor da ORCIM, com fumacinha. Gera GIF animado
// (fundo transparente) e uma folha PNG com os quadros, sem bibliotecas: codificador GIF (LZW) e PNG (zlib) aqui mesmo.
const fs = require('fs'); const zlib = require('zlib');
const [, , saidaGif, saidaPng, saidaParado] = process.argv;
const W = 64; const H = 22; const ESC = 4; const QUADROS = 8;
// paleta: 0 transparente
const PAL = ['#000000', '#082a23', '#0e7c66', '#2bb894', '#0a5a4a', '#1b2733', '#9fe3d0', '#16191c', '#a9b3bc', '#ffe27a', '#ff5a5a', '#e9edf0', '#b9c1c9', '#8a949d', '#d6f5ec'];
const C = { o: 1, B: 2, L: 3, D: 4, W: 5, G: 6, P: 7, H: 8, F: 9, T: 10, s1: 11, s2: 12, s3: 13, S: 14 };
const X0 = 16; // onde o carro começa (à esquerda fica a fumaça)
function quadro(f) {
  const px = new Uint8Array(W * H);
  const pt = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = c; };
  const pega = (x, y) => px[y * W + x];
  const quica = (f % 4 < 2) ? 0 : 1; // o carro balança 1 px
  // perfil de cima do carro (x relativo 0..45): traseira baixa, cabine, para-brisa inclinado, capô em cunha
  const topo = (x) => (x <= 5 ? 7 : x <= 11 ? 7 - (x - 5) * 0.55 : x <= 19 ? 3.7 : x <= 28 ? 3.7 + (x - 19) * 0.55 : 8.6 + (x - 28) * 0.1);
  const baixo = (x) => (x === 0 || x >= 44 ? 13 : 14);
  for (let x = 0; x <= 45; x += 1) {
    const t = Math.round(topo(x)) + quica; const b = baixo(x) + quica;
    for (let y = t; y <= b; y += 1) {
      let c = C.B;
      if (y === t || y === b || x === 0 || x === 45) c = C.o;
      else if (y === t + 1) c = C.L;
      else if (y >= b - 2) c = C.D;
      if (y === 11 + quica && x > 1 && x < 44) c = C.S; // friso claro ao longo do carro
      pt(X0 + x, y, c);
    }
  }
  // vidros: da cabine até o para-brisa, com a coluna da porta (portas que abrem para cima: a linha do teto marcada)
  for (let x = 8; x <= 27; x += 1) {
    const t = Math.round(topo(x)) + quica;
    for (let y = t + 1; y <= 7 + quica; y += 1) {
      if (x === 16) { pt(X0 + x, y, C.o); continue; }
      const brilho = (x === 22 || x === 23) && y <= 6 + quica || (x === 11 && y === t + 1);
      pt(X0 + x, y, brilho ? C.G : C.W);
    }
  }
  for (let x = 7; x <= 28; x += 1) pt(X0 + x, 8 + quica, C.o); // base dos vidros
  pt(X0 + 16, 9 + quica, C.D); pt(X0 + 16, 10 + quica, C.D); // a linha da porta
  // aerofólio pequeno na traseira
  for (let x = 0; x <= 4; x += 1) pt(X0 + x, 5 + quica, C.o); pt(X0 + 1, 6 + quica, C.o); pt(X0 + 3, 6 + quica, C.o);
  pt(X0 + 44, 10 + quica, C.F); pt(X0 + 44, 9 + quica, C.F); // farol
  pt(X0 + 1, 8 + quica, C.T); pt(X0 + 1, 9 + quica, C.T); // lanterna
  // rodas: a caixa de roda some do corpo, o pneu gira (o raio claro muda de lugar a cada quadro)
  const rodas = [X0 + 10, X0 + 36]; const cy = 16;
  for (const cx of rodas) {
    for (let y = cy - 4; y <= cy + 4; y += 1) for (let x = cx - 4; x <= cx + 4; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= 4.2 && y >= 12 && pega(x, y) && pega(x, y) !== C.o) pt(x, y, 0);
    }
    for (let y = cy - 3; y <= cy + 3; y += 1) for (let x = cx - 3; x <= cx + 3; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= 3.2) pt(x, y, d >= 2.3 ? C.P : C.H);
    }
    const ang = (f / QUADROS) * Math.PI * 2;
    for (const k of [0, Math.PI]) pt(cx + Math.cos(ang + k) * 1.4, cy + Math.sin(ang + k) * 1.4, C.P);
    pt(cx, cy, C.o);
  }
  // fumacinha: bolinhas que saem do escapamento, vão para trás e para cima, crescem e clareiam
  for (let k = 0; k < 4; k += 1) {
    const idade = (f + k * 2) % QUADROS;
    const x = X0 - 1 - idade * 1.9; const y = 14 + quica - idade * 0.55;
    const r = 0.8 + idade * 0.32;
    const cor = idade < 3 ? C.s3 : idade < 6 ? C.s2 : C.s1;
    for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy += 1) for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx += 1) {
      if (Math.hypot(xx - x, yy - y) <= r && !pega(Math.round(xx), Math.round(yy))) pt(xx, yy, cor);
    }
  }
  return px;
}
const quadros = Array.from({ length: QUADROS }, (_, f) => quadro(f));
const escala = (px) => { const o = new Uint8Array(W * ESC * H * ESC); for (let y = 0; y < H * ESC; y += 1) for (let x = 0; x < W * ESC; x += 1) o[y * W * ESC + x] = px[Math.floor(y / ESC) * W + Math.floor(x / ESC)]; return o; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// ---- GIF (LZW como o omggif) ----
function lzw(ind, min) {
  const clear = 1 << min; const eoi = clear + 1; let size = min + 1; let next = eoi + 1; let dict = new Map();
  const out = []; let cur = 0; let bits = 0;
  const emit = (c) => { cur |= c << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear); let pre = ind[0];
  for (let i = 1; i < ind.length; i += 1) {
    const k = ind[i]; const chave = (pre << 8) | k;
    if (dict.has(chave)) { pre = dict.get(chave); continue; }
    emit(pre);
    if (next === 4096) { emit(clear); next = eoi + 1; size = min + 1; dict = new Map(); }
    else { if (next >= (1 << size)) size += 1; dict.set(chave, next); next += 1; }
    pre = k;
  }
  emit(pre); emit(eoi); if (bits > 0) out.push(cur & 255);
  return out;
}
const gw = W * ESC; const gh = H * ESC; const b = [];
const u16 = (n) => [n & 255, (n >> 8) & 255];
b.push(...Buffer.from('GIF89a'), ...u16(gw), ...u16(gh), 0xF3, 0, 0); // tabela global de 16 cores
for (let i = 0; i < 16; i += 1) b.push(...rgb(PAL[i] || '#000000'));
b.push(0x21, 0xFF, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0); // repete sempre
for (const q of quadros) {
  b.push(0x21, 0xF9, 4, 0x09, ...u16(9), 0, 0); // 90 ms, limpa o quadro, cor 0 transparente
  b.push(0x2C, 0, 0, 0, 0, ...u16(gw), ...u16(gh), 0);
  const dados = lzw(escala(q), 4); b.push(4);
  for (let i = 0; i < dados.length; i += 255) { const p = dados.slice(i, i + 255); b.push(p.length, ...p); }
  b.push(0);
}
b.push(0x3B);
fs.writeFileSync(saidaGif, Buffer.from(b));
// ---- PNG: folha com os quadros (fundo escuro e claro) para conferir ----
const fundo = [[24, 30, 38], [245, 247, 250]];
const lw = gw * 4 + 30; const lh = (gh + 10) * 4;
const img = Buffer.alloc(lh * (1 + lw * 3));
for (let y = 0; y < lh; y += 1) {
  img[y * (1 + lw * 3)] = 0;
  for (let x = 0; x < lw; x += 1) {
    const col = Math.floor(x / (gw + 10)); const lin = Math.floor(y / (gh + 10));
    const fi = (lin % 2) * 4 + col; const fu = fundo[lin >= 2 ? 1 : 0];
    const lx = x - col * (gw + 10); const ly = y - lin * (gh + 10);
    let cor = fu;
    if (col < 4 && lx < gw && ly < gh) { const c = quadros[fi][Math.floor(ly / ESC) * W + Math.floor(lx / ESC)]; if (c) cor = rgb(PAL[c]); }
    const o = y * (1 + lw * 3) + 1 + x * 3; img[o] = cor[0]; img[o + 1] = cor[1]; img[o + 2] = cor[2];
  }
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xFFFFFFFF; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const bloco = (tipo, dados) => { const t = Buffer.concat([Buffer.from(tipo), dados]); const l = Buffer.alloc(4); l.writeUInt32BE(dados.length); const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(t)); return Buffer.concat([l, t, cc]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(lw, 0); ihdr.writeUInt32BE(lh, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(saidaPng, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(img)), bloco('IEND', Buffer.alloc(0))]));
console.log('gif', fs.statSync(saidaGif).size, 'bytes ·', gw, 'x', gh, '·', QUADROS, 'quadros · png', fs.statSync(saidaPng).size, 'bytes');

if (saidaParado) {
  const q0 = escala(quadros[0]); const pw = W * ESC; const ph = H * ESC; const raw = Buffer.alloc(ph * (1 + pw * 4));
  for (let y = 0; y < ph; y += 1) { raw[y * (1 + pw * 4)] = 0; for (let x = 0; x < pw; x += 1) { const c = q0[y * pw + x]; const o = y * (1 + pw * 4) + 1 + x * 4; if (c) { const [r, g, bb] = rgb(PAL[c]); raw[o] = r; raw[o + 1] = g; raw[o + 2] = bb; raw[o + 3] = 255; } } }
  const h2 = Buffer.alloc(13); h2.writeUInt32BE(pw, 0); h2.writeUInt32BE(ph, 4); h2[8] = 8; h2[9] = 6;
  fs.writeFileSync(saidaParado, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', h2), bloco('IDAT', zlib.deflateSync(raw)), bloco('IEND', Buffer.alloc(0))]));
  console.log('parado', fs.statSync(saidaParado).size, 'bytes');
}
