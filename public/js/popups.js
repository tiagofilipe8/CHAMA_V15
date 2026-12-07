// ---------------------------------------------------------------
// Pop-ups que abrem sozinhos (03/12/2026), um de cada vez, nesta ordem:
//   1. a pergunta do tutorial inicial (tutorialInicial.js), na primeira vez da pessoa no aparelho;
//   2. o aviso do teste do dia (TesteDoDia), uma vez por dia em cada aparelho enquanto houver um teste;
//   3. os pop-ups de avisos (Avisos) cadastrados pela equipe da ORCIM em Sistema > Configurar pop-up de avisos.
//   FilaPopups.por(fn, ordem): fn abre um pop-up e devolve uma promessa que termina quando ele fecha.
//   AvisoPopup.mostrar(aviso, { teste, locais }): o pop-up do aviso (também o "Testar pop-up" da configuração).
// ---------------------------------------------------------------
const FilaPopups = (() => {
  const fila = [];
  let rodando = false;
  let comeca = Date.now() + 900; // dá tempo da tela abrir
  async function rodar() {
    if (rodando) return;
    rodando = true;
    while (fila.length) {
      const espera = comeca - Date.now();
      if (espera > 0) await new Promise((r) => setTimeout(r, espera));
      // não abre por cima de um tutorial, de outra janela ou de uma prévia de pop-up
      while ((window.Tutorial && Tutorial.ativo()) || document.querySelector('.modal.show')) await new Promise((r) => setTimeout(r, 800));
      fila.sort((a, b) => a.ordem - b.ordem);
      const item = fila.shift();
      try { await item.fn(); } catch { /* segue a fila */ }
    }
    rodando = false;
  }
  return {
    por(fn, ordem = 5, chave = null) {
      if (chave && fila.some((x) => x.chave === chave)) return;
      fila.push({ fn, ordem, chave });
      rodar();
    },
    tem: (chave) => fila.some((x) => x.chave === chave),
  };
})();
window.FilaPopups = FilaPopups;

// ---------------------------------------------------------------
// Teste do dia: o mestre cria o teste (nome e datas) no Menu de feedback; enquanto ele durar, cada aparelho vê
//   este aviso uma vez por dia (localStorage "teste_popup_<id>_<dia>"), com o caminho para mandar feedback e o "?"
//   ao lado do menu para tirar dúvidas. Não aparece com o menu de feedback desligado nem na Visualização de cargos.
// ---------------------------------------------------------------
const TesteDoDia = (() => {
  let ultimaBusca = 0;
  const diaBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
  const nDias = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000) + 1;
  // "Rotas e pedidos · 03/12 a 10/12 · dia 2 de 8"
  function rotulo(t, hoje) {
    if (!t) return '';
    const total = nDias(t.inicio, t.fim);
    const dia = hoje ? nDias(t.inicio, hoje) : 0;
    return `${t.inicio === t.fim ? `hoje, ${diaBR(t.inicio)}` : `${diaBR(t.inicio)} a ${diaBR(t.fim)}`}${total > 1 && dia >= 1 && dia <= total ? ` · dia ${dia} de ${total}` : ''}`;
  }
  async function carregar(forcar) {
    if (!forcar && Date.now() - ultimaBusca < 30 * 60000 && window.TESTE_ATUAL
      && window.TESTE_ATUAL.hoje === new Date().toLocaleDateString('sv-SE')) return window.TESTE_ATUAL;
    ultimaBusca = Date.now();
    const antes = window.TESTE_ATUAL;
    try { window.TESTE_ATUAL = await API.get('/feedback/teste-atual'); } catch { window.TESTE_ATUAL = window.TESTE_ATUAL || null; }
    // (07/12/2026) o teste começou ou acabou com o sistema aberto: o menu de feedback aparece ou some na hora
    const marca = (x) => `${(x && x.atual && x.atual.id) || ''}/${(x && x.proximo && x.proximo.id) || ''}`;
    if (antes !== undefined && marca(antes) !== marca(window.TESTE_ATUAL) && typeof renderNav === 'function' && document.getElementById('side-nav')) {
      renderNav();
      if (typeof activeNav === 'function') activeNav();
      if (window.FeedbackNav) FeedbackNav.contar();
    }
    return window.TESTE_ATUAL;
  }
  function mostrar(t, hoje) {
    return new Promise((fim) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.tabIndex = -1;
      m.setAttribute('aria-labelledby', 'tdd-tit');
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered" style="max-width: 440px"><div class="modal-content tut-boas tdd">
        <div class="modal-body">
          <div class="tut-boas-ic tdd-ic" aria-hidden="true"><i class="bi bi-clipboard-check"></i></div>
          <h5 id="tdd-tit">Hoje tem teste do sistema</h5>
          <p class="tdd-nome"><b>${esc(t.nome)}</b><br><small>${esc(rotulo(t, hoje))}</small></p>
          ${t.descricao ? `<p class="tdd-desc">${esc(t.descricao)}</p>` : ''}
          <p>Use o sistema normalmente e conte o que achou no <b>Menu de feedback</b>: uma dúvida, algo que não funcionou ou uma ideia.
            Ficou com dúvida de como usar alguma tela? Clique no <i class="bi bi-question-circle"></i> ao lado de cada menu.</p>
          <div class="d-grid gap-2">
            <button type="button" class="btn btn-primary" data-r="feedback"><i class="bi bi-megaphone"></i> Mandar um feedback</button>
            <button type="button" class="btn btn-outline-secondary" data-r="ok">Entendi</button>
          </div>
        </div></div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m, { backdrop: 'static', keyboard: true });
      let resp = 'ok';
      m.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) { resp = b.dataset.r; modal.hide(); } });
      m.addEventListener('shown.bs.modal', () => m.querySelector('[data-r="feedback"]').focus());
      m.addEventListener('hidden.bs.modal', () => {
        m.remove();
        if (resp === 'feedback') location.hash = '#/feedback';
        else {
          // mostra onde fica o "?" do Menu de feedback
          const q = document.querySelector('#nav-feedback + .nav-ajuda');
          if (q) { q.classList.add('tut-aqui-ajuda'); setTimeout(() => q.classList.remove('tut-aqui-ajuda'), 4000); }
        }
        fim();
      });
      modal.show();
    });
  }
  async function talvez() {
    const u = API.user || {};
    if (!u.id || u.preview || API.inPreview || window.FEEDBACK_LIGADO === false) return;
    const d = await carregar();
    if (!d || !d.atual) return;
    const chave = `teste_popup_${d.atual.id}_${d.hoje}`;
    try { if (localStorage.getItem(chave)) return; } catch { return; }
    FilaPopups.por(async () => {
      try { if (localStorage.getItem(chave)) return; localStorage.setItem(chave, '1'); } catch { return; }
      await mostrar(d.atual, d.hoje);
    }, 2, chave);
  }
  return { talvez, carregar, rotulo, mostrar };
})();
window.TesteDoDia = TesteDoDia;

