// ---------------------------------------------------------------
// Item do inventário em qualquer tela: categoria, estados e o título com selos
//   Item.titulo(a) = ícone da categoria + nome + selos:
//     [estado] [local (link)] [etiqueta da ORCIM ou ×quantidade] [etapa do pedido (link para o chamado)]
//   Aceita os nomes de campo das várias APIs (id/asset_id, name/asset_name, type/asset_type...).
//   Os selos com link usam data-href (funcionam até dentro de uma linha que já é um <a>).
// ---------------------------------------------------------------

const INV_TYPES = {
  COMPUTER: 'Computador', NOTEBOOK: 'Notebook', SERVER: 'Servidor',
  PRINTER: 'Impressora', MONITOR: 'Monitor', UPS: 'Nobreak',
  NETWORK_DEVICE: 'Rede', MOBILE_DEVICE: 'Celular / tablet', PERIPHERAL: 'Periférico / acessório', OTHER: 'Outro',
};
// Estados do equipamento (cada um com a sua cor: classe .est-<ESTADO> no CSS)
const INV_STATUS = {
  OPERATING: 'Operando', REPAIR: 'Em conserto', BROKEN: 'Estragado', ORDERED: 'Comprado (a caminho da ORCIM)',
  READY: 'Separado na ORCIM (aguardando a rota)', STOCK: 'Em estoque', DISPOSED: 'Descartado', LOST: 'Extraviado',
};
// Nome curto do estado, para o selo ao lado do título
const INV_STATUS_CURTO = {
  OPERATING: 'Operando', REPAIR: 'Em conserto', BROKEN: 'Estragado', ORDERED: 'A caminho da ORCIM',
  READY: 'Separado', STOCK: 'Em estoque', DISPOSED: 'Descartado', LOST: 'Extraviado',
};
const INV_ESTADO_ICONE = {
  OPERATING: 'bi-check-circle', REPAIR: 'bi-tools', BROKEN: 'bi-x-octagon', ORDERED: 'bi-truck',
  READY: 'bi-building-check', STOCK: 'bi-box-seam', DISPOSED: 'bi-trash3', LOST: 'bi-question-octagon',
};
// Ícone de cada categoria de equipamento
const INV_ICONES = {
  COMPUTER: 'bi-pc-display', NOTEBOOK: 'bi-laptop', SERVER: 'bi-hdd-rack', PRINTER: 'bi-printer',
  MONITOR: 'bi-display', UPS: 'bi-battery-charging', NETWORK_DEVICE: 'bi-router', MOBILE_DEVICE: 'bi-phone',
  PERIPHERAL: 'bi-mouse2', OTHER: 'bi-box',
};
const invEstado = (s) => `<span class="est est-${esc(s)}">${esc(INV_STATUS[s] || s)}</span>`;
// Etapas da manutenção de um item (Itens em manutenção): [nome, ícone]
//   [nome, ícone, nome curto]: os mesmos em todas as telas (selo do item, Itens em manutenção, oficina, chamado e Meus pedidos)
const MANUT_ETAPAS = {
  pedida: ['A buscar para manutenção', 'bi-tools', 'A buscar'], retirada: ['Retirado pela TI', 'bi-truck', 'Retirado'],
  em_conserto: ['Em conserto', 'bi-wrench-adjustable', 'Em conserto'], pronta: ['Pronto, na ORCIM', 'bi-check2-square', 'Pronto'],
  rota: ['Voltando para o local', 'bi-signpost-split', 'Voltando'], devolvida: ['Devolvido', 'bi-check2-circle', 'Devolvido'],
  sem_conserto: ['Sem conserto', 'bi-x-octagon', 'Sem conserto'], cancelada: ['Cancelada', 'bi-x-circle', 'Cancelada'],
};
const manutTag = (st) => { const [n, ic] = MANUT_ETAPAS[st] || [st, 'bi-tools']; return `<span class="mt-tag mt-${esc(st)}"><i class="bi ${ic}"></i>${esc(n)}</span>`; };
window.MANUT_ETAPAS = MANUT_ETAPAS; window.manutTag = manutTag;

