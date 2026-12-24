// ---------------------------------------------------------------
// Sistema > Configurar pop-up de avisos e Relatório de votos (03/12/2026). Só a equipe da ORCIM.
//   Cada pop-up: título, mensagem, fotos e PDF, quando aparece (agora, uma vez, todo dia, toda semana ou todo mês,
//   entre o início e o fim), quanto tempo fica na tela antes de poder fechar, votação com joinha e para quem.
//   "Testar pop-up" mostra exatamente como vai aparecer, sem registrar nada. Rascunho até publicar.
//   O relatório: quem criou e quando, a trava, quem viu, quanto tempo ficou aberto, os votos e os downloads.
// ---------------------------------------------------------------
const AV_FREQ = {
  imediato: ['Agora', 'bi-lightning-charge', 'Aparece na hora para quem está logado e no próximo login de quem não está. Uma vez por pessoa.'],
  uma_vez: ['Uma vez', 'bi-1-circle', 'Aparece uma vez para cada pessoa, no login ou com o sistema aberto.'],
  diario: ['Todo dia', 'bi-calendar-day', 'Uma vez por dia para cada pessoa.'],
  semanal: ['Toda semana', 'bi-calendar-week', 'Nos dias da semana escolhidos, uma vez em cada um.'],
  mensal: ['Todo mês', 'bi-calendar-month', 'No dia do mês escolhido (no mês mais curto, no último dia).'],
};
const AV_PUBLICO = { todos: 'Todos', orcim: 'Equipe da ORCIM', empresa: 'Empresas (gestores e usuários)' };
const AV_STATUS = { rascunho: ['Rascunho', 'tg-gray'], publicado: ['Publicado', 'tg-green'], pausado: ['Pausado', 'tg-amber'], encerrado: ['Encerrado', 'tg-red'] };
const AV_DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const avEquipe = () => ['admin', 'moderator', 'technician'].includes((API.user || {}).role);
const avDia = (iso) => (iso ? fmt.date(`${String(iso).slice(0, 10)}T12:00:00`) : '');
function avQuando(a) {
  const base = AV_FREQ[a.frequencia] ? AV_FREQ[a.frequencia][0] : a.frequencia;
  const extra = a.frequencia === 'semanal' ? `: ${(a.dias_semana || []).map((d) => AV_DIAS[d]).join(', ')}`
    : a.frequencia === 'mensal' ? `: dia ${a.dia_mes}` : '';
  return `${base}${extra} · ${avDia(a.inicio)}${a.fim ? ` a ${avDia(a.fim)}` : ' em diante'}`;
}

