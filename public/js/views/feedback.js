// ---------------------------------------------------------------
// Menu de feedback (semanas de teste): qualquer pessoa escreve uma dúvida, reclamação, sugestão ou algo que
//   não funcionou. Vai junto a tela em que ela estava. Só o administrador mestre lê: a lista fica embaixo,
//   só para ele, com "Não lidos / Todos" e o número de não lidos no menu.
// (03/12/2026) O mestre marca a situação de cada um (lido, em análise, implementado, recusado; quem mandou não recebe
//   resposta), vê a versão do sistema e a data da atualização em que cada feedback foi escrito, e liga ou desliga
//   o menu em Configurações. Desligado, o menu some para os outros; para ele continua, para ler o que chegou.
// ---------------------------------------------------------------
const FB_TIPOS = {
  duvida: ['Dúvida', 'bi-question-circle', 'tg-blue'],
  reclamacao: ['Reclamação', 'bi-emoji-frown', 'tg-red'],
  sugestao: ['Sugestão', 'bi-lightbulb', 'tg-amber'],
  problema: ['Algo não funcionou', 'bi-bug', 'tg-violet'],
  outro: ['Outro', 'bi-chat-left-text', 'tg-gray'],
};
// situação de cada feedback (só o mestre vê e marca): [nome, ícone, cor]
const FB_SIT = {
  novo: ['Novo', 'bi-envelope', 'tg-blue'],
  lido: ['Lido', 'bi-envelope-open', 'tg-gray'],
  em_analise: ['Em análise', 'bi-hourglass-split', 'tg-amber'],
  implementado: ['Implementado', 'bi-check2-circle', 'tg-green'],
  recusado: ['Recusado', 'bi-x-circle', 'tg-red'],
};
// a tela em que a pessoa estava antes de abrir o feedback (endereço e o título da página)
window.addEventListener('hashchange', (e) => {
  try {
    const de = new URL(e.oldURL).hash;
    if (de && !de.startsWith('#/feedback')) window.feedbackTela = { hash: de, nome: (document.getElementById('page-title')?.textContent || '').trim() };
  } catch { /* sem a tela */ }
});
// o número de não lidos no menu (só o mestre)
window.FeedbackNav = {
  async contar() {
    const b = document.querySelector('#nav-feedback .nav-fb-n');
    if (!b || !Roles.isMaster(API.user || {})) return;
    try {
      const { nao_lidos: n } = await API.get('/feedback/contagem');
      b.textContent = n; b.classList.toggle('d-none', !n);
    } catch { /* fica sem o número */ }
  },
};

