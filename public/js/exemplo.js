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
  function montarChamado(qual = 'novo') {
    const u = eu();
    const daEquipe = equipe();
    // quem vê é da equipe: o chamado é de uma pessoa de exemplo; quem vê abriu chamados: o chamado é dele
    const pedinte = daEquipe ? { id: 0, name: 'Maria (exemplo)', role: 'client', level: 1 } : { id: u.id, name: u.name || 'Você', role: u.role, level: u.client_level };
    const comigo = qual === 'comigo' || (qual === 'aprovar' && daEquipe);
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
      assigned_user_id: tecnico ? tecnico.id : null, assigned_name: tecnico ? tecnico.name : null, assigned_role: tecnico ? 'technician' : null,
      assigned_at: tecnico ? horasAtras(2) : null, assigned_moderator_id: null, moderator_name: null,
      created_at: horasAtras(3), updated_at: horasAtras(1), needed_by: diasFrente(2), due_at: null, estimated_at: null,
      resolved_at: status >= 5 ? horasAtras(1) : null, resolved_by_id: null, resolved_by_name: status >= 5 ? 'Técnico de exemplo' : null,
      closed_at: status === 6 ? horasAtras(0.5) : null, reopen_until: status === 6 ? diasFrente(3) : null,
      resolution_notes: status >= 5 ? 'O cabo de rede da impressora estava solto. Prendi o cabo e imprimi uma página de teste.' : null,
      resolution_cause_id: null, resolution_cause_name: status >= 5 ? 'Cabo solto' : null,
      approval: '—', approval_status: qual === 'aprovar' && !daEquipe ? 'pending' : null,
      approval_comment: qual === 'aprovar' ? 'O cabo de rede estava solto: prendi e imprimi uma página de teste. Pode conferir?' : null,
      approval_requested_at: qual === 'aprovar' ? horasAtras(1) : null, approval_requested_by_name: 'Técnico de exemplo',
      awaiting_evaluation: false, avaliacao_nota: null, avaliacao_comentario: null, requester_rating: null,
      asset_id: null, asset_name: null, asset_tag: null, asset_nao_aplica: true, asset_pendente: false,
      paused_at: null, pause_reason: null, pause_until: null, closed_by_requester: false, via_whatsapp: false,
      origem: null, id_externo: null, entregas_pendentes: 0, manutencoes: [], materials: [], attachments: [], watchers: [], watcher_ids: [],
      exemplo: true,
    };
    t.can = {
      triage: daEquipe && pode('ticket.triage'), assign: daEquipe && pode('ticket.assign'),
      take: daEquipe && pode('ticket.take') && !tecnico && status < 5,
      edit: daEquipe, status: daEquipe && (pode('ticket.status_any') || (comigo && pode('ticket.work'))),
      resolve: daEquipe && (pode('ticket.status_any') || (comigo && pode('ticket.work'))),
      needs_approval: !pode('ticket.resolve_direct'), approve: !daEquipe, cancel: pode('ticket.cancel'),
      internal_notes: daEquipe && pode('ticket.internal'), manager_note: pode('ticket.manager_note'), rating: pode('ticket.rating'), estimate: daEquipe,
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
    score: 1.5, materiais: [], status: 1 });

  const recusa = () => { const e = new Error('É só um exemplo do tutorial: nada foi salvo.'); e.status = 0; e.exemplo = true; return e; };

  API.request = async function request(method, url, body, isForm) {
    if (!estado) return original(method, url, body, isForm);
    const caminho = String(url).split('?')[0];
    const doExemplo = caminho === `/tickets/${ID}` || caminho.startsWith(`/tickets/${ID}/`) || caminho === `/rotas/${ROTA}` || caminho.startsWith(`/rotas/${ROTA}/`);
    if (doExemplo && method !== 'GET') throw recusa();
    if (method !== 'GET') return original(method, url, body, isForm);
    if (caminho === `/tickets/${ID}`) return clone(cache || (cache = montarChamado(estado.estado)));
    if (caminho.startsWith(`/tickets/${ID}/`)) return [];
    if (caminho === `/rotas/${ROTA}`) return clone(montarRota());
    const r = await original(method, url, body, isForm);
    try {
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
      if (estado.rota && caminho === '/dashboard/urgencia' && r && Array.isArray(r.locais) && locaisRota.length) {
        const l0 = locaisRota[0];
        const ja = r.locais.find((x) => String(x.location_id) === String(l0.id));
        const ch = chamadoDaParada();
        if (ja) { if (!(ja.chamados || []).length) ja.chamados = [ch]; } else {
          r.locais.push({ location_id: l0.id, location_name: l0.name, city: l0.city, address: l0.address, latitude: l0.latitude, longitude: l0.longitude,
            entity_name: l0.entity_name, score: 1.5, atrasados: 0, chamados: [ch] });
        }
      }
    } catch { /* devolve o que veio */ }
    return r;
  };

  // liga o exemplo (até o tutorial acabar): qual = estado do chamado; forcado = mostra mesmo se a pessoa tiver chamados
  async function ligar(qual = 'novo', { forcado = false, rota = false } = {}) {
    estado = { estado: qual, forcado, rota };
    cache = null;
    if (rota && !locaisRota.length) {
      try {
        const ls = await original('GET', '/locations?active=true');
        locaisRota = (ls || []).filter((l) => l.latitude != null && l.longitude != null && l.latitude !== '' && l.longitude !== '').slice(0, 2);
      } catch { locaisRota = []; }
    }
    return `#/tickets/${ID}`;
  }
  function desligar() { estado = null; cache = null; }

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
    else if (estava && /^#\/(tickets|mine|team-tickets|atendimento|rotas|urgencia)(\?.*)?$/.test(location.hash) && typeof router === 'function') router();
  });

  return { ID, ROTA, ligar, desligar, chamado, rota, ativo: () => !!estado, eh: (id) => String(id) === String(ID) || String(id) === String(ROTA) };
})();
window.Exemplo = Exemplo;
