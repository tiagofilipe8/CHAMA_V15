// ---------------------------------------------------------------
// Views.uxPainel — Painel de UX (16/12/2026), em Sistema. Só a equipe da ORCIM.
//   Números do período, as telas (visitas, tempo, cliques sem efeito, irritação, erros), onde as pessoas travam,
//   o mapa de calor de cada tela (os cliques em cima da própria tela), os erros que aparecem e os mais clicados.
//   Os dados vêm de uxColeta.js (anônimos: só o tipo de perfil e celular/computador).
// ---------------------------------------------------------------
Views.uxPainel = async function uxPainel(el) {
  const st = { dias: 30, dispositivo: '', perfil: '', rota: null, soMortos: false };
  const nomeTela = (rota) => { const t = window.pageTitleFromPath ? pageTitleFromPath(String(rota).replace(/:id/g, '1')) : rota; return t === 'Sistema' ? rota.replace(/^#/, '') : t; };
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');
  const pl = (n, um, varios) => (Number(n) === 1 ? um : varios);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const tempo = (s) => { s = Number(s || 0); if (!s) return '—'; if (s < 60) return `${s} s`; const m = Math.floor(s / 60); return m < 60 ? `${m} min ${s % 60 ? `${s % 60} s` : ''}`.trim() : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const seg = (nome, opcoes, atual) => `<div class="seg" role="group" aria-label="${nome}">${opcoes.map(([v, t]) => `<button type="button" data-${nome}="${v}" class="${String(atual) === String(v) ? 'active' : ''}" aria-pressed="${String(atual) === String(v)}">${t}</button>`).join('')}</div>`;

  el.innerHTML = `<div class="ux-painel">
    <div class="ux-filtros">
      ${seg('dias', [[7, '7 dias'], [30, '30 dias'], [90, '90 dias']], st.dias)}
      ${seg('disp', [['', 'Todos'], ['computador', '<i class="bi bi-pc-display"></i> Computador'], ['celular', '<i class="bi bi-phone"></i> Celular']], st.dispositivo)}
      <select class="form-select form-select-sm ux-perfil" aria-label="Perfil"><option value="">Todos os perfis</option>${['ORCIM', 'Gestor', 'Pessoa', 'Local', 'Setor'].map((p) => `<option>${p}</option>`).join('')}</select>
      <span class="ux-coleta" id="ux-coleta"></span>
    </div>
    <div id="ux-corpo"><div class="text-muted small p-3"><span class="spinner-border spinner-border-sm"></span> Carregando…</div></div>
  </div>`;
  const corpo = el.querySelector('#ux-corpo');
  const qs = () => new URLSearchParams({ dias: st.dias, ...(st.dispositivo ? { dispositivo: st.dispositivo } : {}), ...(st.perfil ? { perfil: st.perfil } : {}) }).toString();

  async function carregar() {
    let r;
    try { r = await API.get(`/ux/resumo?${qs()}`); } catch (e) { corpo.innerHTML = `<div class="alert alert-danger">${esc(e.message || 'Não deu para carregar o painel.')}</div>`; return; }
    pintarColeta(r.coleta);
    const t = r.totais;
    if (!t.visitas && !t.cliques && !t.erros) {
      corpo.innerHTML = `<div class="ux-vazio card"><i class="bi bi-cursor"></i><h5>Ainda não há cliques neste período</h5>
        <p class="text-muted mb-0">${r.coleta.ligada ? 'A coleta está ligada: conforme as pessoas usam o sistema, os números e os mapas aparecem aqui.' : 'A coleta está desligada. Ligue no alto para começar a juntar os cliques.'}</p></div>`;
      return;
    }
    const telas = r.telas.map((x) => ({ ...x, mortosPct: pct(x.mortos, x.cliques), porVisita: x.visitas ? (x.cliques / x.visitas) : 0 }));
    // onde as pessoas travam: muitos cliques sem efeito, cliques de irritação ou erros
    const travam = telas.map((x) => ({ ...x, peso: (x.cliques >= 10 ? x.mortosPct : 0) + x.raiva * 8 + (x.visitas ? (x.erros / x.visitas) * 100 : x.erros * 10) }))
      .filter((x) => x.peso >= 12).sort((a, b) => b.peso - a.peso).slice(0, 5);
    const frase = (x) => [x.cliques >= 10 && x.mortosPct >= 12 ? `${x.mortosPct}% dos cliques não fazem nada` : '', x.raiva ? `${num(x.raiva)} clique${x.raiva > 1 ? 's' : ''} de irritação` : '', x.erros ? `${num(x.erros)} aviso${x.erros > 1 ? 's' : ''} de erro` : ''].filter(Boolean).join(' · ');
    const kpi = (icone, valor, rotulo, nota = '', alerta = false) => `<div class="ux-kpi${alerta ? ' alerta' : ''}"><i class="bi ${icone}" aria-hidden="true"></i><b>${valor}</b><span>${rotulo}</span>${nota ? `<small>${nota}</small>` : ''}</div>`;
    const barras = (lista, campo) => { const max = Math.max(...lista.map((x) => x[campo]), 1); const tot = lista.reduce((s, x) => s + x[campo], 0) || 1;
      return lista.map((x) => `<div class="ux-barra" title="${esc(x.nome || '—')}: ${num(x[campo])} (${pct(x[campo], tot)}%)"><span class="ux-barra-nome">${esc(x.nome || '—')}</span>
        <span class="ux-barra-trilho"><i style="width:${Math.max(2, (x[campo] / max) * 100)}%"></i></span><span class="ux-barra-n">${num(x[campo])} <small>${pct(x[campo], tot)}%</small></span></div>`).join(''); };
    const alertaCel = (cond, txt) => (cond ? `<span class="ux-alerta"><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ${txt}</span>` : txt);
    corpo.innerHTML = `
      <div class="ux-kpis">
        ${kpi('bi-window', num(t.visitas), pl(t.visitas, 'visita às telas', 'visitas às telas'))}
        ${kpi('bi-cursor', num(t.cliques), pl(t.cliques, 'clique', 'cliques'))}
        ${kpi('bi-stopwatch', tempo(t.tempo_medio_s), 'tempo médio numa tela')}
        ${kpi('bi-slash-circle', `${pct(t.mortos, t.cliques)}%`, 'cliques sem efeito', `${num(t.mortos)} em lugares que não fazem nada`, pct(t.mortos, t.cliques) >= 12)}
        ${kpi('bi-emoji-angry', num(t.raiva), pl(t.raiva, 'clique de irritação', 'cliques de irritação'), '3 cliques seguidos no mesmo lugar', t.raiva > 0)}
        ${kpi('bi-exclamation-octagon', num(t.erros), pl(t.erros, 'aviso de erro visto', 'avisos de erro vistos'), 'mensagens de erro e de atenção', t.erros > 0)}
      </div>
      ${travam.length ? `<div class="card ux-card"><div class="ux-card-tit"><i class="bi bi-sign-stop"></i> Onde as pessoas travam</div>
        <ul class="ux-travam">${travam.map((x) => `<li><button type="button" class="btn btn-link p-0 ux-ver" data-rota="${esc(x.rota)}">${esc(nomeTela(x.rota))}</button> <span>${frase(x)}</span></li>`).join('')}</ul>
        <div class="small text-muted">Abra o mapa da tela para ver onde estão esses cliques.</div></div>` : ''}
      <div class="card ux-card" id="ux-mapa-card"></div>
      <div class="card ux-card"><div class="ux-card-tit"><i class="bi bi-layout-text-window"></i> Telas <span class="ux-sub">clique numa linha para ver o mapa de calor</span></div>
        <div class="table-responsive"><table class="table table-sm align-middle ux-tabela mb-0">
          <thead><tr><th>Tela</th><th class="text-end">Visitas</th><th class="text-end">Tempo médio</th><th class="text-end">Cliques por visita</th><th class="text-end">Sem efeito</th><th class="text-end">Irritação</th><th class="text-end">Erros</th></tr></thead>
          <tbody>${telas.map((x) => `<tr class="ux-linha" data-rota="${esc(x.rota)}" tabindex="0"><td><b>${esc(nomeTela(x.rota))}</b> <small class="text-muted">${esc(x.rota.replace(/^#/, ''))}</small></td>
            <td class="text-end">${num(x.visitas)}</td><td class="text-end">${tempo(x.tempo_medio_s)}</td><td class="text-end">${x.visitas ? x.porVisita.toFixed(1).replace('.', ',') : '—'}</td>
            <td class="text-end">${x.cliques ? alertaCel(x.cliques >= 10 && x.mortosPct >= 12, `${x.mortosPct}%`) : '—'}</td>
            <td class="text-end">${alertaCel(x.raiva > 0, num(x.raiva))}</td><td class="text-end">${alertaCel(x.erros > 0, num(x.erros))}</td></tr>`).join('')}</tbody>
        </table></div></div>
      <div class="ux-duas">
        <div class="card ux-card"><div class="ux-card-tit"><i class="bi bi-exclamation-octagon"></i> Erros que aparecem para as pessoas</div>
          ${r.erros.length ? `<div class="table-responsive"><table class="table table-sm mb-0 ux-tabela"><thead><tr><th>Mensagem</th><th>Tela</th><th class="text-end">Vezes</th></tr></thead>
            <tbody>${r.erros.map((x) => `<tr><td>${esc(x.detalhe)}</td><td class="text-nowrap">${esc(nomeTela(x.rota))}</td><td class="text-end">${num(x.n)}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="text-muted small">Nenhum aviso de erro no período.</div>'}</div>
        <div class="card ux-card"><div class="ux-card-tit"><i class="bi bi-hand-index"></i> Mais clicados</div>
          <div class="table-responsive"><table class="table table-sm mb-0 ux-tabela"><thead><tr><th>Botão ou lugar</th><th>Tela</th><th class="text-end">Cliques</th><th class="text-end">Sem efeito</th></tr></thead>
            <tbody>${r.alvos.map((x) => `<tr><td>${esc(x.alvo)}</td><td class="text-nowrap">${esc(nomeTela(x.rota))}</td><td class="text-end">${num(x.n)}</td><td class="text-end">${x.mortos ? `${pct(x.mortos, x.n)}%` : '—'}</td></tr>`).join('')}</tbody></table></div></div>
      </div>
      <div class="ux-duas">
        <div class="card ux-card"><div class="ux-card-tit"><i class="bi bi-phone"></i> Celular ou computador <span class="ux-sub">visitas</span></div>${barras(r.dispositivos, 'visitas')}</div>
        <div class="card ux-card"><div class="ux-card-tit"><i class="bi bi-person-badge"></i> Perfis <span class="ux-sub">visitas</span></div>${barras(r.perfis, 'visitas')}</div>
      </div>`;
    corpo.querySelectorAll('.ux-linha, .ux-ver').forEach((b) => {
      const abrir = () => { st.rota = b.dataset.rota; mapa(); document.getElementById('ux-mapa-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      b.addEventListener('click', abrir);
      b.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrir(); });
    });
    if (!st.rota || !telas.some((x) => x.rota === st.rota)) st.rota = (telas.find((x) => x.cliques) || telas[0] || {}).rota || null;
    mapa();
  }

  function pintarColeta(c) {
    const box = el.querySelector('#ux-coleta');
    const desde = c.desde ? new Date(c.desde).toLocaleDateString('pt-BR') : null;
    box.innerHTML = `${c.pode_mudar ? `<div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="ux-liga" ${c.ligada ? 'checked' : ''}>
      <label class="form-check-label small" for="ux-liga">Coleta ${c.ligada ? 'ligada' : 'desligada'}</label></div>` : `<span class="small">Coleta ${c.ligada ? 'ligada' : 'desligada'}</span>`}
      <small class="text-muted">${desde ? `desde ${desde} · ` : ''}anônima · guarda ${c.guarda_dias} dias</small>`;
    const sw = box.querySelector('#ux-liga');
    if (sw) sw.addEventListener('change', async () => {
      try { await API.patch('/ux/coleta', { ligada: sw.checked }); toast(sw.checked ? 'Coleta ligada.' : 'Coleta desligada: nada novo é anotado.', 'success'); carregar(); }
      catch (e) { sw.checked = !sw.checked; showError(e); }
    });
  }

  // mapa de calor: a própria tela (num quadro que não deixa clicar) e, por cima, os cliques
  async function mapa() {
    const card = el.querySelector('#ux-mapa-card');
    if (!card) return;
    if (!st.rota) { card.innerHTML = ''; return; }
    card.innerHTML = `<div class="ux-card-tit"><i class="bi bi-fire"></i> Mapa de calor <span class="ux-sub">${esc(nomeTela(st.rota))}</span></div><div class="text-muted small"><span class="spinner-border spinner-border-sm"></span> Montando o mapa…</div>`;
    let m;
    try { m = await API.get(`/ux/mapa?${qs()}&rota=${encodeURIComponent(st.rota)}`); } catch (e) { card.innerHTML = `<div class="alert alert-danger mb-0">${esc(e.message)}</div>`; return; }
    const cel = st.dispositivo === 'celular' || (!st.dispositivo && Number(m.vw) && Number(m.vw) < 768);
    const W = cel ? 390 : Math.min(Math.max(Number(m.vw) || 1366, 1024), 1920);
    const VH = Number(m.vh) || (cel ? 844 : 768);
    const H = Math.min(Math.max(Number(m.dh) || VH, VH), 5000);
    const caminho = m.caminho || st.rota.replace(/:id/g, '1');
    const pontos = m.pontos.filter((p) => !st.soMortos || p.mortos);
    card.innerHTML = `<div class="ux-card-tit"><i class="bi bi-fire"></i> Mapa de calor
        <select class="form-select form-select-sm ux-mapa-tela" aria-label="Tela do mapa">${[...el.querySelectorAll('.ux-linha')].map((tr) => `<option value="${esc(tr.dataset.rota)}" ${tr.dataset.rota === st.rota ? 'selected' : ''}>${esc(tr.querySelector('b').textContent)}</option>`).join('')}</select>
        <div class="form-check form-switch mb-0 ms-auto"><input class="form-check-input" type="checkbox" role="switch" id="ux-mortos" ${st.soMortos ? 'checked' : ''}><label class="form-check-label small" for="ux-mortos">Só os cliques sem efeito</label></div></div>
      <div class="ux-mapa-info small text-muted">${num(m.cliques)} cliques · tela de ${cel ? 'celular' : 'computador'} com ${W}px de largura${m.em_janelas ? ` · ${num(m.em_janelas)} cliques em janelas (pop-ups) ficam fora do mapa` : ''}.
        A tela ao fundo é como você a vê agora, com os dados de agora; os pontos são dos últimos ${st.dias} dias.</div>
      <div class="ux-legenda" aria-hidden="true"><span>poucos cliques</span><i></i><span>muitos</span></div>
      <div class="ux-mapa-caixa"><div class="ux-mapa-palco"><iframe class="ux-mapa-quadro" title="Tela ${esc(nomeTela(st.rota))}" tabindex="-1" loading="lazy"></iframe><canvas class="ux-mapa-calor"></canvas><div class="ux-mapa-dica d-none"></div></div></div>
      ${m.alvos.length ? `<div class="ux-mapa-alvos"><div class="small fw-semibold mb-1">Nesta tela, os mais clicados</div>${m.alvos.map((a) => `<span class="ux-chip">${esc(a.alvo)} <b>${num(a.n)}</b>${a.mortos ? ` <small>${pct(a.mortos, a.n)}% sem efeito</small>` : ''}</span>`).join('')}</div>` : ''}`;
    card.querySelector('.ux-mapa-tela').addEventListener('change', (ev) => { st.rota = ev.target.value; mapa(); });
    card.querySelector('#ux-mortos').addEventListener('change', (ev) => { st.soMortos = ev.target.checked; mapa(); });
    const caixa = card.querySelector('.ux-mapa-caixa'); const palco = card.querySelector('.ux-mapa-palco');
    const quadro = card.querySelector('iframe'); const tela = card.querySelector('canvas'); const dica = card.querySelector('.ux-mapa-dica');
    const escala = Math.min(1, (caixa.clientWidth || 900) / W);
    Object.assign(palco.style, { width: `${W}px`, height: `${H}px`, transform: `scale(${escala})` });
    caixa.style.height = `${Math.round(H * escala)}px`;
    quadro.style.width = `${W}px`; quadro.style.height = `${H}px`;
    quadro.src = `/app.html?uxprev=1${caminho}`;
    tela.width = W; tela.height = H;
    const pos = pontos.map((p) => ({ x: (p.x / 1000) * W, y: p.y, n: p.n, mortos: p.mortos }));
    desenharCalor(tela, pos, cel ? 22 : 28);
    // passar o mouse: quantos cliques naquele ponto
    palco.addEventListener('mousemove', (ev) => {
      const r = palco.getBoundingClientRect(); const x = (ev.clientX - r.left) / escala; const y = (ev.clientY - r.top) / escala;
      let melhor = null; let dist = 26 * 26;
      pos.forEach((p) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < dist) { dist = d; melhor = p; } });
      if (!melhor) { dica.classList.add('d-none'); return; }
      const perto = pos.filter((p) => (p.x - melhor.x) ** 2 + (p.y - melhor.y) ** 2 < 30 * 30);
      const n = perto.reduce((s, p) => s + p.n, 0); const mo = perto.reduce((s, p) => s + p.mortos, 0);
      dica.innerHTML = `<b>${num(n)}</b> clique${n > 1 ? 's' : ''} aqui${mo ? `<br>${num(mo)} sem efeito` : ''}`;
      dica.style.left = `${melhor.x + 14}px`; dica.style.top = `${melhor.y + 14}px`; dica.style.transform = `scale(${1 / escala})`; dica.classList.remove('d-none');
    });
    palco.addEventListener('mouseleave', () => dica.classList.add('d-none'));
  }

  // uma cor só (laranja-avermelhado), do claro e transparente (poucos) ao escuro e forte (muitos)
  function desenharCalor(canvas, pontos, raio) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!pontos.length) return;
    const max = Math.max(...pontos.map((p) => p.n));
    pontos.forEach((p) => {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, raio);
      g.addColorStop(0, `rgba(0,0,0,${Math.min(1, 0.18 + 0.82 * (p.n / max))})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(p.x - raio, p.y - raio, raio * 2, raio * 2);
    });
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height); const d = img.data;
    // rampa: #fdd0a2 (claro) → #f16913 → #a63603 (escuro)
    const de = [253, 208, 162]; const meio = [241, 105, 19]; const ate = [166, 54, 3];
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]; if (!a) continue;
      const t = a / 255; const [c1, c2, u] = t < 0.5 ? [de, meio, t * 2] : [meio, ate, (t - 0.5) * 2];
      d[i] = c1[0] + (c2[0] - c1[0]) * u; d[i + 1] = c1[1] + (c2[1] - c1[1]) * u; d[i + 2] = c1[2] + (c2[2] - c1[2]) * u;
      d[i + 3] = Math.min(235, 60 + a * 0.85);
    }
    ctx.putImageData(img, 0, 0);
  }

  el.querySelectorAll('[data-dias]').forEach((b) => b.addEventListener('click', () => { st.dias = Number(b.dataset.dias); el.querySelectorAll('[data-dias]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar(); }));
  el.querySelectorAll('[data-disp]').forEach((b) => b.addEventListener('click', () => { st.dispositivo = b.dataset.disp; el.querySelectorAll('[data-disp]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar(); }));
  el.querySelector('.ux-perfil').addEventListener('change', (ev) => { st.perfil = ev.target.value; carregar(); });
  await carregar();
};