Views.feedback = async function feedback(el) {
  const u = API.user || {};
  const mestre = Roles.isMaster(u);
  // desligado em Configurações: some para todos, menos para o mestre (que ainda lê o que chegou)
  if (window.FEEDBACK_LIGADO === false && !mestre) {
    el.innerHTML = emptyState('O menu de feedback está desligado', 'As semanas de teste acabaram. Obrigado por ajudar!', 'bi-megaphone');
    return;
  }
  // (07/12/2026) o menu só vale nas semanas de teste: fora delas (link antigo, aba aberta), só o aviso
  const tt = (window.TesteDoDia ? await TesteDoDia.carregar() : window.TESTE_ATUAL) || {};
  if (!tt.atual && !mestre) {
    el.innerHTML = emptyState('Não tem teste do sistema agora',
      tt.proximo ? `O menu de feedback volta no próximo teste: ${tt.proximo.nome} (${TesteDoDia.rotulo(tt.proximo)}).` : 'O menu de feedback aparece só nas semanas de teste. Obrigado por ajudar!', 'bi-megaphone');
    return;
  }
  let tela = window.feedbackTela || null;
  let tipo = 'duvida';
  el.innerHTML = `
    ${mestre && window.FEEDBACK_LIGADO === false ? `<div class="alert alert-warning d-flex align-items-center gap-2 mb-3"><i class="bi bi-eye-slash"></i>
      <span>O menu de feedback está <b>desligado</b>: ninguém mais vê nem manda. Os feedbacks recebidos continuam aqui.
      <a href="#/admin/settings">Ligar em Configurações</a></span></div>` : ''}
    <div class="card panel-card fb-intro mb-3"><i class="bi bi-megaphone"></i>
      <div><b>Semanas de teste da Central de Serviços</b>
        <p class="mb-0">Escreva aqui qualquer coisa sobre o sistema: uma dúvida, um menu confuso, algo que não funcionou, uma ideia para melhorar.
          Vale tudo, do jeito que vier. ${mestre ? 'Os feedbacks de todo mundo aparecem embaixo (só você vê).' : 'Só o Administrador Mestre lê.'}</p></div></div>
    ${(window.TESTE_ATUAL || {}).atual ? `<div class="fb-teste mb-3"><i class="bi bi-clipboard-check"></i>
      <div><b>Teste de hoje: ${esc(TESTE_ATUAL.atual.nome)}</b><small>${esc(TesteDoDia.rotulo(TESTE_ATUAL.atual, TESTE_ATUAL.hoje))}</small>
        ${TESTE_ATUAL.atual.descricao ? `<p class="mb-0">${esc(TESTE_ATUAL.atual.descricao)}</p>` : ''}</div></div>` : ''}
    ${mestre ? `<div class="card panel-card mb-3 fb-testes-card">
      <div class="fb-lista-cab"><b><i class="bi bi-clipboard-check"></i> Testes</b><small class="text-muted">o teste do dia aparece no menu e num aviso por aparelho, uma vez por dia</small>
        <button type="button" class="btn btn-sm btn-primary ms-auto" id="fb-teste-novo"><i class="bi bi-plus-lg"></i> Novo teste</button></div>
      <div id="fb-testes">${spinner()}</div></div>` : ''}
    <form class="card panel-card fb-form mb-3" id="fb-form" onsubmit="return false">
      <div class="fb-tit">O que você quer contar?</div>
      <div class="fb-tipos" role="radiogroup" aria-label="Tipo do feedback">${Object.entries(FB_TIPOS).map(([k, [n, ic]]) => `<label class="${k === tipo ? 'on' : ''}">
        <input type="radio" name="fb-tipo" value="${k}" ${k === tipo ? 'checked' : ''}><i class="bi ${ic}"></i> ${n}</label>`).join('')}</div>
      <textarea class="form-control" id="fb-texto" rows="5" maxlength="4000" placeholder="Ex.: não achei onde ver a rota do meu pedido; o botão X me confundiu; seria bom se..."></textarea>
      <div class="fb-pe">
        <span class="fb-tela" id="fb-tela"></span>
        <button type="button" class="btn btn-primary ms-auto" id="fb-enviar"><i class="bi bi-send"></i> Enviar feedback</button>
      </div>
      <div class="fb-ok d-none" id="fb-ok" role="status"><i class="bi bi-check-circle-fill"></i> Recebido, obrigado! Pode mandar quantos quiser.</div>
    </form>
    ${mestre ? `<div class="card panel-card fb-lista-card">
      <div class="fb-lista-cab"><b><i class="bi bi-inbox"></i> Feedbacks recebidos</b><small class="text-muted" id="fb-conta"></small>
        <a class="btn btn-sm btn-outline-primary fb-exportar" href="#/feedback/relatorio" title="Relatório em PDF: por período e versão, separado pelo que foi implementado, está em análise, ainda não foi e foi recusado">
          <i class="bi bi-file-earmark-pdf"></i> Exportar relatório (PDF)</a>
        <div class="seg ms-auto fb-filtro" role="group" aria-label="Mostrar"></div></div>
      <div id="fb-lista">${spinner()}</div></div>` : ''}`;
  const pintarTela = () => {
    const box = el.querySelector('#fb-tela');
    box.innerHTML = tela && tela.hash ? `<i class="bi bi-window"></i> Sobre a tela: <b>${esc(tela.nome || tela.hash)}</b> <button type="button" class="btn btn-sm btn-link p-0 ms-1" id="fb-sem-tela">não é sobre ela</button>`
      : '<i class="bi bi-window"></i> Sobre o sistema em geral';
    box.querySelector('#fb-sem-tela')?.addEventListener('click', () => { tela = null; pintarTela(); });
  };
  pintarTela();
  el.querySelectorAll('input[name="fb-tipo"]').forEach((r) => r.addEventListener('change', () => {
    tipo = r.value;
    el.querySelectorAll('.fb-tipos label').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
  }));
  const texto = el.querySelector('#fb-texto');
  texto.addEventListener('input', () => el.querySelector('#fb-ok').classList.add('d-none'));
  el.querySelector('#fb-enviar').addEventListener('click', async () => {
    const b = el.querySelector('#fb-enviar');
    if (texto.value.trim().length < 3) { toast('Escreva o seu feedback.', 'warning'); texto.focus(); return; }
    b.disabled = true;
    try {
      await API.post('/feedback', { tipo, texto: texto.value.trim(), tela: tela ? tela.hash : null, tela_nome: tela ? tela.nome : null });
      texto.value = '';
      el.querySelector('#fb-ok').classList.remove('d-none');
      if (mestre) { carregar(); window.FeedbackNav.contar(); }
    } catch (e) { showError(e); }
    b.disabled = false;
  });

  if (!mestre) return;
  // filtro: Novos (padrão), cada situação e Todos, com quantos tem em cada
  let sit = 'novo';
  const FILTROS = [['novo', 'Novos'], ['em_analise', 'Em análise'], ['implementado', 'Implementados'], ['recusado', 'Recusados'], ['lido', 'Lidos'], ['todos', 'Todos']];
  const versaoTx = (f) => (f.versao ? `<span class="fb-versao" title="Versão do sistema quando o feedback foi escrito">
      <i class="bi bi-git"></i> ${esc(f.versao)}${f.versao_data ? ` · atualização de ${esc(fmt.dateTime(f.versao_data))}` : ''}</span>` : '<span class="fb-versao text-muted"><i class="bi bi-git"></i> versão não registrada</span>');
  async function carregar() {
    const box = el.querySelector('#fb-lista');
    let d;
    try { d = await API.get(`/feedback?situacao=${sit}`); } catch (e) { box.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    const ps = d.por_situacao || {};
    el.querySelector('#fb-conta').textContent = `${d.nao_lidos} novo${d.nao_lidos === 1 ? '' : 's'} · ${d.todos} no total${d.versao_atual ? ` · versão atual ${d.versao_atual.texto}` : ''}`;
    el.querySelector('.fb-filtro').innerHTML = FILTROS.map(([k, n]) => `<button type="button" data-fb-sit="${k}" class="${k === sit ? 'active' : ''}">${n}${k === 'todos' ? '' : ` <small>${ps[k] || 0}</small>`}</button>`).join('');
    if (!d.itens.length) {
      box.innerHTML = emptyState(sit === 'novo' ? 'Nada novo por aqui' : sit === 'todos' ? 'Nenhum feedback ainda' : 'Nenhum feedback nesta situação',
        'Quando alguém mandar, aparece em Novos e você recebe um aviso no sininho.', 'bi-inbox');
      return;
    }
    box.innerHTML = d.itens.map((f) => {
      const [n, ic, cor] = FB_TIPOS[f.tipo] || FB_TIPOS.outro;
      const situ = FB_SIT[f.situacao] ? f.situacao : 'novo';
      const [sn, sic, scor] = FB_SIT[situ];
      return `<div class="fb-item fb-sit-${situ} ${situ !== 'novo' ? 'lido' : ''}" data-id="${f.id}">
        <div class="fb-item-cab"><span class="tg ${cor}"><i class="bi ${ic}"></i> ${esc(n)}</span>
          <b>${esc(f.user_nome || '—')}</b><small>${esc([f.perfil, f.local_nome].filter(Boolean).join(' · '))}</small>
          <span class="tg ${scor} ms-auto" title="${f.situacao_em ? esc(`${sn} em ${fmt.dateTime(f.situacao_em)}${f.situacao_por_nome ? ` por ${f.situacao_por_nome}` : ''}`) : ''}"><i class="bi ${sic}"></i> ${sn}</span>
          <small title="${esc(fmt.dateTime(f.created_at))}">${esc(fmt.timeAgo(f.created_at))}</small></div>
        <div class="fb-item-tx">${esc(f.texto)}</div>
        <div class="fb-item-pe">${f.tela ? `<a href="${esc(f.tela)}"><i class="bi bi-window"></i> ${esc(f.tela_nome || f.tela)}</a>` : '<span class="text-muted"><i class="bi bi-window"></i> sistema em geral</span>'}
          ${versaoTx(f)}${f.teste_nome ? `<span class="fb-versao"><i class="bi bi-clipboard-check"></i> ${esc(f.teste_nome)}</span>` : ''}
          <span class="fb-marcar ms-auto" role="group" aria-label="Situação do feedback">${Object.entries(FB_SIT).filter(([k]) => k !== 'novo').map(([k, [nome, icone]]) => `<button type="button" class="btn btn-sm ${k === situ ? 'btn-secondary' : 'btn-outline-secondary'}" data-situ="${k === situ ? 'novo' : k}" title="${k === situ ? 'Voltar para Novo' : `Marcar como ${nome.toLowerCase()}`}" aria-pressed="${k === situ}"><i class="bi ${icone}"></i> ${nome}</button>`).join('')}</span></div>
      </div>`;
    }).join('');
  }
  // ---- Testes: o mestre cria cada teste com nome e datas ----
  const diaBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
  async function carregarTestes() {
    const box = el.querySelector('#fb-testes');
    let d;
    try { d = await API.get('/feedback/testes'); } catch (e) { box.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    if (!d.itens.length) { box.innerHTML = '<p class="text-muted small px-3 py-2 mb-0">Nenhum teste ainda. Crie um com o nome e os dias em que vai acontecer.</p>'; return; }
    box.innerHTML = `<ul class="list-group list-group-flush">${d.itens.map((t) => {
      const sit = d.hoje < t.inicio ? ['Próximo', 'tg-blue'] : d.hoje > t.fim ? ['Encerrado', 'tg-gray'] : ['Acontecendo hoje', 'tg-green'];
      return `<li class="list-group-item fb-teste-linha" data-id="${t.id}">
        <span class="tg ${sit[1]}">${sit[0]}</span>
        <div class="flex-grow-1"><b>${esc(t.nome)}</b> <small class="text-muted">${t.inicio === t.fim ? diaBR(t.inicio) : `${diaBR(t.inicio)} a ${diaBR(t.fim)}`} · ${t.feedbacks} feedback${t.feedbacks === 1 ? '' : 's'}</small>
          ${t.descricao ? `<small class="d-block text-muted">${esc(t.descricao)}</small>` : ''}</div>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-teste="editar"><i class="bi bi-pencil"></i></button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-teste="apagar" title="Excluir (os feedbacks ficam)" aria-label="Excluir o teste (os feedbacks ficam)"><i class="bi bi-trash"></i></button></li>`;
    }).join('')}</ul>`;
    box.querySelectorAll('[data-teste]').forEach((b) => b.addEventListener('click', async () => {
      const t = d.itens.find((x) => String(x.id) === b.closest('[data-id]').dataset.id);
      if (b.dataset.teste === 'editar') { formTeste(t); return; }
      if (!(await confirmDialog({ title: 'Apagar o teste?', body: `"${t.nome}" sai da lista. Os feedbacks dele ficam, sem o teste.`, confirmText: 'Apagar' }))) return;
      try { await API.request('DELETE', `/feedback/testes/${t.id}`); toast('Teste apagado.', 'success'); depoisDeMudarTeste(); } catch (e) { showError(e); }
    }));
  }
  // o menu lateral e o aviso do dia acompanham na hora
  async function depoisDeMudarTeste() {
    carregarTestes();
    await TesteDoDia.carregar(true);
    renderNav(); activeNav();
  }
  function formTeste(t) {
    const hoje = new Date().toLocaleDateString('sv-SE');
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.tabIndex = -1;
    m.innerHTML = `<div class="modal-dialog"><form class="modal-content" onsubmit="return false">
      <div class="modal-header"><h5 class="modal-title">${t ? 'Editar teste' : 'Novo teste'}</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <label class="form-label small mb-0" for="ft-nome">Nome do teste</label>
        <input class="form-control mb-2" id="ft-nome" maxlength="120" value="${esc(t ? t.nome : '')}" placeholder="Ex.: Rotas e pedidos de material">
        <div class="row g-2 mb-2">
          <div class="col-6"><label class="form-label small mb-0" for="ft-ini">Começa em</label><input type="date" class="form-control" id="ft-ini" value="${t ? t.inicio : hoje}"></div>
          <div class="col-6"><label class="form-label small mb-0" for="ft-fim">Termina em</label><input type="date" class="form-control" id="ft-fim" value="${t ? t.fim : hoje}"></div>
        </div>
        <label class="form-label small mb-0" for="ft-desc">O que testar <span class="text-muted">(opcional, aparece no aviso do dia)</span></label>
        <textarea class="form-control" id="ft-desc" rows="3" maxlength="1000" placeholder="Ex.: abram chamados de material e confiram o aviso quando a rota sair.">${esc(t ? t.descricao || '' : '')}</textarea>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="ft-salvar"><i class="bi bi-check2"></i> Salvar</button></div></form></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    m.querySelector('#ft-ini').addEventListener('change', (e) => { const f = m.querySelector('#ft-fim'); if (f.value < e.target.value) f.value = e.target.value; });
    m.querySelector('form').addEventListener('submit', async () => {
      const corpo = { nome: m.querySelector('#ft-nome').value, inicio: m.querySelector('#ft-ini').value, fim: m.querySelector('#ft-fim').value, descricao: m.querySelector('#ft-desc').value };
      try {
        if (t) await API.request('PUT', `/feedback/testes/${t.id}`, corpo); else await API.post('/feedback/testes', corpo);
        modal.hide(); toast(t ? 'Teste salvo.' : 'Teste criado.', 'success'); depoisDeMudarTeste();
      } catch (e) { showError(e); }
    });
    m.addEventListener('shown.bs.modal', () => m.querySelector('#ft-nome').focus());
    modal.show();
  }
  el.querySelector('#fb-teste-novo').addEventListener('click', () => formTeste(null));
  carregarTestes();

  el.querySelector('.fb-lista-card .fb-lista-cab').addEventListener('click', (e) => {
    const s = e.target.closest('[data-fb-sit]');
    if (!s) return;
    sit = s.dataset.fbSit;
    carregar();
  });
  el.querySelector('#fb-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-situ]');
    if (!b) return;
    b.disabled = true;
    try {
      await API.request('PATCH', `/feedback/${b.closest('.fb-item').dataset.id}`, { situacao: b.dataset.situ });
      toast(b.dataset.situ === 'novo' ? 'Voltou para Novo.' : `Marcado como ${FB_SIT[b.dataset.situ][0].toLowerCase()}.`, 'success');
      await carregar(); window.FeedbackNav.contar();
    } catch (err) { b.disabled = false; showError(err); }
  });
  carregar();
};

// ---------------------------------------------------------------
// Relatório de feedback em PDF (só o administrador mestre, 03/12/2026)
//   Filtros: período (de / até), versões do sistema, situações e categorias; organizar por situação ou por categoria.
//   O documento separa: Implementados, Em análise, Ainda não implementados (novos e lidos) e Recusados e, dentro de
//   cada um, as categorias (sugestões, algo não funcionou, reclamações, dúvidas, outros). Começa com o resumo
//   (quantos de cada, por categoria e por versão). "Baixar PDF" imprime só o documento ("Salvar como PDF"),
//   como em Relatórios em PDF.
// ---------------------------------------------------------------
const FB_BLOCOS = [
  { id: 'implementado', titulo: 'Implementados', sub: 'O que já entrou no sistema.', sits: ['implementado'], icone: 'bi-check2-circle' },
  { id: 'em_analise', titulo: 'Em análise', sub: 'Sendo estudados: ainda podem entrar.', sits: ['em_analise'], icone: 'bi-hourglass-split' },
  { id: 'pendente', titulo: 'Ainda não implementados', sub: 'Sem decisão ainda: os novos (ainda não vistos) e os lidos.', sits: ['novo', 'lido'], icone: 'bi-inbox' },
  { id: 'recusado', titulo: 'Recusados', sub: 'Não vão entrar no sistema.', sits: ['recusado'], icone: 'bi-x-circle' },
];
const FB_ORDEM_TIPOS = ['sugestao', 'problema', 'reclamacao', 'duvida', 'outro'];
const FB_TIPOS_PLURAL = { sugestao: 'Sugestões', problema: 'Algo não funcionou', reclamacao: 'Reclamações', duvida: 'Dúvidas', outro: 'Outros' };
const FB_ORDEM_SIT = ['implementado', 'em_analise', 'novo', 'lido', 'recusado'];

Views.feedbackRelatorio = async function feedbackRelatorio(el) {
  if (!Roles.isMaster(API.user || {})) {
    el.innerHTML = emptyState('Só o administrador mestre', 'O relatório de feedback é só para o administrador mestre.', 'bi-lock');
    return;
  }
  el.innerHTML = spinner();
  let op; let marca = {};
  try {
    [op, marca] = await Promise.all([API.get('/feedback/relatorio/opcoes'), API.get('/settings/public').catch(() => ({}))]);
  } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }

  const diaSP = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const hoje = diaSP(new Date());
  const menos = (dias) => diaSP(new Date(Date.now() - dias * 86400000));
  const chaveV = (v) => v.versao || 'sem';
  const nomeV = (k) => (k === 'sem' ? 'versão não registrada' : k);
  const dataBR = (iso) => (iso ? fmt.date(`${String(iso).slice(0, 10)}T12:00:00`) : '—');
  const f = {
    de: (op.periodo && op.periodo.de) || hoje,
    ate: op.periodo && op.periodo.ate && op.periodo.ate > hoje ? op.periodo.ate : hoje,
    versoes: new Set(op.versoes.map(chaveV)),
    sits: new Set(FB_ORDEM_SIT),
    tipos: new Set(FB_ORDEM_TIPOS),
    por: 'situacao',
    nomes: true,
  };
  const caixa = (nome, valor, rotulo, marcado) => `<label class="rl-op"><input type="checkbox" class="form-check-input m-0" name="${nome}" value="${esc(valor)}" ${marcado ? 'checked' : ''}> ${rotulo}</label>`;

  el.innerHTML = `
    <div class="card panel-card mb-3 fbr-filtros"><div class="rl-filtros">
      <div class="rl-linha">
        <b class="me-1"><i class="bi bi-calendar3"></i> Período</b>
        <input type="date" class="form-control form-control-sm rl-data" id="fbr-de" value="${f.de}" aria-label="De">
        <span>até</span>
        <input type="date" class="form-control form-control-sm rl-data" id="fbr-ate" value="${f.ate}" aria-label="Até">
        <div class="seg" role="group" aria-label="Período rápido">
          <button type="button" data-per="7">Últimos 7 dias</button><button type="button" data-per="30">Últimos 30 dias</button><button type="button" data-per="tudo">Desde o primeiro</button></div>
      </div>
      <div class="rl-grupos">
        <div class="rl-grupo"><span class="rl-grupo-tit"><i class="bi bi-tag"></i> Versão do sistema
            <button type="button" class="btn btn-link btn-sm p-0 ms-auto text-nowrap" id="fbr-todas-v">todas ou nenhuma</button></span>
          ${op.versoes.length ? op.versoes.map((v) => caixa('fbr-v', chaveV(v), `<span class="fbr-v-rot"><span>${esc(nomeV(chaveV(v)))}</span>
            <small>${v.versao_data ? `atualização de ${esc(dataBR(v.versao_data))} · ` : ''}${v.n} feedback${v.n === 1 ? '' : 's'}</small></span>`, true)).join('')
    : '<span class="small text-muted ps-4">Nenhum feedback ainda.</span>'}</div>
        <div class="rl-grupo"><span class="rl-grupo-tit"><i class="bi bi-clipboard-check"></i> Teste</span>
          <select class="form-select form-select-sm" id="fbr-teste" aria-label="Teste">
            <option value="">Todos os feedbacks</option>
            ${(op.testes || []).map((t) => `<option value="${t.id}">${esc(t.nome)} · ${esc(dataBR(t.inicio))}${t.fim !== t.inicio ? ` a ${esc(dataBR(t.fim))}` : ''} · ${t.n}</option>`).join('')}
            ${op.testes && op.testes.length ? `<option value="sem">Fora de teste · ${op.sem_teste}</option>` : ''}
          </select>
          <small class="text-muted">Escolher um teste já põe o período dele.</small></div>
        <div class="rl-grupo"><span class="rl-grupo-tit"><i class="bi bi-flag"></i> Situação</span>
          ${FB_ORDEM_SIT.map((k) => caixa('fbr-s', k, `<i class="bi ${FB_SIT[k][1]}"></i> ${FB_SIT[k][0]}`, true)).join('')}</div>
        <div class="rl-grupo"><span class="rl-grupo-tit"><i class="bi bi-tags"></i> Categoria</span>
          ${FB_ORDEM_TIPOS.map((k) => caixa('fbr-t', k, `<i class="bi ${FB_TIPOS[k][1]}"></i> ${FB_TIPOS[k][0]}`, true)).join('')}</div>
        <div class="rl-grupo"><span class="rl-grupo-tit"><i class="bi bi-diagram-3"></i> Organizar</span>
          <label class="rl-op"><input type="radio" class="form-check-input m-0" name="fbr-por" value="situacao" checked> Por situação, depois categoria</label>
          <label class="rl-op"><input type="radio" class="form-check-input m-0" name="fbr-por" value="categoria"> Por categoria, depois situação</label>
          <label class="rl-op mt-1"><input type="checkbox" class="form-check-input m-0" id="fbr-nomes" checked> Mostrar quem mandou</label></div>
      </div>
      <div class="rl-linha">
        <button type="button" class="btn btn-primary" id="fbr-pdf"><i class="bi bi-file-earmark-pdf"></i> Baixar PDF</button>
        <span class="small text-muted">No "Baixar PDF", escolha <b>Salvar como PDF</b> no destino da impressão.</span>
        <a class="btn btn-link btn-sm ms-auto" href="#/feedback"><i class="bi bi-arrow-left"></i> Voltar aos feedbacks</a>
      </div>
    </div></div>
    <div id="fbr-box">${spinner()}</div>`;

  const box = el.querySelector('#fbr-box');
  let ultimo = null;
  let seq = 0;
  let espera = null;

  function ler() {
    f.de = el.querySelector('#fbr-de').value || f.de;
    f.ate = el.querySelector('#fbr-ate').value || f.ate;
    if (f.de > f.ate) { const t = f.de; f.de = f.ate; f.ate = t; el.querySelector('#fbr-de').value = f.de; el.querySelector('#fbr-ate').value = f.ate; }
    f.versoes = new Set([...el.querySelectorAll('input[name="fbr-v"]:checked')].map((i) => i.value));
    f.sits = new Set([...el.querySelectorAll('input[name="fbr-s"]:checked')].map((i) => i.value));
    f.tipos = new Set([...el.querySelectorAll('input[name="fbr-t"]:checked')].map((i) => i.value));
    f.por = (el.querySelector('input[name="fbr-por"]:checked') || {}).value || 'situacao';
    f.nomes = el.querySelector('#fbr-nomes').checked;
    f.teste = el.querySelector('#fbr-teste').value;
  }

  async function carregar() {
    ler();
    const falta = !f.sits.size ? 'uma situação' : !f.tipos.size ? 'uma categoria' : op.versoes.length && !f.versoes.size ? 'uma versão' : '';
    if (falta) { ultimo = null; box.innerHTML = emptyState(`Escolha pelo menos ${falta}`, 'Marque nos filtros acima o que vai no relatório.', 'bi-funnel'); return; }
    const p = new URLSearchParams({ de: f.de, ate: f.ate });
    if (f.versoes.size < op.versoes.length) f.versoes.forEach((v) => p.append('versao', v));
    if (f.sits.size < FB_ORDEM_SIT.length) p.set('situacoes', [...f.sits].join(','));
    if (f.tipos.size < FB_ORDEM_TIPOS.length) p.set('tipos', [...f.tipos].join(','));
    if (f.teste) p.set('teste', f.teste);
    const meu = ++seq;
    let d;
    try { d = await API.get(`/feedback/relatorio?${p}`); } catch (e) { if (meu === seq) box.innerHTML = emptyState('Não foi possível montar o relatório', e.message, 'bi-exclamation-triangle'); return; }
    if (meu !== seq) return;
    ultimo = d;
    box.innerHTML = montar(d);
  }
  const depois = () => { clearTimeout(espera); espera = setTimeout(carregar, 250); };

  // ---- o documento ----
  function montar(d) {
    const itens = d.itens;
    const n = itens.length;
    const sitDe = (x) => (FB_SIT[x.situacao] ? x.situacao : 'novo');
    const blocoDe = (x) => FB_BLOCOS.find((b) => b.sits.includes(sitDe(x))) || FB_BLOCOS[2];
    const blocos = FB_BLOCOS.filter((b) => b.sits.some((s) => f.sits.has(s)));
    const tipos = FB_ORDEM_TIPOS.filter((t) => f.tipos.has(t));
    const conta = (lista, b) => lista.filter((x) => blocoDe(x).id === b.id).length;
    const pct = (a, total) => (total ? Math.round((a / total) * 100) : 0);
    const todasV = !op.versoes.length || f.versoes.size === op.versoes.length;
    const testeSel = (op.testes || []).find((t) => String(t.id) === String(f.teste));
    const versoesTx = todasV ? 'Todas as versões do sistema' : `Versão: ${[...f.versoes].map(nomeV).join(', ')}`;
    const filtrosTx = [
      f.sits.size < FB_ORDEM_SIT.length ? `situação: ${FB_ORDEM_SIT.filter((s) => f.sits.has(s)).map((s) => FB_SIT[s][0].toLowerCase()).join(', ')}` : '',
      f.tipos.size < FB_ORDEM_TIPOS.length ? `categoria: ${tipos.map((t) => FB_TIPOS[t][0].toLowerCase()).join(', ')}` : '',
    ].filter(Boolean).join(' · ');

    // um feedback (no bloco "Ainda não implementados" mostra se é novo ou lido; organizado por categoria, mostra a situação)
    const item = (x, { comTipo, comSit }) => {
      const s = sitDe(x);
      const quem = f.nomes ? `<b>${esc(x.user_nome || '—')}</b>${x.perfil || x.local_nome ? ` <span class="rl-mut">${esc([x.perfil, x.local_nome].filter(Boolean).join(' · '))}</span>` : ''}`
        : `<span class="rl-mut">${esc(x.perfil || '')}</span>`;
      const marcado = s !== 'novo' && x.situacao_em ? ` · ${FB_SIT[s][0]} em ${esc(dataBR(x.situacao_em))}${x.situacao_por_nome ? ` por ${esc(x.situacao_por_nome)}` : ''}` : '';
      return `<div class="fbr-item fbr-b-${blocoDe(x).id}">
        <div class="fbr-cab"><span class="fbr-id">#${x.id}</span>
          ${comSit ? `<span class="fbr-sit fbr-sit-${s}">${FB_SIT[s][0]}</span>` : ''}
          ${comTipo ? `<span class="fbr-tipo">${esc((FB_TIPOS[x.tipo] || FB_TIPOS.outro)[0])}</span>` : ''}
          ${quem}<span class="fbr-data">${esc(fmt.dateTime(x.created_at))}</span></div>
        <div class="fbr-tx">${esc(x.texto)}</div>
        <div class="fbr-pe"><i class="bi bi-window"></i> ${esc(x.tela_nome || x.tela || 'sistema em geral')}
          · <i class="bi bi-tag"></i> ${esc(x.versao || 'versão não registrada')}${x.versao_data ? ` (atualização de ${esc(dataBR(x.versao_data))})` : ''}${x.teste_nome && !testeSel ? ` · <i class="bi bi-clipboard-check"></i> ${esc(x.teste_nome)}` : ''}${marcado}</div>
      </div>`;
    };

    // capa
    const capa = `<header class="rl-capa">
        <div class="rl-capa-marca">${marca.logo ? `<img src="${esc(marca.logo)}" alt="">` : '<i class="bi bi-megaphone"></i>'}<span>${esc(marca.app_name || 'Central de Serviços')}</span></div>
        <h1>Relatório de feedback</h1>
        <div class="rl-capa-per"><i class="bi bi-calendar3"></i> ${esc(dataBR(f.de))} a ${esc(dataBR(f.ate))} <span>· ${n} feedback${n === 1 ? '' : 's'}</span></div>
        ${testeSel ? `<div class="rl-capa-onde"><i class="bi bi-clipboard-check"></i> Teste: <b>${esc(testeSel.nome)}</b> (${esc(dataBR(testeSel.inicio))}${testeSel.fim !== testeSel.inicio ? ` a ${esc(dataBR(testeSel.fim))}` : ''})</div>`
    : f.teste === 'sem' ? '<div class="rl-capa-onde"><i class="bi bi-clipboard-check"></i> Só os feedbacks fora de teste</div>' : ''}
        <div class="rl-capa-onde"><i class="bi bi-tag"></i> ${esc(versoesTx)}${filtrosTx ? ` <span>· ${esc(filtrosTx)}</span>` : ''}</div>
        <div class="rl-capa-indice">${blocos.map((b) => `<span class="fbr-chip fbr-b-${b.id}"><i class="bi ${b.icone}"></i> ${esc(b.titulo)}: ${conta(itens, b)}</span>`).join('')}</div>
        <div class="rl-capa-gerado">Gerado em ${esc(fmt.dateTime(d.gerado_em))} por ${esc(d.gerado_por || '')}${d.versao_atual ? ` · versão atual do sistema: ${esc(d.versao_atual.texto)}` : ''}</div>
      </header>`;
    if (!n) return `<div class="rl-doc fbr-doc" id="fbr-doc">${capa}<p class="rl-vazio">Nenhum feedback com esses filtros. Mude o período, a versão ou as situações acima.</p></div>`;

    // resumo: os números, a barra (o que foi feito com os feedbacks), por categoria e por versão
    const barra = `<div class="fbr-barra" role="img" aria-label="${blocos.map((b) => `${b.titulo}: ${conta(itens, b)}`).join(', ')}">
        ${blocos.map((b) => { const k = conta(itens, b); return k ? `<i class="fbr-b-${b.id}" style="flex: ${k}" title="${esc(b.titulo)}: ${k}"></i>` : ''; }).join('')}</div>
      <div class="rl-leg fbr-leg">${blocos.map((b) => `<span><i class="fbr-b-${b.id}"></i>${esc(b.titulo)} ${pct(conta(itens, b), n)}%</span>`).join('')}</div>`;
    const kpis = `<div class="rl-kpis">
        <div class="rl-kpi"><b>${n}</b><span>feedbacks no período</span></div>
        ${blocos.map((b) => `<div class="rl-kpi fbr-kpi fbr-b-${b.id}"><b>${conta(itens, b)}</b><span>${esc(b.titulo.toLowerCase())} (${pct(conta(itens, b), n)}%)</span></div>`).join('')}</div>`;
    const cabSit = blocos.map((b) => `<th class="rl-num">${esc(b.titulo)}</th>`).join('');
    const linhaTipo = (t) => {
      const doTipo = itens.filter((x) => x.tipo === t);
      return `<tr><td>${esc(FB_TIPOS_PLURAL[t])}</td>${blocos.map((b) => `<td class="rl-num">${conta(doTipo, b) || '—'}</td>`).join('')}<td class="rl-num"><b>${doTipo.length}</b></td></tr>`;
    };
    const tabTipos = `<table class="rl-tab"><thead><tr><th>Categoria</th>${cabSit}<th class="rl-num">Total</th></tr></thead><tbody>
        ${tipos.map(linhaTipo).join('')}
        <tr class="rl-tab-grupo"><td>Total</td>${blocos.map((b) => `<td class="rl-num">${conta(itens, b)}</td>`).join('')}<td class="rl-num">${n}</td></tr></tbody></table>`;
    const versoesNoDoc = [...new Set(itens.map((x) => x.versao || 'sem'))];
    const tabVersoes = `<table class="rl-tab"><thead><tr><th>Versão</th><th>Atualização</th>${cabSit}<th class="rl-num">Total</th></tr></thead><tbody>
        ${versoesNoDoc.map((k) => {
          const daV = itens.filter((x) => (x.versao || 'sem') === k);
          const vd = daV.find((x) => x.versao_data);
          return `<tr><td>${esc(nomeV(k))}</td><td>${vd ? esc(dataBR(vd.versao_data)) : '—'}</td>${blocos.map((b) => `<td class="rl-num">${conta(daV, b) || '—'}</td>`).join('')}<td class="rl-num"><b>${daV.length}</b></td></tr>`;
        }).join('')}</tbody></table>`;
    const testesNoDoc = [...new Set(itens.map((x) => x.teste_nome || ''))];
    const tabTestes = testeSel || testesNoDoc.length < 2 ? '' : `<h3>Por teste</h3><table class="rl-tab"><thead><tr><th>Teste</th>${cabSit}<th class="rl-num">Total</th></tr></thead><tbody>
        ${testesNoDoc.map((k) => {
          const doT = itens.filter((x) => (x.teste_nome || '') === k);
          return `<tr><td>${esc(k || 'Fora de teste')}</td>${blocos.map((b) => `<td class="rl-num">${conta(doT, b) || '—'}</td>`).join('')}<td class="rl-num"><b>${doT.length}</b></td></tr>`;
        }).join('')}</tbody></table>`;
    let num = 1;
    const resumo = `<section class="rl-sec"><h2><span class="rl-n">${num}</span><i class="bi bi-clipboard-data"></i> Resumo</h2>
        <p class="rl-sub">O que chegou no período e o que foi feito com cada feedback.</p>
        ${kpis}${barra}
        <h3>Por categoria</h3>${tabTipos}
        <h3>Por versão do sistema</h3>${tabVersoes}${tabTestes}</section>`;

    // os feedbacks, separados. No PDF, o título fica junto do primeiro feedback dele (nunca sozinho no pé da página):
    //   cada grupo = { junto: título + 1º item, resto: os outros }; a seção junta o seu título ao 1º grupo
    let corpo = '';
    const grupo = (titulo, lista) => ({ junto: `${titulo}${lista[0]}`, resto: lista.slice(1).join('') });
    const secao = (classe, titulo, partes, vazio) => {
      const [p1, ...outras] = partes;
      const primeiro = p1 ? `<div class="fbr-junto">${titulo}<div class="fbr-junto">${p1.junto}</div></div>${p1.resto}` : `<div class="fbr-junto">${titulo}<p class="rl-vazio">${esc(vazio)}</p></div>`;
      return `<section class="rl-sec ${classe}">${primeiro}${outras.map((g) => `<div class="fbr-junto">${g.junto}</div>${g.resto}`).join('')}</section>`;
    };
    if (f.por === 'situacao') {
      blocos.forEach((b) => {
        num += 1;
        const doBloco = itens.filter((x) => blocoDe(x).id === b.id);
        const partes = tipos.map((t) => {
          const lista = doBloco.filter((x) => x.tipo === t);
          return lista.length ? grupo(`<h3><i class="bi ${FB_TIPOS[t][1]}"></i> ${esc(FB_TIPOS_PLURAL[t])} <span class="rl-mut">(${lista.length})</span></h3>`,
            lista.map((x) => item(x, { comSit: b.id === 'pendente' }))) : null;
        }).filter(Boolean);
        corpo += secao(`fbr-bloco fbr-b-${b.id}`, `<h2><span class="rl-n">${num}</span><i class="bi ${b.icone}"></i> ${esc(b.titulo)} <span class="rl-mut">(${doBloco.length})</span></h2>
          <p class="rl-sub">${esc(b.sub)}</p>`, partes, 'Nenhum feedback aqui no período.');
      });
    } else {
      tipos.forEach((t) => {
        num += 1;
        const doTipo = itens.filter((x) => x.tipo === t);
        const partes = blocos.map((b) => {
          const lista = doTipo.filter((x) => blocoDe(x).id === b.id);
          return lista.length ? grupo(`<h3 class="fbr-h3-${b.id}"><i class="bi ${b.icone}"></i> ${esc(b.titulo)} <span class="rl-mut">(${lista.length})</span></h3>`,
            lista.map((x) => item(x, { comSit: b.id === 'pendente' }))) : null;
        }).filter(Boolean);
        corpo += secao('fbr-bloco', `<h2><span class="rl-n">${num}</span><i class="bi ${FB_TIPOS[t][1]}"></i> ${esc(FB_TIPOS_PLURAL[t])} <span class="rl-mut">(${doTipo.length})</span></h2>`,
          partes, 'Nenhum feedback desta categoria no período.');
      });
    }
    return `<div class="rl-doc fbr-doc" id="fbr-doc">${capa}${resumo}${corpo}
      <p class="rl-nota">Feedbacks das semanas de teste da ${esc(marca.app_name || 'Central de Serviços')}. A situação de cada um é marcada pelo administrador mestre no Menu de feedback.</p></div>`;
  }

  // ---- PDF: imprime só o documento (o nome do arquivo vem do título da página) ----
  function imprimir() {
    const doc = el.querySelector('#fbr-doc');
    if (!doc || !ultimo) { toast('Nada para baixar com esses filtros.', 'warning'); return; }
    const caixaP = document.createElement('div');
    caixaP.id = 'rl-print';
    caixaP.innerHTML = doc.outerHTML.replace('id="fbr-doc"', 'id="fbr-doc-print"');
    document.body.appendChild(caixaP);
    document.body.classList.add('imprimindo-relatorio');
    const tituloAntes = document.title;
    const v = !op.versoes.length || f.versoes.size === op.versoes.length ? '' : ` ${[...f.versoes].map((k) => (k === 'sem' ? 'sem versao' : k.replace(/[^\w.]+/g, ' ').trim())).join(' ')}`;
    document.title = `Relatorio de feedback ${f.de} a ${f.ate}${v}`;
    const limpar = () => {
      document.body.classList.remove('imprimindo-relatorio');
      caixaP.remove();
      document.title = tituloAntes;
      window.removeEventListener('afterprint', limpar);
    };
    window.addEventListener('afterprint', limpar);
    setTimeout(() => { window.print(); setTimeout(() => { if (document.getElementById('rl-print')) limpar(); }, 1500); }, 150);
  }

  el.querySelector('.fbr-filtros').addEventListener('change', depois);
  el.querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => {
    el.querySelector('#fbr-de').value = b.dataset.per === 'tudo' ? ((op.periodo && op.periodo.de) || hoje) : menos(Number(b.dataset.per) - 1);
    el.querySelector('#fbr-ate').value = hoje;
    depois();
  }));
  el.querySelector('#fbr-todas-v')?.addEventListener('click', () => {
    const caixas = [...el.querySelectorAll('input[name="fbr-v"]')];
    const todas = caixas.every((c) => c.checked);
    caixas.forEach((c) => { c.checked = !todas; });
    depois();
  });
  // escolheu um teste: o período vira o do teste
  el.querySelector('#fbr-teste').addEventListener('change', (e) => {
    const t = (op.testes || []).find((x) => String(x.id) === e.target.value);
    if (t) { el.querySelector('#fbr-de').value = t.inicio; el.querySelector('#fbr-ate').value = t.fim; }
  });
  el.querySelector('#fbr-pdf').addEventListener('click', imprimir);
  carregar();
};
