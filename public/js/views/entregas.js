// ---------------------------------------------------------------
// Entregas (23/12/2026): a categoria Entregas do menu.
//   Views.entregaNova   registrar uma entrega, sem rota, em quatro passos na mesma tela (28/12/2026): 1 local e chamado (em cartões,
//                       ou sem chamado) · 2 itens (os pedidos para marcar, e outros), cada um com etiqueta, nome, modelo e fotos ·
//                       3 com quem fica (o local, um setor, uma pessoa, ou os dois) · 4 quem recebeu e a assinatura com o dedo.
//                       Nada é obrigatório; o item marcado passa para Entregue no chamado, e o item novo entra no inventário
//   Views.entregas      todas as entregas (com e sem chamado), com os filtros à vista
//   Views.entregaUma    o comprovante: o código confere? · papel para imprimir ou salvar em PDF · valor (só o administrador)
//   Dados: /api/entregas (server/routes/entregas.js). Quem vê: a equipe da ORCIM e o Gestor (só a empresa dele)
// ---------------------------------------------------------------
const EntregaTela = (() => {
  const registra = () => ['admin', 'moderator', 'technician'].includes((API.user || {}).role) && Roles.can(API.user || {}, 'inventory.manage');
  const semAcesso = () => emptyState('Entregas', 'Esta parte é da equipe da ORCIM e do Gestor. O que você recebeu está em Meus pedidos.', 'bi-clipboard-check', { href: '#/meus-pedidos?aba=entrega', label: 'Abrir Meus pedidos', icon: 'bi-bag-check' });
  const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const nomes = (itens) => (itens || []).map((i) => `${i.qtd > 1 ? `${i.qtd} ${i.un && i.un !== 'un' ? `${i.un} ` : ''}` : ''}${i.nome}`);
  // ---- achar o chamado: na Nova entrega e no comprovante de uma entrega já registrada ----
  const CABE = 4; const ETAPA = { rota: 'na rota', chegou: 'separado', comprado: 'comprado', solicitado: 'pedido' };
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  // cx: onde desenhar. o: { lista (sem buscar), local, prefixo dos ids, aoEscolher(id), semChamado() (opcional: o botão "Sem chamado") }
  function buscaDeChamado(cx, o) {
    const daqui = o.lista || []; const p = o.prefixo;
    cx.innerHTML = `<div class="iv-busca et-ch-busca"><i class="bi bi-search" aria-hidden="true"></i><input class="form-control" id="${p}cq" maxlength="80" autocomplete="off" placeholder="Número, assunto ou item" aria-label="Procurar o chamado desta entrega" aria-controls="${p}cs"></div>
      <div class="et-ch-linha"><p class="et-ch-dica" id="${p}cd">${daqui.length ? (o.local ? 'Chamados deste local' : 'Chamados em aberto') : `Nenhum chamado em aberto${o.local ? ' neste local' : ''}. Procure pelo número ou pelo assunto.`}</p>
        ${o.semChamado ? '<button type="button" class="btn btn-sm btn-outline-secondary" data-sem data-ux-rotulo="Sem chamado">Sem chamado</button>' : ''}</div>
      <div class="et-ccs" id="${p}cs" aria-live="polite"></div>`;
    cx.querySelector('[data-sem]')?.addEventListener('click', () => o.semChamado());
    const lista = cx.querySelector(`#${p}cs`); const campo = cx.querySelector(`#${p}cq`); let vez = 0; let tempo = null;
    const pintar = (l, todos) => {
      lista.innerHTML = `${l.map((c, k) => { const n = c.esperando.length; return `<button type="button" class="et-ch-op ${!todos && k >= CABE ? 'd-none' : ''}" data-ch="${c.id}" data-ux-rotulo="Escolher chamado">
          <span class="et-cc-cab">${ingresso(c.id)}<span>${esc(LABELS.status[c.status] || '')}${c.quando ? ` · ${esc(fmt.timeAgo(c.quando))}` : ''}</span></span>
          <b>${esc(c.titulo)}</b>
          <span class="et-cc-quem">${[c.quem ? `<i class="bi bi-person" aria-hidden="true"></i> ${esc(c.quem)}` : '', c.local && !o.local ? `<i class="bi bi-geo-alt" aria-hidden="true"></i> ${esc(c.local)}` : ''].filter(Boolean).join(' ')}</span>
          <span class="et-cc-itens ${n ? 'tem' : ''}">${n ? `<i class="bi bi-box-seam" aria-hidden="true"></i> <span>${plural(n, 'item espera', 'itens esperam')}: ${esc(c.esperando.slice(0, 3).join(', '))}${n > 3 ? ` e mais ${n - 3}` : ''}</span>` : 'Sem item esperando'}</span></button>`; }).join('')}
        ${!todos && l.length > CABE ? `<button type="button" class="btn btn-sm btn-link et-mais" data-mais>+ ${plural(l.length - CABE, 'chamado', 'chamados')}</button>` : ''}`;
      lista.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', () => o.aoEscolher(b.dataset.ch)));
      lista.querySelector('[data-mais]')?.addEventListener('click', (e) => { const h = lista.querySelectorAll('.et-ch-op.d-none'); h.forEach((x) => x.classList.remove('d-none')); e.currentTarget.remove(); h[0].focus({ preventScroll: true }); });
    };
    pintar(daqui);
    const buscar = async () => {
      vez += 1; const minha = vez; const t = campo.value.trim(); cx.querySelector(`#${p}cd`)?.classList.toggle('d-none', !!t);
      if (!t.replace('#', '')) { pintar(daqui); return; }
      try { const r = await API.get(`/entregas/chamados?q=${encodeURIComponent(t)}${o.local ? `&location_id=${o.local}` : ''}`); if (minha !== vez || !lista.isConnected) return; if (r.length) pintar(r, true); else lista.innerHTML = '<p class="et-nada">Não achei nenhum chamado. Confira o número ou o assunto.</p>'; } catch (e) { if (minha === vez && lista.isConnected) lista.innerHTML = `<p class="et-nada">${esc(e.message)}</p>`; }
    };
    campo.addEventListener('input', () => { limparErroCampo(campo); clearTimeout(tempo); tempo = setTimeout(buscar, 280); });
    campo.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); clearTimeout(tempo); buscar().then(() => { if (campo.isConnected && campo.value.trim()) lista.querySelector('[data-ch]')?.click(); }); });
  }
  const cabecalhoDoChamado = (c, tirar) => `<div class="et-ch-cab">${ingresso(c.id)}<div class="et-ch-tx"><b>${esc(c.titulo)}</b><small>${[LABELS.status[c.status], c.quem ? `pedido por ${c.quem}` : '', c.local].filter(Boolean).map(esc).join(' · ')}</small></div>
      ${tirar ? `<button type="button" class="btn btn-sm btn-outline-secondary" data-ch-tirar aria-label="${tirar} (#${c.id})" title="${tirar}"><i class="bi bi-x-lg" aria-hidden="true"></i></button>` : ''}</div>`;
  const feitosDoChamado = (itens) => (itens.length ? `<ul class="et-feitos" aria-label="Já entregues">${itens.map((i) => `<li><i class="bi bi-check-circle-fill" aria-hidden="true"></i><span>${i.qtd} ${esc(i.un)} · ${esc(i.nome)}<small>${i.assinada ? 'Entregue e assinado' : 'Entregue'}${i.quando ? ` em ${esc(fmt.date(i.quando))}` : ''}</small></span></li>`).join('')}</ul>` : '');

  // ---- o chamado de uma entrega já registrada: escolher (se ainda não tem) e marcar o que ela levou. Devolve true se gravou ----
  function ligarChamado(e) {
    return new Promise((resolve) => {
      let gravou = false; const fixo = !!e.ticket_id; const m = document.createElement('div'); m.className = 'modal fade'; m.tabIndex = -1; m.setAttribute('aria-labelledby', 'lg-t');
      m.innerHTML = `<div class="modal-dialog modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h5 class="modal-title" id="lg-t">${fixo ? 'Marcar itens entregues' : 'Ligar a um chamado'}</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body"><div id="lg-cx">${spinner()}</div></div>
        <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button><button type="button" class="btn btn-primary" id="lg-ok" disabled>${fixo ? 'Marcar como entregue' : 'Ligar ao chamado'}</button></div></div></div>`;
      document.body.appendChild(m); const bm = new bootstrap.Modal(m); const $ = (s) => m.querySelector(s); let c = null; const marcados = () => [...m.querySelectorAll('.et-marca input:checked')].map((x) => x.closest('.et-marca').dataset.item);
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(gravou); });
      const falhou = (x) => { $('#lg-cx').innerHTML = emptyState('Não foi possível carregar', x.message, 'bi-exclamation-triangle'); };
      async function escolher() {
        c = null; $('#lg-ok').disabled = true;
        try { const l = await API.get(`/entregas/chamados${e.location_id ? `?location_id=${e.location_id}` : ''}`); buscaDeChamado($('#lg-cx'), { lista: l, local: e.location_id, prefixo: 'lg-', aoEscolher: abrir }); $('#lg-cq').focus(); } catch (x) { falhou(x); }
      }
      async function abrir(id) {
        try { c = (await API.get(`/entregas/preparo?ticket_id=${id}`)).chamado; } catch (x) { if (fixo) falhou(x); else showError(x); return; }
        const ab = c.itens.filter((i) => !i.entregue);
        $('#lg-cx').innerHTML = `<div class="et-ch">${cabecalhoDoChamado(c, fixo ? '' : 'Escolher outro chamado')}
          ${ab.length ? `<div class="et-marcar" role="group" aria-labelledby="lg-mt"><div class="et-marcar-cab"><span id="lg-mt">${c.pode_entregar ? 'Marque o que foi entregue' : 'Itens do chamado'}</span>${c.pode_entregar && ab.length > 1 ? '<button type="button" class="btn btn-sm btn-link" data-todos></button>' : ''}</div>
            ${ab.map((i) => `<div class="et-marca" data-item="${i.id}"><label class="et-marca-cab"><input type="checkbox" class="form-check-input" ${c.pode_entregar ? '' : 'disabled'}><span><b>${i.qtd} ${esc(i.un)} · ${esc(i.nome)}</b><small>${[i.detalhe, ETAPA[i.status], i.para ? `para ${i.para}` : ''].filter(Boolean).map(esc).join(' · ')}</small></span></label></div>`).join('')}</div>` : ''}
          ${feitosDoChamado(c.itens.filter((i) => i.entregue))}<p class="et-ch-nota" id="lg-n" aria-live="polite"></p></div>
          <p class="et-lig-cod"><i class="bi bi-shield-check" aria-hidden="true"></i> O comprovante e o código não mudam: valem para o que foi assinado.</p>`;
        const contar = () => {
          const n = marcados().length; const t = $('[data-todos]'); if (t) t.textContent = n === ab.length ? 'Desmarcar todos' : 'Marcar todos';
          m.querySelectorAll('.et-marca').forEach((b) => b.classList.toggle('on', b.querySelector('input').checked)); $('#lg-ok').disabled = fixo && !n;
          $('#lg-n').textContent = n ? `${plural(n, 'item marcado passa', 'itens marcados passam')} para Entregue no chamado.${e.itens.some((i) => i.asset_id) ? ' O que você escreveu na entrega já está no inventário, então eles não entram de novo.' : ''}` : ab.length ? 'Nenhum item marcado: o pedido não muda.' : c.itens.length ? 'Os itens deste chamado já foram entregues.' : 'Este chamado não tem item pedido.';
        };
        $('[data-ch-tirar]')?.addEventListener('click', escolher); m.querySelectorAll('.et-marca input').forEach((x) => x.addEventListener('change', contar));
        $('[data-todos]')?.addEventListener('click', () => { const on = marcados().length < ab.length; m.querySelectorAll('.et-marca input').forEach((x) => { x.checked = on; }); contar(); });
        contar(); ($('.et-marca input:not(:disabled)') || $('#lg-ok')).focus();
      }
      $('#lg-ok').addEventListener('click', async () => {
        const b = $('#lg-ok'); if (!c || b.disabled) return; b.disabled = true; const n = marcados();
        try { await API.post(`/entregas/${e.id}/chamado`, { ticket_id: c.id, pedidos: n }); gravou = true; toast(`${fixo ? '' : `Entrega ligada ao chamado #${c.id}. `}${n.length ? `${plural(n.length, 'item passou', 'itens passaram')} para Entregue.` : ''}`.trim(), 'success'); bm.hide(); } catch (x) { b.disabled = false; showError(x); if (x.data && x.data.mudou) abrir(c.id); }
      });
      m.addEventListener('shown.bs.modal', () => (fixo ? abrir(e.ticket_id) : escolher()), { once: true }); bm.show();
    });
  }
  // ---- 3. com quem o item fica: o local, um setor, uma pessoa, ou um setor e uma pessoa dele ----
  //   valor: { modo: 'local' | 'setor' | 'pessoa' | 'estoque', setor_id, pessoa_id, pessoa_nome }. gente: { setores, pessoas } do local (a API manda)
  const FICA_LOCAL = { modo: 'local', setor_id: null, pessoa_id: null, pessoa_nome: '' };
  const deApi = (f) => (!f ? null : { modo: f.setor_id ? 'setor' : 'pessoa', setor_id: f.setor_id || null, pessoa_id: f.pessoa_id || null, pessoa_nome: f.pessoa_nome || '' });
  // o que vai para a API: null = com o local
  const paraApi = (v) => (v.modo === 'setor' && v.setor_id ? { setor_id: v.setor_id, pessoa_nome: v.pessoa_nome || null } : v.modo === 'pessoa' && (v.pessoa_id || (v.pessoa_nome || '').trim()) ? (v.pessoa_id ? { pessoa_id: v.pessoa_id } : { pessoa_nome: v.pessoa_nome }) : null);
  // em texto; '' = com o local
  function ficaTexto(v, gente) {
    if (v.modo === 'estoque') return 'Estoque de T.I. do local';
    if (!paraApi(v)) return '';
    const s = v.setor_id ? gente.setores.find((x) => x.id === v.setor_id) : null; const p = v.modo === 'pessoa' && v.pessoa_id ? gente.pessoas.find((x) => x.id === v.pessoa_id) : null;
    return [s ? s.nome : '', p ? p.nome : v.pessoa_nome].filter(Boolean).join(' · ');
  }
  // op: { gente, valor, prefixo (dos ids), estoque (mostra o Estoque de T.I.), temLocal, rotulo, soLocal (o servidor ainda não guarda setor e pessoa) }
  function comQuemFica(cx, op, aoMudar) {
    const { gente, prefixo: p } = op; let v = { ...FICA_LOCAL, ...op.valor }; let escrevendo = !!v.pessoa_nome && !v.pessoa_id;
    const MODOS = [['local', 'bi-geo-alt', 'O local'], ...(op.soLocal ? [] : [['setor', 'bi-diagram-3', 'Um setor'], ['pessoa', 'bi-person', 'Uma pessoa']]), ...(op.estoque ? [['estoque', 'bi-box-seam', 'Estoque de T.I. do local']] : [])];
    const muda = (x) => { v = { ...v, ...x }; aoMudar({ ...v }); };
    const opcao = (val, txt, on) => `<option value="${esc(val)}" ${on ? 'selected' : ''}>${esc(txt)}</option>`;
    const outro = (rot) => `<input class="form-control" id="${p}-pn" data-fi-nome maxlength="120" autocomplete="off" autocapitalize="words" placeholder="Escreva o nome" aria-label="${rot}" value="${esc(v.pessoa_nome || '')}">`;
    const campos = () => {
      if (v.modo === 'setor') {
        if (!gente.setores.length) return `<p class="et-nada">${op.temLocal ? 'Este local não tem setor cadastrado. Escolha uma pessoa, ou cadastre o setor em Localizações.' : 'Escolha o local para ver os setores dele.'}</p>`;
        const s = gente.setores.find((x) => x.id === v.setor_id) || null; const nomes = s ? s.pessoas : [];
        return `<div><label class="form-label" for="${p}-s">Setor</label><select class="form-select" id="${p}-s" data-fi-setor>${opcao('', 'Escolha o setor', !s)}${gente.setores.map((x) => opcao(x.id, `${x.nome}${!op.temLocal && x.local ? ` (${x.local})` : ''}`, s && x.id === s.id)).join('')}</select></div>
          ${s ? `<div><label class="form-label" for="${nomes.length ? `${p}-sp` : `${p}-pn`}">Pessoa do setor <small>(opcional)</small></label>${nomes.length ? `<select class="form-select" id="${p}-sp" data-fi-doSetor>${opcao('', 'Ninguém em especial', !v.pessoa_nome && !escrevendo)}${nomes.map((n) => opcao(`n:${n}`, n, n === v.pessoa_nome)).join('')}${opcao('outra', 'Escrever outro nome…', escrevendo && !nomes.includes(v.pessoa_nome))}</select>` : ''}${!nomes.length || (escrevendo && !nomes.includes(v.pessoa_nome)) ? outro('Nome da pessoa do setor') : ''}</div>` : ''}`;
      }
      if (v.modo === 'pessoa') {
        const L = gente.pessoas; const val = (x) => (x.id ? `c:${x.id}` : `n:${x.nome}`); const on = (x) => (x.id ? x.id === v.pessoa_id : !v.pessoa_id && x.nome === v.pessoa_nome); const achou = L.some(on); const livre = escrevendo && !achou;
        const um = (l) => l.map((x) => opcao(val(x), `${x.nome}${!x.daqui && x.local ? ` (${x.local})` : ''}`, on(x))).join(''); const daqui = L.filter((x) => x.daqui); const fora = L.filter((x) => !x.daqui);
        return `<div><label class="form-label" for="${L.length ? `${p}-p` : `${p}-pn`}">Pessoa</label>${L.length ? `<select class="form-select" id="${p}-p" data-fi-pessoa>${opcao('', 'Escolha a pessoa', !achou && !livre)}${opcao('outra', 'Escrever outro nome…', livre)}${daqui.length ? `<optgroup label="Deste local">${um(daqui)}</optgroup>` : ''}${fora.length ? `<optgroup label="${daqui.length || op.temLocal ? 'De outros locais' : 'Cadastradas'}">${um(fora)}</optgroup>` : ''}</select>` : ''}${!L.length || livre ? outro('Nome da pessoa') : ''}</div>`;
      }
      return '';
    };
    const desenhar = (foco) => {
      const c = campos();
      cx.innerHTML = `<div class="en-destinos" role="radiogroup" aria-label="${esc(op.rotulo || 'Com quem o item fica')}">${MODOS.map(([k, ic, n]) => `<label class="en-destino"><input type="radio" name="${p}-m" value="${k}" ${k === v.modo ? 'checked' : ''}><span><i class="bi ${ic}" aria-hidden="true"></i> ${n}</span></label>`).join('')}</div>${c ? `<div class="et-fica-campos">${c}</div>` : ''}`;
      cx.querySelectorAll(`[name="${p}-m"]`).forEach((r) => r.addEventListener('change', () => { escrevendo = false; muda({ ...FICA_LOCAL, modo: r.value, ...(r.value === 'setor' && gente.setores.length === 1 ? { setor_id: gente.setores[0].id } : {}) }); desenhar(`[name="${p}-m"]:checked`); }));
      cx.querySelector('[data-fi-setor]')?.addEventListener('change', (e) => { escrevendo = false; muda({ setor_id: e.target.value || null, pessoa_nome: '' }); desenhar('[data-fi-setor]'); });
      const pega = (e) => { const x = e.target.value; escrevendo = x === 'outra'; muda({ pessoa_id: x.startsWith('c:') ? x.slice(2) : null, pessoa_nome: x.startsWith('n:') ? x.slice(2) : '' }); desenhar(escrevendo ? '[data-fi-nome]' : `#${e.target.id}`); };
      cx.querySelector('[data-fi-doSetor]')?.addEventListener('change', pega); cx.querySelector('[data-fi-pessoa]')?.addEventListener('change', pega);
      cx.querySelector('[data-fi-nome]')?.addEventListener('input', (e) => { escrevendo = true; muda({ pessoa_id: null, pessoa_nome: e.target.value.replace(/\s+/g, ' ').trimStart().slice(0, 120) }); });
      if (foco) cx.querySelector(foco)?.focus({ preventScroll: true });
    };
    desenhar();
  }
  // a quantidade com − e + (na janela e em cada item da entrega)
  const qtdHtml = (nome, qtd, max = 999) => `<span class="ai-qtd"><button type="button" data-soma="-1" aria-label="Menos um de ${esc(nome)}">−</button><input type="number" min="1" max="${max}" inputmode="numeric" value="${qtd}" data-qtd aria-label="Quantidade de ${esc(nome)}"><button type="button" data-soma="1" aria-label="Mais um de ${esc(nome)}">+</button></span>`;
  function ligarQtd(b, max, aoMudar) {
    const inp = b.querySelector('[data-qtd]'); if (!inp) return; const lim = (v) => Math.min(max, Math.max(1, parseInt(v, 10) || 1));
    inp.addEventListener('input', () => aoMudar(lim(inp.value))); inp.addEventListener('blur', () => { inp.value = lim(inp.value); });
    b.querySelectorAll('[data-soma]').forEach((x) => x.addEventListener('click', () => { inp.value = lim(lim(inp.value) + Number(x.dataset.soma)); aoMudar(Number(inp.value)); }));
  }
  // marcar vários itens de uma vez, pelo catálogo. ja: [{ mat, nome, qtd }] o que já está na entrega. Devolve a lista marcada (null = desistiu)
  function marcarVarios(ja, { chamado = '', cabem = 40 } = {}) {
    return new Promise((resolve) => {
      let saida = null; const L = ja.map((x) => ({ ...x })); const m = document.createElement('div'); m.className = 'modal fade'; m.tabIndex = -1; m.setAttribute('aria-labelledby', 'mv-t');
      m.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h5 class="modal-title" id="mv-t">${chamado ? `O que foi entregue no chamado #${esc(chamado)}` : 'O que foi entregue'}</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body"><p class="et-dica">Toque nos itens. Pode marcar quantos quiser.</p><div id="mv-cat">${esqueleto('mini')}</div></div>
        <div class="mv-marcados" id="mv-l" aria-live="polite"></div>
        <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button><button type="button" class="btn btn-primary" id="mv-ok"></button></div></div></div>`;
      document.body.appendChild(m); const bm = new bootstrap.Modal(m); const $ = (s) => m.querySelector(s); let cat = null;
      const mesmo = (a, b) => (a.mat && b.mat ? a.mat === b.mat : CatalogoAbas.semAcento(a.nome) === CatalogoAbas.semAcento(b.nome));
      const pintar = () => {
        $('#mv-l').innerHTML = L.length ? `<div class="ai-tit">Marcados</div>${L.map((x, i) => `<div class="ai-it" data-i="${i}"><span class="flex-grow-1">${esc(x.nome)}</span>${qtdHtml(x.nome, x.qtd)}<button type="button" class="btn btn-sm btn-link" data-tira aria-label="Desmarcar ${esc(x.nome)}" title="Desmarcar"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div>`).join('')}` : '';
        $('#mv-l').querySelectorAll('.ai-it').forEach((b) => { const i = Number(b.dataset.i); ligarQtd(b, 999, (v) => { L[i].qtd = v; }); b.querySelector('[data-tira]').addEventListener('click', () => { L.splice(i, 1); pintar(); }); });
        const ok = $('#mv-ok'); ok.disabled = !L.length && !ja.length; ok.textContent = !L.length ? (ja.length ? 'Tirar todos' : 'Pôr na entrega') : `Pôr ${plural(L.length, 'item', 'itens')} na entrega`; cat?.vistos();
      };
      const por = (x) => { const k = L.findIndex((y) => mesmo(x, y)); if (k >= 0) { L.splice(k, 1); pintar(); return; } if (L.length >= cabem) { toast(`Cabem mais ${plural(cabem, 'item', 'itens')} nesta entrega.`, 'warning'); return; } L.push({ qtd: 1, ...x }); pintar(); const u = $('#mv-l'); u.scrollTop = u.scrollHeight; };
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(saida); });
      $('#mv-ok').addEventListener('click', () => { saida = L; bm.hide(); });
      API.get('/materials').then((ms) => { cat = CatalogoAbas.montar($('#mv-cat'), (ms || []).filter((x) => x.active !== false), { tipo: 'periferico', marcado: (id) => L.some((x) => x.mat === String(id)), aoEscolher: (mat) => por({ mat: String(mat.id), nome: mat.name, tipo: mat.tipo }), aoEscrever: (t) => { if (!L.some((y) => mesmo({ nome: t }, y))) por({ nome: t.slice(0, 160) }); } }); })
        .catch(() => { $('#mv-cat').innerHTML = '<p class="et-nada">Não deu para carregar o catálogo. Feche e escreva o nome do item.</p>'; });
      pintar(); bm.show();
    });
  }
  // o que ficou no meio do caminho (trocou de tela sem registrar): volta igual, menos a assinatura
  let rascunho = null;
  return { registra, semAcesso, moeda, nomes, ETAPA, plural, buscaDeChamado, cabecalhoDoChamado, feitosDoChamado, ligarChamado, FICA_LOCAL, deApi, paraApi, ficaTexto, comQuemFica, qtdHtml, ligarQtd, marcarVarios, rascunho: () => rascunho, guardar: (r) => { rascunho = r; } };
})();

// ===================== Nova entrega =====================
Views.entregaNova = async function entregaNova(el) {
  if (!EntregaTela.registra()) { el.innerHTML = Entrega.veEntregas() ? emptyState('Só a equipe da ORCIM', 'Quem registra as entregas é a equipe da ORCIM.', 'ic-equipe', { href: '#/entregas', label: 'Ver as entregas', icon: 'bi-clipboard-check' }) : EntregaTela.semAcesso(); return; }
  let locais;
  try { locais = (await API.get('/locations?active=true')).filter((l) => l.active !== false); } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
  const vem = new URLSearchParams(location.hash.split('?')[1] || ''); const de = vem.get('local'); const doCh = /^\d+$/.test(vem.get('chamado') || '') ? vem.get('chamado') : '';
  const volta = EntregaTela.rascunho();
  const { FICA_LOCAL, deApi, paraApi, ficaTexto } = EntregaTela;
  //   ticket: o chamado escolhido (sem: disse que é sem chamado). marcados: { id do item: { on, nome, fica, un: [{ etiqueta, como, modelo, fotos }] } }
  //   itens: [{ nome, modelo, etiqueta, qtd, fotos, fica, asset_id… }]. fica: com quem fica (a da entrega; a do item só quando é outra)
  const st = volta || { local: '', ticket: doCh, sem: false, marcados: {}, itens: [], fotos: [], fica: { ...FICA_LOCAL }, obs: '', quem: null };
  if (!volta && de && locais.some((l) => String(l.id) === de)) st.local = de;
  if (!locais.some((l) => String(l.id) === String(st.local))) st.local = '';
  const varias = new Set(locais.map((l) => l.entity_id)).size > 1;
  let prep = null; let quem = null; let quemAuto = ''; let enviando = false;

  el.innerHTML = `<form class="card panel-card et-form" novalidate autocomplete="off"><div class="card-body">
      ${volta ? `<div class="et-volta" role="status"><span><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i> Esta é a entrega que você tinha começado.</span><button type="button" class="btn btn-sm btn-link" data-zerar>${doCh && doCh !== st.ticket ? `Começar a do chamado #${doCh}` : 'Começar do zero'}</button></div>` : ''}
      <p class="et-dica">Preencha o que tiver. Nada é obrigatório.</p>
      <section class="et-sec" aria-labelledby="et-t1"><h6 class="et-tit et-passo" id="et-t1"><span class="ro-pn" aria-hidden="true">1</span> Local e chamado</h6>
        <label class="form-label" for="et-local">Local da entrega</label>
        <select class="form-select" id="et-local"><option value="">Sem local</option>${locais.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((l) => `<option value="${l.id}" ${String(l.id) === String(st.local) ? 'selected' : ''}>${esc(l.name)}${varias && l.entity_name ? ` · ${esc(l.entity_name)}` : ''}</option>`).join('')}</select>
        <div class="et-chamado" id="et-chamado"></div></section>
      <section class="et-sec" aria-labelledby="et-t2"><h6 class="et-tit et-passo" id="et-t2"><span class="ro-pn" aria-hidden="true">2</span> Itens entregues</h6>
        <div id="et-pedidos"></div>
        <div class="et-itens" id="et-itens"></div>
        <div class="et-por"><div class="et-busca" data-ler-caixa><label class="form-label" for="et-q" id="et-q-rot">Etiqueta ou nome do item</label>
          <div class="input-group"><input class="form-control" id="et-q" maxlength="120" autocomplete="off" placeholder="Leia a etiqueta ou escreva" aria-controls="et-achados">${Leitor.botao('#et-q')}</div>
          <div class="et-achados" id="et-achados" aria-live="polite"></div></div>
        <button type="button" class="btn btn-outline-primary et-varios" id="et-varios"><i class="bi bi-list-check" aria-hidden="true"></i> <span></span></button></div>
        <div class="et-soltas" id="et-soltas"></div>
      </section>
      <section class="et-sec" aria-labelledby="et-t3"><h6 class="et-tit et-passo" id="et-t3"><span class="ro-pn" aria-hidden="true">3</span> Com quem fica</h6>
        <div id="et-fica"></div><p class="et-fica-nota" id="et-fica-n" aria-live="polite"></p></section>
      <div class="et-sec" id="et-quem"></div>
      <div class="et-obs"><label class="form-label" for="et-obs">Observação</label>
        <textarea class="form-control" id="et-obs" rows="2" maxlength="500" placeholder="Ex.: ficou na sala do gerente">${esc(st.obs)}</textarea></div>
      <div class="et-fim"><p class="et-resumo-fim" id="et-rf" aria-live="polite"></p><button type="submit" class="btn btn-primary" id="et-ok"><i class="bi bi-check2-circle" aria-hidden="true"></i> Registrar entrega</button></div>
    </div></form>`;
  const $ = (s) => el.querySelector(s);
  const mexer = () => { if (enviando) return; resumir(); EntregaTela.guardar({ ...st, itens: st.itens, quem: quem ? quem.valores() : st.quem }); };
  // ---- o chamado: os itens que ainda esperam e os que foram marcados ----
  const abertos = () => (prep && prep.chamado && prep.chamado.pode_entregar ? prep.chamado.itens.filter((i) => !i.entregue) : []);
  const marcados = () => abertos().filter((i) => (st.marcados[i.id] || {}).on);
  const fotosDosMarcados = () => marcados().flatMap((i) => st.marcados[i.id].un.flatMap((u) => u.fotos));
  const totalFotos = () => st.itens.reduce((n, i) => n + i.fotos.length, st.fotos.length) + fotosDosMarcados().length;
  // o que não está no inventário é cadastrado na entrega, quando dá para saber a empresa
  const cadastra = () => !!(prep && prep.cadastra);
  // sem item nenhum, as fotos ficam aqui; o primeiro item posto leva as que já foram tiradas para o cartão dele
  function desenharSoltas() {
    const cx = $('#et-soltas'); cx.classList.toggle('d-none', !!st.itens.length); cx.innerHTML = st.itens.length ? '' : Entrega.botoesFoto();
    if (!st.itens.length) Entrega.ligarFotos(cx, st.fotos, { total: totalFotos, aoMexer: mexer });
  }

  // ---- itens já postos ----
  // etiqueta, nome e modelo: abertos quando o item entra sozinho; vários de uma vez entram fechados, para a lista não ficar comprida
  const tituloDe = (i) => i.nome || (i.etiqueta ? `Item com a etiqueta ${i.etiqueta}` : 'Item sem nome');
  const subDe = (i) => [i.etiqueta ? `<span class="en-num">${esc(i.etiqueta)}</span>${i.como === 'camera' ? ' (lida pela câmera)' : ''}` : '', i.aberto ? '' : esc(i.modelo || ''), i.asset_id ? esc(i.onde || 'No inventário') : cadastra() ? 'Item novo: entra no inventário' : 'Fica só no comprovante', i.fotos.length && !i.aberto ? `${i.fotos.length} foto${i.fotos.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  const comEtiqueta = (i) => (i.asset_id && !i.porEtq ? i.fixo && !i.temEtq : i.tipo !== 'consumivel' && i.qtd < 2);
  function desenharItens(focar) {
    $('#et-q-rot').textContent = abertos().length || st.itens.length ? 'Outro item, pela etiqueta ou pelo nome' : 'Etiqueta ou nome do item';
    $('#et-varios span').textContent = st.itens.length ? 'Marcar mais itens' : 'Marcar vários itens';
    const cx = $('#et-itens');
    cx.innerHTML = st.itens.map((i, n) => `<article class="et-item ${i.aberto ? 'aberto' : ''}" data-n="${n}" data-ler-caixa>
        <div class="et-item-cab"><button type="button" class="et-item-abre" data-abre aria-expanded="${!!i.aberto}" aria-controls="et-i${n}"><i class="bi bi-chevron-right" aria-hidden="true"></i><span class="et-item-tx"><b data-tit>${esc(tituloDe(i))}</b><small data-sub>${subDe(i)}</small></span></button>
          ${i.fixo ? '' : `<span class="et-qtd ${i.etiqueta ? 'd-none' : ''}">${EntregaTela.qtdHtml(tituloDe(i), i.qtd, i.max || 9999)}</span>`}
          <button type="button" class="btn btn-sm btn-outline-secondary" data-tirar aria-label="Tirar ${esc(tituloDe(i))} da entrega" title="Tirar"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div>
        <div class="et-item-corpo" id="et-i${n}" ${i.aberto ? '' : 'hidden'}>
          <div class="en-campos">${comEtiqueta(i) ? Entrega.campoEtiqueta(`et-i${n}-e`, { valor: i.etiqueta || '', camera: i.como === 'camera' && !!i.etiqueta, nota: i.etqNota || '' }) : i.qtd > 1 && !i.asset_id && i.tipo !== 'consumivel' ? '<p class="et-nada et-un-dica">Para pôr a etiqueta de cada um, ponha um item por vez.</p>' : ''}
            ${i.asset_id ? '' : Entrega.campoNome(`et-i${n}`, i.nome)}${Entrega.campoModelo(`et-i${n}-m`, i.modelo)}</div>
          ${Entrega.botoesFoto()}<div class="et-fica-it" data-fica-it></div></div>
      </article>`).join('');
    cx.querySelectorAll('.et-item').forEach((b) => {
      const n = Number(b.dataset.n); const i = st.itens[n]; const cab = () => { b.querySelector('[data-tit]').textContent = tituloDe(i); b.querySelector('[data-sub]').innerHTML = subDe(i); };
      Entrega.ligarFotos(b, i.fotos, { total: totalFotos, aoMexer: () => { mexer(); cab(); } });
      EntregaTela.ligarQtd(b, i.max || 9999, (v) => { const antes = i.qtd; i.qtd = v; mexer(); if ((antes > 1) !== (v > 1)) { const f = document.activeElement; const s = f && b.contains(f) && f.dataset.soma ? `[data-n="${n}"] [data-soma="${f.dataset.soma}"]` : ''; desenharItens(); if (s) cx.querySelector(s)?.focus({ preventScroll: true }); } });
      b.querySelector('[data-abre]').addEventListener('click', () => { i.aberto = !i.aberto; b.classList.toggle('aberto', i.aberto); b.querySelector('[data-abre]').setAttribute('aria-expanded', String(i.aberto)); b.querySelector('.et-item-corpo').hidden = !i.aberto; cab(); mexer(); });
      b.querySelector('[data-tirar]').addEventListener('click', () => { tirarItem(i); mexer(); desenharItens(); pintarAchados(); sugerirQuem(); $('#et-q').focus({ preventScroll: true }); });
      b.querySelector('[data-nome]')?.addEventListener('input', (e) => { i.nome = e.target.value.replace(/\s+/g, ' ').trim(); cab(); mexer(); });
      b.querySelector('[data-mod]').addEventListener('input', (e) => { i.modelo = e.target.value.trim().toUpperCase(); mexer(); });
      const et = b.querySelector('[data-etq]'); et?.addEventListener('input', () => { limparErroCampo(et); trocouEtiqueta(i, b, et); });
      desenharFica(b.querySelector('[data-fica-it]'), `et-i${n}-f`, i, tituloDe(i));
    });
    desenharSoltas();
    if (focar) cx.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  // a etiqueta escrita no item: se o inventário já conhece, é aquele item (nome, modelo e com quem está se preenchem)
  const esperaEtq = new WeakMap();
  function trocouEtiqueta(i, b, et) {
    const v = et.value.trim().toUpperCase(); const nota = (cls, t) => { i.etqNota = t; const n = b.querySelector('[data-nota]'); if (n) { n.className = `en-etq-nota ${cls}`; n.innerHTML = t; } };
    i.etiqueta = v; i.como = et.dataset.como === 'camera' ? 'camera' : 'digitada'; mexer(); clearTimeout(esperaEtq.get(i)); nota('', '');
    // mudou o número: deixa de ser o item que tinha achado
    if (i.porEtq) { const { antes } = i; Object.assign(i, { asset_id: null, porEtq: false, fixo: false, onde: null, nome: antes.nome, modelo: antes.modelo, fica: antes.fica }); desenharItens(); const x = $(`[data-n="${st.itens.indexOf(i)}"] [data-etq]`); if (x) { x.focus({ preventScroll: true }); x.setSelectionRange(x.value.length, x.value.length); } }
    redesenharCab(i); b.querySelector('.et-qtd')?.classList.toggle('d-none', !!v); if (v.length < 2) return;
    esperaEtq.set(i, setTimeout(async () => {
      const a = await Entrega.acharEtiqueta(v, st.local); const n = st.itens.indexOf(i); if (a === undefined || n < 0 || i.etiqueta !== v || !cxVivo()) return;
      const caixa = $(`[data-n="${n}"]`); const di = (cls, t) => { i.etqNota = t; const z = caixa.querySelector('[data-nota]'); if (z) { z.className = `en-etq-nota ${cls}`; z.innerHTML = t; } }; const ruim = '<i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ';
      if (!a) { di('ok', `<i class="bi bi-check-circle-fill" aria-hidden="true"></i> ${i.como === 'camera' ? 'Lida pela câmera. ' : ''}${cadastra() ? 'Etiqueta nova: vai para a ficha deste item.' : 'Etiqueta nova.'}`); return; }
      if (st.itens.some((x) => x !== i && x.asset_id === a.id)) { di('nao', `${ruim}${esc(a.nome)} já está na entrega.`); return; }
      if (a.pedido) { di('nao', `${ruim}É do pedido do chamado #${esc(a.pedido)}. Marque o item nesse chamado, para o pedido mudar também.`); return; }
      if (a.aviso) { di('nao', `${ruim}${esc(a.nome)}: ${esc(a.aviso)}`); return; }
      if (i.asset_id) { di('nao', `${ruim}Esta etiqueta já é de <b>${esc(a.nome)}</b> (${esc(a.onde || 'inventário')}). Confira o número.`); return; }
      const foco = document.activeElement && caixa.contains(document.activeElement);
      Object.assign(i, { antes: { nome: i.nome, modelo: i.modelo, fica: i.fica }, asset_id: a.id, porEtq: true, fixo: true, qtd: 1, nome: a.nome, modelo: a.modelo || i.modelo, onde: a.onde, fica: i.fica || deApi(a.fica), etqNota: `<i class="bi bi-check-circle-fill" aria-hidden="true"></i> Já está no inventário: <b>${esc(a.nome)}</b>, ${esc(a.onde || '')}.` });
      mexer(); desenharItens(); if (foco) { const x = $(`[data-n="${n}"] [data-etq]`); x?.focus({ preventScroll: true }); x?.setSelectionRange(x.value.length, x.value.length); }
    }, i.como === 'camera' ? 0 : 400));
  }
  const cxVivo = () => !!$('#et-itens') && document.body.contains(el);
  const redesenharCab = (i) => { const b = $(`[data-n="${st.itens.indexOf(i)}"]`); if (b) { b.querySelector('[data-tit]').textContent = tituloDe(i); b.querySelector('[data-sub]').innerHTML = subDe(i); } };

  // ---- 3. com quem fica: a escolha vale para todos, e um item pode ter a sua ----
  const gente = () => (prep && prep.gente) || { setores: [], pessoas: [] }; const abertas = new Set();
  // alvo: o item (ou o marcado do chamado), com .fica própria ou não
  function desenharFica(cx, id, alvo, nome) {
    if (!cx) return; const some = st.fica.modo === 'estoque' || !(prep && prep.gente); cx.classList.toggle('d-none', some); if (some) { cx.innerHTML = ''; return; }
    const v = alvo.fica || st.fica; const t = ficaTexto(v, gente()); const aberta = abertas.has(alvo);
    cx.innerHTML = `<div class="et-fica-lin"><span><i class="bi bi-person-check" aria-hidden="true"></i> Fica com <b>${esc(t || 'o local')}</b>${alvo.pedidoPara && alvo.fica && t ? ' <small>(quem precisa)</small>' : ''}</span><button type="button" class="btn btn-sm btn-link" data-fica-mudar aria-expanded="${aberta}" aria-label="${aberta ? 'Pronto' : 'Mudar só neste item'}: ${esc(nome)}">${aberta ? 'Pronto' : 'Mudar só neste'}</button></div>${aberta ? '<div class="et-fica-esc"></div>' : ''}${aberta && alvo.fica ? '<button type="button" class="btn btn-sm btn-link" data-fica-igual>Deixar igual aos outros</button>' : ''}`;
    const de = (f) => { desenharFica(cx, id, alvo, nome); if (f) cx.querySelector(f)?.focus({ preventScroll: true }); };
    cx.querySelector('[data-fica-mudar]').addEventListener('click', () => { if (aberta) abertas.delete(alvo); else abertas.add(alvo); de(aberta ? '[data-fica-mudar]' : 'input:checked'); });
    cx.querySelector('[data-fica-igual]')?.addEventListener('click', () => { alvo.fica = null; alvo.pedidoPara = false; abertas.delete(alvo); mexer(); sugerirQuem(); de('[data-fica-mudar]'); });
    if (aberta) EntregaTela.comQuemFica(cx.querySelector('.et-fica-esc'), { gente: gente(), valor: v, prefixo: id, temLocal: !!st.local, rotulo: `Com quem fica: ${nome}` }, (x) => { alvo.fica = x; alvo.pedidoPara = false; cx.querySelector('.et-fica-lin b').textContent = ficaTexto(x, gente()) || 'o local'; mexer(); sugerirQuem(); });
  }
  const pintarFicas = () => { $('#et-itens').querySelectorAll('.et-item').forEach((b) => { const n = Number(b.dataset.n); desenharFica(b.querySelector('[data-fica-it]'), `et-i${n}-f`, st.itens[n], tituloDe(st.itens[n])); }); abertos().forEach((i) => { const c = $(`.et-marca[data-item="${i.id}"] [data-fica-it]`); if (c) desenharFica(c, `et-m${i.id}-f`, st.marcados[i.id], i.nome); }); };
  function desenharComQuem() {
    // setor ou pessoa que não é deste local volta para o local
    const g = gente(); const some = (v) => (v.setor_id && !g.setores.some((x) => x.id === v.setor_id)) || (v.pessoa_id && !g.pessoas.some((x) => x.id === v.pessoa_id)) || (v.modo === 'estoque' && !(prep && prep.inventario));
    if (some(st.fica)) st.fica = { ...FICA_LOCAL }; [...st.itens, ...Object.values(st.marcados)].forEach((i) => { if (i.fica && some(i.fica)) i.fica = null; });
    EntregaTela.comQuemFica($('#et-fica'), { gente: g, valor: st.fica, prefixo: 'et-fi', estoque: !!(prep && prep.inventario), temLocal: !!st.local, soLocal: !(prep && prep.gente) }, (v) => { st.fica = v; notaFica(); mexer(); sugerirQuem(); pintarFicas(); });
    notaFica();
  }
  const notaFica = () => { $('#et-fica-n').textContent = st.fica.modo === 'estoque' ? 'Fica guardado até alguém usar.' : st.fica.modo === 'local' ? 'Vale para todos os itens. Dá para mudar em um só, no próprio item.' : 'O item continua contando no local. Vale para todos, e dá para mudar em um só.'; };
  // quem vai ficar com o item é o primeiro nome sugerido em "quem recebeu"; sem ninguém, o gerente ou quem pediu
  function pessoaQueFica() {
    const vs = [st.fica, ...st.itens.map((i) => i.fica), ...marcados().map((i) => st.marcados[i.id].fica)].filter((v) => v && ['setor', 'pessoa'].includes(v.modo) && paraApi(v)); const g = gente();
    const ps = vs.map((v) => (v.modo === 'pessoa' && v.pessoa_id ? g.pessoas.find((x) => x.id === v.pessoa_id) : v.pessoa_nome.trim() ? g.pessoas.find((x) => !x.id && x.nome === v.pessoa_nome) || { nome: v.pessoa_nome.trim() } : null)).filter(Boolean);
    const nomes = new Set(ps.map((x) => x.nome.toLowerCase())); return st.fica.modo !== 'estoque' && nomes.size === 1 ? ps[0] : null;
  }
  const deSempre = () => (prep.sugestoes || []).find((s) => s.quem === 'Gerente') || (st.ticket ? (prep.sugestoes || []).find((s) => s.quem === 'Quem pediu') : null) || {};
  const intocado = () => !!quem && !quem.tracos().length && !quem.ehMesma() && [quemAuto, JSON.stringify({ nome: '', cargo: '', telefone: '' })].includes(JSON.stringify(quem.valores()));
  function sugerirQuem() {
    if (!quem) return; const p = pessoaQueFica(); const livre = intocado(); quem.sugerir(p);
    if (livre) { const s = p ? prep.sugestoes.find((x) => x.fica) : deSempre(); quem.preencher(s); quemAuto = JSON.stringify(quem.valores()); } resumir();
  }
  // o que vai ser gravado, numa linha, ao lado do botão
  function resumir() {
    const r = $('#et-rf'); if (!r || !prep) return; const n = marcados().length + st.itens.length; const l = locais.find((x) => String(x.id) === String(st.local)); const f = st.fica.modo === 'local' ? '' : ficaTexto(st.fica, gente()); const q = quem ? quem.valores().nome : '';
    r.textContent = [n ? plural(n, 'item', 'itens') : '', l ? l.name : '', st.ticket ? `chamado #${st.ticket}` : '', f ? (st.fica.modo === 'estoque' ? 'vai para o Estoque de T.I.' : `fica com ${f}`) : '', q ? `recebido por ${q}` : ''].filter(Boolean).join(' · ');
  }
  // o último item que sai deixa as fotos na entrega
  const tirarItem = (i) => { if (st.itens.length === 1) st.fotos = i.fotos; else i.fotos.forEach((f) => URL.revokeObjectURL(f.src)); st.itens.splice(st.itens.indexOf(i), 1); };
  // a janela do catálogo: marca, desmarca e muda a quantidade do que já veio dela ou foi só escrito
  $('#et-varios').addEventListener('click', async () => {
    const dela = st.itens.filter((i) => !i.asset_id && !i.etiqueta);
    const L = await EntregaTela.marcarVarios(dela.map((i) => ({ ref: i, mat: i.mat || null, nome: i.nome, qtd: i.qtd })), { chamado: st.ticket, cabem: 40 - (st.itens.length - dela.length) });
    if (!L || !$('#et-itens')) return;
    const ficam = new Set(L.map((x) => x.ref).filter(Boolean));
    const novos = L.filter((x) => !x.ref).length;
    L.forEach((x) => { if (x.ref) x.ref.qtd = x.qtd; else { st.itens.push({ mat: x.mat || null, tipo: x.tipo || null, nome: x.nome, modelo: '', etiqueta: '', qtd: x.qtd, aberto: novos === 1, fotos: st.itens.length ? [] : st.fotos }); st.fotos = []; } });
    dela.filter((i) => !ficam.has(i)).forEach(tirarItem);
    mexer(); desenharItens(true); sugerirQuem();
  });
  // vários nomes de uma vez, separados por vírgula ("1,5 m" continua inteiro)
  const nomesDe = (t) => t.split(/;|,(?!\d)/).map((x) => x.trim()).filter((x) => x.length > 1);
  const porEscrito = (t) => { const l = nomesDe(t); (l.length ? l : [t]).forEach((nome) => por({ nome, aberto: l.length < 2 })); };
  function por(i, fica = false) {
    if (st.itens.length >= 40) { toast('Até 40 itens por entrega. Faça outra entrega com o resto.', 'warning'); return; }
    if (i.asset_id && st.itens.some((x) => x.asset_id === i.asset_id)) { toast(`${i.nome} já está na entrega.`, 'info'); limparBusca(); return; }
    st.itens.push({ qtd: 1, modelo: '', etiqueta: '', aberto: !fica, ...i, fotos: st.itens.length ? [] : st.fotos }); st.fotos = []; limparErroCampo($('#et-q')); if (!fica) limparBusca(); mexer(); desenharItens(!fica); sugerirQuem();
  }
  // a busca continua aberta para marcar mais de um; o que já está na entrega leva o visto
  const pintarAchados = () => $('#et-achados').querySelectorAll('[data-k]').forEach((b) => { const on = st.itens.some((x) => x.asset_id === b.dataset.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.querySelector('.bi').className = `bi ${on ? 'bi-check-lg' : 'bi-plus-lg'}`; });
  const limparBusca = () => { $('#et-q').value = ''; delete $('#et-q').dataset.como; $('#et-achados').innerHTML = ''; };

  // ---- procurar: a etiqueta exata entra sozinha quando veio da câmera ----
  let vez = 0; let espera = null;
  async function procurar() {
    const campo = $('#et-q'); const t = campo.value.trim(); const cx = $('#et-achados'); vez += 1; const minha = vez;
    if (t.length < 2) { cx.innerHTML = ''; return null; }
    const lida = campo.dataset.como === 'camera'; let achados = [];
    try { achados = await API.get(`/entregas/procurar?q=${encodeURIComponent(t)}${st.local ? `&location_id=${st.local}` : ''}`); } catch (e) { if (minha === vez) cx.innerHTML = `<p class="et-nada">${esc(e.message)}</p>`; return null; }
    if (minha !== vez || !document.body.contains(cx)) return null;
    const exato = achados.find((a) => a.exata);
    const deItem = (a) => ({ asset_id: a.id, nome: a.nome, modelo: a.modelo || '', etiqueta: a.etiqueta || '', temEtq: !!a.etiqueta, como: lida && a.exata ? 'camera' : 'digitada', onde: a.onde, fixo: a.controle !== 'quantidade', max: a.quantidade, fica: deApi(a.fica) });
    if (lida && exato && !exato.aviso) { por(deItem(exato)); return []; }
    if (lida && exato && exato.pedido && (!st.ticket || st.ticket === exato.pedido)) { marcarAchado(exato, true); return []; }
    const pareceEtiqueta = lida || (/\d/.test(t) && !/\s/.test(t) && t.length <= 20);
    cx.innerHTML = `${achados.map((a, k) => (a.pedido ? `<button type="button" class="et-achado" data-p="${k}" data-ux-rotulo="Marcar item do chamado"><span><b>${esc(a.nome)}</b>${a.etiqueta ? ` <span class="en-num">${esc(a.etiqueta)}</span>` : ''}<small>Está no pedido do chamado #${esc(a.pedido)}: ${a.pedido === st.ticket ? 'marcar como entregue' : 'escolher o chamado e marcar'}</small></span><i class="bi bi-check2-square" aria-hidden="true"></i></button>` : a.aviso ? `<div class="et-achado nao"><span><b>${esc(a.nome)}</b>${a.etiqueta ? ` <span class="en-num">${esc(a.etiqueta)}</span>` : ''}<small><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ${esc(a.aviso)}</small></span></div>`
      : `<button type="button" class="et-achado" data-k="${k}" data-id="${a.id}" data-ux-rotulo="Escolher item achado"><span><b>${esc(a.nome)}</b>${a.etiqueta ? ` <span class="en-num">${esc(a.etiqueta)}</span>` : ''}<small>${esc(a.onde || '')}${a.controle === 'quantidade' ? ` · ${a.quantidade} un` : ''} · ${esc(a.situacao)}</small></span><i class="bi bi-plus-lg" aria-hidden="true"></i></button>`)).join('')}
      ${exato ? '' : `<button type="button" class="et-achado et-assim" data-assim data-ux-rotulo="Pôr item sem inventário"><span><b>${nomesDe(t).length > 1 ? `Pôr os ${nomesDe(t).length} itens: ${nomesDe(t).map(esc).join(' · ')}` : `Pôr "${esc(t)}" assim mesmo`}</b><small>${nomesDe(t).length > 1 ? (cadastra() ? 'Itens novos: entram no inventário' : 'Ficam só no comprovante') : pareceEtiqueta ? `A etiqueta não está no inventário: ${cadastra() ? 'o item é cadastrado com ela' : 'fica só no comprovante'}` : cadastra() ? 'Item novo: entra no inventário' : 'Fica só no comprovante'}</small></span><i class="bi bi-plus-lg" aria-hidden="true"></i></button>`}`;
    const varios = achados.filter((a) => !a.pedido && !a.aviso).length > 1;
    cx.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
      const posto = st.itens.find((x) => x.asset_id === b.dataset.id);
      if (posto) { tirarItem(posto); mexer(); desenharItens(); } else por(deItem(achados[Number(b.dataset.k)]), varios);
      if (b.isConnected) pintarAchados();
    }));
    pintarAchados();
    cx.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => marcarAchado(achados[Number(b.dataset.p)], lida)));
    cx.querySelector('[data-assim]')?.addEventListener('click', () => { if (pareceEtiqueta) porEtiqueta(t, lida); else porEscrito(t); });
    return achados;
  }
  // etiqueta que o inventário não conhece: o item entra aberto, com o cursor no nome
  const porEtiqueta = (t, lida) => { por({ nome: '', etiqueta: t.toUpperCase(), como: lida ? 'camera' : 'digitada', aberto: true }); $('#et-itens').lastElementChild?.querySelector('[data-nome]')?.focus({ preventScroll: true }); };
  const q = $('#et-q');
  q.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(procurar, q.dataset.como === 'camera' ? 0 : 280); });
  q.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return; e.preventDefault(); clearTimeout(espera);
    procurar().then(() => { const b = $('#et-achados .et-achado:not(.nao):not(.on)'); if (b && document.activeElement === q) { b.click(); limparBusca(); } });
  });

  // ---- o chamado da entrega: escolher um e marcar os itens que foram entregues ----
  const { ETAPA: ST, plural } = EntregaTela;
  function desenharChamado() {
    const cx = $('#et-chamado'); const cp = $('#et-pedidos'); const c = prep.chamado; cp.innerHTML = '';
    if (!c && st.sem) {
      cx.innerHTML = '<div class="et-ch et-ch-sem"><div class="et-ch-cab"><i class="bi bi-dash-circle" aria-hidden="true"></i><div class="et-ch-tx"><b>Sem chamado</b><small>Dá para ligar a um depois, no comprovante.</small></div><button type="button" class="btn btn-sm btn-outline-secondary" data-ch-quero>Escolher um chamado</button></div></div>';
      cx.querySelector('[data-ch-quero]').addEventListener('click', () => { st.sem = false; mexer(); desenharChamado(); $('#et-cq').focus({ preventScroll: true }); }); return;
    }
    if (!c) { EntregaTela.buscaDeChamado(cx, { lista: prep.chamados, local: st.local, prefixo: 'et-', aoEscolher: escolherChamado, semChamado: () => { st.sem = true; mexer(); desenharChamado(); $('[data-ch-quero]').focus({ preventScroll: true }); } }); return; }
    cx.innerHTML = `<div class="et-ch">${EntregaTela.cabecalhoDoChamado(c, 'Tirar o chamado')}</div>`;
    const feitos = c.itens.filter((i) => i.entregue); const ab = c.itens.filter((i) => !i.entregue);
    const detalhe = (i) => [i.detalhe, ST[i.status], i.para ? `para ${i.para}` : '', i.destino === 'estoque' ? 'vai para o Estoque de T.I. do local' : i.destino === 'nenhum' ? 'consumível' : '', st.local && i.location_id && i.location_id !== st.local ? `era para ${i.local}: passa para este local` : ''].filter(Boolean).map(esc).join(' · ');
    cp.innerHTML = `<div class="et-ped">
        ${ab.length ? `<div class="et-marcar" role="group" aria-labelledby="et-mt"><div class="et-marcar-cab"><span id="et-mt">${c.pode_entregar ? 'Marque o que foi entregue' : 'Itens do chamado'}</span>${c.pode_entregar && ab.length > 1 ? '<button type="button" class="btn btn-sm btn-link" data-todos></button>' : ''}</div>
          ${ab.map((i) => `<div class="et-marca" data-item="${i.id}"><label class="et-marca-cab"><input type="checkbox" class="form-check-input" ${c.pode_entregar ? '' : 'disabled'}><span><b>${i.qtd} ${esc(i.un)} · ${esc(i.nome)}</b><small>${detalhe(i)}</small></span></label><div class="et-marca-corpo"></div></div>`).join('')}</div>` : ''}
        ${EntregaTela.feitosDoChamado(feitos)}
        <p class="et-ch-nota" id="et-cn" aria-live="polite"></p></div>`;
    cx.querySelector('[data-ch-tirar]').addEventListener('click', async () => { if (await podeLargar()) { largarChamado(); mexer(); await atualizar(); $('#et-cq')?.focus({ preventScroll: true }); } });
    cp.querySelectorAll('.et-marca').forEach((b) => { const i = ab.find((x) => x.id === b.dataset.item); b.querySelector('input').addEventListener('change', (e) => { marcar(i, e.target.checked); mexer(); sugerirQuem(); }); marcar(i, !!(st.marcados[i.id] || {}).on); });
    cp.querySelector('[data-todos]')?.addEventListener('click', () => { const on = marcados().length < ab.length; ab.forEach((i) => marcar(i, on)); mexer(); sugerirQuem(); });
    contar();
  }
  // marcar abre a etiqueta, o nome, o modelo e as fotos do item; desmarcar guarda o que já foi preenchido, para o caso de marcar de novo
  const semFicha = (i) => i.destino === 'nenhum' || i.destino === 'estoque';
  function novoMarcado(i) { return { on: false, nome: i.nome, fica: deApi(i.fica), pedidoPara: !!i.fica, un: [] }; }
  function marcar(i, on) {
    const b = $(`.et-marca[data-item="${i.id}"]`); if (!b) return;
    const m = st.marcados[i.id] || novoMarcado(i); m.un = i.unidades.map((u, k) => m.un[k] || { etiqueta: '', como: 'digitada', modelo: u.modelo || '', fotos: [] }); m.on = on; if (on || st.marcados[i.id]) st.marcados[i.id] = m;
    b.classList.toggle('on', on); b.querySelector('input').checked = on; const corpo = b.querySelector('.et-marca-corpo'); const id = `et-m${i.id}`;
    corpo.innerHTML = on ? `${Entrega.unidadesHtml(i.unidades, id, { porUnidade: i.por_unidade, valores: m.un, nome: m.nome })}${semFicha(i) ? '' : '<div class="et-fica-it" data-fica-it></div>'}` : '';
    if (on) {
      const nome = corpo.querySelector('[data-nome]'); nome.addEventListener('input', () => { m.nome = nome.value.replace(/\s+/g, ' ').trim(); delete nome.dataset.auto; mexer(); });
      Entrega.ligarUnidades(corpo, i.unidades, m.un.map((u) => u.fotos), { total: totalFotos, local: () => st.local, aoMexer: () => { Entrega.lerUnidades(corpo).forEach((u, k) => Object.assign(m.un[k], u)); mexer(); },
        aoAchar: (a) => { if (nome.value.trim() === i.nome || nome.dataset.auto) { nome.value = a.nome; nome.dataset.auto = '1'; m.nome = a.nome; } } });
      desenharFica(corpo.querySelector('[data-fica-it]'), `${id}-f`, m, i.nome);
    }
    contar();
  }
  function contar() {
    const ab = abertos(); const n = marcados().length; const nota = $('#et-cn'); if (!nota) return;
    const bt = $('#et-pedidos [data-todos]'); if (bt) bt.textContent = n === ab.length ? 'Desmarcar todos' : 'Marcar todos';
    nota.textContent = !prep.chamado.itens.length ? 'Este chamado não tem item pedido. Marque abaixo o que foi entregue: aparece no chamado.' : !ab.length ? (prep.chamado.pode_entregar ? 'Os itens deste chamado já foram entregues. Esta entrega também fica ligada a ele.' : 'Seu perfil não entrega os itens deste chamado. A entrega fica ligada a ele.')
      : n ? `${plural(n, 'item marcado passa', 'itens marcados passam')} para Entregue no chamado.` : 'Nenhum item marcado: o pedido não muda.';
  }
  const largarChamado = () => { fotosDosMarcados().forEach((f) => URL.revokeObjectURL(f.src)); st.ticket = ''; st.marcados = {}; };
  const podeLargar = async () => !Object.values(st.marcados).some((m) => m.un.some((u) => u.etiqueta || u.fotos.length)) || confirmDialog({ title: `Tirar o chamado #${st.ticket}?`, body: 'As etiquetas e as fotos dos itens marcados saem junto.', confirmText: 'Tirar o chamado', danger: true });
  async function escolherChamado(id) { st.ticket = String(id); st.sem = false; st.marcados = {}; mexer(); await atualizar(true); $('#et-t2').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); $('#et-pedidos .et-marca input')?.focus({ preventScroll: true }); }
  // o item achado pela etiqueta está num pedido
  async function marcarAchado(a, lida) {
    limparBusca(); limparErroCampo($('#et-q'));
    if (st.ticket !== a.pedido) { if (st.ticket && !(await podeLargar())) return; largarChamado(); await escolherChamado(a.pedido); }
    const i = abertos().find((x) => x.id === a.pedido_item); if (!i) return;
    const k = i.unidades.findIndex((u) => u.etiqueta && a.etiqueta && u.etiqueta.toUpperCase() === a.etiqueta.toUpperCase());
    const m = st.marcados[i.id] || novoMarcado(i); if (!m.un.length) m.un = i.unidades.map((u) => ({ etiqueta: '', como: 'digitada', modelo: u.modelo || '', fotos: [] }));
    if (k >= 0 && i.por_unidade) Object.assign(m.un[k], { etiqueta: a.etiqueta.toUpperCase(), como: lida ? 'camera' : 'digitada' });
    st.marcados[i.id] = m; marcar(i, true); mexer(); sugerirQuem(); $(`.et-marca[data-item="${i.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast(`${i.nome}: marcado no chamado #${a.pedido}.`, 'success');
  }

  // ---- o que depende do local e do chamado: itens esperando e quem recebe ----
  async function buscarPreparo() {
    const p = new URLSearchParams(); if (st.local) p.set('location_id', st.local); if (st.ticket) p.set('ticket_id', st.ticket);
    try { return await API.get(`/entregas/preparo${String(p) ? `?${p}` : ''}`); } catch (e) {
      if (st.ticket && e.data && e.data.campo === 'chamado') { toast(e.message, 'warning'); largarChamado(); return buscarPreparo(); }
      showError(e); return { sugestoes: [], ultima: null, chamados: [], chamado: null, cadastra: false, gente: { setores: [], pessoas: [] } };
    }
  }
  // o local do chamado escolhido: fica o da tela se algum item dele vai para lá; senão, vale o do chamado
  function localDoChamado(c) {
    const vao = c.itens.filter((i) => !i.entregue).map((i) => i.location_id); if (st.local && (st.local === c.location_id || vao.includes(st.local))) return st.local;
    const tem = (id) => locais.some((l) => String(l.id) === String(id)); if (c.location_id && tem(c.location_id)) return c.location_id;
    const l = locais.find((x) => String(x.id) === st.local); return l && String(l.entity_id) === String(c.entity_id) ? st.local : '';
  }
  let rodada = 0;
  async function atualizar(escolheu = false) {
    rodada += 1; const minha = rodada; const cq = $('#et-quem');
    let novo = await buscarPreparo(); if (minha !== rodada || !cq.isConnected) return;
    if (escolheu && novo.chamado) {
      const l = localDoChamado(novo.chamado);
      if (l !== st.local) {
        const tinha = st.local; st.local = l; $('#et-local').value = l; limparErroCampo($('#et-local')); novo = await buscarPreparo(); if (minha !== rodada || !cq.isConnected) return;
        if (tinha) toast(l ? `Local trocado para ${locais.find((x) => String(x.id) === l).name}, o do chamado #${st.ticket}.` : `O chamado #${st.ticket} é de outra empresa. O local ficou em branco.`, 'info');
      }
    }
    // quem já escreveu o nome ou assinou não perde nada ao trocar o local
    const antes = quem ? { v: quem.valores(), t: quem.tracos() } : null; const fica = !!antes && (antes.t.length > 0 || JSON.stringify(antes.v) !== quemAuto);
    if (quem) { st.quem = null; quem.fim(); quem = null; }
    prep = novo;
    // o que outra pessoa entregou enquanto isso sai da marcação; as fotos tiradas ficam na entrega
    const vivos = new Set(abertos().map((i) => i.id)); Object.keys(st.marcados).filter((k) => !vivos.has(k)).forEach((k) => { const f = st.marcados[k].on ? st.marcados[k].un.flatMap((u) => u.fotos) : []; if (!st.itens.length) st.fotos.push(...f); delete st.marcados[k]; });
    const ini = fica ? antes.v : st.quem && st.quem.nome ? st.quem : null;
    desenharComQuem(); desenharChamado();
    cq.innerHTML = Entrega.quemHtml(prep, 'et', ini || deSempre(), { titulo: '<span class="ro-pn" aria-hidden="true">4</span> Quem recebeu' });
    quem = Entrega.ligarQuem(cq, prep, mexer); quemAuto = ini ? '' : JSON.stringify(quem.valores()); sugerirQuem();
    if (fica && antes.t.length) requestAnimationFrame(() => { if (quem) quem.porTracos(antes.t); });
    desenharItens(); resumir();
  }
  $('#et-local').addEventListener('change', async (e) => {
    const novo = e.target.value; const l = locais.find((x) => String(x.id) === novo); const c = prep && prep.chamado;
    // o chamado é de uma empresa só: local de outra tira o chamado da entrega
    if (c && l && String(l.entity_id) !== String(c.entity_id)) { if (!(await podeLargar())) { e.target.value = st.local; return; } toast(`O chamado #${c.id} é de outra empresa e saiu da entrega.`, 'info'); largarChamado(); }
    st.local = novo; limparErroCampo(e.target); mexer(); atualizar(); if ($('#et-q').value) procurar();
  });
  $('#et-obs').addEventListener('input', (e) => { st.obs = e.target.value; mexer(); });
  $('[data-zerar]')?.addEventListener('click', () => { [st, ...st.itens].forEach((i) => i.fotos.forEach((f) => URL.revokeObjectURL(f.src))); fotosDosMarcados().forEach((f) => URL.revokeObjectURL(f.src)); EntregaTela.guardar(null); router(); });

  $('.et-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (enviando) return;
    // ficou algo escrito na busca: se só existe um caminho, entra sozinho; se há parecidos no inventário, a pessoa escolhe
    if ($('#et-achados .et-achado.on')) limparBusca(); // já marcou o que achou nessa busca
    const t = q.value.trim();
    if (t) {
      clearTimeout(espera); const lida = q.dataset.como === 'camera'; const achados = await procurar();
      if (q.value.trim() && achados && !achados.length) { if (/\d/.test(t) && !/\s/.test(t) && t.length <= 20) porEtiqueta(t, lida); else porEscrito(t); }
      if (q.value.trim()) { erroCampo(q, 'Escolha o item na lista abaixo, ou apague para seguir sem ele.'); return; }
    }
    const assinou = quem ? quem.ler() : { recebeu: {} }; if (!assinou) return;
    const daqui = marcados(); const vazia = !daqui.length && !st.itens.length && !st.fotos.length && !st.obs.trim() && !assinou.recebeu.nome && !assinou.imagem;
    if (vazia && (st.ticket || !st.local)) { toast(st.ticket ? 'Marque o que foi entregue, ou ponha uma foto ou a assinatura.' : 'A entrega está em branco. Ponha uma foto, um item ou a assinatura.', 'warning'); $('#et-pedidos .et-marca input')?.focus(); return; }
    // esquecer de marcar é fácil, e o pedido continuaria esperando
    if (abertos().length && !daqui.length && !(await confirmDialog({ title: 'Nenhum item marcado', body: `A entrega fica ligada ao chamado #${st.ticket}, mas os itens dele continuam esperando.`, confirmText: 'Registrar assim mesmo' }))) { $('#et-pedidos .et-marca input')?.focus(); return; }
    const fd = new FormData();
    // item sem nome nem etiqueta, mas com foto ou modelo, não se perde
    const nomeDe = (i) => i.nome || (i.etiqueta ? '' : i.modelo || (i.fotos.length ? 'Item sem nome' : ''));
    fd.append('dados', JSON.stringify({ location_id: st.local, destino: st.fica.modo === 'estoque' ? 'estoque' : 'uso', fica: paraApi(st.fica), observacao: st.obs, recebeu: assinou.recebeu, assinatura_de: assinou.assinatura_de, ticket_id: st.ticket || undefined,
      pedidos: daqui.map((i) => { const m = st.marcados[i.id]; return { id: i.id, nome: m.nome && m.nome !== i.nome ? m.nome : undefined, fica: m.fica ? paraApi(m.fica) : undefined, unidades: m.un.map((u) => ({ etiqueta: u.etiqueta, como: u.como, modelo: u.modelo })) }; }),
      itens: st.itens.map((i) => ({ asset_id: i.asset_id, nome: nomeDe(i), modelo: i.modelo, fica: i.fica ? paraApi(i.fica) : undefined, qtd: i.qtd, un: 'un', etiqueta: i.etiqueta, como: i.como })) }));
    st.itens.forEach((i, n) => i.fotos.forEach((f) => fd.append(`foto_${n}`, f.blob, Entrega.extFoto(f))));
    daqui.forEach((i, n) => st.marcados[i.id].un.forEach((u, k) => u.fotos.forEach((f) => fd.append(`foto_p${n}_${k}`, f.blob, Entrega.extFoto(f)))));
    st.fotos.forEach((f) => fd.append('foto_geral', f.blob, Entrega.extFoto(f)));
    if (assinou.imagem) fd.append('assinatura', await assinou.imagem(), 'rubrica.png');
    const ok = $('#et-ok'); const era = ok.innerHTML; enviando = true; ok.disabled = true; ok.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Enviando…';
    try {
      const r = await API.post('/entregas', fd, true);
      EntregaTela.guardar(null); quem?.fim();
      toast(`Entrega registrada. Código ${r.codigo}.${r.pedidos ? ` ${plural(r.pedidos, 'item do chamado passou', 'itens do chamado passaram')} para Entregue.` : ''}`, 'success'); location.hash = `#/entregas/${r.id}`;
    } catch (e) {
      // nada se perde: a tela continua com as fotos e a assinatura
      enviando = false; ok.disabled = false; ok.innerHTML = era;
      const d = e.data || {}; if (d.campo === 'assinatura' && quem && quem.ehMesma()) quem.usarMesma(false);
      if (d.mudou) await atualizar(); // alguém mexeu no pedido enquanto isso
      const alvo = d.campo === 'local' ? $('#et-local') : d.campo === 'item' ? q : d.campo === 'chamado' ? $('#et-cq') : d.campo === 'etiqueta' ? abrirDaEtiqueta(d.etiqueta) || q : d.campo && quem ? quem.campo(d.campo) : null;
      if (alvo) erroCampo(alvo, e.message); else showError(e);
    }
  });
  // o campo da etiqueta com erro pode estar num item fechado
  function abrirDaEtiqueta(e) { const c = [...el.querySelectorAll('.et-marca [data-etq], .et-item [data-etq]')].filter((x) => x.value.trim().toUpperCase() === e).pop(); const b = c && c.closest('.et-item:not(.aberto)'); if (b) b.querySelector('[data-abre]').click(); return c; }
  await atualizar(!volta && !!st.ticket);
};

// ===================== Entregas feitas =====================
Views.entregas = async function entregas(el) {
  if (!Entrega.veEntregas()) { el.innerHTML = EntregaTela.semAcesso(); return; }
  const st = { q: '', periodo: '30', local: '', tecnicos: [], rubrica: '' };
  try { Object.assign(st, JSON.parse(sessionStorage.getItem('et_filtros') || '{}')); } catch { /* padrão */ }
  const PER = [['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias'], ['tudo', 'Tudo']];
  const locais = await API.get('/locations?active=true').catch(() => []);
  el.innerHTML = `<div class="card panel-card mb-3"><div class="card-body">
      <div class="ds-filtros">
        <div class="iv-busca"><i class="bi bi-search" aria-hidden="true"></i><input class="form-control form-control-sm" id="et-busca" placeholder="Item, etiqueta, quem recebeu ou código" value="${esc(st.q)}" aria-label="Buscar entrega"></div>
        <div class="seg" role="group" aria-label="Período">${PER.map(([k, n]) => `<button type="button" data-per="${k}" aria-pressed="${st.periodo === k}" class="${st.periodo === k ? 'active' : ''}">${n}</button>`).join('')}</div>
        <select class="form-select form-select-sm" id="et-flocal" aria-label="Local"><option value="">Todos os locais</option>${locais.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((l) => `<option value="${l.id}" ${String(l.id) === String(st.local) ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        ${EntregaTela.registra() ? '<a class="btn btn-primary btn-sm ms-md-auto" href="#/entregas/nova"><i class="bi bi-plus-lg" aria-hidden="true"></i> Nova entrega</a>' : ''}
      </div>
      <div class="tb-grupos et-grupos" id="et-chips"></div>
    </div></div>
    <div class="oc-resumo" id="et-resumo" role="status"></div><div id="et-lista">${spinner()}</div>`;
  const $ = (s) => el.querySelector(s); let dados = { entregas: [] }; let vez = 0;
  const guardar = () => { try { sessionStorage.setItem('et_filtros', JSON.stringify(st)); } catch { /* sem armazenamento */ } };
  const passa = (e) => (!st.tecnicos.length || st.tecnicos.includes(String(e.tecnico_id))) && (!st.rubrica || (st.rubrica === 'com') === e.tem_rubrica);

  async function carregar() {
    guardar(); vez += 1; const minha = vez; const p = new URLSearchParams();
    if (st.q) p.set('q', st.q); if (st.local) p.set('location_id', st.local);
    if (st.periodo !== 'tudo') { const d = new Date(Date.now() - Number(st.periodo) * 864e5); p.set('de', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); }
    try { const r = await API.get(`/entregas?${p}`); if (minha !== vez || !document.body.contains(el.querySelector('#et-lista'))) return; dados = r; } catch (e) { if (minha === vez) $('#et-lista').innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    chips(); desenhar();
  }
  function chips() {
    const L = dados.entregas; const tec = new Map(); L.forEach((e) => { if (e.tecnico_id) tec.set(String(e.tecnico_id), e.entregue_por || 'Sem nome'); });
    st.tecnicos = st.tecnicos.filter((t) => tec.has(t));
    const um = (on, rot, n, attr) => `<button type="button" class="f-chip ${on ? 'on' : ''} ${n ? '' : 'f-zero'}" aria-pressed="${on}" ${attr}>${rot} <b>${n}</b></button>`;
    const curto = (n) => { const p = n.trim().split(/\s+/)[0]; return [...tec.values()].filter((x) => x.trim().split(/\s+/)[0] === p).length > 1 ? n : p; };
    $('#et-chips').innerHTML = `${tec.size > 1 ? `<div class="tb-grupo"><span class="tb-label">Técnico</span><div class="chip-row">${[...tec.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([id, n]) => um(st.tecnicos.includes(id), esc(curto(n)), L.filter((e) => String(e.tecnico_id) === id).length, `data-tec="${id}" data-ux-rotulo="Filtro por técnico" title="${esc(n)}"`)).join('')}</div></div>` : ''}
      ${L.length ? `<div class="tb-grupo"><span class="tb-label">Assinatura</span><div class="chip-row">${um(st.rubrica === 'com', 'Assinadas', L.filter((e) => e.tem_rubrica).length, 'data-rub="com"')}${um(st.rubrica === 'sem', 'Sem assinatura', L.filter((e) => !e.tem_rubrica).length, 'data-rub="sem"')}</div></div>` : ''}`;
    el.querySelectorAll('[data-tec]').forEach((b) => b.addEventListener('click', () => { const t = b.dataset.tec; st.tecnicos = st.tecnicos.includes(t) ? st.tecnicos.filter((x) => x !== t) : [...st.tecnicos, t]; guardar(); chips(); desenhar(); }));
    el.querySelectorAll('[data-rub]').forEach((b) => b.addEventListener('click', () => { st.rubrica = st.rubrica === b.dataset.rub ? '' : b.dataset.rub; guardar(); chips(); desenhar(); }));
  }
  function desenhar() {
    const L = dados.entregas.filter(passa); const v = L.filter((e) => !e.anulada_em); const soma = (f) => v.reduce((n, e) => n + (Number(f(e)) || 0), 0);
    const lista = $('#et-lista');
    $('#et-resumo').innerHTML = L.length ? `<span><b>${v.length}</b> ${v.length === 1 ? 'entrega' : 'entregas'}</span><span><b>${soma((e) => e.quantity)}</b> itens</span><span><i class="bi bi-vector-pen" aria-hidden="true"></i> <b>${v.filter((e) => e.tem_rubrica).length}</b> assinadas</span>${dados.ve_valor ? `<span><i class="bi bi-cash-coin" aria-hidden="true"></i> <b>${EntregaTela.moeda(soma((e) => e.valor))}</b></span>` : ''}${dados.mais ? '<span>Mostrando as 500 mais recentes</span>' : ''}` : '';
    if (!L.length) {
      const filtro = st.q || st.local || st.tecnicos.length || st.rubrica || st.periodo !== 'tudo';
      lista.innerHTML = emptyState(filtro ? 'Nenhuma entrega com esse filtro' : 'Nenhuma entrega registrada', filtro ? 'Aumente o período ou tire um filtro.' : 'As entregas dos pedidos e as registradas aqui aparecem nesta lista.', 'bi-clipboard-check',
        EntregaTela.registra() ? { href: '#/entregas/nova', label: 'Nova entrega', icon: 'bi-plus-lg' } : null);
      return;
    }
    lista.innerHTML = `<div class="et-lista">${L.map((e) => { const it = EntregaTela.nomes([...e.itens, ...(e.depois || [])]); return `<a class="et-linha ${e.anulada_em ? 'anulada' : ''}" href="#/entregas/${e.id}" data-ux-rotulo="Abrir entrega">
        <span class="et-l-quando">${esc(new Date(e.quando).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }))}<small>${esc(new Date(e.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</small></span>
        <span class="et-l-item"><b>${it.length ? `${esc(it.slice(0, 2).join(', '))}${it.length > 2 ? ` e mais ${it.length - 2}` : ''}` : 'Sem item escrito'}</b><small><i class="bi bi-geo-alt" aria-hidden="true"></i> ${esc(e.local || 'Sem local')}${e.ticket_id ? ` · chamado #${esc(e.ticket_id)}` : EntregaTela.registra() && !e.anulada_em ? ' · sem chamado' : ''}</small></span>
        <span class="et-l-quem">${e.recebeu_nome ? esc(e.recebeu_nome) : '<span class="text-muted">Sem nome</span>'}<small>entregue por ${esc(e.entregue_por || 'sem nome')}</small></span>
        <span class="et-l-prova">${e.anulada_em ? '<span class="tg tg-red">Anulada</span>' : `<span class="et-prova ${e.tem_rubrica ? '' : 'falta'}">${e.tem_rubrica ? '<i class="bi bi-vector-pen" aria-hidden="true"></i> Assinada' : 'Sem assinatura'}</span><span class="et-prova ${e.fotos ? '' : 'falta'}" title="${e.fotos === 1 ? '1 foto' : `${e.fotos} fotos`}"><i class="bi bi-camera" aria-hidden="true"></i> ${e.fotos}</span>`}<small class="en-num">${e.hash ? Entrega.codigo(e.hash) : 'sem código'}</small></span>
        ${dados.ve_valor ? `<span class="et-l-valor">${e.valor === null || e.valor === undefined ? '<small>sem valor</small>' : EntregaTela.moeda(e.valor)}</span>` : ''}
      </a>`; }).join('')}</div>`;
    lista.firstElementChild.classList.toggle('com-valor', !!dados.ve_valor);
  }
  let espera = null;
  $('#et-busca').addEventListener('input', (e) => { clearTimeout(espera); espera = setTimeout(() => { st.q = e.target.value.trim(); carregar(); }, 300); });
  $('#et-flocal').addEventListener('change', (e) => { st.local = e.target.value; carregar(); });
  el.querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => { st.periodo = b.dataset.per; el.querySelectorAll('[data-per]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar(); }));
  await carregar();
};

// ===================== O comprovante =====================
Views.entregaUma = async function entregaUma(id, el) {
  if (!Entrega.veEntregas()) { el.innerHTML = EntregaTela.semAcesso(); return; }
  let e; let marca = {};
  try { [e, marca] = await Promise.all([API.get(`/entregas/${id}`), Conexao.buscar('/api/settings/public').then((r) => r.json()).catch(() => ({}))]); } catch (x) { el.innerHTML = emptyState(x.status === 404 ? 'Entrega não encontrada' : 'Não foi possível carregar', x.message, 'bi-clipboard-x', x.status === 404 ? { href: '#/entregas', label: 'Ver as entregas', icon: 'bi-clipboard-check' } : null); return; }
  const papel = String(new URLSearchParams(location.hash.split('?')[1] || '').get('codigo') || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  const c = e.conferencia; const difere = papel && (!e.hash || !e.hash.startsWith(papel));
  const aviso = (cls, ic, t, x) => `<div class="et-conf ${cls}" role="status"><i class="bi ${ic}" aria-hidden="true"></i><div><b>${t}</b><span>${x}</span></div></div>`;
  const situacao = difere ? aviso('nao', 'bi-shield-x', 'O código do papel não é o desta entrega', `No papel começa com <span class="en-num">${esc(Entrega.codigo(papel))}</span>; aqui é <span class="en-num">${esc(e.codigo || 'sem código')}</span>. O registro foi trocado depois que o papel saiu.`)
    : c.situacao === 'confere' ? aviso('ok', 'bi-shield-check', papel ? 'O papel e o sistema conferem' : 'Código confere', 'Nada mudou desde a entrega: itens, fotos, quem recebeu e assinatura são os mesmos.')
      : c.situacao === 'mudou' ? aviso('nao', 'bi-shield-x', 'Este registro mudou depois da entrega', `Não é mais igual ao que foi assinado: ${esc(c.mudou.join(', '))}.${c.fotos_que_faltam ? ` ${c.fotos_que_faltam === 1 ? 'Falta 1 foto' : `Faltam ${c.fotos_que_faltam} fotos`}.` : ''}`)
        : aviso('', 'bi-shield', 'Entrega sem código', 'Foi registrada antes de o código existir. Não dá para conferir se algo mudou.');
  const fotos = e.lista_fotos.map((f, i) => ({ src: Entrega.comToken(f.url), nome: `Foto ${i + 1}` }));
  const lin = (r, v) => (v ? `<div><dt>${r}</dt><dd>${v}</dd></div>` : '');
  const doc = `<div class="rl-doc et-doc" id="et-doc">
      <header class="et-doc-cab"><div><div class="rl-capa-marca">${marca.logo ? `<img src="${esc(marca.logo)}" alt="">` : '<i class="bi bi-headset"></i>'}<span>${esc(marca.app_name || 'Central de Serviços')}</span></div>
        <h1>Comprovante de entrega</h1><p>Nº ${e.id} · ${esc(fmt.dateTime(e.quando))}</p></div>
        ${e.qr ? `<figure class="et-qr">${e.qr}<figcaption>Aponte a câmera<br>para conferir</figcaption></figure>` : ''}</header>
      ${e.anulada_em ? `<p class="et-anulada"><b>ENTREGA ANULADA</b> em ${esc(fmt.dateTime(e.anulada_em))}${e.anulada_por ? ` por ${esc(e.anulada_por)}` : ''}: ${esc(e.anulada_motivo || '')}</p>` : ''}
      <dl class="et-doc-dados">${lin('Local', `${esc(e.local || 'Não informado')}${e.empresa ? `<small>${esc(e.empresa)}</small>` : ''}`)}${lin('Entregue por', esc(e.entregue_por || '—'))}
        ${lin('Recebido por', e.recebeu_nome ? `${esc(e.recebeu_nome)}<small>${[e.recebeu_cargo, e.recebeu_telefone ? Entrega.fone(e.recebeu_telefone) : ''].filter(Boolean).map(esc).join(' · ')}</small>` : 'Não informado')}
        ${lin('Chamado', e.ticket_id ? `<a href="#/tickets/${e.ticket_id}">#${esc(e.ticket_id)}</a>${e.chamado_titulo ? `<small>${esc(e.chamado_titulo)}</small>` : ''}${e.ligado_depois ? '<small>Ligado depois da entrega</small>' : ''}` : '')}</dl>
      ${e.itens.length ? `<table class="rl-tab ds-sem-pilha et-doc-itens"><thead><tr><th>Item</th><th>Modelo</th><th>Etiqueta</th><th class="rl-num">Qtd.</th></tr></thead><tbody>${e.itens.map((i) => `<tr><td>${i.asset_id && Inv.ligado() ? `<a href="#/inventory/${i.asset_id}">${esc(i.nome)}</a>` : esc(i.nome)}${Entrega.ficou(i) ? `<small>Fica com ${esc(Entrega.ficou(i))}</small>` : ''}${i.modelo ? `<small class="et-mod-cel">Modelo ${esc(i.modelo)}</small>` : ''}</td><td>${i.modelo ? esc(i.modelo) : '—'}</td><td>${i.etiqueta ? `<span class="en-num">${esc(i.etiqueta)}</span>` : '—'}</td><td class="rl-num">${esc(i.qtd)} ${esc(i.un || 'un')}</td></tr>`).join('')}</tbody></table>` : `<p class="et-doc-obs">${fotos.length ? 'Sem item escrito. Veja as fotos abaixo.' : 'Sem item escrito.'}</p>`}
      ${(e.depois || []).length ? `<p class="et-doc-obs"><b>Itens do chamado marcados depois da entrega</b> (não entram no código): ${e.depois.map((i) => `${i.qtd} ${esc(i.un)} · ${esc(i.nome)}`).join(', ')}</p>` : ''}
      ${e.observacao ? `<p class="et-doc-obs"><b>Observação:</b> ${esc(e.observacao)}</p>` : ''}
      ${fotos.length ? `<div class="et-doc-fotos">${fotos.map((f, i) => `<button type="button" data-foto="${i}" aria-label="Ver a foto ${i + 1}"><img src="${esc(f.src)}" alt="Foto ${i + 1} da entrega"></button>`).join('')}</div>` : ''}
      <div class="et-doc-ass">${e.tem_rubrica ? `<img src="${Entrega.urlRubrica(e.id)}" alt="Assinatura de ${esc(e.recebeu_nome || 'quem recebeu')}">` : '<span class="et-sem-ass">Sem assinatura</span>'}<div>${esc(e.recebeu_nome || 'Quem recebeu')}</div></div>
      ${e.hash ? `<footer class="et-doc-pe"><div>Código da entrega <b class="en-num">${esc(e.codigo)}</b></div><div class="et-hash en-num">${esc(e.hash)}</div><div>O código é calculado com os itens, as fotos, quem recebeu e a assinatura (SHA-256). Se algo mudar depois, ele não confere mais.</div></footer>` : ''}
    </div>`;
  const o = e.orcamento;
  el.innerHTML = `<div class="et-uma"><div class="et-lado">
      ${situacao}
      <div class="et-acoes"><button type="button" class="btn btn-primary" id="et-pdf"><i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> Imprimir ou PDF</button>
        ${EntregaTela.registra() ? `<a class="btn btn-outline-secondary" href="#/entregas/nova${e.location_id ? `?local=${e.location_id}` : ''}"><i class="bi bi-plus-lg" aria-hidden="true"></i> Outra entrega</a>` : ''}
        ${e.pode_anular ? '<button type="button" class="btn btn-link et-anular" id="et-anular">Anular entrega</button>' : ''}</div>
      ${(e.completar || []).length ? `<section class="card panel-card et-completar" aria-labelledby="et-ct"><div class="card-body"><h6 id="et-ct">Completar a ficha</h6><p>A entrega está registrada. Falta isto no inventário:</p>
        <ul class="et-comp">${e.completar.map((a) => `<li><a href="#/inventory/${a.id}" data-ux-rotulo="Completar a ficha"><span>${esc(a.nome)}</span><small>falta ${a.falta.join(' e ')}</small><i class="bi bi-chevron-right" aria-hidden="true"></i></a></li>`).join('')}</ul></div></section>` : ''}
      ${e.pode_ligar ? `<section class="card panel-card et-lig" aria-labelledby="et-lt"><div class="card-body"><h6 id="et-lt">Chamado</h6>
        ${e.ticket_id ? `<a class="et-lig-ch" href="#/tickets/${e.ticket_id}">${ingresso(e.ticket_id)}<span>${esc(e.chamado_titulo || 'Abrir o chamado')}</span></a>${e.chamado_faltam ? `<p>${EntregaTela.plural(e.chamado_faltam, 'item dele ainda espera', 'itens dele ainda esperam')}.</p><button type="button" class="btn btn-outline-primary" data-ligar><i class="bi bi-check2-square" aria-hidden="true"></i> Marcar itens entregues</button>` : e.chamado_aberto ? `<p>Nenhum item dele espera entrega.</p><a class="btn btn-outline-primary" href="#/tickets/${e.ticket_id}?resolve=1" data-ux-rotulo="Fechar chamado pela entrega"><i class="bi bi-check2-circle" aria-hidden="true"></i> Fechar chamado</a>` : ''}${e.pode_tirar ? '<button type="button" class="btn btn-sm btn-link" data-desligar>Tirar o chamado</button>' : ''}`
          : '<p>Esta entrega não está ligada a nenhum chamado.</p><button type="button" class="btn btn-outline-primary" data-ligar><i class="bi bi-link-45deg" aria-hidden="true"></i> Ligar a um chamado</button>'}</div></section>` : ''}
      ${o ? `<form class="card panel-card et-valor" id="et-valor" novalidate><div class="card-body"><h6><i class="bi bi-lock-fill" aria-hidden="true"></i> Valor e orçamento</h6><p>Só o Administrador Mestre vê. Não sai no comprovante.</p>
        <label class="form-label" for="et-v">Valor da entrega</label><div class="input-group"><span class="input-group-text">R$</span><input class="form-control" id="et-v" inputmode="decimal" autocomplete="off" value="${e.valor === null || e.valor === undefined ? '' : Number(e.valor).toFixed(2).replace('.', ',')}" placeholder="Sem valor"><button type="submit" class="btn btn-outline-primary">Salvar</button></div>
        <small>${o.posto !== null ? 'Escrito pelo administrador.' : e.valor === null || e.valor === undefined ? 'Nem o pedido nem o item têm preço.' : o.preco_pedido !== null ? 'Vem do preço do pedido.' : 'Vem do preço dos itens no inventário.'}</small>
        ${o.cotacoes.length ? `<h6 class="mt-3">Cotações do pedido</h6><ul class="et-cots">${o.cotacoes.map((q) => `<li class="${q.escolhida ? 'sim' : ''}"><span>${esc(q.loja || 'Loja')}${q.item || q.modelo ? `<small>${esc([q.item, q.modelo].filter(Boolean).join(' · '))}</small>` : ''}</span><b>${q.preco === null || q.preco === undefined ? '—' : EntregaTela.moeda(q.preco)}</b>${q.escolhida ? '<span class="tg tg-green">Escolhida</span>' : ''}</li>`).join('')}</ul>` : ''}</div></form>` : ''}
    </div>${doc}</div>`;
  if (window.pintarMigalhas) { migalhaExtra = `Entrega ${e.id}`; pintarMigalhas(); }
  const $ = (s) => el.querySelector(s);
  el.querySelectorAll('[data-foto]').forEach((b) => b.addEventListener('click', () => Galeria.abrir(fotos, Number(b.dataset.foto))));
  $('#et-pdf').addEventListener('click', async () => {
    const cx = document.createElement('div'); cx.id = 'rl-print'; cx.innerHTML = $('#et-doc').outerHTML.replace('id="et-doc"', '');
    // as fotos e a assinatura precisam estar carregadas antes de imprimir
    document.body.appendChild(cx); await Promise.all([...cx.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
    document.body.classList.add('imprimindo-relatorio'); const antes = document.title; document.title = `Entrega ${e.id} ${e.local || ''} ${e.codigo || ''}`.trim();
    const limpar = () => { document.body.classList.remove('imprimindo-relatorio'); cx.remove(); document.title = antes; window.removeEventListener('afterprint', limpar); };
    window.addEventListener('afterprint', limpar);
    setTimeout(() => { window.print(); setTimeout(() => { if (cx.isConnected) limpar(); }, 1500); }, 100);
  });
  $('#et-valor')?.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const i = $('#et-v'); const t = i.value.trim().replace(/[^\d,.]/g, ''); const v = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
    if (t && !Number.isFinite(Number(v))) { erroCampo(i, 'Escreva só o número, como 350,00.'); return; }
    try { await API.request('PUT', `/entregas/${e.id}/valor`, { valor: v === '' ? null : v }); toast('Valor salvo.', 'success'); Views.entregaUma(id, el); } catch (x) { if (x.data && x.data.campo) erroCampo(i, x.message); else showError(x); }
  });
  $('[data-ligar]')?.addEventListener('click', async () => { if (await EntregaTela.ligarChamado(e)) Views.entregaUma(id, el); });
  $('[data-desligar]')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: `Tirar o chamado #${e.ticket_id}?`, body: 'A entrega continua registrada, só deixa de aparecer nesse chamado.', confirmText: 'Tirar o chamado', danger: true }))) return;
    try { await API.request('DELETE', `/entregas/${e.id}/chamado`); toast('Chamado tirado da entrega.', 'success'); Views.entregaUma(id, el); } catch (x) { showError(x); }
  });
  $('#et-anular')?.addEventListener('click', async () => {
    const motivo = await confirmDialog({ title: `Anular a entrega ${e.id}`, danger: true, confirmText: 'Anular entrega',
      body: '<p>Ela continua na lista, marcada como anulada, e sai das contas do relatório. O que entrou no inventário continua lá. Não dá para desfazer.</p><label class="form-label" for="et-motivo">Por que está sendo anulada?</label><input class="form-control" id="et-motivo" maxlength="300">',
      ler: (m) => { const k = m.querySelector('#et-motivo'); if (!k.value.trim()) { erroCampo(k, 'Escreva o motivo.'); return null; } return k.value.trim(); } });
    if (!motivo) return;
    try { await API.post(`/entregas/${e.id}/anular`, { motivo }); toast('Entrega anulada.', 'success'); Views.entregaUma(id, el); } catch (x) { showError(x); }
  });
};
