// ---------------------------------------------------------------
// Views.newTicket — Abertura de novo chamado (formulario guiado)
//   Problemas (cada categoria com a explicação embaixo) e, separado, os pedidos à TI:
//   Requisição de materiais (catálogo com busca, grade/lista e sugestão de item) e Solicitar manutenção.
//   Todos veem a lista de categorias simples (com icones); o chamado fica
//   gravado na propria categoria escolhida.
// ---------------------------------------------------------------

function categoryOptions(cats) {
  const byParent = {};
  cats.forEach((c) => { (byParent[c.parent_id || 0] = byParent[c.parent_id || 0] || []).push(c); });
  let opts = '';
  const walk = (parent, prefix) => {
    (byParent[parent] || []).forEach((c) => {
      opts += `<option value="${c.id}">${prefix}${esc(c.name)}</option>`;
      walk(c.id, prefix + '— ');
    });
  };
  walk(0, '');
  return opts;
}

Views.newTicket = async function newTicket(el) {
  const user = API.user || {};
  const myEntities = [user.entity_id, ...(user.extra_entity_ids || [])].filter(Boolean).map(String);
  // a equipe escolhe a empresa; o gestor escolhe entre as empresas que acompanha
  const chooseEntity = Roles.isStaff(user) || myEntities.length > 1;

  const step = (n, title, hint, body) => `
    <div class="nt-step mb-4" id="nt-step-${n}">
      <div class="d-flex align-items-baseline gap-2 mb-2">
        <span class="badge rounded-pill text-bg-primary">${n}</span>
        <h6 class="mb-0">${title}</h6>
      </div>
      ${hint ? `<div class="form-text mt-0 mb-2">${hint}</div>` : ''}
      ${body}
    </div>`;

  el.innerHTML = `
    <div class="row justify-content-center">
      <div class="col-lg-8">
        <div class="card panel-card nt-card">
          <div class="card-body">
            <form id="new-ticket-form" onsubmit="return false">
              <div class="nt-local mb-4">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-geo-alt-fill text-primary"></i>
                  <div class="flex-grow-1 small">
                    <div class="text-muted">Local do chamado</div>
                    <b id="nt-where">Carregando...</b>
                  </div>
                  <button type="button" class="btn btn-sm btn-outline-primary" id="nt-where-edit"><i class="bi bi-pencil"></i> Alterar</button>
                </div>
                <div class="row g-2 mt-1" id="nt-where-box" style="display:none">
                  ${chooseEntity ? `
                  <div class="col-md-6"><label class="form-label small mb-0">Empresa</label>
                    <select class="form-select form-select-sm" id="nt-entity"><option value="">Carregando...</option></select></div>` : ''}
                  <div class="${chooseEntity ? 'col-md-6' : 'col-12'}"><label class="form-label small mb-0">Localização</label>
                    <select class="form-select form-select-sm" id="nt-location"><option value="">Carregando...</option></select></div>
                </div>
              </div>

              ${step(1, 'Do que você precisa?', 'Um problema para a TI resolver ou um pedido: materiais ou manutenção de um equipamento.',
                `<div id="nt-cat-box"><div class="text-muted small">Carregando categorias...</div></div>`)}

              ${step(2, '<span id="nt-step2-tit">O que está acontecendo?</span>', '',
                `<div id="nt-manut-box" class="nt-manut mb-3 d-none">
                   <label class="form-label fw-semibold mb-1" for="nt-manut-equip"><i class="bi bi-upc-scan me-1"></i>Qual equipamento precisa de manutenção? <span class="text-danger">*</span></label>
                   <select class="form-select" id="nt-manut-equip"></select>
                   <div class="form-text">Só equipamentos com etiqueta (computador, notebook, impressora, monitor...). Mouse, teclado, cabo e toner você pede em <b>Requisição de materiais</b>.</div>
                   <div class="nt-erro d-none" id="nt-manut-vazio"><i class="bi bi-info-circle me-1"></i>Não achamos equipamentos com etiqueta para você. Fale com a TI.</div>
                 </div>
                 <div id="nt-mat-box" class="nt-mat mb-2" style="display:none"></div>
                 <textarea class="form-control" id="nt-desc" rows="3"
                           placeholder="Conte com suas palavras: o que aconteceu, desde quando e o que você já tentou."></textarea>
                 <div class="d-flex flex-wrap gap-2 mt-2">
                   <button type="button" class="btn btn-outline-secondary btn-sm btn-anexo" id="nt-pick-files">
                     <i class="bi bi-paperclip me-1"></i> Anexar arquivo
                   </button>
                   <button type="button" class="btn btn-outline-secondary btn-sm btn-anexo" id="nt-pick-photo">
                     <i class="bi bi-camera me-1"></i> Tirar foto
                   </button>
                 </div>
                 <div class="form-text">Fotos, PDF, Word ou Excel, até 15 MB cada.</div>
                 <input type="file" id="nt-files" multiple hidden accept="${ANEXO_ACCEPT}">
                 <input type="file" id="nt-photo" accept="image/*" capture="environment" hidden>
                 <ul class="list-group list-group-flush mt-2" id="nt-file-list" style="display:none"></ul>`)}

              ${step(3, 'Isso está afetando a operação?', '',
                `<div class="row g-2" id="nt-impact-box"><div class="text-muted small">Carregando...</div></div>`)}

              ${step(4, 'Para quando você precisa? <span class="text-muted fw-normal small">(opcional)</span>', '',
                `<div class="d-flex flex-wrap gap-2 nt-prazo" role="group" aria-label="Para quando você precisa">
                   <button type="button" class="btn btn-outline-primary btn-sm" data-prazo="hoje">Hoje</button>
                   <button type="button" class="btn btn-outline-primary btn-sm" data-prazo="amanha">Amanhã</button>
                   <button type="button" class="btn btn-outline-primary btn-sm" data-prazo="semana">Até sexta</button>
                   <button type="button" class="btn btn-outline-primary btn-sm" data-prazo="sem">Sem pressa</button>
                   <button type="button" class="btn btn-outline-secondary btn-sm" data-prazo="dia"><i class="bi bi-calendar3 me-1"></i>Escolher o dia</button>
                 </div>
                 <div class="small mt-2" id="nt-prazo-txt" aria-live="polite"></div>
                 <div id="nt-cal" class="mt-2" hidden></div>`)}

              <div class="mb-4 nt-equip d-none" id="nt-equip-box">
                <label class="form-label fw-semibold mb-1" for="nt-equip"><i class="bi bi-upc-scan me-1"></i>Qual equipamento? <span class="text-danger">*</span></label>
                <select class="form-select" id="nt-equip"></select>
                <div class="form-text">Procure a etiqueta da Orcim colada no equipamento (ex.: ORC-0101). Item sem etiqueta, como mouse, use "Não se aplica".</div>
              </div>

              <details class="mb-4" id="nt-more">
                <summary class="small text-primary" style="cursor:pointer">Mais detalhes (opcional): título e equipamento</summary>
                <div class="row g-2 mt-1">
                  <div class="col-12"><label class="form-label small mb-0">Título</label>
                    <input class="form-control" id="nt-title" maxlength="200" placeholder="Se deixar em branco, criamos um automaticamente"></div>
                  <div class="col-12"><label class="form-label small mb-0">Equipamento envolvido</label>
                    <select class="form-select" id="nt-asset"><option value="">— nenhum / não sei —</option></select></div>
                </div>
              </details>

              <div id="nt-erro-envio"></div>
              <button type="button" class="btn btn-primary btn-lg w-100" id="btn-submit">
                <i class="bi bi-send me-1"></i> Enviar chamado
              </button>
              <div class="form-text text-center mt-2">Você recebe o número do chamado e acompanha tudo na página dele.</div>
            </form>
          </div>
        </div>
      </div>
    </div>`;

  const hashParams = new URLSearchParams((location.hash.split('?')[1] || '').split('#')[0]);
  const preEntity = hashParams.get('entity_id');
  const preAsset = hashParams.get('asset_id');
  // veio de "Pedir manutenção" (ficha do item ou Itens em manutenção): o chamado também abre a manutenção do item
  const pedeManutencao = hashParams.get('manutencao') === '1' && !!preAsset;
  if (pedeManutencao) {
    el.insertAdjacentHTML('afterbegin', `<div class="es-meu-local mb-3"><i class="bi bi-tools"></i><span><b>Pedido de manutenção.</b> Escolha o problema e conte o que está acontecendo com o item. A TI busca o item no local, conserta e devolve; você acompanha em <b>Itens em manutenção</b>.</span></div>`);
  }

  let catMode = 'complex';
  let pickedSimple = null;
  let pickedImpact = null;
  let catsData = [];

  // ---------- requisição de materiais ----------
  // Ao escolher "Requisição de materiais", o passo 2 vira o catálogo: busca, filtro por tipo, grade (como o inventário)
  //   ou lista, e "Sugerir um item" para o que não estiver na lista (a ORCIM cadastra e o item entra no pedido).
  //   Dá para misturar tipos no mesmo pedido (ex.: toner + notebook).
  let ehMaterial = false;
  let ehManut = false;
  let materiais = null;
  const qtds = {};
  const sugestoes = []; // { name, quantity, tipo } — itens que não estavam na lista
  let filtroTipo = '';
  let vistaMat = 'grade';
  try { vistaMat = localStorage.getItem('nt_mat_vista') || 'grade'; } catch { /* padrão */ }
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const GRUPO_TIPO = { consumivel: 'g-cons', periferico: 'g-sem', equipamento: 'g-etq' };
  function textosPasso2() {
    document.getElementById('nt-step2-tit').textContent = ehMaterial ? 'Quais materiais você precisa?'
      : ehManut ? 'Qual equipamento e o que está acontecendo?' : 'O que está acontecendo?';
    document.getElementById('nt-desc').placeholder = ehMaterial ? 'Observações (opcional): modelo, cor, para quem é...'
      : ehManut ? 'Conte o que está acontecendo com o equipamento (ex.: tela quebrada, não liga, precisa de revisão).'
        : 'Conte com suas palavras: o que aconteceu, desde quando e o que você já tentou.';
  }
  async function modoMaterial(on) {
    ehMaterial = on;
    const boxM = document.getElementById('nt-mat-box');
    textosPasso2();
    boxM.style.display = on ? '' : 'none';
    if (!on) return;
    if (!materiais) {
      boxM.innerHTML = '<div class="text-muted small">Carregando materiais...</div>';
      try { materiais = await API.get('/materials'); } catch (e) { boxM.innerHTML = `<div class="text-danger small">${esc(e.message)}</div>`; return; }
    }
    if (!boxM.querySelector('#nt-mat-lista')) montarCatalogo(); else pintarMateriais();
    // requisição normalmente não para a operação: já marca "Requisição" (dá para trocar).
    // Marca sem "clicar" no cartão: o clique levava o foco (e a rolagem) para o passo 3.
    if (!pickedImpact) {
      const req = document.querySelector('#nt-impact-box .urg-card.u-req input[name="nt-impact"]');
      if (req) { req.checked = true; req.dispatchEvent(new Event('change', { bubbles: true })); }
    }
  }
  function montarCatalogo() {
    const boxM = document.getElementById('nt-mat-box');
    const conta = (t) => materiais.filter((m) => !t || m.tipo === t).length;
    boxM.innerHTML = `<div class="nt-cat-topo">
        <div class="nt-mat-busca"><i class="bi bi-search"></i><input class="form-control form-control-sm" id="nt-mat-q" placeholder="Buscar item (ex.: toner, mouse, notebook)" autocomplete="off"></div>
        <div class="seg nt-mat-vista" role="group" aria-label="Ver como"><button type="button" data-vista="grade" title="Ver em grade" aria-label="Ver em grade"><i class="bi bi-grid-3x3-gap-fill"></i></button><button type="button" data-vista="lista" title="Ver em lista" aria-label="Ver em lista"><i class="bi bi-list-ul"></i></button></div>
      </div>
      <div class="nt-mat-tipos" role="group" aria-label="Tipo de material">${[['', 'Todos', 'bi-grid'], ...Object.entries(MAT_TIPOS).map(([k, v]) => [k, v.plural, v.icone])]
        .map(([k, n, ic]) => `<button type="button" data-tipo="${k}"><i class="bi ${ic}"></i> ${n} <small>${conta(k)}</small></button>`).join('')}</div>
      <div id="nt-mat-lista"></div>
      <div class="nt-mat-sugerir"><span>Não encontrou o que precisa?</span>
        <button type="button" class="btn btn-sm btn-outline-primary" id="nt-sug-bt"><i class="bi bi-lightbulb"></i> Sugerir um item</button></div>
      <div class="nt-sug-form d-none" id="nt-sug-form">
        <input class="form-control form-control-sm" id="nt-sug-nome" maxlength="120" placeholder="Nome do item (ex.: suporte de monitor)">
        <select class="form-select form-select-sm" id="nt-sug-tipo" aria-label="Tipo"><option value="">Tipo (se souber)</option>${Object.entries(MAT_TIPOS).map(([k, v]) => `<option value="${k}">${v.nome}</option>`).join('')}</select>
        <input type="number" class="form-control form-control-sm" id="nt-sug-qtd" min="1" max="999" value="1" aria-label="Quantidade">
        <button type="button" class="btn btn-sm btn-primary" id="nt-sug-add">Adicionar</button>
        <small class="text-muted w-100">A ORCIM vê a sugestão, cadastra o item e ele entra no seu pedido. Você é avisado.</small>
      </div>
      <div class="nt-mat-resumo" id="nt-mat-resumo"></div>`;
    boxM.querySelector('#nt-mat-q').addEventListener('input', pintarMateriais);
    boxM.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => {
      vistaMat = b.dataset.vista; try { localStorage.setItem('nt_mat_vista', vistaMat); } catch { /* ok */ }
      pintarMateriais();
    }));
    boxM.querySelectorAll('[data-tipo]').forEach((b) => b.addEventListener('click', () => { filtroTipo = b.dataset.tipo; pintarMateriais(); }));
    boxM.querySelector('#nt-sug-bt').addEventListener('click', () => {
      const f = boxM.querySelector('#nt-sug-form');
      f.classList.toggle('d-none');
      if (!f.classList.contains('d-none')) { const n = boxM.querySelector('#nt-sug-nome'); if (!n.value) n.value = boxM.querySelector('#nt-mat-q').value.trim(); n.focus(); }
    });
    boxM.querySelector('#nt-sug-add').addEventListener('click', () => {
      const nome = boxM.querySelector('#nt-sug-nome').value.trim();
      if (!nome) { toast('Escreva o nome do item.', 'warning'); return; }
      if (sugestoes.length >= 10) { toast('No máximo 10 sugestões por pedido.', 'warning'); return; }
      sugestoes.push({ name: nome, tipo: boxM.querySelector('#nt-sug-tipo').value || null,
        quantity: Math.min(999, Math.max(1, parseInt(boxM.querySelector('#nt-sug-qtd').value, 10) || 1)) });
      boxM.querySelector('#nt-sug-nome').value = ''; boxM.querySelector('#nt-sug-qtd').value = '1';
      boxM.querySelector('#nt-sug-form').classList.add('d-none');
      pintarResumo();
    });
    // grade: clicar no item soma 1 (e os botões − e +); lista: só pelos botões
    const caixa = boxM.querySelector('#nt-mat-lista');
    caixa.addEventListener('click', (e) => {
      const card = e.target.closest('[data-mat]');
      if (!card) return;
      const bt = e.target.closest('[data-d]');
      if (!bt && vistaMat === 'lista') return;
      const id = card.dataset.mat;
      qtds[id] = Math.min(999, Math.max(0, (qtds[id] || 0) + (bt ? Number(bt.dataset.d) : 1)));
      pintarMateriais();
      caixa.querySelector(`[data-mat="${id}"]`)?.focus({ preventScroll: true });
    });
    caixa.addEventListener('keydown', (e) => {
      const card = e.target.closest('[data-mat]');
      if (card && !e.target.closest('[data-d]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); card.click(); }
    });
    pintarMateriais();
  }
  const iconeMat = (m) => matIcone(m);
  function pintarMateriais() {
    const boxM = document.getElementById('nt-mat-box');
    const lista = boxM.querySelector('#nt-mat-lista');
    if (!lista) return;
    boxM.querySelectorAll('[data-vista]').forEach((b) => b.classList.toggle('active', b.dataset.vista === vistaMat));
    boxM.querySelectorAll('[data-tipo]').forEach((b) => b.classList.toggle('on', b.dataset.tipo === filtroTipo));
    const texto = boxM.querySelector('#nt-mat-q').value.trim();
    const q = semAcento(texto);
    const ver = materiais.filter((m) => (!filtroTipo || m.tipo === filtroTipo) && (!q || semAcento(`${m.name} ${m.description || ''}`).includes(q)));
    if (!materiais.length) lista.innerHTML = '<div class="nt-mat-vazio">Nenhum material cadastrado ainda. Use "Sugerir um item".</div>';
    else if (!ver.length) lista.innerHTML = `<div class="nt-mat-vazio"><i class="bi bi-search"></i> Nada encontrado${texto ? ` para "<b>${esc(texto)}</b>"` : ''}. Sugira o item aqui embaixo.</div>`;
    else if (vistaMat === 'grade') {
      lista.innerHTML = `<div class="nt-mat-grade">${ver.map((m) => {
        const n = qtds[m.id] || 0;
        return `<div class="nt-mat-card ${GRUPO_TIPO[m.tipo] || 'g-sem'} ${n ? 'on' : ''}" data-mat="${m.id}" role="button" tabindex="0" aria-label="${esc(m.name)}${n ? `, ${n} no pedido` : ''}" title="${esc(m.description || m.name)}">
          <span class="nt-mat-ico">${matFotoUrl(m) ? `<img src="${matFotoUrl(m)}" alt="" loading="lazy">` : `<i class="bi ${iconeMat(m)}"></i>`}</span>
          <span class="nt-mat-nome">${esc(m.name)}</span>
          <small>${esc((MAT_TIPOS[m.tipo] || {}).nome || '')}${m.unit ? ` · ${esc(m.unit)}` : ''}</small>
          ${n ? `<b class="nt-mat-n">x${n}</b><span class="nt-mat-mm"><button type="button" data-d="-1" aria-label="Um a menos"><i class="bi bi-dash"></i></button><button type="button" data-d="1" aria-label="Um a mais"><i class="bi bi-plus"></i></button></span>` : ''}
        </div>`;
      }).join('')}</div>`;
    } else {
      lista.innerHTML = ver.map((m) => `
        <div class="nt-mat-row ${qtds[m.id] ? 'on' : ''}" data-mat="${m.id}">
          <span class="nt-mat-nome">${matFotoUrl(m) ? `<img class="nt-mat-mini" src="${matFotoUrl(m)}" alt="" loading="lazy">` : `<i class="bi ${iconeMat(m)} me-1"></i>`}${esc(m.name)}${m.unit ? ` <small class="text-muted">(${esc(m.unit)})</small>` : ''} ${matTipoTag(m.tipo)}</span>
          <span class="nt-mat-qtd">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-d="-1" aria-label="Menos ${esc(m.name)}"><i class="bi bi-dash-lg"></i></button>
            <b>${qtds[m.id] || 0}</b>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-d="1" aria-label="Mais ${esc(m.name)}"><i class="bi bi-plus-lg"></i></button>
          </span>
        </div>`).join('');
    }
    pintarResumo();
  }
  function pintarResumo() {
    const box = document.getElementById('nt-mat-resumo');
    if (!box || !materiais) return;
    const escolhidos = materiais.filter((m) => qtds[m.id] > 0);
    if (!escolhidos.length && !sugestoes.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<b><i class="bi bi-bag-check"></i> Seu pedido:</b>
      ${escolhidos.map((m) => `<span class="nt-res-it ${GRUPO_TIPO[m.tipo] || ''}">${qtds[m.id]}× ${esc(m.name)}<button type="button" data-tirar="${m.id}" aria-label="Tirar ${esc(m.name)}">×</button></span>`).join('')}
      ${sugestoes.map((s, i) => `<span class="nt-res-it sug">${s.quantity}× ${esc(s.name)} <em>sugestão</em><button type="button" data-tirar-sug="${i}" aria-label="Tirar ${esc(s.name)}">×</button></span>`).join('')}`;
    box.querySelectorAll('[data-tirar]').forEach((b) => b.addEventListener('click', () => { qtds[b.dataset.tirar] = 0; pintarMateriais(); }));
    box.querySelectorAll('[data-tirar-sug]').forEach((b) => b.addEventListener('click', () => { sugestoes.splice(Number(b.dataset.tirarSug), 1); pintarResumo(); }));
  }

  // ---------- solicitar manutenção ----------
  //   só equipamentos com etiqueta (periféricos e consumíveis não entram); vale o do local e o que está com a
  //   pessoa (ex.: o notebook de quem roda os postos). O chamado já abre a manutenção do equipamento.
  function modoManutencao(on) {
    ehManut = on;
    document.getElementById('nt-manut-box').classList.toggle('d-none', !on);
    textosPasso2();
    if (on) pintarManut();
  }
  function pintarManut() {
    if (!ehManut) return;
    const sel = document.getElementById('nt-manut-equip');
    const atual = sel.value || (preAsset ? String(preAsset) : '');
    const loc = document.getElementById('nt-location').value;
    const equips = ativosCache.filter((a) => Item.ehEquipamento(a) && !['ORDERED', 'DISPOSED', 'LOST'].includes(a.status));
    const opt = (a) => `<option value="${a.id}" ${a.manut_status ? 'disabled' : ''}>${esc(a.asset_tag ? `${a.asset_tag} · ` : '')}${esc(a.name)}${
      !a.location_id && a.responsible_name ? ` (com ${esc(a.responsible_name)})` : a.location_name && !(loc && String(a.location_id) === String(loc)) ? ` (${esc(a.location_name)})` : ''}${
      !a.asset_tag ? ' — sem etiqueta cadastrada' : ''}${a.manut_status ? ' — já está em manutenção' : ''}</option>`;
    const comigo = equips.filter((a) => String(a.responsible_user_id || '') === String(user.id));
    const aqui = equips.filter((a) => !comigo.includes(a) && loc && String(a.location_id) === String(loc));
    const comPessoas = equips.filter((a) => !comigo.includes(a) && !a.location_id && a.responsible_name);
    const outros = equips.filter((a) => !comigo.includes(a) && !aqui.includes(a) && !comPessoas.includes(a));
    sel.innerHTML = '<option value="">— escolha o equipamento —</option>'
      + (comigo.length ? `<optgroup label="Com você">${comigo.map(opt).join('')}</optgroup>` : '')
      + (aqui.length ? `<optgroup label="Neste local">${aqui.map(opt).join('')}</optgroup>` : '')
      + (comPessoas.length ? `<optgroup label="Com outras pessoas">${comPessoas.map(opt).join('')}</optgroup>` : '')
      + (outros.length ? `<optgroup label="${loc ? 'Outros locais' : 'Equipamentos'}">${outros.map(opt).join('')}</optgroup>` : '');
    if (atual && [...sel.options].some((o) => o.value === atual && !o.disabled)) sel.value = atual;
    document.getElementById('nt-manut-vazio').classList.toggle('d-none', equips.length > 0);
  }
  function escolherCategoria(id) {
    const box = document.getElementById('nt-cat-box');
    pickedSimple = String(id);
    box.querySelectorAll('.nt-simple').forEach((x) => {
      const on = x.dataset.id === pickedSimple;
      x.classList.toggle('btn-primary', on); x.classList.toggle('btn-outline-secondary', !on); x.setAttribute('aria-pressed', String(on));
    });
    const c = catsData.find((x) => String(x.id) === pickedSimple) || {};
    modoMaterial(!!c.is_material);
    modoManutencao(!!c.is_manutencao);
    atualizarEquip();
  }

  // ---------- data de necessidade (calendario aberto, obrigatorio) ----------
  // ---------- data de necessidade (opcional, escolha rápida) ----------
  // O calendário só abre (e só busca dados) se a pessoa quiser escolher um dia.
  // A contagem de chamados por dia só aparece para a equipe.
  const dIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const prazoTxt = document.getElementById('nt-prazo-txt');
  const calBox = document.getElementById('nt-cal');
  let calendario = null;
  let prazo = null; // 'AAAA-MM-DD' ou null (sem pressa / não informado)
  const mostrarPrazo = (escolha) => {
    document.querySelectorAll('[data-prazo]').forEach((b) => {
      const on = b.dataset.prazo === escolha;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on);
    });
    prazoTxt.innerHTML = prazo
      ? `<i class="bi bi-calendar-check text-success me-1"></i>Precisa até <b>${esc(new Date(prazo + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}</b>`
      : (escolha === 'sem' ? '<i class="bi bi-check2 me-1"></i>Sem data: a equipe atende pela urgência.' : '');
  };
  document.querySelectorAll('[data-prazo]').forEach((b) => b.addEventListener('click', () => {
    const d = new Date();
    const tipo = b.dataset.prazo;
    if (tipo === 'dia') {
      calBox.hidden = false;
      if (!calendario) {
        calendario = CalendarUI.picker(calBox, {
          atalhos: false,
          loadCounts: Roles.isStaff(user) ? (from, to) => API.get(`/tickets/calendar/load?from=${from}&to=${to}`) : undefined,
          onChange: (k) => { prazo = k; mostrarPrazo('dia'); },
        });
      }
      prazo = calendario.value || null;
      mostrarPrazo('dia');
      return;
    }
    calBox.hidden = true;
    if (tipo === 'hoje') prazo = dIso(d);
    else if (tipo === 'amanha') { d.setDate(d.getDate() + 1); prazo = dIso(d); }
    else if (tipo === 'semana') { d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7)); prazo = dIso(d); }
    else prazo = null;
    mostrarPrazo(tipo);
  }));
  const neededCal = { get value() { return prazo; } };

  // ---------- urgencia (cada opção na cor da sua urgência) ----------
  const URG_ICON = { 4: 'bi-sign-stop-fill', 3: 'bi-exclamation-triangle-fill', 2: 'bi-hourglass-split', 1: 'bi-clipboard-check' };
  // as urgências vêm do perfil de opções da empresa: recarrega quando a empresa muda
  async function loadImpacts(entityId) {
  try {
    pickedImpact = null;
    const levels = await API.get('/impact-levels' + (entityId ? `?entity_id=${encodeURIComponent(entityId)}` : ''));
    const box = document.getElementById('nt-impact-box');
    // do azul (Requisição) ao vermelho (Operação parada)
    box.innerHTML = levels.slice().sort((a, b) => a.priority - b.priority || a.sort_order - b.sort_order).map((l) => `
      <div class="col-6">
        <label class="choice-card urg-card ${URGENCY_TONE[l.priority] || 'u-req'} w-100 h-100 d-block" title="${esc(l.examples ? 'Ex.: ' + l.examples : '')}">
          <input class="visually-hidden" type="radio" name="nt-impact" value="${l.id}">
          <span class="urg-top"><i class="bi ${URG_ICON[l.priority] || 'bi-clipboard-check'} urg-ico"></i>
            <b class="urg-nome">${esc(l.name)}</b><i class="bi bi-check-circle-fill urg-ok"></i></span>
          <div class="small urg-desc">${esc(l.description || '')}</div>
        </label>
      </div>`).join('');
    box.querySelectorAll('input[name="nt-impact"]').forEach((r) => r.addEventListener('change', () => {
      pickedImpact = r.value;
      box.querySelectorAll('.choice-card').forEach((c) => c.classList.toggle('sel', c.contains(r) && r.checked));
    }));
  } catch (e) { showError(e); }
  }

  // ---------- dependentes da empresa ----------
  const currentEntity = () => (chooseEntity ? document.getElementById('nt-entity').value : String(user.entity_id || ''));
  const whereBox = document.getElementById('nt-where-box');
  const showWhere = () => { whereBox.style.display = ''; };
  document.getElementById('nt-where-edit').onclick = () => {
    whereBox.style.display = whereBox.style.display === 'none' ? '' : 'none';
  };
  // resumo "Empresa · Posto" mostrado no topo
  const updateWhere = () => {
    const entSel = document.getElementById('nt-entity');
    const entName = window.EMPRESA_UNICA ? '' : (chooseEntity ? (entSel.value ? entSel.selectedOptions[0].textContent : '') : (user.entity_name || ''));
    const locSel = document.getElementById('nt-location');
    const locName = !locSel.disabled && locSel.value ? locSel.selectedOptions[0].textContent : '';
    const txt = [entName, locName].filter(Boolean).join(' · ');
    document.getElementById('nt-where').textContent = txt || (window.EMPRESA_UNICA ? 'Escolha a localização' : 'Escolha a empresa e a localização');
    if ((!entName && !window.EMPRESA_UNICA) || (!locSel.disabled && !locSel.value)) showWhere();
  };
  document.getElementById('nt-location').addEventListener('change', updateWhere);
  document.getElementById('nt-location').addEventListener('change', (e) => gravarUltimoPosto(currentEntity(), e.target.value));

  async function loadCategories(entityId) {
    const box = document.getElementById('nt-cat-box');
    pickedSimple = null;
    if (!entityId) { box.innerHTML = '<div class="text-muted small">Escolha a empresa.</div>'; return; }
    try {
      const data = await API.get('/categories/for-entity/' + entityId);
      catMode = data.mode;
      if (data.mode === 'simple') {
        catsData = data.categories;
        // problemas para a TI resolver (cada um com a explicação embaixo) e, separado, os pedidos à TI:
        //   Requisição de materiais e Solicitar manutenção
        const exemplos = (c) => (c.examples ? `<small class="nt-cat-ex">Ex.: ${esc(c.examples.replace(/;\s*/g, ', '))}</small>` : '');
        const cartao = (c, extra = '') => `<button type="button" class="btn btn-outline-secondary nt-simple ${extra}" data-id="${c.id}" aria-pressed="false">
              <span class="nt-cat-ico">${esc(c.icon || '📌')}</span>
              <span class="nt-cat-tx"><span class="fw-semibold nt-cat-nome">${esc(c.name)}</span>
                ${c.description ? `<small class="nt-cat-desc">${esc(c.description)}</small>` : ''}${exemplos(c)}</span>
            </button>`;
        const problemas = data.categories.filter((c) => !c.is_material && !c.is_manutencao);
        const pedidos = data.categories.filter((c) => c.is_material || c.is_manutencao).sort((a, b) => Number(!!b.is_material) - Number(!!a.is_material));
        box.innerHTML = `<div class="nt-grupo-tit"><i class="bi bi-wrench-adjustable"></i> Algum problema? <small>escolha o mais parecido</small></div>
          <div class="nt-cat-grid">${problemas.map((c) => cartao(c)).join('')}</div>
          ${pedidos.length ? `<div class="nt-pedir"><div class="nt-grupo-tit"><i class="bi bi-bag-plus"></i> Ou faça um pedido à TI</div>
            <div class="nt-pedir-grid">${pedidos.map((c) => cartao(c, `nt-cat-pedido ${c.is_material ? 'nt-cat-mat' : 'nt-cat-manut'}`)).join('')}</div></div>` : ''}`;
        box.querySelectorAll('.nt-simple').forEach((b) => b.addEventListener('click', () => escolherCategoria(b.dataset.id)));
      } else {
        catsData = data.categories;
        box.innerHTML = `<select class="form-select" id="nt-cat">
            <option value="">— escolha a categoria —</option>${categoryOptions(data.categories)}
          </select>`;
        box.querySelector('#nt-cat').addEventListener('change', atualizarEquip);
      }
      atualizarEquip();
      if (pedeManutencao && catMode === 'simple') { const mc = catsData.find((c) => c.is_manutencao); if (mc) escolherCategoria(mc.id); }
    } catch (e) {
      box.innerHTML = `<div class="text-danger small">${esc(e.message)}</div>`;
    }
  }

  // Último posto escolhido (fica guardado neste navegador, por usuário): vem marcado no próximo chamado
  const CHAVE_POSTO = `ultimo_posto_${user.id}`;
  const lerUltimoPosto = () => { try { return JSON.parse(localStorage.getItem(CHAVE_POSTO) || 'null') || {}; } catch { return {}; } };
  const gravarUltimoPosto = (entityId, locationId) => {
    try { if (locationId) localStorage.setItem(CHAVE_POSTO, JSON.stringify({ entity_id: String(entityId || ''), location_id: String(locationId) })); } catch { /* sem armazenamento */ }
  };

  async function loadLocations(entityId) {
    const sel = document.getElementById('nt-location');
    if (!entityId) { sel.innerHTML = '<option value="">—</option>'; return; }
    try {
      const locs = (await API.get(`/locations?entity_id=${entityId}&active=true`));
      if (!locs.length) {
        sel.innerHTML = '<option value="">Esta empresa não tem localizações cadastradas</option>';
        sel.disabled = true;
        return;
      }
      sel.disabled = false;
      sel.innerHTML = '<option value="">— escolha —</option>' +
        locs.map((l) => `<option value="${l.id}">${esc(l.name)}${l.city ? ` — ${esc(l.city)}` : ''}</option>`).join('');
      const ultimo = lerUltimoPosto();
      if (ultimo.location_id && locs.some((l) => String(l.id) === ultimo.location_id)) {
        sel.value = ultimo.location_id; // o último posto que a pessoa escolheu
      } else if (user.location_id && locs.some((l) => String(l.id) === String(user.location_id))) {
        sel.value = String(user.location_id);
      } else if (locs.length === 1) {
        sel.value = String(locs[0].id);
      }
    } catch { sel.innerHTML = '<option value="">—</option>'; }
  }

  // Categoria de manutenção: pede qual equipamento (com "Não se aplica" e "Não encontrei a etiqueta")
  let ativosCache = [];
  function categoriaPedeEquipamento() {
    const id = catMode === 'simple' ? pickedSimple : document.getElementById('nt-cat')?.value;
    return !!((catsData || []).find((c) => String(c.id) === String(id)) || {}).requires_asset;
  }
  function atualizarEquip() {
    const box = document.getElementById('nt-equip-box');
    const pede = categoriaPedeEquipamento();
    box.classList.toggle('d-none', !pede);
    document.getElementById('nt-asset').closest('.col-12').classList.toggle('d-none', pede || ehManut);
    if (!pede) return;
    const sel = document.getElementById('nt-equip');
    const atual = sel.value;
    const loc = document.getElementById('nt-location').value;
    const opt = (a) => `<option value="${a.id}">${esc(a.asset_tag ? `${a.asset_tag} · ` : '')}${esc(a.name)}${a.location_name && !loc ? ` (${esc(a.location_name)})` : ''}</option>`;
    const aqui = ativosCache.filter((a) => loc && String(a.location_id) === String(loc));
    const outros = ativosCache.filter((a) => !(loc && String(a.location_id) === String(loc)));
    sel.innerHTML = '<option value="">— escolha o equipamento —</option>'
      + (aqui.length ? `<optgroup label="Neste local">${aqui.map(opt).join('')}</optgroup>` : '')
      + (outros.length ? `<optgroup label="${loc ? 'Outros locais' : 'Equipamentos'}">${outros.map(opt).join('')}</optgroup>` : '')
      + '<optgroup label="Sem etiqueta"><option value="nao_aplica">Não se aplica (item sem etiqueta, ex.: mouse, teclado)</option>'
      + '<option value="nao_encontrei">Não encontrei a etiqueta (a TI marca depois)</option></optgroup>';
    // mantém o que a pessoa já escolheu; se ainda não escolheu, vem o item que abriu esta tela (ficha do item / Pedir manutenção)
    if (atual && [...sel.options].some((o) => o.value === atual)) sel.value = atual;
    else if (preAsset && [...sel.options].some((o) => o.value === String(preAsset))) sel.value = String(preAsset);
  }
  document.getElementById('nt-location').addEventListener('change', atualizarEquip);
  document.getElementById('nt-location').addEventListener('change', () => pintarManut());

  async function loadAssets(entityId) {
    const sel = document.getElementById('nt-asset');
    if (!entityId) { sel.innerHTML = '<option value="">— nenhum / não sei —</option>'; ativosCache = []; return; }
    try {
      const assets = await API.get('/inventory/assets?entity_id=' + entityId);
      ativosCache = assets.filter((a) => !['DISPOSED', 'LOST'].includes(a.status));
      atualizarEquip();
      pintarManut();
      sel.innerHTML = '<option value="">— nenhum / não sei —</option>' + assets.map((a) =>
        `<option value="${a.id}">${esc(a.name)} ${a.asset_tag ? `(${esc(a.asset_tag)})` : ''}</option>`).join('');
      if (preAsset) sel.value = String(preAsset);
    } catch { sel.innerHTML = '<option value="">— nenhum / não sei —</option>'; }
  }

  const onEntity = async () => {
    const id = currentEntity();
    await Promise.all([loadCategories(id), loadImpacts(id), loadLocations(id), loadAssets(id)]);
    updateWhere();
  };

  if (chooseEntity) {
    try {
      const ents = await API.get('/entities');
      const list = ents.filter((e) => e.active && (Roles.isStaff(user) || myEntities.includes(String(e.id))));
      const sel = document.getElementById('nt-entity');
      sel.innerHTML = '<option value="">— escolha a empresa —</option>' +
        list.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
      // empresa: a do link; senão a do último posto escolhido; senão a da pessoa
      const entToUse = preEntity || lerUltimoPosto().entity_id || String(user.entity_id || '');
      if (entToUse && list.some((e) => String(e.id) === entToUse)) sel.value = entToUse;
      if (list.length === 1) { sel.value = String(list[0].id); sel.closest('.col-md-6').classList.add('multi-empresa'); }
      sel.addEventListener('change', onEntity);
    } catch {}
  }
  await onEntity();

  // ---------- anexos ----------
  const picked = [];
  const fileList = document.getElementById('nt-file-list');
  const renderFiles = () => {
    if (!picked.length) { fileList.style.display = 'none'; fileList.innerHTML = ''; return; }
    fileList.style.display = '';
    fileList.innerHTML = picked.map((f, i) => `
      <li class="list-group-item small d-flex justify-content-between align-items-center py-1">
        <span class="text-truncate" style="max-width:80%"><i class="bi bi-paperclip me-1"></i>${esc(f.name)}</span>
        <span class="d-flex align-items-center gap-2">
          <span class="text-muted">${(f.size / 1024 / 1024).toFixed(1)} MB</span>
          <button type="button" class="btn btn-sm btn-link p-0 text-danger nt-rm-file" data-i="${i}"><i class="bi bi-x-lg"></i></button>
        </span>
      </li>`).join('');
    fileList.querySelectorAll('.nt-rm-file').forEach((b) => b.addEventListener('click', () => {
      picked.splice(parseInt(b.dataset.i, 10), 1);
      renderFiles();
    }));
  };
  const addFiles = (fileListLike) => {
    for (const f of filtrarAnexos(fileListLike)) {
      if (f.size > 15 * 1024 * 1024) { toast(`${f.name}: maior que 15MB`, 'warning'); continue; }
      if (picked.length >= 10) { toast('Máximo de 10 anexos', 'warning'); break; }
      if (!picked.some((p) => p.name === f.name && p.size === f.size)) picked.push(f);
    }
    renderFiles();
  };
  document.getElementById('nt-pick-files').onclick = () => document.getElementById('nt-files').click();
  document.getElementById('nt-pick-photo').onclick = () => document.getElementById('nt-photo').click();
  document.getElementById('nt-files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  document.getElementById('nt-photo').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };

  // ---------- envio ----------
  document.getElementById('btn-submit').onclick = async () => {
    const entityId = currentEntity();
    const title = document.getElementById('nt-title').value.trim();
    const desc = document.getElementById('nt-desc').value.trim();
    // Erros ficam escritos em vermelho no próprio passo (não somem sozinhos)
    const limparErros = () => {
      document.querySelectorAll('.nt-erro').forEach((x) => x.remove());
      document.querySelectorAll('.nt-tem-erro').forEach((x) => x.classList.remove('nt-tem-erro'));
    };
    const erroNo = (box, msg) => {
      limparErros();
      if (!box) { toast(msg, 'danger'); return; }
      box.classList.add('nt-tem-erro');
      const aviso = document.createElement('div');
      aviso.className = 'nt-erro';
      aviso.setAttribute('role', 'alert');
      aviso.innerHTML = `<i class="bi bi-exclamation-circle-fill me-1"></i>${esc(msg)}`;
      box.appendChild(aviso);
      const sair = () => { aviso.remove(); box.classList.remove('nt-tem-erro'); };
      ['input', 'change', 'click'].forEach((ev) => box.addEventListener(ev, (e) => { if (!aviso.contains(e.target)) sair(); }, { once: true }));
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const foco = box.querySelector('textarea, select:not([disabled]), input:not([type="hidden"]):not([hidden]):not(.visually-hidden), button');
      foco?.focus({ preventScroll: true });
    };
    limparErros();
    document.getElementById('nt-erro-envio').innerHTML = '';
    const localBox = document.querySelector('.nt-local');
    const needWhere = () => { showWhere(); erroNo(localBox, window.EMPRESA_UNICA ? 'Escolha a localização do chamado.' : 'Escolha a empresa e a localização do chamado.'); };
    const catSel = document.getElementById('nt-cat');
    const locSel = document.getElementById('nt-location');
    if (chooseEntity && !entityId) { needWhere(); return; }
    if (!locSel.disabled && !locSel.value) { needWhere(); return; }
    if (catMode === 'simple' ? !pickedSimple : !(catSel && catSel.value)) { erroNo(document.getElementById('nt-step-1'), 'Escolha o que você precisa.'); return; }
    const itens = Object.entries(qtds).filter(([, q]) => q > 0).map(([id, q]) => ({ material_id: Number(id), quantity: q }));
    if (ehMaterial && !itens.length && !sugestoes.length) { erroNo(document.getElementById('nt-step-2'), 'Escolha pelo menos um material (ou sugira um item).'); return; }
    const manutSel = document.getElementById('nt-manut-equip');
    if (ehManut && !manutSel.value) { erroNo(document.getElementById('nt-manut-box'), 'Escolha qual equipamento precisa de manutenção.'); return; }
    if (!ehMaterial && !desc) { erroNo(document.getElementById('nt-step-2'), ehManut ? 'Conte o que está acontecendo com o equipamento.' : 'Conte o que está acontecendo.'); return; }
    if (!pickedImpact) { erroNo(document.getElementById('nt-step-3'), 'Diga se isso está afetando a operação.'); return; }
    const pedeEquip = categoriaPedeEquipamento();
    const equipSel = document.getElementById('nt-equip');
    if (pedeEquip && !equipSel.value) { erroNo(document.getElementById('nt-equip-box'), 'Escolha qual é o equipamento (ou "Não se aplica" / "Não encontrei a etiqueta").'); return; }

    const payload = {
      title,
      description: desc,
      impact_id: parseInt(pickedImpact, 10),
    };
    if (neededCal.value) payload.needed_by = neededCal.value;
    if (ehMaterial) payload.materials = itens;
    if (ehMaterial && sugestoes.length) payload.sugestoes = sugestoes;
    if (catMode === 'simple') payload.simple_category_id = parseInt(pickedSimple, 10);
    else payload.category_id = parseInt(catSel.value, 10);
    if (chooseEntity) payload.entity_id = parseInt(entityId, 10);
    if (locSel.value) payload.location_id = parseInt(locSel.value, 10);
    const assetSel = document.getElementById('nt-asset');
    if (ehManut) payload.asset_id = parseInt(manutSel.value, 10);
    else if (pedeEquip) {
      if (['nao_aplica', 'nao_encontrei'].includes(equipSel.value)) payload.asset_escolha = equipSel.value;
      else payload.asset_id = parseInt(equipSel.value, 10);
    } else if (assetSel && assetSel.value) payload.asset_id = parseInt(assetSel.value, 10);

    const btn = document.getElementById('btn-submit');
    btn.disabled = true;
    try {
      const t = await API.post('/tickets', payload);
      gravarUltimoPosto(entityId, locSel.value);
      if (picked.length) {
        const fd = new FormData();
        picked.forEach((f) => fd.append('files', f));
        try { await API.post(`/tickets/${t.id}/attachments`, fd, true); }
        catch (e2) { toast('Chamado aberto, mas falhou o anexo: ' + (e2.message || ''), 'warning'); }
      }
      const manutOk = !!t.manutencao_id;
      el.innerHTML = `
        <div class="row justify-content-center"><div class="col-lg-7">
          <div class="card panel-card text-center"><div class="card-body py-5">
            <i class="bi bi-check-circle text-success" style="font-size:3rem"></i>
            <h4 class="mt-2">Chamado ${esc(t.number)} aberto!</h4>
            <p class="text-muted mb-1">Status: <b>${esc(LABELS.status[t.status] || '')}</b></p>
            <p class="text-muted">A equipe vai analisar e informar a previsão de atendimento.
              Você recebe um aviso a cada novidade.</p>
            ${manutOk ? '<p class="mb-3"><span class="mt-tag mt-pedida"><i class="bi bi-tools"></i>Manutenção pedida</span> Acompanhe o conserto do item em <a href="#/manutencao">Itens em manutenção</a>.</p>' : ''}
            <div class="d-flex flex-wrap gap-2 justify-content-center">
              <a class="btn btn-primary" href="#/tickets/${t.id}"><i class="bi bi-eye me-1"></i> Acompanhar chamado</a>
              <button type="button" class="btn btn-outline-primary" id="nt-outro"><i class="bi bi-plus-lg me-1"></i> Abrir outro chamado</button>
            </div>
          </div></div>
        </div></div>`;
      document.getElementById('nt-outro').onclick = () => Views.newTicket(el);
    } catch (e) {
      // erro do servidor: fica escrito acima do botão de enviar
      const caixa = document.getElementById('nt-erro-envio');
      caixa.innerHTML = `<div class="nt-erro mb-2" role="alert"><i class="bi bi-exclamation-circle-fill me-1"></i>${esc(e.message || 'Não foi possível enviar o chamado.')}</div>`;
      caixa.scrollIntoView({ behavior: 'smooth', block: 'center' });
      btn.disabled = false;
    }
  };
};
