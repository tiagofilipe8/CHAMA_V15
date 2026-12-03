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
  let tela = window.feedbackTela || null;
  let tipo = 'duvida';
  el.innerHTML = `
    ${mestre && window.FEEDBACK_LIGADO === false ? `<div class="alert alert-warning d-flex align-items-center gap-2 mb-3"><i class="bi bi-eye-slash"></i>
      <span>O menu de feedback está <b>desligado</b>: ninguém mais vê nem manda. Os feedbacks recebidos continuam aqui.
      <a href="#/admin/settings">Ligar em Configurações</a></span></div>` : ''}
    <div class="card panel-card fb-intro mb-3"><i class="bi bi-megaphone"></i>
      <div><b>Semanas de teste da Central de Serviços</b>
        <p class="mb-0">Escreva aqui qualquer coisa sobre o sistema: uma dúvida, um menu confuso, algo que não funcionou, uma ideia para melhorar.
          Vale tudo, do jeito que vier. ${mestre ? 'Os feedbacks de todo mundo aparecem embaixo (só você vê).' : 'Só o administrador do sistema lê.'}</p></div></div>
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
          ${versaoTx(f)}
          <span class="fb-marcar ms-auto" role="group" aria-label="Situação do feedback">${Object.entries(FB_SIT).filter(([k]) => k !== 'novo').map(([k, [nome, icone]]) => `<button type="button" class="btn btn-sm ${k === situ ? 'btn-secondary' : 'btn-outline-secondary'}" data-situ="${k === situ ? 'novo' : k}" title="${k === situ ? 'Voltar para Novo' : `Marcar como ${nome.toLowerCase()}`}" aria-pressed="${k === situ}"><i class="bi ${icone}"></i> ${nome}</button>`).join('')}</span></div>
      </div>`;
    }).join('');
  }
  el.querySelector('.fb-lista-cab').addEventListener('click', (e) => {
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
