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

// ---------------------------------------------------------------
// (03/12/2026) Categorias do inventário: vêm do banco (Cadastros > Materiais > Categorias). Dá para criar, mudar o nome,
//   o ícone e excluir. INV_TYPES (nome) e INV_ICONES (ícone) continuam sendo os mesmos objetos usados em todas as telas:
//   InvCat.carregar() só troca o conteúdo deles. Cada categoria é de um tipo: equipamento, periférico ou consumível.
// ---------------------------------------------------------------
const INV_PADRAO = { ...INV_TYPES }; // os nomes de fábrica (algumas telas usam um apelido no plural enquanto o nome não muda)
const INV_GRUPO = {
  COMPUTER: 'equipamento', NOTEBOOK: 'equipamento', SERVER: 'equipamento', PRINTER: 'equipamento', MONITOR: 'equipamento',
  UPS: 'equipamento', NETWORK_DEVICE: 'equipamento', MOBILE_DEVICE: 'equipamento', OTHER: 'equipamento',
  PERIPHERAL: 'periferico', CONSUMIVEL: 'consumivel',
};
INV_TYPES.CONSUMIVEL = 'Consumível'; INV_ICONES.CONSUMIVEL = 'bi-droplet-half'; INV_PADRAO.CONSUMIVEL = 'Consumível';
const InvCat = {
  lista: Object.keys(INV_TYPES).map((chave) => ({ chave, nome: INV_TYPES[chave], icone: INV_ICONES[chave], grupo: INV_GRUPO[chave] })),
  // troca o conteúdo de INV_TYPES / INV_ICONES / INV_GRUPO pela lista do banco (a ordem dos objetos segue a do cadastro)
  aplicar(lista) {
    if (!Array.isArray(lista) || !lista.length) return;
    [INV_TYPES, INV_ICONES, INV_GRUPO].forEach((o) => Object.keys(o).forEach((k) => delete o[k]));
    lista.forEach((c) => { INV_TYPES[c.chave] = c.nome; INV_ICONES[c.chave] = c.icone || 'bi-box'; INV_GRUPO[c.chave] = c.grupo; });
    InvCat.lista = lista;
  },
  async carregar() {
    try { InvCat.aplicar(await API.get('/inv-categorias')); } catch { /* fica com a lista padrão */ }
    return InvCat.lista;
  },
  doGrupo: (g) => InvCat.lista.filter((c) => c.grupo === g),
  grupo: (chave) => INV_GRUPO[chave] || null,
  // categoria padrão de cada tipo de material (a mesma do servidor)
  padraoDoTipo: (tipo) => ({ equipamento: 'OTHER', periferico: 'PERIPHERAL', consumivel: 'CONSUMIVEL' }[tipo] || 'PERIPHERAL'),
};
window.InvCat = InvCat; window.INV_GRUPO = INV_GRUPO; window.INV_PADRAO = INV_PADRAO;