// Manutenção de um item (o chamado e Meus pedidos > Manutenções): o item, o que está acontecendo e a linha do tempo
//   com as mesmas etapas da tela Manutenção (a buscar -> retirado -> em conserto -> pronto -> voltando -> devolvido)
const MANUT_FLUXO = ['pedida', 'retirada', 'em_conserto', 'pronta', 'rota', 'devolvida'];
const MANUT_FIM = ['devolvida', 'sem_conserto', 'cancelada'];
const MANUT_FRASE = {
  pedida: 'A TI vai buscar o item no local para consertar.',
  retirada: 'A TI buscou o item: ele vai para o conserto.',
  em_conserto: 'O item está sendo consertado.',
  pronta: 'Consertado: está na ORCIM esperando a volta.',
  rota: 'Consertado e a caminho do local.',
  devolvida: 'Consertado e devolvido ao local.',
  sem_conserto: 'Não teve conserto: o item ficou como estragado.',
  cancelada: 'A manutenção foi cancelada.',
};
const ManutUI = {
  dia(v) { const d = new Date(v); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; },
  linhaTempo(m) {
    if (m.status === 'cancelada') return `<div class="mp-cancel"><i class="bi bi-x-circle"></i> Manutenção cancelada${m.status_at ? ` em ${ManutUI.dia(m.status_at)}` : ''}</div>`;
    const fluxo = m.status === 'sem_conserto' ? ['pedida', 'retirada', 'em_conserto', 'sem_conserto'] : MANUT_FLUXO;
    const atual = Math.max(0, fluxo.indexOf(m.status || 'pedida'));
    const et = m.etapas || {};
    const quando = (k, i) => {
      const v = et[k] || (k === 'pedida' ? m.created_at : null);
      if (v) return `<em title="${esc(fmt.dateTime(v))}">${ManutUI.dia(v)} · ${new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</em>`;
      if (i < atual) return '<em class="pulou">—</em>';
      if (k === 'devolvida' && m.previsao) return `<em class="prev">prev. ${ManutUI.dia(`${String(m.previsao).slice(0, 10)}T12:00:00`)}</em>`;
      return '<em></em>';
    };
    return `<ol class="mp-tempo mt-linha" style="--n:${fluxo.length};--p:${(atual / (fluxo.length - 1)) * 100}%">${fluxo.map((k, i) => {
      const [, ic, curto] = MANUT_ETAPAS[k];
      const cls = i < atual ? 'feito' : i === atual ? `agora${k === 'sem_conserto' ? ' ruim' : k === 'devolvida' ? ' fim' : ''}` : '';
      return `<li class="${cls}"><span class="mp-bola"><i class="bi ${ic}"></i></span><small>${curto}</small>${quando(k, i)}</li>`;
    }).join('')}</ol>`;
  },
  // op: { problema: mostra o que a pessoa contou (padrão sim), link: nome do item abre a ficha }
  item(m, op = {}) {
    const fim = MANUT_FIM.includes(m.status);
    const item = { asset_id: m.asset_id, name: m.name, asset_tag: m.asset_tag, type: m.type, status: m.asset_status, controle: m.controle, quantity: m.quantity,
      location_id: m.location_id, location_name: m.location_name, entity_id: m.entity_id, manut_vezes: m.manut_vezes };
    const prev = !fim && m.previsao ? (() => {
      const d = String(m.previsao).slice(0, 10); const hoje = new Date().toLocaleDateString('sv-SE');
      return `<span class="mp-prev ${d < hoje ? 'atraso' : d === hoje ? 'hoje' : ''}"><i class="bi bi-calendar-event"></i> Volta prevista para <b>${d === hoje ? 'hoje' : ManutUI.dia(`${d}T12:00:00`)}</b>${d < hoje ? ' (atrasada)' : ''}</span>`;
    })() : '';
    return `<div class="mp-item mt-item">
      <div class="mp-item-tx">${Item.titulo(item, { link: op.link !== false, estado: false, manut: false, local: op.local !== false })}
        <small class="text-muted d-block">${esc(MANUT_FRASE[m.status] || '')}${m.status_at && m.status !== 'pedida' ? ` · ${fmt.timeAgo(m.status_at)}` : ''}</small>
        ${op.problema !== false && m.problema ? `<small class="mt-txt"><i class="bi bi-chat-left-text"></i> ${esc(m.problema)}</small>` : ''}
        ${m.solucao ? `<small class="mt-txt mt-sol"><i class="bi bi-wrench-adjustable"></i> ${esc(m.solucao)}</small>` : ''}
        ${prev}</div>
      ${ManutUI.linhaTempo(m)}
    </div>`;
  },
};
window.ManutUI = ManutUI; window.MANUT_FIM = MANUT_FIM;
window.INV_ICONES = INV_ICONES; window.invEstado = invEstado;

