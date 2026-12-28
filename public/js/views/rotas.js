// ---------------------------------------------------------------
// Rotas da TI
//   #/rotas              agenda: hoje, não concluídas, próximos dias (e o mês num calendário que começa na segunda)
//   #/rotas/nova         montar rota em 3 passos: 1 dia e técnico · 2 locais e ordem (quantos locais) · 3 o que levar e agendar
//                        (?dia=AAAA-MM-DD já escolhe o dia; ?editar=ID edita uma rota)
//   #/rotas/ID           página da rota: cada parada com os chamados e o que levar para lá; começar, entregar e concluir
//   #/visitas            o calendário para os postos (só as rotas que passam nos locais deles)
//   O que levar: os itens de pedido das paradas aparecem marcados (sugestão); quem desmarca fica em route_plans.itens_fora.
//   Chamados da rota (03/12/2026): em cada parada, uma checklist com os chamados abertos do local, todos marcados;
//   quem desmarca fica em route_plans.chamados_fora (não atende nesta rota e os itens de pedido dele não vão).
// Versão B (28/12/2026, em teste: testeAB.js; só para o administrador que ligar a chave A | B no alto):
//   montar rota numa tela só (telaUnica): primeiro os chamados com os itens, ao lado a rota com a ordem, o dia e o técnico;
//   a agenda em linhas e a página da rota com cada item embaixo do seu chamado. Os dados e as regras são os mesmos da A.
// ---------------------------------------------------------------
const Rotas = (() => {
  const U = Urgencia;
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const MES3 = MESES.map((m) => m.slice(0, 3).toLowerCase());
  const SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']; // começa na segunda, igual ao Painel
  const DIA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const hojeIso = () => new Date().toLocaleDateString('sv-SE');
  const somaDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const dataCurta = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const nomeDia = (iso) => {
    const h = hojeIso();
    if (iso === h) return 'hoje';
    if (iso === somaDias(h, 1)) return 'amanhã';
    if (iso === somaDias(h, -1)) return 'ontem';
    return `${DIA_SEMANA[new Date(`${iso}T12:00:00`).getDay()]}, ${dataCurta(iso)}`;
  };
  const eu = () => API.user || {};
  // a mesma regra do servidor (server/routes/rotas.js): rota é coisa da equipe da TI (admin, moderador, técnico);
  //   o gestor vê a agenda, mas não monta nem abre a rota por dentro
  const ehEquipe = () => { const x = eu(); return Roles.isMaster(x) || (Roles.can(x, 'dashboard.view') && ['admin', 'moderator', 'technician'].includes(x.role)); };
  const podeMontar = () => { const x = eu(); return Roles.isMaster(x) || (ehEquipe() && (Roles.can(x, 'ticket.work') || Roles.can(x, 'ticket.assign'))); };
  const podeEntregar = () => Roles.can(eu(), 'inventory.manage') || Roles.isMaster(eu());
  const veOrcim = () => podeEntregar() && (Roles.isMaster(eu()) || Roles.can(eu(), 'ticket.view_all'));

  // situação mostrada: agendada / em andamento / concluída / não concluída (o dia passou sem concluir)
  const SIT = {
    agendada: ['Agendada', 'tg-blue', 'bi-calendar-check'],
    em_andamento: ['Em andamento', 'tg-amber', 'bi-truck'],
    concluida: ['Concluída', 'tg-green', 'bi-check2-circle'],
    nao_concluida: ['Não concluída', 'tg-gray', 'bi-exclamation-circle'],
  };
  const situacao = (r) => (r.status === 'concluida' ? 'concluida' : r.data < hojeIso() ? 'nao_concluida' : r.status);
  const tagSit = (r) => { const [t, c, i] = SIT[situacao(r)]; return `<span class="tg ${c}"><i class="bi ${i}"></i> ${t}</span>`; };

  // score num selo pequeno: vermelho com chaminha (score alto ou operação parada), laranja, verde
  const scorePill = (score, parada = false) => {
    const s = Number(score) || 0;
    const tom = parada || s >= U.ALVO_LOCAL ? 'quente' : s >= 6 ? 'morno' : 'calmo';
    return `<span class="ro-score ro-score-${tom}" title="Score de urgência ${U.n1(s)}${parada ? ' · tem operação parada' : ''}">${tom === 'quente' ? '<i class="bi bi-fire"></i>' : ''}${U.n1(s)}</span>`;
  };
  const prazoTag = (c) => (c.dias_atraso > 0 ? `<span class="tg tg-red">${c.dias_atraso} dia(s) atrasado</span>`
    : c.dias_para_prazo === 0 ? '<span class="tg tg-amber">vence hoje</span>'
      : c.dias_para_prazo != null ? `<span class="tg tg-gray">vence em ${c.dias_para_prazo} dia(s)</span>` : '');
  // Checklist dos chamados da parada: marcado = vou atender nesta rota. foraC: os desmarcados; mexe: pode marcar
  const checklistHtml = (p, foraC, { mexe = true } = {}) => {
    const chs = p.chamados || [];
    if (!chs.length) return '<div class="ro-sem-ch">Nenhum chamado aberto neste local (visita sem chamado).</div>';
    const n = chs.filter((c) => !foraC.has(String(c.id))).length;
    return `<div class="ro-chk" data-chk-loc="${p.location_id}">
      <div class="ro-chk-cab"><i class="bi bi-list-check"></i><span>Chamados que ${mexe ? 'você vai' : 'a rota vai'} atender
        <small data-chk-conta>${n} de ${chs.length}</small>${U.temParada(chs) ? ' <b class="text-danger">· operação parada</b>' : ''}${p.atrasados ? ` <small>· ${p.atrasados} atrasado(s)</small>` : ''}</span>
        ${mexe && chs.length > 1 ? `<button type="button" class="btn btn-sm btn-link ms-auto" data-chk-todos="${p.location_id}">${n === chs.length ? 'Desmarcar todos' : 'Marcar todos'}</button>` : ''}</div>
      ${chs.map((c) => {
    const dentro = !foraC.has(String(c.id));
    return `<label class="ro-chk-item ro-ch-p${Number(c.priority) || 1} ${dentro ? '' : 'fora'}">
        <input type="checkbox" class="form-check-input" data-ch="${c.id}" ${dentro ? 'checked' : ''} ${mexe ? '' : 'disabled'} aria-label="Atender o chamado #${c.id} nesta rota">
        <span class="ro-ch-num">${ingresso(c.number)}</span>
        <span class="ro-ch-tx"><b>${esc(c.title)}</b><small>${esc(c.impact_name || '')}${c.category_name ? ` · ${esc(c.category_name)}` : ''} · ${c.assigned_name ? esc(c.assigned_name) : 'sem técnico'}${dentro ? '' : ' · <i>fica para outra visita</i>'}</small></span>
        ${prazoTag(c)}${scorePill(c.score, Number(c.priority) === 4)}
        <a class="ro-chk-abrir" href="#/tickets/${c.id}" target="_blank" rel="noopener" title="Abrir o chamado numa aba nova" aria-label="Abrir o chamado #${c.id} numa aba nova"><i class="bi bi-box-arrow-up-right"></i></a>
      </label>`;
  }).join('')}</div>`;
  };
  // liga as caixas da checklist: marca/desmarca no conjunto, troca o visual na hora e chama depois()
  const ligarChecklist = (raiz, foraC, depois) => {
    const contar = (box) => {
      const cx = [...box.querySelectorAll('[data-ch]')];
      const n = cx.filter((c) => c.checked).length;
      const ct = box.querySelector('[data-chk-conta]'); if (ct) ct.textContent = `${n} de ${cx.length}`;
      const bt = box.querySelector('[data-chk-todos]'); if (bt) bt.textContent = n === cx.length ? 'Desmarcar todos' : 'Marcar todos';
    };
    const marcar = (c, sim) => {
      c.checked = sim;
      if (sim) foraC.delete(c.dataset.ch); else foraC.add(c.dataset.ch);
      const l = c.closest('.ro-chk-item'); l.classList.toggle('fora', !sim);
      const sm = l.querySelector('.ro-ch-tx small i'); if (!sim && !sm) l.querySelector('.ro-ch-tx small').insertAdjacentHTML('beforeend', ' · <i>fica para outra visita</i>');
      if (sim && sm) sm.parentNode.innerHTML = sm.parentNode.innerHTML.replace(' · <i>fica para outra visita</i>', '');
    };
    raiz.querySelectorAll('[data-ch]').forEach((c) => c.addEventListener('change', () => { marcar(c, c.checked); contar(c.closest('.ro-chk')); depois(); }));
    raiz.querySelectorAll('[data-chk-todos]').forEach((b) => b.addEventListener('click', () => {
      const box = b.closest('.ro-chk'); const cx = [...box.querySelectorAll('[data-ch]')];
      const todos = cx.every((c) => c.checked);
      cx.forEach((c) => marcar(c, !todos)); contar(box); depois();
    }));
  };

  // distância e tempo: pelas ruas quando o traçado (OSRM) chegou; senão, linha reta × fator de estrada, a uma velocidade média
  const temPonto = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
  const dist = (a, b) => (temPonto(a) && temPonto(b) ? U.km(a, b) : 0);
  const textoTempo = (horas) => (horas < 1 ? `${Math.round(horas * 60)} min` : `${U.n1(Math.round(horas * 10) / 10)} h`);
  const resumoKm = (ordem, inicio, t) => {
    let total = 0; let antes = inicio;
    const trechos = ordem.map((p) => { const d = antes ? dist(antes, p) * U.FATOR_ESTRADA : 0; total += d; if (temPonto(p)) antes = p; return d; });
    if (!t) return { trechos, km: Math.round(total), tempo: textoTempo(total / U.VELOCIDADE), ruas: false };
    // pelas ruas: a Base da ORCIM entra no traçado; saindo da sua localização, esse primeiro trecho continua estimado (ela não sai daqui)
    const comBase = !!(inicio && inicio.base);
    const comPonto = ordem.filter(temPonto);
    const gpsKm = !comBase && temPonto(inicio) && comPonto[0] ? dist(inicio, comPonto[0]) * U.FATOR_ESTRADA : 0;
    const km = t.distancia_m / 1000 + gpsKm;
    const horas = t.duracao_s / 3600 + gpsKm / U.VELOCIDADE;
    const porRua = comPonto.length === ordem.length
      ? ordem.map((p, i) => (i === 0 ? (comBase ? (t.trechos[0] || {}).distancia_m / 1000 : gpsKm) : ((t.trechos[comBase ? i : i - 1] || {}).distancia_m || 0) / 1000)) : trechos;
    return { trechos: porRua, km: Math.round(km * 10) / 10, tempo: textoTempo(horas), ruas: true, estimado: gpsKm > 0 };
  };
  // o traçado pelas ruas: o servidor pede ao OSRM e guarda (a mesma sequência de pontos não é pedida de novo)
  const tracados = new Map();
  const pontosRua = (ordem, inicio) => [...(inicio && inicio.base && temPonto(inicio) ? [inicio] : []), ...ordem.filter(temPonto)].map((p) => [p.lat, p.lng]);
  function tracar(ordem, inicio) {
    const pts = pontosRua(ordem, inicio);
    if (pts.length < 2 || !ehEquipe()) return Promise.resolve(null);
    const k = pts.map((p) => p.join(',')).join(';');
    if (!tracados.has(k)) tracados.set(k, API.post('/rotas/tracado', { pontos: pts }).catch(() => { tracados.delete(k); return null; }));
    return tracados.get(k);
  }
  // troca o resumo (km e tempo) de uma tela pelo das ruas quando o traçado chegar
  const resumoPelasRuas = (raiz, ordem, inicio, url) => tracar(ordem, inicio).then((t) => {
    const box = t && raiz && raiz.querySelector('.ro-resumo');
    if (box) box.outerHTML = resumoBloco(ordem, inicio, url, t);
    return t;
  });
  const mapsUrl = (ordem, inicio) => {
    const pts = ordem.filter(temPonto);
    if (!pts.length) return null;
    const pt = (p) => `${p.lat},${p.lng}`;
    const destino = pts[pts.length - 1]; const meio = pts.slice(0, -1);
    return `https://www.google.com/maps/dir/?api=1${temPonto(inicio) ? `&origin=${encodeURIComponent(pt(inicio))}` : ''}&destination=${encodeURIComponent(pt(destino))}${meio.length ? `&waypoints=${encodeURIComponent(meio.map(pt).join('|'))}` : ''}&travelmode=driving`;
  };
  // Resumo em destaque: paradas, km e tempo, com o botão do Google Maps ao lado
  const resumoBloco = (ordem, inicio, url, t) => {
    const r = resumoKm(ordem, inicio, t);
    const aprox = !r.ruas || r.estimado ? '~' : '';
    // uma barra só (cabe na tela do notebook): os números em destaque e o Google Maps na ponta
    return `<div class="ro-resumo ${r.ruas ? 'pelas-ruas' : ''}" title="${r.ruas ? `Pelas ruas (OSRM), sem contar o trânsito${r.estimado ? '; o trecho da sua localização até a primeira parada é estimado' : ''}.` : 'Estimativa pela distância entre os locais.'} O Google Maps mostra o trânsito de verdade.">
      <div class="ro-stat"><i class="bi bi-geo-alt-fill"></i><b>${ordem.length}</b><small>parada${ordem.length === 1 ? '' : 's'}</small></div>
      <div class="ro-stat"><i class="bi bi-signpost-2-fill"></i><b>${aprox}${U.n1(r.km)} km</b><small>no total</small></div>
      <div class="ro-stat"><i class="bi bi-clock-fill"></i><b>${aprox}${r.tempo}</b><small>de estrada</small></div>
      <span class="ro-resumo-nota">${r.ruas ? '<i class="bi bi-sign-turn-right"></i> pelas ruas' : 'estimativa pela distância'}</span>
      ${url ? `<a class="btn btn-maps ro-nao-imprime" href="${url}" target="_blank" rel="noopener noreferrer"><i class="bi bi-map-fill"></i> Abrir no Google Maps</a>` : ''}
    </div>`;
  };

  // ---------------- Ponto de partida das contas (km, tempo e Google Maps) ----------------
  //   padrão: a localização atual (o navegador informa); dá para trocar para a Base da ORCIM (Dados da empresa).
  //   A escolha fica guardada neste navegador (rotas_prefs.saida). Sem acesso à localização: usa a base, se tiver.
  // Leaflet (o mapa) só carrega quando precisa: fica em /vendor/leaflet (BSD-2). O fundo vem do OpenStreetMap
  //   (grátis, com o crédito no canto; precisa de internet). Sem o Leaflet, a tela segue sem o mapa.
  let leafletP = null;
  const carregarLeaflet = () => {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    if (leafletP) return leafletP;
    leafletP = new Promise((resolve) => {
      if (!document.querySelector('link[href="/vendor/leaflet/leaflet.css"]')) {
        const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.appendChild(css);
      }
      const s = document.createElement('script'); s.src = '/vendor/leaflet/leaflet.js';
      s.onload = () => resolve(window.L || null);
      s.onerror = () => { leafletP = null; resolve(null); };
      document.head.appendChild(s);
    });
    return leafletP;
  };

  // Desenha o mapa (Montar rota e página da rota): cada local na cor da urgência (vermelho = operação parada ou
  //   score alto, laranja = médio, verde = baixo, cinza = sem chamado), as paradas com o número, a linha da viagem
  //   e a saída. op: { ordem (paradas, na ordem), locais (outros locais para mostrar), inicio, jaTemRota (e jaTemRotaId: a rota, para o número),
  //   aoClicar(id, naRota) (sem ele o mapa é só para olhar), vista { c, z }, aoMover(vista) }. Devolve o mapa (ou null).
  function mapaLeaflet(box, op) {
    return carregarLeaflet().then((L) => {
      if (!box || !document.body.contains(box)) return null;
      // pediram outro desenho depois deste (ou o espaço já tem um mapa): vale só o último
      if ((op.valido && !op.valido()) || box._leaflet_id) return null;
      if (!L) { box.innerHTML = '<div class="ro-mapa-off"><i class="bi bi-map"></i> Não deu para abrir o mapa agora. O resto da tela funciona normal.</div>'; return null; }
      const mapa = L.map(box, { scrollWheelZoom: false, zoomControl: true });
      const fundo = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        // o servidor manda não enviar a origem (helmet); o OpenStreetMap exige saber de onde vem o pedido
        maxZoom: 18, referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      }).addTo(mapa);
      fundo.on('tileerror', () => box.classList.add('sem-net'));
      fundo.on('tileload', () => box.classList.remove('sem-net'));
      const ordem = op.ordem || [];
      const naRota = new Map(ordem.map((p, i) => [String(p.location_id), i + 1]));
      const jaTem = op.jaTemRota || {};
      const vistos = new Set();
      const pontos = [];
      [...ordem, ...(op.locais || [])].forEach((p) => {
        if (!p || !temPonto(p)) return;
        const id = String(p.location_id);
        if (vistos.has(id)) return;
        vistos.add(id);
        const n = naRota.get(id);
        const qtdCh = (p.chamados || []).length;
        const parada = U.temParada(p.chamados || []);
        const tom = parada || Number(p.score) >= U.ALVO_LOCAL ? 'quente' : Number(p.score) >= 6 ? 'morno' : qtdCh ? 'calmo' : 'nada';
        const tam = n ? 28 : tom === 'nada' ? 12 : 20;
        // o nome do local ao lado da bolinha (as paradas sempre; os outros só de perto, para não embolar)
        const rotulo = `<span class="rm-rotulo${n ? ' na-rota' : ''}${tom === 'nada' ? ' nada' : ''}">${esc(p.location_name)}</span>`;
        const html = (n ? `<span class="rm-pin rm-${tom} rm-na-rota">${n}</span>` : `<span class="rm-pin rm-${tom}">${parada ? '<i class="bi bi-fire"></i>' : ''}</span>`) + rotulo;
        const m = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: 'rm-ico', html, iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] }),
          zIndexOffset: n ? 1000 : parada ? 600 : qtdCh ? 300 : 0, title: p.location_name, keyboard: !!op.aoClicar, riseOnHover: true,
        });
        const info = [qtdCh ? `${qtdCh} chamado(s) · score ${U.n1(p.score)}` : 'sem chamado aberto', parada ? 'operação parada' : '',
          !n && jaTem[id] ? `já tem a rota ${(op.jaTemRotaId || {})[id] ? `${codRota(op.jaTemRotaId[id])} ` : ''}${nomeDia(jaTem[id])}` : ''].filter(Boolean).join(' · ');
        const acao = op.aoClicar ? (n ? `parada ${n} da rota · clique para tirar` : 'clique para pôr na rota') : (n ? `parada ${n} da rota` : '');
        m.bindTooltip(`<b>${esc(p.location_name)}</b><br><small>${esc(info)}</small>${acao ? `<br><small class="rm-acao">${acao}</small>` : ''}`, { direction: 'top', offset: [0, -tam / 2] });
        // o clique redesenha a tela (e o mapa): deixa o Leaflet terminar o clique antes
        if (op.aoClicar) m.on('click', () => { m.closeTooltip(); setTimeout(() => op.aoClicar(id, !!n), 0); });
        m.addTo(mapa);
        if (n || qtdCh) pontos.push([p.lat, p.lng]);
      });
      // a linha da viagem: saída -> paradas, na ordem
      const inicio = op.inicio;
      const linha = [...(temPonto(inicio) ? [[inicio.lat, inicio.lng]] : []), ...ordem.filter(temPonto).map((p) => [p.lat, p.lng])];
      const reta = linha.length > 1 ? L.polyline(linha, { color: '#2563eb', weight: 3, opacity: 0.8, dashArray: '7 6' }).addTo(mapa) : null;
      // pelas ruas (OSRM, guardado no servidor): troca a linha reta; da sua localização até a 1ª parada continua reta (ela não sai daqui)
      tracar(ordem, inicio).then((t) => {
        if (!t || !mapa._loaded || !document.body.contains(box)) return;
        try {
          if (reta) mapa.removeLayer(reta);
          L.polyline(t.geometria, { color: '#2563eb', weight: 4, opacity: 0.85 }).addTo(mapa);
          const primeira = ordem.find(temPonto);
          if (temPonto(inicio) && !inicio.base && primeira) L.polyline([[inicio.lat, inicio.lng], [primeira.lat, primeira.lng]], { color: '#2563eb', weight: 3, opacity: 0.7, dashArray: '7 6' }).addTo(mapa);
          box.classList.add('pelas-ruas');
        } catch { /* o mapa saiu da tela */ }
        if (op.aoTracar) op.aoTracar(t);
      });
      if (temPonto(inicio)) {
        L.marker([inicio.lat, inicio.lng], { icon: L.divIcon({ className: 'rm-ico', html: '<span class="rm-saida"><i class="bi bi-house-door-fill"></i></span>', iconSize: [26, 26], iconAnchor: [13, 13] }), zIndexOffset: 1200 })
          .bindTooltip(`<b>Saída</b><br><small>${esc(inicio.location_name || 'sua localização')}</small>`, { direction: 'top' }).addTo(mapa);
      }
      if (op.vista) mapa.setView(op.vista.c, op.vista.z, { animate: false });
      else {
        const foco = linha.length ? linha : pontos;
        if (foco.length > 1) mapa.fitBounds(L.latLngBounds(foco).pad(0.15), { maxZoom: 14, animate: false });
        else if (foco.length === 1) mapa.setView(foco[0], 13, { animate: false });
        else mapa.setView([-19.92, -43.94], 10, { animate: false });
      }
      // de longe só aparecem os nomes das paradas; chegando perto, os dos outros locais (e por último os sem chamado)
      const nomesPeloZoom = () => { const z = mapa.getZoom(); box.classList.toggle('rm-longe', z < 12); box.classList.toggle('rm-meio', z < 13); };
      mapa.on('zoomend', nomesPeloZoom); nomesPeloZoom();
      if (op.aoMover) mapa.on('moveend', () => op.aoMover({ c: mapa.getCenter(), z: mapa.getZoom() }));
      // a roda do mouse só dá zoom depois de clicar no mapa (para não prender a rolagem da página)
      mapa.on('click focus', () => mapa.scrollWheelZoom.enable());
      mapa.on('mouseout', () => mapa.scrollWheelZoom.disable());
      return mapa;
    });
  }
  // o mapa da página da rota (um por vez: ao redesenhar, o anterior sai)
  let mapaPagina = null;

  const Saida = {
    cache: null,
    negado: false,
    ler(temBase) {
      let v = 'gps';
      try { v = JSON.parse(localStorage.getItem('rotas_prefs') || '{}').saida || 'gps'; } catch { /* padrão */ }
      return v === 'base' && !temBase ? 'gps' : v;
    },
    gravar(v) {
      try { const p = JSON.parse(localStorage.getItem('rotas_prefs') || '{}'); p.saida = v; localStorage.setItem('rotas_prefs', JSON.stringify(p)); } catch { /* ok */ }
    },
    gps() {
      return new Promise((resolve) => {
        if (Saida.cache && Date.now() - Saida.cache.em < 5 * 60000) { resolve(Saida.cache); return; }
        if (!navigator.geolocation) { Saida.negado = true; resolve(null); return; }
        navigator.geolocation.getCurrentPosition((pos) => {
          Saida.negado = false;
          Saida.cache = { lat: pos.coords.latitude, lng: pos.coords.longitude, location_name: 'sua localização', em: Date.now() };
          resolve(Saida.cache);
        }, () => { Saida.negado = true; resolve(null); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
      });
    },
    // o ponto: { lat, lng, location_name } ou null (aí a conta começa na primeira parada)
    ponto(v, base, nomeBase) {
      if (v === 'base' && base) return { lat: Number(base.latitude), lng: Number(base.longitude), location_name: nomeBase, base: true };
      return v === 'gps' ? Saida.cache : null;
    },
    seletor(v, temBase) {
      return `<span class="seg ro-saida-seg" role="group" aria-label="Calcular a partir de">
        <button type="button" data-saida="gps" class="${v === 'gps' ? 'active' : ''}" title="Calcula a partir de onde você está agora"><i class="bi bi-crosshair"></i> Minha localização</button>${temBase
        ? `<button type="button" data-saida="base" class="${v === 'base' ? 'active' : ''}" title="Calcula a partir da Base da ORCIM"><i class="bi bi-house-gear"></i> Base da ORCIM</button>` : ''}</span>`;
    },
    texto(v, nomeBase) {
      if (v === 'base') return `saindo da ${esc(nomeBase)}`;
      if (Saida.cache) return 'saindo de onde você está agora';
      return Saida.negado ? 'sem acesso à sua localização: conta a partir da primeira parada' : 'pegando a sua localização…';
    },
    // bloco "Calcular a partir de [Minha localização] [Base da ORCIM] · texto"
    bloco(v, temBase, nomeBase) {
      return `<div class="ro-saida"><span>Calcular a partir de</span>${Saida.seletor(v, temBase)}<small data-saida-tx>${Saida.texto(v, nomeBase)}</small></div>`;
    },
  };

  // Caminho mais curto saindo de "inicio" (opcional) e terminando em "fim" (opcional).
  //   Até 8 paradas soltas testa todas as ordens; acima disso, vizinho mais próximo + 2-opt.
  function maisCurto(paradas, inicio, fimId) {
    const fim = fimId ? paradas.find((p) => String(p.location_id) === String(fimId)) : null;
    const meio = paradas.filter((p) => p !== fim);
    const custo = (o) => { let t = 0; let a = inicio || null; o.forEach((p) => { if (a) t += dist(a, p); a = p; }); return t; };
    const comFim = (o) => (fim ? [...o, fim] : o);
    if (meio.length <= 8) {
      let melhor = meio.slice(); let menor = custo(comFim(melhor));
      const usar = new Array(meio.length).fill(false); const atual = [];
      const testar = () => {
        if (atual.length === meio.length) { const c = custo(comFim(atual)); if (c < menor - 1e-9) { menor = c; melhor = atual.slice(); } return; }
        for (let i = 0; i < meio.length; i += 1) {
          if (usar[i]) continue;
          usar[i] = true; atual.push(meio[i]); testar(); atual.pop(); usar[i] = false;
        }
      };
      testar();
      return comFim(melhor);
    }
    const resto = meio.slice(); let ordem = []; let a = inicio || null;
    if (!a) { resto.sort((x, y) => y.score - x.score); a = resto.shift(); ordem.push(a); }
    while (resto.length) { let k = 0; let d = Infinity; resto.forEach((p, i) => { const x = dist(a, p); if (x < d) { d = x; k = i; } }); a = resto.splice(k, 1)[0]; ordem.push(a); }
    let melhorou = true;
    while (melhorou) {
      melhorou = false;
      for (let i = 0; i < ordem.length - 1; i += 1) {
        for (let j = i + 1; j < ordem.length; j += 1) {
          const nova = [...ordem.slice(0, i), ...ordem.slice(i, j + 1).reverse(), ...ordem.slice(j + 1)];
          if (custo(comFim(nova)) < custo(comFim(ordem)) - 1e-9) { ordem = nova; melhorou = true; }
        }
      }
    }
    return comFim(ordem);
  }

  // ---------------- O que levar (dentro da tela, por parada, marcado como sugestão) ----------------
  // itens de pedido da parada; com foraC, só os dos chamados marcados na checklist
  const itensDaParada = (p, foraC) => (p.chamados || []).filter((c) => !(foraC instanceof Set) || !foraC.has(String(c.id)))
    .flatMap((c) => (c.materiais || []).filter((m) => m.status !== 'cancelado')
    .map((m) => ({ ...m, ticket_id: c.id, ticket_number: c.number })));
  async function procurarOrcim(itens) {
    if (!veOrcim() || !Inv.ligado()) return {};
    const lista = itens.filter((m) => !['entregue', 'cancelado'].includes(m.status) && !m.comprado).map((m) => ({ id: m.id, name: m.name }));
    if (!lista.length) return {};
    try { return await API.post('/orcim/procurar', { materiais: lista }); } catch { return {}; }
  }
  const usaOrcim = (m, naOrcim) => { const o = naOrcim[m.id]; return !!(o && !m.comprado && o.disponivel >= Number(m.quantity || 1)); };
  // vai na rota só o que está separado (ou já a caminho); o resto aparece desmarcado com o motivo.
  //   Item que ainda é Pedido e tem no Estoque da ORCIM: o botão Separar tira de lá e ele já entra na rota
  const disponivel = (m) => ['chegou', 'rota'].includes(m.status);
  const MOTIVO = { solicitado: 'ainda não foi separado', comprado: 'ainda não chegou na ORCIM' };
  // (10/12/2026) a ORCIM ainda não controla o estoque pelo sistema: o pedido não separado também pode ir (desmarcado
  //   por padrão; marcado fica em "dentro" e, ao iniciar a rota, vai "a caminho do local" sem passar pelo estoque)
  const semSeparar = (m) => ['solicitado', 'comprado'].includes(m.status);
  const VAI_SEM = () => (Inv.ligado() ? 'vai sem passar pelo estoque' : 'vai mesmo sem estar separado');
  // modo: 'planejar' (caixinha marcada = vai nesta rota) | 'entregar' (rota em andamento) | 'ver' (só olhar)
  function itemLevar(m, { modo, fora, dentro, naOrcim, podeMexer, separar }) {
    const nome = Item.titulo({ name: m.name, tipo: m.tipo, type: m.asset_type || 'PERIPHERAL' }, { link: false, estado: false, local: false, etapa: false, etiqueta: false });
    const meio = `<span class="ro-lv-qtd">${m.quantity} ${esc(m.unit || 'un')}</span><span class="ro-lv-nome">${nome}${matDetalhe(m)}</span>
      <a class="ro-lv-tk" href="#/tickets/${m.ticket_id}" title="Chamado do pedido">${esc(m.ticket_number)}</a>`;
    const o = naOrcim[m.id];
    const tagOrcim = o && m.status === 'solicitado'
      ? `<span class="pd-tag lv-orcim ${usaOrcim(m, naOrcim) ? '' : 'pouco'}" title="${esc(o.itens.map((a) => `${a.asset_tag ? `${a.asset_tag} · ` : ''}${a.name}`).join('\n'))}"><i class="bi bi-boxes"></i>${usaOrcim(m, naOrcim) ? 'tem na ORCIM' : `a ORCIM tem só ${o.disponivel}`}</span>` : '';
    if (modo === 'planejar' && !disponivel(m, naOrcim) && podeMexer && dentro && semSeparar(m)) {
      const vai = dentro.has(String(m.id));
      return `<label class="ro-lv-item sem-estoque ${vai ? 'marcado' : 'fora'}" title="Ainda não foi separado: marque se vai levar mesmo assim">
        <input type="checkbox" class="form-check-input" data-levar-sem="${m.id}" ${vai ? 'checked' : ''}>
        ${meio}<span class="ro-lv-st">${tagOrcim}${pedidoTag(m.status)}<small class="text-muted ro-lv-sem-tx">${vai ? VAI_SEM() : `${MOTIVO[m.status]}: marque se vai levar`}</small></span>
        ${separar && m.status === 'solicitado' && usaOrcim(m, naOrcim) ? `<button type="button" class="btn btn-sm btn-outline-success ro-separar" data-separar="${m.id}" data-t="${m.ticket_id}" title="Tira do Estoque da ORCIM e já entra na rota"><i class="bi bi-box-arrow-right"></i> Separar</button>` : ''}</label>`;
    }
    if (modo === 'planejar' && !disponivel(m, naOrcim)) {
      return `<div class="ro-lv-item indisp" title="Não dá para levar ainda">
        <input type="checkbox" class="form-check-input" disabled>
        ${meio}<span class="ro-lv-st">${tagOrcim}${pedidoTag(m.status)}<small class="text-muted">${MOTIVO[m.status] || 'não dá para levar ainda'}</small></span>
        ${separar && podeMexer && m.status === 'solicitado' && usaOrcim(m, naOrcim) ? `<button type="button" class="btn btn-sm btn-outline-success ro-separar" data-separar="${m.id}" data-t="${m.ticket_id}" title="Tira do Estoque da ORCIM e deixa separado para esta rota"><i class="bi bi-bag-check"></i> Separar</button>` : ''}</div>`;
    }
    if (modo === 'planejar') {
      const marcado = !fora.has(String(m.id));
      return `<label class="ro-lv-item ${marcado ? 'marcado' : 'fora'}">
        <input type="checkbox" class="form-check-input" data-levar="${m.id}" ${marcado ? 'checked' : ''} ${podeMexer ? '' : 'disabled'}>
        ${meio}<span class="ro-lv-st">${tagOrcim}${pedidoTag(m.status)}</span></label>`;
    }
    if (m.status === 'entregue' || modo === 'ver' || !podeMexer) {
      return `<div class="ro-lv-item ${m.status === 'entregue' ? 'feito' : ''}">${meio}<span class="ro-lv-st">${pedidoTag(m.status)}${m.status === 'entregue' && m.destino && m.destino !== 'nenhum' && Inv.ligado() ? ` <small class="text-muted">${m.destino === 'estoque' ? 'no Estoque de T.I.' : 'no Inventário da Empresa'}</small>` : ''}</span></div>`;
    }
    return `<div class="ro-lv-item" data-m="${m.id}" data-t="${m.ticket_id}">${meio}
      <span class="ro-lv-st">${pedidoTag(m.status)}</span>
      <span class="ro-lv-acao">
        <button type="button" class="btn btn-sm btn-success" data-entregue title="Fotos, etiqueta, quem recebeu e rubrica"><i class="bi bi-check2-circle"></i> Entregar</button>
        <button type="button" class="btn btn-sm btn-outline-warning" data-nao-entregue title="Volta para separado e vai na próxima rota"><i class="bi bi-arrow-counterclockwise"></i> Não entregue</button></span></div>`;
  }
  // ---- manutenção na parada: buscar (pedida) ou devolver (pronto / a caminho); em conserto só aparece como aviso ----
  const manutsAbertas = () => (Inv.ligado() ? API.get('/manutencoes?situacao=abertas').catch(() => ({ itens: [] })) : Promise.resolve({ itens: [] }));
  const tipoManut = (o) => (o.status === 'pedida' ? 'buscar' : ['pronta', 'rota'].includes(o.status) ? 'devolver' : 'conserto');
  function manutLevar(o, { modo, foraM, podeMexer }) {
    const tipo = tipoManut(o);
    const rot = { buscar: '<span class="mt-acao buscar"><i class="bi bi-box-arrow-in-down"></i> Buscar para manutenção</span>',
      devolver: '<span class="mt-acao devolver"><i class="bi bi-box-arrow-up"></i> Devolver consertado</span>', conserto: '' }[tipo];
    const nome = Item.titulo({ asset_id: o.asset_id, name: o.name, asset_tag: o.asset_tag, type: o.type }, { link: false, estado: false, local: false, etapa: false, manut: false });
    const meio = `${rot}<span class="ro-lv-nome">${nome}</span><span class="ro-lv-st">${manutTag(o.status)}${tipo === 'buscar' ? `<small class="text-muted" title="${esc(o.problema)}">${esc(String(o.problema).slice(0, 60))}</small>` : ''}</span>`;
    if (tipo === 'conserto') return `<div class="ro-lv-item indisp"><input type="checkbox" class="form-check-input" disabled>${meio}<small class="text-muted">ainda em conserto: não volta nesta rota</small></div>`;
    if (modo === 'planejar') {
      const marcado = !foraM.has(String(o.id));
      return `<label class="ro-lv-item ${marcado ? 'marcado' : 'fora'}">
        <input type="checkbox" class="form-check-input" data-manut="${o.id}" ${marcado ? 'checked' : ''} ${podeMexer ? '' : 'disabled'}>${meio}</label>`;
    }
    if (modo === 'entregar' && podeMexer && !foraM.has(String(o.id))) {
      return `<div class="ro-lv-item" data-manut-id="${o.id}">${meio}<span class="ro-lv-acao">${tipo === 'buscar'
        ? '<button type="button" class="btn btn-sm btn-warning" data-retirei><i class="bi bi-box-arrow-in-down"></i> Retirei</button>'
        : '<button type="button" class="btn btn-sm btn-success" data-devolvido><i class="bi bi-check2-circle"></i> Devolvido</button>'}</span></div>`;
    }
    return `<div class="ro-lv-item">${meio}</div>`;
  }
  // quantos itens (pedidos que podem ir + manutenções para buscar/devolver) e quantos estão marcados
  const contarLevar = (itens, fora, naOrcim, manuts = [], foraM = new Set(), dentro = null) => {
    const abertos = itens.filter((m) => m.status !== 'entregue' && disponivel(m, naOrcim));
    const semEst = dentro ? itens.filter((m) => !disponivel(m, naOrcim) && semSeparar(m)) : [];
    const ms = manuts.filter((o) => tipoManut(o) !== 'conserto');
    return { total: abertos.length + semEst.length + ms.length,
      marcados: abertos.filter((m) => !fora.has(String(m.id))).length + semEst.filter((m) => dentro.has(String(m.id))).length + ms.filter((o) => !foraM.has(String(o.id))).length };
  };
  // ao marcar/desmarcar: atualiza o conjunto "fora" (pedidos) ou "foraM" (manutenção), a aparência da linha e chama "depois"
  const ligarCaixas = (raiz, fora, depois, foraM = new Set(), dentro = null) => raiz.querySelectorAll('[data-levar], [data-manut], [data-levar-sem]').forEach((c) => c.addEventListener('change', () => {
    if (c.dataset.levarSem) { // (10/12/2026) sem passar pelo estoque: marcado = vai
      if (dentro) { if (c.checked) dentro.add(c.dataset.levarSem); else dentro.delete(c.dataset.levarSem); }
      const tx = c.closest('.ro-lv-item').querySelector('.ro-lv-sem-tx'); if (tx) tx.textContent = c.checked ? VAI_SEM() : 'ainda não foi separado: marque se vai levar';
    } else {
      const conj = c.dataset.manut ? foraM : fora; const idc = c.dataset.manut || c.dataset.levar;
      if (c.checked) conj.delete(idc); else conj.add(idc);
    }
    const lin = c.closest('.ro-lv-item'); lin.classList.toggle('marcado', c.checked); lin.classList.toggle('fora', !c.checked);
    if (depois) depois();
  }));
  // manutenções abertas por local
  const manutPorLocal = (lista) => { const mp = new Map(); (lista || []).forEach((o) => { const k = String(o.location_id); if (!mp.has(k)) mp.set(k, []); mp.get(k).push(o); }); return mp; };

  // ---------------- Versão B (em teste): peças usadas na montagem, na agenda e na página da rota ----------------
  const emB = () => !!(window.AB && AB.b());
  const qtos = (n, um, mais) => `${n} ${n === 1 ? um : mais}`;
  const itensDoChamado = (c) => (c.materiais || []).filter((m) => m.status !== 'cancelado').map((m) => ({ ...m, ticket_id: c.id, ticket_number: c.number }));
  const itensEmTexto = (lista) => `<small class="rb-itens-tx"><i class="bi bi-box-seam" aria-hidden="true"></i> ${lista.map((m) => `${m.quantity} ${esc(m.unit || 'un')} ${esc(m.name)}`).join(' · ')}</small>`;
  // a linha de um chamado, com os itens dele logo embaixo (itens: o HTML já pronto). attr: o data-* da caixinha
  function chamadoB(c, { marcado, attr = 'data-ch', mexe = true, risca = false, itens = '' }) {
    const tarde = c.dias_atraso > 0 || c.dias_para_prazo === 0;
    const info = [esc(c.impact_name || ''), c.assigned_name ? esc(c.assigned_name) : 'sem técnico',
      !tarde && c.dias_para_prazo != null ? `vence em ${qtos(c.dias_para_prazo, 'dia', 'dias')}` : ''].filter(Boolean).join(' · ');
    return `<div class="rb-ch ${marcado ? 'sel' : ''}">
      <label class="ro-chk-item ro-ch-p${Number(c.priority) || 1} ${risca && !marcado ? 'fora' : ''}">
        <input type="checkbox" class="form-check-input" ${attr}="${c.id}" ${marcado ? 'checked' : ''} ${mexe ? '' : 'disabled'} aria-label="Atender o chamado ${esc(c.number)} nesta rota">
        <span class="ro-ch-num">${ingresso(c.number)}</span>
        <span class="ro-ch-tx"><b>${esc(c.title)}</b><small>${info}${risca && !marcado ? ' · <i>fica para outra visita</i>' : ''}</small></span>
        ${c.dias_atraso > 0 ? `<span class="tg tg-red">atrasado ${qtos(c.dias_atraso, 'dia', 'dias')}</span>` : tarde ? '<span class="tg tg-amber">vence hoje</span>' : ''}
        <a class="ro-chk-abrir" href="#/tickets/${c.id}" target="_blank" rel="noopener" title="Abrir o chamado numa aba nova" aria-label="Abrir o chamado ${esc(c.number)} numa aba nova"><i class="bi bi-box-arrow-up-right"></i></a>
      </label>${itens}</div>`;
  }
  // uma rota na agenda: uma linha, com os locais no título
  function linhaB(r) {
    const ps = r.paradas || []; const d = new Date(`${r.data}T12:00:00`);
    const nomes = ps.slice(0, 3).map((p) => esc(p.location_name)).join('<i class="bi bi-arrow-right" aria-hidden="true"></i>');
    const info = [esc(r.technician_name || 'técnico a definir'), qtos(ps.length, 'local', 'locais'), r.n_chamados ? qtos(r.n_chamados, 'chamado', 'chamados') : '',
      r.n_itens ? qtos(r.n_itens, 'item', 'itens') : '', r.nota ? esc(r.nota) : ''].filter(Boolean).join(' · ');
    return `<a class="rb-rota ro-${situacao(r)}" href="#/rotas/${r.id}">
      <span class="ro-data"><b>${d.getDate()}</b><small>${MES3[d.getMonth()]}</small></span>
      <span class="rb-rota-tx"><b class="ro-trajeto">${nomes || 'Sem paradas'}${ps.length > 3 ? `<small>+ ${ps.length - 3}</small>` : ''}</b><small>${info}</small></span>
      ${tagSit(r)}<i class="bi bi-chevron-right ro-seta" aria-hidden="true"></i></a>`;
  }
  // o que ainda não está em nenhuma rota: { chamados, locais, itens }
  function semRota(urg, rotas) {
    const vai = new Map(); // local -> chamados que a rota deixou de fora
    (rotas || []).filter((r) => ['agendada', 'em_andamento'].includes(r.status) && r.data >= hojeIso())
      .forEach((r) => (r.paradas || []).forEach((p) => vai.set(String(p.location_id), new Set((r.chamados_fora || []).map(String)))));
    const t = { chamados: 0, locais: 0, itens: 0 };
    (urg.locais || []).filter((l) => l.location_id).forEach((l) => {
      const deixou = vai.get(String(l.location_id));
      const chs = (l.chamados || []).filter((c) => !deixou || deixou.has(String(c.id)));
      if (!chs.length) return;
      t.locais += 1; t.chamados += chs.length;
      t.itens += chs.flatMap(itensDoChamado).filter((m) => m.status !== 'entregue').length;
    });
    return t;
  }

  // imprimir: abre os chamados de todas as paradas e volta depois
  const imprimir = (raiz) => {
    const fechados = [...raiz.querySelectorAll('details.ro-chs:not([open])')];
    fechados.forEach((d) => { d.open = true; });
    document.body.classList.add('imprimindo-rota');
    window.print();
    setTimeout(() => { document.body.classList.remove('imprimindo-rota'); fechados.forEach((d) => { d.open = false; }); }, 500);
  };

  // arrastar para mudar a ordem (mouse e dedo): a alça [data-alca] move o item [data-id] dentro da lista
  function arrastavel(lista, aoSoltar) {
    lista.querySelectorAll('[data-alca]').forEach((alca) => alca.addEventListener('pointerdown', (ev) => {
      const item = alca.closest('[data-id]');
      if (!item) return;
      ev.preventDefault();
      item.classList.add('arrastando');
      // escuta na página toda: mudar o item de lugar na lista faz o navegador soltar a captura da alça
      const mover = (e) => {
        if (e.pointerId !== ev.pointerId) return;
        e.preventDefault();
        const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]');
        if (!alvo || alvo === item || alvo.parentNode !== item.parentNode) return;
        const r = alvo.getBoundingClientRect();
        item.parentNode.insertBefore(item, e.clientY > r.top + r.height / 2 ? alvo.nextSibling : alvo);
      };
      const soltar = (e) => {
        if (e.pointerId !== ev.pointerId) return;
        document.removeEventListener('pointermove', mover); document.removeEventListener('pointerup', soltar); document.removeEventListener('pointercancel', soltar);
        item.classList.remove('arrastando');
        aoSoltar([...item.parentNode.children].filter((x) => x.dataset.id).map((x) => x.dataset.id));
      };
      document.addEventListener('pointermove', mover, { passive: false });
      document.addEventListener('pointerup', soltar); document.addEventListener('pointercancel', soltar);
    }));
  }

  // ---------------- Agenda ----------------
  // (09/12/2026) os locais da pessoa: os que ela atende (cadastro) ou, sem limite, o do cadastro
  const meusLocais = (d) => (Array.isArray(d.meus_locais) ? d.meus_locais.map(String) : [String(d.meu_local || eu().location_id || '')]).filter(Boolean);
  function cartao(r, { modoPosto = false, meuLocal = [] } = {}) {
    const paradas = r.paradas || [];
    const ehMeu = (id) => [].concat(meuLocal).filter(Boolean).map(String).includes(String(id));
    const passa = paradas.some((p) => ehMeu(p.location_id));
    const d = new Date(`${r.data}T12:00:00`);
    const semLink = modoPosto || !ehEquipe();
    const tag = semLink ? 'div' : 'a';
    const info = [`<i class="bi bi-person-badge"></i> ${esc(r.technician_name || 'técnico a definir')}`,
      (r.setores || []).length ? `<i class="bi bi-people-fill"></i> ${esc(r.setores.map((x) => x.name).join(', '))}` : '',
      r.n_chamados != null ? `${r.n_chamados} chamado(s) aberto(s)` : '', r.n_itens ? `${r.n_itens} item(ns) de pedido` : '', r.nota ? esc(r.nota) : ''].filter(Boolean);
    return `<${tag} class="card panel-card ro-cartao ro-${situacao(r)} ${passa ? 'meu' : ''}" ${semLink ? '' : `href="#/rotas/${r.id}"`}>
      <span class="ro-data"><b>${d.getDate()}</b><small>${MES3[d.getMonth()]}</small><small>${DIA_SEMANA[d.getDay()]}</small></span>
      <span class="ro-tx">
        ${passa ? '<span class="tg tg-teal mb-1 align-self-start"><i class="bi bi-geo-alt-fill"></i> Rota da TI agendada para o seu local</span>' : ''}
        <span class="ro-trajeto">${paradas.map((p) => `<span class="${ehMeu(p.location_id) ? 'meu' : ''}">${esc(p.location_name)}</span>`).join('<i class="bi bi-arrow-right"></i>')}</span>
        <small class="text-muted">${numRota(r)} ${info.join(' · ')}</small>
      </span>
      ${modoPosto ? '' : `${tagSit(r)}${semLink ? '' : '<i class="bi bi-chevron-right ro-seta"></i>'}`}
    </${tag}>`;
  }

  // Rota não concluída: o sistema fechou (o dia passou sem concluir). Reagendar para outro dia volta a rota
  //   para "agendada", avisa quem é dos locais e fica no histórico da rota.
  function reagendar(r) {
    return new Promise((resolve) => {
      const h = hojeIso();
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title"><i class="bi bi-calendar-plus me-2"></i>Reagendar a rota</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body">
          <div class="ro-fechada mb-3"><i class="bi bi-lock-fill"></i><span><b>Rota de ${nomeDia(r.data)}: não concluída.</b> O dia passou sem concluir e o sistema fechou a rota${r.fechada_em ? ` em ${fmt.date(r.fechada_em)}` : ''}.</span></div>
          <div class="ro-trajeto mb-3">${(r.paradas || []).map((p) => `<span>${esc(p.location_name)}</span>`).join('<i class="bi bi-arrow-right"></i>')}</div>
          <label class="form-label fw-semibold mb-1" for="ro-novo-dia">Novo dia</label>
          <input type="date" class="form-control" id="ro-novo-dia" min="${h}" value="${h}">
          <div class="form-text">Quem é dos locais recebe um aviso com o novo dia. Fica registrado no histórico da rota.</div>
        </div>
        <div class="modal-footer"><a class="btn btn-link me-auto" href="#/rotas/${r.id}">Ver a rota</a>
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Agora não</button>
          <button type="button" class="btn btn-primary" id="ro-reag-ok"><i class="bi bi-calendar-check"></i> Reagendar</button></div>
      </div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m);
      let feito = false;
      m.querySelector('a[href]').addEventListener('click', () => modal.hide());
      m.querySelector('#ro-reag-ok').addEventListener('click', async () => {
        const data = m.querySelector('#ro-novo-dia').value;
        if (!data || data < h) { toast('Escolha um dia de hoje em diante.', 'warning'); return; }
        const b = m.querySelector('#ro-reag-ok'); b.disabled = true;
        try {
          await API.post(`/rotas/${r.id}/reagendar`, { data });
          feito = true;
          toast(`Rota reagendada para ${nomeDia(data)}. Os locais foram avisados.`, 'success');
          if (window.recarregarRotasHoje) window.recarregarRotasHoje();
          modal.hide();
        } catch (e) { b.disabled = false; showError(e); }
      });
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(feito); });
      modal.show();
    });
  }

  async function agenda(el, { modoPosto = false } = {}) {
    let vista = 'lista';
    if (modoPosto) vista = 'mes';
    else { try { vista = sessionStorage.getItem('rotas_vista') || 'lista'; } catch { /* padrão */ } }
    const h = hojeIso();
    let ano = new Date().getFullYear(); let mes = new Date().getMonth(); let diaSel = null;
    const pode = !modoPosto && podeMontar();
    const versaoB = !modoPosto && emB();
    if (versaoB) {
      el.innerHTML = `${pode ? `<div class="card panel-card rb-espera"><span class="rb-espera-tx"><b data-rb-espera>Chamados esperando visita</b><small data-rb-espera-tx>Escolha os chamados e os itens, e a rota se monta ao lado.</small></span>
          <a class="btn btn-primary" href="#/rotas/nova"><i class="bi bi-plus-lg"></i> Montar rota</a></div>` : ''}
        <div class="ro-barra"><div class="seg" role="group" aria-label="Ver"><button type="button" data-vista="lista"><i class="bi bi-list-ul"></i> Próximas</button><button type="button" data-vista="mes"><i class="bi bi-calendar3"></i> Mês</button></div></div>
        <div id="ro-corpo">${spinner()}</div>`;
      if (pode) {
        Promise.all([API.get('/dashboard/urgencia'), API.get(`/rotas?de=${h}&ate=${somaDias(h, 60)}`)]).then(([urg, fut]) => {
          const t = semRota(urg, fut.rotas); const tit = el.querySelector('[data-rb-espera]'); const tx = el.querySelector('[data-rb-espera-tx]');
          if (!tit || !tx) return;
          tit.textContent = t.chamados ? `${qtos(t.chamados, 'chamado', 'chamados')} em ${qtos(t.locais, 'local', 'locais')} ainda sem rota` : 'Todos os chamados abertos já têm rota';
          tx.textContent = t.itens ? `${qtos(t.itens, 'item pedido', 'itens pedidos')} para levar` : t.chamados ? 'Nenhum item pedido neles' : 'Dá para montar uma visita sem chamado.';
        }).catch(() => { /* fica o texto de sempre */ });
      }
    } else el.innerHTML = `
      ${modoPosto ? '' : `<div class="ro-barra">
        <div class="seg" role="group" aria-label="Ver"><button type="button" data-vista="lista"><i class="bi bi-list-ul"></i> Próximas</button><button type="button" data-vista="mes"><i class="bi bi-calendar3"></i> Mês</button></div>
        ${pode ? '<a class="btn btn-primary btn-sm ms-auto" href="#/rotas/nova"><i class="bi bi-plus-lg"></i> Montar rota</a>' : ''}
      </div>`}
      <div id="ro-corpo">${spinner()}</div>`;
    const corpo = el.querySelector('#ro-corpo');
    const marcarVista = () => el.querySelectorAll('[data-vista]').forEach((b) => b.classList.toggle('active', b.dataset.vista === vista));
    el.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => {
      vista = b.dataset.vista; try { sessionStorage.setItem('rotas_vista', vista); } catch { /* ok */ }
      marcarVista(); render();
    }));
    marcarVista();
    // rota não concluída (o sistema fechou): clicar nela abre o "Reagendar" (com o atalho para ver a rota)
    if (pode) {
      corpo.addEventListener('click', async (e) => {
        const a = e.target.closest('a.ro-cartao.ro-nao_concluida, a.rb-rota.ro-nao_concluida');
        if (!a) return;
        e.preventDefault();
        const id = (a.getAttribute('href') || '').split('/').pop();
        let r;
        try { r = await API.get(`/rotas/${id}`); } catch (err) { showError(err); return; }
        if (r.status === 'concluida' || !r.pode_editar) { location.hash = `#/rotas/${id}`; return; }
        if (await reagendar(r)) render();
      });
    }

    async function lista() {
      let d;
      try { d = await API.get(`/rotas?de=${somaDias(h, -14)}&ate=${somaDias(h, 60)}`); } catch (e) { corpo.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
      const opt = { modoPosto, meuLocal: meusLocais(d) };
      const deHoje = d.rotas.filter((r) => r.data === h);
      const proximas = d.rotas.filter((r) => r.data > h);
      const passadas = d.rotas.filter((r) => r.data < h).reverse();
      const naoConcluidas = passadas.filter((r) => r.status !== 'concluida');
      const concluidas = passadas.filter((r) => r.status === 'concluida');
      if (versaoB) {
        const linhas = (rs) => `<div class="card panel-card rb-linhas">${rs.map(linhaB).join('')}</div>`;
        corpo.innerHTML = `
          <section class="ro-sec"><h3 class="rb-sec">Hoje <small>${dataCurta(h)}</small></h3>
            ${deHoje.length ? linhas(deHoje) : `<div class="ro-vazio">Nenhuma rota para hoje.${pode ? ` <a href="#/rotas/nova?dia=${h}">Montar rota para hoje</a>` : ''}</div>`}</section>
          <section class="ro-sec"><h3 class="rb-sec">Próximos dias</h3>
            ${proximas.length ? linhas(proximas) : '<div class="ro-vazio">Nenhuma rota agendada para os próximos dias.</div>'}</section>
          ${naoConcluidas.length ? `<details class="ro-sec rb-dobra rb-nc"><summary><i class="bi bi-chevron-right ur-seta" aria-hidden="true"></i> ${naoConcluidas.length === 1 ? '1 rota não foi concluída' : `${naoConcluidas.length} rotas não foram concluídas`} <small>${pode ? 'toque numa para reagendar' : 'o dia passou sem concluir'}</small></summary>${linhas(naoConcluidas)}</details>` : ''}
          ${concluidas.length ? `<details class="ro-sec rb-dobra"><summary><i class="bi bi-chevron-right ur-seta" aria-hidden="true"></i> ${qtos(concluidas.length, 'concluída', 'concluídas')} nos últimos 14 dias</summary>${linhas(concluidas)}</details>` : ''}`;
        return;
      }
      corpo.innerHTML = `
        <section class="ro-sec"><h6 class="ro-sec-tit"><i class="bi bi-sun"></i> Hoje <small>${dataCurta(h)}</small></h6>
          ${deHoje.length ? deHoje.map((r) => cartao(r, opt)).join('')
    : `<div class="ro-vazio">Nenhuma rota para hoje.${pode ? ` <a href="#/rotas/nova?dia=${h}">Montar rota para hoje</a>` : ''}</div>`}</section>
        ${naoConcluidas.length ? `<section class="ro-sec"><h6 class="ro-sec-tit"><i class="bi bi-exclamation-circle"></i> Não concluídas <small>o dia passou e a rota não foi concluída</small></h6>
          ${naoConcluidas.map((r) => cartao(r, opt)).join('')}</section>` : ''}
        <section class="ro-sec"><h6 class="ro-sec-tit"><i class="bi bi-calendar-week"></i> Próximos dias</h6>
          ${proximas.length ? proximas.map((r) => cartao(r, opt)).join('') : '<div class="ro-vazio">Nenhuma rota agendada para os próximos dias.</div>'}</section>
        ${concluidas.length ? `<details class="ro-sec ro-passadas"><summary class="ro-sec-tit"><i class="bi bi-chevron-right ur-seta"></i> Concluídas nos últimos 14 dias <small>${concluidas.length}</small></summary>
          ${concluidas.map((r) => cartao(r, opt)).join('')}</details>` : ''}`;
    }

    async function mesVista() {
      const de = `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
      const fim = new Date(ano, mes + 1, 0).getDate();
      const ate = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(fim).padStart(2, '0')}`;
      if (!corpo.querySelector('.ro-cal')) {
        corpo.innerHTML = `<div class="card panel-card mb-3 ro-cal"><div class="ag-cab">
            <button class="btn btn-sm btn-outline-secondary" data-mes="-1" title="Mês anterior"><i class="bi bi-chevron-left"></i></button>
            <b class="ro-mes-nome"></b>
            <button class="btn btn-sm btn-outline-secondary" data-mes="1" title="Próximo mês"><i class="bi bi-chevron-right"></i></button>
            <button class="btn btn-sm btn-link" data-mes="0">Hoje</button>
            ${pode ? '<span class="small text-muted ms-auto">Clique num dia sem rota para montar uma rota nele.</span>' : ''}
          </div><div class="ag-grade ro-grade"></div></div><div class="ro-dia-lista"></div>`;
        corpo.querySelectorAll('[data-mes]').forEach((b) => b.addEventListener('click', () => {
          const n = Number(b.dataset.mes);
          if (!n) { ano = new Date().getFullYear(); mes = new Date().getMonth(); } else { mes += n; if (mes < 0) { mes = 11; ano -= 1; } if (mes > 11) { mes = 0; ano += 1; } }
          diaSel = null; mesVista();
        }));
      }
      corpo.querySelector('.ro-mes-nome').textContent = `${MESES[mes]} de ${ano}`;
      let d;
      try { d = await API.get(`/rotas?de=${de}&ate=${ate}`); } catch (e) { corpo.querySelector('.ro-dia-lista').innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
      const meuLocal = meusLocais(d);
      const passaNoMeu = (r) => (r.paradas || []).some((p) => meuLocal.includes(String(p.location_id)));
      const porDia = {};
      d.rotas.forEach((r) => { (porDia[r.data] = porDia[r.data] || []).push(r); });
      const vazias = (new Date(ano, mes, 1).getDay() + 6) % 7; // segunda = 0
      let cel = SEMANA.map((s) => `<div class="ag-sem">${s}</div>`).join('');
      for (let i = 0; i < vazias; i += 1) cel += '<div class="ag-dia vazio"></div>';
      for (let dd = 1; dd <= fim; dd += 1) {
        const iso = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        const rs = porDia[iso] || [];
        cel += `<button type="button" class="ag-dia ${iso === h ? 'hoje' : ''} ${iso === diaSel ? 'sel' : ''} ${rs.length ? 'tem' : ''} ${rs.some(passaNoMeu) ? 'meu' : ''} ${iso < h ? 'passado' : ''}" data-dia="${iso}">
          <span class="ag-n">${dd}</span>
          ${rs.map((r) => `<span class="ro-chip ro-${situacao(r)}" title="${esc((r.paradas || []).map((p) => p.location_name).join(' → '))}"><i class="bi bi-truck"></i>${(r.paradas || []).length}</span>`).join('')}
        </button>`;
      }
      corpo.querySelector('.ro-grade').innerHTML = cel;
      corpo.querySelectorAll('.ag-dia[data-dia]').forEach((b) => b.addEventListener('click', () => {
        const dia = b.dataset.dia;
        // dia sem rota (hoje ou depois): já vai montar a rota nele
        if (pode && !(porDia[dia] || []).length && dia >= h) { location.hash = `#/rotas/nova?dia=${dia}`; return; }
        diaSel = diaSel === dia ? null : dia; mesVista();
      }));
      const opt = { modoPosto, meuLocal };
      const lista = d.rotas.filter((r) => !diaSel || r.data === diaSel);
      corpo.querySelector('.ro-dia-lista').innerHTML = `
        ${diaSel && pode && diaSel >= h ? `<div class="mb-2"><a class="btn btn-sm btn-outline-primary" href="#/rotas/nova?dia=${diaSel}"><i class="bi bi-plus-lg"></i> Montar outra rota para ${dataCurta(diaSel)}</a></div>` : ''}
        ${lista.length ? (versaoB ? `<div class="card panel-card rb-linhas">${lista.map(linhaB).join('')}</div>` : lista.map((r) => cartao(r, opt)).join(''))
    : emptyState(diaSel ? 'Nenhuma rota neste dia' : 'Nenhuma rota neste mês', modoPosto ? 'Quando a TI agendar uma visita ao seu local, ela aparece aqui.' : (pode ? 'Clique num dia para montar uma rota nele.' : 'Quando a ORCIM agendar uma rota, ela aparece aqui.'), 'bi-calendar3', pode && !modoPosto ? { href: `#/rotas/nova${diaSel && diaSel >= h ? `?dia=${diaSel}` : ''}`, label: 'Montar rota', icon: 'bi-plus-lg' } : null)}`;
    }
    const render = () => (vista === 'mes' ? mesVista() : lista());
    render();
  }

  // ---------------- Montar rota: 3 passos (1 dia e técnico · 2 locais e ordem · 3 o que levar e agendar) ----------------
  async function montar(el) {
    if (!podeMontar()) { location.hash = '#/rotas'; toast('Seu perfil não monta rotas.', 'warning'); return; }
    const qs = new URLSearchParams(location.hash.split('?')[1] || '');
    const editarId = /^\d+$/.test(qs.get('editar') || '') ? qs.get('editar') : null;
    const h = hojeIso();
    el.innerHTML = spinner();
    let urg; let todos = []; let tecnicos = []; let futuras = { rotas: [] }; let plano = null; let manuts = { itens: [] }; let baseOrcim = null; let setoresLista = [];
    try {
      [urg, todos, tecnicos, futuras, plano, manuts, baseOrcim, setoresLista] = await Promise.all([
        API.get('/dashboard/urgencia'), API.get('/locations?active=true').catch(() => []), API.get('/rotas/tecnicos').catch(() => []),
        API.get(`/rotas?de=${h}&ate=${somaDias(h, 60)}`).catch(() => ({ rotas: [] })), editarId ? API.get(`/rotas/${editarId}`) : null,
        manutsAbertas(), API.get('/settings/base-orcim').catch(() => null), API.get('/rotas/setores').catch(() => [])]);
    } catch (e) { el.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    // Base da ORCIM (Dados da empresa): a rota sugere sair dela
    const temBase = !!(baseOrcim && Number.isFinite(Number(baseOrcim.latitude)) && Number.isFinite(Number(baseOrcim.longitude)));
    const nomeBase = temBase ? (baseOrcim.nome || 'Base da ORCIM') : '';
    // manutenções abertas por local (buscar no local ou devolver consertado)
    const manutMap = manutPorLocal(manuts.itens);
    if (plano && plano.status === 'nao_concluida') { toast('Essa rota não foi concluída e está fechada: reagende para outro dia.', 'warning'); location.hash = `#/rotas/${plano.id}`; return; }
    if (plano && (!plano.pode_editar || plano.status === 'concluida')) {
      toast(plano.status === 'concluida' ? 'Essa rota já foi concluída.' : 'Só quem agendou, o técnico da rota ou o admin mestre editam.', 'warning');
      location.hash = `#/rotas/${plano.id}`; return;
    }
    if (plano && window.migalhaDetalhe) window.migalhaDetalhe(`Editar a rota ${codRota({ id: plano.id || editarId })} de ${nomeDia(plano.data)}`);
    const temCoord = (l) => l.latitude != null && l.longitude != null && l.latitude !== '' && l.longitude !== '';
    // locais: os que têm chamado aberto (por score) e, se precisar, qualquer local com coordenadas
    let porId = new Map();
    const montarMapa = () => {
      porId = new Map();
      urg.locais.filter((l) => l.location_id && temCoord(l)).forEach((l) => porId.set(String(l.location_id), { ...l, lat: Number(l.latitude), lng: Number(l.longitude), manut: manutMap.get(String(l.location_id)) || [] }));
    };
    montarMapa();
    // entregas pendentes por local (a caixinha ao lado do score; pega fogo se for de operação parada)
    const entMap = U.entregasPorLocal(urg);
    // itens a buscar para manutenção por local (a chave ao lado da caixinha; pega fogo se for de operação parada)
    const chaveMap = U.manutPorLocal(urg);
    // candidatos: locais com chamado aberto (por score) e, depois, os que só têm item para buscar ou devolver da manutenção
    const candidatos = () => {
      const c = urg.locais.filter((l) => l.location_id && temCoord(l)).map((l) => String(l.location_id));
      [...manutMap.keys()].filter((k) => !c.includes(k) && (manutMap.get(k) || []).some((o) => tipoManut(o) !== 'conserto')
        && todos.some((l) => String(l.id) === k && temCoord(l))).forEach((k) => c.push(k));
      return c;
    };
    const pegar = (id) => {
      id = String(id);
      if (porId.has(id)) return porId.get(id);
      const l = todos.find((x) => String(x.id) === id) || (plano && (plano.paradas || []).map((p) => ({ ...p, id: p.location_id, name: p.location_name })).find((x) => String(x.id) === id));
      if (!l) return null;
      const p = { location_id: l.id, location_name: l.name, city: l.city, address: l.address, entity_name: l.entity_name, latitude: l.latitude, longitude: l.longitude,
        lat: Number(l.latitude), lng: Number(l.longitude), score: 0, chamados: [], atrasados: 0, manut: manutMap.get(id) || [] };
      porId.set(id, p);
      return p;
    };
    const semCoord = urg.locais.filter((l) => !(l.location_id && temCoord(l)));
    const locaisCoord = todos.filter(temCoord);
    // locais que já têm rota agendada (fora a que está sendo editada)
    const jaTemRota = {};
    const jaTemRotaId = {}; // a rota que já passa no local (para mostrar o número dela)
    (futuras.rotas || []).filter((r) => String(r.id) !== String(editarId || '') && r.status !== 'concluida')
      .forEach((r) => (r.paradas || []).forEach((p) => { const k = String(p.location_id); if (!jaTemRota[k] || r.data < jaTemRota[k]) { jaTemRota[k] = r.data; jaTemRotaId[k] = r; } }));

    let prefs = { qtd: 5 };
    try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('rotas_prefs') || '{}') }; } catch { /* padrão */ }
    const salvarPrefs = () => { try { localStorage.setItem('rotas_prefs', JSON.stringify(prefs)); } catch { /* ok */ } };
    // ponto de partida das contas: a localização atual (padrão) ou a Base da ORCIM
    let saida = Saida.ler(temBase);
    let veioDaB = false;
    let passo = plano ? 2 : 1; // editando: já abre nos locais (o dia e o técnico vêm da rota)
    // o mapa do passo 2: a tela redesenha a cada clique, então o mapa guarda onde a pessoa deixou (centro e zoom)
    let mapaAtual = null; let vistaMapa = null;
    let escolhidos = []; // ids dos locais da rota
    let modoOrdem = 'curto'; // 'curto' (o sistema calcula) | 'manual' (a pessoa arrastou)
    let ordemManual = null; let fimId = '';
    const fora = new Set(); // pedidos desmarcados
    const dentro = new Set(); // (10/12/2026) pedidos ainda não separados que vão mesmo assim
    const foraM = new Set(); // manutenções desmarcadas (buscar ou devolver)
    const foraC = new Set(); // chamados desmarcados na checklist da parada (não atende nesta rota)
    let naOrcim = {};
    const diaPedido = qs.get('dia');
    const campos = {
      dia: plano ? plano.data : (/^\d{4}-\d{2}-\d{2}$/.test(diaPedido || '') && diaPedido >= h ? diaPedido : h),
      tec: plano ? String(plano.technician_id || '') : String(eu().id),
      setores: plano ? (plano.setores || []).map((x) => String(x.id)) : [], // (14/12/2026) contas de setor atendidas
      nota: plano ? plano.nota || '' : '',
    };
    // rota de outro dia sai da Base da ORCIM (a localização de agora só vale para hoje)
    if (campos.dia !== h && temBase) saida = 'base';
    if (plano) {
      escolhidos = (plano.paradas || []).map((p) => String(p.location_id));
      escolhidos.forEach(pegar);
      modoOrdem = 'manual'; ordemManual = [...escolhidos];
      (plano.itens_fora || []).forEach((x) => fora.add(String(x)));
      (plano.itens_dentro || []).forEach((x) => dentro.add(String(x)));
      (plano.manut_fora || []).forEach((x) => foraM.add(String(x)));
      (plano.chamados_fora || []).forEach((x) => foraC.add(String(x)));
    }

    const pontoInicio = () => Saida.ponto(saida, temBase ? baseOrcim : null, nomeBase);
    const ordemAtual = () => {
      const ps = escolhidos.map(pegar).filter(Boolean);
      if (modoOrdem === 'manual' && ordemManual) {
        const fixos = ordemManual.filter((id) => escolhidos.includes(id)).map(pegar).filter(Boolean);
        return fixos.concat(ps.filter((p) => !ordemManual.includes(String(p.location_id))));
      }
      if (fimId && !escolhidos.includes(fimId)) fimId = '';
      return ps.length ? maisCurto(ps, pontoInicio(), fimId) : [];
    };

    // agendar (ou salvar a edição): o mesmo nas duas versões
    async function salvarRota(btn) {
      if (!campos.dia) { toast('Escolha o dia da rota.', 'warning'); return; }
      const ordem = ordemAtual();
      const itens = ordem.flatMap((p) => itensDaParada(p, foraC)).filter((m) => m.status !== 'entregue');
      const manutsRota = ordem.flatMap((p) => p.manut || []);
      // só guarda os desmarcados que ainda estão nas paradas desta rota
      const ids = new Set(itens.map((m) => String(m.id)));
      const idsM = new Set(manutsRota.map((o) => String(o.id)));
      const idsC = new Set(ordem.flatMap((p) => (p.chamados || []).map((c) => String(c.id))));
      const corpo = { data: campos.dia, technician_id: campos.tec || null, nota: campos.nota.trim(), locais: ordem.map((p) => p.location_id), setores: campos.setores,
        itens_fora: [...fora].filter((x) => ids.has(x)), manut_fora: [...foraM].filter((x) => idsM.has(x)), chamados_fora: [...foraC].filter((x) => idsC.has(x)),
        itens_dentro: [...dentro].filter((x) => ids.has(x)) };
      btn.disabled = true;
      try {
        let id = plano ? plano.id : null;
        if (plano) await API.request('PUT', `/rotas/${plano.id}`, corpo);
        else id = (await API.post('/rotas', corpo)).id;
        toast(plano ? 'Rota atualizada.' : 'Rota agendada. Os locais foram avisados.', 'success');
        if (window.recarregarRotasHoje) window.recarregarRotasHoje();
        location.hash = `#/rotas/${id}`;
      } catch (e) { btn.disabled = false; showError(e); }
    }

    const PASSOS = [[1, 'Dia, técnico e setor'], [2, 'Locais e ordem'], [3, 'O que levar e agendar']];
    el.innerHTML = `<div class="ro-passos ro-nao-imprime">${PASSOS.map(([n, t]) => `<button type="button" class="ro-passo-bt" data-ir="${n}"><span class="ro-pn">${n}</span>${t}</button>`).join('<i class="bi bi-chevron-right"></i>')}
        ${plano ? `<a class="btn btn-sm btn-link ms-auto" href="#/rotas/${plano.id}">Voltar sem salvar</a>` : ''}</div>
      <div id="ro-tela"></div>`;
    const tela = el.querySelector('#ro-tela');
    const $ = (s) => tela.querySelector(s);
    const ir = (n) => {
      if (n > 1 && !campos.dia) { toast('Escolha o dia da rota.', 'warning'); passo = 1; pintar(); return; }
      if (n > 2 && !escolhidos.length) { toast('Escolha pelo menos um local.', 'warning'); return; }
      // rota nova: ao chegar nos locais a sugestão já vem pronta (e é refeita se o dia mudou e ninguém mexeu nela)
      //   (vindo da versão B com chamados já marcados, fica o que a pessoa marcou)
      if (n === 2 && !plano && !(veioDaB && escolhidos.length) && (!sugestao || (!sugestao.ajustada && sugestao.dia !== campos.dia))) sugerir(false);
      passo = n; pintar(); window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    el.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => ir(Number(b.dataset.ir))));
    // a localização atual: pede ao navegador; sem acesso, usa a Base da ORCIM (se tiver) e avisa
    let refazerB = null; // versão B: refaz só a lista e a rota, sem mexer na busca que a pessoa está digitando
    const usarGps = () => Saida.gps().then((g) => {
      if (!g && saida === 'gps' && temBase) { saida = 'base'; toast('Não deu para pegar a sua localização: as contas saem da Base da ORCIM.', 'warning'); }
      reSugerir(); if (emB() && refazerB) refazerB(); else pintar();
    });
    // trocar o ponto de partida em qualquer etapa
    tela.addEventListener('click', (e) => {
      const b = e.target.closest('[data-saida]');
      if (!b || b.dataset.saida === saida) return;
      saida = b.dataset.saida; Saida.gravar(saida);
      reSugerir(); if (emB() && refazerB) refazerB(`[data-saida="${saida}"]`); else pintar();
      if (saida === 'gps' && !Saida.cache) usarGps();
    });
    if (saida === 'gps' && !Saida.cache) usarGps();

    // ---- Sugerir rota (varinha) ----
    //   Começa pelo local mais urgente (operação parada pesa mais) e junta os que ficam no caminho, dando
    //   preferência a quem traz mais urgência por hora a mais de viagem, até chegar na quantidade de locais
    //   escolhida (− / +). O tempo (estrada estimada pela distância + ~40 min em cada parada) aparece só como informação.
    //   Pula os locais que já têm visita marcada até o dia escolhido. "Outra sugestão" monta a próxima com os que ficaram de fora.
    // quantos locais a sugestão junta (− / +); o tempo aparece só como informação, com aviso se passar de um dia
    const QTD_MAX = 12; const DIA_H = 8;
    const qtdAlvo = () => Math.max(1, Math.min(QTD_MAX, Math.round(Number(prefs.qtd) || 5)));
    const PARADA_H = 40 / 60;
    // local que já tem visita marcada até o dia escolhido fica fora da sugestão
    const visitaAte = (id) => !!jaTemRota[String(id)] && jaTemRota[String(id)] <= campos.dia;
    let sugestao = null; // { ids, motivos, horas, fora, comRota, tempo, ajustada } ou { vazia, comRota }
    const jaSugeridos = new Set();
    const horasEstrada = (a, b) => (temPonto(a) && temPonto(b) ? (dist(a, b) * U.FATOR_ESTRADA) / U.VELOCIDADE : 0);
    const manutDoLocal = (p) => (p.manut || []).filter((o) => tipoManut(o) !== 'conserto').length;
    const valor = (p) => (Number(p.score) || 0) + 2 * manutDoLocal(p) + (U.temParada(p.chamados || []) ? 10 : 0);
    const porque = (p) => [U.temParada(p.chamados || []) ? 'operação parada' : '', (p.chamados || []).length ? `score ${U.n1(p.score)}` : '',
      manutDoLocal(p) ? `${manutDoLocal(p)} de manutenção para buscar/devolver` : ''].filter(Boolean).join(', ');
    function sugerir(outra = false) {
      if (!outra) jaSugeridos.clear();
      const ini = pontoInicio();
      const cands = candidatos().map(pegar).filter((p) => p && temPonto(p));
      const comRota = cands.filter((p) => visitaAte(p.location_id)).length;
      const livres = cands.filter((p) => !visitaAte(p.location_id) && !jaSugeridos.has(String(p.location_id)))
        .sort((a, b) => valor(b) - valor(a));
      if (!livres.length && outra && jaSugeridos.size) {
        toast('Todos os locais urgentes já entraram nas sugestões: voltei para a primeira.', 'info');
        sugerir(false); return;
      }
      if (!livres.length) { sugestao = { vazia: true, comRota, dia: campos.dia }; return; }
      const alvo = qtdAlvo();
      const ancora = livres[0];
      const rota = [ancora];
      let horas = horasEstrada(ini, ancora) + PARADA_H;
      while (rota.length < alvo) {
        let melhor = null;
        livres.forEach((c) => {
          if (rota.includes(c)) return;
          // quanto de viagem a mais custa encaixar este local no melhor ponto da rota atual
          //   (pos = onde ele entra na rota; a rota fica sempre na ordem da viagem)
          const temIni = temPonto(ini);
          const seq = temIni ? [ini, ...rota] : rota;
          let extra = temIni ? Infinity : horasEstrada(c, seq[0]); let pos = 0;
          seq.forEach((a, i) => {
            const b = seq[i + 1];
            const d = b ? horasEstrada(a, c) + horasEstrada(c, b) - horasEstrada(a, b) : horasEstrada(a, c);
            if (d < extra) { extra = d; pos = temIni ? i : i + 1; }
          });
          const custo = extra + PARADA_H;
          const nota = valor(c) / custo;
          if (!melhor || nota > melhor.nota) melhor = { c, custo, nota, pos };
        });
        if (!melhor) break;
        rota.splice(melhor.pos, 0, melhor.c); horas += melhor.custo;
      }
      const ordem = maisCurto(rota, ini, '');
      const res = resumoKm(ordem, ini);
      const motivos = {};
      ordem.forEach((p) => {
        const id = String(p.location_id);
        if (p === ancora) { motivos[id] = `o mais urgente (${porque(p)})`; return; }
        let perto = null; let dm = Infinity;
        ordem.forEach((o) => { if (o !== p) { const d = dist(o, p); if (d < dm) { dm = d; perto = o; } } });
        const kmPerto = Math.round(dm * U.FATOR_ESTRADA);
        motivos[id] = `${kmPerto <= 25 ? 'no caminho: ' : ''}a ~${U.n1(kmPerto)} km de ${esc(perto.location_name)} (${porque(p)})`;
      });
      const estradaH = res.trechos.reduce((s, d) => s + d, 0) / U.VELOCIDADE;
      escolhidos = ordem.map((p) => String(p.location_id));
      escolhidos.forEach((id) => jaSugeridos.add(id));
      vistaMapa = null; // sugestão nova: o mapa enquadra a rota nova
      // o local de cada setor escolhido continua na rota (a sugestão não tira)
      campos.setores.forEach((sid) => { const st = setoresLista.find((x) => String(x.id) === sid); const lid = st && String(st.location_id); if (lid && pegar(lid) && !escolhidos.includes(lid)) escolhidos.push(lid); });
      modoOrdem = 'curto'; ordemManual = null; fimId = '';
      // operação parada que ficou de fora (longe demais para caber): avisa pelo nome
      const paradaFora = livres.filter((p) => !rota.includes(p) && U.temParada(p.chamados || [])).map((p) => p.location_name);
      sugestao = { ids: [...escolhidos], motivos, horas: estradaH + ordem.length * PARADA_H, fora: livres.length - rota.length, paradaFora, comRota, dia: campos.dia, ajustada: false };
    }
    // a pessoa mexeu na rota sugerida
    const ajustou = () => { if (sugestao && !sugestao.vazia) sugestao.ajustada = true; };
    // o ponto de partida mudou: refaz a sugestão (se a pessoa ainda não mexeu nela)
    function reSugerir() { if (sugestao && !sugestao.vazia && !sugestao.ajustada) sugerir(false); }
    const varinhaHtml = () => {
      const s = sugestao;
      const n = qtdAlvo();
      let corpo = '<small class="ro-var-dica">Começa pelo local mais urgente e junta os que ficam no caminho até chegar na quantidade. Depois é só ajustar.</small>';
      if (s && s.vazia) corpo = `<small class="ro-var-dica">Nenhum local com chamado aberto para sugerir${s.comRota ? ` (${s.comRota} já ${s.comRota === 1 ? 'tem' : 'têm'} visita marcada até esse dia)` : ''}. Inclua um local na lista.</small>`;
      else if (s) {
        const fora = [s.fora ? `${s.fora} ${s.fora === 1 ? 'local com chamado ficou' : 'locais com chamado ficaram'} de fora` : '',
          s.comRota ? `${s.comRota} já ${s.comRota === 1 ? 'tem' : 'têm'} visita marcada até esse dia` : ''].filter(Boolean).join(' · ');
        const longa = s.horas > DIA_H + 0.01;
        corpo = `<div class="ro-var-res"><i class="bi bi-stars"></i><span><b>Sugestão com ${s.ids.length} ${s.ids.length === 1 ? 'local' : 'locais'}:</b>
          ~${U.n1(Math.round(s.horas * 10) / 10)} h contando ~40 min em cada parada${s.ajustada ? ' · <span class="ro-var-ajust">você ajustou</span>' : ''}
          ${longa ? `<small class="ro-var-alerta"><i class="bi bi-clock-history"></i> Passa de um dia de trabalho (~${DIA_H} h). Veja se vale tirar um local ou dividir em duas rotas.</small>` : ''}
          ${fora ? `<small>${fora}${s.fora ? '. <b>Outra sugestão</b> troca pelos próximos da lista.' : ''}</small>` : ''}
          ${(s.paradaFora || []).length ? `<small class="ro-var-alerta"><i class="bi bi-fire"></i> Ficou de fora com operação parada: <b>${s.paradaFora.map(esc).join(', ')}</b>. Aumente a quantidade ou troque um local.</small>` : ''}</span></div>`;
      }
      return `<div class="ro-varinha">
        <div class="ro-var-topo">
          <span class="ro-qtd"><span class="ro-qtd-tx">Quantos locais?</span>
            <span class="ro-contador"><button type="button" class="btn btn-sm" data-qtd="-1" aria-label="Um local a menos" ${n <= 1 ? 'disabled' : ''}><i class="bi bi-dash-lg"></i></button><b aria-live="polite">${n}</b><button type="button" class="btn btn-sm" data-qtd="1" aria-label="Um local a mais" ${n >= QTD_MAX ? 'disabled' : ''}><i class="bi bi-plus-lg"></i></button></span></span>
          <button type="button" class="btn ro-var-bt" data-sugerir title="Montar a rota sozinho pela urgência e pela distância"><i class="bi bi-magic"></i> Sugerir rota</button>
          ${s && !s.vazia && s.fora ? '<button type="button" class="btn btn-sm btn-outline-secondary ro-var-outra" data-outra><i class="bi bi-arrow-repeat"></i> Outra sugestão</button>' : ''}
        </div>
        ${corpo}
      </div>`;
    };

    // ---- etapa 1: dia e técnico ----
    //   vem primeiro porque muda a sugestão: quem já tem visita marcada até esse dia fica de fora, e as contas
    //   saem da sua localização (hoje) ou da Base da ORCIM (outro dia). Também avisa se o técnico já tem rota no dia.
    function telaDia() {
      const amanha = somaDias(h, 1);
      const doDia = (futuras.rotas || []).filter((r) => r.data === campos.dia && String(r.id) !== String(editarId || '') && r.status !== 'concluida');
      const tec = tecnicos.find((t) => String(t.id) === campos.tec);
      const doTec = tec ? doDia.filter((r) => String(r.technician_id || '') === String(tec.id)) : [];
      const visitados = Object.keys(jaTemRota).filter((k) => jaTemRota[k] <= campos.dia).length;
      tela.innerHTML = `<div class="card panel-card ro-tela ro-tela-dia">
        <div class="ro-q"><b>Quando e quem?</b>
          <small>O dia e o técnico mudam a sugestão de locais: quem já tem visita marcada até esse dia fica de fora, e as contas saem de onde a rota começa.</small></div>
        <div class="ro-campos ro-campos-dia">
          <label>Dia<input type="date" class="form-control form-control-sm" id="ro-dia" min="${plano && plano.data < h ? plano.data : h}" value="${campos.dia}"></label>
          <span class="ro-atalhos" role="group" aria-label="Atalhos de dia">
            <button type="button" class="btn btn-sm ${campos.dia === h ? 'btn-primary' : 'btn-outline-secondary'}" data-dia="${h}">Hoje</button>
            <button type="button" class="btn btn-sm ${campos.dia === amanha ? 'btn-primary' : 'btn-outline-secondary'}" data-dia="${amanha}">Amanhã</button></span>
          <label>Técnico<select class="form-select form-select-sm" id="ro-tec"><option value="">— a definir —</option>
            ${tecnicos.map((t) => `<option value="${t.id}" ${String(t.id) === campos.tec ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
          ${setoresLista.length ? `<label>Setor<select class="form-select form-select-sm" id="ro-setor"><option value="">+ adicionar setor</option>
            ${setoresLista.filter((st) => !campos.setores.includes(String(st.id))).map((st) => `<option value="${st.id}">${esc(st.name)} · ${esc(st.location_name)}</option>`).join('')}</select></label>` : ''}
        </div>
        ${campos.setores.length ? `<div class="ro-setores">${campos.setores.map((sid) => { const st = setoresLista.find((x) => String(x.id) === sid) || (plano && (plano.setores || []).find((x) => String(x.id) === sid)) || { name: 'Setor', location_name: '' };
          return `<span class="ro-setor-chip"><i class="bi bi-people-fill"></i>${esc(st.name)}<small>${esc(st.location_name || '')}</small><button type="button" data-tirar-setor="${sid}" aria-label="Tirar o setor ${esc(st.name)}"><i class="bi bi-x"></i></button></span>`; }).join('')}
          <small class="text-muted">O local de cada setor já entra na rota.</small></div>` : ''}
        <div class="ro-dia-info">
          <div class="ro-dia-linha"><i class="bi bi-calendar-event"></i><span><b>${esc(nomeDia(campos.dia))}</b>${!['hoje', 'amanhã', 'ontem'].includes(nomeDia(campos.dia)) ? '' : ` · ${dataCurta(campos.dia)}`}</span></div>
          ${doTec.length ? `<div class="ro-dia-alerta"><i class="bi bi-exclamation-triangle-fill"></i><span><b>${esc(tec.name)}</b> já tem ${doTec.length === 1 ? 'uma rota' : `${doTec.length} rotas`} neste dia: ${doTec.map((r) => `${numRota(r)} ${esc((r.paradas || []).map((p) => p.location_name).join(' → ') || 'sem paradas')}`).join(' · ')}. Dá para agendar mesmo assim, ou escolha outro dia ou técnico.</span></div>` : ''}
          ${doDia.length ? `<div class="ro-dia-linha"><i class="bi bi-signpost-split"></i><span>${doDia.length === 1 ? 'Já tem 1 rota' : `Já tem ${doDia.length} rotas`} neste dia:
            ${doDia.map((r) => `<a href="#/rotas/${r.id}">${numRota(r)} ${esc(r.technician_name || 'técnico a definir')}: ${esc((r.paradas || []).map((p) => p.location_name).join(' → '))}</a>`).join(' · ')}</span></div>`
    : '<div class="ro-dia-linha text-muted"><i class="bi bi-signpost-split"></i><span>Nenhuma outra rota neste dia.</span></div>'}
          ${visitados ? `<div class="ro-dia-linha text-muted"><i class="bi bi-truck"></i><span>${visitados} ${visitados === 1 ? 'local já tem visita marcada' : 'locais já têm visita marcada'} até esse dia: ${visitados === 1 ? 'fica' : 'ficam'} fora da sugestão.</span></div>` : ''}
          <div class="ro-dia-linha text-muted"><i class="bi bi-geo-fill"></i><span>As contas de distância saem ${saida === 'base' && temBase ? `da <b>${esc(nomeBase)}</b>` : 'da <b>sua localização</b>'}${campos.dia !== h && temBase ? ' (rota de outro dia sai da base)' : ''}. Dá para trocar no próximo passo.</span></div>
        </div>
        <div class="ro-nav"><span></span>
          <button type="button" class="btn btn-primary" data-ir2="2">Próximo: locais e ordem <i class="bi bi-arrow-right"></i></button></div>
      </div>`;
      const mudarDia = (d) => {
        if (!d) return;
        campos.dia = d;
        // rota de outro dia sai da Base da ORCIM; de hoje, volta ao que a pessoa usa
        const antes = saida;
        saida = d !== h && temBase ? 'base' : Saida.ler(temBase);
        if (saida === 'gps' && !Saida.cache) usarGps();
        if (saida !== antes) reSugerir();
        telaDia();
      };
      $('#ro-dia').addEventListener('change', (e) => mudarDia(e.target.value));
      tela.querySelectorAll('[data-dia]').forEach((b) => b.addEventListener('click', () => mudarDia(b.dataset.dia)));
      $('#ro-tec').addEventListener('change', (e) => { campos.tec = e.target.value; telaDia(); });
      // (14/12/2026) setor: entra na lista e o local dele vira parada da rota
      $('#ro-setor')?.addEventListener('change', (e) => {
        const st = setoresLista.find((x) => String(x.id) === e.target.value); if (!st) return;
        campos.setores.push(String(st.id));
        const lid = String(st.location_id);
        if (pegar(lid) && !escolhidos.includes(lid)) { escolhidos.push(lid); if (ordemManual) ordemManual.push(lid); ajustou(); }
        telaDia();
      });
      tela.querySelectorAll('[data-tirar-setor]').forEach((b) => b.addEventListener('click', () => { campos.setores = campos.setores.filter((x) => x !== b.dataset.tirarSetor); telaDia(); }));
      $('[data-ir2]').addEventListener('click', () => ir(2));
    }
    // dia e técnico escolhidos (em cima dos passos 2 e 3, com o atalho para trocar)
    const resumoDia = () => {
      const tec = tecnicos.find((t) => String(t.id) === campos.tec);
      return `<div class="ro-quando"><i class="bi bi-calendar-event"></i><b>${esc(nomeDia(campos.dia))}</b>${!['hoje', 'amanhã', 'ontem'].includes(nomeDia(campos.dia)) ? '' : ` · ${dataCurta(campos.dia)}`}
        <span class="ro-quando-sep">·</span><i class="bi bi-person-badge"></i>${tec ? esc(tec.name) : '<span class="text-muted">técnico a definir</span>'}
        ${campos.setores.length ? `<span class="ro-quando-sep">·</span><i class="bi bi-people-fill"></i>${esc(campos.setores.map((sid) => (setoresLista.find((x) => String(x.id) === sid) || {}).name || 'Setor').join(', '))}` : ''}
        <button type="button" class="btn btn-sm btn-link" data-ir2="1"><i class="bi bi-pencil"></i> trocar</button></div>`;
    };

    // ---- mapa (Leaflet + OpenStreetMap) ----
    //   cada local da empresa com coordenadas: a cor é a urgência (vermelho = operação parada ou score alto,
    //   laranja = médio, verde = baixo, cinza = sem chamado); as paradas da rota com o número e a linha da viagem
    //   saindo do ponto de partida. Clicar num local põe ou tira da rota.
    function desenharMapa(ordem, inicio, cand) {
      const box = $('#ro-mapa'); if (!box) return;
      if (mapaAtual) { mapaAtual.remove(); mapaAtual = null; }
      const ids = new Set([...cand.map(String), ...escolhidos.map(String), ...locaisCoord.map((l) => String(l.id))]);
      mapaLeaflet(box, {
        ordem, inicio, locais: [...ids].map(pegar).filter(Boolean), jaTemRota, jaTemRotaId, vista: vistaMapa, aoMover: (v) => { vistaMapa = v; },
        aoClicar: (id, naRota) => {
          if (emB()) { if (naRota) tirarLocal(id); else porLocal(id); pintar(); return; }
          if (naRota) escolhidos = escolhidos.filter((x) => x !== id); else if (!escolhidos.includes(id)) escolhidos.push(id);
          ajustou(); pintar();
        },
        aoTracar: (t) => { const box = tela.querySelector('.ro-resumo'); if (box) box.outerHTML = resumoBloco(ordem, inicio, mapsUrl(ordem, inicio), t); },
      }).then((m) => { if (!m) return; if (mapaAtual && mapaAtual !== m) mapaAtual.remove(); mapaAtual = m; });
    }

    // ---- etapa 2: locais e ordem (uma tela só) ----
    //   à esquerda os locais, do mais urgente para o menos (marcar = entra na rota); à direita a rota na ordem da visita.
    function telaRota() {
      const cand = candidatos();
      const extras = escolhidos.filter((id) => !cand.includes(id));
      const ordem = ordemAtual();
      const inicio = pontoInicio();
      const r = resumoKm(ordem, inicio);
      const url = mapsUrl(ordem, inicio);
      const noRota = new Map(ordem.map((p, i) => [String(p.location_id), i + 1]));
      const linha = (id, pos) => {
        const l = pegar(id); if (!l) return '';
        const marcado = escolhidos.includes(id);
        const mb = (l.manut || []).filter((o) => tipoManut(o) === 'buscar').length;
        const md = (l.manut || []).filter((o) => tipoManut(o) === 'devolver').length;
        const infoManut = [mb ? `${mb} para buscar` : '', md ? `${md} para devolver` : ''].filter(Boolean).join(' e ');
        return `<label class="ro-cand ${marcado ? 'sel' : ''}">
          <input type="checkbox" class="form-check-input" data-loc="${id}" ${marcado ? 'checked' : ''}>
          <span class="ro-pos">${pos || ''}</span>
          <span class="ro-cand-tx"><b>${esc(l.location_name)}</b>
            <small>${l.chamados.length ? `${l.chamados.length} chamado(s)${l.atrasados ? ` · ${l.atrasados} atrasado(s)` : ''}` : 'sem chamado aberto'}${l.city ? ` · ${esc(l.city)}` : ''}${infoManut ? ` · <span class="text-warning-emphasis"><i class="bi bi-tools"></i> manutenção: ${infoManut}</span>` : ''}${jaTemRota[id] ? ` · <span class="text-primary"><i class="bi bi-truck"></i> já tem a rota ${numRota(jaTemRotaId[id])} ${nomeDia(jaTemRota[id])}</span>` : ''}</small></span>
          ${noRota.has(id) ? `<span class="ro-na-rota" title="Parada ${noRota.get(id)} da rota">${noRota.get(id)}ª</span>` : ''}
          ${U.manutIcone(chaveMap.get(String(id)))}${U.caixaEntregas(entMap.get(String(id)))}${l.chamados.length ? scorePill(l.score, U.temParada(l.chamados)) : ''}
        </label>`;
      };
      const motivo = (p) => (sugestao && sugestao.motivos && sugestao.motivos[String(p.location_id)]
        ? `<small class="ro-motivo"><i class="bi bi-magic"></i> ${sugestao.motivos[String(p.location_id)]}</small>` : '');
      tela.innerHTML = `<div class="card panel-card ro-tela">
        ${resumoDia()}
        ${varinhaHtml()}
        ${resumoBloco(ordem, inicio, url)}
        ${Saida.bloco(saida, temBase, nomeBase)}
        <div class="ro-mapa-box">
          <div class="ro-mapa" id="ro-mapa" aria-label="Mapa dos locais e da rota"></div>
          <div class="ro-mapa-leg"><span><i class="rm-pin rm-quente"></i>urgente / operação parada</span><span><i class="rm-pin rm-morno"></i>médio</span>
            <span><i class="rm-pin rm-calmo"></i>baixo</span><span><i class="rm-pin rm-nada"></i>sem chamado</span><span><i class="rm-pin rm-na-rota rm-calmo">1</i>parada da rota</span>
            <span class="ms-auto">clique num local para pôr ou tirar da rota</span></div>
        </div>
        <div class="ro-montar">
          <section class="ro-col ro-col-locais" aria-label="Locais">
            <h6 class="ro-lista-tit">Locais mais urgentes <small>${cand.length} com chamado aberto, do mais urgente para o menos · marque para pôr na rota</small></h6>
            <div class="ro-cands">${cand.length ? cand.map((id, i) => linha(id, `${i + 1}º`)).join('') : '<div class="dp-vazio">Nenhum local com chamado aberto e coordenadas. Inclua um local abaixo.</div>'}</div>
            ${extras.length ? `<h6 class="ro-lista-tit">Outros locais <small>sem chamado aberto</small></h6><div class="ro-cands">${extras.map((id) => linha(id, '')).join('')}</div>` : ''}
            <div class="ro-outro"><select class="form-select form-select-sm" id="ro-add">
              <option value="">+ Incluir outro local (sem chamado aberto)</option>
              ${locaisCoord.filter((l) => !escolhidos.includes(String(l.id)) && !cand.includes(String(l.id))).map((l) => `<option value="${l.id}">${esc(l.name)}${l.city ? ` (${esc(l.city)})` : ''}</option>`).join('')}</select></div>
            ${semCoord.length ? `<div class="ur-sem">Fora da rota por não ter coordenadas: ${semCoord.map((l) => esc(l.location_name)).join(' · ')}. Cadastre a latitude e a longitude em <a href="#/admin/locations">Localizações</a>.</div>` : ''}
          </section>
          <section class="ro-col ro-col-rota" aria-label="Sua rota">
            <div class="ro-rota-cab"><h6 class="ro-lista-tit">Sua rota <small>${ordem.length} parada${ordem.length === 1 ? '' : 's'}, na ordem da visita</small></h6>
              <div class="seg" role="group" aria-label="Como ordenar"><button type="button" data-modo="curto" title="O sistema calcula a ordem mais curta"><i class="bi bi-signpost-split"></i> Mais curto</button><button type="button" data-modo="manual" title="Você arruma a ordem"><i class="bi bi-arrows-move"></i> Eu arrumo</button></div></div>
            ${ordem.length > 1 ? `<div class="ro-ordem-campos">${modoOrdem === 'curto' ? `<label>Terminar em<select class="form-select form-select-sm" id="ro-fim">
              <option value="">— o sistema escolhe —</option>
              ${ordem.map((p) => `<option value="${p.location_id}" ${String(p.location_id) === fimId ? 'selected' : ''}>${esc(p.location_name)}</option>`).join('')}</select></label>`
    : '<span class="small text-muted"><i class="bi bi-grip-vertical"></i> Arraste pela alça (ou use as setas) para mudar a ordem.</span>'}</div>` : ''}
            ${ordem.length ? `<ol class="ro-ordem" id="ro-ordem">
              ${temPonto(inicio) ? `<li class="ro-inicio"><i class="bi bi-geo-fill"></i> Saída: ${esc(inicio.location_name || 'sua localização')}</li>` : ''}
              ${ordem.map((p, i) => `<li class="ro-parada" data-id="${p.location_id}">
                <div class="ro-parada-cab">
                  <span class="ro-alca" data-alca title="Arraste para mudar a ordem"><i class="bi bi-grip-vertical"></i></span>
                  <span class="ur-num">${i + 1}</span>
                  <span class="ro-parada-tx"><b>${esc(p.location_name)}${modoOrdem === 'curto' && fimId && String(p.location_id) === fimId ? ' <i class="bi bi-flag-fill text-success" title="Destino final"></i>' : ''}</b>
                    <small>${esc([p.address, p.city].filter(Boolean).join(' · '))}${r.trechos[i] ? ` · ~${U.n1(Math.round(r.trechos[i]))} km do anterior` : ''}</small>${motivo(p)}</span>
                  ${U.manutIcone(chaveMap.get(String(p.location_id)))}${U.caixaEntregas(entMap.get(String(p.location_id)))}${p.chamados.length ? scorePill(p.score, U.temParada(p.chamados)) : ''}
                  <span class="ro-mover">
                    <button type="button" class="btn btn-sm btn-light" data-sobe="${p.location_id}" title="Passar antes" aria-label="Passar antes" ${i === 0 ? 'disabled' : ''}><i class="bi bi-arrow-up"></i></button>
                    <button type="button" class="btn btn-sm btn-light" data-desce="${p.location_id}" title="Passar depois" aria-label="Passar depois" ${i === ordem.length - 1 ? 'disabled' : ''}><i class="bi bi-arrow-down"></i></button>
                    <button type="button" class="btn btn-sm btn-light" data-tira="${p.location_id}" title="Tirar da rota" aria-label="Tirar da rota"><i class="bi bi-x-lg"></i></button></span>
                </div>
                ${checklistHtml(p, foraC)}
              </li>`).join('')}
            </ol>` : '<div class="ro-rota-vazia"><i class="bi bi-signpost-2"></i>Marque os locais ao lado ou use <b>Sugerir rota</b>.</div>'}
          </section>
        </div>
        <div class="ro-nav"><button type="button" class="btn btn-outline-secondary" data-ir2="1"><i class="bi bi-arrow-left"></i> Dia e técnico</button>
          <span class="text-muted small ms-auto">${escolhidos.length} local(is) na rota</span>
          <button type="button" class="btn btn-primary" data-ir2="3" ${escolhidos.length ? '' : 'disabled'}>Próximo: o que levar <i class="bi bi-arrow-right"></i></button></div>
      </div>`;
      // locais: marcar põe na rota, desmarcar tira
      tela.querySelectorAll('[data-loc]').forEach((c) => c.addEventListener('change', () => {
        const id = c.dataset.loc;
        if (c.checked) { if (!escolhidos.includes(id)) escolhidos.push(id); } else escolhidos = escolhidos.filter((x) => x !== id);
        ajustou(); pintar();
      }));
      $('#ro-add').addEventListener('change', (e) => { const id = e.target.value; if (id && pegar(id) && !escolhidos.includes(id)) { escolhidos.push(id); ajustou(); } pintar(); });
      // varinha
      $('[data-sugerir]').addEventListener('click', () => {
        sugerir(false); pintar();
        if (sugestao && !sugestao.vazia) toast(`Rota sugerida com ${sugestao.ids.length} parada(s). Ajuste à vontade.`, 'success');
      });
      $('[data-outra]')?.addEventListener('click', () => { sugerir(true); pintar(); });
      // quantos locais: − / + refaz a sugestão com a nova quantidade
      tela.querySelectorAll('[data-qtd]').forEach((b) => b.addEventListener('click', () => {
        prefs.qtd = Math.max(1, Math.min(QTD_MAX, qtdAlvo() + Number(b.dataset.qtd))); salvarPrefs();
        sugerir(false); pintar();
      }));
      // ordem
      tela.querySelectorAll('[data-modo]').forEach((b) => {
        b.classList.toggle('active', b.dataset.modo === modoOrdem);
        b.addEventListener('click', () => {
          if (b.dataset.modo === 'manual' && modoOrdem !== 'manual') ordemManual = ordemAtual().map((p) => String(p.location_id));
          modoOrdem = b.dataset.modo; pintar();
        });
      });
      $('#ro-fim')?.addEventListener('change', (e) => { fimId = e.target.value; pintar(); });
      const mover = (id, passoMov) => {
        const lista = ordemAtual().map((p) => String(p.location_id));
        const i = lista.indexOf(String(id)); const j = i + passoMov;
        if (i < 0 || j < 0 || j >= lista.length) return;
        [lista[i], lista[j]] = [lista[j], lista[i]];
        ordemManual = lista; modoOrdem = 'manual'; pintar();
      };
      tela.querySelectorAll('[data-sobe]').forEach((b) => b.addEventListener('click', () => mover(b.dataset.sobe, -1)));
      tela.querySelectorAll('[data-desce]').forEach((b) => b.addEventListener('click', () => mover(b.dataset.desce, 1)));
      tela.querySelectorAll('[data-tira]').forEach((b) => b.addEventListener('click', () => { escolhidos = escolhidos.filter((x) => x !== String(b.dataset.tira)); ajustou(); pintar(); }));
      if ($('#ro-ordem')) arrastavel($('#ro-ordem'), (ids) => { ordemManual = ids; modoOrdem = 'manual'; pintar(); });
      // checklist dos chamados de cada parada (o "O que levar" do próximo passo segue o que ficou marcado)
      ligarChecklist(tela, foraC, () => {});
      desenharMapa(ordem, inicio, cand);
      tela.querySelectorAll('[data-ir2]').forEach((b) => b.addEventListener('click', () => ir(Number(b.dataset.ir2))));
    }

    // ---- etapa 3: o que levar e agendar ----
    async function tela3() {
      const ordem = ordemAtual();
      const itens = ordem.flatMap((p) => itensDaParada(p, foraC)).filter((m) => m.status !== 'entregue');
      const faltaOrcim = itens.filter((m) => !(m.id in naOrcim));
      if (faltaOrcim.length) Object.assign(naOrcim, await procurarOrcim(faltaOrcim));
      if (passo !== 3) return;
      const url = mapsUrl(ordem, pontoInicio());
      const op = { modo: 'planejar', fora, dentro, foraM, naOrcim, podeMexer: true };
      const manutsRota = ordem.flatMap((p) => p.manut || []);
      const blocos = ordem.map((p, i) => {
        const lista = itensDaParada(p, foraC).filter((m) => m.status !== 'entregue');
        const ms = p.manut || [];
        return lista.length || ms.length ? `<div class="ro-lv-parada"><div class="ro-lv-cab"><span class="ur-num">${i + 1}</span><b>${esc(p.location_name)}</b></div>
          ${lista.map((m) => itemLevar(m, op)).join('')}${ms.map((o) => manutLevar(o, op)).join('')}</div>` : '';
      }).join('');
      const chsRota = ordem.flatMap((p) => p.chamados || []);
      const nCh = chsRota.filter((c) => !foraC.has(String(c.id))).length;
      tela.innerHTML = `<div class="card panel-card ro-tela">
        ${resumoDia()}
        <div class="ro-q"><b>O que levar e agendar</b>
          ${chsRota.length ? `<span class="small text-muted"><i class="bi bi-list-check"></i> ${nCh} de ${chsRota.length} chamado(s) para atender nesta rota${nCh < chsRota.length ? ' · os itens dos desmarcados ficam fora' : ''}</span>` : ''}
          <span class="ro-trajeto ro-trajeto-resumo">${ordem.map((p) => `<span>${esc(p.location_name)}</span>`).join('<i class="bi bi-arrow-right"></i>')}</span></div>
        ${resumoBloco(ordem, pontoInicio(), url)}
        <div class="ro-campos">
          <label class="ro-nota">Observação<input class="form-control form-control-sm" id="ro-nota" maxlength="500" placeholder="Saída 8h da base, levar toner" value="${esc(campos.nota)}"></label>
        </div>
        <div class="ro-levar-box">
          <div class="ro-levar-cab">${U.caixaPixel(24)}<span><b>O que levar</b><small id="ro-lv-conta"></small></span>
            ${contarLevar(itens, fora, naOrcim, manutsRota, foraM, dentro).total ? '<button type="button" class="btn btn-sm btn-link ms-auto" id="ro-lv-todos"></button>' : ''}</div>
          ${blocos || `<div class="ro-sem-ch">Nenhum material pedido${Inv.ligado() ? ' nem item de manutenção' : ''} nessas paradas.</div>`}
        </div>
        <div class="ro-nav"><button type="button" class="btn btn-outline-secondary" data-ir2="2"><i class="bi bi-arrow-left"></i> Locais e ordem</button>
          <span class="d-flex gap-2 flex-wrap ms-auto">
            <button type="button" class="btn btn-outline-secondary" id="ro-imprimir"><i class="bi bi-printer"></i> Imprimir</button>
            <button type="button" class="btn btn-primary" id="ro-salvar"><i class="bi bi-calendar-check"></i> ${plano ? 'Salvar alterações' : 'Agendar rota'}</button></span></div>
        <div class="small text-muted text-end">Quem é desses locais recebe um aviso com o dia da visita.</div>
      </div>`;
      resumoPelasRuas(tela, ordem, pontoInicio(), url); // km e tempo pelas ruas, quando o traçado chegar
      const conta = () => {
        const c = contarLevar(itens, fora, naOrcim, manutsRota, foraM, dentro);
        const txt = $('#ro-lv-conta'); if (txt) txt.textContent = c.total ? `${c.marcados} de ${c.total} marcados para esta rota · marque o que vai. O que ainda não foi separado ${Inv.ligado() ? 'pode ir sem passar pelo estoque' : 'também pode ir'}; o que ficar desmarcado, o gestor é avisado quando a rota começar.` : 'Nada para levar ou buscar nessas paradas.';
        const bt = $('#ro-lv-todos'); if (bt) bt.textContent = c.marcados === c.total ? 'Desmarcar todos' : 'Marcar todos';
      };
      ligarCaixas(tela, fora, conta, foraM, dentro);
      $('#ro-lv-todos')?.addEventListener('click', () => {
        const c = contarLevar(itens, fora, naOrcim, manutsRota, foraM, dentro);
        const todosMarcados = c.marcados === c.total;
        tela.querySelectorAll('[data-levar], [data-manut], [data-levar-sem]').forEach((cx) => {
          cx.checked = !todosMarcados;
          if (cx.dataset.levarSem) { if (todosMarcados) dentro.delete(cx.dataset.levarSem); else dentro.add(cx.dataset.levarSem); const l2 = cx.closest('.ro-lv-item'); l2.classList.toggle('marcado', !todosMarcados); l2.classList.toggle('fora', todosMarcados); return; }
          const conj = cx.dataset.manut ? foraM : fora; const idc = cx.dataset.manut || cx.dataset.levar;
          if (todosMarcados) conj.add(idc); else conj.delete(idc);
          const l = cx.closest('.ro-lv-item'); l.classList.toggle('marcado', !todosMarcados); l.classList.toggle('fora', todosMarcados);
        });
        conta();
      });
      conta();
      $('#ro-nota').addEventListener('input', (e) => { campos.nota = e.target.value; });
      tela.querySelectorAll('[data-ir2]').forEach((b) => b.addEventListener('click', () => ir(Number(b.dataset.ir2))));
      $('#ro-imprimir').addEventListener('click', () => imprimir(tela));
      $('#ro-salvar').addEventListener('click', () => salvarRota($('#ro-salvar')));
    }

    // ================= Versão B (em teste): uma tela só =================
    //   1 (à esquerda) os chamados de cada local, do mais urgente para o menos, com os itens pedidos embaixo: o que a pessoa
    //     marca entra na rota (o local entra junto; os outros chamados dele ficam para outra visita).
    //   2 (à direita) a rota: a ordem mais curta, o km, o dia, o técnico e o botão de agendar. O resto fica em "Mais opções".
    const RB_PAG = 12; const RB_CHS = 4;
    const rb = { busca: '', filtro: 'todos', ver: 'lista', quantos: RB_PAG, abertos: new Set(), opcoes: campos.setores.length > 0 || !!campos.nota, pediu: new Set() };
    const chsDe = (id) => (pegar(id) || {}).chamados || [];
    const manutsDe = (id) => ((pegar(id) || {}).manut || []).filter((o) => tipoManut(o) !== 'conserto');
    // põe o local na rota: com tudo ou só com o que a pessoa marcou (so: { ch } ou { manut })
    function porLocal(id, so = null) {
      id = String(id);
      if (!pegar(id)) return;
      if (!escolhidos.includes(id)) { escolhidos.push(id); if (ordemManual && !ordemManual.includes(id)) ordemManual.push(id); }
      chsDe(id).forEach((c) => { const k = String(c.id); if (so && so.ch !== k) foraC.add(k); else foraC.delete(k); });
      manutsDe(id).forEach((o) => { const k = String(o.id); if (so && so.manut !== k) foraM.add(k); else foraM.delete(k); });
      ajustou();
    }
    function tirarLocal(id) {
      id = String(id);
      escolhidos = escolhidos.filter((x) => x !== id);
      chsDe(id).forEach((c) => foraC.delete(String(c.id))); manutsDe(id).forEach((o) => foraM.delete(String(o.id)));
      ajustou();
    }
    // marcou ou desmarcou um chamado (ou uma manutenção): sem nada marcado, o local sai da rota
    function marcarUm(id, tipo, k, sim) {
      if (sim && !escolhidos.includes(id)) { porLocal(id, { [tipo]: k }); return; }
      const conj = tipo === 'ch' ? foraC : foraM;
      if (sim) conj.delete(k); else conj.add(k);
      if (!sim && !chsDe(id).some((c) => !foraC.has(String(c.id))) && !manutsDe(id).some((o) => !foraM.has(String(o.id)))) tirarLocal(id);
      ajustou();
    }
    const itensAbertos = (c) => itensDoChamado(c).filter((m) => m.status !== 'entregue');
    const levaDe = (p) => contarLevar(itensDaParada(p, foraC).filter((m) => m.status !== 'entregue'), fora, naOrcim, p.manut || [], foraM, dentro).marcados;
    const vaoDe = (p) => (p.chamados || []).filter((c) => !foraC.has(String(c.id))).length;
    const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    function telaUnica() {
      const cand = candidatos();
      const temItem = (l) => (l.chamados || []).some((c) => itensAbertos(c).length) || manutsDe(l.location_id).length > 0;
      const atrasado = (l) => (l.chamados || []).some((c) => c.dias_atraso > 0 || c.dias_para_prazo === 0);
      const lista = () => [...escolhidos.filter((id) => !cand.includes(id)), ...cand];
      const FILTROS = [['todos', 'Todos', () => true], ['itens', 'Com item para levar', temItem], ['prazo', 'Atrasados ou vencendo hoje', atrasado]];
      const textoDe = (l) => semAcento([l.location_name, l.city, l.address, l.entity_name, ...(l.chamados || []).flatMap((c) => [c.number, c.title, c.category_name, ...itensDoChamado(c).map((m) => m.name)])].join(' '));
      const passa = (id) => { const l = pegar(id); if (!l) return false; const f = FILTROS.find((x) => x[0] === rb.filtro); return f[2](l) && (!rb.busca || textoDe(l).includes(semAcento(rb.busca))); };

      tela.innerHTML = `<div class="rb">
        <section class="card panel-card rb-esq" aria-label="Chamados e itens">
          <div class="rb-tit"><span class="ur-num" aria-hidden="true">1</span><div><h3>Chamados e itens</h3><small>Marque o que vai atender. O que foi pedido em cada chamado aparece junto.</small></div>
            <div class="seg" role="group" aria-label="Ver os locais"><button type="button" data-rb-ver="lista"><i class="bi bi-list-ul"></i> Lista</button><button type="button" data-rb-ver="mapa"><i class="bi bi-map"></i> Mapa</button></div></div>
          <div class="rb-filtros">
            <div class="input-group input-group-sm rb-busca"><span class="input-group-text"><i class="bi bi-search" aria-hidden="true"></i></span><input type="search" class="form-control" id="rb-busca" placeholder="Local, chamado ou item" aria-label="Buscar local, chamado ou item" value="${esc(rb.busca)}"></div>
            <div class="tb-grupo rb-chips" role="group" aria-label="Filtrar os locais"></div></div>
          <div id="rb-lista"></div>
          <div class="rb-barra ro-nao-imprime"></div>
        </section>
        <section class="card panel-card rb-dir" id="rb-rota" aria-label="Sua rota"></section></div>`;
      const box = $('#rb-lista'); const dir = $('#rb-rota');

      const cartaoLocal = (id) => {
        const l = pegar(id); if (!l) return '';
        const naRota = escolhidos.includes(id);
        const chs = l.chamados || []; const ms = l.manut || [];
        const marcados = naRota ? chs.filter((c) => !foraC.has(String(c.id))).length + manutsDe(id).filter((o) => !foraM.has(String(o.id))).length : 0;
        const parcial = naRota && marcados < chs.length + manutsDe(id).length;
        const op = { modo: 'planejar', fora, dentro, foraM: naRota ? foraM : new Set(ms.map((o) => String(o.id))), naOrcim, podeMexer: true };
        const todosVisiveis = naRota || rb.abertos.has(id) || rb.busca || chs.length <= RB_CHS + 1;
        const vis = todosVisiveis ? chs : chs.slice(0, RB_CHS);
        const visita = jaTemRota[id] ? `<span class="rb-visita"><i class="bi bi-truck" aria-hidden="true"></i> visita marcada ${nomeDia(jaTemRota[id])}${jaTemRotaId[id] ? ` (rota ${codRota(jaTemRotaId[id])})` : ''}</span>` : '';
        return `<article class="rb-loc ${naRota ? 'sel' : ''}" data-rb-loc="${id}">
          <label class="rb-loc-cab"><input type="checkbox" class="form-check-input" data-rb-local="1" ${naRota ? 'checked' : ''} ${parcial ? 'data-parcial="1"' : ''} aria-label="Visitar ${esc(l.location_name)} com tudo o que está aberto">
            <span class="rb-loc-tx"><b>${esc(l.location_name)}</b><small>${[esc(l.city || ''), chs.length ? qtos(chs.length, 'chamado', 'chamados') : 'sem chamado aberto', visita].filter(Boolean).join(' · ')}</small></span>
            <span class="ro-na-rota" data-rb-pos hidden></span>${chs.length ? scorePill(l.score, U.temParada(chs)) : ''}</label>
          ${vis.map((c) => {
    const marcado = naRota && !foraC.has(String(c.id)); const its = itensAbertos(c);
    return chamadoB(c, { marcado, attr: 'data-rb-ch', itens: !its.length ? '' : marcado ? `<div class="rb-itens">${its.map((m) => itemLevar(m, op)).join('')}</div>` : itensEmTexto(its) });
  }).join('')}
          ${vis.length < chs.length ? `<button type="button" class="btn btn-sm btn-link rb-ver-mais" data-rb-abrir="1">Ver mais ${chs.length - vis.length} chamados</button>` : ''}
          ${ms.length ? `<div class="rb-itens rb-manut">${ms.map((o) => manutLevar(o, op)).join('')}</div>` : ''}
        </article>`;
      };
      const marcarParciais = (raiz) => raiz.querySelectorAll('[data-parcial]').forEach((c) => { c.indeterminate = true; });

      function pintarFiltros() {
        const ids = lista();
        tela.querySelector('.rb-filtros').classList.toggle('d-none', rb.ver === 'mapa');
        tela.querySelectorAll('[data-rb-ver]').forEach((b) => { b.classList.toggle('active', b.dataset.rbVer === rb.ver); b.setAttribute('aria-pressed', String(b.dataset.rbVer === rb.ver)); });
        tela.querySelector('.rb-chips').innerHTML = FILTROS.map(([k, nome, f]) => { const n = ids.filter((id) => f(pegar(id) || {})).length;
          return `<button type="button" class="f-chip ${rb.filtro === k ? 'on' : ''} ${n ? '' : 'f-zero'}" data-rb-filtro="${k}" aria-pressed="${rb.filtro === k}">${nome} <b>${n}</b></button>`; }).join('');
      }
      function pintarLista() {
        if (mapaAtual) { mapaAtual.remove(); mapaAtual = null; }
        if (rb.ver === 'mapa') {
          box.innerHTML = `<div class="ro-mapa-box"><div class="ro-mapa rb-mapa-lista" id="ro-mapa" aria-label="Mapa dos locais e da rota"></div>
            <div class="ro-mapa-leg"><span><i class="rm-pin rm-quente"></i>urgente</span><span><i class="rm-pin rm-morno"></i>médio</span><span><i class="rm-pin rm-calmo"></i>baixo</span><span><i class="rm-pin rm-nada"></i>sem chamado</span>
              <span>Clique num local para pôr ou tirar da rota.</span></div></div>`;
          desenharMapa(ordemAtual(), pontoInicio(), cand);
          return;
        }
        const ids = lista().filter(passa);
        const semVisita = ids.filter((id) => !jaTemRota[id] || escolhidos.includes(id)); const comVisita = ids.filter((id) => !semVisita.includes(id));
        // com muitos locais, mostra os mais urgentes; os que já estão na rota aparecem sempre
        const mostra = semVisita.filter((id, i) => i < rb.quantos || escolhidos.includes(id)); const faltam = semVisita.length - mostra.length;
        const outros = locaisCoord.filter((l) => !escolhidos.includes(String(l.id)) && !cand.includes(String(l.id)));
        box.innerHTML = `${mostra.map(cartaoLocal).join('')}
          ${!ids.length ? `<div class="ro-vazio">${rb.busca || rb.filtro !== 'todos' ? 'Nenhum local com esse filtro. <button type="button" class="btn btn-sm btn-link p-0" data-rb-limpar-filtro>Ver todos</button>' : 'Nenhum chamado aberto agora. Dá para incluir um local abaixo.'}</div>` : ''}
          ${faltam > 0 ? `<div class="ds-mais"><button type="button" class="btn btn-sm btn-outline-secondary" data-rb-mais>Mostrar mais</button><small>${mostra.length} de ${semVisita.length} locais</small></div>` : ''}
          ${comVisita.length ? `<h4 class="rb-sec">Já têm visita marcada</h4>${comVisita.map(cartaoLocal).join('')}` : ''}
          ${outros.length && rb.filtro === 'todos' ? `<div class="ro-outro"><select class="form-select form-select-sm" id="ro-add" aria-label="Incluir um local sem chamado aberto"><option value="">+ Incluir um local sem chamado aberto</option>
            ${outros.map((l) => `<option value="${l.id}">${esc(l.name)}${l.city ? ` (${esc(l.city)})` : ''}</option>`).join('')}</select></div>` : ''}
          ${semCoord.length ? `<div class="ur-sem">Fora da rota por não ter o endereço no mapa: ${semCoord.map((l) => esc(l.location_name)).join(' · ')}. Cadastre a latitude e a longitude em <a href="#/admin/locations">Localizações</a>.</div>` : ''}`;
        marcarParciais(box); pintarPosicoes();
      }
      // a posição de cada local na rota, sem refazer a lista
      function pintarPosicoes() {
        const pos = new Map(ordemAtual().map((p, i) => [String(p.location_id), i + 1]));
        box.querySelectorAll('[data-rb-loc]').forEach((a) => { const n = pos.get(a.dataset.rbLoc); const s = a.querySelector('[data-rb-pos]'); s.hidden = !n; s.textContent = n ? `${n}ª parada` : ''; });
      }
      function pintarLocal(id, foco) {
        const a = box.querySelector(`[data-rb-loc="${id}"]`); if (!a) return;
        const html = cartaoLocal(id); a.insertAdjacentHTML('afterend', html); const novo = a.nextElementSibling; a.remove();
        marcarParciais(novo);
        if (foco) novo.querySelector(foco)?.focus({ preventScroll: true });
      }

      // ---- a rota (à direita) ----
      let espera = null;
      function pintarRota(foco) {
        const ordem = ordemAtual(); const inicio = pontoInicio(); const url = mapsUrl(ordem, inicio); const r = resumoKm(ordem, inicio);
        const nCh = ordem.reduce((s, p) => s + vaoDe(p), 0); const nIt = ordem.reduce((s, p) => s + levaDe(p), 0);
        const conta = [qtos(ordem.length, 'local', 'locais'), qtos(nCh, 'chamado', 'chamados'), qtos(nIt, 'item', 'itens')].join(' · ');
        const amanha = somaDias(h, 1);
        const tec = tecnicos.find((t) => String(t.id) === campos.tec);
        const doTec = tec ? (futuras.rotas || []).filter((x) => x.data === campos.dia && String(x.id) !== String(editarId || '') && x.status !== 'concluida' && String(x.technician_id || '') === String(tec.id)) : [];
        const s = sugestao; const sug = s && !s.vazia && !s.ajustada && ordem.length;
        const horas = r.trechos.reduce((a, d) => a + d, 0) / U.VELOCIDADE + ordem.length * PARADA_H;
        const rolagem = dir.scrollTop;
        dir.innerHTML = `<div class="rb-tit"><span class="ur-num" aria-hidden="true">2</span><div><h3>Sua rota</h3><small aria-live="polite">${ordem.length ? conta : 'Nenhum local ainda'}</small></div>
            ${ordem.length ? '<button type="button" class="btn btn-sm btn-link" data-rb-limpar>Limpar</button>' : ''}</div>
          ${!ordem.length ? `<div class="ro-rota-vazia rb-vazia"><i class="bi bi-signpost-2" aria-hidden="true"></i><span>${s && s.vazia ? 'Nenhum local com chamado aberto para sugerir.' : 'Marque os chamados na lista, ou comece por uma sugestão.'}</span>
              <button type="button" class="btn btn-sm btn-outline-primary" data-rb-sugerir><i class="bi bi-magic"></i> Sugerir pelos mais urgentes</button></div>` : `
          ${sug ? `<div class="rb-sug"><span><i class="bi bi-magic" aria-hidden="true"></i> Sugestão com</span>
              <span class="ro-contador"><button type="button" class="btn btn-sm" data-rb-qtd="-1" aria-label="Um local a menos" ${qtdAlvo() <= 1 ? 'disabled' : ''}><i class="bi bi-dash-lg"></i></button><b aria-live="polite">${s.ids.length}</b><button type="button" class="btn btn-sm" data-rb-qtd="1" aria-label="Um local a mais" ${qtdAlvo() >= QTD_MAX || !s.fora ? 'disabled' : ''}><i class="bi bi-plus-lg"></i></button></span>
              <span>${s.ids.length === 1 ? 'local' : 'locais'}</span>${s.fora ? '<button type="button" class="btn btn-sm btn-link" data-rb-outra>Outra</button>' : ''}</div>
            ${(s.paradaFora || []).length ? `<div class="rb-aviso"><i class="bi bi-fire" aria-hidden="true"></i><span>Ficou de fora com operação parada: <b>${s.paradaFora.map(esc).join(', ')}</b>.</span></div>` : ''}` : ''}
          <ol class="ro-ordem rb-ordem" id="ro-ordem">${ordem.map((p, i) => `<li class="ro-parada" data-id="${p.location_id}">
              ${ordem.length > 1 ? '<span class="ro-alca" data-alca title="Arraste para mudar a ordem"><i class="bi bi-grip-vertical" aria-hidden="true"></i></span>' : ''}<span class="ur-num">${i + 1}</span>
              <span class="ro-parada-tx"><b>${esc(p.location_name)}</b><small>${[vaoDe(p) ? qtos(vaoDe(p), 'chamado', 'chamados') : 'sem chamado', levaDe(p) ? qtos(levaDe(p), 'item', 'itens') : '', r.trechos[i] ? `~${U.n1(Math.round(r.trechos[i]))} km` : ''].filter(Boolean).join(' · ')}</small></span>
              <span class="ro-mover">${ordem.length > 1 ? `<button type="button" class="btn btn-sm btn-light" data-sobe="${p.location_id}" title="Passar antes" aria-label="Passar ${esc(p.location_name)} antes" ${i === 0 ? 'disabled' : ''}><i class="bi bi-arrow-up"></i></button>
                <button type="button" class="btn btn-sm btn-light" data-desce="${p.location_id}" title="Passar depois" aria-label="Passar ${esc(p.location_name)} depois" ${i === ordem.length - 1 ? 'disabled' : ''}><i class="bi bi-arrow-down"></i></button>` : ''}
                <button type="button" class="btn btn-sm btn-light" data-tira="${p.location_id}" title="Tirar da rota" aria-label="Tirar ${esc(p.location_name)} da rota"><i class="bi bi-x-lg"></i></button></span></li>`).join('')}</ol>
          ${modoOrdem === 'manual' && ordem.length > 2 ? '<button type="button" class="btn btn-sm btn-link rb-curto" data-rb-curto><i class="bi bi-signpost-split"></i> Usar a ordem mais curta</button>' : ''}
          ${resumoBloco(ordem, inicio, url)}
          ${horas > DIA_H + 0.01 ? `<div class="rb-aviso"><i class="bi bi-clock-history" aria-hidden="true"></i><span>Passa de um dia de trabalho: ~${U.n1(Math.round(horas))} h, com 40 min em cada parada.</span></div>` : ''}`}
          <div class="rb-campo"><span id="rb-dia-rot">Quando</span><div class="rb-dias" role="group" aria-labelledby="rb-dia-rot">
              <button type="button" class="f-chip ${campos.dia === h ? 'on' : ''}" data-dia="${h}" aria-pressed="${campos.dia === h}">Hoje</button><button type="button" class="f-chip ${campos.dia === amanha ? 'on' : ''}" data-dia="${amanha}" aria-pressed="${campos.dia === amanha}">Amanhã</button>
              <input type="date" class="form-control form-control-sm" id="ro-dia" aria-label="Outro dia" min="${plano && plano.data < h ? plano.data : h}" value="${campos.dia}"></div></div>
          <label class="rb-campo"><span>Técnico</span><select class="form-select form-select-sm" id="ro-tec"><option value="">A definir</option>${tecnicos.map((t) => `<option value="${t.id}" ${String(t.id) === campos.tec ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
          ${doTec.length ? `<div class="rb-aviso"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i><span>${esc(tec.name)} já tem ${doTec.length === 1 ? 'uma rota' : `${doTec.length} rotas`} neste dia: ${doTec.map((x) => numRota(x)).join(' ')}</span></div>` : ''}
          <details class="rb-dobra rb-opcoes" ${rb.opcoes ? 'open' : ''}><summary><i class="bi bi-chevron-right ur-seta" aria-hidden="true"></i> Mais opções <small>setor, observação, de onde sai</small></summary>
            ${setoresLista.length ? `<label class="rb-campo"><span>Setor</span><select class="form-select form-select-sm" id="ro-setor"><option value="">+ adicionar setor</option>
              ${setoresLista.filter((st) => !campos.setores.includes(String(st.id))).map((st) => `<option value="${st.id}">${esc(st.name)} · ${esc(st.location_name)}</option>`).join('')}</select></label>` : ''}
            ${campos.setores.length ? `<div class="ro-setores">${campos.setores.map((sid) => { const st = setoresLista.find((x) => String(x.id) === sid) || { name: 'Setor' };
    return `<span class="ro-setor-chip"><i class="bi bi-people-fill"></i>${esc(st.name)}<button type="button" data-tirar-setor="${sid}" aria-label="Tirar o setor ${esc(st.name)}"><i class="bi bi-x"></i></button></span>`; }).join('')}</div>` : ''}
            <label class="rb-campo"><span>Observação</span><input class="form-control form-control-sm" id="ro-nota" maxlength="500" placeholder="Saída 8h da base, levar toner" value="${esc(campos.nota)}"></label>
            <div class="rb-campo"><span>De onde sai</span>${Saida.seletor(saida, temBase)}<small data-saida-tx>${Saida.texto(saida, nomeBase)}</small></div>
            ${ordem.length > 1 && modoOrdem === 'curto' ? `<label class="rb-campo"><span>Terminar em</span><select class="form-select form-select-sm" id="ro-fim"><option value="">O sistema escolhe</option>
              ${ordem.map((p) => `<option value="${p.location_id}" ${String(p.location_id) === fimId ? 'selected' : ''}>${esc(p.location_name)}</option>`).join('')}</select></label>` : ''}</details>
          <div class="rb-acoes"><button type="button" class="btn btn-primary" id="ro-salvar" ${ordem.length ? '' : 'disabled'}><i class="bi bi-calendar-check"></i> ${plano ? 'Salvar alterações' : 'Agendar rota'}</button>
            ${plano ? `<a class="btn btn-link" href="#/rotas/${plano.id}">Voltar sem salvar</a>` : ''}<small>Quem é desses locais recebe um aviso com o dia.</small></div>`;
        dir.scrollTop = rolagem;
        tela.querySelector('.rb-barra').innerHTML = ordem.length ? `<span>${conta}</span><button type="button" class="btn btn-primary" data-rb-ir-rota>Ver a rota <i class="bi bi-arrow-down"></i></button>` : '';
        ligarRota(ordem);
        if (foco) dir.querySelector(foco)?.focus({ preventScroll: true });
        // km e tempo pelas ruas, depois que a pessoa para de marcar
        clearTimeout(espera);
        if (ordem.length) espera = setTimeout(() => {
          const chave = ordem.map((p) => p.location_id).join();
          tracar(ordem, inicio).then((t) => { const rs = t && dir.isConnected && ordemAtual().map((p) => p.location_id).join() === chave && dir.querySelector('.ro-resumo'); if (rs) rs.outerHTML = resumoBloco(ordem, inicio, url, t); });
        }, 500);
        buscarOrcim(ordem);
      }
      // item pedido que tem no Estoque da ORCIM: pergunta uma vez por item e mostra a etiqueta
      function buscarOrcim(ordem) {
        const falta = ordem.flatMap((p) => itensDaParada(p, foraC)).filter((m) => m.status !== 'entregue' && !rb.pediu.has(String(m.id)));
        if (!falta.length) return;
        falta.forEach((m) => rb.pediu.add(String(m.id)));
        procurarOrcim(falta).then((achou) => {
          if (!achou || !Object.keys(achou).length) return;
          Object.assign(naOrcim, achou);
          if (box.isConnected && rb.ver === 'lista') ordem.forEach((p) => { if ((p.chamados || []).some((c) => itensDoChamado(c).some((m) => m.id in achou))) pintarLocal(String(p.location_id)); });
          pintarPosicoes();
        });
      }
      const mudou = (foco) => { pintarFiltros(); pintarLista(); pintarRota(foco); };
      const mover = (id, d) => {
        const l = ordemAtual().map((p) => String(p.location_id)); const i = l.indexOf(String(id)); const j = i + d;
        if (i < 0 || j < 0 || j >= l.length) return;
        [l[i], l[j]] = [l[j], l[i]]; ordemManual = l; modoOrdem = 'manual'; ajustou(); pintarRota(`[data-${d < 0 ? 'sobe' : 'desce'}="${id}"]`); pintarPosicoes();
      };
      function mudarDia(d, foco) {
        if (!d) return;
        campos.dia = d;
        // rota de outro dia sai da Base da ORCIM; de hoje, volta ao que a pessoa usa
        saida = d !== h && temBase ? 'base' : Saida.ler(temBase);
        if (saida === 'gps' && !Saida.cache) usarGps();
        pintarRota(foco); pintarPosicoes();
      }
      function ligarRota() {
        const em = (sel, ev, f) => dir.querySelectorAll(sel).forEach((b) => b.addEventListener(ev, (e) => f(b, e)));
        em('[data-rb-sugerir]', 'click', () => { sugerir(false); mudou(); });
        em('[data-rb-outra]', 'click', () => { sugerir(true); mudou('[data-rb-outra]'); });
        em('[data-rb-qtd]', 'click', (b) => { prefs.qtd = Math.max(1, Math.min(QTD_MAX, qtdAlvo() + Number(b.dataset.rbQtd))); salvarPrefs(); sugerir(false); mudou(`[data-rb-qtd="${b.dataset.rbQtd}"]`); });
        em('[data-rb-limpar]', 'click', () => { [...escolhidos].forEach(tirarLocal); sugestao = null; modoOrdem = 'curto'; ordemManual = null; fimId = ''; mudou('[data-rb-sugerir]'); });
        em('[data-sobe]', 'click', (b) => mover(b.dataset.sobe, -1));
        em('[data-desce]', 'click', (b) => mover(b.dataset.desce, 1));
        em('[data-tira]', 'click', (b) => { tirarLocal(b.dataset.tira); mudou(); });
        em('[data-rb-curto]', 'click', () => { modoOrdem = 'curto'; ordemManual = null; pintarRota(); pintarPosicoes(); });
        em('[data-dia]', 'click', (b) => mudarDia(b.dataset.dia, `[data-dia="${b.dataset.dia}"]`));
        em('#ro-dia', 'change', (b) => mudarDia(b.value, '#ro-dia'));
        em('#ro-tec', 'change', (b) => { campos.tec = b.value; pintarRota('#ro-tec'); });
        em('#ro-fim', 'change', (b) => { fimId = b.value; pintarRota('#ro-fim'); pintarPosicoes(); });
        em('#ro-nota', 'input', (b) => { campos.nota = b.value; });
        em('.rb-opcoes', 'toggle', (b) => { rb.opcoes = b.open; });
        // o local do setor entra na rota
        em('#ro-setor', 'change', (b) => { const st = setoresLista.find((x) => String(x.id) === b.value); if (!st) return; campos.setores.push(String(st.id)); if (!escolhidos.includes(String(st.location_id))) porLocal(st.location_id); mudou('#ro-setor'); });
        em('[data-tirar-setor]', 'click', (b) => { campos.setores = campos.setores.filter((x) => x !== b.dataset.tirarSetor); pintarRota('#ro-setor'); });
        em('#ro-salvar', 'click', (b) => salvarRota(b));
        const ol = dir.querySelector('#ro-ordem');
        if (ol) arrastavel(ol, (ids) => { ordemManual = ids; modoOrdem = 'manual'; ajustou(); pintarRota(); pintarPosicoes(); });
      }

      // ---- o que a pessoa faz na lista ----
      box.addEventListener('change', (e) => {
        const c = e.target;
        if (c.id === 'ro-add') { if (c.value) { porLocal(c.value); mudou(); } return; }
        const a = c.closest('[data-rb-loc]'); if (!a) return;
        const id = a.dataset.rbLoc; let foco = null;
        if (c.dataset.rbLocal) { if (c.checked) porLocal(id); else tirarLocal(id); foco = '[data-rb-local]'; }
        else if (c.dataset.rbCh) { marcarUm(id, 'ch', c.dataset.rbCh, c.checked); foco = `[data-rb-ch="${c.dataset.rbCh}"]`; }
        else if (c.dataset.manut) { marcarUm(id, 'manut', c.dataset.manut, c.checked); foco = `[data-manut="${c.dataset.manut}"]`; }
        else if (c.dataset.levar) { if (c.checked) fora.delete(c.dataset.levar); else fora.add(c.dataset.levar); foco = `[data-levar="${c.dataset.levar}"]`; }
        else if (c.dataset.levarSem) { if (c.checked) dentro.add(c.dataset.levarSem); else dentro.delete(c.dataset.levarSem); foco = `[data-levar-sem="${c.dataset.levarSem}"]`; }
        else return;
        if (escolhidos.includes(id) || cand.includes(id)) pintarLocal(id, foco); else pintarLista();
        pintarFiltros(); pintarRota(); pintarPosicoes();
      });
      box.addEventListener('click', (e) => {
        if (e.target.closest('[data-rb-mais]')) { rb.quantos += RB_PAG; pintarLista(); return; }
        if (e.target.closest('[data-rb-limpar-filtro]')) { rb.busca = ''; rb.filtro = 'todos'; $('#rb-busca').value = ''; pintarFiltros(); pintarLista(); return; }
        const ab = e.target.closest('[data-rb-abrir]');
        if (ab) { const id = ab.closest('[data-rb-loc]').dataset.rbLoc; rb.abertos.add(id); pintarLocal(id, '[data-rb-local]'); pintarPosicoes(); }
      });
      tela.querySelector('.rb-esq').addEventListener('click', (e) => {
        const f = e.target.closest('[data-rb-filtro]'); const v = e.target.closest('[data-rb-ver]');
        if (f) { rb.filtro = f.dataset.rbFiltro; rb.quantos = RB_PAG; pintarFiltros(); pintarLista(); tela.querySelector(`[data-rb-filtro="${rb.filtro}"]`)?.focus({ preventScroll: true }); }
        if (v && v.dataset.rbVer !== rb.ver) { rb.ver = v.dataset.rbVer; pintarFiltros(); pintarLista(); }
        if (e.target.closest('[data-rb-ir-rota]')) dir.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      let digitando = null;
      $('#rb-busca').addEventListener('input', (e) => { clearTimeout(digitando); digitando = setTimeout(() => { rb.busca = e.target.value.trim(); rb.quantos = RB_PAG; pintarLista(); }, 150); });
      refazerB = (foco) => { if (box.isConnected) mudou(foco); };
      mudou();
    }

    function pintar() {
      el.querySelector('.ro-passos').classList.toggle('d-none', emB());
      if (emB()) { if (mapaAtual) { mapaAtual.remove(); mapaAtual = null; } telaUnica(); return; }
      el.querySelectorAll('[data-ir]').forEach((b) => {
        const n = Number(b.dataset.ir);
        b.classList.toggle('atual', n === passo); b.classList.toggle('feito', n < passo);
      });
      if (mapaAtual) { mapaAtual.remove(); mapaAtual = null; }
      if (passo === 1) telaDia(); else if (passo === 2) telaRota(); else tela3();
    }
    // a chave A | B com esta tela aberta: troca o desenho e guarda o que já foi marcado
    if (window.AB) AB.aoTrocar(() => {
      if (!tela.isConnected || !/^#\/rotas\/nova/.test(location.hash)) return false;
      if (!emB()) { veioDaB = true; passo = escolhidos.length ? 2 : 1; }
      pintar(); return true;
    });
    pintar();
  }

  // ---------------- Página da rota ----------------
  async function pagina(id, el) {
    // o Gestor (e quem não é da equipe) só vê a agenda das rotas
    if (!ehEquipe()) { location.hash = '#/rotas'; toast('Seu perfil vê só a agenda das rotas.', 'info'); return; }
    el.innerHTML = spinner();
    let r; let urg; let manuts; let baseOrcim = null;
    try {
      [r, urg, manuts, baseOrcim] = await Promise.all([API.get(`/rotas/${id}`), API.get('/dashboard/urgencia'), manutsAbertas(),
        API.get('/settings/base-orcim').catch(() => null)]);
    } catch (e) { el.innerHTML = emptyState('Não foi possível abrir a rota', e.message, 'bi-exclamation-triangle'); return; }
    if (window.migalhaDetalhe) window.migalhaDetalhe(`Rota ${codRota(r)} · ${nomeDia(r.data)}`);
    const porLoc = new Map(urg.locais.filter((l) => l.location_id).map((l) => [String(l.location_id), l]));
    const entMap = U.entregasPorLocal(urg);
    const chaveMap = U.manutPorLocal(urg);
    const manutMap = manutPorLocal(manuts.itens);
    const ordem = (r.paradas || []).map((p) => {
      const l = porLoc.get(String(p.location_id));
      return { ...p, lat: p.latitude == null ? NaN : Number(p.latitude), lng: p.longitude == null ? NaN : Number(p.longitude),
        score: l ? l.score : 0, chamados: l ? l.chamados : [], atrasados: l ? l.atrasados : 0, manut: manutMap.get(String(p.location_id)) || [] };
    });
    const fora = new Set((r.itens_fora || []).map(String));
    const dentro = new Set((r.itens_dentro || []).map(String)); // (10/12/2026) não separados que vão mesmo assim
    const foraM = new Set((r.manut_fora || []).map(String));
    const foraC = new Set((r.chamados_fora || []).map(String)); // chamados desmarcados na checklist
    const todasManut = ordem.flatMap((p) => p.manut);
    const sit = situacao(r);
    const modo = r.status === 'agendada' ? 'planejar' : r.status === 'em_andamento' ? 'entregar' : 'ver';
    const todosItens = ordem.flatMap((p) => itensDaParada(p, foraC));
    const naOrcim = modo === 'ver' ? {} : await procurarOrcim(todosItens);
    const res = resumoKm(ordem, null);
    // contas (km, tempo e Google Maps) a partir da localização atual (padrão) ou da Base da ORCIM
    const temBase = !!(baseOrcim && Number.isFinite(Number(baseOrcim.latitude)) && Number.isFinite(Number(baseOrcim.longitude)));
    const nomeBase = temBase ? (baseOrcim.nome || 'Base da ORCIM') : '';
    let saida = Saida.ler(temBase);
    const h = r.hoje || hojeIso();
    const podeComecar = r.pode_agendar && r.status === 'agendada' && r.data <= h;
    const podeConcluir = r.pode_agendar && r.status !== 'concluida' && r.data <= h && (r.status === 'em_andamento' || sit === 'nao_concluida');
    const op = { modo, fora, dentro, foraM, naOrcim, podeMexer: podeEntregar() && r.pode_agendar && r.status !== 'concluida', separar: veOrcim() };
    // a checklist de chamados muda até iniciar a rota (depois, os itens já saíram com o que estava marcado)
    const mexeChecklist = !!r.pode_agendar && r.status === 'agendada';
    const quem = [r.started_at ? `começou ${fmt.dateTime(r.started_at)}${r.started_by_name ? ` (${esc(r.started_by_name)})` : ''}` : '',
      r.concluded_at ? `concluída ${fmt.dateTime(r.concluded_at)}${r.concluded_by_name ? ` (${esc(r.concluded_by_name)})` : ''}` : ''].filter(Boolean).join(' · ');
    // o que levar de cada parada: antes de começar, a caixinha diz o que vai; depois, só os marcados (com "Entregue")
    const levarDaParada = (p) => {
      let itens = itensDaParada(p, foraC);
      let ms = p.manut || [];
      if (modo === 'planejar') itens = itens.filter((m) => m.status !== 'entregue');
      // depois de começar: só o que foi marcado (e saiu); o resto fica para outra rota (o gestor já foi avisado)
      const deixados = modo === 'planejar' ? 0 : itens.filter((m) => m.status !== 'entregue' && m.status !== 'rota').length
        + ms.filter((o) => foraM.has(String(o.id)) || tipoManut(o) === 'conserto').length;
      if (modo !== 'planejar') {
        itens = itens.filter((m) => m.status === 'entregue' || m.status === 'rota');
        ms = ms.filter((o) => !foraM.has(String(o.id)) && tipoManut(o) !== 'conserto');
      }
      if (!itens.length && !ms.length && !deixados) return '';
      return `<div class="ro-levar-parada"><div class="ro-levar-parada-tit"><i class="bi bi-box-seam"></i> Nesta parada</div>
        ${itens.map((m) => itemLevar(m, op)).join('')}${ms.map((o) => manutLevar(o, op)).join('')}
        ${deixados ? `<div class="ro-sem-ch">${deixados} item(ns) ficaram para outra rota.</div>` : ''}</div>`;
    };
    // versão B (em teste): um botão principal, o resto em "Mais"; o mapa dobrado; cada item embaixo do seu chamado
    const paginaB = () => {
      const ini = Saida.ponto(saida, temBase ? baseOrcim : null, nomeBase);
      const planejar = modo === 'planejar';
      const vaoNaRota = (m) => ['entregue', 'rota'].includes(m.status);
      const doDia = planejar ? [] : todosItens.filter(vaoNaRota);
      const mais = [
        '<li><button type="button" class="dropdown-item" id="ro-imprimir"><i class="bi bi-printer"></i> Imprimir</button></li>',
        r.pode_agendar && r.status === 'concluida' ? '<li><button type="button" class="dropdown-item" id="ro-reabrir"><i class="bi bi-arrow-counterclockwise"></i> Reabrir a rota</button></li>' : '',
        r.pode_editar && r.status !== 'concluida' ? '<li><hr class="dropdown-divider"></li><li><button type="button" class="dropdown-item text-danger" id="ro-cancelar"><i class="bi bi-x-circle"></i> Cancelar a rota</button></li>' : ''].join('');
      const parada = (p, i) => {
        const chs = planejar ? p.chamados : p.chamados.filter((c) => !foraC.has(String(c.id)));
        const outros = p.chamados.length - chs.length;
        const ms = (p.manut || []).filter((o) => planejar || (!foraM.has(String(o.id)) && tipoManut(o) !== 'conserto'));
        const ficaram = planejar ? 0 : itensDaParada(p, foraC).filter((m) => !vaoNaRota(m)).length + (p.manut || []).length - ms.length;
        const itensDe = (c) => {
          const its = itensDoChamado(c).filter((m) => (planejar ? m.status !== 'entregue' : vaoNaRota(m)));
          if (!its.length) return '';
          return foraC.has(String(c.id)) ? itensEmTexto(its) : `<div class="rb-itens">${its.map((m) => itemLevar(m, op)).join('')}</div>`;
        };
        const sobra = [outros ? qtos(outros, 'chamado', 'chamados') : '', ficaram ? qtos(ficaram, 'item', 'itens') : ''].filter(Boolean).join(' e ');
        return `<li class="card panel-card ro-parada">
          <div class="ro-parada-cab"><span class="ur-num">${i + 1}</span>
            <span class="ro-parada-tx"><b>${esc(p.location_name)}</b><small>${esc([p.address, p.city].filter(Boolean).join(' · '))}${res.trechos[i] ? ` · <span data-trecho="${i}">~${U.n1(Math.round(res.trechos[i]))} km do anterior</span>` : ''}</small></span>
            ${p.chamados.length ? scorePill(p.score, U.temParada(p.chamados)) : ''}</div>
          <div class="ro-chk rb-chk" data-chk-loc="${p.location_id}">
            ${chs.map((c) => chamadoB(c, { marcado: !foraC.has(String(c.id)), mexe: mexeChecklist, risca: true, itens: itensDe(c) })).join('') || '<div class="rb-nada">Nenhum chamado aberto neste local.</div>'}
            ${ms.length ? `<div class="rb-itens rb-manut">${ms.map((o) => manutLevar(o, op)).join('')}</div>` : ''}
            ${sobra ? `<div class="rb-nada">${sobra} ${outros + ficaram === 1 ? 'ficou' : 'ficaram'} para outra visita.</div>` : ''}
          </div></li>`;
      };
      return `<div class="card panel-card mb-3 ro-cab ro-cab-${sit} rb-cab"><div class="ro-cab-tx">
          <div class="ro-cab-topo"><h5>Rota de ${nomeDia(r.data)} ${tagSit(r)}</h5>
            <div class="ro-cab-botoes ro-nao-imprime">
              ${r.pode_editar && !['concluida', 'nao_concluida'].includes(r.status) ? `<a class="btn btn-outline-secondary" href="#/rotas/nova?editar=${r.id}"><i class="bi bi-pencil"></i> Editar</a>` : ''}
              ${podeComecar ? '<button type="button" class="btn btn-primary" id="ro-comecar"><i class="bi bi-play-fill"></i> Iniciar rota</button>' : ''}
              ${podeConcluir ? '<button type="button" class="btn btn-primary" id="ro-concluir"><i class="bi bi-check2-circle"></i> Concluir rota</button>' : ''}
              ${r.status === 'nao_concluida' && r.pode_editar ? '<button type="button" class="btn btn-primary" id="ro-reagendar"><i class="bi bi-calendar-plus"></i> Reagendar</button>' : ''}
              <div class="dropdown"><button type="button" class="btn btn-outline-secondary" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Mais opções da rota" title="Mais opções"><i class="bi bi-three-dots"></i></button>
                <ul class="dropdown-menu dropdown-menu-end">${mais}</ul></div>
            </div></div>
          <div class="ro-cab-info"><span>${numRota(r)}</span><span><i class="bi bi-person-badge"></i> ${esc(r.technician_name || 'técnico a definir')}</span>
            ${(r.setores || []).length ? `<span><i class="bi bi-people-fill"></i> ${r.setores.map((x) => esc(x.name)).join(', ')}</span>` : ''}
            <span id="ro-lv-resumo"></span>
            ${doDia.length ? `<span><i class="bi bi-box-seam"></i> ${doDia.filter((m) => m.status === 'entregue').length} de ${qtos(doDia.length, 'item entregue', 'itens entregues')}</span>` : ''}
            ${r.nota ? `<span><i class="bi bi-chat-left-text"></i> ${esc(r.nota)}</span>` : ''}</div>
          ${r.status === 'nao_concluida' ? `<div class="ro-fechada"><i class="bi bi-lock-fill"></i><span>O dia passou sem concluir e o sistema fechou a rota${r.fechada_em ? ` em ${fmt.date(r.fechada_em)}` : ''}.</span></div>` : ''}
          ${r.status === 'agendada' && r.data > h ? `<small class="text-muted">Você inicia a rota no dia (${dataCurta(r.data)}).</small>` : ''}
          <div id="ro-resumo-pag">${resumoBloco(ordem, ini, mapsUrl(ordem, ini))}</div>
          <details class="rb-dobra rb-mapa ro-nao-imprime"><summary><i class="bi bi-chevron-right ur-seta" aria-hidden="true"></i> Ver no mapa</summary>
            ${Saida.bloco(saida, temBase, nomeBase)}<div class="ro-mapa-box"><div class="ro-mapa ro-mapa-pag" id="ro-mapa-pag" aria-label="Mapa da rota"></div></div></details>
          ${(r.eventos || []).length ? `<details class="rb-dobra ro-eventos ro-nao-imprime"><summary><i class="bi bi-chevron-right ur-seta" aria-hidden="true"></i> Histórico da rota (${r.eventos.length})</summary>
            <ul>${r.eventos.map((ev) => `<li><small>${fmt.dateTime(ev.created_at)}</small> ${esc(ev.detalhe || ev.acao)}</li>`).join('')}</ul></details>` : ''}
        </div></div>
        <ol class="ro-paradas ro-paradas-pag rb-paradas">${ordem.map(parada).join('')}</ol>`;
    };
    if (emB()) el.innerHTML = paginaB();
    else el.innerHTML = `
      <div class="card panel-card mb-3 ro-cab ro-cab-${sit}">
        <div class="ro-cab-tx">
          <div class="ro-cab-topo"><h5>${numRota(r, 'grande')} Rota de ${nomeDia(r.data)} ${tagSit(r)}</h5>
        <div class="ro-cab-botoes ro-nao-imprime">
          ${podeComecar ? '<button type="button" class="btn btn-primary" id="ro-comecar"><i class="bi bi-play-fill"></i> Iniciar rota</button>' : ''}
          ${podeConcluir ? '<button type="button" class="btn btn-success" id="ro-concluir"><i class="bi bi-check2-circle"></i> Concluir rota</button>' : ''}
          <button type="button" class="btn btn-outline-secondary" id="ro-imprimir"><i class="bi bi-printer"></i> Imprimir</button>
          ${r.pode_editar && !['concluida', 'nao_concluida'].includes(r.status) ? `<a class="btn btn-outline-secondary" href="#/rotas/nova?editar=${r.id}"><i class="bi bi-pencil"></i> Editar</a>` : ''}
          ${r.pode_editar && r.status !== 'concluida' ? '<button type="button" class="btn btn-link text-danger" id="ro-cancelar">Cancelar rota</button>' : ''}
          ${r.pode_agendar && r.status === 'concluida' ? '<button type="button" class="btn btn-link" id="ro-reabrir">Reabrir</button>' : ''}
        </div></div>
          <div class="ro-cab-info"><span><i class="bi bi-person-badge"></i> ${esc(r.technician_name || 'técnico a definir')}</span>
            ${(r.setores || []).length ? `<span><i class="bi bi-people-fill"></i> ${r.setores.map((x) => `${esc(x.name)}${x.location_name ? ` <small class="text-muted">(${esc(x.location_name)})</small>` : ''}`).join(', ')}</span>` : ''}
            <span id="ro-lv-resumo"></span>
            ${r.nota ? `<span><i class="bi bi-chat-left-text"></i> ${esc(r.nota)}</span>` : ''}</div>
          ${r.status === 'nao_concluida' ? `<div class="ro-fechada"><i class="bi bi-lock-fill"></i><span><b>Não concluída.</b> O dia passou sem concluir e o sistema fechou a rota${r.fechada_em ? ` em ${fmt.date(r.fechada_em)}` : ''}.</span>
            ${r.pode_editar ? '<button type="button" class="btn btn-sm btn-primary ro-nao-imprime" id="ro-reagendar"><i class="bi bi-calendar-plus"></i> Reagendar para outro dia</button>' : ''}</div>` : ''}
          ${(r.eventos || []).length ? `<details class="ro-eventos"><summary><i class="bi bi-clock-history"></i> Histórico da rota (${r.eventos.length})</summary>
            <ul>${r.eventos.map((ev) => `<li><small>${fmt.dateTime(ev.created_at)}</small> ${esc(ev.detalhe || ev.acao)}</li>`).join('')}</ul></details>` : ''}
          ${Saida.bloco(saida, temBase, nomeBase)}
          <div id="ro-resumo-pag">${resumoBloco(ordem, Saida.ponto(saida, temBase ? baseOrcim : null, nomeBase), mapsUrl(ordem, Saida.ponto(saida, temBase ? baseOrcim : null, nomeBase)))}</div>
          <div class="ro-mapa-box ro-nao-imprime"><div class="ro-mapa ro-mapa-pag" id="ro-mapa-pag" aria-label="Mapa da rota"></div></div>
          ${quem ? `<small class="text-muted">${quem}</small>` : ''}
          ${r.status === 'agendada' && r.data > h ? `<small class="text-muted">Você inicia a rota no dia (${dataCurta(r.data)}). Até lá, separe e marque o que vai levar em cada parada.</small>` : ''}
        </div>
      </div>
      <ol class="ro-paradas ro-paradas-pag">${ordem.map((p, i) => `<li class="card panel-card ro-parada">
          <div class="ro-parada-cab"><span class="ur-num">${i + 1}</span>
            <span class="ro-parada-tx"><b>${esc(p.location_name)}</b><small>${esc([p.address, p.city].filter(Boolean).join(' · '))}${res.trechos[i] ? ` · <span data-trecho="${i}">~${U.n1(Math.round(res.trechos[i]))} km do anterior</span>` : ''}</small></span>
            ${U.manutIcone(chaveMap.get(String(p.location_id)))}${U.caixaEntregas(entMap.get(String(p.location_id)))}${p.chamados.length ? scorePill(p.score, U.temParada(p.chamados)) : ''}</div>
          ${checklistHtml(p, foraC, { mexe: mexeChecklist })}
          ${levarDaParada(p)}
        </li>`).join('')}</ol>`;
    const recarregar = () => pagina(id, el);
    // o mapa da rota (só para olhar): as paradas numeradas na cor da urgência, a linha da viagem e a saída
    let versaoMapa = 0;
    const desenharMapaPag = () => {
      const v = ++versaoMapa;
      if (mapaPagina) { mapaPagina.remove(); mapaPagina = null; }
      const box = el.querySelector('#ro-mapa-pag');
      if (!box || !ordem.some(temPonto)) { if (box) box.closest('.ro-mapa-box').remove(); return; }
      const ini = Saida.ponto(saida, temBase ? baseOrcim : null, nomeBase);
      const chegouTracado = (t) => {
        if (v !== versaoMapa || !t) return;
        const rb = el.querySelector('#ro-resumo-pag'); if (rb) rb.innerHTML = resumoBloco(ordem, ini, mapsUrl(ordem, ini), t);
        const tr = resumoKm(ordem, ini, t).trechos;
        el.querySelectorAll('[data-trecho]').forEach((sp) => { const d = tr[Number(sp.dataset.trecho)]; if (d) sp.textContent = `${U.n1(Math.round(d))} km do anterior`; });
      };
      // versão B: o mapa fica dobrado; o km e o tempo pelas ruas aparecem mesmo assim
      const dobra = box.closest('details');
      if (dobra && !dobra.open) { tracar(ordem, ini).then(chegouTracado); return; }
      mapaLeaflet(box, { ordem, inicio: ini, valido: () => v === versaoMapa, aoTracar: chegouTracado })
        .then((m) => { if (!m) return; if (mapaPagina && mapaPagina !== m) mapaPagina.remove(); mapaPagina = m; });
    };
    desenharMapaPag();
    el.querySelector('.rb-mapa')?.addEventListener('toggle', (e) => { if (e.target.open) desenharMapaPag(); });
    // ponto de partida: troca o resumo (km, tempo e o link do Google Maps) sem recarregar a página
    const pintarSaida = () => {
      desenharMapaPag();
      const ini = Saida.ponto(saida, temBase ? baseOrcim : null, nomeBase);
      const box = el.querySelector('#ro-resumo-pag');
      if (box) box.innerHTML = resumoBloco(ordem, ini, mapsUrl(ordem, ini));
      el.querySelectorAll('[data-saida]').forEach((b) => b.classList.toggle('active', b.dataset.saida === saida));
      const tx = el.querySelector('[data-saida-tx]'); if (tx) tx.innerHTML = Saida.texto(saida, nomeBase);
    };
    const usarGps = () => Saida.gps().then((g) => {
      if (!g && saida === 'gps' && temBase) { saida = 'base'; toast('Não deu para pegar a sua localização: as contas saem da Base da ORCIM.', 'warning'); }
      pintarSaida();
    });
    el.querySelectorAll('[data-saida]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.saida === saida) return;
      saida = b.dataset.saida; Saida.gravar(saida); pintarSaida();
      if (saida === 'gps' && !Saida.cache) usarGps();
    }));
    if (saida === 'gps' && !Saida.cache) usarGps();
    const abertos = todosItens.filter((m) => m.status !== 'entregue');
    const resumoLevar = () => {
      const c = contarLevar(todosItens, fora, naOrcim, todasManut, foraM, dentro);
      const s = el.querySelector('#ro-lv-resumo');
      if (s) s.innerHTML = c.total && modo === 'planejar' ? `<i class="bi bi-box-seam"></i> ${c.marcados} de ${c.total} marcados para levar ou buscar` : '';
    };
    resumoLevar();
    // checklist dos chamados (antes de iniciar): salva sozinho e refaz a página, porque o "O que levar" muda junto
    let esperaC = null;
    ligarChecklist(el, foraC, () => {
      clearTimeout(esperaC);
      esperaC = setTimeout(async () => {
        try {
          await API.request('PUT', `/rotas/${r.id}/itens`, { itens_fora: [...fora], manut_fora: [...foraM], chamados_fora: [...foraC], itens_dentro: [...dentro] });
          recarregar();
        } catch (e) { showError(e); }
      }, 700);
    });
    // marcar/desmarcar antes de começar: salva sozinho
    let espera = null;
    ligarCaixas(el, fora, () => {
      resumoLevar();
      clearTimeout(espera);
      espera = setTimeout(async () => {
        try { await API.request('PUT', `/rotas/${r.id}/itens`, { itens_fora: [...fora], manut_fora: [...foraM], chamados_fora: [...foraC], itens_dentro: [...dentro] }); } catch (e) { showError(e); }
      }, 400);
    }, foraM, dentro);
    // manutenção na parada (rota em andamento): buscou o item ou devolveu consertado
    const mudarManut = async (b, status, msg) => {
      b.disabled = true;
      try { await API.request('PATCH', `/manutencoes/${b.closest('[data-manut-id]').dataset.manutId}`, { status }); toast(msg, 'success'); recarregar(); } catch (e) { b.disabled = false; showError(e); }
    };
    el.querySelectorAll('[data-retirei]').forEach((b) => b.addEventListener('click', () => mudarManut(b, 'retirada', 'Item retirado para manutenção.')));
    el.querySelectorAll('[data-devolvido]').forEach((b) => b.addEventListener('click', () => mudarManut(b, 'devolvida', 'Item devolvido ao local.')));
    // entregue no local (rota em andamento)
    el.querySelectorAll('[data-entregue]').forEach((b) => b.addEventListener('click', async () => {
      const lin = b.closest('.ro-lv-item');
      b.disabled = true;
      try { if (await Entrega.abrir({ ticketId: lin.dataset.t, mid: lin.dataset.m })) recarregar(); } catch (e) { showError(e); }
      b.disabled = false;
    }));
    // não entregue na parada: volta para separado e vai na próxima rota
    el.querySelectorAll('[data-nao-entregue]').forEach((b) => b.addEventListener('click', async () => {
      const lin = b.closest('.ro-lv-item');
      const m = abertos.find((x) => String(x.id) === lin.dataset.m);
      const motivo = await PedidoUI.perguntarMotivo({ name: m ? m.name : 'Item' });
      if (motivo === null) return;
      b.disabled = true;
      try {
        await API.post(`/tickets/${lin.dataset.t}/materials/${lin.dataset.m}/nao-entregue`, { motivo });
        toast('Voltou para separado: vai na próxima rota.', 'info'); recarregar();
      } catch (e) { b.disabled = false; showError(e); }
    }));
    // ainda é Pedido e tem no Estoque da ORCIM: separa (sai de lá) e já entra nesta rota
    el.querySelectorAll('[data-separar]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await API.post(`/tickets/${b.dataset.t}/materials/${b.dataset.separar}/separar`, {});
        toast('Separado: o item saiu do Estoque da ORCIM e vai nesta rota.', 'success'); recarregar();
      } catch (e) { b.disabled = false; showError(e); }
    }));
    el.querySelector('#ro-imprimir').addEventListener('click', () => imprimir(el));
    el.querySelector('#ro-comecar')?.addEventListener('click', async () => {
      // Iniciar rota: os itens separados e marcados (que ainda não saíram) ficam "a caminho do local" e quem pediu é avisado
      // (10/12/2026) e os ainda não separados que foram marcados (vão sem passar pelo estoque)
      const sair = podeEntregar() ? abertos.filter((m) => m.status !== 'rota' && ((disponivel(m, naOrcim) && !fora.has(String(m.id))) || (semSeparar(m) && dentro.has(String(m.id))))) : [];
      // itens consertados marcados voltam junto ("a caminho do local")
      const voltam = podeEntregar() ? todasManut.filter((o) => o.status === 'pronta' && !foraM.has(String(o.id))) : [];
      const nSai = sair.length + voltam.length;
      if (!await confirmDialog({ title: 'Iniciar rota', body: `${nSai ? `${nSai} item(ns) marcados ficam a caminho do local; quem pediu é avisado. ` : ''}O gestor de cada local recebe um aviso do que ainda não vai nesta rota. A rota fica em andamento até você concluir no fim do dia.`, confirmText: 'Iniciar rota' })) return;
      let falhou = 0;
      for (const m of sair) {
        try { await API.post(`/tickets/${m.ticket_id}/materials/${m.id}/rota`, { destino: m.destino || 'inventario' }); } catch (e) { falhou += 1; showError(e); }
      }
      for (const o of voltam) {
        try { await API.request('PATCH', `/manutencoes/${o.id}`, { status: 'rota' }); } catch (e) { falhou += 1; showError(e); }
      }
      try {
        await API.post(`/rotas/${r.id}/comecar`);
        if (window.recarregarRotasHoje) window.recarregarRotasHoje();
        toast(`Rota iniciada${nSai - falhou ? `: ${nSai - falhou} item(ns) a caminho do local` : ''}.`, 'success'); recarregar();
      } catch (e) { showError(e); }
    });
    el.querySelector('#ro-concluir')?.addEventListener('click', async () => {
      if (!await confirmDialog({ title: 'Concluir rota', body: 'A rota fica concluída na agenda. Itens que ainda estão a caminho do local continuam esperando a confirmação da entrega.', confirmText: 'Concluir rota' })) return;
      try { await API.post(`/rotas/${r.id}/concluir`); if (window.recarregarRotasHoje) window.recarregarRotasHoje(); toast('Rota concluída.', 'success'); recarregar(); } catch (e) { showError(e); }
    });
    el.querySelector('#ro-reagendar')?.addEventListener('click', async () => { if (await reagendar(r)) recarregar(); });
    el.querySelector('#ro-reabrir')?.addEventListener('click', async () => {
      try { await API.post(`/rotas/${r.id}/reabrir`); if (window.recarregarRotasHoje) window.recarregarRotasHoje(); toast('Rota reaberta.', 'info'); recarregar(); } catch (e) { showError(e); }
    });
    el.querySelector('#ro-cancelar')?.addEventListener('click', async () => {
      if (!await confirmDialog({ title: 'Cancelar rota', body: 'A rota sai da agenda e quem é dos locais recebe um aviso de que a visita foi cancelada.', confirmText: 'Cancelar rota', danger: true })) return;
      try { await API.del(`/rotas/${r.id}`); if (window.recarregarRotasHoje) window.recarregarRotasHoje(); toast('Rota cancelada.', 'warning'); location.hash = '#/rotas'; } catch (e) { showError(e); }
    });
  }

  return { agenda, montar, pagina };
})();

Views.rotas = (el) => Rotas.agenda(el);
Views.rotaNova = (el) => Rotas.montar(el);
Views.rota = (id, el) => Rotas.pagina(id, el);
Views.visitas = (el) => Rotas.agenda(el, { modoPosto: true });
