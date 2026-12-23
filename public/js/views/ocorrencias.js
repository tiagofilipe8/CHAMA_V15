// ---------------------------------------------------------------
// Ocorrências (21/12/2026) — só a equipe da ORCIM
//   O registro do que deu errado num local: onde, quando, o que causou (as mesmas causas do fechamento do chamado),
//   quem causou, o que aconteceu, o que foi feito e se atrapalhou a operação. Pode ficar ligada a um chamado (pelo
//   número) ou abrir um chamado na hora. Toda finalização de chamado pelo técnico também registra a sua ocorrência.
//   OcorrenciaForm.abrir({ ... }) abre a janela de registrar / editar (usada aqui e na tela do chamado).
// ---------------------------------------------------------------
const OC_GRAV = [['nenhuma', 'Não atrapalhou', 'bi-emoji-neutral'], ['prejudicou', 'Atrapalhou o trabalho', 'bi-exclamation-circle'], ['parou', 'Parou a operação', 'bi-sign-stop']];
const ocNome = (id) => `OC-${id}`;
const ocQuando = (d) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
// o dia (AAAA-MM-DD) e a hora (HH:MM) no horário de Brasília; sem hora informada, a lista mostra só o dia
const ocDiaCampo = (d) => new Date(d || Date.now()).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const ocHoraCampo = (d) => new Date(d || Date.now()).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const ocDia = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const ocQuandoDe = (o) => (o.hora_informada === false ? ocDia(o.ocorrido_em) : ocQuando(o.ocorrido_em));