const Item = {
  campo(a, ...nomes) { for (const n of nomes) if (a[n] !== undefined && a[n] !== null && a[n] !== '') return a[n]; return null; },
  icone: (tipo) => INV_ICONES[tipo] || 'bi-box',
  // grupo do material do pedido, com as mesmas cores do inventário: equipamento (etq), periférico (sem), consumível (cons)
  grupoMat(a) {
    if (!a) return null;
    if (a.tipo === 'consumivel') return 'cons';
    if (a.tipo === 'periferico') return 'sem';
    if (a.tipo === 'equipamento') return 'etq';
    return null;
  },
  // legenda das cores (a mesma do inventário)
  legendaGrupos: () => `<span class="it-legenda" aria-label="Cores dos itens">${[['etq', 'Equipamentos'], ['sem', 'Periféricos'], ['cons', 'Consumíveis']].map(([k, n]) => `<span class="lg-${k}"><i></i>${n}</span>`).join('')}</span>`,
  tipoNome: (tipo) => INV_TYPES[tipo] || 'Item',

  // Para onde vai o link do local: o inventário filtrado no posto (ou o Estoque de T.I. do posto);
  //   item sem empresa = Estoque da ORCIM
  linkLocal(a) {
    const u = API.user || {};
    const can = (p) => Roles.can(u, p);
    if (a.entity_id === null && !a.location_id) {
      return (can('inventory.manage') && (Roles.isMaster(u) || can('ticket.view_all'))) ? '#/orcim' : null;
    }
    const loc = Item.campo(a, 'location_id', 'asset_location_id');
    if (!loc) return null;
    const estoque = ['STOCK', 'READY', 'ORDERED'].includes(Item.campo(a, 'status', 'asset_status'));
    if (estoque && can('stock.withdraw')) return `#/estoque?local=${loc}`;
    if (can('inventory.view')) return `#/inventory?local=${loc}`;
    if (can('stock.withdraw')) return `#/estoque?local=${loc}`;
    return null;
  },

  link(href, html, titulo, classe) {
    return href
      ? `<span class="${classe} it-link" role="link" tabindex="0" data-href="${esc(href)}" title="${esc(titulo)}">${html}</span>`
      : `<span class="${classe}" title="${esc(titulo)}">${html}</span>`;
  },

  // Só os selos (sem ícone e nome). op: { estado, local, etiqueta, etapa, semEtiqueta }
  tags(a, op = {}) {
    const o = { estado: true, local: true, etiqueta: true, etapa: true, semEtiqueta: false, ...op };
    const st = Item.campo(a, 'status', 'asset_status');
    const partes = [];
    // item de pedido que ainda não chegou ao local: o selo da etapa do pedido já diz onde ele está (sem repetir o estado)
    const temEtapa = o.etapa && PEDIDO_STATUS[Item.campo(a, 'pedido_status')] && ['ORDERED', 'READY'].includes(st);
    // em manutenção: a etapa da manutenção é o estado do item (o mesmo nome da tela Manutenção)
    const manutSt = o.manut !== false ? Item.campo(a, 'manut_status') : null;
    if (manutSt && !MANUT_FIM.includes(manutSt)) {
      const [n, ic] = MANUT_ETAPAS[manutSt] || [manutSt, 'bi-tools'];
      partes.push(Item.link('#/manutencao', `<i class="bi ${ic}"></i>${esc(n)}`, `Em manutenção: ${n}`, `mt-tag mt-${esc(manutSt)} it-etapa it-est`));
    } else if (o.estado && st && !temEtapa) {
      partes.push(`<span class="est est-${esc(st)} it-est" title="Estado: ${esc(INV_STATUS[st] || st)}"><i class="bi ${INV_ESTADO_ICONE[st] || 'bi-dot'}"></i>${esc(INV_STATUS_CURTO[st] || st)}</span>`);
    }
    if (o.local) {
      const orcim = a.entity_id === null && !a.location_id;
      const nome = orcim ? 'Estoque da ORCIM' : Item.campo(a, 'location_name', 'asset_location_name', 'posto');
      // sem local, mas fica com uma pessoa: selo com o nome dela
      const dono = !nome && !orcim && Item.campo(a, 'responsible_name');
      if (dono) partes.push(`<span class="it-chip it-dono" title="Fica com ${esc(dono)}"><i class="bi bi-person-fill"></i>${esc(dono)}</span>`);
      if (nome) {
        const empresa = Item.campo(a, 'entity_name', 'empresa');
        // ainda não chegou (na ORCIM ou comprado): o posto é o destino, "→ Posto X"
        const vem = !orcim && ['READY', 'ORDERED'].includes(st);
        partes.push(Item.link(Item.linkLocal(a), `<i class="bi ${orcim ? 'bi-boxes' : vem ? 'bi-arrow-right' : 'bi-geo-alt-fill'}"></i>${esc(nome)}`,
          orcim ? 'Abrir o Estoque da ORCIM' : vem ? `Vai para ${nome}${empresa ? ` (${empresa})` : ''}: ainda não chegou (${st === 'READY' ? 'está na ORCIM' : 'comprado, a caminho da ORCIM'})`
            : `Ver os itens de ${nome}${empresa ? ` (${empresa})` : ''}`, `it-chip it-local${orcim ? ' it-orcim' : ''}${vem ? ' it-vem' : ''}`));
      }
    }
    if (o.etiqueta) {
      const qtd = a.controle === 'quantidade';
      const tag = Item.campo(a, 'asset_tag');
      if (qtd && a.quantity !== undefined && a.quantity !== null) {
        partes.push(`<span class="it-chip it-qtd ${Number(a.quantity) > 0 ? '' : 'zero'}" title="Sem etiqueta: contado por quantidade"><i class="bi bi-stack"></i>×${Number(a.quantity) || 0}</span>`);
      } else {
        // as duas etiquetas: a da ORCIM sempre antes (ou o aviso de que falta) e depois a da empresa (ex.: a do Grupo Beija-flor), em maiúsculas
        const tagEmp = Item.campo(a, 'etiqueta_empresa');
        const empresa = Item.campo(a, 'entity_name', 'empresa');
        if (tag) partes.push(`<span class="it-chip it-etq" title="Etiqueta da ORCIM"><i class="bi bi-upc"></i>${esc(String(tag).toUpperCase())}</span>`);
        if (!tag && o.semEtiqueta && !qtd) partes.push(`<span class="it-chip it-sem" title="Ainda sem a etiqueta da ORCIM"><i class="bi bi-upc"></i>${tagEmp ? 'sem a da ORCIM' : 'sem etiqueta'}</span>`);
        if (tagEmp && o.etqEmpresa !== false) partes.push(`<span class="it-chip it-etq it-etq-emp" title="Etiqueta da ${esc(empresa || 'empresa')}"><i class="bi bi-tag-fill"></i>${esc(String(tagEmp).toUpperCase())}</span>`);
      }
    }

    // quantas vezes o item já foi para a manutenção (conta a atual; as canceladas não contam)
    const vezes = Number(Item.campo(a, 'manut_vezes')) || 0;
    if (o.vezes !== false && vezes > 0) {
      partes.push(`<span class="it-chip it-mvezes" title="Foi para a manutenção ${vezes} ${vezes === 1 ? 'vez' : 'vezes'}${a.manut_status ? ' (contando a atual)' : ''}"><i class="bi bi-tools"></i>${vezes}× na manutenção</span>`);
    }
    if (o.etapa) {
      const etapa = Item.campo(a, 'pedido_status');
      if (etapa && PEDIDO_STATUS[etapa]) {
        const tk = Item.campo(a, 'pedido_ticket_id');
        const [nome, ic] = PEDIDO_STATUS[etapa];
        partes.push(Item.link(tk ? `#/tickets/${tk}` : null, `<i class="bi ${ic}"></i>${esc(nome)}${tk ? ` · #${esc(tk)}` : ''}`,
          tk ? `Pedido do chamado #${tk}: ${nome}` : `Pedido: ${nome}`, `pd-tag pd-${esc(etapa)} it-etapa`));
      }
    }
    return partes.length ? `<span class="it-tags">${partes.join('')}</span>` : '';
  },

  // Ícone + nome (com link para a ficha, se op.link) + selos
  titulo(a, op = {}) {
    const o = { link: true, ...op };
    const id = Item.campo(a, 'asset_id', 'id');
    const tipo = Item.campo(a, 'type', 'asset_type');
    const nome = op.nome !== undefined ? op.nome : Item.campo(a, 'asset_name', 'name') || 'Item';
    const podeAbrir = o.link && id && Roles.can(API.user || {}, 'inventory.view');
    const nomeHtml = podeAbrir
      ? Item.link(`#/inventory/${id}`, esc(nome), 'Abrir a ficha do item', 'it-nome')
      : `<b class="it-nome">${esc(nome)}</b>`;
    // item de pedido (tem tipo de material): o ícone ganha a cor do grupo, como no inventário (sem precisar da etiqueta
    //   Consumível/Periférico) e o ícone pelo nome (cabo, fone, papel...); consumível usa o ícone de Consumíveis do menu
    const consumivel = a.tipo === 'consumivel' && window.MAT_TIPOS;
    const grupo = Item.grupoMat(a);
    const icone = op.icone || (consumivel ? MAT_TIPOS.consumivel.icone : grupo && typeof Jogo !== 'undefined' ? Jogo.icone({ name: nome, type: tipo }) : Item.icone(tipo));
    const dica = grupo && window.MAT_TIPOS && MAT_TIPOS[a.tipo] ? MAT_TIPOS[a.tipo].nome : Item.tipoNome(tipo);
    return `<span class="it-tit"><span class="it-ico${grupo ? ` g-${grupo}` : ''}" title="${esc(dica)}"><i class="bi ${icone}"></i></span>
      <span class="it-corpo">${nomeHtml}${o.depois || ''}${Item.tags(a, o)}</span></span>`;
  },
};
window.Item = Item;

