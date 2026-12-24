// Utilidades de data
const fmt = {
  date(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  },
  dateTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  },
  timeAgo(iso) {
    if (!iso) return '—';
    const d = new Date(iso).getTime();
    const s = Math.floor((Date.now() - d) / 1000);
    if (s < 60) return 'agora';
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
    if (s < 172800) return 'há 1 dia';
    return `há ${Math.floor(s / 86400)} dias`;
  },
  bytes(n) {
    if (n === null || n === undefined) return '—';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0, v = Number(n) || 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
  },
};

const LABELS = {
  status: { 1: 'Novo', 2: 'Atribuído', 3: 'Em andamento', 4: 'Em pausa', 5: 'Resolvido', 6: 'Fechado', 7: 'Cancelado' },
  // motivos da pausa e do encerramento pelo próprio usuário
  pausa: { peca: 'Aguardando peça ou compra', usuario: 'Aguardando o usuário', fornecedor: 'Aguardando fornecedor ou terceiro', agendado: 'Visita agendada', outro: 'Outro' },
  encerraUsuario: { resolvido: 'Já foi resolvido', sozinho: 'Resolvi sozinho', engano: 'Aberto por engano', repetido: 'Chamado repetido', nao_preciso: 'Não preciso mais', outro: 'Outro motivo' },
  // um nome só para a mesma coisa: a urgência do chamado
  priority: { 1: 'Requisição', 2: 'Operação prejudicada', 3: 'Parada iminente', 4: 'Operação parada' },
  role: {
    admin: 'Administrador Mestre', admin_local: 'Gestor', moderator: 'Moderador',
    technician: 'Técnico', client: 'Cliente',
  },
  clientLevel: { 1: 'Usuário', 2: 'Gestor' },
  history: {
    created: 'Chamado criado', status: 'Situação alterada', reopened: 'Chamado reaberto',
    marked_resolved: 'Usuário avisou que resolveu', closed_by_requester: 'Encerrado pelo usuário',
    fechado_sozinho: 'Fechado sozinho (acabou o prazo para reabrir)', prazo_pausa: 'Prazo (SLA) andou pelo tempo em pausa', prazo_urgencia: 'Prazo (SLA) acompanhou a urgência',
    integracao: 'Veio do SGO', avaliacao_sgo: 'Avaliação do SGO', reaberto_sgo: 'Reaberto pelo SGO',
    technician: 'Técnico', moderator: 'Moderador', category: 'Categoria', impact: 'Urgência',
    entity: 'Empresa',
    priority: 'Urgência', location: 'Local', needed_by: 'Data de necessidade',
    estimated_at: 'Previsão de atendimento', due_at: 'Prazo (SLA)', asset: 'Equipamento',
    title: 'Título', description: 'Descrição alterada', watcher_added: 'Observador adicionado',
    watcher_removed: 'Observador removido', materials_added: 'Item pedido para o chamado', material_qtd: 'Quantidade de item mudou', material_volta: 'Item voltou de etapa', fechamento_solicitado: 'Fechamento solicitado', fechamento_retirado: 'Solicitação de fechamento retirada', ocorrencia_registrada: 'Ocorrência registrada', ocorrencia_ligada: 'Ocorrência ligada ao chamado', ocorrencia_desligada: 'Ocorrência tirada do chamado', ocorrencia_apagada: 'Ocorrência apagada', material_removed: 'Item tirado do pedido', solution: 'Solução registrada',
    approved: 'Solução aprovada', rejected: 'Solução reprovada', resolution: 'Encerramento',
    // (14/12/2026) editar tudo e os itens do pedido
    contato_nome: 'Nome de quem pediu', contato_cargo: 'Cargo de quem pediu', contato_whatsapp: 'WhatsApp de quem pediu',
    novo_colab_nome: 'Nome do colaborador novo', novo_colab_whatsapp: 'WhatsApp do colaborador novo', material_campos: 'Item do pedido mudou',
  },
  equipmentAction: {
    repaired: 'Reparado / consertado no local',
    adjusted: 'Configurado / ajustado (sem troca de peça)',
    part_replaced: 'Peça trocada',
    replaced: 'Equipamento substituído por outro',
    sent_external: 'Enviado para manutenção externa',
    no_change: 'Nenhuma alteração no equipamento',
    discarded: 'Equipamento descartado / sem conserto',
    no_equipment: 'Não envolveu equipamento',
  },
  approval: { none: '—', pending: 'Aprovação pendente', approved: 'Aprovado', rejected: 'Reprovado' },
};

// Checklist da nota do usuário (cada "sim" = 1 estrela) — nomes curtos para resumo e relatório
const CHECKLIST_NOTA = {
  clara: 'Explicou de forma clara', disponivel: 'Estava disponível e respondeu', orientacoes: 'Seguiu as orientações',
  sem_mau_uso: 'Não foi mau uso nem erro repetido', ajudou: 'Ajudou a mais',
};

// Situação de cada material pedido (Pedidos e no chamado): [nome, ícone]
const PEDIDO_STATUS = {
  solicitado: ['Pedido', 'bi-hourglass-split'], comprado: ['Comprado (a caminho da ORCIM)', 'bi-truck'],
  chegou: ['Separado para rota', 'bi-bag-check'], rota: ['A caminho do local', 'bi-signpost-split'],
  entregue: ['Entregue', 'bi-check2-circle'], cancelado: ['Cancelado', 'bi-x-circle'],
};
const pedidoTag = (st) => { const [nome, ic] = PEDIDO_STATUS[st || 'solicitado'] || [st, 'bi-dot']; return `<span class="pd-tag pd-${esc(st || 'solicitado')}"><i class="bi ${ic}"></i>${esc(nome)}</span>`; };

const STATUS_BADGE = { 1: 'new', 2: 'assigned', 3: 'progress', 4: 'pending', 5: 'solved', 6: 'closed', 7: 'canceled' };
const Views = {};
const PRIO_BADGE = { 1: 'prio-low', 2: 'prio-med', 3: 'prio-high', 4: 'prio-urgent' };

// Anexos: fotos, PDF, Word e Excel sem macro (o servidor confere de novo)
const ANEXO_ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,.pdf,.png,.jpg,.jpeg,.webp,.gif,.heic,.heif,.docx,.xlsx';
const ANEXO_MSG = 'Só é possível anexar fotos, PDF, Word (.docx) ou Excel (.xlsx). Word e Excel com macro (.docm, .xlsm) ou antigos (.doc, .xls) não entram.';
function anexoPermitido(f) {
  return /\.(pdf|png|jpe?g|webp|gif|heic|heif|docx|xlsx)$/i.test(f?.name || '');
}
// Separa os arquivos aceitos; avisa sobre os recusados
function filtrarAnexos(files) {
  const ok = [], ruins = [];
  for (const f of Array.from(files || [])) (anexoPermitido(f) ? ok : ruins).push(f);
  if (ruins.length) toast(`${ruins.map((f) => f.name).join(', ')}: ${ANEXO_MSG}`, 'warning');
  return ok;
}

function badgeStatus(s) {
  return `<span class="badge bd-${STATUS_BADGE[s] || 'new'}">${LABELS.status[s] || s}</span>`;
}
function badgePriority(p) {
  return `<span class="badge ${PRIO_BADGE[p] || 'prio-med'}"><i class="bi bi-flag-fill me-1"></i>${LABELS.priority[p] || p}</span>`;
}

