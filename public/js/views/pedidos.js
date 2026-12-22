// ---------------------------------------------------------------

// Atendimento > Pedidos: chamados com pedido de material, ligados ao inventário
//   Em cada item: preço unitário, posto para onde vai, tipo do equipamento e a situação.
//   Comprado -> cada unidade já entra no inventário ("Comprado - aguardando chegar") com o preço e o posto;
//   Separado para rota -> o item está na ORCIM reservado para o pedido (separado do Estoque da ORCIM ou recebido da compra);
//   Iniciar rota -> A caminho do local; Entregue -> Estoque de T.I. do posto ou Inventário (operando); Não entregue -> volta para Separado.
//   "Atender" em cada item: tem no estoque do local (usa de lá), tem na ORCIM (separa) ou comprar.
//   Quem abriu o chamado é avisado a cada mudança.
// ---------------------------------------------------------------
// (16/12/2026) botão pequeno só com o ícone; o nome aparece ao passar o mouse (data-dica) e é lido pelo leitor de tela
const icoItem = (cls, icone, nome, tom = '') => `<button type="button" class="pd-ico ${cls}${tom ? ` pd-ico-${tom}` : ''}" data-dica="${esc(nome)}" aria-label="${esc(nome)}">${icone.startsWith('<') ? icone : `<i class="bi ${icone}" aria-hidden="true"></i>`}</button>`;
// (16/12/2026) editar quantidade: o lápis com os numerozinhos, colado na quantidade
const ICO_QTD = '<i class="bi bi-pencil" aria-hidden="true"></i><i class="bi bi-123 pd-ico-num" aria-hidden="true"></i>';

// (16/12/2026) Separar unidades: a dica "Fica: X + Y" acompanha o número digitado
document.addEventListener('input', (ev) => { if (ev.target.id !== 'pd-sep-n') return; const t = document.getElementById('pd-sep-dica'); const max = Number(ev.target.max) + 1; const n = parseInt(ev.target.value, 10); if (t && n >= 1 && n < max) t.textContent = `Fica: ${max - n} + ${n}`; });
// (16/12/2026) comprado: a caminho da ORCIM ou direto para o local (a loja entrega lá; quem pediu confirma quando chegar)
const escolhaCompra = (onde) => `<fieldset class="pd-compra-onde mt-3"><legend class="form-label small mb-1">Para onde vai a compra</legend>
  <label class="pd-compra-op"><input type="radio" name="pd-compra-onde" value="orcim" checked><span><b>A caminho da ORCIM</b><small>chega na ORCIM e a TI leva até o local</small></span></label>
  <label class="pd-compra-op"><input type="radio" name="pd-compra-onde" value="local"><span><b>Direto para o local${onde ? ` (${esc(onde)})` : ''}</b><small>a loja entrega lá: fica "A caminho do local" e quem pediu confirma quando chegar (ou conta como entregue quando o chamado é fechado)</small></span></label></fieldset>`;
const lerCompra = (m) => ((m.querySelector('input[name="pd-compra-onde"]:checked') || {}).value === 'local' ? { status: 'rota', direto: true } : { status: 'comprado' });
// (16/12/2026) Já entregue: o texto do nome acompanha o "Onde fica" escolhido na janela
document.addEventListener('change', (ev) => { if (ev.target.id !== 'pd-rap-destino') return; const t = document.getElementById('pd-rap-nome'); if (!t) return; if (ev.target.value === 'nenhum') { t.dataset.nome = t.dataset.nome || t.innerHTML; t.textContent = 'Não entra no inventário.'; } else if (t.dataset.nome) t.innerHTML = t.dataset.nome; });
// (14/12/2026) As etapas de cada item, iguais para a ORCIM (Pedidos) e para quem pediu (Meus pedidos):
//   Pedido -> Em cotação -> Comprado -> Recebido na ORCIM -> A caminho do local -> Entregue.
//   Saiu do Estoque da ORCIM: Pedido -> Separado na ORCIM -> A caminho -> Entregue. Do estoque do local: Pedido -> Entregue.
//   "Em cotação" é quando a TI já tem orçamento (sem preço para quem pediu).
const EtapasPedido = {
  passos(m) {
    if (m.origem_local) return [['solicitado', 'Pedido', 'bi-hourglass-split'], ['entregue', 'Entregue', 'bi-check2-circle']];
    const meio = m.origem_orcim ? [['chegou', 'Separado na ORCIM', 'bi-bag-check']]
      // (16/12/2026) comprado direto para o local: sem "Recebido na ORCIM"
      : (m.etapas || {}).direto ? [['cotacao', 'Em cotação', 'bi-cash-coin'], ['comprado', 'Comprado (direto)', 'bi-cart-check']]
        : [['cotacao', 'Em cotação', 'bi-cash-coin'], ['comprado', 'Comprado', 'bi-cart-check'], ['chegou', 'Recebido na ORCIM', 'bi-box-arrow-in-down']];
    return [['solicitado', 'Pedido', 'bi-hourglass-split'], ...meio, ['rota', 'A caminho do local', 'bi-truck'], ['entregue', 'Entregue', 'bi-check2-circle']];
  },
  atual(m, passos) {
    const st = m.status || 'solicitado';
    const chave = st === 'solicitado' && (m.em_cotacao || (Array.isArray(m.cotacoes) && m.cotacoes.length)) ? 'cotacao' : st;
    return Math.max(0, passos.findIndex(([k]) => k === chave));
  },
  quando(m, k, criado) { return k === 'solicitado' ? criado : (m.etapas || {})[k] || null; },
  // (17/12/2026) a van de entrega saiu de todas as telas: a barra de etapas fica só com as bolinhas
  carro() { return ''; },
};
window.EtapasPedido = EtapasPedido;

const PedidoUI = (() => {
  // (22/12/2026) inventário desligado: os textos não falam dele (o pedido anda igual, sem criar nada lá)
  const comInv = () => Inv.ligado();
  // pergunta para onde vai quando é entregue
  async function perguntarDestino(item) {
    if (!comInv()) { // sem o inventário não há "para onde vai": só confirma a entrega
      const ok = await confirmDialog({ title: 'Marcar como entregue?', confirmText: 'Entregue',
        body: `<b>${esc(item.name)}</b>${item.detalhe ? ` (${esc(item.detalhe)})` : ''} foi entregue em <b>${esc(item.location_name || 'seu local')}</b>? Quem pediu recebe o aviso.` });
      return ok ? item.padrao || 'inventario' : null;
    }
    return new Promise((resolve) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.innerHTML = `<div class="modal-dialog modal-sm modal-dialog-centered"><div class="modal-content">
        <div class="modal-header"><h6 class="mb-0"><i class="bi bi-box-arrow-in-down me-1"></i> Entregar: ${esc(item.name)}${item.detalhe ? ` <small class="text-muted">(${esc(item.detalhe)})</small>` : ''}</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="small text-muted mb-2">Para onde vai no ${esc(item.location_name || 'posto')}?</div>
          <div class="es-razoes">
            ${[['inventario', 'bi-hdd-stack', 'Inventário (em uso)', 'Fica "Operando" no posto.'], ['estoque', 'bi-box-seam', 'Estoque de T.I.', 'Fica guardado no estoque do posto.'],
              ['nenhum', 'bi-recycle', 'Consumível', 'Só marca entregue, sem controlar no inventário (ex.: papel, bobina).']].map(([v, ic, n, d]) => {
              const on = v === (item.padrao || 'inventario');
              return `<label class="es-razao ${on ? 'on' : ''}"><input type="radio" name="pd-dest" value="${v}" ${on ? 'checked' : ''}><span><b><i class="bi ${ic}"></i> ${n}</b><small>${d}</small></span></label>`;
            }).join('')}
          </div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-success btn-sm" data-ok>Entregar</button></div>
      </div></div>`;
      document.body.appendChild(m);
      const bm = new bootstrap.Modal(m);
      let valor = null;
      m.querySelectorAll('[name="pd-dest"]').forEach((r) => r.addEventListener('change', () => m.querySelectorAll('.es-razao').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked))));
      m.querySelector('[data-ok]').addEventListener('click', () => { valor = m.querySelector('[name="pd-dest"]:checked').value; bm.hide(); });
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(valor); });
      bm.show();
    });
  }

  // os dados de cada linha (para a janela "Atender o pedido")
  const linhas = new Map();
  // itens com os campos abertos (continuam abertos quando a lista recarrega depois de salvar)
  const editando = new Set();
  // grupo do item, com as cores do inventário: equipamento, periférico, consumível
  const grupoDe = (m) => Item.grupoMat(m) || (m.asset_type === 'PERIPHERAL' ? 'sem' : 'etq');
  // rotas: só a equipe da ORCIM abre (e quem atende ou distribui monta); o Gestor só vê a agenda das rotas
  const ehEquipe = () => { const x = API.user || {}; return Roles.isMaster(x) || (Roles.can(x, 'dashboard.view') && ['admin', 'moderator', 'technician'].includes(x.role)); };
  const montaRota = () => { const x = API.user || {}; return Roles.isMaster(x) || (ehEquipe() && (Roles.can(x, 'ticket.work') || Roles.can(x, 'ticket.assign'))); };
  // próxima etapa de cada item: o que o botão diz e faz
  const PROXIMA = {
    // (14/12/2026) Cotar abre as cotações (loja, modelo, preço, link); "Temos em estoque" fica ao lado
    solicitado: { nome: 'Cotar', ic: 'bi-cash-coin', cls: 'btn-primary', acao: 'cotar', dica: 'Abrir as cotações: loja, modelo, preço e link de cada orçamento; depois marque qual foi comprado' },
    comprado: { nome: 'Recebido', ic: 'bi-box-arrow-in-down', cls: 'btn-primary', acao: 'receber', get dica() { return comInv() ? 'Chegou na ORCIM: confira o preço de cada unidade e, se for equipamento, a série e a etiqueta. Entra no inventário da ORCIM' : 'Chegou na ORCIM: confira o preço, o fornecedor e a nota fiscal'; } },
    chegou: { nome: 'Montar rota', ic: 'bi-signpost-split', cls: 'btn-outline-primary', acao: 'montar', dica: 'Separado, mas nenhuma rota marcada passa no local: montar uma' },
    rota: { nome: 'Resolver entrega', ic: 'bi-truck', cls: 'btn-outline-secondary', acao: 'atender', dica: 'A rota deste item já fechou: diga se foi entregue ou não' },
  };
  // categoria da linha no inventário (a do pedido ou a padrão do tipo do material)
  const catDaLinha = (m) => (m.asset_type && INV_TYPES[m.asset_type] ? m.asset_type : InvCat.padraoDoTipo(m.tipo || 'periferico'));
  // (15/12/2026) cotação de mais de uma unidade: "Mesmo preço para todos" (padrão) ou um preço por unidade, num acordeão
