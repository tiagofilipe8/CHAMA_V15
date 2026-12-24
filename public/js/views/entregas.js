// ---------------------------------------------------------------
// Entregas (23/12/2026): a categoria Entregas do menu.
//   Views.entregaNova   registrar uma entrega sem chamado e sem rota: local, itens (etiqueta lida, busca ou só o nome), fotos,
//                       quem recebeu e a assinatura com o dedo. Nada é obrigatório; o item novo entra no inventário da empresa
//   Views.entregas      todas as entregas (com e sem chamado), com os filtros à vista
//   Views.entregaUma    o comprovante: o código confere? · papel para imprimir ou salvar em PDF · valor (só o administrador)
//   Dados: /api/entregas (server/routes/entregas.js). Quem vê: a equipe da ORCIM e o Gestor (só a empresa dele)
// ---------------------------------------------------------------
const EntregaTela = (() => {
  const registra = () => ['admin', 'moderator', 'technician'].includes((API.user || {}).role) && Roles.can(API.user || {}, 'inventory.manage');
  const semAcesso = () => emptyState('Entregas', 'Esta parte é da equipe da ORCIM e do Gestor. O que você recebeu está em Meus pedidos.', 'bi-clipboard-check', { href: '#/meus-pedidos?aba=entrega', label: 'Abrir Meus pedidos', icon: 'bi-bag-check' });
  const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const nomes = (itens) => (itens || []).map((i) => `${i.qtd > 1 ? `${i.qtd} ${i.un && i.un !== 'un' ? `${i.un} ` : ''}` : ''}${i.nome}`);
  // o que ficou no meio do caminho (trocou de tela sem registrar): volta igual, menos a assinatura
  let rascunho = null;
  return { registra, semAcesso, moeda, nomes, rascunho: () => rascunho, guardar: (r) => { rascunho = r; } };
})();