function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// toast(msg, tipo, { acao: { texto, aoClicar }, tempo })
function toast(message, type = 'info', extra = {}) {
  const colors = { info: 'text-bg-primary', success: 'text-bg-success', danger: 'text-bg-danger', warning: 'text-bg-warning' };
  const box = document.getElementById('toast-wrap');
  // (23/12/2026) sem conexão: a faixa do alto já avisa; um aviso só, e nunca o texto em inglês do navegador
  if (window.Conexao) {
    message = Conexao.texto(message);
    if (message === Conexao.LER && Conexao.fora) return;
    if (message === Conexao.GRAVAR && [...box.querySelectorAll('.toast-body')].some((x) => x.textContent === message)) return;
  }
  const t = document.createElement('div');
  t.className = `toast align-items-center border-0 ${colors[type] || colors.info}`;
  t.setAttribute('role', type === 'danger' ? 'alert' : 'status');
  t.setAttribute('aria-live', type === 'danger' ? 'assertive' : 'polite');
  // fundo amarelo: texto e X escuros (contraste)
  const xClaro = type !== 'warning';
  t.innerHTML = `<div class="d-flex align-items-center"><div class="toast-body">${esc(message)}</div>
    ${extra.acao ? `<button type="button" class="btn btn-sm ${xClaro ? 'btn-light' : 'btn-dark'} me-1 toast-acao">${esc(extra.acao.texto)}</button>` : ''}
    <button type="button" class="btn-close ${xClaro ? 'btn-close-white' : ''} me-2 m-auto" data-bs-dismiss="toast" aria-label="Fechar"></button></div>`;
  box.appendChild(t);
  // erro nao some sozinho: fica ate a pessoa fechar
  const bs = new bootstrap.Toast(t, type === 'danger'
    ? { autohide: false }
    : { delay: extra.tempo || (extra.acao ? 8000 : 4500) });
  if (extra.acao) {
    t.querySelector('.toast-acao').addEventListener('click', () => { bs.hide(); extra.acao.aoClicar(); });
  }
  bs.show();
  t.addEventListener('hidden.bs.toast', () => t.remove());
}

function showError(e) {
  const msg = e && e.message ? e.message : 'Erro inesperado.';
  toast(msg, 'danger');
}

// (21/12/2026) design system: o "carregando" das telas e listas é o esqueleto (3 linhas), não a bolinha girando
function spinner() { return esqueleto('mini'); }

// (16/12/2026) tela vazia sempre com a próxima ação: acao = { href, label, icon } (um link) ou nada.
//   Erro de carregar ("Não foi possível...") ganha sozinho o "Tentar de novo".
function emptyState(title, subtitle, icon = 'bi-inbox', acao = null) {
  const a = acao || (/^Não foi possível/.test(title) ? { recarregar: true, label: 'Tentar de novo', icon: 'bi-arrow-clockwise' } : null);
  const bt = !a ? '' : a.href
    ? `<a class="btn btn-primary btn-sm" href="${esc(a.href)}">${a.icon ? `<i class="bi ${a.icon}" aria-hidden="true"></i> ` : ''}${esc(a.label)}</a>`
    : `<button type="button" class="btn btn-outline-secondary btn-sm" data-vazio-acao="recarregar">${a.icon ? `<i class="bi ${a.icon}" aria-hidden="true"></i> ` : ''}${esc(a.label)}</button>`;
  return `<div class="empty-state">
    <i class="bi ${icon}"></i>
    <h5>${esc(title)}</h5>
    <p>${esc((window.Conexao ? Conexao.texto(subtitle) : subtitle) || '')}</p>
    ${bt ? `<div class="empty-state-acao">${bt}</div>` : ''}
  </div>`;
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-vazio-acao="recarregar"]') && typeof router === 'function') router(); });

// (16/12/2026) esqueleto da tela enquanto carrega (no lugar do "Carregando..."): 'lista' (linhas) ou 'tela' (cartões)
function esqueleto(tipo = 'tela') {
  const l = (w, h = 12) => `<span class="esq" style="width:${w};height:${h}px"></span>`;
  const corpo = tipo === 'mini'
    ? [1, 2, 3].map(() => `<div class="esq-linha">${l('34px', 34)}<div class="esq-col">${l('55%', 14)}${l('32%', 10)}</div></div>`).join('')
    : tipo === 'lista'
    ? `<div class="esq-barra">${l('38%', 34)}</div>${[1, 2, 3, 4, 5, 6].map(() => `<div class="esq-linha">${l('34px', 34)}<div class="esq-col">${l('55%', 14)}${l('32%', 10)}</div>${l('70px', 22)}</div>`).join('')}`
    : `<div class="esq-grade">${[1, 2, 3, 4].map(() => `<div class="esq-card">${l('45%', 10)}${l('65%', 26)}</div>`).join('')}</div>
       <div class="esq-card esq-alto">${l('28%', 14)}${l('92%')}${l('84%')}${l('88%')}${l('60%')}</div>`;
  return `<div class="esq-tela" aria-busy="true"><span class="visually-hidden">Carregando…</span>${corpo}</div>`;
}

// Modal de confirmacao generico
// (16/12/2026) ler(m): devolve o que foi escolhido na janela (null = continua aberta, por exemplo com erro num campo)
function confirmDialog({ title, body, confirmText = 'Confirmar', danger = false, ler = null }) {
  return new Promise((resolve) => {
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">${esc(title)}</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
        </div>
        <div class="modal-body">${body || ''}</div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirmOk">${esc(confirmText)}</button>
        </div>
      </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    const done = (val) => { modal.hide(); m.addEventListener('hidden.bs.modal', () => m.remove()); resolve(val); };
    m.querySelector('#confirmOk').onclick = () => { const v = ler ? ler(m) : true; if (v === null || v === undefined) return; done(v); };
    m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(false); });
    modal.show();
  });
}

// (21/12/2026) Pergunta um texto numa janela do sistema (no lugar do prompt() do navegador, que não segue o tema).
//   Devolve o texto (pode ser vazio) ou null se a pessoa cancelar.
async function perguntarTexto({ title, label, valor = '', confirmText = 'Salvar', obrigatorio = false, max = 200 }) {
  const r = await confirmDialog({
    title,
    confirmText,
    body: `<label class="form-label" for="pt-tx">${esc(label)}</label><input class="form-control" id="pt-tx" maxlength="${max}" value="${esc(valor)}" autocomplete="off"><div class="invalid-feedback">Preencha este campo.</div>`,
    ler: (m) => {
      const inp = m.querySelector('#pt-tx'); const v = inp.value.trim();
      if (obrigatorio && !v) { inp.classList.add('is-invalid'); inp.focus(); return null; }
      return v;
    },
  });
  return r === false ? null : r;
}
window.perguntarTexto = perguntarTexto;
document.addEventListener('shown.bs.modal', (e) => { const i = e.target.querySelector('#pt-tx'); if (i) { i.focus(); i.select(); } });

