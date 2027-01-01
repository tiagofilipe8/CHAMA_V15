// =====================================================================
// Categorias do chamado por assunto (30/12/2026)
//   No Abrir chamado, as categorias aparecem em quadros: à esquerda, os assuntos ("Algo não está funcionando"); à direita,
//   "Quero pedir algo", com o cartão "Compra de materiais" (cor de papelão) e os outros pedidos. No celular, os pedidos vêm embaixo.
//   (31/12/2026) Nada aqui muda a altura da página: os quadros ficam sempre à vista e o escolhido ganha a marca e diz o que foi
//   escolhido. As opções de um assunto flutuam por cima; materiais e manutenção abrem uma janela.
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
  const SOLTA = 'solta'; // com um quadro só dela
  const POUCAS = 6; // até aqui, mostra tudo direto, sem assuntos

  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // [nome da categoria, assunto, como aparece embaixo do assunto, ícone]
  const REGRAS = [
    [/totem|autoatendimento/, 'caixa', 'totem', 'bi-display'],
    [/funcionario novo|colaborador novo|que saiu|desligad/, PEDIDO, '', 'bi-person-plus'],
    [/nota fiscal|certificado/, 'caixa', 'nota fiscal', 'bi-receipt'],
    [/caixa|pdv|maquininha/, 'caixa', 'caixa, maquininha', 'bi-credit-card'],
    [/impress/, 'aparelhos', 'impressora', 'bi-printer'],
    [/camera|cftv/, 'aparelhos', 'câmera', 'bi-camera-video'],
    [/relogio|\bponto\b/, 'aparelhos', 'ponto', 'bi-clock'],
    [/\bled\b|\btv\b|televis/, 'aparelhos', 'TV', 'bi-tv'],
    [/internet|\brede\b|wi-?fi/, 'internet', 'internet, Wi-Fi', 'bi-wifi'],
    [/eletric|nobreak|energia|tomada/, 'internet', 'nobreak, tomada', 'bi-plug'],
    [/acesso|senha/, 'computador', 'senha', 'bi-key'],
    [/sistema|programa|software|e-?mail/, 'computador', 'programa', 'bi-window'],
    [/computador|notebook|desktop/, 'computador', 'computador', 'bi-pc-display'],
  ];
  const regraDe = (c) => { const n = norm(c.name); return REGRAS.find((r) => r[0].test(n)); };
  const ehOutros = (c) => /^outros?\b/.test(norm(c.name));
  const valido = (g) => g === PEDIDO || g === SOLTA || ASSUNTOS.some((a) => a.id === g);
  const automatico = (c) => (c.is_material || c.is_manutencao ? PEDIDO : ehOutros(c) ? SOLTA : (regraDe(c) || [])[1] || SOLTA);
  const assuntoDe = (c) => { const g = (c.extras || {}).grupo; return c.is_material || c.is_manutencao || !valido(g) ? automatico(c) : g; };
  const nomeDo = (g) => (g === PEDIDO ? 'Quero pedir algo' : g === SOLTA ? 'Quadro só dela' : (ASSUNTOS.find((a) => a.id === g) || {}).nome || '');

  // como a categoria aparece: os nomes de fábrica ficam mais curtos; o que o administrador escreveu, aparece igual
  function mostra(c) {
    const ex = String(c.examples || '').replace(/;\s*/g, ', ');
    const m = { nome: c.name, desc: c.description || ex, icone: (regraDe(c) || [])[3] || '', emoji: c.icon || '' };
    if (c.is_material) { m.icone = 'bi-cart3'; if (norm(c.name) === 'requisicao de materiais') { m.nome = 'Compra de materiais'; m.desc = ex || m.desc; } }
    else if (c.is_manutencao) { m.icone = 'bi-tools'; if (norm(c.name) === 'solicitar manutencao') { m.nome = 'Pedir manutenção'; m.desc = 'A TI busca, conserta e devolve'; } }
    else if (ehOutros(c)) { m.icone = 'bi-question-circle'; if (norm(c.name) === 'outros') { m.nome = 'Outro problema'; m.desc = 'Não achei acima'; } }
    else if (norm(c.name) === 'funcionario novo ou que saiu') m.desc = 'Criar ou bloquear os acessos';
    return m;
  }

  // ---------- os quadros ----------
  const iconeHtml = (m) => (m.icone ? `<i class="bi ${m.icone} ca-ico" aria-hidden="true"></i>` : `<span class="ca-ico" aria-hidden="true">${m.emoji ? esc(m.emoji) : '<i class="bi bi-tag"></i>'}</span>`);
  // a explicação e, por cima dela, o que foi escolhido (.ca-esc): a explicação só fica invisível, então o quadro não muda de altura
  const textoHtml = (nome, desc) => `<span class="ca-tx"><b class="ca-nome">${esc(nome)}</b><small><span class="ca-dica">${esc(desc || '')}</span><span class="ca-esc" hidden></span></small></span>`;
  const FIM = '<i class="bi bi-check-circle-fill ca-fim ca-vis" aria-hidden="true"></i>'; // ocupa o lugar mesmo quando não aparece
  // quantas colunas no computador, para a fileira fechar certinho (no celular são 2; as opções, 1). Com os pedidos ao lado, até 3
  const colunas = (n, lado) => (n <= 3 ? n : n === 4 && lado ? 2 : lado ? 3 : n <= 5 ? n : n % 5 === 0 ? 5 : n % 4 === 0 || n === 7 ? 4 : 3);
  const colunasOp = (n) => (n <= 3 ? n : n === 4 ? 2 : 3);

  let peloDedo = false; document.addEventListener('pointerdown', () => { peloDedo = true; }, true); document.addEventListener('keydown', () => { peloDedo = false; document.querySelector('.ca-mudo')?.classList.remove('ca-mudo'); }, true);
  const focar = (b) => { if (!b) return; b.classList.toggle('ca-mudo', peloDedo); b.focus({ preventScroll: true }); b.addEventListener('blur', () => b.classList.remove('ca-mudo'), { once: true }); };

  // cx: onde os quadros entram; aoEscolher(id): quem chamou decide (pode abrir uma janela antes) e depois usa marcar(id).
  //   resumir(id, texto): o que aparece no quadro escolhido no lugar da explicação (ex.: "4 itens", o nome do equipamento)
  function montar(cx, cats, { aoEscolher }) {
    let atual = null; let aberto = null; let lado = false; const resumos = {}; // lado: há pedidos na coluna da direita
    cx.innerHTML = '<div class="ca"></div><span class="visually-hidden" aria-live="polite"></span>'; const el = cx.firstElementChild; const fala = cx.lastElementChild;
    const acha = (id) => cats.find((c) => String(c.id) === String(id));
    // o último da fileira ocupa o que sobrar: --f no computador; no celular, quando a conta é ímpar
    const sobra = (i, n, col) => (i === n - 1 ? { cls: ` ca-ult${n % 2 ? ' ca-impar' : ''}`, st: ` style="--f:${col - ((n - 1) % col)}"` } : { cls: '', st: '' });
    const op = (c, i, n, col) => { const m = mostra(c); const s = sobra(i, n, col);
      return `<button type="button" class="ca-q ca-op${s.cls}${c.is_material ? ' nt-cat-mat' : c.is_manutencao ? ' nt-cat-manut' : ''}"${s.st} data-id="${c.id}" aria-pressed="false"${c.is_material || c.is_manutencao ? ' aria-haspopup="dialog"' : ''}>${iconeHtml(m)}${FIM}${textoHtml(m.nome, m.desc)}</button>`; };
    const assunto = (a, itens, i, n, col) => { const s = sobra(i, n, col); const c2 = colunasOp(itens.length);
      const dica = [...new Set(itens.map((c) => ((c.extras || {}).grupo ? '' : (regraDe(c) || [])[2]) || norm(c.name)))].join(', ');
      return `<button type="button" class="ca-q ca-assunto${s.cls}"${s.st} data-assunto="${a.id}" aria-expanded="false" aria-controls="ca-${a.id}">${iconeHtml(a)}<i class="bi bi-chevron-down ca-fim" aria-hidden="true"></i>${textoHtml(a.nome, dica.charAt(0).toUpperCase() + dica.slice(1))}</button>
        <div class="ca-sub" id="ca-${a.id}" role="group" aria-label="${esc(a.nome)}" hidden><div class="ca-ops${c2 === 2 ? ' ca-deitadas' : ''}" style="--c:${c2}">${itens.map((c, k) => op(c, k, itens.length, c2)).join('')}</div></div>`; };
    // a compra de materiais: um cartão só dela, que abre a janela com as sugestões
    const compra = (c) => { const m = mostra(c);
      return `<button type="button" class="ca-q ca-op ca-compra nt-cat-mat" data-id="${c.id}" aria-pressed="false" aria-haspopup="dialog">${iconeHtml(m)}${FIM}${textoHtml(m.nome, m.desc)}<span class="ca-compra-ir"><span class="ca-ir-tx">Escolher itens</span> <i class="bi bi-arrow-right" aria-hidden="true"></i></span></button>`; };
    const aoLado = (qs) => { const mat = qs.filter((c) => c.is_material); const outros = qs.filter((c) => !c.is_material);
      return `<div class="ca-pedir" role="group" aria-label="Quero pedir algo"><p class="ca-tit">Quero pedir algo</p>${mat.map(compra).join('')}${outros.length ? `<div class="ca-grade ca-outros" style="--c:${outros.length}">${outros.map((c, i) => op(c, i, outros.length, outros.length)).join('')}</div>` : ''}</div>`; };
    const bloco = (tit, qs) => { if (!qs.length) return ''; const col = colunas(qs.length, lado);
      return `<p class="ca-tit">${tit}</p><div class="ca-grade" role="group" aria-label="${esc(tit)}" style="--c:${col}">${qs.map((q, i) => (q.itens ? assunto(q.a, q.itens, i, qs.length, col) : op(q, i, qs.length, col))).join('')}</div>`; };

    function quadros() {
      const pedidos = cats.filter((c) => assuntoDe(c) === PEDIDO).sort((a, b) => (b.is_material ? 2 : b.is_manutencao ? 1 : 0) - (a.is_material ? 2 : a.is_manutencao ? 1 : 0));
      const problemas = cats.filter((c) => assuntoDe(c) !== PEDIDO); const direto = problemas.length <= POUCAS;
      const grupos = direto ? [] : ASSUNTOS.flatMap((a) => { const itens = problemas.filter((c) => assuntoDe(c) === a.id); return itens.length < 2 ? itens : [{ a, itens }]; });
      const soltas = problemas.filter((c) => direto || assuntoDe(c) === SOLTA).sort((a, b) => Number(ehOutros(a)) - Number(ehOutros(b)));
      lado = pedidos.length > 0; const esq = bloco('Algo não está funcionando', [...grupos, ...soltas]);
      return lado ? `<div class="ca-duas">${esq ? `<div class="ca-lado">${esq}</div>` : ''}${aoLado(pedidos)}</div>` : esq;
    }
    // só troca as marcas, sem redesenhar: nada sai do lugar e o foco continua onde estava
    function pintarMarcas() {
      const c = atual && acha(atual); const doAssunto = c && assuntoDe(c);
      const escrever = (b, txt) => { const e = b.querySelector('.ca-esc'); const d = b.querySelector('.ca-dica'); e.textContent = txt || ''; e.hidden = !txt; d.classList.toggle('ca-vis', !!txt); };
      el.querySelectorAll('.ca-op').forEach((b) => { const on = b.dataset.id === atual; b.setAttribute('aria-pressed', String(on)); b.querySelector('.ca-fim').classList.toggle('ca-vis', !on);
        const r = on ? resumos[b.dataset.id] : ''; const ir = b.querySelector('.ca-ir-tx'); if (ir) ir.textContent = r ? `${r} · Alterar` : 'Escolher itens'; else escrever(b, r); });
      el.querySelectorAll('.ca-assunto').forEach((b) => { const tem = b.dataset.assunto === doAssunto; const on = b.dataset.assunto === aberto; b.classList.toggle('ca-tem', tem); b.setAttribute('aria-expanded', String(on));
        b.querySelector('.ca-fim').className = `bi ${tem && !on ? 'bi-check-circle-fill' : 'bi-chevron-down'} ca-fim`; escrever(b, tem ? mostra(c).nome : ''); });
    }
    // as opções ficam embaixo do quadro tocado; se ali não couber e em cima tiver mais espaço, em cima. A página não rola
    function porNoLugar() {
      const b = aberto && el.querySelector(`[data-assunto="${aberto}"]`); if (!b) return;
      const p = b.nextElementSibling; const ops = p.firstElementChild; ops.style.maxHeight = ''; const VAO = 10;
      const q = b.getBoundingClientRect(); const cx0 = el.getBoundingClientRect(); const topo = Math.max(0, document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0);
      const fundo = Math.min(innerHeight, ...[...document.querySelectorAll('.tabbar, #new-ticket-form.pode-enviar #btn-submit')].map((x) => x.getBoundingClientRect()).filter((r) => r.height && r.top > q.bottom).map((r) => r.top));
      const alt = p.offsetHeight; const embaixo = fundo - q.bottom - VAO - 4; const emcima = q.top - topo - VAO - 4; const sobe = alt > embaixo && emcima > embaixo; const cabe = sobe ? emcima : embaixo;
      if (alt > cabe) ops.style.maxHeight = `${Math.max(170, cabe - (alt - ops.offsetHeight))}px`;
      p.classList.toggle('ca-sobe', sobe); p.style.top = sobe ? 'auto' : `${q.bottom - cx0.top + VAO}px`; p.style.bottom = sobe ? `${cx0.bottom - q.top + VAO}px` : 'auto'; p.style.setProperty('--bico', `${q.left + q.width / 2 - cx0.left}px`);
    }
    function abrir(id) {
      aberto = id; el.querySelectorAll('.ca-sub').forEach((p) => { p.hidden = p.id !== `ca-${id}`; }); el.classList.toggle('ca-aberta', !!id); pintarMarcas(); if (id) porNoLugar();
    }
    const quadroDe = (b) => { const p = b.closest('.ca-sub'); return p ? p.previousElementSibling : b; };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.assunto) { abrir(aberto === b.dataset.assunto ? null : b.dataset.assunto); return; }
      const q = quadroDe(b); if (aberto) { focar(q); abrir(null); }
      const c = acha(b.dataset.id); if (b.dataset.id === atual && !c.is_material && !c.is_manutencao) return; // já era a escolhida
      aoEscolher(b.dataset.id);
    });
    el.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !aberto) return; e.stopPropagation(); const b = el.querySelector(`[data-assunto="${aberto}"]`); focar(b); abrir(null); });
    el.addEventListener('focusout', (e) => { if (aberto && e.relatedTarget && !e.relatedTarget.closest(`#ca-${aberto}, [data-assunto="${aberto}"]`)) abrir(null); });
    const fora = (e) => { if (!el.isConnected) { document.removeEventListener('pointerdown', fora); removeEventListener('resize', porNoLugar); } else if (aberto && !(e.target.closest && e.target.closest('.ca-sub, .ca-assunto'))) abrir(null); };
    document.addEventListener('pointerdown', fora); addEventListener('resize', porNoLugar);
    el.innerHTML = quadros(); pintarMarcas();
    return {
      marcar(id) { atual = String(id); pintarMarcas(); const c = acha(id); if (c) fala.textContent = `Escolhido: ${mostra(c).nome}`; },
      focar(id) { focar(el.querySelector(`.ca-op[data-id="${id}"]`)); },
      resumir(id, texto) { resumos[id] = texto; pintarMarcas(); },
    };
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

  return { montar, opcoes, opcoesDeAssunto, assuntoDe, nomeDo, mostra };
})();
