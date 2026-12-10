// ---------------------------------------------------------------
// Arrastar e soltar com o dedo (celular e tablet)
//   Segure o item ~0,35 s (vibra de leve), arraste e solte. Perto da borda a tela rola sozinha.
//   Usa os mesmos eventos de arrastar do computador (dragstart, dragover, drop, dragend): as telas que já
//   arrastam com o mouse (Inventário, Pedidos e Manutenção do modo jogo) funcionam no toque sem mudar nada.
//   Toque rápido continua sendo clique; arrastar sem segurar continua rolando a tela.
// ---------------------------------------------------------------
(function arrastarComODedo() {
  if (!('ontouchstart' in window) || typeof DataTransfer === 'undefined' || typeof DragEvent === 'undefined') return;
  const ESPERA = 350; // ms segurando para pegar o item
  const TOLERA = 10; // px que o dedo pode andar antes de virar rolagem
  let toque = null; // { el, x, y, timer, ativo, dt, fantasma, dx, dy, sob, aceito }

  const evento = (tipo, alvo, x, y, rel) => {
    let ev;
    try {
      ev = new DragEvent(tipo, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: toque.dt, relatedTarget: rel || null });
    } catch { return null; }
    alvo.dispatchEvent(ev);
    return ev;
  };
  const limpar = () => {
    if (!toque) return;
    clearTimeout(toque.timer);
    if (toque.fantasma) toque.fantasma.remove();
    toque.el.classList.remove('toque-pegando', 'toque-segurando');
    toque = null;
  };

  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { limpar(); return; }
    const el = e.target.closest && e.target.closest('[draggable="true"]');
    if (!el) return;
    const t = e.touches[0];
    toque = { el, x: t.clientX, y: t.clientY, ativo: false };
    toque.timer = setTimeout(comecar, ESPERA);
  }, { passive: true });

  function comecar() {
    if (!toque) return;
    toque.dt = new DataTransfer();
    const ev = evento('dragstart', toque.el, toque.x, toque.y);
    if (!ev || ev.defaultPrevented) { limpar(); return; }
    toque.ativo = true;
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch { /* sem vibração */ } }
    const r = toque.el.getBoundingClientRect();
    const f = toque.el.cloneNode(true);
    f.removeAttribute('id');
    f.classList.remove('sel', 'ig-pegando');
    f.classList.add('toque-fantasma');
    f.style.width = `${r.width}px`; f.style.height = `${r.height}px`;
    toque.dx = toque.x - r.left; toque.dy = toque.y - r.top;
    document.body.appendChild(f);
    toque.fantasma = f;
    toque.el.classList.add('toque-segurando');
    mover(toque.x, toque.y);
  }

  function mover(x, y) {
    toque.x = x; toque.y = y;
    toque.fantasma.style.transform = `translate(${x - toque.dx}px, ${y - toque.dy}px) scale(1.08)`;
    const sob = document.elementFromPoint(x, y);
    if (sob !== toque.sob) {
      if (toque.sob) evento('dragleave', toque.sob, x, y, sob);
      if (sob) evento('dragenter', sob, x, y, toque.sob);
      toque.sob = sob;
    }
    toque.aceito = false;
    if (sob) { const ev = evento('dragover', sob, x, y); toque.aceito = !!(ev && ev.defaultPrevented); }
    // perto da borda de cima ou de baixo (acima da barra de abas), a tela rola
    const borda = 70; const baixo = innerHeight - (document.body.classList.contains('tem-abas') ? 70 : 0);
    if (y < borda) window.scrollBy(0, -14);
    else if (y > baixo - borda) window.scrollBy(0, 14);
  }

  document.addEventListener('touchmove', (e) => {
    if (!toque) return;
    const t = e.touches[0];
    if (!toque.ativo) {
      // andou antes de pegar: é rolagem, não arrasto
      if (Math.hypot(t.clientX - toque.x, t.clientY - toque.y) > TOLERA) limpar();
      return;
    }
    e.preventDefault(); // não rola a tela enquanto arrasta
    mover(t.clientX, t.clientY);
  }, { passive: false });

  const fim = (e, cancelou) => {
    if (!toque) return;
    if (toque.ativo) {
      if (e.cancelable) e.preventDefault(); // sem o "clique" depois de soltar
      const sob = toque.sob;
      if (!cancelou && sob && toque.aceito) evento('drop', sob, toque.x, toque.y);
      else if (sob) evento('dragleave', sob, toque.x, toque.y);
      evento('dragend', toque.el, toque.x, toque.y);
      const segura = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', segura, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', segura, { capture: true }), 450);
    }
    limpar();
  };
  document.addEventListener('touchend', (e) => fim(e, false), { passive: false });
  document.addEventListener('touchcancel', (e) => fim(e, true), { passive: false });
  // toque longo em cima do item não abre o menu do navegador
  document.addEventListener('contextmenu', (e) => { if (toque || (e.target.closest && e.target.closest('[draggable="true"]'))) e.preventDefault(); });
  // se o navegador já arrasta sozinho com o dedo, deixa com ele
  document.addEventListener('dragstart', (e) => { if (e.isTrusted && toque && !toque.ativo) limpar(); }, true);
}());