// ---------------- Perfis ----------------
// admin = Administrador Mestre (admin_local antigo = Gestor)
// moderator = Moderador (triagem) | technician = Técnico
// client: client_level 1 = Usuário, 2 = Gestor
const Roles = {
  isMaster: (u) => !!u && u.role === 'admin',
  // o antigo Administrador Local virou Gestor
  isLocalAdmin: (u) => !!u && (u.role === 'admin_local' || (u.role === 'client' && Number(u.client_level) === 2)),
  isModerator: (u) => !!u && u.role === 'moderator',
  isTechnician: (u) => !!u && u.role === 'technician',
  isClient: (u) => !!u && u.role === 'client',
  isManager: (u) => !!u && u.role === 'client' && Number(u.client_level) === 2,
  // Permissoes (vindas do servidor; o Administrador Mestre tem todas)
  can: (u, perm) => !!u && (u.role === 'admin' || (Array.isArray(u.permissions) && u.permissions.includes(perm))),
  // ve chamados de todas as empresas
  isStaff: (u) => Roles.can(u, 'ticket.view_all'),
  // ve notas internas
  isTeam: (u) => Roles.can(u, 'ticket.internal'),
  canSeeDashboard: (u) => Roles.can(u, 'dashboard.view'),
  canSeeInventory: (u) => Roles.can(u, 'inventory.view'),
  canManageUsers: (u) => Roles.can(u, 'users.manage'),
  canManageLocations: (u) => Roles.can(u, 'locations.manage'),
  // perfil Usuário: vê inventário, estoque e manutenções só dos locais que atende (o gestor vê todos).
  //   (09/12/2026) "Locais que atende" no cadastro: só o do cadastro (padrão), alguns locais ou todos os da empresa.
  //   locaisPermitidos: null = sem limite de local; lista = os ids (texto) dos locais que a pessoa atende.
  locaisPermitidos(u) {
    if (!u || u.role !== 'client' || Number(u.client_level) === 2) return null;
    if (u.locais_alcance === 'todos') return null;
    const ids = [u.location_id, ...(u.locais_alcance === 'lista' ? (u.extra_location_ids || []) : [])].map((x) => String(x || '')).filter((x) => x && x !== '0');
    return [...new Set(ids)];
  },
  // preso a um local só (a tela mostra "Seu local" e esconde os filtros de local)
  presoAoLocal: (u) => { const l = Roles.locaisPermitidos(u); return l !== null && l.length <= 1; },
  // limitado a alguns locais (um ou vários)
  restritoALocais: (u) => Roles.locaisPermitidos(u) !== null,
  // (09/12/2026) o perfil Usuário (o comum: posto, setor, pessoa) não vê o inventário da empresa; o gestor e a TI veem
  semInventario: (u) => !!u && u.role === 'client' && Number(u.client_level) !== 2,
  // (09/12/2026) conta de setor: perfil Usuário ligado a um local, que não é a conta do próprio posto (ex.: Escritório Central)
  ehContaDeSetor: (u) => !!u && u.role === 'client' && !!u.conta_setor && !!u.location_id, // (10/12/2026) a marca do cadastro
  // (09/12/2026) usuário do tipo "Local": o usuário do posto, com o mesmo nome do local do cadastro (etiqueta "Local")
  // (14/12/2026) conta de uma pessoa só (não é a do local nem a do setor): o nome de quem pede é o da conta e o WhatsApp fica salvo nela
  ehContaPessoal: (u) => !!u && !Roles.ehContaDeSetor(u) && !Roles.ehUsuarioDoLocal(u),
  ehUsuarioDoLocal: (u) => !!u && u.role === 'client' && !!u.location_id && !!u.location_name && String(u.name || '').trim() === String(u.location_name).trim(),
  label(u) {
    if (!u) return '';
    if (u.role === 'client') return LABELS.clientLevel[u.client_level] || 'Usuário';
    return LABELS.role[u.role] || u.role;
  },
};

// (22/12/2026) Inventário ligado ou desligado em Configurações (só o Administrador Mestre). Desligado, some das telas de todo
//   mundo: menus, botões, campos e textos perguntam aqui. Os dados ficam no banco e voltam quando ele for ligado.
const Inv = {
  ligado: () => window.INVENTARIO_LIGADO !== false,
  // endereços que são só do inventário (um link antigo ou um aviso guardado ainda pode levar a eles)
  tela: (h) => /^#\/(inventario-teste(?!\/pedidos)|inventario|inventory|estoque|manutencao|orcim)(\/|\?|$)/.test(h)
    || /^#\/meus-pedidos\?.*aba=manut/.test(h) || /^#\/admin\/materials\?.*ver=categorias/.test(h) || /^#\/new\?.*manutencao=1/.test(h),
  // os tipos do Abrir chamado sem o que depende do inventário (Solicitar manutenção, qual equipamento, incluir manutenção)
  tipos: (lista) => (Inv.ligado() ? lista : (lista || []).filter((c) => !c.is_manutencao)
    .map((c) => ({ ...c, requires_asset: false, extras: { ...(c.extras || {}), manutencao: false } }))),
  // mudou agora (alguém ligou ou desligou, ou uma resposta do servidor avisou): o menu e a tela aberta acompanham
  mudou(ligado) {
    if (Inv.ligado() === !!ligado) return;
    window.INVENTARIO_LIGADO = !!ligado;
    if (typeof renderNav !== 'function' || !document.getElementById('side-nav')) return;
    renderNav(); activeNav();
    if (Inv.tela(location.hash) && typeof router === 'function') router();
  },
  vazio(u) {
    return emptyState('O inventário está desligado', 'Os itens, o estoque e as manutenções estão guardados e voltam quando ele for ligado.', 'bi-pc-display',
      Roles.isMaster(u) ? { href: '#/admin/settings?ver=inventario', label: 'Abrir Configurações', icon: 'bi-gear' } : { href: '#/', label: 'Ir para o início', icon: 'bi-house-door' });
  },
};
window.Inv = Inv;

// O que um perfil faz, em frases curtas, a partir das permissões marcadas (03/12/2026).
//   perms: lista de chaves. Devolve { pode: [...], nao: [...] }. Usado na prévia de cada perfil em "Perfis e permissões"
//   e na faixa da Visualização de cargos, para bater sempre com o que está salvo (e não com um texto fixo).
function resumoPerfil(perms) {
  const s = new Set(perms || []);
  const tem = (k) => s.has(k);
  const pode = []; const nao = [];
  const linha = (ok, sim, naoTx) => { if (ok) pode.push(sim); else if (naoTx) nao.push(naoTx); };
  if (tem('ticket.view_all')) pode.push('vê os chamados de todas as empresas');
  else if (tem('ticket.view_company')) pode.push('vê os chamados da própria empresa');
  else pode.push('vê só os chamados que abriu');
  linha(tem('ticket.create'), 'abre chamados e pede material', 'abrir chamados');
  linha(tem('ticket.approve'), 'aprova ou reprova a solução');
  linha(tem('ticket.cancel'), 'cancela e reabre os seus chamados');
  linha(tem('ticket.triage'), 'faz a triagem', 'fazer a triagem');
  linha(tem('ticket.assign'), 'escolhe ou troca o técnico', 'escolher o técnico');
  linha(tem('ticket.take'), 'assume chamados sem técnico');
  linha(tem('ticket.work'), 'atende os chamados que estão com ele', 'atender chamados');
  linha(tem('ticket.status_any'), 'muda a situação de qualquer chamado que vê');
  linha(tem('ticket.resolve_direct'), 'fecha sem pedir aprovação', tem('ticket.work') || tem('ticket.status_any') ? 'fechar sem pedir aprovação' : '');
  linha(tem('ticket.internal'), 'lê e escreve notas internas', 'ver as notas internas');
  linha(tem('ticket.manager_note'), 'escreve instruções de gestor');
  linha(tem('ticket.rating'), 'vê causa e nota do encerramento');
  linha(tem('dashboard.view'), 'painel, score de urgência, rotas e relatórios', 'ver o painel e as rotas');
  if (Inv.ligado()) {
    linha(tem('inventory.view'), 'vê o inventário', 'ver o inventário');
    linha(tem('inventory.manage'), 'cadastra e edita equipamentos', tem('inventory.view') ? 'mexer nos equipamentos' : '');
    linha(tem('inventory.secrets'), 'vê as senhas dos equipamentos', tem('inventory.view') ? 'ver as senhas' : '');
    linha(tem('values.view'), 'vê preços, cotações e orçamento', tem('inventory.view') ? 'ver preços e cotações' : '');
    linha(tem('stock.withdraw'), 'dá baixa no estoque');
    linha(tem('stock.transfer'), 'transfere itens entre locais');
  } else { // (22/12/2026) desligado: estas permissões só valem para os pedidos e os preços
    linha(tem('inventory.view'), 'vê os pedidos', 'ver os pedidos');
    linha(tem('inventory.manage'), 'compra e entrega os pedidos');
    linha(tem('values.view'), 'vê preços, cotações e orçamento', tem('inventory.view') ? 'ver preços e cotações' : '');
  }
  linha(tem('stock.report'), tem('values.view') ? 'vê o relatório de custos' : 'vê o relatório de inventário');
  const cad = [['users.manage', 'usuários'], ['locations.manage', 'localizações'], ['materials.manage', 'materiais']].filter(([k]) => tem(k)).map(([, n]) => n);
  if (cad.length) pode.push(`cadastra ${cad.join(', ').replace(/, ([^,]*)$/, ' e $1')}`);
  else nao.push('cadastrar usuários, locais e materiais');
  return { pode, nao };
}

