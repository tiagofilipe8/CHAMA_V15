// ---------------------------------------------------------------
// Inventário teste (#/inventario-teste): o inventário em estilo videogame (desenho do Lucas, 27/11/2026).
//   Tela inteira como no papel: Filtros em cima; Empresas (grupo e locais) e Pessoas à esquerda;
//   Ativo e Estoque ocupando o resto da altura. Detalhes do item abrem num cartão por cima do item
//   e o log/histórico abre numa gaveta pelo botão "Log" (não ocupa espaço fixo na tela).
//   Não substitui as telas antigas (Inventário da Empresa, Estoque de T.I., Estoque da ORCIM): usa os
//   mesmos dados e as mesmas ações, só que num formato de "inventário de jogo".
//   - Esquerda: EMPRESAS (cada empresa com os seus locais) e PESSOAS (com quem os itens ficam).
//   - Centro: INVENTÁRIO do local escolhido, em dois painéis de quadradinhos:
//       ATIVO (em uso: operando, em conserto, estragado) e ESTOQUE (Estoque de T.I. do local; ORCIM na aba própria).
//       Abas de cima = categoria; abas de baixo = o tipo pelo nome (mouse, teclado, toner...).
//   - Clicar e arrastar um item faz a ação de verdade e fica no log/histórico do item:
//       Estoque -> Ativo: dar baixa (motivo) · Ativo -> Estoque: devolver ao estoque
//       item -> outro local (na lista): transferir · item em uso -> pessoa: fica com ela (e continua contando no local)
//       ORCIM -> Ativo/Estoque/local: transferir do Estoque da ORCIM
// ---------------------------------------------------------------
Views.inventarioTeste = async function inventarioTeste(el, op = {}) {
  const user = API.user || {};
  const can = (p) => Roles.can(user, p);
  const podeMexer = can('inventory.manage');
  // transferir entre locais ou entre pessoas: só a equipe da ORCIM (permissão "Transferir itens entre locais")
  const podeTransferir = can('stock.transfer');
  const AVISO_ORG = '<div class="aviso-org mt-2"><i class="bi bi-info-circle"></i> O inventário dos dois lados muda na hora. Para manter tudo organizado, só confirme se o item já foi (ou vai ser) levado e avise o responsável.</div>';
  const podeRetirar = can('stock.withdraw');
  const doLocal = Roles.presoAoLocal(user);
  // (09/12/2026) quem atende alguns locais (ou um só) vê só os seus, sem a aba Pessoas
  const permitidos = Roles.locaisPermitidos(user);
  const restrito = permitidos !== null;
  const veOrcim = podeMexer && (Roles.isMaster(user) || can('ticket.view_all'));
  // Estoque da ORCIM: é o primeiro "local" da lista da esquerda (prefs.sel = { tipo: 'orcim' }); o endereço antigo
  //   (#/inventario-teste/orcim) abre o Inventário com ele escolhido. Com um local escolhido, o botão ORCIM do
  //   Estoque de T.I. continua mostrando o Estoque da ORCIM ao lado do Ativo do local.
  const selOrcim = () => veOrcim && prefs.sel?.tipo === 'orcim' && !buscando();
  const fonteDe = () => (selOrcim() ? 'orcim' : 'local');
  // estoque (painel Estoque de T.I.): só quem dá baixa ou cuida do inventário; o usuário comum vê só o que está em uso
  const veEstoque = podeMexer || podeRetirar;
  const ATIVO = ['OPERATING', 'REPAIR', 'BROKEN'];
  const ESTOQUE = ['STOCK', 'READY', 'ORDERED'];
  const FORA = ['DISPOSED', 'LOST'];
  // Estoque da ORCIM por situação: se está na ORCIM, está no Estoque da ORCIM (continua sendo da empresa; só mostra onde está)
  const SITU = {
    livre: ['Livre', 'bi-box', 'Itens da ORCIM, livres para mandar para os postos'],
    separado: ['Separado p/ chamados', 'bi-ticket-detailed', 'Chegou ou saiu do estoque para um chamado e espera ir para o posto'],
    conserto: ['Em conserto', 'bi-tools', 'Equipamento dos postos na ORCIM para manutenção'],
    chegando: ['Chegando', 'bi-cart-check', 'Comprado para um chamado, ainda a caminho da ORCIM'],
  };
  const SITU_DE = { pedido: 'separado', separado: 'separado', manutencao: 'conserto', chegando: 'chegando' };
  // manutenção com o equipamento fora do posto (a TI levou, está em conserto, pronto na ORCIM ou voltando)
  const FORA_POSTO = ['retirada', 'em_conserto', 'pronta', 'rota'];
  const CAT = { COMPUTER: 'PCs', NOTEBOOK: 'Notebooks', SERVER: 'Servidores', PRINTER: 'Impressoras', MONITOR: 'Monitores', UPS: 'Nobreaks',
    NETWORK_DEVICE: 'Rede', MOBILE_DEVICE: 'Celulares', PERIPHERAL: 'Periféricos', OTHER: 'Outros' };
  // (03/12/2026) o nome da aba: o apelido no plural enquanto a categoria tem o nome de fábrica; renomeada ou nova
  //   (Cadastros > Materiais > Categorias), vale o nome do cadastro
  const nomeCat = (c) => (INV_TYPES[c] && INV_TYPES[c] !== INV_PADRAO[c] ? INV_TYPES[c] : CAT[c] || INV_TYPES[c] || c);
  const ORDEM_ATIVO = ['COMPUTER', 'PERIPHERAL', 'NOTEBOOK', 'MONITOR', 'PRINTER', 'MOBILE_DEVICE', 'NETWORK_DEVICE', 'UPS', 'SERVER', 'OTHER'];
  const ORDEM_ESTOQUE = ['PRINTER', 'PERIPHERAL', 'COMPUTER', 'NOTEBOOK', 'MONITOR', 'MOBILE_DEVICE', 'NETWORK_DEVICE', 'UPS', 'SERVER', 'OTHER'];
  const RARO = { OPERATING: 'ok', STOCK: 'est', READY: 'orc', ORDERED: 'cmp', REPAIR: 'cns', BROKEN: 'qbr', DISPOSED: 'cz', LOST: 'cz' };
  const TAM = { p: 44, m: 56, g: 70 };
  const un = (a) => (a.controle === 'quantidade' ? Number(a.quantity || 0) : 1);

  let prefs = { sel: null, q: '', ent: '', estado: '', grupo: '', tam: 'm', aba: { ativo: 'todos', estoque: 'todos' }, sub: { ativo: '', estoque: '' }, fonte: 'local', orcAba: 'todos', abertas: {}, pesAbertas: {} };
  try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('invgame_prefs') || '{}') }; } catch { /* padrão */ }
  // procurando em todos os locais: pela busca, ou só o que falta completar
  const buscando = () => !!(prefs.q || prefs.comp);
  if (/[?&]completar=1/.test(location.hash)) prefs.comp = true; else if (!Roles.can(user, 'inventory.manage')) prefs.comp = false;
  prefs.fonte = 'local'; // o botão ORCIM do painel saiu: a ORCIM tem a aba dela
  // #/inventario-teste/inventario?local=ID (link do selo do local): abre naquele local
  const localDoLink = new URLSearchParams(location.hash.split('?')[1] || '').get('local');
  if (localDoLink && /^\d+$/.test(localDoLink) && op.modo !== 'orcim') { prefs.sel = { tipo: 'local', id: localDoLink }; prefs.q = ''; prefs.comp = false; }
  // aba Estoque da ORCIM (#/inventario-teste/orcim): o Inventário com o Estoque da ORCIM escolhido.
  //   Na aba Inventário, se a ORCIM estava escolhida, volta para o local de antes.
  const rotaOrcim = op.modo === 'orcim' && veOrcim;
  if (rotaOrcim && prefs.sel?.tipo !== 'orcim') { if (prefs.sel) prefs.selAntes = prefs.sel; prefs.sel = { tipo: 'orcim' }; prefs.q = ''; prefs.comp = false; }
  if (!rotaOrcim && prefs.sel?.tipo === 'orcim') { prefs.sel = prefs.selAntes || null; prefs.destino = ''; }
  try { localStorage.setItem('invgame_prefs', JSON.stringify(prefs)); } catch { /* sem armazenamento */ }
  // trocar entre a ORCIM e um local troca de aba (para a aba de cima bater com o que está na tela)
  const irAba = (orcim) => { const h = orcim ? '#/inventario-teste/orcim' : '#/inventario-teste/inventario'; if (location.hash !== h) { location.hash = h; return true; } return false; };
  const salvar = () => { try { localStorage.setItem('invgame_prefs', JSON.stringify(prefs)); } catch { /* sem armazenamento */ } };

  el.innerHTML = `<div class="ig" style="--slot:${TAM[prefs.tam] || 56}px">
    ${Jogo.abas(rotaOrcim ? 'orcim' : 'inventario')}
    <section class="ig-painel ig-filtros">
      <div class="ig-tit"><i class="bi bi-sliders"></i> Filtros</div>
      <div class="ig-filtros-corpo">
        <div class="ig-busca"><i class="bi bi-search"></i><input class="form-control form-control-sm" id="ig-q" placeholder="Buscar item, etiqueta ou série em todos os locais" value="${esc(prefs.q)}"></div>
        <select class="form-select form-select-sm" id="ig-ent"><option value="">Todas as empresas</option></select>
        <select class="form-select form-select-sm" id="ig-estado"><option value="">Todos os estados</option>${Object.entries(INV_STATUS).map(([k, v]) => `<option value="${k}" ${prefs.estado === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        ${invVePreco() ? `<select class="form-select form-select-sm" id="ig-preco" aria-label="Preço"><option value="">Com e sem preço</option><option value="com" ${prefs.preco === 'com' ? 'selected' : ''}>Com preço</option><option value="sem" ${prefs.preco === 'sem' ? 'selected' : ''}>Sem preço</option></select>` : ''}
        ${Roles.can(user, 'inventory.manage') ? '<button type="button" class="btn btn-sm btn-outline-secondary iv-completar" id="ig-comp" hidden title="Chegaram por uma entrega sem a etiqueta ou sem o modelo"></button>' : ''}
        <span class="ig-tam" role="group" aria-label="Tamanho dos quadrados">${['p', 'm', 'g'].map((t) => `<button type="button" data-tam="${t}" class="${prefs.tam === t ? 'on' : ''}">${t.toUpperCase()}</button>`).join('')}</span>
      </div>
    </section>
    <div class="ig-corpo">
      <aside class="ig-lado" id="ig-lado">
        <section class="ig-painel ig-lista-unica">
          ${restrito ? `<div class="ig-tit"><i class="bi bi-geo-alt"></i> ${doLocal ? 'Seu local' : 'Seus locais'}</div>` : `<div class="ig-lado-abas" role="tablist" aria-label="Escolher por local, pessoa ou setor">
            <button type="button" role="tab" id="ig-aba-locais" data-lado-aba="locais" aria-controls="ig-locais"><i class="bi bi-geo-alt"></i> Locais</button>
            <button type="button" role="tab" id="ig-aba-pessoas" data-lado-aba="pessoas" aria-controls="ig-pessoas"><i class="bi bi-people"></i> Pessoas</button>
            <button type="button" role="tab" id="ig-aba-setores" data-lado-aba="setores" aria-controls="ig-setores"><i class="bi bi-diagram-3"></i> Setores</button></div>
          <div class="ig-lista-busca" data-busca="emp"><input class="form-control form-control-sm" id="ig-lq" placeholder="Buscar local, empresa ou cidade" aria-label="Buscar local, empresa ou cidade"></div>
          <div class="ig-lista-busca" data-busca="pes" hidden><input class="form-control form-control-sm" id="ig-pq" placeholder="Buscar pessoa ou setor" aria-label="Buscar pessoa ou setor"></div>`}
          <div class="ig-lista" id="ig-locais" role="tabpanel" aria-labelledby="ig-aba-locais">${spinner()}</div>
          ${restrito ? '' : '<div class="ig-lista" id="ig-pessoas" role="tabpanel" aria-labelledby="ig-aba-pessoas" hidden></div><div class="ig-lista" id="ig-setores" role="tabpanel" aria-labelledby="ig-aba-setores" hidden></div>'}
        </section>
      </aside>
      <div class="ig-main">
        <div class="ig-cab"><span class="ig-cab-tit">Inventário</span><span class="ig-cab-onde" id="ig-onde"></span><button type="button" class="ig-trocar ig-so-cel" id="ig-trocar" aria-controls="ig-lado"><i class="bi bi-geo-alt-fill"></i> Trocar local ou pessoa</button><span class="ig-cab-dica d-none" id="ig-cab-dica"><i class="bi bi-hand-index"></i> Arraste um item para um local à esquerda para mandar para lá</span>
          <span class="ig-legenda" role="group" aria-label="Mostrar só um tipo" title="Clique para mostrar só esse tipo${podeMexer ? '. Arraste os itens para transferir: tudo fica no log' : ''}">${[['etq', 'Equipamentos'], ['sem', 'Periféricos'], ['cons', 'Consumíveis']].map(([k, n]) => `<button type="button" class="g-${k} ${prefs.grupo === k ? 'on' : ''}" data-grupo="${k}" aria-pressed="${prefs.grupo === k}"><i></i>${n}</button>`).join('')}</span>
          ${podeMexer ? `<button type="button" class="btn btn-sm ig-bt ig-novo-bt" id="ig-novo-bt" title="Cadastrar um item no local ou com a pessoa escolhida"><i class="bi bi-plus-lg"></i> <span>Novo item</span></button>` : ''}
          <button type="button" class="btn btn-sm ig-bt ig-log-bt" id="ig-log-bt" aria-controls="ig-gaveta" aria-expanded="false"><i class="bi bi-journal-text"></i> Log <b id="ig-log-n"></b></button></div>
        <div class="ig-dois" id="ig-dois">
          <section class="ig-painel ig-inv" id="ig-ativo"></section><section class="ig-painel ig-inv" id="ig-estoque"></section>
        </div>
      </div>
    </div>
    <div class="ig-tip d-none" id="ig-tip"></div>
    <section class="ig-painel ig-pop d-none" id="ig-pop" role="dialog" aria-label="Item escolhido">
      <div class="ig-tit"><i class="bi bi-hand-index"></i> Item<button type="button" class="ig-x" data-fecha-pop aria-label="Fechar"><i class="bi bi-x-lg"></i></button></div>
      <div id="ig-det" class="ig-det-corpo"></div>
    </section>
    <aside class="ig-painel ig-gaveta" id="ig-gaveta" hidden aria-label="Log / histórico">
      <div class="ig-tit"><i class="bi bi-journal-text"></i> Log / histórico<button type="button" class="ig-x" data-fecha-log aria-label="Fechar"><i class="bi bi-x-lg"></i></button></div>
      <div id="ig-log" class="ig-log-corpo"></div>
    </aside>
  </div>`;
  const raiz = el.querySelector('.ig');
  // celular: local e pessoas numa folha que sobe de baixo (escolher fecha)
  raiz.insertAdjacentHTML('beforeend', '<div class="ig-fundo-folha" data-fecha-folha></div>');
  el.querySelector('#ig-trocar').addEventListener('click', () => raiz.classList.add('lado-aberto'));
  raiz.querySelector('[data-fecha-folha]').addEventListener('click', () => raiz.classList.remove('lado-aberto'));
  el.querySelector('#ig-lado').addEventListener('click', (e) => { if (e.target.closest('.ig-loc, .ig-pessoa')) setTimeout(() => raiz.classList.remove('lado-aberto'), 120); });
  const tip = el.querySelector('#ig-tip');
  // Locais ou Pessoas: a aba que a pessoa abriu; se nunca escolheu, a do que está selecionado
  const abaLado = () => (restrito ? 'locais' : prefs.ladoAba || (prefs.sel?.tipo === 'pessoa' ? 'pessoas' : 'locais'));
  function pintarAbaLado() {
    if (restrito) return;
    const a = abaLado();
    el.querySelectorAll('[data-lado-aba]').forEach((b) => { const on = b.dataset.ladoAba === a; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    el.querySelector('#ig-locais').hidden = a !== 'locais';
    el.querySelector('#ig-pessoas').hidden = a !== 'pessoas';
    el.querySelector('#ig-setores').hidden = a !== 'setores';
    el.querySelector('[data-busca="emp"]').hidden = a !== 'locais';
    el.querySelector('[data-busca="pes"]').hidden = a !== 'pessoas' && a !== 'setores';
  }
  pintarAbaLado();
  const selEnt = el.querySelector('#ig-ent');

  // ---------- dados ----------
  let ents = []; let locs = []; let cont = { locais: [], pessoas: [] };
  const pessoasPorEnt = new Map(); // id da empresa -> pessoas (carrega quando o grupo dela abre ou na busca)
  let itens = []; let orcim = []; let movs = []; let selecionado = null;
  // o que chegou na ORCIM por chamado (pedido "Na ORCIM" e equipamento em manutenção): aparece no Estoque da ORCIM,
  //   com o número do chamado, mas não arrasta (segue o caminho do chamado)
  let orcimCham = [];
  const listaOrcim = () => orcim.map((a) => ({ ...a, entity_id: null, location_id: null, _situ: 'livre' })).concat(orcimCham.map((a) => ({
    ...a, _cham: true, _situ: SITU_DE[a.origem] || 'separado', manut_status: a.origem === 'manutencao' ? a.etapa : null,
    pedido_status: a.origem === 'manutencao' ? null : a.origem === 'chegando' ? 'comprado' : 'chegou',
    pedido_ticket_id: a.origem === 'manutencao' ? null : a.ticket_id,
  })));
  async function carregarOrcim() {
    try { const r = await API.get('/orcim'); orcim = r.itens || []; orcimCham = r.de_chamados || []; } catch { orcim = []; orcimCham = []; }
  }
  const logSessao = [];
  try {
    [ents, locs] = await Promise.all([API.get('/entities').catch(() => []), API.get('/locations?active=true').catch(() => [])]);
  } catch { /* sem listas */ }
  ents = ents.filter((e) => e.active);
  selEnt.innerHTML = '<option value="">Todas as empresas</option>' + ents.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
  if (user.role === 'client') { prefs.ent = String(user.entity_id || ''); selEnt.disabled = true; }
  selEnt.value = prefs.ent || '';
  if (restrito) locs = locs.filter((l) => permitidos.includes(String(l.id)));
  const locPorId = new Map(locs.map((l) => [String(l.id), l]));
  const entNome = (id) => (ents.find((e) => String(e.id) === String(id)) || {}).name || '';
  const principal = (n) => (/beija/i.test(n || '') ? 0 : 1);
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nf = (n) => Number(n || 0).toLocaleString('pt-BR');

  // escolha inicial: o local do Usuário, o que estava escolhido ou o primeiro local com itens
  const escolherInicial = () => {
    if (doLocal) { prefs.sel = { tipo: 'local', id: String(user.location_id || '') }; return; }
    if (prefs.sel && (prefs.sel.tipo === 'pessoa' || prefs.sel.tipo === 'semlocal' || (prefs.sel.tipo === 'orcim' && veOrcim) || locPorId.has(String(prefs.sel.id)))) return;
    const comItens = cont.locais.filter((c) => c.location_id && (c.ativo || c.estoque) && locPorId.has(String(c.location_id)))
      .sort((a, b) => principal(entNome(a.entity_id)) - principal(entNome(b.entity_id)) || (b.ativo + b.estoque) - (a.ativo + a.estoque));
    prefs.sel = comItens.length ? { tipo: 'local', id: String(comItens[0].location_id) } : (locs[0] ? { tipo: 'local', id: String(locs[0].id) } : null);
  };
  // empresa em foco (para a lista de pessoas): a do filtro ou a do local escolhido
  const entFoco = () => prefs.ent || (prefs.sel && prefs.sel.tipo === 'local' ? String((locPorId.get(String(prefs.sel.id)) || {}).entity_id || '') : prefs.sel?.ent || '') || String(user.entity_id || '');

  async function carregarContagem() {
    try { cont = await API.get('/inventory/contagem'); } catch { cont = { locais: [], pessoas: [] }; }
  }
  // empresas que aparecem (o filtro de empresa vale para as duas listas)
  const entsVisiveis = () => ents.filter((e) => !prefs.ent || String(e.id) === String(prefs.ent)).map((e) => String(e.id))
    .sort((a, b) => principal(entNome(a)) - principal(entNome(b)) || entNome(a).localeCompare(entNome(b)));
  // acordeão: o que a pessoa abriu ou fechou; se nunca mexeu, abre a empresa do local escolhido (ou a única)
  const empAberta = (eid, total) => (prefs.abertas[eid] !== undefined ? prefs.abertas[eid]
    : total === 1 || (prefs.sel?.tipo === 'local' && String((locPorId.get(String(prefs.sel.id)) || {}).entity_id) === String(eid)));
  const pesAberta = (eid) => (prefs.pesAbertas[eid] !== undefined ? prefs.pesAbertas[eid] : eid === entFoco() || entsVisiveis().length === 1);
  async function carregarPessoas(todas = false) {
    if (restrito) return;
    const faltam = entsVisiveis().filter((eid) => (todas || pesAberta(eid)) && !pessoasPorEnt.has(eid));
    await Promise.all(faltam.map(async (eid) => {
      try { pessoasPorEnt.set(eid, await API.get(`/inventory/pessoas?entity_id=${eid}`)); } catch { pessoasPorEnt.set(eid, []); }
    }));
  }
  async function carregarItens() {
    const p = new URLSearchParams({ limit: '500' });
    if (buscando()) { if (prefs.q) p.set('q', prefs.q); if (prefs.comp) p.set('completar', '1'); if (prefs.ent) p.set('entity_id', prefs.ent); } else if (!prefs.sel || prefs.sel.tipo === 'orcim') { itens = []; if (veOrcim) await carregarOrcim(); return; } else if (prefs.sel.tipo === 'semlocal') { p.set('sem_local', '1'); p.set('entity_id', prefs.sel.ent); } else if (prefs.sel.tipo === 'local') p.set('location_id', prefs.sel.id);
    else if (prefs.sel.uid) { p.set('responsible_user_id', prefs.sel.uid); if (prefs.sel.pessoa) p.set('pessoa_setor', prefs.sel.pessoa); }
    else p.set('dono_nome', prefs.sel.nome);
    try { itens = await API.get(`/inventory/assets?${p}`); } catch (e) { itens = []; showError(e); }
    // o Estoque da ORCIM sempre (a linha dele na lista mostra quanto tem)
    if (veOrcim) await carregarOrcim();
  }
  async function carregarLog() {
    try { movs = await API.get('/stock/movements'); } catch { movs = []; }
  }

  // ---------- esquerda: empresas e locais, pessoas ----------
  // cabeçalho de empresa no acordeão: seta, ícone, nome e um número (localidades ou pessoas)
  const cabEmpresa = (eid, attr, aberta, icone, n, tituloN, iconeN) => `<button type="button" class="ig-emp-cab" ${attr}="${eid}" data-emp-info="${eid}" aria-expanded="${aberta}">
      <i class="bi bi-chevron-down ig-seta"></i><span class="ig-emp-ico bi ${icone}" aria-hidden="true"></span>
      <b>${esc(entNome(eid) || 'Empresa')}</b><span class="ig-emp-n" title="${esc(tituloN)}"><span class="bi ${iconeN}" aria-hidden="true"></span>${n}</span></button>`;

  function desenharLocais() {
    const box = el.querySelector('#ig-locais');
    const porLoc = new Map(cont.locais.map((c) => [String(c.location_id), c]));
    const busca = semAcento((el.querySelector('#ig-lq')?.value || '').trim());
    const grupos = new Map();
    locs.filter((l) => !prefs.ent || String(l.entity_id) === String(prefs.ent)).forEach((l) => {
      const k = String(l.entity_id);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(l);
    });
    const lista = [...grupos.entries()].sort((a, b) => principal(entNome(a[0])) - principal(entNome(b[0])) || entNome(a[0]).localeCompare(entNome(b[0])));
    if (!lista.length) { box.innerHTML = '<div class="ig-vazio-tx">Nenhum local.</div>'; return; }
    // acordeão: clicar na empresa (ex.: Grupo Beija-flor) abre e fecha os locais dela
    const html = lista.map(([eid, ls]) => {
      const daEmpresa = busca && semAcento(entNome(eid)).includes(busca);
      const ver = !busca || daEmpresa ? ls : ls.filter((l) => semAcento(`${l.name} ${l.city || ''} ${l.code || ''}`).includes(busca));
      if (busca && !ver.length) return '';
      const aberta = busca ? true : empAberta(eid, lista.length);
      return `<div class="ig-emp ${aberta ? '' : 'fechada'}" data-emp="${eid}">
        ${cabEmpresa(eid, 'data-abre-emp', aberta, 'bi-buildings-fill', ls.length, `${ls.length} localidade(s)`, 'bi-geo-alt-fill')}
        <div class="ig-emp-locais">${linhaSemLocal(eid, busca)}${ver.sort((a, b) => a.name.localeCompare(b.name)).map((l) => {
          const c = porLoc.get(String(l.id)) || { ativo: 0, estoque: 0 };
          const sel = prefs.sel && prefs.sel.tipo === 'local' && String(prefs.sel.id) === String(l.id) && !buscando();
          return `<button type="button" class="ig-loc ${sel ? 'sel' : ''} ${selOrcim() && String(prefs.destino || '') === String(l.id) ? 'ig-destino' : ''}" data-loc="${l.id}" data-ent="${l.entity_id}">
            <i class="bi bi-geo-alt-fill"></i><span class="ig-loc-nome">${esc(l.name)}</span>
            <span class="ig-loc-n">${c.ativo ? `<span data-dica="Em uso" aria-label="${c.ativo} em uso"><i class="bi bi-pc-display"></i>${c.ativo}</span>` : ''}${c.estoque && veEstoque ? `<span data-dica="No estoque" aria-label="${c.estoque} no estoque"><i class="bi bi-box-seam"></i>${c.estoque}</span>` : ''}</span></button>`;
        }).join('')}</div></div>`;
    }).join('');
    box.innerHTML = html || '<div class="ig-vazio-tx">Nada encontrado.</div>';
  }
  // itens da empresa sem local e sem pessoa: uma linha destacada no topo dos locais dela (para arrumar)
  function linhaSemLocal(eid, busca) {
    const n = ((cont.sem_local || []).find((x) => String(x.entity_id) === String(eid)) || {}).n || 0;
    if (!n || restrito || (busca && !'sem local nem pessoa'.includes(busca))) return '';
    const sel = !buscando() && prefs.sel?.tipo === 'semlocal' && String(prefs.sel.ent) === String(eid);
    return `<button type="button" class="ig-loc ig-loc-semlocal ${sel ? 'sel' : ''}" data-semlocal="${eid}" title="Itens desta empresa que não estão em nenhum local nem com ninguém: abra cada um e diga onde fica">
        <i class="bi bi-exclamation-triangle-fill"></i><span class="ig-loc-nome">Sem local nem pessoa<small>diga onde cada um fica</small></span><span class="ig-loc-n"><span>${n}</span></span></button>`;
  }
  // (09/12/2026) conta de setor: perfil Usuário com local no cadastro, que não é a conta do próprio posto (vai na aba Setores)
  const ehSetor = (p) => p.role === 'client' && !!p.conta_setor && !!p.location_id; // (10/12/2026) a marca do cadastro
  // quantos itens ficam com a pessoa (usuário cadastrado ou só o nome)
  const itensDaPessoa = (eid, uid, nome) => cont.pessoas.filter((p) => String(p.entity_id) === String(eid)
    && (uid ? String(p.responsible_user_id) === String(uid) : !p.responsible_user_id && p.dono_nome === nome)).reduce((s, p) => s + p.n, 0);
  function desenharPessoas() {
    const box = el.querySelector('#ig-pessoas');
    if (!box) return;
    const busca = semAcento((el.querySelector('#ig-pq')?.value || '').trim());
    const eids = entsVisiveis();
    // por empresa, também em acordeão; cada pessoa com o número de itens que ficam com ela
    const html = eids.map((eid) => {
      const cadastradas = pessoasPorEnt.get(eid) && pessoasPorEnt.get(eid).filter((p) => !ehSetor(p)); // as contas de setor vão na aba Setores
      const semCadastro = [...new Set(cont.pessoas.filter((p) => String(p.entity_id) === eid && !p.responsible_user_id && p.dono_nome).map((p) => p.dono_nome))];
      const aberta = busca ? true : pesAberta(eid);
      let corpo = '';
      let total = cadastradas ? cadastradas.length + semCadastro.length : '…';
      if (!cadastradas) {
        if (busca) return '';
        corpo = aberta ? esqueleto('mini') : '';
      } else {
        const lista = [
          ...cadastradas.map((p) => ({ uid: String(p.id), nome: p.name, sub: p.location_name || Roles.label(p), n: itensDaPessoa(eid, p.id) })),
          ...semCadastro.map((nome) => ({ uid: '', nome, sub: 'sem cadastro', n: itensDaPessoa(eid, null, nome) })),
        ].filter((p) => !busca || semAcento(p.nome).includes(busca))
          .sort((a, b) => (b.n > 0) - (a.n > 0) || a.nome.localeCompare(b.nome));
        if (busca && !lista.length) return '';
        if (busca) total = lista.length;
        corpo = lista.length ? lista.slice(0, 300).map((p) => {
          const sel = prefs.sel && prefs.sel.tipo === 'pessoa' && !buscando() && (p.uid ? String(prefs.sel.uid) === p.uid : !prefs.sel.uid && prefs.sel.nome === p.nome);
          return `<button type="button" class="ig-pessoa ${sel ? 'sel' : ''} ${p.n ? '' : 'sem'}" ${p.uid ? `data-uid="${p.uid}"` : `data-nome="${esc(p.nome)}"`} data-ent="${eid}">
            <i class="bi ${p.uid ? 'bi-person-fill' : 'bi-person'}"></i><span class="ig-loc-nome">${esc(p.nome)}<small>${esc(p.sub)}</small></span>
            <span class="ig-loc-n"><span class="${p.n ? '' : 'zero'}" data-dica="Itens com ela" aria-label="${p.n} item(ns) com essa pessoa"><i class="bi bi-backpack"></i>${p.n}</span></span></button>`;
        }).join('') : '<div class="ig-vazio-tx">Ninguém cadastrado.</div>';
      }
      return `<div class="ig-emp ${aberta ? '' : 'fechada'}" data-emp-pes="${eid}">
        ${cabEmpresa(eid, 'data-abre-pes', aberta, 'bi-people-fill', total, 'pessoas', 'bi-person-fill')}
        <div class="ig-emp-locais">${corpo}</div></div>`;
    }).join('');
    box.innerHTML = html || '<div class="ig-vazio-tx">Ninguém encontrado.</div>';
    desenharSetores();
  }
  // (09/12/2026) aba Setores: as contas de setor de cada empresa, com o local e quantos itens ficam com cada uma
  function desenharSetores() {
    const box = el.querySelector('#ig-setores');
    if (!box) return;
    const busca = semAcento((el.querySelector('#ig-pq')?.value || '').trim());
    const html = entsVisiveis().map((eid) => {
      const todas = pessoasPorEnt.get(eid);
      const aberta = busca ? true : pesAberta(eid);
      let corpo = ''; let total = '…';
      if (!todas) {
        if (busca) return '';
        corpo = aberta ? esqueleto('mini') : '';
      } else {
        // (09/12/2026) cada setor com as pessoas dele (as cadastradas e quem já tem item com o setor)
        const comItem = (uid) => [...new Set(cont.pessoas.filter((r) => String(r.responsible_user_id) === String(uid) && r.pessoa_setor).map((r) => r.pessoa_setor))];
        const itensPessoa = (uid, nome) => cont.pessoas.filter((r) => String(r.responsible_user_id) === String(uid) && String(r.pessoa_setor || '').toLowerCase() === nome.toLowerCase()).reduce((s, r) => s + r.n, 0);
        const lista = todas.filter(ehSetor).map((p) => {
          const nomes = [...new Map([...(p.pessoas_setor || []), ...comItem(p.id)].map((x) => [x.toLowerCase(), x])).values()].sort((a, b) => a.localeCompare(b));
          return { uid: String(p.id), nome: p.name, sub: p.location_name || '', n: itensDaPessoa(eid, p.id), pessoas: nomes.map((x) => ({ nome: x, n: itensPessoa(p.id, x) })) };
        })
          .filter((p) => !busca || semAcento(`${p.nome} ${p.sub} ${p.pessoas.map((x) => x.nome).join(' ')}`).includes(busca))
          .sort((a, b) => a.sub.localeCompare(b.sub) || a.nome.localeCompare(b.nome));
        if (busca && !lista.length) return '';
        total = lista.length;
        corpo = lista.length ? lista.map((p) => {
          const sel = prefs.sel && prefs.sel.tipo === 'pessoa' && !buscando() && String(prefs.sel.uid) === p.uid && !prefs.sel.pessoa;
          return `<button type="button" class="ig-pessoa ig-setor ${sel ? 'sel' : ''} ${p.n ? '' : 'sem'}" data-uid="${p.uid}" data-ent="${eid}">
            <i class="bi bi-diagram-3-fill"></i><span class="ig-loc-nome">${esc(p.nome)}<small><i class="bi bi-geo-alt"></i> ${esc(p.sub)}${p.pessoas.length ? ` · ${p.pessoas.length} ${p.pessoas.length === 1 ? 'pessoa' : 'pessoas'}` : ''}</small></span>
            <span class="ig-loc-n"><span class="${p.n ? '' : 'zero'}" data-dica="Itens com o setor" aria-label="${p.n} item(ns) com esse setor"><i class="bi bi-backpack"></i>${p.n}</span></span></button>
            ${p.pessoas.map((x) => {
              const selP = prefs.sel && prefs.sel.tipo === 'pessoa' && !buscando() && String(prefs.sel.uid) === p.uid && String(prefs.sel.pessoa || '').toLowerCase() === x.nome.toLowerCase();
              return `<button type="button" class="ig-pessoa ig-setor-pessoa ${selP ? 'sel' : ''} ${x.n ? '' : 'sem'}" data-uid="${p.uid}" data-pessoa="${esc(x.nome)}" data-mostra="${esc(`${x.nome} · ${p.nome}`)}" data-ent="${eid}">
                <i class="bi bi-person"></i><span class="ig-loc-nome">${esc(x.nome)}<small>${esc(p.nome)}</small></span>
                <span class="ig-loc-n"><span class="${x.n ? '' : 'zero'}" data-dica="Itens com a pessoa" aria-label="${x.n} item(ns) com essa pessoa"><i class="bi bi-backpack"></i>${x.n}</span></span></button>`;
            }).join('')}`;
        }).join('') : '<div class="ig-vazio-tx">Nenhuma conta de setor nesta empresa.</div>';
      }
      return `<div class="ig-emp ${aberta ? '' : 'fechada'}" data-emp-pes="${eid}">
        ${cabEmpresa(eid, 'data-abre-pes', aberta, 'bi-diagram-3-fill', total, 'setores', 'bi-diagram-3')}
        <div class="ig-emp-locais">${corpo}</div></div>`;
    }).join('');
    box.innerHTML = html || '<div class="ig-vazio-tx">Nenhum setor encontrado.</div>';
  }

  // cartão de informações ao passar o mouse num local, numa empresa ou numa pessoa (como nos itens)
  function dicaLista(alvo) {
    if (!el.querySelector('#ig-pop').classList.contains('d-none')) { tip.classList.add('d-none'); return; }
    const sem = (t) => `<span class="ig-tip-sem">${t}</span>`;
    let cab; let ico; let desc = []; let stats = []; let pe = '';
    if (alvo.classList.contains('ig-loc')) {
      const l = locPorId.get(String(alvo.dataset.loc));
      if (!l) return;
      const c = cont.locais.find((x) => String(x.location_id) === String(l.id)) || { ativo: 0, estoque: 0 };
      const gente = pessoasPorEnt.get(String(l.entity_id));
      const comPessoas = gente ? gente.filter((p) => String(p.location_id) === String(l.id)).length : null;
      cab = l.name; ico = 'bi-geo-alt-fill';
      desc = [`<span class="ig-tip-grupo"><span class="bi bi-buildings"></span> ${esc(entNome(l.entity_id))}</span>`,
        l.address ? `<span>${esc(l.address)}</span>` : '', l.city || l.state ? `<span>${esc([l.city, l.state].filter(Boolean).join(' / '))}</span>` : '',
        l.cep ? `<span>CEP ${esc(l.cep)}</span>` : '', l.code ? `<span>Código ${esc(l.code)}</span>` : ''];
      stats = [['Em uso', `<span class="bi bi-pc-display"></span> ${nf(c.ativo)} item(ns)`], ['No estoque', `<span class="bi bi-box-seam"></span> ${nf(c.estoque)} item(ns)`],
        comPessoas !== null ? ['Pessoas', `<span class="bi bi-people"></span> ${comPessoas} cadastrada(s) aqui`] : null,
        l.latitude == null || l.latitude === '' ? ['Mapa', sem('sem coordenadas (fica fora das rotas)')] : null];
      pe = `Clique para ver o inventário${podeMexer ? ' · solte um item aqui para transferir' : ''}`;
    } else if (alvo.classList.contains('ig-pessoa')) {
      const eid = String(alvo.dataset.ent);
      const p = alvo.dataset.uid ? (pessoasPorEnt.get(eid) || []).find((x) => String(x.id) === String(alvo.dataset.uid)) : null;
      const n = itensDaPessoa(eid, alvo.dataset.uid, alvo.dataset.nome);
      cab = p ? p.name : alvo.dataset.nome; ico = p ? 'bi-person-fill' : 'bi-person';
      desc = [`<span class="ig-tip-grupo"><span class="bi bi-person-badge"></span> ${p ? esc(Roles.label(p)) : 'Sem cadastro no sistema'}</span>`,
        `<span><span class="bi bi-buildings"></span> ${esc(entNome(eid))}</span>`,
        p && p.location_name ? `<span><span class="bi bi-geo-alt"></span> ${esc(p.location_name)}</span>` : ''];
      stats = [['Itens com ela', `<span class="bi bi-backpack"></span> ${nf(n)}`], ['Perfil', p ? esc(Roles.label(p)) : sem('só o nome, escrito no item')],
        ['Local', p && p.location_name ? esc(p.location_name) : sem('sem local no cadastro')]];
      pe = `Clique para ver os itens${podeMexer ? ' · solte um item em uso aqui para deixar com ela' : ''}`;
    } else {
      const eid = String(alvo.dataset.empInfo);
      const e = ents.find((x) => String(x.id) === eid) || {};
      const c = cont.locais.filter((x) => String(x.entity_id) === eid);
      const gente = pessoasPorEnt.get(eid);
      cab = e.name || entNome(eid) || 'Empresa'; ico = 'bi-buildings-fill';
      desc = [e.description ? `<span>${esc(e.description)}</span>` : '', e.address ? `<span>${esc(e.address)}</span>` : '',
        e.phone ? `<span><span class="bi bi-telephone"></span> ${esc((fmtWhatsapp(e.phone) || e.phone))}</span>` : '', e.email ? `<span><span class="bi bi-envelope"></span> ${esc(e.email)}</span>` : ''];
      stats = [['Locais', `<span class="bi bi-geo-alt"></span> ${nf(locs.filter((l) => String(l.entity_id) === eid).length)}`],
        ['Em uso', `<span class="bi bi-pc-display"></span> ${nf(c.reduce((s, x) => s + x.ativo, 0))} item(ns)`],
        ['No estoque', `<span class="bi bi-box-seam"></span> ${nf(c.reduce((s, x) => s + x.estoque, 0))} item(ns)`],
        ['Com pessoas', `<span class="bi bi-backpack"></span> ${nf(cont.pessoas.filter((x) => String(x.entity_id) === eid).reduce((s, x) => s + x.n, 0))} item(ns)`],
        gente ? ['Pessoas', `<span class="bi bi-people"></span> ${nf(gente.length)} cadastrada(s)`] : null];
      pe = 'Clique para abrir ou fechar a lista';
    }
    desc = desc.filter(Boolean);
    tip.innerHTML = `<div class="ig-tip-cab"><b>${esc(cab)}</b></div>
      <div class="ig-tip-corpo"><div class="ig-tip-img ig-tip-lugar"><span class="bi ${ico}"></span></div>
        <div class="ig-tip-desc">${desc.length ? desc.join('') : sem('Sem mais informações.')}</div></div>
      <dl class="ig-tip-stats">${stats.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${pe ? `<em>${pe}</em>` : ''}`;
    tip.classList.remove('d-none');
    // fica parado ao lado da linha (a lista está à esquerda: o cartão abre à direita)
    const r = alvo.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.right + 10; if (x + w > innerWidth - 8) x = Math.max(8, r.left - w - 10);
    const y = Math.min(Math.max(8, r.top - 4), innerHeight - h - 8);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  }

  // ---------- altura: o corpo ocupa até o fim da tela ----------
  function ajustarAltura() {
    const corpo = el.querySelector('.ig-corpo');
    if (!corpo || window.innerWidth < 992) { if (corpo) corpo.style.height = ''; return; }
    const topo = corpo.getBoundingClientRect().top + window.scrollY;
    // com a ficha aberta na direita o topo quebra em mais linhas: a altura mínima maior deixa a grade dos dois
    //   painéis com espaço (a página rola um pouco)
    const minimo = document.body.classList.contains('ij-lado-on') ? 660 : 480;
    corpo.style.height = `${Math.max(minimo, window.innerHeight - topo - 16)}px`;
  }

  // ---------- centro: painéis Ativo e Estoque ----------
  const palavra = (nome) => {
    const w = String(nome || '').toUpperCase().replace(/[^A-ZÀ-Ú0-9 ]/g, ' ').split(/\s+/).find((x) => x.length > 2 && !/^(DE|DA|DO|COM|PARA|SEM)$/.test(x));
    return w || 'OUTROS';
  };
  const titulo = (s) => s.charAt(0) + s.slice(1).toLowerCase();
  // ícone pelo nome do item (teclado, cabo, fone, toner...); se não reconhecer, o da categoria
  const ICONE_NOME = [[/MOUSE/, 'bi-mouse2'], [/TECLAD/, 'bi-keyboard'], [/HEADSET|\bFONE\b|FONES/, 'bi-headset'], [/WEBCAM|CAMERA/, 'bi-webcam'],
    [/CABO|PATCH|\bHDMI\b|\bVGA\b|EXTENSAO|ADAPTADOR/, 'bi-plug'], [/PAPEL|\bA4\b|BOBINA|ETIQUETA/, 'bi-file-earmark-text'], [/TONER|CARTUCHO|TINTA|CILINDRO|\bDRUM\b/, 'bi-droplet-half'],
    [/MONITOR|\bTV\b/, 'bi-display'], [/NOTEBOOK/, 'bi-laptop'], [/CELULAR|SMARTPHONE|TABLET/, 'bi-phone'], [/ROTEADOR|SWITCH|ACCESS POINT|MODEM/, 'bi-router'],
    [/NOBREAK|ESTABILIZADOR/, 'bi-battery-charging'], [/IMPRESSORA/, 'bi-printer'], [/LEITOR|SCANNER/, 'bi-upc-scan'], [/\bSSD\b|\bHD\b|PENDRIVE|MEMORIA/, 'bi-device-ssd'],
    [/FONTE|CARREGADOR/, 'bi-lightning-charge'], [/CAIXA DE SOM|SOM\b/, 'bi-speaker'], [/MICROFONE/, 'bi-mic']];
  const icone = (a) => {
    const escolhido = window.iconeEscolhido && iconeEscolhido(a.name); // o ícone escolhido no cadastro de materiais
    if (escolhido) return escolhido;
    const n = String(a.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const achou = ICONE_NOME.find(([re]) => re.test(n));
    return achou ? achou[1] : INV_ICONES[a.type] || 'bi-box';
  };
  // três grupos de item, cada um com a sua cor:
  //   com etiqueta (equipamentos específicos e maiores: PCs, impressoras...), sem etiqueta (periféricos, contados por quantidade)
  //   e consumíveis (papel, toner, drum...)
  const CONSUMIVEL = /TONER|CARTUCHO|TINTA|CILINDRO|\bDRUM\b|PAPEL|\bA4\b|BOBINA|ETIQUETA|PILHA|BATERIA|FITA|REFIL/;
  //   (os mesmos nomes e ícones de Cadastros > Materiais: Equipamentos, Periféricos e Consumíveis)
  const GRUPOS = { etq: ['Equipamento', 'bi-pc-display'], sem: ['Periférico', 'bi-mouse2'], cons: ['Consumível', 'bi-droplet-half'] };
  const grupo = (a) => {
    // (03/12/2026) a categoria diz o tipo (Cadastros > Materiais > Categorias): consumível e periférico pela categoria;
    //   nas genéricas (Outro, Periférico / acessório) continua valendo o nome (toner, bobina... são consumíveis)
    const g = INV_GRUPO[a.type];
    if (g === 'consumivel') return 'cons';
    const generica = !g || a.type === 'OTHER' || a.type === 'PERIPHERAL';
    const n = String(a.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (generica && CONSUMIVEL.test(n)) return 'cons';
    if (g === 'periferico') return a.asset_tag ? 'etq' : 'sem';
    if (a.asset_tag || a.controle !== 'quantidade') return 'etq';
    return 'sem';
  };
  // ícone do quadradinho: consumível usa o escolhido no cadastro, o da categoria dele ou o de Consumíveis
  const iconeSlot = (a) => (grupo(a) !== 'cons' ? icone(a)
    : (window.iconeEscolhido && iconeEscolhido(a.name)) || (INV_GRUPO[a.type] === 'consumivel' && INV_ICONES[a.type]) || GRUPOS.cons[1]);
  function slot(a, origem, fixo) {
    // fixo: aparece, mas não arrasta (ainda não chegou no posto, ou está fora dele para conserto)
    const arrasta = !fixo && (origem === 'orcim' ? podeMexer && !a._cham : (podeMexer || (podeRetirar && origem === 'estoque')));
    // na ORCIM por chamado: o ingresso com o número do chamado no canto
    const praOnde = a.location_name || 'o posto do chamado';
    const dicaCham = { conserto: `Na ORCIM para conserto (chamado #${a.ticket_id}): volta para ${praOnde}`, chegando: `Comprado pelo chamado #${a.ticket_id}: chega na ORCIM e vai para ${praOnde}` }[a._situ]
      || `Separado na ORCIM para o chamado #${a.ticket_id}: vai para ${praOnde}`;
    const cham = a._cham ? `<span class="ig-cham" title="${esc(dicaCham)}">${ingresso(a.ticket_id)}</span>` : '';
    const marcas = [
      a.rota ? `<i class="bi bi-truck ig-m ig-m-rota" title="Na rota ${esc(codRota(a.rota))} (${esc(diaRota(a.rota.data))})"></i>` : '',
      !a._cham && a.pedido_status && !['entregue', 'cancelado'].includes(a.pedido_status) ? '<i class="bi bi-cart3 ig-m ig-m-ped" title="Pedido"></i>' : '',

      a.responsible_name && grupo(a) !== 'etq' ? `<i class="bi bi-person-fill ig-m ig-m-pes" title="Com ${esc(Item.comQuem(a))}"></i>` : '',
      a.completar ? `<i class="bi bi-pencil-fill ig-m ig-m-comp" title="Falta ${[a.asset_tag ? '' : 'a etiqueta', a.model ? '' : 'o modelo'].filter(Boolean).join(' e ')}"></i>` : '',
    ].join('');
    // equipamento: é individual, mostra a etiqueta e, no canto, a bolinha de quem está com ele
    const equip = grupo(a) === 'etq';
    const dono = equip && a.responsible_name ? `<span class="ig-dono" style="--dono:${corDono(a.responsible_name)}" title="Com ${esc(Item.comQuem(a))}">${esc(iniciais(a.responsible_name))}</span>` : '';
    // etiqueta da ORCIM: um adesivo branco embaixo do ícone, fácil de ler
    //   sem a da ORCIM, mostra a da empresa (adesivo azul)
    const etqTx = equip ? String(a.asset_tag || a.etiqueta_empresa || '').toUpperCase() : '';
    const etq = etqTx ? `<span class="ig-etq-tag${a.asset_tag ? '' : ' emp'}" style="--n:${etqTx.length}" title="${a.asset_tag ? 'Etiqueta da ORCIM' : 'Etiqueta da empresa (falta a da ORCIM)'} ${esc(etqTx)}">${esc(etqTx)}</span>` : '';
    // em manutenção: selo no canto de cima (laranja e piscando enquanto a TI ainda tem que ir buscar)
    const [manNome, manIco] = a.manut_status ? (MANUT_ETAPAS[a.manut_status] || ['Manutenção', 'bi-tools']) : [];
    // Estoque da ORCIM: o selo da situação (livre, separado para chamado, chegando); em conserto, o selo da manutenção
    const SELO = { livre: ['bi-box', 'Livre no Estoque da ORCIM'], separado: ['bi-ticket-detailed', `Separado para o chamado #${a.ticket_id}`], chegando: ['bi-cart-check', `Comprado para o chamado #${a.ticket_id}: chegando`] };
    const selo = origem === 'orcim' && !a.manut_status && SELO[a._situ] ? `<span class="ig-situ-selo s-${a._situ}" title="${esc(SELO[a._situ][1])}"><i class="bi ${SELO[a._situ][0]}"></i></span>` : '';
    const manut = a.manut_status ? `<span class="ig-manut mt-${esc(a.manut_status)}" title="Manutenção: ${esc(manNome)}"><i class="bi ${a.manut_status === 'pedida' ? 'bi-tools' : manIco}"></i></span>` : '';
    return `<div class="ig-slot g-${grupo(a)} r-${a.manut_status ? 'cns' : RARO[a.status] || 'cz'}${fixo ? ' ig-fixo' : ''} ${selecionado && String(selecionado.id) === String(a.id) && selecionado.origem === origem ? 'sel' : ''}" data-id="${a.id}" data-origem="${origem}"
      ${arrasta ? 'draggable="true"' : ''} tabindex="0" aria-label="${esc(a.name)}">
      <i class="bi ${INV_ICONES[a.type] || 'bi-box'} ig-cat-mini" aria-hidden="true"></i>
      <i class="bi ${iconeSlot(a)} ig-ico"></i>${marcas ? `<span class="ig-marcas">${marcas}</span>` : ''}
      ${a.controle === 'quantidade' ? `<b class="ig-qtd ${Number(a.quantity) > 0 ? '' : 'zero'}">x${Number(a.quantity) || 0}</b>` : ''}${etq}${dono}${manut}${selo}${cham}
    </div>`;
  }
  // iniciais e uma cor fixa por pessoa (a bolinha do dono)
  function iniciais(nome) { const p = String(nome || '').trim().split(/\s+/).filter(Boolean); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
  function corDono(nome) { let h = 0; for (const c of String(nome || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 42%)`; }
  function porPosto(lista, situ) {
    const grupos = new Map();
    lista.forEach((a) => {
      const k = String(a.location_id || '');
      if (!grupos.has(k)) grupos.set(k, { nome: a.location_name || 'Sem local', ent: a.entity_name || '', itens: [] });
      grupos.get(k).itens.push(a);
    });
    const rotaDe = (g) => g.itens.map((a) => a.rota).filter(Boolean).sort((x, y) => String(x.data).localeCompare(String(y.data)))[0] || null;
    return [...grupos.values()].map((g) => ({ ...g, rota: rotaDe(g) }))
      .sort((x, y) => (x.rota ? 0 : 1) - (y.rota ? 0 : 1) || String(x.rota?.data || '').localeCompare(String(y.rota?.data || '')) || x.nome.localeCompare(y.nome))
      .map((g) => {
        const q = g.itens.reduce((s, a) => s + un(a), 0);
        const r = g.rota;
        const rota = r ? `<span class="ig-posto-rota" title="${esc(`Rota ${codRota(r)} · ${diaRota(r.data)}${r.tecnico ? ` · ${r.tecnico}` : ''}${situ === 'chegando' ? ' (se o item chegar na ORCIM a tempo)' : ''}`)}">${numRota(r)} ${esc(diaRota(r.data))}${r.tecnico ? ` · ${esc(String(r.tecnico).split(' ')[0])}` : ''}</span>`
          : situ === 'chegando' ? '' : '<span class="ig-posto-semrota" title="Nenhuma rota marcada passa neste posto levando o item">sem rota</span>';
        return `<div class="ig-posto-cab"><span class="ig-posto-nome"><i class="bi bi-geo-alt-fill"></i> ${esc(g.nome)}</span><small>${q} ${q === 1 ? 'item' : 'itens'}</small>${rota}</div>
          ${g.itens.map((a) => slot(a, 'orcim')).join('')}`;
      }).join('');
  }
  function painel(lado) {
    const box = el.querySelector(`#ig-${lado}`);
    const daOrcim = lado === 'estoque' && fonteDe() === 'orcim';
    let base;
    if (daOrcim) base = listaOrcim();
    else if (lado === 'ativo') base = itens.filter((a) => ATIVO.includes(a.status) || (prefs.estado && FORA.includes(a.status)));
    else base = itens.filter((a) => ESTOQUE.includes(a.status));
    if (prefs.estado) base = base.filter((a) => a.status === prefs.estado);
    if (prefs.grupo) base = base.filter((a) => grupo(a) === prefs.grupo);
    // (16/12/2026) com ou sem preço (só para quem vê os valores)
    if (prefs.preco && invVePreco()) base = base.filter((a) => (prefs.preco === 'sem') === (a.price === null || a.price === undefined || a.price === ''));
    // Estoque da ORCIM: primeiro a situação (livre, separado p/ chamados, em conserto, chegando), depois as categorias
    const contaSitu = {};
    let situ = '';
    if (daOrcim) {
      base.forEach((a) => { contaSitu[a._situ] = (contaSitu[a._situ] || 0) + un(a); });
      // Todos (padrão): tudo junto, cada item com o selo da situação; ou uma situação só
      situ = prefs.orcAba === 'todos' || SITU[prefs.orcAba] ? prefs.orcAba : 'todos';
      if (situ !== 'todos') base = base.filter((a) => a._situ === situ);
    }
    // no posto só conta o que está lá: no Ativo, o equipamento que a TI levou para conserto fica à parte;
    //   no Estoque de T.I., o que ainda vem (separado na ORCIM ou comprado) fica em "A caminho para cá"
    const longe = (a) => !daOrcim && (lado === 'ativo' ? FORA_POSTO.includes(a.manut_status) : a.status !== 'STOCK' && !prefs.estado);
    // abas de cima: categorias que existem aqui; abas de baixo: o tipo pelo nome
    // ordem do papel: PCs e Periféricos primeiro no Ativo; Impressoras (toner, drum) primeiro no Estoque
    const ordem = lado === 'estoque' ? ORDEM_ESTOQUE : ORDEM_ATIVO;
    const pos = (c) => { const i = ordem.indexOf(c); return i < 0 ? 99 : i; };
    const cats = [...new Set(base.map((a) => a.type))].sort((x, y) => pos(x) - pos(y) || nomeCat(x).localeCompare(nomeCat(y)));
    let aba = prefs.aba[lado]; if (aba !== 'todos' && !cats.includes(aba)) aba = 'todos';
    const daAba = base.filter((a) => aba === 'todos' || a.type === aba);
    const conta = {}; daAba.forEach((a) => { const w = palavra(a.name); conta[w] = (conta[w] || 0) + un(a); });
    const subs = Object.entries(conta).sort((x, y) => y[1] - x[1]).map(([w]) => w);
    let sub = prefs.sub[lado]; if (sub && !subs.includes(sub)) sub = '';
    const ORDEM_SITU = ['livre', 'separado', 'conserto', 'chegando'];
    const mostrar = daAba.filter((a) => !sub || palavra(a.name) === sub).sort((x, y) => (daOrcim && situ === 'todos' ? ORDEM_SITU.indexOf(x._situ) - ORDEM_SITU.indexOf(y._situ) : 0)
      || pos(x.type) - pos(y.type) || String(x.name).localeCompare(String(y.name)));
    const aqui = mostrar.filter((a) => !longe(a));
    const vem = mostrar.filter(longe);
    const total = aqui.reduce((s, a) => s + un(a), 0);
    const totalVem = vem.reduce((s, a) => s + un(a), 0);
    const tit = lado === 'ativo' ? '<i class="bi bi-pc-display"></i> Ativo' : daOrcim ? '<i class="bi bi-boxes"></i> Estoque da ORCIM' : '<i class="bi bi-box-seam"></i> Estoque de T.I.';
    // cada inventário com a sua cor: Ativo (verde), Estoque de T.I. (azul) e Estoque da ORCIM (roxo)
    box.dataset.tipo = lado === 'ativo' ? 'ativo' : daOrcim ? 'orcim' : 'estoque';
    const podeSoltar = lado === 'ativo' ? (podeMexer || podeRetirar) : podeMexer;
    const totalLado = base.filter((a) => !longe(a)).reduce((s2, a) => s2 + un(a), 0);
    const abasSitu = daOrcim ? `<div class="ig-situ" role="tablist" aria-label="Situação no Estoque da ORCIM">${[['todos', ['Todos', 'bi-grid-3x3-gap-fill', 'Tudo o que está no Estoque da ORCIM, com o selo da situação em cada item']], ...Object.entries(SITU)].map(([k, [nome, ic, dica]]) => `<button type="button" role="tab" aria-selected="${situ === k}" data-orcaba="${k}" class="s-${k} ${situ === k ? 'on' : ''}" title="${esc(dica)}"><i class="bi ${ic}"></i> ${esc(nome)} <small>${k === 'todos' ? Object.values(contaSitu).reduce((s, n) => s + n, 0) : contaSitu[k] || 0}</small></button>`).join('')}</div>` : '';
    // a grade: livre e o posto como sempre; separado, conserto e chegando agrupados pelo posto de destino
    const grade = daOrcim && !['livre', 'todos'].includes(situ)
      ? `<div class="ig-grade ig-grade-postos sem-encher" data-drop="${lado}" data-nao-solta="1">${porPosto(aqui, situ) || `<div class="ig-posto-vazio"><i class="bi ${SITU[situ][1]}"></i> Nada ${{ separado: 'separado para chamado', conserto: 'em conserto', chegando: 'chegando' }[situ]} agora.</div>`}</div>`
      : `<div class="ig-grade" data-drop="${lado}" ${podeSoltar ? '' : 'data-nao-solta="1"'}>${aqui.map((a) => slot(a, daOrcim ? 'orcim' : lado)).join('')}</div>`;
    const faixa = vem.length ? `<section class="ig-faixa ig-faixa-${lado}">
        <div class="ig-faixa-cab">${lado === 'ativo'
    ? `<i class="bi bi-tools"></i> Fora do posto <b>${totalVem}</b><small>na ORCIM para conserto ou voltando; continua sendo deste local</small>`
    : `<i class="bi bi-truck"></i> A caminho para cá <b>${totalVem}</b><small>separado na ORCIM ou comprado; entra no estoque quando chegar</small>`}</div>
        <div class="ig-grade sem-encher">${vem.map((a) => slot(a, lado, true)).join('')}</div>
      </section>` : '';
    const nomeAba = aba === 'todos' ? 'Todos' : nomeCat(aba);
    // estrutura de inventário de jogo: uma fileira de ícones (categorias), o nome da categoria escolhida
    // embaixo, os tipos e, no rodapé, quantos itens aparecem de quantos tem
    // (07/12/2026) uma frase curta embaixo do título dizendo o que é cada inventário (só Ativo e Estoque de T.I.)
    const subTit = lado === 'ativo'
      ? 'O que está em uso no local agora: computadores, impressoras, celulares e outros equipamentos do dia a dia.'
      : daOrcim ? '' : 'O que está guardado no local, pronto para usar quando precisar. Tirar daqui para usar é dar baixa, com o motivo.';
    box.innerHTML = `<div class="ig-tit">${tit}${subTit ? `<small class="ig-tit-sub">${subTit}</small>` : ''}</div>${abasSitu}
      <div class="ig-abas">
        <div class="ig-abas-l1 ig-icones" role="tablist" aria-label="Categorias">
          <button type="button" role="tab" aria-selected="${aba === 'todos'}" data-aba="todos" class="${aba === 'todos' ? 'on' : ''}" title="Todos" aria-label="Todos"><i class="bi bi-grid-3x3-gap-fill"></i></button>
          ${cats.map((c) => `<button type="button" role="tab" aria-selected="${aba === c}" data-aba="${c}" class="${aba === c ? 'on' : ''}" title="${esc(nomeCat(c))}" aria-label="${esc(nomeCat(c))}"><i class="bi ${INV_ICONES[c] || 'bi-box'}"></i></button>`).join('')}
        </div>
        <div class="ig-aba-nome">${esc(nomeAba)}</div>
        <div class="ig-abas-l2">${subs.slice(0, 8).map((w) => `<button type="button" data-sub="${esc(w)}" class="${sub === w ? 'on' : ''}">${esc(titulo(w))} <small>${conta[w]}</small></button>`).join('')}${subs.length > 8 ? `<span class="ig-mais">+${subs.length - 8}</span>` : ''}</div>
      </div>
      ${grade}${faixa}
      <div class="ig-rodape"><i class="bi bi-box-seam"></i> <b>${total}</b> / ${totalLado} ${totalLado === 1 ? 'item' : 'itens'}${totalVem ? ` <span class="ig-rodape-vem">+ ${totalVem} ${lado === 'ativo' ? 'fora do posto' : 'a caminho'}</span>` : ''}</div>`;
    box._itens = mostrar;
  }
  // completa a grade com quadrados vazios (fica com cara de inventário de jogo)
  function completar() {
    ajustarAltura();
    el.querySelectorAll('.ig-grade').forEach((g) => {
      g.querySelectorAll('.ig-slot.vazio').forEach((s) => s.remove());
      if (g.classList.contains('sem-encher')) return; // agrupada por posto ou faixa: sem quadrados vazios
      const cols = Math.max(1, getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length);
      const n = g.querySelectorAll('.ig-slot').length;
      // enche a grade até embaixo (a tela inteira, como no desenho)
      const lado = (TAM[prefs.tam] || 56) + 4;
      const cabe = Math.floor((g.clientHeight - 16 + 4) / lado);
      const linhas = Math.max(4, cabe, Math.ceil(n / cols) + (n % cols === 0 ? 1 : 0));
      g.insertAdjacentHTML('beforeend', '<div class="ig-slot vazio"></div>'.repeat(Math.max(0, linhas * cols - n)));
    });
  }
  function pintarComp() {
    const b = el.querySelector('#ig-comp'); if (!b) return; const n = (cont && cont.completar) || 0;
    b.hidden = !n && !prefs.comp; b.setAttribute('aria-pressed', String(!!prefs.comp)); b.innerHTML = `<i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> Completar${n ? ` <b>${n}</b>` : ''}`;
  }
  function desenharCentro() {
    const onde = el.querySelector('#ig-onde');
    pintarComp();
    if (prefs.comp && !prefs.q) onde.innerHTML = `<i class="bi bi-exclamation-triangle-fill text-warning"></i> <b>Falta completar</b> <small>${itens.length ? `${itens.length} em todos os locais · abra cada um e ponha a etiqueta ou o modelo` : 'nada: tudo tem etiqueta e modelo'}</small>`;
    else if (prefs.q) onde.innerHTML = `<i class="bi bi-search"></i> Busca: <b>${esc(prefs.q)}</b> <small>${itens.length} resultado(s) em todos os locais</small>`;
    else if (!prefs.sel) onde.innerHTML = 'Escolha um local';
    else if (prefs.sel.tipo === 'semlocal') onde.innerHTML = `<i class="bi bi-exclamation-triangle-fill text-warning"></i> <b>Sem local nem pessoa</b> <small>${esc(entNome(prefs.sel.ent))} · abra cada item (clique duplo) e diga onde ele fica</small>`;
    else if (selOrcim()) onde.innerHTML = '<i class="bi bi-boxes"></i> <b>Estoque da ORCIM</b> <small>itens da ORCIM e o que é dos postos e está lá</small>';
    else if (prefs.sel.tipo === 'local') { const l = locPorId.get(String(prefs.sel.id)); onde.innerHTML = `<i class="bi bi-geo-alt-fill"></i> <b>${esc(l ? l.name : 'Local')}</b> <small>${esc(entNome(l && l.entity_id))}</small>`; }
    else onde.innerHTML = `<i class="bi bi-person-fill"></i> Com <b>${esc(prefs.sel.nome || '')}</b>`;
    const so = selOrcim();
    el.querySelector('#ig-dois').classList.toggle('so-orcim', so);
    el.querySelector('#ig-cab-dica')?.classList.toggle('d-none', !so);
    const nb = el.querySelector('#ig-novo-bt');
    if (nb) { nb.querySelector('span').textContent = so ? 'Registrar item' : 'Novo item'; nb.title = so ? 'Registrar um item no Estoque da ORCIM' : 'Cadastrar um item no local ou com a pessoa escolhida'; }
    // mandando da ORCIM para um local: o local fica marcado na lista e dá para voltar a ele
    const dica = el.querySelector('#ig-cab-dica');
    const dest = so && prefs.destino ? locPorId.get(String(prefs.destino)) : null;
    if (dica) dica.innerHTML = dest ? `<i class="bi bi-hand-index"></i> Mandando para <b>${esc(dest.name)}</b>: arraste os itens para ele na lista <button type="button" class="btn btn-sm btn-link p-0 ms-1" data-voltar-destino>voltar para ${esc(dest.name)}</button>`
      : '<i class="bi bi-hand-index"></i> Arraste um item para um local à esquerda para mandar para lá';
    // o local lado a lado: Ativo | Estoque de T.I. (o botão ORCIM troca o da direita pelo Estoque da ORCIM);
    //   com a ORCIM escolhida na lista, só ela
    if (!so) painel('ativo');
    el.querySelector('#ig-estoque').hidden = !so && !veEstoque;
    if (so || veEstoque) painel('estoque');
    completar();
  }

  // ---------- item escolhido e log ----------
  const achar = (id, origem) => {
    const lista = origem === 'orcim' ? listaOrcim() : itens;
    return lista.find((a) => String(a.id) === String(id));
  };
  function desenharDetalhe() {
    const box = el.querySelector('#ig-det');
    const a = selecionado && achar(selecionado.id, selecionado.origem);
    const pop = el.querySelector('#ig-pop');
    // com a ficha aberta na direita, o cartão pequeno não aparece por cima
    if (!a || (window.ItemJanela && ItemJanela.aberta())) { pop.classList.add('d-none'); return; }
    const noEstoque = ESTOQUE.includes(a.status) && selecionado.origem !== 'orcim';
    const foraPosto = selecionado.origem !== 'orcim' && FORA_POSTO.includes(a.manut_status);
    const frase = { conserto: 'Na ORCIM para conserto', chegando: 'Comprado, a caminho da ORCIM', separado: 'Na ORCIM, separado para o chamado' }[a._situ] || '';
    box.innerHTML = `<div class="ig-det-it">${Item.titulo(a, { link: selecionado.origem !== 'orcim' || !!(a._cham && a.asset_id) })}</div>
      ${a._cham ? `<div class="ig-det-info"><i class="bi bi-ticket-detailed"></i> ${esc(frase)} · chamado ${ingresso(a.ticket_id)} ${esc(a.ticket_title || '')}</div>
      <div class="ig-det-info"><i class="bi bi-geo-alt"></i> ${a._situ === 'conserto' ? 'Volta para' : 'Vai para'} <b>${esc(a.location_name || 'o posto do chamado')}</b>${a.entity_name ? ` · ${esc(a.entity_name)}` : ''}
        · ${a.rota ? `${numRota(a.rota)} ${esc(diaRota(a.rota.data))}${a.rota.tecnico ? ` · ${esc(a.rota.tecnico)}` : ''}` : `<span class="text-muted">${a._situ === 'chegando' ? 'ainda não chegou' : 'sem rota marcada'}</span>`}</div>` : ''}
      ${foraPosto ? `<div class="ig-det-info"><i class="bi bi-tools"></i> Fora do posto: ${esc((MANUT_ETAPAS[a.manut_status] || [''])[0])}</div>` : ''}
      ${noEstoque && a.status !== 'STOCK' ? `<div class="ig-det-info"><i class="bi bi-truck"></i> Ainda não chegou: ${a.status === 'ORDERED' ? 'comprado, a caminho da ORCIM' : 'na ORCIM, separado para vir para cá'}</div>` : ''}
      <div class="ig-det-info">${[a.manufacturer, a.model].filter(Boolean).map(esc).join(' ')}${a.serial_number ? ` · S/N ${esc(a.serial_number)}` : ''}${a.price != null && invVePreco() ? ` · ${invMoeda(Number(a.price) * (a.controle === 'quantidade' ? Number(a.quantity || 0) : 1))}` : ''}</div>
      <div class="ig-det-bt">
        ${a._cham ? `<a class="btn btn-sm ig-bt" href="#/tickets/${a.ticket_id}"><i class="bi bi-ticket-detailed"></i> Abrir o chamado</a>${a.asset_id ? `<a data-fecha-pop class="btn btn-sm ig-bt" href="#/inventory/${a.asset_id}"><i class="bi bi-window-sidebar"></i> Abrir a ficha</a>` : ''}${a.rota ? `<a class="btn btn-sm ig-bt" href="#/rotas/${a.rota.id}"><i class="bi bi-truck"></i> Abrir a rota ${esc(codRota(a.rota))}</a>` : ''}`
    : `<a data-fecha-pop class="btn btn-sm ig-bt" href="#/inventory/${a.id}"><i class="bi bi-window-sidebar"></i> Abrir a ficha</a>`}
        ${noEstoque && podeRetirar && a.status === 'STOCK' ? '<button type="button" class="btn btn-sm ig-bt" data-acao="baixa"><i class="bi bi-box-arrow-up"></i> Tirar do estoque</button>' : ''}
        ${selecionado.origem !== 'orcim' && !foraPosto && podeTransferir && a.entity_id ? '<button type="button" class="btn btn-sm ig-bt" data-acao="transferir"><i class="bi bi-arrow-left-right"></i> Transferir</button>' : ''}
        ${selecionado.origem !== 'orcim' && grupo(a) === 'etq' && a.entity_id && !['DISPOSED', 'LOST', 'ORDERED'].includes(a.status) && Roles.can(user, 'ticket.create')
    ? (a.manut_status ? '<a class="btn btn-sm ig-bt" href="#/inventario-teste/manutencao"><i class="bi bi-wrench-adjustable"></i> Já está em manutenção</a>'
      : `<a class="btn btn-sm ig-bt ig-bt-manut" href="#/new?entity_id=${a.entity_id}&asset_id=${a.id}&manutencao=1"><i class="bi bi-tools"></i> Solicitar manutenção</a>`) : ''}
      </div>`;
    box.querySelectorAll('[data-acao]').forEach((b) => b.addEventListener('click', () => {
      const fim = () => depois(`${{ baixa: 'Baixa', devolver: 'Devolvido ao estoque', transferir: 'Transferido' }[b.dataset.acao]}: ${a.name}`);
      if (b.dataset.acao === 'baixa') Estoque.darBaixa(a, fim);
      else if (b.dataset.acao === 'devolver') Estoque.devolver(a, fim);
      else Estoque.transferir(a, fim);
    }));
    // o cartão abre junto do item, sem cobrir a grade inteira
    pop.classList.remove('d-none');
    const s = el.querySelector(`.ig-slot.sel`);
    const r = s ? s.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: 200, bottom: 200 };
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let x = r.right + 10; if (x + w > innerWidth - 8) x = Math.max(8, r.left - w - 10);
    let y = Math.min(Math.max(8, r.top - 10), innerHeight - h - 8);
    pop.style.left = `${x}px`; pop.style.top = `${y}px`;
  }
  function fecharPop() { selecionado = null; el.querySelectorAll('.ig-slot.sel').forEach((x) => x.classList.remove('sel')); el.querySelector('#ig-pop').classList.add('d-none'); }
  // gaveta do log
  const gaveta = el.querySelector('#ig-gaveta');
  const logBt = el.querySelector('#ig-log-bt');
  function abrirLog(abrir) {
    gaveta.hidden = !abrir;
    logBt.setAttribute('aria-expanded', String(abrir));
    logBt.classList.toggle('on', abrir);
  }
  logBt.addEventListener('click', () => abrirLog(gaveta.hidden));
  const TIPO_MOV = { withdraw: ['bi-box-arrow-up', 'saiu do estoque'], return: ['bi-box-arrow-in-down', 'voltou ao estoque'], transfer: ['bi-arrow-left-right', 'transferido'], entry: ['bi-box-seam', 'entrou no estoque'] };
  function desenharLog() {
    const box = el.querySelector('#ig-log');
    const ids = new Set(itens.map((a) => String(a.id)));
    const daqui = movs.filter((m) => (prefs.sel && prefs.sel.tipo === 'local' && !buscando()
      ? [String(m.from_location_id), String(m.to_location_id)].includes(String(prefs.sel.id)) : ids.has(String(m.asset_id)))).slice(0, 12);
    const hora = (d) => { const x = new Date(d); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')} ${x.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };
    const linhas = [
      ...logSessao.map((t) => `<div class="ig-log-l novo"><span>agora</span><i class="bi bi-stars"></i> ${esc(t)}</div>`),
      ...daqui.map((m) => { const [ic, txt] = TIPO_MOV[m.kind] || ['bi-dot', m.kind];
        const rota = m.kind === 'transfer' ? ` · ${esc(m.from_location_name || 'ORCIM')} → ${esc(m.to_location_name || '?')}` : m.reason_name ? ` · ${esc(m.reason_name)}` : '';
        return `<div class="ig-log-l"><span>${hora(m.created_at)}</span><i class="bi ${ic}"></i> <b>${esc(m.asset_name)}</b>${m.quantity > 1 ? ` ×${m.quantity}` : ''} ${txt}${rota}${m.user_name ? ` <em>(${esc(m.user_name)})</em>` : ''}</div>`; }),
    ];
    box.innerHTML = linhas.length ? linhas.join('') : '<span class="ig-vazio-tx">Nenhuma movimentação ainda.</span>';
    const hoje = new Date().toDateString();
    const n = logSessao.length + daqui.filter((m) => new Date(m.created_at).toDateString() === hoje).length;
    el.querySelector('#ig-log-n').textContent = n ? String(n) : '';
  }

  async function recarregar({ contagem = true, log = true } = {}) {
    if (contagem) await carregarContagem();
    escolherInicial();
    await Promise.all([carregarPessoas(), carregarItens(), log ? carregarLog() : null]);
    desenharLocais(); desenharPessoas(); desenharCentro(); desenharDetalhe(); desenharLog();
  }
  // depois de uma ação: registra no log da tela e recarrega
  const depois = (texto) => {
    if (texto) logSessao.unshift(texto); if (logSessao.length > 6) logSessao.pop();
    selecionado = null;
    // avisa que foi registrado: o botão Log pisca uma vez
    logBt.classList.remove('ig-avisa'); void logBt.offsetWidth; logBt.classList.add('ig-avisa');
    recarregar();
  };

  // a janela do item mudou algo (editou, moveu, etiquetou...): atualiza esta tela (enquanto ela estiver aberta)
  const aoMudarItem = () => {
    if (!document.body.contains(raiz)) { window.removeEventListener('item:mudou', aoMudarItem); return; }
    const marcado = selecionado;
    depois('Item alterado na ficha');
    selecionado = marcado;
  };
  window.addEventListener('item:mudou', aoMudarItem);

  // Novo item: já vem com a empresa e o local (ou a pessoa) escolhidos; no Estoque da ORCIM, registra lá
  const novoBt = el.querySelector('#ig-novo-bt');
  if (novoBt) novoBt.addEventListener('click', () => {
    if (selOrcim()) { Views.orcim.registrar(() => depois('Item registrado no Estoque da ORCIM')); return; }
    const sel = prefs.sel || {};
    const l = sel.tipo === 'local' ? locPorId.get(String(sel.id)) : null;
    const padrao = l ? { entity_id: l.entity_id, location_id: l.id }
      : sel.tipo === 'pessoa' ? { entity_id: sel.ent || prefs.ent || null, pessoa: { uid: sel.uid || '', nome: sel.nome || '' } }
        : { entity_id: prefs.ent || null };
    Views.inventory.openAssetModal(null, () => depois('Item novo cadastrado'), padrao);
  });

  // ---------- cliques ----------
  raiz.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-fecha-pop]')) { fecharPop(); return; }
    if (t.closest('[data-fecha-log]')) { abrirLog(false); return; }
    if (t.closest('#ig-pop, #ig-gaveta, #ig-log-bt')) return;
    if (t.closest('.ig-lado')) tip.classList.add('d-none');
    // abas Locais / Pessoas
    const abaL = t.closest('[data-lado-aba]');
    if (abaL) {
      prefs.ladoAba = abaL.dataset.ladoAba; salvar(); pintarAbaLado();
      if (prefs.ladoAba === 'pessoas' || prefs.ladoAba === 'setores') carregarPessoas().then(desenharPessoas);
      return;
    }
    // acordeão das empresas (locais) e das pessoas
    const emp = t.closest('[data-abre-emp]');
    if (emp) { prefs.abertas[emp.dataset.abreEmp] = emp.getAttribute('aria-expanded') !== 'true'; salvar(); desenharLocais(); return; }
    const grupoPes = t.closest('[data-abre-pes]');
    if (grupoPes) { prefs.pesAbertas[grupoPes.dataset.abrePes] = grupoPes.getAttribute('aria-expanded') !== 'true'; salvar(); desenharPessoas(); carregarPessoas().then(desenharPessoas); return; }
    if (t.closest('[data-voltar-destino]')) { prefs.sel = { tipo: 'local', id: String(prefs.destino) }; prefs.destino = ''; selecionado = null; salvar(); if (irAba(false)) return; recarregar({ contagem: false, log: false }); return; }
    const semL = t.closest('[data-semlocal]');
    if (semL) { prefs.destino = ''; prefs.sel = { tipo: 'semlocal', ent: semL.dataset.semlocal }; salvar(); if (irAba(false)) return; prefs.q = ''; prefs.comp = false; el.querySelector('#ig-q').value = ''; selecionado = null; salvar(); recarregar({ contagem: false, log: false }); return; }
    const loc = t.closest('.ig-loc');
    if (loc) { prefs.destino = ''; prefs.sel = { tipo: 'local', id: loc.dataset.loc }; salvar(); if (irAba(false)) return; prefs.q = ''; prefs.comp = false; el.querySelector('#ig-q').value = ''; selecionado = null; salvar(); recarregar({ contagem: false, log: false }); return; }
    const pes = t.closest('.ig-pessoa');
    if (pes) { prefs.sel = { tipo: 'pessoa', uid: pes.dataset.uid || '', pessoa: pes.dataset.pessoa || '', nome: pes.dataset.mostra || pes.dataset.nome || pes.querySelector('.ig-loc-nome').childNodes[0].textContent.trim(), ent: pes.dataset.ent }; salvar(); if (irAba(false)) return; prefs.q = ''; prefs.comp = false; el.querySelector('#ig-q').value = ''; selecionado = null; salvar(); recarregar({ contagem: false, log: false }); return; }
    const aba = t.closest('[data-aba]');
    if (aba) { const lado = aba.closest('.ig-inv').id.replace('ig-', ''); prefs.aba[lado] = aba.dataset.aba; prefs.sub[lado] = ''; salvar(); painel(lado); completar(); return; }
    const orcAba = t.closest('[data-orcaba]');
    if (orcAba) { prefs.orcAba = orcAba.dataset.orcaba; prefs.aba.estoque = 'todos'; prefs.sub.estoque = ''; selecionado = null; salvar(); painel('estoque'); completar(); desenharDetalhe(); return; }
    const sub = t.closest('[data-sub]');
    if (sub) { const lado = sub.closest('.ig-inv').id.replace('ig-', ''); prefs.sub[lado] = prefs.sub[lado] === sub.dataset.sub ? '' : sub.dataset.sub; salvar(); painel(lado); completar(); return; }
    const tam = t.closest('[data-tam]');
    if (tam) { prefs.tam = tam.dataset.tam; salvar(); raiz.style.setProperty('--slot', `${TAM[prefs.tam]}px`); el.querySelectorAll('[data-tam]').forEach((b) => b.classList.toggle('on', b === tam)); completar(); return; }
    const s = t.closest('.ig-slot:not(.vazio)');
    if (s) {
      selecionado = { id: s.dataset.id, origem: s.dataset.origem };
      el.querySelectorAll('.ig-slot.sel').forEach((x) => x.classList.remove('sel'));
      s.classList.add('sel');
      tip.classList.add('d-none');
      // a ficha do item na direita da tela (o cartão pequeno fica só para o que ainda não é item do inventário)
      const a = achar(s.dataset.id, s.dataset.origem);
      const idFicha = a && (a._cham ? a.asset_id : a.id);
      if (can('inventory.view') && idFicha && /^\d+$/.test(String(idFicha))) { el.querySelector('#ig-pop').classList.add('d-none'); ItemJanela.abrir(idFicha, { lado: true }); return; }
      if (window.ItemJanela && ItemJanela.aberta()) ItemJanela.fechar();
      desenharDetalhe();
      return;
    }
    if (selecionado) fecharPop();
  });
  const teclaEsc = (e) => {
    if (!document.body.contains(raiz)) { document.removeEventListener('keydown', teclaEsc); return; }
    if (e.key !== 'Escape') return;
    if (!el.querySelector('#ig-pop').classList.contains('d-none')) fecharPop(); else if (!gaveta.hidden) abrirLog(false);
  };
  document.addEventListener('keydown', teclaEsc);
  raiz.addEventListener('dblclick', (e) => {
    const s = e.target.closest('.ig-slot:not(.vazio)');
    const a = s && achar(s.dataset.id, s.dataset.origem);
    const id = a && (a._cham ? a.asset_id : a.id);
    if (id && /^\d+$/.test(String(id))) { el.querySelector('#ig-pop').classList.add('d-none'); ItemJanela.abrir(id, { lado: true }); }
  });
  raiz.addEventListener('keydown', (e) => {
    const s = e.target.closest('.ig-slot:not(.vazio)');
    if (s && e.key === 'Enter') s.click();
  });
  // busca de pessoas: procura em todas as empresas da lista (carrega as que faltam)
  el.querySelector('#ig-pq')?.addEventListener('input', (e) => { if (e.target.value.trim()) carregarPessoas(true).then(desenharPessoas); else desenharPessoas(); });
  el.querySelector('#ig-lq')?.addEventListener('input', desenharLocais);
  selEnt.addEventListener('change', () => { prefs.ent = selEnt.value; salvar(); desenharLocais(); desenharPessoas(); carregarPessoas().then(desenharPessoas); if (buscando()) recarregar({ contagem: false, log: false }); });
  el.querySelector('#ig-comp')?.addEventListener('click', () => { prefs.comp = !prefs.comp; salvar(); selecionado = null; recarregar({ log: false }); });
  el.querySelector('#ig-estado').addEventListener('change', (e) => { prefs.estado = e.target.value; salvar(); desenharCentro(); });
  el.querySelector('#ig-preco')?.addEventListener('change', (e) => { prefs.preco = e.target.value; salvar(); desenharCentro(); });
  // legenda = filtro: clicar mostra só aquele tipo; clicar de novo mostra todos
  el.querySelectorAll('[data-grupo]').forEach((b) => b.addEventListener('click', () => {
    prefs.grupo = prefs.grupo === b.dataset.grupo ? '' : b.dataset.grupo; salvar();
    el.querySelectorAll('[data-grupo]').forEach((x) => { const on = x.dataset.grupo === prefs.grupo; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    el.querySelector('.ig-legenda').classList.toggle('filtrando', !!prefs.grupo);
    desenharCentro();
  }));
  el.querySelector('.ig-legenda').classList.toggle('filtrando', !!prefs.grupo);
  let esperaQ = null;
  el.querySelector('#ig-q').addEventListener('input', (e) => {
    clearTimeout(esperaQ);
    esperaQ = setTimeout(() => { prefs.q = e.target.value.trim(); salvar(); selecionado = null; recarregar({ contagem: false, log: false }); }, 350);
  });

  // ---------- dica (tooltip de jogo) ----------
  // o que está na ORCIM por chamado: o chamado, quem pediu, para onde vai, a rota que leva e a previsão
  function dicaCham(a, fmtData) {
    const r = a.rota;
    const desde = { chegando: 'Comprado em', conserto: 'Nesta etapa desde' }[a._situ] || 'Na ORCIM desde';
    return `<dt>Chamado</dt><dd>${ingresso(a.ticket_id)} ${esc(a.ticket_title || '')}</dd>
      ${a.requester_name ? `<dt>Pedido por</dt><dd><i class="bi bi-person"></i> ${esc(a.requester_name)}</dd>` : ''}
      <dt>${a._situ === 'conserto' ? 'Volta para' : 'Vai para'}</dt><dd><i class="bi bi-signpost-split"></i> ${esc(a.location_name || 'o posto do chamado')}${a.entity_name ? ` · ${esc(a.entity_name)}` : ''}</dd>
      <dt>Rota</dt><dd>${r ? `${numRota(r)} ${esc(diaRota(r.data))}${r.tecnico ? ` · ${esc(r.tecnico)}` : ''}${r.status === 'em_andamento' ? ' · <b>já saiu</b>' : ''}${a._situ === 'chegando' ? ' · se chegar a tempo' : ''}`
    : `<span class="ig-tip-sem">${a._situ === 'chegando' ? 'ainda não chegou na ORCIM' : 'sem rota marcada ainda'}</span>`}</dd>
      ${a.detalhe ? `<dt>${a._situ === 'conserto' ? 'Problema' : 'Detalhe'}</dt><dd>${esc(a.detalhe)}</dd>` : ''}
      ${a.previsao ? `<dt>Previsão</dt><dd><i class="bi bi-calendar-event"></i> ${esc(fmtData(a.previsao))}</dd>` : ''}
      ${a.desde ? `<dt>${desde}</dt><dd><i class="bi bi-clock-history"></i> ${esc(fmtData(a.desde))}</dd>` : ''}`;
  }
  raiz.addEventListener('mouseover', (e) => {
    const naLista = e.target.closest('.ig-loc:not(.ig-loc-orcim):not(.ig-loc-semlocal), .ig-pessoa, [data-emp-info]');
    if (naLista) { dicaLista(naLista); return; }
    const s = e.target.closest('.ig-slot:not(.vazio)');
    if (!s) return;
    if (!el.querySelector('#ig-pop').classList.contains('d-none')) { tip.classList.add('d-none'); return; } // cartão do item aberto: sem dica por cima
    const a = achar(s.dataset.id, s.dataset.origem);
    if (!a) return;
    const onde = a._situ === 'chegando' ? 'A caminho da ORCIM (comprado)'
      : a._situ === 'conserto' ? 'Na ORCIM · em conserto' : a._situ === 'separado' ? 'Na ORCIM · separado p/ o chamado'
        : s.dataset.origem === 'orcim' ? 'Estoque da ORCIM'
          : a.status === 'READY' ? `Separado na ORCIM · vai para ${a.location_name || 'o posto'}` : a.status === 'ORDERED' ? `Comprado · vem para ${a.location_name || 'o posto'}`
            : FORA_POSTO.includes(a.manut_status) ? (a.manut_status === 'rota' ? `Voltando para ${a.location_name || 'o posto'}` : 'Na ORCIM · em conserto')
              : a.location_name || (a.responsible_name ? `com ${a.responsible_name}` : 'sem local');
    const ped = !a._cham && a.pedido_status && PEDIDO_STATUS[a.pedido_status] && !['entregue', 'cancelado'].includes(a.pedido_status) ? `Pedido: ${PEDIDO_STATUS[a.pedido_status][0]}${a.pedido_ticket_id ? ` (#${a.pedido_ticket_id})` : ''}` : '';
    const man = a.manut_status && MANUT_ETAPAS[a.manut_status] ? `Manutenção: ${MANUT_ETAPAS[a.manut_status][0]}` : '';
    const fmtData = (d) => { const x = new Date(String(d).slice(0, 10) + 'T12:00:00'); return isNaN(x) ? String(d) : x.toLocaleDateString('pt-BR'); };
    const g = grupo(a);
    const qtd = a.controle === 'quantidade' ? `x${Number(a.quantity) || 0}` : (a.asset_tag || 'x1');
    const desc = [
      [a.manufacturer, a.model].filter(Boolean).join(' '),
      a.serial_number ? `S/N ${a.serial_number}` : '',
      [a.cpu_info, a.memory_info, a.hd_info].filter(Boolean).join(' · '),
      a.description || '',
    ].filter(Boolean);
    const valor = a.price != null && invVePreco() ? invMoeda(Number(a.price) * (a.controle === 'quantidade' ? Number(a.quantity || 0) : 1)) : '';
    // como o painel da direita do inventário do Dragon's Dogma 2: nome em cima; ícone grande à esquerda com a
    // quantidade embaixo; descrição à direita; e uma fileira de informações curtas no pé
    tip.innerHTML = `<div class="ig-tip-cab"><b>${esc(a.name)}</b></div>
      <div class="ig-tip-corpo">
        <div class="ig-tip-img g-${g} r-${RARO[a.status] || 'cz'}"><i class="bi ${iconeSlot(a)}"></i><small>${esc(qtd)}</small></div>
        <div class="ig-tip-desc">
          <span class="ig-tip-grupo g-${g}"><i class="bi ${GRUPOS[g][1]}"></i> ${GRUPOS[g][0]} · ${esc(nomeCat(a.type))}</span>
          ${desc.length ? desc.map((d) => `<span>${esc(d)}</span>`).join('') : '<span class="ig-tip-sem">Sem descrição.</span>'}
          ${ped ? `<span class="ig-tip-ped"><i class="bi bi-cart3"></i> ${esc(ped)}</span>` : ''}${man ? `<span class="ig-tip-man"><i class="bi bi-wrench-adjustable"></i> ${esc(man)}</span>` : ''}
        </div>
      </div>
      <dl class="ig-tip-stats">
        <dt>Estado</dt>${a.manut_status && MANUT_ETAPAS[a.manut_status] ? `<dd class="r-cns"><i class="bi ${MANUT_ETAPAS[a.manut_status][1]}"></i> ${esc(MANUT_ETAPAS[a.manut_status][0])}</dd>`
    : `<dd class="r-${RARO[a.status] || 'cz'}"><i class="bi bi-circle-fill"></i> ${esc(INV_STATUS[a.status] || a.status)}</dd>`}
        <dt>Onde está</dt><dd><i class="bi bi-geo-alt"></i> ${esc(onde)}${a.department ? ` · ${esc(a.department)}` : ''}</dd>
        ${a._cham ? dicaCham(a, fmtData) : ''}
        <dt>Com quem</dt><dd><i class="bi bi-person"></i> ${a.responsible_name || a.dono_nome ? esc(Item.comQuem(a) || a.dono_nome) : '<span class="ig-tip-sem">com o local</span>'}${a.dono_contato ? ` · <i class="bi bi-telephone"></i> ${esc(a.dono_contato)}` : ''}</dd>
        ${a.ip_address ? `<dt>IP</dt><dd><i class="bi bi-diagram-3"></i> ${esc(a.ip_address)}</dd>` : ''}
        ${a.warranty_expiration ? `<dt>Garantia</dt><dd><i class="bi bi-shield-check"></i> até ${esc(fmtData(a.warranty_expiration))}</dd>` : ''}
        ${a.asset_tag ? `<dt>Etiqueta</dt><dd><span class="ig-tip-etq">${esc(String(a.asset_tag).toUpperCase())}</span></dd>` : g === 'etq' && a.controle !== 'quantidade' && a.entity_id ? '<dt>Etiqueta</dt><dd class="ig-tip-falta"><i class="bi bi-exclamation-triangle-fill"></i> falta a da ORCIM</dd>' : ''}
        ${a.completar && !a.model ? '<dt>Modelo</dt><dd class="ig-tip-falta"><i class="bi bi-exclamation-triangle-fill"></i> falta</dd>' : ''}
        ${a.etiqueta_empresa ? `<dt>Da empresa</dt><dd><span class="ig-tip-etq emp">${esc(String(a.etiqueta_empresa).toUpperCase())}</span></dd>` : ''}
        ${Number(a.manut_vezes) > 0 ? `<dt>Manutenções</dt><dd><i class="bi bi-tools"></i> foi ${Number(a.manut_vezes)} ${Number(a.manut_vezes) === 1 ? 'vez' : 'vezes'}${a.manut_status ? ' (contando a atual)' : ''}</dd>` : ''}
        ${a.next_maintenance_date ? `<dt>Manutenção</dt><dd><i class="bi bi-calendar-event"></i> ${esc(fmtData(a.next_maintenance_date))}</dd>` : ''}
        ${valor ? `<dt>Valor</dt><dd><i class="bi bi-cash-coin"></i> ${valor}</dd>` : ''}
      </dl>
      <em>${s.getAttribute('draggable') ? 'Arraste para mover · ' : ''}clique para ações · clique duplo abre a ficha</em>`;
    tip.classList.remove('d-none');
    // fica parado ao lado do item (não segue o mouse)
    const r = s.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    // deixa aparecer uns 22,5% do quadrado ao lado, para a pessoa saber que tem item ali
    const pulo = 6 + Math.round(r.width * 0.225);
    let x = r.right + pulo; if (x + w > innerWidth - 8) x = Math.max(8, r.left - pulo - w);
    const y = Math.min(Math.max(8, r.top), innerHeight - h - 8);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  });
  const COM_DICA = '.ig-slot:not(.vazio), .ig-loc:not(.ig-loc-orcim):not(.ig-loc-semlocal), .ig-pessoa, [data-emp-info]';
  raiz.addEventListener('mouseout', (e) => { if (e.target.closest(COM_DICA) && !e.relatedTarget?.closest?.(COM_DICA)) tip.classList.add('d-none'); });
  // rolou alguma lista ou grade: o cartão sai (ele fica parado ao lado do que estava embaixo do mouse)
  raiz.addEventListener('scroll', () => tip.classList.add('d-none'), true);

  // ---------- arrastar e soltar ----------
  let arrastando = null;
  raiz.addEventListener('dragstart', (e) => {
    const s = e.target.closest('.ig-slot[draggable="true"]');
    if (!s) return;
    const a = achar(s.dataset.id, s.dataset.origem);
    if (!a) { e.preventDefault(); return; }
    arrastando = { a, origem: s.dataset.origem };
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', String(a.id)); } catch { /* ok */ }
    tip.classList.add('d-none');
    raiz.classList.add('ig-arrastando');
    s.classList.add('ig-pegando');
  });
  raiz.addEventListener('dragend', () => {
    arrastando = null; raiz.classList.remove('ig-arrastando');
    el.querySelectorAll('.ig-pegando, .ig-alvo').forEach((x) => x.classList.remove('ig-pegando', 'ig-alvo'));
  });
  // onde dá para soltar o que está sendo arrastado
  const alvoDe = (t) => t.closest('.ig-grade[data-drop]:not([data-nao-solta]), .ig-loc:not(.ig-loc-orcim):not(.ig-loc-semlocal), .ig-pessoa');
  const aceita = (alvo) => {
    if (!arrastando || !alvo) return false;
    const { a, origem } = arrastando;
    if (alvo.classList.contains('ig-grade')) {
      const lado = alvo.dataset.drop;
      if (origem === 'orcim') return lado === 'ativo' && prefs.sel?.tipo === 'local' && !buscando();
      if (lado === origem) return false;
      if (lado === 'estoque' && fonteDe() === 'orcim') return false;
      if (lado === 'ativo') return ESTOQUE.includes(a.status) && prefs.sel?.tipo !== 'pessoa';
      return podeMexer && !ESTOQUE.includes(a.status);
    }
    if (!podeMexer) return false;
    // outro local: transferência (só a ORCIM); vindo do Estoque da ORCIM é a distribuição da própria ORCIM
    if (alvo.classList.contains('ig-loc')) return String(alvo.dataset.loc) !== String(a.location_id || '') && (origem === 'orcim' || podeTransferir);
    return podeTransferir && origem !== 'orcim' && !ESTOQUE.includes(a.status); // pessoa: só item em uso
  };
  raiz.addEventListener('dragover', (e) => {
    const alvo = alvoDe(e.target);
    if (!aceita(alvo)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    el.querySelectorAll('.ig-alvo').forEach((x) => { if (x !== alvo) x.classList.remove('ig-alvo'); });
    alvo.classList.add('ig-alvo');
  });
  raiz.addEventListener('dragleave', (e) => {
    const alvo = alvoDe(e.target);
    if (alvo && !alvo.contains(e.relatedTarget)) alvo.classList.remove('ig-alvo');
  });
  raiz.addEventListener('drop', async (e) => {
    const alvo = alvoDe(e.target);
    if (!aceita(alvo)) return;
    e.preventDefault();
    alvo.classList.remove('ig-alvo');
    const { a, origem } = arrastando || {};
    if (!a) return;
    try { await soltar(a, origem, alvo); } catch (err) { showError(err); }
  });

  // pergunta antes de mover (com quantidade, para itens contados juntos da ORCIM)
  function confirmar(titulo, corpo, botao, qtdMax) {
    return new Promise((resolve) => {
      const m = document.createElement('div');
      m.className = 'modal fade ig-modal';
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-sm"><div class="modal-content">
        <div class="modal-header"><h6 class="mb-0">${titulo}</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">${corpo}
          ${qtdMax ? `<label class="form-label small mt-2 mb-1">Quantos?</label><input type="number" class="form-control form-control-sm" data-qtd min="1" max="${qtdMax}" value="${qtdMax}">
            <small class="text-muted">de ${qtdMax}</small>` : ''}
          <label class="form-label small mt-2 mb-1">Observação (vai para o histórico)</label><input class="form-control form-control-sm" data-nota maxlength="300" placeholder="opcional"></div>
        <div class="modal-footer"><button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-primary btn-sm" data-ok>${botao}</button></div></div></div>`;
      document.body.appendChild(m);
      const bm = new bootstrap.Modal(m);
      let r = null;
      m.querySelector('[data-ok]').addEventListener('click', () => {
        const q = m.querySelector('[data-qtd]');
        const n = q ? parseInt(q.value, 10) : 1;
        if (q && !(n >= 1 && n <= qtdMax)) { toast(`Escolha de 1 a ${qtdMax}.`, 'warning'); return; }
        r = { qtd: n, nota: m.querySelector('[data-nota]').value.trim(), destino: m.querySelector('input[name="ig-dest"]:checked')?.value || '' };
        bm.hide();
      });
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(r); });
      bm.show();
    });
  }
  const nomeLoc = (id) => (locPorId.get(String(id)) || {}).name || 'local';
  const cabItem = (a) => `<div class="ig-modal-it">${Item.titulo(a, { link: false })}</div>`;
  // (15/12/2026) pilha com mais de uma unidade: a janela pergunta quantas vão
  const pilhaMax = (a) => (a.controle === 'quantidade' && Number(a.quantity) > 1 ? Number(a.quantity) : 0);

  async function soltar(a, origem, alvo) {
    const fim = (t) => depois(t);
    // 1) do Estoque da ORCIM para o local (em uso ou no Estoque de T.I.)
    if (origem === 'orcim') {
      const locId = alvo.classList.contains('ig-loc') ? alvo.dataset.loc : prefs.sel.id;
      const L = locPorId.get(String(locId));
      if (!L) return;
      const naGrade = alvo.classList.contains('ig-grade');
      const r = await confirmar('Mandar da ORCIM', `${cabItem(a)}<div class="small mt-2">Vai para <b>${esc(L.name)}</b> (${esc(entNome(L.entity_id))})</div>
        ${naGrade ? '' : `<div class="ig-dest" role="radiogroup" aria-label="Como fica no local">
          <label><input type="radio" name="ig-dest" value="estoque" checked> <span><b>Guardado no estoque de T.I.</b><small>fica guardado no posto para quando precisarem</small></span></label>
          <label><input type="radio" name="ig-dest" value="uso"> <span><b>Já em uso</b><small>vai direto para o inventário como Operando</small></span></label></div>`}`,
        'Mandar', a.controle === 'quantidade' ? Number(a.quantity) : 0);
      if (!r) return;
      const uso = naGrade ? alvo.dataset.drop === 'ativo' : r.destino === 'uso';
      await API.post(`/orcim/${a.id}/transferir`, { entity_id: L.entity_id, location_id: L.id, destino: uso ? 'uso' : 'estoque', quantidade: r.qtd, note: r.nota || undefined });
      toast('Transferido do Estoque da ORCIM.', 'success');
      fim(`${a.name}${a.controle === 'quantidade' ? ` ×${r.qtd}` : ''}: ORCIM → ${L.name}`);
      return;
    }
    // 2) entre os painéis do mesmo local: dar baixa (Estoque -> Ativo) ou devolver (Ativo -> Estoque)
    if (alvo.classList.contains('ig-grade')) {
      if (alvo.dataset.drop === 'ativo') {
        if (a.status === 'ORDERED') { toast('Esse item ainda não chegou: está "a caminho da ORCIM".', 'warning'); return; }
        Estoque.darBaixa(a, () => fim(`${a.name}: saiu do estoque (baixa)`));
      } else Estoque.devolver(a, () => fim(`${a.name}: voltou ao estoque`));
      return;
    }
    // 3) para outro local da lista: transferir (item com pessoa e sem local: volta para um local e deixa de ter dono)
    if (alvo.classList.contains('ig-loc')) {
      const L = locPorId.get(String(alvo.dataset.loc));
      if (!L) return;
      const r = await confirmar('Transferir', `${cabItem(a)}<div class="small mt-2">De <b>${esc(a.location_name || (a.responsible_name ? `com ${a.responsible_name}` : 'sem local'))}</b> para <b>${esc(L.name)}</b>${String(L.entity_id) !== String(a.entity_id) ? ` <span class="text-warning-emphasis">(outra empresa: ${esc(entNome(L.entity_id))})</span>` : ''}. Deseja mesmo transferir?</div>${a.location_id && a.responsible_name ? `<div class="small mt-1">Deixa de ficar com ${esc(Item.comQuem(a))}.</div>` : ''}${AVISO_ORG}`, 'Transferir', pilhaMax(a));
      if (!r) return;
      // (15/12/2026) pilha: só algumas unidades vão (separa, ou soma na pilha igual de lá)
      if (pilhaMax(a) && r.qtd < pilhaMax(a)) {
        const x = await API.post(`/inventory/assets/${a.id}/separar`, { unidades: r.qtd, location_id: L.id, note: r.nota || undefined });
        toast(`${r.qtd} un foram para ${L.name}; ficaram ${x.origem.quantity}.`, 'success');
        fim(`${a.name}: ${r.qtd} un · ${a.location_name || 'sem local'} → ${L.name}`);
        return;
      }
      if (!a.location_id && String(L.entity_id) === String(a.entity_id)) {
        await API.patch(`/inventory/assets/${a.id}`, { location_id: L.id, responsible_user_id: null, dono_nome: null });
      } else {
        await API.post(`/stock/${a.id}/transfer`, { location_id: L.id, note: r.nota || undefined });
      }
      toast(`Transferido para ${L.name}.`, 'success');
      fim(`${a.name}: ${a.location_name || 'sem local'} → ${L.name}`);
      return;
    }
    // 4) para uma pessoa ou um setor: fica com ela, e continua contando no local (28/12/2026)
    if (alvo.classList.contains('ig-pessoa')) {
      const nome = alvo.dataset.mostra || alvo.querySelector('.ig-loc-nome').childNodes[0].textContent.trim();
      if (String(alvo.dataset.ent) !== String(a.entity_id)) { toast('Essa pessoa é de outra empresa. Transfira o item para um local da empresa dela primeiro.', 'warning'); return; }
      const cadastro = alvo.dataset.uid ? (pessoasPorEnt.get(String(alvo.dataset.ent)) || []).find((x) => String(x.id) === String(alvo.dataset.uid)) : null;
      let telefone = (cadastro && cadastro.phone) || null; let nomeLivre = alvo.dataset.nome || null;
      const casa = cadastro && cadastro.location_id ? locPorId.get(String(cadastro.location_id)) : null; const outra = casa && a.location_id && String(casa.id) !== String(a.location_id);
      const onde = outra ? `<div class="ig-dest" role="radiogroup" aria-label="Em que local o item conta">
          <label><input type="radio" name="ig-dest" value="casa" checked> <span><b>Vai para ${esc(casa.name)}</b><small>o local de ${esc(nome)}</small></span></label>
          <label><input type="radio" name="ig-dest" value="fica"> <span><b>Continua em ${esc(a.location_name || 'onde está')}</b><small>só muda com quem está</small></span></label></div>` : '';
      const local = (r) => (outra ? (r.destino === 'casa' ? casa.id : a.location_id) : a.location_id || (casa ? casa.id : null));
      let locFim = null; const para = () => [locFim ? nomeLoc(locFim) : '', `com ${nome}`].filter(Boolean).join(', ');
      if (a.responsible_name) {
        // de uma pessoa para outra: sugere trocar o nome do dono e o telefone e pede confirmação dupla
        const r2 = await Item.transferirPessoa({ nome: a.name, de: a.responsible_name, para: nome, telefone: telefone || '', nomeLivre: !alvo.dataset.uid, extra: onde });
        if (!r2) return; locFim = local(r2);
        telefone = r2.telefone || null; if (nomeLivre) nomeLivre = r2.nome;
      } else {
        const r = await confirmar('Deixar com uma pessoa', `${cabItem(a)}<div class="small mt-2">O item fica com <b>${esc(nome)}</b>${outra ? '. Em que local ele conta?' : ` e continua contando em <b>${esc(a.location_name || (casa ? casa.name : 'nenhum local'))}</b>.`}</div>${onde}`, 'Confirmar', pilhaMax(a));
        if (!r) return; locFim = local(r);
        if (pilhaMax(a) && r.qtd < pilhaMax(a)) {
          const x = await API.post(`/inventory/assets/${a.id}/separar`, alvo.dataset.uid
            ? { unidades: r.qtd, responsible_user_id: Number(alvo.dataset.uid), dono_nome: null, pessoa_setor: alvo.dataset.pessoa || null, location_id: locFim, dono_telefone: telefone, note: r.nota || undefined }
            : { unidades: r.qtd, dono_nome: nomeLivre, responsible_user_id: null, location_id: locFim, dono_telefone: telefone, note: r.nota || undefined });
          toast(`${r.qtd} un ficaram com ${nome}; ficaram ${x.origem.quantity} onde estava.`, 'success');
          fim(`${a.name}: ${r.qtd} un · ${a.location_name || 'sem local'} → ${para()}`);
          return;
        }
      }
      await API.patch(`/inventory/assets/${a.id}`, alvo.dataset.uid
        ? { responsible_user_id: Number(alvo.dataset.uid), dono_nome: null, pessoa_setor: alvo.dataset.pessoa || null, location_id: locFim, dono_telefone: telefone }
        : { dono_nome: nomeLivre, responsible_user_id: null, location_id: locFim, dono_telefone: telefone });
      toast(`Agora está com ${nome}.`, 'success');
      fim(`${a.name}: ${a.location_name || 'sem local'} → ${para()}`);
    }
  }

  // a grade se ajusta quando a janela muda de tamanho
  let esperaR = null;
  const aoRedimensionar = () => { if (!document.body.contains(raiz)) { window.removeEventListener('resize', aoRedimensionar); return; } clearTimeout(esperaR); esperaR = setTimeout(completar, 150); };
  window.addEventListener('resize', aoRedimensionar);

  await recarregar();
};
