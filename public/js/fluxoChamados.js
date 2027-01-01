// ---------------------------------------------------------------
// (22/12/2026) FluxoChamados — entrada e saída dos chamados (fluxo cumulativo) e a Lei de Little
//   Duas linhas que só sobem: os chamados que ENTRARAM (abertos) e os que SAÍRAM (resolvidos ou fechados; "fechado" e
//   "encerrado" são a mesma coisa). A distância na vertical entre elas é quantos estão abertos; na horizontal, quanto
//   tempo cada um fica. A Lei de Little liga os três: abertos em média = saídas por dia x tempo de cada chamado.
//   Usado na página de Relatórios (cartão no alto, segue os filtros) e no PDF (seção "fluxo").
//   Dados: GET /api/relatorios?secoes=fluxo (server/routes/relatorios.js). SVG puro, sem biblioteca.
// ---------------------------------------------------------------
const FluxoChamados = (() => {
  const num = (v) => Number(v || 0).toLocaleString('pt-BR');
  const dec = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: v < 10 ? 1 : 0, maximumFractionDigits: v < 10 ? 1 : 0 });
  // na conta da Lei de Little aparecem casas suficientes para a divisão fechar para quem conferir (11,7 ÷ 0,62 = 19)
  const casas = (v, n) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n });
  const tempo = (h) => (h < 1 ? 'menos de 1 hora' : h < 48 ? `${dec(h)} horas` : `${dec(h / 24)} dias`);
  const pl = (n, um, varios) => `${num(n)} ${Number(n) === 1 ? um : varios}`;
  const chave = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const diaBR = (s) => s.split('-').reverse().slice(0, 2).join('/');
  const CURTO = 26; // altura mínima entre os dois rótulos do fim das linhas

  // Transforma a resposta da API nos pontos do gráfico (um por dia) e nas contas da Lei de Little
  function calcular(r) {
    const d = r.dados || {}; const per = r.periodo; const res = (d.fluxo_resumo || [])[0] || {};
    const soma = (l) => Object.fromEntries((l || []).map((x) => [x.dia, Number(x.n) || 0]));
    const ent = soma(d.fluxo_entradas); const sai = soma(d.fluxo_saidas);
    const inicio = Number(res.inicio) || 0; const fim = per.hoje && per.hoje < per.ate ? per.hoje : per.ate;
    const pontos = [{ dia: null, entrou: inicio, saiu: 0, e: 0, s: 0 }]; // o começo do período, antes do primeiro dia
    for (const x = new Date(`${per.de}T12:00:00`), z = new Date(`${fim}T12:00:00`); x <= z && pontos.length < 4000; x.setDate(x.getDate() + 1)) {
      const k = chave(x); const a = pontos[pontos.length - 1]; const e = ent[k] || 0; const s = sai[k] || 0;
      pontos.push({ dia: k, entrou: a.entrou + e, saiu: a.saiu + s, e, s });
    }
    const u = pontos[pontos.length - 1]; const entraram = u.entrou - inicio; const sairam = u.saiu; const janela = Number(res.janela_h) || 0; const area = Number(res.area_h) || 0;
    return { pontos, inicio, entraram, sairam, final: u.entrou - u.saiu, dias: pontos.length - 1, media: janela ? area / janela : 0, vazao: janela ? sairam / (janela / 24) : 0,
      chegada: janela ? entraram / (janela / 24) : 0, tempoH: sairam ? area / sairam : null };
  }

  const passoBonito = (max, n) => { const b = Math.max(1, max / n); const p = 10 ** Math.floor(Math.log10(b)); return [1, 2, 5, 10].map((m) => m * p).find((v) => v >= b); };

  // o gráfico: grade, a faixa dos abertos, as duas linhas, os rótulos no fim e as duas distâncias da Lei de Little
  function svg(c, { largura = 680, altura = 290 } = {}) {
    const W = largura; const H = altura; const estreito = W < 480; const pe = 40; const pd = estreito ? 74 : 96; const pt = 14; const pb = 28; const P = c.pontos; const n = P.length - 1;
    const passo = passoBonito(Math.max(...P.map((p) => p.entrou), 1), 5); const topo = Math.max(passo, Math.ceil(P[n].entrou / passo) * passo);
    const x = (i) => pe + (W - pe - pd) * (n ? i / n : 0); const y = (v) => pt + (H - pt - pb) * (1 - v / topo); const f = (v) => v.toFixed(1);
    let grade = ''; for (let v = 0; v <= topo; v += passo) grade += `<line x1="${pe}" x2="${W - pd}" y1="${f(y(v))}" y2="${f(y(v))}" class="fx-grade"/><text x="${pe - 7}" y="${f(y(v) + 4)}" text-anchor="end" class="fx-eixo">${num(v)}</text>`;
    const vezes = Math.min(n, estreito ? 3 : 6); let datas = ''; const vistos = new Set();
    for (let k = 0; k <= vezes; k += 1) { const i = Math.max(1, Math.round(1 + (n - 1) * (vezes ? k / vezes : 0))); if (vistos.has(i) || i > n) continue; vistos.add(i); datas += `<text x="${f(x(i))}" y="${H - 9}" text-anchor="${i === n && n > 1 ? 'end' : 'middle'}" class="fx-eixo">${diaBR(P[i].dia)}</text>`; }
    const linha = (k) => P.map((p, i) => `${f(x(i))},${f(y(p[k]))}`).join(' ');
    const faixa = `<polygon points="${linha('entrou')} ${P.map((p, i) => `${f(x(i))},${f(y(p.saiu))}`).reverse().join(' ')}" class="fx-faixa"/>`;
    // rótulos no fim das linhas (com espaço entre eles quando as linhas se encontram)
    let ye = y(P[n].entrou); let ys = y(P[n].saiu); if (ys - ye < CURTO) { const m = (ye + ys) / 2; ye = m - CURTO / 2; ys = m + CURTO / 2; } if (ys > H - pb) { ye -= ys - (H - pb); ys = H - pb; }
    const xf = x(n); const rot = (yy, real, nome, v, cls) => `${Math.abs(yy - real) > 3 ? `<line x1="${f(xf + 5)}" x2="${f(xf + 11)}" y1="${f(real)}" y2="${f(yy)}" class="fx-guia"/>` : ''}<circle cx="${f(xf)}" cy="${f(real)}" r="4" class="fx-pt ${cls}"/><text x="${f(xf + 13)}" y="${f(yy - 1)}" class="fx-rot"><tspan class="fx-rot-n">${num(v)}</tspan><tspan x="${f(xf + 13)}" dy="12">${nome}</tspan></text>`;
    // distância na vertical (abertos), no fim; e na horizontal (tempo), na altura em que as saídas chegam a um valor que as entradas já tinham passado
    const vao = y(P[n].saiu) - y(P[n].entrou); const abertos = vao > 62 && !estreito ? `<text x="${f(xf + 13)}" y="${f((y(P[n].saiu) + y(P[n].entrou)) / 2 + 9)}" class="fx-med">${num(c.final)} ${c.final === 1 ? 'aberto' : 'abertos'}</text>` : '';
    const chega = (k, v) => { for (let i = 1; i <= n; i += 1) if (P[i][k] >= v) { const a = P[i - 1][k]; const b = P[i][k]; return i - 1 + (b > a ? Math.max(0, (v - a) / (b - a)) : 1); } return null; };
    let melhor = null; for (let q = 0.35; q <= 0.95; q += 0.1) { const v = c.sairam * q; if (v <= c.inicio) continue; const a = chega('entrou', v); const b = chega('saiu', v); if (a !== null && b !== null && (!melhor || x(b) - x(a) > melhor.w)) melhor = { v, a: x(a), b: x(b), w: x(b) - x(a), i: Math.round((a + b) / 2) }; }
    // o rótulo fica do lado com mais espaço até a linha vizinha; sem espaço dos dois lados, a distância não aparece
    const perto = melhor ? P.filter((_, i) => Math.abs(x(i) - x(melhor.i)) <= 54) : []; // os dias embaixo do rótulo
    const sobe = melhor ? y(melhor.v) - Math.max(...perto.map((p) => y(p.entrou))) : 0; const desce = melhor ? Math.min(...perto.map((p) => y(p.saiu))) - y(melhor.v) : 0; const yr = melhor ? y(melhor.v) + (sobe >= desce ? -5 : 15) : 0;
    const horiz = melhor && melhor.w > 96 && Math.max(sobe, desce) > 20 ? `<line x1="${f(melhor.a + 3)}" x2="${f(melhor.b - 3)}" y1="${f(y(melhor.v))}" y2="${f(y(melhor.v))}" class="fx-dist"/><text x="${f((melhor.a + melhor.b) / 2)}" y="${f(yr)}" text-anchor="middle" class="fx-med">tempo de cada um</text>` : '';
    const resumo = `Entrada e saída dos chamados: ${pl(c.entraram, 'entrou', 'entraram')} e ${pl(c.sairam, 'saiu', 'saíram')} no período; ${pl(c.final, 'aberto', 'abertos')} no fim. Use as setas para ver dia a dia.`;
    const dados = P.map((p) => [p.dia, p.entrou, p.saiu, p.e, p.s]);
    return `<div class="fx-quadro"><svg viewBox="0 0 ${W} ${H}" class="fx-svg" role="img" tabindex="0" aria-label="${esc(resumo)}" data-geo="${[pe, W - pd, pt, H - pb, topo, W].join(',')}" data-pontos="${esc(JSON.stringify(dados))}">
      ${grade}${datas}${faixa}<polyline points="${linha('entrou')}" class="fx-linha fx-entra"/><polyline points="${linha('saiu')}" class="fx-linha fx-sai"/>${horiz}
      <g class="fx-mira" hidden><line class="fx-mira-l" y1="${pt}" y2="${H - pb}"/><circle r="4.5" class="fx-pt fx-entra"/><circle r="4.5" class="fx-pt fx-sai"/></g>
      ${rot(ye, y(P[n].entrou), 'entradas', P[n].entrou, 'fx-entra')}${rot(ys, y(P[n].saiu), 'saídas', P[n].saiu, 'fx-sai')}${abertos}</svg><div class="fx-dica" role="status" hidden></div></div>`;
  }

  // o que os números dizem, em uma frase
  function frase(c) {
    if (!c.entraram && !c.sairam) return c.inicio ? `Nada entrou nem saiu no período. ${pl(c.inicio, 'chamado continua aberto', 'chamados continuam abertos')}.` : 'Nenhum chamado no período.';
    const dif = c.final - c.inicio; const troca = `${pl(c.entraram, 'entrou', 'entraram')} e ${pl(c.sairam, 'saiu', 'saíram')}`;
    if (dif && Math.abs(dif) < Math.max(c.entraram, c.sairam) * 0.1) return `<b>A fila ficou quase igual.</b> ${troca} (${pl(Math.abs(dif), 'aberto', 'abertos')} a ${dif > 0 ? 'mais' : 'menos'}).`;
    if (dif > 0) return `<b>A fila cresceu ${num(dif)}.</b> ${troca}: a TI recebe mais do que consegue fechar.`;
    if (dif < 0) return `<b>A fila diminuiu ${num(-dif)}.</b> ${troca}: a TI fecha mais do que recebe.`;
    return `<b>A fila ficou estável.</b> ${troca}.`;
  }
  // a conta da Lei de Little, com os números do período
  function little(c) {
    if (!c.sairam) return '<div class="fx-little"><span>Ainda não dá para calcular o tempo de cada chamado: nenhum saiu no período.</span></div>';
    return `<div class="fx-little"><div class="fx-conta"><span><b>${casas(c.media, c.media < 100 ? 1 : 0)}</b><small>abertos em média</small></span><i aria-hidden="true">÷</i><span><b>${casas(c.vazao, c.vazao < 10 ? 2 : 1)}</b><small>saídas por dia</small></span><i aria-hidden="true">=</i><span class="fx-res"><b>${tempo(c.tempoH)}</b><small>cada chamado fica aberto</small></span></div>
      <p>É a <b>Lei de Little</b>. Para esse tempo cair, a TI precisa fechar mais por dia ou manter menos chamados abertos ao mesmo tempo.${c.sairam < 5 ? ` <b>Use com cuidado:</b> só ${pl(c.sairam, 'chamado saiu', 'chamados saíram')} no período.` : ''}</p></div>`;
  }
  const legenda = (c) => `<div class="fx-leg"><span><i class="fx-entra"></i>Entradas (chamados abertos)</span><span><i class="fx-sai"></i>Saídas (resolvidos ou fechados)</span><span><i class="fx-leg-f"></i>Continuam abertos</span></div>${c.inicio ? `<p class="fx-nota">A linha de entrada começa em ${num(c.inicio)}: ${c.inicio === 1 ? 'o chamado que já estava aberto' : 'os chamados que já estavam abertos'} antes do período. Por isso ela termina em ${num(c.pontos[c.pontos.length - 1].entrou)}, e não em ${num(c.entraram)}.</p>` : ''}`;
  // os mesmos números em tabela, por semana, mês ou ano
  function linhasTabela(c, bs) {
    return bs.map((b, i) => { const ate = bs[i + 1] ? bs[i + 1].chave : '9999'; const p = c.pontos.filter((x) => x.dia && x.dia >= b.chave && x.dia < ate); if (!p.length) return null; const u = p[p.length - 1]; return [b.rot, num(p.reduce((s, x) => s + x.e, 0)), num(p.reduce((s, x) => s + x.s, 0)), num(u.entrou - u.saiu)]; }).filter(Boolean);
  }

  // ---- passar o mouse, o dedo ou as setas do teclado: mostra o dia ----
  function mostrar(s, i) {
    const P = JSON.parse(s.dataset.pontos); const [x0, x1, y0, y1, topo, W] = s.dataset.geo.split(',').map(Number); const n = P.length - 1; if (n < 1) return;
    i = Math.max(1, Math.min(n, i)); s.dataset.i = i; const p = P[i]; const x = x0 + (x1 - x0) * (i / n); const y = (v) => y0 + (y1 - y0) * (1 - v / topo);
    const g = s.querySelector('.fx-mira'); g.removeAttribute('hidden'); const l = g.querySelector('line'); l.setAttribute('x1', x); l.setAttribute('x2', x);
    const [a, b] = g.querySelectorAll('circle'); [[a, p[1]], [b, p[2]]].forEach(([el, v]) => { el.setAttribute('cx', x); el.setAttribute('cy', y(v)); });
    const d = s.parentElement.querySelector('.fx-dica'); d.hidden = false; d.textContent = '';
    const add = (cls, ...f) => { const e = document.createElement('div'); e.className = cls; f.forEach((t) => e.append(t)); d.append(e); }; const el = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; if (t !== undefined) e.textContent = t; return e; };
    add('fx-dica-d', p[0].split('-').reverse().join('/')); add('fx-dica-l', el('i', 'fx-entra'), el('b', '', num(p[1])), ` entradas${p[3] ? ` (+${num(p[3])} no dia)` : ''}`); add('fx-dica-l', el('i', 'fx-sai'), el('b', '', num(p[2])), ` saídas${p[4] ? ` (+${num(p[4])} no dia)` : ''}`); add('fx-dica-l', el('i', 'fx-leg-f'), el('b', '', num(p[1] - p[2])), ' abertos');
    const larg = s.clientWidth || s.getBoundingClientRect().width; const px = x / W * larg; d.style.left = px > larg / 2 ? `${Math.max(0, px - d.offsetWidth - 12)}px` : `${px + 12}px`;
  }
  const esconder = (s) => { const g = s.querySelector('.fx-mira'); if (g) g.setAttribute('hidden', ''); const d = s.parentElement.querySelector('.fx-dica'); if (d) d.hidden = true; delete s.dataset.i; };
  const doMouse = (e) => { const s = e.target.closest && e.target.closest('.fx-svg'); if (!s) return; const [x0, x1, , , , W] = s.dataset.geo.split(',').map(Number); const r = s.getBoundingClientRect(); const n = JSON.parse(s.dataset.pontos).length - 1; mostrar(s, Math.round(((e.clientX - r.left) / r.width * W - x0) / (x1 - x0) * n)); };
  document.addEventListener('pointermove', doMouse); document.addEventListener('pointerdown', doMouse);
  document.addEventListener('pointerout', (e) => { const s = e.target.closest && e.target.closest('.fx-svg'); if (s && !s.contains(e.relatedTarget) && document.activeElement !== s) esconder(s); });
  document.addEventListener('focusout', (e) => { if (e.target.matches && e.target.matches('.fx-svg')) esconder(e.target); });
  document.addEventListener('keydown', (e) => {
    const s = e.target.matches && e.target.matches('.fx-svg') ? e.target : null; if (!s) return; const n = JSON.parse(s.dataset.pontos).length - 1; const i = s.dataset.i ? Number(s.dataset.i) : null;
    const para = { ArrowRight: i === null ? 1 : i + 1, ArrowLeft: i === null ? n : i - 1, Home: 1, End: n }[e.key]; if (e.key === 'Escape') { esconder(s); return; } if (para === undefined) return; e.preventDefault(); mostrar(s, para);
  });

  return { calcular, svg, frase, little, legenda, linhasTabela };
})();
window.FluxoChamados = FluxoChamados;