// ---------------------------------------------------------------
// (03/12/2026) Lista de ícones para escolher (material e categoria do inventário), em grupos, com o nome em português
//   (a busca procura pelo nome). Todos existem no Bootstrap Icons 1.11 (public/vendor).
// ---------------------------------------------------------------
const ICONES_LISTA = [
  ['Computadores e telas', [['bi-pc-display', 'Computador'], ['bi-pc-display-horizontal', 'Computador horizontal'], ['bi-pc', 'Gabinete'],
    ['bi-laptop', 'Notebook'], ['bi-display', 'Monitor'], ['bi-tv', 'TV'], ['bi-projector', 'Projetor'], ['bi-tablet', 'Tablet'],
    ['bi-phone', 'Celular'], ['bi-smartwatch', 'Relógio'], ['bi-server', 'Servidor'], ['bi-hdd-rack', 'Rack']]],
  ['Periféricos', [['bi-keyboard', 'Teclado'], ['bi-mouse2', 'Mouse'], ['bi-mouse3', 'Mouse sem fio'], ['bi-headset', 'Headset'],
    ['bi-headphones', 'Fone'], ['bi-earbuds', 'Fone de ouvido'], ['bi-speaker', 'Caixa de som'], ['bi-mic', 'Microfone'],
    ['bi-webcam', 'Webcam'], ['bi-camera-video', 'Câmera de segurança'], ['bi-camera', 'Câmera fotográfica'], ['bi-printer', 'Impressora'],
    ['bi-upc-scan', 'Leitor de código de barras'], ['bi-qr-code-scan', 'Leitor de QR code'], ['bi-joystick', 'Joystick'], ['bi-controller', 'Controle']]],
  ['Rede e energia', [['bi-router', 'Roteador'], ['bi-modem', 'Modem'], ['bi-wifi', 'Wi-Fi / access point'], ['bi-broadcast-pin', 'Antena'],
    ['bi-ethernet', 'Cabo de rede (RJ45)'], ['bi-hdd-network', 'Switch / NAS'], ['bi-sim', 'Chip de celular'], ['bi-telephone', 'Telefone'],
    ['bi-battery-charging', 'Nobreak'], ['bi-lightning-charge', 'Fonte / carregador'], ['bi-plug', 'Cabo / plugue'], ['bi-outlet', 'Tomada / régua'],
    ['bi-hdmi', 'HDMI'], ['bi-displayport', 'DisplayPort'], ['bi-usb-c', 'USB-C'], ['bi-usb-plug', 'Cabo USB'], ['bi-thunderbolt', 'Thunderbolt']]],
  ['Peças e armazenamento', [['bi-cpu', 'Processador'], ['bi-memory', 'Memória RAM'], ['bi-gpu-card', 'Placa de vídeo'], ['bi-motherboard', 'Placa-mãe'],
    ['bi-fan', 'Cooler'], ['bi-device-ssd', 'SSD'], ['bi-device-hdd', 'HD'], ['bi-nvme', 'NVMe'], ['bi-usb-drive', 'Pendrive'],
    ['bi-sd-card', 'Cartão de memória'], ['bi-pci-card-network', 'Placa de rede'], ['bi-battery-full', 'Bateria']]],
  ['Caixa e loja', [['bi-calculator', 'Calculadora'], ['bi-cash-stack', 'Gaveta de dinheiro'], ['bi-credit-card', 'Maquininha de cartão'],
    ['bi-receipt', 'Bobina / cupom'], ['bi-receipt-cutoff', 'Comprovante'], ['bi-tags', 'Etiquetas'], ['bi-tag', 'Etiqueta'], ['bi-cart', 'Carrinho']]],
  ['Consumíveis e ferramentas', [['bi-droplet-half', 'Toner / tinta'], ['bi-droplet', 'Limpeza'], ['bi-file-earmark-text', 'Papel'],
    ['bi-journal-text', 'Caderno'], ['bi-clipboard', 'Prancheta'], ['bi-pen', 'Caneta'], ['bi-scissors', 'Abraçadeira / tesoura'],
    ['bi-tools', 'Ferramentas'], ['bi-screwdriver', 'Chave de fenda'], ['bi-wrench-adjustable', 'Chave inglesa'],
    ['bi-thermometer-half', 'Pasta térmica'], ['bi-lightbulb', 'Lâmpada'], ['bi-lamp', 'Luminária']]],
  ['Outros', [['bi-box-seam', 'Caixa'], ['bi-box', 'Pacote'], ['bi-boxes', 'Kit'], ['bi-archive', 'Arquivo'], ['bi-bag', 'Bolsa / mochila'],
    ['bi-key', 'Chave'], ['bi-shield-lock', 'Segurança'], ['bi-fingerprint', 'Biometria'], ['bi-truck', 'Entrega'], ['bi-gear', 'Configuração'],
    ['bi-easel', 'Quadro'], ['bi-grid-3x3-gap', 'Outros']]],
];
const ICONES_ORDEM = ICONES_LISTA.flatMap(([, l]) => l.map(([ic]) => ic));
const iconeNome = (ic) => { for (const [, l] of ICONES_LISTA) { const x = l.find(([i]) => i === ic); if (x) return x[1]; } return ''; };
// Escolher ícone: html(atual, { auto }) monta a grade (auto = { icone, rotulo }: o botão "Automático");
//   ligar(raiz, aoEscolher) liga os cliques e a busca. aoEscolher(icone) recebe '' quando volta para o automático.
const IconePicker = {
  html(atual, { auto = null, id = 'ico' } = {}) {
    const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return `<div class="ico-pick" data-ico-pick="${esc(id)}">
      <div class="iv-busca ico-pick-busca"><i class="bi bi-search"></i><input class="form-control form-control-sm" data-ico-q placeholder="Buscar ícone (ex.: impressora, cabo, toner)" aria-label="Buscar ícone"></div>
      ${auto ? `<button type="button" class="ico-pick-auto ${!atual ? 'on' : ''}" data-ico="" aria-pressed="${!atual}"><i class="bi ${esc(auto.icone)}"></i><span>${esc(auto.rotulo || 'Automático')}</span></button>` : ''}
      ${ICONES_LISTA.map(([g, l]) => `<div class="ico-pick-grupo"><span class="ico-pick-gt">${esc(g)}</span><div class="ico-pick-grade">${l.map(([ic, n]) => `
        <button type="button" class="ico-pick-op ${ic === atual ? 'on' : ''}" data-ico="${ic}" data-busca="${esc(norm(`${n} ${g}`))}" title="${esc(n)}" aria-label="${esc(n)}" aria-pressed="${ic === atual}"><i class="bi ${ic}"></i></button>`).join('')}</div></div>`).join('')}
      <div class="ico-pick-vazio d-none">Nenhum ícone com esse nome.</div>
    </div>`;
  },
  ligar(raiz, aoEscolher) {
    const box = raiz.querySelector('.ico-pick') || raiz;
    const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    box.querySelectorAll('[data-ico]').forEach((b) => b.addEventListener('click', () => {
      box.querySelectorAll('[data-ico]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
      aoEscolher(b.dataset.ico);
    }));
    const q = box.querySelector('[data-ico-q]');
    q?.addEventListener('input', () => {
      const t = norm(q.value.trim());
      let algum = false;
      box.querySelectorAll('.ico-pick-grupo').forEach((g) => {
        let n = 0;
        g.querySelectorAll('.ico-pick-op').forEach((b) => { const ok = !t || b.dataset.busca.includes(t); b.classList.toggle('d-none', !ok); if (ok) n += 1; });
        g.classList.toggle('d-none', !n); if (n) algum = true;
      });
      box.querySelector('.ico-pick-auto')?.classList.toggle('d-none', !!t);
      box.querySelector('.ico-pick-vazio').classList.toggle('d-none', algum);
    });
  },
};
window.ICONES_LISTA = ICONES_LISTA; window.ICONES_ORDEM = ICONES_ORDEM; window.iconeNome = iconeNome; window.IconePicker = IconePicker;

// Ícone escolhido no cadastro de materiais: o mesmo nome (material, linha do pedido, item do inventário) usa o mesmo ícone
const MAT_ICONES = {};
const nomeChaveIcone = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();
const iconeEscolhido = (nome) => (nome ? MAT_ICONES[nomeChaveIcone(nome)] || null : null);
async function carregarIconesMat() {
  try {
    const l = await API.get('/materials/icones');
    Object.keys(MAT_ICONES).forEach((k) => delete MAT_ICONES[k]);
    l.forEach((m) => { if (m.icone) MAT_ICONES[nomeChaveIcone(m.name)] = m.icone; });
  } catch { /* sem a lista: fica o ícone pelo nome */ }
}
window.iconeEscolhido = iconeEscolhido; window.carregarIconesMat = carregarIconesMat;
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
  // (07/12/2026) quem pediu precisa de um equipamento reserva enquanto este está no conserto
  reserva: () => '<span class="mt-reserva" title="A TI leva um equipamento parecido para usar enquanto este estiver no conserto (dá para mandar pelo Adicionar item do chamado)"><i class="bi bi-arrow-left-right"></i> Precisa de equipamento reserva</span>',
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
        ${m.precisa_reserva && !fim ? ManutUI.reserva() : ''}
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
    if (!Inv.ligado()) return null; // (22/12/2026) inventário desligado: o local fica só como texto
    const u = API.user || {};
    const can = (p) => Roles.can(u, p);
    if (a.entity_id === null && !a.location_id) {
      return (can('inventory.manage') && (Roles.isMaster(u) || can('ticket.view_all'))) ? '#/inventario-teste/orcim' : null;
    }
    const loc = Item.campo(a, 'location_id', 'asset_location_id');
    if (!loc) return null;
    if (can('inventory.view') || can('stock.withdraw')) return `#/inventario-teste/inventario?local=${loc}`;
    return null;
  },

  link(href, html, titulo, classe) {
    return href
      ? `<span class="${classe} it-link" role="link" tabindex="0" data-href="${esc(href)}" title="${esc(titulo)}">${html}</span>`
      : `<span class="${classe}" title="${esc(titulo)}">${html}</span>`;
  },

  // com quem o item está, do maior para o menor: "Setor · Pessoa" (28/12/2026)
  comQuem(a) {
    const r = Item.campo(a, 'responsible_name') || ''; const p = a.dono_nome ? `${a.dono_nome} · ` : '';
    return p && r.startsWith(p) ? `${r.slice(p.length)} · ${a.dono_nome}` : r;
  },

  // Só os selos (sem ícone e nome). op: { estado, local, etiqueta, etapa, semEtiqueta, pessoa (false: sem quem está com ele) }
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
      partes.push(Item.link('#/inventario-teste/manutencao', `<i class="bi ${ic}"></i>${esc(n)}`, `Em manutenção: ${n}`, `mt-tag mt-${esc(manutSt)} it-etapa it-est`));
    } else if (o.estado && st && !temEtapa) {
      partes.push(`<span class="est est-${esc(st)} it-est" title="Estado: ${esc(INV_STATUS[st] || st)}"><i class="bi ${INV_ESTADO_ICONE[st] || 'bi-dot'}"></i>${esc(INV_STATUS_CURTO[st] || st)}</span>`);
    }
    if (o.local) {
      const orcim = a.entity_id === null && !a.location_id;
      const nome = orcim ? 'Estoque da ORCIM' : Item.campo(a, 'location_name', 'asset_location_name', 'posto');
      // com um setor ou uma pessoa: o selo vem depois do local, que continua contando o item
      const dono = !orcim && o.pessoa !== false && Item.comQuem(a);
      if (nome) {
        const empresa = Item.campo(a, 'entity_name', 'empresa');
        // ainda não chegou (na ORCIM ou comprado): o posto é o destino, "→ Posto X"
        const vem = !orcim && ['READY', 'ORDERED'].includes(st);
        partes.push(Item.link(Item.linkLocal(a), `<i class="bi ${orcim ? 'bi-boxes' : vem ? 'bi-arrow-right' : 'bi-geo-alt-fill'}"></i>${esc(nome)}`,
          orcim ? 'Abrir o Estoque da ORCIM' : vem ? `Vai para ${nome}${empresa ? ` (${empresa})` : ''}: ainda não chegou (${st === 'READY' ? 'está na ORCIM' : 'comprado, a caminho da ORCIM'})`
            : `Ver os itens de ${nome}${empresa ? ` (${empresa})` : ''}`, `it-chip it-local${orcim ? ' it-orcim' : ''}${vem ? ' it-vem' : ''}`));
      }
      if (dono) partes.push(`<span class="it-chip it-dono" title="Fica com ${esc(dono)}"><i class="bi bi-person-fill"></i>${esc(dono)}</span>`);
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
    const podeAbrir = o.link && id && Inv.ligado() && Roles.can(API.user || {}, 'inventory.view');
    const nomeHtml = podeAbrir
      ? Item.link(`#/inventory/${id}`, esc(nome), 'Abrir a ficha do item', 'it-nome')
      : `<b class="it-nome">${esc(nome)}</b>`;
    // item de pedido (tem tipo de material): o ícone ganha a cor do grupo, como no inventário (sem precisar da etiqueta
    //   Consumível/Periférico) e o ícone pelo nome (cabo, fone, papel...); consumível usa o ícone de Consumíveis do menu
    const consumivel = a.tipo === 'consumivel' && window.MAT_TIPOS;
    const grupo = Item.grupoMat(a);
    const icone = op.icone || iconeEscolhido(nome) || (consumivel ? (INV_GRUPO[tipo] === 'consumivel' && INV_ICONES[tipo]) || MAT_TIPOS.consumivel.icone
      : grupo && typeof Jogo !== 'undefined' ? Jogo.icone({ name: nome, type: tipo }) : Item.icone(tipo));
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
Item.ehEquipamento = (a) => !!a.asset_tag || !!a.etiqueta_empresa || (a.controle !== 'quantidade' && !['periferico', 'consumivel'].includes(INV_GRUPO[a.type]) && !CONSUMIVEL_NOME.test(a.name || ''));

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
//   extra: HTML com uma escolha a mais (name="ig-dest"), devolvida em destino
Item.transferirPessoa = ({ nome, de, para, telefone, nomeLivre, extra = '' }) => new Promise((resolve) => {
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
      <input class="form-control form-control-sm" data-tel maxlength="40" value="${esc(telefone || '')}" placeholder="(31) 99999-9999">${extra}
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
  const ok = md.querySelector('[data-ok]'); const voltar = md.querySelector('[data-voltar]'); const destino = () => md.querySelector('input[name="ig-dest"]:checked')?.value || '';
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
    r = { nome: n, telefone: tel, destino: destino() }; bm.hide();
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
// ícone do material (sem foto): o escolhido no cadastro; senão, consumível usa o ícone da categoria dele (ou o de
//   Consumíveis do menu) e os outros vão pelo nome (mouse, notebook...) ou pela categoria
//   (op.auto: só o automático, sem o escolhido; é o que o cadastro mostra no botão "Automático")
const matIcone = (m, op = {}) => {
  if (!m) return 'bi-box-seam';
  if (m.icone && !op.auto) return m.icone;
  const escolhido = op.auto ? null : iconeEscolhido(m.name);
  if (escolhido) return escolhido;
  if (m.tipo === 'consumivel') return (m.asset_type && INV_ICONES[m.asset_type]) || MAT_TIPOS.consumivel.icone;
  if (typeof Jogo !== 'undefined') return Jogo.icone({ name: m.name || '', type: m.asset_type || InvCat.padraoDoTipo(m.tipo), semEscolhido: !!op.auto });
  return (MAT_TIPOS[m.tipo] || {}).icone || 'bi-box-seam';
};
window.matFotoUrl = matFotoUrl; window.matIcone = matIcone;

// detalhe da linha do pedido: a metragem do cabo ou a impressora do toner / cilindro
const matDetalhe = (m) => (m && m.detalhe ? `<span class="mt-det" title="${esc(m.detalhe)}"><i class="bi ${/impressora/i.test(m.detalhe) ? 'bi-printer' : 'bi-rulers'}"></i>${esc(m.detalhe)}</span>` : '');
window.matDetalhe = matDetalhe;

// ---------------------------------------------------------------
// Catálogo em 3 abas (Equipamentos, Periféricos, Consumíveis) e, em cada aba, as categorias com ícone (07/12/2026).
//   No Abrir chamado (pedido de material) e quando a ORCIM cadastra um item (Novo item e Registrar no Estoque da ORCIM).
// ---------------------------------------------------------------
// as categorias no <select>, separadas pelos 3 tipos
InvCat.opcoes = (sel) => ['equipamento', 'periferico', 'consumivel'].map((g) => {
  const cs = InvCat.lista.filter((c) => c.grupo === g);
  return cs.length ? `<optgroup label="${MAT_TIPOS[g].plural}">${cs.map((c) => `<option value="${esc(c.chave)}" ${c.chave === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</optgroup>` : '';
}).join('');
const CatalogoAbas = {
  TIPOS: ['equipamento', 'periferico', 'consumivel'],
  catDe: (m) => m.asset_type || InvCat.padraoDoTipo(m.tipo),
  semAcento: (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
  // as categorias do tipo que têm material, na ordem do cadastro, com quantos materiais cada uma tem
  categorias(materiais, tipo) {
    const conta = {};
    materiais.filter((m) => m.tipo === tipo).forEach((m) => { const k = CatalogoAbas.catDe(m); conta[k] = (conta[k] || 0) + 1; });
    const conhecidas = InvCat.lista.filter((c) => conta[c.chave]).map((c) => ({ ...c, n: conta[c.chave] }));
    const resto = Object.keys(conta).filter((k) => !conhecidas.some((c) => c.chave === k))
      .map((k) => ({ chave: k, nome: INV_TYPES[k] || 'Outros', icone: INV_ICONES[k] || 'bi-box', n: conta[k] }));
    return [...conhecidas, ...resto];
  },
  // os botões das categorias ("Todas" + cada uma); com uma categoria só, não precisa
  chips(cats, atual) {
    if (cats.length < 2) return '';
    const total = cats.reduce((s, c) => s + c.n, 0);
    return [`<button type="button" class="${!atual ? 'on' : ''}" data-cat=""><i class="bi bi-grid"></i> Todas <small>${total}</small></button>`,
      ...cats.map((c) => `<button type="button" class="${atual === c.chave ? 'on' : ''}" data-cat="${esc(c.chave)}"><i class="bi ${esc(c.icone || 'bi-box')}"></i> ${esc(c.nome)} <small>${c.n}</small></button>`)].join('');
  },
  // o seletor completo (abas, busca, categorias e a grade) dentro de box; aoEscolher(material) ao clicar num item
  //   marcado(material): para marcar vários. Cada item vira liga/desliga, e o visto acompanha o que a janela diz que está marcado
  //   aoEscrever(texto): oferece pôr o que não está no catálogo
  montar(box, materiais, { aoEscolher, tipo, vazio, marcado, aoEscrever } = {}) {
    let t = CatalogoAbas.TIPOS.includes(tipo) ? tipo : 'equipamento';
    let cat = '';
    box.innerHTML = `<div class="cat-pick">
      <div class="cat-pick-topo"><div class="cat-pick-abas" role="tablist" aria-label="Tipo de item">${CatalogoAbas.TIPOS.map((k) => `<button type="button" role="tab" data-cp-tipo="${k}"><i class="bi ${MAT_TIPOS[k].icone}"></i> ${MAT_TIPOS[k].plural} <small>${materiais.filter((m) => m.tipo === k).length}</small></button>`).join('')}</div>
        <div class="cat-pick-busca"><i class="bi bi-search"></i><input class="form-control form-control-sm" placeholder="Buscar no catálogo" autocomplete="off" aria-label="Buscar no catálogo"></div></div>
      <div class="cat-pick-cats" role="group" aria-label="Categoria"></div><div class="cat-pick-grade"></div></div>`;
    const inp = box.querySelector('input');
    const desenhar = () => {
      const q = CatalogoAbas.semAcento(inp.value.trim());
      box.querySelectorAll('[data-cp-tipo]').forEach((b) => b.classList.toggle('on', !q && b.dataset.cpTipo === t));
      const cats = CatalogoAbas.categorias(materiais, t);
      if (cat && !cats.some((c) => c.chave === cat)) cat = '';
      box.querySelector('.cat-pick-cats').innerHTML = q ? '<span class="cat-pick-dica"><i class="bi bi-search"></i> Buscando nos 3 tipos</span>' : CatalogoAbas.chips(cats, cat);
      const lista = materiais.filter((m) => (q ? CatalogoAbas.semAcento(`${m.name} ${m.description || ''}`).includes(q) : m.tipo === t && (!cat || CatalogoAbas.catDe(m) === cat)));
      box.querySelector('.cat-pick-grade').innerHTML = lista.length
        ? lista.map((m) => `<button type="button" class="cat-pick-it" data-cp-mat="${m.id}" title="${esc(m.description || m.name)}"><i class="bi ${matIcone(m)}"></i><span>${esc(m.name)}</span></button>`).join('')
        : aoEscrever && q ? `<button type="button" class="et-achado et-assim" data-cp-novo data-ux-rotulo="Pôr item fora do catálogo"><span><b>Pôr "${esc(inp.value.trim())}" assim mesmo</b><small>Não está no catálogo</small></span><i class="bi bi-plus-lg" aria-hidden="true"></i></button>` : `<div class="cat-pick-vazio">${vazio || 'Nada aqui. Se não está no catálogo, preencha os campos abaixo.'}</div>`;
      vistos();
    };
    const vistos = () => { if (marcado) box.querySelectorAll('[data-cp-mat]').forEach((b) => { const on = marcado(b.dataset.cpMat); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); };
    box.addEventListener('click', (e) => {
      const tb = e.target.closest('[data-cp-tipo]');
      if (tb) { t = tb.dataset.cpTipo; cat = ''; inp.value = ''; desenhar(); return; }
      const cb = e.target.closest('[data-cat]');
      if (cb) { cat = cb.dataset.cat; desenhar(); return; }
      if (e.target.closest('[data-cp-novo]')) { aoEscrever(inp.value.trim()); inp.value = ''; desenhar(); inp.focus(); return; }
      const mb = e.target.closest('[data-cp-mat]');
      if (!mb) return;
      if (!marcado) { box.querySelectorAll('.cat-pick-it.on').forEach((x) => x.classList.remove('on')); mb.classList.add('on'); }
      const m = materiais.find((x) => String(x.id) === mb.dataset.cpMat);
      if (m && aoEscolher) aoEscolher(m);
      vistos();
    });
    inp.addEventListener('input', desenhar);
    desenhar();
    return { vistos };
  },
  // a caixa "Escolher do catálogo" das janelas de cadastro (abre o seletor quando o catálogo chega)
  caixa: (id) => `<details class="cat-pick-box mb-3" open><summary><i class="bi bi-grid-3x3-gap"></i> Escolher do catálogo
      <small class="text-muted fw-normal">preenche o nome, a categoria e como é contado</small></summary><div id="${id}"></div></details>`,
  ligar(box, aoEscolher, opcoes = {}) {
    if (!box) return;
    API.get('/materials').then((ms) => CatalogoAbas.montar(box, (ms || []).filter((x) => x.active !== false), { aoEscolher, ...opcoes }))
      .catch(() => { box.innerHTML = '<div class="text-muted small">Não deu para carregar o catálogo.</div>'; });
  },
};
window.CatalogoAbas = CatalogoAbas;

// ---------------------------------------------------------------
// (07/12/2026) Janela para escolher itens do catálogo com a quantidade (as 3 abas, categorias e busca do CatalogoAbas).
//   Usada no Abrir chamado ("Incluir pedido de materiais" numa categoria que permite).
//   PedidoItens.escolher({ titulo, texto, itens: [{ m, qtd }] }) -> Promise<[{ m, qtd }] | null (cancelou)>
// ---------------------------------------------------------------
const PedidoItens = {
  escolher({ titulo = 'Pedido de materiais', texto = '', itens = [] } = {}) {
    return new Promise((fim) => {
      const escolhidos = itens.map((x) => ({ m: x.m, qtd: x.qtd }));
      let saida = null;
      const md = document.createElement('div');
      md.className = 'modal fade';
      md.tabIndex = -1;
      md.setAttribute('aria-labelledby', 'pi-tit');
      md.innerHTML = `<div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title" id="pi-tit"><i class="bi bi-bag-plus me-1"></i> ${esc(titulo)}</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body">
          ${texto ? `<p class="small text-muted mb-2">${esc(texto)}</p>` : ''}
          <div id="pi-cat">${esqueleto('mini')}</div>
          <div class="ai-lista mt-3" id="pi-lista" aria-live="polite"></div>
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
          <button type="button" class="btn btn-primary" id="pi-ok"><i class="bi bi-check-lg me-1"></i> Incluir no chamado</button></div>
      </div></div>`;
      document.body.appendChild(md);
      const modal = new bootstrap.Modal(md);
      const lista = md.querySelector('#pi-lista');
      const ok = md.querySelector('#pi-ok');
      const pintar = () => {
        lista.innerHTML = escolhidos.length ? `<div class="ai-tit">No pedido</div>${escolhidos.map((x, i) => `
          <div class="ai-it"><i class="bi ${matIcone(x.m)}"></i><span class="flex-grow-1">${esc(x.m.name)}<small>${esc((MAT_TIPOS[x.m.tipo] || {}).nome || '')}</small></span>
            <span class="ai-qtd"><button type="button" data-menos="${i}" aria-label="Menos um">−</button><input type="number" min="1" max="999" value="${x.qtd}" data-qtd="${i}" aria-label="Quantidade de ${esc(x.m.name)}"><button type="button" data-mais="${i}" aria-label="Mais um">+</button></span>
            <button type="button" class="btn btn-sm btn-link text-danger p-0" data-tira="${i}" aria-label="Tirar ${esc(x.m.name)}"><i class="bi bi-x-lg"></i></button></div>`).join('')}`
          : '<div class="ai-vazio"><i class="bi bi-hand-index"></i> Clique num item do catálogo para pôr no pedido.</div>';
        ok.disabled = !escolhidos.length;
      };
      lista.addEventListener('click', (e) => {
        const b = e.target.closest('[data-menos],[data-mais],[data-tira]');
        if (!b) return;
        if (b.dataset.tira !== undefined) escolhidos.splice(Number(b.dataset.tira), 1);
        else { const x = escolhidos[Number(b.dataset.menos ?? b.dataset.mais)]; x.qtd = Math.min(999, Math.max(1, x.qtd + (b.dataset.mais !== undefined ? 1 : -1))); }
        pintar();
      });
      lista.addEventListener('change', (e) => {
        const inp = e.target.closest('[data-qtd]');
        if (inp) { escolhidos[Number(inp.dataset.qtd)].qtd = Math.min(999, Math.max(1, parseInt(inp.value, 10) || 1)); pintar(); }
      });
      CatalogoAbas.ligar(md.querySelector('#pi-cat'), (mat) => {
        const ja = escolhidos.find((x) => String(x.m.id) === String(mat.id));
        if (ja) ja.qtd = Math.min(999, ja.qtd + 1); else escolhidos.push({ m: mat, qtd: 1 });
        pintar();
      }, { vazio: 'Nada aqui. Se o item não está no catálogo, conte na descrição do chamado.' });
      pintar();
      ok.addEventListener('click', () => { saida = escolhidos; modal.hide(); });
      md.addEventListener('hidden.bs.modal', () => { md.remove(); fim(saida); });
      modal.show();
    });
  },
};
window.PedidoItens = PedidoItens;