// Tempo entre duas datas em texto curto (ex.: "2 d 3 h", "45 min")
function fmtDuration(fromIso, toIso) {
  if (!fromIso) return '—';
  const ms = (toIso ? new Date(toIso) : new Date()) - new Date(fromIso);
  if (!(ms >= 0)) return '—';
  const min = Math.floor(ms / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

// Urgencia do chamado (nome configuravel) com a cor da prioridade equivalente
function badgeImpact(t) {
  if (!t.impact_name) return badgePriority(t.priority);
  return `<span class="badge ${PRIO_BADGE[t.priority] || 'prio-med'}" title="Nível: ${esc(LABELS.priority[t.priority] || '')}"><i class="bi bi-flag-fill me-1"></i>${esc(t.impact_name)}</span>`;
}

// (22/12/2026) O prazo (SLA) que vale agora: em pausa o relógio para, então o prazo anda junto com o tempo parado
function prazoQueVale(t) {
  if (!t || !t.due_at) return null;
  const parado = Number(t.status) === 4 && t.prazo_parado_em ? Math.max(0, Date.now() - new Date(t.prazo_parado_em).getTime()) : 0;
  return new Date(new Date(t.due_at).getTime() + parado);
}

// Valor legivel no historico do chamado (datas em formato brasileiro)
function fmtHistValue(action, v) {
  if (v === null || v === undefined || v === '') return '';
  if (action === 'estimated_at' || action === 'due_at' || action === 'prazo_pausa' || action === 'prazo_urgencia') return fmt.dateTime(v);
  if (action === 'needed_by') return fmt.date(String(v).slice(0, 10) + 'T12:00:00');
  if (/whatsapp$/.test(action)) return fmtWhatsapp(v);
  return String(v);
}

// Pedido que veio do SGO (integração): selo curto na lista e no quadro
const ORIGEM_SGO = { sgo_postos: 'SGO Postos', sgo_restaurantes: 'SGO Restaurantes' };
const ORIGEM_SGO_NOME = { sgo_postos: 'SGO Operação Postos', sgo_restaurantes: 'SGO Restaurantes' };
// WhatsApp com DDD (03/12/2026). zapDigitos: só os números do celular com o DDD, sem o 55 do Brasil (ex.: 31998765432);
//   '' = vazio, false = sem o DDD ou incompleto. Sempre 11 números: DDD (11 a 99, sem 0) + 9 + 8 números,
//   como (31) 9xxxx-xxxx. fmtWhatsapp: (31) 98765-4321 (também enquanto digita).
function zapDigitos(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 12 && d.startsWith('0')) d = d.slice(1);
  return /^[1-9][1-9]9\d{8}$/.test(d) ? d : false;
}
function fmtWhatsapp(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (!d) return '';
  if (d.length <= 2) return `(${d}`;
  const r = d.slice(2);
  const corte = r.length > 8 ? 5 : 4;
  return `(${d.slice(0, 2)}) ${r.length > corte ? `${r.slice(0, corte)}-${r.slice(corte)}` : r}`;
}
// o link do WhatsApp (abre o WhatsApp do computador ou do celular) com uma mensagem já escrita
const linkWhatsapp = (digitos, texto) => `https://wa.me/55${digitos}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;

// CNPJ com pontuação: 11.222.333/0001-81 (vai pondo conforme digita; aceita o CNPJ com letras)
function fmtCnpj(v) {
  const c = String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14);
  return [[0, 2, ''], [2, 5, '.'], [5, 8, '.'], [8, 12, '/'], [12, 14, '-']].map(([a, z, sep]) => (c.length > a ? sep + c.slice(a, z) : '')).join('');
}
function seloSgo(t) {
  if (!t || !t.origem) return '';
  const espera = [5, 6].includes(Number(t.status)) && !t.avaliacao_nota;
  const dica = `Pedido ${t.id_externo || ''} do ${ORIGEM_SGO_NOME[t.origem] || t.origem}${t.avaliacao_nota ? ` · avaliado com nota ${t.avaliacao_nota}` : espera ? ' · esperando a avaliação do gerente' : ''}`;
  const semLocal = !t.location_id && ![6, 7].includes(Number(t.status)) ? '<span class="tg tg-amber" title="O CNPJ do pedido não bateu com nenhum local: escolha o local no chamado"><i class="bi bi-geo-alt"></i>sem local</span>' : '';
  return `${semLocal}<span class="tg tg-teal tg-sgo" title="${esc(dica)}"><i class="bi bi-box-arrow-in-down-right"></i>${esc(ORIGEM_SGO[t.origem] || 'SGO')}${t.avaliacao_nota ? ` <i class="bi bi-star-fill"></i>${t.avaliacao_nota}` : ''}</span>`;
}

// Número do chamado num ingresso de cinema vermelho (picote e meia-lua dos lados). extra: classes a mais (ex.: 'grande')
// (17/12/2026) fechamento solicitado: a bolinha cor-de-rosa ao lado do ingresso, nas listas (passar o mouse: quem pediu e o motivo)
function fechPonto(t) {
  if (!t || !t.fechamento_pedido_em || ![1, 2, 3, 4].includes(Number(t.status))) return '';
  const dica = `Fechamento solicitado por ${t.fechamento_pedido_por_nome || 'alguém da ORCIM'}${t.fechamento_motivo ? ` · ${t.fechamento_motivo}` : ''}`;
  return `<span class="fech-ponto" role="img" aria-label="${esc(dica)}" title="${esc(dica)}"><i class="bi bi-check2-circle" aria-hidden="true"></i>Fechamento solicitado</span>`;
}
// (23/12/2026) Ao lado do número, nos Pedidos: o chamado já foi resolvido ou fechado (e o pedido pode ainda ter item para entregar)
function chamadoFechado(t) {
  const s = Number(t && t.status); if (s !== 5 && s !== 6) return '';
  const falta = (t.materiais || []).filter((m) => !['entregue', 'cancelado'].includes(m.status || 'solicitado')).length;
  const dica = `O chamado já foi ${s === 6 ? 'fechado' : 'resolvido'}${falta ? `, mas ainda ${falta === 1 ? 'falta 1 item' : `faltam ${falta} itens`} do pedido` : ''}`;
  return `<span class="badge bd-${STATUS_BADGE[s]} ch-fechado" title="${esc(dica)}"><i class="bi bi-check2-circle" aria-hidden="true"></i>${LABELS.status[s]}</span>`;
}
function ingresso(n, extra = '') {
  let s = String(n === null || n === undefined ? '' : n).replace(/^#/, '');
  if (s === '900000001') s = 'EXEMPLO'; // o chamado de mentira do tutorial (exemplo.js)
  // (16/12/2026) sem title: passar o mouse mostra a janelinha com o título e a descrição (IngressoDica, abaixo)
  return s ? `<span class="ingresso ${extra}">#${esc(s)}</span>` : '';
}

