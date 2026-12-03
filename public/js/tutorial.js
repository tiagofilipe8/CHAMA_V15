// ---------------------------------------------------------------
// Tutorial guiado: mostra, na própria tela, onde fica cada coisa de um processo, passo a passo.
//   Cada passo pode ir para uma tela (ir), destacar uma parte dela (alvo) e explicar (titulo, texto).
//   Só aponta e explica: não clica em nada que mude o sistema. Próximo / Voltar / Sair (Esc e as setas).
//   passo: { ir: '#/rotas' | () => '#/rotas/12', alvo: '#ro-corpo' | ['#a', '.b'] (o primeiro que estiver na tela),
//            titulo, texto (pode ter <b>), antes: () => {...} (abrir uma aba, um acordeão), falta: 'texto se o alvo não estiver na tela' }
//   (03/12/2026) ir pode ser assíncrono (ex.: procura um chamado de verdade e, se não tiver, liga o exemplo de mentira
//   do exemplo.js); o balão avisa quando a tela mostra o exemplo. Ao sair, dispara "tutorial:fim" (o exemplo some).
// ---------------------------------------------------------------
const Tutorial = (() => {
  let st = null; // { nome, passos, i, ver, fundo, furo, balao, alvo, faltou }
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const achar = (sel) => [].concat(sel || []).map((s) => [...document.querySelectorAll(s)].find(visivel)).find(Boolean) || null;
  // espera o alvo. Com mais de um (o principal e os de reserva), dá até 1,5 s para o principal aparecer
  //   (a lista carrega depois da tela) antes de aceitar a reserva
  async function esperarAlvo(sel, ms) {
    const fim = Date.now() + ms;
    const lista = [].concat(sel || []);
    if (lista.length > 1) {
      const fimPrincipal = Date.now() + Math.min(1500, ms);
      let el = achar(lista[0]);
      while (!el && Date.now() < fimPrincipal) { await dorme(150); el = achar(lista[0]); }
      if (el) return el;
    }
    let el = achar(sel);
    while (!el && Date.now() < fim) { await dorme(150); el = achar(sel); }
    return el;
  }
  const semQuery = (h) => String(h || '').split('?')[0];

  function montar() {
    st.fundo = document.createElement('div'); st.fundo.className = 'tut-fundo';
    st.furo = document.createElement('div'); st.furo.className = 'tut-furo';
    st.balao = document.createElement('div'); st.balao.className = 'tut-balao';
    st.balao.setAttribute('role', 'dialog'); st.balao.setAttribute('aria-modal', 'false'); st.balao.setAttribute('aria-live', 'polite');
    document.body.append(st.fundo, st.furo, st.balao);
    st.balao.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tut]');
      if (!b || !st) return;
      if (b.dataset.tut === 'sair') sair();
      else if (b.dataset.tut === 'voltar') passo(st.i - 1);
      else if (st.i + 1 < st.passos.length) passo(st.i + 1);
      else sair(true);
    });
    document.addEventListener('keydown', teclas, true);
    window.addEventListener('resize', posicionar);
    window.addEventListener('scroll', posicionar, true);
  }
  function teclas(e) {
    if (!st) return;
    const digitando = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '');
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); sair(); } else if (e.key === 'ArrowRight' && !digitando) { e.preventDefault(); st.balao.querySelector('[data-tut="proximo"]')?.click(); } else if (e.key === 'ArrowLeft' && !digitando && st.i > 0) { e.preventDefault(); passo(st.i - 1); }
  }

  async function passo(i) {
    if (!st || i < 0 || i >= st.passos.length) return;
    st.ver = (st.ver || 0) + 1;
    const ver = st.ver;
    st.i = i;
    const p = st.passos[i];
    st.balao.classList.add('carregando');
    let destino = null;
    try { destino = typeof p.ir === 'function' ? await p.ir() : p.ir; } catch { destino = null; }
    if (!st || st.ver !== ver) return;
    if (destino && semQuery(location.hash) !== semQuery(destino)) { location.hash = destino; await dorme(600); }
    if (!st || st.ver !== ver) return;
    if (p.antes) { try { await p.antes(); } catch { /* segue sem */ } await dorme(300); }
    const alvo = p.alvo ? await esperarAlvo(p.alvo, destino ? 7000 : 2500) : null;
    if (!st || st.ver !== ver) return;
    st.alvo = alvo;
    st.faltou = !!p.alvo && !alvo;
    st.qual = alvo ? [].concat(p.alvo).findIndex((s) => [...document.querySelectorAll(s)].some(visivel)) : -1; // qual seletor achou (para conferir)
    if (alvo) alvo.scrollIntoView({ block: 'center', inline: 'nearest' });
    const n = st.passos.length;
    st.balao.innerHTML = `<div class="tut-topo"><span class="tut-nome"><i class="bi bi-signpost-2"></i> ${esc(st.nome)}</span>
        <span class="tut-conta">${i + 1} de ${n}</span>
        <button type="button" class="tut-x" data-tut="sair" aria-label="Sair do tutorial"><i class="bi bi-x-lg"></i></button></div>
      <b class="tut-tit">${esc(p.titulo || '')}</b>
      ${p.texto ? `<div class="tut-tx">${p.texto}</div>` : ''}
      ${window.Exemplo && Exemplo.ativo() && /90000000\d|EXEMPLO|Exemplo do tutorial|ORC-EX0/.test(`${location.hash} ${(document.getElementById('view') || {}).textContent || ''} ${(document.querySelector('.ij') || {}).textContent || ''}`) ? '<p class="tut-exemplo"><i class="bi bi-magic"></i> Exemplo de mentira, só na sua tela: nada do que aparece aqui é salvo.</p>' : ''}
      ${st.faltou ? `<p class="tut-falta"><i class="bi bi-info-circle"></i> ${esc(p.falta || 'Essa parte aparece quando tiver o que mostrar (por exemplo, um chamado ou um item).')}</p>` : ''}
      <div class="tut-bts">${i > 0 ? '<button type="button" class="btn btn-sm btn-outline-secondary" data-tut="voltar"><i class="bi bi-arrow-left"></i> Voltar</button>' : '<span></span>'}
        <span class="tut-pontos" aria-hidden="true">${st.passos.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'ok' : ''}"></i>`).join('')}</span>
        <button type="button" class="btn btn-sm btn-primary" data-tut="proximo">${i + 1 < n ? 'Próximo <i class="bi bi-arrow-right"></i>' : '<i class="bi bi-check2"></i> Concluir'}</button></div>`;
    st.balao.setAttribute('aria-label', `${st.nome}: passo ${i + 1} de ${n}`);
    st.balao.classList.remove('carregando');
    posicionar();
    setTimeout(posicionar, 400); // depois da rolagem até o alvo
    st.balao.querySelector('[data-tut="proximo"]').focus({ preventScroll: true });
  }

  // o destaque em volta do alvo e o balão perto dele (embaixo, em cima, do lado); sem alvo, o balão no meio
  function posicionar() {
    if (!st) return;
    const { furo, balao, fundo, alvo } = st;
    const W = window.innerWidth; const H = window.innerHeight; const m = 12;
    const celular = W < 768;
    balao.classList.toggle('tut-celular', celular);
    if (alvo && visivel(alvo)) {
      const r = alvo.getBoundingClientRect(); const pad = 6;
      Object.assign(furo.style, { display: 'block', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      fundo.style.display = 'none';
      if (celular) { balao.style.left = ''; balao.style.top = ''; return; }
      const bw = balao.offsetWidth; const bh = balao.offsetHeight;
      let x = r.left; let y;
      if (r.bottom + m + bh < H) y = r.bottom + m;
      else if (r.top - m - bh > 0) y = r.top - m - bh;
      else if (r.right + m + bw < W) { x = r.right + m; y = r.top; } else if (r.left - m - bw > 0) { x = r.left - m - bw; y = r.top; } else { x = (W - bw) / 2; y = H - bh - m; }
      balao.style.left = `${Math.round(Math.max(m, Math.min(x, W - bw - m)))}px`;
      balao.style.top = `${Math.round(Math.max(m, Math.min(y, H - bh - m)))}px`;
    } else {
      furo.style.display = 'none';
      fundo.style.display = 'block';
      if (celular) { balao.style.left = ''; balao.style.top = ''; return; }
      balao.style.left = `${Math.round((W - balao.offsetWidth) / 2)}px`;
      balao.style.top = `${Math.round((H - balao.offsetHeight) / 2)}px`;
    }
  }

  function sair(concluiu) {
    if (!st) return;
    const nome = st.nome;
    st.fundo.remove(); st.furo.remove(); st.balao.remove();
    document.removeEventListener('keydown', teclas, true);
    window.removeEventListener('resize', posicionar);
    window.removeEventListener('scroll', posicionar, true);
    st = null;
    window.dispatchEvent(new Event('tutorial:fim'));
    if (concluiu) toast(`Pronto: ${nome}.`, 'success');
  }
  function rodar(nome, passos) {
    sair();
    st = { nome: nome || 'Passo a passo', passos, i: 0 };
    montar();
    passo(0);
  }
  return { rodar, sair, ativo: () => !!st, estado: () => (st ? { i: st.i, n: st.passos.length, faltou: st.faltou, alvo: !!st.alvo, qual: st.qual, pronto: !st.balao.classList.contains('carregando') } : null) };
})();
window.Tutorial = Tutorial;
