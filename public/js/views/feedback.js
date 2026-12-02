// ---------------------------------------------------------------
// Menu de feedback (semanas de teste): qualquer pessoa escreve uma dúvida, reclamação, sugestão ou algo que
//   não funcionou. Vai junto a tela em que ela estava. Só o administrador mestre lê: a lista fica embaixo,
//   só para ele, com "Não lidos / Todos" e o número de não lidos no menu.
// ---------------------------------------------------------------
const FB_TIPOS = {
  duvida: ['Dúvida', 'bi-question-circle', 'tg-blue'],
  reclamacao: ['Reclamação', 'bi-emoji-frown', 'tg-red'],
  sugestao: ['Sugestão', 'bi-lightbulb', 'tg-amber'],
  problema: ['Algo não funcionou', 'bi-bug', 'tg-violet'],
  outro: ['Outro', 'bi-chat-left-text', 'tg-gray'],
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
  let tela = window.feedbackTela || null;
  let tipo = 'duvida';
  el.innerHTML = `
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
        <div class="seg ms-auto" role="group" aria-label="Mostrar"><button type="button" data-fb-sit="nao_lidos" class="active">Não lidos</button><button type="button" data-fb-sit="todos">Todos</button></div></div>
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
  let sit = 'nao_lidos';
  async function carregar() {
    const box = el.querySelector('#fb-lista');
    let d;
    try { d = await API.get(`/feedback?situacao=${sit}`); } catch (e) { box.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    el.querySelector('#fb-conta').textContent = `${d.nao_lidos} não lido${d.nao_lidos === 1 ? '' : 's'} · ${d.todos} no total`;
    if (!d.itens.length) { box.innerHTML = emptyState(sit === 'nao_lidos' ? 'Nada novo por aqui' : 'Nenhum feedback ainda', 'Quando alguém mandar, aparece aqui e você recebe um aviso no sininho.', 'bi-inbox'); return; }
    box.innerHTML = d.itens.map((f) => {
      const [n, ic, cor] = FB_TIPOS[f.tipo] || FB_TIPOS.outro;
      return `<div class="fb-item ${f.lido ? 'lido' : ''}" data-id="${f.id}">
        <div class="fb-item-cab"><span class="tg ${cor}"><i class="bi ${ic}"></i> ${esc(n)}</span>
          <b>${esc(f.user_nome || '—')}</b><small>${esc([f.perfil, f.local_nome].filter(Boolean).join(' · '))}</small>
          <small class="ms-auto" title="${esc(fmt.dateTime(f.created_at))}">${esc(fmt.timeAgo(f.created_at))}</small></div>
        <div class="fb-item-tx">${esc(f.texto)}</div>
        <div class="fb-item-pe">${f.tela ? `<a href="${esc(f.tela)}"><i class="bi bi-window"></i> ${esc(f.tela_nome || f.tela)}</a>` : '<span class="text-muted"><i class="bi bi-window"></i> sistema em geral</span>'}
          <button type="button" class="btn btn-sm ${f.lido ? 'btn-link' : 'btn-outline-success'} ms-auto" data-lido="${f.lido ? '0' : '1'}">${f.lido ? 'Marcar como não lido' : '<i class="bi bi-check2"></i> Marcar como lido'}</button></div>
      </div>`;
    }).join('');
  }
  el.querySelector('.fb-lista-cab').addEventListener('click', (e) => {
    const s = e.target.closest('[data-fb-sit]');
    if (!s) return;
    sit = s.dataset.fbSit;
    el.querySelectorAll('[data-fb-sit]').forEach((x) => x.classList.toggle('active', x === s));
    carregar();
  });
  el.querySelector('#fb-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-lido]');
    if (!b) return;
    b.disabled = true;
    try { await API.request('PATCH', `/feedback/${b.closest('.fb-item').dataset.id}`, { lido: b.dataset.lido === '1' }); await carregar(); window.FeedbackNav.contar(); } catch (err) { b.disabled = false; showError(err); }
  });
  carregar();
};