// Número da rota: o número dela no sistema (Rota 24). Não muda nunca, nem se a rota for reagendada ou outra for excluída.
// De onde a pessoa é, ao lado do nome: ORCIM (cargos da equipe: administrador, moderador, técnico) ou a empresa onde
//   trabalha (cliente: gestor, usuário). p: { role, level (client_level), entity (nome da empresa), local }
const CARGO_ORCIM = { admin: 'Administrador', moderator: 'Moderador', technician: 'Técnico' };
function tagOnde(p) {
  if (!p || !p.role) return '';
  if (CARGO_ORCIM[p.role]) return `<span class="tag-onde tag-orcim" title="ORCIM · ${CARGO_ORCIM[p.role]}"><i class="bi bi-boxes"></i>ORCIM</span>`;
  if (!p.entity) return '';
  const perfil = p.role === 'client' ? (Number(p.level) === 2 ? 'Gestor' : 'Usuário') : p.role === 'admin_local' ? 'Gestor' : '';
  return `<span class="tag-onde tag-empresa" title="${esc([p.entity, perfil, p.local].filter(Boolean).join(' · '))}"><i class="bi bi-building"></i>${esc(p.entity)}</span>`;
}
window.tagOnde = tagOnde;
function codRota(r) {
  const o = r && typeof r === 'object' ? r : { id: r };
  if (String(o.id) === '900000002') return 'de exemplo'; // a rota de mentira do tutorial (exemplo.js)
  return o.id !== null && o.id !== undefined && o.id !== '' ? String(o.id) : '';
}
function numRota(r, extra = '') {
  const c = codRota(r);
  return c ? `<span class="rota-num ${extra}" title="Rota ${esc(c)}"><i class="bi bi-truck"></i>${esc(c)}</span>` : '';
}
// o dia da rota em poucas letras: hoje, amanhã, ontem ou "qua 03/12"
function diaRota(d) {
  const x = new Date(`${String(d || '').slice(0, 10)}T12:00:00`);
  if (isNaN(x)) return String(d || '');
  const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
  const dif = Math.round((x - hoje) / 864e5);
  if (dif === 0) return 'hoje';
  if (dif === 1) return 'amanhã';
  if (dif === -1) return 'ontem';
  return `${x.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')} ${x.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
}

// Estrelas (0 a 5) somente leitura
function starsHtml(n) {
  const v = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
  return `<span class="stars" title="${v} de 5">${'<i class="bi bi-star-fill"></i>'.repeat(v)}${'<i class="bi bi-star"></i>'.repeat(5 - v)}</span>`;
}

// ---------------------------------------------------------------
// Siglas explicadas: qualquer sigla conhecida que aparece na tela ganha
// um sublinhado pontilhado. No computador, passe o mouse; no celular, toque.
// ---------------------------------------------------------------
const SIGLAS = {
  NOC: 'Painel da equipe que mostra os chamados ao vivo.',
  SLA: 'Prazo combinado para resolver o chamado.',
  TMR: 'Tempo médio até a equipe dar a primeira resposta.',
  TMA: 'Tempo médio até o chamado ser resolvido.',
  OS: 'O mesmo que chamado.',
  TI: 'A equipe que cuida de computadores, internet e sistemas.',
  TAG: 'Etiqueta com o número do equipamento.',
  PDV: 'O caixa da loja.',
  IP: 'Endereço do equipamento na rede.',
  MAC: 'Código da placa de rede do equipamento.',
  CPU: 'Processador do computador.',
  RAM: 'Memória do computador.',
  HD: 'Disco onde ficam os arquivos do computador.',
  SSD: 'Disco rápido onde ficam os arquivos do computador.',
  DNS: 'Serviço que encontra o endereço dos sites na internet.',
  VPN: 'Conexão segura com a rede da empresa pela internet.',
  UF: 'Estado (ex.: SP).',
  QR: 'Código para ler com a câmera do celular.',
  ID: 'Número do registro.',
};
const SIGLA_RE = new RegExp(`(^|[^\\wÀ-ÿ])(${Object.keys(SIGLAS).join('|')})(?=$|[^\\wÀ-ÿ])`, 'g');
const SIGLA_PULAR = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE', 'ABBR', 'SVG', 'TEXT', 'TSPAN', 'TITLE', 'BUTTON']);
function marcarSiglas(raiz) {
  if (!raiz || raiz.nodeType !== 1) return;
  const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      for (let p = n.parentNode; p && p !== raiz.parentNode; p = p.parentNode) {
        if (p.nodeType === 1 && (SIGLA_PULAR.has(p.nodeName.toUpperCase()) || p.isContentEditable || (p.classList && p.classList.contains('sem-sigla')))) return NodeFilter.FILTER_REJECT;
      }
      SIGLA_RE.lastIndex = 0;
      return SIGLA_RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  const nos = [];
  while (walker.nextNode()) nos.push(walker.currentNode);
  for (const n of nos) {
    const frag = document.createDocumentFragment();
    let ult = 0;
    const txt = n.nodeValue;
    SIGLA_RE.lastIndex = 0;
    let m;
    while ((m = SIGLA_RE.exec(txt))) {
      const ini = m.index + m[1].length;
      frag.appendChild(document.createTextNode(txt.slice(ult, ini)));
      const ab = document.createElement('abbr');
      ab.className = 'sigla';
      ab.title = SIGLAS[m[2]];
      ab.textContent = m[2];
      frag.appendChild(ab);
      ult = ini + m[2].length;
    }
    frag.appendChild(document.createTextNode(txt.slice(ult)));
    n.parentNode.replaceChild(frag, n);
  }
}
function ligarSiglas(aviso) {
  let fila = [];
  let agendado = false;
  const obs = new MutationObserver((muts) => {
    muts.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) fila.push(n); }));
    if (!agendado && fila.length) {
      agendado = true;
      requestAnimationFrame(() => {
        obs.disconnect();
        const lote = fila; fila = []; agendado = false;
        lote.forEach((n) => { if (n.isConnected && !n.closest('#board, .sem-sigla')) marcarSiglas(n); });
        obs.observe(document.body, { childList: true, subtree: true });
      });
    }
  });
  marcarSiglas(document.body);
  obs.observe(document.body, { childList: true, subtree: true });
  // toque no celular: mostra a explicação
  // (o toque na sigla não abre o cartão/linha que está por baixo)
  document.addEventListener('click', (ev) => {
    const ab = ev.target.closest && ev.target.closest('abbr.sigla');
    if (!ab) return;
    ev.stopPropagation();
    ev.preventDefault();
    aviso(`${ab.textContent}: ${ab.title}`);
  }, true);
}

document.addEventListener('DOMContentLoaded', () => ligarSiglas((msg) => toast(msg, 'info')));

// (16/12/2026) acessibilidade: botão ou link só de ícone, sem nome, usa o title como nome para o leitor de tela
function nomearIcones(raiz) {
  (raiz || document).querySelectorAll('button:not([aria-label]):not([aria-labelledby]), a[href]:not([aria-label]):not([aria-labelledby]), [role="button"]:not([aria-label]):not([aria-labelledby])').forEach((b) => {
    if ((b.textContent || '').trim()) return;
    const t = b.getAttribute('title');
    if (t) b.setAttribute('aria-label', t);
  });
}
(() => {
  let espera = null;
  const rodar = () => { espera = null; nomearIcones(document); };
  const obs = new MutationObserver(() => { if (!espera) espera = requestAnimationFrame(rodar); });
  const ligar = () => { rodar(); obs.observe(document.body, { childList: true, subtree: true }); };
  if (document.body) ligar(); else document.addEventListener('DOMContentLoaded', ligar);
})();

// (16/12/2026) erro ao lado do campo, em vez do aviso que some: borda vermelha, a mensagem logo embaixo (lida pelo leitor
//   de tela) e o foco no campo. Some quando a pessoa mexe no campo. Conta no Painel de UX como aviso de erro.
function limparErroCampo(campo) {
  if (!campo) return;
  campo.classList.remove('is-invalid'); campo.removeAttribute('aria-invalid');
  const id = campo.getAttribute('aria-describedby');
  if (id && id.startsWith('erro-campo-')) { const d = document.getElementById(id); if (d) d.remove(); campo.removeAttribute('aria-describedby'); }
}
function erroCampo(campo, msg) {
  if (!campo || !campo.isConnected) { toast(msg, 'warning'); return; }
  limparErroCampo(campo);
  const d = document.createElement('div');
  d.className = 'campo-erro'; d.id = `erro-campo-${campo.id || Math.random().toString(36).slice(2)}`; d.setAttribute('role', 'alert');
  d.innerHTML = `<i class="bi bi-exclamation-circle-fill" aria-hidden="true"></i> ${esc(msg)}`;
  (campo.closest('.input-group') || campo).insertAdjacentElement('afterend', d);
  campo.classList.add('is-invalid'); campo.setAttribute('aria-invalid', 'true'); campo.setAttribute('aria-describedby', d.id);
  try { campo.focus({ preventScroll: true }); } catch { /* sem foco */ }
  d.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const sair = () => limparErroCampo(campo);
  campo.addEventListener('input', sair, { once: true }); campo.addEventListener('change', sair, { once: true });
  if (window.UxColeta) UxColeta.erro(msg);
}

// (16/12/2026) passar o mouse no ingresso vermelho (#12) de qualquer tela: uma janelinha discreta ao lado, com o título
//   e o começo da descrição do chamado. Só com mouse (no celular não há "passar o mouse"); não aparece na tela do
//   próprio chamado nem no carrossel (que já tem a janelinha dele). Guarda o que buscou por 2 minutos.
const IngressoDica = (() => {
  const cache = new Map(); let timer = null; let atual = null; let caixa = null;
  const comMouse = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const idDe = (el) => { const m = (el.textContent || '').match(/(\d{1,7})/); return m ? m[1] : null; };
  const esconder = () => { clearTimeout(timer); atual = null; if (caixa) caixa.classList.remove('on'); };
  const posicionar = (el) => {
    const r = el.getBoundingClientRect(); const w = caixa.offsetWidth; const h = caixa.offsetHeight;
    let x = r.right + 8; if (x + w > innerWidth - 8) x = Math.max(8, r.left - w - 8);
    const y = Math.min(Math.max(8, r.top + r.height / 2 - 16), innerHeight - h - 8);
    caixa.style.left = `${Math.round(x)}px`; caixa.style.top = `${Math.round(y)}px`;
  };
  const buscar = async (id) => {
    const c = cache.get(id);
    if (c && Date.now() - c.em < 120000) return c.t;
    let t; try { t = await API.get(`/tickets/${id}`); } catch { t = null; }
    cache.set(id, { t, em: Date.now() });
    return t;
  };
  const mostrar = async (el) => {
    const id = idDe(el);
    if (!id || location.hash.split('?')[0] === `#/tickets/${id}` || el.closest('.tdc-card, #tdc-pop')) return;
    const t = await buscar(id);
    if (atual !== el || !t || !t.title) return;
    if (!caixa) { caixa = document.createElement('div'); caixa.id = 'ingresso-dica'; caixa.setAttribute('role', 'tooltip'); document.body.appendChild(caixa); }
    const desc = String(t.description || '').replace(/\s+/g, ' ').trim();
    caixa.innerHTML = `<div class="igd-tit">${esc(t.title)}</div>${desc ? `<div class="igd-desc">${esc(desc.length > 220 ? `${desc.slice(0, 220)}…` : desc)}</div>` : ''}`;
    caixa.classList.add('on');
    posicionar(el);
  };
  document.addEventListener('mouseover', (e) => {
    if (!comMouse() || !e.target.closest) return;
    const el = e.target.closest('.ingresso');
    if (!el || el === atual) return;
    esconder(); atual = el; timer = setTimeout(() => mostrar(el), 350);
  });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest && e.target.closest('.ingresso');
    if (el && el === atual && !el.contains(e.relatedTarget)) esconder();
  });
  window.addEventListener('scroll', esconder, true);
  window.addEventListener('hashchange', esconder);
  return { esconder, esquecer: (id) => cache.delete(String(id)) };
})();
window.IngressoDica = IngressoDica;