const OcorrenciaForm = (() => {
  let cache = null;
  async function dados() {
    if (cache) return cache;
    const [causas, locais] = await Promise.all([API.get('/resolution-causes'), API.get('/locations?active=true').catch(() => [])]);
    cache = { causas, locais };
    return cache;
  }
  // abre a janela; oc = ocorrência existente (editar) ou campos iniciais { chamado, location_id, ... }
  async function abrir({ oc = null, inicio = {}, onSalvo } = {}) {
    let d;
    try { d = await dados(); } catch (e) { showError(e); return; }
    const editar = !!(oc && oc.id);
    const v = { ...inicio, ...(oc || {}) };
    const mestre = Roles.isMaster(API.user || {});
    const porEmpresa = new Map();
    d.locais.forEach((l) => { const k = l.entity_name || 'Locais'; if (!porEmpresa.has(k)) porEmpresa.set(k, []); porEmpresa.get(k).push(l); });
    const opLocais = [...porEmpresa.entries()].map(([emp, ls]) => `<optgroup label="${esc(emp)}">${ls.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((l) => `<option value="${l.id}" ${String(l.id) === String(v.location_id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</optgroup>`).join('');
    const opCausas = d.causas.filter((c) => c.active !== false).map((c) => `<option value="${c.id}" data-pessoa="${c.envolve_pessoa ? 1 : 0}" data-ajuda="${esc(c.description || '')}" ${String(c.id) === String(v.causa_id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    const chamadoAtual = v.ticket_id ? (v.ticket_number || v.ticket_id) : (v.chamado || '');
    const modoChamado = chamadoAtual ? 'ligar' : 'sem';
    const md = document.createElement('div');
    md.className = 'modal fade'; md.tabIndex = -1;
    md.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content oc-form">
      <div class="modal-header"><h5 class="modal-title"><i class="bi bi-exclamation-triangle-fill oc-cor" aria-hidden="true"></i> ${editar ? `Ocorrência ${ocNome(oc.id)}` : 'Registrar ocorrência'}</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <p class="small text-muted mb-3">O que deu errado, onde e quem causou. Fica no menu Ocorrências e, se tiver, no chamado.${editar && oc.criado_por_nome ? ` Registrada por ${esc(oc.criado_por_nome)} em ${esc(ocQuando(oc.created_at))}${oc.origem === 'fechamento' ? ' (no fechamento do chamado)' : ''}.` : ''}</p>
        <div class="row g-3">
          <div class="col-md-7"><label class="form-label" for="oc-f-local">Onde aconteceu? <span class="text-danger">*</span></label>
            <select class="form-select" id="oc-f-local" data-f="local"><option value="">— escolha o local —</option>${opLocais}</select></div>
          <div class="col-md-5"><label class="form-label" for="oc-f-quando">Quando? <span class="text-danger">*</span></label>
            <div class="oc-quando">
              <input type="date" class="form-control" id="oc-f-quando" data-f="quando" value="${esc(ocDiaCampo(v.ocorrido_em))}" max="${esc(ocDiaCampo())}" aria-label="Dia em que aconteceu">
              <input type="time" class="form-control" id="oc-f-hora" data-f="hora" value="${editar && oc.hora_informada !== false ? esc(ocHoraCampo(oc.ocorrido_em)) : ''}" aria-label="Hora (opcional)" title="Hora (opcional)">
            </div>
            <div class="form-text">A hora é opcional.</div></div>
          <div class="col-12"><span class="form-label d-block">O que causou? <span class="text-danger">*</span></span>
            <div class="rs-causas" data-f="causa-chips" role="radiogroup" aria-label="O que causou?"></div>
            <select class="visually-hidden rs-causa-sel" id="oc-f-causa" data-f="causa" tabindex="-1" aria-hidden="true"><option value="">— escolha a causa —</option>${opCausas}</select>
            <div class="form-text" data-f="causa-ajuda"></div></div>
          <div class="col-md-7"><label class="form-label" for="oc-f-pessoa">Quem causou? <span data-f="pessoa-obrig" class="text-muted small">(opcional)</span></label>
            <input class="form-control" id="oc-f-pessoa" data-f="pessoa" maxlength="120" value="${esc(v.pessoa_nome || '')}" placeholder="Nome de quem fez"></div>
          <div class="col-md-5"><label class="form-label" for="oc-f-cargo">Cargo <span class="text-muted small">(opcional)</span></label>
            <input class="form-control" id="oc-f-cargo" data-f="cargo" maxlength="80" value="${esc(v.pessoa_cargo || '')}" list="oc-cargos" placeholder="Ex.: gerente">
            <datalist id="oc-cargos">${['Gerente', 'Subgerente', 'Supervisor', 'Caixa', 'Frentista', 'Atendente', 'Vendedor', 'Cozinha', 'Administrativo', 'Financeiro', 'Terceirizado', 'Cliente'].map((c) => `<option value="${c}"></option>`).join('')}</datalist></div>
          <div class="col-12"><label class="form-label" for="oc-f-desc">O que aconteceu? <span class="text-danger">*</span></label>
            <textarea class="form-control" id="oc-f-desc" data-f="desc" rows="3" maxlength="4000" placeholder="Ex.: O gerente tirou o nobreak do servidor da tomada para ligar outro aparelho e o servidor desligou.">${esc(v.descricao || '')}</textarea></div>
          <div class="col-12"><label class="form-label" for="oc-f-prov">O que foi feito? <span class="text-muted small">(opcional)</span></label>
            <textarea class="form-control" id="oc-f-prov" data-f="prov" rows="2" maxlength="4000" placeholder="Ex.: Religuei o nobreak e o servidor, conferi o sistema e orientei o gerente.">${esc(v.providencia || '')}</textarea></div>
          <div class="col-12"><span class="form-label d-block">Atrapalhou a operação? <span class="text-danger">*</span></span>
            ${termometroGravidadeHtml('oc-grav', v.gravidade || 'prejudicou')}</div>
          <div class="col-12"><span class="form-label d-block">Chamado</span>
            <div class="oc-cham-op" role="radiogroup" aria-label="Chamado">
              <label class="oc-cham-it"><input type="radio" name="oc-cham" value="sem" ${modoChamado === 'sem' ? 'checked' : ''}><span><b>Sem chamado</b><small>só a ocorrência</small></span></label>
              <label class="oc-cham-it"><input type="radio" name="oc-cham" value="ligar" ${modoChamado === 'ligar' ? 'checked' : ''}><span><b>Ligar a um chamado</b><small>que já existe, pelo número</small></span></label>
              <label class="oc-cham-it"><input type="radio" name="oc-cham" value="abrir"><span><b>Abrir um chamado agora</b><small>no seu nome, já com esta ocorrência</small></span></label>
            </div>
            <div class="oc-cham-extra mt-2" data-f="ligar-box">
              <div class="input-group" style="max-width:360px"><span class="input-group-text">Nº</span>
                <input class="form-control" data-f="chamado" value="${esc(String(chamadoAtual || '').replace(/^#/, ''))}" placeholder="Ex.: 19" inputmode="text" aria-label="Número do chamado"></div>
              <div class="small mt-1" data-f="chamado-info"></div></div>
            <div class="oc-cham-extra mt-2" data-f="abrir-box">
              <label class="form-label small mb-1" for="oc-f-cat">Categoria do chamado</label>
              <select class="form-select form-select-sm" id="oc-f-cat" data-f="cat" style="max-width:360px"><option value="">Escolha o local primeiro</option></select>
              <div class="form-text">O chamado abre em seu nome, no local escolhido, com o que aconteceu na descrição. Depois é só atender e fechar.</div></div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        ${editar && mestre ? '<button type="button" class="btn btn-outline-danger me-auto" data-f="apagar"><i class="bi bi-trash"></i> Excluir</button>' : ''}
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="button" class="btn btn-ocorrencia" data-f="salvar"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> ${editar ? 'Salvar' : 'Registrar ocorrência'}</button>
      </div></div></div>`;
    document.body.appendChild(md);
    const bm = new bootstrap.Modal(md); md.addEventListener('hidden.bs.modal', () => md.remove());
    const f = (k) => md.querySelector(`[data-f="${k}"]`);
    // a causa: a ajuda embaixo e o "quem causou" obrigatório nas causas de pessoa
    const pintarCausa = () => {
      const op = f('causa').selectedOptions[0];
      f('causa-ajuda').textContent = op && op.value ? (op.dataset.ajuda || '') : '';
    };
    CausasChips.desenhar(f('causa-chips'), f('causa'), d.causas.filter((c) => c.active !== false));
    f('causa').addEventListener('change', () => CausasChips.pintar(f('causa-chips'), f('causa')));
    f('causa').addEventListener('change', pintarCausa); pintarCausa();
    ligarTermometroGravidade(md.querySelector('.grav-termo'));
    // chamado: ligar (confere o número) ou abrir agora (escolhe a categoria)
    const modo = () => md.querySelector('input[name="oc-cham"]:checked').value;
    const pintarModo = () => { f('ligar-box').classList.toggle('d-none', modo() !== 'ligar'); f('abrir-box').classList.toggle('d-none', modo() !== 'abrir'); if (modo() === 'abrir') carregarCategorias(); };
    md.querySelectorAll('input[name="oc-cham"]').forEach((r) => r.addEventListener('change', pintarModo));
    let espera = null; let chamadoOk = null;
    const conferir = async () => {
      const ref = f('chamado').value.trim(); chamadoOk = null;
      if (!ref) { f('chamado-info').innerHTML = ''; return; }
      try {
        const t = await API.get(`/ocorrencias/chamado/${encodeURIComponent(ref)}`);
        chamadoOk = t;
        const outras = (t.ocorrencias || []).filter((x) => !editar || String(x) !== String(oc.id));
        f('chamado-info').innerHTML = `<span class="text-success"><i class="bi bi-check-circle"></i></span> ${ingresso(t.number || t.id)} ${esc(t.title || '')}${t.location_name ? ` · ${esc(t.location_name)}` : ''}${outras.length ? ` <span class="text-muted">· já tem ${outras.map(ocNome).join(', ')}</span>` : ''}`;
      } catch (e) { f('chamado-info').innerHTML = `<span class="text-danger"><i class="bi bi-x-circle"></i> ${esc(e.message)}</span>`; }
    };
    f('chamado').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(conferir, 400); });
    if (chamadoAtual) conferir();
    let catsDe = null;
    async function carregarCategorias() {
      const loc = d.locais.find((l) => String(l.id) === String(f('local').value));
      if (!loc) { f('cat').innerHTML = '<option value="">Escolha o local primeiro</option>'; return; }
      if (catsDe === loc.entity_id) return;
      catsDe = loc.entity_id;
      try {
        const r = await API.get(`/categories/for-entity/${loc.entity_id}`);
        const cs = (r.categories || []).filter((c) => !c.is_material && !c.is_manutencao);
        f('cat').innerHTML = cs.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
        const sug = cs.find((c) => /el[eé]tric/i.test(c.name)) && /nobreak|energia|tomada|el[eé]tric/i.test(f('desc').value) ? cs.find((c) => /el[eé]tric/i.test(c.name)) : cs.find((c) => /^outros/i.test(c.name));
        if (sug) f('cat').value = sug.id;
      } catch (e) { f('cat').innerHTML = `<option value="">${esc(e.message)}</option>`; }
    }
    f('local').addEventListener('change', () => { if (modo() === 'abrir') carregarCategorias(); });
    pintarModo();
    ['local', 'quando', 'hora', 'causa', 'pessoa', 'desc', 'chamado'].forEach((k) => f(k).addEventListener('input', () => { f(k).classList.remove('is-invalid'); }));
    // salvar
    const erro = (k, msg) => { const c = f(k); if (c) { erroCampo(c, msg); c.focus(); c.scrollIntoView({ block: 'center' }); } else toast(msg, 'warning'); };
    f('salvar').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      const corpo = {
        location_id: f('local').value, ocorrido_data: f('quando').value, ocorrido_hora: f('hora').value,
        causa_id: f('causa').value, pessoa_nome: f('pessoa').value, pessoa_cargo: f('cargo').value,
        descricao: f('desc').value, providencia: f('prov').value, gravidade: (md.querySelector('input[name="oc-grav"]:checked') || {}).value,
      };
      if (!corpo.location_id) return erro('local', 'Escolha o local onde aconteceu.');
      if (!corpo.ocorrido_data) return erro('quando', 'Escolha o dia em que aconteceu.');
      if (!corpo.causa_id) return erro('causa', 'Escolha o que causou.');
      if (corpo.descricao.trim().length < 5) return erro('desc', 'Conte o que aconteceu (uma frase curta já serve).');
      const m = modo();
      if (m === 'ligar') {
        if (!f('chamado').value.trim()) return erro('chamado', 'Digite o número do chamado (ou escolha "Sem chamado").');
        corpo.chamado = f('chamado').value.trim();
      } else if (m === 'sem') corpo.chamado = '';
      if (m === 'abrir' && !f('cat').value) return erro('cat', 'Escolha a categoria do chamado.');
      b.disabled = true;
      try {
        // abrir um chamado agora: primeiro o chamado (no nome de quem registra), depois a ocorrência ligada a ele
        if (m === 'abrir') {
          const loc = d.locais.find((l) => String(l.id) === String(corpo.location_id));
          const niveis = await API.get(`/impact-levels?entity_id=${encodeURIComponent(loc.entity_id)}`).catch(() => []);
          const alvo = corpo.gravidade === 'parou' ? 4 : corpo.gravidade === 'prejudicou' ? 2 : 1;
          const nivel = niveis.slice().sort((a, b2) => Math.abs(a.priority - alvo) - Math.abs(b2.priority - alvo))[0];
          const t = await API.post('/tickets', {
            entity_id: loc.entity_id, location_id: loc.id, simple_category_id: Number(f('cat').value), impact_id: nivel ? nivel.id : undefined,
            // o que aconteceu vira o título; quem causou NÃO vai para a descrição (o local vê o chamado; só a ORCIM vê quem causou)
            description: `${corpo.descricao.trim()}${corpo.providencia.trim() ? `\n\nO que foi feito: ${corpo.providencia.trim()}` : ''}\n\n(Registrado pela equipe da ORCIM como ocorrência.)`,
          });
          corpo.chamado = String((t.ticket || t).id);
        }
        const salvo = editar ? await API.patch(`/ocorrencias/${oc.id}`, corpo) : await API.post('/ocorrencias', corpo);
        bm.hide();
        toast(m === 'abrir' ? `${ocNome(salvo.id)} registrada e o chamado ${String(salvo.ticket_number || salvo.ticket_id)} foi aberto.` : editar ? 'Ocorrência salva.' : `${ocNome(salvo.id)} registrada.`, 'success');
        if (onSalvo) onSalvo(salvo, { abriuChamado: m === 'abrir' });
      } catch (e) {
        b.disabled = false;
        if (e.data && e.data.campo && f({ location_id: 'local', causa_id: 'causa', pessoa_nome: 'pessoa', descricao: 'desc', chamado: 'chamado', ocorrido_em: 'quando', ocorrido_data: 'quando', ocorrido_hora: 'hora' }[e.data.campo])) {
          erro({ location_id: 'local', causa_id: 'causa', pessoa_nome: 'pessoa', descricao: 'desc', chamado: 'chamado', ocorrido_em: 'quando', ocorrido_data: 'quando', ocorrido_hora: 'hora' }[e.data.campo], e.message);
        } else showError(e);
      }
    });
    f('apagar')?.addEventListener('click', async () => {
      if (!await confirmDialog({ title: `Apagar ${ocNome(oc.id)}`, danger: true, confirmText: 'Apagar', body: 'A ocorrência sai do menu e do chamado. Não dá para desfazer.' })) return;
      try { await API.request('DELETE', `/ocorrencias/${oc.id}`); bm.hide(); toast('Ocorrência apagada.', 'success'); if (onSalvo) onSalvo(null, { apagou: true }); } catch (e) { showError(e); }
    });
    md.addEventListener('shown.bs.modal', () => { (v.location_id ? f('causa') : f('local')).focus(); });
    bm.show();
  }
  return { abrir, limpar: () => { cache = null; } };
})();
window.OcorrenciaForm = OcorrenciaForm;

Views.ocorrencias = async function ocorrencias(el) {
  const user = API.user || {};
  if (!['admin', 'moderator', 'technician'].includes(user.role)) { el.innerHTML = emptyState('Só a equipe da ORCIM', 'As ocorrências são registradas e vistas pela equipe da ORCIM.', 'ic-equipe'); return; }
  const st = { q: '', causa: '', local: '', periodo: '90', sem: false };
  try { Object.assign(st, JSON.parse(sessionStorage.getItem('oc_filtros') || '{}')); } catch { /* padrão */ }
  let causas = []; let locais = [];
  try { [causas, locais] = await Promise.all([API.get('/resolution-causes'), API.get('/locations?active=true').catch(() => [])]); } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
  el.innerHTML = `
    <div class="card panel-card mb-3"><div class="card-body oc-filtros ds-filtros">
      <div class="iv-busca"><i class="bi bi-search" aria-hidden="true"></i><input class="form-control form-control-sm" id="oc-q" placeholder="Buscar: nome, local, o que aconteceu, OC-12, chamado" value="${esc(st.q)}" aria-label="Buscar ocorrência"></div>
      <select class="form-select form-select-sm" id="oc-causa" aria-label="Causa"><option value="">Todas as causas</option>${causas.map((c) => `<option value="${c.id}" ${String(c.id) === String(st.causa) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <select class="form-select form-select-sm" id="oc-local" aria-label="Local"><option value="">Todos os locais</option>${locais.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((l) => `<option value="${l.id}" ${String(l.id) === String(st.local) ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
      <select class="form-select form-select-sm" id="oc-periodo" aria-label="Período">${[['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['365', 'Último ano'], ['tudo', 'Tudo']].map(([k, n]) => `<option value="${k}" ${st.periodo === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label class="form-check form-switch mb-0 oc-sem"><input class="form-check-input" type="checkbox" role="switch" id="oc-sem" ${st.sem ? 'checked' : ''}><span class="form-check-label small">Só sem chamado</span></label>
      ${Roles.can(user, 'dashboard.view') ? '<button type="button" class="btn btn-outline-secondary btn-sm ms-auto" id="oc-pdf"><i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> Relatório em PDF</button>' : ''}
      <button type="button" class="btn btn-ocorrencia btn-sm ${Roles.can(user, 'dashboard.view') ? '' : 'ms-auto'}" id="oc-novo"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> Registrar ocorrência</button>
    </div></div>
    <div class="oc-resumo" id="oc-resumo"></div>
    <div id="oc-lista">${spinner()}</div>`;
  const lista = el.querySelector('#oc-lista');
  let dadosAtuais = [];
  const guardar = () => { try { sessionStorage.setItem('oc_filtros', JSON.stringify(st)); } catch { /* sem armazenamento */ } };
  async function carregar() {
    guardar();
    const p = new URLSearchParams();
    if (st.q) p.set('q', st.q); if (st.causa) p.set('causa_id', st.causa); if (st.local) p.set('location_id', st.local); if (st.sem) p.set('sem_chamado', '1');
    if (st.periodo !== 'tudo') p.set('de', new Date(Date.now() - Number(st.periodo) * 864e5).toISOString().slice(0, 10));
    try { dadosAtuais = await API.get(`/ocorrencias?${p}`); } catch (e) { lista.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    desenhar();
  }
  function desenhar() {
    const os = dadosAtuais;
    const semCh = os.filter((o) => !o.ticket_id).length;
    const porPessoa = os.filter((o) => o.causa_pessoa).length;
    const parou = os.filter((o) => o.gravidade === 'parou').length;
    el.querySelector('#oc-resumo').innerHTML = os.length ? `<span><b>${os.length}</b> ${os.length === 1 ? 'ocorrência' : 'ocorrências'}</span>
      <span><i class="bi bi-person-exclamation" aria-hidden="true"></i> <b>${porPessoa}</b> causadas por pessoas</span>
      <span class="${parou ? 'oc-r-parou' : ''}"><i class="bi bi-sign-stop" aria-hidden="true"></i> <b>${parou}</b> pararam a operação</span>
      <span><i class="bi bi-link-45deg" aria-hidden="true"></i> <b>${semCh}</b> sem chamado</span>` : '';
    if (!os.length) {
      lista.innerHTML = emptyState(st.q || st.causa || st.local || st.sem ? 'Nenhuma ocorrência com esse filtro' : 'Nenhuma ocorrência registrada',
        'Registre o que deu errado num local (quem causou, o que aconteceu e o que foi feito). Toda finalização de chamado também registra a sua.', 'bi-exclamation-triangle');
      const vazio = lista.querySelector('.empty-state');
      if (vazio) { vazio.insertAdjacentHTML('beforeend', '<div class="empty-state-acao"><button type="button" class="btn btn-ocorrencia btn-sm" data-novo><i class="bi bi-plus-lg" aria-hidden="true"></i> Registrar ocorrência</button></div>'); vazio.querySelector('[data-novo]').addEventListener('click', () => novo()); }
      return;
    }
    const G = Object.fromEntries(OC_GRAV.map(([k, n, ic]) => [k, { n, ic }]));
    lista.innerHTML = `<div class="oc-lista">${os.map((o) => `
      <article class="oc-item g-${esc(o.gravidade)}" data-id="${o.id}">
        <div class="oc-lado"><span class="oc-num">${ocNome(o.id)}</span><small>${esc(ocQuandoDe(o))}</small></div>
        <div class="oc-corpo">
          <div class="oc-l1"><span class="oc-causa ${o.causa_pessoa ? 'pessoa' : ''}"><i class="bi ${iconeCausa(o.causa_nome)} rs-causa-ico" style="--cz: ${corCausa(o.causa_nome)}" aria-hidden="true"></i> ${esc(o.causa_nome || 'Sem causa')}</span>
            <span class="oc-grav g-${esc(o.gravidade)}"><i class="bi ${G[o.gravidade] ? G[o.gravidade].ic : 'bi-dot'}" aria-hidden="true"></i> ${esc(G[o.gravidade] ? G[o.gravidade].n : '')}</span>
            ${o.location_name ? `<span class="oc-local"><i class="bi bi-geo-alt" aria-hidden="true"></i> ${esc(o.location_name)}</span>` : ''}</div>
          ${o.pessoa_nome ? `<div class="oc-quem"><i class="bi bi-person" aria-hidden="true"></i> <b>${esc(o.pessoa_nome)}</b>${o.pessoa_cargo ? ` <span>· ${esc(o.pessoa_cargo)}</span>` : ''}</div>` : ''}
          <div class="oc-desc">${esc(o.descricao)}</div>
          ${o.providencia ? `<div class="oc-prov"><i class="bi bi-wrench-adjustable" aria-hidden="true"></i> ${esc(o.providencia)}</div>` : ''}
          <div class="oc-meta">${o.origem === 'fechamento' ? 'no fechamento do chamado' : 'registrada'} por ${esc(o.criado_por_nome || '—')}${o.alterado_por_nome && o.alterado_por_nome !== o.criado_por_nome ? ` · editada por ${esc(o.alterado_por_nome)}` : ''}</div>
        </div>
        <div class="oc-acoes">
          ${o.ticket_id ? `<a class="oc-cham" href="#/tickets/${o.ticket_id}" title="${esc(o.ticket_title || '')}">${ingresso(o.ticket_number || o.ticket_id)}<small>${esc(o.ticket_title || '')}</small></a>`
    : '<span class="oc-sem-ch"><i class="bi bi-link-45deg" aria-hidden="true"></i> sem chamado</span>'}
          <button type="button" class="btn btn-sm btn-outline-secondary oc-editar"><i class="bi bi-pencil" aria-hidden="true"></i> ${o.ticket_id ? 'Editar' : 'Editar ou ligar'}</button>
        </div>
      </article>`).join('')}</div>`;
    lista.querySelectorAll('.oc-editar').forEach((b) => b.addEventListener('click', () => {
      const o = dadosAtuais.find((x) => String(x.id) === b.closest('.oc-item').dataset.id);
      OcorrenciaForm.abrir({ oc: o, onSalvo: depois });
    }));
  }
  const depois = (salvo, info = {}) => { if (info.abriuChamado && salvo && salvo.ticket_id) { location.hash = `#/tickets/${salvo.ticket_id}`; return; } carregar(); };
  const novo = () => OcorrenciaForm.abrir({ inicio: { location_id: st.local || '' }, onSalvo: depois });
  el.querySelector('#oc-novo').addEventListener('click', novo);
  // (23/12/2026) o relatório em PDF, já com o período e o local desta tela
  el.querySelector('#oc-pdf')?.addEventListener('click', () => {
    const maisAntiga = dadosAtuais.map((o) => ocDiaCampo(o.ocorrido_em)).sort()[0] || ocDiaCampo();
    const de = st.periodo === 'tudo' ? maisAntiga : ocDiaCampo(Date.now() - Number(st.periodo) * 864e5);
    const l = locais.find((x) => String(x.id) === String(st.local));
    try { localStorage.setItem('rel_prefs_oc', JSON.stringify({ preset: '', de, ate: ocDiaCampo(), agrupar: '', entity: l && l.entity_id ? String(l.entity_id) : '', posto: st.local || '' })); } catch { /* sem armazenamento */ }
    location.hash = '#/relatorio-ocorrencias';
  });
  let esperaQ = null;
  el.querySelector('#oc-q').addEventListener('input', (e) => { clearTimeout(esperaQ); esperaQ = setTimeout(() => { st.q = e.target.value.trim(); carregar(); }, 300); });
  el.querySelector('#oc-causa').addEventListener('change', (e) => { st.causa = e.target.value; carregar(); });
  el.querySelector('#oc-local').addEventListener('change', (e) => { st.local = e.target.value; carregar(); });
  el.querySelector('#oc-periodo').addEventListener('change', (e) => { st.periodo = e.target.value; carregar(); });
  el.querySelector('#oc-sem').addEventListener('change', (e) => { st.sem = e.target.checked; carregar(); });
  await carregar();
};