// ===================== Nova entrega =====================
Views.entregaNova = async function entregaNova(el) {
  if (!EntregaTela.registra()) { el.innerHTML = Entrega.veEntregas() ? emptyState('Só a equipe da ORCIM', 'Quem registra as entregas é a equipe da ORCIM.', 'ic-equipe', { href: '#/entregas', label: 'Ver as entregas', icon: 'bi-clipboard-check' }) : EntregaTela.semAcesso(); return; }
  let locais;
  try { locais = (await API.get('/locations?active=true')).filter((l) => l.active !== false); } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
  const de = new URLSearchParams(location.hash.split('?')[1] || '').get('local');
  const volta = EntregaTela.rascunho();
  const st = volta || { local: '', itens: [], fotos: [], destino: 'uso', obs: '', quem: null };
  if (!volta && de && locais.some((l) => String(l.id) === de)) st.local = de;
  if (!locais.some((l) => String(l.id) === String(st.local))) st.local = '';
  const varias = new Set(locais.map((l) => l.entity_id)).size > 1;
  let prep = null; let quem = null; let quemAuto = ''; let enviando = false;

  el.innerHTML = `<form class="card panel-card et-form" novalidate autocomplete="off"><div class="card-body">
      ${volta ? '<div class="et-volta" role="status"><span><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i> Esta é a entrega que você tinha começado.</span><button type="button" class="btn btn-sm btn-link" data-zerar>Começar do zero</button></div>' : ''}
      <p class="et-dica">Preencha o que tiver. Nada é obrigatório.</p>
      <section class="et-sec"><label class="form-label et-tit" for="et-local">Local da entrega</label>
        <select class="form-select" id="et-local"><option value="">Sem local</option>${locais.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((l) => `<option value="${l.id}" ${String(l.id) === String(st.local) ? 'selected' : ''}>${esc(l.name)}${varias && l.entity_name ? ` · ${esc(l.entity_name)}` : ''}</option>`).join('')}</select>
        <div id="et-pedidos"></div></section>
      <section class="et-sec" aria-labelledby="et-t2"><h6 class="et-tit" id="et-t2">Itens e fotos</h6>
        <div class="et-itens" id="et-itens"></div>
        <div class="et-busca" data-ler-caixa><label class="form-label" for="et-q" id="et-q-rot">Etiqueta ou nome do item</label>
          <div class="input-group"><input class="form-control" id="et-q" maxlength="120" autocomplete="off" placeholder="Leia a etiqueta ou escreva" aria-controls="et-achados">${Leitor.botao('#et-q')}</div>
          <div class="et-achados" id="et-achados" aria-live="polite"></div></div>
        <div class="et-soltas" id="et-soltas"></div>
      </section>
      <fieldset class="et-sec en-sec-dest d-none" id="et-destino"><legend class="et-tit">No local, o item fica</legend><div class="en-destinos">${[['uso', 'bi-hdd-stack', 'Em uso'], ['estoque', 'bi-box-seam', 'No Estoque de T.I. do local']].map(([v, ic, n]) => `<label class="en-destino"><input type="radio" name="et-d" value="${v}" ${v === st.destino ? 'checked' : ''}><span><i class="bi ${ic}" aria-hidden="true"></i> ${n}</span></label>`).join('')}</div></fieldset>
      <div id="et-quem"></div>
      <section class="et-sec"><label class="form-label et-tit" for="et-obs">Observação</label>
        <textarea class="form-control" id="et-obs" rows="2" maxlength="500" placeholder="Ex.: ficou na sala do gerente">${esc(st.obs)}</textarea></section>
      <div class="et-fim"><button type="submit" class="btn btn-primary" id="et-ok"><i class="bi bi-check2-circle" aria-hidden="true"></i> Registrar entrega</button></div>
    </div></form>`;
  const $ = (s) => el.querySelector(s);
  const mexer = () => { if (enviando) return; EntregaTela.guardar({ ...st, itens: st.itens, quem: quem ? quem.valores() : st.quem }); };
  const totalFotos = () => st.itens.reduce((n, i) => n + i.fotos.length, st.fotos.length);
  // o que não está no inventário é cadastrado na entrega, quando dá para saber a empresa
  const cadastra = () => !!(prep && prep.cadastra);
  // sem item nenhum, as fotos ficam aqui; o primeiro item posto leva as que já foram tiradas para o cartão dele
  function desenharSoltas() {
    const cx = $('#et-soltas'); cx.classList.toggle('d-none', !!st.itens.length); cx.innerHTML = st.itens.length ? '' : Entrega.botoesFoto();
    if (!st.itens.length) Entrega.ligarFotos(cx, st.fotos, { total: totalFotos, aoMexer: mexer });
  }

  // ---- itens já postos ----
  function desenharItens(focar) {
    $('#et-destino').classList.toggle('d-none', !st.itens.some((i) => (i.asset_id ? i.muda : cadastra())));
    $('#et-q-rot').textContent = st.itens.length ? 'Pôr mais um item' : 'Etiqueta ou nome do item';
    const cx = $('#et-itens');
    cx.innerHTML = st.itens.map((i, n) => `<article class="et-item" data-n="${n}">
        <div class="et-item-cab"><div class="et-item-tx"><b>${esc(i.nome)}</b><small>${i.etiqueta ? `<span class="en-num">${esc(i.etiqueta)}</span>${i.como === 'camera' ? ' · lida pela câmera' : ''}` : ''}${i.asset_id ? `${i.etiqueta ? ' · ' : ''}${esc(i.onde || 'No inventário')}` : `${i.etiqueta ? ' · ' : ''}${cadastra() ? 'item novo: entra no inventário' : 'fica só no comprovante'}`}</small></div>
          ${i.fixo ? '' : `<label class="et-qtd"><span class="visually-hidden">Quantidade de ${esc(i.nome)}</span><input type="number" class="form-control form-control-sm" min="1" max="${i.max || 9999}" inputmode="numeric" value="${i.qtd}" data-qtd><span>un</span></label>`}
          <button type="button" class="btn btn-sm btn-outline-secondary" data-tirar aria-label="Tirar ${esc(i.nome)} da entrega" title="Tirar"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div>
        ${Entrega.botoesFoto()}
      </article>`).join('');
    cx.querySelectorAll('.et-item').forEach((b) => {
      const n = Number(b.dataset.n); const i = st.itens[n];
      Entrega.ligarFotos(b, i.fotos, { total: totalFotos, aoMexer: mexer });
      b.querySelector('[data-qtd]')?.addEventListener('input', (e) => { i.qtd = Math.max(1, parseInt(e.target.value, 10) || 1); mexer(); });
      b.querySelector('[data-tirar]').addEventListener('click', () => { if (st.itens.length === 1) st.fotos = i.fotos; else i.fotos.forEach((f) => URL.revokeObjectURL(f.src)); st.itens.splice(n, 1); mexer(); desenharItens(); $('#et-q').focus({ preventScroll: true }); });
    });
    desenharSoltas();
    if (focar) cx.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function por(i) {
    if (st.itens.length >= 40) { toast('Até 40 itens por entrega. Faça outra entrega com o resto.', 'warning'); return; }
    if (i.asset_id && st.itens.some((x) => x.asset_id === i.asset_id)) { toast(`${i.nome} já está na entrega.`, 'info'); limparBusca(); return; }
    st.itens.push({ qtd: 1, ...i, fotos: st.itens.length ? [] : st.fotos }); st.fotos = []; limparErroCampo($('#et-q')); limparBusca(); mexer(); desenharItens(true);
  }
  const limparBusca = () => { $('#et-q').value = ''; delete $('#et-q').dataset.como; $('#et-achados').innerHTML = ''; };

  // ---- procurar: a etiqueta exata entra sozinha quando veio da câmera ----
  let vez = 0; let espera = null;
  async function procurar() {
    const campo = $('#et-q'); const t = campo.value.trim(); const cx = $('#et-achados'); vez += 1; const minha = vez;
    if (t.length < 2) { cx.innerHTML = ''; return null; }
    const lida = campo.dataset.como === 'camera'; let achados = [];
    try { achados = await API.get(`/entregas/procurar?q=${encodeURIComponent(t)}${st.local ? `&location_id=${st.local}` : ''}`); } catch (e) { if (minha === vez) cx.innerHTML = `<p class="et-nada">${esc(e.message)}</p>`; return null; }
    if (minha !== vez || !document.body.contains(cx)) return null;
    const exato = achados.find((a) => a.exata);
    const deItem = (a) => ({ asset_id: a.id, nome: a.nome, etiqueta: a.etiqueta || (lida ? t.toUpperCase() : ''), como: lida && a.exata ? 'camera' : 'digitada', onde: a.onde, fixo: a.controle !== 'quantidade', max: a.quantidade, muda: true });
    if (lida && exato && !exato.aviso) { por(deItem(exato)); return []; }
    const pareceEtiqueta = lida || (/\d/.test(t) && !/\s/.test(t) && t.length <= 20);
    cx.innerHTML = `${achados.map((a, k) => (a.aviso ? `<div class="et-achado nao"><span><b>${esc(a.nome)}</b>${a.etiqueta ? ` <span class="en-num">${esc(a.etiqueta)}</span>` : ''}<small><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ${esc(a.aviso)}</small></span></div>`
      : `<button type="button" class="et-achado" data-k="${k}" data-ux-rotulo="Escolher item achado"><span><b>${esc(a.nome)}</b>${a.etiqueta ? ` <span class="en-num">${esc(a.etiqueta)}</span>` : ''}<small>${esc(a.onde || '')}${a.controle === 'quantidade' ? ` · ${a.quantidade} un` : ''} · ${esc(a.situacao)}</small></span><i class="bi bi-plus-lg" aria-hidden="true"></i></button>`)).join('')}
      ${exato ? '' : `<button type="button" class="et-achado et-assim" data-assim data-ux-rotulo="Pôr item sem inventário"><span><b>Pôr "${esc(t)}" assim mesmo</b><small>${pareceEtiqueta ? `A etiqueta não está no inventário: ${cadastra() ? 'o item é cadastrado com ela' : 'fica só no comprovante'}` : cadastra() ? 'Item novo: entra no inventário' : 'Fica só no comprovante'}</small></span><i class="bi bi-plus-lg" aria-hidden="true"></i></button>`}`;
    cx.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => por(deItem(achados[Number(b.dataset.k)]))));
    cx.querySelector('[data-assim]')?.addEventListener('click', async () => {
      if (!pareceEtiqueta) { por({ nome: t }); return; }
      const nome = await pedirNome(t); if (nome !== null) porEtiqueta(t, nome, lida);
    });
    return achados;
  }
  const porEtiqueta = (t, nome, lida) => por({ nome: nome || `Item com a etiqueta ${t.toUpperCase()}`, etiqueta: t.toUpperCase(), como: lida ? 'camera' : 'digitada', fixo: true });
  // etiqueta que o inventário não conhece: pergunta o nome, mas dá para deixar em branco
  const pedirNome = (etq) => perguntarTexto({ title: `Etiqueta ${etq.toUpperCase()}`, label: 'Que item é este? (pode ficar em branco)', confirmText: 'Pôr na entrega', max: 160 });
  const q = $('#et-q');
  q.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(procurar, q.dataset.como === 'camera' ? 0 : 280); });
  q.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; e.preventDefault(); clearTimeout(espera);
    procurar().then(() => { const b = $('#et-achados .et-achado:not(.nao)'); if (b && document.activeElement === q) b.click(); });
  });

  // ---- o que depende do local: pedidos esperando e quem recebe ----
  async function trocouLocal() {
    const cx = $('#et-pedidos'); const cq = $('#et-quem'); const id = st.local;
    let novo; try { novo = await API.get(`/entregas/preparo${id ? `?location_id=${id}` : ''}`); } catch (e) { showError(e); novo = { sugestoes: [], ultima: null, pedidos: [], cadastra: false }; }
    if (id !== st.local || !document.body.contains(cx)) return;
    // quem já escreveu o nome ou assinou não perde nada ao trocar o local
    const antes = quem ? { v: quem.valores(), t: quem.tracos() } : null; const fica = !!antes && (antes.t.length > 0 || JSON.stringify(antes.v) !== quemAuto);
    if (quem) { st.quem = null; quem.fim(); quem = null; }
    prep = novo;
    const ST = { rota: 'na rota', chegou: 'separado', comprado: 'comprado', solicitado: 'pedido' }; const CABE = 4;
    cx.innerHTML = prep.pedidos.length ? `<div class="et-pedidos"><b>${prep.pedidos.length === 1 ? '1 item de pedido espera' : `${prep.pedidos.length} itens de pedidos esperam`} entrega aqui</b><small>Entregue por aqui e o pedido muda de etapa junto.</small>
        ${prep.pedidos.map((p, k) => `<div class="et-pedido ${k >= CABE ? 'd-none' : ''}">${ingresso(p.ticket_id)}<span>${p.quantity} ${esc(p.unit || 'un')} · ${esc(p.name)}<small>${ST[p.status] || ''}${p.para_nome ? ` · para ${esc(p.para_nome)}` : ''}</small></span><button type="button" class="btn btn-sm btn-outline-primary" data-t="${p.ticket_id}" data-m="${p.id}">Entregar</button></div>`).join('')}${prep.pedidos.length > CABE ? `<button type="button" class="btn btn-sm btn-link et-mais" data-mais>+ ${prep.pedidos.length - CABE} ${prep.pedidos.length - CABE === 1 ? 'item' : 'itens'}</button>` : ''}</div>` : '';
    cx.querySelector('[data-mais]')?.addEventListener('click', (e) => { cx.querySelectorAll('.et-pedido.d-none').forEach((x) => x.classList.remove('d-none')); e.currentTarget.remove(); });
    cx.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { if (await Entrega.abrir({ ticketId: b.dataset.t, mid: b.dataset.m })) await trocouLocal(); } catch (e) { showError(e); } finally { b.disabled = false; } }));
    const ini = fica ? antes.v : st.quem && st.quem.nome ? st.quem : null;
    cq.innerHTML = Entrega.quemHtml(prep, 'et', ini);
    quem = Entrega.ligarQuem(cq, prep, mexer); quemAuto = ini ? '' : JSON.stringify(quem.valores());
    if (fica && antes.t.length) requestAnimationFrame(() => { if (quem) quem.porTracos(antes.t); });
    desenharItens();
  }
  $('#et-local').addEventListener('change', (e) => { st.local = e.target.value; limparErroCampo(e.target); mexer(); trocouLocal(); if ($('#et-q').value) procurar(); });
  el.querySelectorAll('[name="et-d"]').forEach((r) => r.addEventListener('change', () => { st.destino = r.value; mexer(); }));
  $('#et-obs').addEventListener('input', (e) => { st.obs = e.target.value; mexer(); });
  $('[data-zerar]')?.addEventListener('click', () => { [st, ...st.itens].forEach((i) => i.fotos.forEach((f) => URL.revokeObjectURL(f.src))); EntregaTela.guardar(null); router(); });

  $('.et-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (enviando) return;
    // ficou algo escrito na busca: se só existe um caminho, entra sozinho; se há parecidos no inventário, a pessoa escolhe
    const t = q.value.trim();
    if (t) {
      clearTimeout(espera); const lida = q.dataset.como === 'camera'; const achados = await procurar();
      if (q.value.trim() && achados && !achados.length) { if (/\d/.test(t) && !/\s/.test(t) && t.length <= 20) porEtiqueta(t, '', lida); else por({ nome: t }); }
      if (q.value.trim()) { erroCampo(q, 'Escolha o item na lista abaixo, ou apague para seguir sem ele.'); return; }
    }
    const assinou = quem ? quem.ler() : { recebeu: {} }; if (!assinou) return;
    if (!st.local && !st.itens.length && !st.fotos.length && !st.obs.trim() && !assinou.recebeu.nome && !assinou.imagem) { toast('A entrega está em branco. Ponha uma foto, um item ou a assinatura.', 'warning'); return; }
    const fd = new FormData();
    fd.append('dados', JSON.stringify({ location_id: st.local, destino: st.destino, observacao: st.obs, recebeu: assinou.recebeu, assinatura_de: assinou.assinatura_de,
      itens: st.itens.map((i) => ({ asset_id: i.asset_id, nome: i.nome, qtd: i.qtd, un: 'un', etiqueta: i.etiqueta, como: i.como })) }));
    st.itens.forEach((i, n) => i.fotos.forEach((f) => fd.append(`foto_${n}`, f.blob, Entrega.extFoto(f))));
    st.fotos.forEach((f) => fd.append('foto_geral', f.blob, Entrega.extFoto(f)));
    if (assinou.imagem) fd.append('assinatura', await assinou.imagem(), 'rubrica.png');
    const ok = $('#et-ok'); const era = ok.innerHTML; enviando = true; ok.disabled = true; ok.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Enviando…';
    try {
      const r = await API.post('/entregas', fd, true);
      EntregaTela.guardar(null); quem?.fim();
      toast(`Entrega registrada. Código ${r.codigo}.`, 'success'); location.hash = `#/entregas/${r.id}`;
    } catch (e) {
      // nada se perde: a tela continua com as fotos e a assinatura
      enviando = false; ok.disabled = false; ok.innerHTML = era;
      const d = e.data || {}; if (d.campo === 'assinatura' && quem && quem.ehMesma()) quem.usarMesma(false);
      const alvo = d.campo === 'local' ? $('#et-local') : d.campo === 'item' ? q : d.campo && quem ? quem.campo(d.campo) : null;
      if (alvo) erroCampo(alvo, e.message); else showError(e);
    }
  });
  await trocouLocal();
};