// Selos com link (data-href): navegam sem disparar o link da linha em volta
document.addEventListener('click', (ev) => {
  const alvo = ev.target.closest && ev.target.closest('[data-href]');
  if (!alvo) return;
  ev.preventDefault(); ev.stopPropagation();
  location.hash = alvo.dataset.href;
}, true);
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  const alvo = ev.target.closest && ev.target.closest('[data-href]');
  if (!alvo) return;
  ev.preventDefault(); ev.stopPropagation();
  location.hash = alvo.dataset.href;
}, true);

// Tipos de material (Cadastros > Materiais): consumível, periférico e equipamento (com etiqueta)
const MAT_TIPOS = {
  equipamento: { nome: 'Equipamento', plural: 'Equipamentos', icone: 'bi-pc-display', ex: 'notebook, computador, monitor (com etiqueta)' },
  periferico: { nome: 'Periférico', plural: 'Periféricos', icone: 'bi-mouse2', ex: 'mouse, teclado, cabo, fone' },
  consumivel: { nome: 'Consumível', plural: 'Consumíveis', icone: 'bi-droplet-half', ex: 'papel, toner, bobina' },
};
const matTipoTag = (t) => { const x = MAT_TIPOS[t]; return x ? `<span class="mt-tipo mt-tipo-${t}" title="${x.nome}"><i class="bi ${x.icone}"></i>${x.nome}</span>` : ''; };
window.MAT_TIPOS = MAT_TIPOS; window.matTipoTag = matTipoTag;

