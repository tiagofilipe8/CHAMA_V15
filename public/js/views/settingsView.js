// ---------------------------------------------------------------
// Views administrativas + perfil
// ---------------------------------------------------------------

// O que cada cargo faz (aparece no cadastro de usuário e em Perfis e permissões)
const SR_EFEITOS = { BROKEN: 'Estragado', REPAIR: 'Em conserto', LOST: 'Extraviado (furto/perda)', STOCK: 'Volta ao estoque' };
const CARGO_DESC = {
  admin: 'Governa tudo.',
  moderator: 'Coordena a equipe: faz a triagem, escolhe o técnico e também atende.',
  technician: 'Atende os chamados, faz a triagem e muda a situação de qualquer chamado.',
  get manager() { return `Acompanha a própria empresa: chamados, painel${Inv.ligado() ? ' e estoque' : ''}. Quem atende é a ORCIM.`; },
  user: 'Abre chamados e acompanha os seus.',
};
// De onde a pessoa é: ORCIM (equipe de TI, atende todas as empresas) ou uma empresa cliente
const PERFIS_ORCIM = ['admin', 'moderator', 'technician'];
const ehDaOrcim = (role) => PERFIS_ORCIM.includes(role);

// ---------------- Usuarios ----------------
// Perfil com a cor do módulo: gestão = violeta, equipe Orcim = azul, local (usuário do posto) = verde-água, usuário = cinza
function tagPerfil(u) {
  const posto = u.role === 'client' && u.location_name && u.name === u.location_name;
  const [cor, icone] = posto ? ['tg-teal', 'bi-shop']
    : ({ admin: ['tg-violet', 'bi-shield-lock'], admin_local: ['tg-violet', 'bi-shield'], moderator: ['tg-blue', 'bi-funnel'],
      technician: ['tg-blue', 'bi-tools'] }[u.role]
      || (Number(u.client_level) === 2 ? ['tg-violet', 'bi-briefcase'] : ['tg-gray', 'bi-person']));
  return `<span class="tg ${cor}"><i class="bi ${icone}"></i>${esc(posto ? 'Local' : Roles.label(u))}</span>`;
}