// (17/12/2026) quem fez a cotação (e quando), embaixo da linha dela
const porCot = (c) => (c && c.por_nome ? `<small class="pd-cot-por"><i class="bi bi-person" aria-hidden="true"></i> por ${esc(c.por_nome)}${c.em ? ` · ${esc(fmt.dateTime(c.em))}` : ''}</small>` : '');
  const cotUnsHtml = (qtd, c = {}) => {
    const n = Math.max(1, Math.min(Number(qtd) || 1, 200));
    if (n < 2) return '';
    const varios = Array.isArray(c.precos_un) && c.precos_un.length;
    return `<label class="pd-cot-mesmo"><input type="checkbox" class="form-check-input pd-cot-mesmo-ck" ${varios ? '' : 'checked'}> Mesmo preço para todos (${n} un)</label>
      <details class="pd-cot-uns" ${varios ? 'open' : 'hidden'}><summary>Preço de cada unidade (${n})</summary>
        <div class="pd-cot-uns-lista">${Array.from({ length: n }, (_, i) => `<label><span>Unidade ${i + 1}</span><input type="number" min="0" step="0.01" class="form-control form-control-sm pd-cot-un" value="${varios ? (c.precos_un[i] ?? '') : (c.preco ?? '')}" placeholder="R$"></label>`).join('')}</div>
        <small class="pd-cot-uns-total"></small></details>`;
  };
  const somaUns = (vals) => vals.reduce((a, v) => a + v, 0);
  const frasePrecos = (c, qtd) => (Array.isArray(c.precos_un) && c.precos_un.length
    ? `${c.precos_un.map((v) => invMoeda(Number(v))).join(' + ')} = <b>${invMoeda(somaUns(c.precos_un.map(Number)))}</b> (${c.precos_un.length} unidades com preços diferentes)`
    : `<b>${invMoeda(Number(c.preco))}</b> cada${Number(qtd) > 1 ? ` · total <b>${invMoeda(Number(c.preco) * Number(qtd))}</b>` : ''}`);

  // (15/12/2026) voltar uma etapa: para onde vai e o que é desfeito (Entregue não volta)
  const voltarPara = (m) => {
    const st = m.status || 'solicitado';
    const cotando = Array.isArray(m.cotacoes) && m.cotacoes.length;
    if (m.origem_orcim) {
      if (st === 'chegou') return { nome: 'Pedido', efeito: comInv() ? 'O item volta para o Estoque da ORCIM.' : 'O item deixa de estar separado.' };
      if (st === 'rota') return { nome: 'Separado na ORCIM', efeito: 'O item volta a ficar separado na ORCIM, esperando a rota.' };
      return null;
    }
    if (st === 'comprado') return { nome: cotando ? 'Em cotação' : 'Pedido', efeito: comInv() ? 'As unidades que entraram no inventário como "a caminho da ORCIM" saem. As cotações continuam.' : 'O item deixa de estar comprado. As cotações continuam.' };
    if (st === 'chegou') return { nome: 'Comprado', efeito: `As unidades voltam a ficar "a caminho da ORCIM" (${comInv() ? 'série, etiqueta e preço continuam' : 'o preço continua'}).` };
    if (st === 'rota') return { nome: 'Recebido na ORCIM', efeito: 'O item volta a ficar na ORCIM, esperando a rota.' };
    return null;
  };

  // linha de um item (Pedidos e chamado). locais = postos da empresa do chamado
  function linhaItem(t, m, { podeMudar, vePreco, locais, compacto = false }) {
    const st = m.status || 'solicitado';
    if (podeMudar) linhas.set(String(m.id), { t, m, op: { vePreco, locais } });
    // tipo do material (consumível, equipamento, periférico) e, se foi sugestão, o atalho para cadastrar
    //   (o tipo aparece na cor do ícone, como no inventário: sem a etiqueta)
    const paraQuem = m.para_nome ? `<span class="pd-para" title="Na entrega fica com essa pessoa"><i class="bi bi-person-fill"></i>para ${esc(m.para_nome)}</span>`
      : m.location_id && t.location_id && String(m.location_id) !== String(t.location_id) ? `<span class="pd-para" title="Vai para outro local"><i class="bi bi-signpost-split"></i>para ${esc(m.location_name || 'outro local')}</span>` : '';
    const tipoESugestao = `${paraQuem}${matDetalhe(m)}${m.sugestao ? `<span class="mt-tipo mt-sug" title="Não estava na lista: a pessoa sugeriu"><i class="bi bi-lightbulb"></i>Sugestão</span>${Roles.can(API.user || {}, 'materials.manage') ? ` <a class="pd-sug-link" href="#/admin/materials?sugestao=${m.id}">Cadastrar no catálogo</a>` : ''}` : ''}`;
    const total = m.price !== undefined && m.price !== null ? Number(m.price) * Number(m.quantity || 1) : null;
    // (04/12/2026) equipamento: várias cotações (loja, preço de cada unidade, link); a escolhida vira o preço
    const ehEquip = m.tipo === 'equipamento' || (!m.tipo && grupoDe(m) === 'etq');
    const cot = Array.isArray(m.cotacoes) ? m.cotacoes : [];
    const cotEscolhida = cot.find((c) => c.escolhida);
    const cotDica = cot.map((c) => `${c.escolhida ? '✓ ' : ''}${c.loja || 'Sem loja'}: ${c.preco != null ? invMoeda(c.preco) : 'sem preço'}`).join('\n');

    const ativos = (m.asset_ids || []).filter(Boolean);
    const noInventario = ativos.length && comInv() ? `<a class="pd-inv" href="#/inventory/${ativos[0]}" title="Ver no inventário"><i class="bi ${st === 'entregue' && m.destino === 'estoque' ? 'bi-box-seam' : 'bi-hdd-stack'}"></i> ${ativos.length} no ${st === 'entregue' && m.destino === 'estoque' ? 'estoque' : 'inventário'}</a>` : '';
    // o item do pedido com o mesmo título do inventário: ícone do tipo, posto (link) e etapa
    const comoItem = { asset_id: ativos[0] || null, name: m.name, tipo: m.tipo, type: m.asset_type || 'PERIPHERAL', pedido_status: st,
      location_id: m.location_id || t.location_id, location_name: m.location_name || t.location_name, entity_id: t.entity_id };
    if (!podeMudar) {
      return `<div class="pd-item"><span class="pd-qtd">${m.quantity} ${esc(m.unit || 'un')}</span><span class="pd-nome">${Item.titulo(comoItem, { estado: false, depois: tipoESugestao })}</span></div>`;
    }
    const bloqueado = ['entregue', 'cancelado'].includes(st);
    // resumo em texto (preço, tipo no inventário e previsão): os campos só abrem no lápis
    const hoje = new Date().toLocaleDateString('sv-SE');
    const prev = m.previsao ? String(m.previsao).slice(0, 10) : '';
    const resumo = [
      vePreco && ehEquip && cot.length ? `<span class="pd-cot-res ${cotEscolhida ? '' : 'pd-falta'}" title="${esc(cotDica)}"><i class="bi bi-cash-coin"></i>${cot.length} cotaç${cot.length === 1 ? 'ão' : 'ões'}${cotEscolhida ? '' : ' · escolha uma'}</span>` : '',
      vePreco ? (m.price !== undefined && m.price !== null
        ? (compacto ? `<span title="${esc(invMoeda(m.price))} cada"><b>${invMoeda(total)}</b></span>`
          : `<span title="Preço de cada unidade">${invMoeda(m.price)}/un${Number(m.quantity) > 1 && total !== null ? ` · <b>${invMoeda(total)}</b>` : ''}</span>`)
        : `<span class="pd-falta" title="Preço ainda não informado">sem preço</span>`) : '',
      m.fornecedor || m.nota_fiscal ? `<span title="Compra"><i class="bi bi-receipt"></i>${esc([m.fornecedor, m.nota_fiscal ? `NF ${m.nota_fiscal}` : ''].filter(Boolean).join(' · '))}</span>` : '',
      bloqueado ? '' : prev
        ? `<button type="button" class="pd-prev-bt ${prev < hoje ? 'pd-atraso' : ''}" title="Previsão de chegada no local (quem pediu vê em Meus pedidos). Clique para mudar"><i class="bi bi-calendar-event"></i>chega ${prev.slice(8, 10)}/${prev.slice(5, 7)}${prev < hoje ? ' · atrasada' : ''}</button>`
        : '<button type="button" class="pd-prev-bt pd-falta" title="Marcar a previsão de chegada no local"><i class="bi bi-calendar-plus"></i>previsão de chegada</button>',
    ].filter(Boolean).join('');
    const linhaCot = (c, i) => `<div class="pd-cot-it ${c.escolhida ? 'on' : ''}" data-i="${i}" data-id="${esc(c.id || '')}">
        <input type="radio" class="form-check-input pd-cot-esc" name="cot-${m.id}" ${c.escolhida ? 'checked' : ''} title="Usar esta cotação" aria-label="Usar esta cotação">
        <input class="form-control form-control-sm pd-cot-loja" value="${esc(c.loja || '')}" maxlength="80" placeholder="Loja ou fornecedor" aria-label="Loja ou fornecedor">
        <input class="form-control form-control-sm pd-cot-modelo" value="${esc(c.modelo || '')}" maxlength="120" placeholder="Modelo" aria-label="Modelo cotado">
        <input type="number" min="0" step="0.01" class="form-control form-control-sm pd-cot-preco" value="${c.preco ?? ''}" placeholder="R$/un" aria-label="Preço de cada unidade">
        <input class="form-control form-control-sm pd-cot-link" value="${esc(c.link || '')}" maxlength="500" placeholder="Cole o link: o preço vem sozinho" aria-label="Link da cotação">
        ${c.link ? `<a class="btn btn-sm btn-link pd-cot-abrir" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" title="Abrir o link"><i class="bi bi-box-arrow-up-right"></i></a>` : '<span class="pd-cot-abrir" aria-hidden="true"></span>'}
        ${st === 'solicitado' ? '<button type="button" class="btn btn-sm btn-outline-success pd-cot-comprar" title="Escolher este orçamento e marcar o item como comprado"><i class="bi bi-cart-check"></i> Comprar esta</button>' : '<span></span>'}
        <button type="button" class="btn btn-sm btn-link text-danger pd-cot-del" title="Tirar esta cotação" aria-label="Tirar esta cotação"><i class="bi bi-x-lg"></i></button>
        <small class="pd-cot-msg"></small>
        ${porCot(c)}
        ${cotUnsHtml(m.quantity, c)}
      </div>`;
    const blocoCot = vePreco ? `<div class="pd-cot" data-cot>
        <div class="pd-cot-tit"><i class="bi bi-cash-coin"></i> Cotações <small>loja, modelo e preço de cada unidade · cole o link: lê o preço e o nome da KaBuM! e da Amazon (o Mercado Livre não deixa; nas outras lojas, quando a página informa) · "Comprar esta" marca o item como comprado</small></div>
        <!-- (15/12/2026) o título de cada coluna, uma vez só, em cima dos campos -->
        <div class="pd-cot-cab" aria-hidden="true"><span></span><span>Loja</span><span>Modelo</span><span>Preço (un)</span><span>Link</span><span></span><span></span><span></span></div>
        <div class="pd-cot-lista">${cot.map(linhaCot).join('')}</div>
        <button type="button" class="btn btn-sm btn-outline-primary pd-cot-add" ${cot.length >= 8 ? 'disabled' : ''}><i class="bi bi-plus-lg"></i> Adicionar cotação</button>
      </div>` : '';
    const catsLinha = InvCat.doGrupo(m.tipo || 'periferico');
    const campos = bloqueado ? '' : `<div class="pd-campos">
        <!-- (15/12/2026) o preço vem só das cotações (a marcada, ou a do Comprar esta): sem o R$/un aqui em cima -->
        <label class="pd-campo" title="Entrega prevista no local (quem pediu vê em Meus pedidos)"><span><i class="bi bi-calendar-event"></i> Previsão de chegada</span><input type="date" class="form-control form-control-sm pd-prev" value="${prev}"></label>
        <button type="button" class="btn btn-sm btn-link pd-editar-ok"><i class="bi bi-check2"></i> Pronto</button>
        ${blocoCot}
      </div>`;
    // o botão diz qual é a próxima etapa (Atender abre a janela; Entregue já faz a mudança).
    //   Separado: se já tem rota marcada que passa no local, o botão leva a ela (ao iniciar a rota, fica a caminho do local)
    const ddmm = (d) => (d ? `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}` : '');
    const px = ['chegou', 'rota'].includes(st) && m.rota
      ? { nome: `Rota ${m.rota.id} · ${ddmm(m.rota.data)}`, ic: 'bi-truck', cls: 'btn-outline-primary', acao: 'verrota', dica: st === 'rota' ? `A caminho na rota ${m.rota.id}: a entrega se confirma na parada` : `Vai na rota ${m.rota.id} de ${ddmm(m.rota.data)}: ao iniciar a rota, fica a caminho do local` }
      : PROXIMA[st];
    // quem não é da equipe (Gestor) não abre nem monta rota: vê só em qual rota o item vai (ou que espera uma)
    let pxv = px;
    if (pxv && pxv.acao === 'verrota' && !ehEquipe()) pxv = { ...pxv, info: true };
    if (pxv && pxv.acao === 'montar' && !montaRota()) pxv = { nome: 'Esperando rota', ic: 'bi-hourglass-split', info: true, dica: 'Separado: a ORCIM monta a rota que passa no local' };
    const botao = bloqueado || !pxv ? '' : pxv.info
      ? `<span class="pd-prox pd-rota-info" data-prox="info" title="${esc(pxv.dica)}"><i class="bi ${pxv.ic}"></i> ${esc(pxv.nome)}</span>`
      : `<button type="button" class="btn btn-sm ${pxv.cls} pd-prox" data-prox="${pxv.acao}" title="${esc(pxv.dica)}">
        <i class="bi ${pxv.ic || 'bi-arrow-right'}"></i> ${esc(pxv.nome)}</button>`;
    return `<div class="pd-item pd-editavel ${editando.has(String(m.id)) ? 'editando' : ''}" data-t="${t.id}" data-mat="${m.id}">
      <span class="pd-qtd">${m.quantity} ${esc(m.unit || 'un')}${st === 'solicitado' && !bloqueado ? icoItem('pd-editar-qtd pd-ico-qtd', ICO_QTD, 'Editar quantidade') : ''}${st === 'solicitado' && !bloqueado && Number(m.quantity) >= 2 && !m.origem_orcim && !m.origem_local ? icoItem('pd-separar', 'bi-scissors', 'Separar unidades (cotar e comprar à parte)', 'neutro') : ''}</span>
      <span class="pd-nome">${Item.titulo(comoItem, { estado: false, local: false, etapa: false, depois: tipoESugestao + noInventario })}</span>
      <span class="pd-info">${resumo}${bloqueado ? '' : icoItem('pd-editar', 'bi-pencil', 'Editar preço, tipo e previsão', 'neutro')}</span>
      <span class="pd-etapa">${pedidoTag(st)}${m.origem_local ? '<small>do estoque do local</small>' : m.origem_orcim && st !== 'entregue' && st !== 'cancelado' ? '<small>sai do Estoque da ORCIM</small>' : ''}</span>
      ${st !== 'cancelado' ? (() => {
        const ps = EtapasPedido.passos(m); const at = EtapasPedido.atual(m, ps);
        const van = EtapasPedido.carro(ps, at);
        return `<ol class="pd-tempo${van ? ' tem-carro' : ''}" aria-label="Etapas do item" style="--n:${ps.length};--p:${ps.length > 1 ? (at / (ps.length - 1)) * 100 : 0}%">${van}${ps.map(([k, nome], i) => {
          const q = EtapasPedido.quando(m, k, t.created_at);
          return `<li class="${i < at || st === 'entregue' ? 'feito' : i === at ? 'agora' : ''}" title="${esc(nome)}${q ? ` · ${esc(fmt.dateTime(q))}` : ''}"><span class="pd-tempo-bola"></span><small>${esc(nome)}</small></li>`;
        }).join('')}</ol>`;
      })() : ''}
      ${st === 'solicitado' && !bloqueado ? `<span class="pd-botoes"><span class="pd-icones" role="group" aria-label="Ações do item">
          ${icoItem('pd-cancelar', 'bi-x-lg', 'Cancelar item', 'perigo')}<span class="pd-ico-sep" aria-hidden="true"></span>
          ${comInv() ? icoItem('pd-estoque', 'bi-boxes', 'Temos em estoque', 'estoque') : ''}${icoItem('pd-comprado-rapido', 'bi-cart-check', 'Já comprado (sem cotação)', 'comprado')}${icoItem('pd-entregue-rapido', 'bi-check2-circle', 'Já entregue', 'entregue')}</span>${botao}</span>`
    : voltarPara(m) ? `<span class="pd-botoes"><span class="pd-icones" role="group" aria-label="Ações do item">${icoItem('pd-voltar', 'bi-arrow-counterclockwise', `Voltar para ${voltarPara(m).nome}`, 'neutro')}</span>${botao}</span>` : botao}
      ${campos}
    </div>`;
  }

  // ---------------- Atender o pedido: de onde sai o item? ----------------
  //   estoque do local (posto de destino do pedido; o gestor pode pedir para qualquer posto) · Estoque da ORCIM · comprar
  const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const palavras = (s) => normal(s).split(' ').filter((p) => p.length > 2);
  const raiz = (p) => p.replace(/(es|s)$/, '');
  const combina = (a, b) => {
    const pa = palavras(a); const pb = palavras(b);
    if (!pa.length || !pb.length) return false;
    const na = ` ${normal(a)} `; const nb = ` ${normal(b)} `;
    return pa.every((p) => nb.includes(raiz(p))) || pb.every((p) => na.includes(raiz(p)));
  };
  async function atender(t, m, { vePreco, locais = [] }, depois) {
    const st = m.status || 'solicitado';
    const url = `/tickets/${t.id}/materials/${m.id}`;
    const locId = String(m.location_id || t.location_id || '');
    const locNome = (locais.find((l) => String(l.id) === locId) || {}).name || m.location_name || t.location_name || 'posto do pedido';
    const precisa = Number(m.quantity) || 1;
    let doLocal = []; let outrosDoLocal = []; let orc = null; let semOrcim = false;
    if (st === 'solicitado' && comInv()) {
      // (14/12/2026) o estoque do local saiu desta janela por enquanto: só o Estoque da ORCIM e a compra
      const achados = await API.post('/orcim/procurar', { materiais: [{ id: m.id, name: m.name }] }).catch(() => null);
      if (achados === null) semOrcim = true; else orc = achados[m.id] || null;
    }
    const comoItem = { name: m.name, tipo: m.tipo, type: m.asset_type || 'PERIPHERAL' };
    const cotJan = Array.isArray(m.cotacoes) ? m.cotacoes : [];
    const opcaoLocal = (a, marcar) => `<label class="pd-opc-it"><input type="checkbox" class="form-check-input" data-local="${a.id}" ${marcar ? 'checked' : ''}>
      ${Item.titulo(a, { link: false, local: false, estado: false })}</label>`;

    const md = document.createElement('div');
    md.className = 'modal fade';
    md.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h6 class="mb-0"><i class="bi bi-box-seam me-1"></i> ${st !== 'solicitado' ? 'Próximo passo do item' : comInv() ? 'Temos em estoque ou comprar?' : 'Comprar o item'}</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body">
        <div class="pd-at-cab"><span class="pd-at-qtd">${precisa} ${esc(m.unit || 'un')}</span>${Item.titulo(comoItem, { link: false })}${matDetalhe(m)}${pedidoTag(st)}</div>
        ${m.sugestao ? `<div class="aviso-org mb-2"><i class="bi bi-lightbulb"></i> Item <b>sugerido</b> (não estava na lista).${Roles.can(API.user || {}, 'materials.manage') ? ` <a href="#/admin/materials?sugestao=${m.id}">Cadastrar no catálogo</a> para ele entrar na lista.` : ''}</div>` : ''}
        <div class="pd-at-sub">Chamado <a href="#/tickets/${t.id}">${ingresso(t.number || t.id)}</a> · pedido por ${esc(t.requester_name || '—')}</div>
        ${st === 'solicitado' ? `
        <div class="pd-opcoes ${comInv() ? 'pd-opcoes-2' : ''}">
          ${!comInv() ? '' : `<div class="pd-opc ${orc && orc.disponivel >= precisa ? 'tem' : ''}">
            <div class="pd-opc-cab"><i class="bi bi-boxes"></i><span><b>Temos em estoque</b><small>Estoque da ORCIM</small></span></div>
            ${semOrcim ? '<div class="pd-opc-nao">Só a equipe da ORCIM vê o Estoque da ORCIM.</div>'
    : orc ? `<div class="pd-opc-lista">${orc.itens.map((a) => `<div class="pd-opc-it">${Item.titulo({ ...a, entity_id: null }, { link: false, local: false, estado: false })}</div>`).join('')}</div>
              <div class="small ${orc.disponivel >= precisa ? 'text-success' : 'text-warning-emphasis'}">${orc.disponivel >= precisa ? `Tem ${orc.disponivel}: dá para atender.` : `Tem só ${orc.disponivel}: o pedido é de ${precisa}.`}</div>`
      : `<div class="pd-opc-nao">Não achei "${esc(m.name)}" no Estoque da ORCIM.</div>`}
            ${orc && orc.disponivel >= precisa ? `<button type="button" class="btn btn-sm btn-success" data-acao="orcim"><i class="bi bi-bag-check"></i> Separar para a rota</button>
              <small class="pd-opc-nota">Sai do Estoque da ORCIM agora e fica separado para a rota de ${esc(locNome)}.</small>` : ''}
          </div>`}
          <div class="pd-opc">
            <div class="pd-opc-cab"><i class="bi bi-cart3"></i><span><b>Comprar</b><small>cote, escolha o orçamento e marque como comprado</small></span></div>
            ${vePreco && cotJan.length ? `<div class="pd-jan-cots">${cotJan.map((c, i) => `<div class="pd-jan-cot ${c.escolhida ? 'on' : ''}">
                <span class="pd-jan-cot-tx"><b>${esc(c.loja || 'Sem loja')}</b>${c.modelo ? `<small>${esc(c.modelo)}</small>` : ''}${c.por_nome ? `<small class="pd-cot-por-jan"><i class="bi bi-person" aria-hidden="true"></i> por ${esc(c.por_nome)}${c.em ? ` · ${esc(fmt.dateTime(c.em))}` : ''}</small>` : ''}</span>
                <span class="pd-jan-cot-preco">${c.preco != null ? (Array.isArray(c.precos_un) && c.precos_un.length ? `${invMoeda(somaUns(c.precos_un.map(Number)))}<small class="d-block text-muted fw-normal">${c.precos_un.length} preços</small>` : invMoeda(c.preco)) : '<span class="text-muted">sem preço</span>'}</span>
                ${c.preco != null ? `<button type="button" class="btn btn-sm btn-outline-success" data-acao="comprar-cot" data-i="${i}"><i class="bi bi-cart-check"></i> Comprar esta</button>` : '<span></span>'}
              </div>`).join('')}</div>` : vePreco ? '<div class="pd-opc-nao">Nenhuma cotação ainda.</div>' : ''}
            ${vePreco ? `<button type="button" class="btn btn-sm btn-primary" data-acao="cotar"><i class="bi bi-cash-coin"></i> ${cotJan.length ? 'Ver e editar as cotações' : 'Fazer as cotações'}</button>` : ''}
            <details class="pd-jan-direto"><summary>Já comprei sem cotação</summary>
              <div class="pd-opc-campos">
                ${vePreco ? `<label>Preço de cada unidade<input type="number" min="0" step="0.01" class="form-control form-control-sm" data-preco value="${m.price ?? ''}" placeholder="0,00"></label>` : ''}
                <label>Previsão de chegada no local<input type="date" class="form-control form-control-sm" data-prev value="${m.previsao ? String(m.previsao).slice(0, 10) : ''}"></label>
              </div>
              <button type="button" class="btn btn-sm btn-outline-primary" data-acao="comprar"><i class="bi bi-cart-check"></i> Marcar como comprado</button>
            </details>
          </div>
        </div>        </div>` : `
        <div class="pd-at-tit">Próximo passo</div>
        <div class="pd-opcoes">
          ${st === 'comprado' ? `<div class="pd-opc tem"><div class="pd-opc-cab"><i class="bi bi-box-arrow-in-down"></i><span><b>Chegou na ORCIM?</b><small>confira e receba: fica separado para a rota de ${esc(locNome)}</small></span></div>
            <button type="button" class="btn btn-sm btn-success" data-acao="receber"><i class="bi bi-box-arrow-in-down"></i> Recebido</button></div>` : ''}
          ${st === 'chegou' ? `<div class="pd-opc tem"><div class="pd-opc-cab"><i class="bi bi-bag-check"></i><span><b>Separado para ${esc(locNome)}</b><small>${m.rota ? `vai na rota ${m.rota.id} de ${String(m.rota.data).slice(8, 10)}/${String(m.rota.data).slice(5, 7)}: ao iniciar a rota, fica a caminho do local` : 'nenhuma rota marcada passa no local ainda'}</small></span></div>
            <div class="d-flex gap-2 flex-wrap">${m.rota ? (ehEquipe() ? `<a class="btn btn-sm btn-outline-primary" href="#/rotas/${m.rota.id}"><i class="bi bi-truck"></i> Abrir a rota ${m.rota.id}</a>` : '') : montaRota() ? '<a class="btn btn-sm btn-outline-primary" href="#/rotas/nova"><i class="bi bi-signpost-split"></i> Montar rota</a>' : ''}
              <button type="button" class="btn btn-sm btn-outline-success" data-acao="entregar"><i class="bi bi-check2-circle"></i> Entregar direto</button>
              ${m.origem_orcim && (m.asset_ids || []).length ? '<button type="button" class="btn btn-sm btn-outline-secondary" data-acao="devolver-orcim"><i class="bi bi-arrow-counterclockwise"></i> Devolver para a ORCIM</button>' : ''}</div></div>` : ''}
          ${st === 'rota' ? `<div class="pd-opc tem"><div class="pd-opc-cab"><i class="bi bi-truck"></i><span><b>A caminho de ${esc(locNome)}</b><small>na parada: Entregue, ou Não entregue (volta para separado e vai na próxima rota)</small></span></div>
            <div class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-sm btn-success" data-acao="entregar"><i class="bi bi-check2-circle"></i> Entregue no local</button>
              <button type="button" class="btn btn-sm btn-outline-warning" data-acao="nao-entregue"><i class="bi bi-arrow-counterclockwise"></i> Não entregue</button></div></div>` : ''}
        </div>`}
        <details class="pd-at-mao"><summary>Mudar a etapa à mão</summary>
          <select class="form-select form-select-sm w-auto d-inline-block" data-etapa>${Object.entries(PEDIDO_STATUS).filter(([k]) => !['entregue', 'cancelado'].includes(k)).map(([k, v]) => `<option value="${k}" ${k === st ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-acao="etapa">Mudar</button></details>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-outline-danger me-auto" data-acao="cancelar"><i class="bi bi-x-circle"></i> Cancelar este item</button><button class="btn btn-outline-secondary" data-bs-dismiss="modal">Fechar</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const bm = new bootstrap.Modal(md);
    let mudou = false; let reabrir = null;
    md.addEventListener('hidden.bs.modal', () => { md.remove(); if (reabrir) reabrir(); else if (mudou && depois) depois(); });
    const feito = (msg) => { mudou = true; toast(msg, 'success'); bm.hide(); };
    const enviar = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { b.disabled = false; showError(e); } };
    // links para outras telas (chamado, montar rota): fecha a janela e segue
    md.querySelectorAll('a[href^="#/"]').forEach((a) => a.addEventListener('click', () => bm.hide()));

    md.querySelectorAll('[data-acao]').forEach((b) => b.addEventListener('click', () => {
      const acao = b.dataset.acao;
      if (acao === 'local') {
        enviar(b, async () => {
          const ids = [...md.querySelectorAll('[data-local]:checked')].map((c) => c.dataset.local);
          if (!ids.length) throw new Error('Marque o item do estoque do local que vai ser usado.');
          await API.post(`${url}/do-local`, { asset_ids: ids });
          feito('Usado do estoque do local. Quem pediu foi avisado para pegar lá.');
        });
      } else if (acao === 'comprar-cot') {
        enviar(b, async () => {
          const c = cotJan[Number(b.dataset.i)];
          if (!await confirmDialog({ title: 'Marcar como comprado', confirmText: 'Comprado',
            body: `${esc(c.modelo || m.name)}${c.loja ? ` na <b>${esc(c.loja)}</b>` : ''}: ${frasePrecos(c, m.quantity)}.<br>O item fica <b>comprado (a caminho da ORCIM)</b>${comInv() ? ' e entra no inventário' : ''}.` })) { b.disabled = false; return; }
          await API.request('PATCH', url, { cotacoes: cotJan.map((x, i) => ({ ...x, escolhida: i === Number(b.dataset.i) })) });
          await API.post(`${url}/status`, { status: 'comprado', price: c.preco, fornecedor: c.loja || null });
          feito(`Comprado: a caminho da ORCIM${comInv() ? ' (já está no inventário)' : ''}.`);
        });
      } else if (acao === 'cotar') {
        // fecha e abre as cotações na linha do item
        reabrir = () => { const bt = document.querySelector(`.pd-editavel[data-mat="${m.id}"] .pd-prox[data-prox="cotar"]`); if (bt) bt.click(); };
        bm.hide();
      } else if (acao === 'orcim') {
        enviar(b, async () => { await API.post(`${url}/separar`, {}); feito('Separado para a rota: o item saiu do Estoque da ORCIM.'); });
      } else if (acao === 'receber') {
        reabrir = () => receber(t, m, { vePreco }, depois); bm.hide();
      } else if (acao === 'devolver-orcim') {
        enviar(b, async () => {
          if (!await confirmDialog({ title: 'Devolver para a ORCIM', body: `${m.name}: ${comInv() ? 'o item volta para o Estoque da ORCIM (livre) e o' : 'o'} pedido volta para "Pedido".`, confirmText: 'Devolver' })) { b.disabled = false; return; }
          await API.post(`${url}/status`, { status: 'solicitado' }); feito(comInv() ? 'O item voltou para o Estoque da ORCIM.' : 'O item voltou para Pedido.');
        });
      } else if (acao === 'nao-entregue') {
        enviar(b, async () => {
          const motivo = await perguntarMotivo({ name: m.name });
          if (motivo === null) { b.disabled = false; return; }
          await API.post(`${url}/nao-entregue`, { motivo }); feito('Voltou para separado: vai na próxima rota.');
        });
      } else if (acao === 'comprar') {
        enviar(b, async () => {
          const corpo = { status: 'comprado' };
          const preco = md.querySelector('[data-preco]'); if (preco && preco.value !== '') corpo.price = preco.value;
          const prev = md.querySelector('[data-prev]').value; if (prev) corpo.previsao = prev;
          await API.post(`${url}/status`, corpo); feito(`Comprado: a caminho da ORCIM${comInv() ? ' (já está no inventário)' : ''}.`);
        });
      } else if (acao === 'chegou') {
        enviar(b, async () => { await API.post(`${url}/status`, { status: 'chegou' }); feito('Separado para a rota.'); });
      } else if (acao === 'entregar') {
        enviar(b, async () => {
          const destino = await perguntarDestino({ name: m.name, detalhe: m.detalhe, location_name: locNome, padrao: m.destino || (m.tipo === 'consumivel' ? 'nenhum' : '') });
          if (!destino) { b.disabled = false; return; }
          await API.post(`${url}/entregar`, { destino }); feito('Entregue e registrado.');
        });
      } else if (acao === 'etapa') {
        enviar(b, async () => {
          const status = md.querySelector('[data-etapa]').value;
          if (status === st) { bm.hide(); return; }
          await API.post(`${url}/status`, { status, ...(status === 'rota' && !m.previsao ? { previsao: new Date().toLocaleDateString('sv-SE') } : {}) });
          feito('Etapa mudada.');
        });
      } else if (acao === 'cancelar') {
        enviar(b, async () => {
          if (!await confirmDialog({ title: 'Cancelar este item', body: `${m.name}: o item sai do pedido.${comInv() ? ' Se já tinha sido comprado, vai para o Estoque da ORCIM.' : ''}`, confirmText: 'Cancelar o item', danger: true })) { b.disabled = false; return; }
          await API.post(`${url}/status`, { status: 'cancelado' }); feito('Item cancelado.');
        });
      }
    }));
    bm.show();
  }

  // ---------------- Receber: chegou na ORCIM ----------------
  //   Confere a quantidade e o preço, guarda o fornecedor e a nota fiscal e, se for equipamento, os dados de cada
  //   unidade (etiqueta da ORCIM, etiqueta da empresa, nº de série, fabricante, modelo e garantia). Depois passa
  //   o item para "Na ORCIM". Periférico e consumível: só quantidade, preço, fornecedor e nota.
  async function receber(t, m, { vePreco }, depois) {
    const url = `/tickets/${t.id}/materials/${m.id}`;
    const ids = comInv() ? (m.asset_ids || []).filter(Boolean) : []; // desligado: só a compra (preço, fornecedor e nota)
    const itens = (await Promise.all(ids.map((id) => API.get(`/inventory/assets/${id}`).catch(() => null)))).filter(Boolean);
    const unidades = itens.filter((a) => a.controle !== 'quantidade');
    // (15/12/2026) a cotação comprada com um preço por unidade: cada unidade já vem com o preço dela
    const cotEscUn = ((m.cotacoes || []).find((c) => c.escolhida) || {}).precos_un || null;
    const porQtd = itens.filter((a) => a.controle === 'quantidade');
    const grupo = grupoDe(m);
    const nomeTipo = { etq: 'Equipamento', sem: 'Periférico', cons: 'Consumível' }[grupo] || 'Item';
    const hoje = new Date().toLocaleDateString('sv-SE');
    const comprado = m.etapas && m.etapas.comprado ? String(m.etapas.comprado).slice(0, 10) : hoje;
    const empresa = t.entity_name || 'empresa';
    const unidade = (a, i) => `<fieldset class="pd-unidade" data-id="${a.id}">
        <legend>Unidade ${i + 1} de ${unidades.length}${i === 0 && unidades.length > 1 ? ` <button type="button" class="btn btn-sm btn-link p-0 ms-2" data-copiar><i class="bi bi-copy"></i> copiar fabricante, modelo, garantia${vePreco ? ' e preço' : ''} para as outras</button>` : ''}</legend>
        <div class="row g-2">
          <label class="col-md-4"><span>Etiqueta da ORCIM</span><input class="form-control form-control-sm inv-etq" data-f="asset_tag" maxlength="60" value="${esc(a.asset_tag || '')}" placeholder="a que foi colada"></label>
          <label class="col-md-4"><span>Etiqueta da ${esc(empresa)}</span><input class="form-control form-control-sm inv-etq" data-f="etiqueta_empresa" maxlength="60" value="${esc(a.etiqueta_empresa || '')}" placeholder="se tiver"></label>
          <label class="col-md-4"><span>Nº de série *</span><input class="form-control form-control-sm inv-upper" data-f="serial_number" maxlength="120" value="${esc(a.serial_number || '')}"></label>
          <label class="col-md-4"><span>Fabricante</span><input class="form-control form-control-sm inv-upper" data-f="manufacturer" maxlength="120" value="${esc(a.manufacturer || '')}"></label>
          <label class="col-md-4"><span>Modelo</span><input class="form-control form-control-sm inv-upper" data-f="model" maxlength="120" value="${esc(a.model || '')}"></label>
          <label class="col-md-4"><span>Garantia até</span><input type="date" class="form-control form-control-sm" data-f="warranty_expiration" value="${a.warranty_expiration ? String(a.warranty_expiration).slice(0, 10) : ''}"></label>
          ${vePreco && unidades.length > 1 ? `<label class="col-md-4"><span>Preço desta unidade</span><input type="number" min="0" step="0.01" class="form-control form-control-sm" data-preco-un value="${a.preco_proprio && a.price != null ? a.price : (cotEscUn && cotEscUn[i] != null ? cotEscUn[i] : '')}" placeholder="igual ao da compra"></label>` : ''}
        </div></fieldset>`;
    const md = document.createElement('div');
    md.className = 'modal fade pd-receber';
    md.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h6 class="mb-0"><i class="bi bi-box-arrow-in-down me-1"></i> Recebido na ORCIM</h6><button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <div class="pd-rec-cab">${Item.titulo({ name: m.name, tipo: m.tipo, type: m.asset_type || 'PERIPHERAL' }, { link: false, estado: false, local: false, etiqueta: false })}
          <small>${esc(nomeTipo)} · <b>${esc(String(m.quantity))} ${esc(m.unit || 'un')}</b> · chamado ${ingresso(t.id)} · vai para ${esc(m.location_name || t.location_name || 'o posto')}</small></div>
        <section class="pd-rec-sec"><h6><i class="bi bi-receipt"></i> Compra</h6>
          <div class="row g-2">
            ${vePreco ? `<label class="col-md-3"><span>Preço de cada unidade *</span><input type="number" min="0" step="0.01" class="form-control form-control-sm" data-preco value="${m.price ?? ''}" placeholder="0,00"></label>` : ''}
            <label class="col-md-${vePreco ? 3 : 4}"><span>Comprado em</span><input type="date" class="form-control form-control-sm" data-comprado value="${comprado}"></label>
            <label class="col-md-${vePreco ? 3 : 4}"><span>Fornecedor</span><input class="form-control form-control-sm" data-fornecedor maxlength="120" value="${esc(m.fornecedor || ((m.cotacoes || []).find((c) => c.escolhida) || {}).loja || '')}" placeholder="loja ou distribuidor"></label>
            <label class="col-md-${vePreco ? 3 : 4}"><span>Nota fiscal</span><input class="form-control form-control-sm" data-nota maxlength="60" value="${esc(m.nota_fiscal || '')}" placeholder="número da NF"></label>
          </div>
          ${vePreco ? '<small class="pd-rec-total" data-total></small>' : ''}
        </section>
        ${unidades.length ? `<section class="pd-rec-sec"><h6><i class="bi bi-upc"></i> Cada unidade <small>a etiqueta pode ficar para depois: a ficha avisa que falta</small></h6>${unidades.map(unidade).join('')}</section>`
    : `<section class="pd-rec-sec"><h6><i class="bi bi-stack"></i> Quantidade</h6><p class="mb-0">Chegaram <b>${esc(String(m.quantity))} ${esc(m.unit || 'un')}</b> de ${esc(m.name)}.${!comInv() ? '' : grupo === 'cons' ? ' Consumível: entra contado junto, sem etiqueta.' : ' Periférico: entra contado junto, sem etiqueta.'}</p></section>`}
      </div>
      <div class="modal-footer"><button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-primary btn-sm" data-ok><i class="bi bi-check2"></i> Confirmar: recebido na ORCIM</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const bm = new bootstrap.Modal(md);
    md.addEventListener('hidden.bs.modal', () => md.remove());
    // maiúsculas enquanto digita (etiqueta, série, fabricante, modelo)
    md.querySelectorAll('.inv-upper, .inv-etq').forEach((i) => i.addEventListener('input', () => { const p = i.selectionStart; i.value = i.value.toUpperCase(); try { i.setSelectionRange(p, p); } catch { /* ok */ } }));
    // a unidade marcada com erro volta ao normal quando a pessoa digita nela
    md.querySelectorAll('.pd-unidade').forEach((u) => u.addEventListener('input', () => u.classList.remove('erro')));
    // total ao lado do preço
    const precoIn = md.querySelector('[data-preco]');
    // (14/12/2026) cada unidade pode ter o preço dela (vazio = o preço da compra); o total soma tudo
    const precosUn = () => [...md.querySelectorAll('.pd-unidade')].map((u) => { const v = (u.querySelector('[data-preco-un]') || {}).value; return v !== undefined && v !== '' ? Number(v) : null; });
    const pintarTotal = () => {
      const box = md.querySelector('[data-total]'); if (!box || !precoIn) return;
      const geral = precoIn.value !== '' ? Number(precoIn.value) : null;
      const un = precosUn();
      if (un.some((x) => x !== null)) {
        const vals = un.map((x) => (x !== null ? x : geral));
        box.textContent = vals.every((x) => x !== null) ? `Total: ${invMoeda(vals.reduce((a, b) => a + b, 0))} (preços diferentes por unidade)` : 'Informe o preço da compra ou o de cada unidade.';
      } else box.textContent = geral !== null && geral >= 0 ? `Total: ${invMoeda(geral * (Number(m.quantity) || 1))}` : '';
    };
    if (precoIn) { precoIn.addEventListener('input', pintarTotal); pintarTotal(); }
    md.querySelectorAll('[data-preco-un]').forEach((i) => i.addEventListener('input', pintarTotal));
    // a primeira unidade preenchida vale para as outras (fabricante, modelo, garantia)
    md.querySelector('[data-copiar]')?.addEventListener('click', () => {
      const [primeira, ...resto] = md.querySelectorAll('.pd-unidade');
      // a etiqueta da ORCIM e o nº de série são de cada unidade: não copiam
      resto.forEach((fs) => {
        ['manufacturer', 'model', 'warranty_expiration'].forEach((k) => { fs.querySelector(`[data-f="${k}"]`).value = primeira.querySelector(`[data-f="${k}"]`).value; });
        const p = fs.querySelector('[data-preco-un]'); if (p) p.value = primeira.querySelector('[data-preco-un]').value;
      });
      pintarTotal();
      toast('Copiado para as outras unidades.', 'success');
    });
    md.querySelector('[data-ok]').addEventListener('click', async () => {
      const b = md.querySelector('[data-ok]');
      const preco = precoIn ? precoIn.value.trim() : '';
      const un = precosUn();
      const temUn = un.some((x) => x !== null);
      if (precoIn && !temUn && (preco === '' || Number(preco) < 0)) { toast('Informe o preço de cada unidade.', 'warning'); precoIn.focus(); return; }
      if (precoIn && temUn && preco === '' && un.some((x) => x === null)) { toast('Informe o preço da compra (vale para as unidades sem preço próprio) ou o de cada unidade.', 'warning'); precoIn.focus(); return; }
      // preços diferentes: cada unidade fica com o dela (marcada para o pedido não regravar) e a linha fica com a média
      const valsUn = un.map((x) => (x !== null ? x : Number(preco)));
      const diferentes = temUn && new Set(valsUn.map((x) => x.toFixed(2))).size > 1;
      const precoLinha = temUn ? (valsUn.reduce((a, b) => a + b, 0) / valsUn.length).toFixed(2) : preco;
      const fornecedor = md.querySelector('[data-fornecedor]').value.trim();
      const nota = md.querySelector('[data-nota]').value.trim();
      const dataCompra = md.querySelector('[data-comprado]').value || null;
      const fsets = [...md.querySelectorAll('.pd-unidade')];
      md.querySelectorAll('.pd-unidade.erro').forEach((x) => x.classList.remove('erro'));
      const semSerie = fsets.find((fs) => !fs.querySelector('[data-f="serial_number"]').value.trim());
      if (semSerie) { semSerie.classList.add('erro'); semSerie.querySelector('[data-f="serial_number"]').focus(); toast('Preencha o nº de série de cada unidade.', 'warning'); return; }
      const semEtq = fsets.filter((fs) => !fs.querySelector('[data-f="asset_tag"]').value.trim()).length;
      if (semEtq && !await confirmDialog({ title: 'Receber sem a etiqueta da ORCIM?', body: `${semEtq} unidade(s) ainda sem a etiqueta da ORCIM. Dá para preencher depois: a ficha do item fica com o aviso.`, confirmText: 'Receber assim' })) return;
      b.disabled = true;
      try {
        // 1) cada unidade (uma etiqueta repetida para aqui, antes de mudar a etapa)
        for (const fs of fsets) {
          const corpo = { purchase_date: dataCompra, fornecedor: fornecedor || null, nota_fiscal: nota || null };
          fs.querySelectorAll('[data-f]').forEach((i) => { const v = i.value.trim(); corpo[i.dataset.f] = v ? (i.type === 'date' ? v : v.toUpperCase()) : null; });
          if (precoIn) {
            const idx = fsets.indexOf(fs);
            if (diferentes) { corpo.price = valsUn[idx]; corpo.preco_proprio = true; } else corpo.preco_proprio = false;
          }
          try { await API.patch(`/inventory/assets/${fs.dataset.id}`, corpo); } catch (err) { fs.classList.add('erro'); throw err; }
        }
        // periférico e consumível: o registro contado junto também guarda a compra
        for (const a of porQtd) await API.patch(`/inventory/assets/${a.id}`, { purchase_date: dataCompra, fornecedor: fornecedor || null, nota_fiscal: nota || null });
        // 2) a linha do pedido: preço, fornecedor, nota e a etapa "Separado para rota"
        await API.post(`${url}/status`, { status: 'chegou', ...(precoIn ? { price: precoLinha } : {}), fornecedor: fornecedor || null, nota_fiscal: nota || null });
        bm.hide();
        toast(`${m.name}: recebido na ORCIM${comInv() ? ' (no inventário)' : ''} e separado para a rota.`, 'success');
        if (depois) depois();
      } catch (err) { b.disabled = false; showError(err); }
    });
    bm.show();
  }

  // liga os campos de uma lista de itens (salva sozinho ao mudar) e o botão da próxima etapa
  function ligar(raiz, depois) {
    raiz.querySelectorAll('.pd-editavel').forEach((row) => {
      const url = `/tickets/${row.dataset.t}/materials/${row.dataset.mat}`;
      const salvarCampos = async (campos) => {
        try { await API.request('PATCH', url, campos); toast('Salvo.', 'success'); if (depois) depois(); } catch (e) { showError(e); if (depois) depois(); }
      };
      row.querySelector('.pd-preco')?.addEventListener('change', (e) => salvarCampos({ price: e.target.value === '' ? null : e.target.value }));
      row.querySelector('.pd-prev')?.addEventListener('change', (e) => salvarCampos({ previsao: e.target.value || null }));
      // cotações: qualquer mudança grava a lista toda (linha vazia não conta); a escolhida vira o preço
      const cotBox = row.querySelector('[data-cot]');
      if (cotBox) {
        const lerCot = () => [...cotBox.querySelectorAll('.pd-cot-it')].map((it) => ({
          ...(it.dataset.id ? { id: it.dataset.id } : {}),
          loja: it.querySelector('.pd-cot-loja').value.trim(),
          modelo: it.querySelector('.pd-cot-modelo').value.trim(),
          preco: it.querySelector('.pd-cot-preco').value === '' ? null : it.querySelector('.pd-cot-preco').value,
          ...(it.querySelector('.pd-cot-mesmo-ck') && !it.querySelector('.pd-cot-mesmo-ck').checked
            ? { precos_un: [...it.querySelectorAll('.pd-cot-un')].map((x) => (x.value === '' ? null : x.value)) } : {}),
          link: it.querySelector('.pd-cot-link').value.trim(),
          escolhida: it.querySelector('.pd-cot-esc').checked,
        }));
        // escrever numa cotação grava quieto (sem redesenhar: a pessoa continua digitando na linha);
        //   escolher ou tirar uma cotação redesenha (o preço do item muda). "Pronto" redesenha se algo mudou.
        let cotMudou = false;
        const salvarCot = async (redesenhar) => {
          try {
            await API.request('PATCH', url, { cotacoes: lerCot() });
            cotMudou = true;
            if (redesenhar) { toast('Salvo.', 'success'); if (depois) depois(); }
          } catch (e) { showError(e); if (depois) depois(); }
        };
        const ligarCot = (it) => {
          it.querySelectorAll('.pd-cot-loja, .pd-cot-modelo, .pd-cot-preco').forEach((inp) => inp.addEventListener('change', () => salvarCot(false)));
          // (15/12/2026) um preço por unidade: desmarcar abre o acordeão (com o preço de agora em cada); o preço da cotação vira a média
          const ck = it.querySelector('.pd-cot-mesmo-ck');
          if (ck) {
            const uns = it.querySelector('.pd-cot-uns'); const precoIn = it.querySelector('.pd-cot-preco');
            const pintarUns = () => {
              const vals = [...it.querySelectorAll('.pd-cot-un')].map((x) => (x.value === '' ? null : Number(x.value)));
              const ok2 = vals.every((v) => v !== null);
              it.querySelector('.pd-cot-uns-total').textContent = ok2 ? `Total ${invMoeda(somaUns(vals))} · média ${invMoeda(somaUns(vals) / vals.length)} por unidade` : 'Preencha o preço de cada unidade.';
              if (ok2) precoIn.value = (somaUns(vals) / vals.length).toFixed(2);
            };
            const aplicar = () => {
              const varios = !ck.checked;
              uns.hidden = !varios; if (varios) uns.open = true;
              precoIn.readOnly = varios; precoIn.title = varios ? 'Média das unidades (mude o preço de cada uma no acordeão)' : '';
              if (varios) { it.querySelectorAll('.pd-cot-un').forEach((x) => { if (x.value === '') x.value = precoIn.value; }); pintarUns(); }
            };
            aplicar();
            ck.addEventListener('change', () => { aplicar(); salvarCot(false); });
            it.querySelectorAll('.pd-cot-un').forEach((x) => { x.addEventListener('input', pintarUns); x.addEventListener('change', () => salvarCot(false)); });
          }
          // (14/12/2026) colou o link: a Central lê a página e preenche o que estiver vazio (preço, modelo, loja)
          const link = it.querySelector('.pd-cot-link'); const msg = it.querySelector('.pd-cot-msg');
          let lido = '';
          const lerLink = async () => {
            const u = link.value.trim();
            if (!u || u === lido) { salvarCot(false); return; }
            lido = u; msg.className = 'pd-cot-msg'; msg.innerHTML = '<span class="spinner-border spinner-border-sm"></span> lendo o preço na página...';
            let r = null; try { r = await API.post('/tickets/cotacao/ler-link', { url: u }); } catch { r = null; }
            const vazio = (sel) => !it.querySelector(sel).value.trim();
            if (r && r.preco && vazio('.pd-cot-preco')) it.querySelector('.pd-cot-preco').value = r.preco;
            if (r && r.modelo && vazio('.pd-cot-modelo')) it.querySelector('.pd-cot-modelo').value = r.modelo;
            if (r && r.loja && vazio('.pd-cot-loja')) it.querySelector('.pd-cot-loja').value = r.loja;
            msg.className = `pd-cot-msg ${r && r.ok ? 'ok' : 'falha'}`;
            msg.textContent = r && r.ok ? `${r.loja ? `${r.loja}: ` : ''}preço lido da página, ${invMoeda(r.preco)}${r.modelo ? ` · "${r.modelo}"` : ''}. Confira antes de comprar.` : `${(r && r.motivo) || 'Não consegui ler o preço.'} Digite o preço.`;
            salvarCot(false);
          };
          link.addEventListener('change', lerLink);
          link.addEventListener('paste', () => setTimeout(lerLink, 50));
          // Comprar esta: vira a escolhida (o preço do item), e o item fica comprado (a caminho da ORCIM), com a loja
          it.querySelector('.pd-cot-comprar')?.addEventListener('click', async (ev) => {
            const b = ev.currentTarget;
            const loja = it.querySelector('.pd-cot-loja').value.trim(); const modelo = it.querySelector('.pd-cot-modelo').value.trim();
            const preco = it.querySelector('.pd-cot-preco').value;
            if (preco === '') { showError(new Error('Informe o preço desta cotação antes de comprar.')); return; }
            const cotAgora = lerCot()[[...cotBox.querySelectorAll('.pd-cot-it')].indexOf(it)] || { preco };
            if (cotAgora.precos_un && cotAgora.precos_un.some((v) => v === null)) { showError(new Error('Preencha o preço de cada unidade antes de comprar.')); return; }
            const qtdItem = (linhas.get(String(row.dataset.mat)) || { m: {} }).m.quantity || 1;
            const dd0 = linhas.get(String(row.dataset.mat)) || { m: {}, t: {} };
            const ok = await confirmDialog({ title: 'Marcar como comprado', confirmText: 'Comprado',
              body: `${esc(modelo || 'Este item')}${loja ? ` na <b>${esc(loja)}</b>` : ''}: ${frasePrecos({ ...cotAgora, preco: Number(preco) }, qtdItem)}.${comInv() ? `<br>O item entra no inventário${cotAgora.precos_un ? ' (cada unidade com o preço dela)' : ''}.` : ''}${escolhaCompra(dd0.m.para_nome || dd0.m.location_name || dd0.t.location_name || '')}`,
              ler: lerCompra });
            if (!ok) return;
            b.disabled = true;
            cotBox.querySelectorAll('.pd-cot-esc').forEach((r) => { r.checked = false; });
            it.querySelector('.pd-cot-esc').checked = true;
            try {
              await API.request('PATCH', url, { cotacoes: lerCot() });
              const prevIn = row.querySelector('.pd-prev');
              await API.post(`${url}/status`, { ...ok, price: preco, fornecedor: loja || null, ...(prevIn && prevIn.value ? { previsao: prevIn.value } : {}) });
              editando.delete(row.dataset.mat);
              toast(ok.direto ? 'Comprado direto para o local: a caminho do local. Quem pediu confirma quando chegar.' : `Comprado: a caminho da ORCIM${comInv() ? ' (já está no inventário)' : ''}.`, 'success');
              if (depois) depois();
            } catch (e) { b.disabled = false; showError(e); }
          });
          it.querySelector('.pd-cot-esc').addEventListener('change', () => {
            cotBox.querySelectorAll('.pd-cot-it').forEach((x) => x.classList.toggle('on', x.querySelector('.pd-cot-esc').checked));
            salvarCot(true);
          });
          it.querySelector('.pd-cot-del').addEventListener('click', () => { it.remove(); salvarCot(true); });
        };
        row.querySelector('.pd-editar-ok')?.addEventListener('click', () => { if (cotMudou && depois) depois(); });
        cotBox.querySelectorAll('.pd-cot-it').forEach(ligarCot);
        cotBox.querySelector('.pd-cot-add').addEventListener('click', () => {
          const lista = cotBox.querySelector('.pd-cot-lista');
          const n = lista.children.length;
          lista.insertAdjacentHTML('beforeend', `<div class="pd-cot-it" data-i="${n}" data-id="c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}">
            <input type="radio" class="form-check-input pd-cot-esc" name="cot-${row.dataset.mat}" ${n ? '' : 'checked'} title="Usar esta cotação" aria-label="Usar esta cotação">
            <input class="form-control form-control-sm pd-cot-loja" maxlength="80" placeholder="Loja ou fornecedor" aria-label="Loja ou fornecedor">
            <input class="form-control form-control-sm pd-cot-modelo" maxlength="120" placeholder="Modelo" aria-label="Modelo cotado">
            <input type="number" min="0" step="0.01" class="form-control form-control-sm pd-cot-preco" placeholder="R$/un" aria-label="Preço de cada unidade">
            <input class="form-control form-control-sm pd-cot-link" maxlength="500" placeholder="Cole o link: o preço vem sozinho" aria-label="Link da cotação">
            <span class="pd-cot-abrir" aria-hidden="true"></span>
            ${row.querySelector('.pd-estoque') ? '<button type="button" class="btn btn-sm btn-outline-success pd-cot-comprar" title="Escolher este orçamento e marcar o item como comprado"><i class="bi bi-cart-check"></i> Comprar esta</button>' : '<span></span>'}
            <button type="button" class="btn btn-sm btn-link text-danger pd-cot-del" title="Tirar esta cotação" aria-label="Tirar esta cotação"><i class="bi bi-x-lg"></i></button>
            <small class="pd-cot-msg"></small>
            ${porCot({ por_nome: (API.user || {}).name, em: new Date().toISOString() })}
            ${cotUnsHtml((linhas.get(String(row.dataset.mat)) || { m: {} }).m.quantity, {})}
          </div>`);
          const it = lista.lastElementChild;
          ligarCot(it);
          it.querySelector('.pd-cot-link').focus();
          if (lista.children.length >= 8) cotBox.querySelector('.pd-cot-add').disabled = true;
        });
      }
      // lápis: abre os campos (continua aberto depois de salvar, até clicar em Pronto)
      const abrirCampos = (sim) => {
        row.classList.toggle('editando', sim);
        if (sim) { editando.add(row.dataset.mat); row.querySelector('.pd-campos input, .pd-campos select')?.focus(); } else editando.delete(row.dataset.mat);
      };
      row.querySelector('.pd-editar')?.addEventListener('click', () => abrirCampos(!row.classList.contains('editando')));
      row.querySelector('.pd-editar-ok')?.addEventListener('click', () => abrirCampos(false));
      row.querySelector('.pd-prev-bt')?.addEventListener('click', () => { abrirCampos(true); const d = row.querySelector('.pd-prev'); if (d) { d.focus(); try { d.showPicker(); } catch { /* sem o calendário */ } } });
      const cotar = () => {
        abrirCampos(true);
        const cb = row.querySelector('[data-cot]');
        if (cb && !cb.querySelector('.pd-cot-it')) cb.querySelector('.pd-cot-add')?.click();
        else cb?.querySelector('.pd-cot-link, .pd-cot-loja')?.focus();
        cb?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
      // clicar no item abre a janela "Atender o pedido"; o botão faz a próxima etapa
      const dados = linhas.get(String(row.dataset.mat));
      const abrir = () => { if (dados) atender(dados.t, dados.m, dados.op, depois); };
      row.querySelector('.pd-estoque')?.addEventListener('click', abrir);
      // (16/12/2026) Já entregue (rápido): o chamado foi atendido e o sistema não foi atualizado. Sem etapas e sem preço;
      //   o item entra no inventário do local (em uso ou no estoque de T.I.) com o nome do local ou setor no fim
      row.querySelector('.pd-entregue-rapido')?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget; const dd = linhas.get(String(row.dataset.mat)); if (!dd) return;
        const onde = dd.m.para_nome || dd.m.location_name || dd.t.location_name || '';
        const nome = `${String(dd.m.name || '').toUpperCase()}${onde ? ` (${String(onde).toUpperCase()})` : ''}`;
        const consumivel = dd.m.tipo === 'consumivel';
        const pessoa = !!dd.m.para_nome;
        const r = await confirmDialog({ title: 'Marcar como já entregue?', confirmText: 'Marcar como entregue',
          body: `<b>${esc(dd.m.name)}</b> vai direto para <b>Entregue</b>, sem passar pelas etapas e sem preço.
            ${!comInv() ? '' : pessoa ? `<div class="mt-2">Fica com <b>${esc(dd.m.para_nome)}</b>, como <b>${esc(nome)}</b>.</div>` : `<label class="form-label small mt-3 mb-1" for="pd-rap-destino">Onde fica</label>
            <select class="form-select form-select-sm" id="pd-rap-destino">
              <option value="inventario" ${consumivel ? '' : 'selected'}>Em uso no local (inventário)</option>
              <option value="estoque">No estoque de T.I. do local</option>
              <option value="nenhum" ${consumivel ? 'selected' : ''}>Só marcar entregue (não entra no inventário)</option></select>
            <div class="form-text" id="pd-rap-nome">${consumivel ? 'Não entra no inventário.' : `Entra no inventário${onde ? ` de ${esc(onde)}` : ''} como <b>${esc(nome)}</b>.`}</div>`}
            <small class="text-muted d-block mt-2">Fica no Histórico do chamado. Quem pediu recebe o aviso.</small>`,
          ler: (m) => ({ destino: m.querySelector('#pd-rap-destino')?.value || (consumivel && !comInv() ? 'nenhum' : 'inventario') }) });
        if (!r) return;
        b.disabled = true;
        try { await API.post(`${url}/status`, { status: 'entregue', rapido: true, destino: r.destino }); toast(`${dd.m.name}: entregue.`, 'success'); if (depois) depois(); } catch (e) { b.disabled = false; showError(e); }
      });
      // Editar quantidade (só enquanto o item está em Pedido)
      row.querySelector('.pd-editar-qtd')?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget; const dd = linhas.get(String(row.dataset.mat)); if (!dd) return;
        const r = await confirmDialog({ title: `Quantidade de ${dd.m.name}`, confirmText: 'Salvar',
          body: `<label class="form-label small mb-1" for="pd-qtd-n">Quantas unidades</label><input class="form-control" id="pd-qtd-n" type="number" min="1" max="999" step="1" inputmode="numeric" value="${Number(dd.m.quantity) || 1}">`,
          ler: (m) => { const c = m.querySelector('#pd-qtd-n'); const n = parseInt(c.value, 10); if (!(n >= 1 && n <= 999)) { erroCampo(c, 'De 1 a 999 unidades.'); return null; } return { n }; } });
        if (!r || r.n === Number(dd.m.quantity)) return;
        b.disabled = true;
        try { await API.request('PATCH', `${url}/quantidade`, { quantity: r.n }); toast(`${dd.m.name}: ${r.n} un.`, 'success'); if (depois) depois(); } catch (e) { b.disabled = false; showError(e); }
      });
      // (16/12/2026) Separar unidades: 2 monitores viram 1 + 1, cada linha com a sua cotação, o seu "Comprar esta" e as suas etapas
      row.querySelector('.pd-separar')?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget; const dd = linhas.get(String(row.dataset.mat)); if (!dd) return;
        const total = Number(dd.m.quantity) || 1; const un = esc(dd.m.unit || 'un');
        const r = await confirmDialog({ title: `Separar unidades de ${dd.m.name}`, confirmText: 'Separar',
          body: `Hoje são <b>${total} ${un}</b> numa linha só. Separando, vira uma linha nova com parte das unidades: cada linha tem a sua cotação,
            o seu "Comprar esta" e as suas etapas (iguais ou diferentes, de lojas diferentes).
            <label class="form-label small mt-3 mb-1" for="pd-sep-n">Quantas unidades vão para a linha nova</label>
            <input class="form-control" id="pd-sep-n" type="number" min="1" max="${total - 1}" step="1" inputmode="numeric" value="${Math.floor(total / 2)}">
            <div class="form-text" id="pd-sep-dica">Fica: ${total - Math.floor(total / 2)} ${un} + ${Math.floor(total / 2)} ${un}</div>`,
          ler: (m) => { const c = m.querySelector('#pd-sep-n'); const n = parseInt(c.value, 10); if (!(n >= 1 && n < total)) { erroCampo(c, `De 1 a ${total - 1}.`); return null; } return { n }; } });
        if (!r) return;
        b.disabled = true;
        try { const x = await API.post(`${url}/separar-unidades`, { quantidade: r.n }); toast(`${dd.m.name}: ${x.fica} + ${r.n} ${dd.m.unit || 'un'}.`, 'success'); if (depois) depois(); } catch (e) { b.disabled = false; showError(e); }
      });
      // Cancelar item: sai do pedido (fica marcado como Cancelado); quem pediu recebe o aviso
      row.querySelector('.pd-cancelar')?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget; const dd = linhas.get(String(row.dataset.mat)); if (!dd) return;
        const ok = await confirmDialog({ title: 'Cancelar este item?', confirmText: 'Cancelar o item', danger: true,
          body: `Tem certeza que quer cancelar <b>${Number(dd.m.quantity) || 1} ${esc(dd.m.unit || 'un')} · ${esc(dd.m.name)}</b>?<br>O item fica como <b>Cancelado</b> no pedido e quem pediu recebe o aviso. O resto do chamado continua.` });
        if (!ok) return;
        b.disabled = true;
        try { await API.post(`${url}/status`, { status: 'cancelado' }); toast(`${dd.m.name}: cancelado.`, 'success'); if (depois) depois(); } catch (e) { b.disabled = false; showError(e); }
      });
      // (16/12/2026) Já comprado (rápido): sem cotação e sem preço; o item entra no inventário com o nome do local ou setor
      row.querySelector('.pd-comprado-rapido')?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget; const dd = linhas.get(String(row.dataset.mat)); if (!dd) return;
        const onde = dd.m.para_nome || dd.m.location_name || dd.t.location_name || '';
        const nome = `${String(dd.m.name || '').toUpperCase()}${onde ? ` (${String(onde).toUpperCase()})` : ''}`;
        const ok = await confirmDialog({ title: 'Marcar como comprado?', confirmText: 'Marcar como comprado',
          body: `<b>${esc(dd.m.name)}</b> vai para <b>Comprado</b> agora, sem cotação e sem preço.${comInv() ? `<br>Entra no inventário${onde ? ` de <b>${esc(onde)}</b>` : ''}, a caminho, como <b>${esc(nome)}</b>.` : ''}${escolhaCompra(onde)}<small class="text-muted d-block mt-2">Quem pediu recebe o aviso.</small>`,
          ler: lerCompra });
        if (!ok) return;
        b.disabled = true;
        try { await API.post(`${url}/status`, { ...ok, rapido: true }); toast(ok.direto ? `${dd.m.name}: comprado direto, a caminho do local.` : `${dd.m.name}: comprado.`, 'success'); if (depois) depois(); } catch (e) { b.disabled = false; showError(e); }
      });
      row.querySelector('.pd-voltar')?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget; const dd = linhas.get(String(row.dataset.mat)); if (!dd) return;
        const vp = voltarPara(dd.m); if (!vp) return;
        const ok = await confirmDialog({ title: 'Voltar uma etapa?', confirmText: `Voltar para ${vp.nome}`,
          body: `Tem certeza que quer voltar <b>${esc(dd.m.name)}</b> de <b>${esc((PEDIDO_STATUS[dd.m.status] || [dd.m.status])[0])}</b> para <b>${esc(vp.nome)}</b>?<br>${esc(vp.efeito)}<br><small class="text-muted">Quem pediu é avisado e fica no Histórico do chamado.</small>` });
        if (!ok) return;
        b.disabled = true;
        try { await API.post(`${url}/voltar`, {}); toast(`${dd.m.name}: voltou para ${vp.nome}.`, 'success'); if (depois) depois(); } catch (e) { b.disabled = false; showError(e); }
      });
      const botao = row.querySelector('.pd-prox');
      if (!botao || !dados) return;
      // (14/12/2026) clicar no nome do item não abre mais a janela: só os botões ao lado (Temos em estoque, Cotar, Recebido...)
      botao.addEventListener('click', async () => {
        const acao = botao.dataset.prox;
        if (acao === 'cotar') { cotar(); return; }
        if (acao === 'atender' || acao === 'info') { abrir(); return; }
        if (acao === 'receber') { receber(dados.t, dados.m, dados.op, depois); return; }
        if (acao === 'verrota' && dados.m.rota) { location.hash = `#/rotas/${dados.m.rota.id}`; return; }
        if (acao === 'montar') { location.hash = '#/rotas/nova'; return; }
        botao.disabled = true;
        try {
          if (acao === 'chegou') {
            await API.post(`${url}/status`, { status: 'chegou' });
            toast(`${dados.m.name}: separado para a rota.`, 'success');
          } else if (acao === 'entregar') {
            // para uma pessoa: fica com ela (em uso), sem perguntar (consumível só é entregue)
            const destino = dados.m.para_nome && dados.m.tipo !== 'consumivel' ? 'inventario' : await perguntarDestino({ name: dados.m.name, detalhe: dados.m.detalhe, location_name: dados.m.location_name || dados.t.location_name,
              padrao: dados.m.destino || (dados.m.tipo === 'consumivel' ? 'nenhum' : '') });
            if (!destino) { botao.disabled = false; return; }
            await API.post(`${url}/entregar`, { destino });
            toast(`${dados.m.name}: entregue e registrado.`, 'success');
          }
          if (depois) depois();
        } catch (e) { botao.disabled = false; showError(e); }
      });
    });
  }
  // Não entregue (na parada): por quê? Volta para separado e vai na próxima rota. Devolve o motivo ('' sem motivo) ou null (desistiu)
  function perguntarMotivo(item) {
    return new Promise((resolve) => {
      const MOTIVOS = ['Ninguém para receber', 'Local fechado', 'Não deu tempo nesta rota', 'Item com problema'];
      const md = document.createElement('div');
      md.className = 'modal fade pd-nao-entregue';
      md.innerHTML = `<div class="modal-dialog"><div class="modal-content">
        <div class="modal-header"><h6 class="mb-0"><i class="bi bi-arrow-counterclockwise me-1"></i> Não entregue</h6><button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body">
          <p class="small mb-2"><b>${esc(item.name)}</b> volta para <b>Separado para rota</b> e vai na próxima rota que passar no local.</p>
          <div class="pd-motivos" role="radiogroup" aria-label="Por que não foi entregue">${MOTIVOS.map((x, i) => `<label><input type="radio" name="pd-mot" value="${esc(x)}" ${i === 0 ? 'checked' : ''}> ${esc(x)}</label>`).join('')}
            <label><input type="radio" name="pd-mot" value=""> Outro: <input class="form-control form-control-sm" data-outro maxlength="200" aria-label="Outro motivo"></label></div>
        </div>
        <div class="modal-footer"><button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-warning btn-sm" data-ok>Voltar para separado</button></div>
      </div></div>`;
      document.body.appendChild(md);
      const bm = new bootstrap.Modal(md);
      let r = null;
      md.querySelector('[data-outro]').addEventListener('focus', () => { md.querySelector('input[name="pd-mot"][value=""]').checked = true; });
      md.querySelector('[data-ok]').addEventListener('click', () => {
        const sel = md.querySelector('input[name="pd-mot"]:checked');
        r = sel && sel.value ? sel.value : md.querySelector('[data-outro]').value.trim();
        bm.hide();
      });
      md.addEventListener('hidden.bs.modal', () => { md.remove(); resolve(r); });
      bm.show();
    });
  }
  return { linhaItem, ligar, atender, receber, perguntarDestino, perguntarMotivo, grupoDe };
})();
window.PedidoUI = PedidoUI;

