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
// (14/12/2026) Primeiro acesso: quem tem conta própria (não é a conta do local nem a do setor) confere o e-mail e o
//   WhatsApp da conta, antes dos outros pop-ups. Aparece até a pessoa salvar; "Agora não" deixa para a próxima vez que
//   ela entrar no sistema. Depois, os dados mudam em Minha conta.
// ---------------------------------------------------------------
const ConferirDados = (() => {
  const CHAVE = 'dados_agora_nao';
  function talvez() {
    const u = API.user;
    if (!u || u.dados_conferidos || u.preview || !Roles.ehContaPessoal(u)) return;
    if (/^#\/perfil/.test(location.hash)) return; // já está em Minha conta, onde os mesmos campos aparecem
    try { if (sessionStorage.getItem(CHAVE)) return; } catch { /* sem guardar */ }
    FilaPopups.por(abrir, 0, 'conferir_dados');
  }
  function abrir() {
    return new Promise((fim) => {
      const u = API.user || {};
      const primeiro = String(u.name || '').trim().split(/\s+/)[0] || '';
      const box = document.createElement('div');
      box.innerHTML = `<div class="modal fade" id="modal-dados" tabindex="-1" aria-labelledby="md-tit">
        <div class="modal-dialog modal-dialog-centered"><div class="modal-content">
          <div class="modal-header"><h5 class="modal-title" id="md-tit"><i class="bi bi-person-check me-2"></i>Confira seus dados</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
          <div class="modal-body">
            <p class="mb-3">${primeiro ? `Olá, ${esc(primeiro)}! ` : ''}A TI usa estes dados para falar com você sobre os seus chamados.
              O WhatsApp já vem preenchido quando você abre um chamado.</p>
            <div class="mb-2 small"><span class="text-muted">Nome:</span> <b>${esc(u.name || '')}</b>
              <div class="form-text mt-0">É o nome do seu cadastro. Para mudar, fale com o administrador.</div></div>
            <div class="mb-2"><label class="form-label small mb-1" for="md-email">E-mail</label>
              <input type="email" class="form-control" id="md-email" maxlength="160" autocomplete="email" placeholder="nome@empresa.com.br" value="${esc(u.email || '')}"></div>
            <div class="mb-1"><label class="form-label small mb-1" for="md-zap">WhatsApp com DDD</label>
              <input type="tel" class="form-control" id="md-zap" inputmode="numeric" maxlength="16" autocomplete="tel-national" placeholder="(31) 98765-4321" value="${esc(u.phone || '')}"></div>
            <div class="form-text">Dá para mudar depois em Minha conta (clique no seu nome, no pé do menu).</div>
            <div class="text-danger small mt-2 d-none" id="md-erro" role="alert"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline-secondary" id="md-depois">Agora não</button>
            <button type="button" class="btn btn-primary" id="md-salvar"><i class="bi bi-check-lg me-1"></i>Salvar</button>
          </div>
        </div></div></div>`;
      document.body.appendChild(box);
      const m = box.querySelector('#modal-dados');
      const modal = new bootstrap.Modal(m);
      const zap = m.querySelector('#md-zap');
      zap.addEventListener('input', (e) => { if (!/^delete/.test(e.inputType || '')) zap.value = fmtWhatsapp(zap.value); });
      zap.addEventListener('blur', () => { zap.value = fmtWhatsapp(zap.value); });
      let salvou = false;
      m.querySelector('#md-depois').addEventListener('click', () => modal.hide());
      m.querySelector('#md-salvar').addEventListener('click', async () => {
        const erro = m.querySelector('#md-erro');
        erro.classList.add('d-none');
        try {
          const r = await API.patch('/auth/me', { email: m.querySelector('#md-email').value.trim(), phone: zap.value, conferido: true });
          API.user = Object.assign(API.user || {}, r.user);
          salvou = true;
          modal.hide();
          toast('Seus dados foram salvos.', 'success');
        } catch (e) { erro.textContent = (e && e.message) || 'Não deu para salvar. Tente de novo.'; erro.classList.remove('d-none'); }
      });
      m.addEventListener('hidden.bs.modal', () => {
        if (!salvou) { try { sessionStorage.setItem(CHAVE, '1'); } catch { /* sem guardar */ } }
        box.remove();
        fim();
      });
      modal.show();
    });
  }
  return { talvez };
})();
window.ConferirDados = ConferirDados;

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
//   (09/12/2026) A foto aparece contida na largura do pop-up (nunca mais larga). Clicar nela, ou no botão de maximizar,
//   mostra a foto inteira ali mesmo (Galeria, como camada dentro do pop-up), com setas e "Baixar" (que conta no
//   relatório); clicar fora, ou no botão de minimizar, volta. PDF continua na lista com "Baixar".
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
          ${anexos.some(ehImagem) ? `<div class="aviso-fotos" data-aviso-fotos>${anexos.filter(ehImagem).map(() => '<div class="aviso-fig aviso-fig-carregando"><span class="spinner-border spinner-border-sm text-muted"></span></div>').join('')}</div>` : ''}
          ${anexos.some((an) => !ehImagem(an)) ? `<div class="aviso-anexos">${anexos.filter((an) => !ehImagem(an)).map((an) => `
            <div class="aviso-anexo pdf" data-anexo="${esc(an.id)}">
              <i class="bi bi-file-earmark-pdf aviso-pdf-ic"></i>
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

      // as fotos: carregadas com o login (ver não conta como download); em quadradinhos que abrem grandes ali mesmo
      (async () => {
        const fotos = anexos.filter(ehImagem);
        if (!fotos.length) return;
        const itens = await Promise.all(fotos.map(async (an) => {
          try {
            let blob = an.local;
            if (!blob) blob = await (await fetch(urlAnexo(an, { teste: true }))).blob();
            const u = URL.createObjectURL(blob); urls.push(u);
            return { src: u, href: an.local ? u : urlAnexo(an, { baixar: true, teste }), nome: an.nome, info: tamanho(an.tamanho) };
          } catch { return null; }
        }));
        const ok = itens.filter(Boolean);
        const box = m.querySelector('[data-aviso-fotos]');
        if (!box) return;
        box.innerHTML = ok.length ? ok.map((it, k) => `<figure class="aviso-fig">
            <button type="button" class="aviso-fig-bt" data-gal="${k}" aria-label="Ver ${esc(it.nome)} inteira"><img src="${esc(it.src)}" alt="${esc(it.nome)}"></button>
            <button type="button" class="aviso-fig-max" data-gal="${k}" title="Maximizar a foto" aria-label="Maximizar ${esc(it.nome)}"><i class="bi bi-arrows-fullscreen"></i></button>
            <figcaption>${esc(it.nome)} · ${esc(it.info)}</figcaption></figure>`).join('')
          : '<small class="text-muted"><i class="bi bi-image"></i> Não deu para carregar as fotos.</small>';
        Galeria.ligar(box, ok, { dentroDe: m, minimizar: true });
      })();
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

// ---------------------------------------------------------------
// Antes de abrir o chamado (07/12/2026): o checklist da categoria (Cadastros > Categorias > Antes de abrir).
//   Cada passo é marcado "Fiz" ou "Não consegui"; passo com espera tem o botão de contar e só deixa marcar "Fiz" no fim.
//   "Tentei tudo, abrir o chamado" só libera com todos os passos respondidos e depois do tempo mínimo. "Resolveu!" não
//   abre chamado (conta como resolvido sozinho). "Não dá para tentar agora" pede o motivo. O X volta para escolher outra.
//   ChecklistAntes.abrir(categoria, { teste }) -> Promise<{ resultado: 'resolveu'|'abriu'|'pulou', passos, motivo, segundos } | null>
//   { teste: true } é a prévia do cadastro: nada é gravado.
// ---------------------------------------------------------------
const ChecklistAntes = (() => {
  const fmtSeg = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const ativo = (c) => !!(c && c.antes_de_abrir && c.antes_de_abrir.ligado && (c.antes_de_abrir.passos || []).length);
  // a foto vem com o login (cabeçalho), num endereço temporário do navegador
  async function foto(img, arquivo, urls) {
    try {
      const r = await Conexao.buscar(`/api/categories/checklist-foto/${encodeURIComponent(arquivo)}`, { headers: { Authorization: `Bearer ${API.token || ''}` } });
      if (!r.ok) throw new Error('foto');
      const u = URL.createObjectURL(await r.blob());
      if (urls) urls.push(u);
      img.src = u;
    } catch { (img.closest('.chk-foto') || img).remove(); }
  }
  function abrir(cat, { teste = false } = {}) {
    const cfg = cat.antes_de_abrir || {};
    const passos = cfg.passos || [];
    const resp = passos.map(() => null);
    const inicio = Date.now();
    return new Promise((fim) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.tabIndex = -1;
      m.setAttribute('aria-labelledby', 'chk-tit');
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg"><div class="modal-content chk">
        <div class="modal-header">
          <div><h5 class="modal-title" id="chk-tit"><span class="chk-cat-ico" aria-hidden="true">${esc(cat.icon || '')}</span> Antes de abrir o chamado, tente isto</h5>
            <small class="text-muted">${esc(cat.name || '')}${teste ? ' · prévia: nada é gravado' : ''}</small></div>
          <button type="button" class="btn-close" data-chk="voltar" aria-label="Voltar e escolher outra categoria"></button></div>
        <div class="modal-body">
          ${cfg.intro ? `<p class="chk-intro">${esc(cfg.intro)}</p>` : ''}
          <ol class="chk-passos">${passos.map((p, i) => `<li class="chk-passo" data-passo="${i}">
            <span class="chk-n" aria-hidden="true">${i + 1}</span>
            <div class="chk-corpo"><div class="chk-txt">${esc(p.texto).replace(/\n/g, '<br>')}</div>
              ${p.foto ? `<div class="chk-foto"><img alt="Foto do passo ${i + 1}" data-foto="${esc(p.foto)}"></div>` : ''}
              <div class="chk-acoes" role="group" aria-label="Passo ${i + 1}">
                ${p.espera > 0 ? `<button type="button" class="btn btn-sm btn-outline-secondary chk-contar" data-contar="${i}"><i class="bi bi-stopwatch"></i> Contar ${fmtSeg(p.espera)}</button>` : ''}
                <button type="button" class="btn btn-sm chk-fiz" data-resp="fiz" data-i="${i}" aria-pressed="false" ${p.espera > 0 ? 'disabled title="Conte o tempo primeiro"' : ''}><i class="bi bi-check-lg"></i> Fiz</button>
                <button type="button" class="btn btn-sm chk-nao" data-resp="nao" data-i="${i}" aria-pressed="false"><i class="bi bi-x-lg"></i> Não consegui</button>
              </div></div></li>`).join('')}</ol>
          <div class="chk-pular" id="chk-pular" hidden>
            <label class="form-label small fw-semibold" for="chk-motivo">Por que não dá para tentar agora?</label>
            <textarea class="form-control form-control-sm" id="chk-motivo" rows="2" maxlength="300" placeholder="Ex.: o caixa parou e a loja está cheia; não tenho acesso ao modem"></textarea>
            <div class="invalid-feedback">Escreva o motivo (o técnico vê no chamado).</div>
            <div class="d-flex flex-wrap gap-2 mt-2"><button type="button" class="btn btn-sm btn-warning" data-chk="pular-ok">Abrir o chamado sem tentar</button>
              <button type="button" class="btn btn-sm btn-link" data-chk="pular-volta">Voltar ao checklist</button></div>
          </div>
        </div>
        <div class="modal-footer chk-rodape">
          <button type="button" class="btn btn-link btn-sm me-auto px-0" data-chk="pular">Não dá para tentar agora</button>
          <button type="button" class="btn btn-success" data-chk="resolveu"><i class="bi bi-emoji-smile"></i> Resolveu!</button>
          <button type="button" class="btn btn-primary" data-chk="abrir" disabled></button>
        </div></div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m, { backdrop: 'static', keyboard: false });
      const urls = []; const relogios = [];
      let saida = null;
      const btAbrir = m.querySelector('[data-chk="abrir"]');
      const segundos = () => Math.round((Date.now() - inicio) / 1000);
      const respostas = () => passos.map((p, i) => ({ resposta: resp[i] }));
      const atualizar = () => {
        const faltam = resp.filter((r) => !r).length;
        const falta = Math.max(0, (Number(cfg.tempo_minimo) || 0) - segundos());
        btAbrir.disabled = faltam > 0 || falta > 0;
        btAbrir.innerHTML = faltam > 0 ? `Responda todos os passos <small>(faltam ${faltam})</small>`
          : falta > 0 ? `<i class="bi bi-hourglass-split"></i> Abrir o chamado em ${fmtSeg(falta)}` : '<i class="bi bi-send"></i> Tentei tudo, abrir o chamado';
      };
      relogios.push(setInterval(atualizar, 1000));
      atualizar();
      const sair = (r) => { saida = r; modal.hide(); };
      m.addEventListener('click', (e) => {
        const rb = e.target.closest('[data-resp]');
        if (rb && !rb.disabled) {
          const i = Number(rb.dataset.i);
          resp[i] = rb.dataset.resp;
          const li = m.querySelector(`[data-passo="${i}"]`);
          li.classList.toggle('feito', resp[i] === 'fiz'); li.classList.toggle('falhou', resp[i] === 'nao');
          li.querySelectorAll('[data-resp]').forEach((b) => { const on = b.dataset.resp === resp[i]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
          atualizar();
          return;
        }
        const cb = e.target.closest('[data-contar]');
        if (cb && !cb.disabled) {
          const i = Number(cb.dataset.contar);
          let resta = Number(passos[i].espera) || 0;
          cb.disabled = true;
          cb.innerHTML = `<i class="bi bi-stopwatch"></i> ${fmtSeg(resta)}`;
          const r = setInterval(() => {
            resta -= 1;
            if (resta > 0) { cb.innerHTML = `<i class="bi bi-stopwatch"></i> ${fmtSeg(resta)}`; return; }
            clearInterval(r);
            cb.innerHTML = '<i class="bi bi-check2"></i> Tempo contado';
            cb.classList.add('contou');
            const fiz = m.querySelector(`[data-passo="${i}"] [data-resp="fiz"]`);
            fiz.disabled = false; fiz.removeAttribute('title');
          }, 1000);
          relogios.push(r);
          return;
        }
        const a = e.target.closest('[data-chk]');
        if (!a) return;
        const caixa = m.querySelector('#chk-pular');
        const motivo = m.querySelector('#chk-motivo');
        switch (a.dataset.chk) {
          case 'voltar': sair(null); break;
          case 'resolveu':
            if (!teste && cat.id) API.post(`/categories/${cat.id}/antes-de-abrir/resultado`, { resultado: 'resolveu', passos: respostas(), segundos: segundos() }).catch(() => {});
            sair({ resultado: 'resolveu', passos: respostas(), segundos: segundos() });
            break;
          case 'abrir': if (!btAbrir.disabled) sair({ resultado: 'abriu', passos: respostas(), segundos: segundos() }); break;
          case 'pular': caixa.hidden = false; caixa.scrollIntoView({ block: 'nearest' }); motivo.focus(); break;
          case 'pular-volta': caixa.hidden = true; break;
          case 'pular-ok':
            if (motivo.value.trim().length < 5) { motivo.classList.add('is-invalid'); motivo.focus(); break; }
            sair({ resultado: 'pulou', motivo: motivo.value.trim(), passos: respostas(), segundos: segundos() });
            break;
          default:
        }
      });
      m.querySelector('#chk-motivo').addEventListener('input', (e) => e.target.classList.remove('is-invalid'));
      m.querySelectorAll('img[data-foto]').forEach((img) => foto(img, img.dataset.foto, urls));
      m.addEventListener('shown.bs.modal', () => (m.querySelector('.chk-passo button:not([disabled])') || m.querySelector('[data-chk="resolveu"]')).focus());
      m.addEventListener('hidden.bs.modal', () => {
        relogios.forEach(clearInterval);
        urls.forEach((u) => URL.revokeObjectURL(u));
        m.remove();
        fim(saida);
      });
      modal.show();
    });
  }
  return { abrir, ativo, foto, fmtSeg };
})();
window.ChecklistAntes = ChecklistAntes;
