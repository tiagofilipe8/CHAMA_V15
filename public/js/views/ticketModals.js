// ---------------------------------------------------------------
// TicketModals — janelas de "Atribuir técnico" e "Resolver chamado"
// Usadas na tela do chamado e no quadro (ao arrastar um cartão),
// sem precisar abrir o chamado.
//   TicketModals.assign(t, { onDone, onCancel })
//   TicketModals.resolve(t, { onDone, onCancel })
// ---------------------------------------------------------------
const TicketModals = (() => {
  // Cria o modal, mostra e remove do DOM ao fechar
  function open(html, wire, { onDone, onCancel } = {}) {
    const wrap = document.createElement('div');
    wrap.innerHTML = html.trim();
    const node = wrap.firstChild;
    document.body.appendChild(node);
    const modal = new bootstrap.Modal(node);
    let done = false;
    const finish = (result) => { done = true; modal.hide(); if (onDone) onDone(result); };
    node.addEventListener('hidden.bs.modal', () => {
      node.remove();
      if (!done && onCancel) onCancel();
    });
    wire(node, finish);
    modal.show();
    return node;
  }

  // ---------------- Atribuir tecnico ----------------
  // Atribuir técnico: cada pessoa (Técnicos e Administrador Mestre) aparece com a carga dela —
  // chamados em aberto por urgência e o que está atendendo agora — para escolher quem pega.
  function assign(t, opts = {}) {
    const eu = API.user || {};
    const html = `<div class="modal fade" tabindex="-1">
      <div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6><i class="bi bi-person-gear me-1"></i> Quem fica com o chamado · ${esc(t.number)}</h6>
          <button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="small text-muted mb-2">${esc(t.title || '')}</div>
          <div class="at-lista" data-f="lista"><div class="text-muted small">Carregando...</div></div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
          <button class="btn btn-primary" data-f="save" disabled>Salvar</button>
        </div>
      </div></div></div>`;
    return open(html, (m, finish) => {
      const lista = m.querySelector('[data-f="lista"]');
      const btn = m.querySelector('[data-f="save"]');
      const atual = String(t.assigned_user_id || '');
      let escolhido = atual;
      const TOM = { 4: 'u-stop', 3: 'u-soon', 2: 'u-slow', 1: 'u-req' };
      const pill = (p, n) => (n ? `<span class="dp-pill ${TOM[p]}" title="${n} · ${esc(LABELS.priority[p] || '')}">${n}</span>` : '');
      const pintar = (pessoas) => {
        lista.innerHTML = pessoas.map((u) => `
          <label class="at-op ${String(u.id) === escolhido ? 'sel' : ''}">
            <input type="radio" name="at-tec" value="${u.id}" ${String(u.id) === escolhido ? 'checked' : ''}>
            <span class="dp-avatar">${esc((u.name || '?').trim().charAt(0).toUpperCase())}</span>
            <span class="at-op-tx">
              <b>${esc(u.name)}${String(u.id) === String(eu.id) ? ' <span class="tg tg-teal">você</span>' : ''}${String(u.id) === atual ? ' <span class="tg tg-gray">atual</span>' : ''}</b>
              <small>${u.role === 'admin' ? 'Administrador Mestre' : u.role === 'moderator' ? 'Moderador' : 'Técnico'} · ${u.total ? `${u.total} chamado(s) em aberto` : 'sem chamados'}${u.atendendo ? ` · <span class="dp-ativo"><i class="dp-pulso"></i>atendendo #${u.atendendo.id}</span>` : ''}</small>
            </span>
            <span class="dp-pills">${pill(1, u.p1)}${pill(2, u.p2)}${pill(3, u.p3)}${pill(4, u.p4)}</span>
          </label>`).join('')
          + (atual ? `<label class="at-op at-op-nenhum ${escolhido === '' ? 'sel' : ''}"><input type="radio" name="at-tec" value="" ${escolhido === '' ? 'checked' : ''}>
              <i class="bi bi-person-dash"></i><span class="at-op-tx"><b>Ninguém</b><small>Tira o técnico do chamado</small></span></label>` : '');
        lista.querySelectorAll('input[name="at-tec"]').forEach((r) => r.addEventListener('change', () => {
          escolhido = r.value;
          lista.querySelectorAll('.at-op').forEach((op) => op.classList.toggle('sel', op.contains(r)));
          btn.disabled = escolhido === atual;
        }));
      };
      API.get(`/tickets/${t.id}/tecnicos`).then(pintar)
        .catch((e) => { lista.innerHTML = `<div class="text-danger small">${esc(e.message || 'Não foi possível carregar.')}</div>`; });
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await API.post(`/tickets/${t.id}/assign`, { user_id: escolhido || null });
          const nome = lista.querySelector('input[name="at-tec"]:checked')?.closest('.at-op')?.querySelector('b')?.childNodes[0]?.textContent || '';
          toast(escolhido ? `${t.number} agora está com ${nome.trim()}.` : 'Técnico tirado do chamado.', 'success');
          finish(true);
        } catch (e) { btn.disabled = false; showError(e); }
      });
    }, opts);
  }

  // ---------------- Resolver (formulario de encerramento) ----------------
  const EMPRESA_PADRAO_WHATSAPP = 'WhatsApp - não identificado';
  function resolve(t, opts = {}) {
    // opts.toStatus: 5 = Resolvido (padrão) ou 6 = Fechado. Os dois passam por este formulário.
    const paraStatus = opts.toStatus === 6 ? 6 : 5;
    const verbo = paraStatus === 6 ? 'Fechar' : 'Resolver';
    // Chamado do WhatsApp ainda na empresa padrao: atribuir empresa e obrigatorio.
    const precisaEmpresa = !!t.via_whatsapp
      && String(t.entity_name || '').trim() === EMPRESA_PADRAO_WHATSAPP;
    const html = `<div class="modal fade" tabindex="-1">
      <div class="modal-dialog rs-dialog modal-dialog-scrollable"><div class="modal-content">
        <div class="modal-header rs-cab">
          <div class="rs-cab-tx">
            <h5 class="modal-title"><i class="bi bi-check2-circle" aria-hidden="true"></i> ${verbo} chamado ${ingresso(t.number)}</h5>
            <div class="rs-cab-sub">${esc(t.title || '')}</div>
          </div>
          <button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body rs-corpo">
          <div class="rs-passos" data-f="passos"><span class="on" data-p="1"><b>1</b> Ocorrência</span><i class="bi bi-chevron-right" aria-hidden="true"></i><span data-p="2"><b>2</b> Avaliação do usuário</span></div>
          <div data-f="passo1">
          ${precisaEmpresa ? `
          <div class="alert alert-warning mb-3" data-f="empresa-box">
            <div class="d-flex justify-content-between align-items-start gap-2 flex-wrap">
              <div><i class="bi bi-building-add me-1"></i><b>Empresa obrigatória</b>
                <div class="small">Este chamado veio pelo WhatsApp e ainda está em “${esc(EMPRESA_PADRAO_WHATSAPP)}”.
                  Atribua a empresa antes de resolver.</div>
              </div>
              <button type="button" class="btn btn-outline-primary btn-sm text-nowrap" data-f="toggle-empresa">
                <i class="bi bi-building-add"></i> Atribuir empresa</button>
            </div>
            <div class="mt-2 d-none" data-f="empresa-panel">
              <label class="form-label small">Empresa existente <span class="text-danger">*</span></label>
              <select class="form-select form-select-sm" data-f="empresa"><option value="">Carregando...</option></select>
              <div class="form-text">${Inv.ligado() ? 'Localização e equipamento só permanecem se também pertencerem' : 'A localização só permanece se também pertencer'} à empresa escolhida.</div>
              <button type="button" class="btn btn-primary btn-sm mt-2" data-f="salvar-empresa">Atribuir</button>
            </div>
          </div>` : ''}
          <p class="rs-oc-intro"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i> Ao fechar, fica registrada a <b>ocorrência</b> do chamado (menu Ocorrências).</p>
          <div class="rs-oc-existente d-none" data-f="oc-existente"></div>
          <section class="rs-sec">
            <h6 class="rs-sec-tit">O que causou? <span class="text-danger">*</span></h6>
            <select class="visually-hidden rs-causa-sel" data-f="cause" tabindex="-1" aria-hidden="true"><option value="">Carregando...</option></select>
            <div class="rs-causas" data-f="cause-chips" role="radiogroup" aria-label="O que causou?"><span class="text-muted small">Carregando...</span></div>
            <div class="form-text" data-f="cause-help"></div>
            <div class="invalid-feedback" data-f="cause-err">Escolha a causa. Se não havia problema, use “Sem problema” ou “Aberto por engano”.</div>
            <div class="rs-oc-pessoa d-none" data-f="pessoa-box"><label class="form-label" for="rs-pessoa"><i class="bi bi-person-exclamation" aria-hidden="true"></i> Quem causou? <span class="rs-opc">opcional</span></label>
              <div class="row g-2">
                <div class="col-sm-7"><input class="form-control" id="rs-pessoa" data-f="pessoa" maxlength="120" placeholder="Nome de quem fez"></div>
                <div class="col-sm-5"><input class="form-control" data-f="cargo" maxlength="80" list="rs-cargos" placeholder="Cargo (opcional)" aria-label="Cargo de quem causou">
                  <datalist id="rs-cargos">${['Gerente', 'Subgerente', 'Supervisor', 'Caixa', 'Frentista', 'Atendente', 'Vendedor', 'Cozinha', 'Administrativo', 'Financeiro', 'Terceirizado', 'Cliente'].map((c) => `<option value="${c}"></option>`).join('')}</datalist></div>
              </div>
              <div class="rs-oc-atalhos" data-f="pessoa-atalhos"></div>
              <div class="invalid-feedback d-block d-none" data-f="pessoa-err">Diga quem causou. Se não souber, escreva “não identificado”.</div>
              <div class="form-text"><i class="ic-equipe me-1" aria-hidden="true"></i>Só a equipe da ORCIM vê quem causou.</div></div>
            <div class="alert alert-info small py-2 mt-2 mb-0 d-none" data-f="neutro-info"><i class="bi bi-info-circle me-1"></i>
              Chamado sem problema: só a causa é obrigatória. O resto é opcional.</div>
          </section>
          <section class="rs-sec">
            <h6 class="rs-sec-tit">Atrapalhou a operação? <span class="text-danger">*</span></h6>
            <div data-f="grav-box">${termometroGravidadeHtml(`rs-grav-${t.id}`, Number(t.priority) >= 4 ? 'parou' : Number(t.priority) >= 2 ? 'prejudicou' : 'nenhuma')}</div>
            <div class="form-text">Já vem marcado pela urgência do chamado. Ajuste se foi diferente.</div>
          </section>
          <section class="rs-sec">
            <h6 class="rs-sec-tit">O que aconteceu e o que foi feito? <span class="rs-opc">opcional</span></h6>
            <textarea class="form-control" data-f="notes" rows="3" placeholder="Ex.: O cabo de rede estava solto atrás do computador. Reconectei e testei a internet."></textarea>
            <div class="form-text"><i class="bi bi-eye me-1" aria-hidden="true"></i>O solicitante vê este texto.</div>
          </section>
          <section class="rs-sec ${t.pede_equipamento ? '' : 'd-none'}" data-f="action-box">
            <h6 class="rs-sec-tit">O que aconteceu com o equipamento? <span class="text-danger" data-obrig>*</span></h6>
            <select class="form-select" data-f="action">
              <option value="">— escolha —</option>
              ${Object.entries(LABELS.equipmentAction).map(([k, v]) => `<option value="${k}" ${!t.pede_equipamento && k === 'no_equipment' ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
            <div class="invalid-feedback">Escolha uma opção.</div>
            ${t.asset_id ? `<div class="form-text">Fica registrado também no histórico de manutenção de <b>${esc(t.asset_name || 'equipamento')}</b>.</div>` : ''}
          </section>
          </div>
          <div data-f="passo2" class="d-none rs-passo2">
          <div class="mb-2"><div class="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-1">
              <label class="form-label mb-0">Como foi o atendimento com <b>${esc(t.requester_name || 'o usuário')}</b> neste chamado? <span class="text-danger" data-obrig>*</span></label>
              <button type="button" class="btn btn-sm btn-outline-success" data-f="marcar-tudo"><i class="bi bi-check2-all"></i> Marcar tudo</button></div>
            <div class="form-text mt-0 mb-2">Cada item marcado vale 1 estrela. Passe o mouse no item para ver quando marcar. <i class="bi bi-magic"></i> = o sistema já marcou pelo que aconteceu no chamado; confira.</div>
            <div class="ck-lista" data-f="ck"><div class="text-muted small">Carregando...</div></div>
            <div class="ck-total" data-f="ck-total"></div>
            <input class="form-control form-control-sm mt-2" data-f="rating-comment" maxlength="300" placeholder="Comentário sobre o usuário (opcional)">
            <div class="form-text"><i class="ic-equipe me-1" aria-hidden="true"></i>A causa e a nota só são vistas pela equipe — o usuário não vê.</div>
          </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" data-bs-dismiss="modal" data-f="cancelar">Cancelar</button>
          <button class="btn btn-outline-secondary d-none" data-f="voltar"><i class="bi bi-arrow-left"></i> Voltar</button>
          <button class="btn btn-outline-success d-none" data-f="save"><i class="bi bi-check2-circle"></i> ${verbo}</button>
          <button class="btn btn-primary" data-f="proximo">Próximo: avaliar o usuário <i class="bi bi-arrow-right"></i></button>
        </div>
      </div></div></div>`;
    return open(html, (m, finish) => {
      const f = (k) => m.querySelector(`[data-f="${k}"]`);
      // Checklist da nota: cada "sim" = 1 estrela. O sistema pré-marca o que dá para saber pelo chamado.
      const NOMES_NOTA = ['muito ruim', 'ruim', 'regular', 'bom', 'muito bom', 'excelente'];
      let checklistTocado = false;
      const nota = () => f('ck').querySelectorAll('input[data-k]:checked').length;
      const pintarTotal = () => {
        const n = nota();
        f('ck-total').innerHTML = `${[1, 2, 3, 4, 5].map((i) => `<i class="bi ${i <= n ? 'bi-star-fill' : 'bi-star'}"></i>`).join('')} <b>${n} estrela${n === 1 ? '' : 's'}</b> · ${NOMES_NOTA[n]}`;
      };
      API.get(`/tickets/${t.id}/avaliacao-sugestoes`).then(({ criterios, sugestoes }) => {
        f('ck').innerHTML = criterios.map((c) => {
          const s = sugestoes[c.key] || {};
          // sem sugestão: "seguiu as orientações" e "não foi mau uso" começam marcados (o normal é dar certo)
          const marcado = s.valor === null || s.valor === undefined ? ['orientacoes', 'sem_mau_uso'].includes(c.key) : s.valor;
          return `<label class="ck-it ${marcado ? 'on' : ''}" data-dica-rica>
            <input type="checkbox" data-k="${c.key}" ${marcado ? 'checked' : ''}>
            <span class="ck-tx"><b>${esc(c.label)}</b>${s.motivo ? `<small class="ck-auto ${s.valor ? 'sim' : 'nao'}"><i class="bi bi-magic"></i> ${esc(s.motivo)}</small>` : ''}</span>
            <i class="bi bi-info-circle ck-i"></i>
            <span class="ck-dica"><b><i class="bi bi-check-lg"></i> Marque se:</b> ${esc(c.sim)}<br><b><i class="bi bi-x-lg"></i> Não marque se:</b> ${esc(c.nao)}</span>
          </label>`;
        }).join('');
        f('ck').querySelectorAll('input[data-k]').forEach((i) => i.addEventListener('change', () => {
          checklistTocado = true;
          i.closest('.ck-it').classList.toggle('on', i.checked);
          pintarTotal();
        }));
        pintarTotal();
      }).catch((e) => { f('ck').innerHTML = `<div class="text-danger small">${esc(e.message || 'Não foi possível carregar o checklist.')}</div>`; });

      const causeSel = f('cause');
      causeSel.addEventListener('change', () => CausasChips.pintar(f('cause-chips'), causeSel));
      ligarTermometroGravidade(f('grav-box').querySelector('.grav-termo'));
      // (21/12/2026) a gravidade acompanha a causa enquanto o técnico não mexer no termômetro:
      //   sem problema e pedido = não atrapalhou; as outras = pela urgência do chamado
      let gravTocada = false;
      ['pointerdown', 'keydown'].forEach((ev) => f('grav-box').addEventListener(ev, () => { gravTocada = true; }));
      const gravPadrao = Number(t.priority) >= 4 ? 'parou' : Number(t.priority) >= 2 ? 'prejudicou' : 'nenhuma';
      causeSel.addEventListener('change', () => {
        if (gravTocada) return;
        const g = causeSel.selectedOptions[0]?.dataset.grupo;
        const alvo = ['sem_problema', 'pedido'].includes(g) ? 'nenhuma' : gravPadrao;
        const r = m.querySelector(`input[name="rs-grav-${t.id}"][value="${alvo}"]`);
        if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      // causas do perfil de opções da empresa do chamado
      const carregarCausas = () => API.get(`/resolution-causes?entity_id=${encodeURIComponent(t.entity_id || '')}`).then((causes) => {
        causeSel.innerHTML = '<option value="">— escolha —</option>' +
          causes.map((c) => `<option value="${c.id}" data-help="${esc(c.description || '')}" ${c.neutral ? 'data-neutral="1"' : ''} ${c.envolve_pessoa ? 'data-pessoa="1"' : ''} data-grupo="${grupoDaCausa(c)}">${esc(c.name)}</option>`).join('');
        if (causaDaOc) { causeSel.value = String(causaDaOc); f('cause-help').textContent = causeSel.selectedOptions[0]?.dataset.help || ''; }
        if (!causaDaOc) f('cause-help').textContent = '';
        CausasChips.desenhar(f('cause-chips'), causeSel, causes);
        // (21/12/2026) pedido de materiais: já vem marcado "Pedido de material ou equipamento" (dá para trocar)
        if (!causeSel.value && t.categoria_material) {
          const p = causes.find((c) => grupoDaCausa(c) === 'pedido' && /pedido|material/i.test(c.name));
          if (p) { causeSel.value = String(p.id); causeSel.dispatchEvent(new Event('change', { bubbles: true })); }
        }
        atualizarNeutro();
      }).catch(() => {});
      carregarCausas();
      const ehNeutra = () => causeSel.selectedOptions[0]?.dataset.neutral === '1';
      const ehDePessoa = () => causeSel.selectedOptions[0]?.dataset.pessoa === '1';
      // quem abriu o chamado (menos quando foi a própria pessoa da ORCIM que está fechando)
      const atalhos = [...new Set([t.contato_nome, t.requester_name].filter((x) => x && String(x).trim() && String(x).trim() !== String((API.user || {}).name || '').trim()))];
      f('pessoa-atalhos').innerHTML = [...atalhos.map((n) => ({ n, rot: `${n} (quem abriu)` })), { n: 'não identificado', rot: 'Não identificado' }]
        .map((a) => `<button type="button" class="btn btn-sm btn-outline-secondary" data-nome="${esc(a.n)}">${esc(a.rot)}</button>`).join('');
      f('pessoa-atalhos').querySelectorAll('[data-nome]').forEach((b) => b.addEventListener('click', () => { f('pessoa').value = b.dataset.nome; f('pessoa').classList.remove('is-invalid'); f('pessoa-err').classList.add('d-none'); f('pessoa').focus(); }));
      f('pessoa').addEventListener('input', () => { f('pessoa').classList.remove('is-invalid'); f('pessoa-err').classList.add('d-none'); });
      const pintarPessoa = () => f('pessoa-box').classList.toggle('d-none', !ehDePessoa());
      const gravidade = () => (m.querySelector(`input[name="rs-grav-${t.id}"]:checked`) || {}).value || null;
      // a ocorrência que já está ligada ao chamado (registrada pelo menu): o fechamento atualiza essa
      let causaDaOc = null;
      API.get(`/ocorrencias?ticket_id=${encodeURIComponent(t.id)}`).then((os) => {
        const o = os && os[0]; if (!o) return;
        f('oc-existente').classList.remove('d-none');
        f('oc-existente').innerHTML = `<i class="bi bi-link-45deg me-1"></i>Este chamado já tem a ocorrência <b>OC-${o.id}</b>${o.criado_por_nome ? ` (registrada por ${esc(o.criado_por_nome)})` : ''}. Ela vai ser atualizada com o que você preencher aqui.`;
        if (o.pessoa_nome && !f('pessoa').value) f('pessoa').value = o.pessoa_nome;
        if (o.pessoa_cargo && !f('cargo').value) f('cargo').value = o.pessoa_cargo;
        const g = m.querySelector(`input[name="rs-grav-${t.id}"][value="${o.gravidade}"]`); if (g) { gravTocada = true; g.checked = true; g.dispatchEvent(new Event('change', { bubbles: true })); }
        if (o.causa_id && !causeSel.value) { causaDaOc = o.causa_id; if (causeSel.querySelector(`option[value="${o.causa_id}"]`)) { causeSel.value = String(o.causa_id); causeSel.dispatchEvent(new Event('change')); } }
      }).catch(() => { /* sem ocorrência ligada (ou sem permissão): segue normal */ });
      function atualizarNeutro() {
        pintarPessoa();
        const n = ehNeutra();
        f('neutro-info').classList.toggle('d-none', !n);
        m.querySelectorAll('[data-obrig]').forEach((x) => { x.textContent = n ? '(opcional)' : '*'; x.className = n ? 'text-muted small' : 'text-danger'; });
        if (n) ['notes', 'action'].forEach((k) => f(k).classList.remove('is-invalid'));
      }
      causeSel.addEventListener('change', () => {
        f('cause-help').textContent = causeSel.selectedOptions[0]?.dataset.help || '';
        causeSel.classList.remove('is-invalid');
        atualizarNeutro();
      });
      ['notes', 'action'].forEach((k) => f(k).addEventListener('input', () => f(k).classList.remove('is-invalid')));

      // Dois passos: 1) encerramento (causa, o que foi feito, equipamento)  2) avaliação do usuário (checklist)
      let passo = 1;
      const irPara = (n) => {
        passo = n;
        f('passo1').classList.toggle('d-none', n !== 1);
        f('passo2').classList.toggle('d-none', n !== 2);
        f('passos').querySelectorAll('[data-p]').forEach((s) => { s.classList.toggle('on', Number(s.dataset.p) === n); s.classList.toggle('feito', Number(s.dataset.p) < n); });
        f('voltar').classList.toggle('d-none', n !== 2);
        f('cancelar').classList.toggle('d-none', n === 2);
        f('proximo').classList.toggle('d-none', n === 2);
        // na causa neutra (sem problema) dá para fechar já no passo 1, sem avaliar
        f('save').classList.toggle('d-none', n === 1 && !ehNeutra());
        f('save').className = `btn ${n === 2 ? 'btn-success' : 'btn-outline-success'}${n === 1 && !ehNeutra() ? ' d-none' : ''}`;
        f('save').innerHTML = n === 1 ? `<i class="bi bi-check2-circle"></i> ${verbo} sem avaliar` : `<i class="bi bi-check2-circle"></i> ${verbo}`;
        m.querySelector('.modal-body').scrollTop = 0;
      };
      causeSel.addEventListener('change', () => irPara(passo));
      f('proximo').addEventListener('click', () => {
        if (!empresaOk) { toast('Atribua a empresa antes de resolver este chamado do WhatsApp.', 'warning'); f('empresa-panel')?.classList.remove('d-none'); return; }
        const neutra = ehNeutra(); const erros = [];
        if (!causeSel.value) { causeSel.classList.add('is-invalid'); erros.push(causeSel); }
        if (!neutra && !f('action').value) { f('action').classList.add('is-invalid'); erros.push(f('action')); }
        if (erros.length) { erros[0].focus(); erros[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        irPara(2);
      });
      f('voltar').addEventListener('click', () => irPara(1));
      // "Marcar tudo" / "Desmarcar tudo" no checklist
      f('marcar-tudo').addEventListener('click', () => {
        const caixas = [...f('ck').querySelectorAll('input[data-k]')];
        const marcar = caixas.some((i) => !i.checked);
        caixas.forEach((i) => { i.checked = marcar; i.closest('.ck-it').classList.toggle('on', marcar); });
        checklistTocado = true;
        pintarTotal();
        f('marcar-tudo').innerHTML = marcar ? '<i class="bi bi-x-square"></i> Desmarcar tudo' : '<i class="bi bi-check2-all"></i> Marcar tudo';
      });
      irPara(1);

      // Empresa obrigatoria para chamados do WhatsApp ainda sem empresa real
      let empresaOk = !precisaEmpresa;
      if (precisaEmpresa) {
        const empSel = f('empresa');
        API.get('/entities').then((ents) => {
          const ativas = ents.filter((e) => e.active !== false
            && String(e.name || '').trim() !== EMPRESA_PADRAO_WHATSAPP);
          empSel.innerHTML = '<option value="">— escolha a empresa —</option>' +
            ativas.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
        }).catch(() => { empSel.innerHTML = '<option value="">Erro ao carregar as empresas</option>'; });
        f('toggle-empresa').addEventListener('click', () => f('empresa-panel').classList.toggle('d-none'));
        f('salvar-empresa').addEventListener('click', async () => {
          const novo = parseInt(empSel.value, 10);
          if (!novo) { toast('Escolha a empresa do chamado.', 'warning'); return; }
          try {
            await API.patch(`/tickets/${t.id}`, { entity_id: novo });
            t.entity_id = novo;
            t.entity_name = empSel.selectedOptions[0].textContent;
            empresaOk = true;
            carregarCausas(); // a empresa nova pode usar outro perfil de opções
            const box = f('empresa-box');
            box.className = 'alert alert-success mb-3';
            box.innerHTML = `<i class="bi bi-check-circle me-1"></i>Empresa atribuída: <b>${esc(t.entity_name)}</b>. Agora você pode resolver.`;
            toast('Empresa atribuída.', 'success');
          } catch (e) { showError(e); }
        });
      }

      f('save').addEventListener('click', async () => {
        if (!empresaOk) {
          toast('Atribua a empresa antes de resolver este chamado do WhatsApp.', 'warning');
          f('empresa-panel')?.classList.remove('d-none');
          return;
        }
        const body = {
          status: paraStatus,
          resolution_notes: f('notes').value.trim(),
          resolution_cause_id: parseInt(causeSel.value, 10) || null,
          equipment_action: f('action').value,
          requester_rating_comment: f('rating-comment').value.trim(),
          // (21/12/2026) a ocorrência do chamado
          ocorrencia: { pessoa_nome: ehDePessoa() ? f('pessoa').value.trim() : '', pessoa_cargo: ehDePessoa() ? f('cargo').value.trim() : '', gravidade: gravidade() },
        };
        const ck = f('ck').querySelectorAll('input[data-k]');
        // causa neutra (sem problema): a nota é opcional, só vai se o técnico mexeu no checklist
        if (ck.length && (!ehNeutra() || checklistTocado)) {
          body.requester_rating_criteria = Object.fromEntries([...ck].map((i) => [i.dataset.k, i.checked]));
        }
        // Erros ficam marcados em vermelho no próprio campo (não somem)
        const neutra = ehNeutra();
        const erros = [];
        if (!body.resolution_cause_id) { causeSel.classList.add('is-invalid'); erros.push(causeSel); }
        if (!neutra && !body.equipment_action) { f('action').classList.add('is-invalid'); erros.push(f('action')); }
        if (!neutra && !body.requester_rating_criteria) { toast('Espere o checklist da nota carregar.', 'warning'); return; }
        if (erros.length) { irPara(1); erros[0].focus(); erros[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        try {
          try {
            await API.post(`/tickets/${t.id}/status`, body);
            toast(paraStatus === 6 ? `${t.number} fechado. O usuário pode reabrir em até 3 dias.` : `${t.number} resolvido.`, 'success');
          } catch (e) {
            // perfil que precisa da aprovacao do solicitante: envia para aprovar
            if (!e.data?.request_approval) throw e;
            await API.post(`/tickets/${t.id}/approval`, body);
            toast('Solução registrada. O solicitante vai aprovar para fechar o chamado.', 'success');
          }
          finish(true);
        } catch (e) {
          if (e.data?.campo === 'pessoa_nome') { irPara(1); f('pessoa-box').classList.remove('d-none'); f('pessoa').classList.add('is-invalid'); f('pessoa-err').classList.remove('d-none'); f('pessoa').focus(); return; }
          showError(e);
          if (e.data?.entity_required) f('empresa-panel')?.classList.remove('d-none');
        }
      });
    }, opts);
  }

  // ---------------- Em pausa: motivo + data para voltar à fila ----------------
  const DIAS_PADRAO_PAUSA = { peca: 7, usuario: 3, fornecedor: 7, agendado: 1, outro: 3 };
  const diaMais = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  function pause(t, opts = {}) {
    const html = `<div class="modal fade" tabindex="-1">
      <div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6><i class="bi bi-pause-circle me-1"></i> Colocar em pausa · ${esc(t.number)}</h6>
          <button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="small text-muted mb-2">${esc(t.title || '')}</div>
          <label class="form-label small fw-semibold mb-1">Por que está parado? *</label>
          <div class="es-razoes" data-f="motivos">${Object.entries(LABELS.pausa).map(([k, v]) => `<label class="es-razao"><input type="radio" name="pz-motivo" value="${k}"><span><b>${esc(v)}</b></span></label>`).join('')}</div>
          <label class="form-label small fw-semibold mt-3 mb-1">Volta para a fila em *</label>
          <input type="date" class="form-control form-control-sm" data-f="ate" min="${diaMais(1)}" max="${diaMais(120)}" value="${diaMais(3)}">
          <div class="form-text">Nessa data o chamado volta sozinho para a fila e você recebe um aviso. Enquanto isso ele não conta no score de urgência nem nas rotas.</div>
          <label class="form-label small fw-semibold mt-3 mb-1">Comentário <span class="text-muted fw-normal" data-f="dica">(opcional)</span></label>
          <textarea class="form-control form-control-sm" data-f="nota" rows="2" placeholder="Ex.: fonte nova pedida ao fornecedor, chega na sexta"></textarea>
          <div class="form-text">O solicitante vê o motivo e a data.</div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
          <button class="btn btn-warning" data-f="save"><i class="bi bi-pause-fill"></i> Pausar</button></div>
      </div></div></div>`;
    return open(html, (m, finish) => {
      const f = (k) => m.querySelector(`[data-f="${k}"]`);
      m.querySelectorAll('[name="pz-motivo"]').forEach((r) => r.addEventListener('change', () => {
        m.querySelectorAll('.es-razao').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
        f('ate').value = diaMais(DIAS_PADRAO_PAUSA[r.value] || 3);
        f('dica').textContent = r.value === 'outro' ? '(obrigatório: explique)' : '(opcional)';
      }));
      f('save').addEventListener('click', async () => {
        const motivo = m.querySelector('[name="pz-motivo"]:checked')?.value;
        if (!motivo) { toast('Escolha por que o chamado está parado.', 'warning'); return; }
        try {
          await API.post(`/tickets/${t.id}/status`, { status: 4, pause_reason: motivo, pause_until: f('ate').value, comment: f('nota').value.trim() });
          toast(`${t.number} em pausa até ${f('ate').value.split('-').reverse().join('/')}.`, 'success');
          finish(true);
        } catch (e) { showError(e); }
      });
    }, opts);
  }

  // ---------------- Quem abriu encerra o próprio chamado ----------------
  const AJUDA_ENCERRA = {
    resolvido: 'Um técnico resolveu. Diga qual: ele confirma e fecha.',
    sozinho: 'Conte como resolveu: ajuda em casos iguais.',
    engano: 'Não era um problema de TI ou abriu sem querer.',
    repetido: 'Já existe outro chamado para o mesmo problema.',
    nao_preciso: 'O pedido não é mais necessário.',
    outro: 'Explique o motivo.',
  };
  function encerrarUsuario(t, opts = {}) {
    const html = `<div class="modal fade" tabindex="-1">
      <div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6><i class="bi bi-check2-square me-1"></i> Resolvi / não preciso mais · ${esc(t.number)}</h6>
          <button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="small text-muted mb-2">${esc(t.title || '')}</div>
          <label class="form-label small fw-semibold mb-1">O que aconteceu? *</label>
          <div class="es-razoes">${Object.entries(LABELS.encerraUsuario).map(([k, v]) => `<label class="es-razao"><input type="radio" name="eu-motivo" value="${k}"><span><b>${esc(v)}</b><small>${esc(AJUDA_ENCERRA[k])}</small></span></label>`).join('')}</div>
          <div class="mt-3 d-none" data-f="tec-box"><label class="form-label small fw-semibold mb-1">Qual técnico resolveu? *</label>
            <select class="form-select form-select-sm" data-f="tec"><option value="">Carregando...</option></select>
            <div class="form-text">Ele recebe um aviso para confirmar e fechar o chamado.</div></div>
          <div class="mt-3 d-none" data-f="ref-box"><label class="form-label small fw-semibold mb-1">Qual é o outro chamado? *</label>
            <input class="form-control form-control-sm" data-f="ref" placeholder="Ex.: #12"></div>
          <label class="form-label small fw-semibold mt-3 mb-1" data-f="nota-rot">Observação <span class="text-muted fw-normal">(opcional)</span></label>
          <textarea class="form-control form-control-sm" data-f="nota" rows="2" maxlength="1000"></textarea>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Voltar</button>
          <button class="btn btn-success" data-f="save"><i class="bi bi-check2"></i> Confirmar</button></div>
      </div></div></div>`;
    return open(html, (m, finish) => {
      const f = (k) => m.querySelector(`[data-f="${k}"]`);
      const motivoSel = () => m.querySelector('[name="eu-motivo"]:checked')?.value;
      m.querySelectorAll('[name="eu-motivo"]').forEach((r) => r.addEventListener('change', () => {
        m.querySelectorAll('.es-razao').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
        f('ref-box').classList.toggle('d-none', r.value !== 'repetido');
        f('tec-box').classList.toggle('d-none', r.value !== 'resolvido');
        if (r.value === 'resolvido' && !f('tec').dataset.carregado) {
          f('tec').dataset.carregado = '1';
          API.get(`/tickets/${t.id}/quem-pode-ter-resolvido`).then((lista) => {
            f('tec').innerHTML = '<option value="">— escolha o técnico —</option>' + lista.map((p) => `<option value="${p.id}">${esc(p.name)}${String(p.id) === String(t.assigned_user_id) ? ' (técnico do chamado)' : ''}</option>`).join('');
            if (t.assigned_user_id && lista.some((p) => String(p.id) === String(t.assigned_user_id))) f('tec').value = String(t.assigned_user_id);
          }).catch(() => { f('tec').innerHTML = '<option value="">Não foi possível carregar</option>'; });
        }
        f('nota-rot').innerHTML = r.value === 'sozinho' ? 'Como você resolveu? <span class="text-muted fw-normal">(opcional)</span>'
          : r.value === 'outro' ? 'Explique o motivo *' : 'Observação <span class="text-muted fw-normal">(opcional)</span>';
        f('save').innerHTML = r.value === 'resolvido' ? '<i class="bi bi-check2"></i> Avisar que resolveu' : '<i class="bi bi-check2"></i> Encerrar chamado';
      }));
      const enviar = async (confirmar) => {
        const motivo = motivoSel();
        if (!motivo) { toast('Escolha o que aconteceu.', 'warning'); return; }
        const body = { motivo, nota: f('nota').value.trim(), ref: f('ref').value.trim(), confirmar, tecnico_id: f('tec').value || null };
        if (motivo === 'resolvido' && !body.tecnico_id) { toast('Escolha o técnico que resolveu.', 'warning'); f('tec').focus(); return; }
        if (motivo === 'outro' && !body.nota) { toast('Explique o motivo.', 'warning'); return; }
        if (motivo === 'repetido' && !/^#?\d+$/.test(body.ref)) { toast('Informe o número do outro chamado (ex.: #12).', 'warning'); return; }
        try {
          await API.post(`/tickets/${t.id}/encerrar-usuario`, body);
          toast(motivo === 'resolvido' ? 'Obrigado! O técnico vai confirmar e fechar o chamado.' : 'Chamado encerrado.', 'success');
          finish(true);
        } catch (e) {
          if (e.data?.em_atendimento && !confirmar) {
            const ok = await confirmDialog({ title: 'O técnico já está atendendo', body: `${esc(e.data.error)}<br>Encerrar mesmo assim? Ele recebe um aviso.`, confirmText: 'Encerrar mesmo assim', danger: true });
            if (ok) enviar(true);
            return;
          }
          showError(e);
        }
      };
      f('save').addEventListener('click', () => enviar(false));
    }, opts);
  }

  // ---------------- Reabrir (contando o que não resolveu) ----------------
  function reopen(t, opts = {}) {
    const html = `<div class="modal fade" tabindex="-1">
      <div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6><i class="bi bi-arrow-counterclockwise me-1"></i> Reabrir · ${esc(t.number)}</h6>
          <button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <label class="form-label small fw-semibold mb-1">${opts.equipe ? 'Por que reabrir?' : 'O que não ficou resolvido?'} *</label>
          <textarea class="form-control" data-f="nota" rows="3" maxlength="1000" placeholder="${opts.equipe ? 'Ex.: o posto ligou dizendo que a impressora travou de novo' : 'Ex.: a impressora voltou a travar no dia seguinte'}"></textarea>
          ${opts.equipe ? '<div class="form-text">O chamado volta para "Em andamento" e quem pediu é avisado.</div>' : t.reopen_until ? `<div class="form-text">Dá para reabrir até ${esc(fmt.dateTime(t.reopen_until))}.</div>` : ''}
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
          <button class="btn btn-primary" data-f="save"><i class="bi bi-arrow-counterclockwise"></i> Reabrir</button></div>
        <div class="modal-footer td-reabrir-conf d-none">
          <span class="me-auto fw-semibold"><i class="bi bi-question-circle text-warning"></i> Tem certeza que quer reabrir o chamado ${esc(t.number)}?</span>
          <button class="btn btn-outline-secondary" data-f="nao">Não</button>
          <button class="btn btn-primary" data-f="sim"><i class="bi bi-arrow-counterclockwise"></i> Sim, reabrir</button></div>
      </div></div></div>`;
    return open(html, (m, finish) => {
      const nota = m.querySelector('[data-f="nota"]');
      const [rodapeNormal, rodapeConf] = m.querySelectorAll('.modal-footer');
      const confirmar = (sim) => { rodapeNormal.classList.toggle('d-none', sim); rodapeConf.classList.toggle('d-none', !sim); nota.disabled = sim; if (sim) m.querySelector('[data-f="sim"]').focus(); };
      m.querySelector('[data-f="nao"]').addEventListener('click', () => { confirmar(false); nota.focus(); });
      m.querySelector('[data-f="save"]').addEventListener('click', () => {
        if (!nota.value.trim()) { toast(opts.equipe ? 'Conte por que o chamado está sendo reaberto.' : 'Conte o que não ficou resolvido.', 'warning'); nota.focus(); return; }
        confirmar(true);
      });
      m.querySelector('[data-f="sim"]').addEventListener('click', async (ev) => {
        const bSim = ev.currentTarget; bSim.disabled = true;
        try {
          await API.post(`/tickets/${t.id}/status`, { status: 3, comment: nota.value.trim() });
          toast('Chamado reaberto.', 'success'); finish(true);
        } catch (e) { bSim.disabled = false; confirmar(false); showError(e); }
      });
    }, opts);
  }

  // ---------------- Cancelar (com motivo; obrigatório quando o pedido veio do SGO) ----------------
  function cancelar(t, opts = {}) {
    const sgo = !!t.origem;
    const html = `<div class="modal fade" tabindex="-1">
      <div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6><i class="bi bi-x-octagon me-1"></i> Cancelar · ${esc(t.number)}</h6>
          <button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="small text-muted mb-2">${esc(t.title || '')}</div>
          <label class="form-label small fw-semibold mb-1">Por que cancelar?${sgo ? ' *' : ''}</label>
          <textarea class="form-control" data-f="motivo" rows="3" maxlength="1000" placeholder="Ex.: pedido repetido; já foi resolvido no chamado #120">${esc(opts.motivo || '')}</textarea>
          <div class="form-text">${sgo ? `<i class="bi bi-box-arrow-in-down-right"></i> Este pedido veio do ${esc(ORIGEM_SGO_NOME[t.origem] || 'SGO')}: o gerente lê este motivo lá.` : 'O motivo fica na conversa do chamado.'}</div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Voltar</button>
          <button class="btn btn-danger" data-f="save"><i class="bi bi-x-octagon"></i> Cancelar o chamado</button></div>
      </div></div></div>`;
    return open(html, (m, finish) => {
      const motivo = m.querySelector('[data-f="motivo"]');
      m.addEventListener('shown.bs.modal', () => motivo.focus());
      m.querySelector('[data-f="save"]').addEventListener('click', async (ev) => {
        const txt = motivo.value.trim();
        if (sgo && !txt) { toast('Conte o motivo do cancelamento: o gerente lê no SGO.', 'warning'); motivo.focus(); return; }
        ev.currentTarget.disabled = true;
        try {
          await API.post(`/tickets/${t.id}/status`, { status: 7, ...(txt ? { comment: txt } : {}) });
          toast('Chamado cancelado.', 'warning'); finish(true);
        } catch (e) { showError(e); ev.currentTarget.disabled = false; }
      });
    }, opts);
  }

  return { assign, resolve, pause, encerrarUsuario, reopen, cancelar };
})();