Views.adminUsers = async function adminUsers(el) {
  const _u = currentUser();
  // admin local e gestor administram somente usuarios da propria empresa
  const _isManager = !Roles.isMaster(_u);
  if (!Roles.canManageUsers(_u)) {
    location.hash = '#/dashboard';
    toast('Seu perfil não pode gerenciar usuários.', 'warning');
    return;
  }
  el.innerHTML = `
    <div class="card panel-card mb-3">
      <div class="card-body py-3 ds-filtros">
        <input class="form-control form-control-sm" id="u-q" style="max-width:260px" placeholder="Buscar usuário...">
        <select class="form-select form-select-sm" id="u-role" style="max-width:170px">
          <option value="">Todos os perfis</option>
          <option value="admin">Administrador Mestre</option>
          <option value="moderator">Moderador</option>
          <option value="technician">Técnico</option>
          <option value="client">Usuário / Gestor</option>
        </select>
        <select class="form-select form-select-sm" id="u-onde" style="max-width:190px" aria-label="Onde trabalha">
          <option value="">ORCIM e empresas</option>
          <option value="orcim">Só a ORCIM</option>
          <option value="empresa">Só as empresas</option>
        </select>
        <select class="form-select form-select-sm multi-empresa" id="u-entity" style="max-width:220px">
          <option value="">Todas as empresas</option>
        </select>
        <button class="btn btn-primary btn-sm ms-auto" id="btn-new-user"><i class="bi bi-plus-lg"></i> Novo usuário</button>
      </div>
    </div>
    <div class="card panel-card">
      <div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Usuário</th><th>Perfil</th><th>Onde trabalha</th><th>Local</th><th>Contato</th><th>Ativo</th><th class="text-end">Ações</th></tr></thead>
        <tbody id="u-body"><tr><td colspan="7">${esqueleto('mini')}</td></tr></tbody>
      </table></div>
    </div>`;

  const load = async () => {
    const p = new URLSearchParams();
    const q = document.getElementById('u-q').value.trim();
    const role = document.getElementById('u-role').value;
    const ent = document.getElementById('u-entity').value;
    if (q) p.set('q', q);
    if (role) p.set('role', role);
    if (_isManager) {
      // gestor só vê própria entidade — ignora filtro
      if (_u.entity_id) p.set('entity_id', _u.entity_id);
    } else if (ent) p.set('entity_id', ent);
    try {
      const onde = document.getElementById('u-onde').value;
      const users = (await API.get('/users?' + p)).filter((x) => !onde || (onde === 'orcim') === ehDaOrcim(x.role));
      document.getElementById('u-body').innerHTML = users.length
        ? users.map((u) => {
            const isSelf = String(u.id) === String(API.user.id);
            return `
          <tr>
            <td><strong>${esc(u.name)}</strong><br><small class="text-muted">@${esc(u.username)}</small></td>
            <td>${tagPerfil(u)}</td>
            <td>${ehDaOrcim(u.role)
              ? '<span class="tag-onde tag-orcim ms-0"><i class="bi bi-boxes"></i>ORCIM</span>'
              : `<span class="tag-onde tag-empresa ms-0"><i class="bi bi-building"></i>${esc(u.entity_name || 'sem empresa')}</span>${(u.extra_entity_ids || []).length ? `<br><small class="text-muted">+${u.extra_entity_ids.length} empresa(s)</small>` : ''}`}</td>
            <td>${ehDaOrcim(u.role) ? '<span class="text-muted">—</span>' : esc(u.location_name || '—')}${u.setor_nome ? `<br><span class="tg tg-violet" title="Pessoa do setor"><i class="bi bi-diagram-3"></i> ${esc(u.setor_nome)}</span>` : ''}${u.role === 'client' && Number(u.client_level) !== 2 && u.locais_alcance === 'todos' ? '<br><span class="tg tg-blue" title="Atende todos os locais da empresa"><i class="bi bi-geo"></i> todos os locais</span>'
              : u.role === 'client' && Number(u.client_level) !== 2 && u.locais_alcance === 'lista' && (u.extra_location_ids || []).length ? `<br><span class="tg tg-blue" title="Atende outros locais além do cadastro"><i class="bi bi-geo"></i> +${u.extra_location_ids.length} ${u.extra_location_ids.length === 1 ? 'local' : 'locais'}</span>` : ''}</td>
            <td>${esc(u.email || '')}<br><small class="text-muted">${esc((fmtWhatsapp(u.phone || '') || u.phone || ''))}</small></td>
            <td>${u.active ? '<span class="tg tg-green">Ativo</span>' : '<span class="tg tg-gray">Inativo</span>'}</td>
            <td class="text-end">
              <button class="btn btn-sm btn-outline-primary u-edit" data-id="${u.id}" title="Editar"><i class="bi bi-pencil"></i></button>
              ${u.active
                ? `<button class="btn btn-sm btn-outline-warning u-deactivate" data-id="${u.id}" ${isSelf ? 'disabled' : ''} title="Desativar"><i class="bi bi-person-slash"></i></button>`
                : `<button class="btn btn-sm btn-outline-success u-activate" data-id="${u.id}" title="Ativar"><i class="bi bi-person-check"></i></button>`}
              <button class="btn btn-sm btn-outline-danger u-delete" data-id="${u.id}" ${isSelf ? 'disabled' : ''} title="Excluir permanentemente"><i class="bi bi-trash"></i></button>
            </td>
          </tr>`; }).join('')
        : `<tr><td colspan="7" class="text-center py-4 text-muted">Nenhum usuário encontrado.</td></tr>`;
      wireRows();
    } catch (e) { document.getElementById('u-body').innerHTML = `<tr><td colspan="7" class="text-center py-3 text-danger">Erro ao carregar usuários: ${esc(e.message)}</td></tr>`; showError(e); }
  };

  function wireRows() {
    document.querySelectorAll('.u-edit').forEach((b) => b.addEventListener('click', () => openUserModal(parseInt(b.dataset.id, 10))));
    document.querySelectorAll('.u-deactivate').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Desativar usuário', body: 'O usuário não poderá mais acessar o sistema, mas poderá ser reativado.', confirmText: 'Desativar', danger: true });
      if (!ok) return;
      try { await API.del('/users/' + b.dataset.id); toast('Usuário desativado.', 'warning'); load(); } catch (e) { showError(e); }
    }));
    document.querySelectorAll('.u-activate').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Ativar usuário', body: 'Reativar o acesso deste usuário?', confirmText: 'Ativar' });
      if (!ok) return;
      try { await API.patch('/users/' + b.dataset.id, { active: true }); toast('Usuário ativado.', 'success'); load(); } catch (e) { showError(e); }
    }));
    document.querySelectorAll('.u-delete').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Excluir usuário', body: 'Excluir permanentemente? Esta ação não pode ser desfeita. Se o usuário possuir chamados, use Desativar.', confirmText: 'Excluir', danger: true });
      if (!ok) return;
      try { await API.del('/users/' + b.dataset.id + '?hard=true'); toast('Usuário excluído.', 'danger'); load(); } catch (e) { showError(e); }
    }));
  }

  ['u-q', 'u-role', 'u-entity', 'u-onde'].forEach((id) => {
    document.getElementById(id).addEventListener('change', load);
  });
  const uq = document.getElementById('u-q');
  let timer;
  uq.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 300); });

  try {
    const ents = await API.get('/entities');
    const sel = document.getElementById('u-entity');
    if (_isManager) {
      const own = ents.find((e) => String(e.id) === String(_u.entity_id));
      sel.innerHTML = own ? `<option value="${own.id}">${esc(own.name)} (sua empresa)</option>` : `<option value="">Sem empresa</option>`;
      sel.disabled = true;
      sel.title = 'Você só visualiza usuários da própria empresa';
    } else {
      sel.innerHTML = `<option value="">Todas as empresas</option>` +
        ents.filter((e) => e.active).map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
    }
  } catch {}

  document.getElementById('btn-new-user').onclick = () => openUserModal(null);
  await load();

  // ---------- modal usuario ----------
  async function openUserModal(id) {
    let u = null;
    if (id) { try { const all = await API.get('/users'); u = all.find((x) => String(x.id) === String(id)); } catch {} }
    const ents = await API.get('/entities').catch(() => []);
    const isMgrModal = _isManager;
    // perfil = papel + nivel (Usuario e Gestor sao "client" com nivel 1 ou 2)
    const ALL_PROFILES = [
      { value: 'client:1', lado: 'empresa', label: 'Usuário', help: CARGO_DESC.user },
      { value: 'client:2', lado: 'empresa', label: 'Gestor', help: CARGO_DESC.manager },
      { value: 'technician', lado: 'orcim', label: 'Técnico', help: CARGO_DESC.technician },
      { value: 'moderator', lado: 'orcim', label: 'Moderador', help: CARGO_DESC.moderator },
      { value: 'admin', lado: 'orcim', label: 'Administrador Mestre', help: CARGO_DESC.admin },
    ];
    // só o Administrador Mestre cadastra gente da ORCIM; quem mais cadastra (se tiver a permissão) só cria gente da empresa
    const podeOrcim = Roles.isMaster(_u);
    const curProfile = u ? (u.role === 'client' ? `client:${u.client_level === 2 ? 2 : 1}` : u.role) : 'client:1';
    let lado = u ? (ehDaOrcim(u.role) ? 'orcim' : 'empresa') : 'empresa';
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header">
        <h6>${u ? 'Editar usuário' : 'Novo usuário'}</h6>
        <button class="btn-close" data-bs-dismiss="modal"></button>
      </div>
      <div class="modal-body">
        ${isMgrModal ? '<div class="alert alert-info small py-2">Você só pode criar usuários para <b>' + esc(ents.find((e)=> String(e.id)===String(_u.entity_id))?.name || 'sua empresa') + '</b>. Todos os campos com * são obrigatórios.</div>' : ''}
        <div class="row">
          <div class="col-md-6 mb-2"><label class="form-label small">Nome *</label>
            <input class="form-control" id="f-name" value="${esc((u && u.name) || '')}"></div>
          <div class="col-md-6 mb-2"><label class="form-label small">Usuário *</label>
            <input class="form-control" id="f-username" value="${esc((u && u.username) || '')}" ${u ? 'disabled' : ''}></div>
        </div>
        <div class="row">
          <div class="col-md-6 mb-2"><label class="form-label small">E-mail ${isMgrModal ? '*' : ''}</label>
            <input class="form-control" id="f-email" type="email" value="${esc((u && u.email) || '')}" ${isMgrModal ? 'required' : ''}></div>
          <div class="col-md-6 mb-2"><label class="form-label small">WhatsApp / Telefone ${isMgrModal ? '*' : ''}</label>
            <input class="form-control" id="f-phone" type="tel" placeholder="" maxlength="14" value="${esc((u && u.phone) || '')}" ${isMgrModal ? 'required' : ''}></div>
        </div>
        <fieldset class="mb-2">
          <legend class="form-label small mb-1">Onde a pessoa trabalha *</legend>
          <div class="onde-escolha" role="radiogroup">
            <label class="onde-op ${podeOrcim ? '' : 'disabled'}" title="${podeOrcim ? '' : 'Só o Administrador Mestre cadastra a equipe da ORCIM'}">
              <input type="radio" name="f-onde" value="orcim" ${lado === 'orcim' ? 'checked' : ''} ${podeOrcim ? '' : 'disabled'}>
              <span class="onde-ico orcim"><i class="bi bi-boxes"></i></span>
              <span><b>ORCIM</b><small>Equipe de TI: atende e coordena os chamados de todas as empresas.</small></span>
            </label>
            <label class="onde-op">
              <input type="radio" name="f-onde" value="empresa" ${lado === 'empresa' ? 'checked' : ''}>
              <span class="onde-ico empresa"><i class="bi bi-building"></i></span>
              <span><b>Empresa cliente</b><small>Gestor ou usuário de uma empresa: vê só a própria empresa.</small></span>
            </label>
          </div>
        </fieldset>
        <div class="row">
          <div class="col-md-6 mb-2"><label class="form-label small">Perfil *</label>
            <select class="form-select" id="f-profile"></select>
            <div class="form-text" id="f-profile-help"></div></div>
          <div class="col-md-6 mb-2 multi-empresa f-so-empresa"><label class="form-label small">Empresa *</label>
            <select class="form-select" id="f-entity" ${isMgrModal ? 'disabled' : ''}></select></div>
        </div>
        <div class="row f-so-empresa">
          <div class="col-md-6 mb-2"><label class="form-label small">Local</label>
            <select class="form-select" id="f-location"><option value="">—</option></select>
            <div class="form-text">A localização base: vem marcada ao abrir chamado.</div></div>
          <div class="col-12 mb-2" id="f-conta-setor-box"><label class="form-check-label small d-flex align-items-center gap-2"><input class="form-check-input mt-0" type="checkbox" id="f-conta-setor" ${u && u.conta_setor ? 'checked' : ''}>
            <span><b>Conta de setor</b> <span class="text-muted">— o login de um setor (ex.: Escritório Central), usado por várias pessoas</span></span></label></div>
          <div class="col-md-6 mb-2" id="f-setor-box"><label class="form-label small"><i class="bi bi-diagram-3 me-1"></i>Setor</label>
            <select class="form-select" id="f-setor"><option value="">— nenhum —</option></select>
            <div class="form-text" id="f-setor-dica">A pessoa entra nas pessoas do setor e continua com o login dela.</div></div>
          <div class="col-md-6 mb-2 multi-empresa" id="f-extra-box" style="display:none"><label class="form-label small">Outras empresas que o gestor acompanha</label>
            <select class="form-select" id="f-extra" multiple size="4"></select>
            <div class="form-text">Segure Ctrl para escolher mais de uma.</div></div>
        </div>
        <div class="mb-2 f-so-empresa" id="f-alcance-box">
          <label class="form-label small mb-1">Locais que atende</label>
          <div class="alc-ops" role="radiogroup" aria-label="Locais que atende">
            <label class="alc-op"><input type="radio" name="f-alcance" value="um"><span><b>Só o local do cadastro</b><small>o padrão</small></span></label>
            <label class="alc-op"><input type="radio" name="f-alcance" value="lista"><span><b>Alguns locais</b><small>marque abaixo</small></span></label>
            <label class="alc-op"><input type="radio" name="f-alcance" value="todos"><span><b>Todos os locais</b><small>da empresa</small></span></label>
          </div>
          <div class="alc-lista" id="f-alc-lista" hidden></div>
          <div class="form-text">Para quem roda vários postos: pede entrega ${Inv.ligado() ? 'e vê o inventário, o estoque e a manutenção desses locais' : 'para esses locais'}. O perfil continua o mesmo.</div>
        </div>
        ${u && Roles.ehContaDeSetor(u) ? `<div class="mb-2 f-so-empresa" id="f-pessoas-box">
          <label class="form-label small mb-1"><i class="bi bi-diagram-3 me-1"></i>Pessoas do setor</label>
          <div class="sp-lista" id="f-pessoas-lista"><small class="text-muted">Carregando…</small></div>
          <div class="input-group input-group-sm mt-1">
            <input class="form-control" id="f-pessoa-nova" maxlength="120" placeholder="Nome de quem usa esta conta (ex.: Kelvyn)">
            <button type="button" class="btn btn-outline-primary" id="f-pessoa-add"><i class="bi bi-plus-lg"></i> Incluir</button>
          </div>
          <div class="form-text">Quem usa a conta do setor sem ter login próprio. Aparece em "quem está pedindo" no Abrir chamado${Inv.ligado() ? ` e no inventário (o item fica com "Kelvyn · ${esc(u.name)}")` : ''}. Quem abre chamado pelo setor entra aqui sozinho.</div>
        </div>` : ''}
        <div class="mb-2">
          <label class="form-label small">${u ? 'Nova senha (deixe em branco para manter)' : 'Senha *'}</label>
          <input class="form-control" id="f-pass" type="password" autocomplete="new-password">
        </div>
        <div class="form-check">
          <input class="form-check-input" type="checkbox" id="f-active" ${!u || u.active ? 'checked' : ''}>
          <label class="form-check-label small">Usuário ativo</label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="f-save">Salvar</button>
      </div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    // máscara (DDD) — padrão exigido: (xx) xxxxxxxxx (11 dígitos)
    const phoneInput = m.querySelector('#f-phone');
    const formatPhone = (v) => {
      const d = String(v).replace(/\D/g, '').slice(0, 11);
      if (!d) return '';
      if (d.length <= 2) return `(${d}`;
      return `(${d.slice(0,2)}) ${d.slice(2)}`;
    };
    if (phoneInput) {
      if (phoneInput.value) phoneInput.value = formatPhone(phoneInput.value);
      phoneInput.addEventListener('input', () => { phoneInput.value = formatPhone(phoneInput.value); });
    }
    const entSel = m.querySelector('#f-entity');
    if (isMgrModal) {
      const own = ents.find((e) => String(e.id) === String(_u.entity_id));
      entSel.innerHTML = own ? `<option value="${own.id}" selected>${esc(own.name)}</option>` : `<option value="">Sem empresa</option>`;
      entSel.disabled = true;
    } else {
      entSel.innerHTML = `<option value="">— escolha a empresa —</option>` +
        ents.filter((e) => e.active).map((e) => `<option value="${e.id}" ${u && u.entity_id === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
      if (window.EMPRESA_UNICA && !entSel.value) entSel.value = String(window.EMPRESA_UNICA.id);
    }
    const profSel = m.querySelector('#f-profile');
    const locSel = m.querySelector('#f-location');
    const extraSel = m.querySelector('#f-extra');
    // (09/12/2026) "Locais que atende" (só para o perfil Usuário): só o do cadastro, alguns ou todos os da empresa
    const alcLista = m.querySelector('#f-alc-lista');
    // (10/12/2026) Setor: os setores da empresa escolhida, por local (a conta do próprio setor e a do posto não entram)
    const setorSel = m.querySelector('#f-setor');
    let setoresEmp = [];
    const ehContaDoPosto = !!(u && u.location_name && String(u.name || '').trim() === String(u.location_name).trim());
    function pintarSetores() {
      const atual = setorSel.value || String((u && u.setor_id) || '');
      setorSel.innerHTML = '<option value="">— nenhum —</option>' + setoresEmp.filter((g) => g.setores.length).map((g) => `<optgroup label="${esc(g.local)}">${g.setores
        .filter((s) => !u || String(s.id) !== String(u.id)).map((s) => `<option value="${s.id}" data-loc="${g.locId}" data-local="${esc(g.local)}">${esc(s.name)}</option>`).join('')}</optgroup>`).join('');
      setorSel.value = setoresEmp.some((g) => g.setores.some((s) => String(s.id) === String(atual))) ? atual : '';
      dicaSetor();
    }
    function dicaSetor() {
      const op = setorSel.selectedOptions[0]; const dica = m.querySelector('#f-setor-dica');
      if (!op || !op.value) { dica.textContent = 'A pessoa entra nas pessoas do setor e continua com o login dela.'; return; }
      const outro = String(locSel.value || '') !== String(op.dataset.loc);
      dica.innerHTML = `O setor fica em <b>${esc(op.dataset.local)}</b>.${outro ? ` <a href="#" id="f-setor-usar">Usar como localização base</a>` : ''}`;
      m.querySelector('#f-setor-usar')?.addEventListener('click', (ev) => { ev.preventDefault(); locSel.value = op.dataset.loc; locSel.dispatchEvent(new Event('change')); dicaSetor(); });
    }
    setorSel.addEventListener('change', () => { if (setorSel.value && !locSel.value) { locSel.value = setorSel.selectedOptions[0].dataset.loc; locSel.dispatchEvent(new Event('change')); } dicaSetor(); });
    if (ehContaDoPosto) m.querySelector('#f-setor-box').hidden = true;
    const contaSetorChk = m.querySelector('#f-conta-setor');
    // (09/12/2026) Pessoas do setor: incluir e tirar na hora (não depende do Salvar)
    const pBox = m.querySelector('#f-pessoas-box');
    if (pBox) {
      const pintarPessoas = (r) => {
        const l = (r && r.pessoas) || [];
        m.querySelector('#f-pessoas-lista').innerHTML = l.length
          ? l.map((p) => `<span class="sp-chip">${esc(p.nome)}<button type="button" class="sp-x" data-pid="${p.id}" data-ux-rotulo="Tirar pessoa do setor" aria-label="Tirar ${esc(p.nome)}" title="Tirar"><i class="bi bi-x"></i></button></span>`).join('')
          : '<small class="text-muted">Ninguém ainda. Inclua os nomes de quem usa esta conta.</small>';
      };
      API.get(`/users/${u.id}/pessoas`).then(pintarPessoas).catch(() => pintarPessoas(null));
      const incluir = async () => {
        const inp = m.querySelector('#f-pessoa-nova'); const nome = inp.value.trim();
        if (nome.length < 2) { inp.focus(); return; }
        try { pintarPessoas(await API.post(`/users/${u.id}/pessoas`, { nome })); inp.value = ''; inp.focus(); } catch (e) { showError(e); }
      };
      m.querySelector('#f-pessoa-add').addEventListener('click', incluir);
      m.querySelector('#f-pessoa-nova').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); incluir(); } });
      m.querySelector('#f-pessoas-lista').addEventListener('click', async (e) => {
        const x = e.target.closest('[data-pid]'); if (!x) return;
        try { pintarPessoas(await API.del(`/users/${u.id}/pessoas/${x.dataset.pid}`)); } catch (er) { showError(er); }
      });
    }
    let locsCache = [];
    let alcPrimeira = true;
    const alcValor = () => (m.querySelector('input[name="f-alcance"]:checked') || {}).value || 'um';
    function pintarAlcance() {
      alcLista.hidden = alcValor() !== 'lista';
      const marcados = new Set([...alcLista.querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value)
        .concat(alcPrimeira ? ((u && u.extra_location_ids) || []).map(String) : []));
      alcPrimeira = false;
      const principal = String(locSel.value || '');
      alcLista.innerHTML = locsCache.length
        ? locsCache.map((l) => { const p = String(l.id) === principal; return `<label class="alc-loc"><input type="checkbox" value="${l.id}" ${p || marcados.has(String(l.id)) ? 'checked' : ''} ${p ? 'disabled' : ''}><span>${esc(l.name)}${p ? ' <small>(do cadastro)</small>' : ''}</span></label>`; }).join('')
        : '<small class="text-muted">Escolha a empresa para ver os locais.</small>';
    }
    m.querySelectorAll('input[name="f-alcance"]').forEach((r) => { r.checked = r.value === ((u && u.locais_alcance) || 'um'); r.addEventListener('change', pintarAlcance); });
    locSel.addEventListener('change', pintarAlcance);
    const loadLocs = async () => {
      const entId = entSel.value || (isMgrModal ? _u.entity_id : '');
      if (!entId) { locSel.innerHTML = '<option value="">— escolha a empresa —</option>'; return; }
      try {
        const locs = await API.get(`/locations?entity_id=${entId}&active=true`);
        locSel.innerHTML = '<option value="">— nenhuma —</option>' + locs.map((l) =>
          `<option value="${l.id}" ${u && String(u.location_id) === String(l.id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
        locsCache = locs;
        setoresEmp = locs.map((l) => ({ locId: String(l.id), local: l.name, setores: l.setores || [] }));
        pintarSetores();
      } catch { locSel.innerHTML = '<option value="">—</option>'; locsCache = []; }
      pintarAlcance();
    };
    const onProfile = () => {
      const v = profSel.value;
      const p = ALL_PROFILES.find((x) => x.value === v);
      m.querySelector('#f-profile-help').textContent = p ? p.help : '';
      m.querySelector('#f-extra-box').style.display = v === 'client:2' && Roles.isMaster(_u) ? '' : 'none';
      m.querySelector('#f-alcance-box').hidden = !(lado === 'empresa' && v === 'client:1');
      m.querySelector('#f-conta-setor-box').hidden = ehContaDoPosto || !(lado === 'empresa' && v === 'client:1');
      m.querySelector('#f-setor-box').hidden = ehContaDoPosto || !(lado === 'empresa' && /^client:/.test(v)) || (v === 'client:1' && contaSetorChk.checked);
    };
    // ORCIM: perfis da equipe, sem empresa nem local. Empresa: Gestor ou Usuário, com empresa e local.
    const onLado = () => {
      lado = (m.querySelector('input[name="f-onde"]:checked') || {}).value || 'empresa';
      const antes = profSel.value || curProfile;
      const ops = ALL_PROFILES.filter((o) => o.lado === lado && (podeOrcim || o.lado === 'empresa'));
      profSel.innerHTML = ops.map((o) => `<option value="${o.value}">${o.label}</option>`).join('');
      profSel.value = ops.some((o) => o.value === antes) ? antes : (lado === 'orcim' ? 'technician' : 'client:1');
      m.querySelectorAll('.f-so-empresa').forEach((x) => { x.hidden = lado === 'orcim'; });
      onProfile();
    };
    m.querySelectorAll('input[name="f-onde"]').forEach((r) => r.addEventListener('change', onLado));
    if (extraSel) {
      extraSel.innerHTML = ents.filter((e) => e.active).map((e) =>
        `<option value="${e.id}" ${u && (u.extra_entity_ids || []).map(String).includes(String(e.id)) ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
    }
    profSel.onchange = onProfile;
    contaSetorChk.addEventListener('change', onProfile); // (10/12/2026) marcada: some o campo Setor
    entSel.addEventListener('change', loadLocs);
    onLado();
    loadLocs();

    m.querySelector('#f-save').onclick = async () => {
      const nameVal = m.querySelector('#f-name').value.trim();
      const userVal = m.querySelector('#f-username').value.trim();
      const emailVal = m.querySelector('#f-email').value.trim();
      const phoneVal = m.querySelector('#f-phone').value.trim();
      const profVal = m.querySelector('#f-profile').value;
      const roleVal = profVal.startsWith('client') ? 'client' : profVal;
      const pass = m.querySelector('#f-pass').value;
      // validacao obrigatoria para gestor
      if (isMgrModal) {
        const missing = [];
        if (!nameVal) missing.push('nome');
        if (!u && !userVal) missing.push('usuário');
        if (!u && !pass) missing.push('senha');
        if (!emailVal) missing.push('e-mail');
        if (!phoneVal) missing.push('telefone');
        if (!roleVal) missing.push('perfil');
        if (missing.length) { toast('Campos obrigatórios: ' + missing.join(', ') + '.', 'warning'); return; }
      }
      const phoneDigits = phoneVal.replace(/\D/g, '');
      if (phoneVal && phoneDigits.length !== 11) { toast('Telefone deve conter 11 dígitos no formato (xx) xxxxxxxxx.', 'warning'); return; }
      const body = {
        name: nameVal,
        email: emailVal || null,
        phone: phoneVal || null,
        role: roleVal,
        client_level: profVal === 'client:2' ? 2 : 1,
        // gente da ORCIM não fica presa a empresa nem a local
        entity_id: lado === 'orcim' ? null : isMgrModal ? _u.entity_id : (parseInt(m.querySelector('#f-entity').value, 10) || null),
        location_id: lado === 'orcim' ? null : (parseInt(locSel.value, 10) || null),
        active: m.querySelector('#f-active').checked,
      };
      if (lado === 'empresa' && !body.entity_id) { toast('Escolha a empresa da pessoa.', 'warning'); entSel.focus(); return; }
      if (Roles.isMaster(_u)) {
        body.extra_entity_ids = lado === 'empresa' && profVal === 'client:2' ? Array.from(extraSel.selectedOptions).map((o) => o.value) : [];
      }
      if (lado === 'empresa' && profVal === 'client:1' && !ehContaDoPosto) body.conta_setor = !!contaSetorChk.checked; // (10/12/2026)
      if (lado === 'empresa' && profVal === 'client:1') {
        body.locais_alcance = alcValor();
        body.extra_location_ids = body.locais_alcance === 'lista' ? [...alcLista.querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value) : [];
        if (body.locais_alcance === 'lista' && !body.extra_location_ids.length) { toast('Em "Alguns locais", marque pelo menos um local além do cadastro.', 'warning'); return; }
      }
      if (pass) body.password = pass;
      if (u) {
        if (!userVal) {} // username nao muda
        delete body.username;
      } else {
        body.username = userVal;
        if (!body.username || !body.name) { toast('Preencha nome e usuário.', 'warning'); return; }
        if (!pass) { toast('Informe a senha inicial.', 'warning'); return; }
      }
      try {
        let salvo = null;
        if (u) salvo = await API.patch('/users/' + u.id, body);
        else salvo = await API.post('/users', body);
        // (10/12/2026) o setor: vincula, troca ou tira (a conta continua)
        const idSalvo = (salvo && salvo.user && salvo.user.id) || (u && u.id);
        const setorNovo = m.querySelector('#f-setor-box').hidden ? String((u && u.setor_id) || '') : setorSel.value;
        if (idSalvo && setorNovo !== String((u && u.setor_id) || '')) {
          try {
            if (setorNovo) await API.post(`/users/${setorNovo}/pessoas`, { user_id: idSalvo });
            else await API.del(`/users/${idSalvo}/setor`);
          } catch (e2) { showError(e2); }
        }
        modal.hide(); m.addEventListener('hidden.bs.modal', () => m.remove());
        toast('Usuário salvo.', 'success');
        load();
      } catch (e) { showError(e); }
    };
    modal.show();
  }
};

// ---------------- Entidades ----------------
Views.adminEntities = async function adminEntities(el) {
  if (!(await guardRole('admin'))) return;
  const abaIni = /aba=base/.test(location.hash) ? 'base' : 'empresas';
  el.innerHTML = `
    <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
      <div class="seg" role="group" aria-label="O que ver">
        <button type="button" data-aba-ent="empresas"><i class="bi bi-buildings"></i> ${window.EMPRESA_UNICA ? 'Empresa' : 'Empresas'}</button>
        <button type="button" data-aba-ent="base"><i class="bi bi-house-gear"></i> Base da ORCIM</button></div>
      <button class="btn btn-primary btn-sm multi-empresa ms-auto" id="btn-new-entity"><i class="bi bi-plus-lg"></i> Nova empresa</button>
    </div>
    <div class="row g-3" id="ent-grid">${spinner()}</div>
    <div class="d-none" id="base-orcim"></div>`;

  const load = async () => {
    try {
      const ents = await API.get('/entities');
      const grid = document.getElementById('ent-grid');
      grid.innerHTML = ents.length ? ents.map((e) => `
        <div class="col-md-6 col-xl-4">
          <div class="card panel-card h-100">
            <div class="card-body">
              <div class="d-flex justify-content-between align-items-start">
                <div class="d-flex align-items-center gap-2">
                  ${e.logo ? `<img src="${esc(e.logo)}" class="entity-logo" alt="logo ${esc(e.name)}">` : ''}
                  <div>
                    <h6 class="mb-1">${esc(e.name)}</h6>
                    <span class="text-muted small">${esc(e.description || '')}</span>
                  </div>
                </div>
                <span class="badge ${e.active ? 'text-bg-success' : 'text-bg-secondary'}">${e.active ? 'Ativa' : 'Inativa'}</span>
              </div>
              <div class="small text-muted mt-2">
                <div><i class="bi bi-telephone me-1"></i>${esc(e.phone ? (fmtWhatsapp(e.phone) || e.phone) : '—')}</div>
                <div><i class="bi bi-envelope me-1"></i>${esc(e.email || '—')}</div>
                <div><i class="bi bi-geo-alt me-1"></i>${esc(e.address || '—')}</div>
                <div><i class="bi bi-stopwatch me-1"></i>SLA: ${e.sla_days || 0}d ${e.sla_hours || 0}h</div>
                <div><i class="bi bi-sliders me-1"></i>Perfil de opções: <a href="#/admin/categories">${esc(e.option_profile_name || 'Padrão')}</a></div>
              </div>
              <div class="d-flex flex-wrap gap-3 mt-2 small">
                <span><b>${e.open_tickets}</b> chamados abertos</span>
                <span><b>${e.users_count}</b> usuários</span>
                <a href="#/admin/locations?entity_id=${e.id}"><b>${e.locations_count || 0}</b> localizações</a>
                ${!Inv.ligado() ? '' : `<span class="text-muted"><i class="bi bi-pc-display me-1"></i><b>${e.computers_count||0}</b> computadores</span>
                <span class="text-muted"><i class="bi bi-hdd-rack me-1"></i><b>${e.servers_count||0}</b> servidores</span>
                <span class="text-muted"><i class="bi bi-laptop me-1"></i><b>${e.notebooks_count||0}</b> notebooks</span>`}
              </div>
              <div class="text-end mt-3">
                <button class="btn btn-sm btn-outline-primary ent-edit" data-id="${e.id}"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger ent-del multi-empresa" data-id="${e.id}"><i class="bi bi-trash"></i></button>
              </div>
            </div>
          </div>
        </div>`).join('')
      : emptyState('Nenhuma empresa cadastrada', 'Crie a primeira empresa/cliente.', 'bi-building');
      grid.querySelectorAll('.ent-edit').forEach((b) => b.addEventListener('click', () => openEntityModal(parseInt(b.dataset.id, 10))));
      grid.querySelectorAll('.ent-del').forEach((b) => b.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Excluir empresa', body: 'Se houver chamados, a empresa será desativada.', confirmText: 'Excluir', danger: true });
        if (!ok) return;
        try { await API.del('/entities/' + b.dataset.id); toast('Empresa removida/desativada.', 'warning'); load(); } catch (e) { showError(e); }
      }));
    } catch (e) { showError(e); }
  };

  // ---------- Base da ORCIM: de onde a equipe sai para as rotas (não é uma empresa atendida: só o básico e a localização) ----------
  async function pintarBase() {
    const box = document.getElementById('base-orcim');
    let b = null;
    try { b = await API.get('/settings/base-orcim'); } catch { /* ainda não cadastrada */ }
    b = b || {};
    box.innerHTML = `<div class="card panel-card base-orcim-card"><div class="card-body">
      <div class="d-flex align-items-center gap-2 mb-3"><span class="base-ico"><i class="bi bi-house-gear-fill"></i></span>
        <div><h6 class="mb-0">Base da ORCIM</h6><small class="text-muted">De onde a equipe sai para as rotas. Não é uma empresa atendida: basta o básico e a localização no mapa.</small></div></div>
      <div class="row g-2">
        <div class="col-md-6"><label class="form-label small mb-0" for="ob-nome">Nome</label><input class="form-control" id="ob-nome" maxlength="80" value="${esc(b.nome || 'Base da ORCIM')}"></div>
        <div class="col-md-6"><label class="form-label small mb-0" for="ob-tel">Telefone</label><input class="form-control" id="ob-tel" maxlength="40" value="${esc(b.telefone || '')}"></div>
        <div class="col-md-8"><label class="form-label small mb-0" for="ob-end">Endereço</label><input class="form-control" id="ob-end" maxlength="200" value="${esc(b.endereco || '')}"></div>
        <div class="col-md-4"><label class="form-label small mb-0" for="ob-cid">Cidade / UF</label><input class="form-control" id="ob-cid" maxlength="80" value="${esc(b.cidade || '')}"></div>
        <div class="col-md-4"><label class="form-label small mb-0" for="ob-lat">Latitude *</label><input class="form-control" id="ob-lat" inputmode="decimal" placeholder="-19.9191" value="${esc(b.latitude ?? '')}"></div>
        <div class="col-md-4"><label class="form-label small mb-0" for="ob-lng">Longitude *</label><input class="form-control" id="ob-lng" inputmode="decimal" placeholder="-43.9386" value="${esc(b.longitude ?? '')}"></div>
        <div class="col-md-4 d-flex align-items-end"><button type="button" class="btn btn-outline-secondary btn-sm w-100" id="ob-gps"><i class="bi bi-crosshair"></i> Usar minha localização</button></div>
      </div>
      <div class="form-text">Dica: no Google Maps, clique com o botão direito no lugar e clique nos números para copiar. Cole na Latitude: a Longitude vem junto.
        <a href="#" id="ob-mapa" target="_blank" rel="noopener noreferrer">Ver no mapa</a></div>
      <button class="btn btn-primary mt-3" id="ob-salvar"><i class="bi bi-check2"></i> Salvar a base</button>
    </div></div>`;
    const lat = box.querySelector('#ob-lat'); const lng = box.querySelector('#ob-lng');
    const mapa = () => {
      const a = box.querySelector('#ob-mapa');
      const ok = Number.isFinite(parseFloat(lat.value)) && Number.isFinite(parseFloat(lng.value));
      a.classList.toggle('d-none', !ok);
      if (ok) a.href = `https://www.google.com/maps?q=${parseFloat(lat.value)},${parseFloat(lng.value)}`;
    };
    // colou "-19.91, -43.93" (do Google Maps) na latitude: separa os dois
    lat.addEventListener('input', () => {
      const m = lat.value.match(/^\s*(-?\d+\.\d+)\s*[,;]?\s+(-?\d+\.\d+)\s*$/) || lat.value.match(/^\s*(-?\d+\.\d+)\s*[,;]\s*(-?\d+\.\d+)\s*$/);
      if (m) { lat.value = m[1]; lng.value = m[2]; }
      mapa();
    });
    lng.addEventListener('input', mapa);
    mapa();
    box.querySelector('#ob-gps').addEventListener('click', () => {
      if (!navigator.geolocation) { toast('Este navegador não informa a localização.', 'warning'); return; }
      navigator.geolocation.getCurrentPosition((p) => { lat.value = p.coords.latitude.toFixed(6); lng.value = p.coords.longitude.toFixed(6); mapa(); },
        () => toast('Não foi possível pegar a localização. Permita no navegador ou digite os números.', 'warning'), { enableHighAccuracy: true, timeout: 10000 });
    });
    box.querySelector('#ob-salvar').addEventListener('click', async () => {
      const la = parseFloat(String(lat.value).replace(',', '.')); const lo = parseFloat(String(lng.value).replace(',', '.'));
      if (!(la >= -90 && la <= 90) || !(lo >= -180 && lo <= 180)) { toast('Informe a latitude e a longitude da base (números do mapa).', 'warning'); lat.focus(); return; }
      const base = {
        nome: box.querySelector('#ob-nome').value.trim() || 'Base da ORCIM', telefone: box.querySelector('#ob-tel').value.trim(),
        endereco: box.querySelector('#ob-end').value.trim(), cidade: box.querySelector('#ob-cid').value.trim(), latitude: la, longitude: lo,
      };
      try { await API.post('/settings', { 'orcim.base': base }); toast('Base da ORCIM salva. As rotas já podem sair dela.', 'success'); } catch (e) { showError(e); }
    });
  }
  // abas: empresas | Base da ORCIM
  const mostrarAba = (aba) => {
    el.querySelectorAll('[data-aba-ent]').forEach((x) => x.classList.toggle('active', x.dataset.abaEnt === aba));
    document.getElementById('ent-grid').classList.toggle('d-none', aba !== 'empresas');
    document.getElementById('btn-new-entity').classList.toggle('d-none', aba !== 'empresas');
    document.getElementById('base-orcim').classList.toggle('d-none', aba !== 'base');
    if (aba === 'base') pintarBase();
  };
  el.querySelectorAll('[data-aba-ent]').forEach((x) => x.addEventListener('click', () => mostrarAba(x.dataset.abaEnt)));

  document.getElementById('btn-new-entity').onclick = () => openEntityModal(null);
  mostrarAba(abaIni);
  await load();

  async function openEntityModal(id) {
    let e = null;
    if (id) { try { e = (await API.get('/entities')).find((x) => String(x.id) === String(id)); } catch {} }
    let perfis = [];
    try { perfis = await API.get('/option-profiles'); } catch {}
    const perfilAtual = String((e && e.option_profile_name && e.option_profile_id) || '');
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><h6>${e ? 'Editar empresa' : 'Nova empresa'}</h6>
        <button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        <div class="mb-2"><label class="form-label small">Nome *</label>
          <input class="form-control" id="e-name" value="${esc((e && e.name) || '')}"></div>
        <div class="mb-2"><label class="form-label small">Descrição</label>
          <input class="form-control" id="e-desc" value="${esc((e && e.description) || '')}"></div>
        <div class="mb-2">
          <label class="form-label small">Logomarca do cliente</label>
          <div class="upload-box" id="e-logo-box" style="height:96px">
            ${e && e.logo ? `<img src="${esc(e.logo)}" alt="logo">` : '<i class="bi bi-image"></i><span>Enviar logomarca</span>'}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
          </div>
          <div class="form-text">PNG/JPG/WEBP/SVG · até 5MB. Exibida no perfil dos membros.</div>
        </div>
        <div class="row">
          <div class="col-md-6 mb-2"><label class="form-label small">E-mail</label>
            <input class="form-control" id="e-email" value="${esc((e && e.email) || '')}"></div>
          <div class="col-md-6 mb-2"><label class="form-label small">Telefone</label>
            <input class="form-control" id="e-phone" value="${esc((e && e.phone) || '')}"></div>
        </div>
        <div class="mb-2"><label class="form-label small">Endereço</label>
          <input class="form-control" id="e-address" value="${esc((e && e.address) || '')}"></div>
        <div class="row">
          <div class="col-6 mb-2"><label class="form-label small">SLA — Dias</label>
            <input class="form-control" id="e-sla-days" type="number" min="0" max="365" value="${esc(String((e && e.sla_days) ?? 0))}"></div>
          <div class="col-6 mb-2"><label class="form-label small">SLA — Horas</label>
            <input class="form-control" id="e-sla-hours" type="number" min="0" max="23" value="${esc(String((e && e.sla_hours) ?? 0))}"></div>
        </div>
        <div class="form-text mb-2">Vale só para a urgência que não tem prazo próprio (em <a href="#/admin/categories">Categorias</a>, aba Urgência).</div>
        <div class="mb-2"><label class="form-label small">Perfil de opções</label>
          <select class="form-select" id="e-perfil">
            ${(perfis.length ? perfis : [{ id: null, name: 'Padrão' }]).map((p) => `<option value="${p.id ?? ''}" ${String(p.id ?? '') === perfilAtual ? 'selected' : ''}>${esc(p.name)}${p.padrao ? ' (opções originais)' : ''}</option>`).join('')}
          </select>
          <div class="form-text">Quais categorias, urgências e causas de encerramento esta empresa usa. Os perfis são criados em <a href="#/admin/categories">Categorias e opções</a>.</div></div>
        <div class="form-check">
          <input class="form-check-input" type="checkbox" id="e-active" ${e ? (e.active ? 'checked' : '') : 'checked'}>
          <label class="form-check-label small">Ativa</label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="e-save">Salvar</button>
      </div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);

    // upload da logomarca (envia e guarda a URL para salvar junto)
    let logoUrl = (e && e.logo) || '';
    const logoBox = m.querySelector('#e-logo-box');
    const logoInput = logoBox.querySelector('input');
    logoBox.onclick = () => logoInput.click();
    logoInput.onclick = () => { logoInput.value = null; };
    logoInput.onchange = async () => {
      const file = logoInput.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('file', file);
      const btn = m.querySelector('#e-save');
      btn.disabled = true;
      try {
        const r = await API.post('/entities/upload', fd, true);
        logoUrl = r.url;
        logoBox.innerHTML = `<img src="${esc(r.url)}" alt="logo">`;
        toast('Logomarca enviada.', 'success');
      } catch (err) { showError(err); }
      finally { btn.disabled = false; }
    };

    m.querySelector('#e-save').onclick = async () => {
      const body = {
        name: m.querySelector('#e-name').value.trim(),
        description: m.querySelector('#e-desc').value.trim() || null,
        email: m.querySelector('#e-email').value.trim() || null,
        phone: m.querySelector('#e-phone').value.trim() || null,
        address: m.querySelector('#e-address').value.trim() || null,
        logo: logoUrl || null,
        active: m.querySelector('#e-active').checked,
        sla_days: parseInt(m.querySelector('#e-sla-days').value, 10) || 0,
        sla_hours: parseInt(m.querySelector('#e-sla-hours').value, 10) || 0,
        category_mode: 'simple',
        option_profile_id: m.querySelector('#e-perfil').value || null,
      };
      if (!body.name) { toast('Informe o nome.', 'warning'); return; }
      try {
        if (e) await API.patch('/entities/' + e.id, body);
        else await API.post('/entities', body);
        modal.hide(); m.addEventListener('hidden.bs.modal', () => m.remove());
        toast('Empresa salva.', 'success');
        load();
      } catch (err) { showError(err); }
    };
    modal.show();
  }
};

// ---------------- Categorias e urgencia ----------------
// Categorias complexas: arvore detalhada (ex.: Rede > Problemas de conexão > DNS).
// Categorias simples: lista facil com icone; cada uma aponta para uma complexa,
// onde o chamado e gravado. O modo (simples/complexo) e escolhido por empresa.
Views.adminCategories = async function adminCategories(el) {
  if (!(await guardRole('admin'))) return;
  let tab = sessionStorage.getItem('cat_tab') || 'simple';
  if (tab === 'complex') tab = 'simple';
  // Perfis de opções: "Padrão" (travado) + perfis criados, que começam como cópia do Padrão.
  // Cada empresa escolhe o perfil em Cadastros > Empresas.
  let perfis = [];
  let perfilSel = sessionStorage.getItem('cat_perfil') || '';
  const travado = () => !perfilSel;
  const qsPerfil = (sep = '?') => (perfilSel ? `${sep}profile_id=${encodeURIComponent(perfilSel)}` : '');
  el.innerHTML = `
    <div class="card panel-card mb-3 op-perfis"><div class="card-body py-2">
      <div class="d-flex flex-wrap align-items-center gap-2">
        <span class="small text-muted">Perfil de opções:</span>
        <div class="op-chips d-flex flex-wrap gap-1" id="op-chips"></div>
        <button class="btn btn-sm btn-outline-primary ms-auto" id="op-novo"><i class="bi bi-plus-lg"></i> Novo perfil</button>
      </div>
      <div class="op-info small mt-2" id="op-info"></div>
    </div></div>
    <ul class="nav nav-tabs mb-3" id="cat-tabs">
      <li class="nav-item"><a class="nav-link" href="#" data-tab="simple">Categorias</a></li>
      <li class="nav-item"><a class="nav-link" href="#" data-tab="impact">Urgência</a></li>
      <li class="nav-item"><a class="nav-link" href="#" data-tab="causes">Causas de encerramento</a></li>
      ${Inv.ligado() ? '<li class="nav-item"><a class="nav-link" href="#" data-tab="stock">Razões de retirada</a></li>' : ''}
    </ul>
    <div id="cat-tab-body">${spinner()}</div>`;

  el.querySelectorAll('#cat-tabs a').forEach((a) => a.addEventListener('click', (ev) => {
    ev.preventDefault();
    tab = a.dataset.tab;
    try { sessionStorage.setItem('cat_tab', tab); } catch {}
    render();
  }));

  // ---- barra dos perfis ----
  async function carregarPerfis() {
    perfis = await API.get('/option-profiles');
    if (perfilSel && !perfis.some((p) => String(p.id) === String(perfilSel))) perfilSel = '';
    pintarPerfis();
  }
  function pintarPerfis() {
    const atual = perfis.find((p) => String(p.id ?? '') === String(perfilSel)) || perfis[0];
    el.querySelector('#op-chips').innerHTML = perfis.map((p) => `
      <button type="button" class="op-chip ${String(p.id ?? '') === String(perfilSel) ? 'on' : ''}" data-perfil="${p.id ?? ''}">
        ${p.padrao ? '<i class="bi bi-lock-fill"></i>' : '<i class="bi bi-sliders"></i>'} ${esc(p.name)}
        <span class="op-n" title="Empresas usando">${p.empresas.length}</span>
      </button>`).join('');
    const empresas = atual.empresas.length
      ? atual.empresas.map((e) => `<span class="tg ${e.active ? 'tg-blue' : 'tg-gray'}">${esc(e.name)}</span>`).join(' ')
      : `<span class="text-muted">${atual.padrao ? 'nenhuma' : 'nenhuma empresa ainda — escolha o perfil em <a href="#/admin/entities">Empresas</a>'}</span>`;
    el.querySelector('#op-info').innerHTML = `
      <div class="d-flex flex-wrap align-items-center gap-2">
        <span><b>Usado por:</b> ${empresas}</span>
        ${atual.padrao ? '' : `<span class="ms-auto d-flex gap-1">
          <button class="btn btn-sm btn-outline-secondary" id="op-renomear"><i class="bi bi-pencil"></i> Renomear</button>
          <button class="btn btn-sm btn-outline-danger" id="op-apagar"><i class="bi bi-trash"></i> Apagar perfil</button></span>`}
      </div>
      ${atual.padrao ? `<div class="op-trava mt-2"><i class="bi bi-lock-fill"></i> O <b>Padrão</b> são as opções originais do sistema e não pode ser alterado.
        Para ter categorias, urgências ou causas diferentes, clique em <b>Novo perfil</b>: ele começa como cópia do Padrão e você edita à vontade.
        Empresas sem perfil escolhido usam o Padrão.</div>`
    : `<div class="text-muted mt-1">${esc(atual.description || 'Perfil criado a partir do Padrão.')} · ${atual.categorias} categorias · ${atual.urgencias} urgências · ${atual.causas} causas</div>`}`;
    el.querySelectorAll('#op-chips [data-perfil]').forEach((b) => b.addEventListener('click', () => {
      perfilSel = b.dataset.perfil;
      try { sessionStorage.setItem('cat_perfil', perfilSel); } catch {}
      pintarPerfis();
      render();
    }));
    const ren = el.querySelector('#op-renomear');
    if (ren) ren.onclick = () => modalPerfil(atual);
    const apg = el.querySelector('#op-apagar');
    if (apg) {
      apg.onclick = async () => {
        const n = atual.empresas.length;
        const ok = await confirmDialog({
          title: `Apagar o perfil "${atual.name}"`,
          body: `${n ? `${n === 1 ? 'A empresa que usa' : `As ${n} empresas que usam`} este perfil ${n === 1 ? 'volta' : 'voltam'} para o Padrão. ` : ''}Os chamados antigos continuam com as opções que já tinham.`,
          confirmText: 'Apagar perfil', danger: true,
        });
        if (!ok) return;
        try {
          const r = await API.del('/option-profiles/' + atual.id);
          toast(r.message || 'Perfil apagado.', 'warning');
          perfilSel = '';
          try { sessionStorage.setItem('cat_perfil', ''); } catch {}
          await carregarPerfis(); render();
        } catch (e) { showError(e); }
      };
    }
  }
  // criar (p = null) ou renomear um perfil
  function modalPerfil(p) {
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><h6>${p ? 'Renomear perfil' : 'Novo perfil de opções'}</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        ${p ? '' : `<p class="small text-muted">O perfil novo começa como uma <b>cópia do Padrão</b> (categorias, urgências e causas).
          Depois é só editar e escolher, em <b>Empresas</b>, quais empresas usam ele.</p>`}
        <div class="mb-2"><label class="form-label small">Nome *</label>
          <input class="form-control" id="op-nome" maxlength="60" value="${esc((p && p.name) || '')}" placeholder="Ex.: Lojas, Escritório, Postos"></div>
        <div class="mb-2"><label class="form-label small">Descrição</label>
          <input class="form-control" id="op-desc" maxlength="200" value="${esc((p && p.description) || '')}" placeholder="Para que serve este perfil"></div>
      </div>
      <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="op-salvar">${p ? 'Salvar' : 'Criar perfil'}</button></div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    m.querySelector('#op-salvar').onclick = async () => {
      const body = { name: m.querySelector('#op-nome').value.trim(), description: m.querySelector('#op-desc').value.trim() };
      if (!body.name) { toast('Dê um nome ao perfil.', 'warning'); return; }
      try {
        const r = p ? await API.patch('/option-profiles/' + p.id, body) : await API.post('/option-profiles', body);
        modal.hide();
        if (!p) {
          perfilSel = String(r.id);
          try { sessionStorage.setItem('cat_perfil', perfilSel); } catch {}
          toast('Perfil criado como cópia do Padrão. Agora é só editar as opções.', 'success');
        } else toast('Perfil salvo.', 'success');
        await carregarPerfis(); render();
      } catch (e) { showError(e); }
    };
    modal.show();
    setTimeout(() => m.querySelector('#op-nome').focus(), 300);
  }
  el.querySelector('#op-novo').onclick = () => modalPerfil(null);

  // no Padrão (travado) some tudo que edita
  function aplicarTrava(body) {
    if (!travado()) return;
    body.querySelectorAll('#btn-new-simple, #btn-new-impact, #btn-new-cause, .cat-edit, .cat-del, .imp-edit, .imp-del, .cause-edit, .cause-del, #btn-new-sr, .sr-edit, .sr-del')
      .forEach((b) => b.remove());
    body.querySelectorAll('th.text-end').forEach((th) => { th.textContent = ''; });
  }

  async function render() {
    el.querySelectorAll('#cat-tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    const body = document.getElementById('cat-tab-body');
    body.innerHTML = spinner();
    try {
      if (tab === 'impact') await renderImpact(body);
      else if (tab === 'causes') await renderCauses(body);
      else if (tab === 'stock') await renderStockReasons(body);
      else renderSimple(body, await API.get('/categories' + qsPerfil()));
      aplicarTrava(body);
    } catch (e) { body.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); }
  }

  function renderSimple(body, cats) {
    const simple = cats.filter((c) => c.kind === 'simple');
    body.innerHTML = `
      <div class="alert alert-info small">
        <i class="bi bi-info-circle me-1"></i> É a lista que todos veem ao abrir chamado, separada por assunto. O chamado fica registrado
        na própria categoria escolhida (ex.: "🌐 Internet ou rede").
      </div>
      <div class="d-flex justify-content-end mb-2">
        <button class="btn btn-primary btn-sm" id="btn-new-simple"><i class="bi bi-plus-lg"></i> Nova categoria</button>
      </div>
      <div class="card panel-card"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Ordem</th><th>Categoria</th><th>Assunto</th><th>Abertos</th><th>Pode incluir no chamado <i class="bi bi-info-circle text-muted" title="Ligado, aparece um botão logo abaixo da categoria no Abrir chamado para incluir um pedido de materiais${Inv.ligado() ? ' e/ou a manutenção de um equipamento' : ''} no mesmo chamado"></i></th><th>Antes de abrir</th><th>Status</th><th class="text-end">Ações</th></tr></thead>
        <tbody>${simple.map((c) => `
          <tr>
            <td class="text-muted">${c.sort_order}</td>
            <td><span class="cat-emoji me-1" aria-hidden="true">${esc(c.icon || '📌')}</span><strong>${esc(c.name)}</strong>${c.is_manutencao && !Inv.ligado() ? ' <span class="tg tg-gray" title="Volta a aparecer no Abrir chamado quando o inventário for ligado"><i class="bi bi-pause-circle"></i> escondida com o inventário</span>' : ''}${c.requires_asset && Inv.ligado() ? ' <span class="tg tg-amber" title="Pede qual equipamento do inventário"><i class="bi bi-upc-scan"></i> pede equipamento</span>' : ''}
              ${c.examples ? `<br><small class="text-muted">Ex.: ${esc(c.examples)}</small>` : ''}</td>
            <td class="cat-assunto-cel">${c.is_material || c.is_manutencao ? `<span class="text-muted small">${esc(CatLista.nomeDo(CatLista.assuntoDe(c)))}</span>`
    : `<select class="form-select form-select-sm cat-assunto" data-id="${c.id}" aria-label="Assunto de ${esc(c.name)} no Abrir chamado">${CatLista.opcoesDeAssunto(c)}</select>`}</td>
            <td><span class="badge text-bg-${c.open_tickets > 0 ? 'warning' : 'secondary'}">${c.open_tickets}</span></td>
            <td class="cat-junto-cel">${c.is_material || c.is_manutencao ? '<span class="text-muted small">já é um pedido</span>' : `
              <div class="form-check form-switch m-0"><input class="form-check-input cat-junto" type="checkbox" role="switch" id="cj-mat-${c.id}" data-id="${c.id}" data-campo="materiais" ${(c.extras || {}).materiais ? 'checked' : ''}>
                <label class="form-check-label small" for="cj-mat-${c.id}"><i class="bi bi-bag-plus"></i> Pedido de materiais</label></div>
              <div class="form-check form-switch m-0 ${Inv.ligado() ? '' : 'd-none'}"><input class="form-check-input cat-junto" type="checkbox" role="switch" id="cj-man-${c.id}" data-id="${c.id}" data-campo="manutencao" ${(c.extras || {}).manutencao ? 'checked' : ''}>
                <label class="form-check-label small" for="cj-man-${c.id}"><i class="bi bi-tools"></i> Manutenção</label></div>`}</td>
            <td class="cat-antes-cel">${(c.antes_de_abrir || {}).ligado ? `<span class="tg tg-green"><i class="bi bi-list-check"></i> ${c.antes_de_abrir.passos.length} passos</span>`
              : ((c.antes_de_abrir || {}).passos || []).length ? '<span class="tg tg-gray">desligado</span>' : '<span class="text-muted">—</span>'}
              <small class="d-block text-muted cat-antes-res" data-id="${c.id}"></small></td>
            <td>${c.active ? '<span class="tg tg-green">Ativa</span>' : '<span class="tg tg-gray">Inativa</span>'}</td>
            <td class="text-end text-nowrap">
              <button class="btn btn-sm btn-outline-secondary cat-antes" data-id="${c.id}" title="Antes de abrir: checklist para a pessoa tentar sozinha"><i class="bi bi-list-check"></i></button>
              <button class="btn btn-sm btn-outline-primary cat-edit" data-id="${c.id}"><i class="bi bi-pencil"></i></button>
              <button class="btn btn-sm btn-outline-danger cat-del" data-id="${c.id}"><i class="bi bi-trash"></i></button>
            </td>
          </tr>`).join('') || '<tr><td colspan="8" class="text-center py-4 text-muted">Nenhuma categoria.</td></tr>'}</tbody>
      </table></div></div>`;
    body.querySelector('#btn-new-simple').onclick = () => openCatModal(null, 'simple', cats);
    wireRows(body, cats);
    // Antes de abrir: o resumo dos últimos 30 dias em cada categoria e o editor do checklist
    let resumo = {};
    API.get('/categories/antes-de-abrir/resumo?dias=30').then((r) => {
      resumo = r.categorias || {};
      body.querySelectorAll('.cat-antes-res').forEach((s) => {
        const x = resumo[s.dataset.id];
        if (x) s.textContent = `30 dias: ${x.resolveu} resolveram sozinhos · ${x.abriu} abriram chamado${x.pulou ? ` · ${x.pulou} pularam` : ''}`;
      });
    }).catch(() => {});
    body.querySelectorAll('.cat-antes').forEach((b) => b.addEventListener('click', () => {
      const c = simple.find((x) => String(x.id) === b.dataset.id);
      if (c) editarChecklist(c, resumo[String(c.id)], () => render());
    }));
    // (30/12/2026) o assunto em que ela aparece no Abrir chamado: muda na hora (vale também no Padrão)
    body.querySelectorAll('.cat-assunto').forEach((s) => s.addEventListener('change', async () => {
      const c = simple.find((x) => String(x.id) === s.dataset.id);
      if (!c) return;
      const quer = s.value; s.disabled = true;
      try {
        c.extras = await API.request('PUT', `/categories/${c.id}/extras`, { ...(c.extras || {}), grupo: quer });
        if ((c.extras.grupo || '') !== quer) throw new Error('A Central precisa ser reiniciada para guardar o assunto.');
        toast(`${c.name}: agora em "${CatLista.nomeDo(CatLista.assuntoDe(c))}".`, 'success');
      } catch (e) { showError(e); }
      s.innerHTML = CatLista.opcoesDeAssunto(c); s.disabled = false; s.focus();
    }));
    // o que o chamado pode incluir: liga e desliga na hora (vale também no Padrão)
    body.querySelectorAll('.cat-junto').forEach((ch) => ch.addEventListener('change', async () => {
      const c = simple.find((x) => String(x.id) === ch.dataset.id);
      if (!c) return;
      const novo = { ...(c.extras || {}), [ch.dataset.campo]: ch.checked };
      const corpo = { ...novo, materiais: !!novo.materiais, manutencao: !!novo.manutencao };
      ch.disabled = true;
      try {
        c.extras = await API.request('PUT', `/categories/${c.id}/extras`, corpo);
        toast(`${c.name}: ${ch.dataset.campo === 'materiais' ? 'pedido de materiais' : 'manutenção'} ${ch.checked ? 'ligado' : 'desligado'}.`, 'success');
      } catch (e) { ch.checked = !ch.checked; showError(e); }
      ch.disabled = false;
    }));
  }


  // (07/12/2026) Antes de abrir o chamado: o checklist da categoria. Vale também no Padrão (não muda a lista de categorias).
  function editarChecklist(c, res, depois) {
    const cfg = c.antes_de_abrir || {};
    let passos = (cfg.passos || []).map((p) => ({ texto: p.texto || '', espera: p.espera || 0, foto: p.foto || null }));
    if (!passos.length) passos = [{ texto: '', espera: 0, foto: null }];
    const urls = [];
    let emPrevia = false;
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.tabIndex = -1;
    m.setAttribute('aria-labelledby', 'chk-ed-tit');
    m.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title" id="chk-ed-tit"><i class="bi bi-list-check me-1"></i> Antes de abrir: ${esc(c.icon || '')} ${esc(c.name)}</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <p class="small text-muted mb-2">Ao escolher esta categoria no Abrir chamado, a pessoa vê estes passos num pop-up e marca cada um: <b>Fiz</b> ou <b>Não consegui</b>.
          O chamado só segue depois de responder tudo; <b>Resolveu!</b> não abre chamado. O que ela respondeu aparece no chamado para o técnico. A equipe de TI não vê o checklist.</p>
        ${res ? `<div class="chk-ed-res mb-3"><i class="bi bi-graph-up"></i> Últimos 30 dias: <b>${res.resolveu}</b> resolveram sozinhos · <b>${res.abriu}</b> abriram chamado${res.pulou ? ` · <b>${res.pulou}</b> pularam` : ''}</div>` : ''}
        <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" id="chk-ligado" ${cfg.ligado ? 'checked' : ''}>
          <label class="form-check-label fw-semibold" for="chk-ligado">Mostrar o checklist antes de abrir o chamado</label></div>
        <div class="mb-3"><label class="form-label small fw-semibold" for="chk-intro">Texto de abertura <span class="text-muted fw-normal">(opcional)</span></label>
          <textarea class="form-control" id="chk-intro" rows="2" maxlength="500" placeholder="Ex.: Muitas vezes a internet volta em poucos minutos com estes passos.">${esc(cfg.intro || '')}</textarea></div>
        <div class="small fw-semibold mb-1">Passos <span class="text-muted fw-normal">(até 15)</span></div>
        <div id="chk-ed-passos"></div>
        <button type="button" class="btn btn-sm btn-outline-primary mt-1" id="chk-mais"><i class="bi bi-plus-lg"></i> Adicionar passo</button>
        <div class="row g-2 mt-3 align-items-center">
          <div class="col-sm-5"><label class="form-label small fw-semibold mb-1" for="chk-tempo">Tempo mínimo com o pop-up aberto</label>
            <div class="input-group input-group-sm"><input type="number" class="form-control" id="chk-tempo" min="0" max="600" value="${Number(cfg.tempo_minimo) || 0}"><span class="input-group-text">segundos</span></div></div>
          <div class="col-sm-7 form-text">0 = sem tempo. O botão de abrir o chamado só libera depois desse tempo e de todos os passos respondidos. Num passo, "Esperar" mostra uma contagem (ex.: depois de reiniciar o modem).</div>
        </div>
        ${c.profile_id == null ? '<div class="form-text mt-2"><i class="bi bi-info-circle"></i> Vale também no perfil Padrão: o checklist não muda a lista de categorias.</div>' : ''}
        <input type="file" id="chk-foto-in" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-outline-secondary me-auto" id="chk-previa"><i class="bi bi-eye"></i> Ver como fica</button>
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="button" class="btn btn-primary" id="chk-salvar">Salvar</button></div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    const caixa = m.querySelector('#chk-ed-passos');
    const fotoIn = m.querySelector('#chk-foto-in');
    let fotoDe = null;
    const pintar = () => {
      caixa.innerHTML = passos.map((p, i) => `<div class="chk-ed" data-i="${i}">
        <span class="chk-ed-n">${i + 1}</span>
        <div class="flex-grow-1">
          <textarea class="form-control form-control-sm" data-campo="texto" rows="2" maxlength="400" aria-label="Passo ${i + 1}"
            placeholder="Ex.: Confira se o cabo de rede atrás do computador está bem encaixado.">${esc(p.texto)}</textarea>
          <div class="d-flex flex-wrap align-items-center gap-2 mt-1">
            <label class="chk-ed-esp"><i class="bi bi-stopwatch"></i> Esperar <input type="number" class="form-control form-control-sm" data-campo="espera" min="0" max="900" value="${p.espera || 0}"> segundos</label>
            ${p.foto ? `<span class="chk-ed-foto"><img data-foto="${esc(p.foto)}" alt="Foto do passo ${i + 1}"><button type="button" class="btn btn-sm btn-link text-danger p-0" data-tirafoto="${i}">tirar a foto</button></span>`
              : `<button type="button" class="btn btn-sm btn-outline-secondary" data-pfoto="${i}"><i class="bi bi-image"></i> Foto</button>`}
          </div>
        </div>
        <div class="chk-ed-mover">
          <button type="button" class="btn btn-sm btn-light" data-sobe="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Subir o passo ${i + 1}"><i class="bi bi-arrow-up"></i></button>
          <button type="button" class="btn btn-sm btn-light" data-desce="${i}" ${i === passos.length - 1 ? 'disabled' : ''} aria-label="Descer o passo ${i + 1}"><i class="bi bi-arrow-down"></i></button>
          <button type="button" class="btn btn-sm btn-light text-danger" data-tira="${i}" aria-label="Tirar o passo ${i + 1}"><i class="bi bi-trash"></i></button>
        </div></div>`).join('');
      caixa.querySelectorAll('img[data-foto]').forEach((img) => ChecklistAntes.foto(img, img.dataset.foto, urls));
      m.querySelector('#chk-mais').disabled = passos.length >= 15;
    };
    caixa.addEventListener('input', (e) => {
      const campo = e.target.dataset.campo;
      const i = Number(e.target.closest('[data-i]')?.dataset.i);
      if (!campo || Number.isNaN(i)) return;
      passos[i][campo] = campo === 'espera' ? Math.min(900, Math.max(0, parseInt(e.target.value, 10) || 0)) : e.target.value;
    });
    caixa.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.sobe !== undefined) { const i = Number(d.sobe); [passos[i - 1], passos[i]] = [passos[i], passos[i - 1]]; pintar(); }
      else if (d.desce !== undefined) { const i = Number(d.desce); [passos[i + 1], passos[i]] = [passos[i], passos[i + 1]]; pintar(); }
      else if (d.tira !== undefined) { passos.splice(Number(d.tira), 1); if (!passos.length) passos.push({ texto: '', espera: 0, foto: null }); pintar(); }
      else if (d.tirafoto !== undefined) { passos[Number(d.tirafoto)].foto = null; pintar(); }
      else if (d.pfoto !== undefined) { fotoDe = Number(d.pfoto); fotoIn.click(); }
    });
    fotoIn.addEventListener('change', async () => {
      const f = fotoIn.files[0]; fotoIn.value = '';
      if (!f || fotoDe === null) return;
      if (f.size > 5 * 1024 * 1024) { toast('A foto pode ter até 5 MB.', 'warning'); return; }
      const fd = new FormData(); fd.append('foto', f);
      try { const r = await API.post(`/categories/${c.id}/antes-de-abrir/foto`, fd, true); passos[fotoDe].foto = r.foto; pintar(); }
      catch (e) { showError(e); }
    });
    m.querySelector('#chk-mais').onclick = () => { passos.push({ texto: '', espera: 0, foto: null }); pintar(); caixa.querySelector('.chk-ed:last-child textarea').focus(); };
    const ler = () => ({
      ligado: m.querySelector('#chk-ligado').checked,
      intro: m.querySelector('#chk-intro').value.trim(),
      tempo_minimo: Math.min(600, Math.max(0, parseInt(m.querySelector('#chk-tempo').value, 10) || 0)),
      passos: passos.map((p) => ({ ...p, texto: String(p.texto || '').trim() })).filter((p) => p.texto.length >= 3),
    });
    m.querySelector('#chk-previa').onclick = () => {
      const cfgPrevia = ler();
      if (!cfgPrevia.passos.length) { toast('Escreva pelo menos um passo.', 'warning'); return; }
      emPrevia = true;
      m.addEventListener('hidden.bs.modal', async function previa() {
        m.removeEventListener('hidden.bs.modal', previa);
        await ChecklistAntes.abrir({ ...c, antes_de_abrir: { ...cfgPrevia, ligado: true } }, { teste: true });
        emPrevia = false;
        modal.show();
      });
      modal.hide();
    };
    m.querySelector('#chk-salvar').onclick = async () => {
      const corpo = ler();
      if (corpo.ligado && !corpo.passos.length) { toast('Escreva pelo menos um passo (com 3 letras ou mais) para ligar o checklist.', 'warning'); return; }
      try {
        await API.request('PUT', `/categories/${c.id}/antes-de-abrir`, corpo);
        toast(corpo.ligado ? 'Checklist salvo e ligado: aparece antes de abrir o chamado.' : 'Checklist salvo (desligado).', 'success');
        modal.hide();
        depois();
      } catch (e) { showError(e); }
    };
    m.addEventListener('hidden.bs.modal', () => { if (emPrevia) return; urls.forEach((u) => URL.revokeObjectURL(u)); m.remove(); });
    pintar();
    modal.show();
  }

  function renderComplex(body, cats) {
    const complex = cats.filter((c) => c.kind === 'complex').sort((a, b) => (a.path || '').localeCompare(b.path || '', 'pt-BR'));
    const simpleByTarget = {};
    cats.filter((c) => c.kind === 'simple' && c.maps_to_id).forEach((c) => {
      (simpleByTarget[c.maps_to_id] = simpleByTarget[c.maps_to_id] || []).push(c);
    });
    body.innerHTML = `
      <div class="alert alert-info small">
        <i class="bi bi-info-circle me-1"></i> Árvore detalhada usada pela equipe e pelas empresas no modo <b>Complexo</b>.
        A equipe pode detalhar um chamado (ex.: de <i>Rede › Problemas de conexão</i> para <i>… › DNS</i>) sem perder a ligação com a categoria simples.
      </div>
      <div class="d-flex justify-content-end mb-2">
        <button class="btn btn-primary btn-sm" id="btn-new-complex"><i class="bi bi-plus-lg"></i> Nova categoria complexa</button>
      </div>
      <div class="card panel-card"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Categoria</th><th>Simples ligadas</th><th>Abertos</th><th>Status</th><th class="text-end">Ações</th></tr></thead>
        <tbody>${complex.map((c) => {
          const depth = (c.path || '').split(' > ').length - 1;
          return `
          <tr>
            <td><span class="text-muted">${'&nbsp;&nbsp;&nbsp;'.repeat(depth)}${depth ? '└ ' : ''}</span><strong>${esc(c.name)}</strong>
              ${depth ? `<br><small class="text-muted">${'&nbsp;&nbsp;&nbsp;'.repeat(depth)}${esc(c.path)}</small>` : ''}</td>
            <td class="small">${(simpleByTarget[c.id] || []).map((x) => `${esc(x.icon || '')} ${esc(x.name)}`).join('<br>') || '—'}</td>
            <td><span class="badge text-bg-${c.open_tickets > 0 ? 'warning' : 'secondary'}">${c.open_tickets}</span></td>
            <td>${c.active ? '<span class="tg tg-green">Ativa</span>' : '<span class="tg tg-gray">Inativa</span>'}</td>
            <td class="text-end">
              <button class="btn btn-sm btn-outline-primary cat-edit" data-id="${c.id}"><i class="bi bi-pencil"></i></button>
              <button class="btn btn-sm btn-outline-danger cat-del" data-id="${c.id}"><i class="bi bi-trash"></i></button>
            </td>
          </tr>`; }).join('') || '<tr><td colspan="5" class="text-center py-4 text-muted">Nenhuma categoria.</td></tr>'}</tbody>
      </table></div></div>`;
    body.querySelector('#btn-new-complex').onclick = () => openCatModal(null, 'complex', cats);
    wireRows(body, cats);
  }

  function wireRows(body, cats) {
    body.querySelectorAll('.cat-edit').forEach((b) => b.addEventListener('click', () => {
      const c = cats.find((x) => String(x.id) === b.dataset.id);
      openCatModal(c, c.kind, cats);
    }));
    body.querySelectorAll('.cat-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Remover categoria', body: 'Se estiver em uso, ela será apenas desativada.', confirmText: 'Remover', danger: true });
      if (!ok) return;
      try { const r = await API.del('/categories/' + b.dataset.id); toast(r.message || 'Categoria removida.', 'warning'); render(); } catch (e) { showError(e); }
    }));
  }

  function openCatModal(c, kind, cats) {
    const complex = cats.filter((x) => x.kind === 'complex' && x.active && (!c || x.id !== c.id))
      .sort((a, b) => (a.path || '').localeCompare(b.path || '', 'pt-BR'));
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><h6>${c ? 'Editar' : 'Nova'} categoria</h6>
        <button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        <div class="row">
          ${kind === 'simple' ? `<div class="col-3 mb-2"><label class="form-label small">Ícone</label>
            <input class="form-control" id="c-icon" maxlength="4" value="${esc((c && c.icon) || '')}" placeholder="🌐"></div>` : ''}
          <div class="${kind === 'simple' ? 'col-9' : 'col-12'} mb-2"><label class="form-label small">Nome *</label>
            <input class="form-control" id="c-name" value="${esc((c && c.name) || '')}"></div>
        </div>
        ${kind === 'simple' ? `
          <div class="mb-2"><label class="form-label small">Explicação para o usuário</label>
            <input class="form-control" id="c-desc" value="${esc((c && c.description) || '')}" placeholder="Ex.: Sem internet, internet lenta ou Wi-Fi."></div>
          <div class="mb-2"><label class="form-label small">Exemplos (separe com ;)</label>
            <input class="form-control" id="c-examples" value="${esc((c && c.examples) || '')}" placeholder="Sem internet; Wi-Fi caiu"></div>
          <div class="mb-2"><label class="form-label small">Ordem na lista</label>
            <input class="form-control" id="c-order" type="number" value="${esc(String((c && c.sort_order) || 0))}"></div>
          <div class="form-check mb-2 ${Inv.ligado() ? '' : 'd-none'}">
            <input class="form-check-input" type="checkbox" id="c-req-asset" ${c && c.requires_asset ? 'checked' : ''}>
            <label class="form-check-label small" for="c-req-asset"><b>Manutenção:</b> pedir qual equipamento do inventário</label>
            <div class="form-text mt-0">Quem abre pode marcar o item pela etiqueta da ORCIM, "Não se aplica" (ex.: mouse) ou "Não encontrei a etiqueta" (a equipe marca depois). Se não marcar nada, o chamado segue sem equipamento.</div>
          </div>
          ${c && (c.is_material || c.is_manutencao) ? '' : `
          <div class="cat-form-junto mb-2">
            <div class="small fw-semibold mb-1">Este chamado pode incluir</div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="c-junto-mat" ${c && (c.extras || {}).materiais ? 'checked' : ''}>
              <label class="form-check-label small" for="c-junto-mat"><i class="bi bi-bag-plus"></i> Pedido de materiais</label></div>
            <div class="form-check form-switch ${Inv.ligado() ? '' : 'd-none'}"><input class="form-check-input" type="checkbox" role="switch" id="c-junto-man" ${c && (c.extras || {}).manutencao ? 'checked' : ''}>
              <label class="form-check-label small" for="c-junto-man"><i class="bi bi-tools"></i> Manutenção de equipamento</label></div>
            <div class="form-text mt-0">Ligado, aparece um botão logo abaixo desta categoria no Abrir chamado para incluir o pedido no mesmo chamado. Também liga e desliga direto na lista.</div>
          </div>`}` : `
          <div class="mb-2"><label class="form-label small">Categoria pai</label>
            <select class="form-select" id="c-parent">
              <option value="">— raiz —</option>
              ${complex.map((x) => `<option value="${x.id}" ${c && c.parent_id === x.id ? 'selected' : ''}>${esc(x.path)}</option>`).join('')}
            </select></div>`}
        <div class="form-check">
          <input class="form-check-input" type="checkbox" id="c-active" ${!c || c.active ? 'checked' : ''}>
          <label class="form-check-label small">Ativa</label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="c-save">Salvar</button>
      </div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    m.querySelector('#c-save').onclick = async () => {
      const name = m.querySelector('#c-name').value.trim();
      if (!name) { toast('Informe o nome.', 'warning'); return; }
      const body = { name, active: m.querySelector('#c-active').checked };
      if (kind === 'simple') {
        body.icon = m.querySelector('#c-icon').value.trim();
        body.description = m.querySelector('#c-desc').value.trim();
        body.examples = m.querySelector('#c-examples').value.trim();
        body.sort_order = parseInt(m.querySelector('#c-order').value, 10) || 0;
        body.requires_asset = m.querySelector('#c-req-asset').checked;
      } else {
        body.parent_id = parseInt(m.querySelector('#c-parent').value, 10) || null;
      }
      if (!c) { body.kind = kind; body.profile_id = perfilSel; }
      try {
        const salva = c ? await API.patch('/categories/' + c.id, body) : await API.post('/categories', body);
        // o que o chamado pode incluir (pedido de materiais / manutenção) vai junto
        const jm = m.querySelector('#c-junto-mat'); const jn = m.querySelector('#c-junto-man');
        const idCat = (salva && salva.id) || (c && c.id);
        if (jm && jn && idCat) await API.request('PUT', `/categories/${idCat}/extras`, { materiais: jm.checked, manutencao: jn.checked });
        modal.hide();
        toast('Categoria salva.', 'success');
        await carregarPerfis();
        render();
      } catch (e) { showError(e); }
    };
    modal.show();
  }

  async function renderImpact(body) {
    const levels = await API.get('/impact-levels?all=true' + qsPerfil('&'));
    const emDias = (h) => h > 0 && h % 24 === 0; // 48 horas aparece como 2 dias
    body.innerHTML = `
      <div class="alert alert-info small">
        <i class="bi bi-info-circle me-1"></i> Opções da pergunta <b>"Isso está afetando a operação?"</b> ao abrir chamado.
        Cada uma equivale a uma prioridade interna, usada no painel. O <b>prazo</b> é o SLA: horas corridas desde a abertura
        (noite e fim de semana contam) e vale para os chamados novos. Em branco, usa o prazo da empresa.
      </div>
      <div class="d-flex justify-content-end mb-2">
        <button class="btn btn-primary btn-sm" id="btn-new-impact"><i class="bi bi-plus-lg"></i> Nova opção</button>
      </div>
      <div class="card panel-card"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Ordem</th><th>Urgência</th><th>Prioridade interna</th><th>Prazo (SLA)</th><th>Status</th><th class="text-end">Ações</th></tr></thead>
        <tbody>${levels.map((l) => `
          <tr>
            <td class="text-muted">${l.sort_order}</td>
            <td><strong>${esc(l.name)}</strong><br><small class="text-muted">${esc(l.description || '')}</small></td>
            <td>${badgePriority(l.priority)}</td>
            <td><span class="imp-prazo" data-id="${l.id}">
              <input type="number" class="form-control form-control-sm" min="1" max="8760" inputmode="numeric" placeholder="–" aria-label="Prazo de ${esc(l.name)}" value="${l.sla_horas ? (emDias(l.sla_horas) ? l.sla_horas / 24 : l.sla_horas) : ''}">
              <select class="form-select form-select-sm" aria-label="Unidade do prazo de ${esc(l.name)}"><option value="1" ${emDias(l.sla_horas) ? '' : 'selected'}>horas</option><option value="24" ${emDias(l.sla_horas) ? 'selected' : ''}>dias</option></select>
            </span></td>
            <td>${l.active ? '<span class="tg tg-green">Ativa</span>' : '<span class="tg tg-gray">Inativa</span>'}</td>
            <td class="text-end">
              <button class="btn btn-sm btn-outline-primary imp-edit" data-id="${l.id}"><i class="bi bi-pencil"></i></button>
              ${l.active ? `<button class="btn btn-sm btn-outline-danger imp-del" data-id="${l.id}" title="Desativar"><i class="bi bi-slash-circle"></i></button>` : ''}
            </td>
          </tr>`).join('')}</tbody>
      </table></div></div>`;
    // (22/12/2026) o prazo grava ao sair do campo ou trocar a unidade
    body.querySelectorAll('.imp-prazo').forEach((box) => {
      const num = box.querySelector('input'); const un = box.querySelector('select'); const l = levels.find((x) => String(x.id) === box.dataset.id);
      const gravar = async () => {
        const bruto = num.value.trim(); const h = bruto === '' && !num.validity.badInput ? null : Math.round(Number(bruto) * Number(un.value));
        if (h === (l.sla_horas ?? null)) return;
        if (h === null && box.contains(document.activeElement) && l.sla_horas) return; // apagou para digitar outro
        if (h !== null && !(h >= 1 && h <= 8760)) { toast('O prazo vai de 1 hora a 365 dias.', 'warning'); num.focus(); return; }
        try {
          await API.patch(`/impact-levels/${l.id}/prazo`, { sla_horas: h }); l.sla_horas = h;
          toast(h ? `${l.name}: prazo de ${emDias(h) ? `${h / 24} ${h === 24 ? 'dia' : 'dias'}` : `${h} ${h === 1 ? 'hora' : 'horas'}`}, nos chamados novos.` : `${l.name}: usa o prazo da empresa.`, 'success');
        } catch (e) { showError(e); }
      };
      const plural = () => { const um = num.value.trim() === '1'; un.options[0].textContent = um ? 'hora' : 'horas'; un.options[1].textContent = um ? 'dia' : 'dias'; };
      plural(); num.addEventListener('input', plural);
      num.addEventListener('blur', () => setTimeout(gravar, 0));
      num.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); num.blur(); } });
      un.addEventListener('change', gravar);
    });
    body.querySelector('#btn-new-impact').onclick = () => openImpactModal(null);
    body.querySelectorAll('.imp-edit').forEach((b) => b.addEventListener('click', () =>
      openImpactModal(levels.find((l) => String(l.id) === b.dataset.id))));
    body.querySelectorAll('.imp-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Desativar opção', body: 'Chamados antigos mantêm o registro. Ela só deixa de aparecer para novos chamados.', confirmText: 'Desativar', danger: true });
      if (!ok) return;
      try { await API.del('/impact-levels/' + b.dataset.id); render(); } catch (e) { showError(e); }
    }));
  }

  // Razões de retirada do Estoque de T.I. (mesmo modelo das causas)
  async function renderStockReasons(body) {
    const lista = await API.get('/stock-reasons?all=true' + qsPerfil('&'));
    body.innerHTML = `
      <div class="alert alert-info small">
        <i class="bi bi-info-circle me-1"></i> Opções da pergunta <b>"Por que você está pegando este item?"</b> quando alguém dá baixa
        no <b>Estoque de T.I.</b>. Aparecem no relatório de inventário (quantas retiradas e quanto custaram, por motivo).
      </div>
      <div class="d-flex justify-content-end mb-2">
        <button class="btn btn-primary btn-sm" id="btn-new-sr"><i class="bi bi-plus-lg"></i> Nova razão</button>
      </div>
      <div class="card panel-card"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Ordem</th><th>Razão</th><th>Usada</th><th>Status</th><th class="text-end">Ações</th></tr></thead>
        <tbody>${lista.map((c) => `
          <tr>
            <td class="text-muted">${c.sort_order}</td>
            <td><strong>${esc(c.name)}</strong>${c.efeito ? ` <span class="tg tg-amber" title="Pede o item substituído e muda o estado dele"><i class="bi bi-arrow-repeat"></i> ${esc(SR_EFEITOS[c.efeito] || c.efeito)}</span>` : ''}<br><small class="text-muted">${esc(c.description || '')}</small></td>
            <td class="small text-muted">${c.usos ? `${c.usos} vez(es)` : '—'}</td>
            <td>${c.active ? '<span class="tg tg-green">Ativa</span>' : '<span class="tg tg-gray">Inativa</span>'}</td>
            <td class="text-end">
              <button class="btn btn-sm btn-outline-primary sr-edit" data-id="${c.id}"><i class="bi bi-pencil"></i></button>
              ${c.active ? `<button class="btn btn-sm btn-outline-danger sr-del" data-id="${c.id}" title="Desativar"><i class="bi bi-slash-circle"></i></button>` : ''}
            </td>
          </tr>`).join('')}</tbody>
      </table></div></div>`;
    const open = (c) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6>${c ? 'Editar' : 'Nova'} razão de retirada</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="mb-2"><label class="form-label small">Nome *</label><input class="form-control" id="sr-name" maxlength="120" value="${esc((c && c.name) || '')}"></div>
          <div class="mb-2"><label class="form-label small">Explicação</label><input class="form-control" id="sr-desc" maxlength="500" value="${esc((c && c.description) || '')}"></div>
          <div class="mb-2"><label class="form-label small">O que acontece com o item que foi substituído</label>
            <select class="form-select" id="sr-efeito"><option value="">Nada (não pergunta qual item foi substituído)</option>
              ${Object.entries(SR_EFEITOS).map(([k, v]) => `<option value="${k}" ${c && c.efeito === k ? 'selected' : ''}>Pergunta qual item e marca como: ${v}</option>`).join('')}</select>
            <div class="form-text">Ex.: "Perda, furto ou roubo" → o item antigo fica Extraviado no inventário.</div></div>
          <div class="mb-2"><label class="form-label small">Ordem</label><input class="form-control" id="sr-order" type="number" value="${esc(String((c && c.sort_order) || 0))}"></div>
          <div class="form-check"><input class="form-check-input" type="checkbox" id="sr-active" ${!c || c.active ? 'checked' : ''}><label class="form-check-label small">Ativa</label></div>
          <div class="form-text">Uma razão chamada "Outro" obriga a pessoa a explicar na observação.</div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-primary" id="sr-save">Salvar</button></div>
      </div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m);
      m.addEventListener('hidden.bs.modal', () => m.remove());
      m.querySelector('#sr-save').onclick = async () => {
        const b = {
          name: m.querySelector('#sr-name').value.trim(),
          description: m.querySelector('#sr-desc').value.trim(),
          sort_order: parseInt(m.querySelector('#sr-order').value, 10) || 0,
          active: m.querySelector('#sr-active').checked,
          efeito: m.querySelector('#sr-efeito').value || null,
        };
        if (!b.name) { toast('Informe o nome.', 'warning'); return; }
        try {
          if (c) await API.patch('/stock-reasons/' + c.id, b); else await API.post('/stock-reasons', { ...b, profile_id: perfilSel });
          modal.hide(); toast('Salvo.', 'success'); render();
        } catch (e) { showError(e); }
      };
      modal.show();
    };
    body.querySelector('#btn-new-sr').onclick = () => open(null);
    body.querySelectorAll('.sr-edit').forEach((b) => b.addEventListener('click', () => open(lista.find((c) => String(c.id) === b.dataset.id))));
    body.querySelectorAll('.sr-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Desativar razão', body: 'As retiradas antigas mantêm o motivo registrado.', confirmText: 'Desativar', danger: true });
      if (!ok) return;
      try { await API.del('/stock-reasons/' + b.dataset.id); render(); } catch (e) { showError(e); }
    }));
  }

  async function renderCauses(body) {
    const causes = await API.get('/resolution-causes?all=true' + qsPerfil('&'));
    body.innerHTML = `
      <div class="alert alert-info small">
        <i class="bi bi-info-circle me-1"></i> Opções da pergunta <b>"Qual foi a causa?"</b> no formulário de encerramento do chamado.
        Só a equipe vê a causa. Use para relatórios (ex.: quantos chamados foram erro do usuário ou acidente).
      </div>
      <div class="d-flex justify-content-end mb-2">
        <button class="btn btn-primary btn-sm" id="btn-new-cause"><i class="bi bi-plus-lg"></i> Nova causa</button>
      </div>
      <div class="card panel-card"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
        <thead><tr><th>Ordem</th><th>Causa</th><th>Grupo</th><th>Status</th><th class="text-end">Ações</th></tr></thead>
        <tbody>${causes.map((c) => `
          <tr>
            <td class="text-muted">${c.sort_order}</td>
            <td><i class="bi ${iconeCausa(c.name)} rs-causa-ico me-1" style="--cz: ${corCausa(c.name)}" aria-hidden="true"></i><strong>${esc(c.name)}</strong><br><small class="text-muted">${esc(c.description || '')}</small></td>
            <td class="small">${esc((GRUPOS_CAUSA.find((g) => g.k === grupoDaCausa(c)) || {}).nome || '')}</td>
            <td>${c.active ? '<span class="tg tg-green">Ativa</span>' : '<span class="tg tg-gray">Inativa</span>'}</td>
            <td class="text-end">
              <button class="btn btn-sm btn-outline-primary cause-edit" data-id="${c.id}"><i class="bi bi-pencil"></i></button>
              ${c.active ? `<button class="btn btn-sm btn-outline-danger cause-del" data-id="${c.id}" title="Desativar"><i class="bi bi-slash-circle"></i></button>` : ''}
            </td>
          </tr>`).join('')}</tbody>
      </table></div></div>`;
    const open = (c) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6>${c ? 'Editar' : 'Nova'} causa</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="mb-2"><label class="form-label small">Nome *</label><input class="form-control" id="rc-name" value="${esc((c && c.name) || '')}"></div>
          <div class="mb-2"><label class="form-label small">Explicação</label><input class="form-control" id="rc-desc" value="${esc((c && c.description) || '')}"></div>
          <div class="mb-2"><label class="form-label small" for="rc-grupo">Grupo</label><select class="form-select" id="rc-grupo">${GRUPOS_CAUSA.map((g) => `<option value="${g.k}" ${(c ? grupoDaCausa(c) : 'outro') === g.k ? 'selected' : ''}>${g.nome}</option>`).join('')}</select>
            <div class="form-text">Não havia problema: só a causa é obrigatória ao fechar. Causado por uma pessoa: aparece “Quem causou?”.</div></div>
          <div class="mb-2"><label class="form-label small">Ordem</label><input class="form-control" id="rc-order" type="number" value="${esc(String((c && c.sort_order) || 0))}"></div>
          <div class="form-check"><input class="form-check-input" type="checkbox" id="rc-active" ${!c || c.active ? 'checked' : ''}><label class="form-check-label small">Ativa</label></div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-primary" id="rc-save">Salvar</button></div>
      </div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m);
      m.addEventListener('hidden.bs.modal', () => m.remove());
      m.querySelector('#rc-save').onclick = async () => {
        const b = {
          name: m.querySelector('#rc-name').value.trim(),
          description: m.querySelector('#rc-desc').value.trim(),
          sort_order: parseInt(m.querySelector('#rc-order').value, 10) || 0,
          active: m.querySelector('#rc-active').checked,
          grupo: m.querySelector('#rc-grupo').value,
        };
        if (!b.name) { toast('Informe o nome.', 'warning'); return; }
        try {
          if (c) await API.patch('/resolution-causes/' + c.id, b); else await API.post('/resolution-causes', { ...b, profile_id: perfilSel });
          modal.hide(); toast('Salvo.', 'success'); render();
        } catch (e) { showError(e); }
      };
      modal.show();
    };
    body.querySelector('#btn-new-cause').onclick = () => open(null);
    body.querySelectorAll('.cause-edit').forEach((b) => b.addEventListener('click', () => open(causes.find((c) => String(c.id) === b.dataset.id))));
    body.querySelectorAll('.cause-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Desativar causa', body: 'Chamados antigos mantêm o registro.', confirmText: 'Desativar', danger: true });
      if (!ok) return;
      try { await API.del('/resolution-causes/' + b.dataset.id); render(); } catch (e) { showError(e); }
    }));
  }

  function openImpactModal(l) {
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><h6>${l ? 'Editar' : 'Nova'} opção de urgência</h6>
        <button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        <div class="mb-2"><label class="form-label small">Nome *</label>
          <input class="form-control" id="i-name" value="${esc((l && l.name) || '')}"></div>
        <div class="mb-2"><label class="form-label small">Explicação para o usuário</label>
          <input class="form-control" id="i-desc" value="${esc((l && l.description) || '')}"></div>
        <div class="mb-2"><label class="form-label small">Exemplos</label>
          <input class="form-control" id="i-examples" value="${esc((l && l.examples) || '')}"></div>
        <div class="row">
          <div class="col-6 mb-2"><label class="form-label small">Prioridade interna</label>
            <select class="form-select" id="i-prio">
              ${[1, 2, 3, 4].map((p) => `<option value="${p}" ${l && l.priority === p ? 'selected' : ''}>${LABELS.priority[p]}</option>`).join('')}
            </select></div>
          <div class="col-6 mb-2"><label class="form-label small">Ordem</label>
            <input class="form-control" id="i-order" type="number" value="${esc(String((l && l.sort_order) || 0))}"></div>
        </div>
        <div class="form-check">
          <input class="form-check-input" type="checkbox" id="i-active" ${!l || l.active ? 'checked' : ''}>
          <label class="form-check-label small">Ativa</label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="i-save">Salvar</button>
      </div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    m.querySelector('#i-save').onclick = async () => {
      const body = {
        name: m.querySelector('#i-name').value.trim(),
        description: m.querySelector('#i-desc').value.trim(),
        examples: m.querySelector('#i-examples').value.trim(),
        priority: parseInt(m.querySelector('#i-prio').value, 10),
        sort_order: parseInt(m.querySelector('#i-order').value, 10) || 0,
        active: m.querySelector('#i-active').checked,
      };
      if (!body.name) { toast('Informe o nome.', 'warning'); return; }
      try {
        if (l) await API.patch('/impact-levels/' + l.id, body);
        else await API.post('/impact-levels', { ...body, profile_id: perfilSel });
        modal.hide();
        toast('Salvo.', 'success');
        render();
      } catch (e) { showError(e); }
    };
    modal.show();
  }

  try { await carregarPerfis(); } catch (e) { showError(e); }
  render();
};

