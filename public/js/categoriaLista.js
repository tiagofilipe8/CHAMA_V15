// =====================================================================
// Categorias do chamado por assunto (30/12/2026)
//   No Abrir chamado, os cartões lado a lado viraram uma lista que desce junto com o formulário: os assuntos (tocar abre as
//   opções logo embaixo), "Outro problema" e, à parte, "Quero pedir algo". Em cima, uma busca por palavras. Depois de
//   escolher, a lista vira uma linha só, com "Trocar".
//   O assunto de cada categoria sai do nome dela (REGRAS); o administrador muda em Cadastros > Categorias (extras.grupo).
//   Só muda como a lista aparece: o chamado continua gravado na mesma categoria.
// =====================================================================
window.CatLista = (() => {
  const ASSUNTOS = [
    { id: 'computador', icone: 'bi-pc-display', nome: 'Computador e sistemas' },
    { id: 'internet', icone: 'bi-wifi', nome: 'Internet e energia' },
    { id: 'caixa', icone: 'bi-credit-card', nome: 'Caixa e nota fiscal' },
    { id: 'aparelhos', icone: 'bi-printer', nome: 'Impressora e aparelhos' },
  ];
  const PEDIDO = 'pedido'; // vai em "Quero pedir algo"
  const SOLTA = 'solta'; // sozinha, numa linha da lista
  const POUCAS = 6; // até aqui, a lista mostra tudo direto, sem assuntos

  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // [nome da categoria, assunto, como aparece embaixo do assunto, outras palavras que a busca entende, ícone]
  const REGRAS = [
    [/totem|autoatendimento/, 'caixa', 'totem', 'tela preta senha', 'bi-display'],
    [/funcionario novo|colaborador novo|que saiu|desligad/, PEDIDO, '', 'contratado admissao demitido demissao', 'bi-person-plus'],
    [/nota fiscal|certificado/, 'caixa', 'nota fiscal', 'nfe nfce sefaz danfe cupom', 'bi-receipt'],
    [/caixa|pdv|maquininha/, 'caixa', 'caixa, maquininha', 'cartao pix gaveta pinpad tef balanca', 'bi-credit-card'],
    [/impress/, 'aparelhos', 'impressora', 'toner tinta papel etiqueta', 'bi-printer'],
    [/camera|cftv/, 'aparelhos', 'câmera', 'gravacao gravador dvr', 'bi-camera-video'],
    [/relogio|\bponto\b/, 'aparelhos', 'ponto', 'batida biometria', 'bi-clock'],
    [/\bled\b|\btv\b|televis/, 'aparelhos', 'TV', 'televisao letreiro painel propaganda', 'bi-tv'],
    [/internet|\brede\b|wi-?fi/, 'internet', 'internet, Wi-Fi', 'wifi modem roteador cabo sinal', 'bi-wifi'],
    [/eletric|nobreak|energia|tomada/, 'internet', 'nobreak, tomada', 'luz bateria estabilizador choque', 'bi-plug'],
    [/acesso|senha/, 'computador', 'senha', 'login usuario esqueci email', 'bi-key'],
    [/sistema|programa|software|e-?mail/, 'computador', 'programa', 'aplicativo email excel erro', 'bi-window'],
    [/computador|notebook|desktop/, 'computador', 'computador', 'pc notebook mouse teclado monitor tela', 'bi-pc-display'],
  ];
  const regraDe = (c) => { const n = norm(c.name); return REGRAS.find((r) => r[0].test(n)); };
  const ehOutros = (c) => /^outros?\b/.test(norm(c.name));
  const valido = (g) => g === PEDIDO || g === SOLTA || ASSUNTOS.some((a) => a.id === g);
  const automatico = (c) => (c.is_material || c.is_manutencao ? PEDIDO : ehOutros(c) ? SOLTA : (regraDe(c) || [])[1] || SOLTA);
  const assuntoDe = (c) => { const g = (c.extras || {}).grupo; return c.is_material || c.is_manutencao || !valido(g) ? automatico(c) : g; };
  const nomeDo = (g) => (g === PEDIDO ? 'Quero pedir algo' : g === SOLTA ? 'Sozinha na lista' : (ASSUNTOS.find((a) => a.id === g) || {}).nome || '');

  // como a categoria aparece na lista: os nomes de fábrica ficam mais curtos; o que o administrador escreveu, aparece igual
  function mostra(c) {
    const ex = String(c.examples || '').replace(/;\s*/g, ', ');
    const m = { nome: c.name, desc: c.description || ex, icone: (regraDe(c) || [])[4] || '', emoji: c.icon || '' };
    if (c.is_material) { m.icone = 'bi-box-seam'; if (norm(c.name) === 'requisicao de materiais') { m.nome = 'Pedir materiais'; m.desc = ex || m.desc; } }
    else if (c.is_manutencao) { m.icone = 'bi-tools'; if (norm(c.name) === 'solicitar manutencao') { m.nome = 'Pedir manutenção'; m.desc = 'A TI busca, conserta e devolve'; } }
    else if (ehOutros(c)) { m.icone = 'bi-question-circle'; if (norm(c.name) === 'outros') { m.nome = 'Outro problema'; m.desc = 'Não achei na lista'; } }
    else if (norm(c.name) === 'funcionario novo ou que saiu') m.desc = 'Criar ou bloquear os acessos';
    return m;
  }

  // ---------- busca: palavras soltas, sem acento e com a palavra quase igual (travado, travando) ----------
  const VAZIAS = new Set('a o e as os um uma de do da dos das no na nos nas em com sem por para pra que se eu meu minha nao esta estao ta foi ser tem ter mais muito problema problemas funciona funcionando funcionar funcionou preciso quero aqui'.split(' '));
  const raiz = (p) => (p.length >= 7 ? p.slice(0, 5) : p.length >= 5 ? p.slice(0, -1) : p);
  function buscar(cats, texto) {
    const ps = norm(texto).split(/[^a-z0-9]+/).filter((p) => p.length > 1 && !VAZIAS.has(p));
    if (!ps.length) return null;
    const pontos = cats.map((c, i) => {
      const nome = norm(`${c.name} ${mostra(c).nome}`).split(/[^a-z0-9]+/);
      const resto = norm(`${c.description || ''} ${c.examples || ''} ${(regraDe(c) || [])[3] || ''}`).split(/[^a-z0-9]+/);
      const nota = (lista, p) => (lista.some((w) => w.startsWith(p)) ? 2 : lista.some((w) => w.startsWith(raiz(p))) ? 1 : 0);
      return { c, i, n: ps.reduce((s, p) => s + Math.max(nota(nome, p) * 1.5, nota(resto, p)), 0) };
    }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
    return pontos.filter((x) => x.n >= pontos[0].n * 0.4).slice(0, 6).map((x) => x.c);
  }

  // ---------- a lista ----------
  const iconeHtml = (m) => (m.icone ? `<i class="bi ${m.icone} ca-ico" aria-hidden="true"></i>` : `<span class="ca-ico" aria-hidden="true">${m.emoji ? esc(m.emoji) : '<i class="bi bi-tag"></i>'}</span>`);
  const textoHtml = (nome, desc) => `<span class="ca-tx"><b class="ca-nome">${esc(nome)}</b>${desc ? `<small>${esc(desc)}</small>` : ''}</span>`;

  // cx: onde a lista entra; aoEscolher(id): quem chamou decide (pode abrir um checklist antes) e depois usa marcar(id)
  function montar(cx, cats, { aoEscolher }) {
    let atual = null; let trocando = false; let aberto = null;
    cx.innerHTML = `<div class="ca"><div class="ca-busca"><i class="bi bi-search" aria-hidden="true"></i>
        <input type="search" class="form-control" maxlength="80" autocomplete="off" enterkeyhint="search" aria-label="Buscar pelo que está acontecendo" placeholder="${matchMedia('(max-width: 575.98px)').matches ? 'Escreva' : 'Escreva em poucas palavras'}: maquininha, senha…"></div>
      <div class="ca-cx"></div><div class="visually-hidden" aria-live="polite" aria-atomic="true"></div></div>`;
    const el = cx.firstElementChild; const campo = el.querySelector('input'); const corpo = el.querySelector('.ca-cx'); const fala = el.lastElementChild;
    const acha = (id) => cats.find((c) => String(c.id) === String(id));
    const op = (c, sub) => { const m = mostra(c); const on = String(c.id) === atual;
      return `<button type="button" class="ca-lin ca-op${c.is_material ? ' nt-cat-mat' : c.is_manutencao ? ' nt-cat-manut' : ''}" data-id="${c.id}" aria-pressed="${on}">${sub ? '' : iconeHtml(m)}${textoHtml(m.nome, m.desc)}${on ? '<i class="bi bi-check-lg ca-fim" aria-hidden="true"></i>' : ''}</button>`; };
    const bloco = (tit, linhas) => (linhas ? `<p class="ca-tit">${tit}</p><div class="ca-lista" role="group" aria-label="${esc(tit)}">${linhas}</div>` : '');

    function listaHtml() {
      const pedidos = cats.filter((c) => assuntoDe(c) === PEDIDO).sort((a, b) => (b.is_material ? 2 : b.is_manutencao ? 1 : 0) - (a.is_material ? 2 : a.is_manutencao ? 1 : 0));
      const problemas = cats.filter((c) => assuntoDe(c) !== PEDIDO); const direto = problemas.length <= POUCAS;
      const grupos = direto ? '' : ASSUNTOS.map((a) => {
        const itens = problemas.filter((c) => assuntoDe(c) === a.id);
        if (itens.length < 2) return itens.map((c) => op(c)).join('');
        const dica = [...new Set(itens.map((c) => ((c.extras || {}).grupo ? '' : (regraDe(c) || [])[2]) || norm(c.name)))].join(', ');
        return `<button type="button" class="ca-lin ca-assunto" data-assunto="${a.id}" aria-expanded="${aberto === a.id}" aria-controls="ca-${a.id}">${iconeHtml(a)}${textoHtml(a.nome, dica.charAt(0).toUpperCase() + dica.slice(1))}<i class="bi bi-chevron-down ca-fim" aria-hidden="true"></i></button>
          <div class="ca-sub" id="ca-${a.id}" role="group" aria-label="${esc(a.nome)}"${aberto === a.id ? '' : ' hidden'}>${itens.map((c) => op(c, true)).join('')}</div>`;
      }).join('');
      const soltas = problemas.filter((c) => direto || assuntoDe(c) === SOLTA).sort((a, b) => Number(ehOutros(a)) - Number(ehOutros(b)));
      return bloco('Algo não está funcionando', grupos + soltas.map((c) => op(c)).join('')) + bloco('Quero pedir algo', pedidos.map((c) => op(c)).join(''));
    }
    function achadosHtml(achados) {
      const outro = cats.find(ehOutros); const comOutro = outro && !achados.includes(outro) ? [...achados, outro] : achados;
      fala.textContent = achados.length ? `${achados.length} ${achados.length === 1 ? 'opção parecida' : 'opções parecidas'}` : 'Nada parecido';
      return (achados.length ? '' : `<p class="ca-nada">Nada parecido na lista. ${outro ? 'Escolha “Outro problema” e conte na descrição.' : 'Tente outra palavra.'}</p>`)
        + (comOutro.length ? `<div class="ca-lista ca-achados" role="group" aria-label="Mais parecidos">${comOutro.map((c) => op(c)).join('')}</div>` : '');
    }
    function pintar() {
      const c = atual && acha(atual); const fechada = !!c && !trocando;
      el.classList.toggle('ca-fechada', fechada); el.classList.toggle('ca-trocando', trocando);
      if (fechada) { const m = mostra(c);
        corpo.innerHTML = `<div class="ca-ok" tabindex="-1" role="group" aria-label="Escolhido: ${esc(m.nome)}">${iconeHtml(m)}${textoHtml(m.nome, m.desc)}<button type="button" class="btn btn-sm btn-outline-secondary" data-ca-trocar>Trocar</button></div>`; return; }
      const achados = campo.value.trim() ? buscar(cats, campo.value) : null; if (!achados) fala.textContent = '';
      corpo.innerHTML = (c ? `<div class="ca-atual"><span>Agora: <b>${esc(mostra(c).nome)}</b></span><button type="button" class="btn btn-sm btn-link" data-ca-manter>Manter</button></div>` : '') + (achados ? achadosHtml(achados) : listaHtml());
    }
    const parado = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    // a lista encolhe: o começo do passo volta para a vista, se tiver ficado para cima
    function irParaEscolhida() {
      const passo = cx.closest('.nt-step') || cx;
      requestAnimationFrame(() => {
        const topo = (document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0); const y = passo.getBoundingClientRect().top;
        if (y < topo || y > innerHeight * 0.7) passo.scrollIntoView({ block: 'start', behavior: parado() ? 'auto' : 'smooth' });
        corpo.querySelector('.ca-ok')?.focus({ preventScroll: true });
      });
    }
    // abrir um assunto fecha o outro; o que foi tocado não sai do lugar na tela
    function abrirAssunto(b) {
      const antes = b.getBoundingClientRect().top; const html = document.documentElement; html.style.overflowAnchor = 'none';
      aberto = aberto === b.dataset.assunto ? null : b.dataset.assunto;
      corpo.querySelectorAll('.ca-assunto').forEach((x) => { const on = x.dataset.assunto === aberto; x.setAttribute('aria-expanded', String(on)); corpo.querySelector(`#${x.getAttribute('aria-controls')}`).hidden = !on; });
      const dif = b.getBoundingClientRect().top - antes; if (Math.abs(dif) > 1) scrollBy({ top: dif, behavior: 'instant' });
      requestAnimationFrame(() => requestAnimationFrame(() => { html.style.overflowAnchor = ''; }));
    }
    function manter() { trocando = false; campo.value = ''; pintar(); irParaEscolhida(); }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.assunto) abrirAssunto(b);
      else if (b.hasAttribute('data-ca-trocar')) { trocando = true; aberto = assuntoDe(acha(atual)); pintar(); corpo.querySelector('[data-ca-manter]').focus({ preventScroll: true }); }
      else if (b.hasAttribute('data-ca-manter') || (b.dataset.id && b.dataset.id === atual)) manter();
      else if (b.dataset.id) aoEscolher(b.dataset.id);
    });
    campo.addEventListener('input', pintar);
    campo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); corpo.querySelector('.ca-achados .ca-op')?.focus(); } else if (e.key === 'Escape' && campo.value) { e.stopPropagation(); campo.value = ''; pintar(); }
    });
    pintar();
    return { marcar(id, { ir = false } = {}) { atual = String(id); trocando = false; campo.value = ''; pintar(); if (ir) irParaEscolhida(); }, trocar() { corpo.querySelector('[data-ca-trocar]')?.click(); } };
  }

  // as mesmas divisões numa lista de escolha comum (triagem do chamado, ocorrência)
  function opcoes(cats, marcado, rotulo = (c) => c.name) {
    const o = (c) => `<option value="${c.id}" ${String(c.id) === String(marcado ?? '') ? 'selected' : ''}>${esc(rotulo(c))}</option>`;
    const g = (nome, l) => (l.length ? `<optgroup label="${esc(nome)}">${l.map(o).join('')}</optgroup>` : '');
    const de = (id) => cats.filter((c) => assuntoDe(c) === id);
    return ASSUNTOS.map((a) => g(a.nome, de(a.id))).join('') + g('Pedidos', de(PEDIDO)) + g('Outros', de(SOLTA));
  }
  // para o cadastro: a primeira opção é o assunto em que ela cai pelo nome
  const opcoesDeAssunto = (c) => { const g = (c.extras || {}).grupo; const o = (v, t) => `<option value="${v}" ${(valido(g) ? g : '') === v ? 'selected' : ''}>${esc(t)}</option>`;
    return o('', `${nomeDo(automatico(c))} (automático)`) + [...ASSUNTOS.map((a) => a.id), PEDIDO, SOLTA].map((v) => o(v, nomeDo(v))).join(''); };

  return { montar, opcoes, opcoesDeAssunto, assuntoDe, nomeDo, mostra, buscar };
})();
