// ---------------------------------------------------------------
// Exemplo do tutorial (03/12/2026): quando o tutorial precisa de um chamado (ou de uma rota) e a pessoa não tem
//   nenhum para mostrar, aparece um de mentira, só na tela dela, enquanto o tutorial está aberto.
//   Funciona por cima do API.request: as leituras recebem o exemplo junto (a lista vazia ganha o chamado de exemplo,
//   a página dele abre com dados prontos) e qualquer gravação nele é recusada ("nada foi salvo").
//   Nada vai para o servidor nem para o banco; ao sair do tutorial, some tudo.
// ---------------------------------------------------------------
const Exemplo = (() => {
  const ID = 900000001; // o chamado de exemplo
  const ROTA = 900000002; // a rota de exemplo
  let estado = null; // { estado: 'novo'|'comigo'|'aprovar'|'fechado', forcado, rota }
  let cache = null; // o chamado montado (um por tutorial)
  const original = API.request.bind(API);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const agora = () => new Date();
  const horasAtras = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const diasFrente = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  const eu = () => API.user || {};
  const equipe = () => Roles.isMaster(eu()) || ['admin', 'moderator', 'technician'].includes(eu().role);
  const pode = (p) => Roles.isMaster(eu()) || Roles.can(eu(), p);

  // o chamado de exemplo, do jeito que o servidor devolve, para o estado pedido e o perfil de quem vê
  //   qual: 'novo' | 'comigo' | 'aprovar' | 'fechado'; com "meu_" na frente ('meu_novo', 'meu_fechado') o chamado é de quem vê
  function montarChamado(qualPedido = 'novo') {
    const u = eu();
    const meuProprio = String(qualPedido).startsWith('meu_');
    const qual = String(qualPedido).replace(/^meu_/, '');
    const daEquipe = equipe() && !meuProprio;
    // quem vê é da equipe: o chamado é de uma pessoa de exemplo; quem vê abriu chamados: o chamado é dele
    //   ("aprovar": sempre o chamado de quem vê, esperando a aprovação dela, para mostrar a caixa de aprovar)
    const pedinte = daEquipe && qual !== 'aprovar' ? { id: 0, name: 'Maria (exemplo)', role: 'client', level: 1 } : { id: u.id, name: u.name || 'Você', role: u.role, level: u.client_level };
    const comigo = qual === 'comigo';
    const tecnico = comigo && daEquipe ? { id: u.id, name: u.name } : qual === 'novo' ? null : { id: 0, name: 'Técnico de exemplo' };
    const status = { novo: 1, comigo: 3, aprovar: 5, fechado: 6 }[qual] || 1;
    const t = {
      id: ID, number: '#EXEMPLO', title: 'Exemplo do tutorial: a impressora do escritório não imprime',
      description: 'A impressora do escritório parou de imprimir hoje cedo. Já desliguei e liguei de novo e não voltou.',
      status, priority: 2, impact_id: 0, impact_name: 'Operação prejudicada', impact_description: 'Dá para trabalhar, mas atrapalha.',
      category_mode: 'simple', display_category: 'Impressora ou impressão', simple_category_name: 'Impressora ou impressão', simple_category_icon: '🖨️',
      category_name: 'Impressora', category_path: 'Hardware > Impressora', category_id: null, simple_category_id: null, display_simple_id: null,
      entity_id: u.entity_id || null, entity_name: u.entity_name || 'Empresa de exemplo', requester_entity: u.entity_name || 'Empresa de exemplo',
      location_id: null, location_name: u.location_name || 'Posto de exemplo', location_code: null, local_detalhe: 'Escritório',
      requester_id: pedinte.id, requester_name: pedinte.name, requester_role: pedinte.role, requester_level: pedinte.level, requester_email: null,
      solicitante_nome: null, solicitante_contato: null, melhor_horario: 'Depois das 14h',
      // o contato de quem pediu (o botão do WhatsApp do exemplo não abre nada)
      contato_nome: pedinte.name, contato_cargo: 'Gerente', contato_whatsapp: '31900000000',
      assigned_user_id: tecnico ? tecnico.id : null, assigned_name: tecnico ? tecnico.name : null, assigned_role: tecnico ? 'technician' : null,
      assigned_at: tecnico ? horasAtras(2) : null, assigned_moderator_id: null, moderator_name: null,
      created_at: horasAtras(3), updated_at: horasAtras(1), needed_by: diasFrente(2), due_at: null, estimated_at: null,
      resolved_at: status >= 5 ? horasAtras(1) : null, resolved_by_id: null, resolved_by_name: status >= 5 ? 'Técnico de exemplo' : null,
      closed_at: status === 6 ? horasAtras(0.5) : null, reopen_until: status === 6 ? diasFrente(3) : null,
      resolution_notes: status >= 5 ? 'O cabo de rede da impressora estava solto. Prendi o cabo e imprimi uma página de teste.' : null,
      resolution_cause_id: null, resolution_cause_name: status >= 5 ? 'Cabo solto' : null,
      approval: '—', approval_status: qual === 'aprovar' ? 'pending' : null,
      approval_comment: qual === 'aprovar' ? 'O cabo de rede estava solto: prendi e imprimi uma página de teste. Pode conferir?' : null,
      approval_requested_at: qual === 'aprovar' ? horasAtras(1) : null, approval_requested_by_name: 'Técnico de exemplo',
      awaiting_evaluation: false, avaliacao_nota: null, avaliacao_comentario: null, requester_rating: null,
      asset_id: null, asset_name: null, asset_tag: null, asset_nao_aplica: true, asset_pendente: false,
      paused_at: null, pause_reason: null, pause_until: null, closed_by_requester: false, via_whatsapp: false,
      origem: null, id_externo: null, entregas_pendentes: 0, manutencoes: [], materials: [], attachments: [],
      // (07/12/2026) para os tutoriais dos fluxos novos: um observador e o checklist "Antes de abrir" que quem pediu fez
      watchers: [{ id: '0', name: 'Gestor de exemplo', papel: 'Gestor', location_name: null, added_by_name: pedinte.name, active: true }], watcher_ids: [],
      antes_de_abrir: { resultado: 'abriu', categoria_nome: 'Impressora ou impressão', user_name: pedinte.name, segundos: 240, passos: [
        { texto: 'A impressora está ligada? Veja se tem papel na bandeja e se não ficou papel preso.', resposta: 'fiz' },
        { texto: 'Confira os cabos: o da tomada e o cabo USB ou de rede, bem encaixados.', resposta: 'fiz' },
        { texto: 'Desligue a impressora, espere 30 segundos e ligue de novo.', resposta: 'fiz' },
        { texto: 'No computador, cancele os documentos parados na fila e mande imprimir de novo.', resposta: 'nao' }] },
      exemplo: true,
    };
    const equipeVe = equipe();
    t.can = {
      triage: equipeVe && pode('ticket.triage'), assign: daEquipe && pode('ticket.assign'),
      take: daEquipe && pode('ticket.take') && !tecnico && status < 5,
      edit: daEquipe, status: daEquipe && (pode('ticket.status_any') || (comigo && pode('ticket.work'))),
      resolve: daEquipe && (pode('ticket.status_any') || (comigo && pode('ticket.work'))),
      needs_approval: !pode('ticket.resolve_direct'), approve: !daEquipe || qual === 'aprovar', cancel: pode('ticket.cancel'),
      internal_notes: daEquipe && pode('ticket.internal'), manager_note: pode('ticket.manager_note'), rating: pode('ticket.rating'), estimate: daEquipe,
      add_items: daEquipe && status < 6, watchers: false, watchers_remove: false,
    };
    const msg = (id, kind, quem, papel, content, h) => ({ id: String(id), ticket_id: String(ID), user_id: String(quem.id ?? 0), kind, content, new_status: null,
      created_at: horasAtras(h), autor_externo: null, id_externo: null, author_name: quem.name, author_role: papel, author_level: 1,
      author_entity: papel === 'client' ? t.entity_name : null, author_local: papel === 'client' ? t.location_name : null });
    const tec = tecnico || { id: 0, name: 'Técnico de exemplo' };
    t.messages = [msg(1, 'comment', pedinte, pedinte.role || 'client', t.description, 3)];
    if (status >= 2) {
      t.messages.push(msg(2, 'system', tec, 'technician', `${tec.name} assumiu o chamado.`, 2));
      t.messages.push(msg(3, 'comment', tec, 'technician', 'Bom dia! Aparece alguma luz piscando na impressora? Pode mandar uma foto do painel dela?', 1.8));
      t.messages.push(msg(4, 'comment', pedinte, pedinte.role || 'client', 'A luz de rede está apagada. Mandei a foto nos anexos.', 1.5));
      if (daEquipe && pode('ticket.internal')) t.messages.push(msg(5, 'internal', tec, 'technician', 'Nota interna (só a equipe vê): provável cabo de rede. Levar um cabo reserva.', 1.4));
    }
    if (status >= 5) t.messages.push(msg(6, 'system', tec, 'technician', `${tec.name} resolveu o chamado.`, 1));
    t.history = [{ id: '1', ticket_id: String(ID), user_id: String(pedinte.id), action: 'created', old_value: null, new_value: t.impact_name, created_at: t.created_at, user_name: pedinte.name }];
    t.status_history = [{ id: '1', ticket_id: String(ID), old_status: null, new_status: 1, user_id: String(pedinte.id), created_at: t.created_at }];
    if (status > 1) t.status_history.push({ id: '2', ticket_id: String(ID), old_status: 1, new_status: status, user_id: String(tec.id), created_at: horasAtras(1) });
    return t;
  }

  // a rota de exemplo: hoje, agendada, com até 2 locais de verdade (com coordenadas) e o chamado de exemplo na 1ª parada
  let locaisRota = [];
  function montarRota() {
    const u = eu();
    const paradas = locaisRota.map((l, i) => ({ location_id: l.id, location_name: l.name, city: l.city, address: l.address,
      latitude: l.latitude, longitude: l.longitude, entity_id: l.entity_id, ordem: i + 1 }));
    return { id: ROTA, data: new Date().toLocaleDateString('sv-SE'), nota: 'Rota de exemplo do tutorial', status: 'agendada',
      technician_id: u.id, technician_name: u.name, created_by: u.id, created_by_name: u.name, created_at: agora().toISOString(),
      itens_fora: [], manut_fora: [], chamados_fora: [], paradas, eventos: [], hoje: new Date().toLocaleDateString('sv-SE'),
      pode_agendar: true, pode_editar: false, n_chamados: 1, n_itens: 0, exemplo: true };
  }
  // o chamado de exemplo como aparece no Score de urgência e nas paradas da rota
  const chamadoDaParada = () => ({ id: ID, number: '#EXEMPLO', title: 'Exemplo do tutorial: a impressora do escritório não imprime', priority: 2,
    impact_name: 'Operação prejudicada', category_name: 'Impressora ou impressão', assigned_name: null, dias_atraso: 0, dias_para_prazo: 2,
    score: 1.5, status: 1, materiais: [
      { id: 990001, name: 'Exemplo: cabo de rede 3 m', unit: 'un', quantity: 1, status: 'chegou', detalhe: null, tipo: 'periferico', asset_type: 'OTHER', destino: 'orcim', etapas: {} },
      { id: 990002, name: 'Exemplo: toner da impressora', unit: 'un', quantity: 2, status: 'solicitado', detalhe: null, tipo: 'consumivel', asset_type: 'OTHER', destino: 'nenhum', etapas: {} },
    ] });

  const recusa = () => { const e = new Error('É só um exemplo do tutorial: nada foi salvo.'); e.status = 0; e.exemplo = true; return e; };

  // (03/12/2026) os outros exemplos, por tipo de tela: cada um entra só quando a lista dela vem vazia
  //   e some ao sair do tutorial. FALSOS[tipo] = { caminhos que respondem, montar(), quando a lista está vazia }
  const AVISO = 900000003;
  function montarAviso() {
    const u = eu();
    return { id: AVISO, titulo: 'Exemplo do tutorial: sistema fora do ar sábado, 8h às 10h', exemplo: true,
      mensagem: 'Vamos atualizar o sistema. Nesse horário, abra chamados pelo WhatsApp da TI.', frequencia: 'imediato', dias_semana: [], dia_mes: null,
      inicio: new Date().toLocaleDateString('sv-SE'), fim: diasFrente(7), trava_segundos: 5, votacao: true, publico: 'todos', status: 'publicado',
      publicado_em: horasAtras(2), criado_por: u.id, criado_por_nome: u.name || 'Você', created_at: horasAtras(3), updated_at: horasAtras(2),
      anexos: [], viram: 12, votos_cima: 9, votos_baixo: 1, downloads: 4 };
  }
  function relatorioAviso() {
    const a = montarAviso();
    const ev = (n, quem, acao, h, extra = {}) => ({ id: String(n), user_id: String(n), user_nome: quem, local_nome: 'Posto de exemplo', acao, created_at: horasAtras(h), ...extra });
    return { aviso: { ...a, anexos: [] }, resumo: { viram: 12, exibicoes: 12, fecharam: 11, tempo_medio: 14, votos_cima: 9, votos_baixo: 1, downloads: 4 },
      downloads: [], votos: [{ user_id: '1', user_nome: 'Maria (exemplo)', voto: 1, updated_at: horasAtras(1.5) }, { user_id: '2', user_nome: 'João (exemplo)', voto: -1, updated_at: horasAtras(1.2) }],
      eventos: [ev(1, 'Maria (exemplo)', 'exibido', 1.6), ev(1, 'Maria (exemplo)', 'voto_cima', 1.5), ev(1, 'Maria (exemplo)', 'fechado', 1.5, { segundos: 12 }),
        ev(2, 'João (exemplo)', 'exibido', 1.3), ev(2, 'João (exemplo)', 'voto_baixo', 1.2), ev(2, 'João (exemplo)', 'fechado', 1.2, { segundos: 7 })] };
  }
  let extras = new Set(); // tipos de exemplo ligados neste tutorial (além do chamado e da rota)

  // ---- inventário: um item em uso e um guardado no Estoque de T.I. do local que a tela pedir ----
  const ITEM_A = 900000004; const ITEM_E = 900000005; const ITEM_O = 900000008;
  const MANUT = 900000007; const FEED = 900000009;
  let locais = []; // os locais de verdade (para pôr o exemplo num local que existe)
  let locItem = null; // o local em que o exemplo do inventário apareceu
  const localDe = (id) => locais.find((l) => String(l.id) === String(id)) || locais.find((l) => String(l.id) === String(eu().location_id)) || locais[0] || {};
  function montarItem(qual, loc) {
    const l = loc || localDe(locItem);
    const ativo = qual === ITEM_A;
    const base = {
      id: String(qual), entity_id: l.entity_id != null ? String(l.entity_id) : (eu().entity_id || null), asset_tag: ativo ? 'ORC-EX01' : 'ORC-EX02',
      name: ativo ? 'Exemplo do tutorial: computador do caixa' : 'Exemplo do tutorial: impressora térmica', type: ativo ? 'COMPUTER' : 'PRINTER',
      status: ativo ? 'OPERATING' : 'STOCK', manufacturer: ativo ? 'Dell' : 'Epson', model: ativo ? 'OptiPlex 3080' : 'TM-T20', serial_number: ativo ? 'EX123456' : 'EX654321',
      description: null, location: null, department: null, responsible_user_id: null, purchase_date: null, warranty_expiration: null,
      notes: 'Item de mentira do tutorial: nada é salvo.', primary_photo_id: null, last_seen_at: null, created_by: null,
      created_at: horasAtras(24 * 30), updated_at: horasAtras(24), next_maintenance_date: null, toner: null, cilindro: null,
      maintenance_alert_notified_date: null, next_maintenance_notes: null, location_id: l.id != null ? String(l.id) : null, price: null,
      anydesk_id: null, mac_address: null, memory_info: null, hd_info: null, cpu_info: null, os_info: null, license_info: null, ip_address: null,
      webcam: null, eth_port: null, controle: 'unidade', quantity: 1, dono_nome: null, dono_telefone: null, etiqueta_empresa: null,
      fornecedor: null, nota_fiscal: null, entity_name: l.entity_name || eu().entity_name || 'Empresa de exemplo', responsible_name: null, dono_contato: null,
      location_name: l.name || 'Local de exemplo', photos_count: 0, display_photo_id: null, agent_status: null, agent_last_seen: null,
      pedido_status: null, pedido_ticket_id: null, manut_id: null, manut_status: null, manut_vezes: 0, tem_senha_anydesk: false, tem_acesso_mestre: false,
      exemplo: true,
    };
    if (qual === ITEM_A && extras.has('sem_etiqueta')) base.asset_tag = null;
    if (qual === ITEM_O) Object.assign(base, { entity_id: null, location_id: null, name: 'Exemplo do tutorial: mouse USB', type: 'PERIPHERAL', asset_tag: 'ORC-EX03', model: 'Logitech M90', criado_por: null });
    return base;
  }
  const detalheItem = (qual) => ({ ...montarItem(qual), agent: null, computer: null, gpu: [], history: [], maintenances: [], memory: [], movements: [],
    network: [], photos: [], software: [], storage: [], tickets: [] });

  // ---- pedidos de material: um pedido com um item em cada etapa (atender, receber, separado e a caminho) ----
  function montarPedido(meu) {
    const l = localDe(eu().location_id);
    const mat = (id, name, unit, quantity, status, h, extra = {}) => ({ id, name, unit, quantity, detalhe: null, status, status_at: h != null ? horasAtras(h) : null,
      destino: status === 'solicitado' ? 'nenhum' : 'orcim', asset_id: null, asset_ids: [], asset_type: 'OTHER', price: status === 'solicitado' ? null : 45.9,
      fornecedor: null, nota_fiscal: null, para_user_id: null, para_nome: null, location_id: null, location_name: null,
      etapas: h != null ? { [status]: horasAtras(h) } : {}, rota: null, previsao: status === 'rota' ? diasFrente(0) : null, origem_orcim: status !== 'solicitado',
      origem_local: false, tipo: 'consumivel', sugestao: false, ...extra });
    const materiais = [
      mat(1, 'Exemplo: toner da impressora', 'un', 2, 'solicitado', null),
      mat(2, 'Exemplo: bobina do PDV', 'un', 5, 'comprado', 20),
      mat(3, 'Exemplo: cabo de rede 3 m', 'un', 1, 'chegou', 6),
      mat(4, 'Exemplo: papel A4', 'resma', 1, 'rota', 2),
    ];
    const p = { id: String(ID), number: '#EXEMPLO', title: 'Exemplo do tutorial: requisição de materiais', status: 2, priority: 1, created_at: horasAtras(26),
      needed_by: diasFrente(1), entity_id: l.entity_id != null ? String(l.entity_id) : null, location_id: l.id != null ? String(l.id) : null,
      requester_id: String(meu ? eu().id : 0), entity_name: l.entity_name || 'Empresa de exemplo', location_name: l.name || 'Local de exemplo',
      requester_name: meu ? eu().name : 'Maria (exemplo)', assigned_name: 'Técnico de exemplo', novidade: meu, materiais, exemplo: true };
    return p;
  }
  // ---- manutenção: um equipamento em conserto ----
  function montarManut(minha) {
    const l = localDe(eu().location_id);
    return { id: String(MANUT), asset_id: String(ITEM_A), ticket_id: String(ID), entity_id: l.entity_id != null ? String(l.entity_id) : null,
      location_id: l.id != null ? String(l.id) : null, problema: 'Exemplo do tutorial: o computador do caixa não liga', status: 'em_conserto',
      etapas: { pedida: horasAtras(48), retirada: horasAtras(30), em_conserto: horasAtras(20) }, previsao: diasFrente(2), solucao: null,
      pedido_por: String(minha ? eu().id : 0), created_at: horasAtras(48), status_at: horasAtras(20), name: 'Exemplo do tutorial: computador do caixa',
      asset_tag: 'ORC-EX01', type: 'COMPUTER', asset_status: 'REPAIR', controle: 'unidade', quantity: 1, location_name: l.name || 'Local de exemplo',
      latitude: l.latitude || null, longitude: l.longitude || null, entity_name: l.entity_name || 'Empresa de exemplo',
      pedido_por_name: minha ? eu().name : 'Maria (exemplo)', ticket_title: 'Exemplo do tutorial: manutenção do computador', ticket_status: 3, ticket_priority: 2,
      assigned_name: 'Técnico de exemplo', manut_vezes: 1, novidade: false, exemplo: true };
  }
  // ---- um feedback (o mestre vê na lista) ----
  const montarFeedback = () => ({ id: String(FEED), user_id: '0', user_nome: 'Maria (exemplo)', perfil: 'Usuário', local_nome: 'Posto de exemplo', tipo: 'sugestao',
    texto: 'Exemplo do tutorial: seria bom ver no celular quando a TI vai chegar.', tela: '#/visitas', tela_nome: 'Visitas da TI', lido: false, lido_em: null,
    situacao: 'novo', situacao_em: null, situacao_por_nome: null, versao: 'v1.0.0 · exemplo', versao_data: horasAtras(48), created_at: horasAtras(3), teste_id: null, teste_nome: null });
  const IDS_FALSOS = [ITEM_A, ITEM_E, ITEM_O, MANUT, FEED, AVISO].map(String);

  API.request = async function request(method, url, body, isForm) {
    if (!estado) return original(method, url, body, isForm);
    const caminho = String(url).split('?')[0];
    const doExemplo = caminho === `/tickets/${ID}` || caminho.startsWith(`/tickets/${ID}/`) || caminho === `/rotas/${ROTA}` || caminho.startsWith(`/rotas/${ROTA}/`)
      || caminho.startsWith(`/avisos/${AVISO}`) || IDS_FALSOS.some((x) => caminho.includes(`/${x}`));
    if (doExemplo && method !== 'GET') throw recusa();
    // mexer num item de exemplo (arrastar, dar baixa, separar): o id vai no corpo
    if (method !== 'GET' && body && !isForm && IDS_FALSOS.concat(String(ID)).some((x) => JSON.stringify(body).includes(x))) throw recusa();
    if (method !== 'GET') return original(method, url, body, isForm);
    if (caminho === `/tickets/${ID}`) return clone(cache || (cache = montarChamado(estado.estado)));
    if (caminho.startsWith(`/tickets/${ID}/`)) return [];
    if (caminho === `/rotas/${ROTA}`) return clone(montarRota());
    if (caminho === `/avisos/${AVISO}`) return montarAviso();
    if ([ITEM_A, ITEM_E, ITEM_O].some((x) => caminho === `/inventory/assets/${x}`)) return detalheItem(Number(caminho.split('/').pop()));
    if ([ITEM_A, ITEM_E, ITEM_O].some((x) => caminho.startsWith(`/inventory/assets/${x}/`) || caminho.startsWith(`/stock/${x}/`))) return [];
    if (caminho === `/avisos/${AVISO}/relatorio`) return relatorioAviso();
    const r = await original(method, url, body, isForm);
    try {
      // pop-ups de avisos: a lista vazia ganha o pop-up de exemplo (configuração e relatório de votos)
      if (extras.has('aviso') && caminho === '/avisos' && r && Array.isArray(r.itens) && !r.itens.length) return { ...r, itens: [montarAviso()] };
      const qs = new URLSearchParams(String(url).split('?')[1] || '');
      // inventário: o local sem itens ganha um em uso e um no Estoque de T.I.; a contagem do local acompanha
      if (extras.has('item') && caminho === '/inventory/assets' && Array.isArray(r) && !r.length && !qs.get('q') && !qs.get('responsible_user_id') && !qs.get('dono_nome') && !qs.get('sem_local')) {
        locItem = qs.get('location_id') || (localDe(null).id);
        const l = localDe(locItem);
        return [montarItem(ITEM_A, l), montarItem(ITEM_E, l)];
      }
      if (extras.has('item') && caminho === '/inventory/contagem' && r && Array.isArray(r.locais) && !r.locais.some((c) => c.ativo || c.estoque)) {
        const l = localDe(null);
        if (l.id != null) return { ...r, locais: [...r.locais, { entity_id: String(l.entity_id), location_id: String(l.id), ativo: 1, estoque: 1 }] };
      }
      if (extras.has('item') && caminho === '/stock' && Array.isArray(r) && !r.length && qs.get('location_id')) {
        const it = montarItem(ITEM_E, localDe(qs.get('location_id')));
        return [{ ...it, desde: horasAtras(24 * 5) }];
      }
      // Estoque da ORCIM: um item livre
      if (extras.has('orcim') && caminho === '/orcim' && r && Array.isArray(r.itens) && !r.itens.length) return { ...r, itens: [montarItem(ITEM_O)], totais: { itens: 1, valor: 0 } };
      // pedidos de material: a lista da equipe e Meus pedidos
      if (extras.has('pedido') && caminho === '/pedidos' && Array.isArray(r) && !r.length) return [montarPedido(false)];
      if (extras.has('pedido') && caminho === '/pedidos/meus' && Array.isArray(r) && !r.length) return [montarPedido(true)];
      // manutenção: o quadro da equipe e Meus pedidos > Manutenções
      if (extras.has('manut') && caminho === '/manutencoes' && r && Array.isArray(r.itens) && !r.itens.length) return { ...r, itens: [montarManut(false)] };
      if (extras.has('manut') && caminho === '/manutencoes/minhas' && r && Array.isArray(r.itens) && !r.itens.length) return { ...r, itens: [montarManut(true)] };
      if (extras.has('feedback') && caminho === '/feedback/relatorio/opcoes' && r && Array.isArray(r.versoes) && !r.versoes.length) {
        return { ...r, versoes: [{ versao: 'v1.0.0 · exemplo', versao_data: horasAtras(48), n: 1, primeiro: horasAtras(3), ultimo: horasAtras(3) }],
          periodo: { de: new Date().toLocaleDateString('sv-SE'), ate: new Date().toLocaleDateString('sv-SE'), n: 1 } };
      }
      if (extras.has('feedback') && caminho === '/feedback/relatorio' && r && Array.isArray(r.itens) && !r.itens.length) return { ...r, itens: [montarFeedback()] };
      // feedbacks (o mestre): a lista vazia ganha um
      if (extras.has('feedback') && caminho === '/feedback' && r && Array.isArray(r.itens) && !r.itens.length) {
        return { ...r, itens: [montarFeedback()], todos: Math.max(1, r.todos || 0), nao_lidos: Math.max(1, r.nao_lidos || 0), por_situacao: { ...(r.por_situacao || {}), novo: Math.max(1, (r.por_situacao || {}).novo || 0) } };
      }
      // a lista de chamados vazia (ou o tutorial que pede um chamado num estado que a pessoa não tem) ganha o exemplo
      if (caminho === '/tickets' && Array.isArray(r) && (estado.forcado || !r.length) && !r.some((x) => x.id === ID)) {
        const { messages, history, status_history: sh, ...resumo } = cache || (cache = montarChamado(estado.estado));
        return [resumo, ...r];
      }
      // Em atendimento: sem nenhum chamado com a pessoa, o exemplo entra na fila dela
      if (caminho === '/tickets/atendimento' && r && Array.isArray(r.meus) && !r.meus.length && r.pode !== false) {
        const t = montarChamado('comigo');
        return { ...r, meus: [{ ...t, messages: undefined }] };
      }
      // Rotas: a agenda sem rota ganha a rota de exemplo; o Score ganha o chamado de exemplo na 1ª parada dela
      if (estado.rota && caminho === '/rotas' && r && Array.isArray(r.rotas) && !r.rotas.length && locaisRota.length) return { ...r, rotas: [montarRota()] };
      const locsUrg = locaisRota.length ? locaisRota : locais;
      if ((estado.rota || extras.has('urgencia')) && caminho === '/dashboard/urgencia' && r && Array.isArray(r.locais) && locsUrg.length
        && !(extras.has('urgencia') && r.locais.some((x) => (x.chamados || []).length))) {
        const l0 = locsUrg[0];
        const ja = r.locais.find((x) => String(x.location_id) === String(l0.id));
        const ch = chamadoDaParada();
        // no Score de urgência, o exemplo é de operação parada (o posto pega fogo)
        if (extras.has('urgencia')) Object.assign(ch, { priority: 4, impact_name: 'Operação parada', score: 12 });
        if (ja) { if (!(ja.chamados || []).length) ja.chamados = [ch]; } else {
          r.locais.push({ location_id: l0.id, location_name: l0.name, city: l0.city, address: l0.address, latitude: l0.latitude, longitude: l0.longitude,
            entity_name: l0.entity_name, score: ch.score, atrasados: 0, chamados: [ch] });
        }
      }
    } catch { /* devolve o que veio */ }
    return r;
  };

  // liga o exemplo (até o tutorial acabar): qual = estado do chamado; forcado = mostra mesmo se a pessoa tiver chamados
  async function ligar(qual = 'novo', { forcado = false, rota = false, extra = null } = {}) {
    estado = { estado: qual, forcado, rota };
    cache = null;
    if (extra) extras.add(extra);
    if (rota && !locaisRota.length) {
      try {
        const ls = await original('GET', '/locations?active=true');
        const comMapa = (ls || []).filter((l) => l.latitude != null && l.longitude != null && l.latitude !== '' && l.longitude !== '');
        locaisRota = (comMapa.length ? comMapa : (ls || [])).slice(0, 2);
      } catch { locaisRota = []; }
    }
    return `#/tickets/${ID}`;
  }
  function desligar() { estado = null; cache = null; extras = new Set(); }
  // liga um exemplo de outra tela ('aviso', 'item', 'orcim', 'pedido', 'manut', 'feedback') sem mexer no chamado;
  //   devolve o endereço pedido (se a pessoa já está nele, a tela é refeita para o exemplo entrar)
  async function tela(tipo, destino) {
    if (!estado) estado = { estado: 'novo', forcado: false, rota: false };
    [].concat(tipo).forEach((t) => extras.add(t));
    if (!locais.length) { try { locais = await original('GET', '/locations?active=true') || []; } catch { locais = []; } }
    if (String(location.hash).split('?')[0] === String(destino).split('?')[0] && typeof router === 'function') await router();
    return destino;
  }
  // o primeiro pop-up de verdade ou o de exemplo (relatório de votos)
  async function aviso() {
    try {
      const r = await original('GET', '/avisos');
      if (r.itens && r.itens.length) { location.hash = `#/avisos/relatorio?id=${r.itens[0].id}`; return location.hash; }
    } catch { /* usa o exemplo */ }
    await tela('aviso', '#/avisos/relatorio');
    location.hash = `#/avisos/relatorio?id=${AVISO}`;
    return `#/avisos/relatorio?id=${AVISO}`;
  }

  // para os tutoriais: o primeiro chamado de verdade que serve (filtro) ou, se não tiver, o de exemplo naquele estado
  async function chamado(filtro, qual = 'novo', params = '') {
    try {
      const lista = await original('GET', `/tickets?status=all&limit=200${params}`);
      const achou = (lista || []).find((t) => !filtro || filtro(t));
      if (achou) return `#/tickets/${achou.id}`;
    } catch { /* usa o exemplo */ }
    return ligar(qual, { forcado: true });
  }
  async function rota() {
    try {
      const h = new Date().toLocaleDateString('sv-SE');
      const fim = new Date(Date.now() + 60 * 86400000).toLocaleDateString('sv-SE');
      const r = await original('GET', `/rotas?de=${h}&ate=${fim}`);
      const achou = (r.rotas || []).find((x) => x.status !== 'concluida');
      if (achou) return `#/rotas/${achou.id}`;
    } catch { /* usa o exemplo */ }
    await ligar('novo', { rota: true });
    return locaisRota.length ? `#/rotas/${ROTA}` : null;
  }
  // o tutorial acabou (concluiu ou saiu): o exemplo some e a tela volta ao normal
  window.addEventListener('tutorial:fim', () => {
    const estava = !!estado;
    desligar();
    if (estava && (location.hash.includes(String(ID)) || location.hash.includes(String(ROTA)))) location.hash = '#/';
    else if (estava && location.hash.includes(String(AVISO))) location.hash = '#/avisos/relatorio';
    else if (estava && /^#\/(tickets|mine|team-tickets|atendimento|rotas|urgencia|avisos|pedidos|meus-pedidos|feedback|inventario-teste)(\/[a-z]+)?(\?.*)?$/.test(location.hash) && typeof router === 'function') {
      if (window.ItemJanela && ItemJanela.aberta && ItemJanela.aberta()) ItemJanela.fechar();
      router();
    }
  });

  return { ID, ROTA, AVISO, ligar, desligar, chamado, rota, tela, aviso, ativo: () => !!estado,
    eh: (id) => [ID, ROTA].map(String).concat(IDS_FALSOS).includes(String(id)) };
})();
window.Exemplo = Exemplo;