// ---------------------------------------------------------------
// (21/12/2026) Ocorrência: o ícone de cada causa e o termômetro "Atrapalhou a operação?" (no estilo da urgência).
//   Usados no fechamento do chamado e na janela de registrar ocorrência.
// ---------------------------------------------------------------
//   cada causa com o seu ícone e a sua cor (o ícone fica colorido; no tema escuro, um tom mais claro)
const ICONES_CAUSA = [
  [/sem problema/i, 'bi-check2-circle', '#16a34a'], [/engano|duplicad/i, 'bi-arrow-counterclockwise', '#737373'],
  [/pedido|material|solicita/i, 'bi-box-seam', '#2563eb'], [/instala|configura/i, 'bi-gear', '#4f46e5'],
  [/preventiva|planejad/i, 'bi-calendar-check', '#65a30d'], [/d[uú]vida|orienta/i, 'bi-chat-left-dots', '#0891b2'],
  [/erro do usu/i, 'bi-person-exclamation', '#d97706'], [/acidente/i, 'bi-cone-striped', '#ea580c'], [/mau uso|neglig/i, 'bi-hand-thumbs-down', '#dc2626'],
  [/equipamento|hardware/i, 'bi-pc-display', '#7c3aed'], [/software|sistema/i, 'bi-bug', '#db2777'], [/rede|internet/i, 'bi-wifi-off', '#0284c7'],
  [/el[eé]tric|energia/i, 'bi-lightning-charge', '#ca8a04'], [/fornecedor|terceir/i, 'bi-truck', '#0d9488'], [/n[aã]o identificad/i, 'bi-question-circle', '#727272'],
];
const causaDe = (nome) => ICONES_CAUSA.find(([re]) => re.test(String(nome || '')));
function iconeCausa(nome) { const a = causaDe(nome); return a ? a[1] : 'bi-tag'; }
function corCausa(nome) { const a = causaDe(nome); return a ? a[2] : '#737373'; }