Views.avisos = async function avisos(el) {
  if (!avEquipe()) { el.innerHTML = emptyState('Só a equipe da ORCIM', 'Os pop-ups de avisos são cadastrados pela equipe da ORCIM.', 'ic-equipe'); return; }
  el.innerHTML = spinner();
  let d;
  try { d = await API.get('/avisos'); } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
  const itens = d.itens || [];
  el.innerHTML = `
    <div class="av-topo">
      <p class="text-muted mb-0">Os pop-ups aparecem na tela de todos (ou só da equipe, ou só das empresas) quando entram ou com o sistema aberto.
        Um de cada vez, depois do tutorial inicial e do aviso do teste do dia.</p>
      <div class="d-flex gap-2 flex-wrap">
        <a class="btn btn-outline-secondary" href="#/avisos/relatorio"><i class="bi bi-hand-thumbs-up"></i> Relatório de votos</a>
        <button type="button" class="btn btn-primary btn-sm" id="av-novo"><i class="bi bi-plus-lg"></i> Novo pop-up</button>
      </div>
    </div>
    <div id="av-editor"></div>
    <div id="av-lista">${itens.length ? itens.map((a) => {
      const [sn, sc] = AV_STATUS[a.status] || AV_STATUS.rascunho;
      return `<div class="card panel-card av-item" data-id="${a.id}">
        <div class="av-item-cab"><span class="tg ${sc}">${sn}</span><b>${esc(a.titulo)}</b>
          <small class="text-muted ms-auto">criado por ${esc(a.criado_por_nome || '—')} em ${esc(fmt.dateTime(a.created_at))}</small></div>
        ${a.mensagem ? `<div class="av-item-tx">${esc(a.mensagem.length > 220 ? `${a.mensagem.slice(0, 220)}…` : a.mensagem)}</div>` : ''}
        <div class="av-item-meta">
          <span><i class="bi ${(AV_FREQ[a.frequencia] || [])[1] || 'bi-calendar'}"></i> ${esc(avQuando(a))}</span>
          <span><i class="bi bi-people"></i> ${esc(AV_PUBLICO[a.publico] || a.publico)}</span>
          <span><i class="bi bi-stopwatch"></i> ${a.trava_segundos ? `${a.trava_segundos} s na tela antes de fechar` : 'fecha na hora'}</span>
          ${a.votacao ? '<span><i class="bi bi-hand-thumbs-up"></i> com votação</span>' : ''}
          ${a.anexos.length ? `<span><i class="bi bi-paperclip"></i> ${a.anexos.length} anexo${a.anexos.length > 1 ? 's' : ''}</span>` : ''}
        </div>
        <div class="av-item-pe">
          <span class="av-num" title="Pessoas que viram"><i class="bi bi-eye"></i> ${a.viram}</span>
          ${a.votacao ? `<span class="av-num text-success"><i class="bi bi-hand-thumbs-up-fill"></i> ${a.votos_cima}</span><span class="av-num text-danger"><i class="bi bi-hand-thumbs-down-fill"></i> ${a.votos_baixo}</span>` : ''}
          ${a.anexos.length ? `<span class="av-num" title="Downloads dos anexos"><i class="bi bi-download"></i> ${a.downloads}</span>` : ''}
          <div class="ms-auto d-flex flex-wrap gap-1">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-av="testar"><i class="bi bi-play-circle"></i> Testar</button>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-av="editar"><i class="bi bi-pencil"></i> Editar</button>
            ${a.status !== 'publicado' ? '<button type="button" class="btn btn-sm btn-success" data-av="publicado"><i class="bi bi-send"></i> Publicar</button>' : ''}
            ${a.status === 'publicado' ? '<button type="button" class="btn btn-sm btn-outline-warning" data-av="pausado"><i class="bi bi-pause"></i> Pausar</button>' : ''}
            ${['publicado', 'pausado'].includes(a.status) ? '<button type="button" class="btn btn-sm btn-outline-danger" data-av="encerrado"><i class="bi bi-stop-circle"></i> Encerrar</button>' : ''}
            <a class="btn btn-sm btn-outline-primary" href="#/avisos/relatorio?id=${a.id}"><i class="bi bi-bar-chart"></i> Relatório</a>
            ${!a.viram ? '<button type="button" class="btn btn-sm btn-outline-danger" data-av="apagar" title="Excluir (só antes de alguém ver)" aria-label="Excluir o pop-up (só antes de alguém ver)"><i class="bi bi-trash"></i></button>' : ''}
          </div>
        </div>
      </div>`;
    }).join('') : emptyState('Nenhum pop-up ainda', 'Crie o primeiro em "Novo pop-up". Ele fica em rascunho até você publicar.', 'bi-window-stack')}</div>`;

  el.querySelector('#av-novo').addEventListener('click', () => editor(null));
  el.querySelector('#av-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-av]');
    if (!b) return;
    const id = b.closest('.av-item').dataset.id;
    const a = itens.find((x) => String(x.id) === id);
    const acao = b.dataset.av;
    if (acao === 'testar') { AvisoPopup.mostrar(a, { teste: true }); return; }
    if (acao === 'editar') { editor(a); return; }
    if (acao === 'apagar') {
      if (!(await confirmDialog({ title: 'Apagar o pop-up?', body: `"${a.titulo}" será apagado com os anexos. Ninguém viu ainda.`, confirmText: 'Apagar' }))) return;
      try { await API.request('DELETE', `/avisos/${id}`); toast('Pop-up apagado.', 'success'); Views.avisos(el); } catch (err) { showError(err); }
      return;
    }
    const textos = {
      publicado: ['Publicar o pop-up?', a.frequencia === 'imediato' ? 'Aparece agora na tela de quem está logado e no próximo login de quem não está.' : 'Ele passa a aparecer nos dias e para as pessoas escolhidas.', 'Publicar'],
      pausado: ['Pausar o pop-up?', 'Ele deixa de aparecer até você publicar de novo. O relatório continua.', 'Pausar'],
      encerrado: ['Encerrar o pop-up?', 'Ele não aparece mais. O relatório fica guardado.', 'Encerrar'],
    }[acao];
    if (!(await confirmDialog({ title: textos[0], body: textos[1], confirmText: textos[2] }))) return;
    try {
      await API.post(`/avisos/${id}/situacao`, { status: acao });
      toast(acao === 'publicado' ? 'Publicado.' : acao === 'pausado' ? 'Pausado.' : 'Encerrado.', 'success');
      Views.avisos(el);
    } catch (err) { showError(err); }
  });

  // ---- o editor (novo ou editar) ----
  function editor(a) {
    const v = a || { titulo: '', mensagem: '', frequencia: 'uma_vez', dias_semana: [], dia_mes: new Date().getDate(), inicio: new Date().toLocaleDateString('sv-SE'),
      fim: '', trava_segundos: 0, votacao: false, publico: 'todos', anexos: [], status: 'rascunho' };
    let anexosSalvos = [...(v.anexos || [])];
    const removidos = [];
    let novos = [];
    const box = el.querySelector('#av-editor');
    el.querySelector('#av-lista').classList.add('d-none');
    box.innerHTML = `<form class="card panel-card av-editor" onsubmit="return false">
      <div class="card-header d-flex align-items-center gap-2"><i class="bi bi-window-stack"></i><b>${a ? 'Editar pop-up' : 'Novo pop-up'}</b>
        ${a ? `<span class="tg ${(AV_STATUS[a.status] || AV_STATUS.rascunho)[1]}">${(AV_STATUS[a.status] || AV_STATUS.rascunho)[0]}</span>` : ''}
        <button type="button" class="btn btn-sm btn-link ms-auto" id="av-voltar"><i class="bi bi-arrow-left"></i> Voltar à lista</button></div>
      <div class="card-body">
        <div class="row g-3">
          <div class="col-12"><label class="form-label fw-semibold" for="av-titulo">Título</label>
            <input class="form-control" id="av-titulo" maxlength="160" value="${esc(v.titulo)}" placeholder="Ex.: Manutenção no sistema sábado às 8h"></div>
          <div class="col-12"><label class="form-label fw-semibold" for="av-msg">Mensagem</label>
            <textarea class="form-control" id="av-msg" rows="4" maxlength="4000" placeholder="O que todo mundo precisa saber. Links começando com https:// viram clicáveis.">${esc(v.mensagem)}</textarea></div>
          <div class="col-12"><span class="form-label fw-semibold d-block">Quando aparece</span>
            <div class="av-freq" role="radiogroup" aria-label="Quando aparece">${Object.entries(AV_FREQ).map(([k, [n, ic, ajuda]]) => `
              <label class="av-freq-op ${v.frequencia === k ? 'on' : ''}" title="${esc(ajuda)}"><input type="radio" name="av-freq" value="${k}" ${v.frequencia === k ? 'checked' : ''}>
                <i class="bi ${ic}"></i><span>${n}</span></label>`).join('')}</div>
            <div class="form-text" id="av-freq-ajuda"></div>
            <div class="av-dias mt-2 ${v.frequencia === 'semanal' ? '' : 'd-none'}" id="av-dias" role="group" aria-label="Dias da semana">
              ${AV_DIAS.map((n, i) => `<label class="av-dia"><input type="checkbox" value="${i}" ${(v.dias_semana || []).map(Number).includes(i) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
            <div class="mt-2 ${v.frequencia === 'mensal' ? '' : 'd-none'}" id="av-mes-box"><label class="form-label small mb-0" for="av-mes">Dia do mês</label>
              <input type="number" class="form-control form-control-sm" id="av-mes" min="1" max="31" style="width: 90px" value="${esc(v.dia_mes || 1)}"></div>
          </div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="av-ini">Começa em</label>
            <input type="date" class="form-control" id="av-ini" value="${esc(String(v.inicio || '').slice(0, 10))}"></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="av-fim">Termina em <span class="text-muted">(opcional)</span></label>
            <input type="date" class="form-control" id="av-fim" value="${esc(String(v.fim || '').slice(0, 10))}"></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="av-trava">Na tela antes de poder fechar</label>
            <div class="input-group"><input type="number" class="form-control" id="av-trava" min="0" max="600" value="${esc(v.trava_segundos || 0)}"><span class="input-group-text">segundos</span></div>
            <div class="av-chips">${[0, 5, 10, 30].map((n) => `<button type="button" class="btn btn-sm btn-outline-secondary" data-trava="${n}">${n ? `${n} s` : 'fecha na hora'}</button>`).join('')}</div></div>
          <div class="col-sm-6 col-lg-3"><label class="form-label small mb-0" for="av-publico">Para quem</label>
            <select class="form-select" id="av-publico">${Object.entries(AV_PUBLICO).map(([k, n]) => `<option value="${k}" ${v.publico === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="av-voto" ${v.votacao ? 'checked' : ''}>
            <label class="form-check-label" for="av-voto"><i class="bi bi-hand-thumbs-up"></i> Votação: a pessoa responde com joinha para cima ou para baixo</label></div></div>
          <div class="col-12"><span class="form-label fw-semibold d-block">Anexos <span class="text-muted fw-normal small">(fotos e PDF, até 10 MB cada)</span></span>
            <div id="av-anexos" class="av-anexos-lista"></div>
            <button type="button" class="btn btn-sm btn-outline-secondary mt-1" id="av-add"><i class="bi bi-paperclip"></i> Anexar foto ou PDF</button>
            <input type="file" id="av-files" multiple hidden accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf,.png,.jpg,.jpeg,.webp,.gif"></div>
        </div>
        <div class="av-editor-pe">
          <button type="button" class="btn btn-outline-primary" id="av-testar"><i class="bi bi-play-circle"></i> Testar pop-up</button>
          <span class="flex-grow-1"></span>
          <button type="button" class="btn btn-outline-secondary" id="av-salvar">${a && a.status !== 'rascunho' ? '<i class="bi bi-check2"></i> Salvar' : '<i class="bi bi-save"></i> Salvar rascunho'}</button>
          ${!a || a.status !== 'publicado' ? '<button type="button" class="btn btn-success" id="av-publicar"><i class="bi bi-send"></i> Salvar e publicar</button>' : ''}
        </div>
      </div></form>`;
    const $ = (s) => box.querySelector(s);
    const freqAtual = () => (box.querySelector('input[name="av-freq"]:checked') || {}).value || 'uma_vez';
    const pintarFreq = () => {
      const f = freqAtual();
      box.querySelectorAll('.av-freq-op').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
      $('#av-dias').classList.toggle('d-none', f !== 'semanal');
      $('#av-mes-box').classList.toggle('d-none', f !== 'mensal');
      $('#av-freq-ajuda').textContent = AV_FREQ[f][2];
    };
    pintarFreq();
    box.querySelectorAll('input[name="av-freq"]').forEach((r) => r.addEventListener('change', () => {
      // "Agora" e "Uma vez" sem fim: sugere uma semana, para não aparecer para sempre a quem entrar depois
      if (['imediato', 'uma_vez'].includes(freqAtual()) && !$('#av-fim').value) {
        const f = new Date(`${$('#av-ini').value || new Date().toLocaleDateString('sv-SE')}T12:00:00`); f.setDate(f.getDate() + 7);
        $('#av-fim').value = f.toLocaleDateString('sv-SE');
      }
      pintarFreq();
    }));
    box.querySelectorAll('[data-trava]').forEach((b) => b.addEventListener('click', () => { $('#av-trava').value = b.dataset.trava; }));
    const tam = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
    const pintarAnexos = () => {
      const linhas = [
        ...anexosSalvos.map((an) => `<div class="av-anexo-linha"><i class="bi ${/^image/.test(an.mime || '') ? 'bi-image' : 'bi-file-earmark-pdf'}"></i>
          <span>${esc(an.nome)}</span><small class="text-muted">${tam(an.tamanho || 0)}</small>
          <button type="button" class="btn btn-sm btn-link text-danger ms-auto" data-tirar-salvo="${an.id}" aria-label="Tirar ${esc(an.nome)}"><i class="bi bi-x-lg"></i></button></div>`),
        ...novos.map((f, i) => `<div class="av-anexo-linha novo"><i class="bi ${/^image/.test(f.type) ? 'bi-image' : 'bi-file-earmark-pdf'}"></i>
          <span>${esc(f.name)}</span><small class="text-muted">${tam(f.size)} · ainda não salvo</small>
          <button type="button" class="btn btn-sm btn-link text-danger ms-auto" data-tirar-novo="${i}" aria-label="Tirar ${esc(f.name)}"><i class="bi bi-x-lg"></i></button></div>`),
      ];
      $('#av-anexos').innerHTML = linhas.join('') || '<small class="text-muted">Nenhum anexo.</small>';
    };
    pintarAnexos();
    $('#av-add').addEventListener('click', () => $('#av-files').click());
    $('#av-files').addEventListener('change', (e) => {
      const ok = [...e.target.files].filter((f) => /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(f.type) && f.size <= 10 * 1024 * 1024);
      if (ok.length < e.target.files.length) toast('Só entram fotos e PDF de até 10 MB.', 'warning');
      novos = novos.concat(ok).slice(0, 10);
      e.target.value = '';
      pintarAnexos();
    });
    $('#av-anexos').addEventListener('click', (e) => {
      const s = e.target.closest('[data-tirar-salvo]'); const n = e.target.closest('[data-tirar-novo]');
      if (s) { removidos.push(s.dataset.tirarSalvo); anexosSalvos = anexosSalvos.filter((x) => String(x.id) !== s.dataset.tirarSalvo); }
      if (n) novos.splice(Number(n.dataset.tirarNovo), 1);
      pintarAnexos();
    });
    const lerForm = () => ({
      titulo: $('#av-titulo').value.trim(), mensagem: $('#av-msg').value.trim(), frequencia: freqAtual(),
      dias_semana: [...box.querySelectorAll('#av-dias input:checked')].map((c) => Number(c.value)), dia_mes: Number($('#av-mes').value) || 1,
      inicio: $('#av-ini').value, fim: $('#av-fim').value || null, trava_segundos: Math.max(0, Math.min(600, Number($('#av-trava').value) || 0)),
      votacao: $('#av-voto').checked, publico: $('#av-publico').value,
    });
    $('#av-voltar').addEventListener('click', () => { box.innerHTML = ''; el.querySelector('#av-lista').classList.remove('d-none'); });
    // Testar: mostra como vai aparecer, com os anexos já salvos e os novos (ainda no computador); não registra nada
    $('#av-testar').addEventListener('click', () => {
      const f = lerForm();
      if (!f.titulo) { toast('Escreva o título para testar.', 'warning'); $('#av-titulo').focus(); return; }
      AvisoPopup.mostrar({ ...f, id: a ? a.id : 0, anexos: anexosSalvos }, { teste: true, locais: novos });
    });
    async function salvar(publicar) {
      const f = lerForm();
      if (!f.titulo) { toast('Dê um título ao pop-up.', 'warning'); $('#av-titulo').focus(); return; }
      const botoes = box.querySelectorAll('.av-editor-pe button');
      botoes.forEach((b) => { b.disabled = true; });
      try {
        let id = a && a.id;
        if (id) await API.request('PUT', `/avisos/${id}`, f);
        else id = (await API.post('/avisos', f)).id;
        for (const r of removidos) await API.request('DELETE', `/avisos/anexos/${r}`).catch(() => {});
        if (novos.length) {
          const fd = new FormData();
          novos.forEach((x) => fd.append('files', x));
          await API.post(`/avisos/${id}/anexos`, fd, true);
        }
        if (publicar) await API.post(`/avisos/${id}/situacao`, { status: 'publicado' });
        toast(publicar ? 'Pop-up publicado.' : 'Pop-up salvo.', 'success');
        Views.avisos(el);
      } catch (err) { showError(err); botoes.forEach((b) => { b.disabled = false; }); }
    }
    $('#av-salvar').addEventListener('click', () => salvar(false));
    $('#av-publicar')?.addEventListener('click', async () => {
      const f = lerForm();
      if (!(await confirmDialog({ title: 'Publicar o pop-up?', body: f.frequencia === 'imediato' ? 'Aparece agora na tela de quem está logado e no próximo login de quem não está.' : 'Ele passa a aparecer nos dias e para as pessoas escolhidas.', confirmText: 'Publicar' }))) return;
      salvar(true);
    });
    $('#av-titulo').focus();
  }
};

// ---------------------------------------------------------------
// Relatório de votos: a lista dos pop-ups com os números e, ao abrir um (?id=), tudo o que cada pessoa fez
// ---------------------------------------------------------------
Views.avisosRelatorio = async function avisosRelatorio(el) {
  if (!avEquipe()) { el.innerHTML = emptyState('Só a equipe da ORCIM', 'O relatório dos pop-ups é da equipe da ORCIM.', 'ic-equipe'); return; }
  const id = new URLSearchParams((location.hash.split('?')[1] || '')).get('id');
  el.innerHTML = spinner();
  const ACOES = { exibido: ['Viu', 'bi-eye', 'tg-blue'], fechado: ['Fechou', 'bi-x-circle', 'tg-gray'], voto_cima: ['Joinha para cima', 'bi-hand-thumbs-up-fill', 'tg-green'],
    voto_baixo: ['Joinha para baixo', 'bi-hand-thumbs-down-fill', 'tg-red'], baixou_anexo: ['Baixou o anexo', 'bi-download', 'tg-violet'] };
  const seg = (s) => (s == null ? '—' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
  if (!id) {
    let d;
    try { d = await API.get('/avisos'); } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    el.innerHTML = `<div class="card panel-card"><div class="table-responsive"><table class="table table-sm align-middle mb-0 av-rel-tab">
      <thead><tr><th>Pop-up</th><th>Criado</th><th>Quando aparece</th><th class="text-end">Trava</th><th class="text-end">Viram</th>
        <th class="text-end">👍</th><th class="text-end">👎</th><th class="text-end">Downloads</th><th></th></tr></thead>
      <tbody>${(d.itens || []).map((a) => `<tr>
        <td><span class="tg ${(AV_STATUS[a.status] || AV_STATUS.rascunho)[1]}">${(AV_STATUS[a.status] || AV_STATUS.rascunho)[0]}</span> <b>${esc(a.titulo)}</b></td>
        <td><small>${esc(fmt.dateTime(a.created_at))}<br>por ${esc(a.criado_por_nome || '—')}</small></td>
        <td><small>${esc(avQuando(a))}</small></td>
        <td class="text-end">${a.trava_segundos ? `${a.trava_segundos} s` : '—'}</td>
        <td class="text-end">${a.viram}</td>
        <td class="text-end text-success">${a.votacao ? a.votos_cima : '—'}</td><td class="text-end text-danger">${a.votacao ? a.votos_baixo : '—'}</td>
        <td class="text-end">${a.anexos.length ? a.downloads : '—'}</td>
        <td class="text-end"><a class="btn btn-sm btn-outline-primary" href="#/avisos/relatorio?id=${a.id}">Ver</a></td></tr>`).join('')
      || '<tr><td colspan="9" class="text-center text-muted py-4">Nenhum pop-up ainda.</td></tr>'}</tbody></table></div></div>`;
    return;
  }
  let r;
  try { r = await API.get(`/avisos/${id}/relatorio`); } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
  const a = r.aviso; const s = r.resumo;
  el.innerHTML = `
    <a class="btn btn-sm btn-link px-0 mb-2" href="#/avisos/relatorio"><i class="bi bi-arrow-left"></i> Todos os pop-ups</a>
    <div class="card panel-card mb-3"><div class="card-body">
      <div class="d-flex flex-wrap align-items-center gap-2 mb-1"><span class="tg ${(AV_STATUS[a.status] || AV_STATUS.rascunho)[1]}">${(AV_STATUS[a.status] || AV_STATUS.rascunho)[0]}</span>
        <h5 class="m-0">${esc(a.titulo)}</h5>
        <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="avr-testar"><i class="bi bi-play-circle"></i> Ver o pop-up</button></div>
      <dl class="av-rel-dados">
        <div><dt>Criado em</dt><dd>${esc(fmt.dateTime(a.created_at))}</dd></div>
        <div><dt>Criado por</dt><dd>${esc(a.criado_por_nome || '—')}</dd></div>
        <div><dt>Publicado em</dt><dd>${a.publicado_em ? esc(fmt.dateTime(a.publicado_em)) : '—'}</dd></div>
        <div><dt>Quando aparece</dt><dd>${esc(avQuando(a))}</dd></div>
        <div><dt>Tempo na tela antes de fechar</dt><dd>${a.trava_segundos ? `${a.trava_segundos} segundos` : 'fecha na hora'}</dd></div>
        <div><dt>Para quem</dt><dd>${esc(AV_PUBLICO[a.publico] || a.publico)}</dd></div>
      </dl>
    </div></div>
    <div class="av-kpis">
      <div><b>${s.viram}</b><span>pessoas viram</span></div>
      <div><b>${seg(s.tempo_medio)}</b><span>tempo médio aberto</span></div>
      ${a.votacao ? `<div class="bom"><b>${s.votos_cima}</b><span>joinhas para cima</span></div><div class="ruim"><b>${s.votos_baixo}</b><span>joinhas para baixo</span></div>` : ''}
      ${a.anexos.length ? `<div><b>${s.downloads}</b><span>downloads dos anexos</span></div>` : ''}
    </div>
    ${r.downloads.length ? `<div class="card panel-card mb-3"><div class="card-header"><i class="bi bi-paperclip me-1"></i> Anexos</div>
      <ul class="list-group list-group-flush">${r.downloads.map((an) => `<li class="list-group-item d-flex align-items-center gap-2">
        <i class="bi ${/^image/.test(an.mime || '') ? 'bi-image' : 'bi-file-earmark-pdf'}"></i>${esc(an.nome)}
        <span class="ms-auto small">baixado <b>${an.vezes}</b> vez${an.vezes === 1 ? '' : 'es'} por <b>${an.pessoas}</b> pessoa${an.pessoas === 1 ? '' : 's'}</span></li>`).join('')}</ul></div>` : ''}
    ${a.votacao ? `<div class="card panel-card mb-3"><div class="card-header"><i class="bi bi-hand-thumbs-up me-1"></i> Votos</div>
      <ul class="list-group list-group-flush">${r.votos.map((v) => `<li class="list-group-item d-flex align-items-center gap-2">
        <i class="bi ${v.voto === 1 ? 'bi-hand-thumbs-up-fill text-success' : 'bi-hand-thumbs-down-fill text-danger'}"></i>${esc(v.user_nome || '—')}
        <small class="text-muted ms-auto">${esc(fmt.dateTime(v.updated_at))}</small></li>`).join('') || '<li class="list-group-item text-muted">Ninguém votou ainda.</li>'}</ul></div>` : ''}
    <div class="card panel-card"><div class="card-header"><i class="bi bi-list-check me-1"></i> O que cada pessoa fez</div>
      <div class="table-responsive"><table class="table table-sm align-middle mb-0">
        <thead><tr><th>Quando</th><th>Pessoa</th><th>Ação</th><th>Detalhe</th></tr></thead>
        <tbody>${r.eventos.slice().reverse().map((e) => {
          const [n, ic, cor] = ACOES[e.acao] || [e.acao, 'bi-dot', 'tg-gray'];
          const det = e.acao === 'fechado' ? `depois de ${seg(e.segundos)}` : e.acao === 'baixou_anexo' ? esc(e.anexo_nome || '') : '';
          return `<tr><td><small>${esc(fmt.dateTime(e.created_at))}</small></td>
            <td>${esc(e.user_nome || '—')}${e.local_nome ? ` <small class="text-muted">${esc(e.local_nome)}</small>` : ''}</td>
            <td><span class="tg ${cor}"><i class="bi ${ic}"></i> ${n}</span></td><td><small>${det}</small></td></tr>`;
        }).join('') || '<tr><td colspan="4" class="text-center text-muted py-4">Ninguém viu ainda.</td></tr>'}</tbody></table></div></div>`;
  el.querySelector('#avr-testar').addEventListener('click', () => AvisoPopup.mostrar(a, { teste: true }));
};
