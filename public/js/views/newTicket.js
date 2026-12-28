// ---------------------------------------------------------------
// Views.newTicket — Abertura de novo chamado (formulario guiado)
//   (03/12/2026) Passo 1 = o local do chamado e, logo abaixo, o nome e o WhatsApp com DDD de quem está pedindo
//   (os dois opcionais: a conta do local é usada por várias pessoas). O técnico chama no WhatsApp pelo botão do chamado.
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

// ---------------------------------------------------------------
// Observadores (07/12/2026): escolher pessoas para acompanhar o chamado (um usuário, o gestor ou alguém da ORCIM).
//   Quem é marcado recebe os avisos do chamado e consegue abri-lo. Não é perfil nem permissão: todo mundo pode marcar.
//   Usado no Abrir chamado e na página do chamado. ObsPicker.montar(caixa, { carregar }) devolve { ids, escolhidos, recarregar }.
// ---------------------------------------------------------------
const ObsPicker = {
  html: (id, placeholder) => `<div class="obs-pick" id="${id}">
      <div class="obs-pick-campo"><span class="obs-pick-chips"></span>
        <input class="obs-pick-q" id="${id}-q" type="text" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list"
               aria-controls="${id}-sug" placeholder="${esc(placeholder || 'Digite o nome de quem vai acompanhar')}"></div>
      <div class="obs-pick-sug" id="${id}-sug" role="listbox" hidden></div></div>`,
  montar(box, { carregar, aoMudar } = {}) {
    const q = box.querySelector('.obs-pick-q');
    const sug = box.querySelector('.obs-pick-sug');
    const chips = box.querySelector('.obs-pick-chips');
    const semAc = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    let lista = null; let escolhidos = []; let opcoes = []; let ativo = -1; let pedido = 0;
    const fechar = () => { sug.hidden = true; q.setAttribute('aria-expanded', 'false'); ativo = -1; };
    const pintarChips = () => {
      chips.innerHTML = escolhidos.map((p) => `<span class="obs-chip" title="${esc([p.papel, p.location_name].filter(Boolean).join(' · '))}"><i class="bi bi-eye"></i>${esc(p.name)}
        <button type="button" data-rm="${p.id}" data-ux-rotulo="Tirar pessoa" aria-label="Tirar ${esc(p.name)}"><i class="bi bi-x-lg"></i></button></span>`).join('');
      q.placeholder = escolhidos.length ? 'Marcar mais alguém' : (q.dataset.ph || q.placeholder);
      if (aoMudar) aoMudar(escolhidos.slice());
    };
    q.dataset.ph = q.placeholder;
    const marcarAtivo = () => sug.querySelectorAll('.obs-pick-op').forEach((b, i) => {
      b.classList.toggle('on', i === ativo); b.setAttribute('aria-selected', String(i === ativo));
      if (i === ativo) b.scrollIntoView({ block: 'nearest' });
    });
    const pintarSug = async () => {
      if (lista === null) {
        const meu = ++pedido;
        sug.hidden = false; sug.innerHTML = '<div class="obs-pick-vazio">Carregando...</div>';
        let l; try { l = await carregar(); } catch { l = []; }
        if (meu !== pedido) return;
        lista = Array.isArray(l) ? l : [];
      }
      const t = semAc(q.value.trim());
      const ja = new Set(escolhidos.map((p) => String(p.id)));
      opcoes = lista.filter((p) => !ja.has(String(p.id)) && (!t || semAc(`${p.name} ${p.location_name || ''} ${p.papel || ''}`).includes(t))).slice(0, 8);
      ativo = t && opcoes.length ? 0 : -1;
      sug.innerHTML = opcoes.length
        ? opcoes.map((p, i) => `<button type="button" role="option" class="obs-pick-op" data-i="${i}" aria-selected="false">
            <i class="bi ${p.orcim ? 'bi-person-gear' : 'bi-person'}"></i>
            <span><b>${esc(p.name)}</b><small>${esc([p.papel, p.location_name].filter(Boolean).join(' · '))}</small></span></button>`).join('')
        : `<div class="obs-pick-vazio">${!lista.length ? 'Ninguém para marcar aqui.' : t ? 'Ninguém com esse nome.' : 'Todo mundo já foi marcado.'}</div>`;
      sug.hidden = false; q.setAttribute('aria-expanded', 'true');
      marcarAtivo();
    };
    const escolher = (p) => { if (!p) return; escolhidos.push(p); q.value = ''; pintarChips(); fechar(); q.focus(); };
    q.addEventListener('focus', pintarSug);
    q.addEventListener('click', () => { if (sug.hidden) pintarSug(); });
    q.addEventListener('input', pintarSug);
    q.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== q) fechar(); }, 150));
    q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (sug.hidden) { pintarSug(); return; }
        if (!opcoes.length) return;
        ativo = e.key === 'ArrowDown' ? (ativo + 1) % opcoes.length : (ativo <= 0 ? opcoes.length - 1 : ativo - 1);
        marcarAtivo();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (ativo >= 0) escolher(opcoes[ativo]);
      } else if (e.key === 'Escape') {
        if (!sug.hidden) { e.preventDefault(); e.stopPropagation(); fechar(); }
      } else if (e.key === 'Backspace' && !q.value && escolhidos.length) {
        escolhidos.pop(); pintarChips(); pintarSug();
      }
    });
    sug.addEventListener('mousedown', (e) => e.preventDefault()); // o clique na sugestão não tira o foco do campo
    sug.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) escolher(opcoes[Number(b.dataset.i)]); });
    box.querySelector('.obs-pick-campo').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { escolhidos = escolhidos.filter((p) => String(p.id) !== rm.dataset.rm); pintarChips(); if (!sug.hidden) pintarSug(); return; }
      if (document.activeElement === q) { if (sug.hidden) pintarSug(); } else q.focus();
    });
    return {
      ids: () => escolhidos.map((p) => p.id),
      escolhidos: () => escolhidos.slice(),
      // a empresa mudou: busca a lista de novo e limpa quem foi marcado
      recarregar() { lista = null; pedido += 1; escolhidos = []; pintarChips(); fechar(); },
    };
  },
};
window.ObsPicker = ObsPicker;

