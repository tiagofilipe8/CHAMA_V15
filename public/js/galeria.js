// Galeria de imagens (09/12/2026): as fotos de um chamado em quadradinhos (miniaturas numa faixa que rola de lado, como
//   um carrossel) e, ao clicar, a foto grande numa janela com setas, contador, faixa de miniaturas embaixo, teclado
//   (← →) e deslizar o dedo no celular. Usada nos Anexos do chamado e no Abrir chamado (as fotos escolhidas antes de enviar).
//   itens: [{ src (a imagem para mostrar), href? (baixar), nome, info?, id? }]
//   (09/12/2026) opts.dentroDe: abre como camada dentro dessa janela (ex.: o pop-up de avisos), sem outra janela por cima
const Galeria = (() => {
  // os quadradinhos; cada um é um botão com data-gal="índice"; remover: um "x" no canto (data-gal-x="índice")
  function miniaturas(itens, { remover = false, rotulo = 'Fotos' } = {}) {
    if (!itens.length) return '';
    return `<div class="gal-faixa" role="list" aria-label="${esc(rotulo)}">
      ${itens.map((it, i) => `<div class="gal-mini" role="listitem">
        <button type="button" class="gal-mini-bt" data-gal="${i}" title="${esc(it.nome || 'Foto')}" aria-label="Ver ${esc(it.nome || 'a foto')} (${i + 1} de ${itens.length})">
          <img src="${esc(it.src)}" alt="" loading="lazy" decoding="async">
        </button>
        ${remover ? `<button type="button" class="gal-mini-x" data-gal-x="${i}" title="Tirar esta foto" aria-label="Tirar ${esc(it.nome || 'a foto')}"><i class="bi bi-x-lg"></i></button>` : ''}
      </div>`).join('')}
    </div>`;
  }

  // a foto grande; opts: aoRemover(item), dentroDe (elemento: abre como camada dentro dele)
  function abrir(itens, inicio = 0, opts = {}) {
    if (!itens.length) return;
    document.getElementById('gal-modal')?.remove();
    let i = Math.min(Math.max(0, inicio), itens.length - 1);
    const camada = !!opts.dentroDe;
    const m = document.createElement('div');
    if (camada) {
      m.className = 'gal-sobre'; m.id = 'gal-modal'; m.tabIndex = -1;
      m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    } else {
      m.className = 'modal fade gal-modal'; m.id = 'gal-modal'; m.tabIndex = -1;
    }
    m.setAttribute('aria-label', 'Fotos');
    m.innerHTML = `<div class="${camada ? 'gal-caixa' : 'modal-dialog modal-dialog-centered modal-xl'}"><div class="${camada ? 'gal-caixa-in' : 'modal-content'}">
      <div class="gal-topo">
        <span class="gal-cont" id="gal-cont"></span>
        <span class="gal-nome" id="gal-nome"></span>
        <span class="gal-acoes">
          <a class="btn btn-sm btn-light" id="gal-abrir" target="_blank" rel="noopener" title="Abrir em outra aba"><i class="bi bi-box-arrow-up-right"></i></a>
          <a class="btn btn-sm btn-light" id="gal-baixar" title="Baixar"><i class="bi bi-download"></i></a>
          ${opts.aoRemover ? '<button type="button" class="btn btn-sm btn-light text-danger" id="gal-remover" title="Excluir foto" aria-label="Excluir foto"><i class="bi bi-trash"></i></button>' : ''}
          <button type="button" class="btn btn-sm btn-light" ${camada ? 'data-gal-fechar' : 'data-bs-dismiss="modal"'} ${opts.minimizar ? 'title="Minimizar" aria-label="Minimizar a foto"' : 'aria-label="Fechar"'}><i class="bi ${opts.minimizar ? 'bi-fullscreen-exit' : 'bi-x-lg'}"></i></button>
        </span>
      </div>
      <div class="gal-palco">
        <button type="button" class="gal-seta gal-ant" id="gal-ant" aria-label="Foto anterior"><i class="bi bi-chevron-left"></i></button>
        <img id="gal-img" alt="">
        <button type="button" class="gal-seta gal-prox" id="gal-prox" aria-label="Próxima foto"><i class="bi bi-chevron-right"></i></button>
      </div>
      <div class="gal-info" id="gal-info"></div>
      ${itens.length > 1 ? `<div class="gal-tira" id="gal-tira">${itens.map((it, k) => `<button type="button" class="gal-tira-bt" data-k="${k}" aria-label="Foto ${k + 1}"><img src="${esc(it.src)}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>` : ''}
    </div></div>`;
    (camada ? opts.dentroDe : document.body).appendChild(m);
    const $ = (s) => m.querySelector(s);
    function mostrar() {
      const it = itens[i];
      $('#gal-img').src = it.src; $('#gal-img').alt = it.nome || 'Foto';
      $('#gal-cont').textContent = itens.length > 1 ? `${i + 1} de ${itens.length}` : '';
      $('#gal-nome').textContent = it.nome || '';
      $('#gal-info').textContent = it.info || '';
      $('#gal-info').hidden = !it.info;
      const href = it.href || it.src;
      $('#gal-abrir').href = it.src;
      $('#gal-baixar').href = href; $('#gal-baixar').setAttribute('download', it.nome || 'foto');
      $('#gal-ant').hidden = $('#gal-prox').hidden = itens.length < 2;
      m.querySelectorAll('.gal-tira-bt').forEach((b) => { const on = Number(b.dataset.k) === i; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'true' : 'false'); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); });
    }
    const ir = (d) => { i = (i + d + itens.length) % itens.length; mostrar(); };
    $('#gal-ant').addEventListener('click', () => ir(-1));
    $('#gal-prox').addEventListener('click', () => ir(1));
    m.querySelectorAll('.gal-tira-bt').forEach((b) => b.addEventListener('click', () => { i = Number(b.dataset.k); mostrar(); }));
    m.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') ir(-1); else if (e.key === 'ArrowRight') ir(1); });
    // deslizar o dedo para o lado troca a foto
    let x0 = null;
    $('.gal-palco').addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    $('.gal-palco').addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) ir(dx < 0 ? 1 : -1); });
    // camada: fecha no X, no Esc (sem fechar a janela de baixo) e clicando fora da foto
    if (camada) {
      const fechar = () => m.remove();
      $('[data-gal-fechar]').addEventListener('click', fechar);
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); } });
      m.addEventListener('click', (e) => { if (e.target === m) fechar(); });
      $('#gal-remover')?.addEventListener('click', async () => { const it = itens[i]; fechar(); await opts.aoRemover(it); });
      mostrar();
      m.focus();
      return;
    }
    const modal = new bootstrap.Modal(m);
    $('#gal-remover')?.addEventListener('click', async () => {
      const it = itens[i];
      modal.hide();
      await opts.aoRemover(it);
    });
    m.addEventListener('hidden.bs.modal', () => m.remove());
    mostrar();
    modal.show();
  }

  // liga os quadradinhos de um container: clique abre a janela; o "x" chama aoTirar(índice)
  function ligar(container, itens, opts = {}) {
    if (!container) return;
    container.querySelectorAll('[data-gal]').forEach((b) => b.addEventListener('click', () => abrir(itens, Number(b.dataset.gal), opts)));
    container.querySelectorAll('[data-gal-x]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); if (opts.aoTirar) opts.aoTirar(Number(b.dataset.galX)); }));
  }

  return { miniaturas, abrir, ligar };
})();
window.Galeria = Galeria;
