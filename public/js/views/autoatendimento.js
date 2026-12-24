// ---------------------------------------------------------------
// Views.autoatendimento — Relatórios > Autoatendimento (07/12/2026)
//   Os mesmos dados do grupo "Autoatendimento e pedidos junto" dos Relatórios em PDF, na tela:
//   - Resolvidos sem abrir chamado: o checklist "Antes de abrir" (quem resolveu sozinho, por categoria e por pessoa,
//     com os gestores destacados; os passos que mais deram "Não consegui"; por que pularam)
//   - Pedidos incluídos em outros chamados: materiais e manutenção pedidos na abertura e os itens que a TI adicionou depois
//   - Equipamento reserva: manutenções em que quem pediu precisava de um reserva
//   - Observadores: chamados com observador e quem mais acompanhou
//   Filtros: período, empresa e posto (ficam lembrados neste navegador). Dados: GET /api/relatorios (as 4 seções).
// ---------------------------------------------------------------

Views.autoatendimento = async function autoatendimento(el) {
  const user = API.user || {};
  if (!Roles.canSeeDashboard(user)) {
    location.hash = '#/tickets';
    toast('Seu perfil não vê os relatórios.', 'warning');
    return;
  }
  const SECOES = 'antes_abrir,incluidos,reserva,observadores';
  const hoje = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const menos = (n) => { const d = new Date(hoje); d.setDate(d.getDate() - n); return iso(d); };
  const PERIODOS = [
    ['30', '30 dias', () => [menos(29), iso(hoje)]],
    ['90', '90 dias', () => [menos(89), iso(hoje)]],
    ['mes', 'Este mês', () => [iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), iso(hoje)]],
    ['mes_passado', 'Mês passado', () => [iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)), iso(new Date(hoje.getFullYear(), hoje.getMonth(), 0))]],
    ['ano', '12 meses', () => [menos(364), iso(hoje)]],
  ];
  let prefs = { periodo: '30', entity: '', posto: '' };
  try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('auto_prefs') || '{}') }; } catch { /* padrão */ }
  if (!PERIODOS.some((p) => p[0] === prefs.periodo)) prefs.periodo = '30';
  const salvar = () => { try { localStorage.setItem('auto_prefs', JSON.stringify(prefs)); } catch { /* sem armazenamento */ } };

  const num = (v) => Number(v || 0).toLocaleString('pt-BR');
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const somar = (rows, k) => (rows || []).reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const quando = (s) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
  // (21/12/2026) data só com o dia: monta direto (lida como meia-noite UTC, aparecia com um dia a menos)
  const dia = (d) => { if (!d) return '—'; const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }); };
  const chamado = (id) => (id ? `<a href="#/tickets/${id}">#${id}</a>` : '—');
  const onde = (r) => esc(r.posto || '—') + (r.empresa && !prefs.entity && !window.EMPRESA_UNICA ? ` <small class="text-muted">· ${esc(r.empresa)}</small>` : '');
  const perfil = (p) => (p === 'Gestor' ? '<span class="tg tg-violet">Gestor</span>' : p === 'ORCIM' ? '<span class="tg tg-teal">ORCIM</span>' : `<span class="tg tg-gray">${esc(p || '—')}</span>`);
  const etapa = (s) => (window.MANUT_ETAPAS && MANUT_ETAPAS[s] ? MANUT_ETAPAS[s][0] : s);
  const equip = (m) => `${esc(m.equipamento || '—')}${m.asset_tag ? ` <span class="au-etq">${esc(m.asset_tag)}</span>` : ''}`;
  const kpi = (v, rot, tom = '') => `<div class="au-kpi ${tom}"><b>${v}</b><span>${rot}</span></div>`;
  const tabela = (cab, linhas, vazio) => (!linhas.length ? `<p class="au-vazio">${vazio}</p>`
    : `<div class="table-responsive"><table class="table table-sm align-middle au-tab mb-0"><thead><tr>${cab.map((c) => `<th class="${c[1] || ''}">${c[0]}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map((l) => `<tr>${l.map((x, i) => `<td class="${cab[i][1] || ''}">${x ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
  const barras = (itens, cor = 'var(--primary)') => (!itens.length ? '<p class="au-vazio">Nada no período.</p>' : (() => {
    const topo = Math.max(...itens.map((i) => i.v), 1);
    return `<div class="au-barras">${itens.slice(0, 10).map((i) => `<div class="au-barra"><span class="au-barra-nome" title="${esc(i.rot)}">${esc(i.rot)}</span>
      <span class="au-trilho"><i style="width:${Math.max(3, (i.v / topo) * 100)}%;background:${cor}"></i></span><b>${num(i.v)}</b></div>`).join('')}</div>`;
  })());
  const contarPor = (rows, k) => Object.entries((rows || []).reduce((m, x) => { const c = x[k] || '—'; m[c] = (m[c] || 0) + 1; return m; }, {}))
    .sort((a, b) => b[1] - a[1]).map(([rot, v]) => ({ rot, v }));
  const card = (id, icone, cor, titulo, sub, corpo, extra = '') => `<section class="card panel-card au-card" id="${id}">
      <div class="au-card-cab"><span class="au-card-ico ${cor}"><i class="bi ${icone}"></i></span><div class="flex-grow-1"><b>${titulo}</b><small>${sub}</small></div>${extra}</div>
      <div class="au-card-corpo">${corpo}</div></section>`;

  el.innerHTML = `
    <div class="card panel-card cz-filtro-card mb-3 au-filtros">
      <div class="cz-fgrupo">
        <span class="cz-flabel"><i class="bi bi-calendar3"></i> Período</span>
        <div class="seg" role="group" aria-label="Período">${PERIODOS.map(([v, r]) => `<button type="button" data-per="${v}" aria-pressed="false">${r}</button>`).join('')}</div>
      </div>
      <div class="cz-fgrupo" id="au-ent-grupo" style="display:none">
        <span class="cz-flabel"><i class="bi bi-building"></i> Empresa</span>
        <select class="form-select form-select-sm cz-sel" id="au-ent" aria-label="Empresa"></select>
      </div>
      <div class="cz-fgrupo">
        <span class="cz-flabel"><i class="bi bi-geo-alt"></i> Posto</span>
        <select class="form-select form-select-sm cz-sel" id="au-posto" aria-label="Local"><option value="">Todos os locais</option></select>
      </div>
      <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="au-pdf"><i class="bi bi-file-earmark-pdf"></i> Baixar em PDF</button>
    </div>
    <div id="au-corpo">${spinner()}</div>`;

  const pintarPeriodo = () => el.querySelectorAll('[data-per]').forEach((b) => { const on = b.dataset.per === prefs.periodo; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  pintarPeriodo();
  el.querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => { prefs.periodo = b.dataset.per; salvar(); pintarPeriodo(); carregar(); }));
  const selPosto = el.querySelector('#au-posto');
  async function carregarPostos() {
    try {
      const locs = await API.get(`/locations?active=true${prefs.entity ? `&entity_id=${prefs.entity}` : ''}`);
      selPosto.innerHTML = '<option value="">Todos os locais</option>' + locs.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
      if (prefs.posto && !locs.some((l) => String(l.id) === String(prefs.posto))) prefs.posto = '';
      selPosto.value = prefs.posto;
    } catch { /* sem postos */ }
  }
  selPosto.addEventListener('change', () => { prefs.posto = selPosto.value; salvar(); carregar(); });
  API.get('/entities').then((ents) => {
    const ativas = ents.filter((e) => e.active);
    if (ativas.length < 2) return;
    const sel = el.querySelector('#au-ent');
    sel.innerHTML = '<option value="">Todas as empresas</option>' + ativas.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
    sel.value = prefs.entity;
    el.querySelector('#au-ent-grupo').style.display = '';
    sel.addEventListener('change', async () => { prefs.entity = sel.value; prefs.posto = ''; salvar(); await carregarPostos(); carregar(); });
  }).catch(() => {});
  // o mesmo conteúdo em PDF: abre os Relatórios em PDF já com estas 4 seções e o mesmo período
  el.querySelector('#au-pdf').addEventListener('click', () => {
    const [de, ate] = PERIODOS.find((p) => p[0] === prefs.periodo)[2]();
    let rp = {}; try { rp = JSON.parse(localStorage.getItem('rel_prefs') || '{}'); } catch { /* novo */ }
    try { localStorage.setItem('rel_prefs', JSON.stringify({ ...rp, preset: '', de, ate, entity: prefs.entity, posto: prefs.posto, secoes: SECOES.split(','), viu_fluxo: true, viu_oc: true })); } catch { /* sem armazenamento */ }
    location.hash = '#/relatorios';
  });

  let pedido = 0;
  async function carregar() {
    const meu = ++pedido;
    const corpo = el.querySelector('#au-corpo');
    if (!corpo) return;
    corpo.innerHTML = spinner();
    const [de, ate] = PERIODOS.find((p) => p[0] === prefs.periodo)[2]();
    const qs = new URLSearchParams({ secoes: SECOES, de, ate });
    if (prefs.entity) qs.set('entity_id', prefs.entity);
    if (prefs.posto) qs.set('location_id', prefs.posto);
    let r;
    try { r = await API.get(`/relatorios?${qs}`); } catch (e) { if (meu === pedido) corpo.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    if (meu !== pedido) return;
    corpo.innerHTML = montar(r.dados || {}, de, ate);
  }

  function montar(d, de, ate) {
    // ---- Antes de abrir ----
    const cats = d.aa_categorias || []; const pes = d.aa_pessoas || [];
    const tot = { r: somar(cats, 'resolveu'), a: somar(cats, 'abriu'), p: somar(cats, 'pulou') };
    const usos = tot.r + tot.a + tot.p;
    const gestores = pes.filter((p) => p.perfil === 'Gestor');
    const pilha = (c) => {
      const t = c.resolveu + c.abriu + c.pulou;
      const w = (n) => (t ? (n / t) * 100 : 0);
      return `<div class="au-cat"><span class="au-barra-nome" title="${esc(c.nome)}">${esc(c.nome)}</span>
        <span class="au-pilha" title="${c.resolveu} resolveram sozinhos · ${c.abriu} abriram chamado · ${c.pulou} pularam">
          <i class="au-r" style="width:${w(c.resolveu)}%"></i><i class="au-a" style="width:${w(c.abriu)}%"></i><i class="au-p" style="width:${w(c.pulou)}%"></i></span>
        <b>${pct(c.resolveu, t)}</b><small>${num(c.resolveu)} de ${num(t)}</small></div>`;
    };
    const antes = card('au-antes', 'bi-list-check', 'tom-verde', 'Resolvidos sem abrir chamado',
      'O checklist "Antes de abrir" das categorias: quem resolveu sozinho, quem tentou e abriu o chamado e quem pulou, dizendo o motivo.',
      !usos ? `<p class="au-vazio">Ninguém passou por um checklist neste período.${Roles.isMaster(user) ? ' Os checklists são ligados em <a href="#/admin/categories">Cadastros &gt; Categorias</a>.' : ''}</p>`
        : `<div class="au-kpis">${kpi(num(usos), 'vezes que o checklist abriu')}${kpi(num(tot.r), `resolveram sozinhos · ${pct(tot.r, usos)}`, 'bom')}
            ${kpi(num(tot.a), 'tentaram e abriram chamado')}${kpi(num(tot.p), 'pularam, com o motivo', tot.p ? 'medio' : '')}${kpi(num(somar(gestores, 'resolveu')), 'resolvidos por gestores', 'roxo')}</div>
          <div class="au-2col">
            <div><h6>Por categoria</h6><div class="au-leg"><span><i class="au-r"></i>Resolveram sozinhos</span><span><i class="au-a"></i>Abriram chamado</span><span><i class="au-p"></i>Pularam</span></div>
              <div class="au-cats">${cats.map(pilha).join('')}</div></div>
            <div><h6>Quem resolveu sozinho</h6>${tabela([['Pessoa'], ['Perfil'], ['Local'], ['Resolveu', 'text-end'], ['Abriu', 'text-end'], ['Pulou', 'text-end']],
              pes.map((p) => [`${p.perfil === 'Gestor' ? '<b>' : ''}${esc(p.pessoa || '—')}${p.perfil === 'Gestor' ? '</b>' : ''}`, perfil(p.perfil), onde(p), `<b>${num(p.resolveu)}</b>`, num(p.abriu), num(p.pulou)]),
              'Ninguém resolveu sozinho no período.')}</div>
          </div>
          <div class="au-2col mt-3">
            <div><h6>Passos que mais deram "Não consegui"</h6>${barras((d.aa_passos || []).map((x) => ({ rot: `${x.categoria}: ${x.passo}`, v: x.n })), '#d97706')}</div>
            <div><h6>Por que pularam</h6>${tabela([['Quando'], ['Pessoa'], ['Categoria'], ['Motivo'], ['Chamado']],
              (d.aa_pulos || []).map((x) => [quando(x.created_at), `${esc(x.pessoa || '—')}<small class="d-block text-muted">${esc(x.posto || '')}</small>`, esc(x.categoria || '—'), esc(x.motivo || '—'), chamado(x.ticket_id)]),
              'Ninguém pulou o checklist no período.')}</div>
          </div>`);
    // ---- Pedidos incluídos ----
    const mat = d.inc_materiais || []; const man = d.inc_manut || []; const add = d.inc_adicionados || [];
    const incluidos = card('au-incluidos', 'bi-bag-plus', 'tom-azul', 'Pedidos incluídos em outros chamados',
      `Materiais${Inv.ligado() ? ' e manutenções' : ''} pedidos dentro de um chamado comum (as chaves "Pode incluir no chamado") e os itens que a TI pediu depois, pelo Adicionar item.`,
      `<div class="au-kpis">${kpi(num(mat.length), 'chamados com materiais na abertura')}${kpi(num(somar(mat, 'itens')), 'itens pedidos assim')}
        ${Inv.ligado() ? kpi(num(man.length), 'manutenções incluídas') : ''}${kpi(num(add.length), 'vezes que a TI adicionou itens')}</div>
       ${!mat.length && !man.length && !add.length ? '<p class="au-vazio">Nada no período.</p>' : `
       <div class="au-2col">
         <div><h6>Materiais, por categoria</h6>${barras(contarPor(mat, 'categoria'))}</div>
         ${Inv.ligado() ? `<div><h6>Manutenção, por categoria</h6>${barras(contarPor(man, 'categoria'), '#2563eb')}</div>` : ''}
       </div>
       ${mat.length ? `<h6 class="mt-3">Materiais pedidos na abertura</h6>${tabela([['Chamado'], ['Categoria'], ['Local'], ['Itens']],
         mat.map((t) => [`${chamado(t.id)} ${esc(t.title)}`, esc(t.categoria || '—'), onde(t), esc(t.lista || '—')]), '')}` : ''}
       ${man.length ? `<h6 class="mt-3">Manutenções incluídas</h6>${tabela([['Chamado'], ['Categoria'], ['Equipamento'], ['Etapa'], ['Reserva']],
         man.map((m) => [`${chamado(m.ticket_id)} ${esc(m.title)}`, esc(m.categoria || '—'), equip(m), esc(etapa(m.status)), m.precisa_reserva ? '<span class="mt-reserva">Sim</span>' : '—']), '')}` : ''}
       ${add.length ? `<h6 class="mt-3">Itens que a TI adicionou depois</h6>${tabela([['Quando'], ['Chamado'], ['Local'], ['Quem pediu'], ['Itens']],
         add.map((x) => [quando(x.created_at), `${chamado(x.ticket_id)} ${esc(x.title)}`, onde(x), esc(x.tecnico || '—'), esc(x.itens || '—')]), '')}` : ''}`}`);
    // ---- Equipamento reserva ----
    const res = d.reserva || []; const rt = (d.reserva_total || [])[0] || {};
    const abertas = res.filter((m) => !['devolvida', 'sem_conserto', 'cancelada'].includes(m.status));
    const reserva = card('au-reserva', 'bi-arrow-left-right', 'tom-laranja', 'Equipamento reserva',
      'Manutenções em que quem pediu precisava de um equipamento reserva enquanto o seu estava no conserto.',
      `<div class="au-kpis">${kpi(num(rt.com_reserva || 0), 'pediram reserva no período')}${kpi(pct(rt.com_reserva || 0, rt.total || 0), `das ${num(rt.total || 0)} manutenções pedidas`)}
        ${kpi(num(abertas.length), 'ainda no conserto', abertas.length ? 'medio' : '')}</div>
       ${tabela([['Pedido em'], ['Chamado'], ['Equipamento'], ['Local'], ['Etapa']], res.map((m) => [dia(m.created_at), chamado(m.ticket_id), equip(m), onde(m), esc(etapa(m.status))]),
         'Ninguém pediu equipamento reserva no período.')}`);
    // ---- Observadores ----
    const ot = (d.obs_total || [])[0] || {}; const op = d.obs_pessoas || [];
    const observadores = card('au-observadores', 'bi-eye', 'tom-roxo', 'Observadores',
      'Pessoas marcadas para acompanhar um chamado: recebem os avisos dele e conseguem abri-lo.',
      `<div class="au-kpis">${kpi(num(ot.chamados || 0), 'chamados com observador')}${kpi(num(ot.marcacoes || 0), 'pessoas marcadas')}
        ${kpi(pct(ot.chamados || 0, ot.abertos || 0), 'dos chamados abertos no período')}</div>
       ${tabela([['Pessoa'], ['Perfil'], ['Acompanhou', 'text-end']], op.map((p) => [esc(p.pessoa), perfil(p.perfil), `<b>${num(p.n)}</b>`]),
         'Ninguém foi marcado como observador no período.')}`);
    const periodoTxt = `${new Date(`${de}T12:00:00`).toLocaleDateString('pt-BR')} a ${new Date(`${ate}T12:00:00`).toLocaleDateString('pt-BR')}`;
    return `<div class="au-per text-muted small mb-2"><i class="bi bi-calendar3"></i> ${periodoTxt}</div>
      ${antes}
      ${incluidos}
      ${Inv.ligado() ? `<div class="au-2col au-2card">${reserva}${observadores}</div>` : observadores}`;
  }

  await carregarPostos();
  carregar();
};