// ---------------- Localizacoes (postos) ----------------
Views.adminLocations = async function adminLocations(el) {
  const u = currentUser();
  if (!Roles.canManageLocations(u)) {
    location.hash = '#/dashboard';
    toast('Seu perfil não pode gerenciar localizações.', 'warning');
    return;
  }
  const params = new URLSearchParams((location.hash.split('?')[1] || ''));
  let entityFilter = !Roles.isMaster(u) ? String(u.entity_id) : (params.get('entity_id') || '');
  const ents = (await API.get('/entities').catch(() => [])).filter((e) => Roles.isMaster(u) || String(e.id) === String(u.entity_id));
  const daEquipe = ['admin', 'moderator', 'technician'].includes(u.role); // o técnico responsável é escolha da ORCIM

  el.innerHTML = `
    <div class="card panel-card mb-3"><div class="card-body py-2 ds-filtros">
      <select class="form-select form-select-sm multi-empresa" id="l-entity" style="max-width:280px" ${!Roles.isMaster(u) ? 'disabled' : ''}>
        ${Roles.isMaster(u) ? '<option value="">Todas as empresas</option>' : ''}
        ${ents.map((e) => `<option value="${e.id}" ${String(e.id) === entityFilter ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}
      </select>
      <input class="form-control form-control-sm" id="l-busca" style="max-width:240px" placeholder="Buscar localização...">
      <select class="form-select form-select-sm" id="l-cnpj" style="max-width:190px" aria-label="Filtrar por CNPJ">
        <option value="">Com e sem CNPJ</option>
        <option value="com">Só os com CNPJ</option>
        <option value="sem">Só os sem CNPJ</option>
      </select>
      <label class="form-check-label small d-flex align-items-center gap-1 ms-1"><input class="form-check-input mt-0" type="checkbox" id="l-inativas"> Mostrar inativas</label>
      ${daEquipe ? '<button class="btn btn-outline-primary btn-sm ms-auto" id="btn-resp"><i class="bi bi-person-check"></i> Técnicos responsáveis</button>' : ''}
      <button class="btn btn-primary btn-sm ${daEquipe ? '' : 'ms-auto'}" id="btn-new-loc"><i class="bi bi-plus-lg"></i> Nova localização</button>
    </div></div>
    <div id="l-base"></div>
    <div id="l-body">${spinner()}</div>`;
  // a Base da ORCIM aparece em cima (é de onde saem as rotas); edita-se em Dados da empresa > Base da ORCIM
  API.get('/settings/base-orcim').then((b) => {
    const box = document.getElementById('l-base');
    if (!box) return;
    if (!b) {
      box.innerHTML = Roles.isMaster(u) ? `<div class="aviso-org mb-3"><i class="bi bi-house-gear"></i> Cadastre a <b>Base da ORCIM</b> (de onde saem as rotas) em <a href="#/admin/entities?aba=base">Dados da empresa › Base da ORCIM</a>.</div>` : '';
      return;
    }
    box.innerHTML = `<div class="card panel-card mb-3 base-orcim-linha"><div class="card-body py-2 d-flex align-items-center gap-3 flex-wrap">
      <span class="base-ico"><i class="bi bi-house-gear-fill"></i></span>
      <span class="flex-grow-1"><b>${esc(b.nome || 'Base da ORCIM')}</b> <span class="tg tg-teal">de onde saem as rotas</span>
        <small class="d-block text-muted">${esc([b.endereco, b.cidade].filter(Boolean).join(' · ') || 'sem endereço')} · ${Number(b.latitude).toFixed(5)}, ${Number(b.longitude).toFixed(5)}${b.telefone ? ` · ${esc(b.telefone)}` : ''}</small></span>
      <a class="btn btn-sm btn-outline-secondary" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q=${Number(b.latitude)},${Number(b.longitude)}"><i class="bi bi-map"></i> Mapa</a>
      ${Roles.isMaster(u) ? '<a class="btn btn-sm btn-outline-primary" href="#/admin/entities?aba=base"><i class="bi bi-pencil"></i> Editar</a>' : ''}
    </div></div>`;
  }).catch(() => {});

  // Localizações separadas por empresa: um bloco por empresa, com as localizações dela em linhas
  let todas = [];
  const linkMapa = (l) => (l.latitude != null && l.longitude != null
    ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(l.latitude)}&mlon=${encodeURIComponent(l.longitude)}#map=17/${encodeURIComponent(l.latitude)}/${encodeURIComponent(l.longitude)}` : null);
  // (09/12/2026) acordeão de cada local: os setores (contas ligadas ao local) e, em cada setor, as pessoas
  const locAbertos = new Set(); const setAbertos = new Set(); const pessoasCache = new Map();
  // (10/12/2026) os usuários da empresa, para vincular a um setor (carrega na primeira vez que precisa)
  let usuariosCache = null; let usuariosCarregando = false;
  const carregarUsuarios = () => {
    if (usuariosCache || usuariosCarregando || !(Roles.isMaster(u) || Roles.can(u, 'users.manage'))) return;
    usuariosCarregando = true;
    API.get('/users').then((l) => { usuariosCache = l || []; }).catch(() => { usuariosCache = []; }).finally(() => { usuariosCarregando = false; pintar(); });
  };
  const opcoesVincular = (l, s) => {
    if (!usuariosCache) return '<option value="">Carregando…</option>';
    const contasSetor = new Set(todas.flatMap((x) => (x.setores || []).map((y) => String(y.id))));
    const lista = usuariosCache.filter((x) => x.role === 'client' && x.active !== false && String(x.entity_id) === String(l.entity_id)
      && String(x.id) !== String(s.id) && !contasSetor.has(String(x.id)) && String(x.setor_id || '') !== String(s.id)
      && !(x.location_name && String(x.name || '').trim() === String(x.location_name).trim()))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return '<option value="">Escolha um usuário…</option>' + lista.map((x) => `<option value="${x.id}">${esc(x.name)} · ${Number(x.client_level) === 2 ? 'Gestor' : 'Usuário'} · ${esc(x.location_name || 'sem local')}${x.setor_nome ? ` · hoje em ${esc(x.setor_nome)}` : ''}</option>`).join('');
  };
  const podeUsuarios = Roles.isMaster(u) || Roles.can(u, 'users.manage');
  const painelSetores = (l) => `<div class="lsp" data-painel="${l.id}">
      <div class="lsp-topo"><span><i class="bi bi-diagram-3"></i> <b>Setores</b> de ${esc(l.name)}</span>
        ${podeUsuarios ? `<button type="button" class="btn btn-sm btn-outline-primary lsp-novo" data-loc="${l.id}"><i class="bi bi-plus-lg"></i> Novo setor</button>` : ''}</div>
      ${(l.setores || []).length ? l.setores.map((s) => {
        const ab = setAbertos.has(String(s.id)); const ps = pessoasCache.get(String(s.id));
        return `<div class="lsp-setor ${ab ? 'aberto' : ''}">
          <button type="button" class="lsp-cab" data-abre-setor="${s.id}" aria-expanded="${ab}"><i class="bi bi-chevron-right lsp-seta"></i><i class="bi bi-diagram-3-fill lsp-ico"></i><b>${esc(s.name)}</b><small>@${esc(s.username || '')}</small>
            <span class="tg tg-gray ms-auto" title="Pessoas do setor"><i class="bi bi-person"></i>${ps ? ps.length : (s.pessoas || 0)}</span></button>
          ${ab ? `<div class="lsp-corpo">${podeUsuarios ? `<div class="lsp-mover">
              <i class="bi bi-arrow-left-right"></i><span>Mover o setor para</span>
              <select class="form-select form-select-sm lsp-mover-loc" data-setor="${s.id}"><option value="">outro local…</option>${todas.filter((x) => x.active && String(x.entity_id) === String(l.entity_id) && String(x.id) !== String(l.id)).sort((a, b) => a.name.localeCompare(b.name)).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
              <label class="small"><input type="checkbox" class="lsp-mover-levar" data-setor="${s.id}" checked> levar as pessoas com login</label>
              <button type="button" class="btn btn-sm btn-outline-secondary lsp-mover-bt" data-setor="${s.id}">Mover</button></div>` : ''}${!ps ? '<small class="text-muted">Carregando…</small>' : `
            ${ps.length ? ps.map((p) => `<div class="lsp-pessoa"><i class="bi bi-person"></i><span class="lsp-nome">${esc(p.nome)}</span>
                ${p.user_id ? `<span class="tg ${Number(p.client_level) === 2 ? 'tg-violet' : 'tg-blue'}" title="Tem login próprio"><i class="bi bi-key"></i>${Number(p.client_level) === 2 ? 'Gestor' : 'Usuário'} · @${esc(p.username || '')}</span>`
                  : podeUsuarios ? `<button type="button" class="btn btn-sm btn-link lsp-acesso" data-setor="${s.id}" data-pid="${p.id}" data-loc="${l.id}"><i class="bi bi-key"></i> Dar acesso</button>`
                    : '<small class="text-muted">usa a conta do setor</small>'}
                <button type="button" class="sp-x lsp-tirar ms-auto" data-setor="${s.id}" data-pid="${p.id}" title="Tirar do setor${p.user_id ? ' (o login dela continua)' : ''}" aria-label="Tirar ${esc(p.nome)}"><i class="bi bi-x"></i></button></div>`).join('')
              : '<small class="text-muted d-block mb-1">Ninguém neste setor ainda.</small>'}
            <div class="input-group input-group-sm lsp-add"><input class="form-control lsp-input" data-setor="${s.id}" maxlength="120" placeholder="Nome da pessoa (ex.: Kelvyn)"><button type="button" class="btn btn-outline-primary lsp-incluir" data-setor="${s.id}"><i class="bi bi-plus-lg"></i> Incluir</button></div>
            ${podeUsuarios ? `<div class="input-group input-group-sm lsp-add lsp-vinc"><select class="form-select lsp-vinc-sel" data-setor="${s.id}">${opcoesVincular(l, s)}</select><button type="button" class="btn btn-outline-primary lsp-vinc-bt" data-setor="${s.id}" data-loc="${l.id}"><i class="bi bi-link-45deg"></i> Vincular</button></div>
              <label class="small d-block mt-1"><input type="checkbox" class="lsp-vinc-local" data-setor="${s.id}" checked> mudar a localização base da pessoa para ${esc(l.name)}</label>` : ''}
            <small class="text-muted d-block mt-1">Sem login, a pessoa usa a conta do setor. Com "Dar acesso", ganha login próprio; com "Vincular", entra quem já tem login.</small>`}</div>` : ''}
        </div>`;
      }).join('') : '<div class="small text-muted">Nenhum setor neste local ainda.</div>'}
    </div>`;
  // janela simples com campos (novo setor e dar acesso)
  const janela = ({ titulo, ajuda, campos, botao, salvar }) => {
    const md = document.createElement('div');
    md.className = 'modal fade'; md.tabIndex = -1;
    md.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title">${titulo}</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">${ajuda ? `<p class="small text-muted">${ajuda}</p>` : ''}<div class="row g-2">${campos.map((c) => `<div class="${c.col || 'col-12'}">
        <label class="form-label small mb-1" for="jm-${c.id}">${c.label}</label>
        ${c.opcoes ? `<select class="form-select" id="jm-${c.id}">${c.opcoes.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`
          : `<input class="form-control" id="jm-${c.id}" type="${c.type || 'text'}" value="${esc(c.value || '')}" placeholder="${esc(c.placeholder || '')}" ${c.readonly ? 'readonly' : ''} autocomplete="${c.type === 'password' ? 'new-password' : 'off'}">`}</div>`).join('')}</div></div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button><button type="button" class="btn btn-primary" id="jm-ok">${botao}</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const bm = new bootstrap.Modal(md);
    md.querySelector('#jm-ok').addEventListener('click', async () => {
      const v = Object.fromEntries(campos.map((c) => [c.id, md.querySelector(`#jm-${c.id}`).value.trim()]));
      const b = md.querySelector('#jm-ok'); b.disabled = true;
      try { if (await salvar(v) !== false) bm.hide(); } catch (e) { showError(e); } finally { b.disabled = false; }
    });
    md.addEventListener('hidden.bs.modal', () => md.remove());
    bm.show();
  };
  const camposLogin = () => [
    { id: 'username', label: 'Usuário (login) *', col: 'col-sm-6', placeholder: 'ex.: escritoriopalhaseca' },
    { id: 'password', label: 'Senha *', type: 'password', col: 'col-sm-6', placeholder: 'mínimo 6 caracteres' },
    { id: 'email', label: `E-mail ${Roles.isMaster(u) ? '(opcional)' : '*'}`, col: 'col-sm-6' },
    { id: 'phone', label: `WhatsApp ${Roles.isMaster(u) ? '(opcional)' : '*'}`, col: 'col-sm-6', placeholder: '(31) 98765-4321' },
  ];
  const novoSetor = (l) => janela({
    titulo: `<i class="bi bi-diagram-3"></i> Novo setor em ${esc(l.name)}`,
    ajuda: 'A conta do setor fica ligada a este local. Várias pessoas podem usar o mesmo login do setor; o nome de cada uma fica em Pessoas do setor.',
    campos: [{ id: 'name', label: 'Nome do setor *', placeholder: 'ex.: Escritório Central, Segurança do trabalho' }, ...camposLogin()],
    botao: 'Criar setor',
    salvar: async (v) => {
      if (!v.name) { toast('Escreva o nome do setor.', 'warning'); return false; }
      if (v.name.toLowerCase() === String(l.name).trim().toLowerCase()) { toast('Use o nome do setor (ex.: Escritório Central), não o do local.', 'warning'); return false; }
      await API.post('/users', { name: v.name, username: v.username, password: v.password, email: v.email || undefined, phone: v.phone ? v.phone.replace(/\D/g, '') : undefined,
        role: 'client', client_level: 1, entity_id: l.entity_id, location_id: l.id, locais_alcance: 'um', conta_setor: true });
      toast(`Setor ${v.name} criado em ${l.name}.`, 'success');
      locAbertos.add(String(l.id)); load();
      return true;
    },
  });
  const darAcesso = (sid, pid, l) => {
    const p = (pessoasCache.get(String(sid)) || []).find((x) => String(x.id) === String(pid));
    if (!p) return;
    janela({
      titulo: `<i class="bi bi-key"></i> Login próprio para ${esc(p.nome)}`,
      ajuda: `A pessoa continua no setor e ganha login próprio. Gestor vê os chamados${Inv.ligado() ? ' e o inventário' : ''} da empresa; Usuário vê os próprios.`,
      campos: [{ id: 'nome', label: 'Pessoa', value: p.nome, readonly: true, col: 'col-sm-6' },
        { id: 'nivel', label: 'Acesso *', col: 'col-sm-6', opcoes: [['1', 'Usuário'], ['2', 'Gestor']] }, ...camposLogin()],
      botao: 'Criar login',
      salvar: async (v) => {
        const r = await API.post('/users', { name: p.nome, username: v.username, password: v.password, email: v.email || undefined, phone: v.phone ? v.phone.replace(/\D/g, '') : undefined,
          role: 'client', client_level: Number(v.nivel) === 2 ? 2 : 1, entity_id: l.entity_id, location_id: l.id, locais_alcance: 'um' });
        const rr = await API.patch(`/users/${sid}/pessoas/${pid}`, { user_id: r.user.id });
        pessoasCache.set(String(sid), rr.pessoas || []); pintar();
        toast(`${p.nome} agora tem login (${Number(v.nivel) === 2 ? 'Gestor' : 'Usuário'}).`, 'success');
        return true;
      },
    });
  };
  const atualizarContagem = (sid) => { todas.forEach((l) => (l.setores || []).forEach((s) => { if (String(s.id) === String(sid)) s.pessoas = (pessoasCache.get(String(sid)) || []).length; })); };
  const incluirPessoa = async (sid) => {
    const inp = document.querySelector(`.lsp-input[data-setor="${sid}"]`); const nome = (inp && inp.value.trim()) || '';
    if (nome.length < 2) { inp?.focus(); return; }
    try { const r = await API.post(`/users/${sid}/pessoas`, { nome }); pessoasCache.set(String(sid), r.pessoas || []); atualizarContagem(sid); pintar(); document.querySelector(`.lsp-input[data-setor="${sid}"]`)?.focus(); } catch (e) { showError(e); }
  };
  // (09/12/2026) sem local: sem endereço e sem as coordenadas do mapa
  const semLocal = (l) => ![l.address, l.cep, l.city].some(Boolean) && (l.latitude == null || l.longitude == null);
  const pintar = () => {
    const busca = (document.getElementById('l-busca').value || '').trim().toLowerCase();
    const inativas = document.getElementById('l-inativas').checked;
    // (09/12/2026) filtro por CNPJ; a busca acha também pelo CNPJ e pelo nome dos setores
    const fCnpj = document.getElementById('l-cnpj').value;
    const soDig = (v) => String(v || '').replace(/[^0-9a-z]/gi, '').toLowerCase();
    const lista = todas.filter((l) => (inativas || l.active)
      && (!fCnpj || (fCnpj === 'com' ? !!l.cnpj : !l.cnpj))
      && (!busca || [l.name, l.cep, l.address, l.city, ...(l.setores || []).map((s) => s.name)].some((v) => String(v || '').toLowerCase().includes(busca))
        || (soDig(busca).length >= 3 && soDig(l.cnpj).includes(soDig(busca)))));
    const porEmpresa = new Map();
    // empresas sem localização também aparecem (para criar a primeira), quando não há busca
    // (empresas desativadas só aparecem com "Mostrar inativas")
    ents.filter((e) => (!entityFilter || String(e.id) === String(entityFilter)) && (inativas || e.active !== false))
      .forEach((e) => { if (!busca && !fCnpj) porEmpresa.set(String(e.id), { e, locs: [] }); });
    const inativasDe = (id) => todas.filter((l) => String(l.entity_id) === String(id) && !l.active).length;
    lista.forEach((l) => {
      const k = String(l.entity_id);
      if (!porEmpresa.has(k)) porEmpresa.set(k, { e: ents.find((x) => String(x.id) === k) || { id: l.entity_id, name: l.entity_name, logo: l.entity_logo }, locs: [] });
      porEmpresa.get(k).locs.push(l);
    });
    const blocos = [...porEmpresa.values()];
    document.getElementById('l-body').innerHTML = blocos.map(({ e, locs }) => `
      <div class="card panel-card mb-3 loc-emp">
        <div class="loc-emp-head">
          ${e.logo ? `<img src="${esc(e.logo)}" class="loc-emp-logo" alt="">` : '<span class="loc-emp-ico"><i class="bi bi-building"></i></span>'}
          <div class="flex-grow-1 min-w-0">
            <div class="loc-emp-nome">${esc(e.name)}</div>
            <div class="small text-muted">${locs.length} localização(ões)${locs.length ? ` · <b>${locs.filter((l) => l.cnpj).length}</b> com CNPJ · ${daEquipe ? `<b>${locs.filter((l) => l.tecnico?.ativo).length}</b> com técnico responsável · ` : ''}${locs.reduce((s, l) => s + (l.setores || []).length, 0)} conta(s) de setor · ${locs.reduce((s, l) => s + (l.open_tickets || 0), 0)} chamado(s) aberto(s)` : ''}</div>
          </div>
          <button class="btn btn-sm btn-outline-primary l-nova" data-ent="${e.id}"><i class="bi bi-plus-lg"></i> Localização</button>
        </div>
        ${locs.length ? `<div class="loc-lista">${locs.map((l) => `
          <div class="loc-item ${l.active ? '' : 'inativa'}">
            ${!l.cnpj && semLocal(l) ? '<i class="bi bi-x-circle-fill loc-pin text-danger" title="Sem CNPJ e sem local (endereço ou mapa)" aria-label="Sem CNPJ e sem local"></i>' : '<i class="bi bi-geo-alt-fill loc-pin"></i>'}
            <div class="loc-info">
              <div><b>${esc(l.name)}</b>${l.active ? '' : ' <span class="tg tg-gray">Inativa</span>'}</div>
              ${[l.address, l.cep, l.city].some(Boolean) ? `<div class="small text-muted">${esc([l.address, l.cep ? `CEP ${l.cep}` : '', [l.city, l.state].filter(Boolean).join('/')].filter(Boolean).join(' · '))}</div>` : '<div class="small text-danger"><i class="bi bi-x-lg"></i> sem endereço</div>'}
              ${l.cnpj ? `<div class="small text-muted loc-cnpj"><i class="bi bi-building"></i> CNPJ ${esc(fmtCnpj(l.cnpj))}</div>` : ''}
              ${(l.setores || []).length ? `<div class="small loc-setores" title="Contas do perfil Usuário com este local no cadastro (fora a conta do próprio posto)"><i class="bi bi-diagram-3"></i> <b>${l.setores.length} ${l.setores.length === 1 ? 'setor' : 'setores'}:</b> ${l.setores.map((s) => `${esc(s.name)}${s.pessoas ? ` <small class="text-muted">(${s.pessoas} ${s.pessoas === 1 ? 'pessoa' : 'pessoas'})</small>` : ''}`).join(', ')}</div>` : ''}
            </div>
            <div class="loc-tags">
              ${l.tecnico ? `<span class="tg ${l.tecnico.ativo ? 'tg-blue' : 'tg-red'}" title="Técnico responsável: recebe os chamados abertos aqui"><i class="bi bi-person-check"></i>${esc(l.tecnico.name)}${l.tecnico.ativo ? '' : ' (desativado)'}</span>` : ''}
              ${linkMapa(l) ? `<a class="tg tg-blue" href="${linkMapa(l)}" target="_blank" rel="noopener noreferrer" title="${esc(`${l.latitude}, ${l.longitude}`)}"><i class="bi bi-map"></i>mapa</a>` : '<span class="tg tg-red" title="Sem latitude/longitude"><i class="bi bi-map"></i>sem mapa</span>'}
              ${l.posto_username ? `<span class="tg tg-teal" title="Acesso do posto"><i class="bi bi-shop"></i>@${esc(l.posto_username)}</span>` : ''}
              ${l.cnpj ? '<span class="tg tg-green" title="Tem CNPJ cadastrado"><i class="bi bi-patch-check"></i>CNPJ</span>' : '<span class="tg tg-red" title="Sem CNPJ cadastrado"><i class="bi bi-patch-check"></i>sem CNPJ</span>'}
              ${Number(l.users_count) ? `<span class="tg tg-gray" title="Usuários ligados"><i class="bi bi-people"></i>${l.users_count}</span>` : ''}
              ${Number(l.open_tickets) ? `<span class="tg tg-amber" title="Chamados abertos"><i class="bi bi-journal-text"></i>${l.open_tickets}</span>` : ''}
            </div>
            <div class="loc-acoes">
              <button type="button" class="btn btn-sm btn-outline-secondary l-set ${locAbertos.has(String(l.id)) ? 'active' : ''}" data-id="${l.id}" aria-expanded="${locAbertos.has(String(l.id))}" title="Setores e pessoas deste local"><i class="bi bi-diagram-3"></i>${(l.setores || []).length ? ` ${(l.setores || []).length}` : ''} <i class="bi bi-chevron-down l-set-seta"></i></button>
              <button class="btn btn-sm btn-outline-primary l-edit" data-id="${l.id}" title="Editar"><i class="bi bi-pencil"></i></button>
              ${l.active ? `<button class="btn btn-sm btn-outline-danger l-off" data-id="${l.id}" title="Desativar"><i class="bi bi-slash-circle"></i></button>` : ''}
            </div>
          </div>${locAbertos.has(String(l.id)) ? painelSetores(l) : ''}`).join('')}</div>` : `<div class="loc-vazio">${inativasDe(e.id)
    ? `Nenhuma localização ativa (${inativasDe(e.id)} desativada${inativasDe(e.id) > 1 ? 's' : ''}). <a href="#" class="l-ver-inativas">Mostrar</a>`
    : 'Nenhuma localização nesta empresa ainda.'}</div>`}
      </div>`).join('') || emptyState('Nenhuma localização encontrada', busca ? 'Tente outra busca.' : 'Cadastre a primeira localização.', 'bi-geo-alt');
    document.querySelectorAll('.l-edit').forEach((b) => b.addEventListener('click', () => openModal(todas.find((x) => String(x.id) === b.dataset.id))));
    document.querySelectorAll('.l-nova').forEach((b) => b.addEventListener('click', () => openModal(null, b.dataset.ent)));
    document.querySelectorAll('.l-ver-inativas').forEach((a) => a.addEventListener('click', (ev) => {
      ev.preventDefault();
      document.getElementById('l-inativas').checked = true;
      pintar();
    }));
    document.querySelectorAll('.l-off').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Desativar localização', body: 'Ela deixa de aparecer para novos chamados. O histórico é mantido.', confirmText: 'Desativar', danger: true });
      if (!ok) return;
      try { await API.del('/locations/' + b.dataset.id); toast('Localização desativada.', 'warning'); load(); } catch (e) { showError(e); }
    }));
  };

  const load = async () => {
    const q = entityFilter ? `?entity_id=${entityFilter}` : '';
    try {
      todas = await API.get('/locations' + q);
      pintar();
    } catch (e) { showError(e); }
  };

  document.getElementById('l-entity').addEventListener('change', (ev) => { entityFilter = ev.target.value; load(); });
  document.getElementById('l-busca').addEventListener('input', pintar);
  document.getElementById('l-inativas').addEventListener('change', pintar);
  document.getElementById('l-cnpj').addEventListener('change', pintar);
  const lBody = document.getElementById('l-body');
  lBody.addEventListener('click', async (ev) => {
    const t = ev.target;
    const bs = t.closest('.l-set');
    if (bs) { const id = String(bs.dataset.id); if (locAbertos.has(id)) locAbertos.delete(id); else locAbertos.add(id); pintar(); return; }
    const cab = t.closest('[data-abre-setor]');
    if (cab) {
      const sid = String(cab.dataset.abreSetor);
      if (setAbertos.has(sid)) setAbertos.delete(sid);
      else {
        setAbertos.add(sid);
        carregarUsuarios();
        if (!pessoasCache.has(sid)) API.get(`/users/${sid}/pessoas`).then((r) => { pessoasCache.set(sid, r.pessoas || []); atualizarContagem(sid); pintar(); }).catch(() => { pessoasCache.set(sid, []); pintar(); });
      }
      pintar(); return;
    }
    const nv = t.closest('.lsp-novo'); if (nv) { novoSetor(todas.find((x) => String(x.id) === nv.dataset.loc)); return; }
    // (10/12/2026) vincular um usuário que já existe
    const vb = t.closest('.lsp-vinc-bt');
    if (vb) {
      const sid = vb.dataset.setor; const sel = document.querySelector(`.lsp-vinc-sel[data-setor="${sid}"]`);
      if (!sel || !sel.value) { sel?.focus(); return; }
      const mudar = !!document.querySelector(`.lsp-vinc-local[data-setor="${sid}"]`)?.checked;
      try {
        const r = await API.post(`/users/${sid}/pessoas`, { user_id: Number(sel.value), mudar_local: mudar });
        pessoasCache.set(String(sid), r.pessoas || []); atualizarContagem(sid); usuariosCache = null; carregarUsuarios();
        toast('Usuário vinculado ao setor.', 'success'); pintar();
      } catch (e) { showError(e); }
      return;
    }
    // (10/12/2026) mover o setor para outro local
    const mb = t.closest('.lsp-mover-bt');
    if (mb) {
      const sid = mb.dataset.setor; const sel = document.querySelector(`.lsp-mover-loc[data-setor="${sid}"]`);
      if (!sel || !sel.value) { sel?.focus(); return; }
      const levar = !!document.querySelector(`.lsp-mover-levar[data-setor="${sid}"]`)?.checked;
      const destino = sel.selectedOptions[0].textContent;
      const okM = await confirmDialog({ title: 'Mover o setor', body: `O setor vai para <b>${esc(destino)}</b>${levar ? ', com as pessoas que têm login' : ''}. Os chamados e os itens dele continuam como estão.`, confirmText: 'Mover' });
      if (!okM) return;
      try {
        const r = await API.post(`/users/${sid}/mover`, { location_id: Number(sel.value), levar_pessoas: levar });
        locAbertos.add(String(sel.value)); usuariosCache = null;
        toast(`Setor movido para ${r.local}${r.levadas ? ` (${r.levadas} pessoa(s) com login junto)` : ''}.`, 'success'); load();
      } catch (e) { showError(e); }
      return;
    }
    const inc = t.closest('.lsp-incluir'); if (inc) { incluirPessoa(inc.dataset.setor); return; }
    const ac = t.closest('.lsp-acesso'); if (ac) { darAcesso(ac.dataset.setor, ac.dataset.pid, todas.find((x) => String(x.id) === ac.dataset.loc)); return; }
    const tr = t.closest('.lsp-tirar');
    if (tr) {
      try { const r = await API.del(`/users/${tr.dataset.setor}/pessoas/${tr.dataset.pid}`); pessoasCache.set(String(tr.dataset.setor), r.pessoas || []); atualizarContagem(tr.dataset.setor); pintar(); } catch (e) { showError(e); }
    }
  });
  lBody.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.classList.contains('lsp-input')) { ev.preventDefault(); incluirPessoa(ev.target.dataset.setor); } });
  document.getElementById('btn-new-loc').onclick = () => openModal(null);
  // (22/12/2026) técnico responsável: um por local, ou vários de uma vez na janela
  let tecnicos = null;
  const lerTecnicos = async () => { tecnicos = tecnicos || await API.get('/locations/tecnicos').catch(() => null); return tecnicos || []; };
  const opcoesTec = (atual) => `<option value="">Sem responsável</option>${(tecnicos || []).map((x) => `<option value="${x.id}" ${String(x.id) === String(atual || '') ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}`;
  const tecDe = (l) => (l && l.tecnico && l.tecnico.ativo ? String(l.tecnico.id) : '');
  if (daEquipe) document.getElementById('btn-resp').onclick = async () => {
    await lerTecnicos();
    if (!tecnicos) { toast('Não foi possível carregar a equipe. Tente de novo.', 'danger'); return; }
    const locs = todas.filter((l) => l.active);
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog modal-md modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h6>Técnicos responsáveis</h6><button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <p class="small mb-3">O chamado aberto no local já nasce com o técnico responsável, e o aviso vai direto para ele. Sem responsável, continua indo para a equipe toda.</p>
        <div class="resp-todos"><label class="form-label small mb-0" for="resp-massa">Pôr nos que estão sem responsável</label>
          <select class="form-select form-select-sm" id="resp-massa">${opcoesTec('').replace('Sem responsável', 'Escolha o técnico')}</select>
          <button type="button" class="btn btn-sm btn-outline-primary" id="resp-aplica">Aplicar</button></div>
        <div class="resp-lista">${locs.map((l) => `<label class="resp-item"><span>${esc(l.name)}${ents.length > 1 ? `<small>${esc(l.entity_name || '')}</small>` : ''}</span>
          <select class="form-select form-select-sm" data-loc="${l.id}" data-era="${tecDe(l)}">${opcoesTec(tecDe(l))}</select></label>`).join('') || '<p class="small text-muted mb-0">Nenhum local ativo.</p>'}</div>
      </div>
      <div class="modal-footer"><span class="small text-muted me-auto" id="resp-conta" aria-live="polite"></span>
        <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-primary" id="resp-salvar" disabled>Salvar</button></div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    const sels = [...m.querySelectorAll('[data-loc]')];
    const mudados = () => sels.filter((s) => s.value !== s.dataset.era);
    const conta = () => {
      const n = mudados().length; const sem = sels.filter((s) => !s.value).length;
      m.querySelector('#resp-conta').textContent = `${sem ? `${sem} sem responsável` : 'Todos com responsável'}${n ? ` · ${n} ${n === 1 ? 'mudança' : 'mudanças'}` : ''}`;
      m.querySelector('#resp-salvar').disabled = !n;
      sels.forEach((s) => s.closest('.resp-item').classList.toggle('mudou', s.value !== s.dataset.era));
    };
    sels.forEach((s) => s.addEventListener('change', conta));
    m.querySelector('#resp-aplica').onclick = () => {
      const v = m.querySelector('#resp-massa').value;
      if (!v) { m.querySelector('#resp-massa').focus(); return; }
      sels.filter((s) => !s.value).forEach((s) => { s.value = v; }); conta();
    };
    m.querySelector('#resp-salvar').onclick = async (ev) => {
      const itens = mudados().map((s) => ({ id: s.dataset.loc, tecnico_id: s.value || null }));
      ev.target.disabled = true;
      try {
        await API.put('/locations/responsaveis', { itens });
        modal.hide(); toast(`${itens.length} ${itens.length === 1 ? 'local atualizado' : 'locais atualizados'}.`, 'success'); load();
      } catch (e) { ev.target.disabled = false; showError(e); }
    };
    conta(); modal.show();
  };

  function openModal(l, entPre) {
    const m = document.createElement('div');
    m.className = 'modal fade';
    const defaultEnt = l ? l.entity_id : (entPre || entityFilter || (ents[0] && ents[0].id));
    m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><h6>${l ? 'Editar localização' : 'Nova localização'}</h6>
        <button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        <div class="mb-2 multi-empresa"><label class="form-label small">Empresa *</label>
          <select class="form-select" id="lm-entity" ${l || !Roles.isMaster(u) ? 'disabled' : ''}>
            ${ents.map((e) => `<option value="${e.id}" ${String(e.id) === String(defaultEnt) ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}
          </select></div>
        <div class="row">
          <div class="col-12 mb-2"><label class="form-label small">Nome *</label>
            <input class="form-control" id="lm-name" value="${esc((l && l.name) || '')}" placeholder="Ex.: Posto X"></div>
        </div>
        <div class="row">
          <div class="col-12 mb-2"><label class="form-label small">CNPJ <span class="text-muted fw-normal">(obrigatório para o local receber chamados do SGO; um CNPJ só pode estar em um local)</span></label>
            <input class="form-control" id="lm-cnpj" maxlength="18" placeholder="00.000.000/0000-00" value="${esc(fmtCnpj((l && l.cnpj) || ''))}" autocomplete="off"></div>
        </div>
        <div class="row">
          <div class="col-4 mb-2"><label class="form-label small">CEP</label>
            <input class="form-control" id="lm-cep" inputmode="numeric" maxlength="9" placeholder="00000-000" value="${esc((l && l.cep) || '')}"></div>
          <div class="col-8 mb-2"><label class="form-label small">Endereço</label>
            <input class="form-control" id="lm-address" value="${esc((l && l.address) || '')}" placeholder="Rua, número, bairro"></div>
        </div>
        <div class="row">
          <div class="col-8 mb-2"><label class="form-label small">Cidade</label>
            <input class="form-control" id="lm-city" value="${esc((l && l.city) || '')}"></div>
          <div class="col-4 mb-2"><label class="form-label small">UF</label>
            <input class="form-control" id="lm-state" maxlength="2" value="${esc((l && l.state) || '')}"></div>
        </div>
        ${daEquipe ? `<div class="mb-2"><label class="form-label small" for="lm-tec">Técnico responsável</label>
          <select class="form-select" id="lm-tec"><option value="${tecDe(l)}">${esc(tecDe(l) ? l.tecnico.name : 'Sem responsável')}</option></select>
          <div class="form-text">Os chamados abertos neste local já nascem com ele.</div></div>` : ''}
        <div class="row">
          <div class="col-6 mb-1"><label class="form-label small">Latitude</label>
            <input class="form-control" id="lm-lat" inputmode="decimal" value="${esc(l && l.latitude != null ? String(l.latitude) : '')}" placeholder="-23.550520"></div>
          <div class="col-6 mb-1"><label class="form-label small">Longitude</label>
            <input class="form-control" id="lm-lng" inputmode="decimal" value="${esc(l && l.longitude != null ? String(l.longitude) : '')}" placeholder="-46.633308"></div>
        </div>
        <div class="form-text mb-2">Dica: no Google Maps, clique com o botão direito no local e clique nos números que aparecem
          (ex.: <i>-23.5505, -46.6333</i>). Pode colar os dois juntos no campo Latitude.
          <a href="#" id="lm-ver-mapa" class="ms-1">Ver no mapa</a></div>
        <div class="form-check">
          <input class="form-check-input" type="checkbox" id="lm-active" ${!l || l.active ? 'checked' : ''}>
          <label class="form-check-label small">Ativa</label>
        </div>
        <hr>
        <div class="mb-1 fw-semibold small"><i class="bi bi-person-badge me-1"></i>Acesso do posto</div>
        ${l && l.posto_username ? `<div class="small text-muted">Este posto já entra no sistema como <b>@${esc(l.posto_username)}</b>.
          Para trocar a senha, use <a href="#/admin/users">Usuários</a>.</div>` : `
        <div class="form-check mb-2">
          <input class="form-check-input" type="checkbox" id="lm-acesso" ${l ? '' : 'checked'}>
          <label class="form-check-label small" for="lm-acesso">Criar um usuário para o próprio posto abrir chamados</label>
        </div>
        <div class="row" id="lm-acesso-box">
          <div class="col-6 mb-2"><label class="form-label small">Usuário de acesso *</label>
            <input class="form-control" id="lm-user" autocomplete="off" placeholder="ex.: palhaseca"></div>
          <div class="col-6 mb-2"><label class="form-label small">Senha * (mín. 6)</label>
            <input class="form-control" id="lm-pass" type="password" autocomplete="new-password"></div>
        </div>`}
        <div class="form-text">
          Pessoas (gestor, TI) se ligam a uma localização em <a href="#/admin/users">Usuários</a>.</div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="lm-save">Salvar</button>
      </div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    const tecSel = m.querySelector('#lm-tec');
    if (tecSel) lerTecnicos().then((x) => { if (x.length) tecSel.innerHTML = opcoesTec(tecDe(l)); });
    // sugere o usuário do posto a partir do nome (ex.: "Posto Palha Seca" -> "palhaseca")
    const sugerir = () => {
      const uIn = m.querySelector('#lm-user');
      if (!uIn || uIn.dataset.mexido) return;
      uIn.value = m.querySelector('#lm-name').value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/^posto\s+/, '').replace(/[^a-z0-9]/g, '');
    };
    m.querySelector('#lm-name').addEventListener('input', sugerir);
    const uInput = m.querySelector('#lm-user');
    if (uInput) uInput.addEventListener('input', () => { uInput.dataset.mexido = '1'; });
    const acesso = m.querySelector('#lm-acesso');
    const syncAcesso = () => { if (acesso) m.querySelector('#lm-acesso-box').style.display = acesso.checked ? '' : 'none'; };
    if (acesso) acesso.addEventListener('change', syncAcesso);
    syncAcesso();
    // CNPJ: põe a pontuação sozinho (00.000.000/0000-00; aceita o CNPJ com letras)
    const cnpjIn = m.querySelector('#lm-cnpj');
    cnpjIn.addEventListener('input', () => { cnpjIn.value = fmtCnpj(cnpjIn.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14)); });
    // CEP: coloca o traço sozinho (00000-000)
    const cepIn = m.querySelector('#lm-cep');
    cepIn.addEventListener('input', () => {
      const d = cepIn.value.replace(/\D/g, '').slice(0, 8);
      cepIn.value = d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
    });
    // colar "-23.5505, -46.6333" (copiado do Google Maps) no campo Latitude separa os dois
    const latIn = m.querySelector('#lm-lat'); const lngIn = m.querySelector('#lm-lng');
    latIn.addEventListener('input', () => {
      const par = latIn.value.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*[,;]?\s+(-?\d+(?:[.,]\d+)?)\s*$/);
      if (par) { latIn.value = par[1].replace(',', '.'); lngIn.value = par[2].replace(',', '.'); }
    });
    m.querySelector('#lm-ver-mapa').addEventListener('click', (ev) => {
      ev.preventDefault();
      const la = latIn.value.trim().replace(',', '.'); const lo = lngIn.value.trim().replace(',', '.');
      if (!la || !lo) { toast('Preencha a latitude e a longitude primeiro.', 'warning'); return; }
      window.open(`https://www.openstreetmap.org/?mlat=${encodeURIComponent(la)}&mlon=${encodeURIComponent(lo)}#map=17/${encodeURIComponent(la)}/${encodeURIComponent(lo)}`, '_blank', 'noopener');
    });
    m.querySelector('#lm-save').onclick = async () => {
      const body = {
        name: m.querySelector('#lm-name').value.trim(),
        cep: m.querySelector('#lm-cep').value.trim(),
        cnpj: m.querySelector('#lm-cnpj').value.trim(),
        address: m.querySelector('#lm-address').value.trim(),
        city: m.querySelector('#lm-city').value.trim(),
        state: m.querySelector('#lm-state').value.trim().toUpperCase(),
        latitude: latIn.value.trim(),
        longitude: lngIn.value.trim(),
        active: m.querySelector('#lm-active').checked,
      };
      if (!body.name) { toast('Informe o nome.', 'warning'); return; }
      if (body.cep && body.cep.replace(/\D/g, '').length !== 8) { toast('CEP inválido: use 8 números (ex.: 30516-120).', 'warning'); return; }
      if (body.cnpj && body.cnpj.replace(/[^0-9A-Za-z]/g, '').length !== 14) { toast('CNPJ inválido: use os 14 caracteres (ex.: 11.222.333/0001-81).', 'warning'); return; }
      if (acesso && acesso.checked) {
        const username = m.querySelector('#lm-user').value.trim();
        const password = m.querySelector('#lm-pass').value;
        if (!username || password.length < 6) { toast('Informe o usuário e uma senha de ao menos 6 caracteres para o posto.', 'warning'); return; }
        body.posto_user = { username, password };
      }
      try {
        const salvo = l ? await API.patch('/locations/' + l.id, body)
          : await API.post('/locations', { ...body, entity_id: parseInt(m.querySelector('#lm-entity').value, 10) });
        if (tecSel && tecSel.value !== tecDe(l)) await API.put('/locations/responsaveis', { itens: [{ id: salvo.id, tecnico_id: tecSel.value || null }] });
        modal.hide();
        toast('Localização salva.', 'success');
        load();
      } catch (e) { showError(e); }
    };
    modal.show();
  }

  await load();
};