// ===================== Entregas feitas =====================
Views.entregas = async function entregas(el) {
  if (!Entrega.veEntregas()) { el.innerHTML = EntregaTela.semAcesso(); return; }
  const st = { q: '', periodo: '30', local: '', tecnicos: [], rubrica: '' };
  try { Object.assign(st, JSON.parse(sessionStorage.getItem('et_filtros') || '{}')); } catch { /* padrão */ }
  const PER = [['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias'], ['tudo', 'Tudo']];
  const locais = await API.get('/locations?active=true').catch(() => []);
  el.innerHTML = `<div class="card panel-card mb-3"><div class="card-body">
      <div class="ds-filtros">
        <div class="iv-busca"><i class="bi bi-search" aria-hidden="true"></i><input class="form-control form-control-sm" id="et-busca" placeholder="Item, etiqueta, quem recebeu ou código" value="${esc(st.q)}" aria-label="Buscar entrega"></div>
        <div class="seg" role="group" aria-label="Período">${PER.map(([k, n]) => `<button type="button" data-per="${k}" aria-pressed="${st.periodo === k}" class="${st.periodo === k ? 'active' : ''}">${n}</button>`).join('')}</div>
        <select class="form-select form-select-sm" id="et-flocal" aria-label="Local"><option value="">Todos os locais</option>${locais.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((l) => `<option value="${l.id}" ${String(l.id) === String(st.local) ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        ${EntregaTela.registra() ? '<a class="btn btn-primary btn-sm ms-md-auto" href="#/entregas/nova"><i class="bi bi-plus-lg" aria-hidden="true"></i> Nova entrega</a>' : ''}
      </div>
      <div class="tb-grupos et-grupos" id="et-chips"></div>
    </div></div>
    <div class="oc-resumo" id="et-resumo" role="status"></div><div id="et-lista">${spinner()}</div>`;
  const $ = (s) => el.querySelector(s); let dados = { entregas: [] }; let vez = 0;
  const guardar = () => { try { sessionStorage.setItem('et_filtros', JSON.stringify(st)); } catch { /* sem armazenamento */ } };
  const passa = (e) => (!st.tecnicos.length || st.tecnicos.includes(String(e.tecnico_id))) && (!st.rubrica || (st.rubrica === 'com') === e.tem_rubrica);

  async function carregar() {
    guardar(); vez += 1; const minha = vez; const p = new URLSearchParams();
    if (st.q) p.set('q', st.q); if (st.local) p.set('location_id', st.local);
    if (st.periodo !== 'tudo') { const d = new Date(Date.now() - Number(st.periodo) * 864e5); p.set('de', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }
    try { const r = await API.get(`/entregas?${p}`); if (minha !== vez || !document.body.contains(el.querySelector('#et-lista'))) return; dados = r; } catch (e) { if (minha === vez) $('#et-lista').innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    chips(); desenhar();
  }
  function chips() {
    const L = dados.entregas; const tec = new Map(); L.forEach((e) => { if (e.tecnico_id) tec.set(String(e.tecnico_id), e.entregue_por || 'Sem nome'); });
    st.tecnicos = st.tecnicos.filter((t) => tec.has(t));
    const um = (on, rot, n, attr) => `<button type="button" class="f-chip ${on ? 'on' : ''} ${n ? '' : 'f-zero'}" aria-pressed="${on}" ${attr}>${rot} <b>${n}</b></button>`;
    const curto = (n) => { const p = n.trim().split(/\s+/)[0]; return [...tec.values()].filter((x) => x.trim().split(/\s+/)[0] === p).length > 1 ? n : p; };
    $('#et-chips').innerHTML = `${tec.size > 1 ? `<div class="tb-grupo"><span class="tb-label">Técnico</span><div class="chip-row">${[...tec.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([id, n]) => um(st.tecnicos.includes(id), esc(curto(n)), L.filter((e) => String(e.tecnico_id) === id).length, `data-tec="${id}" data-ux-rotulo="Filtro por técnico" title="${esc(n)}"`)).join('')}</div></div>` : ''}
      ${L.length ? `<div class="tb-grupo"><span class="tb-label">Assinatura</span><div class="chip-row">${um(st.rubrica === 'com', 'Assinadas', L.filter((e) => e.tem_rubrica).length, 'data-rub="com"')}${um(st.rubrica === 'sem', 'Sem assinatura', L.filter((e) => !e.tem_rubrica).length, 'data-rub="sem"')}</div></div>` : ''}`;
    el.querySelectorAll('[data-tec]').forEach((b) => b.addEventListener('click', () => { const t = b.dataset.tec; st.tecnicos = st.tecnicos.includes(t) ? st.tecnicos.filter((x) => x !== t) : [...st.tecnicos, t]; guardar(); chips(); desenhar(); }));
    el.querySelectorAll('[data-rub]').forEach((b) => b.addEventListener('click', () => { st.rubrica = st.rubrica === b.dataset.rub ? '' : b.dataset.rub; guardar(); chips(); desenhar(); }));
  }
  function desenhar() {
    const L = dados.entregas.filter(passa); const v = L.filter((e) => !e.anulada_em); const soma = (f) => v.reduce((n, e) => n + (Number(f(e)) || 0), 0);
    const lista = $('#et-lista');
    $('#et-resumo').innerHTML = L.length ? `<span><b>${v.length}</b> ${v.length === 1 ? 'entrega' : 'entregas'}</span><span><b>${soma((e) => e.quantity)}</b> itens</span><span><i class="bi bi-vector-pen" aria-hidden="true"></i> <b>${v.filter((e) => e.tem_rubrica).length}</b> assinadas</span>${dados.ve_valor ? `<span><i class="bi bi-cash-coin" aria-hidden="true"></i> <b>${EntregaTela.moeda(soma((e) => e.valor))}</b></span>` : ''}${dados.mais ? '<span>Mostrando as 500 mais recentes</span>' : ''}` : '';
    if (!L.length) {
      const filtro = st.q || st.local || st.tecnicos.length || st.rubrica || st.periodo !== 'tudo';
      lista.innerHTML = emptyState(filtro ? 'Nenhuma entrega com esse filtro' : 'Nenhuma entrega registrada', filtro ? 'Aumente o período ou tire um filtro.' : 'As entregas dos pedidos e as registradas aqui aparecem nesta lista.', 'bi-clipboard-check',
        EntregaTela.registra() ? { href: '#/entregas/nova', label: 'Nova entrega', icon: 'bi-plus-lg' } : null);
      return;
    }
    lista.innerHTML = `<div class="et-lista">${L.map((e) => { const it = EntregaTela.nomes(e.itens); return `<a class="et-linha ${e.anulada_em ? 'anulada' : ''}" href="#/entregas/${e.id}" data-ux-rotulo="Abrir entrega">
        <span class="et-l-quando">${esc(new Date(e.quando).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }))}<small>${esc(new Date(e.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</small></span>
        <span class="et-l-item"><b>${it.length ? `${esc(it.slice(0, 2).join(', '))}${it.length > 2 ? ` e mais ${it.length - 2}` : ''}` : 'Sem item escrito'}</b><small><i class="bi bi-geo-alt" aria-hidden="true"></i> ${esc(e.local || 'Sem local')}${e.ticket_id ? ` · chamado #${esc(e.ticket_id)}` : ''}</small></span>
        <span class="et-l-quem">${e.recebeu_nome ? esc(e.recebeu_nome) : '<span class="text-muted">Sem nome</span>'}<small>entregue por ${esc(e.entregue_por || 'sem nome')}</small></span>
        <span class="et-l-prova">${e.anulada_em ? '<span class="tg tg-red">Anulada</span>' : `<span class="et-prova ${e.tem_rubrica ? '' : 'falta'}">${e.tem_rubrica ? '<i class="bi bi-vector-pen" aria-hidden="true"></i> Assinada' : 'Sem assinatura'}</span><span class="et-prova ${e.fotos ? '' : 'falta'}" title="${e.fotos === 1 ? '1 foto' : `${e.fotos} fotos`}"><i class="bi bi-camera" aria-hidden="true"></i> ${e.fotos}</span>`}<small class="en-num">${e.hash ? Entrega.codigo(e.hash) : 'sem código'}</small></span>
        ${dados.ve_valor ? `<span class="et-l-valor">${e.valor === null || e.valor === undefined ? '<small>sem valor</small>' : EntregaTela.moeda(e.valor)}</span>` : ''}
      </a>`; }).join('')}</div>`;
    lista.firstElementChild.classList.toggle('com-valor', !!dados.ve_valor);
  }
  let espera = null;
  $('#et-busca').addEventListener('input', (e) => { clearTimeout(espera); espera = setTimeout(() => { st.q = e.target.value.trim(); carregar(); }, 300); });
  $('#et-flocal').addEventListener('change', (e) => { st.local = e.target.value; carregar(); });
  el.querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => { st.periodo = b.dataset.per; el.querySelectorAll('[data-per]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar(); }));
  await carregar();
};

// ===================== O comprovante =====================
Views.entregaUma = async function entregaUma(id, el) {
  if (!Entrega.veEntregas()) { el.innerHTML = EntregaTela.semAcesso(); return; }
  let e; let marca = {};
  try { [e, marca] = await Promise.all([API.get(`/entregas/${id}`), Conexao.buscar('/api/settings/public').then((r) => r.json()).catch(() => ({}))]); } catch (x) { el.innerHTML = emptyState(x.status === 404 ? 'Entrega não encontrada' : 'Não foi possível carregar', x.message, 'bi-clipboard-x', x.status === 404 ? { href: '#/entregas', label: 'Ver as entregas', icon: 'bi-clipboard-check' } : null); return; }
  const papel = String(new URLSearchParams(location.hash.split('?')[1] || '').get('codigo') || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  const c = e.conferencia; const difere = papel && (!e.hash || !e.hash.startsWith(papel));
  const aviso = (cls, ic, t, x) => `<div class="et-conf ${cls}" role="status"><i class="bi ${ic}" aria-hidden="true"></i><div><b>${t}</b><span>${x}</span></div></div>`;
  const situacao = difere ? aviso('nao', 'bi-shield-x', 'O código do papel não é o desta entrega', `No papel começa com <span class="en-num">${esc(Entrega.codigo(papel))}</span>; aqui é <span class="en-num">${esc(e.codigo || 'sem código')}</span>. O registro foi trocado depois que o papel saiu.`)
    : c.situacao === 'confere' ? aviso('ok', 'bi-shield-check', papel ? 'O papel e o sistema conferem' : 'Código confere', 'Nada mudou desde a entrega: itens, fotos, quem recebeu e assinatura são os mesmos.')
      : c.situacao === 'mudou' ? aviso('nao', 'bi-shield-x', 'Este registro mudou depois da entrega', `Não é mais igual ao que foi assinado: ${esc(c.mudou.join(', '))}.${c.fotos_que_faltam ? ` ${c.fotos_que_faltam === 1 ? 'Falta 1 foto' : `Faltam ${c.fotos_que_faltam} fotos`}.` : ''}`)
        : aviso('', 'bi-shield', 'Entrega sem código', 'Foi registrada antes de o código existir. Não dá para conferir se algo mudou.');
  const fotos = e.lista_fotos.map((f, i) => ({ src: Entrega.comToken(f.url), nome: `Foto ${i + 1}` }));
  const lin = (r, v) => (v ? `<div><dt>${r}</dt><dd>${v}</dd></div>` : '');
  const doc = `<div class="rl-doc et-doc" id="et-doc">
      <header class="et-doc-cab"><div><div class="rl-capa-marca">${marca.logo ? `<img src="${esc(marca.logo)}" alt="">` : '<i class="bi bi-headset"></i>'}<span>${esc(marca.app_name || 'Central de Serviços')}</span></div>
        <h1>Comprovante de entrega</h1><p>Nº ${e.id} · ${esc(fmt.dateTime(e.quando))}</p></div>
        ${e.qr ? `<figure class="et-qr">${e.qr}<figcaption>Aponte a câmera<br>para conferir</figcaption></figure>` : ''}</header>
      ${e.anulada_em ? `<p class="et-anulada"><b>ENTREGA ANULADA</b> em ${esc(fmt.dateTime(e.anulada_em))}${e.anulada_por ? ` por ${esc(e.anulada_por)}` : ''}: ${esc(e.anulada_motivo || '')}</p>` : ''}
      <dl class="et-doc-dados">${lin('Local', `${esc(e.local || 'Não informado')}${e.empresa ? `<small>${esc(e.empresa)}</small>` : ''}`)}${lin('Entregue por', esc(e.entregue_por || '—'))}
        ${lin('Recebido por', e.recebeu_nome ? `${esc(e.recebeu_nome)}<small>${[e.recebeu_cargo, e.recebeu_telefone ? Entrega.fone(e.recebeu_telefone) : ''].filter(Boolean).map(esc).join(' · ')}</small>` : 'Não informado')}
        ${lin('Chamado', e.ticket_id ? `<a href="#/tickets/${e.ticket_id}">#${esc(e.ticket_id)}</a>${e.chamado_titulo ? `<small>${esc(e.chamado_titulo)}</small>` : ''}` : '')}</dl>
      ${e.itens.length ? `<table class="rl-tab ds-sem-pilha"><thead><tr><th>Item</th><th>Etiqueta</th><th class="rl-num">Quantidade</th></tr></thead><tbody>${e.itens.map((i) => `<tr><td>${i.asset_id && Inv.ligado() ? `<a href="#/inventory/${i.asset_id}">${esc(i.nome)}</a>` : esc(i.nome)}</td><td>${i.etiqueta ? `<span class="en-num">${esc(i.etiqueta)}</span>` : '—'}</td><td class="rl-num">${esc(i.qtd)} ${esc(i.un || 'un')}</td></tr>`).join('')}</tbody></table>` : `<p class="et-doc-obs">${fotos.length ? 'Sem item escrito. Veja as fotos abaixo.' : 'Sem item escrito.'}</p>`}
      ${e.observacao ? `<p class="et-doc-obs"><b>Observação:</b> ${esc(e.observacao)}</p>` : ''}
      ${fotos.length ? `<div class="et-doc-fotos">${fotos.map((f, i) => `<button type="button" data-foto="${i}" aria-label="Ver a foto ${i + 1}"><img src="${esc(f.src)}" alt="Foto ${i + 1} da entrega"></button>`).join('')}</div>` : ''}
      <div class="et-doc-ass">${e.tem_rubrica ? `<img src="${Entrega.urlRubrica(e.id)}" alt="Assinatura de ${esc(e.recebeu_nome || 'quem recebeu')}">` : '<span class="et-sem-ass">Sem assinatura</span>'}<div>${esc(e.recebeu_nome || 'Quem recebeu')}</div></div>
      ${e.hash ? `<footer class="et-doc-pe"><div>Código da entrega <b class="en-num">${esc(e.codigo)}</b></div><div class="et-hash en-num">${esc(e.hash)}</div><div>O código é calculado com os itens, as fotos, quem recebeu e a assinatura (SHA-256). Se algo mudar depois, ele não confere mais.</div></footer>` : ''}
    </div>`;
  const o = e.orcamento;
  el.innerHTML = `<div class="et-uma"><div class="et-lado">
      ${situacao}
      <div class="et-acoes"><button type="button" class="btn btn-primary" id="et-pdf"><i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> Imprimir ou PDF</button>
        ${EntregaTela.registra() ? `<a class="btn btn-outline-secondary" href="#/entregas/nova${e.location_id ? `?local=${e.location_id}` : ''}"><i class="bi bi-plus-lg" aria-hidden="true"></i> Outra entrega</a>` : ''}
        ${e.pode_anular ? '<button type="button" class="btn btn-link et-anular" id="et-anular">Anular entrega</button>' : ''}</div>
      ${o ? `<form class="card panel-card et-valor" id="et-valor" novalidate><div class="card-body"><h6><i class="bi bi-lock-fill" aria-hidden="true"></i> Valor e orçamento</h6><p>Só o Administrador Mestre vê. Não sai no comprovante.</p>
        <label class="form-label" for="et-v">Valor da entrega</label><div class="input-group"><span class="input-group-text">R$</span><input class="form-control" id="et-v" inputmode="decimal" autocomplete="off" value="${e.valor === null || e.valor === undefined ? '' : Number(e.valor).toFixed(2).replace('.', ',')}" placeholder="Sem valor"><button type="submit" class="btn btn-outline-primary">Salvar</button></div>
        <small>${o.posto !== null ? 'Escrito pelo administrador.' : e.valor === null || e.valor === undefined ? 'Nem o pedido nem o item têm preço.' : o.preco_pedido !== null ? 'Vem do preço do pedido.' : 'Vem do preço dos itens no inventário.'}</small>
        ${o.cotacoes.length ? `<h6 class="mt-3">Cotações do pedido</h6><ul class="et-cots">${o.cotacoes.map((q) => `<li class="${q.escolhida ? 'sim' : ''}"><span>${esc(q.loja || 'Loja')}${q.modelo ? `<small>${esc(q.modelo)}</small>` : ''}</span><b>${q.preco === null || q.preco === undefined ? '—' : EntregaTela.moeda(q.preco)}</b>${q.escolhida ? '<span class="tg tg-green">Escolhida</span>' : ''}</li>`).join('')}</ul>` : ''}</div></form>` : ''}
    </div>${doc}</div>`;
  if (window.pintarMigalhas) { migalhaExtra = `Entrega ${e.id}`; pintarMigalhas(); }
  const $ = (s) => el.querySelector(s);
  el.querySelectorAll('[data-foto]').forEach((b) => b.addEventListener('click', () => Galeria.abrir(fotos, Number(b.dataset.foto))));
  $('#et-pdf').addEventListener('click', async () => {
    const cx = document.createElement('div'); cx.id = 'rl-print'; cx.innerHTML = $('#et-doc').outerHTML.replace('id="et-doc"', '');
    // as fotos e a assinatura precisam estar carregadas antes de imprimir
    document.body.appendChild(cx); await Promise.all([...cx.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    document.body.classList.add('imprimindo-relatorio'); const antes = document.title; document.title = `Entrega ${e.id} ${e.local || ''} ${e.codigo || ''}`.trim();
    const limpar = () => { document.body.classList.remove('imprimindo-relatorio'); cx.remove(); document.title = antes; window.removeEventListener('afterprint', limpar); };
    window.addEventListener('afterprint', limpar);
    setTimeout(() => { window.print(); setTimeout(() => { if (cx.isConnected) limpar(); }, 1500); }, 100);
  });
  $('#et-valor')?.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const i = $('#et-v'); const t = i.value.trim().replace(/[^\d,.]/g, ''); const v = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
    if (t && !Number.isFinite(Number(v))) { erroCampo(i, 'Escreva só o número, como 350,00.'); return; }
    try { await API.request('PUT', `/entregas/${e.id}/valor`, { valor: v === '' ? null : v }); toast('Valor salvo.', 'success'); Views.entregaUma(id, el); } catch (x) { if (x.data && x.data.campo) erroCampo(i, x.message); else showError(x); }
  });
  $('#et-anular')?.addEventListener('click', async () => {
    const motivo = await confirmDialog({ title: `Anular a entrega ${e.id}`, danger: true, confirmText: 'Anular entrega',
      body: '<p>Ela continua na lista, marcada como anulada, e sai das contas do relatório. O que entrou no inventário continua lá. Não dá para desfazer.</p><label class="form-label" for="et-motivo">Por que está sendo anulada?</label><input class="form-control" id="et-motivo" maxlength="300">',
      ler: (m) => { const k = m.querySelector('#et-motivo'); if (!k.value.trim()) { erroCampo(k, 'Escreva o motivo.'); return null; } return k.value.trim(); } });
    if (!motivo) return;
    try { await API.post(`/entregas/${e.id}/anular`, { motivo }); toast('Entrega anulada.', 'success'); Views.entregaUma(id, el); } catch (x) { showError(x); }
  });
};
