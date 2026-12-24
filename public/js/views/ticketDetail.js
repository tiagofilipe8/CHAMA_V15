// ---------------------------------------------------------------
// Views.ticketDetail — Detalhe do chamado com timeline e acoes
// ---------------------------------------------------------------

// (09/12/2026) as fotos que o navegador mostra (PNG, JPG, WEBP, GIF) vão para a galeria; o resto (PDF, Word, HEIC do
//   iPhone...) fica na lista de anexos
const ehFotoDoChamado = (f) => /^image\/(png|jpeg|webp|gif)$/.test(f.mime_type || '');
const urlDoAnexo = (t, f) => `/api/tickets/${t.id}/attachments/${f.id}/file?token=${encodeURIComponent(API.token || '')}`;
const fotosDoChamado = (t) => (t.attachments || []).filter(ehFotoDoChamado).map((f) => ({
  id: f.id, src: `${urlDoAnexo(t, f)}&inline=1`, href: urlDoAnexo(t, f), nome: f.file_name,
  info: `${f.file_size ? `${(f.file_size / 1024 / 1024).toFixed(1)} MB · ` : ''}${f.uploaded_by_name || '—'} · ${fmt.dateTime(f.created_at)}`,
}));

// (14/12/2026) Carrossel no topo do chamado: uma linha por chamado (o número e o título) dos chamados em aberto (os mesmos da lista de Chamados;
//   para o usuário, os dele), com o atual em destaque, para ir de um chamado a outro sem voltar à lista. Cada cartão tem o
//   número no ingresso vermelho; passando o mouse (ou com o foco do teclado), abre uma janelinha com mais detalhes.
const TdCarrossel = (() => {
  // (14/12/2026) duas abas: os abertos (sem os resolvidos) e os resolvidos nos últimos 7 dias. As listas ficam guardadas:
  //   aparecem na hora ao trocar de chamado e se atualizam por trás
  const listas = { abertos: null, resolvidos: null };
  let aba = 'abertos';
  let cache = null; // a lista da aba escolhida
  const TOM = { 4: 'u-stop', 3: 'u-soon', 2: 'u-slow', 1: 'u-req' };
  const numDe = (x) => String(x.number || x.id).replace(/^#/, '');
  const card = (x, atual) => `<a class="tdc-card ${TOM[x.priority] || 'u-req'}${String(x.id) === String(atual) ? ' atual' : ''}" href="#/tickets/${x.id}" data-id="${x.id}"
      aria-label="${esc(`Chamado #${numDe(x)}: ${x.title || ''}`)}"${String(x.id) === String(atual) ? ' aria-current="page"' : ''}>
      ${ingresso(numDe(x))}${fechPonto(x)}<span class="tdc-tit">${esc(x.title || '')}</span>
    </a>`;
  const lista = (atual) => {
    if (!listas.abertos && !listas.resolvidos) return '<div class="tdc-carregando">Carregando chamados…</div>';
    const nA = (listas.abertos || []).length;
    const nR = (listas.resolvidos || []).length;
    if (!nA && !nR) return '';
    cache = listas[aba] || [];
    const abas = `<div class="tdc-abas" role="tablist" aria-label="Outros chamados">
      <button type="button" class="tdc-aba${aba === 'abertos' ? ' on' : ''}" data-aba="abertos" role="tab" aria-selected="${aba === 'abertos'}">Abertos${nA ? ` <b>${nA}</b>` : ''}</button>
      <button type="button" class="tdc-aba${aba === 'resolvidos' ? ' on' : ''}" data-aba="resolvidos" role="tab" aria-selected="${aba === 'resolvidos'}">Resolvidos · 7 dias${nR ? ` <b>${nR}</b>` : ''}</button></div>`;
    if (!cache.length) return `${abas}<div class="tdc-vazio">${aba === 'abertos' ? 'Nenhum chamado aberto.' : 'Nenhum chamado resolvido nos últimos 7 dias.'}</div>`;
    return `${abas}<button type="button" class="tdc-seta" data-dir="-1" aria-label="Chamados anteriores"><i class="bi bi-chevron-left"></i></button>
      <div class="tdc-trilho">${cache.map((x) => card(x, atual)).join('')}</div>
      <button type="button" class="tdc-seta" data-dir="1" aria-label="Próximos chamados"><i class="bi bi-chevron-right"></i></button>`;
  };
  // a janelinha de detalhes (uma só, no corpo da página, para não ser cortada pelo trilho que rola)
  let pop = null;
  const esconder = () => { if (pop) pop.classList.remove('on'); };
  const mostrar = (a) => {
    const x = (cache || []).find((c) => String(c.id) === String(a.dataset.id));
    if (!x) return;
    if (!pop) {
      pop = document.createElement('div');
      pop.className = 'tdc-pop';
      pop.id = 'tdc-pop';
      pop.setAttribute('role', 'tooltip');
      document.body.appendChild(pop);
      window.addEventListener('hashchange', esconder);
    }
    const quem = x.contato_nome || x.requester_name || '';
    const desc = String(x.description || '').replace(/\s+/g, ' ').trim();
    pop.innerHTML = `<div class="tdc-pop-cab">${ingresso(numDe(x))}${fechPonto(x)}${badgeStatus(x.status)}${x.impact_name || x.priority ? badgeImpact(x) : ''}</div>
      <div class="tdc-pop-tit">${esc(x.title || '')}</div>
      ${desc ? `<div class="tdc-pop-desc">${esc(desc.length > 180 ? desc.slice(0, 180) + '…' : desc)}</div>` : ''}
      <dl class="tdc-pop-dl">
        ${x.location_name ? `<div><dt><i class="bi bi-geo-alt"></i> Local</dt><dd>${esc(x.location_name)}</dd></div>` : ''}
        ${quem ? `<div><dt><i class="bi bi-person"></i> Quem pediu</dt><dd>${esc(quem)}</dd></div>` : ''}
        <div><dt><i class="bi bi-person-badge"></i> Técnico</dt><dd>${x.assigned_name ? esc(x.assigned_name) : '<span class="text-muted">sem técnico</span>'}</dd></div>
        ${x.display_category ? `<div><dt><i class="bi bi-tag"></i> Categoria</dt><dd>${esc(x.display_category)}</dd></div>` : ''}
        <div><dt><i class="bi bi-clock"></i> Aberto</dt><dd>${esc(fmt.dateTime(x.created_at))}</dd></div>
      </dl>`;
    pop.classList.add('on');
    const r = a.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)}px`;
    const h = pop.offsetHeight;
    pop.style.top = `${r.bottom + 8 + h > window.innerHeight ? Math.max(8, r.top - h - 8) : r.bottom + 8}px`;
  };
  const pintar = (box, atual, centralizar) => {
    esconder();
    box.innerHTML = lista(atual);
    box.classList.toggle('d-none', !box.innerHTML.trim());
    box.querySelectorAll('.tdc-aba').forEach((b) => b.addEventListener('click', () => {
      aba = b.dataset.aba;
      try { sessionStorage.setItem('tdc_aba', aba); } catch { /* sem guardar */ }
      pintar(box, atual, true);
    }));
    const trilho = box.querySelector('.tdc-trilho');
    if (!trilho) return;
    box.querySelectorAll('.tdc-seta').forEach((b) => b.addEventListener('click', () => trilho.scrollBy({ left: Number(b.dataset.dir) * trilho.clientWidth * 0.8, behavior: 'smooth' })));
    trilho.querySelectorAll('.tdc-card').forEach((a) => {
      a.addEventListener('mouseenter', () => mostrar(a));
      a.addEventListener('focus', () => mostrar(a));
      a.addEventListener('mouseleave', esconder);
      a.addEventListener('blur', esconder);
      a.setAttribute('aria-describedby', 'tdc-pop');
    });
    trilho.addEventListener('scroll', esconder, { passive: true });
    const a = trilho.querySelector('.atual');
    if (a && centralizar) trilho.scrollLeft = a.offsetLeft - (trilho.clientWidth - a.offsetWidth) / 2;
  };
  return {
    html: (atual) => lista(atual),
    async ligar(box, t, user) {
      if (!box) return;
      // (14/12/2026) a principal é sempre a dos chamados em aberto; Resolvidos · 7 dias só quando a pessoa clica
      aba = 'abertos';
      pintar(box, t.id, true);
      const base = Roles.isClient(user) ? { requester: 'me' } : {};
      const pa = new URLSearchParams({ ...base, status: 'open', limit: '200' });
      const pr = new URLSearchParams({ ...base, resolvidos_dias: '7', limit: '200' });
      const arr = (r) => (Array.isArray(r) ? r : ((r && (r.items || r.rows)) || []));
      const enxuto = (x) => ({ id: x.id, number: x.number, title: x.title, priority: x.priority, status: x.status, location_name: x.location_name,
        created_at: x.created_at, description: String(x.description || '').slice(0, 400), requester_name: x.requester_name, contato_nome: x.contato_nome,
        assigned_name: x.assigned_name, impact_name: x.impact_name, display_category: x.display_category,
        fechamento_pedido_em: x.fechamento_pedido_em, fechamento_pedido_por_nome: x.fechamento_pedido_por_nome, fechamento_motivo: x.fechamento_motivo });
      const sete = 7 * 864e5;
      try {
        const [ra, rr] = await Promise.all([API.get('/tickets?' + pa.toString()), API.get('/tickets?' + pr.toString()).catch(() => [])]);
        // abertos: sem os resolvidos; mais urgente primeiro, depois o mais antigo (a mesma ideia do quadro)
        const abertos = arr(ra).filter((x) => [1, 2, 3, 4].includes(Number(x.status)))
          .sort((a, b) => (b.priority || 0) - (a.priority || 0) || new Date(a.created_at) - new Date(b.created_at));
        // resolvidos nos últimos 7 dias: o mais recente primeiro
        const quando = (x) => new Date(x.resolved_at || x.closed_at || x.updated_at || 0).getTime();
        const resolvidos = arr(rr).filter((x) => [5, 6].includes(Number(x.status)) && Date.now() - quando(x) <= sete).sort((a, b) => quando(b) - quando(a));
        const assinatura = () => JSON.stringify(['abertos', 'resolvidos'].map((k) => (listas[k] || []).map((x) => [x.id, x.status, x.title, x.assigned_name, x.fechamento_pedido_em])));
        const antes = assinatura();
        listas.abertos = abertos.map(enxuto);
        listas.resolvidos = resolvidos.map(enxuto);
        if (document.body.contains(box) && antes !== assinatura()) pintar(box, t.id, true);
      } catch { if (!listas.abertos) box.classList.add('d-none'); }
    },
  };
})();

