// ---------------------------------------------------------------
// Painel de UX (16/12/2026): anota, sem dizer quem, os cliques (o ponto na tela e o rótulo do botão), o tempo em cada
//   tela e os avisos de erro que aparecem. Nada do que se digita. Manda em lotes para /api/ux/eventos (routes/ux.js).
//   Dentro do Painel de UX (a tela mostrada atrás do mapa de calor) não anota nada nem abre pop-ups.
// ---------------------------------------------------------------
window.UX_PREVIEW = window.top !== window && new URLSearchParams(location.search).has('uxprev');
const UxColeta = (() => {
  let desligada = window.UX_PREVIEW || sessionStorage.getItem('ux_desligada') === '1';
  let fila = [];
  let tela = null; let desde = Date.now(); let pausada = false;
  // a tela (números viram :id) e, quando tem, a aba aberta (Meus pedidos > Entrega e Manutenção, Abertos por mim...)
  //   (28/12/2026) tela em teste A/B: a versão B vai como aba (versao-b), separada da A (testeAB.js)
  const rotaDe = () => {
    const [cam, qs] = (location.hash || '#/').split('?'); const caminho = cam.slice(0, 120);
    const aba = new URLSearchParams(qs || '').get('aba');
    return { caminho, rota: caminho.replace(/\/\d+(?=\/|$)/g, '/:id') + (aba && /^[\w-]{1,30}$/.test(aba) ? `?aba=${aba}` : (window.AB ? AB.marca(cam) : '')) };
  };
  // (16/12/2026) o zoom do navegador (0,8 = 80%): no computador, a janela de fora dividida pela de dentro; no celular, 1
  const zoom = () => { if (innerWidth < 768 || !outerWidth) return 1; const z = outerWidth / innerWidth; return z > 0.3 && z < 4 ? Math.round(z * 20) / 20 : 1; };
  const INTERATIVO = 'a[href], button, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="link"], [role="menuitem"],'
    + ' [role="checkbox"], [role="switch"], [data-bs-toggle], [onclick], .btn, .nav-item, [draggable="true"], [tabindex]:not([tabindex="-1"])';
  const ESTADO = /^(active|show|on|open|fechado|aberto|d-none|disabled|selected|hover|focus|collapsed|collapsing)$/;
  const alvoDe = (el) => {
    if (!el || !el.tagName) return null;
    const cls = [...el.classList].filter((c) => !ESTADO.test(c)).slice(0, 2).map((c) => `.${c}`).join('');
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`;
  };
  // rótulo só de botões, abas e itens de menu (o texto da interface); link de lista (título de chamado etc.) fica sem texto
  //   botão com o nome de alguém: data-ux-rotulo diz o que gravar no lugar (LGPD: o registro fica sem prazo, então não leva nome)
  const rotuloDe = (el) => {
    const neutro = el.closest('[data-ux-rotulo]'); if (neutro) return neutro.dataset.uxRotulo;
    const r = el.getAttribute('aria-label') || el.getAttribute('title');
    if (r) return r;
    const botao = el.matches('button, .btn, [role="button"], [role="tab"], .nav-item, .nav-cta, summary, label, [role="menuitem"]');
    if (!botao) return el.matches('input, select, textarea') ? `campo ${el.name || el.id || el.type || ''}`.trim() : null;
    return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
  };
  const camadaDe = (el) => {
    if (el.closest('.modal, .offcanvas, .dropdown-menu, .popover, .toast')) return 'janela';
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const pos = getComputedStyle(n).position;
      if (pos === 'fixed' || pos === 'sticky') return 'fixo';
    }
    return 'tela';
  };
  const empurrar = (e) => { if (desligada || String((e && e.rota) || '').startsWith('#/sistema/ux')) return; fila.push(e); if (fila.length >= 40) enviar(); };

  // cliques (o de irritação: 3 cliques em menos de 0,7 s no mesmo lugar)
  let ultimos = [];
  document.addEventListener('click', (ev) => {
    if (desligada || !ev.target || !ev.target.closest) return;
    try {
      const alvo = ev.target.closest(INTERATIVO);
      const camada = camadaDe(ev.target);
      const x = Math.round(camada === 'tela' ? ev.pageX : ev.clientX); const y = Math.round(camada === 'tela' ? ev.pageY : ev.clientY);
      const t = Date.now();
      ultimos = ultimos.filter((u) => t - u.t < 700 && Math.abs(u.x - ev.clientX) < 30 && Math.abs(u.y - ev.clientY) < 30);
      ultimos.push({ t, x: ev.clientX, y: ev.clientY });
      const r = rotaDe();
      empurrar({ tipo: 'clique', ...r, vw: innerWidth, vh: innerHeight, dh: document.documentElement.scrollHeight, zoom: zoom(), x, y, camada,
        alvo: alvoDe(alvo || ev.target), rotulo: alvo ? rotuloDe(alvo) : null, morto: !alvo, raiva: ultimos.length >= 3 });
    } catch { /* nunca atrapalha o clique */ }
  }, true);

  // visitas: o tempo em cada tela (pausa com a aba escondida; no máximo 30 min)
  const fecharVisita = () => {
    if (!tela || pausada) return;
    const ms = Math.min(Date.now() - desde, 30 * 60 * 1000);
    if (ms >= 500) empurrar({ tipo: 'visita', ...tela, vw: innerWidth, vh: innerHeight, zoom: zoom(), ms });
  };
  const abrirVisita = () => { tela = rotaDe(); desde = Date.now(); pausada = false; };
  window.addEventListener('hashchange', () => { fecharVisita(); abrirVisita(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { fecharVisita(); pausada = true; enviar(true); } else { desde = Date.now(); pausada = false; }
  });
  window.addEventListener('pagehide', () => { fecharVisita(); pausada = true; enviar(true); });

  // erros que a pessoa vê: os avisos de erro e de atenção (toast) e os erros de JavaScript
  const erro = (msg) => {
    const r = rotaDe();
    empurrar({ tipo: 'erro', ...r, vw: innerWidth, vh: innerHeight, detalhe: String(msg || '').replace(/\s+/g, ' ').slice(0, 160) });
  };
  const embrulhar = () => {
    if (typeof window.toast === 'function' && !window.toast.__ux) {
      const orig = window.toast;
      window.toast = function (msg, tipo, ...resto) { if (tipo === 'warning' || tipo === 'danger') erro(msg); return orig.call(this, msg, tipo, ...resto); };
      window.toast.__ux = true;
    }
  };
  window.addEventListener('error', (ev) => { if (ev && ev.message) erro(`JS: ${ev.message}`); });

  // manda o lote (com keepalive para não perder ao sair da página)
  function enviar(saindo) {
    if (desligada || !fila.length) return;
    const token = typeof API !== 'undefined' && API ? API.token : null;
    if (!token) return;
    const lote = fila.splice(0, 200);
    fetch('/api/ux/eventos', { method: 'POST', keepalive: !!saindo, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ eventos: lote }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.desligada) { desligada = true; fila = []; try { sessionStorage.setItem('ux_desligada', '1'); } catch { /* sem sessionStorage */ } } })
      .catch(() => { /* sem rede: perde o lote, sem incomodar */ });
  }
  setInterval(() => enviar(false), 15000);

  return {
    rotaDe,
    iniciar() { embrulhar(); abrirVisita(); },
    erro,
    enviar,
    // trocou de versão (A | B) sem sair da tela: fecha a visita de uma e abre a da outra
    trocouVersao() { fecharVisita(); abrirVisita(); },
    get desligada() { return desligada; },
  };
})();
window.UxColeta = UxColeta;