// os grupos das causas, na ordem em que aparecem
const GRUPOS_CAUSA = [
  { k: 'sem_problema', nome: 'Não havia problema', dica: 'só a causa é obrigatória' },
  { k: 'pedido', nome: 'Pedido ou serviço', dica: 'não houve falha' },
  { k: 'pessoa', nome: 'Causado por uma pessoa', dica: '' },
  { k: 'falha', nome: 'Falha técnica', dica: '' },
  { k: 'outro', nome: 'Outros', dica: '' },
];
const grupoDaCausa = (c) => (GRUPOS_CAUSA.some((g) => g.k === c.grupo) ? c.grupo : c.neutral ? 'sem_problema' : c.envolve_pessoa ? 'pessoa' : 'outro');

// as causas como botões com ícone, numa lista só, na ordem dos grupos (sincronizados com um <select> escondido, que continua
//   sendo o valor do formulário). A descrição aparece ao passar o mouse (ou no foco do teclado); no celular, tocar no "?" mostra.
const CausasChips = {
  desenhar(caixa, select, causas) {
    caixa._causas = causas;
    const ordem = (c) => GRUPOS_CAUSA.findIndex((g) => g.k === grupoDaCausa(c));
    const lista = causas.slice().sort((a, b) => ordem(a) - ordem(b) || (a.sort_order || 0) - (b.sort_order || 0) || Number(a.id) - Number(b.id));
    const it = (c) => `<div class="rs-causa-it" data-id="${c.id}"${c.description ? ` data-dica="${esc(c.description)}"` : ''}>
      <button type="button" class="rs-causa ${c.envolve_pessoa ? 'pessoa' : ''}" style="--cz: ${corCausa(c.name)}" role="radio" aria-checked="false" data-id="${c.id}" ${c.description ? `aria-describedby="rs-dica-${c.id}"` : ''}>
        <i class="bi ${iconeCausa(c.name)} rs-causa-ico" style="--cz: ${corCausa(c.name)}" aria-hidden="true"></i><span>${esc(c.name)}</span>${c.envolve_pessoa ? '<i class="bi bi-person-fill rs-causa-p" aria-hidden="true"></i>' : ''}</button>
      ${c.description ? `<button type="button" class="rs-causa-q" data-id="${c.id}" aria-label="O que é: ${esc(c.name)}" aria-expanded="false"><i class="bi bi-question-circle" aria-hidden="true"></i></button>
      <span class="rs-causa-tip" id="rs-dica-${c.id}" role="tooltip">${esc(c.description)}</span>` : ''}
    </div>`;
    const temPessoa = lista.some((c) => c.envolve_pessoa);
    caixa.innerHTML = `<div class="rs-causas-grade">${lista.map(it).join('')}</div>`
      + (temPessoa ? '<div class="rs-leg"><i class="bi bi-person-fill" aria-hidden="true"></i> = causado por uma pessoa: aparece “Quem causou?” (opcional) · passe o mouse numa causa para ver o que ela é</div>' : '');
    caixa.querySelectorAll('.rs-causa').forEach((b) => b.addEventListener('click', () => {
      caixa._ver = null;
      select.value = b.dataset.id; select.dispatchEvent(new Event('change', { bubbles: true }));
    }));
    // "?": mostra (ou esconde) a descrição daquela causa (para o celular, que não tem "passar o mouse")
    caixa.querySelectorAll('.rs-causa-q').forEach((q) => q.addEventListener('click', () => {
      caixa._ver = caixa._ver === q.dataset.id ? null : q.dataset.id;
      CausasChips.pintar(caixa, select);
    }));
    // setas do teclado andam entre as causas
    caixa.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && caixa._ver) { caixa._ver = null; CausasChips.pintar(caixa, select); e.stopPropagation(); return; }
      const bs = [...caixa.querySelectorAll('.rs-causa')]; const i = bs.indexOf(document.activeElement); if (i < 0) return;
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      e.preventDefault(); bs[(i + d + bs.length) % bs.length].focus();
    });
    CausasChips.pintar(caixa, select);
    // o erro e o foco do <select> escondido vão para os botões
    select.focus = () => (caixa.querySelector('.rs-causa') || caixa).focus();
    select.scrollIntoView = (o) => caixa.scrollIntoView(o);
  },
  pintar(caixa, select) {
    caixa.querySelectorAll('.rs-causa').forEach((b) => { const on = b.dataset.id === String(select.value); b.classList.toggle('sel', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
    caixa.querySelectorAll('.rs-causa-it').forEach((w) => {
      const on = w.dataset.id === caixa._ver; w.classList.toggle('ver', on);
      const q = w.querySelector('.rs-causa-q'); if (q) q.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
  },
};

const GRAVIDADES_UI = [
  { k: 'nenhuma', nome: 'Não atrapalhou', desc: 'Deu para trabalhar normalmente.', tom: 'u-req', ico: 'bi-emoji-smile' },
  { k: 'prejudicou', nome: 'Atrapalhou o trabalho', desc: 'Deu para trabalhar, mas com dificuldade.', tom: 'u-slow', ico: 'bi-hourglass-split' },
  { k: 'parou', nome: 'Parou a operação', desc: 'Não deu para trabalhar ou vender.', tom: 'u-stop', ico: 'bi-sign-stop-fill' },
];
function termometroGravidadeHtml(nome, valor) {
  const n = GRAVIDADES_UI.length;
  const grad = GRAVIDADES_UI.map((g, i) => `var(--${g.tom}) ${(((i + 0.5) / n) * 100).toFixed(1)}%`).join(', ');
  return `<div class="nt-urg grav-termo" style="--n:${n}">
    <div class="nt-termo" aria-hidden="true" title="Clique ou arraste até o nível">
      <div class="nt-termo-trilho"></div><div class="nt-termo-cor" style="background: linear-gradient(90deg, ${grad})"></div>
      <span class="nt-termo-fogo"><span class="ur-fogo"></span></span>
      <span class="nt-termo-bulbo"><i class="bi bi-thermometer-half"></i></span>
      ${GRAVIDADES_UI.map((g, i) => `<span class="nt-termo-pt ${g.tom}" style="--i:${i}"></span>`).join('')}
    </div>
    <div class="nt-urg-cards" role="radiogroup" aria-label="Atrapalhou a operação?">
      ${GRAVIDADES_UI.map((g) => `<label class="choice-card urg-card ${g.tom}">
        <input class="visually-hidden" type="radio" name="${esc(nome)}" value="${g.k}" ${valor === g.k ? 'checked' : ''}>
        <span class="urg-top"><i class="bi ${g.ico} urg-ico" aria-hidden="true"></i><b class="urg-nome">${g.nome}</b><i class="bi bi-check-circle-fill urg-ok" aria-hidden="true"></i></span>
        <div class="small urg-desc">${g.desc}</div></label>`).join('')}
    </div></div>`;
}
// liga o termômetro: clicar no cartão, ou clicar / arrastar na barra, escolhe o nível; a barra enche até ele (e pega fogo no "parou")
function ligarTermometroGravidade(box) {
  if (!box) return null;
  const radios = [...box.querySelectorAll('input[type="radio"]')]; const cards = [...box.querySelectorAll('.urg-card')]; const pts = [...box.querySelectorAll('.nt-termo-pt')];
  const pintar = () => {
    const i = radios.findIndex((r) => r.checked);
    if (i < 0) { box.style.removeProperty('--nivel'); box.style.removeProperty('--sel'); } else { box.style.setProperty('--nivel', i + 1); box.style.setProperty('--sel', `var(--${GRAVIDADES_UI[i].tom})`); }
    pts.forEach((p, j) => { p.classList.toggle('on', i >= 0 && j <= i); p.classList.toggle('atual', j === i); });
    cards.forEach((c, j) => c.classList.toggle('sel', j === i));
    box.classList.toggle('parada', i >= 0 && GRAVIDADES_UI[i].k === 'parou');
  };
  const escolher = (i) => { const r = radios[i]; if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } };
  radios.forEach((r) => r.addEventListener('change', pintar));
  const termo = box.querySelector('.nt-termo');
  const maisPerto = (x) => { let m = 0; let d = Infinity; pts.forEach((p, i) => { const b = p.getBoundingClientRect(); const dd = Math.abs(b.left + b.width / 2 - x); if (dd < d) { d = dd; m = i; } }); return m; };
  let arrastando = false;
  termo.addEventListener('pointerdown', (e) => { arrastando = true; try { termo.setPointerCapture(e.pointerId); } catch { /* sem captura */ } escolher(maisPerto(e.clientX)); });
  termo.addEventListener('pointermove', (e) => { if (arrastando) escolher(maisPerto(e.clientX)); });
  const soltar = () => { arrastando = false; };
  termo.addEventListener('pointerup', soltar); termo.addEventListener('pointercancel', soltar);
  pintar();
  return { pintar };
}

// ---------------------------------------------------------------
// (21/12/2026) Design system: no celular, as tabelas viram uma lista de cartões ("rótulo: valor").
//   Marca as tabelas .table com cabeçalho e 3 colunas ou mais (sem colspan) e põe em cada célula o nome da coluna.
//   O visual fica em ds-aplicacao.css (.ds-pilha). Ficam de fora as que já têm o próprio jeito no celular e as folhas impressas.
// ---------------------------------------------------------------
const TabelaPilha = (() => {
  const FORA = '.rl-doc, #rl-print, .ci-tab, .perm-table, .info-table, .ds-sem-pilha';
  const marcar = (raiz) => {
    (raiz || document).querySelectorAll('table.table').forEach((t) => {
      if (t.matches(FORA) || t.closest(FORA)) return;
      const ths = [...t.querySelectorAll(':scope > thead > tr:last-child > th')];
      const linhas = [...t.querySelectorAll(':scope > tbody > tr')];
      if (ths.length < 3 || !linhas.length) return;
      if (linhas.some((tr) => tr.children.length !== ths.length || [...tr.children].some((td) => td.colSpan > 1 || td.rowSpan > 1))) { t.classList.remove('ds-pilha'); return; }
      t.classList.add('ds-pilha');
      linhas.forEach((tr) => [...tr.children].forEach((td, i) => {
        const rot = (ths[i].textContent || '').replace(/\s+/g, ' ').trim();
        if (rot) td.setAttribute('data-rotulo', rot); else td.removeAttribute('data-rotulo');
      }));
    });
  };
  let espera = null;
  const observar = () => {
    if (!document.body) return;
    new MutationObserver(() => { clearTimeout(espera); espera = setTimeout(() => marcar(document), 120); }).observe(document.body, { childList: true, subtree: true });
    marcar(document);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observar); else observar();
  return { marcar };
})();
window.TabelaPilha = TabelaPilha;

// ---------------------------------------------------------------
// (21/12/2026) Dica do design system: o balão que aparece ao passar o mouse (ou no foco do teclado) em
//   qualquer elemento com data-dica="texto". É um balão só, preso ao <body>: fica por cima de tudo
//   (cartões, janelas, cabeçalhos) e sempre dentro da tela — em cima do elemento, ou embaixo se não couber.
//   No celular (sem mouse) não aparece: lá o texto vai no aria-label ou num "?" de tocar.
// ---------------------------------------------------------------
const Dica = (() => {
  let caixa = null; let alvo = null; let timer = null;
  const comMouse = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const esconder = () => { clearTimeout(timer); alvo = null; if (caixa) caixa.classList.remove('on'); };
  const mostrar = (el) => {
    const rico = el.hasAttribute('data-dica-rica') ? el.querySelector('[data-dica-corpo], .ck-dica') : null;
    const tx = el.getAttribute('data-dica');
    if ((!tx && !rico) || !el.isConnected) return;
    if (!caixa) { caixa = document.createElement('div'); caixa.id = 'ds-dica'; caixa.setAttribute('role', 'tooltip'); document.body.appendChild(caixa); }
    if (rico) caixa.innerHTML = rico.innerHTML; else caixa.textContent = tx;
    caixa.classList.toggle('rica', !!rico); caixa.classList.remove('baixo');
    const r = el.getBoundingClientRect(); const w = caixa.offsetWidth; const h = caixa.offsetHeight;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
    let y = r.top - h - 8;
    if (y < 8) { y = Math.min(r.bottom + 8, innerHeight - h - 8); caixa.classList.add('baixo'); }
    caixa.style.left = `${Math.round(x)}px`; caixa.style.top = `${Math.round(y)}px`;
    caixa.style.setProperty('--seta', `${Math.round(Math.max(10, Math.min(r.left + r.width / 2 - x, w - 10)))}px`);
    caixa.classList.add('on');
  };
  const entrar = (el, demora) => {
    if (el === alvo) return;
    esconder(); alvo = el;
    timer = setTimeout(() => { if (alvo === el) mostrar(el); }, demora);
  };
  document.addEventListener('mouseover', (e) => {
    if (!comMouse() || !e.target.closest) return;
    const el = e.target.closest('[data-dica], [data-dica-rica]');
    if (el) entrar(el, 250); else if (alvo) esconder();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest && e.target.closest('[data-dica], [data-dica-rica]');
    if (el && e.target.matches(':focus-visible')) entrar(el, 0);
  });
  document.addEventListener('focusout', esconder);
  document.addEventListener('mousedown', esconder);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && alvo) esconder(); });
  window.addEventListener('scroll', esconder, true);
  window.addEventListener('hashchange', esconder);
  return { esconder };
})();
window.Dica = Dica;
// (21/12/2026) a altura da barra do topo, para o que gruda logo abaixo dela (ex.: o aviso de versão nova)
(() => {
  const medir = () => { const tb = document.querySelector('.topbar'); if (tb) document.documentElement.style.setProperty('--topo-h', `${tb.offsetHeight}px`); };
  if (window.ResizeObserver) { const ro = new ResizeObserver(medir); const ligar = () => { const tb = document.querySelector('.topbar'); if (tb) ro.observe(tb); medir(); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligar); else ligar(); }
})();