Views.ticketDetail = function ticketDetail(id) {
  return async function renderDetail(el, opts = {}) {
    const user = API.user || {};
    let t;
    try {
      t = await API.get('/tickets/' + id);
    } catch (e) {
      // (09/12/2026) o chamado foi excluído (ex.: alguém clicou num "#número" antigo): avisa quando e quem
      if (e.status === 410 && e.data && e.data.excluido) {
        const x = e.data.excluido;
        el.innerHTML = `<div class="empty-state td-excluido">
          <i class="bi bi-trash"></i>
          <h5>O chamado #${esc(String(x.id))} foi excluído</h5>
          <p>Excluído em ${fmt.dateTime(x.em)}${x.por ? ` por ${esc(x.por)}` : ''}. Tudo dele saiu do sistema (conversa, alterações e anexos) e o número #${esc(String(x.id))} não volta a ser usado.</p>
          <button type="button" class="btn btn-outline-secondary btn-sm" id="td-excluido-voltar"><i class="bi bi-arrow-left"></i> Voltar</button>
        </div>`;
        el.querySelector('#td-excluido-voltar').addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = '#/tickets'; });
        return;
      }
      el.innerHTML = emptyState(e.message || 'Chamado não encontrado', '', 'bi-journal-x');
      return;
    }

    const isRequester = String(t.requester_id) === String(user.id);
    if (window.migalhaDetalhe) window.migalhaDetalhe(`${t.number} · ${t.title || ''}`.slice(0, 70));
    // O que este usuario pode fazer neste chamado (calculado no servidor
    // a partir das permissoes do perfil)
    const can = t.can || {};
    const triage = !!can.triage;
    // "Instrucao de gestor": quem tem a permissao e nao faz parte da equipe
    const isManager = !!can.manager_note && !can.internal_notes && !Roles.isMaster(user);
    const canClientApprove = t.approval_status === 'pending' && !!can.approve;
    const support = !!can.estimate; // pode alterar previsao/prazo
    const canEdit = !!can.edit;
    // (14/12/2026) quem abriu, sem ser da equipe que atende: "Alterar chamado" (só o que ele mesmo informou)
    const soProprio = !canEdit && !!can.alterar;
    // Chamado do WhatsApp ainda na empresa padrao: o tecnico que vai resolver
    // tambem precisa atribuir empresa (obrigatorio antes de resolver).
    const empresaWaPadrao = !!t.via_whatsapp
      && String(t.entity_name || '').trim() === 'WhatsApp - não identificado';
    const podeAtribuirEmpresa = triage || (empresaWaPadrao && !!can.resolve);

    // ---------------- Barra de acoes ----------------
    // Só as ações principais. Empresa, técnico, situação e moderador ficam no card "Responsáveis",
    // cada um com a sua ação ao lado (Trocar, Assumir, Alterar).
    // (14/12/2026) no alto, à direita: Editar, a ação principal (Resolver, Fechar, Resolvi...) e as outras no menu ao lado dela
    // quem pode fechar direto (o solicitante ainda reabre em até 3 dias) vê "Fechar chamado"
    const fechaDireto = !can.needs_approval;
    // quem abriu o chamado usa só o "Resolvi / não preciso mais" (sem o "Fechar chamado" ao lado, que seria repetido)
    //   (21/12/2026) a equipe da ORCIM que pode fechar vê sempre o "Fechar chamado" (com a ocorrência), mesmo no chamado que ela abriu
    const mostraEncerrarUsuario = isRequester && can.cancel && [1, 2, 3, 4].includes(t.status)
      && !(can.resolve && ['admin', 'moderator', 'technician'].includes(user.role));
    let principal = '';
    if (can.resolve && !mostraEncerrarUsuario && (![5, 6, 7].includes(t.status) || (t.status === 5 && t.awaiting_evaluation))) {
      principal = t.awaiting_evaluation
        ? '<button type="button" class="btn btn-primary tdh-btn" id="act-resolve"><i class="bi bi-clipboard-check"></i> Avaliar e fechar</button>'
        : `<button type="button" class="btn btn-primary tdh-btn" id="act-resolve"><i class="bi bi-check2-circle"></i> ${fechaDireto ? 'Fechar chamado' : 'Resolver chamado'}</button>`;
    }
    // quem abriu: "Resolvi / não preciso mais" (com motivo)
    if (mostraEncerrarUsuario) {
      principal = '<button type="button" class="btn btn-primary tdh-btn" id="act-encerrar-usuario"><i class="bi bi-check2-square"></i> Resolvi / não preciso mais</button>';
    }
    const extras = [];
    if (can.status && [1, 2, 3].includes(t.status)) {
      extras.push('<button type="button" class="dropdown-item" id="act-pause"><i class="bi bi-pause-circle text-warning"></i> Pausar</button>');
    }
    // (17/12/2026) Solicitar fechamento: só a equipe da ORCIM; o chamado continua aberto para o técnico responsável
    const daOrcim = ['admin', 'moderator', 'technician'].includes(user.role);
    if (daOrcim && [1, 2, 3, 4].includes(t.status)) {
      extras.push(t.fechamento_pedido_em
        ? '<button type="button" class="dropdown-item" id="act-fech-retirar"><i class="bi bi-x-circle text-secondary"></i> Retirar a solicitação de fechamento</button>'
        : '<button type="button" class="dropdown-item" id="act-fech-pedir"><i class="bi bi-check2-circle fech-cor"></i> Solicitar fechamento</button>');
    }
    if (can.cancel && !can.status && !isRequester && [1, 2, 3, 4].includes(t.status)) {
      extras.push('<button type="button" class="dropdown-item text-danger" id="act-cancel"><i class="bi bi-slash-circle"></i> Cancelar chamado</button>');
    }
    const prazoReabrirAcabou = t.reopen_until && new Date(t.reopen_until) < new Date();
    // (14/12/2026) reabrir: o técnico (sempre) e quem pediu (até o prazo, quando foi a equipe que fechou)
    //   o botão fica sempre à vista no topo (nunca escondido no menu) e, grande, no alto da coluna da direita
    let reabrirBtn = ''; let reabrirRot = '';
    if (can.reopen && [5, 6].includes(t.status) && (can.reopen_equipe || !prazoReabrirAcabou)) {
      reabrirRot = can.reopen_equipe ? 'Reabrir chamado' : 'Não resolveu? Reabrir';
      reabrirBtn = `<button type="button" class="btn btn-outline-secondary tdh-btn" id="act-reopen"><i class="bi bi-arrow-counterclockwise"></i> ${reabrirRot}</button>`;
    }
    if (isManager) {
      extras.push('<button type="button" class="dropdown-item" id="act-note-focus"><i class="bi bi-chat-square-quote"></i> Instrução para a equipe</button>');
    }
    const editarBtn = canEdit
      ? `<button type="button" class="btn btn-outline-secondary tdh-btn" data-bs-toggle="modal" data-bs-target="#modal-edit"><i class="bi bi-pencil"></i> ${triage ? 'Triagem / editar' : 'Editar'}</button>`
      : soProprio ? '<button type="button" class="btn btn-outline-secondary tdh-btn" data-bs-toggle="modal" data-bs-target="#modal-edit"><i class="bi bi-pencil-square"></i> Alterar chamado</button>' : '';
    const menuExtras = `<ul class="dropdown-menu dropdown-menu-end">${extras.map((x) => `<li>${x}</li>`).join('')}</ul>`;
    const actionBar = principal || editarBtn || reabrirBtn || extras.length ? `<div class="tdh-acoes">${editarBtn}${reabrirBtn}${
      principal && extras.length ? `<div class="btn-group">${principal}<button type="button" class="btn ${/btn-primary/.test(principal) ? 'btn-primary' : 'btn-outline-secondary'} dropdown-toggle dropdown-toggle-split tdh-btn" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Mais ações"></button>${menuExtras}</div>`
        : principal || (extras.length ? `<div class="dropdown"><button type="button" class="btn btn-outline-secondary dropdown-toggle tdh-btn" data-bs-toggle="dropdown" aria-expanded="false"><i class="bi bi-three-dots"></i> Ações</button>${menuExtras}</div>` : '')
    }</div>` : '';

    // ---------------- Responsáveis (empresa, técnico, situação, moderador) ----------------
    const comigo = String(t.assigned_user_id || '') === String(user.id) && ![5, 6, 7].includes(t.status);
    const tecAcoes = [];
    if (comigo && window.Atendimento && Atendimento.pode(user)) {
      tecAcoes.push(String(Atendimento.atualId || '') === String(t.id)
        ? `<button class="btn btn-sm btn-atendendo" id="act-parar" title="Você está atendendo este chamado. Clique para pausar."><i class="dp-pulso"></i> Atendendo · pausar</button>`
        : `<button class="btn btn-sm btn-outline-secondary" id="act-atender" title="Marca este como o chamado que você está atendendo agora"><i class="bi bi-play-fill"></i> Atender agora</button>`);
    }
    if (can.take) tecAcoes.push(`<button class="btn btn-sm btn-outline-secondary" id="act-take" title="Fica com você"><i class="bi bi-person-check"></i> Assumir</button>`);
    if (can.assign) tecAcoes.push(`<button class="btn btn-sm btn-outline-secondary" id="act-assign"><i class="bi bi-person-gear"></i> ${t.assigned_user_id ? 'Trocar' : 'Escolher'}</button>`);
    // Novidade: o que mudou depois do aviso mais antigo não lido pisca de leve (3 vezes) e fica amarelinho
    //   (o aviso é criado logo depois da mudança: 1 minuto de folga)
    const nov = window.novidadeAberta && String(window.novidadeAberta.id) === String(t.id) ? new Date(window.novidadeAberta.desde).getTime() - 60000 : null;
    const depoisDoAviso = (d) => !!(nov && d && new Date(d).getTime() >= nov);
    const tecnicoNovo = depoisDoAviso(t.assigned_at);
    const pedidoNovo = (t.materials || []).some((m) => depoisDoAviso(m.status_at));
    const manutNovo = (t.manutencoes || []).some((m) => depoisDoAviso(m.status_at));
    // sem técnico e eu posso assumir ou escolher: a linha do técnico fica piscando até alguém pegar
    const tecPiscando = !t.assigned_name && [1, 2, 3, 4].includes(Number(t.status)) && (can.take || can.assign);
    // pedido que veio do SGO: quem pediu de verdade, onde, quando dá para ir e a avaliação do gerente
    const telSgo = t.solicitante_contato ? String(t.solicitante_contato).replace(/[^\d+]/g, '') : '';
    // pedido que veio do SGO: o contato que o sistema do cliente mandou pela API, num aviso padrão no corpo do chamado
    const sgoCard = '';
    // (07/12/2026) Antes de abrir: o que o solicitante tentou no checklist da categoria (o técnico não precisa perguntar)
    const ad = t.antes_de_abrir;
    const antesCard = !ad ? '' : `
      <div class="card panel-card mb-3 td-antes ${ad.resultado === 'pulou' ? 'pulou' : ''}">
        <div class="card-header"><i class="bi bi-list-check me-1"></i> Antes de abrir, ${esc(ad.user_name || 'o solicitante')} ${ad.resultado === 'pulou' ? 'não tentou o checklist' : 'tentou'}
          <small class="text-muted">· ${esc(ad.categoria_nome || '')}${ad.segundos ? ` · ${Math.max(1, Math.round(ad.segundos / 60))} min` : ''}</small></div>
        <div class="card-body py-2">
          ${ad.resultado === 'pulou' ? `<div class="td-antes-motivo"><i class="bi bi-exclamation-triangle-fill"></i> <b>Motivo:</b> ${esc(ad.motivo || 'não informado')}</div>` : ''}
          <ul class="td-antes-lista">${(ad.passos || []).map((p) => `<li class="${p.resposta || 'sem'}">
            <i class="bi ${p.resposta === 'fiz' ? 'bi-check-circle-fill' : p.resposta === 'nao' ? 'bi-x-circle-fill' : 'bi-dash-circle'}"></i>
            <span>${esc(p.texto)}</span>${p.resposta === 'nao' ? '<small>não conseguiu</small>' : p.resposta ? '' : '<small>sem resposta</small>'}</li>`).join('')}</ul>
        </div></div>`;
    const contatoApi = !t.origem ? '' : `
      <div class="td-contato mb-3">
        <div class="td-contato-cab"><i class="bi bi-person-lines-fill"></i><b>Contato pelo sistema do ${esc(t.entity_name || 'cliente')}</b>
          <span class="tg tg-teal">${esc(ORIGEM_SGO_NOME[t.origem] || 'SGO')} · detalhes pela API</span></div>
        <dl class="td-contato-campos">
          <div><dt>Gerente</dt><dd>${esc(t.solicitante_nome || '—')}</dd></div>
          <div><dt>Telefone</dt><dd>${t.solicitante_contato ? `<a href="tel:${esc(telSgo)}"><i class="bi bi-telephone"></i> ${esc(t.solicitante_contato)}</a>` : '—'}</dd></div>
          <div><dt>Pedido no SGO</dt><dd><code>${esc(t.id_externo || '—')}</code></dd></div>
          <div><dt>Local no SGO</dt><dd>${esc(t.sgo_unidade || t.location_name || '—')}${t.sgo_cnpj ? ` <small class="text-muted">CNPJ ${esc(fmtCnpj(t.sgo_cnpj))}</small>` : ''}</dd></div>
          ${t.local_detalhe ? `<div><dt>Onde</dt><dd>${esc(t.local_detalhe)}</dd></div>` : ''}
          ${t.melhor_horario ? `<div><dt>Melhor horário</dt><dd>${esc(t.melhor_horario)}</dd></div>` : ''}
          ${t.avaliacao_nota ? `<div><dt>Avaliação</dt><dd>${starsHtml(t.avaliacao_nota)} <b>${t.avaliacao_nota}</b>${t.avaliacao_comentario ? ` · “${esc(t.avaliacao_comentario)}”` : ''}</dd></div>` : ''}
          ${Number(t.status) === 7 && t.cancelamento_motivo ? `<div><dt>Cancelado</dt><dd>${esc(t.cancelamento_motivo)}</dd></div>` : ''}
        </dl>
      </div>`;
    // Quem pediu (03/12/2026): o nome e o WhatsApp com DDD que a pessoa deixou ao abrir (opcionais; a conta do local
    //   é usada por várias pessoas). A equipe da ORCIM chama no WhatsApp com um clique, já com a mensagem do chamado.
    //   Pedido do SGO: usa o telefone que veio pela API, se for um número com DDD.
    // (14/12/2026) sem WhatsApp no chamado, a equipe vê o telefone da conta de quem abriu (só a equipe recebe esse dado)
    const zapNum = t.contato_whatsapp || (t.origem ? zapDigitos(t.solicitante_contato) || '' : '')
      || (t.requester_phone ? zapDigitos(t.requester_phone) || '' : '');
    const equipeOrcim = ['admin', 'moderator', 'technician'].includes(user.role);
    // (14/12/2026) quem pediu: na conta de uma pessoa, ela mesma (o nome da conta); na conta do local ou do setor, o nome
    //   que a pessoa escreveu ao abrir; pelo SGO, o nome que veio do SGO
    const contaCompartilhada = !t.origem && !!t.requester_id && !t.requester_pessoal;
    const quemPediu = t.origem ? (t.contato_nome || t.solicitante_nome || '')
      : t.requester_pessoal ? (t.contato_nome || t.requester_conta_nome || t.requester_name || '') : (t.contato_nome || '');
    // (16/12/2026) conta de uma pessoa que abriu o chamado para outra (um gerente, por exemplo)
    const abertoPorOutro = !!(t.requester_pessoal && t.contato_nome && t.requester_conta_nome && t.contato_nome.trim().toLowerCase() !== t.requester_conta_nome.trim().toLowerCase());
    const zapTexto = `Olá${quemPediu ? `, ${quemPediu.split(/\s+/)[0]}` : ''}! Aqui é ${user.name || 'a equipe'}, da TI, sobre o chamado #${String(t.number || t.id).replace(/^#/, '')}${t.location_name ? ` (${t.location_name})` : ''}: ${t.title || ''}`;
    const zapBtn = zapNum && equipeOrcim ? `<a class="btn btn-sm btn-outline-secondary btn-zap" id="act-whatsapp" href="${t.exemplo ? '#' : esc(linkWhatsapp(zapNum, zapTexto))}" ${t.exemplo ? 'onclick="return false"' : 'target="_blank" rel="noopener"'}
        title="Abrir a conversa no WhatsApp com ${esc(fmtWhatsapp(zapNum))}"><i class="bi bi-whatsapp"></i> WhatsApp</a>` : '';
    // o setor: a própria conta do setor, ou o setor em que a pessoa está cadastrada
    const setorNome = t.requester_conta_setor ? t.requester_conta_nome : (t.requester_setor_nome || '');
    const iniciais = (quemPediu || t.requester_name || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
    // (10/12/2026) notebook para colaborador novo: o nome e o WhatsApp dele; a ORCIM chama com um clique
    const colabTexto = t.novo_colab_nome ? `Olá, ${t.novo_colab_nome.split(/\s+/)[0]}! Aqui é ${user.name || 'a equipe'}, da TI da ORCIM, sobre o seu notebook (chamado #${String(t.number || t.id).replace(/^#/, '')}${t.location_name ? `, ${t.location_name}` : ''}).` : '';
    // Observadores (07/12/2026): quem foi marcado para acompanhar (recebe os avisos). Todo mundo que vê o chamado marca mais gente;
    //   tira: a própria pessoa (Sair), quem a marcou, quem abriu o chamado e a equipe
    const obsLista = t.watchers || [];
    const ehEu = (w) => String(w.id) === String(user.id);
    const podeTirarObs = (w) => ehEu(w) || can.watchers_remove || String(w.added_by || '') === String(user.id);
    // (21/12/2026) Ocorrências do chamado: só a equipe da ORCIM; o conteúdo carrega depois (carregarOcorrencias)
    const ocCard = daOrcim ? `
      <div class="card panel-card mb-3 td-oc" id="td-oc">
        <div class="card-header d-flex align-items-center gap-2">
          <span class="flex-grow-1"><i class="bi bi-exclamation-triangle me-1" aria-hidden="true"></i> Ocorrências <span class="badge text-bg-secondary" id="td-oc-n">…</span></span>
          <button type="button" class="btn btn-sm btn-outline-secondary py-0" id="td-oc-add"><i class="bi bi-plus-lg" aria-hidden="true"></i> Registrar</button>
        </div>
        <div id="td-oc-lista" class="small text-muted px-3 py-2">${esqueleto('mini')}</div>
      </div>` : '';
    const obsCard = `
      <div class="card panel-card mb-3 td-obs">
        <div class="card-header d-flex align-items-center gap-2">
          <span class="flex-grow-1"><i class="bi bi-eye me-1"></i> Observadores <span class="badge text-bg-secondary">${obsLista.length}</span></span>
          ${can.watchers ? '<button type="button" class="btn btn-sm btn-outline-secondary py-0" id="td-obs-add"><i class="bi bi-plus-lg"></i> Marcar</button>' : ''}
        </div>
        ${obsLista.length ? `<ul class="list-group list-group-flush">${obsLista.map((w) => `
          <li class="list-group-item d-flex align-items-center gap-2 small td-obs-item">
            <i class="bi bi-person-check text-primary"></i>
            <span class="flex-grow-1">${esc(w.name)}${ehEu(w) ? ' <span class="text-muted">(você)</span>' : ''}${w.active === false ? ' <span class="text-muted">· inativo</span>' : ''}
              <small class="d-block text-muted">${esc([w.papel, w.location_name].filter(Boolean).join(' · '))}${w.added_by_name ? ` · marcado por ${esc(w.added_by_name)}` : ''}</small></span>
            ${podeTirarObs(w) ? `<button type="button" class="btn btn-sm btn-link p-0 td-obs-rm ${ehEu(w) ? '' : 'text-danger'}" data-id="${w.id}" data-nome="${esc(w.name)}"
                title="${ehEu(w) ? 'Parar de acompanhar' : 'Tirar dos observadores'}">${ehEu(w) ? 'Sair' : '<i class="bi bi-x-lg"></i>'}</button>` : ''}
          </li>`).join('')}</ul>`
          : '<div class="card-body py-2 small text-muted">Ninguém marcado. Quem for marcado recebe os avisos deste chamado.</div>'}
        ${can.watchers ? `<div class="card-body border-top py-2 d-none" id="td-obs-form">
          ${ObsPicker.html('td-obs-pick', 'Digite o nome de quem vai acompanhar')}
          <div class="d-flex gap-2 mt-2"><button type="button" class="btn btn-sm btn-primary" id="td-obs-ok"><i class="bi bi-eye me-1"></i>Marcar</button>
            <button type="button" class="btn btn-sm btn-link" id="td-obs-cancel">Cancelar</button></div>
        </div>` : ''}
      </div>`;
    // (14/12/2026) Informações: um cartão só, rótulo à esquerda e o valor (com ícone) à direita: quem pediu, empresa, setor,
    //   local, categoria, urgência, situação, técnico, previsão, precisa até, prazo e tempo decorrido (o moderador não aparece:
    //   ele só recebe os avisos do chamado). As ações de
    //   cada linha (Trocar, Alterar, Assumir, WhatsApp) ficam ao lado ou embaixo do valor.
    const infoLinha = (rotulo, valor, { icone = '', acoes = '', abaixo = '', extra = '' } = {}) => `
      <div class="td-info-linha ${extra}">
        <span class="td-info-rot">${rotulo}</span>
        <div class="td-info-val">${icone ? `<i class="bi ${icone}" aria-hidden="true"></i>` : ''}<div class="td-info-tx">${valor}</div></div>
        ${acoes ? `<div class="td-info-acoes">${acoes}</div>` : ''}
        ${abaixo ? `<div class="td-info-abaixo">${abaixo}</div>` : ''}
      </div>`;
    // (17/12/2026) quem pediu: um cartão próprio, no alto da coluna da direita (acima do Técnico), com o WhatsApp
    const solicDetalhes = `
        ${contaCompartilhada ? `<small><i class="bi bi-people"></i> pela conta ${t.requester_conta_setor ? 'do setor' : 'do local'} ${esc(t.requester_conta_nome || t.requester_name || '')}</small>` : ''}
        ${t.origem ? `<small><i class="bi bi-plug"></i> pelo ${esc(t.requester_conta_nome || 'SGO')}</small>` : ''}
        ${abertoPorOutro ? `<small><i class="bi bi-person"></i> aberto por ${esc(t.requester_conta_nome)}</small>` : ''}
        ${t.contato_cargo ? `<small><i class="bi bi-briefcase"></i> ${esc(t.contato_cargo)}</small>` : ''}
        ${zapNum ? `<small><i class="bi bi-whatsapp"></i> ${esc(fmtWhatsapp(zapNum))}</small>` : ''}
        ${t.requester_email && !contaCompartilhada && !abertoPorOutro ? `<small><i class="bi bi-envelope"></i> ${esc(t.requester_email)}</small>` : ''}
        ${t.requester_rating_summary && t.requester_rating_summary.count ? `<small title="Média das notas dadas pela equipe">${starsHtml(t.requester_rating_summary.avg)} ${String(t.requester_rating_summary.avg).replace('.', ',')} em ${t.requester_rating_summary.count} chamado(s)</small>` : ''}`;
    const solicCard = `
      <div class="card panel-card mb-3 td-tec td-solic">
        <div class="td-tec-corpo">
          <span class="td-tec-foto td-solic-foto" aria-hidden="true">${esc(iniciais)}</span>
          <div class="td-tec-tx td-solic-tx">
            <small class="td-tec-rot">Solicitante</small>
            <b class="td-tec-nome">${quemPediu ? esc(quemPediu) : '<span class="text-muted fw-normal">nome não informado</span>'}</b>
            ${solicDetalhes}
          </div>
        </div>
        ${zapBtn ? `<div class="td-tec-acoes td-solic-acoes">${zapBtn}</div>` : ''}
      </div>`;
    const diaHora = (d) => `${new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })} · ${new Date(d).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}`;
    // (14/12/2026) Técnico em destaque, no alto da coluna da direita: a foto (as iniciais), o nome ou "Ninguém assumiu
    //   ainda" bem claro, e Assumir / Escolher logo embaixo (sem rolar a tela)
    const semTecnico = !t.assigned_name;
    const iniciaisTec = String(t.assigned_name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
    const tecCard = `
      <div class="card panel-card mb-3 td-tec ${semTecnico ? 'sem' : ''} ${semTecnico ? (tecPiscando ? 'pisca-atencao' : '') : (tecnicoNovo ? 'atencao pisca-3' : '')}">
        <div class="td-tec-corpo">
          <span class="td-tec-foto" aria-hidden="true">${semTecnico ? '<i class="bi bi-person-dash"></i>' : esc(iniciaisTec)}</span>
          <div class="td-tec-tx">
            <small class="td-tec-rot">Técnico</small>
            ${semTecnico
    ? `<b class="td-tec-nome">Ninguém assumiu ainda</b><small>${[5, 6, 7].includes(Number(t.status)) ? 'O chamado foi encerrado sem técnico.' : 'O chamado está esperando um técnico.'}</small>`
    : `<b class="td-tec-nome">${esc(t.assigned_name)}${comigo ? ' <span class="tg tg-teal">você</span>' : ''}</b>${t.assigned_at ? `<small>assumiu ${esc(fmt.timeAgo(t.assigned_at))}</small>` : ''}`}
          </div>
        </div>
        ${tecAcoes.length ? `<div class="td-tec-acoes">${tecAcoes.join('')}</div>` : ''}
      </div>`;
    const infoCard = `
      <div class="card panel-card mb-3 td-info">
        <div class="card-header"><i class="bi bi-info-circle me-1"></i> Informações</div>
        <div class="td-info-lista">
          <!-- (14/12/2026) primeiro o que pede ação (quem atende, a situação, a urgência e os prazos); depois quem pediu e onde -->
          <div class="td-info-grupo"><i class="bi bi-headset"></i> Atendimento</div>
          ${infoLinha('Situação', badgeStatus(t.status), {
            icone: 'bi-flag',
            acoes: can.status ? '<button class="btn btn-sm btn-outline-secondary td-info-btn" data-bs-toggle="modal" data-bs-target="#modal-status" title="Mudar a situação" aria-label="Mudar a situação"><i class="bi bi-arrow-repeat"></i></button>' : '' })}
          ${infoLinha('Urgência', badgeImpact(t), { icone: 'bi-lightning-charge' })}
          ${infoLinha('Previsão', t.estimated_at ? `<b>${esc(diaHora(t.estimated_at))}</b>` : '<span class="text-muted">ainda não definida</span>', { icone: 'bi-calendar-check' })}
          ${t.due_at ? infoLinha('Prazo SLA', Number(t.status) === 4 ? '<span class="text-muted">parado durante a pausa</span>' : esc(diaHora(t.due_at)), { icone: 'bi-hourglass-split' }) : ''}
          ${t.fecha_sozinho_em ? infoLinha('Fecha sozinho', esc(diaHora(t.fecha_sozinho_em)), { icone: 'bi-lock' }) : ''}
          ${infoLinha('Precisa até', t.needed_by ? fmt.date(String(t.needed_by).slice(0, 10) + 'T12:00:00') : '<span class="text-muted">não informado</span>', { icone: 'bi-calendar-event' })}
          ${infoLinha('Tempo decorrido', esc(fmtDuration(t.created_at, t.resolved_at || t.closed_at)), { icone: 'bi-clock' })}
          <div class="td-info-grupo"><i class="bi bi-geo-alt"></i> Onde</div>
          ${infoLinha('Empresa', empresaWaPadrao ? '<span class="text-warning-emphasis fw-semibold">Não atribuída</span>' : esc(t.entity_name || '—'), {
            icone: 'bi-building',
            acoes: podeAtribuirEmpresa ? `<button class="btn btn-sm btn-outline-secondary td-info-btn" data-bs-toggle="modal" data-bs-target="#modal-entity" title="${empresaWaPadrao ? 'Atribuir este chamado a uma empresa (obrigatório antes de resolver)' : 'Trocar a empresa do chamado'}" aria-label="Trocar a empresa"><i class="bi bi-arrow-left-right"></i></button>` : '',
            extra: empresaWaPadrao ? 'td-info-alerta' : '' })}
          ${setorNome ? infoLinha('Setor', esc(setorNome), { icone: 'bi-diagram-3' }) : ''}
          ${infoLinha('Local', t.location_name ? `${esc(t.location_name)}${t.location_code ? ` <small>${esc(t.location_code)}</small>` : ''}` : '<span class="text-muted">—</span>', { icone: 'bi-geo-alt' })}
          ${infoLinha('Categoria', esc(t.display_category || '—'), { icone: 'bi-tag' })}
          ${t.novo_colab_nome ? infoLinha('Colaborador novo', `${esc(t.novo_colab_nome)}${t.novo_colab_whatsapp ? `<small><i class="bi bi-whatsapp"></i> ${esc(fmtWhatsapp(t.novo_colab_whatsapp))}</small>` : ''}`, {
            icone: 'bi-person-plus',
            abaixo: t.novo_colab_whatsapp && equipeOrcim ? `<a class="btn btn-sm btn-outline-secondary btn-zap" id="act-whatsapp-colab" href="${t.exemplo ? '#' : esc(linkWhatsapp(t.novo_colab_whatsapp, colabTexto))}" ${t.exemplo ? 'onclick="return false"' : 'target="_blank" rel="noopener"'} title="Falar com o colaborador novo no WhatsApp"><i class="bi bi-whatsapp"></i> WhatsApp</a>` : '' }) : ''}
        </div>
      </div>`;
    // (14/12/2026) SLA: o anel mostra quanto do prazo ainda resta, com o tempo que falta (ou o atraso). Fechado: se foi no prazo.
    const slaCard = (() => {
      if (!t.due_at) return '';
      const ini = new Date(t.created_at).getTime();
      const fim = new Date(t.due_at).getTime();
      const fechado = [5, 6, 7].includes(Number(t.status));
      const agora = fechado ? new Date(t.resolved_at || t.closed_at || Date.now()).getTime() : Date.now();
      const pausado = Number(t.status) === 4;
      const resta = prazoQueVale(t).getTime() - agora; // em pausa não diminui: o prazo anda junto
      const pct = Math.max(0, Math.min(100, Math.round((resta / Math.max(fim - ini, 60000)) * 100)));
      const dur = (ms) => {
        const m = Math.round(Math.abs(ms) / 60000); const d = Math.floor(m / 1440); const h = Math.floor((m % 1440) / 60); const mm = m % 60;
        return d ? `${d}d ${h}h` : h ? `${h}h ${String(mm).padStart(2, '0')}min` : `${mm}min`;
      };
      const tom = resta < 0 ? 'atrasado' : pct <= 20 ? 'perto' : pct <= 50 ? 'meio' : 'folga';
      const [rotulo, valor] = fechado
        ? (resta >= 0 ? ['Resolvido no prazo', `${dur(resta)} de folga`] : ['Resolvido com atraso', `de ${dur(resta)}`])
        : (resta >= 0 ? [pausado ? 'Ainda restam' : 'Tempo restante', dur(resta)] : [pausado ? 'Já estava atrasado' : 'Atrasado há', dur(resta)]);
      const R = 34;
      const C = 2 * Math.PI * R;
      return `
      <div class="card panel-card mb-3 td-sla td-sla-${tom}">
        <div class="card-header"><i class="bi bi-stopwatch me-1"></i> SLA${pausado ? ' <span class="tg tg-amber ms-1"><i class="bi bi-pause-fill"></i>prazo parado</span>' : ''}</div>
        <div class="td-sla-corpo">
          <svg class="td-sla-anel" viewBox="0 0 84 84" role="img" aria-label="${pct}% do prazo ainda disponível">
            <circle cx="42" cy="42" r="${R}" class="td-sla-fundo"></circle>
            <circle cx="42" cy="42" r="${R}" class="td-sla-arco" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pct / 100)).toFixed(1)}" transform="rotate(-90 42 42)"></circle>
            <text x="42" y="47" text-anchor="middle" class="td-sla-pct">${pct}%</text>
          </svg>
          <div class="td-sla-tx"><span>${rotulo}</span><b>${esc(valor)}</b><small>${pausado ? 'Volta a contar quando o chamado sair da pausa.' : `Prazo: ${esc(diaHora(t.due_at))}`}</small></div>
        </div>
      </div>`;
    })();

    // ---------------- Aprovacao pendente (box para o cliente) ----------------
    const approvalBox = canClientApprove ? `
      <div class="alert alert-warning d-flex flex-column gap-2 pending-box">
        <div><i class="bi bi-hourglass-split me-1"></i><b>Solução proposta aguardando sua aprovação</b></div>
        <div class="small text-muted">${esc(t.approval_comment || '')}</div>
        <textarea class="form-control form-control-sm" id="approval-note" rows="2" placeholder="Complemento opcional (observação/instrução)..."></textarea>
        <div class="d-flex gap-2">
          <button class="btn btn-primary btn-sm" id="act-approve"><i class="bi bi-check-circle"></i> Aprovar e fechar</button>
          <button class="btn btn-outline-danger btn-sm" id="act-reject"><i class="bi bi-x-circle"></i> Reprovar</button>
        </div>
      </div>` : '';

    // ---------------- Avisos do encerramento e da pausa ----------------
    const dataBR = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const motivoUsuario = LABELS.encerraUsuario[t.requester_close_reason] || '';
    const avisos = [];
    // chamado de mentira do tutorial (exemplo.js): só na tela de quem faz o tutorial, nada é salvo
    if (t.exemplo) avisos.push('<div class="alert alert-info small d-flex gap-2 align-items-center"><i class="bi bi-magic"></i><span><b>Chamado de exemplo do tutorial.</b> Só aparece na sua tela enquanto o tutorial está aberto; nada do que você fizer nele é salvo.</span></div>');
    if (t.status === 4 && t.pause_reason) {
      avisos.push(`<div class="alert alert-warning small d-flex gap-2 align-items-start"><i class="bi bi-pause-circle-fill"></i><div>
        <b>Em pausa: ${esc(LABELS.pausa[t.pause_reason] || t.pause_reason)}</b>${t.pause_until ? ` · volta para a fila em <b>${esc(String(t.pause_until).slice(0, 10).split('-').reverse().join('/'))}</b>` : ''}</div></div>`);
    }
    if (t.status === 5 && t.awaiting_evaluation) {
      avisos.push(can.resolve
        ? `<div class="alert alert-success small d-flex gap-2 align-items-start"><i class="bi bi-clipboard-check"></i><div>
            <b>${esc(t.requester_name || 'O usuário')} avisou que foi resolvido.</b> Avalie (causa e checklist da nota) para fechar.
            ${t.requester_close_note ? `<br><span class="text-muted">${esc(t.requester_close_note)}</span>` : ''}</div></div>`
        : '<div class="alert alert-success small"><i class="bi bi-check2-circle me-1"></i>Você avisou que foi resolvido. O técnico vai confirmar e fechar o chamado.</div>');
    }
    if (t.closed_by_requester && motivoUsuario) {
      avisos.push(`<div class="alert alert-secondary small"><i class="bi bi-person-check me-1"></i><b>Encerrado por ${esc(t.requester_name || 'quem abriu')}:</b> ${esc(motivoUsuario)}${t.requester_close_ref ? ` (mesmo problema do <a href="#/tickets/${t.requester_close_ref}">#${t.requester_close_ref}</a>)` : ''}${t.requester_close_note ? `<br>${t.requester_close_reason === 'sozinho' ? '<b>Como resolveu:</b> ' : ''}${esc(t.requester_close_note)}` : ''}</div>`);
    }
    // (22/12/2026) resolvido: até quando dá para reabrir; depois o chamado fecha sozinho
    if (t.fecha_sozinho_em) {
      avisos.push(`<div class="small text-muted mb-3"><i class="bi bi-info-circle me-1"></i>${isRequester
        ? `Se o problema não foi resolvido, você pode reabrir até ${esc(dataBR(t.fecha_sozinho_em))}. Depois disso o chamado fecha sozinho.`
        : `Se ninguém reabrir, este chamado fecha sozinho em ${esc(dataBR(t.fecha_sozinho_em))}.`}</div>`);
    }
    if (isRequester && t.status === 6 && t.reopen_until && !t.closed_by_requester) {
      avisos.push(prazoReabrirAcabou
        ? `<div class="small text-muted mb-3"><i class="bi bi-info-circle me-1"></i>O prazo para reabrir acabou em ${esc(dataBR(t.reopen_until))}. Se o problema voltou, abra um chamado novo e cite o ${esc(t.number)}.</div>`
        : `<div class="small text-muted mb-3"><i class="bi bi-info-circle me-1"></i>Se o problema não foi resolvido, você pode reabrir até ${esc(dataBR(t.reopen_until))}.</div>`);
    }
    // equipamento sem etiqueta encontrada: a equipe marca qual é
    if (t.asset_pendente && !t.asset_id) {
      avisos.push(canEdit || can.resolve
        ? `<div class="alert alert-warning small d-flex flex-wrap gap-2 align-items-center" id="aviso-equip"><i class="bi bi-upc-scan"></i>
            <div class="flex-grow-1"><b>${esc(t.requester_name || 'O usuário')} ${t.manut_pendente ? 'pediu manutenção mas não sabe o número da etiqueta.' : 'não encontrou a etiqueta do equipamento.'}</b> ${t.manut_pendente ? 'Marque qual é o equipamento: a manutenção abre quando você marcar.' : 'Marque qual é:'}</div>
            <select class="form-select form-select-sm" id="eq-pend" style="max-width:320px"><option value="">Carregando...</option></select>
            <button class="btn btn-sm btn-outline-secondary" id="eq-pend-ok">Marcar</button></div>`
        : `<div class="small text-muted mb-3"><i class="bi bi-upc-scan me-1"></i>${t.manut_pendente ? 'Você não sabe o número da etiqueta: a TI vai identificar o equipamento e abrir a manutenção.' : 'Você não encontrou a etiqueta do equipamento: a TI vai identificar qual é.'}</div>`);
    }
    // chamado perdido: veio do SGO com um CNPJ (ou sem) que não bate com nenhum local: a TI escolhe o local aqui
    const perdido = t.origem && !t.location_id && [1, 2, 3, 4].includes(Number(t.status));
    const escolheLocal = perdido && (triage || Roles.isMaster(user));
    if (perdido) {
      avisos.push(`<div class="alert alert-warning small d-flex flex-wrap align-items-center gap-2 td-perdido">
        <i class="bi bi-geo-alt"></i><div class="flex-grow-1"><b>Chamado perdido:</b> o SGO mandou ${t.sgo_cnpj ? `o CNPJ ${esc(fmtCnpj(t.sgo_cnpj))}` : 'o pedido sem CNPJ'}${t.sgo_unidade ? ` (${esc(t.sgo_unidade)})` : ''}, que não está em nenhum local.${escolheLocal ? ' Escolha o local:' : ' A TI vai escolher o local.'}</div>
        ${escolheLocal ? `<select class="form-select form-select-sm" id="td-perdido-loc" style="max-width:240px"><option value="">— local —</option></select>
          ${t.sgo_cnpj && (Roles.isMaster(user) || Roles.can(user, 'locations.manage')) ? '<label class="small d-flex align-items-center gap-1 mb-0"><input type="checkbox" id="td-perdido-cnpj" checked> gravar o CNPJ nesse local</label>' : ''}
          <button class="btn btn-sm btn-outline-secondary" id="td-perdido-ok">Marcar</button>` : ''}
      </div>`);
    }
    const avisosHtml = avisos.join('');

    // ---------------- Conversa (mensagens) e Alterações (linhas automáticas + histórico dos campos) ----------------
    // (10/12/2026) chamados antigos: o 1º comentário era a cópia da descrição; não mostra de novo
    const primeiroCom = (t.messages || []).find((m) => m.kind === 'comment');
    const copiaDaDescricao = primeiroCom && String(primeiroCom.content || '').trim() === String(t.description || '').trim() ? primeiroCom : null;
    const msgsConversa = (t.messages || []).filter((m) => m.kind !== 'system' && m !== copiaDaDescricao);
    const VISIVEIS = 6; // as mais antigas ficam atrás do "Mostrar anteriores": a conversa não fica comprida
    // (18/12/2026) Conversa no jeito de chat: quem pediu (e o pessoal da empresa) à esquerda, a equipe da ORCIM à direita,
    //   nota interna em amarelo com cadeado, os avisos do sistema pequenos no meio e um separador a cada dia
    const ehOrcim = (r) => ['admin', 'moderator', 'technician'].includes(r);
    const diaDe = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const hoje = diaDe(Date.now()); const ontem = diaDe(Date.now() - 864e5);
    const nomeDia = (d) => { const x = diaDe(d); return x === hoje ? 'hoje' : x === ontem ? 'ontem' : x; };
    const hora = (d) => new Date(d).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
    let diaAnterior = '';
    const timeline = msgsConversa.map((m, i) => {
      const antiga = i < msgsConversa.length - VISIVEIS;
      const nova = depoisDoAviso(m.created_at) && String(m.user_id) !== String(user.id);
      const esconde = antiga && !nova ? 'tl-antiga d-none' : '';
      const dia = diaDe(m.created_at);
      const separador = dia !== diaAnterior ? `<li class="chat-dia ${esconde}"><span>${esc(nomeDia(m.created_at))}</span></li>` : '';
      diaAnterior = dia;
      if (m.kind === 'system') {
        return `${separador}<li class="chat-sis ${nova ? 'tl-nova' : ''} ${esconde}" title="${esc(fmt.dateTime(m.created_at))}">
          <span class="${nova ? 'atencao pisca-3' : ''}">${Mencoes.formatar(esc(m.content))} <small>· ${esc(hora(m.created_at))}</small></span></li>`;
      }
      const lado = m.kind === 'internal' || ehOrcim(m.author_role) ? 'chat-dir' : 'chat-esq';
      const tom = m.kind === 'internal' ? 'chat-interna' : m.kind === 'note' ? 'chat-instrucao' : m.kind === 'approval' ? 'chat-aprovacao' : '';
      const rotulo = { note: '<span class="chat-tipo"><i class="bi bi-chat-square-quote"></i> Instrução</span>', approval: '<span class="chat-tipo"><i class="bi bi-check2-square"></i> Aprovação</span>',
        internal: '<span class="chat-tipo"><i class="ic-equipe" aria-hidden="true"></i> nota interna</span>' }[m.kind] || '';
      return `${separador}<li class="chat-msg ${lado} ${tom} ${nova ? 'tl-nova' : ''} ${esconde}">
        <div class="chat-cab"><strong>${esc(m.author_name)}</strong>${tagOnde({ role: m.author_role, level: m.author_level, entity: m.author_entity, local: m.author_local })}${rotulo}${nova ? '<span class="tl-novo"><i class="bi bi-bell-fill"></i> nova</span>' : ''}
          <span class="chat-hora" title="${esc(fmt.dateTime(m.created_at))}">${esc(hora(m.created_at))}</span></div>
        <div class="chat-balao ${nova ? 'atencao pisca-3' : ''}">${Mencoes.formatar(esc(m.content)).replace(/\n/g, '<br>')}</div>
      </li>`;
    }).join('');
    const nAntigas = Math.max(0, msgsConversa.length - VISIVEIS);
    // (14/12/2026) descrição: o texto de antes e o novo (abre num clique); item do pedido: o item e o que mudou nele
    const linhaHist = (h) => (h.action === 'description' && (h.old_value || h.new_value)
      ? `<b>${esc(LABELS.history.description)}</b><details class="alt-antes"><summary>ver antes e depois</summary>
          <div><span>Antes</span>${esc(h.old_value || '—').replace(/\n/g, '<br>')}</div><div><span>Depois</span>${esc(h.new_value || '—').replace(/\n/g, '<br>')}</div></details>`
      : h.action === 'material_campos' ? `<b>${esc(LABELS.history.material_campos)}</b>: ${esc(h.old_value || '')} — ${esc(h.new_value || '')}`
        : linhaHistPadrao(h));
    const linhaHistPadrao = (h) => `<b>${esc(LABELS.history[h.action] || h.action)}</b>${
      h.action === 'description' || h.action === 'solution' ? ''
        : ['integracao', 'avaliacao_sgo', 'reaberto_sgo'].includes(h.action) ? (h.new_value ? `: ${esc(h.new_value)}` : '')
        : (h.old_value || h.new_value) ? `: ${h.old_value ? `<span class="text-muted text-decoration-line-through">${esc(fmtHistValue(h.action, h.old_value))}</span> → ` : ''}${esc(fmtHistValue(h.action, h.new_value) || '—')}` : ''}`;
    const alteracoes = [
      ...(t.messages || []).filter((m) => m.kind === 'system' && !/atualizou os dados do chamado\.$/.test(m.content || ''))
        .map((m) => ({ quando: m.created_at, quem: m.author_name, tag: tagOnde({ role: m.author_role, level: m.author_level, entity: m.author_entity, local: m.author_local }),
          html: Mencoes.formatar(esc(m.content)), nova: depoisDoAviso(m.created_at) && String(m.user_id) !== String(user.id) })),
      ...(t.history || []).map((h) => ({ quando: h.created_at, quem: h.user_name || 'Sistema', tag: '', html: linhaHist(h), nova: false })),
    ].sort((a, b) => new Date(b.quando) - new Date(a.quando));
    const altNova = alteracoes.some((x) => x.nova);
    const listaAlt = alteracoes.map((x) => `<li class="alt-item ${x.nova ? 'tl-nova' : ''}"><span class="alt-tx">${x.html}</span>
        <small>${esc(x.quem || 'Sistema')}${x.tag} · ${fmt.dateTime(x.quando)}${x.nova ? ' <span class="tl-novo"><i class="bi bi-bell-fill"></i> nova</span>' : ''}</small></li>`).join('')
      || '<li class="alt-item text-muted">Nenhuma alteração ainda.</li>';
    // (14/12/2026) abas do chamado: Detalhes (a descrição, os anexos e a conversa juntos) e Histórico (a escolhida fica
    //   lembrada nesta aba do navegador); com alteração nova, abre no Histórico
    // (14/12/2026) Conversa ganhou aba própria, com sininho quando tem mensagem nova (e abre nela)
    // (18/12/2026) a Conversa fica dentro de Detalhes, ao lado da Descrição (sem aba própria)
    const ABAS = ['detalhes', 'alteracoes'];
    const convNova = msgsConversa.some((m) => depoisDoAviso(m.created_at) && String(m.user_id) !== String(user.id));
    let abaInicial = 'detalhes';
    try { const s = sessionStorage.getItem('td_aba'); if (ABAS.includes(s)) abaInicial = s; } catch { /* padrão */ }
    if (convNova) abaInicial = 'detalhes'; else if (altNova) abaInicial = 'alteracoes';
    const naDetalhes = abaInicial === 'detalhes' ? '' : 'd-none';
    const nAnexos = (t.attachments || []).length;
    // "Hoje, 14:32", "Ontem, 09:10" ou "12/12/2026, 08:00"
    const diaSP = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const fmtQuando = (d) => {
      if (!d) return '';
      const dia = diaSP(d);
      const hora = new Date(d).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
      return `${dia === diaSP(Date.now()) ? 'Hoje' : dia === diaSP(Date.now() - 864e5) ? 'Ontem' : dia}, ${hora}`;
    };
    const icoChamado = (t.materials || []).length ? 'bi-box-seam' : (t.manutencoes || []).length || t.manut_pendente ? 'bi-tools' : 'bi-headset';
    // Atividade recente: as últimas mudanças (o resto em Histórico)
    const recentes = alteracoes.slice(0, 4);
    const atividadeCard = recentes.length ? `
      <div class="card panel-card mb-3 td-ativ">
        <div class="card-header d-flex align-items-center gap-2"><span class="flex-grow-1"><i class="bi bi-clock-history me-1"></i> Atividade recente</span>
          <button type="button" class="btn btn-link btn-sm p-0 td-ver-hist">Ver tudo <i class="bi bi-arrow-right"></i></button></div>
        <ul class="td-ativ-lista">${recentes.map((x) => `<li><span class="td-ativ-ponto" aria-hidden="true"></span>
          <small>${esc(fmtQuando(x.quando))}</small><div>${x.html.replace(/<details[\s\S]*<\/details>/, '')}</div><small>${esc(x.quem || 'Sistema')}</small></li>`).join('')}</ul>
      </div>` : '';

    el.innerHTML = `
      <div class="td-carrossel" id="td-carrossel" aria-label="Outros chamados">${TdCarrossel.html(t.id)}</div>
      <div class="tdh">
        <a class="tdh-voltar" href="#/tickets" title="Voltar para os chamados" aria-label="Voltar para os chamados"><i class="bi bi-arrow-left"></i></a>
        <div class="tdh-ico" aria-hidden="true"><i class="bi ${icoChamado}"></i></div>
        <div class="tdh-tx">
          <div class="tdh-tags">
            ${ingresso(t.number)}
            ${badgeStatus(t.status)}
            ${Entrega.seloDoChamado(t)}
            ${t.origem ? seloSgo(t) : ''}
            ${badgeImpact(t)}
            ${t.approval_status !== 'none' ? `<span class="badge bd-approval-${t.approval_status}">${LABELS.approval[t.approval_status]}</span>` : ''}
            ${t.fechamento_pedido_em && [1, 2, 3, 4].includes(t.status) ? `<span class="badge td-fech-pedido" title="Motivo: ${esc(t.fechamento_motivo || '')} · ${esc(fmt.dateTime(t.fechamento_pedido_em))}"><i class="bi bi-check2-circle" aria-hidden="true"></i> Fechamento solicitado por ${esc(t.fechamento_pedido_por_nome || 'alguém da ORCIM')}</span>` : ''}
          </div>
          <h1 class="tdh-tit">${esc(t.title)}</h1>
          <div class="tdh-meta">
            <span><i class="bi bi-building"></i>${esc(t.entity_name || '—')}</span>
            ${t.location_name ? `<span><i class="bi bi-geo-alt"></i>${esc(t.location_name)}</span>` : ''}
            ${t.display_category ? `<span><i class="bi bi-tag"></i>${esc(t.display_category)}</span>` : ''}
            <span title="Aberto em ${esc(fmt.dateTime(t.created_at))}"><i class="bi bi-clock"></i>${esc(fmtQuando(t.created_at))}</span>
          </div>
          ${empresaWaPadrao ? `<div class="mt-2"><span class="badge text-bg-warning"><i class="bi bi-exclamation-triangle me-1"></i>Empresa não atribuída — obrigatório antes de resolver</span></div>` : ''}
        </div>
        ${actionBar}
      </div>

      ${avisosHtml}
      ${approvalBox}

      <div class="row g-3">
        <div class="col-lg-8 td-col-main">
          <div class="card panel-card mb-3 td-main">
            <div class="td-tabs td-abas" role="tablist" aria-label="Partes do chamado">
              <button type="button" class="td-aba ${abaInicial === 'detalhes' ? 'on' : ''}" data-aba="detalhes" role="tab"><i class="bi bi-file-earmark-text"></i> Detalhes</button>
              <button type="button" class="td-aba ${abaInicial === 'alteracoes' ? 'on' : ''}" data-aba="alteracoes" role="tab" title="Tudo o que mudou no chamado: situação, campos, técnico, itens, com quem fez"><i class="bi bi-clock-history"></i> Histórico${alteracoes.length ? ` <b>${alteracoes.length}</b>` : ''}${altNova ? '<span class="td-aba-ponto" title="Tem alteração nova"></span>' : ''}</button>
            </div>
            <div class="card-body td-painel td-p-desc ${naDetalhes}" data-painel="detalhes">
              <div class="td-bloco td-desc-bloco">
                <div class="td-sec"><i class="bi bi-file-earmark-text"></i> Descrição</div>
                <p class="mb-0 ticket-desc">${Mencoes.formatar(esc(t.description)).replace(/\n/g, '<br>')}</p>
                ${antesCard || contatoApi ? `<div class="mt-3">${antesCard}${contatoApi}</div>` : ''}
                ${(can.add_items || soProprio) && !t.exemplo ? `<div class="td-add-rodape"><button type="button" class="td-add-req td-add-item" title="Pedir uma peça, material ou equipamento neste chamado: entra no pedido e ${isRequester ? 'você acompanha' : 'quem abriu acompanha'} em Meus pedidos">
                  <i class="bi bi-cart-plus" aria-hidden="true"></i> Adicionar requisição de item</button></div>` : ''}
              </div>
            </div>
            <div class="card-body td-painel td-p-anexos ${naDetalhes}" data-painel="detalhes">
              <div class="td-bloco">
              <div class="td-anexos-barra">
                <div class="td-sec mb-0"><i class="bi bi-paperclip"></i> Anexos${nAnexos ? ` <b>${nAnexos}</b>` : ''}${nAnexos ? '' : '<span class="td-sec-nota">nenhum ainda</span>'}</div>
                <span class="d-flex gap-2">
                  <button class="btn btn-sm btn-outline-secondary btn-anexo" id="td-add-att"><i class="bi bi-paperclip me-1"></i>Anexar arquivo</button>
                  <button class="btn btn-sm btn-outline-secondary btn-anexo" id="td-add-photo"><i class="bi bi-camera me-1"></i>Tirar foto</button>
                </span>
              </div>
            ${fotosDoChamado(t).length ? `<div class="td-galeria" id="td-galeria">${Galeria.miniaturas(fotosDoChamado(t), { rotulo: 'Fotos do chamado' })}</div>` : ''}
            <div class="list-group list-group-flush" id="td-att-list">${(t.attachments||[]).filter(f => !ehFotoDoChamado(f)).map(f => {
              const isImg = /^image\//.test(f.mime_type || '');
              const url = `/api/tickets/${t.id}/attachments/${f.id}/file?token=${encodeURIComponent(API.token || '')}`;
              return `<div class="list-group-item d-flex align-items-center gap-2 small" data-att="${f.id}">
                <i class="bi ${isImg ? 'bi-image text-info' : 'bi-file-earmark text-secondary'}"></i>
                <div class="flex-grow-1 text-truncate">
                  <a href="${url}" target="_blank" class="text-decoration-none">${esc(f.file_name)}</a>
                  <div class="text-muted" style="font-size:.75rem">${f.file_size ? (f.file_size/1024/1024).toFixed(1)+' MB · ' : ''}${esc(f.uploaded_by_name||'—')} · ${fmt.dateTime(f.created_at)}</div>
                </div>
                ${isImg ? `<a href="${url}&inline=1" target="_blank" class="btn btn-sm btn-outline-secondary"><i class="bi bi-eye"></i></a>` : ''}
                <a href="${url}" class="btn btn-sm btn-outline-secondary"><i class="bi bi-download"></i></a>
                <button class="btn btn-sm btn-outline-danger td-del-att" data-att="${f.id}" title="Remover"><i class="bi bi-trash"></i></button>
              </div>`;
            }).join('')}</div>
            <input type="file" id="td-att-input" multiple hidden accept="${ANEXO_ACCEPT}">
            <input type="file" id="td-photo-input" accept="image/*" capture="environment" hidden>
              </div>
          </div>

            <div class="card-body td-painel td-p-conv ${naDetalhes}" data-painel="detalhes" id="td-conversa">
              <div class="td-bloco">
              <div class="td-sec"><i class="bi bi-chat-dots"></i> Conversa${msgsConversa.length ? ` <b>${msgsConversa.length}</b>` : ''}${convNova ? ' <span class="tl-novo"><i class="bi bi-bell-fill"></i> nova</span>' : ''}</div>
              ${nAntigas ? `<button type="button" class="btn btn-link btn-sm p-0 mb-2 td-ver-antigas"><i class="bi bi-chevron-up"></i> Mostrar ${nAntigas} ${nAntigas === 1 ? 'mensagem anterior' : 'mensagens anteriores'}</button>` : ''}
              ${msgsConversa.length ? `<ul class="chat-lista mb-0">${timeline}</ul>` : '<div class="text-muted small">Nenhuma mensagem ainda.</div>'}
              <div class="d-flex gap-2 mt-3">
                <input class="form-control" id="msg-content" placeholder="${isManager ? 'Escreva uma instrução para a equipe...' : 'Escreva uma mensagem... (@ cita uma pessoa, # cita um chamado)'}" maxlength="2000" autocomplete="off">
                <button class="btn btn-primary" id="btn-send-msg">
                  <i class="bi bi-send"></i> ${isManager ? 'Instrução' : 'Enviar'}
                </button>
              </div>
              ${can.internal_notes ? `
              <div class="form-check mt-2">
                <input class="form-check-input" type="checkbox" id="msg-internal">
                <label class="form-check-label small" for="msg-internal"><i class="ic-equipe me-1" aria-hidden="true"></i>Nota interna (só a equipe vê; o cliente não vê)</label>
              </div>` : ''}
              </div>
            </div>
            <div class="card-body td-painel ${abaInicial === 'alteracoes' ? '' : 'd-none'}" data-painel="alteracoes">
              <ul class="alt-lista">${listaAlt}</ul>
            </div>
          </div>
          ${(t.manutencoes || []).length ? `
          <div class="card panel-card mb-3 td-manut ${manutNovo ? 'atencao pisca-3' : ''}">
            <div class="card-header d-flex align-items-center flex-wrap gap-2"><span><i class="bi bi-tools me-1"></i> Manutenção do item${manutNovo ? ' <span class="tl-novo"><i class="bi bi-bell-fill"></i> mudou</span>' : ''}</span>
              ${Roles.can(user, 'inventory.manage') && Roles.isStaff(user) ? '<a class="btn btn-sm btn-outline-secondary ms-auto" href="#/inventario-teste/manutencao"><i class="bi bi-arrow-repeat"></i> Mudar a etapa</a>' : '<a class="btn btn-sm btn-outline-secondary ms-auto" href="#/meus-pedidos?aba=manutencao"><i class="bi bi-bag-check"></i> Meus pedidos</a>'}</div>
            <div class="mp-itens">${t.manutencoes.map((m) => ManutUI.item(m, { problema: false })).join('')}</div>
          </div>` : ''}
          ${(t.materials || []).length ? `
          <div class="card panel-card mb-3 td-pedido-card ${pedidoNovo ? 'atencao pisca-3' : ''}">
            <div class="card-header d-flex align-items-center flex-wrap gap-2"><span class="flex-grow-1"><i class="bi bi-box-seam me-1"></i> Materiais pedidos${pedidoNovo ? ' <span class="tl-novo"><i class="bi bi-bell-fill"></i> mudou</span>' : ''}</span>
              ${EntregaTela.registra() && t.status !== 7 && t.materials.some((m) => !['entregue', 'cancelado'].includes(m.status)) ? `<a class="btn btn-sm btn-outline-secondary" href="#/entregas/nova?chamado=${t.id}"><i class="bi bi-vector-pen" aria-hidden="true"></i> Registrar entrega</a>` : ''}</div>
            <div class="pd-itens" id="td-pedido">${t.materials.map((m) => PedidoUI.linhaItem(t, m, { podeMudar: !!(can.resolve || Roles.can(user, 'inventory.manage')), vePreco: Roles.can(user, 'values.view'), locais: [] })).join('')}</div>
          </div>` : ''}
          ${Entrega.cartaoDoChamado(t)}
        </div>

        <div class="col-lg-4">
          ${reabrirBtn && !/act-resolve|act-encerrar-usuario/.test(principal) ? `<button type="button" class="btn btn-primary w-100 td-fechar-lado" data-clica="act-reopen"><i class="bi bi-arrow-counterclockwise"></i> ${reabrirRot}</button>` : ''}
          <!-- (16/12/2026) um "Fechar chamado" só: o do alto da tela (o daqui, igual, saiu) -->
          ${solicCard}
          ${tecCard}
          ${infoCard}
          ${ocCard}
          ${slaCard}
          ${atividadeCard}
          ${obsCard}
          ${sgoCard}
          <div class="card panel-card mb-3">
            <div class="card-header"><i class="bi bi-card-list me-1"></i> Mais detalhes</div>
            <div class="card-body p-0">
              <table class="table table-sm mb-0 info-table">
                <tbody>
                  ${!Inv.ligado() ? '' : `<tr><th>Equipamento</th><td>${t.asset_id ? Item.titulo({ asset_id: t.asset_id, asset_name: t.asset_name || 'Equipamento', asset_tag: t.asset_tag, type: t.asset_type, status: t.asset_status, location_id: t.asset_location_id, location_name: t.asset_location_name, entity_id: t.entity_id, manut_status: ((t.manutencoes || []).find((m) => String(m.asset_id) === String(t.asset_id) && !MANUT_FIM.includes(m.status)) || {}).status, manut_vezes: ((t.manutencoes || [])[0] || {}).manut_vezes }) : t.asset_pendente ? '<span class="tg tg-amber"><i class="bi bi-upc-scan"></i> etiqueta não encontrada</span>' : t.asset_nao_aplica ? '<span class="text-muted">Não se aplica (item sem etiqueta)</span>' : '<span class="text-muted">—</span>'}</td></tr>`}
                  <tr><th>Abertura</th><td>${fmt.dateTime(t.created_at)}</td></tr>
                  <tr><th>Atribuído em</th><td>${t.assigned_at ? fmt.dateTime(t.assigned_at) : '—'}</td></tr>
                  ${t.assigned_at ? `<tr><th>Desde a atribuição</th><td>${fmtDuration(t.assigned_at, t.resolved_at || t.closed_at)}</td></tr>` : ''}
                  ${t.resolved_at ? `<tr><th>Resolvido em</th><td>${fmt.dateTime(t.resolved_at)}</td></tr>` : ''}
                  ${t.closed_at ? `<tr><th>Fechado em</th><td>${fmt.dateTime(t.closed_at)}</td></tr>` : ''}
                  <tr><th>Aprovação</th><td>${esc(LABELS.approval[t.approval_status] || '—')}</td></tr>
                  ${t.resolution_notes ? `<tr class="table-success"><th>O que foi feito</th><td>${esc(t.resolution_notes).replace(/\n/g, '<br>')}${t.resolved_by_name ? `<br><small class="text-muted">por ${esc(t.resolved_by_name)}</small>` : ''}</td></tr>` : ''}
                  ${t.equipment_action_label && Inv.ligado() ? `<tr><th>Com o equipamento</th><td>${esc(t.equipment_action_label)}</td></tr>` : ''}
                  ${t.resolution_cause_name ? `<tr><th>Causa <i class="ic-equipe" title="Só a equipe vê"></i></th><td>${esc(t.resolution_cause_name)}</td></tr>` : ''}
                  ${t.requester_rating !== undefined && t.requester_rating !== null ? `<tr><th>Nota do usuário <i class="ic-equipe" title="Só a equipe vê"></i></th><td>${starsHtml(t.requester_rating)} ${t.requester_rating}/5${t.requester_rating_criteria ? `<ul class="ck-resumo">${Object.entries(CHECKLIST_NOTA).map(([k, v]) => `<li class="${t.requester_rating_criteria[k] ? 'sim' : 'nao'}"><i class="bi ${t.requester_rating_criteria[k] ? 'bi-check-lg' : 'bi-x-lg'}"></i>${esc(v)}</li>`).join('')}</ul>` : ''}${t.requester_rating_comment ? `<small class="text-muted">${esc(t.requester_rating_comment)}</small>` : ''}</td></tr>` : ''}
                  ${(t.avaliacoes || []).length > 1 ? `<tr><th>Avaliações <i class="ic-equipe" title="Só a equipe vê · todas contam nos relatórios"></i></th><td><ol class="td-avaliacoes">${t.avaliacoes.map((a) => `<li>
                    <b>${a.ciclo}ª ${a.tipo === 'sgo' ? 'do gerente (SGO)' : 'da TI'}</b> · ${a.nota != null ? `${starsHtml(a.nota)} ${a.nota}/5` : 'sem nota'}${a.reabriu ? ' <span class="tg tg-amber">reabriu</span>' : ''}
                    <small class="text-muted">${esc(fmt.dateTime(a.em))}${a.por_nome ? ` · ${esc(a.por_nome)}` : ''}</small>${a.comentario ? `<div class="small">“${esc(a.comentario)}”</div>` : ''}</li>`).join('')}</ol>
                    <small class="text-muted">O chamado foi reaberto: todas as avaliações contam nos relatórios.</small></td></tr>` : ''}
                  ${t.requester_close_reason ? `<tr><th>Encerramento pelo usuário</th><td>${esc(LABELS.encerraUsuario[t.requester_close_reason] || t.requester_close_reason)}</td></tr>` : ''}
                </tbody>
              </table>
            </div>
          </div>

          ${Roles.isMaster(user) ? '<div class="text-end mb-3"><button type="button" class="btn btn-sm btn-link text-danger p-0" id="act-excluir"><i class="bi bi-trash"></i> Excluir chamado</button></div>' : ''}
          ${t.approval_status === 'pending' && !canClientApprove ? `
          <div class="alert alert-secondary small"><i class="bi bi-hourglass-split me-1"></i>
            Solução proposta aguardando aprovação do cliente.</div>` : ''}
        </div>
      </div>

      ${modals()}`;

    wireActions();
    wireModals();
    wireObservadores();
    if (daOrcim) carregarOcorrencias();

    // (21/12/2026) Ocorrências ligadas a este chamado; "Registrar" já vem com o chamado e o local preenchidos
    async function carregarOcorrencias() {
      const caixa = el.querySelector('#td-oc-lista'); if (!caixa) return;
      let os = [];
      try { os = await API.get(`/ocorrencias?ticket_id=${encodeURIComponent(t.id)}`); } catch (e) { caixa.textContent = e.message; return; }
      el.querySelector('#td-oc-n').textContent = os.length;
      const fechando = [1, 2, 3, 4].includes(Number(t.status));
      caixa.className = os.length ? '' : 'small text-muted px-3 py-2';
      caixa.innerHTML = os.length ? `<ul class="list-group list-group-flush">${os.map((o) => `
        <li class="list-group-item td-oc-item g-${esc(o.gravidade)}">
          <div class="d-flex align-items-start gap-2">
            <div class="flex-grow-1 min-w-0">
              <div><b>OC-${o.id}</b> · ${esc(o.causa_nome || 'Sem causa')}</div>
              ${o.pessoa_nome ? `<div class="td-oc-quem"><i class="bi bi-person" aria-hidden="true"></i> ${esc(o.pessoa_nome)}${o.pessoa_cargo ? ` · ${esc(o.pessoa_cargo)}` : ''}</div>` : ''}
              <div class="td-oc-desc">${esc(o.descricao)}</div>
            </div>
            <button type="button" class="btn btn-sm btn-link p-0 td-oc-edit" data-id="${o.id}" aria-label="Editar OC-${o.id}" title="Editar"><i class="bi bi-pencil" aria-hidden="true"></i></button>
          </div>
        </li>`).join('')}</ul>`
        : (fechando ? 'Nenhuma ainda. Ela é registrada no fechamento do chamado, ou agora pelo “Registrar”.' : 'Nenhuma ocorrência ligada.');
      caixa.querySelectorAll('.td-oc-edit').forEach((b) => b.addEventListener('click', () => {
        const o = os.find((x) => String(x.id) === b.dataset.id);
        OcorrenciaForm.abrir({ oc: o, onSalvo: () => carregarOcorrencias() });
      }));
    }
    el.querySelector('#td-oc-add')?.addEventListener('click', () => OcorrenciaForm.abrir({
      inicio: { ticket_id: t.id, ticket_number: t.number, location_id: t.location_id || '', descricao: '' },
      onSalvo: () => carregarOcorrencias(),
    }));
    el.querySelectorAll('.td-add-item').forEach((b) => b.addEventListener('click', () => adicionarItens()));

    // links antigos (?resolve=1 / ?assign=1): abre a janela certa
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    if ((q.get('resolve') || q.get('assign')) && !opts.silent) {
      history.replaceState(null, '', `#/tickets/${t.id}`);
      if (q.get('resolve') && can.resolve) TicketModals.resolve(t, { onDone: () => afterReload() });
      else if (q.get('assign') && can.assign) TicketModals.assign(t, { onDone: () => afterReload() });
    }
    // (14/12/2026) o botão grande da coluna da direita faz o mesmo que o do alto
    el.querySelector('.td-fechar-lado')?.addEventListener('click', (ev) => el.querySelector('#' + ev.currentTarget.dataset.clica)?.click());
    el.querySelector('#act-resolve')?.addEventListener('click', () => TicketModals.resolve(t, { toStatus: (fechaDireto || t.awaiting_evaluation) ? 6 : 5, onDone: () => afterReload() }));
    el.querySelector('#act-pause')?.addEventListener('click', () => TicketModals.pause(t, { onDone: () => afterReload() }));
    el.querySelector('#act-fech-pedir')?.addEventListener('click', async () => {
      const MOTIVOS = ['Já resolvido', 'Resolvido em outro chamado (duplicado)', 'Sem retorno de quem pediu', 'Não é com a T.I.', 'Outro'];
      const r = await confirmDialog({ title: 'Solicitar fechamento', confirmText: 'Solicitar fechamento',
        body: `<p class="small text-muted mb-2">O chamado continua aberto para o técnico responsável${t.assigned_name ? ` (<b>${esc(t.assigned_name)}</b>)` : ''}, que recebe o aviso e fecha. Fica no alto do chamado: <b>Fechamento solicitado por ${esc(user.name || '')}</b>.</p>
          <fieldset class="pd-compra-onde"><legend class="form-label small mb-1">Por que fechar?</legend>
          ${MOTIVOS.map((m, i) => `<label class="pd-compra-op"><input type="radio" name="fech-motivo" value="${esc(m)}" ${i === 0 ? 'checked' : ''}><span><b>${esc(m)}</b></span></label>`).join('')}</fieldset>
          <label class="form-label small mt-3 mb-1" for="fech-detalhe">Detalhes <span class="text-muted">(opcional; em "Outro", conte o motivo)</span></label>
          <textarea class="form-control form-control-sm" id="fech-detalhe" rows="2" maxlength="300" placeholder="Ex.: o técnico trocou o cabo na visita de ontem"></textarea>`,
        ler: (mm) => {
          const motivo = mm.querySelector('input[name="fech-motivo"]:checked').value; const detalhe = mm.querySelector('#fech-detalhe').value.trim();
          if (motivo === 'Outro' && detalhe.length < 3) { erroCampo(mm.querySelector('#fech-detalhe'), 'Conte o motivo.'); return null; }
          return { motivo, detalhe };
        } });
      if (!r) return;
      try { await API.post(`/tickets/${t.id}/fechamento-solicitado`, r); toast(t.assigned_name ? `Fechamento solicitado. ${t.assigned_name} foi avisado.` : 'Fechamento solicitado.', 'success'); afterReload(); } catch (e) { showError(e); }
    });
    el.querySelector('#act-fech-retirar')?.addEventListener('click', async () => {
      if (!await confirmDialog({ title: 'Retirar a solicitação de fechamento', confirmText: 'Retirar', body: `Fechamento solicitado por <b>${esc(t.fechamento_pedido_por_nome || '')}</b>. Motivo: ${esc(t.fechamento_motivo || '')}.` })) return;
      try { await API.request('DELETE', `/tickets/${t.id}/fechamento-solicitado`); toast('Solicitação de fechamento retirada.', 'success'); afterReload(); } catch (e) { showError(e); }
    });
    // pedido de material: preço, posto, tipo e situação de cada item (ligado ao inventário)
    const tdPedido = el.querySelector('#td-pedido');
    if (tdPedido && (can.resolve || Roles.can(user, 'inventory.manage'))) {
      API.get(`/locations?entity_id=${t.entity_id}&active=true`).catch(() => []).then((locais) => {
        tdPedido.innerHTML = t.materials.map((m) => PedidoUI.linhaItem(t, m, { podeMudar: true, vePreco: Roles.can(user, 'values.view'), locais })).join('');
        PedidoUI.ligar(tdPedido, () => afterReload());
      });
    }
    const eqPend = el.querySelector('#eq-pend');
    if (eqPend) {
      API.get(`/inventory/assets?entity_id=${t.entity_id}&limit=500`).then((lista) => {
        const aqui = lista.filter((a) => String(a.location_id) === String(t.location_id));
        const outros = lista.filter((a) => String(a.location_id) !== String(t.location_id));
        const opt = (a) => `<option value="${a.id}">${esc(a.asset_tag ? `${a.asset_tag} · ` : '')}${esc(a.name)}</option>`;
        eqPend.innerHTML = '<option value="">— escolha —</option>' + (aqui.length ? `<optgroup label="${esc(t.location_name || 'Neste local')}">${aqui.map(opt).join('')}</optgroup>` : '')
          + (outros.length ? `<optgroup label="Outros locais">${outros.map(opt).join('')}</optgroup>` : '');
      }).catch(() => { eqPend.innerHTML = '<option value="">Não foi possível carregar</option>'; });
      el.querySelector('#eq-pend-ok').addEventListener('click', async () => {
        if (!eqPend.value) { toast('Escolha o equipamento.', 'warning'); return; }
        try { await API.patch(`/tickets/${t.id}`, { asset_id: parseInt(eqPend.value, 10) }); toast('Equipamento marcado.', 'success'); afterReload(); } catch (e) { showError(e); }
      });
    }
    el.querySelector('#act-encerrar-usuario')?.addEventListener('click', () => TicketModals.encerrarUsuario(t, { onDone: () => afterReload() }));
    el.querySelector('#act-assign')?.addEventListener('click', () => TicketModals.assign(t, { onDone: () => afterReload() }));

    // ---------------- acoes ----------------
    function afterReload() { renderDetail(el, { silent: true }); }
    TdCarrossel.ligar(el.querySelector('#td-carrossel'), t, user);

    // (07/12/2026) Adicionar item: a TI pede a peça no próprio chamado, pelo catálogo (as 3 abas e as categorias).
    //   Escolhe um ou mais itens, ajusta a quantidade e manda: entram no pedido deste chamado (Meus pedidos, Pedidos, rota).
    function adicionarItens() {
      const escolhidos = []; // { m, qtd }
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.tabIndex = -1;
      m.setAttribute('aria-labelledby', 'ai-tit');
      m.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title" id="ai-tit"><i class="bi bi-box-seam me-1"></i> Adicionar item ao chamado ${esc(t.number)}</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body">
          <p class="small text-muted mb-2">Escolha no catálogo. O item entra no pedido deste chamado e segue o caminho normal: comprar, separar, rota e entrega.
            ${isRequester ? 'Você acompanha em Meus pedidos.' : `${esc(t.requester_name || 'O solicitante')} é avisado e acompanha em Meus pedidos.`}</p>
          <div id="ai-cat">${esqueleto('mini')}</div>
          <div class="ai-lista mt-3" id="ai-lista" aria-live="polite"></div>
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
          <button type="button" class="btn btn-primary" id="ai-ok" disabled><i class="bi bi-plus-lg me-1"></i> Adicionar ao chamado</button></div>
      </div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m);
      const lista = m.querySelector('#ai-lista');
      const ok = m.querySelector('#ai-ok');
      const pintar = () => {
        lista.innerHTML = escolhidos.length ? `<div class="ai-tit">Para pedir</div>${escolhidos.map((x, i) => `
          <div class="ai-it"><i class="bi ${matIcone(x.m)}"></i><span class="flex-grow-1">${esc(x.m.name)}<small>${esc((MAT_TIPOS[x.m.tipo] || {}).nome || '')}</small></span>
            <span class="ai-qtd"><button type="button" data-menos="${i}" aria-label="Menos um">−</button><input type="number" min="1" max="999" value="${x.qtd}" data-qtd="${i}" aria-label="Quantidade de ${esc(x.m.name)}"><button type="button" data-mais="${i}" aria-label="Mais um">+</button></span>
            <button type="button" class="btn btn-sm btn-link text-danger p-0" data-tira="${i}" aria-label="Tirar ${esc(x.m.name)}"><i class="bi bi-x-lg"></i></button></div>`).join('')}`
          : '<div class="ai-vazio"><i class="bi bi-hand-index"></i> Clique num item do catálogo para pôr no pedido.</div>';
        ok.disabled = !escolhidos.length;
        ok.innerHTML = `<i class="bi bi-plus-lg me-1"></i> Adicionar ${escolhidos.length > 1 ? `${escolhidos.length} itens` : 'ao chamado'}`;
      };
      lista.addEventListener('click', (e) => {
        const b = e.target.closest('[data-menos],[data-mais],[data-tira]');
        if (!b) return;
        if (b.dataset.tira !== undefined) escolhidos.splice(Number(b.dataset.tira), 1);
        else { const x = escolhidos[Number(b.dataset.menos ?? b.dataset.mais)]; x.qtd = Math.min(999, Math.max(1, x.qtd + (b.dataset.mais !== undefined ? 1 : -1))); }
        pintar();
      });
      lista.addEventListener('change', (e) => {
        const inp = e.target.closest('[data-qtd]');
        if (inp) { escolhidos[Number(inp.dataset.qtd)].qtd = Math.min(999, Math.max(1, parseInt(inp.value, 10) || 1)); pintar(); }
      });
      CatalogoAbas.ligar(m.querySelector('#ai-cat'), (mat) => {
        const ja = escolhidos.find((x) => String(x.m.id) === String(mat.id));
        if (ja) ja.qtd = Math.min(999, ja.qtd + 1); else escolhidos.push({ m: mat, qtd: 1 });
        pintar();
      }, { vazio: 'Nada aqui. Se o item não está no catálogo, cadastre em Cadastros > Materiais.' });
      pintar();
      ok.addEventListener('click', async () => {
        ok.disabled = true;
        try {
          await API.post(`/tickets/${t.id}/materials`, { itens: escolhidos.map((x) => ({ material_id: x.m.id, quantity: x.qtd })) });
          toast(escolhidos.length > 1 ? 'Itens adicionados ao pedido do chamado.' : 'Item adicionado ao pedido do chamado.', 'success');
          modal.hide();
          afterReload();
        } catch (e) { ok.disabled = false; showError(e); }
      });
      m.addEventListener('hidden.bs.modal', () => m.remove());
      modal.show();
    }

    // Observadores (07/12/2026): marcar mais gente, tirar (quem abriu, quem marcou, a equipe) e sair (a própria pessoa)
    function wireObservadores() {
      const form = el.querySelector('#td-obs-form');
      let pick = null;
      el.querySelector('#td-obs-add')?.addEventListener('click', () => {
        form.classList.toggle('d-none');
        if (!form.classList.contains('d-none')) {
          if (!pick) pick = ObsPicker.montar(el.querySelector('#td-obs-pick'), { carregar: () => API.get(`/tickets/${t.id}/observadores/candidatos`) });
          el.querySelector('#td-obs-pick-q').focus();
        }
      });
      el.querySelector('#td-obs-cancel')?.addEventListener('click', () => { form.classList.add('d-none'); pick?.recarregar(); });
      el.querySelector('#td-obs-ok')?.addEventListener('click', async (e) => {
        const ids = pick ? pick.ids() : [];
        if (!ids.length) { toast('Digite o nome e escolha quem vai acompanhar.', 'warning'); el.querySelector('#td-obs-pick-q')?.focus(); return; }
        e.currentTarget.disabled = true;
        try {
          await API.post(`/tickets/${t.id}/watchers`, { user_ids: ids });
          toast(ids.length === 1 ? 'Observador marcado: a pessoa vai receber os avisos.' : 'Observadores marcados: vão receber os avisos.', 'success');
          afterReload();
        } catch (err) { e.currentTarget.disabled = false; showError(err); }
      });
      el.querySelectorAll('.td-obs-rm').forEach((b) => b.addEventListener('click', async () => {
        const eu = b.dataset.id === String(user.id);
        const ok = await confirmDialog(eu
          ? { title: 'Parar de acompanhar', body: 'Você deixa de receber os avisos deste chamado.', confirmText: 'Parar de acompanhar' }
          : { title: 'Tirar observador', body: `${esc(b.dataset.nome)} deixa de receber os avisos deste chamado.`, confirmText: 'Tirar', danger: true });
        if (!ok) return;
        try {
          await API.del(`/tickets/${t.id}/watchers/${b.dataset.id}`);
          toast(eu ? 'Você parou de acompanhar este chamado.' : 'Observador tirado.', 'info');
          // quem só via o chamado por ser observador perde o acesso: volta para Meus chamados
          if (eu && !(await API.get(`/tickets/${t.id}`).then(() => true).catch(() => false))) { location.hash = '#/mine'; return; }
          afterReload();
        } catch (err) { showError(err); }
      }));
    }

    function wireActions() {
      const attInput = el.querySelector('#td-att-input');
      const photoInput = el.querySelector('#td-photo-input');
      el.querySelector('#td-add-att')?.addEventListener('click', () => attInput?.click());
      el.querySelector('#td-add-photo')?.addEventListener('click', () => photoInput?.click());
      const enviarAnexos = async (input) => {
        const files = filtrarAnexos(input.files);
        input.value = '';
        if (!files.length) return;
        const grandes = files.filter((f) => f.size > 15 * 1024 * 1024);
        if (grandes.length) { toast(`${grandes[0].name}: maior que 15 MB`, 'warning'); return; }
        const fd = new FormData();
        files.forEach(f => fd.append('files', f));
        try {
          await API.post(`/tickets/${t.id}/attachments`, fd, true);
          toast(files.length === 1 ? 'Anexo enviado.' : `${files.length} anexos enviados.`, 'success');
          afterReload();
        } catch (e) { showError(e); }
      };
      attInput?.addEventListener('change', () => enviarAnexos(attInput));
      photoInput?.addEventListener('change', () => enviarAnexos(photoInput));
      // a foto grande ao clicar no quadradinho; "Remover" na janela (o mesmo que o lixinho da lista)
      Galeria.ligar(el.querySelector('#td-galeria'), fotosDoChamado(t), {
        aoRemover: async (it) => {
          const ok = await confirmDialog({ title: 'Excluir foto', body: `Excluir ${esc(it.nome || 'esta foto')} do chamado?`, confirmText: 'Excluir', danger: true });
          if (!ok) return;
          try { await API.del(`/tickets/${t.id}/attachments/${it.id}`); toast('Foto removida.', 'warning'); afterReload(); } catch (e) { showError(e); }
        },
      });
      el.querySelectorAll('.td-del-att').forEach((b) => b.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Remover anexo', body: 'Excluir este anexo do chamado?', confirmText: 'Remover', danger: true });
        if (!ok) return;
        try { await API.del(`/tickets/${t.id}/attachments/${b.dataset.att}`); toast('Anexo removido.', 'warning'); afterReload(); }
        catch (e) { showError(e); }
      }));

      el.querySelector('#act-atender')?.addEventListener('click', async () => {
        try { await Atendimento.atender(t.id); toast('Agora você está atendendo este chamado.', 'success'); afterReload(); }
        catch (e) { showError(e); }
      });
      el.querySelector('#act-parar')?.addEventListener('click', async () => {
        try { await Atendimento.parar(); toast('Atendimento pausado.', 'info'); afterReload(); }
        catch (e) { showError(e); }
      });

      el.querySelector('#act-take')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Assumir chamado', body: `Deseja assumir o chamado ${t.number}?`, confirmText: 'Assumir' });
        if (!ok) return;
        try { await API.post(`/tickets/${t.id}/assign`, { assumir: true }); toast('Agora o chamado está com você.', 'success'); afterReload(); }
        catch (e) { showError(e); }
      });

      el.querySelectorAll('#act-approve').forEach((b) => b.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Aprovar solução',
          body: `Confirma a aprovação da solução do chamado ${t.number}?<br>O chamado será <b>fechado</b>.`,
          confirmText: 'Aprovar e fechar',
        });
        if (!ok) return;
        const note = el.querySelector('#approval-note')?.value || '';
        try {
          await API.post(`/tickets/${t.id}/approval/respond`, { decision: 'approved', comment: note });
          toast('Solução aprovada. Chamado fechado.', 'success'); afterReload();
        } catch (e) { showError(e); }
      }));

      el.querySelectorAll('#act-reject').forEach((b) => b.addEventListener('click', async () => {
        const note = el.querySelector('#approval-note')?.value || '';
        const ok = await confirmDialog({
          title: 'Reprovar solução',
          body: `Você está reprovando a solução do chamado ${t.number}. O chamado voltará para "Em andamento".`,
          confirmText: 'Reprovar', danger: true,
        });
        if (!ok) return;
        try {
          await API.post(`/tickets/${t.id}/approval/respond`, { decision: 'rejected', comment: note });
          toast('Solução reprovada.', 'warning'); afterReload();
        } catch (e) { showError(e); }
      }));

      el.querySelector('#act-cancel')?.addEventListener('click', () => TicketModals.cancelar(t, { onDone: () => afterReload() }));

      el.querySelector('#act-reopen')?.addEventListener('click', () => TicketModals.reopen(t, { equipe: !!can.reopen_equipe, onDone: () => afterReload() }));

      el.querySelector('#act-note-focus')?.addEventListener('click', () => { el.querySelector('.td-aba[data-aba="detalhes"]')?.click(); el.querySelector('#msg-content').scrollIntoView({ block: 'center' }); el.querySelector('#msg-content').focus(); });

      // chamado perdido: escolher o local (e, se quiser, gravar o CNPJ nele para os próximos pedidos)
      const selPerdido = el.querySelector('#td-perdido-loc');
      if (selPerdido) {
        API.get(`/locations?entity_id=${t.entity_id}&active=true`).then((ls) => {
          selPerdido.insertAdjacentHTML('beforeend', ls.map((l) => `<option value="${l.id}">${esc(l.name)}${l.cnpj ? ' (já tem CNPJ)' : ''}</option>`).join(''));
        }).catch(() => {});
        el.querySelector('#td-perdido-ok').addEventListener('click', async (ev) => {
          const lid = selPerdido.value;
          if (!lid) { toast('Escolha o local.', 'warning'); return; }
          ev.currentTarget.disabled = true;
          try {
            await API.request('PATCH', `/tickets/${t.id}`, { location_id: lid });
            if (el.querySelector('#td-perdido-cnpj')?.checked) {
              try { await API.request('PATCH', `/locations/${lid}`, { cnpj: t.sgo_cnpj }); toast('Local marcado e CNPJ gravado: os próximos pedidos desse CNPJ já caem nele', 'success'); }
              catch (e) { toast(`Local marcado, mas o CNPJ não foi gravado: ${e.message}`, 'warning'); }
            } else toast('Local marcado', 'success');
            afterReload();
          } catch (e) { ev.currentTarget.disabled = false; showError(e); }
        });
      }
      // excluir o chamado (só o administrador mestre)
      el.querySelector('#act-excluir')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Excluir o chamado #${t.id}?`,
          body: `<p>Some tudo dele: conversa, alterações, anexos e avisos. <b>Não dá para desfazer.</b></p><p class="mb-0 small text-muted">Só chamados sem pedido de material e sem manutenção. O número #${t.id} não volta a ser usado: quem clicar em #${t.id} numa conversa vê que ele foi excluído.</p>`,
          confirmText: 'Excluir', danger: true,
        });
        if (!ok) return;
        try {
          await API.request('DELETE', `/tickets/${t.id}`, { confirmar: String(t.id) });
          toast(`Chamado #${t.id} excluído`, 'success');
          location.hash = '#/tickets';
        } catch (e) { showError(e); }
      });
      // abas Conversa / Alterações (a escolhida fica lembrada nesta aba do navegador)
      el.querySelectorAll('.td-aba').forEach((b) => b.addEventListener('click', () => {
        const aba = b.dataset.aba;
        el.querySelectorAll('.td-aba').forEach((x) => x.classList.toggle('on', x === b));
        el.querySelectorAll('.td-painel').forEach((p) => p.classList.toggle('d-none', p.dataset.painel !== aba));
        b.querySelector('.td-aba-ponto')?.remove();
        b.querySelector('.td-aba-sino')?.remove();
        try { sessionStorage.setItem('td_aba', aba); } catch { /* ok */ }
      }));
      // Atividade recente > Ver tudo: abre a aba Histórico
      el.querySelector('.td-ver-hist')?.addEventListener('click', () => {
        const aba = el.querySelector('.td-aba[data-aba="alteracoes"]');
        aba?.click();
        el.querySelector('.td-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      el.querySelector('.td-ver-antigas')?.addEventListener('click', (ev) => {
        el.querySelectorAll('.tl-antiga').forEach((li) => li.classList.remove('d-none'));
        ev.currentTarget.remove();
      });

      const sendBtn = el.querySelector('#btn-send-msg');
      const content = el.querySelector('#msg-content');
      const citacoes = Mencoes.ligar(content, t.id);
      // (15/12/2026) enquanto envia, o botão e o Ctrl+Enter ficam travados: clicar de novo (o servidor demorou) não manda
      //   a mesma mensagem duas vezes. O servidor também ignora a mesma mensagem repetida em seguida.
      let enviando = false;
      const sendMsg = async () => {
        if (enviando) return;
        const text = citacoes.preparar(content.value.trim());
        if (!text) return;
        const internal = el.querySelector('#msg-internal')?.checked;
        const kind = internal ? 'internal' : isManager ? 'note' : 'comment';
        enviando = true;
        const rotulo = sendBtn.innerHTML;
        sendBtn.disabled = true;
        sendBtn.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Enviando…';
        try {
          await API.post(`/tickets/${t.id}/messages`, { content: text, kind });
          content.value = '';
          citacoes.limpar();
          toast(kind === 'internal' ? 'Nota interna registrada.' : isManager ? 'Instrução registrada e notificada.' : 'Mensagem enviada.', 'success');
          afterReload();
        } catch (e) { showError(e); } finally {
          enviando = false;
          if (document.body.contains(sendBtn)) { sendBtn.disabled = false; sendBtn.innerHTML = rotulo; }
        }
      };
      sendBtn.addEventListener('click', sendMsg);
      content.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) sendMsg(); });
    }

    // ---------------- modais ----------------
    function modals() {
      return `
        ${statusModal()}
        ${editModal()}
        ${podeAtribuirEmpresa ? entityModal() : ''}
`;
    }

    function entityModal() {
      return `<div class="modal fade" id="modal-entity" tabindex="-1">
        <div class="modal-dialog"><div class="modal-content">
          <div class="modal-header"><h6>Atribuir empresa · ${esc(t.number)}</h6>
            <button class="btn-close" data-bs-dismiss="modal"></button></div>
          <div class="modal-body">
            <label class="form-label small">Empresa existente${empresaWaPadrao ? ' <span class="text-danger">*</span> <span class="text-muted">(obrigatória antes de resolver)</span>' : ''}</label>
            <select class="form-select" id="ent-select"><option value="">Carregando...</option></select>
            <div class="form-text">O chamado passa a pertencer à empresa escolhida. Local e equipamento
              só permanecem quando também pertencerem a ela.</div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
            <button class="btn btn-primary" id="btn-save-entity">Atribuir</button>
          </div>
        </div></div></div>`;
    }

    function statusModal() {
      return `<div class="modal fade" id="modal-status" tabindex="-1">
        <div class="modal-dialog"><div class="modal-content">
          <div class="modal-header"><h6>Mudar a situação · ${esc(t.number)}</h6>
            <button class="btn-close" data-bs-dismiss="modal"></button></div>
          <div class="modal-body">
            <select class="form-select mb-2" id="s-status">
              ${[2, 3, 4, 6, 7].filter((s) => s !== t.status).map((s) =>
                `<option value="${s}">${LABELS.status[s]}</option>`).join('')}
            </select>
            <textarea class="form-control" id="s-comment" rows="3" placeholder="Comentário (opcional)..."></textarea>
            <div class="form-text">Para <b>Fechar</b>, o sistema abre o formulário de encerramento (causa e checklist da nota). <b>Em pausa</b> pede o motivo e a data para voltar. <b>Cancelado</b> pede o motivo.</div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
            <button class="btn btn-primary" id="btn-save-status">Salvar</button>
          </div>
        </div></div></div>`;
    }

    function editModal() {
      const toLocalInput = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      };
      const podeItens = !!(can.resolve || Roles.can(user, 'inventory.manage'));
      // (14/12/2026) quem abriu (Alterar chamado) mexe só nos itens que ele mesmo pediu, enquanto estão como Pedido
      const itemMeu = (m) => !m.status_by || String(m.status_by) === String(t.requester_id);
      const podeNoItem = (m) => m.status === 'solicitado' && (podeItens || (soProprio && itemMeu(m)));
      return `<div class="modal fade" id="modal-edit" tabindex="-1">
        <div class="modal-dialog modal-lg"><div class="modal-content">
          <div class="modal-header"><h6>${soProprio ? 'Alterar chamado' : triage ? 'Triagem / editar' : 'Editar'} · ${esc(t.number)}</h6>
            <button class="btn-close" data-bs-dismiss="modal"></button></div>
          <div class="modal-body">
            ${soProprio ? '<div class="alert alert-light border small py-2 mb-3"><i class="bi bi-info-circle me-1"></i>Aqui você muda o que você mesmo informou ou esqueceu de colocar: o título, a descrição, a data de necessidade, o seu contato e os itens que você pediu. O resto (técnico, situação, previsão, urgência...) é com a equipe da ORCIM.</div>' : ''}
            <div class="mb-2"><label class="form-label small">Título</label>
              <input class="form-control" id="e-title" value="${esc(t.title)}"></div>
            <div class="mb-2"><label class="form-label small">Descrição</label>
              <textarea class="form-control" id="e-desc" rows="4">${esc(t.description)}</textarea></div>
            ${soProprio ? '' : `<div class="row">
              <div class="col-md-6 mb-2"><label class="form-label small">Categoria</label>
                <select class="form-select" id="e-cat"><option value="">Carregando...</option></select>
                ${triage && t.simple_category_name ? `<div class="form-text">Na lista simples: "${esc(t.simple_category_name)}". Aqui você pode detalhar (ex.: Rede › Problemas de conexão › DNS).</div>` : ''}</div>
              <div class="col-md-6 mb-2"><label class="form-label small">Urgência</label>
                <select class="form-select" id="e-impact"><option value="">Carregando...</option></select>
                ${t.prazo_inicio && t.status < 5 ? '<div class="form-text">O prazo (SLA) acompanha a urgência.</div>' : ''}</div>
            </div>`}
            <div class="row">
              ${soProprio ? '' : `<div class="col-md-6 mb-2"><label class="form-label small">Local</label>
                <select class="form-select" id="e-location"><option value="">Carregando...</option></select></div>`}
              <div class="col-md-6 mb-2"><label class="form-label small" for="e-needed">Precisa até (data de necessidade)</label>
                <input class="form-control" type="date" id="e-needed" value="${t.needed_by ? String(t.needed_by).slice(0, 10) : ''}"${isRequester ? '' : ' disabled'}>
                ${isRequester ? '' : '<div class="form-text"><i class="bi bi-lock me-1"></i>Só quem abriu o chamado muda esta data.</div>'}</div>
            </div>
            ${support ? `
            <div class="row">
              <div class="col-md-6 mb-2"><label class="form-label small">Previsão de atendimento</label>
                <input class="form-control" type="datetime-local" id="e-estimated" value="${toLocalInput(t.estimated_at)}">
                <div class="form-text">O solicitante é avisado.</div></div>
              <div class="col-md-6 mb-2"><label class="form-label small">Prazo (SLA)</label>
                <input class="form-control" type="datetime-local" id="e-due" value="${toLocalInput(t.due_at)}"></div>
            </div>` : ''}
            ${soProprio || !Inv.ligado() ? '' : `<div class="mb-2"><label class="form-label small">Equipamento (inventário)</label>
              <select class="form-select" id="e-asset"><option value="">— sem equipamento —</option></select>
            </div>`}
            <!-- (14/12/2026) editar tudo: quem pediu, o colaborador novo e a empresa -->
            <div class="e-sec"><i class="bi bi-person-vcard"></i> Quem pediu</div>
            <div class="row">
              <div class="col-md-5 mb-2"><label class="form-label small" for="e-ct-nome">Nome</label>
                <input class="form-control" id="e-ct-nome" maxlength="120" value="${esc(t.requester_pessoal ? (t.contato_nome || t.requester_conta_nome || '') : (t.contato_nome || ''))}"></div>
              <div class="col-md-3 mb-2"><label class="form-label small" for="e-ct-cargo">Cargo</label>
                <input class="form-control" id="e-ct-cargo" maxlength="80" value="${esc(t.contato_cargo || '')}"></div>
              <div class="col-md-4 mb-2"><label class="form-label small" for="e-ct-zap">WhatsApp com DDD</label>
                <input class="form-control e-zap" id="e-ct-zap" type="tel" inputmode="numeric" maxlength="16" placeholder="(31) 98765-4321" value="${esc(t.contato_whatsapp ? fmtWhatsapp(t.contato_whatsapp) : '')}"></div>
            </div>
            ${t.novo_colab_nome ? `<div class="e-sec"><i class="bi bi-person-plus"></i> Colaborador novo (notebook)</div>
            <div class="row">
              <div class="col-md-7 mb-2"><label class="form-label small" for="e-colab-nome">Nome completo</label>
                <input class="form-control" id="e-colab-nome" maxlength="120" value="${esc(t.novo_colab_nome)}"></div>
              <div class="col-md-5 mb-2"><label class="form-label small" for="e-colab-zap">WhatsApp com DDD</label>
                <input class="form-control e-zap" id="e-colab-zap" type="tel" inputmode="numeric" maxlength="16" value="${esc(fmtWhatsapp(t.novo_colab_whatsapp || ''))}"></div>
            </div>` : ''}
            ${podeAtribuirEmpresa ? `<div class="small mb-2"><i class="bi bi-building me-1"></i>Empresa: <b>${esc(t.entity_name || '—')}</b>
              <button type="button" class="btn btn-link btn-sm p-0 align-baseline ms-1 e-trocar-empresa">Trocar a empresa</button></div>` : ''}
            ${(t.materials || []).length || can.add_items || soProprio ? `<div class="e-itens mt-3">
              <label class="form-label small mb-1">Itens pedidos</label>
              ${(t.materials || []).map((m) => { const pode = podeNoItem(m); return `<div class="e-item${pode ? '' : ' travado'}" data-mid="${m.id}" data-qtd="${m.quantity}"${!pode && soProprio && !itemMeu(m) ? ' title="Pedido pela equipe da ORCIM: só ela muda"' : ''}>
                <span class="e-item-nome">${esc(m.name)}<small>${esc(({ solicitado: 'Pedido', comprado: 'Comprado', chegou: 'Separado', rota: 'A caminho', entregue: 'Entregue', cancelado: 'Cancelado' })[m.status] || m.status)}</small></span>
                <input type="number" class="form-control form-control-sm e-item-qtd" min="1" max="999" value="${m.quantity}" ${pode ? '' : 'disabled'} aria-label="Quantidade de ${esc(m.name)}">
                <span class="e-item-un">${esc(m.unit || 'un')}</span>
                ${pode ? `<button type="button" class="btn btn-sm btn-outline-danger e-item-tirar" title="Tirar do pedido" aria-label="Tirar ${esc(m.name)} do pedido"><i class="bi bi-trash"></i></button>` : '<span class="e-item-tirar-vazio"></span>'}
              </div>`; }).join('')}
              ${(t.materials || []).length ? '' : '<div class="small text-muted mb-1">Nenhum item pedido neste chamado.</div>'}
              ${(can.add_items || soProprio) && !t.exemplo ? '<button type="button" class="btn btn-sm btn-outline-secondary mb-1 e-add-item"><i class="bi bi-plus-lg"></i> Adicionar item</button>' : ''}
              <div class="form-text">A quantidade muda e o item sai só enquanto está como <b>Pedido</b>${soProprio ? ' e se foi você que pediu' : ' (depois de comprado, mude pela situação do item)'}. Cada mudança fica no Histórico, com quem fez.</div>
            </div>` : ''}
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
            <button class="btn btn-primary" id="btn-save-edit">Salvar</button>
          </div>
        </div></div></div>`;
    }

    function wireModals() {
      const hideModal = (id) => { const el0 = document.getElementById(id); if (el0) bootstrap.Modal.getInstance(el0)?.hide(); };

      // status
      el.querySelector('#btn-save-status')?.addEventListener('click', async () => {
        const novo = parseInt(el.querySelector('#s-status').value, 10);
        // Em pausa: abre a janela da pausa (motivo e data)
        if (novo === 4) {
          hideModal('modal-status');
          TicketModals.pause(t, { onDone: () => afterReload() });
          return;
        }
        // Cancelar: janela do motivo (obrigatório quando o pedido veio do SGO; o gerente lê lá)
        if (novo === 7) {
          hideModal('modal-status');
          TicketModals.cancelar(t, { motivo: el.querySelector('#s-comment').value.trim(), onDone: () => afterReload() });
          return;
        }
        // Fechar sem ter resolvido antes (ou o usuário avisou que resolveu): passa pelo formulário de encerramento
        if (novo === 6 && (t.status !== 5 || t.awaiting_evaluation)) {
          hideModal('modal-status');
          TicketModals.resolve(t, { toStatus: 6, onDone: () => afterReload() });
          return;
        }
        try {
          await API.post(`/tickets/${t.id}/status`, {
            status: novo,
            comment: el.querySelector('#s-comment').value.trim(),
          });
          hideModal('modal-status');
          toast('Situação atualizada.', 'success'); afterReload();
        } catch (e) {
          if (e.data?.resolution_form || e.data?.request_approval) {
            hideModal('modal-status');
            TicketModals.resolve(t, { toStatus: novo, onDone: () => afterReload() });
            return;
          }
          showError(e);
        }
      });

      // empresa (triagem, ou tecnico que vai resolver chamado do WhatsApp sem empresa)
      const entSel = el.querySelector('#ent-select');
      if (entSel) {
        API.get('/entities').then((ents) => {
          const ativas = ents.filter((e) => e.active !== false
            && !(empresaWaPadrao && String(e.name || '').trim() === 'WhatsApp - não identificado'));
          entSel.innerHTML = ativas.map((e) =>
            `<option value="${e.id}" ${String(e.id) === String(t.entity_id) ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
        }).catch(() => { entSel.innerHTML = '<option value="">Erro ao carregar as empresas</option>'; });
      }
      el.querySelector('#btn-save-entity')?.addEventListener('click', async () => {
        const novo = entSel?.value ? parseInt(entSel.value, 10) : null;
        if (!novo) return;
        if (String(novo) === String(t.entity_id)) {
          hideModal('modal-entity');
          toast('O chamado já está nesta empresa.', 'info');
          return;
        }
        try {
          await API.patch(`/tickets/${t.id}`, { entity_id: novo });
          hideModal('modal-entity');
          toast('Empresa do chamado atualizada.', 'success'); afterReload();
        } catch (e) {
          showError(e);
        }
      });

      let editSimpleMode = false;
      // (10/12/2026) tirar um item: marca a linha (sai de verdade ao Salvar)
      el.querySelectorAll('#modal-edit .e-item-tirar').forEach((b) => b.addEventListener('click', () => {
        const linha = b.closest('.e-item'); linha.classList.toggle('tirar');
        b.innerHTML = linha.classList.contains('tirar') ? '<i class="bi bi-arrow-counterclockwise"></i>' : '<i class="bi bi-trash"></i>';
        b.title = linha.classList.contains('tirar') ? 'Desfazer' : 'Tirar do pedido';
      }));
      // (14/12/2026) Editar: WhatsApp com a máscara, Adicionar item e Trocar a empresa (abrem as janelas de sempre)
      el.querySelectorAll('#modal-edit .e-zap').forEach((z) => {
        z.addEventListener('input', (e) => { if (!/^delete/.test(e.inputType || '')) z.value = fmtWhatsapp(z.value); });
        z.addEventListener('blur', () => { z.value = fmtWhatsapp(z.value); });
      });
      el.querySelector('#modal-edit .e-add-item')?.addEventListener('click', () => { hideModal('modal-edit'); adicionarItens(); });
      el.querySelector('#modal-edit .e-trocar-empresa')?.addEventListener('click', () => {
        hideModal('modal-edit');
        const me = el.querySelector('#modal-entity');
        if (me) bootstrap.Modal.getOrCreateInstance(me).show();
      });
      el.querySelector('#btn-save-edit')?.addEventListener('click', async () => {
        // os itens primeiro: quantidade mudada e itens tirados
        let mexeuItens = false;
        try {
          for (const linha of el.querySelectorAll('#modal-edit .e-item:not(.travado)')) {
            const mid = linha.dataset.mid;
            if (linha.classList.contains('tirar')) { await API.del(`/tickets/${t.id}/materials/${mid}`); mexeuItens = true; continue; }
            const q = parseInt(linha.querySelector('.e-item-qtd').value, 10);
            if (q !== Number(linha.dataset.qtd)) { await API.patch(`/tickets/${t.id}/materials/${mid}/quantidade`, { quantity: q }); mexeuItens = true; }
          }
        } catch (e) { showError(e); return; }
        const body = {
          title: el.querySelector('#e-title').value.trim(),
          description: el.querySelector('#e-desc').value.trim(),
        };
        // (14/12/2026) a data de necessidade vai só de quem abriu; o que não aparece na janela (Alterar chamado) não vai
        const needSel = el.querySelector('#e-needed');
        if (needSel && !needSel.disabled) body.needed_by = needSel.value || null;
        const catVal = el.querySelector('#e-cat')?.value;
        if (catVal) body[editSimpleMode ? 'simple_category_id' : 'category_id'] = parseInt(catVal, 10);
        const imp = el.querySelector('#e-impact')?.value;
        if (imp) body.impact_id = parseInt(imp, 10);
        const locSel = el.querySelector('#e-location');
        if (locSel && !locSel.disabled) body.location_id = locSel.value ? parseInt(locSel.value, 10) : null;
        const est = el.querySelector('#e-estimated');
        if (est) body.estimated_at = est.value ? new Date(est.value).toISOString() : null;
        const due = el.querySelector('#e-due');
        if (due) body.due_at = due.value ? new Date(due.value).toISOString() : null;
        const assetSel = el.querySelector('#e-asset');
        if (assetSel) body.asset_id = assetSel.value ? parseInt(assetSel.value, 10) : null;
        // (14/12/2026) quem pediu e o colaborador novo (o servidor só grava o que mudou, com o antes e o depois)
        const ctNome = el.querySelector('#e-ct-nome');
        if (ctNome && !ctNome.readOnly) body.contato_nome = ctNome.value.trim();
        if (el.querySelector('#e-ct-cargo')) body.contato_cargo = el.querySelector('#e-ct-cargo').value.trim();
        if (el.querySelector('#e-ct-zap')) body.contato_whatsapp = el.querySelector('#e-ct-zap').value;
        if (el.querySelector('#e-colab-nome')) { body.novo_colab_nome = el.querySelector('#e-colab-nome').value.trim(); body.novo_colab_whatsapp = el.querySelector('#e-colab-zap').value; }
        try {
          await API.patch(`/tickets/${t.id}`, body);
          hideModal('modal-edit');
          toast('Chamado atualizado.', 'success'); afterReload();
        } catch (e) {
          if (e.status === 422 && /Nenhuma alteração/.test(e.message)) { hideModal('modal-edit'); if (mexeuItens) { toast('Itens atualizados.', 'success'); afterReload(); } return; }
          showError(e);
        }
      });

      // cargas de modais
      const editCat = el.querySelector('#e-cat');
      if (editCat) {
        API.get('/categories/for-entity/' + t.entity_id).then((data) => {
          editSimpleMode = data.mode === 'simple';
          if (editSimpleMode) {
            // (22/12/2026) inventário desligado: Solicitar manutenção só aparece se for o tipo que o chamado já tem
            editCat.innerHTML = data.categories.filter((c) => Inv.ligado() || !c.is_manutencao || String(c.id) === String(t.display_simple_id)).map((c) =>
              `<option value="${c.id}" ${String(c.id) === String(t.display_simple_id) ? 'selected' : ''}>${esc(c.icon || '')} ${esc(c.name)}</option>`).join('');
          } else {
            editCat.innerHTML = categoryOptions(data.categories);
            editCat.value = String(t.category_id || '');
          }
        }).catch(() => {});
      }
      const eImpact = el.querySelector('#e-impact');
      if (eImpact) {
        API.get(`/impact-levels?entity_id=${encodeURIComponent(t.entity_id || '')}`).then((levels) => {
          eImpact.innerHTML = levels.map((l) => `<option value="${l.id}" ${String(l.id) === String(t.impact_id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
        }).catch(() => {});
      }
      const eLoc = el.querySelector('#e-location');
      if (eLoc) {
        API.get(`/locations?entity_id=${t.entity_id}&active=true`).then((locs) => {
          if (!locs.length) { eLoc.innerHTML = '<option value="">Nenhuma localização cadastrada</option>'; eLoc.disabled = true; return; }
          eLoc.innerHTML = '<option value="">— nenhuma —</option>' + locs.map((l) =>
            `<option value="${l.id}" ${String(l.id) === String(t.location_id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
        }).catch(() => {});
      }
      const eAsset = el.querySelector('#e-asset');
      if (eAsset) {
        API.get('/inventory/assets?entity_id=' + t.entity_id).then((assets) => {
          eAsset.innerHTML = `<option value="">— sem equipamento —</option>` +
            assets.map((a) => `<option value="${a.id}" ${String(a.id) === String(t.asset_id) ? 'selected' : ''}>${esc(a.name)} ${a.asset_tag ? `(${esc(a.asset_tag)})` : ''}</option>`).join('');
        }).catch(() => {});
      }

    }
  };
};