Views.newTicket = async function newTicket(el) {
  const user = API.user || {};
  const myEntities = [user.entity_id, ...(user.extra_entity_ids || [])].filter(Boolean).map(String);
  // a equipe escolhe a empresa; o gestor escolhe entre as empresas que acompanha
  const chooseEntity = Roles.isStaff(user) || myEntities.length > 1;

  // (17/12/2026) campos obrigatórios: asterisco vermelho (o leitor de tela fala "obrigatório")
  const OBRIG = '<span class="text-danger obrig" aria-hidden="true">*</span><span class="visually-hidden"> (obrigatório)</span>';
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
              <p class="nt-obrig-leg"><span class="text-danger" aria-hidden="true">*</span> obrigatório</p>
              ${step(1, 'Onde é o chamado?', 'O local e o seu contato já vêm preenchidos. Confira e mude o que precisar.',
                `<div class="nt-local">
                <div class="d-flex align-items-center gap-2 d-none" id="nt-where-linha">
                  <i class="bi bi-geo-alt-fill text-primary"></i>
                  <div class="flex-grow-1 small">
                    <div class="text-muted">Local do chamado</div>
                    <b id="nt-where">Carregando...</b>
                    <div class="nt-quem d-none" id="nt-quem"></div>
                  </div>
                </div>
                <div class="nt-local-nota d-none" id="nt-local-nota" role="note"><i class="bi bi-lock-fill"></i> Pedido de itens: a entrega é sempre no seu local.</div>
                <div class="nt-local-nota d-none" id="nt-locais-nota" role="note"><i class="bi bi-geo-alt-fill"></i> Pedido de itens: a entrega é num dos locais que você atende.</div>
                <div class="row g-2" id="nt-where-box">
                  ${chooseEntity ? `
                  <div class="col-md-6"><label class="form-label small mb-0">Empresa ${OBRIG}</label>
                    <select class="form-select form-select-sm" id="nt-entity"><option value="">Carregando...</option></select></div>` : ''}
                  <div class="${chooseEntity ? 'col-md-6' : 'col-12'}"><label class="form-label small mb-0">Local ${OBRIG}</label>
                    <select class="form-select form-select-sm" id="nt-location"><option value="">Carregando...</option></select></div>
                </div>
              </div>
              <div class="row g-2 mt-2 nt-contato" id="nt-contato">
                <div class="col-sm-7 col-lg-5">
                  <label class="form-label small mb-1" for="nt-contato-nome"><i class="bi bi-person me-1"></i>Seu nome <span class="text-muted">(opcional)</span></label>
                  <input class="form-control" id="nt-contato-nome" maxlength="120" autocomplete="name" placeholder="Quem está pedindo">
                </div>
                <div class="col-sm-5 col-lg-3">
                  <label class="form-label small mb-1" for="nt-contato-cargo"><i class="bi bi-briefcase me-1"></i>Cargo <span class="text-muted">(opcional)</span></label>
                  <input class="form-control" id="nt-contato-cargo" maxlength="80" autocomplete="organization-title" list="nt-cargos" placeholder="Ex.: gerente, caixa">
                  <datalist id="nt-cargos">${['Gerente', 'Subgerente', 'Supervisor', 'Caixa', 'Frentista', 'Atendente', 'Vendedor', 'Cozinha', 'Administrativo', 'Financeiro', 'RH', 'Compras', 'Diretoria']
                    .map((c) => `<option value="${c}"></option>`).join('')}</datalist>
                </div>
                <div class="col-12 col-lg-4">
                  <label class="form-label small mb-1" for="nt-contato-zap"><i class="bi bi-whatsapp me-1"></i>WhatsApp com DDD <span class="text-muted">(opcional)</span></label>
                  <input class="form-control" id="nt-contato-zap" type="tel" inputmode="numeric" maxlength="16" autocomplete="tel-national" placeholder="(31) 98765-4321">
                </div>
                <div class="col-12 form-text mt-1"><span class="nt-setor-dica d-none" id="nt-setor-dica"><i class="bi bi-diagram-3"></i> Esta é a conta do setor: o setor já vem preenchido. Coloque o seu nome para a TI saber quem do setor pediu. </span>Com o WhatsApp (DDD e celular), o técnico fala com você direto, sem precisar ligar para o local; o cargo ajuda ele a saber com quem está falando.
                  <span class="nt-contato-salvo d-none" id="nt-contato-salvo">Preenchido com o que ficou salvo neste aparelho ·
                    <button type="button" class="btn btn-link btn-sm p-0 align-baseline" id="nt-contato-limpar">não sou eu, limpar</button></span></div>
              </div>
              <div class="nt-obs mt-3" id="nt-obs-box">
                <label class="form-label small mb-1" for="nt-obs-q"><i class="bi bi-eye me-1"></i>Quem mais vai acompanhar? <span class="text-muted">(opcional)</span></label>
                ${ObsPicker.html('nt-obs', 'Digite o nome: um usuário, o gestor ou alguém da ORCIM')}
                <div class="form-text">Quem você marcar vira <b>observador</b>: recebe os avisos deste chamado (mensagens, técnico, situação) e consegue abri-lo.</div>
              </div>`)}

              ${step(2, `Do que você precisa? ${OBRIG}`, Inv.ligado() ? 'Um problema para a TI resolver ou um pedido: materiais ou manutenção de um equipamento.' : 'Um problema para a TI resolver ou um pedido de materiais.',
                `<div id="nt-cat-box">${esqueleto('mini')}</div><div id="nt-parecidos" aria-live="polite"></div>`)}

              ${step(3, `<span id="nt-step2-tit">Descreva o que você precisa</span> ${OBRIG}`, '',
                `<div id="nt-manut-box" class="nt-manut mb-3 d-none">
                   <label class="form-label fw-semibold mb-1" for="nt-manut-btn"><i class="bi bi-upc-scan me-1"></i>Qual equipamento precisa de manutenção? ${OBRIG}</label>
                   <input type="hidden" id="nt-manut-equip" value="">
                   <button type="button" class="nt-manut-escolha" id="nt-manut-btn" aria-haspopup="dialog"></button>
                   <button type="button" class="btn btn-link btn-sm p-0 mt-1 nt-manut-naosei" id="nt-manut-naosei"><i class="bi bi-question-circle me-1"></i>Não sei o número da etiqueta</button>
                   <div class="form-text">Só equipamentos com etiqueta (computador, notebook, impressora, monitor...). Mouse, teclado, cabo e toner você pede em <b>Requisição de materiais</b>.</div>
                   <div class="nt-erro d-none" id="nt-manut-vazio"><i class="bi bi-info-circle me-1"></i>Não achamos equipamentos com etiqueta para você. Fale com a TI.</div>
                   <div class="nt-reserva" role="radiogroup" aria-labelledby="nt-reserva-tit">
                     <div class="nt-reserva-tit" id="nt-reserva-tit"><i class="bi bi-arrow-left-right"></i> Precisa de um equipamento reserva enquanto este está no conserto?</div>
                     <div class="nt-reserva-ops">
                       <label class="nt-reserva-op"><input type="radio" name="nt-reserva" value="nao" checked> <span>Não, dá para ficar sem</span></label>
                       <label class="nt-reserva-op"><input type="radio" name="nt-reserva" value="sim"> <span>Sim, preciso de um reserva</span></label>
                     </div>
                     <div class="form-text mt-1">A TI leva um equipamento parecido para usar enquanto o seu estiver no conserto.</div>
                   </div>
                 </div>
                 <div id="nt-mat-box" class="nt-mat mb-2" style="display:none"></div>
                 <div id="nt-para-box" class="nt-para mb-2" style="display:none"></div>
                 <div id="nt-colab-box" class="nt-colab mb-2 d-none">
                   <div class="nt-colab-tit" id="nt-colab-tit"><i class="bi bi-person-plus"></i> O notebook é para um colaborador novo?</div>
                   <div class="nt-reserva-ops" role="radiogroup" aria-labelledby="nt-colab-tit">
                     <label class="nt-reserva-op"><input type="radio" name="nt-colab" value="nao" checked> <span>Não</span></label>
                     <label class="nt-reserva-op"><input type="radio" name="nt-colab" value="sim"> <span>Sim, para um colaborador novo</span></label>
                   </div>
                   <div class="row g-2 mt-1 d-none" id="nt-colab-dados">
                     <div class="col-md-7"><label class="form-label small mb-1" for="nt-colab-nome"><i class="bi bi-person me-1"></i>Nome completo do colaborador novo ${OBRIG}</label>
                       <input class="form-control" id="nt-colab-nome" maxlength="120" autocomplete="off" placeholder="Nome e sobrenome"></div>
                     <div class="col-md-5"><label class="form-label small mb-1" for="nt-colab-zap"><i class="bi bi-whatsapp me-1"></i>WhatsApp com DDD ${OBRIG}</label>
                       <input class="form-control" id="nt-colab-zap" inputmode="tel" maxlength="16" placeholder="(31) 98765-4321" autocomplete="off"></div>
                     <div class="col-12 form-text">A ORCIM fala direto com o colaborador novo para entregar o notebook e passar os acessos. O WhatsApp precisa do DDD e dos 9 dígitos do celular.</div>
                   </div>
                 </div>
                 <div class="nt-net mb-2 d-none" id="nt-net">
                   <i class="bi bi-speedometer2"></i>
                   <span><b>Internet lenta?</b> Faça o teste de velocidade: o resultado entra na descrição e ajuda a TI a ver se é a internet do local.</span>
                   <button type="button" class="btn btn-sm btn-outline-primary" id="nt-net-btn">Testar a internet</button>
                 </div>
                 <textarea class="form-control" id="nt-desc" rows="3"
                           placeholder="Descreva com as suas palavras o que você precisa: o que está acontecendo, desde quando e o que você já tentou."></textarea>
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
                 <div class="nt-galeria mt-2" id="nt-galeria"></div>
                 <ul class="list-group list-group-flush mt-2" id="nt-file-list" style="display:none"></ul>`)}

              ${step(4, `Isso está afetando a operação? ${OBRIG}`, 'Já vem em <b>Requisição</b>. Se estiver atrapalhando o trabalho, clique no termômetro ou no cartão do nível.',
                `<div class="nt-urg" id="nt-impact-box">${esqueleto('mini')}</div>`)}

              ${step(5, 'Para quando você precisa? <span class="text-muted fw-normal small">(opcional)</span>', 'Arraste no termômetro e veja quantos chamados já estão marcados para o dia.',
                `<div class="nt-prazo">
                   <div class="nt-urg nt-prazo-t" id="nt-prazo-t">
                     <div class="nt-prazo-mostra" id="nt-prazo-mostra"></div>
                     <div class="nt-termo" aria-hidden="true" title="Clique ou arraste até quando você precisa">
                       <div class="nt-termo-trilho"></div><div class="nt-termo-cor" style="background: linear-gradient(90deg, var(--u-req) 12.5%, var(--u-slow) 37.5%, var(--u-soon) 62.5%, var(--u-stop) 87.5%)"></div>
                       <span class="nt-termo-bulbo"><i class="bi bi-clock-history"></i></span>
                     </div>
                     <div class="nt-prazo-rots" role="group" aria-label="Para quando você precisa"></div>
                   </div>
                   <button type="button" class="btn btn-outline-secondary nt-prazo-dia" data-prazo="dia" aria-pressed="false"><i class="bi bi-calendar3"></i><span>Escolher o dia</span></button>
                 </div>
                 <div class="small mt-2" id="nt-prazo-txt" aria-live="polite"></div>
                 <div id="nt-cal" class="mt-2" hidden></div>`)}

              <div class="mb-4 nt-equip d-none" id="nt-equip-box">
                <label class="form-label fw-semibold mb-1" for="nt-equip"><i class="bi bi-upc-scan me-1"></i>Qual equipamento? <span class="text-muted fw-normal small">(opcional)</span></label>
                <select class="form-select vazio" id="nt-equip" aria-describedby="nt-equip-ajuda"></select>
                <div class="form-text" id="nt-equip-ajuda">Se quiser, marque o equipamento pela etiqueta da ORCIM colada nele (ex.: ORC-0101). Se não marcar, o chamado segue do mesmo jeito.</div>
              </div>

              <details class="mb-4" id="nt-more">
                <summary class="small text-primary" style="cursor:pointer">Mais detalhes (opcional): título${Inv.ligado() ? ' e equipamento' : ''}</summary>
                <div class="row g-2 mt-1">
                  <div class="col-12"><label class="form-label small mb-0">Título</label>
                    <input class="form-control" id="nt-title" maxlength="200" placeholder="Se deixar em branco, criamos um automaticamente"></div>
                  <div class="col-12 ${Inv.ligado() ? '' : 'd-none'}"><label class="form-label small mb-0">Equipamento envolvido</label>
                    <select class="form-select" id="nt-asset"><option value="">— nenhum / não sei —</option></select></div>
                </div>
              </details>

              <div id="nt-erro-envio"></div>
              <button type="button" class="btn btn-primary btn-lg w-100" id="btn-submit">
                <i class="bi bi-send me-1"></i> Enviar chamado
              </button>
              <div class="form-text text-center mt-2">Você recebe o número do chamado e acompanha tudo na página dele.</div>
              <p class="nt-lgpd" id="nt-lgpd">Ao enviar, você concorda que a equipe de TI use os dados deste chamado para atender você e, se deixou o
                WhatsApp, fale com você por ele sobre este chamado. <a href="#/privacidade">Política de privacidade</a></p>
            </form>
          </div>
        </div>
      </div>
    </div>`;

  const hashParams = new URLSearchParams((location.hash.split('?')[1] || '').split('#')[0]);
  const preEntity = hashParams.get('entity_id');
  const preAsset = hashParams.get('asset_id');
  // veio de "Pedir manutenção" (ficha do item ou Itens em manutenção): o chamado também abre a manutenção do item
  //   (sem asset_id, como no "Pedir manutenção" de Meus pedidos: já escolhe a categoria e a pessoa escolhe o item)
  const pedeManutencao = hashParams.get('manutencao') === '1';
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
  // as 3 abas do catálogo (a escolhida fica lembrada neste navegador) e a categoria dentro da aba ('' = todas)
  let filtroTipo = 'equipamento';
  try { const tp = localStorage.getItem('nt_mat_tipo'); if (['equipamento', 'periferico', 'consumivel'].includes(tp)) filtroTipo = tp; } catch { /* padrão */ }
  let filtroCat = '';
  // os materiais em lista por padrão (a grade continua no botão ao lado); a escolha da pessoa fica guardada
  let vistaMat = 'lista';
  try { vistaMat = localStorage.getItem('nt_mat_vista2') || 'lista'; } catch { /* padrão */ }
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const GRUPO_TIPO = { consumivel: 'g-cons', periferico: 'g-sem', equipamento: 'g-etq' };
  function textosPasso2() {
    document.getElementById('nt-step2-tit').textContent = ehMaterial ? 'Quais materiais você precisa?'
      : ehManut ? 'Qual equipamento e o que está acontecendo?' : 'Descreva o que você precisa';
    document.getElementById('nt-desc').placeholder = ehMaterial ? 'Observações (opcional): modelo, cor, tamanho...'
      : ehManut ? 'Conte o que está acontecendo com o equipamento (ex.: tela quebrada, não liga, precisa de revisão).'
        : 'Descreva com as suas palavras o que você precisa: o que está acontecendo, desde quando e o que você já tentou.';
  }
  // Requisição: para quem é o pedido — o local do chamado, a própria pessoa (inventário pessoal), outra pessoa ou
  //   outro local. Na entrega, o que é para uma pessoa fica com ela (e continua contando no local).
  let paraQuem = { tipo: 'local' };
  // fora por enquanto (02/12/2026): o material vai sempre para o local do chamado. Para voltar, PARA_QUEM_LIGADO = true
  const PARA_QUEM_LIGADO = false;
  let pessoasPara = null; // pessoas da empresa (carrega quando escolhe "Para outra pessoa")
  async function montarPara() {
    const box = document.getElementById('nt-para-box');
    if (!box) return;
    const locSel = document.getElementById('nt-location');
    const locNome = locSel.value ? (locSel.selectedOptions[0]?.textContent || '').trim() : 'o local escolhido acima';
    const ops = [
      ['local', 'bi-geo-alt-fill', 'Para o local do chamado', locNome],
      ['eu', 'bi-person-fill', 'Para mim', 'fica no meu inventário pessoal'],
      ['pessoa', 'bi-people-fill', 'Para outra pessoa', 'fica com ela quando chegar'],
      ['outro_local', 'bi-building', 'Para outro local', 'vai para outro posto'],
    ];
    box.innerHTML = `<div class="nt-para-tit"><i class="bi bi-signpost-split"></i> Para quem é?</div>
      <div class="nt-para-ops" role="radiogroup" aria-label="Para quem é o pedido">${ops.map(([k, ic, n, d]) => `<label class="nt-para-op ${paraQuem.tipo === k ? 'on' : ''}">
          <input type="radio" name="nt-para" value="${k}" ${paraQuem.tipo === k ? 'checked' : ''}><i class="bi ${ic}"></i><span><b>${n}</b><small>${esc(d)}</small></span></label>`).join('')}</div>
      <div class="nt-para-extra" id="nt-para-extra"></div>`;
    box.querySelectorAll('input[name="nt-para"]').forEach((r) => r.addEventListener('change', () => { paraQuem = { tipo: r.value }; montarPara(); }));
    const extra = box.querySelector('#nt-para-extra');
    if (paraQuem.tipo === 'outro_local') {
      const outros = [...locSel.options].filter((o) => o.value && o.value !== locSel.value);
      extra.innerHTML = outros.length ? `<select class="form-select form-select-sm" id="nt-para-loc" aria-label="Para qual local">
          <option value="">— escolha o local —</option>${outros.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(paraQuem.location_id || '') ? 'selected' : ''}>${esc(o.textContent)}</option>`).join('')}</select>`
        : '<small class="text-muted">A empresa não tem outro local cadastrado.</small>';
      extra.querySelector('select')?.addEventListener('change', (e) => { paraQuem.location_id = e.target.value; });
    } else if (paraQuem.tipo === 'pessoa') {
      if (pessoasPara === null) {
        extra.innerHTML = '<small class="text-muted">Carregando as pessoas...</small>';
        try { pessoasPara = (await API.get(`/inventory/pessoas?entity_id=${currentEntity()}`)).filter((p) => p.id); } catch { pessoasPara = []; }
        if (paraQuem.tipo !== 'pessoa') return;
      }
      const escrevendo = !pessoasPara.length || paraQuem.nome !== undefined;
      extra.innerHTML = `${pessoasPara.length ? `<select class="form-select form-select-sm" id="nt-para-uid" aria-label="Para qual pessoa">
          <option value="">— escolha a pessoa —</option>${pessoasPara.map((p) => `<option value="${p.id}" ${String(p.id) === String(paraQuem.user_id || '') ? 'selected' : ''}>${esc(p.name)}${p.location_name ? ` (${esc(p.location_name)})` : ''}</option>`).join('')}
          <option value="__nome" ${paraQuem.nome !== undefined ? 'selected' : ''}>✎ Outra pessoa (escrever o nome)</option></select>` : ''}
        <input class="form-control form-control-sm ${escrevendo ? '' : 'd-none'}" id="nt-para-nome" maxlength="120" placeholder="Nome de quem vai ficar com o item" value="${esc(paraQuem.nome || '')}">`;
      extra.querySelector('#nt-para-uid')?.addEventListener('change', (e) => {
        const nome = extra.querySelector('#nt-para-nome');
        if (e.target.value === '__nome') { delete paraQuem.user_id; paraQuem.nome = nome.value; nome.classList.remove('d-none'); nome.focus(); }
        else { paraQuem.user_id = e.target.value; delete paraQuem.nome; nome.classList.add('d-none'); }
      });
      extra.querySelector('#nt-para-nome').addEventListener('input', (e) => { paraQuem.nome = e.target.value; delete paraQuem.user_id; });
    }
  }

  // (03/12/2026) Quem é de um local (perfil Usuário com local no cadastro) só pede itens para entrega no próprio local;
  //   o gestor (sem local fixo) e a equipe da TI escolhem qualquer local. O servidor confere de novo.
  //   (09/12/2026) Quem atende vários locais (cadastro) escolhe entre eles; os outros locais somem da lista no pedido.
  const permitidosPedido = Roles.locaisPermitidos(user);
  const localDoPedido = () => (permitidosPedido && permitidosPedido.length === 1 ? permitidosPedido[0] : '');
  function travarLocalDoPedido(on) {
    const fixo = localDoPedido();
    const sel = document.getElementById('nt-location');
    const varios = !!(permitidosPedido && permitidosPedido.length > 1 && sel);
    if (sel && permitidosPedido && permitidosPedido.length > 1) {
      [...sel.options].forEach((o) => { if (o.value) { const fora = !permitidosPedido.includes(String(o.value)); o.disabled = on && fora; o.hidden = on && fora; } });
      if (on && !permitidosPedido.includes(String(sel.value))) {
        sel.value = permitidosPedido.includes(String(user.location_id)) ? String(user.location_id) : permitidosPedido[0];
        sel.dispatchEvent(new Event('change'));
      }
    }
    document.getElementById('nt-locais-nota').classList.toggle('d-none', !(on && varios));
    const travar = !!(on && fixo && sel && [...sel.options].some((o) => o.value === fixo));
    if (travar && sel.value !== fixo) { sel.value = fixo; sel.dispatchEvent(new Event('change')); }
    document.getElementById('nt-where-box').style.display = travar ? 'none' : '';
    document.getElementById('nt-where-linha').classList.toggle('d-none', !travar);
    document.getElementById('nt-local-nota').classList.toggle('d-none', !travar);
    return travar;
  }

  async function modoMaterial(on) {
    ehMaterial = on;
    setTimeout(() => { try { pintarColab(); } catch { /* ainda carregando */ } }, 0);
    travarLocalDoPedido(on);
    const boxM = document.getElementById('nt-mat-box');
    textosPasso2();
    boxM.style.display = on ? '' : 'none';
    document.getElementById('nt-para-box').style.display = on && PARA_QUEM_LIGADO ? '' : 'none';
    if (on && PARA_QUEM_LIGADO) montarPara();
    if (!on) return;
    if (!materiais) {
      boxM.innerHTML = esqueleto('mini');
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
      <div class="nt-mat-tipos" role="tablist" aria-label="Tipo de material">${Object.entries(MAT_TIPOS).map(([k, v]) => `<button type="button" role="tab" data-tipo="${k}"><i class="bi ${v.icone}"></i> ${v.plural} <small>${conta(k)}</small></button>`).join('')}</div>
      <div class="nt-mat-cats" id="nt-mat-cats" role="group" aria-label="Categoria"></div>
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
      vistaMat = b.dataset.vista; try { localStorage.setItem('nt_mat_vista2', vistaMat); } catch { /* ok */ }
      pintarMateriais();
    }));
    boxM.querySelectorAll('[data-tipo]').forEach((b) => b.addEventListener('click', () => {
      filtroTipo = b.dataset.tipo; filtroCat = '';
      try { localStorage.setItem('nt_mat_tipo', filtroTipo); } catch { /* ok */ }
      boxM.querySelector('#nt-mat-q').value = ''; // trocar de aba sai da busca
      pintarMateriais();
    }));
    boxM.querySelector('#nt-mat-cats').addEventListener('click', (e) => { const c = e.target.closest('[data-cat]'); if (!c) return; filtroCat = c.dataset.cat; pintarMateriais(); });
    boxM.querySelector('#nt-sug-bt').addEventListener('click', () => {
      const f = boxM.querySelector('#nt-sug-form');
      f.classList.toggle('d-none');
      if (!f.classList.contains('d-none')) { const n = boxM.querySelector('#nt-sug-nome'); if (!n.value) n.value = boxM.querySelector('#nt-mat-q').value.trim(); n.focus(); }
    });
    boxM.querySelector('#nt-sug-add').addEventListener('click', () => {
      const nome = boxM.querySelector('#nt-sug-nome').value.trim();
      if (!nome) { erroCampo(boxM.querySelector('#nt-sug-nome'), 'Escreva o nome do item.'); return; }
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
      // toner / cilindro / cabo: o "+" e o clique abrem a janelinha (impressora ou metros); o "−" tira da última linha
      const mat = materiais.find((x) => String(x.id) === id);
      if (mat && tipoDetalhe(mat)) {
        if (bt && Number(bt.dataset.d) < 0) { const ls = detalhes[mat.id] || []; if (ls.length) mudarLinha(mat, ls[ls.length - 1], -1); pintarMateriais(); } else abrirDetalhe(mat);
        return;
      }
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
    const texto = boxM.querySelector('#nt-mat-q').value.trim();
    const q = semAcento(texto);
    // buscando: procura nos 3 tipos; sem busca: a aba escolhida e, dentro dela, a categoria
    boxM.querySelectorAll('[data-tipo]').forEach((b) => b.classList.toggle('on', !q && b.dataset.tipo === filtroTipo));
    const cats = CatalogoAbas.categorias(materiais, filtroTipo);
    if (filtroCat && !cats.some((c) => c.chave === filtroCat)) filtroCat = '';
    const caixaCats = boxM.querySelector('#nt-mat-cats');
    if (caixaCats) caixaCats.innerHTML = q ? '<span class="cat-pick-dica"><i class="bi bi-search"></i> Buscando em equipamentos, periféricos e consumíveis</span>' : CatalogoAbas.chips(cats, filtroCat);
    const ver = materiais.filter((m) => (q ? semAcento(`${m.name} ${m.description || ''}`).includes(q)
      : m.tipo === filtroTipo && (!filtroCat || CatalogoAbas.catDe(m) === filtroCat)));
    if (!materiais.length) lista.innerHTML = '<div class="nt-mat-vazio">Nenhum material cadastrado ainda. Use "Sugerir um item".</div>';
    else if (!ver.length) lista.innerHTML = `<div class="nt-mat-vazio"><i class="bi bi-search"></i> Nada encontrado${texto ? ` para "<b>${esc(texto)}</b>"` : ''}. Sugira o item aqui embaixo.</div>`;
    else if (vistaMat === 'grade') {
      lista.innerHTML = `<div class="nt-mat-grade">${ver.map((m) => {
        const n = qtdDe(m);
        const td = tipoDetalhe(m);
        return `<div class="nt-mat-card ${GRUPO_TIPO[m.tipo] || 'g-sem'} ${n ? 'on' : ''}" data-mat="${m.id}" role="button" tabindex="0" aria-label="${esc(m.name)}${n ? `, ${n} no pedido` : ''}" title="${esc(m.description || m.name)}">
          <span class="nt-mat-ico">${matFotoUrl(m) ? `<img src="${matFotoUrl(m)}" alt="" loading="lazy">` : `<i class="bi ${iconeMat(m)}"></i>`}</span>
          <span class="nt-mat-nome">${esc(m.name)}</span>
          <small>${esc((MAT_TIPOS[m.tipo] || {}).nome || '')}${m.unit ? ` · ${esc(m.unit)}` : ''}</small>
          ${td ? `<small class="nt-mat-dica"><i class="bi ${td === 'impressora' ? 'bi-printer' : 'bi-rulers'}"></i>${n ? esc(resumoDet(m)) : td === 'impressora' ? 'escolha a impressora' : 'escolha os metros'}</small>` : ''}
          ${n ? `<b class="nt-mat-n">x${n}</b><span class="nt-mat-mm"><button type="button" data-d="-1" aria-label="Um a menos"><i class="bi bi-dash"></i></button><button type="button" data-d="1" aria-label="Um a mais"><i class="bi bi-plus"></i></button></span>` : ''}
        </div>`;
      }).join('')}</div>`;
    } else {
      lista.innerHTML = ver.map((m) => `
        <div class="nt-mat-row ${qtdDe(m) ? 'on' : ''}" data-mat="${m.id}">
          <span class="nt-mat-nome">${matFotoUrl(m) ? `<img class="nt-mat-mini" src="${matFotoUrl(m)}" alt="" loading="lazy">` : `<i class="bi ${iconeMat(m)} me-1"></i>`}${esc(m.name)}${m.unit ? ` <small class="text-muted">(${esc(m.unit)})</small>` : ''} ${matTipoTag(m.tipo)}${tipoDetalhe(m) && qtdDe(m) ? ` <small class="nt-mat-dica"><i class="bi ${tipoDetalhe(m) === 'impressora' ? 'bi-printer' : 'bi-rulers'}"></i>${esc(resumoDet(m))}</small>` : ''}</span>
          <span class="nt-mat-qtd">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-d="-1" aria-label="Menos ${esc(m.name)}"><i class="bi bi-dash-lg"></i></button>
            <b>${qtdDe(m)}</b>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-d="1" aria-label="Mais ${esc(m.name)}"><i class="bi bi-plus-lg"></i></button>
          </span>
        </div>`).join('');
    }
    pintarResumo();
  }
  // (10/12/2026) notebook para colaborador novo: a caixa aparece quando o pedido tem notebook
  const ehNotebook = (m) => !!m && m.tipo === 'equipamento' && (String(m.asset_type || '').toUpperCase() === 'NOTEBOOK' || /notebook|laptop/i.test(m.name || ''));
  let colabPadraoFeito = '';
  function pintarColab() {
    const box = document.getElementById('nt-colab-box');
    if (!box) return;
    let junto = []; try { junto = itensJunto; } catch { /* ainda não existe */ }
    const tem = ehMaterial ? (materiais || []).some((m) => qtdDe(m) > 0 && ehNotebook(m)) : junto.some((x) => ehNotebook(x.m));
    box.classList.toggle('d-none', !tem);
    // na categoria "Funcionário novo", já vem marcado Sim (uma vez por categoria)
    let cat = null; try { cat = catsData.find((x) => String(x.id) === String(pickedSimple)); } catch { /* sem categoria */ }
    if (tem && cat && colabPadraoFeito !== String(cat.id) && /funcion[aá]rio novo/i.test(cat.name || '')) {
      colabPadraoFeito = String(cat.id);
      box.querySelector('input[name="nt-colab"][value="sim"]').checked = true;
    }
    const sim = tem && (box.querySelector('input[name="nt-colab"]:checked') || {}).value === 'sim';
    document.getElementById('nt-colab-dados').classList.toggle('d-none', !sim);
  }
  document.querySelectorAll('input[name="nt-colab"]').forEach((r) => r.addEventListener('change', pintarColab));
  // máscara do WhatsApp: (31) 98765-4321
  document.getElementById('nt-colab-zap').addEventListener('input', (e) => {
    const d = e.target.value.replace(/\D/g, '').slice(0, 11);
    e.target.value = d.length > 7 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d;
  });
  function pintarResumo() {
    pintarColab();
    const box = document.getElementById('nt-mat-resumo');
    if (!box || !materiais) return;
    const escolhidos = materiais.filter((m) => qtdDe(m) > 0);
    if (!escolhidos.length && !sugestoes.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<b><i class="bi bi-bag-check"></i> Seu pedido:</b>
      ${escolhidos.map((m) => (tipoDetalhe(m)
    ? (detalhes[m.id] || []).map((l) => `<span class="nt-res-it ${GRUPO_TIPO[m.tipo] || ''}">${l.quantity}× ${esc(m.name)} <em>${esc(l.rotulo)}</em><button type="button" data-tirar-det="${m.id}" data-k="${esc(l.k)}" aria-label="Tirar ${esc(m.name)} ${esc(l.rotulo)}">×</button></span>`).join('')
    : `<span class="nt-res-it ${GRUPO_TIPO[m.tipo] || ''}">${qtds[m.id]}× ${esc(m.name)}<button type="button" data-tirar="${m.id}" aria-label="Tirar ${esc(m.name)}">×</button></span>`)).join('')}
      ${sugestoes.map((s, i) => `<span class="nt-res-it sug">${s.quantity}× ${esc(s.name)} <em>sugestão</em><button type="button" data-tirar-sug="${i}" aria-label="Tirar ${esc(s.name)}">×</button></span>`).join('')}`;
    box.querySelectorAll('[data-tirar]').forEach((b) => b.addEventListener('click', () => { qtds[b.dataset.tirar] = 0; pintarMateriais(); }));
    box.querySelectorAll('[data-tirar-sug]').forEach((b) => b.addEventListener('click', () => { sugestoes.splice(Number(b.dataset.tirarSug), 1); pintarResumo(); }));
    box.querySelectorAll('[data-tirar-det]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.tirarDet; detalhes[id] = (detalhes[id] || []).filter((l) => l.k !== b.dataset.k); pintarMateriais();
    }));
  }

  // ---------- detalhe do item: impressora (toner / cilindro) e metragem (cabos) ----------
  //   ao pôr o item no pedido abre uma janelinha: para qual impressora do local é o toner? de quantos metros é o cabo?
  //   O mesmo material pode ir em várias linhas (ex.: 2 cabos de 3 m e 1 de 10 m).
  const detalhes = {}; // material_id -> [{ k, quantity, metragem, para_asset_id, rotulo }]
  const METROS = [1, 1.5, 2, 3, 5, 10, 15, 20];
  const fmtM = (v) => `${String(v).replace('.', ',')} m`;
  const tipoDetalhe = (m) => {
    const n = semAcento(m.name);
    if (/toner|cartucho|cilindro|drum|unidade de imagem|fotocondutor/.test(n)) return 'impressora';
    if (m.tipo === 'periferico' && /\bcabo/.test(n)) return 'metragem';
    return null;
  };
  const qtdDe = (m) => (tipoDetalhe(m) ? (detalhes[m.id] || []).reduce((s, l) => s + l.quantity, 0) : (qtds[m.id] || 0));
  const ehImpressora = (a) => a.type === 'PRINTER' || /impressora|multifuncional/.test(semAcento(a.name));
  const mudarLinha = (m, linha, d) => {
    const ls = detalhes[m.id] || [];
    let l = ls.find((x) => x.k === linha.k);
    if (!l) { if (d <= 0) return; l = { ...linha, quantity: 0 }; ls.push(l); }
    l.quantity = Math.min(999, Math.max(0, l.quantity + d));
    detalhes[m.id] = ls.filter((x) => x.quantity > 0);
  };
  const resumoDet = (m) => (detalhes[m.id] || []).map((l) => `${l.quantity}× ${l.rotulo}`).join(' · ');
  function abrirDetalhe(m) {
    const tipo = tipoDetalhe(m);
    const locSel = document.getElementById('nt-location');
    const loc = locSel.value;
    const locNome = loc ? (locSel.selectedOptions[0]?.textContent || '').trim() : '';
    const md = document.createElement('div');
    md.className = 'modal fade nt-det-modal';
    md.tabIndex = -1;
    md.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title"><i class="bi ${tipo === 'impressora' ? 'bi-printer' : 'bi-rulers'} me-2"></i>${tipo === 'impressora' ? 'Para qual impressora?' : 'De quantos metros?'}</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <div class="nt-det-item"><span class="nt-det-ico"><i class="bi ${iconeMat(m)}"></i></span><span><b>${esc(m.name)}</b>
          <small>${tipo === 'impressora' ? (Inv.ligado() ? 'Escolha a impressora que vai receber. Cada impressora usa o seu modelo.' : 'Escreva qual impressora vai receber. Cada impressora usa o seu modelo.') : 'Escolha o tamanho. Dá para pedir cabos de tamanhos diferentes.'}</small></span></div>
        <div id="nt-det-corpo"></div>
      </div>
      <div class="modal-footer"><span class="me-auto small text-muted" id="nt-det-total"></span><button type="button" class="btn btn-primary" data-bs-dismiss="modal">Pronto</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const modal = new bootstrap.Modal(md);
    const corpo = md.querySelector('#nt-det-corpo');
    const linhas = {}; // k -> linha
    const qtdLinha = (k) => ((detalhes[m.id] || []).find((x) => x.k === k) || {}).quantity || 0;
    const contador = (k) => `<span class="nt-det-qtd"><button type="button" class="btn btn-sm btn-outline-secondary" data-dd="-1" data-k="${esc(k)}" aria-label="Um a menos"><i class="bi bi-dash-lg"></i></button><b>${qtdLinha(k)}</b><button type="button" class="btn btn-sm btn-outline-secondary" data-dd="1" data-k="${esc(k)}" aria-label="Um a mais"><i class="bi bi-plus-lg"></i></button></span>`;
    const impressoras = ativosCache.filter((a) => ehImpressora(a) && !['ORDERED', 'DISPOSED', 'LOST'].includes(a.status));
    const pintar = () => {
      if (tipo === 'metragem') {
        const extras = (detalhes[m.id] || []).filter((l) => !METROS.includes(l.metragem)).map((l) => l.metragem);
        const todos = [...METROS, ...extras].sort((a, b) => a - b);
        todos.forEach((v) => { linhas[`m${v}`] = { k: `m${v}`, metragem: v, rotulo: fmtM(v) }; });
        corpo.innerHTML = `<div class="nt-det-grade">${todos.map((v) => `<div class="nt-det-linha ${qtdLinha(`m${v}`) ? 'on' : ''}"><b class="nt-det-m">${fmtM(v)}</b>${contador(`m${v}`)}</div>`).join('')}</div>
          <div class="nt-det-outra"><label for="nt-det-m">Outro tamanho</label>
            <input type="number" class="form-control form-control-sm" id="nt-det-m" min="0.5" max="300" step="0.5" placeholder="ex.: 25"><span>m</span>
            <button type="button" class="btn btn-sm btn-outline-primary" id="nt-det-add"><i class="bi bi-plus-lg"></i> Pôr no pedido</button></div>`;
        corpo.querySelector('#nt-det-add').addEventListener('click', () => {
          const v = Math.round(Number(String(corpo.querySelector('#nt-det-m').value).replace(',', '.')) * 10) / 10;
          if (!(v > 0 && v <= 300)) { erroCampo(corpo.querySelector('#nt-det-m'), 'Escolha de 0,5 a 300 metros.'); return; }
          mudarLinha(m, { k: `m${v}`, metragem: v, rotulo: fmtM(v) }, 1); pintar(); pintarMateriais();
        });
      } else if (!Inv.ligado()) {
        // (22/12/2026) sem o inventário não há lista de impressoras: a pessoa escreve qual é (modelo ou onde fica)
        const escritas = (detalhes[m.id] || []).filter((l) => l.para_texto);
        escritas.forEach((l) => { linhas[l.k] = l; });
        linhas.nao_sei = { k: 'nao_sei', para_asset_id: 'nao_sei', rotulo: 'impressora: não sei qual' };
        corpo.innerHTML = `${escritas.map((l) => `<div class="nt-det-linha on"><span class="nt-det-foto"><i class="bi bi-printer"></i></span>
              <span class="nt-det-rot"><b>${esc(l.para_texto)}</b></span>${contador(l.k)}</div>`).join('')}
          <div class="nt-det-outra nt-det-imp"><label for="nt-det-i">${escritas.length ? 'Outra impressora' : 'Qual impressora'}</label>
            <input type="text" class="form-control form-control-sm" id="nt-det-i" maxlength="80" placeholder="Modelo ou onde fica, ex.: Brother do caixa">
            <button type="button" class="btn btn-sm btn-outline-primary" id="nt-det-add"><i class="bi bi-plus-lg"></i> Pôr no pedido</button></div>
          <div class="nt-det-linha nao ${qtdLinha('nao_sei') ? 'on' : ''}"><span class="nt-det-foto"><i class="bi bi-question-lg"></i></span>
            <span class="nt-det-rot"><b>Não sei qual</b><small>A TI confere qual é a impressora.</small></span>${contador('nao_sei')}</div>`;
        const imp = corpo.querySelector('#nt-det-i');
        const por = () => {
          const v = imp.value.trim().replace(/\s+/g, ' ');
          if (v.length < 2) { erroCampo(imp, 'Escreva o modelo ou onde a impressora fica.'); return; }
          mudarLinha(m, { k: `t${v.toLowerCase()}`, para_texto: v, rotulo: `impressora: ${v}` }, 1); pintar(); pintarMateriais();
        };
        corpo.querySelector('#nt-det-add').addEventListener('click', por);
        imp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); por(); } });
      } else {
        const aqui = impressoras.filter((a) => loc && String(a.location_id || '') === String(loc));
        const outras = impressoras.filter((a) => !aqui.includes(a));
        const linhaImp = (a) => {
          const k = `a${a.id}`;
          linhas[k] = { k, para_asset_id: String(a.id), rotulo: `impressora ${a.asset_tag ? `${a.asset_tag} · ` : ''}${a.name}` };
          return `<div class="nt-det-linha imp ${qtdLinha(k) ? 'on' : ''}"><span class="nt-det-foto">${a.display_photo_id && typeof invPhotoUrl === 'function' ? `<img src="${invPhotoUrl(a.id, a.display_photo_id)}" alt="" loading="lazy">` : '<i class="bi bi-printer"></i>'}</span>
            <span class="nt-det-rot"><b>${esc(a.name)}</b><small>${a.asset_tag ? `<span class="nt-me-etq">${esc(a.asset_tag)}</span> ` : ''}${esc([a.model, a.location_name].filter(Boolean).join(' · '))}</small></span>${contador(k)}</div>`;
        };
        linhas.nao_sei = { k: 'nao_sei', para_asset_id: 'nao_sei', rotulo: 'impressora: não sei qual' };
        corpo.innerHTML = `${aqui.length ? `<div class="nt-det-gtit"><i class="bi bi-geo-alt"></i>Neste local${locNome ? ` · ${esc(locNome)}` : ''}</div>${aqui.map(linhaImp).join('')}`
          : `<div class="nt-det-aviso"><i class="bi bi-info-circle"></i>${loc ? `Nenhuma impressora cadastrada em <b>${esc(locNome)}</b>.` : 'Escolha a localização do chamado para ver as impressoras dela.'} Escolha outra abaixo ou "Não sei qual".</div>`}
          ${outras.length ? `<details class="nt-det-outras" ${aqui.length ? '' : 'open'}><summary>${aqui.length ? 'Impressoras de outros locais' : 'Impressoras da empresa'} (${outras.length})</summary>${outras.map(linhaImp).join('')}</details>` : ''}
          <div class="nt-det-linha nao ${qtdLinha('nao_sei') ? 'on' : ''}"><span class="nt-det-foto"><i class="bi bi-question-lg"></i></span>
            <span class="nt-det-rot"><b>Não sei qual / não está na lista</b><small>A TI confere qual é a impressora.</small></span>${contador('nao_sei')}</div>`;
      }
      const total = qtdDe(m);
      md.querySelector('#nt-det-total').textContent = total ? `${total} no pedido: ${resumoDet(m)}` : 'Nada escolhido ainda.';
    };
    corpo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dd]');
      if (!b || !linhas[b.dataset.k]) return;
      mudarLinha(m, linhas[b.dataset.k], Number(b.dataset.dd));
      pintar(); pintarMateriais();
    });
    // só uma impressora no local e nada escolhido ainda: já põe 1 nela (dá para mudar)
    if (tipo === 'impressora' && !qtdDe(m)) {
      const aqui = impressoras.filter((a) => loc && String(a.location_id || '') === String(loc));
      if (aqui.length === 1) mudarLinha(m, { k: `a${aqui[0].id}`, para_asset_id: String(aqui[0].id), rotulo: `impressora ${aqui[0].asset_tag ? `${aqui[0].asset_tag} · ` : ''}${aqui[0].name}` }, 1);
    }
    pintar();
    md.addEventListener('hidden.bs.modal', () => { md.remove(); pintarMateriais(); });
    modal.show();
  }

  // ---------- solicitar manutenção ----------
  //   só equipamentos com etiqueta (periféricos e consumíveis não entram); vale o do local e o que está com a
  //   pessoa (ex.: o notebook de quem roda os postos). O chamado já abre a manutenção do equipamento.
  //   A escolha é numa janela: primeiro os sugeridos (com você, no seu local, no local do chamado),
  //   com busca pelo nome ou pela etiqueta digitada (ex.: ORC-0101).
  let equipsManut = [];
  function modoManutencao(on) {
    ehManut = on;
    document.getElementById('nt-manut-box').classList.toggle('d-none', !on);
    textosPasso2();
    if (on) pintarManut();
  }
  const tagNorm = (s) => semAcento(s).replace(/[\s\-_.]/g, '');
  const ondeEquip = (a) => {
    const partes = [];
    if (a.location_name) partes.push(`<i class="bi bi-geo-alt"></i>${esc(a.location_name)}`);
    if (a.responsible_name) partes.push(`<i class="bi bi-person"></i>com ${String(a.responsible_user_id || '') === String(user.id) ? 'você' : esc(a.responsible_name)}`);
    return partes.join(' · ') || '<i class="bi bi-question-circle"></i>sem local';
  };
  const fotoEquip = (a) => (a.display_photo_id && typeof invPhotoUrl === 'function'
    ? `<img src="${invPhotoUrl(a.id, a.display_photo_id)}" alt="" loading="lazy">`
    : `<i class="bi ${window.Jogo ? Jogo.icone(a) : Item.icone(a.type)}"></i>`);
  // o botão mostra o equipamento escolhido (ou o convite para escolher)
  function pintarEscolhaManut() {
    const btn = document.getElementById('nt-manut-btn');
    const a = equipsManut.find((x) => String(x.id) === document.getElementById('nt-manut-equip').value);
    const naoSei = document.getElementById('nt-manut-equip').value === 'nao_sei';
    btn.classList.toggle('tem', !!a || naoSei);
    document.getElementById('nt-manut-naosei')?.classList.toggle('d-none', naoSei);
    btn.innerHTML = naoSei
      ? `<span class="nt-me-foto"><i class="bi bi-question-lg"></i></span>
         <span class="nt-me-tx"><b>Não sei o número da etiqueta</b><small>A TI vê qual é o equipamento, marca no chamado e a manutenção abre</small></span>
         <span class="nt-me-acao"><i class="bi bi-arrow-repeat"></i>Escolher</span>`
      : a
      ? `<span class="nt-me-foto">${fotoEquip(a)}</span>
         <span class="nt-me-tx"><b>${esc(a.name)}</b><small>${a.asset_tag ? `<span class="nt-me-etq">${esc(a.asset_tag)}</span>` : ''}${ondeEquip(a)}</small></span>
         <span class="nt-me-acao"><i class="bi bi-arrow-repeat"></i>Trocar</span>`
      : `<span class="nt-me-foto"><i class="bi bi-search"></i></span>
         <span class="nt-me-tx"><b>Escolher o equipamento</b><small>Busque pelo nome ou digite a etiqueta (ex.: ORC-0101)</small></span>
         <span class="nt-me-acao"><i class="bi bi-box-arrow-up-right"></i>Escolher</span>`;
  }
  function pintarManut() {
    if (!ehManut) return;
    const campo = document.getElementById('nt-manut-equip');
    const atual = campo.value || (preAsset ? String(preAsset) : '');
    equipsManut = ativosCache.filter((a) => Item.ehEquipamento(a) && !['ORDERED', 'DISPOSED', 'LOST'].includes(a.status));
    const ainda = equipsManut.find((a) => String(a.id) === atual && !a.manut_status);
    campo.value = ainda ? atual : atual === 'nao_sei' ? 'nao_sei' : '';
    pintarEscolhaManut();
    document.getElementById('nt-manut-vazio').classList.toggle('d-none', equipsManut.length > 0);
  }
  function abrirEscolhaManut() {
    const loc = document.getElementById('nt-location').value;
    const locNome = loc ? (document.getElementById('nt-location').selectedOptions[0]?.textContent || '').trim() : '';
    const meuLocal = user.location_id ? String(user.location_id) : '';
    const comigo = (a) => String(a.responsible_user_id || '') === String(user.id);
    const noMeuLocal = (a) => meuLocal && String(a.location_id || '') === meuLocal;
    const noLocal = (a) => loc && String(a.location_id || '') === String(loc);
    // quanto menor, mais perto da pessoa
    const perto = (a) => (comigo(a) ? 0 : noMeuLocal(a) ? 1 : noLocal(a) ? 2 : 3);
    const escolhido = document.getElementById('nt-manut-equip').value;
    const m = document.createElement('div');
    m.className = 'modal fade nt-me-modal';
    m.tabIndex = -1;
    m.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title"><i class="bi bi-tools me-2"></i>Qual equipamento precisa de manutenção?</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-header nt-me-cab">
        <div class="nt-me-busca"><i class="bi bi-search"></i>
          <input class="form-control" id="nt-me-q" placeholder="Buscar pelo nome ou digitar a etiqueta da ORCIM ou da empresa" autocomplete="off" inputmode="search" aria-label="Buscar equipamento ou digitar a etiqueta"></div>
        <div class="nt-me-dica"><i class="bi bi-upc"></i>Vale a etiqueta da ORCIM ou a da empresa, a que estiver colada no equipamento. Só aparecem equipamentos com etiqueta (computador, notebook, impressora...).</div>
      </div>
      <div class="modal-body"><div id="nt-me-lista" class="nt-me-lista"></div></div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    const lista = m.querySelector('#nt-me-lista');
    const inp = m.querySelector('#nt-me-q');
    const item = (a, achouEtq) => `<button type="button" class="nt-me-item${String(a.id) === escolhido ? ' sel' : ''}${achouEtq ? ' achou' : ''}" data-id="${a.id}" ${a.manut_status ? 'disabled' : ''}>
        <span class="nt-me-foto">${fotoEquip(a)}</span>
        <span class="nt-me-tx"><b>${esc(a.name)}</b><small>${ondeEquip(a)}${a.model ? ` · ${esc(a.model)}` : ''}</small></span>
        ${a.manut_status ? '<span class="nt-me-ja"><i class="bi bi-tools"></i>Já está em manutenção</span>' : ''}
        <span class="nt-me-etq${a.asset_tag ? '' : a.etiqueta_empresa ? ' emp' : ' sem'}" title="${a.asset_tag ? 'Etiqueta da ORCIM' : a.etiqueta_empresa ? 'Etiqueta da empresa' : ''}">${a.asset_tag ? esc(String(a.asset_tag).toUpperCase()) : a.etiqueta_empresa ? `<i class="bi bi-tag-fill"></i> ${esc(String(a.etiqueta_empresa).toUpperCase())}` : 'sem etiqueta'}</span>
      </button>`;
    const grupo = (tit, ico, itens, achouEtq) => (itens.length ? `<div class="nt-me-grupo"><div class="nt-me-gtit"><i class="bi ${ico}"></i>${tit}<span>${itens.length}</span></div>
      ${itens.map((a) => item(a, achouEtq)).join('')}</div>` : '');
    const ordenar = (arr) => arr.slice().sort((a, b) => perto(a) - perto(b) || Number(!!a.manut_status) - Number(!!b.manut_status)
      || String(a.asset_tag || '~').localeCompare(String(b.asset_tag || '~'), 'pt-BR', { numeric: true }) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
    const LIMITE_OUTROS = 30;
    // (10/12/2026) não sabe a etiqueta: a TI marca depois
    const naoSeiHtml = `<button type="button" class="nt-me-item nt-me-naosei${escolhido === 'nao_sei' ? ' sel' : ''}" data-naosei="1">
        <span class="nt-me-foto"><i class="bi bi-question-lg"></i></span>
        <span class="nt-me-tx"><b>Não sei o número da etiqueta</b><small>O chamado abre assim mesmo: a TI vê qual é o equipamento, marca no chamado e a manutenção abre</small></span></button>`;
    const pintar = () => {
      const q = inp.value.trim();
      if (!equipsManut.length) {
        lista.innerHTML = naoSeiHtml + '<div class="nt-me-vazio"><i class="bi bi-info-circle"></i>Não achamos equipamentos com etiqueta para você nesta empresa. Fale com a TI.</div>';
        return;
      }
      if (!q) {
        // sem busca: primeiro o que deve estar com a pessoa (cadastro dela e local do chamado)
        const usados = new Set();
        const pega = (f) => ordenar(equipsManut.filter((a) => !usados.has(a) && f(a))).map((a) => { usados.add(a); return a; });
        const g1 = pega(comigo);
        const g2 = pega(noMeuLocal);
        const g3 = pega(noLocal);
        const resto = ordenar(equipsManut.filter((a) => !usados.has(a)));
        const sug = g1.length + g2.length + g3.length;
        lista.innerHTML = naoSeiHtml + (sug ? '<div class="nt-me-sug"><i class="bi bi-stars"></i>Sugeridos para você, pelo seu cadastro e pelo local do chamado</div>' : '')
          + grupo('Com você', 'bi-person-check', g1)
          + grupo(`No seu local${user.location_name ? ` · ${esc(user.location_name)}` : ''}`, 'bi-house', g2)
          + grupo(`No local do chamado${locNome ? ` · ${esc(locNome)}` : ''}`, 'bi-geo-alt', g3)
          + grupo(sug ? 'Outros equipamentos' : 'Equipamentos', 'bi-pc-display', resto.slice(0, LIMITE_OUTROS))
          + (resto.length > LIMITE_OUTROS ? `<div class="nt-me-mais"><i class="bi bi-search"></i>Mais ${resto.length - LIMITE_OUTROS} equipamentos: digite o nome ou a etiqueta para achar.</div>` : '');
        return;
      }
      // com busca: etiqueta igual primeiro; depois etiqueta parecida; depois nome, modelo, local e dono
      const qt = tagNorm(q);
      const palavras = semAcento(q).split(/\s+/).filter(Boolean);
      const nota = (a) => {
        const ts = [tagNorm(a.asset_tag), tagNorm(a.etiqueta_empresa)].filter(Boolean);
        if (qt && ts.some((t) => t === qt)) return 0;
        if (qt && ts.some((t) => t.startsWith(qt))) return 1;
        if (qt && qt.length >= 2 && ts.some((t) => t.includes(qt))) return 2;
        const tudo = semAcento([a.name, a.asset_tag, a.etiqueta_empresa, a.model, a.brand, a.serial_number, a.location_name, a.responsible_name].filter(Boolean).join(' '));
        return palavras.every((p) => tudo.includes(p)) ? 3 : -1;
      };
      const achados = equipsManut.map((a) => ({ a, n: nota(a) })).filter((x) => x.n >= 0)
        .sort((x, y) => x.n - y.n || perto(x.a) - perto(y.a) || String(x.a.name).localeCompare(String(y.a.name), 'pt-BR'));
      const exatos = achados.filter((x) => x.n === 0).map((x) => x.a);
      const outros = achados.filter((x) => x.n > 0).map((x) => x.a);
      if (!achados.length) {
        lista.innerHTML = naoSeiHtml + `<div class="nt-me-vazio"><i class="bi bi-upc-scan"></i><b>Nada encontrado para "${esc(q)}".</b>
          Confira a etiqueta colada no equipamento (ex.: ORC-0101) ou busque pelo nome. Se o equipamento não tiver etiqueta, escolha outra categoria (ex.: Computador com problema).</div>`;
        return;
      }
      lista.innerHTML = grupo('Etiqueta encontrada', 'bi-upc-scan', exatos, true)
        + grupo(exatos.length ? 'Parecidos' : `Resultados para "${esc(q)}"`, 'bi-search', outros.slice(0, 50));
    };
    lista.addEventListener('click', (e) => {
      const b = e.target.closest('.nt-me-item');
      if (!b || b.disabled) return;
      document.getElementById('nt-manut-equip').value = b.dataset.naosei ? 'nao_sei' : b.dataset.id;
      pintarEscolhaManut();
      modal.hide();
    });
    inp.addEventListener('input', pintar);
    inp.addEventListener('keydown', (e) => {
      // Enter escolhe o primeiro (a etiqueta digitada, quando bate); seta para baixo vai para a lista
      if (e.key === 'Enter') { e.preventDefault(); lista.querySelector('.nt-me-item:not([disabled])')?.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); lista.querySelector('.nt-me-item:not([disabled])')?.focus(); }
    });
    lista.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      const itens = [...lista.querySelectorAll('.nt-me-item:not([disabled])')];
      const i = itens.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      if (e.key === 'ArrowUp' && i === 0) inp.focus(); else itens[Math.max(0, Math.min(itens.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
    });
    m.addEventListener('shown.bs.modal', () => inp.focus());
    m.addEventListener('hidden.bs.modal', () => { m.remove(); document.getElementById('nt-manut-btn').focus(); });
    pintar();
    modal.show();
  }
  document.getElementById('nt-manut-btn').addEventListener('click', abrirEscolhaManut);
  // (07/12/2026) Antes de abrir: a categoria com checklist abre o pop-up antes (a equipe de TI não vê). O resultado vai
  //   junto com o chamado; "Resolveu!" fecha sem abrir chamado; o X volta para escolher outra categoria.
  const antesFeito = {};
  async function escolherCategoria(id) {
    const c0 = catsData.find((x) => String(x.id) === String(id)) || {};
    if (window.ChecklistAntes && ChecklistAntes.ativo(c0) && !Roles.isStaff(user) && !antesFeito[c0.id]) {
      const r = await ChecklistAntes.abrir(c0);
      if (!r) return;
      if (r.resultado === 'resolveu') { resolveuSozinho(c0); return; }
      antesFeito[c0.id] = r;
    }
    const box = document.getElementById('nt-cat-box');
    pickedSimple = String(id);
    box.querySelectorAll('.nt-simple').forEach((x) => {
      const on = x.dataset.id === pickedSimple;
      x.classList.toggle('btn-primary', on); x.classList.toggle('btn-outline-secondary', !on); x.setAttribute('aria-pressed', String(on));
    });
    const c = catsData.find((x) => String(x.id) === pickedSimple) || {};
    document.getElementById('nt-net').classList.toggle('d-none', !/internet/.test(semAcento(c.name))); // (09/12/2026) teste de internet
    modoMaterial(!!c.is_material);
    modoManutencao(!!c.is_manutencao);
    pintarExtra(c);
    atualizarEquip();
    verParecidos();
  }

  // (22/12/2026) Chamado parecido: o mesmo tipo de problema já aberto no mesmo local. Só avisa: quem tem outro problema segue
  //   abrindo. O chamado de um colega que a pessoa não pode ver aparece sem número, título nem nome.
  let pedidoParecidos = 0;
  async function verParecidos() {
    const box = document.getElementById('nt-parecidos');
    if (!box) return;
    const vez = ++pedidoParecidos;
    const loc = document.getElementById('nt-location').value;
    if (!pickedSimple || !loc) { box.innerHTML = ''; return; }
    let r = null;
    try { r = await API.get(`/tickets/parecidos?location_id=${encodeURIComponent(loc)}&categoria=${encodeURIComponent(pickedSimple)}`); } catch { /* é só um aviso: sem ele, o chamado abre do mesmo jeito */ }
    if (vez !== pedidoParecidos || !document.body.contains(box)) return; // trocou de tipo ou de local enquanto buscava
    const itens = (r && r.itens) || [];
    if (!itens.length) { box.innerHTML = ''; return; }
    const vistos = itens.filter((x) => x.id);
    box.innerHTML = `<section class="nt-parecidos" aria-label="Chamado parecido já aberto">
      <b class="nt-par-tit"><i class="bi bi-files"></i> ${itens.length === 1 ? 'Já existe um chamado parecido' : `Já existem ${itens.length} chamados parecidos`} neste local</b>
      <ul>${itens.map((x) => (x.id
    ? `<li><a href="#/tickets/${x.id}" target="_blank" rel="noopener"><span class="nt-par-l1">${ingresso(x.id)} <b>${esc(x.title)}</b></span>
          <small>${x.meu ? 'aberto por você ' : 'aberto '}${fmt.timeAgo(x.created_at)} · ${esc(LABELS.status[x.status] || '')}${x.tecnico ? ` · com ${esc(x.tecnico)}` : ''}</small></a>
          <span class="nt-par-ver">Ver <i class="bi bi-box-arrow-up-right"></i></span></li>`
    : `<li><span class="nt-par-l1"><i class="bi bi-person"></i> Um colega abriu um chamado de <b>${esc(r.tipo || '')}</b></span><small>${fmt.timeAgo(x.created_at)} · ${esc(LABELS.status[x.status] || '')} · a TI já sabe</small></li>`)).join('')}</ul>
      <small class="nt-par-pe">${vistos.length ? 'É o mesmo problema? Escreva nele, em vez de abrir outro. Se for outro, é só continuar.' : 'Se for o mesmo problema, não precisa abrir outro. Se for diferente, é só continuar.'}</small></section>`;
  }

  // (07/12/2026) O que o chamado pode incluir (Cadastros > Categorias, chaves "Pedido de materiais" e "Manutenção"):
  //   logo abaixo do cartão escolhido aparecem os botões. Materiais: o catálogo numa janela (PedidoItens) e os itens
  //   entram no mesmo chamado (Meus pedidos, rota, entrega). Manutenção: escolher o equipamento (a mesma janela de
  //   Solicitar manutenção) e a manutenção abre junto com o chamado. Trocar de categoria ou de empresa limpa.
  let juntoCat = null;
  let itensJunto = []; // [{ m, qtd }]
  let manutJunto = ''; // id do equipamento
  let reservaJunto = false; // precisa de um equipamento reserva enquanto este está no conserto
  function limparJunto() { juntoCat = null; itensJunto = []; manutJunto = ''; reservaJunto = false; document.getElementById('nt-extra')?.remove(); }
  const equipsDoChamado = () => ativosCache.filter((a) => Item.ehEquipamento(a) && !['ORDERED', 'DISPOSED', 'LOST'].includes(a.status));
  function pintarExtra(c) {
    document.getElementById('nt-extra')?.remove();
    document.querySelectorAll('.nt-cat-grid.com-extra').forEach((g) => g.classList.remove('com-extra'));
    const ex = c.extras || {};
    const comum = !c.is_material && !c.is_manutencao;
    const podeMat = comum && !!ex.materiais;
    const podeMan = comum && !!ex.manutencao;
    if (juntoCat !== String(c.id)) { itensJunto = []; manutJunto = ''; reservaJunto = false; juntoCat = String(c.id); }
    if (!podeMat && !podeMan) return;
    const card = document.querySelector(`#nt-cat-box .nt-simple[data-id="${c.id}"]`);
    if (!card) return;
    const eq = manutJunto ? ativosCache.find((a) => String(a.id) === manutJunto) : null;
    const d = document.createElement('div');
    d.id = 'nt-extra';
    d.className = 'nt-extra';
    d.innerHTML = `<div class="nt-extra-tit"><i class="bi bi-plus-circle"></i> Este chamado também pode incluir:</div>
      <div class="nt-extra-bts">
        ${podeMat ? (itensJunto.length ? `<div class="nt-extra-it"><i class="bi bi-bag-check"></i>
            <span><b>Pedido de materiais:</b> ${itensJunto.map((x) => `${x.qtd}× ${esc(x.m.name)}`).join(', ')}</span>
            <button type="button" class="btn btn-sm btn-link p-0" data-junto="mat">Alterar</button>
            <button type="button" class="btn btn-sm btn-link text-danger p-0" data-junto="mat-tira">Tirar</button></div>`
          : '<button type="button" class="btn btn-sm btn-outline-primary" data-junto="mat"><i class="bi bi-bag-plus"></i> Incluir pedido de materiais</button>') : ''}
        ${podeMan ? (eq || manutJunto === 'nao_sei' ? `<div class="nt-extra-it"><i class="bi bi-tools"></i>
            <span><b>Manutenção:</b> ${eq ? `${esc(eq.name)}${eq.asset_tag ? ` <span class="nt-me-etq">${esc(eq.asset_tag)}</span>` : ''}` : 'não sei o número da etiqueta (a TI marca depois)'}</span>
            <button type="button" class="btn btn-sm btn-link p-0" data-junto="man">Trocar</button>
            <button type="button" class="btn btn-sm btn-link text-danger p-0" data-junto="man-tira">Tirar</button>
            <label class="nt-extra-res"><input type="checkbox" class="form-check-input" data-reserva ${reservaJunto ? 'checked' : ''}>
              Precisa de um equipamento reserva enquanto este está no conserto</label></div>`
          : '<button type="button" class="btn btn-sm btn-outline-primary" data-junto="man"><i class="bi bi-tools"></i> Incluir manutenção de equipamento</button>') : ''}
      </div>`;
    card.after(d);
    card.parentElement.classList.add('com-extra');
    d.querySelector('[data-reserva]')?.addEventListener('change', (e) => { reservaJunto = e.target.checked; });
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-junto]');
      if (!b) return;
      const acao = b.dataset.junto;
      if (acao === 'mat') {
        const r = await PedidoItens.escolher({ titulo: `Pedido de materiais: ${c.name}`, itens: itensJunto,
          texto: 'Escolha no catálogo o que vai junto com este chamado. Os itens seguem pelo pedido e você acompanha a entrega em Meus pedidos.' });
        if (r) itensJunto = r;
      } else if (acao === 'mat-tira') itensJunto = [];
      else if (acao === 'man-tira') { manutJunto = ''; reservaJunto = false; }
      else if (acao === 'man') {
        equipsManut = equipsDoChamado();
        const campo = document.getElementById('nt-manut-equip');
        campo.value = manutJunto;
        abrirEscolhaManut();
        const mm = [...document.querySelectorAll('.nt-me-modal')].pop();
        if (mm) {
          await new Promise((ok) => mm.addEventListener('hidden.bs.modal', ok, { once: true }));
          manutJunto = campo.value || manutJunto;
          campo.value = '';
        }
      }
      pintarExtra(c);
      pintarColab();
    });
  }

  // (10/12/2026) atalho "Não sei o número da etiqueta" (Solicitar manutenção)
  document.getElementById('nt-manut-naosei')?.addEventListener('click', () => { document.getElementById('nt-manut-equip').value = 'nao_sei'; pintarEscolhaManut(); });

  // resolveu pelo checklist: não abre chamado
  function resolveuSozinho(c) {
    el.innerHTML = `
      <div class="row justify-content-center"><div class="col-lg-7">
        <div class="card panel-card text-center"><div class="card-body py-5">
          <i class="bi bi-emoji-smile text-success" style="font-size:3rem"></i>
          <h4 class="mt-2">Que bom que resolveu!</h4>
          <p class="text-muted">Não precisou abrir chamado para <b>${esc(c.name || '')}</b>. Se o problema voltar, é só abrir um chamado.</p>
          <div class="d-flex flex-wrap gap-2 justify-content-center">
            <a class="btn btn-primary" href="#/mine"><i class="bi bi-ticket-detailed me-1"></i> Meus chamados</a>
            <button type="button" class="btn btn-outline-primary" id="nt-outro"><i class="bi bi-plus-lg me-1"></i> Abrir um chamado</button>
          </div>
        </div></div>
      </div></div>`;
    document.getElementById('nt-outro').onclick = () => Views.newTicket(el);
  }

  // ---------- termômetro (urgência e prazo) ----------
  // Clicar ou arrastar na barra escolhe o ponto mais perto; passar o mouse (ou arrastar) mostra a prévia.
  function ligarTermometro(termo, pts, { escolher, previa }) {
    const maisPerto = (x) => {
      let melhor = 0; let dist = Infinity;
      pts.forEach((p, i) => { const b = p.getBoundingClientRect(); const d = Math.abs(b.left + b.width / 2 - x); if (d < dist) { dist = d; melhor = i; } });
      return melhor;
    };
    let arrastando = false;
    termo.addEventListener('pointerdown', (e) => {
      arrastando = true; try { termo.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
      const i = maisPerto(e.clientX); escolher(i); if (previa) previa(i);
    });
    termo.addEventListener('pointermove', (e) => {
      if (!arrastando && e.pointerType !== 'mouse') return;
      const i = maisPerto(e.clientX); if (arrastando) escolher(i); if (previa) previa(i);
    });
    const soltar = () => { arrastando = false; };
    termo.addEventListener('pointerup', soltar); termo.addEventListener('pointercancel', soltar);
    termo.addEventListener('pointerleave', () => { if (!arrastando && previa) previa(null); });
  }
  // pinta a barra até o ponto i (null = nenhum) na cor dele
  function marcarTermometro(box, pts, i, tomVar) {
    if (i == null) { box.style.removeProperty('--nivel'); box.style.removeProperty('--sel'); }
    else { box.style.setProperty('--nivel', i + 1); box.style.setProperty('--sel', `var(--${tomVar})`); }
    pts.forEach((p, j) => { p.classList.toggle('on', i != null && j <= i); p.classList.toggle('atual', j === i); });
  }

  // ---------- data de necessidade (opcional) ----------
  // Termômetro do "Sem pressa" (padrão) até "Hoje"; "Escolher o dia" fica num botão separado e abre o calendário.
  // O mostrador em cima conta quantos chamados em aberto (de todas as empresas, só o número) já precisam
  // ficar prontos naquele dia ou até sexta, para a pessoa ter noção do movimento da TI.
  const dIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const prazoTxt = document.getElementById('nt-prazo-txt');
  const calBox = document.getElementById('nt-cal');
  const prazoBox = document.getElementById('nt-prazo-t');
  const mostra = document.getElementById('nt-prazo-mostra');
  let calendario = null;
  let prazo = null; // 'AAAA-MM-DD' ou null (sem pressa / não informado)
  let escolhaPrazo = 'sem';
  const hoje0 = new Date(); hoje0.setHours(12, 0, 0, 0);
  const maisDias = (n) => { const d = new Date(hoje0); d.setDate(d.getDate() + n); return d; };
  const sexta = maisDias((5 - hoje0.getDay() + 7) % 7);
  const PRAZOS = [
    { k: 'sem', nome: 'Sem pressa', tom: 'u-req', ico: 'bi-cup-hot', data: null },
    { k: 'semana', nome: 'Até sexta', tom: 'u-slow', ico: 'bi-calendar-week', data: dIso(sexta) },
    { k: 'amanha', nome: 'Amanhã', tom: 'u-soon', ico: 'bi-calendar-plus', data: dIso(maisDias(1)) },
    { k: 'hoje', nome: 'Hoje', tom: 'u-stop', ico: 'bi-lightning-charge-fill', data: dIso(hoje0) },
  ];
  const diaCurto = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace('.', '');
  prazoBox.style.setProperty('--n', PRAZOS.length);
  prazoBox.querySelector('.nt-termo').insertAdjacentHTML('beforeend',
    PRAZOS.map((p, i) => `<span class="nt-termo-pt ${p.tom}" style="--i:${i}"></span>`).join(''));
  prazoBox.querySelector('.nt-prazo-rots').innerHTML = PRAZOS.map((p) => `
    <button type="button" class="nt-prazo-rot ${p.tom}" data-prazo="${p.k}" aria-pressed="false">
      <b><i class="bi ${p.ico}"></i>${p.nome}</b><small>${p.data ? diaCurto(p.data) : 'sem data'}</small></button>`).join('');
  const ptsPrazo = [...prazoBox.querySelectorAll('.nt-termo-pt')];
  // contagem por dia (vem uma vez; um dia do calendário fora da faixa é buscado na hora)
  const contas = {};
  const somar = (de, ate) => { let n = 0; for (let d = new Date(de + 'T12:00:00'); dIso(d) <= ate; d.setDate(d.getDate() + 1)) n += contas[dIso(d)] || 0; return n; };
  const carregarContas = (de, ate) => API.get(`/tickets/calendar/load?from=${de}&to=${ate}`)
    .then((r) => { for (let d = new Date(de + 'T12:00:00'); dIso(d) <= ate; d.setDate(d.getDate() + 1)) contas[dIso(d)] = Number((r || {})[dIso(d)]) || 0; return true; })
    .catch(() => false);
  // mostrador: meia-lua com ponteiro (movimento por dia) e o número
  const MOV = [[0, 'dia tranquilo', 'mv-0'], [3, 'pouco movimento', 'mv-1'], [6, 'movimentado', 'mv-2'], [Infinity, 'bem cheio', 'mv-3']];
  const SEMANA_MV = { 'mv-0': 'semana tranquila', 'mv-1': 'pouco movimento', 'mv-2': 'semana movimentada', 'mv-3': 'semana bem cheia' };
  const pintarMostra = (k, dia) => {
    const p = PRAZOS.find((x) => x.k === k);
    const i = PRAZOS.indexOf(p);
    mostra.dataset.lado = k === 'dia' || i === PRAZOS.length - 1 ? 'fim' : i === 0 ? 'ini' : 'meio';
    mostra.style.setProperty('--i', k === 'dia' ? PRAZOS.length - 1 : i);
    if (k === 'sem') {
      mostra.className = 'nt-prazo-mostra mv-sem';
      mostra.innerHTML = '<i class="bi bi-cup-hot nt-pm-ico"></i><span><b>Sem data</b><small>a equipe atende pela urgência</small></span>';
      return;
    }
    const ate = k === 'dia' ? dia : p.data;
    const de = k === 'semana' ? dIso(hoje0) : ate;
    if (!ate) { mostra.className = 'nt-prazo-mostra mv-sem'; mostra.innerHTML = '<i class="bi bi-calendar3 nt-pm-ico"></i><span><b>Escolha o dia</b><small>no calendário abaixo</small></span>'; return; }
    const pronto = de in contas && ate in contas;
    const n = pronto ? somar(de, ate) : null;
    const dias = Math.max(1, Math.round((new Date(ate + 'T12:00:00') - new Date(de + 'T12:00:00')) / 86400000) + 1);
    const porDia = n == null ? 0 : n / dias;
    const mv = MOV.find(([lim]) => porDia <= lim) || MOV[MOV.length - 1];
    const fr = Math.min(1, porDia / 8);
    const quando = k === 'hoje' ? 'para hoje' : k === 'amanha' ? 'para amanhã' : k === 'semana' ? 'de hoje até sexta' : `para ${diaCurto(ate)}`;
    mostra.className = `nt-prazo-mostra ${n == null ? 'mv-sem' : mv[2]}`;
    mostra.innerHTML = `<svg class="nt-pm-gauge" viewBox="0 0 48 28" aria-hidden="true">
        <path class="g-fundo" d="M6 25 A18 18 0 0 1 42 25"/><path class="g-cor" d="M6 25 A18 18 0 0 1 42 25" pathLength="100" style="stroke-dasharray:${Math.max(4, fr * 100).toFixed(0)} 100"/>
        <line class="g-ponteiro" x1="24" y1="25" x2="24" y2="11" style="transform:rotate(${(-90 + 180 * fr).toFixed(0)}deg)"/><circle cx="24" cy="25" r="2.6"/></svg>
      <span><b>${n == null ? '…' : n === 0 ? 'Nenhum chamado' : `${n} ${n === 1 ? 'chamado' : 'chamados'}`}</b><small>${quando}${n == null ? '' : ` · ${k === 'semana' ? SEMANA_MV[mv[2]] : mv[1]}`}</small></span>`;
  };
  const marcarPrazo = (k) => {
    const i = PRAZOS.findIndex((x) => x.k === k);
    marcarTermometro(prazoBox, ptsPrazo, i >= 0 ? i : null, i >= 0 ? PRAZOS[i].tom : null);
    prazoBox.classList.toggle('no-dia', k === 'dia');
    document.querySelectorAll('[data-prazo]').forEach((b) => { const on = b.dataset.prazo === k; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  };
  const mostrarPrazo = (escolha) => {
    escolhaPrazo = escolha;
    marcarPrazo(escolha);
    pintarMostra(escolha, prazo);
    prazoTxt.innerHTML = prazo
      ? `<i class="bi bi-calendar-check text-success me-1"></i>Precisa até <b>${esc(new Date(prazo + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}</b>`
      : (escolha === 'sem' ? '<i class="bi bi-check2 me-1"></i>Sem data: a equipe atende pela urgência.' : '');
  };
  const escolherPrazo = (tipo) => {
    if (tipo === 'dia') {
      calBox.hidden = false;
      if (!calendario) {
        calendario = CalendarUI.picker(calBox, {
          atalhos: false,
          // só os números por dia (nenhum detalhe dos chamados de outras pessoas)
          loadCounts: (from, to) => API.get(`/tickets/calendar/load?from=${from}&to=${to}`),
          onChange: async (k) => {
            prazo = k; mostrarPrazo('dia');
            if (k && !(k in contas) && await carregarContas(k, k) && escolhaPrazo === 'dia' && prazo === k) pintarMostra('dia', k);
          },
        });
      }
      prazo = calendario.value || null;
      mostrarPrazo('dia');
      return;
    }
    calBox.hidden = true;
    const p = PRAZOS.find((x) => x.k === tipo);
    prazo = p ? p.data : null;
    mostrarPrazo(tipo);
  };
  document.querySelectorAll('[data-prazo]').forEach((b) => {
    b.addEventListener('click', () => escolherPrazo(b.dataset.prazo));
    // passar o mouse num rótulo também mostra a contagem daquele dia
    const i = PRAZOS.findIndex((x) => x.k === b.dataset.prazo);
    if (i >= 0) {
      b.addEventListener('mouseenter', () => pintarMostra(PRAZOS[i].k));
      b.addEventListener('mouseleave', () => pintarMostra(escolhaPrazo, prazo));
    }
  });
  ligarTermometro(prazoBox.querySelector('.nt-termo'), ptsPrazo, {
    escolher: (i) => { if (escolhaPrazo !== PRAZOS[i].k) escolherPrazo(PRAZOS[i].k); },
    previa: (i) => pintarMostra(i == null ? escolhaPrazo : PRAZOS[i].k, i == null ? prazo : undefined),
  });
  // começa em "Sem pressa"; as contagens de hoje até a próxima semana chegam logo depois
  mostrarPrazo('sem');
  carregarContas(dIso(hoje0), dIso(maisDias(7))).then(() => pintarMostra(escolhaPrazo, prazo));
  const neededCal = { get value() { return prazo; } };

  // ---------- urgencia (cada opção na cor da sua urgência) ----------
  const URG_ICON = { 4: 'bi-sign-stop-fill', 3: 'bi-exclamation-triangle-fill', 2: 'bi-hourglass-split', 1: 'bi-clipboard-check' };
  // as urgências vêm do perfil de opções da empresa: recarrega quando a empresa muda
  // Cartões lado a lado, do azul (Requisição) ao vermelho (Operação parada), com um "termômetro" em cima:
  //   clicar (ou arrastar) no termômetro ou clicar no cartão escolhe o nível; a barra enche até ele e muda de cor.
  async function loadImpacts(entityId) {
  try {
    pickedImpact = null;
    const levels = await API.get('/impact-levels' + (entityId ? `?entity_id=${encodeURIComponent(entityId)}` : ''));
    const box = document.getElementById('nt-impact-box');
    const lv = levels.slice().sort((a, b) => a.priority - b.priority || a.sort_order - b.sort_order);
    const n = lv.length;
    const tom = (l) => URGENCY_TONE[l.priority] || 'u-req';
    box.className = 'nt-urg';
    box.style.setProperty('--n', n || 1);
    box.style.removeProperty('--nivel'); box.style.removeProperty('--sel');
    if (!n) { box.innerHTML = '<div class="text-muted small">Nenhum nível de urgência cadastrado.</div>'; return; }
    // cada cor fica no centro do seu cartão
    const grad = lv.map((l, i) => `var(--${tom(l)}) ${(((i + 0.5) / n) * 100).toFixed(1)}%`).join(', ');
    box.innerHTML = `
      <div class="nt-termo" aria-hidden="true" title="Clique ou arraste até o nível da urgência">
        <div class="nt-termo-trilho"></div><div class="nt-termo-cor" style="background: linear-gradient(90deg, ${grad})"></div>
        <span class="nt-termo-fogo"><span class="ur-fogo"></span></span>
        <span class="nt-termo-bulbo"><i class="bi bi-thermometer-half"></i></span>
        ${lv.map((l, i) => `<span class="nt-termo-pt ${tom(l)}" style="--i:${i}"></span>`).join('')}
      </div>
      <div class="nt-urg-cards" role="radiogroup" aria-label="Isso está afetando a operação?">
        ${lv.map((l) => `
        <label class="choice-card urg-card ${tom(l)}" title="${esc(l.examples ? 'Ex.: ' + l.examples : '')}">
          <input class="visually-hidden" type="radio" name="nt-impact" value="${l.id}">
          <span class="urg-top"><i class="bi ${URG_ICON[l.priority] || 'bi-clipboard-check'} urg-ico"></i>
            <b class="urg-nome">${esc(l.name)}</b><i class="bi bi-check-circle-fill urg-ok"></i></span>
          <div class="small urg-desc">${esc(l.description || '')}</div>
        </label>`).join('')}
      </div>
      <div class="nt-urg-emerg" role="status" hidden>
        <span class="nt-fogo-ico" aria-hidden="true"><span class="ur-fogo"></span></span>
        <div><b>Será gerado um chamado emergencial para a ORCIM.</b>
          Ele aparece pegando fogo para a equipe e vai para a frente da fila. Use só quando não dá para trabalhar.</div>
      </div>`;
    const radios = [...box.querySelectorAll('input[name="nt-impact"]')];
    const cards = [...box.querySelectorAll('.urg-card')];
    const pts = [...box.querySelectorAll('.nt-termo-pt')];
    const marcar = (i) => {
      pickedImpact = radios[i].value;
      marcarTermometro(box, pts, i, tom(lv[i]));
      cards.forEach((c, j) => c.classList.toggle('sel', j === i));
      // Operação parada: avisa que vira chamado emergencial e o termômetro pega fogo
      const parada = Number(lv[i].priority) === 4;
      box.classList.toggle('parada', parada);
      box.querySelector('.nt-urg-emerg').hidden = !parada;
    };
    radios.forEach((r, i) => r.addEventListener('change', () => { if (r.checked) marcar(i); }));
    const escolher = (i) => {
      const r = radios[i];
      if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    // no termômetro vale o nível mais perto de onde a pessoa clicou (ou até onde arrastou)
    ligarTermometro(box.querySelector('.nt-termo'), pts, { escolher });
    // (17/12/2026) Requisição já vem marcada (a maioria dos chamados não para a operação); dá para trocar
    const iReq = lv.findIndex((l) => Number(l.priority) === 1);
    if (iReq >= 0) { radios[iReq].checked = true; marcar(iReq); }
  } catch (e) { showError(e); }
  }

  // ---------- Nome, cargo e WhatsApp: ficam salvos neste aparelho (no navegador, sem cookie) e voltam preenchidos ----------
  //   Só se guarda o que a pessoa enviou. "não sou eu, limpar" apaga (aparelho usado por mais de uma pessoa).
  const CHAVE_CONTATO = 'chamado_contato';
  const lerContato = () => { try { return JSON.parse(localStorage.getItem(CHAVE_CONTATO) || 'null'); } catch { return null; } };
  const guardarContato = (nome, zap, cargo = '') => {
    try { if (nome || zap || cargo) localStorage.setItem(CHAVE_CONTATO, JSON.stringify({ nome, zap, cargo })); else localStorage.removeItem(CHAVE_CONTATO); } catch { /* sem guardar */ }
  };
  const salvo = lerContato();
  if (salvo && (salvo.nome || salvo.zap || salvo.cargo)) {
    document.getElementById('nt-contato-nome').value = salvo.nome || '';
    document.getElementById('nt-contato-cargo').value = salvo.cargo || '';
    document.getElementById('nt-contato-zap').value = salvo.zap ? fmtWhatsapp(salvo.zap) : '';
    document.getElementById('nt-contato-salvo').classList.remove('d-none');
  }
  // (14/12/2026) conta de uma pessoa só (não é a do local nem a do setor): o nome é o da conta (não dá para trocar) e o
  //   WhatsApp vem da conta; se a pessoa mudar o WhatsApp aqui, ele fica salvo na conta quando o chamado abre
  const contaPessoal = Roles.ehContaPessoal(user);
  if (contaPessoal) {
    const nomeCampo = document.getElementById('nt-contato-nome');
    // (16/12/2026) vem com o nome da conta, mas dá para trocar (às vezes se abre o chamado para um gerente)
    nomeCampo.value = user.name || '';
    nomeCampo.placeholder = 'Quem está pedindo';
    document.querySelector('label[for="nt-contato-nome"]').innerHTML = '<i class="bi bi-person me-1"></i>Seu nome <span class="text-muted">(requisitante)</span>';
    document.getElementById('nt-contato-zap').value = fmtWhatsapp(user.phone || (salvo && salvo.zap) || '');
    document.querySelector('label[for="nt-contato-zap"]').innerHTML = '<i class="bi bi-whatsapp me-1"></i>WhatsApp com DDD';
    document.getElementById('nt-contato-salvo').classList.add('d-none');
  }
  // (09/12/2026) conta de setor (perfil Usuário ligada a um local, que não é a conta do próprio posto): o campo vira
  //   "Setor" e já vem com o nome da conta (dá para mudar); o nome pede quem do setor está abrindo
  const contaDeSetor = Roles.ehContaDeSetor(user); // (09/12/2026) a conta de uma pessoa do setor (login próprio) não é setor
  const preencherSetor = () => {
    if (!contaDeSetor) return;
    const c = document.getElementById('nt-contato-cargo');
    c.value = user.name || '';
    c.removeAttribute('list');
    c.placeholder = 'O setor';
    document.querySelector('label[for="nt-contato-cargo"]').innerHTML = '<i class="bi bi-diagram-3 me-1"></i>Setor <span class="text-muted">(conta do setor)</span>';
    document.getElementById('nt-contato-nome').placeholder = 'Quem do setor está pedindo';
    document.getElementById('nt-setor-dica').classList.remove('d-none');
  };
  preencherSetor();
  // (09/12/2026) as pessoas do setor aparecem como sugestão (quem não está na lista entra sozinho ao abrir o chamado)
  if (contaDeSetor) {
    API.get(`/users/${user.id}/pessoas`).then((r) => {
      const l = (r && r.pessoas) || [];
      if (!l.length) return;
      let dl = document.getElementById('nt-setor-pessoas');
      if (!dl) { dl = document.createElement('datalist'); dl.id = 'nt-setor-pessoas'; document.body.appendChild(dl); }
      dl.innerHTML = l.map((p) => `<option value="${esc(p.nome)}"></option>`).join('');
      document.getElementById('nt-contato-nome').setAttribute('list', 'nt-setor-pessoas');
    }).catch(() => {});
  }
  document.getElementById('nt-contato-limpar').addEventListener('click', () => {
    guardarContato('', '');
    document.getElementById('nt-contato-nome').value = '';
    document.getElementById('nt-contato-cargo').value = '';
    preencherSetor();
    document.getElementById('nt-contato-zap').value = '';
    document.getElementById('nt-contato-salvo').classList.add('d-none');
    pintarQuem();
    document.getElementById('nt-contato-nome').focus();
  });

  // ---------- WhatsApp: (31) 98765-4321 enquanto digita ----------
  const zapCampo = document.getElementById('nt-contato-zap');
  // apagando, não remonta (senão o "-" e os parênteses voltam e o cursor pula); ao sair do campo, arruma
  zapCampo.addEventListener('input', (e) => { if (!/^delete/.test(e.inputType || '')) zapCampo.value = fmtWhatsapp(zapCampo.value); });
  zapCampo.addEventListener('blur', () => { zapCampo.value = fmtWhatsapp(zapCampo.value); });

  // ---------- dependentes da empresa ----------
  const currentEntity = () => (chooseEntity ? document.getElementById('nt-entity').value : String(user.entity_id || ''));
  const whereBox = document.getElementById('nt-where-box');
  const showWhere = () => { whereBox.style.display = ''; };
  // (17/12/2026) o local e o contato ficam sempre abertos (sem o "Alterar")
  const abrirContato = () => {};
  // a linha do contato: nome (ou setor) e WhatsApp do que está nos campos
  const pintarQuem = () => {
    const nome = document.getElementById('nt-contato-nome').value.trim();
    const cargo = document.getElementById('nt-contato-cargo').value.trim();
    const zap = document.getElementById('nt-contato-zap').value.trim();
    const partes = [nome ? `<i class="bi bi-person" aria-hidden="true"></i> ${esc(nome)}${cargo ? ` <span class="text-muted">(${esc(cargo)})</span>` : ''}` : (cargo ? `<i class="bi bi-diagram-3" aria-hidden="true"></i> ${esc(cargo)}` : ''),
      zap ? `<i class="bi bi-whatsapp" aria-hidden="true"></i> ${esc(zap)}` : ''].filter(Boolean);
    document.getElementById('nt-quem').innerHTML = partes.length ? partes.join(' <span class="nt-quem-sep">·</span> ') : '<span class="text-muted">Sem nome e WhatsApp (opcionais)</span>';
  };
  ['nt-contato-nome', 'nt-contato-cargo', 'nt-contato-zap'].forEach((id) => document.getElementById(id).addEventListener('input', pintarQuem));
  pintarQuem();
  // conta do setor: o nome de quem do setor está pedindo importa, então o contato já vem aberto
  if (contaDeSetor && !document.getElementById('nt-contato-nome').value.trim()) abrirContato(true);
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
  document.getElementById('nt-location').addEventListener('change', () => verParecidos());
  // o nome do local em "Para o local do chamado" acompanha a escolha
  document.getElementById('nt-location').addEventListener('change', () => { if (ehMaterial && PARA_QUEM_LIGADO) montarPara(); });
  document.getElementById('nt-location').addEventListener('change', (e) => gravarUltimoPosto(currentEntity(), e.target.value));
  document.getElementById('nt-net-btn').addEventListener('click', () => TesteInternet.abrir({ origem: 'chamado', localDoTeste: () => document.getElementById('nt-location')?.value || null }));

  async function loadCategories(entityId) {
    const box = document.getElementById('nt-cat-box');
    pickedSimple = null;
    document.getElementById('nt-net')?.classList.add('d-none');
    if (!entityId) { box.innerHTML = '<div class="text-muted small">Escolha a empresa.</div>'; return; }
    try {
      const data = await API.get('/categories/for-entity/' + entityId);
      data.categories = Inv.tipos(data.categories); // (22/12/2026) inventário desligado: sem manutenção nem "qual equipamento"
      catMode = data.mode;
      if (data.mode === 'simple') {
        catsData = data.categories;
        // problemas para a TI resolver (cada um com a explicação embaixo) e, separado, os pedidos à TI:
        //   Requisição de materiais e Solicitar manutenção
        const exemplos = (c) => (c.examples ? `<small class="nt-cat-ex">Ex.: ${esc(c.examples.replace(/;\s*/g, ', '))}</small>` : '');
        const cartao = (c, extra = '') => `<button type="button" class="btn btn-outline-secondary nt-simple ${extra}" data-id="${c.id}" aria-pressed="false">
              <span class="nt-cat-ico">${esc(c.icon || '📌')}</span>
              <span class="nt-cat-tx"><span class="fw-semibold nt-cat-nome">${esc(c.name)}</span>
                ${c.description || c.examples ? `<span class="nt-cat-mais">${c.description ? `<small class="nt-cat-desc">${esc(c.description)}</small>` : ''}${exemplos(c)}</span>` : ''}</span>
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
      // (16/12/2026) o "Pedir material" de Meus pedidos: já abre no pedido de material
      if (hashParams.get('material') === '1' && catMode === 'simple') { const mt = catsData.find((c) => c.is_material); if (mt) escolherCategoria(mt.id); }
      // (09/12/2026) veio do teste de 15 minutos: a categoria de internet e o resumo do teste na descrição
      if (hashParams.get('internet') === '1') {
        let pronta = '';
        try { pronta = sessionStorage.getItem('nt_desc_pronta') || ''; sessionStorage.removeItem('nt_desc_pronta'); } catch { /* sem armazenamento */ }
        const d = document.getElementById('nt-desc');
        if (pronta && d && !d.value.trim()) d.value = pronta;
        if (catMode === 'simple') { const ic = catsData.find((c) => /internet/.test(semAcento(c.name))); if (ic) escolherCategoria(ic.id); }
      }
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

  // Categoria que pede equipamento: a escolha padrão é neutra ("Clique caso deseje marcar a etiqueta", 07/12/2026) e o
  //   sistema desconsidera; quem quiser marca o item pela etiqueta, "Não se aplica" ou "Não encontrei a etiqueta".
  let ativosCache = [];
  function categoriaPedeEquipamento() {
    const id = catMode === 'simple' ? pickedSimple : document.getElementById('nt-cat')?.value;
    return !!((catsData || []).find((c) => String(c.id) === String(id)) || {}).requires_asset;
  }
  function atualizarEquip() {
    const box = document.getElementById('nt-equip-box');
    const pede = categoriaPedeEquipamento();
    box.classList.toggle('d-none', !pede);
    document.getElementById('nt-asset').closest('.col-12').classList.toggle('d-none', pede || ehManut || !Inv.ligado());
    if (!pede) return;
    const sel = document.getElementById('nt-equip');
    const atual = sel.value;
    const loc = document.getElementById('nt-location').value;
    const opt = (a) => `<option value="${a.id}">${esc(a.asset_tag ? `${a.asset_tag} · ` : '')}${esc(a.name)}${a.location_name && !loc ? ` (${esc(a.location_name)})` : ''}</option>`;
    const aqui = ativosCache.filter((a) => loc && String(a.location_id) === String(loc));
    const outros = ativosCache.filter((a) => !(loc && String(a.location_id) === String(loc)));
    sel.innerHTML = '<option value="">Clique caso deseje marcar a etiqueta</option>'
      + (aqui.length ? `<optgroup label="Neste local">${aqui.map(opt).join('')}</optgroup>` : '')
      + (outros.length ? `<optgroup label="${loc ? 'Outros locais' : 'Equipamentos'}">${outros.map(opt).join('')}</optgroup>` : '')
      + '<optgroup label="Sem etiqueta"><option value="nao_aplica">Não se aplica (item sem etiqueta, ex.: mouse, teclado)</option>'
      + '<option value="nao_encontrei">Não encontrei a etiqueta (a TI marca depois)</option></optgroup>';
    // mantém o que a pessoa já escolheu; se ainda não escolheu, vem o item que abriu esta tela (ficha do item / Pedir manutenção)
    if (atual && [...sel.options].some((o) => o.value === atual)) sel.value = atual;
    else if (preAsset && [...sel.options].some((o) => o.value === String(preAsset))) sel.value = String(preAsset);
    sel.classList.toggle('vazio', !sel.value);
  }
  document.getElementById('nt-equip').addEventListener('change', (e) => e.target.classList.toggle('vazio', !e.target.value));
  document.getElementById('nt-location').addEventListener('change', atualizarEquip);
  document.getElementById('nt-location').addEventListener('change', () => pintarManut());

  async function loadAssets(entityId) {
    const sel = document.getElementById('nt-asset');
    if (!entityId || !Inv.ligado()) { sel.innerHTML = '<option value="">— nenhum / não sei —</option>'; ativosCache = []; return; }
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

  // observadores: gente da empresa do chamado e a equipe da ORCIM (a lista muda com a empresa)
  const obsPick = ObsPicker.montar(document.getElementById('nt-obs'), {
    carregar: () => (currentEntity() ? API.get(`/tickets/observadores/candidatos?entity_id=${currentEntity()}`) : Promise.resolve([])),
  });

  const onEntity = async () => {
    const id = currentEntity();
    pessoasPara = null; paraQuem = { tipo: 'local' };
    obsPick.recarregar();
    limparJunto();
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
  // (09/12/2026) as fotos aparecem em quadradinhos (clique abre grande; o "x" tira); o resto fica na lista
  const ehFoto = (f) => /^image\/(png|jpeg|webp|gif)$/.test(f.type || '');
  let urlsFotos = [];
  const renderFiles = () => {
    urlsFotos.forEach((u) => URL.revokeObjectURL(u)); urlsFotos = [];
    const gal = document.getElementById('nt-galeria');
    const fotos = picked.map((f, i) => ({ f, i })).filter((x) => ehFoto(x.f));
    const itens = fotos.map((x) => { const u = URL.createObjectURL(x.f); urlsFotos.push(u); return { src: u, nome: x.f.name, info: `${(x.f.size / 1024 / 1024).toFixed(1)} MB` }; });
    if (gal) {
      gal.innerHTML = Galeria.miniaturas(itens, { remover: true, rotulo: 'Fotos escolhidas' });
      Galeria.ligar(gal, itens, { aoTirar: (k) => { picked.splice(fotos[k].i, 1); renderFiles(); } });
    }
    const outros = picked.map((f, i) => ({ f, i })).filter((x) => !ehFoto(x.f));
    if (!outros.length) { fileList.style.display = 'none'; fileList.innerHTML = ''; return; }
    fileList.style.display = '';
    fileList.innerHTML = outros.map(({ f, i }) => `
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
  // (16/12/2026) celular: o "Enviar chamado" fica fixo no rodapé só depois que a descrição tem texto (ou há item escolhido);
  //   antes disso ele fica no fim do formulário e não cobre os campos
  const formNovo = document.getElementById('new-ticket-form');
  const pintarEnviar = () => {
    const temItem = Object.values(qtds).some((q) => q > 0) || sugestoes.length || Object.values(detalhes).some((l) => (l || []).some((x) => x.quantity > 0));
    formNovo.classList.toggle('pode-enviar', !!(document.getElementById('nt-desc').value.trim() || temItem));
  };
  ['input', 'change', 'click'].forEach((ev) => formNovo.addEventListener(ev, () => requestAnimationFrame(pintarEnviar)));
  pintarEnviar();
  document.getElementById('btn-submit').onclick = async () => {
    const entityId = currentEntity();
    const title = document.getElementById('nt-title').value.trim();
    const desc = document.getElementById('nt-desc').value.trim();
    // Erros ficam escritos em vermelho no próprio passo (não somem sozinhos)
    const limparErros = () => {
      // (10/12/2026) só os avisos criados aqui (role="alert"): a mensagem fixa "Não achamos equipamentos..." também
      //   tem a classe nt-erro e era apagada de vez
      document.querySelectorAll('.nt-erro[role="alert"]').forEach((x) => x.remove());
      document.querySelectorAll('.nt-tem-erro').forEach((x) => x.classList.remove('nt-tem-erro'));
    };
    const erroNo = (box, msg) => {
      if (window.UxColeta) UxColeta.erro(msg);
      limparErros();
      if (!box) { toast(msg, 'danger'); return; }
      box.classList.add('nt-tem-erro');
      const aviso = document.createElement('div');
      aviso.className = 'nt-erro';
      aviso.setAttribute('role', 'alert');
      aviso.innerHTML = `<i class="bi bi-exclamation-circle-fill me-1"></i>${esc(msg)}`;
      box.appendChild(aviso);
      const sair = () => { aviso.remove(); box.classList.remove('nt-tem-erro'); };
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const foco = box.querySelector('textarea, select:not([disabled]), input:not([type="hidden"]):not([hidden]):not(.visually-hidden), button');
      foco?.focus({ preventScroll: true });
      // (10/12/2026) só depois do foco: sair do campo em que a pessoa estava dispara "change" e apagava o aviso na hora
      ['input', 'change', 'click'].forEach((ev) => box.addEventListener(ev, (e) => { if (!aviso.contains(e.target)) sair(); }, { once: true }));
    };
    limparErros();
    document.getElementById('nt-erro-envio').innerHTML = '';
    const localBox = document.querySelector('.nt-local');
    const needWhere = () => { showWhere(); erroNo(localBox, window.EMPRESA_UNICA ? 'Escolha a localização do chamado.' : 'Escolha a empresa e a localização do chamado.'); };
    const catSel = document.getElementById('nt-cat');
    const locSel = document.getElementById('nt-location');
    if (ehMaterial) travarLocalDoPedido(true); // pedido de itens de quem é de um local: sempre o local dele
    if (chooseEntity && !entityId) { needWhere(); return; }
    if (!locSel.disabled && !locSel.value) { needWhere(); return; }
    // nome e WhatsApp de quem pede (opcionais); o WhatsApp, se vier, precisa do DDD
    const contatoNome = document.getElementById('nt-contato-nome').value.trim();
    const contatoCargo = document.getElementById('nt-contato-cargo').value.trim();
    const contatoZap = zapDigitos(document.getElementById('nt-contato-zap').value);
    if (contatoZap === false) { abrirContato(true); erroNo(document.getElementById('nt-contato'), 'WhatsApp: o DDD e o número do celular, 11 números, como (31) 98765-4321. Ou deixe em branco.'); return; }
    if (catMode === 'simple' ? !pickedSimple : !(catSel && catSel.value)) { erroNo(document.getElementById('nt-step-2'), 'Escolha o que você precisa.'); return; }
    const itens = Object.entries(qtds).filter(([, q]) => q > 0).map(([id, q]) => ({ material_id: Number(id), quantity: q }))
      .concat(Object.entries(detalhes).flatMap(([id, ls]) => ls.filter((l) => l.quantity > 0).map((l) => ({ material_id: Number(id), quantity: l.quantity,
        ...(l.metragem ? { metragem: l.metragem } : {}), ...(l.para_asset_id ? { para_asset_id: l.para_asset_id } : {}), ...(l.para_texto ? { para_texto: l.para_texto } : {}) }))));
    if (ehMaterial && !itens.length && !sugestoes.length) { erroNo(document.getElementById('nt-step-3'), 'Escolha pelo menos um material (ou sugira um item).'); return; }
    if (ehMaterial && paraQuem.tipo === 'outro_local' && !paraQuem.location_id) { erroNo(document.getElementById('nt-para-extra') || document.getElementById('nt-para-box'), 'Escolha para qual local vai o pedido.'); return; }
    if (ehMaterial && paraQuem.tipo === 'pessoa' && !paraQuem.user_id && !String(paraQuem.nome || '').trim()) { erroNo(document.getElementById('nt-para-extra') || document.getElementById('nt-para-box'), 'Diga para quem é o pedido.'); return; }
    const manutSel = document.getElementById('nt-manut-equip');
    // (10/12/2026) notebook para colaborador novo: nome completo e WhatsApp com DDD + 9 dígitos
    const colabBox = document.getElementById('nt-colab-box');
    const colabSim = colabBox && !colabBox.classList.contains('d-none') && (colabBox.querySelector('input[name="nt-colab"]:checked') || {}).value === 'sim';
    const colabNome = (document.getElementById('nt-colab-nome').value || '').trim().replace(/\s+/g, ' ');
    const colabZap = (document.getElementById('nt-colab-zap').value || '').replace(/\D/g, '');
    if (colabSim && colabNome.split(' ').length < 2) { erroNo(colabBox, 'Escreva o nome completo do colaborador novo (nome e sobrenome).'); return; }
    if (colabSim && !/^\d{2}9\d{8}$/.test(colabZap)) { erroNo(colabBox, 'Coloque o WhatsApp do colaborador novo com o DDD e os 9 dígitos do celular, ex.: (31) 98765-4321.'); return; }
    if (ehManut && !manutSel.value) { erroNo(document.getElementById('nt-manut-box'), 'Escolha qual equipamento precisa de manutenção.'); return; }
    if (!ehMaterial && !desc) { erroNo(document.getElementById('nt-step-3'), ehManut ? 'Conte o que está acontecendo com o equipamento.' : 'Descreva o que você precisa.'); return; }
    if (!pickedImpact) { erroNo(document.getElementById('nt-step-4'), 'Diga se isso está afetando a operação.'); return; }
    const pedeEquip = categoriaPedeEquipamento();
    const equipSel = document.getElementById('nt-equip');

    const payload = {
      title,
      description: desc,
      impact_id: parseInt(pickedImpact, 10),
    };
    if (neededCal.value) payload.needed_by = neededCal.value;
    if (contatoNome) payload.contato_nome = contatoNome;
    if (contatoCargo) payload.contato_cargo = contatoCargo;
    if (contatoZap) payload.contato_whatsapp = contatoZap;
    const observadores = obsPick.escolhidos();
    if (observadores.length) payload.observadores = observadores.map((p) => p.id);
    if (colabSim) payload.novo_colaborador = { nome: colabNome, whatsapp: colabZap };
    if (ehMaterial) payload.materials = itens;
    else if (itensJunto.length) payload.materials = itensJunto.map((x) => ({ material_id: x.m.id, quantity: x.qtd }));
    if (!ehManut && manutJunto) payload.manutencao_junto = manutJunto === 'nao_sei' ? { nao_sei: true, reserva: reservaJunto } : { asset_id: parseInt(manutJunto, 10), reserva: reservaJunto };
    if (ehManut) payload.reserva = document.querySelector('input[name="nt-reserva"]:checked')?.value === 'sim';
    const pediuReserva = ehManut ? payload.reserva : (!!manutJunto && reservaJunto);
    if (ehMaterial && paraQuem.tipo !== 'local') payload.destino_pedido = { tipo: paraQuem.tipo, location_id: paraQuem.location_id || null, user_id: paraQuem.user_id || null, nome: paraQuem.nome || null };
    if (ehMaterial && sugestoes.length) payload.sugestoes = sugestoes;
    const pediuJunto = !ehMaterial && itensJunto.length > 0;
    if (catMode === 'simple') payload.simple_category_id = parseInt(pickedSimple, 10);
    else payload.category_id = parseInt(catSel.value, 10);
    if (catMode === 'simple' && antesFeito[pickedSimple]) payload.antes_de_abrir = antesFeito[pickedSimple];
    if (chooseEntity) payload.entity_id = parseInt(entityId, 10);
    if (locSel.value) payload.location_id = parseInt(locSel.value, 10);
    const assetSel = document.getElementById('nt-asset');
    if (ehManut) { if (manutSel.value === 'nao_sei') payload.asset_escolha = 'nao_sei'; else payload.asset_id = parseInt(manutSel.value, 10); }
    else if (pedeEquip) {
      if (['nao_aplica', 'nao_encontrei'].includes(equipSel.value)) payload.asset_escolha = equipSel.value;
      else if (equipSel.value) payload.asset_id = parseInt(equipSel.value, 10);
    } else if (assetSel && assetSel.value) payload.asset_id = parseInt(assetSel.value, 10);

    const btn = document.getElementById('btn-submit');
    btn.disabled = true;
    try {
      const t = await API.post('/tickets', payload);
      gravarUltimoPosto(entityId, locSel.value);
      guardarContato(contaPessoal ? '' : contatoNome, contaPessoal ? '' : (contatoZap || ''), contatoCargo);
      // (14/12/2026) conta de uma pessoa: o WhatsApp novo fica salvo na conta (vem preenchido da próxima vez)
      // (16/12/2026) o WhatsApp só vai para a conta quando o chamado é da própria pessoa (o nome é o da conta)
      const praMim = !contatoNome || contatoNome.toLowerCase() === String(user.name || '').trim().toLowerCase();
      if (contaPessoal && praMim && contatoZap && contatoZap !== String(user.phone || '').replace(/\D/g, '')) {
        API.patch('/auth/me', { phone: contatoZap }).then((r) => { API.user = Object.assign(API.user || {}, r.user); }).catch(() => {});
      }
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
            <h4 class="mt-2">Chamado ${ingresso(t.number, 'grande')} aberto!</h4>
            <p class="text-muted mb-1">Situação: <b>${esc(LABELS.status[t.status] || '')}</b></p>
            <p class="text-muted">A equipe vai analisar e informar a previsão de atendimento.
              Você recebe um aviso a cada novidade.</p>
            ${pediuJunto ? '<p class="mb-3 small"><i class="bi bi-bag-check me-1"></i>Os materiais foram pedidos junto: acompanhe a entrega em <a href="#/meus-pedidos">Meus pedidos</a>.</p>' : ''}
            ${observadores.length ? `<p class="mb-3 small"><i class="bi bi-eye me-1"></i>Também acompanham (recebem os avisos): <b>${observadores.map((p) => esc(p.name)).join(', ')}</b></p>` : ''}
            ${manutOk ? `<p class="mb-3"><span class="mt-tag mt-pedida"><i class="bi bi-tools"></i>A buscar para manutenção</span> Acompanhe o conserto do item em <a href="#/inventario-teste/manutencao">Itens em manutenção</a>.${pediuReserva ? '<br><i class="bi bi-arrow-left-right"></i> A TI vai levar um equipamento reserva para você usar enquanto isso.' : ''}</p>` : ''}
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