// Equipamento (com etiqueta): tem etiqueta, ou é contado por unidade e não é periférico nem consumível
//   (o mesmo critério do servidor para "Solicitar manutenção")
const CONSUMIVEL_NOME = /(toner|cartucho|tinta|cilindro|drum|papel|bobina|etiqueta|pilha|bateria|fita|refil)/i;
Item.ehEquipamento = (a) => !!a.asset_tag || !!a.etiqueta_empresa || (a.controle !== 'quantidade' && a.type !== 'PERIPHERAL' && !CONSUMIVEL_NOME.test(a.name || ''));

// Transferir entre locais (ou entre local e pessoa): confirma com um aviso curto sobre organização
Item.confirmarTransferencia = ({ nome, de, para }) => confirmDialog({
  title: 'Transferir o item',
  body: `<p class="mb-2"><b>${esc(nome)}</b> sai de <b>${esc(de || 'onde está')}</b> e vai para <b>${esc(para)}</b>. Deseja mesmo transferir?</p>
    <div class="aviso-org"><i class="bi bi-info-circle"></i> O inventário dos dois lados muda na hora. Para manter tudo organizado,
      só confirme se o item já foi (ou vai ser) levado e avise o responsável.</div>`,
  confirmText: 'Transferir',
});

// Transferir entre pessoas: sugere trocar o nome do dono e o telefone de contato e pede confirmação dupla.
//   Devolve { nome, telefone } ou null (desistiu).
Item.transferirPessoa = ({ nome, de, para, telefone, nomeLivre }) => new Promise((resolve) => {
  const md = document.createElement('div');
  md.className = 'modal fade';
  md.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
    <div class="modal-header"><h6 class="mb-0"><i class="bi bi-people me-1"></i> Transferir entre pessoas</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
    <div class="modal-body" data-passo="1">
      <p class="mb-2"><b>${esc(nome)}</b> está com <b>${esc(de)}</b> e vai ficar com <b>${esc(para)}</b>.</p>
      <div class="aviso-org mb-3"><i class="bi bi-lightbulb"></i> Aproveite para atualizar o <b>nome do dono</b> e o <b>telefone de contato</b>: é com eles que a TI acha o item depois.</div>
      <label class="form-label small fw-semibold mb-1">Nome do dono</label>
      <input class="form-control form-control-sm mb-2" data-nome maxlength="120" value="${esc(para)}" ${nomeLivre ? '' : 'disabled title="Pessoa cadastrada: o nome vem do cadastro"'}>
      <label class="form-label small fw-semibold mb-1">Telefone de contato</label>
      <input class="form-control form-control-sm" data-tel maxlength="40" value="${esc(telefone || '')}" placeholder="(31) 99999-9999">
    </div>
    <div class="modal-body d-none" data-passo="2">
      <div class="aviso-org forte"><i class="bi bi-exclamation-triangle"></i> <span data-resumo></span></div>
    </div>
    <div class="modal-footer"><button class="btn btn-secondary btn-sm" data-voltar>Cancelar</button><button class="btn btn-primary btn-sm" data-ok>Continuar</button></div>
  </div></div>`;
  document.body.appendChild(md);
  const bm = new bootstrap.Modal(md);
  let passo = 1; let r = null;
  const p1 = md.querySelector('[data-passo="1"]'); const p2 = md.querySelector('[data-passo="2"]');
  const ok = md.querySelector('[data-ok]'); const voltar = md.querySelector('[data-voltar]');
  ok.addEventListener('click', () => {
    const n = md.querySelector('[data-nome]').value.trim() || para;
    const tel = md.querySelector('[data-tel]').value.trim();
    if (passo === 1) {
      // segunda confirmação: deixa claro quem passa a responder pelo item
      passo = 2;
      md.querySelector('[data-resumo]').innerHTML = `Tem certeza? A partir de agora <b>${esc(n)}</b>${tel ? ` (${esc(tel)})` : ''} responde por <b>${esc(nome)}</b> e <b>${esc(de)}</b> deixa de responder.`;
      p1.classList.add('d-none'); p2.classList.remove('d-none');
      ok.textContent = 'Sim, transferir'; ok.classList.replace('btn-primary', 'btn-danger'); voltar.textContent = 'Voltar';
      return;
    }
    r = { nome: n, telefone: tel }; bm.hide();
  });
  voltar.addEventListener('click', () => {
    if (passo === 2) { passo = 1; p2.classList.add('d-none'); p1.classList.remove('d-none'); ok.textContent = 'Continuar'; ok.classList.replace('btn-danger', 'btn-primary'); voltar.textContent = 'Cancelar'; return; }
    bm.hide();
  });
  md.addEventListener('hidden.bs.modal', () => { md.remove(); resolve(r); });
  bm.show();
});

// Foto do material (Cadastros > Materiais). <img> não manda o cabeçalho: vai o token na URL; v= muda quando a foto muda
const matFotoUrl = (m) => (m && m.foto_path && m.id
  ? `/api/materials/${m.id}/foto?token=${encodeURIComponent(API.token || '')}&v=${encodeURIComponent(m.foto_em || '')}` : null);
// ícone padrão do material (sem foto): consumível usa o ícone de Consumíveis do menu; os outros, pelo nome (mouse, notebook...) ou pelo tipo
const matIcone = (m) => (m && m.tipo === 'consumivel' ? MAT_TIPOS.consumivel.icone : typeof Jogo !== 'undefined' ? Jogo.icone({ name: (m && m.name) || '', type: (m && m.asset_type) || ((m && m.tipo) === 'periferico' ? 'PERIPHERAL' : 'OTHER') })
  : (MAT_TIPOS[m && m.tipo] || {}).icone || 'bi-box-seam');
window.matFotoUrl = matFotoUrl; window.matIcone = matIcone;

// detalhe da linha do pedido: a metragem do cabo ou a impressora do toner / cilindro
const matDetalhe = (m) => (m && m.detalhe ? `<span class="mt-det" title="${esc(m.detalhe)}"><i class="bi ${/impressora/i.test(m.detalhe) ? 'bi-printer' : 'bi-rulers'}"></i>${esc(m.detalhe)}</span>` : '');
window.matDetalhe = matDetalhe;