Views.pedidos = async function pedidos(el) {
  const user = API.user || {};
  const podeMudar = Roles.can(user, 'inventory.manage') || Roles.can(user, 'ticket.work') || Roles.isMaster(user);
  const vePreco = Roles.can(user, 'inventory.secrets');
  let prefs = { situacao: 'pendentes', posto: '', etapa: '', grupo: '', semPreco: false };
  try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('pedidos_prefs') || '{}') }; } catch { /* padrão */ }
  const salvar = () => { try { localStorage.setItem('pedidos_prefs', JSON.stringify(prefs)); } catch { /* sem armazenamento */ } };
  // chamados abertos no acordeão (lembrados enquanto a aba do navegador estiver aberta)
  let abertos = new Set();
  try { abertos = new Set(JSON.parse(sessionStorage.getItem('pd_abertos') || '[]').map(String)); } catch { /* nenhum */ }
  const guardarAbertos = () => { try { sessionStorage.setItem('pd_abertos', JSON.stringify([...abertos])); } catch { /* sem armazenamento */ } };
  el.innerHTML = `
    ${typeof Jogo !== 'undefined' && Inv.ligado() ? `<div class="pd-modos mb-3">${Jogo.abas('pedidos')}</div>` : ''}
    <div class="card panel-card mb-3"><div class="card-body py-2 iv-filtros ds-filtros">
      <div class="seg" role="group">
        <button type="button" data-sit="pendentes">Falta entregar</button>
        <button type="button" data-sit="todos">Todos</button>
      </div>
      <select class="form-select form-select-sm" id="pd-posto"><option value="">Todos os locais</option></select>
      <div class="iv-busca"><i class="bi bi-search"></i><input class="form-control form-control-sm" id="pd-q" placeholder="Buscar material ou chamado"></div>
      ${vePreco ? '<button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="pd-lista-cotar" title="Os itens que ainda precisam de cotação, em texto, para copiar ou baixar (dá para colar num assistente como o ChatGPT e pedir para procurar preços)"><i class="bi bi-clipboard-data" aria-hidden="true"></i> Lista para cotar</button>' : ''}
      ${vePreco ? '<button type="button" class="btn btn-sm btn-outline-secondary" id="pd-cotacoes-pdf" title="As cotações dos itens em Pedido, por local, com o link de cada loja e a mais barata em verde: para mandar ao setor de compras"><i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> Cotações em PDF</button>' : ''}
    </div></div>
    <div class="pd-resumo mb-2" id="pd-resumo"></div>
    <div id="pd-lista">${spinner()}</div>`;
  const selPosto = el.querySelector('#pd-posto');
  let locais = [];
  try {
    locais = await API.get('/locations?active=true');
    selPosto.innerHTML = '<option value="">Todos os locais</option>' + locais.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
    selPosto.value = prefs.posto;
  } catch { /* sem filtro */ }

  let ultima = null;
  // (17/12/2026) Lista para cotar: os itens em Pedido (ainda sem compra) do que está na tela, em texto com um pedido pronto
  //   para um assistente (ChatGPT e parecidos) procurar preços em várias lojas. Sem nome nem contato de ninguém
  el.querySelector('#pd-lista-cotar')?.addEventListener('click', () => {
    const itens = [];
    (ultima || []).forEach((t) => (t.materiais || []).forEach((m) => {
      if (m.status !== 'solicitado' || m.origem_local || m.origem_orcim) return;
      if (prefs.grupo && PedidoUI.grupoDe(m) !== prefs.grupo) return;
      itens.push({ t, m });
    }));
    if (!itens.length) { toast('Nenhum item esperando cotação no que está na tela.', 'info'); return; }
    const limpa = (v) => String(v || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
    const tipoDe = (m) => ({ etq: 'Equipamento', sem: 'Periférico', cons: 'Consumível' })[PedidoUI.grupoDe(m)] || '';
    const hoje = new Date().toLocaleDateString('pt-BR');
    const linhasTab = itens.map(({ t, m }, i) => `| ${i + 1} | ${m.quantity} ${limpa(m.unit || 'un')} | ${limpa(m.name)} | ${tipoDe(m)} | ${limpa([m.detalhe, m.sugestao].filter(Boolean).join(' · ')) || '—'} | ${limpa(t.location_name) || '—'} | ${String(t.number || t.id).replace(/^#?/, '#')} |`);
    const jaTem = itens.filter(({ m }) => Array.isArray(m.cotacoes) && m.cotacoes.length).map(({ m }) => `- ${limpa(m.name)}: ${m.cotacoes.map((c) => [limpa(c.loja), limpa(c.modelo), c.preco != null ? invMoeda(c.preco) : '', c.link || ''].filter(Boolean).join(' · ')).join(' | ')}`);
    const texto = [
      `Preciso de cotações em lojas do Brasil para os itens abaixo (lista de ${hoje}).`,
      'Para cada item, procure em sites diferentes (por exemplo KaBuM!, Amazon, Mercado Livre, Magazine Luiza, Pichau, Terabyte e Kalunga) e me devolva uma tabela com: número do item, loja, modelo encontrado, preço por unidade, frete (se aparecer) e o link da página.',
      'Prefira produtos novos, com nota fiscal e de vendedores com boa reputação. Se a descrição do item for vaga, sugira um modelo comum para uso em escritório e diga qual escolheu.',
      '',
      '| # | Qtd | Item | Tipo | Detalhes | Local de entrega | Chamado |',
      '|---|---|---|---|---|---|---|',
      ...linhasTab,
      ...(jaTem.length ? ['', 'Cotações que já temos (para comparar):', ...jaTem] : []),
    ].join('\n');
    const md = document.createElement('div'); md.className = 'modal fade'; md.tabIndex = -1;
    md.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title"><i class="bi bi-clipboard-data" aria-hidden="true"></i> Lista para cotar <small class="text-muted">${itens.length} ${itens.length === 1 ? 'item' : 'itens'}</small></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body"><p class="small text-muted mb-2">Os itens em <b>Pedido</b> do que está na tela, com um pedido pronto. Copie e cole num assistente (ChatGPT e parecidos) para ele procurar preços em várias lojas. Não vai nome nem contato de ninguém.</p>
        <textarea class="form-control pd-lista-cotar-tx" rows="14" readonly aria-label="Texto da lista para cotar">${esc(texto)}</textarea></div>
      <div class="modal-footer"><button type="button" class="btn btn-sm btn-outline-secondary" data-baixar><i class="bi bi-download" aria-hidden="true"></i> Baixar .txt</button><button type="button" class="btn btn-sm btn-primary" data-copiar><i class="bi bi-clipboard" aria-hidden="true"></i> Copiar</button></div>
    </div></div>`;
    document.body.appendChild(md);
    const bm = new bootstrap.Modal(md); md.addEventListener('hidden.bs.modal', () => md.remove());
    md.querySelector('[data-copiar]').addEventListener('click', async () => {
      const tx = md.querySelector('textarea');
      try { await navigator.clipboard.writeText(texto); } catch { tx.select(); document.execCommand('copy'); }
      toast('Copiado. Cole no assistente.', 'success');
    });
    md.querySelector('[data-baixar]').addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob(['\ufeff' + texto], { type: 'text/plain;charset=utf-8' })); const a = document.createElement('a');
      a.href = url; a.download = `itens-para-cotar-${new Date().toISOString().slice(0, 10)}.txt`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
    bm.show();
  });
  // (18/12/2026) Cotações em PDF: os itens em Pedido do que está na tela, separados por local; cada item com as suas cotações
  //   (loja, modelo, preço da unidade, total e o link) e a mais barata em verde; o total de cada local soma a mais barata
  //   de cada item. Vai pela impressão do navegador (Salvar como PDF): os links continuam clicáveis no PDF.
  el.querySelector('#pd-cotacoes-pdf')?.addEventListener('click', () => {
    const itens = [];
    (ultima || []).forEach((t) => (t.materiais || []).forEach((m) => {
      if (m.status !== 'solicitado' || m.origem_local || m.origem_orcim) return;
      if (prefs.grupo && PedidoUI.grupoDe(m) !== prefs.grupo) return;
      itens.push({ t, m });
    }));
    if (!itens.length) { toast('Nenhum item em Pedido no que está na tela.', 'info'); return; }
    const reais = (v) => (v === null || v === undefined || v === '' ? '—' : invMoeda(Number(v)));
    const totalCot = (c, qtd) => (Array.isArray(c.precos_un) && c.precos_un.length ? c.precos_un.reduce((s, v) => s + Number(v || 0), 0) : (c.preco != null ? Number(c.preco) * qtd : null));
    const dominio = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };
    const porLocal = new Map();
    itens.forEach((x) => { const k = x.t.location_name || 'Sem local'; if (!porLocal.has(k)) porLocal.set(k, []); porLocal.get(k).push(x); });
    const locais = [...porLocal.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    let totalGeral = 0; let semCotacao = 0; let nItens = 0;
    const blocos = locais.map((loc) => {
      let totalLocal = 0;
      const linhas = porLocal.get(loc).sort((a, b) => Number(a.t.id) - Number(b.t.id)).map(({ t, m }) => {
        nItens += 1;
        const qtd = Number(m.quantity || 1);
        const cots = (Array.isArray(m.cotacoes) ? m.cotacoes : []).filter((c) => c && (c.loja || c.modelo || c.preco != null || c.link));
        const comPreco = cots.filter((c) => totalCot(c, qtd) !== null);
        const barata = comPreco.length ? comPreco.reduce((a, b) => (totalCot(b, qtd) < totalCot(a, qtd) ? b : a)) : null;
        if (barata) totalLocal += totalCot(barata, qtd); else semCotacao += 1;
        const cab = `<td class="cp-cham" rowspan="${Math.max(1, cots.length)}">#${esc(String(t.number || t.id).replace(/^#/, ''))}</td>
          <td class="cp-item" rowspan="${Math.max(1, cots.length)}"><b>${esc(m.name)}</b>${m.detalhe ? `<small>${esc(m.detalhe)}</small>` : ''}</td>
          <td class="cp-num" rowspan="${Math.max(1, cots.length)}">${qtd} ${esc(m.unit || 'un')}</td>`;
        if (!cots.length) return `<tr class="cp-sem">${cab}<td colspan="5"><i>sem cotação ainda</i></td></tr>`;
        return cots.map((c, i) => {
          const tot = totalCot(c, qtd);
          const eBarata = c === barata;
          return `<tr class="${eBarata ? 'cp-barata' : ''} ${i === cots.length - 1 ? 'cp-fim' : ''}">${i === 0 ? cab : ''}
            <td>${esc(c.loja || '—')}${eBarata ? ' <span class="cp-selo">mais barata</span>' : ''}${c.escolhida ? ' <span class="cp-esc">escolhida</span>' : ''}</td>
            <td>${esc(c.modelo || '')}</td>
            <td class="cp-num">${Array.isArray(c.precos_un) && c.precos_un.length ? `${c.precos_un.length} preços` : reais(c.preco)}</td>
            <td class="cp-num"><b>${reais(tot)}</b></td>
            <td class="cp-link">${c.link ? `<a href="${esc(c.link)}">${esc(dominio(c.link))}</a>` : '—'}</td></tr>`;
        }).join('');
      }).join('');
      totalGeral += totalLocal;
      return `<section class="cp-local"><h2><span>${esc(loc)}</span><small>${porLocal.get(loc).length} ${porLocal.get(loc).length === 1 ? 'item' : 'itens'} · pela mais barata: <b>${invMoeda(totalLocal)}</b></small></h2>
        <table class="cp-tab"><thead><tr><th>Chamado</th><th>Item</th><th class="cp-num">Qtd</th><th>Loja</th><th>Modelo</th><th class="cp-num">Preço un.</th><th class="cp-num">Total</th><th>Link</th></tr></thead>
        <tbody>${linhas}</tbody></table></section>`;
    }).join('');
    const agora = new Date();
    const doc = `<div class="cp-doc">
      <header class="cp-cab"><div><h1>Cotações para compra</h1>
        <div class="cp-sub">${nItens} ${nItens === 1 ? 'item' : 'itens'} em Pedido · ${locais.length} ${locais.length === 1 ? 'local' : 'locais'}${semCotacao ? ` · ${semCotacao} ainda sem cotação` : ''}</div></div>
        <div class="cp-tot">Total pela mais barata<b>${invMoeda(totalGeral)}</b><small>Gerado em ${agora.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} por ${esc((API.user || {}).name || '')}</small></div></header>
      <p class="cp-leg"><span class="cp-leg-verde"></span> Em verde, a loja mais barata de cada item (pelo total). "Escolhida" é a cotação marcada na Central. Clique no link para abrir a página da loja.</p>
      ${blocos}</div>`;
    const caixa = document.createElement('div'); caixa.id = 'rl-print'; caixa.innerHTML = doc;
    document.body.appendChild(caixa); document.body.classList.add('imprimindo-relatorio', 'imprimindo-cotacoes');
    const tituloAntes = document.title;
    document.title = `Cotacoes por local ${agora.toISOString().slice(0, 10)}`;
    const limpar = () => { document.body.classList.remove('imprimindo-relatorio', 'imprimindo-cotacoes'); caixa.remove(); document.title = tituloAntes; window.removeEventListener('afterprint', limpar); };
    window.addEventListener('afterprint', limpar);
    setTimeout(() => { window.print(); setTimeout(() => { if (document.getElementById('rl-print')) limpar(); }, 1500); }, 150);
  });
  async function carregar() {
    el.querySelectorAll('[data-sit]').forEach((b) => b.classList.toggle('active', b.dataset.sit === prefs.situacao));
    const p = new URLSearchParams({ situacao: prefs.situacao });
    if (prefs.posto) p.set('location_id', prefs.posto);
    const q = el.querySelector('#pd-q').value.trim(); if (q) p.set('q', q);
    const box = el.querySelector('#pd-lista');
    let lista;
    try { lista = await API.get(`/pedidos?${p}`); } catch (e) { box.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    ultima = lista;
    desenhar();
  }
  function desenhar() {
    const lista = ultima || [];
    const box = el.querySelector('#pd-lista');
    const conta = {}; const contaG = {}; let valor = 0; let semPreco = 0;
    lista.forEach((t) => (t.materiais || []).forEach((m) => {
      conta[m.status] = (conta[m.status] || 0) + 1;
      if (!['entregue', 'cancelado'].includes(m.status)) contaG[PedidoUI.grupoDe(m)] = (contaG[PedidoUI.grupoDe(m)] || 0) + 1;
      if (m.price !== undefined && m.price !== null && m.status !== 'cancelado') valor += Number(m.price) * Number(m.quantity || 1);
      else if (vePreco && !['cancelado', 'entregue'].includes(m.status) && !m.origem_local && !m.origem_orcim) semPreco += 1;
    }));
    if (prefs.etapa && !conta[prefs.etapa]) prefs.etapa = '';
    if (prefs.semPreco && !semPreco) prefs.semPreco = false;
    el.querySelector('#pd-resumo').classList.toggle('filtrando', !!prefs.etapa);
    // as etapas e as cores viram filtro: clicar mostra só aquilo (clicar de novo tira)
    const GRUPOS = [['etq', 'Equipamentos'], ['sem', 'Periféricos'], ['cons', 'Consumíveis']];
    const CURTO = { solicitado: 'Pedido', comprado: 'Comprado', chegou: 'Separado', rota: 'A caminho', entregue: 'Entregue', cancelado: 'Cancelado' };
    el.querySelector('#pd-resumo').innerHTML = Object.keys(PEDIDO_STATUS).filter((k) => conta[k]).map((k) => `<button type="button" class="pd-fil ${prefs.etapa === k ? 'on' : ''}" data-etapa="${k}" aria-pressed="${prefs.etapa === k}" title="Mostrar só os itens em &quot;${esc(PEDIDO_STATUS[k][0])}&quot;"><span class="pd-tag pd-${k}"><i class="bi ${PEDIDO_STATUS[k][1]}"></i>${CURTO[k] || esc(PEDIDO_STATUS[k][0])}</span> <b>${conta[k]}</b></button>`).join('')
      + `<span class="it-legenda pd-leg" role="group" aria-label="Filtrar pelo tipo">${GRUPOS.map(([k, n]) => `<button type="button" class="lg-${k} ${prefs.grupo === k ? 'on' : ''}" data-grupo="${k}" aria-pressed="${prefs.grupo === k}" title="Mostrar só ${n.toLowerCase()}"><i></i>${n}${contaG[k] ? ` <b>${contaG[k]}</b>` : ''}</button>`).join('')}</span>`
      + (semPreco ? `<button type="button" class="pd-fil pd-fil-preco ${prefs.semPreco ? 'on' : ''}" data-sem-preco aria-pressed="${prefs.semPreco}" title="Itens que ainda não têm preço"><i class="bi bi-currency-dollar"></i> Sem preço <b>${semPreco}</b></button>` : '')
      + (prefs.etapa || prefs.grupo || prefs.semPreco ? '<button type="button" class="btn btn-sm btn-link pd-limpar" data-limpar><i class="bi bi-x-lg"></i> Tirar filtro</button>' : '')
      + (vePreco && valor ? `<span class="ms-auto small">Total: <b>${invMoeda(valor)}</b></span>` : '<span class="ms-auto"></span>')
      + '<button type="button" class="btn btn-sm btn-link pd-todos" data-abrir-todos="abrir" hidden></button>';
    if (!lista.length) {
      box.innerHTML = emptyState(prefs.situacao === 'pendentes' ? 'Nada para entregar' : 'Nenhum pedido', 'Os pedidos de material abertos nos chamados aparecem aqui.', 'bi-cart-check');
      return;
    }
    const passa = (m) => (!prefs.etapa || (m.status || 'solicitado') === prefs.etapa) && (!prefs.grupo || PedidoUI.grupoDe(m) === prefs.grupo)
      && (!prefs.semPreco || ((m.price === undefined || m.price === null) && !['cancelado', 'entregue'].includes(m.status) && !m.origem_local && !m.origem_orcim));
    const FEITO = ['entregue', 'cancelado'];
    // mais urgentes primeiro: operação parada, depois atrasados ("precisa até" passou), depois o prazo mais perto;
    //   pedidos já todos entregues vão para o fim
    const hoje = new Date().toLocaleDateString('sv-SE');
    const dia = (t) => (t.needed_by ? String(t.needed_by).slice(0, 10) : '');
    const atrasado = (t) => !!dia(t) && dia(t) < hoje && (t.materiais || []).some((m) => !FEITO.includes(m.status));
    const falta = (t) => (t.materiais || []).some((m) => !FEITO.includes(m.status));
    const ordem = lista.slice().sort((a, b) => Number(falta(b)) - Number(falta(a))
      || Number(Number(b.priority) === 4) - Number(Number(a.priority) === 4)
      || Number(atrasado(b)) - Number(atrasado(a))
      || (dia(a) || '9999').localeCompare(dia(b) || '9999')
      || new Date(a.created_at) - new Date(b.created_at));
    // acordeão: cada chamado é uma linha (local, quem pediu, os itens resumidos, as etapas em bolinhas e os alertas);
    //   abre para mostrar os itens. Com filtro ou busca, abre todos.
    const filtrando = !!(prefs.etapa || prefs.grupo || prefs.semPreco || el.querySelector('#pd-q').value.trim());
    const cards = ordem.map((t) => {
      const ms = (t.materiais || []).filter(passa);
      if (!ms.length) return '';
      const locaisDaEmpresa = locais.filter((l) => String(l.entity_id) === String(t.entity_id));
      const linha = (m) => PedidoUI.linhaItem(t, m, { podeMudar, vePreco, locais: locaisDaEmpresa, compacto: true });
      // entregues e cancelados ficam recolhidos no fim do pedido (a não ser que o filtro seja por essa etapa)
      const recolher = !FEITO.includes(prefs.etapa);
      const abertosM = recolher ? ms.filter((m) => !FEITO.includes(m.status)) : ms;
      const feitos = recolher ? ms.filter((m) => FEITO.includes(m.status)) : [];
      const nEnt = feitos.filter((m) => m.status === 'entregue').length; const nCan = feitos.length - nEnt;
      const parada = Number(t.priority) === 4 && falta(t);
      const ddmm = dia(t) ? dia(t).split('-').reverse().join('/') : '';
      const todosM = t.materiais || [];
      const entregues = todosM.filter((m) => m.status === 'entregue').length;
      const validos = todosM.filter((m) => m.status !== 'cancelado').length;
      const nomes = ms.map((m) => `${m.name}${Number(m.quantity) > 1 ? ` ×${m.quantity}` : ''}`).join(' · ');
      const bolinhas = todosM.slice(0, 10).map((m) => `<i class="pd-dot pd-${esc(m.status || 'solicitado')}" title="${esc(`${m.name}: ${(PEDIDO_STATUS[m.status || 'solicitado'] || [m.status])[0]}`)}"></i>`).join('')
        + (todosM.length > 10 ? `<small>+${todosM.length - 10}</small>` : '');
      const aberto = filtrando || abertos.has(String(t.id)) || ordem.length === 1;
      return `
      <details class="pd-acc ${parada ? 'pd-parada' : ''} ${atrasado(t) ? 'pd-atrasado' : ''}" data-tid="${t.id}" ${aberto ? 'open' : ''}>
        <summary class="pd-acc-cab">
          <i class="bi bi-chevron-right pd-acc-seta" aria-hidden="true"></i>
          <a class="pd-num" href="#/tickets/${t.id}" title="Abrir o chamado">${ingresso(t.number)}</a>
          <span class="pd-acc-tx"><b><i class="bi bi-geo-alt-fill"></i> ${esc(t.location_name || 'sem local')}</b>
            <small>${esc(t.requester_name || '—')} · ${esc(fmt.timeAgo(t.created_at))}${ddmm && !atrasado(t) ? ` · precisa até ${esc(ddmm.slice(0, 5))}` : ''}</small></span>
          <span class="pd-acc-itens" title="${esc(nomes)}">${esc(nomes)}</span>
          <span class="pd-acc-prog" title="${entregues} de ${validos} entregue${validos === 1 ? '' : 's'}">${bolinhas}<b>${entregues}/${validos}</b></span>
          <span class="pd-acc-alerta">${parada ? '<span class="tg tg-red" title="Chamado de operação parada"><i class="bi bi-fire ur-fogo-brilha"></i> Parada</span>' : ''}${atrasado(t) ? `<span class="tg tg-red" title="Quem pediu precisava até ${esc(ddmm)}"><i class="bi bi-alarm"></i> ${esc(ddmm.slice(0, 5))}</span>` : ''}</span>
        </summary>
        <div class="pd-itens">${abertosM.map(linha).join('')}
          ${feitos.length ? `<details class="pd-feitos"><summary><i class="bi bi-check2-circle"></i> ${[nEnt ? `${nEnt} entregue${nEnt > 1 ? 's' : ''}` : '', nCan ? `${nCan} cancelado${nCan > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</summary>${feitos.map(linha).join('')}</details>` : ''}</div>
      </details>`;
    }).join('');
    const nCards = (cards.match(/class="pd-acc /g) || []).length;
    const todosAbertos = filtrando || (nCards > 0 && ordem.every((t) => abertos.has(String(t.id)) || !(t.materiais || []).some(passa)));
    const botaoTodos = el.querySelector('[data-abrir-todos]');
    if (botaoTodos) { botaoTodos.hidden = filtrando || nCards < 2; botaoTodos.innerHTML = todosAbertos ? '<i class="bi bi-arrows-collapse"></i> Fechar todos' : '<i class="bi bi-arrows-expand"></i> Abrir todos'; botaoTodos.dataset.abrirTodos = todosAbertos ? 'fechar' : 'abrir'; }
    box.innerHTML = cards || emptyState('Nada com esse filtro', 'Clique de novo na etapa ou na cor para tirar o filtro.', 'bi-funnel');
    PedidoUI.ligar(box, carregar);
  }
  el.querySelectorAll('[data-sit]').forEach((b) => b.addEventListener('click', () => { prefs.situacao = b.dataset.sit; salvar(); carregar(); }));
  // filtros de etapa e de tipo (as etiquetas e a legenda em cima da lista)
  el.querySelector('#pd-resumo').addEventListener('click', (e) => {
    const et = e.target.closest('[data-etapa]'); const gr = e.target.closest('[data-grupo]');
    if (et) prefs.etapa = prefs.etapa === et.dataset.etapa ? '' : et.dataset.etapa;
    else if (gr) prefs.grupo = prefs.grupo === gr.dataset.grupo ? '' : gr.dataset.grupo;
    else if (e.target.closest('[data-sem-preco]')) prefs.semPreco = !prefs.semPreco;
    else if (e.target.closest('[data-limpar]')) { prefs.etapa = ''; prefs.grupo = ''; prefs.semPreco = false; }
    else if (e.target.closest('[data-abrir-todos]')) {
      if (e.target.closest('[data-abrir-todos]').dataset.abrirTodos === 'abrir') (ultima || []).forEach((t) => abertos.add(String(t.id))); else abertos.clear();
      guardarAbertos();
    } else return;
    salvar(); desenhar();
  });
  el.querySelector('#pd-lista').addEventListener('click', (e) => {
    const s = e.target.closest('summary.pd-acc-cab');
    if (!s || e.target.closest('a')) return;
    const d = s.parentElement;
    if (d.open) abertos.delete(d.dataset.tid); else abertos.add(d.dataset.tid);
    guardarAbertos();
    setTimeout(() => {
      const b = el.querySelector('[data-abrir-todos]');
      if (!b || b.hidden) return;
      const todos = [...el.querySelectorAll('#pd-lista .pd-acc')].every((x) => x.open);
      b.dataset.abrirTodos = todos ? 'fechar' : 'abrir';
      b.innerHTML = todos ? '<i class="bi bi-arrows-collapse"></i> Fechar todos' : '<i class="bi bi-arrows-expand"></i> Abrir todos';
    }, 0);
  });
  selPosto.addEventListener('change', () => { prefs.posto = selPosto.value; salvar(); carregar(); });
  let espera = null;
  el.querySelector('#pd-q').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(carregar, 300); });
  carregar();
};

// ---------------------------------------------------------------
// Views.meusPedidos — Meus pedidos: os materiais que eu pedi e onde cada um está
//   Pedido -> A caminho (comprado) -> Chegou -> Entregue (ou Cancelado)
//   O sininho marca os pedidos que mudaram desde a última vez que vi.
// ---------------------------------------------------------------
Views.meusPedidos = async function meusPedidos(el) {
  const ETAPAS = [
    ['solicitado', 'Pedido', 'bi-hourglass-split'],
    ['comprado', 'Comprado · a caminho da ORCIM', 'bi-truck'],
    ['chegou', 'Separado para rota', 'bi-bag-check'],
    ['rota', 'A caminho do local', 'bi-signpost-split'],
    ['entregue', 'Entregue', 'bi-check2-circle'],
  ];
  const FRASE = {
    solicitado: 'Pedido recebido pela TI.',
    cotacao: 'A TI está cotando o item (procurando o melhor orçamento).',
    comprado: 'Comprado: está a caminho da ORCIM.',
    chegou: 'Recebido na ORCIM: vai na próxima rota para o seu local.',
    rota: 'Saiu para entrega no seu local. Confirme quando receber.',
    entregue: 'Entregue.',
    cancelado: 'Este item foi cancelado.',
  };
  const hoje = () => new Date().toLocaleDateString('sv-SE');
  const diaCurto = (v) => { const d = new Date(v); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const horaCurta = (v) => { const d = new Date(v); return isNaN(d) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  // "Entrega prevista para hoje / amanhã / sex, 28/11" (e "atrasada" se já passou)
  const previsto = (d) => {
    if (!d) return '';
    const dia = String(d).slice(0, 10);
    const amanha = new Date(Date.now() + 86400000).toLocaleDateString('sv-SE');
    const txt = dia === hoje() ? 'hoje' : dia === amanha ? 'amanhã'
      : new Date(`${dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
    return `<span class="mp-prev ${dia < hoje() ? 'atraso' : dia === hoje() ? 'hoje' : ''}"><i class="bi bi-calendar-event"></i> Entrega prevista para <b>${txt}</b>${dia < hoje() ? ' (atrasada)' : ''}</span>`;
  };
  let filtro = 'andamento';
  try { filtro = localStorage.getItem('meus_pedidos_filtro') || 'andamento'; } catch { /* padrão */ }
  // duas abas: pedidos de entrega (material) e pedidos de manutenção (item que a TI busca, conserta e devolve)
  let aba = 'entregas';
  try { aba = localStorage.getItem('meus_pedidos_aba') || 'entregas'; } catch { /* padrão */ }
  if (/aba=manut/.test(location.hash)) aba = 'manutencoes'; else if (/aba=entrega/.test(location.hash)) aba = 'entregas';
  // (21/12/2026) Meus pedidos e Pedidos de manutenção são itens separados no menu: o que veio no endereço manda
  const abaNoEndereco = /aba=(manut|entrega)/.test(location.hash);
  if (!Inv.ligado()) aba = 'entregas'; // (22/12/2026) inventário desligado: não há pedidos de manutenção
  el.innerHTML = `
    <div class="mp-abas" role="tablist" aria-label="Tipo de pedido" hidden><!-- (21/12/2026) os dois são itens do menu: as abas ficam escondidas -->
      <button type="button" role="tab" data-aba="entregas"><i class="bi bi-box-seam"></i><span>Pedidos de entrega</span><span class="mp-aba-n" data-n="entregas"></span></button>
      <button type="button" role="tab" data-aba="manutencoes"><i class="bi bi-tools"></i><span>Pedidos de manutenção</span><span class="mp-aba-n" data-n="manutencoes"></span></button>
    </div>
    <div class="mp-topo">
      <div class="seg" role="group" aria-label="Mostrar">
        <button type="button" data-f="andamento">Em andamento</button>
        <button type="button" data-f="todos">Todos</button>
      </div>
      <button type="button" class="btn btn-sm btn-outline-secondary d-none" id="mp-vistos"><i class="bi bi-check2-all"></i> Marcar tudo como visto</button>
      <a class="btn btn-sm btn-primary ms-auto" id="mp-pedir" href="#/new"><i class="bi bi-plus-lg"></i> Pedir material</a>
    </div>
    <div id="mp-corpo">${spinner()}</div>`;

  // linha do tempo com a data embaixo de cada etapa (a de "Pedido" é quando o chamado foi aberto)
  const linhaTempo = (p, m) => {
    if (m.status === 'cancelado') return `<div class="mp-cancel"><i class="bi bi-x-circle"></i> Cancelado${m.status_at ? ` em ${diaCurto(m.status_at)}` : ''}</div>`;
    // (14/12/2026) as mesmas etapas da tela Pedidos da ORCIM (Em cotação, Comprado, Recebido na ORCIM...)
    const passos = EtapasPedido.passos(m);
    const atual = EtapasPedido.atual(m, passos);
    const quando = (k, i) => {
      const v = EtapasPedido.quando(m, k, p.created_at);
      if (v) return `<em title="${esc(fmt.dateTime(v))}">${diaCurto(v)} · ${horaCurta(v)}</em>`;
      if (i < atual) return '<em class="pulou">—</em>';
      if (k === 'entregue' && m.previsao) return `<em class="prev">prev. ${diaCurto(`${String(m.previsao).slice(0, 10)}T12:00:00`)}</em>`;
      return '<em></em>';
    };
    const van = EtapasPedido.carro(passos, atual);
    return `<ol class="mp-tempo${van ? ' tem-carro' : ''}" style="--n:${passos.length};--p:${(atual / (passos.length - 1)) * 100}%">${van}${passos.map(([k, nome, ic], i) => `
      <li class="${i < atual ? 'feito' : i === atual ? 'agora' : ''}"><span class="mp-bola"><i class="bi ${ic}"></i></span><small>${nome}</small>${quando(k, i)}</li>`).join('')}</ol>`;
  };

  let lista = [];
  let manuts = [];
  const novoManut = (m) => !!(m.ticket_id && window.pedidoTemNovidade?.(m.ticket_id));
  function pintarAbas() {
    el.querySelectorAll('[data-aba]').forEach((b) => { const on = b.dataset.aba === aba; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    const andE = lista.filter((p) => (p.materiais || []).some((m) => !['entregue', 'cancelado'].includes(m.status || 'solicitado'))).length;
    const andM = manuts.filter((m) => !MANUT_FIM.includes(m.status)).length;
    const conta = (k, qtd, sino) => {
      const alvo = el.querySelector(`[data-n="${k}"]`); if (!alvo) return;
      alvo.innerHTML = `${qtd ? `<b title="${qtd} em andamento">${qtd}</b>` : ''}${sino ? '<span class="knovo" title="Teve novidade"><i class="bi bi-bell-fill"></i></span>' : ''}`;
    };
    conta('entregas', andE, lista.some((p) => window.pedidoTemNovidade?.(p.id)));
    conta('manutencoes', andM, manuts.some(novoManut));
    const pedir = el.querySelector('#mp-pedir');
    pedir.href = aba === 'manutencoes' ? '#/new?manutencao=1' : '#/new';
    pedir.innerHTML = aba === 'manutencoes' ? '<i class="bi bi-tools"></i> Pedir manutenção' : '<i class="bi bi-plus-lg"></i> Pedir material';
  }
  function desenharManut() {
    const corpo = el.querySelector('#mp-corpo');
    const ver = manuts.filter((m) => filtro === 'todos' || !MANUT_FIM.includes(m.status) || novoManut(m));
    if (!ver.length) {
      corpo.innerHTML = emptyState(manuts.length ? 'Nenhuma manutenção em andamento' : 'Você ainda não pediu manutenção',
        manuts.length ? 'Todas já terminaram. Veja em "Todos".' : 'A TI busca o equipamento, conserta e devolve.', 'bi-tools', manuts.length ? null : { href: '#/new?manutencao=1', label: 'Pedir manutenção', icon: 'bi-tools' });
      return;
    }
    corpo.innerHTML = ver.map((m) => `<div class="card panel-card mp-card ${novoManut(m) ? 'novo' : ''}" data-id="${m.ticket_id || ''}">
        <div class="mp-cab">
          <span class="knovo ${novoManut(m) ? '' : 'd-none'}" data-pd-novidade="${m.ticket_id || ''}" title="Mudou desde a última vez que você viu"><i class="bi bi-bell-fill"></i></span>
          ${m.ticket_id ? `<a class="mp-tit" href="#/tickets/${m.ticket_id}">${ingresso(m.ticket_id)} ${esc(m.ticket_title || m.name)}</a>` : `<b class="mp-tit">${esc(m.name)}</b>`}
          <span class="mp-meta">${m.location_name ? `<i class="bi bi-geo-alt"></i> ${esc(m.location_name)} · ` : ''}pedido em ${fmt.date(m.created_at)}${m.assigned_name ? ` · com ${esc(m.assigned_name)}` : ''}</span>
          <span class="ms-auto">${manutTag(m.status)}</span>
        </div>
        <div class="mp-itens">${ManutUI.item(m)}</div>
      </div>`).join('');
  }
  function desenhar() {
    el.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('active', b.dataset.f === filtro));
    pintarAbas();
    el.querySelector('#mp-vistos').classList.toggle('d-none', !lista.some((p) => window.pedidoTemNovidade?.(p.id)) && !manuts.some(novoManut));
    if (aba === 'manutencoes') { desenharManut(); return; }
    const corpo = el.querySelector('#mp-corpo');
    const andamento = (p) => (p.materiais || []).some((m) => !['entregue', 'cancelado'].includes(m.status || 'solicitado'));
    const ver = lista.filter((p) => filtro === 'todos' || andamento(p) || window.pedidoTemNovidade?.(p.id));

    if (!ver.length) {
      corpo.innerHTML = emptyState(lista.length ? 'Nenhum pedido em andamento' : 'Você ainda não pediu material',
        lista.length ? 'Todos os seus pedidos já foram entregues. Veja em "Todos".' : 'Peça mouse, teclado, cabo, toner e o que mais precisar.', 'bi-bag', lista.length ? null : { href: '#/new?material=1', label: 'Pedir material', icon: 'bi-bag-plus' });
      return;
    }
    corpo.innerHTML = ver.map((p) => {
      const ms = p.materiais || [];
      const entregues = ms.filter((m) => m.status === 'entregue').length;
      const aCaminho = ms.filter((m) => m.status === 'rota').length;
      const ativos = ms.filter((m) => m.status !== 'cancelado').length;
      return `<div class="card panel-card mp-card ${window.pedidoTemNovidade?.(p.id) ? 'novo' : ''}" data-id="${p.id}">
        <div class="mp-cab">
          <span class="knovo ${window.pedidoTemNovidade?.(p.id) ? '' : 'd-none'}" data-pd-novidade="${p.id}" title="Mudou desde a última vez que você viu"><i class="bi bi-bell-fill"></i></span>
          <a class="mp-tit" href="#/tickets/${p.id}">${ingresso(p.number)} ${esc(p.title)}</a>
          <span class="mp-meta">${p.location_name ? `<i class="bi bi-geo-alt"></i> ${esc(p.location_name)} · ` : ''}pedido em ${fmt.date(p.created_at)}${p.assigned_name ? ` · com ${esc(p.assigned_name)}` : ''}</span>
          ${aCaminho ? `<span class="mp-conta rota"><i class="bi bi-signpost-split"></i> ${aCaminho} a caminho</span>` : ''}
          <span class="mp-conta ${ativos && entregues === ativos ? 'ok' : ''} ${aCaminho ? 'ms-0' : ''}">${entregues}/${ativos} entregue(s)</span>
        </div>
        <div class="mp-itens">${ms.map((m) => `
          <div class="mp-item">
            <div class="mp-item-tx">${Item.titulo({ name: m.name, tipo: m.tipo, type: m.asset_type || 'PERIPHERAL', pedido_status: m.status, location_id: m.location_id || p.location_id, location_name: m.location_name }, { estado: false, etiqueta: false, local: false, link: false, depois: ` <span class="tg tg-teal align-self-start">${m.quantity} ${esc(m.unit || 'un')}</span>${matDetalhe(m)}` })}
              <small class="text-muted d-block">${esc(m.origem_local && m.status === 'entregue' && Inv.ligado() ? `Tinha no Estoque de T.I. do ${m.location_name || 'seu local'}: pegue lá.` : FRASE[(m.status || 'solicitado') === 'solicitado' && m.em_cotacao ? 'cotacao' : m.status || 'solicitado'] || '')}${m.status_at && m.status && m.status !== 'solicitado' ? ` · ${fmt.timeAgo(m.status_at)}` : ''}${m.para_nome ? ` · para ${esc(m.para_nome)}` : ''}</small>
              ${!['entregue', 'cancelado'].includes(m.status) ? previsto(m.previsao) : ''}
              ${m.status === 'rota' ? `<button type="button" class="btn btn-sm btn-success mp-recebi" data-t="${p.id}" data-m="${m.id}"><i class="bi bi-check2-circle"></i> Recebi</button>` : ''}</div>
            ${linhaTempo(p, m)}
          </div>`).join('')}</div>
      </div>`;
    }).join('');
  }

  async function carregar() {
    try {
      [lista, manuts] = await Promise.all([API.get('/pedidos/meus'), Inv.ligado() ? API.get('/manutencoes/minhas').then((r) => r.itens || []).catch(() => []) : []]);
    } catch (e) { el.querySelector('#mp-corpo').innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    // na primeira vez: se só a manutenção teve novidade, já abre nela
    if (!primeiraCarga) {
      primeiraCarga = true;
      if (!abaNoEndereco && manuts.some(novoManut) && !lista.some((p) => window.pedidoTemNovidade?.(p.id))) aba = 'manutencoes';
      // o endereço diz a aba aberta, para o item certo do menu ficar aceso
      try {
        history.replaceState(null, '', `#/meus-pedidos?aba=${aba === 'manutencoes' ? 'manutencoes' : 'entrega'}`);
        if (typeof activeNav === 'function') activeNav();
        // o título e a descrição do alto seguem o que está aberto (Meus pedidos ou Pedidos de manutenção)
        if (typeof pageTitleFromPath === 'function') { const tt = document.getElementById('page-title'); if (tt) tt.textContent = pageTitleFromPath(); }
        if (typeof pageDescFromPath === 'function') { const ds = document.getElementById('page-desc') || document.querySelector('.page-desc'); if (ds) ds.textContent = pageDescFromPath(); }
      } catch { /* sem histórico */ }
    }
    desenhar();
  }
  let primeiraCarga = false;
  el.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => {
    aba = b.dataset.aba; try { localStorage.setItem('meus_pedidos_aba', aba); } catch { /* sem armazenamento */ }
    // (09/12/2026) o endereço acompanha a aba: no menu acende Pedidos de entrega ou Pedidos de manutenção
    try { history.replaceState(null, '', `#/meus-pedidos?aba=${aba === 'manutencoes' ? 'manutencoes' : 'entrega'}`); if (typeof activeNav === 'function') activeNav(); } catch { /* sem histórico */ }
    desenhar();
  }));
  el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => {
    filtro = b.dataset.f; try { localStorage.setItem('meus_pedidos_filtro', filtro); } catch { /* sem armazenamento */ }
    desenhar();
  }));
  // abrir o chamado do pedido marca a novidade como vista
  el.querySelector('#mp-corpo').addEventListener('click', (e) => {
    const a = e.target.closest('.mp-tit');
    if (a) API.post('/notifications/read', { pedidos: true, ticket_id: a.closest('.mp-card').dataset.id }).then(() => window.recarregarSino && window.recarregarSino()).catch(() => {});
  });
  // quem pediu confirma que recebeu
  el.querySelector('#mp-corpo').addEventListener('click', async (e) => {
    const b = e.target.closest('.mp-recebi');
    if (!b) return;
    const nome = b.closest('.mp-item').querySelector('.mp-item-tx b').textContent;
    const ok = await confirmDialog({ title: 'Confirmar que recebeu', body: `Você confirma que recebeu "${nome}"? A TI é avisada${Inv.ligado() ? ' e o item entra no inventário do seu local' : ''}.`, confirmText: 'Recebi' });
    if (!ok) return;
    b.disabled = true;
    try {
      await API.post(`/tickets/${b.dataset.t}/materials/${b.dataset.m}/confirmar`, {});
      toast('Entrega confirmada. Obrigado!', 'success');
      carregar();
    } catch (err) { b.disabled = false; showError(err); }
  });
  el.querySelector('#mp-vistos').addEventListener('click', async () => {
    try { await API.post('/notifications/read', { pedidos: true }); if (window.recarregarSino) await window.recarregarSino(); desenhar(); } catch (e) { showError(e); }
  });
  // chegou aviso novo: atualiza a lista
  const aoMudar = () => { if (!document.body.contains(el.querySelector('#mp-corpo'))) { document.removeEventListener('novidades-pedidos', aoMudar); return; } carregar(); };
  document.addEventListener('novidades-pedidos', aoMudar);
  carregar();
};