// ---------------- Configuracoes ----------------
Views.adminSettings = async function adminSettings(el) {
  if (!(await guardRole('admin'))) return;
  el.innerHTML = spinner();
  const s = await API.get('/settings').catch((e) => { showError(e); return {}; });

  el.innerHTML = `
    <div class="row g-3" style="max-width:1060px">
      <div class="col-lg-6">
        <div class="card panel-card mb-3">
          <div class="card-header"><i class="bi bi-palette me-1"></i> Identidade visual</div>
          <div class="card-body">
            <div class="mb-3">
              <label class="form-label small">Nome do sistema</label>
              <input class="form-control" id="s-appname" value="${esc(s['app.name'] || '')}">
            </div>
            <div class="row">
              <div class="col-6 mb-2">
                <label class="form-label small">Logo (tela de login)</label>
                <div class="upload-box" id="upload-logo">
                  ${s['app.logo'] ? `<img src="${esc(s['app.logo'])}" alt="logo">` : '<i class="bi bi-image"></i><span>Enviar logo</span>'}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
                </div>
                <div class="form-text">PNG/JPG/WEBP/SVG · até 5MB</div>
              </div>
              <div class="col-6 mb-2">
                <label class="form-label small">Fundo (tela de login)</label>
                <div class="upload-box bg-box" id="upload-bg">
                  ${s['app.background'] ? `<img src="${esc(s['app.background'])}" alt="fundo">` : '<i class="bi bi-image"></i><span>Enviar imagem</span>'}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
                </div>
                <div class="form-text">Recomendado 1920×1080</div>
              </div>
            </div>
          </div>
        </div>

        <div class="card panel-card">
          <div class="card-header"><i class="bi bi-bell me-1"></i> Notificações</div>
          <div class="card-body">
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-notify-email" ${s['app.notify_email'] ? 'checked' : ''}><label class="form-check-label">Enviar notificações por e-mail</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-notify-wa" ${s['app.notify_whatsapp'] ? 'checked' : ''}><label class="form-check-label">Enviar notificações por WhatsApp</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-notify-techs" ${s['app.notify_techs_new'] ? 'checked' : ''}><label class="form-check-label">Notificar equipe técnica sobre novos chamados</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-notify-clients" ${s['app.notify_clients'] ? 'checked' : ''}><label class="form-check-label">Notificar clientes sobre movimentações</label></div>
            <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" id="s-approval" ${s['app.approval_on_solve'] ? 'checked' : ''}><label class="form-check-label">Exigir aprovação do cliente ao resolver (fluxo GLPI)</label></div>
            <div class="form-check form-switch mb-3 ${Inv.ligado() ? '' : 'd-none'}"><input class="form-check-input" type="checkbox" id="s-manut-abre" ${s['manutencao.abrir_chamado'] !== false ? 'checked' : ''}><label class="form-check-label" for="s-manut-abre">Abrir o chamado sozinho quando uma manutenção programada vencer</label></div>
            <div class="mb-2"><label class="form-label small">E-mail do administrador (contato)</label>
              <input class="form-control" id="s-adminmail" value="${esc(s['app.admin_email'] || '')}"></div>
            <div class="alert alert-light border small mb-0">
              <i class="bi bi-gear me-1"></i> Configure o SMTP no arquivo <code>.env</code>. Para WhatsApp, escaneie o QR code no card abaixo.
            </div>
          </div>
        </div>

        <div class="card panel-card">
          <div class="card-header"><i class="bi bi-whatsapp me-1"></i> WhatsApp (conexão local)</div>
          <div class="card-body">
            <div id="wa-status-line" class="mb-2"></div>
            <div id="wa-qr-area" class="text-center mb-2"></div>
            <div id="wa-info" class="small text-muted"></div>
            <div class="d-flex gap-2 mt-2">
              <button class="btn btn-sm btn-outline-secondary" id="btn-wa-refresh"><i class="bi bi-arrow-clockwise"></i> Atualizar</button>
              <button class="btn btn-sm btn-outline-secondary d-none" id="btn-wa-reconnect"><i class="bi bi-plug"></i> Conectar WhatsApp</button>
              <button class="btn btn-sm btn-outline-danger d-none" id="btn-wa-disconnect"><i class="bi bi-box-arrow-left"></i> Desconectar</button>
            </div>
          </div>
        </div>

        <div class="card panel-card">
          <div class="card-header d-flex justify-content-between align-items-center"><span><i class="bi bi-chat-left-text me-1"></i> Modelos de notificação</span><button class="btn btn-sm btn-outline-secondary" id="btn-tpl-reset" title="Restaurar padrões"><i class="bi bi-arrow-counterclockwise"></i></button></div>
          <div class="card-body">
            <p class="small text-muted">Personalize as mensagens enviadas por e-mail e WhatsApp. Use os placeholders: <code>{{number}}</code> <code>{{title}}</code> <code>{{status_label}}</code> <code>{{priority_label}}</code> <code>{{assigned_name}}</code> <code>{{requester_name}}</code> <code>{{entity_name}}</code> <code>{{body}}</code> <code>{{author_name}}</code> <code>{{responder_name}}</code></p>
            <div class="accordion" id="tpl-accordion"></div>
            <div class="d-flex gap-2 mt-3">
              <button class="btn btn-primary btn-sm" id="btn-save-tpl"><i class="bi bi-check-lg"></i> Salvar modelos</button>
              <span class="small text-muted align-self-center" id="tpl-save-hint"></span>
            </div>
          </div>
        </div>
      </div>

      <div class="col-lg-6">
        <div class="card panel-card mb-3">
          <div class="card-header"><i class="bi bi-chat-dots me-1"></i> Chat interno</div>
          <div class="card-body">
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-chat" ${s['chat.enabled'] ? 'checked' : ''}><label class="form-check-label" for="s-chat">Ligar o chat interno</label></div>
            <div class="form-text">Conversas entre as pessoas do sistema, com <b>@</b> para citar alguém e <b>#</b> para marcar um chamado. Desligado, o menu Chat some para todos.</div>
          </div>
        </div>
        <!-- (22/12/2026) Inventário: a chave vale na hora, sem o Salvar configurações -->
        <div class="card panel-card mb-3" id="cfg-inventario" hidden></div>
        <div class="card panel-card mb-3">
          <div class="card-header"><i class="bi bi-megaphone me-1"></i> Menu de feedback</div>
          <div class="card-body">
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-feedback" ${s['feedback.enabled'] !== false ? 'checked' : ''}><label class="form-check-label" for="s-feedback">Ligar o menu de feedback (semanas de teste)</label></div>
            <div class="form-text">Ligado, o menu aparece para todos só enquanto houver um teste marcado (com o nome e as datas; os testes você cria no próprio Menu de feedback) e some quando o teste acaba. Todo mundo manda dúvidas, problemas e sugestões; cada um leva a versão do sistema e a data dessa atualização. Desligado, o menu some para todos e fica só para você ler o que já chegou: nada é apagado.</div>
          </div>
        </div>
        <div class="card panel-card mb-3">
          <div class="card-header"><i class="bi bi-shield-lock me-1"></i> Privacidade (LGPD)</div>
          <div class="card-body">
            <div class="form-text mt-0 mb-2">Aparece na <a href="#/privacidade">Política de privacidade</a> (no menu, na tela de entrar e no aviso de quem abre chamado).</div>
            <label class="form-label small mb-0" for="s-pv-controlador">Empresa responsável pelos dados (controlador)</label>
            <input class="form-control form-control-sm mb-2" id="s-pv-controlador" maxlength="200" value="${esc((s.privacidade || {}).controlador || '')}" placeholder="Ex.: Nome da empresa, CNPJ">
            <label class="form-label small mb-0" for="s-pv-encarregado">Encarregado de dados (DPO)</label>
            <input class="form-control form-control-sm mb-2" id="s-pv-encarregado" maxlength="200" value="${esc((s.privacidade || {}).encarregado || '')}" placeholder="Nome de quem responde pela privacidade">
            <label class="form-label small mb-0" for="s-pv-contato">Contato para assuntos de privacidade</label>
            <input class="form-control form-control-sm" id="s-pv-contato" maxlength="200" value="${esc((s.privacidade || {}).contato || '')}" placeholder="E-mail ou telefone">
          </div>
        </div>
        <div class="card panel-card mb-3">
          <div class="card-header"><i class="bi bi-volume-up me-1"></i> Painel em tempo real</div>
          <div class="card-body">
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-voice" ${s['app.voice_enabled'] ? 'checked' : ''}><label class="form-check-label">Notificação por voz no navegador (novos chamados)</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="s-voice-new" ${s['app.voice_new_ticket'] ? 'checked' : ''}><label class="form-check-label">Anunciar chamados novos por voz</label></div>
            <div class="mt-2">
              <label class="form-label small">Intervalo de atualização automática (ms)</label>
              <input class="form-control" id="s-refresh" type="number" value="${esc(s['app.refresh_interval'] || '30000')}">
            </div>
          </div>
        </div>

        <div class="card panel-card">
          <div class="card-header"><i class="bi bi-info-circle me-1"></i> Ações</div>
          <div class="card-body d-flex flex-column gap-2">
            <button class="btn btn-primary" id="btn-save-settings"><i class="bi bi-check-lg"></i> Salvar configurações</button>
            <div class="alert alert-info small mb-0">
              Clientes com nível <b>2 (Gestor)</b> aprovam/reprovam soluções, abrem e acompanham todos os chamados da empresa e
              inserem instruções. Nível <b>1</b> gerencia apenas os próprios chamados. Ajustes em <b>Usuários</b>.
            </div>
          </div>
        </div>

        <div class="card panel-card">
          <div class="card-header"><i class="bi bi-database-down me-1"></i> Backup do banco de dados</div>
          <div class="card-body">
            <p class="small text-muted mb-2">Gera uma cópia completa da base em SQL (estrutura + dados) usando o
              <code>pg_dump</code>. Os arquivos ficam armazenados na pasta <code>backups/</code> do servidor.
              Cada um leva anotada a versão do sistema e a do banco, para voltar sabendo de onde veio.</p>
            <div id="bk-versao"></div>
            <div class="d-flex flex-wrap gap-2 mb-3">
              <button class="btn btn-outline-secondary btn-sm" id="btn-backup-now"><i class="bi bi-download"></i> Gerar backup agora</button>
              <button class="btn btn-outline-danger btn-sm" id="btn-backup-import"><i class="bi bi-database-up"></i> Importar banco (.sql)</button>
              <input type="file" id="in-backup-import" accept=".sql" hidden>
            </div>
            <p class="small text-muted mb-3"><b>Importar</b> troca <b>todo</b> o banco pelo do arquivo (chamados, usuários, empresas e configurações).
              Antes, o sistema guarda um backup do banco atual aqui na lista. Se algo der errado no meio, nada é alterado.</p>
            <div class="form-check form-switch">
              <input class="form-check-input" type="checkbox" id="s-backup-auto" ${s['backup.auto_enabled'] ? 'checked' : ''}>
              <label class="form-check-label">Backup automático diário</label>
            </div>
            <div class="mb-3">
              <label class="form-label small">Hora do backup automático</label>
              <select class="form-select" id="s-backup-hour">
                ${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${String(s['backup.auto_hour'] || '3') === String(h) ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}
              </select>
            </div>
            <hr>
            <div class="d-flex justify-content-between align-items-center mb-2">
              <strong class="small">Backups armazenados</strong>
              <button class="btn btn-sm btn-outline-secondary" id="btn-refresh-backups" title="Atualizar lista"><i class="bi bi-arrow-clockwise"></i></button>
            </div>
            <div id="backup-list"></div>
          </div>
        </div>
      </div>
    </div>`;

  const doUpload = (key, inputEl, boxId) => {
    inputEl.onchange = async () => {
      const file = inputEl.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('file', file);
      fd.append('key', key);
      try {
        const r = await API.post('/settings/upload', fd, true);
        const box = document.getElementById(boxId);
        box.innerHTML = `<img src="${esc(r.url)}" alt="${key}">`;
        toast('Imagem enviada.', 'success');
      } catch (e) { showError(e); }
    };
    inputEl.onclick = () => inputEl.value = null;
  };
  const logoBox = document.getElementById('upload-logo');
  const bgBox = document.getElementById('upload-bg');
  logoBox.onclick = () => logoBox.querySelector('input').click();
  bgBox.onclick = () => bgBox.querySelector('input').click();
  doUpload('logo', logoBox.querySelector('input'), 'upload-logo');
  doUpload('background', bgBox.querySelector('input'), 'upload-bg');

  document.getElementById('btn-save-settings').onclick = async () => {
    const payload = {
      'app.name': document.getElementById('s-appname').value.trim(),
      'app.notify_email': document.getElementById('s-notify-email').checked,
      'app.notify_whatsapp': document.getElementById('s-notify-wa').checked,
      'app.notify_techs_new': document.getElementById('s-notify-techs').checked,
      'app.notify_clients': document.getElementById('s-notify-clients').checked,
      'app.approval_on_solve': document.getElementById('s-approval').checked,
      'manutencao.abrir_chamado': document.getElementById('s-manut-abre').checked,
      'app.admin_email': document.getElementById('s-adminmail').value.trim(),
      'app.voice_enabled': document.getElementById('s-voice').checked,
      'app.voice_new_ticket': document.getElementById('s-voice-new').checked,
      'app.refresh_interval': parseInt(document.getElementById('s-refresh').value, 10) || 30000,
      'backup.auto_enabled': document.getElementById('s-backup-auto').checked,
      'backup.auto_hour': parseInt(document.getElementById('s-backup-hour').value, 10) || 3,
      'chat.enabled': document.getElementById('s-chat').checked,
      'feedback.enabled': document.getElementById('s-feedback').checked,
    };
    // Política de privacidade: a data de "atualizada em" muda quando muda algum dado
    const pvAntes = s.privacidade || {};
    const pv = { controlador: document.getElementById('s-pv-controlador').value.trim(), encarregado: document.getElementById('s-pv-encarregado').value.trim(),
      contato: document.getElementById('s-pv-contato').value.trim() };
    const pvMudou = ['controlador', 'encarregado', 'contato'].some((k) => (pvAntes[k] || '') !== pv[k]);
    payload.privacidade = JSON.stringify({ ...pv, atualizada_em: pvMudou ? new Date().toLocaleDateString('sv-SE') : (pvAntes.atualizada_em || '') });
    try {
      await API.post('/settings', payload);
      s.privacidade = JSON.parse(payload.privacidade);
      const mudouMenu = window.CHAT_LIGADO !== payload['chat.enabled'] || window.FEEDBACK_LIGADO !== payload['feedback.enabled'];
      window.CHAT_LIGADO = payload['chat.enabled']; window.FEEDBACK_LIGADO = payload['feedback.enabled'];
      if (mudouMenu) { renderNav(); activeNav(); }
      toast('Configurações salvas.', 'success');
    } catch (e) { showError(e); }
  };

  // ---------------- Modelos de notificação ----------------
  const DEFAULT_TPL = {
    'ticket.created': { label: 'Chamado criado (equipe)', title: 'Novo chamado {{number}} recebido', subject: '[Novo] {{number}} - {{title}}', message: 'Um novo chamado foi aberto por {{requester_name}} ({{entity_name}}).\nNúmero: {{number}}\nTítulo: {{title}}\nPrioridade: {{priority_label}}\nStatus: {{status_label}}' },
    'ticket.created.confirmation': { label: 'Confirmação ao requisitante', title: 'Chamado {{number}} aberto com sucesso', subject: 'Chamado {{number}} aberto', message: 'Seu chamado foi registrado. Número: {{number}}\nTítulo: {{title}}\nAcompanhe as atualizações pelo sistema ou por e-mail/WhatsApp.' },
    'status.changed': { label: 'Mudança de status (genérico)', title: 'Status do chamado {{number}} alterado para {{status_label}}', subject: '[{{status_label}}] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" teve o status alterado para {{status_label}}.' },
    'status.changed.1': { label: 'Status: Novo', title: 'Chamado {{number}} — Novo', subject: '[Novo] {{number}} - {{title}}', message: 'O chamado {{number}} foi reaberto como *Novo*. Título: "{{title}}"\nAguardando atribuição.' },
    'status.changed.2': { label: 'Status: Atribuído', title: 'Chamado {{number}} — Atribuído', subject: '[Atribuído] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" foi atribuído ao técnico {{assigned_name}}.\nEm breve o atendimento será iniciado.' },
    'status.changed.3': { label: 'Status: Em andamento', title: 'Chamado {{number}} — Em andamento', subject: '[Em andamento] {{number}} - {{title}}', message: 'Boa notícia! O chamado {{number}} - "{{title}}" está *em andamento*.\nTécnico responsável: {{assigned_name}}\nAcompanhe as atualizações por aqui.' },
    'status.changed.4': { label: 'Status: Em pausa', title: 'Chamado {{number}} — Em pausa', subject: '[Em pausa] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" está *em pausa*.\nAguardando peça, fornecedor, uma resposta sua ou a visita agendada. Ele volta para a fila na data combinada.' },
    'status.changed.5': { label: 'Status: Resolvido', title: 'Chamado {{number}} — Resolvido', subject: '[Resolvido] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" foi *resolvido*.\nAcesse o sistema para avaliar a solução.' },
    'status.changed.6': { label: 'Status: Fechado', title: 'Chamado {{number}} — Fechado', subject: '[Fechado] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" foi *fechado*. Obrigado pelo contato!' },
    'status.changed.7': { label: 'Status: Cancelado', title: 'Chamado {{number}} — Cancelado', subject: '[Cancelado] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" foi *cancelado*.' },
    'ticket.assigned': { label: 'Chamado atribuído', title: 'Chamado {{number}} atribuído', subject: '[Atribuído] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" foi atribuído ao técnico {{assigned_name}}.' },
    'comment.added': { label: 'Nova mensagem/comentário', title: 'Nova mensagem em {{number}}', subject: '[Mensagem] {{number}} - {{title}}', message: '"{{body}}" \n\n-- {{author_name}} ({{number}})' },
    'approval.requested': { label: 'Aprovação solicitada', title: 'Aprovação solicitada - {{number}}', subject: '[Aprovação] {{number}} - {{title}}', message: 'O chamado {{number}} - "{{title}}" aguarda sua aprovação da solução proposta.\nAcesse o sistema para aprovar ou reprovar.' },
    'approval.responded.approved': { label: 'Solução aprovada', title: 'Solução APROVADA - {{number}}', subject: '[Aprovado] {{number}} - {{title}}', message: '{{responder_name}} aprovou a solução do chamado {{number}} - "{{title}}".' },
    'approval.responded.rejected': { label: 'Solução reprovada', title: 'Solução REPROVADA - {{number}}', subject: '[Reprovado] {{number}} - {{title}}', message: '{{responder_name}} reprovou a solução do chamado {{number}} - "{{title}}".' },
  };
  const tplKeys = Object.keys(DEFAULT_TPL);
  let customTpl = (s['notify.templates'] && typeof s['notify.templates'] === 'object') ? s['notify.templates'] : {};
  // quando vem como string JSON do backend
  if (typeof s['notify.templates'] === 'string') { try { customTpl = JSON.parse(s['notify.templates']); } catch { customTpl = {}; } }

  function renderTplList() {
    const acc = document.getElementById('tpl-accordion');
    acc.innerHTML = tplKeys.map((k, idx) => {
      const cur = customTpl[k] || DEFAULT_TPL[k];
      const isCustom = !!customTpl[k];
      return `<div class="accordion-item">
        <h2 class="accordion-header"><button class="accordion-button ${idx? 'collapsed':''}" type="button" data-bs-toggle="collapse" data-bs-target="#tpl-${idx}"><span class="tpl-tit">${esc(DEFAULT_TPL[k].label)} <small class="text-muted ms-1">${esc(k)}</small>${isCustom ? ' <span class="badge text-bg-warning ms-1">personalizado</span>' : ''}</span></button></h2>
        <div id="tpl-${idx}" class="accordion-collapse collapse ${idx===0?'show':''}" data-bs-parent="#tpl-accordion">
          <div class="accordion-body">
            <div class="mb-2"><label class="form-label small">Título (WhatsApp/In-app)</label><input class="form-control form-control-sm" data-k="${esc(k)}" data-f="title" value="${esc(cur.title)}"></div>
            <div class="mb-2"><label class="form-label small">Assunto (e-mail)</label><input class="form-control form-control-sm" data-k="${esc(k)}" data-f="subject" value="${esc(cur.subject)}"></div>
            <div class="mb-2"><label class="form-label small">Mensagem</label><textarea class="form-control form-control-sm" rows="3" data-k="${esc(k)}" data-f="message">${esc(cur.message)}</textarea></div>
          </div>
        </div>
      </div>`;
    }).join('');
  }
  renderTplList();
  document.getElementById('btn-save-tpl').onclick = async () => {
    const out = {};
    document.querySelectorAll('#tpl-accordion [data-k]').forEach((el) => {
      const k = el.dataset.k, f = el.dataset.f;
      if (!out[k]) out[k] = { ...DEFAULT_TPL[k] };
      out[k][f] = el.value;
      delete out[k].label;
    });
    // remove iguais ao padrão para economizar
    for (const k of Object.keys(out)) {
      const d = DEFAULT_TPL[k];
      if (d && out[k].title === d.title && out[k].subject === d.subject && out[k].message === d.message) delete out[k];
    }
    try {
      await API.post('/settings', { 'notify.templates': JSON.stringify(out) });
      customTpl = out;
      document.getElementById('tpl-save-hint').textContent = 'Salvo!';
      setTimeout(()=> document.getElementById('tpl-save-hint').textContent='', 3000);
      toast('Modelos salvos.', 'success');
      renderTplList();
    } catch (e) { showError(e); }
  };
  document.getElementById('btn-tpl-reset').onclick = async () => {
    const ok = await confirmDialog({ title: 'Restaurar padrões', body: 'Apagar todas as personalizações e voltar aos textos originais?', confirmText: 'Restaurar', danger: true });
    if (!ok) return;
    try { await API.post('/settings', { 'notify.templates': JSON.stringify({}) }); customTpl = {}; renderTplList(); toast('Modelos restaurados ao padrão.', 'success'); } catch(e){ showError(e); }
  };

  // ---------------- Backup do banco de dados ----------------
  const backupListEl = document.getElementById('backup-list');
  // (22/12/2026) a versão do sistema e a do banco, lado a lado: o número do meio da versão do sistema é o do banco
  let bkVersao = null;
  const BK_SIT = {
    igual: ['tg-green', 'bi-check2', 'bate com o sistema', 'O mesmo banco que este sistema usa'],
    antigo: ['tg-amber', 'bi-arrow-up-circle', 'banco mais antigo', 'Ao voltar para ele, o banco é atualizado para a versão deste sistema'],
    novo: ['tg-red', 'bi-exclamation-triangle', 'precisa de um sistema mais novo', 'Atualize a Central antes de voltar para este backup'],
    sem: ['tg-gray', 'bi-question-circle', 'sem versão anotada', 'Feito antes de 22/12/2026: ao voltar, o banco é atualizado para a versão deste sistema'],
  };
  const BK_MOTIVO = { manual: 'Gerado aqui', automatico: 'Automático do dia', antes_de_importar: 'Antes de importar outro banco', atualizacao: 'Antes de atualizar o servidor' };
  const bkSelo = (sit) => { const [cor, ic, tx, dica] = BK_SIT[sit] || BK_SIT.sem; return `<span class="tg ${cor}" title="${esc(dica)}"><i class="bi ${ic}" aria-hidden="true"></i> ${tx}</span>`; };
  const bkNumeros = (a) => (a ? `<span class="bk-num">Sistema <b>${esc(a.sistema || '—')}</b></span><span class="bk-num">Banco <b>${a.banco ?? '—'}</b></span>` : '');
  async function loadVersoes() {
    const box = document.getElementById('bk-versao');
    try { bkVersao = await API.get('/backup/versoes'); } catch { bkVersao = null; }
    if (!box || !bkVersao) return;
    const v = bkVersao; const h = v.historico || [];
    box.innerHTML = `<div class="bk-versao ${v.confere ? '' : 'falta'}">
        <span class="bk-num">Sistema <b>${esc(v.sistema)}</b></span><span class="bk-num">Banco <b>${v.aplicada ? v.aplicada.numero : '—'}</b></span>
        ${v.confere ? '<span class="tg tg-green"><i class="bi bi-check2" aria-hidden="true"></i> batem</span>' : '<span class="tg tg-red"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> não batem</span>'}
        ${v.confere ? '' : `<small class="w-100">Este sistema usa o banco ${v.banco}. Rode <code>npm run init</code> no servidor para atualizar o banco (os dados ficam).</small>`}
        ${h.length ? `<details class="w-100"><summary>Versões deste banco</summary><ol class="bk-hist">${h.map((x) => `<li><b>Banco ${x.numero}</b> <small>${esc(fmt.dateTime(x.aplicada_em))} · ${esc(x.sistema || '')}</small><span>${esc(x.nota || '')}</span></li>`).join('')}</ol></details>` : ''}
      </div>`;
  }
  // a anotação que vai no começo do próprio arquivo .sql (services/backup.js)
  const bkLer = async (arquivo) => {
    try { const l = (await arquivo.slice(0, 8192).text()).split(/\r?\n/).find((x) => x.startsWith('-- Anotação: ')); return l ? JSON.parse(l.slice('-- Anotação: '.length)) : null; } catch { return null; }
  };
  const bkSituacao = (a) => (!a || !Number.isInteger(a.banco) || !bkVersao ? 'sem' : a.banco === bkVersao.banco ? 'igual' : a.banco < bkVersao.banco ? 'antigo' : 'novo');
  let backups = [];
  const renderBackups = (list) => {
    backups = list;
    backupListEl.innerHTML = list.length ? `
      <ul class="bk-lista">${list.map((b) => { const a = b.anotacao; return `
          <li>
            <div class="bk-tx">
              <div class="bk-l1"><b>${esc(fmt.dateTime((a && a.em) || b.created_at))}</b> ${bkNumeros(a)}${b.situacao ? bkSelo(b.situacao) : ''}</div>
              ${a && a.nota ? `<div class="bk-nota"><i class="bi bi-chat-left-text" aria-hidden="true"></i> ${esc(a.nota)}</div>` : ''}
              <small>${a ? `${esc(BK_MOTIVO[a.motivo] || BK_MOTIVO.manual)}${a.por ? ` por ${esc(a.por)}` : ''} · ${a.chamados} ${a.chamados === 1 ? 'chamado' : 'chamados'} · ` : ''}${esc(fmt.bytes(b.size))}</small>
              <code>${esc(b.name)}</code>
            </div>
            <div class="bk-acoes">
              <button class="btn btn-sm btn-outline-secondary bk-dl" data-name="${esc(b.name)}" title="Baixar"><i class="bi bi-box-arrow-down"></i></button>
              <button class="btn btn-sm btn-outline-danger bk-restore" data-name="${esc(b.name)}" title="Voltar o banco para este backup"><i class="bi bi-arrow-counterclockwise"></i></button>
              <button class="btn btn-sm btn-outline-danger bk-del" data-name="${esc(b.name)}" title="Excluir"><i class="bi bi-trash"></i></button>
            </div>
          </li>`; }).join('')}</ul>`
      : emptyState('Nenhum backup ainda', 'Clique em "Gerar backup agora" para criar o primeiro.', 'bi-database-down');
    backupListEl.querySelectorAll('.bk-dl').forEach((b) => b.addEventListener('click', () => downloadBackup(b.dataset.name)));
    backupListEl.querySelectorAll('.bk-del').forEach((b) => b.addEventListener('click', () => removeBackup(b.dataset.name)));
    backupListEl.querySelectorAll('.bk-restore').forEach((b) => b.addEventListener('click', () => importarBanco({ nome: b.dataset.name })));
  };

  // Importar / restaurar: pede para digitar IMPORTAR, mostra o andamento e, no fim, pede para entrar de novo
  async function importarBanco({ arquivo, nome }) {
    const nota = arquivo ? await bkLer(arquivo) : (backups.find((b) => b.name === nome) || {}).anotacao || null;
    const sit = bkSituacao(nota);
    if (sit === 'novo') {
      await confirmDialog({ title: 'Este backup precisa de um sistema mais novo', confirmText: 'Entendi',
        body: `<p class="d-flex flex-wrap gap-2">${bkNumeros(nota)}</p><p class="mb-0">Ele é do banco <b>${nota.banco}</b> e esta Central usa o banco <b>${bkVersao.banco}</b> (sistema ${esc(bkVersao.sistema)}). Atualize a Central e tente de novo. Nada foi alterado.</p>` });
      return;
    }
    const qual = arquivo ? `o arquivo <code>${esc(arquivo.name)}</code> (${esc(fmt.bytes(arquivo.size))})` : `o backup <code>${esc(nome)}</code>`;
    const confirmacao = await new Promise((resolve) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.innerHTML = `<div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title text-danger"><i class="bi bi-exclamation-triangle"></i> Trocar todo o banco de dados</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body small">
          <p>O banco atual será <b>substituído</b> por ${qual}. Tudo o que foi feito depois desse backup some
            (chamados, mensagens, usuários, configurações).</p>
          <p class="bk-imp">${bkNumeros(nota)}${bkSelo(sit)}${nota && nota.nota ? `<span class="bk-nota w-100"><i class="bi bi-chat-left-text" aria-hidden="true"></i> ${esc(nota.nota)}</span>` : ''}
            ${sit === 'igual' ? '' : `<small class="w-100">${esc(BK_SIT[sit][3])}.</small>`}</p>
          <p>Antes de trocar, o sistema guarda uma cópia do banco atual na lista de backups, para você poder voltar.</p>
          <p class="mb-1">Os anexos (arquivos) ficam na pasta <code>uploads</code> e não vêm no backup.</p>
          <label class="form-label mt-2 mb-1">Para confirmar, digite <b>IMPORTAR</b>:</label>
          <input class="form-control" id="imp-conf" autocomplete="off">
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Cancelar</button>
          <button class="btn btn-danger btn-sm" id="imp-ok" disabled><i class="bi bi-database-up"></i> Trocar o banco</button>
        </div></div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m);
      let valor = null;
      const inp = m.querySelector('#imp-conf'); const ok = m.querySelector('#imp-ok');
      inp.addEventListener('input', () => { ok.disabled = inp.value.trim().toUpperCase() !== 'IMPORTAR'; });
      ok.addEventListener('click', () => { valor = inp.value.trim(); modal.hide(); });
      m.addEventListener('shown.bs.modal', () => inp.focus());
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(valor); });
      modal.show();
    });
    if (!confirmacao) return;
    const aviso = document.createElement('div');
    aviso.className = 'imp-andamento';
    aviso.innerHTML = '<div class="imp-caixa"><div class="spinner-border text-primary"></div><b>Importando o banco de dados...</b><small>Não feche esta página. Pode levar alguns minutos.</small></div>';
    document.body.appendChild(aviso);
    try {
      let r;
      if (arquivo) {
        const fd = new FormData();
        fd.append('confirmacao', confirmacao);
        fd.append('file', arquivo);
        r = await API.request('POST', '/backup/import', fd, true);
      } else {
        r = await API.post('/backup/restore/' + encodeURIComponent(nome), { confirmacao });
      }
      aviso.remove();
      await confirmDialog({
        title: 'Banco importado',
        body: `<p>O banco foi trocado. A cópia do banco anterior ficou guardada como <code>${esc(r.seguranca)}</code>.</p>
          ${r.aviso ? `<p class="text-danger">${esc(r.aviso)}</p>` : ''}
          <p class="mb-0">Agora entre de novo com um usuário do banco importado.</p>`,
        confirmText: 'Entrar de novo',
      });
      API.logout();
      window.location.href = '/';
    } catch (e) {
      aviso.remove();
      showError(e);
      loadBackups();
    }
  }
  document.getElementById('btn-backup-import').onclick = () => document.getElementById('in-backup-import').click();
  document.getElementById('in-backup-import').onchange = (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    if (!/\.sql$/i.test(f.name)) { toast('Escolha o arquivo .sql do backup.', 'warning'); return; }
    importarBanco({ arquivo: f });
  };

  async function loadBackups() {
    try {
      backupListEl.innerHTML = spinner();
      const list = await API.get('/backup');
      renderBackups(list);
    } catch (e) { backupListEl.innerHTML = ''; showError(e); }
  }

  async function downloadBackup(name) {
    try {
      const res = await Conexao.buscar('/api/backup/download/' + encodeURIComponent(name), {
        headers: { Authorization: 'Bearer ' + API.token },
      });
      if (!res.ok) {
        let err = {};
        try { err = await res.json(); } catch {}
        throw new Error(err.error || 'Falha ao baixar o backup.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast('Backup baixado.', 'success');
    } catch (e) { showError(e); }
  }

  async function removeBackup(name) {
    const ok = await confirmDialog({ title: 'Excluir backup', body: `Deseja remover o arquivo <code>${esc(name)}</code>?`, confirmText: 'Excluir', danger: true });
    if (!ok) return;
    try {
      await API.del('/backup/' + encodeURIComponent(name));
      toast('Backup removido.', 'warning');
      loadBackups();
    } catch (e) { showError(e); }
  }

  document.getElementById('btn-backup-now').onclick = async () => {
    const btn = document.getElementById('btn-backup-now');
    const nota = await perguntarTexto({ title: 'Gerar backup', label: 'Anotação (opcional): o que marca este momento', confirmText: 'Gerar backup', max: 300 });
    if (nota === null) return;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Gerando...';
    try {
      const info = await API.post('/backup/create', { nota });
      toast(`Backup criado: ${info.name}`, 'success');
      loadBackups();
    } catch (e) { showError(e); }
    finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-download"></i> Gerar backup agora';
    }
  };
  document.getElementById('btn-refresh-backups').onclick = loadBackups;
  loadVersoes();
  loadBackups();

  // ---------------- Inventário: ligar e desligar (22/12/2026) ----------------
  const invEl = document.getElementById('cfg-inventario');
  const n1 = (n, um, varios) => `<b>${n}</b> ${Number(n) === 1 ? um : varios}`;
  function pintarInv(r) {
    const m = r.mudou; const fora = r.fora || [];
    invEl.hidden = false;
    invEl.innerHTML = `<div class="card-header"><i class="bi bi-pc-display me-1"></i> Inventário</div>
      <div class="card-body">
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" role="switch" id="s-inventario" ${r.ligado ? 'checked' : ''} aria-describedby="s-inventario-ajuda"><label class="form-check-label" for="s-inventario">Ligar o inventário</label></div>
        <div class="form-text" id="s-inventario-ajuda">Os itens, o estoque, as manutenções e o que depende deles. ${r.ligado ? 'Desligado, some das telas de todos e nada é apagado.' : 'Está escondido para todos. Nada foi apagado: ao ligar, volta tudo como estava.'} Vale na hora, sem precisar salvar.</div>
        <div class="cfg-inv-pe">${m && m.em ? `<span><i class="bi bi-clock-history" aria-hidden="true"></i> ${m.ligado ? 'Ligado' : 'Desligado'} em ${esc(fmt.dateTime(m.em))}${m.por ? ` por ${esc(m.por)}` : ''}</span>` : ''}
          <span><i class="bi bi-database-check" aria-hidden="true"></i> ${n1(r.itens, 'item', 'itens')}${r.manutencoes ? ` e ${n1(r.manutencoes, 'manutenção aberta', 'manutenções abertas')}` : ''} ${r.ligado ? 'no inventário' : r.itens === 1 && !r.manutencoes ? 'guardado' : 'guardados'}</span></div>
        ${fora.length ? `<details class="cfg-inv-fora"><summary>${fora.length === 1 ? '1 entrega feita com ele desligado não está no inventário' : `${fora.length} entregas feitas com ele desligado não estão no inventário`}</summary>
          <ul>${fora.map((x) => `<li><a href="#/tickets/${x.ticket_id}">${ingresso(x.ticket_id)}</a> <span>${Number(x.quantity)} ${esc(x.unit || 'un')} · ${esc(x.name)}<small>${esc([x.local, x.status_at ? fmt.date(x.status_at) : ''].filter(Boolean).join(' · '))}</small></span></li>`).join('')}</ul>
          <small class="text-muted">${r.ligado ? 'Se quiser controlar algum, cadastre em Inventário da empresa.' : 'A lista fica aqui para você cadastrar, se quiser, quando ligar.'}</small></details>` : ''}
      </div>`;
    invEl.querySelector('#s-inventario').addEventListener('change', async (ev) => {
      const c = ev.target; const ligar = c.checked;
      const ok = await confirmDialog({ title: ligar ? 'Ligar o inventário?' : 'Desligar o inventário?', confirmText: ligar ? 'Ligar' : 'Desligar',
        body: ligar ? `<p>Volta para todos, como estava: ${n1(r.itens, 'item', 'itens')}${r.manutencoes ? ` e ${n1(r.manutencoes, 'manutenção aberta', 'manutenções abertas')}` : ''}.</p>
            <p class="mb-0">Voltam o grupo <b>Equipamentos</b>, a <b>Manutenção</b>, o tipo <b>Solicitar manutenção</b> e a escolha do equipamento no chamado.${r.pedidos ? ` Os ${n1(r.pedidos, 'item comprado', 'itens comprados')} que ainda não chegaram entram no inventário na próxima etapa.` : ''}</p>`
          : `<p><b>Nada é apagado.</b> ${n1(r.itens, 'item fica guardado', 'itens ficam guardados')} até você ligar de novo.</p>
            <p class="mb-1">Some das telas de todos:</p>
            <ul class="mb-2"><li>o grupo <b>Equipamentos</b> do menu, a <b>Manutenção</b> e os <b>Pedidos de manutenção</b></li><li>o tipo <b>Solicitar manutenção</b> e a escolha do equipamento no chamado</li><li>as partes de inventário do Painel, das Rotas e dos Relatórios</li></ul>
            <p class="mb-0">Os <b>Pedidos</b> continuam: cotar, comprar, levar e entregar. Só não entram no inventário.${r.manutencoes ? ` Há ${n1(r.manutencoes, 'manutenção aberta', 'manutenções abertas')}: ${r.manutencoes === 1 ? 'ela fica parada' : 'elas ficam paradas'} na etapa em que ${r.manutencoes === 1 ? 'está' : 'estão'}.` : ''}</p>` });
      if (!ok) { c.checked = !ligar; return; }
      c.disabled = true;
      try {
        const novo = await API.post('/settings/inventario', { ligado: ligar });
        Inv.mudou(novo.ligado);
        document.getElementById('s-manut-abre')?.closest('.form-check')?.classList.toggle('d-none', !novo.ligado);
        pintarInv(novo);
        toast(novo.ligado ? 'Inventário ligado: voltou para todos.' : 'Inventário desligado. Os dados estão guardados.', 'success');
      } catch (e) { c.checked = !ligar; c.disabled = false; showError(e); }
    });
  }
  API.get('/settings/inventario').then((r) => {
    pintarInv(r);
    if (/ver=inventario/.test(location.hash)) { invEl.scrollIntoView({ block: 'center' }); invEl.querySelector('#s-inventario').focus({ preventScroll: true }); }
  }).catch(() => { /* servidor ainda sem a chave */ });

  // ---------------- WhatsApp (conexao local) ----------------
  async function loadWhatsAppStatus(refreshQr = true) {
    // saiu da tela de configurações: para de consultar (antes dava "line is not defined" a cada ciclo)
    const line = document.getElementById('wa-status-line');
    if (!line) { stopWaPolling(); return; }
    try {
      const st = await API.get('/whatsapp/status');
      const qrArea = document.getElementById('wa-qr-area');
      const info = document.getElementById('wa-info');
      const btnDisconnect = document.getElementById('btn-wa-disconnect');
      const btnReconnect = document.getElementById('btn-wa-reconnect');
      btnDisconnect.classList.toggle('d-none', !st.ready);
      btnReconnect.classList.toggle('d-none', !(st.state === 'idle' || st.state === 'disconnected'));

      if (st.ready) {
        line.innerHTML = `<span class="badge text-bg-success"><i class="bi bi-check-lg"></i> Conectado ${st.phone ? '· ' + esc(st.phone) : ''}</span>`;
        qrArea.innerHTML = '';
        info.innerHTML = 'As notificações serão enviadas para o WhatsApp dos destinatários com telefone cadastrado.';
      } else if (st.state === 'qr' && st.qr) {
        line.innerHTML = '<span class="badge text-bg-warning text-dark">Aguardando escaneamento</span>';
        qrArea.innerHTML = `<div class="border rounded d-inline-block p-2 bg-white"><img src="${st.qr}" alt="QR" width="220"></div>
          <div class="small text-muted mt-1">Escaneie com o WhatsApp do celular (Configurações ➜ Aparelhos conectados ➜ Conectar um aparelho).</div>`;
        info.innerHTML = 'Enquanto não houver QR válido, o envio fica ativo automaticamente após a conexão.';
      } else if (st.state === 'error' || st.state === 'disconnected') {
        line.innerHTML = `<span class="badge text-bg-danger">Conectando no próximo ciclo${st.error ? ' · ' + esc(st.error) : ''}</span>`;
        qrArea.innerHTML = '';
        info.innerHTML = 'O serviço tenta reconectar sozinho. Mantenha o computador ligado.';
      } else if (st.state === 'idle') {
        line.innerHTML = '<span class="badge text-bg-secondary">Desconectado</span>';
        qrArea.innerHTML = '';
        info.innerHTML = 'Clique em "Conectar WhatsApp" para gerar um novo QR code.';
      } else {
        line.innerHTML = '<span class="badge text-bg-secondary">Conectando…</span>';
        qrArea.innerHTML = '';
        info.innerHTML = 'Aguardando conexão com o WhatsApp Web.';
      }
    } catch { line.innerHTML = '<span class="text-danger small">Não foi possível consultar o status.</span>'; }
  }

  function stopWaPolling() { if (window.__waTimer) { clearInterval(window.__waTimer); window.__waTimer = null; } }
  document.getElementById('btn-wa-refresh').onclick = loadWhatsAppStatus;
  document.getElementById('btn-wa-disconnect').onclick = async () => {
    try { await API.post('/whatsapp/disconnect'); toast('WhatsApp desconectado.', 'warning'); loadWhatsAppStatus(); }
    catch (e) { showError(e); }
  };
  document.getElementById('btn-wa-reconnect').onclick = async () => {
    try { await API.post('/whatsapp/reconnect'); toast('Conectando…', 'info'); loadWhatsAppStatus(); }
    catch (e) { showError(e); }
  };
  loadWhatsAppStatus();
  stopWaPolling();
  window.__waTimer = setInterval(loadWhatsAppStatus, 5000);
};

// ---------------- Perfil ----------------
Views.profile = async function profile(el) {
  try {
    const me = await API.get('/auth/me');
    API.user = me.user;
  } catch {}
  const user = API.user || {};
  const pessoal = Roles.ehContaPessoal(user); // (14/12/2026) conta de uma pessoa: ela mesma muda o e-mail e o WhatsApp
  el.innerHTML = `
    <div class="row justify-content-center">
      <div class="col-lg-6 col-xl-5">
        <div class="card panel-card mb-3">
          <div class="card-body text-center">
            ${user.entity_logo ? `<img src="${esc(user.entity_logo)}" class="profile-entity-logo" alt="logo ${esc(user.entity_name || '')}">` : ''}
            <div class="avatar avatar-lg mx-auto mb-2">${esc((user.name || '?').trim().charAt(0).toUpperCase())}</div>
            <h5 class="mb-0">${esc(user.name)}</h5>
            <span class="badge text-bg-primary mt-1">${esc(Roles.label(user))}</span>
            ${user.entity_name ? `<div class="text-muted small mt-1"><i class="bi bi-building me-1"></i>${esc(user.entity_name)}</div>` : ''}
            <div class="text-muted small mt-2">@${esc(user.username)}${user.email ? ` · ${esc(user.email)}` : ''}${user.phone ? ` · ${esc((fmtWhatsapp(user.phone) || user.phone))}` : ''}</div>
          </div>
        </div>
        ${pessoal ? `
        <div class="card panel-card mb-3" id="p-dados">
          <div class="card-header"><i class="bi bi-person-lines-fill me-1"></i> Seus dados de contato</div>
          <div class="card-body">
            ${user.dados_conferidos ? '' : '<div class="alert alert-info small py-2"><i class="bi bi-info-circle me-1"></i>Confira se o e-mail e o WhatsApp estão certos: a TI usa para falar com você sobre os seus chamados.</div>'}
            <div class="mb-2"><label class="form-label small" for="p-email">E-mail</label>
              <input type="email" class="form-control" id="p-email" maxlength="160" autocomplete="email" placeholder="nome@empresa.com.br" value="${esc(user.email || '')}"></div>
            <div class="mb-3"><label class="form-label small" for="p-zap">WhatsApp com DDD</label>
              <input type="tel" class="form-control" id="p-zap" inputmode="numeric" maxlength="16" autocomplete="tel-national" placeholder="(31) 98765-4321" value="${esc(user.phone || '')}">
              <div class="form-text">Vem preenchido quando você abre um chamado.</div></div>
            <button class="btn btn-primary" id="btn-save-dados"><i class="bi bi-check-lg"></i> Salvar meus dados</button>
          </div>
        </div>` : `
        <div class="card panel-card mb-3" id="p-dados">
          <div class="card-header"><i class="bi bi-people me-1"></i> Conta usada por várias pessoas</div>
          <div class="card-body small text-muted">Esta é a conta ${Roles.ehContaDeSetor(user) ? 'do setor' : 'do local'}: o e-mail e o telefone dela são mudados pelo administrador.
            Ao abrir um chamado, cada pessoa coloca o próprio nome e WhatsApp.</div>
        </div>`}
        <div class="card panel-card">
          <div class="card-header"><i class="bi bi-key me-1"></i> Alterar senha</div>
          <div class="card-body">
            <div class="mb-2"><label class="form-label small">Senha atual</label>
              <input type="password" class="form-control" id="p-current"></div>
            <div class="mb-2"><label class="form-label small">Nova senha</label>
              <input type="password" class="form-control" id="p-new"></div>
            <div class="mb-3"><label class="form-label small">Confirmar nova senha</label>
              <input type="password" class="form-control" id="p-confirm"></div>
            <button class="btn btn-primary" id="btn-change-pass"><i class="bi bi-check-lg"></i> Alterar senha</button>
          </div>
        </div>
      </div>
    </div>`;

  // (14/12/2026) e-mail e WhatsApp da própria conta (salvar também marca que a pessoa conferiu os dados)
  const zapP = document.getElementById('p-zap');
  if (zapP) {
    zapP.addEventListener('input', (e) => { if (!/^delete/.test(e.inputType || '')) zapP.value = fmtWhatsapp(zapP.value); });
    zapP.addEventListener('blur', () => { zapP.value = fmtWhatsapp(zapP.value); });
    document.getElementById('btn-save-dados').onclick = async () => {
      try {
        const r = await API.patch('/auth/me', { email: document.getElementById('p-email').value.trim(), phone: zapP.value, conferido: true });
        API.user = Object.assign(API.user || {}, r.user);
        toast('Seus dados foram salvos.', 'success');
        Views.profile(el);
      } catch (e) { showError(e); }
    };
  }

  document.getElementById('btn-change-pass').onclick = async () => {
    const cur = document.getElementById('p-current').value;
    const nw = document.getElementById('p-new').value;
    const cf = document.getElementById('p-confirm').value;
    if (nw !== cf) { toast('A confirmação não confere.', 'warning'); return; }
    try {
      await API.post('/auth/password', { current_password: cur, new_password: nw });
      toast('Senha alterada com sucesso.', 'success');
      document.querySelectorAll('#p-current, #p-new, #p-confirm').forEach((i) => (i.value = ''));
    } catch (e) { showError(e); }
  };
};
// ---------------------------------------------------------------
// Perfis e permissoes + Visualizacao de cargos (somente Admin Mestre)
// ---------------------------------------------------------------
Views.adminRoles = async function adminRoles(el) {
  if (!(await guardRole('admin'))) return;
  el.innerHTML = spinner();
  let data;
  try { data = await API.get('/permissions'); } catch (e) { showError(e); return; }
  const ents = (await API.get('/entities').catch(() => [])).filter((e) => e.active);
  const { roles, permissions, master_only: masterOnly, defaults } = data;
  // travadas pelo lado do perfil (vem do servidor): a ORCIM sempre vê todos os chamados; a empresa nunca vê as outras
  const fixas = data.fixas || {};
  const fixa = (rk, pk) => (fixas[rk] || {})[pk];
  const motivoFixa = (rk, pk) => (fixa(rk, pk)
    ? (pk === 'ticket.view_all' ? 'Travada: a equipe da ORCIM sempre vê os chamados de todas as empresas (o menu Lista de chamados).' : 'Travada para este perfil.')
    : (pk === 'ticket.view_all' ? 'Travada: quem é da empresa cliente só vê a própria empresa.' : 'Travada: só a equipe da ORCIM transfere itens entre locais.'));
  const saved = JSON.parse(JSON.stringify(data.matrix));
  const matrix = JSON.parse(JSON.stringify(data.matrix));
  const groups = [...new Set(permissions.map((p) => p.group))];
  const needsEntity = (key) => ['admin_local', 'manager', 'user'].includes(key);

  const isDirty = () => roles.some((r) => permissions.some((p) => !!matrix[r.key][p.key] !== !!saved[r.key][p.key]));
  const countOn = (rk) => permissions.filter((p) => matrix[rk][p.key]).length;
  // Quem trabalha na Orcim (atende todas as empresas) x quem é de cada empresa cliente.
  // Uma linha separa os dois lados na tabela.
  const LADO = { moderator: 'orcim', technician: 'orcim', manager: 'empresa', user: 'empresa' };
  const primeiroEmpresa = roles.find((r) => LADO[r.key] !== 'orcim');
  const divisa = (r) => primeiroEmpresa && r.key === primeiroEmpresa.key;

  el.innerHTML = `
    <div class="roles-page">
      <div class="roles-intro">
        <p>Marque o que cada perfil pode fazer. O <b>Administrador Mestre</b> sempre pode tudo e é o único que mexe nesta tela.
          As mudanças valem para todos os usuários do perfil assim que você salvar (eles veem na próxima página que abrirem).</p>
        <p class="small text-muted mb-0"><b>ORCIM</b>: Administrador Mestre, Moderador e Técnico trabalham na ORCIM e atendem as empresas.
          <b>Por empresa</b>: Gestor e Usuário são pessoas de cada empresa cliente e só veem a própria empresa.</p>
      </div>
      ${Inv.ligado() ? '' : `<div class="alert alert-info small mb-3"><i class="bi bi-pause-circle me-1"></i> <b>O inventário está desligado.</b> As permissões dele continuam aqui e valem de novo quando ele voltar.
        Enquanto isso, <b>ver</b> e <b>cadastrar</b> do inventário decidem só quem vê os Pedidos e quem compra e entrega.</div>`}

      <div class="card panel-card mb-3 preview-card">
        <div class="card-body">
          <div class="pv-head">
            <i class="bi bi-eye"></i>
            <div>
              <h6 class="mb-1">Visualização de cargos</h6>
              <p class="small text-muted mb-0">Veja a plataforma inteira como outro perfil. Abre uma cópia provisória do sistema:
                pode clicar, abrir e mover chamados à vontade, nada vai para os dados reais e ninguém recebe aviso.</p>
            </div>
          </div>
          <div class="row g-2 align-items-end mt-1">
            <div class="col-sm-4">
              <label class="form-label small mb-1">Ver como</label>
              <select class="form-select form-select-sm" id="pv-role">
                ${roles.map((r) => `<option value="${r.key}">${esc(r.label)}</option>`).join('')}
              </select>
            </div>
            <div class="col-sm-4" id="pv-ent-box">
              <label class="form-label small mb-1">Empresa</label>
              <select class="form-select form-select-sm" id="pv-ent">
                ${ents.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}
              </select>
            </div>
            <div class="col-sm-4" id="pv-loc-box">
              <label class="form-label small mb-1">Localização</label>
              <select class="form-select form-select-sm" id="pv-loc"><option value="">—</option></select>
            </div>
          </div>
          <div class="pv-resumo" id="pv-resumo" aria-live="polite"></div>
          <p class="small text-muted mt-2 mb-2">As permissões usadas na prévia são as que estão <b>salvas</b>. Se mudou alguma caixa, salve antes.</p>
          <button class="btn btn-primary btn-sm" id="pv-start"><i class="bi bi-play-fill"></i> Abrir prévia</button>
        </div>
      </div>

      <div class="card panel-card">
        <div class="card-header d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <span><i class="bi bi-shield-check me-1"></i> O que cada perfil pode fazer</span>
          <div class="d-flex gap-2">
            <button class="btn btn-outline-secondary btn-sm" id="rp-undo" disabled>Descartar mudanças</button>
            <button class="btn btn-primary btn-sm" id="rp-save" disabled><i class="bi bi-check2"></i> Salvar</button>
          </div>
        </div>
        <div class="perm-scroll">
          <table class="perm-table">
            <thead>
              <tr>
                <th class="perm-name">Função</th>
                <th class="perm-col master" title="Sempre pode tudo">Administrador Mestre<small class="perm-lado orcim">ORCIM</small>
                  <small class="perm-cargo">${esc(CARGO_DESC.admin)}</small></th>
                ${roles.map((r) => `
                  <th class="perm-col${divisa(r) ? ' perm-div' : ''}">
                    <div>${esc(r.label)}</div>
                    <small class="perm-lado ${LADO[r.key] || 'empresa'}">${LADO[r.key] === 'orcim' ? 'Orcim' : 'por empresa'}</small>
                    <small class="perm-cargo">${esc(CARGO_DESC[r.key] || '')}</small>
                    <div class="perm-col-tools">
                      <span class="perm-count" data-count="${r.key}"></span>
                      <button class="btn btn-link btn-sm p-0 rp-preview" data-role="${r.key}" title="Ver a plataforma como ${esc(r.label)}"><i class="bi bi-eye"></i></button>
                      <button class="btn btn-link btn-sm p-0 rp-reset" data-role="${r.key}" title="Voltar ao padrão deste perfil"><i class="bi bi-arrow-counterclockwise"></i></button>
                    </div>
                  </th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${groups.map((g) => `
                <tr class="perm-group"><td colspan="${roles.length + 2}">${esc(g)}</td></tr>
                ${permissions.filter((p) => p.group === g).map((p) => `
                  <tr>
                    <td class="perm-name">${esc(p.label)}${p.help ? `<small class="perm-help">${esc(p.help)}</small>` : ''}</td>
                    <td class="perm-col master"><input type="checkbox" class="form-check-input" checked disabled aria-label="Admin Mestre: sempre"></td>
                    ${roles.map((r) => `
                      <td class="perm-col${divisa(r) ? ' perm-div' : ''}${fixa(r.key, p.key) !== undefined ? ' perm-fixa' : ''}"${fixa(r.key, p.key) !== undefined ? ` title="${esc(motivoFixa(r.key, p.key))}"` : ''}><input type="checkbox" class="form-check-input rp-box" data-role="${r.key}" data-perm="${p.key}"
                        ${fixa(r.key, p.key) !== undefined ? 'disabled' : ''} aria-label="${esc(r.label)}: ${esc(p.label)}${fixa(r.key, p.key) !== undefined ? ' (travada)' : ''}">${fixa(r.key, p.key) !== undefined ? '<i class="bi bi-lock-fill perm-cadeado" aria-hidden="true"></i>' : ''}</td>`).join('')}
                  </tr>`).join('')}`).join('')}
              <tr class="perm-group"><td colspan="${roles.length + 2}">Somente Administrador Mestre</td></tr>
              ${masterOnly.map((label) => `
                <tr class="perm-locked">
                  <td class="perm-name">${esc(label)}</td>
                  <td class="perm-col master"><input type="checkbox" class="form-check-input" checked disabled></td>
                  ${roles.map((r) => `<td class="perm-col${divisa(r) ? ' perm-div' : ''}"><i class="bi bi-lock text-muted" title="Exclusivo do Administrador Mestre"></i></td>`).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;

  const saveBtn = el.querySelector('#rp-save');
  const undoBtn = el.querySelector('#rp-undo');

  function paint() {
    el.querySelectorAll('.rp-box').forEach((b) => {
      const { role, perm } = b.dataset;
      b.checked = !!matrix[role][perm];
      b.closest('td').classList.toggle('changed', !!matrix[role][perm] !== !!saved[role][perm]);
    });
    roles.forEach((r) => {
      el.querySelector(`[data-count="${r.key}"]`).textContent = `${countOn(r.key)}/${permissions.length}`;
    });
    const dirty = isDirty();
    saveBtn.disabled = !dirty; undoBtn.disabled = !dirty;
    pintarResumo();
  }

  // Prévia do perfil escolhido em "Ver como": os menus que ele vai ter e o que pode ou não fazer,
  //   montados das caixas desta tela (o mesmo menu do sistema, com as permissões marcadas)
  function pintarResumo() {
    const box = el.querySelector('#pv-resumo');
    const r = roles.find((x) => x.key === el.querySelector('#pv-role').value);
    if (!box || !r) return;
    const perms = permissions.filter((p) => matrix[r.key][p.key]).map((p) => p.key);
    const falso = { id: 0, role: r.role, client_level: r.client_level || 1, permissions: perms, location_id: 1 };
    let itens = [];
    try { itens = typeof buildNav === 'function' ? buildNav(falso) : []; } catch { itens = []; }
    const linhas = [];
    let atual = { titulo: 'No topo', itens: [] };
    itens.forEach((it) => {
      if (it.group) { if (atual.itens.length) linhas.push(atual); atual = { titulo: it.group, itens: [] }; } else if (!it.sep && !it.feedback) atual.itens.push(it);
    });
    if (atual.itens.length) linhas.push(atual);
    const { pode, nao } = resumoPerfil(perms);
    const mudou = permissions.some((p) => !!matrix[r.key][p.key] !== !!saved[r.key][p.key]);
    box.innerHTML = `<div class="pv-resumo-tit"><i class="bi bi-person-badge"></i> Prévia do perfil <b>${esc(r.label)}</b>
        <span class="perm-lado ${LADO[r.key] || 'empresa'}">${LADO[r.key] === 'orcim' ? 'Orcim' : 'por empresa'}</span>
        ${mudou ? '<span class="tg tg-amber"><i class="bi bi-pencil"></i> com mudanças ainda não salvas</span>' : ''}</div>
      <div class="pv-menus">${linhas.map((l) => `<div class="pv-menus-linha"><small>${esc(l.titulo)}</small>
        ${l.itens.map((it) => `<span class="pv-menu"><i class="bi ${it.icon}"></i> ${esc(it.label)}</span>`).join('')}</div>`).join('')}</div>
      <div class="pv-pode"><div><b class="text-success"><i class="bi bi-check2-circle"></i> Pode</b><ul>${pode.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
        ${nao.length ? `<div><b class="text-danger"><i class="bi bi-slash-circle"></i> Não pode</b><ul>${nao.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}</div>`;
  }

  // Permissões que dependem de outra (vem do servidor): marcar a de cima marca a necessária;
  // desmarcar a necessária desmarca as que dependem dela. Sempre avisa o que mudou junto.
  const deps = data.dependencias || {};
  const nomePerm = (k) => (permissions.find((p) => p.key === k) || {}).label || k;
  el.querySelectorAll('.rp-box').forEach((b) => b.addEventListener('change', () => {
    const rk = b.dataset.role; const pk = b.dataset.perm;
    const linha = matrix[rk];
    linha[pk] = b.checked;
    const avisos = [];
    if (b.checked && deps[pk] && !deps[pk].some((k) => linha[k])) {
      linha[deps[pk][0]] = true;
      avisos.push(`marquei também "${nomePerm(deps[pk][0])}", senão essa permissão não funciona`);
    }
    if (!b.checked) {
      const soltas = Object.entries(deps).filter(([perm, precisa]) => linha[perm] && precisa.includes(pk) && !precisa.some((k) => linha[k]));
      soltas.forEach(([perm]) => { linha[perm] = false; });
      if (soltas.length) avisos.push(`desmarquei também ${soltas.map(([perm]) => `"${nomePerm(perm)}"`).join(', ')}, que dependiam dela`);
    }
    if (avisos.length) toast(`${roles.find((r) => r.key === rk).label}: ${avisos.join('; ')}.`, 'info');
    paint();
  }));
  el.querySelectorAll('.rp-reset').forEach((b) => b.addEventListener('click', () => {
    const rk = b.dataset.role;
    permissions.forEach((p) => { matrix[rk][p.key] = fixa(rk, p.key) !== undefined ? fixa(rk, p.key) : (defaults[rk] || []).includes(p.key); });
    paint();
    toast('Padrão restaurado na tela. Clique em Salvar para aplicar.', 'info');
  }));
  undoBtn.addEventListener('click', () => {
    roles.forEach((r) => { matrix[r.key] = { ...saved[r.key] }; });
    paint();
  });
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      await API.request('PUT', '/permissions', { matrix });
      roles.forEach((r) => { saved[r.key] = { ...matrix[r.key] }; });
      paint();
      toast('Permissões salvas.', 'success');
    } catch (e) { showError(e); paint(); }
  });

  // ---- Visualizacao de cargos ----
  const roleSel = el.querySelector('#pv-role');
  const entSel = el.querySelector('#pv-ent');
  const locSel = el.querySelector('#pv-loc');
  async function loadLocs() {
    locSel.innerHTML = '<option value="">—</option>';
    if (!entSel.value) return;
    const locs = await API.get(`/locations?entity_id=${entSel.value}&active=true`).catch(() => []);
    locSel.innerHTML = locs.length
      ? locs.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')
      : '<option value="">Sem localizações</option>';
  }
  function syncPreviewForm() {
    const need = needsEntity(roleSel.value);
    el.querySelector('#pv-ent-box').style.display = need ? '' : 'none';
    el.querySelector('#pv-loc-box').style.display = need ? '' : 'none';
  }
  roleSel.addEventListener('change', () => { syncPreviewForm(); pintarResumo(); });
  entSel.addEventListener('change', loadLocs);
  syncPreviewForm();
  loadLocs();

  async function startPreview(roleKey) {
    if (isDirty()) {
      const go = await confirmDialog({ title: 'Mudanças não salvas', body: 'A prévia usa as permissões salvas. Abrir mesmo assim, sem as mudanças desta tela?', confirmText: 'Abrir prévia' });
      if (!go) return;
    }
    const need = needsEntity(roleKey);
    if (need && !entSel.value) { toast('Cadastre uma empresa antes.', 'warning'); return; }
    const btn = el.querySelector('#pv-start');
    btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Preparando a cópia...';
    try {
      const r = await API.post('/permissions/preview', {
        role_key: roleKey,
        entity_id: need ? entSel.value : null,
        location_id: need ? (locSel.value || null) : null,
      });
      API.startPreview(r.token, r.user);
      location.href = '/app.html#/tickets';
      location.reload();
    } catch (e) {
      showError(e);
      btn.disabled = false; btn.innerHTML = '<i class="bi bi-play-fill"></i> Abrir prévia';
    }
  }
  el.querySelector('#pv-start').addEventListener('click', () => startPreview(roleSel.value));
  el.querySelectorAll('.rp-preview').forEach((b) => b.addEventListener('click', () => {
    roleSel.value = b.dataset.role; syncPreviewForm(); pintarResumo();
    if (needsEntity(b.dataset.role)) {
      el.querySelector('.preview-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('Escolha a empresa e clique em Abrir prévia.', 'info');
    } else {
      startPreview(b.dataset.role);
    }
  }));

  paint();
};

// ---------------- Materiais (Requisição de materiais) ----------------
// O que pode ser pedido no chamado "Requisição de materiais", em 3 tipos:
//   consumíveis (papel, toner), equipamentos (com etiqueta: notebook, monitor) e periféricos (mouse, teclado).
//   #/admin/materials?tipo=consumivel|equipamento|periferico mostra só um tipo (submenus com o "L").
//   Sugestões: itens que alguém não achou na lista; cadastrar a sugestão já coloca o item no pedido da pessoa.
//   (03/12/2026) Cada material tem um ícone (escolhido numa lista ou automático) e uma categoria no inventário (os 3 tipos).
//   "Ordenar por" mostra a lista por categoria, ícone ou ordem alfabética e grava essa ordem para a requisição.
//   #/admin/materials?ver=categorias: as categorias do inventário (criar, nome, ícone, tipo e excluir).
Views.adminMaterials = async function adminMaterials(el) {
  const u = currentUser();
  if (!Roles.can(u, 'materials.manage')) {
    location.hash = '#/dashboard';
    toast('Seu perfil não pode editar a lista de materiais.', 'warning');
    return;
  }
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  if (qs.get('ver') === 'categorias') return Views.adminMaterials.categorias(el);
  const tipo = MAT_TIPOS[qs.get('tipo')] ? qs.get('tipo') : '';
  const sugPedida = qs.get('sugestao');
  await InvCat.carregar();
  const CRITERIOS = { ordem: 'Ordem da requisição', cat: Inv.ligado() ? 'Categoria no inventário' : 'Categoria', ico: 'Ícone', az: 'Ordem alfabética' };
  el.innerHTML = `
    <div class="alert alert-info small mb-3"><i class="bi bi-box-seam me-1"></i>
      É a lista do chamado <b>📦 Requisição de materiais</b>, em 3 tipos:
      ${Object.entries(MAT_TIPOS).map(([k, v]) => `<b>${v.plural.toLowerCase()}</b> (${v.ex})`).join(', ').replace(/, ([^,]*)$/, ' e $1')}.
      A pessoa pode misturar os tipos no mesmo pedido. Desative o que não estiver mais disponível: some da lista, mas os pedidos antigos continuam.</div>
    <section class="card panel-card mb-3 d-none mat-sug" id="mat-sug"></section>
    <div class="d-flex flex-wrap gap-2 align-items-center mb-2 mat-barra">
      <div class="seg" role="group" aria-label="Tipo de material">${[['', 'Todos'], ...Object.entries(MAT_TIPOS).map(([k, v]) => [k, v.plural])]
        .map(([k, n]) => `<button type="button" data-ir="${k}" class="${tipo === k ? 'active' : ''}">${k ? `<i class="bi ${MAT_TIPOS[k].icone}"></i> ` : ''}${n}</button>`).join('')}</div>
      <div class="iv-busca flex-grow-1" style="max-width:320px"><i class="bi bi-search"></i><input class="form-control form-control-sm" id="mat-q" placeholder="Buscar material"></div>
      <div class="ms-auto d-flex flex-wrap gap-2">
        <a class="btn btn-outline-secondary btn-sm ${Inv.ligado() ? '' : 'd-none'}" id="btn-cats" href="#/admin/materials?ver=categorias"><i class="bi bi-tags"></i> Categorias do inventário</a>
        <button class="btn btn-primary btn-sm" id="btn-new-mat"><i class="bi bi-plus-lg"></i> Novo ${tipo ? MAT_TIPOS[tipo].nome.toLowerCase() : 'material'}</button>
      </div>
    </div>
    <div class="mat-ordem-barra mb-2" id="mat-ordem-barra">
      <label class="small text-muted mb-0" for="mat-ordem"><i class="bi bi-sort-down"></i> Ordenar por</label>
      <select class="form-select form-select-sm" id="mat-ordem">${Object.entries(CRITERIOS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
      <span class="mat-ordem-aviso d-none" id="mat-ordem-aviso">Prévia: a requisição ainda mostra a ordem de antes.</span>
      <button type="button" class="btn btn-sm btn-primary d-none" id="mat-ordem-salvar"><i class="bi bi-check2"></i> Usar esta ordem na requisição</button>
    </div>
    <div class="card panel-card"><div class="table-responsive"><table class="table table-hover align-middle mb-0">
      <thead><tr><th>Ordem</th><th>Material</th><th>Tipo e categoria</th><th>Unidade</th><th>Já pedido</th><th>Status</th><th class="text-end">Ações</th></tr></thead>
      <tbody id="mat-body"><tr><td colspan="7">${spinner()}</td></tr></tbody>
    </table></div></div>`;
  el.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/admin/materials${b.dataset.ir ? `?tipo=${b.dataset.ir}` : ''}`; }));

  let lista = []; let sugestoes = [];
  // a ordem: o tipo primeiro (como na requisição) e, dentro dele, o critério escolhido
  const TIPO_POS = { equipamento: 1, periferico: 2, consumivel: 3 };
  const porNome = (a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR', { sensitivity: 'base' });
  const catPos = (k) => { const i = InvCat.lista.findIndex((c) => c.chave === k); return i < 0 ? 999 : i; };
  const icoPos = (m) => { const i = ICONES_ORDEM.indexOf(matIcone(m)); return i < 0 ? 999 : i; };
  const ordenar = (l, crit) => [...l].sort((a, b) => ((TIPO_POS[a.tipo] || 9) - (TIPO_POS[b.tipo] || 9))
    || (crit === 'cat' ? catPos(a.asset_type) - catPos(b.asset_type) : 0)
    || (crit === 'ico' ? icoPos(a) - icoPos(b) || matIcone(a).localeCompare(matIcone(b)) : 0)
    || (crit === 'ordem' ? (a.sort_order || 0) - (b.sort_order || 0) : 0)
    || porNome(a, b));
  const criterio = () => el.querySelector('#mat-ordem').value;
  const daAba = () => lista.filter((m) => !tipo || m.tipo === tipo);
  const catDe = (m) => m.asset_type || InvCat.padraoDoTipo(m.tipo);
  const pintar = () => {
    const q = (el.querySelector('#mat-q').value || '').trim().toLowerCase();
    const crit = criterio();
    const todos = ordenar(daAba(), crit);
    const novaPos = new Map(todos.map((m, i) => [m.id, (i + 1) * 10]));
    const ver = todos.filter((m) => !q || `${m.name} ${m.description || ''}`.toLowerCase().includes(q));
    const previa = crit !== 'ordem';
    el.querySelector('#mat-ordem-salvar').classList.toggle('d-none', !previa || !todos.length);
    el.querySelector('#mat-ordem-aviso').classList.toggle('d-none', !previa || !todos.length);
    // por categoria ou por ícone: uma linha de título a cada grupo
    let chaveAntes = null;
    const titulo = (m) => {
      if (crit !== 'cat' && crit !== 'ico') return '';
      const chave = `${m.tipo}|${crit === 'cat' ? catDe(m) : matIcone(m)}`;
      if (chave === chaveAntes) return '';
      chaveAntes = chave;
      const n = ver.filter((x) => `${x.tipo}|${crit === 'cat' ? catDe(x) : matIcone(x)}` === chave).length;
      const [ic, nome] = crit === 'cat' ? [INV_ICONES[catDe(m)] || 'bi-box', INV_TYPES[catDe(m)] || catDe(m)] : [matIcone(m), iconeNome(matIcone(m)) || 'Ícone'];
      return `<tr class="mat-grupo-linha"><td colspan="7"><i class="bi ${ic}"></i> ${esc(nome)}${!tipo ? ` <span class="text-muted">· ${esc(MAT_TIPOS[m.tipo]?.plural || '')}</span>` : ''} <small>${n}</small></td></tr>`;
    };
    document.getElementById('mat-body').innerHTML = ver.map((m) => `${titulo(m)}
      <tr>
        <td class="text-muted text-nowrap">${previa && novaPos.get(m.id) !== m.sort_order ? `<s>${m.sort_order}</s> <b class="mat-ord-nova">${novaPos.get(m.id)}</b>` : m.sort_order}</td>
        <td><div class="mat-nome-cel"><span class="mat-thumb">${matFotoUrl(m) ? `<img src="${matFotoUrl(m)}" alt="" loading="lazy">` : `<i class="bi ${matIcone(m)}"></i>`}</span>
          <span><strong>${esc(m.name)}</strong>${m.description ? `<br><small class="text-muted">${esc(m.description)}</small>` : ''}</span></div></td>
        <td>${matTipoTag(m.tipo)}<small class="d-block text-muted mat-cat-tx"><i class="bi ${INV_ICONES[catDe(m)] || 'bi-box'}"></i> ${esc(INV_TYPES[catDe(m)] || catDe(m))}</small></td>
        <td>${esc(m.unit || 'un')}</td>
        <td><span class="tg ${m.pedidos ? 'tg-teal' : 'tg-gray'}">${m.pedidos} vez(es)</span></td>
        <td>${m.active ? '<span class="tg tg-green">Disponível</span>' : '<span class="tg tg-gray">Indisponível</span>'}</td>
        <td class="text-end text-nowrap">
          <button class="btn btn-sm btn-outline-primary mat-edit" data-id="${m.id}" title="Editar"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-sm btn-outline-danger mat-del" data-id="${m.id}" title="Remover"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`).join('') || `<tr><td colspan="7" class="text-center py-4 text-muted">Nenhum ${tipo ? MAT_TIPOS[tipo].nome.toLowerCase() : 'material'} ${q ? 'encontrado' : 'cadastrado'}.</td></tr>`;
    el.querySelectorAll('.mat-edit').forEach((b) => b.addEventListener('click', () => abrir(lista.find((x) => String(x.id) === b.dataset.id))));
    el.querySelectorAll('.mat-del').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Remover material', body: 'Se já foi pedido em algum chamado, ele só fica indisponível.', confirmText: 'Remover', danger: true });
      if (!ok) return;
      try { const r = await API.del('/materials/' + b.dataset.id); toast(r.message || 'Removido.', 'warning'); load(); } catch (e) { showError(e); }
    }));
  };
  el.querySelector('#mat-ordem').addEventListener('change', pintar);
  // grava a ordem da prévia: a requisição passa a mostrar os itens assim (dentro de cada tipo)
  el.querySelector('#mat-ordem-salvar').addEventListener('click', async () => {
    const crit = criterio();
    const ids = ordenar(daAba(), crit).map((m) => m.id);
    const ok = await confirmDialog({
      title: 'Usar esta ordem na requisição?',
      body: `Os ${ids.length} ${tipo ? MAT_TIPOS[tipo].plural.toLowerCase() : 'materiais'} ficam em ${CRITERIOS[crit].toLowerCase()} na Requisição de materiais (dentro de cada tipo). A ordem de agora é trocada por essa.`,
      confirmText: 'Usar esta ordem',
    });
    if (!ok) return;
    try {
      await API.put('/materials/ordem', { ids });
      el.querySelector('#mat-ordem').value = 'ordem';
      toast('Ordem salva: a requisição mostra os itens assim.', 'success');
      load();
    } catch (e) { showError(e); }
  });
  // sugestões dos usuários (o que não estava na lista quando abriram a requisição)
  const pintarSugestoes = () => {
    const box = document.getElementById('mat-sug');
    box.classList.toggle('d-none', !sugestoes.length);
    if (!sugestoes.length) return;
    box.innerHTML = `<div class="dp-bloco-cab"><span><i class="bi bi-lightbulb"></i> Sugestões dos usuários <span class="tg tg-amber">${sugestoes.length}</span></span>
        <small class="text-muted">itens que não estavam na lista · cadastre e o item já entra no pedido de quem sugeriu</small></div>
      <div class="mat-sug-lista">${sugestoes.map((s) => `<div class="mat-sug-it">
        <span class="mat-sug-tx"><b>${esc(s.name)}</b> <span class="text-muted">· ${s.quantity} un</span> ${s.tipo ? matTipoTag(s.tipo) : ''}
          <small class="d-block text-muted">${esc(s.pedido_por || '—')}${s.location_name ? ` · ${esc(s.location_name)}` : ''} · <a href="#/tickets/${s.ticket_id}">chamado #${s.ticket_id}</a> · ${esc(fmt.timeAgo(s.created_at))}</small></span>
        <button type="button" class="btn btn-sm btn-primary" data-sug="${s.id}"><i class="bi bi-plus-lg"></i> Cadastrar</button></div>`).join('')}</div>`;
    box.querySelectorAll('[data-sug]').forEach((b) => b.addEventListener('click', () => abrir(null, sugestoes.find((s) => String(s.id) === b.dataset.sug))));
  };
  const load = async () => {
    try {
      [lista, sugestoes] = await Promise.all([API.get('/materials?all=true'), API.get('/materials/sugestoes').catch(() => [])]);
      pintar(); pintarSugestoes();
    } catch (e) { showError(e); }
  };
  el.querySelector('#mat-q').addEventListener('input', pintar);

  // sug: a sugestão de alguém (o formulário já vem preenchido com ela)
  function abrir(m, sug = null) {
    const tipoIni = (m && m.tipo) || (sug && sug.tipo) || tipo || 'periferico';
    let icone = (m && m.icone) || ''; // '' = automático
    const opcoesCat = (t, atual) => {
      const l = InvCat.doGrupo(t);
      const sel = l.some((c) => c.chave === atual) ? atual : InvCat.padraoDoTipo(t);
      return l.map((c) => `<option value="${esc(c.chave)}" ${c.chave === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
    };
    const md = document.createElement('div');
    md.className = 'modal fade';
    md.innerHTML = `<div class="modal-dialog modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h6>${m ? 'Editar' : 'Novo'} material${sug ? ' (sugestão)' : ''}</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        ${sug ? `<div class="aviso-org mb-3"><i class="bi bi-lightbulb"></i> Sugestão de <b>${esc(sug.pedido_por || 'alguém')}</b> no chamado <b>#${sug.ticket_id}</b> (${sug.quantity} un).
          Ao salvar, o material entra na lista e já fica no pedido dessa pessoa, que é avisada.</div>` : ''}
        <div class="mat-foto-box mb-2">
          <div class="mat-foto" id="m-foto-prev"></div>
          <div class="mat-foto-acoes">
            <label class="btn btn-sm btn-outline-primary mb-0"><i class="bi bi-camera"></i> <span id="m-foto-txt">${matFotoUrl(m) ? 'Trocar foto' : 'Colocar foto'}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" id="m-foto" hidden></label>
            <button type="button" class="btn btn-sm btn-outline-danger ${matFotoUrl(m) ? '' : 'd-none'}" id="m-foto-del"><i class="bi bi-trash"></i> Excluir foto</button>
            <small class="text-muted d-block mt-1">Ajuda a pessoa a reconhecer o item na requisição. JPG, PNG ou WEBP até 5 MB. Sem foto, aparece o ícone.</small>
          </div>
        </div>
        <div class="mat-ico-campo mb-3">
          <div class="mat-ico-linha">
            <span class="mat-ico-ver" id="m-ico-ver" aria-hidden="true"></span>
            <span class="mat-ico-tx"><b>Ícone</b><small id="m-ico-nome"></small></span>
            <button type="button" class="btn btn-sm btn-outline-secondary" id="m-ico-abrir" aria-expanded="false" aria-controls="m-ico-box"><i class="bi bi-grid-3x3-gap"></i> Escolher ícone</button>
          </div>
          <div class="d-none mt-2" id="m-ico-box"></div>
        </div>
        <label class="form-label small">Tipo *</label>
        <div class="mat-tipos mb-2">${Object.entries(MAT_TIPOS).map(([k, v]) => `<label class="mat-tipo-op ${k === tipoIni ? 'on' : ''}"><input type="radio" name="m-tipo" value="${k}" ${k === tipoIni ? 'checked' : ''}>
          <i class="bi ${v.icone}"></i><span><b>${v.nome}</b><small>${esc(v.ex)}</small></span></label>`).join('')}</div>
        <div class="row">
          <div class="col-8 mb-2"><label class="form-label small">Nome *</label>
            <input class="form-control" id="m-name" value="${esc((m && m.name) || (sug && sug.name) || '')}" placeholder="Ex.: Toner HP 85A"></div>
          <div class="col-4 mb-2"><label class="form-label small">Unidade</label>
            <input class="form-control" id="m-unit" value="${esc((m && m.unit) || '')}" placeholder="un, caixa, resma"></div>
        </div>
        <div class="mb-2" id="m-inv-box"><label class="form-label small" for="m-inv">${Inv.ligado() ? 'Categoria no inventário' : 'Categoria'}</label>
          <select class="form-select" id="m-inv">${opcoesCat(tipoIni, m && m.asset_type)}</select>
          ${Inv.ligado() ? '<small class="text-muted">É onde o item aparece no inventário quando chega. As categorias você muda em <a href="#/admin/materials?ver=categorias" data-bs-dismiss="modal">Categorias do inventário</a>.</small>' : ''}</div>
        <div class="mb-2"><label class="form-label small">Detalhe (opcional)</label>
          <input class="form-control" id="m-desc" value="${esc((m && m.description) || '')}" placeholder="Ex.: para as impressoras do caixa"></div>
        <div class="row">
          <div class="col-4 mb-2"><label class="form-label small">Ordem</label>
            <input class="form-control" id="m-ord" type="number" value="${esc(String((m && m.sort_order) || 0))}"></div>
          <div class="col-8 mb-2 d-flex align-items-end"><label class="form-check">
            <input class="form-check-input" type="checkbox" id="m-active" ${!m || m.active ? 'checked' : ''}>
            <span class="form-check-label small">Disponível para pedir</span></label></div>
        </div>
      </div>
      <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="m-save">${sug ? 'Cadastrar e colocar no pedido' : 'Salvar'}</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const modal = new bootstrap.Modal(md);
    md.addEventListener('hidden.bs.modal', () => md.remove());
    const tipoAgora = () => md.querySelector('[name="m-tipo"]:checked').value;
    const comoEsta = () => ({ name: md.querySelector('#m-name').value, tipo: tipoAgora(), asset_type: md.querySelector('#m-inv').value });
    const iconeAuto = () => matIcone(comoEsta(), { auto: true });
    // foto: escolher mostra na hora; remover volta para o ícone (grava ao salvar)
    let novaFoto = null; let tirarFoto = false; let previa = null;
    let temFoto = !!matFotoUrl(m);
    const prev = md.querySelector('#m-foto-prev');
    const pintarIcone = () => {
      const ic = icone || iconeAuto();
      md.querySelector('#m-ico-ver').innerHTML = `<i class="bi ${ic}"></i>`;
      md.querySelector('#m-ico-nome').textContent = icone ? `${iconeNome(icone) || 'Escolhido'} (escolhido)` : `Automático: ${iconeNome(ic) || 'pelo nome e pela categoria'}`;
      const auto = md.querySelector('#m-ico-box .ico-pick-auto i');
      if (auto) auto.className = `bi ${iconeAuto()}`;
      if (!temFoto) prev.innerHTML = `<i class="bi ${ic}"></i>`;
    };
    if (temFoto) prev.innerHTML = `<img src="${matFotoUrl(m)}" alt="Foto do material">`;
    md.querySelector('#m-ico-box').innerHTML = IconePicker.html(icone, { auto: { icone: iconeAuto(), rotulo: 'Automático (pelo nome e pela categoria)' } });
    IconePicker.ligar(md.querySelector('#m-ico-box'), (ic) => { icone = ic; pintarIcone(); });
    md.querySelector('#m-ico-abrir').addEventListener('click', (e) => {
      const box = md.querySelector('#m-ico-box');
      const abre = box.classList.contains('d-none');
      box.classList.toggle('d-none', !abre);
      e.currentTarget.setAttribute('aria-expanded', String(abre));
      e.currentTarget.innerHTML = abre ? '<i class="bi bi-chevron-up"></i> Fechar' : '<i class="bi bi-grid-3x3-gap"></i> Escolher ícone';
      if (abre) box.querySelector('[data-ico-q]')?.focus();
    });
    md.querySelectorAll('[name="m-tipo"]').forEach((r) => r.addEventListener('change', () => {
      md.querySelectorAll('.mat-tipo-op').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
      md.querySelector('#m-inv').innerHTML = opcoesCat(tipoAgora(), md.querySelector('#m-inv').value);
      pintarIcone();
    }));
    md.querySelector('#m-inv').addEventListener('change', pintarIcone);
    md.querySelector('#m-name').addEventListener('input', pintarIcone);
    pintarIcone();
    md.querySelector('#m-foto').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('A foto passa de 5 MB.', 'warning'); e.target.value = ''; return; }
      novaFoto = f; tirarFoto = false; temFoto = true;
      if (previa) URL.revokeObjectURL(previa);
      previa = URL.createObjectURL(f);
      prev.innerHTML = `<img src="${previa}" alt="Foto do material">`;
      md.querySelector('#m-foto-del').classList.remove('d-none'); md.querySelector('#m-foto-txt').textContent = 'Trocar foto';
    });
    md.querySelector('#m-foto-del').addEventListener('click', () => {
      novaFoto = null; tirarFoto = !!(m && m.foto_path); temFoto = false; md.querySelector('#m-foto').value = '';
      pintarIcone();
      md.querySelector('#m-foto-del').classList.add('d-none'); md.querySelector('#m-foto-txt').textContent = 'Colocar foto';
    });
    md.querySelector('#m-save').onclick = async () => {
      const t = tipoAgora();
      const body = {
        name: md.querySelector('#m-name').value.trim(), unit: md.querySelector('#m-unit').value.trim(),
        description: md.querySelector('#m-desc').value.trim(), sort_order: parseInt(md.querySelector('#m-ord').value, 10) || 0,
        active: md.querySelector('#m-active').checked, tipo: t, asset_type: md.querySelector('#m-inv').value || null, icone: icone || null,
      };
      if (sug) body.de_sugestao = sug.id;
      if (!body.name) { toast('Informe o nome.', 'warning'); return; }
      try {
        const salvo = m ? await API.patch('/materials/' + m.id, body) : await API.post('/materials', body);
        const id = (salvo && salvo.id) || (m && m.id);
        if (id && novaFoto) { const fd = new FormData(); fd.append('foto', novaFoto); await API.post(`/materials/${id}/foto`, fd, true); }
        else if (id && tirarFoto) await API.del(`/materials/${id}/foto`);
        modal.hide();
        toast(sug ? `Cadastrado. Já entrou no pedido #${sug.ticket_id} e ${sug.pedido_por || 'a pessoa'} foi avisado(a).` : 'Material salvo.', 'success');
        await carregarIconesMat();
        load();
      } catch (e) { showError(e); }
    };
    modal.show();
  }
  document.getElementById('btn-new-mat').onclick = () => abrir(null);
  await load();
  // veio do aviso de sugestão: abre a sugestão pedida (ou mostra o quadro de sugestões)
  if (sugPedida) { const s = sugestoes.find((x) => String(x.id) === String(sugPedida)); if (s) abrir(null, s); }
  else if (qs.get('sugestoes') && sugestoes.length) document.getElementById('mat-sug').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

// ---------------- Categorias do inventário (03/12/2026) ----------------
// #/admin/materials?ver=categorias: as categorias dos 3 tipos de item (equipamento, periférico e consumível).
//   Criar, mudar o nome, o ícone e o tipo, e excluir (os itens, materiais e pedidos dela vão para outra do mesmo tipo).
//   As do sistema (com cadeado) mudam de nome e de ícone, mas não de tipo e não são excluídas.
Views.adminMaterials.categorias = async function categorias(el) {
  el.innerHTML = `
    <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
      <a class="btn btn-sm btn-outline-secondary" href="#/admin/materials"><i class="bi bi-arrow-left"></i> Voltar aos materiais</a>
      <button class="btn btn-primary btn-sm ms-auto" id="cat-nova"><i class="bi bi-plus-lg"></i> Nova categoria</button>
    </div>
    <div class="alert alert-info small mb-3"><i class="bi bi-tags me-1"></i>
      Todo item do inventário e todo material tem uma categoria: é a aba onde ele aparece no inventário, com o ícone dela.
      Cada categoria é de um tipo: <b>equipamento</b>, <b>periférico</b> ou <b>consumível</b>.
      As do sistema (<i class="bi bi-lock-fill"></i>) mudam de nome e de ícone, mas não são excluídas.</div>
    <div id="cat-grupos">${spinner()}</div>`;
  let lista = [];
  const carregar = async () => {
    try {
      lista = await API.get('/inv-categorias');
      InvCat.aplicar(lista);
      pintar();
    } catch (e) { showError(e); }
  };
  const pintar = () => {
    const box = el.querySelector('#cat-grupos');
    box.innerHTML = Object.entries(MAT_TIPOS).map(([g, t]) => {
      const doGrupo = lista.filter((c) => c.grupo === g);
      return `<section class="card panel-card mb-3 cat-inv-grupo" data-grupo="${g}">
        <div class="dp-bloco-cab"><span><i class="bi ${t.icone}"></i> ${t.plural} <small class="text-muted">${doGrupo.length} categoria(s)</small></span>
          <button type="button" class="btn btn-sm btn-outline-primary" data-nova="${g}"><i class="bi bi-plus-lg"></i> Nova em ${t.plural.toLowerCase()}</button></div>
        <div class="cat-inv-lista">${doGrupo.map((c) => `<div class="cat-inv-it">
            <span class="cat-inv-ico"><i class="bi ${esc(c.icone)}"></i></span>
            <span class="cat-inv-tx"><b>${esc(c.nome)}${c.protegida ? ' <i class="bi bi-lock-fill text-muted" title="Categoria do sistema: muda o nome e o ícone, mas não é excluída"></i>' : ''}</b>
              <small>${c.itens || 0} ${c.itens === 1 ? 'item' : 'itens'} no inventário · ${c.materiais || 0} material(is)</small></span>
            <span class="cat-inv-acoes">
              <button type="button" class="btn btn-sm btn-outline-primary" data-editar="${esc(c.chave)}" title="Editar ${esc(c.nome)}" aria-label="Editar ${esc(c.nome)}"><i class="bi bi-pencil"></i></button>
              <button type="button" class="btn btn-sm btn-outline-danger" data-excluir="${esc(c.chave)}" ${c.protegida ? 'disabled title="Categoria do sistema: não dá para excluir"' : `title="Excluir ${esc(c.nome)}"`} aria-label="Excluir ${esc(c.nome)}"><i class="bi bi-trash"></i></button>
            </span></div>`).join('') || '<div class="text-muted small p-3">Nenhuma categoria. Crie a primeira.</div>'}</div>
      </section>`;
    }).join('');
    box.querySelectorAll('[data-nova]').forEach((b) => b.addEventListener('click', () => editar(null, b.dataset.nova)));
    box.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => editar(lista.find((c) => c.chave === b.dataset.editar))));
    box.querySelectorAll('[data-excluir]').forEach((b) => b.addEventListener('click', () => excluir(lista.find((c) => c.chave === b.dataset.excluir))));
  };
  el.querySelector('#cat-nova').addEventListener('click', () => editar(null, 'equipamento'));

  // criar ou mudar: nome, tipo e ícone
  function editar(c, grupoNovo) {
    let icone = (c && c.icone) || 'bi-box';
    const grupo = (c && c.grupo) || grupoNovo || 'equipamento';
    const md = document.createElement('div');
    md.className = 'modal fade';
    md.innerHTML = `<div class="modal-dialog modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h6>${c ? 'Editar categoria' : 'Nova categoria'}</h6><button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <div class="cat-inv-prev mb-3"><span class="cat-inv-ico grande" id="ci-prev"><i class="bi ${esc(icone)}"></i></span>
          <span><b id="ci-prev-nome">${esc((c && c.nome) || 'Nova categoria')}</b><small id="ci-prev-ico">${esc(iconeNome(icone) || '')}</small></span></div>
        <label class="form-label small" for="ci-nome">Nome *</label>
        <input class="form-control mb-3" id="ci-nome" maxlength="60" value="${esc((c && c.nome) || '')}" placeholder="Ex.: Cabos e adaptadores">
        <label class="form-label small">Tipo *</label>
        <div class="mat-tipos mb-1">${Object.entries(MAT_TIPOS).map(([k, v]) => `<label class="mat-tipo-op ${k === grupo ? 'on' : ''}"><input type="radio" name="ci-grupo" value="${k}" ${k === grupo ? 'checked' : ''} ${c && c.protegida ? 'disabled' : ''}>
          <i class="bi ${v.icone}"></i><span><b>${v.nome}</b><small>${esc(v.ex)}</small></span></label>`).join('')}</div>
        ${c && c.protegida ? '<small class="text-muted d-block mb-3"><i class="bi bi-lock-fill"></i> Categoria do sistema: o tipo não muda.</small>' : '<div class="mb-3"></div>'}
        <label class="form-label small">Ícone *</label>
        <div id="ci-icones">${IconePicker.html(icone)}</div>
      </div>
      <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-primary" id="ci-salvar">${c ? 'Salvar' : 'Criar categoria'}</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const modal = new bootstrap.Modal(md);
    md.addEventListener('hidden.bs.modal', () => md.remove());
    IconePicker.ligar(md.querySelector('#ci-icones'), (ic) => {
      icone = ic;
      md.querySelector('#ci-prev').innerHTML = `<i class="bi ${ic}"></i>`;
      md.querySelector('#ci-prev-ico').textContent = iconeNome(ic);
    });
    md.querySelector('#ci-nome').addEventListener('input', (e) => { md.querySelector('#ci-prev-nome').textContent = e.target.value.trim() || 'Nova categoria'; });
    md.querySelectorAll('[name="ci-grupo"]').forEach((r) => r.addEventListener('change', () => {
      md.querySelectorAll('.mat-tipo-op').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
    }));
    md.querySelector('#ci-salvar').addEventListener('click', async () => {
      const body = { nome: md.querySelector('#ci-nome').value.trim(), icone, grupo: md.querySelector('[name="ci-grupo"]:checked').value };
      if (!body.nome) { toast('Informe o nome da categoria.', 'warning'); md.querySelector('#ci-nome').focus(); return; }
      if (c && c.protegida) delete body.grupo;
      try {
        if (c) await API.patch(`/inv-categorias/${encodeURIComponent(c.chave)}`, body);
        else await API.post('/inv-categorias', body);
        modal.hide();
        toast(c ? 'Categoria salva.' : 'Categoria criada.', 'success');
        carregar();
      } catch (e) { showError(e); }
    });
    modal.show();
    setTimeout(() => md.querySelector('#ci-nome').focus(), 300);
  }

  // excluir: sem uso, só confirma; em uso, pergunta para qual categoria (do mesmo tipo) vão os itens
  async function excluir(c, usoServidor = null) {
    if (!c || c.protegida) return;
    const itens = usoServidor ? usoServidor.itens : c.itens || 0;
    const mats = usoServidor ? usoServidor.materiais : c.materiais || 0;
    const peds = usoServidor ? usoServidor.pedidos : 0;
    if (!itens && !mats && !peds) {
      const ok = await confirmDialog({ title: `Excluir a categoria ${c.nome}?`, body: 'Ela não tem itens nem materiais.', confirmText: 'Excluir', danger: true });
      if (!ok) return;
      try { await API.del(`/inv-categorias/${encodeURIComponent(c.chave)}`); toast('Categoria excluída.', 'warning'); carregar(); }
      catch (e) { if (e.data && e.data.uso) excluir(c, e.data.uso); else showError(e); }
      return;
    }
    const destinos = lista.filter((x) => x.grupo === c.grupo && x.chave !== c.chave);
    const md = document.createElement('div');
    md.className = 'modal fade';
    md.innerHTML = `<div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><h6>Excluir a categoria ${esc(c.nome)}</h6><button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <p class="mb-2">Estão nela: ${[itens ? `<b>${itens}</b> ${itens === 1 ? 'item' : 'itens'} do inventário` : '', mats ? `<b>${mats}</b> material(is)` : '', peds ? `<b>${peds}</b> linha(s) de pedido` : ''].filter(Boolean).join(', ')}.</p>
        <label class="form-label small" for="ce-dest">Para qual categoria eles vão?</label>
        <select class="form-select" id="ce-dest">${destinos.map((x) => `<option value="${esc(x.chave)}">${esc(x.nome)}</option>`).join('')}</select>
        <small class="text-muted">Só aparecem as categorias do mesmo tipo (${esc(MAT_TIPOS[c.grupo]?.nome.toLowerCase() || '')}).</small>
      </div>
      <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button class="btn btn-danger" id="ce-ok" ${destinos.length ? '' : 'disabled'}>Mover e excluir</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const modal = new bootstrap.Modal(md);
    md.addEventListener('hidden.bs.modal', () => md.remove());
    md.querySelector('#ce-ok').addEventListener('click', async () => {
      const dest = md.querySelector('#ce-dest').value;
      try {
        await API.del(`/inv-categorias/${encodeURIComponent(c.chave)}?mover_para=${encodeURIComponent(dest)}`);
        modal.hide();
        toast(`Categoria excluída. Os itens foram para ${lista.find((x) => x.chave === dest)?.nome || 'a outra categoria'}.`, 'warning');
        carregar();
      } catch (e) { showError(e); }
    });
    modal.show();
  }
  await carregar();
};
