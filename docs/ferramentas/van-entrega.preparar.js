// Prepara a van de entrega da ORCIM (GIF enviado pelo Lucas) para a barra de etapas do item:
//   node docs/ferramentas/van-entrega.preparar.js <van.gif> public/img/van-entrega.gif public/img/van-entrega-parado.png
//   Lê o GIF (todos os quadros, com transparência), reduz sem perder nada quando o desenho é pixel art ampliada (blocos de N×N)
//   e grava um GIF menor e um PNG parado (o primeiro quadro), para quem prefere menos animação.
const fs = require('fs'); const zlib = require('zlib');
const [, , entrada, saidaGif, saidaPng] = process.argv;
const b = fs.readFileSync(entrada);
const W = b.readUInt16LE(6); const H = b.readUInt16LE(8);
let pos = 13; let global = null;
if (b[10] & 0x80) { const n = 2 << (b[10] & 7); global = b.slice(pos, pos + 3 * n); pos += 3 * n; }
function lzw(min, dados, total) {
  const clear = 1 << min; const eoi = clear + 1; let size = min + 1; let mask = (1 << size) - 1; let next = eoi + 1;
  const prefixo = new Int32Array(4096); const sufixo = new Uint8Array(4096); const primeiro = new Uint8Array(4096);
  for (let i = 0; i < clear; i += 1) { prefixo[i] = -1; sufixo[i] = i; primeiro[i] = i; }
  const out = new Uint8Array(total); let op = 0; let velho = -1; let bits = 0; let cur = 0; let p = 0; const pilha = new Uint8Array(4097);
  while (op < total) {
    while (bits < size) { if (p >= dados.length) return out; cur |= dados[p++] << bits; bits += 8; }
    const code = cur & mask; cur >>>= size; bits -= size;
    if (code === clear) { size = min + 1; mask = (1 << size) - 1; next = eoi + 1; velho = -1; continue; }
    if (code === eoi) break;
    if (velho === -1) { out[op++] = sufixo[code]; velho = code; continue; }
    let c = code; let sp = 0;
    if (code >= next) { pilha[sp++] = primeiro[velho]; c = velho; }
    while (c >= clear) { pilha[sp++] = sufixo[c]; c = prefixo[c]; }
    pilha[sp++] = c; const f = c;
    while (sp > 0 && op < total) out[op++] = pilha[--sp];
    if (next < 4096) { prefixo[next] = velho; sufixo[next] = f; primeiro[next] = primeiro[velho]; next += 1; if (next === (1 << size) && size < 12) { size += 1; mask = (1 << size) - 1; } }
    velho = code;
  }
  return out;
}
// lê os quadros e monta cada um inteiro (RGBA), respeitando a transparência e o descarte
const tela = new Uint8Array(W * H * 4); const quadros = []; let gce = { atraso: 8, transp: -1, descarte: 0 };
while (pos < b.length) {
  const t = b[pos];
  if (t === 0x21) {
    const rotulo = b[pos + 1];
    if (rotulo === 0xF9) { const fl = b[pos + 3]; gce = { atraso: b.readUInt16LE(pos + 4), transp: fl & 1 ? b[pos + 6] : -1, descarte: (fl >> 2) & 7 }; }
    pos += 2; while (b[pos]) pos += b[pos] + 1; pos += 1;
  } else if (t === 0x2C) {
    const x0 = b.readUInt16LE(pos + 1); const y0 = b.readUInt16LE(pos + 3); const w = b.readUInt16LE(pos + 5); const h = b.readUInt16LE(pos + 7); const pk = b[pos + 9];
    pos += 10; let pal = global;
    if (pk & 0x80) { const n = 2 << (pk & 7); pal = b.slice(pos, pos + 3 * n); pos += 3 * n; }
    const min = b[pos]; pos += 1; const partes = [];
    while (b[pos]) { partes.push(b.slice(pos + 1, pos + 1 + b[pos])); pos += b[pos] + 1; } pos += 1;
    let idx = lzw(min, Buffer.concat(partes), w * h);
    if (pk & 0x40) { // entrelaçado
      const o = new Uint8Array(w * h); let r = 0;
      for (const [ini, passo] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = ini; y < h; y += passo) { o.set(idx.subarray(r * w, r * w + w), y * w); r += 1; }
      idx = o;
    }
    const antes = gce.descarte === 3 ? tela.slice() : null;
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const c = idx[y * w + x]; if (c === gce.transp) continue;
      const o = ((y0 + y) * W + (x0 + x)) * 4; tela[o] = pal[c * 3]; tela[o + 1] = pal[c * 3 + 1]; tela[o + 2] = pal[c * 3 + 2]; tela[o + 3] = 255;
    }
    quadros.push({ rgba: tela.slice(), atraso: gce.atraso || 8 });
    if (gce.descarte === 2) for (let y = 0; y < h; y += 1) tela.fill(0, ((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4);
    if (antes) tela.set(antes);
    gce = { atraso: 8, transp: -1, descarte: 0 };
  } else if (t === 0x3B) break; else break;
}
// pixel art ampliada? (blocos de N×N iguais em todos os quadros)
const blocoOk = (k) => W % k === 0 && H % k === 0 && quadros.every((q) => { for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const a = (y * W + x) * 4; const bb = ((y - y % k) * W + (x - x % k)) * 4; if (q.rgba[a + 3] !== q.rgba[bb + 3] || (q.rgba[a + 3] && (q.rgba[a] !== q.rgba[bb] || q.rgba[a + 1] !== q.rgba[bb + 1] || q.rgba[a + 2] !== q.rgba[bb + 2]))) return false; } return true; });
const K = [8, 6, 4, 3, 2].find(blocoOk) || 1;
// volta ao tamanho do desenho (um ponto da arte = um pixel): sem perda e bem mais leve; a tela mostra no tamanho certo (CSS)
const k = K;
const w2 = W / k; const h2 = H / k;
console.log(`original ${W}x${H}, ${quadros.length} quadros · pixel art em blocos de ${K}×${K} · reduzido para ${w2}x${h2}`);
// paleta (cores usadas) + 1 transparente
const cores = new Map(); const pal = [[0, 0, 0]];
const idxDe = (r, g, bb) => { const ch = (r << 16) | (g << 8) | bb; let i = cores.get(ch); if (i === undefined) { i = pal.length; pal.push([r, g, bb]); cores.set(ch, i); } return i; };
const frames = quadros.map((q) => { const o = new Uint8Array(w2 * h2); for (let y = 0; y < h2; y += 1) for (let x = 0; x < w2; x += 1) { const a = ((y * k) * W + x * k) * 4; o[y * w2 + x] = q.rgba[a + 3] ? idxDe(q.rgba[a], q.rgba[a + 1], q.rgba[a + 2]) : 0; } return { idx: o, atraso: q.atraso }; });
if (pal.length > 256) throw new Error(`cores demais (${pal.length})`);
const bitsPal = Math.max(1, Math.ceil(Math.log2(pal.length))); const nPal = 1 << bitsPal;
function lzwEnc(ind, min) {
  const clear = 1 << min; const eoi = clear + 1; let size = min + 1; let next = eoi + 1; let dict = new Map(); const out = []; let cur = 0; let bits = 0;
  const emit = (c) => { cur |= c << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear); let pre = ind[0];
  for (let i = 1; i < ind.length; i += 1) { const kk = ind[i]; const chave = pre * 256 + kk; if (dict.has(chave)) { pre = dict.get(chave); continue; }
    emit(pre); if (next === 4096) { emit(clear); next = eoi + 1; size = min + 1; dict = new Map(); } else { if (next >= (1 << size)) size += 1; dict.set(chave, next); next += 1; } pre = kk; }
  emit(pre); emit(eoi); if (bits > 0) out.push(cur & 255); return out;
}
const u16 = (n) => [n & 255, (n >> 8) & 255]; const o = [];
o.push(...Buffer.from('GIF89a'), ...u16(w2), ...u16(h2), 0x80 | 0x70 | (bitsPal - 1), 0, 0);
for (let i = 0; i < nPal; i += 1) o.push(...(pal[i] || [0, 0, 0]));
o.push(0x21, 0xFF, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0);
const min = Math.max(2, bitsPal);
for (const f of frames) {
  o.push(0x21, 0xF9, 4, 0x09, ...u16(f.atraso), 0, 0);
  o.push(0x2C, 0, 0, 0, 0, ...u16(w2), ...u16(h2), 0);
  const d = lzwEnc(f.idx, min); o.push(min);
  for (let i = 0; i < d.length; i += 255) { const p = d.slice(i, i + 255); o.push(p.length, ...p); }
  o.push(0);
}
o.push(0x3B);
fs.writeFileSync(saidaGif, Buffer.from(o));
// PNG parado (primeiro quadro), com transparência
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xFFFFFFFF; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const bloco = (tipo, dados) => { const tt = Buffer.concat([Buffer.from(tipo), dados]); const l = Buffer.alloc(4); l.writeUInt32BE(dados.length); const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(tt)); return Buffer.concat([l, tt, cc]); };
const raw = Buffer.alloc(h2 * (1 + w2 * 4));
for (let y = 0; y < h2; y += 1) { raw[y * (1 + w2 * 4)] = 0; for (let x = 0; x < w2; x += 1) { const c = frames[0].idx[y * w2 + x]; const q = y * (1 + w2 * 4) + 1 + x * 4; if (c) { raw[q] = pal[c][0]; raw[q + 1] = pal[c][1]; raw[q + 2] = pal[c][2]; raw[q + 3] = 255; } } }
const ih = Buffer.alloc(13); ih.writeUInt32BE(w2, 0); ih.writeUInt32BE(h2, 4); ih[8] = 8; ih[9] = 6;
fs.writeFileSync(saidaPng, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ih), bloco('IDAT', zlib.deflateSync(raw)), bloco('IEND', Buffer.alloc(0))]));
console.log(`gif ${fs.statSync(saidaGif).size} bytes · png ${fs.statSync(saidaPng).size} bytes · ${pal.length - 1} cores`);