// ---------------------------------------------------------------
// O pop-up de um aviso. Trava: o botão Fechar só libera depois de X segundos (com a contagem). Votação: joinha.
//   Anexos: a foto aparece pequena (não conta); "Baixar" baixa e conta no relatório. teste: não registra nada.
// ---------------------------------------------------------------
const AvisoPopup = (() => {
  const urlAnexo = (an, { baixar, teste } = {}) => `/api/avisos/anexos/${an.id}?token=${encodeURIComponent(API.token || '')}${baixar ? '&baixar=1' : ''}${teste ? '&teste=1' : ''}`;
  const tamanho = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
  const ehImagem = (an) => /^image\//.test(an.mime || an.type || '');
  // o texto da mensagem: quebras de linha e links clicáveis (só http e https)
  const texto = (t) => esc(t || '').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\n/g, '<br>');

  function mostrar(a, { teste = false, locais = [] } = {}) {
    return new Promise((fim) => {
      const anexos = [...(a.anexos || []), ...locais.map((f, i) => ({ id: `local-${i}`, nome: f.name, mime: f.type, tamanho: f.size, local: f }))];
      const trava = Math.max(0, Number(a.trava_segundos) || 0);
      const m = document.createElement('div');
      m.className = 'modal fade aviso-modal';
      m.tabIndex = -1;
      m.setAttribute('aria-labelledby', 'aviso-tit');
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable"><div class="modal-content">
        <div class="modal-header">
          <span class="aviso-ic" aria-hidden="true"><i class="bi bi-megaphone-fill"></i></span>
          <div class="aviso-cab-tx"><h5 class="modal-title" id="aviso-tit">${esc(a.titulo || 'Aviso')}</h5>
            ${teste ? '<span class="tg tg-violet">teste: nada é registrado</span>' : ''}</div>
          <button type="button" class="btn-close ${trava ? 'd-none' : ''}" data-fechar aria-label="Fechar"></button>
        </div>
        <div class="modal-body">
          ${a.mensagem ? `<div class="aviso-tx">${texto(a.mensagem)}</div>` : ''}
          ${anexos.length ? `<div class="aviso-anexos">${anexos.map((an) => `
            <div class="aviso-anexo ${ehImagem(an) ? 'foto' : 'pdf'}" data-anexo="${esc(an.id)}">
              ${ehImagem(an) ? '<div class="aviso-foto"><span class="spinner-border spinner-border-sm text-muted"></span></div>' : '<i class="bi bi-file-earmark-pdf aviso-pdf-ic"></i>'}
              <div class="aviso-anexo-tx"><b>${esc(an.nome)}</b><small>${esc(tamanho(an.tamanho))}</small></div>
              <a class="btn btn-sm btn-outline-primary" data-baixar="${esc(an.id)}" ${an.local ? `download="${esc(an.nome)}"` : ''}
                href="${an.local ? '#' : urlAnexo(an, { baixar: true, teste })}" rel="noopener"><i class="bi bi-download"></i> Baixar</a>
            </div>`).join('')}</div>` : ''}
          ${a.votacao ? `<div class="aviso-voto" role="group" aria-label="O que você achou?">
            <span>O que você achou?</span>
            <button type="button" class="btn btn-outline-success" data-voto="1" aria-pressed="${a.meu_voto === 1}"><i class="bi bi-hand-thumbs-up"></i></button>
            <button type="button" class="btn btn-outline-danger" data-voto="-1" aria-pressed="${a.meu_voto === -1}"><i class="bi bi-hand-thumbs-down"></i></button>
          </div>` : ''}
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-fechar ${trava ? 'disabled' : ''}>${trava ? `Fechar em <b data-conta>${trava}</b> s` : 'Fechar'}</button>
        </div></div></div>`;
      document.body.appendChild(m);
      // Esc e o X só fecham depois da trava (o hide é barrado enquanto isso)
      const modal = new bootstrap.Modal(m, { backdrop: 'static', keyboard: true });
      const abriuEm = Date.now();
      let liberado = !trava;
      const urls = [];

      // as fotos: pequenas, carregadas com o login (não contam como download)
      anexos.filter(ehImagem).forEach(async (an) => {
        const box = m.querySelector(`[data-anexo="${CSS.escape(String(an.id))}"] .aviso-foto`);
        try {
          let blob = an.local;
          if (!blob) blob = await (await fetch(urlAnexo(an, { teste: true }))).blob();
          const u = URL.createObjectURL(blob); urls.push(u);
          box.innerHTML = `<img src="${u}" alt="${esc(an.nome)}">`;
        } catch { box.innerHTML = '<i class="bi bi-image text-muted"></i>'; }
      });
      // arquivo ainda não salvo (no "Testar" da configuração): baixa direto do computador
      m.querySelectorAll('[data-baixar]').forEach((b) => {
        const an = anexos.find((x) => String(x.id) === b.dataset.baixar);
        if (an && an.local) { const u = URL.createObjectURL(an.local); urls.push(u); b.href = u; }
      });

      // trava: a contagem até poder fechar
      if (trava) {
        const conta = m.querySelector('[data-conta]');
        const relogio = setInterval(() => {
          const falta = trava - Math.floor((Date.now() - abriuEm) / 1000);
          if (falta > 0) { conta.textContent = falta; return; }
          clearInterval(relogio);
          liberado = true;
          const bt = m.querySelector('.modal-footer [data-fechar]');
          bt.disabled = false; bt.textContent = 'Fechar';
          m.querySelector('.btn-close').classList.remove('d-none');
        }, 250);
        m.addEventListener('hidden.bs.modal', () => clearInterval(relogio));
      }
      m.addEventListener('hide.bs.modal', (e) => { if (!liberado) e.preventDefault(); });
      m.addEventListener('click', async (e) => {
        if (e.target.closest('[data-fechar]') && liberado) { modal.hide(); return; }
        const v = e.target.closest('[data-voto]');
        if (v) {
          const voto = Number(v.dataset.voto);
          m.querySelectorAll('[data-voto]').forEach((x) => x.setAttribute('aria-pressed', String(x === v)));
          if (!teste) {
            try { await API.post(`/avisos/${a.id}/voto`, { voto }); toast(voto === 1 ? 'Obrigado pelo joinha!' : 'Voto registrado.', 'success'); } catch (err) { showError(err); }
          } else toast('Teste: o voto não é registrado.', 'info');
        }
      });
      m.addEventListener('shown.bs.modal', () => {
        if (!teste) API.post(`/avisos/${a.id}/evento`, { acao: 'exibido' }).catch(() => {});
      });
      m.addEventListener('hidden.bs.modal', () => {
        if (!teste) API.post(`/avisos/${a.id}/evento`, { acao: 'fechado', segundos: Math.round((Date.now() - abriuEm) / 1000) }).catch(() => {});
        urls.forEach((u) => URL.revokeObjectURL(u));
        m.remove();
        fim();
      });
      modal.show();
    });
  }
  return { mostrar, urlAnexo };
})();
window.AvisoPopup = AvisoPopup;

// os avisos que a pessoa ainda não viu hoje (ou neste período): no login, a cada minuto e na hora em que publicam
const Avisos = (() => {
  const naFila = new Set();
  let buscando = false;
  async function verificar() {
    const u = API.user || {};
    if (!u.id || buscando) return;
    buscando = true;
    try {
      const { itens } = await API.get('/avisos/pendentes');
      itens.forEach((a) => {
        const chave = `aviso_${a.id}_${a.periodo}`;
        if (naFila.has(chave)) return;
        naFila.add(chave);
        FilaPopups.por(() => AvisoPopup.mostrar(a), 3, chave);
      });
    } catch { /* tenta de novo na próxima */ }
    buscando = false;
  }
  return { verificar };
})();
window.Avisos = Avisos;
