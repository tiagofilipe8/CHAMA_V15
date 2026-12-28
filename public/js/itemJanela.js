// ---------------------------------------------------------------
// Janela do item: a mesma em todo lugar (inventário, oficina, pedidos, chamado, painel...).
//   Abre por cima da tela, do lado direito (no celular, a tela toda), com abas:
//   Resumo, Manutenção, Fotos, Técnico, Acesso e Histórico; os botões do item ficam no topo.
//   Qualquer link para a ficha (#/inventory/123) abre aqui; "Abrir em página inteira" leva à ficha antiga.
//   Quando algo muda, a tela de baixo é avisada com o evento "item:mudou" (window).
// ---------------------------------------------------------------
const ItemJanela = (() => {
  const ABAS = [
    ['resumo', 'Resumo', 'bi-card-text'],
    ['manut', 'Manutenção', 'bi-tools'],
    ['fotos', 'Fotos', 'bi-images'],
    ['tecnico', 'Técnico', 'bi-cpu'],
    ['acesso', 'Acesso', 'bi-pc-display'],
    ['historico', 'Histórico', 'bi-clock-history'],
  ];
  // manutenção com o equipamento fora do posto (a TI levou, em conserto, pronto ou voltando)
  const LONGE = ['retirada', 'em_conserto', 'pronta', 'rota'];
  let fundo = null;
  let janela = null;
  let item = null;
  let aba = 'resumo';
  let mudou = false;
  let voltar = null;
  let pedido = 0;
  const can = (p) => Roles.can(API.user || {}, p);
  const hoje = () => new Date().toISOString().slice(0, 10);
  const dataBr = (d) => { if (!d) return ''; const x = new Date(`${String(d).slice(0, 10)}T12:00:00`); return isNaN(x) ? String(d) : x.toLocaleDateString('pt-BR'); };
  // um campo do resumo (some quando não tem valor); val já vem pronto em HTML
  const campo = (rot, val) => (val === null || val === undefined || val === '' ? '' : `<div class="ij-campo"><span>${rot}</span><b>${val}</b></div>`);
  const bt = (acao, ic, nome, cls = 'btn-outline-secondary', extra = '') => `<button type="button" class="btn btn-sm ${cls}" data-ij-acao="${acao}" ${extra}><i class="bi ${ic}"></i> ${nome}</button>`;
  const aberta = () => !!janela && janela.classList.contains('on');

  function montar() {
    if (janela) return;
    fundo = document.createElement('div');
    fundo.className = 'ij-fundo';
    janela = document.createElement('aside');
    janela.className = 'ij';
    janela.setAttribute('role', 'dialog');
    janela.setAttribute('aria-modal', 'true');
    janela.setAttribute('aria-labelledby', 'ij-titulo');
    janela.tabIndex = -1;
    document.body.append(fundo, janela);
    fundo.addEventListener('click', fechar);
    janela.addEventListener('click', clique);
    janela.addEventListener('change', mudanca);
  }

  // abre a janela do item (op.aba: começa nessa aba; op.lado: encaixada na direita da tela, sem escurecer o resto)
  async function abrir(id, op = {}) {
    montar();
    if (!aberta()) { voltar = document.activeElement; mudou = false; }
    if (op.aba) aba = op.aba;
    // encaixada (Inventário): a tela continua usável ao lado, sem o fundo escuro; a grade abre espaço para ela
    const lado = !!op.lado;
    const eraLado = document.body.classList.contains('ij-lado-on');
    janela.classList.toggle('ij-lado', lado);
    janela.setAttribute('aria-modal', lado ? 'false' : 'true');
    fundo.classList.toggle('on', !lado);
    document.body.classList.toggle('ij-aberta', !lado);
    document.body.classList.toggle('ij-lado-on', lado);
    janela.classList.add('on');
    if (lado !== eraLado) setTimeout(() => window.dispatchEvent(new Event('resize')), 240);
    const meu = ++pedido;
    janela.innerHTML = `<div class="ij-cab"><div class="ij-tit-c"><h2 id="ij-titulo">Abrindo o item…</h2></div>
      <button type="button" class="ij-ico-bt" data-ij="fechar" aria-label="Fechar"><i class="bi bi-x-lg"></i></button></div>
      <div class="ij-corpo">${spinner()}</div>`;
    if (!lado) janela.focus({ preventScroll: true });
    try {
      const a = await API.get(`/inventory/assets/${id}`);
      if (meu !== pedido) return;
      item = a;
      desenhar();
    } catch (e) {
      if (meu !== pedido) return;
      janela.querySelector('.ij-corpo').innerHTML = emptyState('Não deu para abrir o item', e.message || '', 'bi-exclamation-triangle');
    }
  }

  function fechar() {
    if (!aberta()) return;
    pedido += 1;
    fundo.classList.remove('on');
    janela.classList.remove('on');
    document.body.classList.remove('ij-aberta');
    if (document.body.classList.contains('ij-lado-on')) { document.body.classList.remove('ij-lado-on'); setTimeout(() => window.dispatchEvent(new Event('resize')), 240); }
    janela.classList.remove('ij-lado');
    const id = item && item.id;
    item = null;
    if (mudou) window.dispatchEvent(new CustomEvent('item:mudou', { detail: { id } }));
    mudou = false;
    if (voltar && document.body.contains(voltar)) { try { voltar.focus({ preventScroll: true }); } catch { /* ok */ } }
  }

  // depois de uma mudança: busca o item de novo e redesenha na mesma aba
  async function recarregar() {
    mudou = true;
    if (!item) return;
    // encaixada: a tela ao lado está à vista, então já se atualiza agora
    if (janela.classList.contains('ij-lado')) { window.dispatchEvent(new CustomEvent('item:mudou', { detail: { id: item.id } })); mudou = false; }
    const id = item.id;
    const meu = ++pedido;
    try {
      const a = await API.get(`/inventory/assets/${id}`);
      if (meu !== pedido) return;
      item = a;
      desenhar();
    } catch (e) { showError(e); }
  }

  function desenhar() {
    const a = item;
    const foto = (a.photos || []).find((p) => p.is_primary) || (a.photos || [])[0];
    const temAcesso = INV_COM_ACESSO.includes(a.type) || a.anydesk_id || a.tem_acesso_mestre;
    const abas = ABAS.filter(([k]) => k !== 'acesso' || temAcesso);
    if (!abas.some(([k]) => k === aba)) aba = 'resumo';
    const venc = a.next_maintenance_date && String(a.next_maintenance_date).slice(0, 10) <= hoje();
    const conta = { fotos: (a.photos || []).length, historico: (a.history || []).length + (a.movements || []).length };
    const ponto = { manut: a.manut_status || venc };
    janela.innerHTML = `
      <div class="ij-cab">
        <span class="ij-foto">${foto ? `<img src="${invPhotoUrl(a.id, foto.id)}" alt="">` : `<i class="bi ${INV_ICONES[a.type] || 'bi-box'}"></i>`}</span>
        <div class="ij-tit-c"><h2 id="ij-titulo">${esc(a.name)}</h2>${Item.tags(a, { semEtiqueta: true })}</div>
        <a class="ij-ico-bt" href="#/inventory/${a.id}" data-pagina title="Abrir em página inteira" aria-label="Abrir em página inteira"><i class="bi bi-box-arrow-up-right"></i></a>
        <button type="button" class="ij-ico-bt" data-ij="fechar" aria-label="Fechar"><i class="bi bi-x-lg"></i></button>
      </div>
      <div class="ij-acoes">${acoes(a)}</div>
      ${typeof invAvisoEtqHtml === 'function' ? invAvisoEtqHtml(a) : ''}
      <div class="ij-abas" role="tablist" aria-label="Partes da ficha">${abas.map(([k, nome, ic]) => `<button type="button" role="tab" id="ij-aba-${k}" data-ij-aba="${k}" aria-selected="${aba === k}" aria-controls="ij-painel" class="${aba === k ? 'on' : ''}"><i class="bi ${ic}"></i><span>${nome}</span>${conta[k] ? `<small>${conta[k]}</small>` : ''}${ponto[k] ? '<i class="bi bi-circle-fill ij-ponto" title="Tem coisa em andamento ou vencida"></i>' : ''}</button>`).join('')}</div>
      <div class="ij-corpo" id="ij-painel" role="tabpanel" aria-labelledby="ij-aba-${aba}">${corpo(a)}</div>`;
    if (typeof invLigarAvisoEtq === 'function') invLigarAvisoEtq(a, janela, recarregar);
    // a aba escolhida sempre à vista (no celular as abas rolam para o lado)
    const on = janela.querySelector('[data-ij-aba].on');
    if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // os botões do item (os mesmos da ficha e do cartão do inventário)
  function acoes(a) {
    const b = [];
    const fora = ['DISPOSED', 'LOST'].includes(a.status);
    const longe = LONGE.includes(a.manut_status);
    if (a.entity_id === null) {
      if (can('inventory.manage')) b.push(bt('editar-orcim', 'bi-pencil', 'Editar'));
      b.push('<a class="btn btn-sm btn-outline-secondary" href="#/inventario-teste/orcim"><i class="bi bi-boxes"></i> Estoque da ORCIM</a>');
      return b.join('');
    }
    if (can('inventory.manage')) b.push(bt('editar', 'bi-pencil', 'Editar'));
    if (a.manut_status) b.push('<a class="btn btn-sm btn-outline-warning" href="#/inventario-teste/manutencao"><i class="bi bi-tools"></i> Ver na oficina</a>');
    else if (Item.ehEquipamento(a) && !fora && a.status !== 'ORDERED' && can('ticket.create')) {
      b.push(`<a class="btn btn-sm btn-warning" href="#/new?entity_id=${a.entity_id}&asset_id=${a.id}&manutencao=1"><i class="bi bi-tools"></i> Pedir manutenção</a>`);
    }
    if (a.status === 'STOCK' && can('stock.withdraw')) b.push(bt('baixa', 'bi-box-arrow-up', 'Tirar do estoque'));
    if (!fora && !longe && can('stock.transfer')) b.push(bt('transferir', 'bi-arrow-left-right', 'Transferir'));
    return b.join('');
  }

  function corpo(a) {
    if (aba === 'manut') return abaManut(a);
    if (aba === 'fotos') return abaFotos(a);
    if (aba === 'tecnico') return abaTecnico(a);
    if (aba === 'acesso') return abaAcesso(a);
    if (aba === 'historico') return `<div class="list-group list-group-flush ij-log">${invLogHtml(a) || '<p class="ij-vazio">Sem histórico.</p>'}</div>`;
    return abaResumo(a);
  }

  function abaResumo(a) {
    const qtd = a.controle === 'quantidade';
    const onde = Item.tags(a, { estado: false, etiqueta: false, etapa: false, manut: false, vezes: false, pessoa: false });
    const tagOrc = a.asset_tag ? `<span class="it-chip it-etq"><i class="bi bi-upc"></i>${esc(String(a.asset_tag).toUpperCase())}</span>`
      : !qtd && !['DISPOSED', 'LOST'].includes(a.status) ? '<span class="iv-falta-etq"><i class="bi bi-exclamation-triangle-fill"></i> falta</span>' : '';
    const tagEmp = a.etiqueta_empresa ? `<span class="it-chip it-etq it-etq-emp"><i class="bi bi-tag-fill"></i>${esc(String(a.etiqueta_empresa).toUpperCase())}</span>` : '';
    const comQuem = a.responsible_name ? `<i class="bi bi-person-fill"></i> ${esc(Item.comQuem(a))}${a.dono_contato ? ` · <i class="bi bi-telephone"></i> ${esc((fmtWhatsapp(a.dono_contato) || a.dono_contato))}` : ''}` : '';
    const preco = invVePreco() && a.price !== null && a.price !== undefined
      ? (qtd ? `${invMoeda(a.price)} por unidade · ${invMoeda(Number(a.price) * Number(a.quantity || 0))}` : invMoeda(a.price)) : '';
    const tickets = (a.tickets || []).slice(0, 6);
    return `<div class="ij-campos">
        ${campo('Onde fica', onde || (a.responsible_name ? '<span class="text-muted">sem local</span>' : a.entity_id !== null ? '<span class="iv-falta-etq"><i class="bi bi-exclamation-triangle-fill"></i> sem local nem pessoa</span> <small class="ij-sub">use Editar para dizer onde fica</small>' : ''))}
        ${campo(a.location_id ? 'Com quem está' : 'Fica com', comQuem)}
        ${campo('Empresa', esc(a.entity_name || (a.entity_id === null ? 'Estoque da ORCIM' : '')))}
        ${campo('Estado', invEstado(a.status))}
        ${campo('Categoria', esc(INV_TYPES[a.type] || a.type || ''))}
        ${campo('Etiqueta da ORCIM', tagOrc)}
        ${a.entity_id !== null ? campo(`Etiqueta da ${esc(a.entity_name || 'empresa')}`, tagEmp) : ''}
        ${campo('Quantidade', qtd ? `${Number(a.quantity) || 0} un` : '')}
        ${campo('Fabricante e modelo', esc([a.manufacturer, a.model].filter(Boolean).join(' ')))}
        ${campo('Nº de série', esc(a.serial_number || ''))}
        ${campo('Setor', esc(a.department || ''))}
        ${campo('Preço', preco)}
        ${campo('Comprado em', esc(dataBr(a.purchase_date)))}
        ${campo('Compra', esc([a.fornecedor, a.nota_fiscal ? `NF ${a.nota_fiscal}` : ''].filter(Boolean).join(' · ')))}
        ${campo('Garantia até', esc(dataBr(a.warranty_expiration)))}
      </div>
      ${a.description ? `<div class="ij-texto"><span>Descrição</span><p>${esc(a.description)}</p></div>` : ''}
      ${a.notes ? `<div class="ij-texto"><span>Observações</span><p>${esc(a.notes)}</p></div>` : ''}
      ${(a.entregas || []).map((e, i) => `<section class="ij-sec"><h3><i class="bi bi-truck"></i> ${i ? 'Entrega anterior' : 'Entrega'}</h3>${Entrega.cartao(e)}</section>`).join('')}
      <section class="ij-sec"><h3><i class="bi bi-ticket-detailed"></i> Chamados deste item</h3>
        ${tickets.length ? `<div class="ij-lista">${tickets.map((t) => `<a class="ij-chamado${Number(t.status) >= 5 ? ' fechado' : ''}" href="#/tickets/${t.id}">${ingresso(t.id)} <span>${esc(t.title)}</span>${Number(t.status) >= 5 ? '<small>fechado</small>' : ''}</a>`).join('')}</div>`
    : '<p class="ij-vazio">Nenhum chamado ligado a este item.</p>'}
      </section>`;
  }

  function abaManut(a) {
    const pode = can('inventory.manage') && a.entity_id !== null;
    const venc = a.next_maintenance_date && String(a.next_maintenance_date).slice(0, 10) <= hoje();
    const vezes = Number(a.manut_vezes) || 0;
    const registros = a.maintenances || [];
    const reg = (m) => {
      const raw = String(m.description || '');
      const ag = raw.match(/^Agendado:\s*([\s\S]*?)\n\nExecutado:\s*([\s\S]*)$/);
      const texto = ag ? `<span class="ij-tag-ag">Agendado</span> ${esc(ag[1].trim())}<br><span class="ij-tag-ex">Executado</span> ${esc(ag[2].trim())}` : esc(raw);
      return `<div class="ij-reg"><div class="ij-reg-cab"><b>${esc(dataBr(m.performed_at))}</b><small>${esc(m.created_by_name || '—')}</small></div><div class="ij-reg-tx">${texto}</div></div>`;
    };
    return `<section class="ij-sec"><h3><i class="bi bi-wrench-adjustable"></i> Conserto</h3>
        ${a.manut_status ? `<p>${manutTag(a.manut_status)} <a href="#/inventario-teste/manutencao">ver na oficina</a></p>` : '<p class="ij-vazio">Nenhum conserto em andamento.</p>'}
        ${vezes ? `<p class="ij-sub"><i class="bi bi-tools"></i> Já foi ${vezes} ${vezes === 1 ? 'vez' : 'vezes'} para a manutenção${a.manut_status ? ' (contando a atual)' : ''}.</p>` : ''}
        ${vezes >= 3 ? '<p class="ij-alerta"><i class="bi bi-arrow-repeat"></i> Já foi 3 vezes ou mais para o conserto: vale pensar em trocar em vez de consertar de novo.</p>' : ''}
      </section>
      <section class="ij-sec"><h3><i class="bi bi-calendar-event"></i> Preventiva</h3>
        ${a.next_maintenance_date ? `<p><span class="${venc ? 'ij-venc' : ''}">${venc ? 'Vencida desde' : 'Marcada para'} ${esc(dataBr(a.next_maintenance_date))}</span>${a.next_maintenance_notes ? ` · ${esc(a.next_maintenance_notes)}` : ''}</p>`
    : '<p class="ij-vazio">Sem preventiva marcada.</p>'}
        ${pode ? `<div class="ij-linha-bt">${a.next_maintenance_date ? bt('plano-concluir', 'bi-check-lg', 'Concluir', 'btn-success') : ''}${bt('plano-editar', 'bi-pencil', a.next_maintenance_date ? 'Mudar' : 'Marcar preventiva')}</div>
        <div class="ij-form d-none" data-ij-form="plano">
          <label>Data<input type="date" class="form-control form-control-sm" id="ij-p-data" value="${a.next_maintenance_date ? String(a.next_maintenance_date).slice(0, 10) : ''}"></label>
          <label>O que será feito *<textarea class="form-control form-control-sm" id="ij-p-tx" rows="2">${esc(a.next_maintenance_notes || '')}</textarea></label>
          <p class="ij-sub mb-2"><i class="bi bi-magic"></i> No dia, a Central abre o chamado de manutenção sozinha.</p>
          <div class="ij-linha-bt">${bt('plano-salvar', 'bi-check2', 'Salvar', 'btn-primary')}${bt('form-cancelar', 'bi-x', 'Cancelar')}</div></div>
        <div class="ij-form d-none" data-ij-form="concluir">
          <label>Feita em *<input type="date" class="form-control form-control-sm" id="ij-c-data" value="${hoje()}"></label>
          <label>O que foi feito *<textarea class="form-control form-control-sm" id="ij-c-tx" rows="2" placeholder="Limpeza, troca de peça, atualização..."></textarea></label>
          <div class="ij-linha-bt">${bt('concluir-salvar', 'bi-check2-all', 'Concluir e registrar', 'btn-success')}${bt('form-cancelar', 'bi-x', 'Cancelar')}</div></div>` : ''}
      </section>
      <section class="ij-sec"><h3><i class="bi bi-journal-check"></i> Registros de manutenção${pode ? bt('reg-novo', 'bi-plus-lg', 'Registrar') : ''}</h3>
        ${pode ? `<div class="ij-form d-none" data-ij-form="registro">
          <label>Data *<input type="date" class="form-control form-control-sm" id="ij-r-data" value="${hoje()}"></label>
          <label>O que foi feito *<textarea class="form-control form-control-sm" id="ij-r-tx" rows="2"></textarea></label>
          <div class="ij-linha-bt">${bt('reg-salvar', 'bi-check2', 'Salvar', 'btn-primary')}${bt('form-cancelar', 'bi-x', 'Cancelar')}</div></div>` : ''}
        ${registros.length ? registros.map(reg).join('') : '<p class="ij-vazio">Nenhuma manutenção registrada.</p>'}
      </section>`;
  }

  function abaFotos(a) {
    const pode = can('inventory.manage') && a.entity_id !== null;
    const fotos = a.photos || [];
    return `${pode ? `<div class="ij-linha-bt mb-2">${bt('foto-add', 'bi-camera', 'Adicionar foto', 'btn-primary')}<input type="file" id="ij-foto-in" accept="image/jpeg,image/png,image/webp" hidden></div>` : ''}
      ${fotos.length ? `<div class="ij-fotos">${fotos.map((p) => `<figure class="${p.is_primary ? 'principal' : ''}">
          <img src="${invPhotoUrl(a.id, p.id)}" alt="${esc(p.caption || p.file_name || 'Foto do item')}" loading="lazy">
          <figcaption>${esc(p.caption || p.file_name || '')}${p.is_primary ? ' <span class="badge text-bg-primary">principal</span>' : ''}</figcaption>
          ${pode ? `<div class="ij-foto-bt">${p.is_primary ? '' : `<button type="button" class="btn btn-sm btn-outline-primary" data-ij-acao="foto-principal" data-id="${p.id}" title="Usar como principal" aria-label="Usar como principal"><i class="bi bi-star"></i></button>`}
            <button type="button" class="btn btn-sm btn-outline-danger" data-ij-acao="foto-excluir" data-id="${p.id}" title="Excluir a foto" aria-label="Excluir a foto"><i class="bi bi-trash"></i></button></div>` : ''}
        </figure>`).join('')}</div>` : '<p class="ij-vazio">Nenhuma foto ainda.</p>'}`;
  }

  function abaTecnico(a) {
    const sn = (v) => (v === true ? 'sim' : v === false ? 'não' : '');
    const c = a.computer;
    const hw = c ? [
      campo('Sistema (coletado)', esc(`${c.os_name || ''} ${c.os_version || ''}`.trim())),
      campo('Processador (coletado)', esc(`${c.cpu_manufacturer || ''} ${c.cpu_model || ''}${c.cpu_cores ? ` · ${c.cpu_cores} núcleos` : ''}`.trim())),
      campo('Memória (coletada)', esc((a.memory || []).map((m) => `${m.capacity_gb}GB ${m.type || ''}`.trim()).join(', '))),
      campo('Armazenamento (coletado)', esc((a.storage || []).map((s) => `${s.model || ''} ${s.capacity_gb}GB`.trim()).join(', '))),
    ].join('') : '';
    const campos = [
      campo('IP', esc(a.ip_address || '')), campo('MAC', esc(a.mac_address || '')),
      campo('Processador', esc(a.cpu_info || '')), campo('Memória', esc(a.memory_info || '')), campo('HD', esc(a.hd_info || '')),
      campo('Sistema', esc(a.os_info || '')), campo('Licença', esc(a.license_info || '')),
      campo('Webcam', sn(a.webcam)), campo('Porta de rede', sn(a.eth_port)),
      campo('Toner', esc(a.toner || '')), campo('Cilindro', esc(a.cilindro || '')),
      campo('Agente', a.agent ? `${esc(a.agent.status)}${a.agent.version ? ` · ${esc(a.agent.version)}` : ''} · ${a.agent.last_seen_at ? esc(fmt.timeAgo(a.agent.last_seen_at)) : 'nunca falou'}` : ''),
      hw,
    ].join('');
    return `${campos.trim() ? `<div class="ij-campos">${campos}</div>` : '<p class="ij-vazio">Nenhum dado técnico ainda. Preencha em Editar ou instale o agente.</p>'}
      ${can('inventory.manage') && a.entity_id !== null ? `<section class="ij-sec mt-3"><h3><i class="bi bi-cpu"></i> Agente de coleta</h3>
        <p class="ij-sub">Gera um token de instalação (vale 24 h) para o agente coletar o hardware sozinho.</p>
        ${bt('token', 'bi-key', 'Gerar token do agente')}<div id="ij-token" class="mt-2"></div></section>` : ''}`;
  }

  function abaAcesso(a) {
    return `<div class="ij-campos">
        ${campo('AnyDesk', a.anydesk_id ? `${esc(a.anydesk_id)} <button type="button" class="btn btn-sm btn-link p-0" data-ij-acao="copiar" data-copiar="${esc(a.anydesk_id)}" title="Copiar" aria-label="Copiar o AnyDesk"><i class="bi bi-clipboard"></i></button>` : '<span class="ij-vazio">—</span>')}
      </div>
      ${invVeSegredos() ? `<div class="ij-segredos">
        <div class="ij-campo"><span>Senha do AnyDesk</span><b id="ij-sec-anydesk">${a.tem_senha_anydesk ? '••••••••' : '—'}</b>${a.tem_senha_anydesk ? bt('segredo', 'bi-eye', 'Mostrar', 'btn-outline-secondary', 'data-quais="anydesk"') : ''}</div>
        <div class="ij-campo"><span>Acesso mestre ORCIM</span><b id="ij-sec-mestre">${a.tem_acesso_mestre ? '•••••••• / ••••••••' : '—'}</b>${a.tem_acesso_mestre ? bt('segredo', 'bi-eye', 'Mostrar', 'btn-outline-secondary', 'data-quais="mestre"') : ''}</div>
        <p class="ij-sub"><i class="bi bi-shield-lock"></i> Ver uma senha fica registrado no histórico e ela some depois de 30 segundos.</p>
      </div>` : ''}`;
  }

  function abrirForm(nome) {
    janela.querySelectorAll('[data-ij-form]').forEach((f) => f.classList.toggle('d-none', f.dataset.ijForm !== nome || !f.classList.contains('d-none')));
    const f = janela.querySelector(`[data-ij-form="${nome}"]:not(.d-none) textarea`);
    if (f) f.focus();
  }
  const val = (sel) => (janela.querySelector(sel)?.value || '').trim();

  async function clique(e) {
    const t = e.target;
    if (t.closest('[data-ij="fechar"]')) { fechar(); return; }
    // link para a tela em que a pessoa já está (ex.: a ficha deste item, a oficina): só fecha a janela
    const l = t.closest('a[href]');
    if (l) { if (l.getAttribute('href') === location.hash) { e.preventDefault(); fechar(); } return; }
    const ab = t.closest('[data-ij-aba]');
    if (ab) { aba = ab.dataset.ijAba; desenhar(); janela.querySelector(`[data-ij-aba="${aba}"]`)?.focus(); return; }
    const img = t.closest('.ij-fotos img');
    if (img) { window.open(img.src, '_blank', 'noopener'); return; }
    const b = t.closest('[data-ij-acao]');
    if (!b || !item) return;
    const a = item;
    const acao = b.dataset.ijAcao;
    try {
      if (acao === 'editar') Views.inventory.openAssetModal(a.id, recarregar);
      else if (acao === 'editar-orcim') orcimAbrirItem(a, recarregar);
      else if (acao === 'baixa') Estoque.darBaixa(a, recarregar);
      else if (acao === 'devolver') Estoque.devolver(a, recarregar);
      else if (acao === 'transferir') Estoque.transferir(a, recarregar);
      else if (acao === 'plano-editar') abrirForm('plano');
      else if (acao === 'plano-concluir') abrirForm('concluir');
      else if (acao === 'reg-novo') abrirForm('registro');
      else if (acao === 'form-cancelar') b.closest('[data-ij-form]').classList.add('d-none');
      else if (acao === 'plano-salvar') {
        const data = val('#ij-p-data') || null; const tx = val('#ij-p-tx') || null;
        if (data && !tx) { toast('Diga o que será feito na preventiva.', 'warning'); return; }
        b.disabled = true;
        await API.patch(`/inventory/assets/${a.id}`, { next_maintenance_date: data, next_maintenance_notes: tx });
        toast(data ? 'Preventiva marcada.' : 'Preventiva tirada.', 'success'); recarregar();
      } else if (acao === 'concluir-salvar') {
        const data = val('#ij-c-data'); const tx = val('#ij-c-tx');
        if (!data || !tx) { toast('Diga quando foi feita e o que foi feito.', 'warning'); return; }
        b.disabled = true;
        const plano = String(a.next_maintenance_notes || '').trim();
        await API.post(`/inventory/assets/${a.id}/maintenances`, { performed_at: data, description: plano ? `Agendado: ${plano}\n\nExecutado: ${tx}` : `Executado: ${tx}` });
        await API.patch(`/inventory/assets/${a.id}`, { next_maintenance_date: null, next_maintenance_notes: null });
        toast('Preventiva concluída e registrada.', 'success'); recarregar();
      } else if (acao === 'reg-salvar') {
        const data = val('#ij-r-data'); const tx = val('#ij-r-tx');
        if (!data || !tx) { toast('Diga a data e o que foi feito.', 'warning'); return; }
        b.disabled = true;
        await API.post(`/inventory/assets/${a.id}/maintenances`, { performed_at: data, description: tx });
        toast('Manutenção registrada.', 'success'); recarregar();
      } else if (acao === 'foto-add') janela.querySelector('#ij-foto-in')?.click();
      else if (acao === 'foto-principal') { await API.post(`/inventory/assets/${a.id}/photos/${b.dataset.id}/primary`); toast('Foto principal trocada.', 'success'); recarregar(); }
      else if (acao === 'foto-excluir') {
        if (!await confirmDialog({ title: 'Excluir foto', body: 'A foto sai da ficha do item.', confirmText: 'Excluir', danger: true })) return;
        await API.del(`/inventory/assets/${a.id}/photos/${b.dataset.id}`); toast('Foto excluída.', 'warning'); recarregar();
      } else if (acao === 'token') {
        b.disabled = true;
        const r = await API.post('/inventory/agents/provision', { entity_id: a.entity_id });
        janela.querySelector('#ij-token').innerHTML = `<div class="alert alert-success small mb-0"><b>Token:</b> <code>${esc(r.token)}</code>
          <button type="button" class="btn btn-sm btn-link p-0 ms-1" data-ij-acao="copiar" data-copiar="${esc(r.token)}" aria-label="Copiar o token"><i class="bi bi-clipboard"></i></button><br><small>Vale 24 h · ${esc(a.entity_name || '')}</small></div>`;
      } else if (acao === 'copiar') { await navigator.clipboard.writeText(b.dataset.copiar || ''); toast('Copiado.', 'success'); }
      else if (acao === 'segredo') {
        const quais = b.dataset.quais;
        const s = await API.get(`/inventory/assets/${a.id}/secrets?quais=${quais}`);
        const alvo = janela.querySelector(quais === 'anydesk' ? '#ij-sec-anydesk' : '#ij-sec-mestre');
        if (!alvo) return;
        alvo.innerHTML = `<code>${esc(quais === 'anydesk' ? (s.anydesk_password || '(vazia)') : `${s.master_user || '(sem usuário)'} / ${s.master_password || '(sem senha)'}`)}</code>`;
        b.disabled = true;
        mudou = true; // ver a senha entra no histórico
        setTimeout(() => { if (document.body.contains(alvo)) alvo.textContent = quais === 'anydesk' ? '••••••••' : '•••••••• / ••••••••'; b.disabled = false; }, 30000);
      }
    } catch (err) { b.disabled = false; showError(err); }
  }

  // a foto escolhida: manda com a legenda (opcional)
  async function mudanca(e) {
    if (e.target.id !== 'ij-foto-in' || !item) return;
    const file = e.target.files[0];
    if (!file) return;
    const legenda = await perguntarTexto({ title: 'Enviar foto', label: 'Legenda da foto (opcional)', confirmText: 'Enviar foto' });
    if (legenda === null) { e.target.value = ''; return; }
    const fd = new FormData(); fd.append('photo', file); fd.append('caption', legenda);
    try { await API.post(`/inventory/assets/${item.id}/photos`, fd, true); toast('Foto enviada.', 'success'); recarregar(); } catch (err) { showError(err); }
  }

  // Esc fecha (se não tiver uma janelinha do Bootstrap aberta por cima); mudar de tela fecha
  //   (o Bootstrap tira o .show antes deste aviso chegar: olha de onde veio a tecla e o modal-open do body)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !aberta()) return;
    if ((e.target.closest && e.target.closest('.modal')) || document.body.classList.contains('modal-open') || document.querySelector('.modal.show')) return;
    fechar();
  });
  window.addEventListener('hashchange', fechar);
  // qualquer link para a ficha de um item abre a janela (Ctrl/Cmd+clique continua abrindo a página)
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const l = e.target.closest('a[href^="#/inventory/"]');
    if (!l || l.hasAttribute('data-pagina')) return;
    const m = l.getAttribute('href').match(/^#\/inventory\/(\d+)$/);
    if (!m || !Roles.can(API.user || {}, 'inventory.view')) return;
    e.preventDefault();
    abrir(m[1]);
  });

  return { abrir, fechar, aberta };
})();
window.ItemJanela = ItemJanela;
