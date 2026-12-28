// ---------------------------------------------------------------
// Views.uxPainel — Painel de UX (16/12/2026), em Sistema. Só a equipe da ORCIM.
//   Números do período, onde as pessoas travam, o mapa de calor (Computador ou Celular, numa moldura de notebook ou de
//   celular, por largura da janela e zoom), as telas na ordem do menu (com as subcategorias), erros, mais clicados,
//   celular x computador e perfis. Os dados são anônimos (uxColeta.js) e ficam sem prazo: exportar (CSV) e apagar (admin mestre).
// ---------------------------------------------------------------
Views.uxPainel = async function uxPainel(el) {
  // (21/12/2026) a mesma resposta das outras telas da equipe (antes: "Não foi possível carregar" com um "Tentar de novo" que não adiantava)
  if (!['admin', 'moderator', 'technician'].includes((API.user || {}).role)) { el.innerHTML = emptyState('Só a equipe da ORCIM', 'O Painel de UX é visto só pela equipe da ORCIM.', 'ic-equipe'); return; }
  const st = { dias: 30, dispositivo: '', quem: '', tipo: '', rota: null, mapaDisp: 'computador', vw: null, soMortos: false };
  const perfilPedido = () => (st.quem === 'Empresa' ? (st.tipo || 'Empresa') : st.quem);
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');
  const pl = (n, um, varios) => (Number(n) === 1 ? um : varios);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const tempo = (s) => { s = Number(s || 0); if (!s) return '—'; if (s < 60) return `${s} s`; const m = Math.floor(s / 60); return m < 60 ? `${m} min ${s % 60 ? `${s % 60} s` : ''}`.trim() : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const bytes = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  // botão ou lugar sem nome (só o seletor, ex. span.pd-falta): uma descrição em português e o seletor pequeno ao lado
  const TAGS = new Set(['a', 'b', 'i', 'p', 'em', 'li', 'td', 'th', 'tr', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'img', 'svg', 'use', 'path', 'span', 'small', 'strong', 'label', 'canvas', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'table', 'tbody', 'picture', 'figure', 'code', 'pre']);
  const ehSeletor = (s) => { const t = String(s || ''); return /^[a-z][a-z0-9]*(\.[\w-]+)*$/.test(t) && (t.includes('.') || TAGS.has(t)); };
  const nomeAlvo = (alvo, n, mortos) => {
    if (!ehSeletor(alvo)) return esc(alvo);
    const s = String(alvo).toLowerCase();
    const tipo = /tag|badge|etiq/.test(s) ? 'Etiqueta' : /tit|nome|^h[1-6]\b/.test(s) ? 'Título' : /item|card|linha|^tr\b|^td\b|^li\b/.test(s) ? 'Linha ou cartão'
      : /^(img|svg|i)\b|ico|icon/.test(s) ? 'Ícone ou imagem' : 'Texto';
    return `${tipo}${mortos && mortos >= n ? ' sem ação' : ''} <code class="ux-alvo-cod">${esc(alvo)}</code>`;
  };
  const seg = (nome, opcoes, atual) => `<div class="seg" role="group" aria-label="${nome}">${opcoes.map(([v, t]) => `<button type="button" data-${nome}="${v}" class="${String(atual) === String(v) ? 'active' : ''}" aria-pressed="${String(atual) === String(v)}">${t}</button>`).join('')}</div>`;

  // as telas na ordem do menu da esquerda (com as subcategorias) e as telas de detalhe dentro da categoria delas
  const normaliza = (href) => { const [c, qs] = String(href || '').split('?'); const aba = new URLSearchParams(qs || '').get('aba'); return c.replace(/\/\d+(?=\/|$)/g, '/:id') + (aba ? `?aba=${aba}` : ''); };
  function telasDoMenu() {
    const itens = typeof buildNav === 'function' ? buildNav(API.user || {}) : [];
    const grupos = [{ nome: 'Principal', itens: [] }]; let g = grupos[0];
    for (const it of itens) {
      if (it.group) { g = { nome: it.group, itens: [] }; grupos.push(g); continue; }
      if (!it.href || it.sep) continue;
      const rota = normaliza(it.href); if (grupos.some((x) => x.itens.some((y) => y.rota === rota))) continue;
      g.itens.push({ rota, nome: it.label, sub: !!it.sub });
    }
    const add = (grupo, rota, nome, sub = true) => { const gg = grupos.find((x) => x.nome === grupo) || grupos[0]; if (!grupos.some((x) => x.itens.some((y) => y.rota === rota))) gg.itens.push({ rota, nome, sub }); };
    add('Atendimento', '#/tickets/:id', 'Um chamado (aberto)'); add('Atendimento', '#/team-tickets', 'Chamados da equipe'); add('Atendimento', '#/visitas', 'Visitas da TI');
    add('Atendimento', '#/rotas/nova', 'Montar rota'); add('Atendimento', '#/rotas/:id', 'Uma rota');
    // (28/12/2026) telas em teste: a versão B logo depois da versão A
    if (window.AB) grupos.forEach((x) => { x.itens = x.itens.flatMap((i) => (AB.temTeste(i.rota) ? [i, { rota: `${i.rota}?aba=${AB.ABA}`, nome: `${i.nome} (versão B)`, sub: true }] : [i])); });
    if (Inv.ligado()) add('Equipamentos', '#/inventory/:id', 'Um equipamento');
    add('Principal', '#/perfil', 'Minha conta', false); add('Principal', '#/privacidade', 'Política de privacidade', false);
    return grupos.filter((x) => x.itens.length);
  }
  const GRUPOS = telasDoMenu();
  const nomeTela = (rota) => { for (const x of GRUPOS) { const i = x.itens.find((y) => y.rota === rota); if (i) return i.nome; } const t = window.pageTitleFromPath ? pageTitleFromPath(String(rota).replace(/:id/g, '1')) : rota; return t === 'Sistema' ? rota.replace(/^#/, '') : t; };

  el.innerHTML = `<div class="ux-painel">
    <div class="ux-filtros">
      <div class="ux-filtros-l">
        ${seg('dias', [[7, '7 dias'], [30, '30 dias'], [90, '90 dias'], ['tudo', 'Tudo']], st.dias)}
        ${seg('disp', [['', 'Todos'], ['computador', '<i class="bi bi-laptop"></i> Computador'], ['celular', '<i class="bi bi-phone"></i> Celular']], st.dispositivo)}
        ${seg('quem', [['', 'Todas as contas'], ['ORCIM', '<i class="bi bi-headset"></i> Equipe ORCIM'], ['Empresa', '<i class="bi bi-building"></i> Empresa']], st.quem)}
        <select class="form-select form-select-sm ux-tipo d-none" aria-label="Tipo de conta da empresa"><option value="">Toda a empresa</option>${[['Gestor', 'Gestores'], ['Pessoa', 'Pessoas'], ['Local', 'Contas de local'], ['Setor', 'Contas de setor']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
      </div>
      <div class="ux-filtros-r">
        <span class="ux-coleta" id="ux-coleta"></span>
        <button type="button" class="btn btn-sm btn-outline-secondary" id="ux-exportar"><i class="bi bi-download" aria-hidden="true"></i> Exportar CSV</button>
        <button type="button" class="btn btn-sm btn-outline-danger d-none" id="ux-apagar"><i class="bi bi-trash" aria-hidden="true"></i> Excluir dados…</button>
      </div>
    </div>
    <div id="ux-corpo">${esqueleto('tela')}</div>
  </div>`;
  const corpo = el.querySelector('#ux-corpo');
  const qs = (extra = {}) => new URLSearchParams({ dias: st.dias, ...(st.dispositivo ? { dispositivo: st.dispositivo } : {}), ...(perfilPedido() ? { perfil: perfilPedido() } : {}), ...extra }).toString();

  async function carregar() {
    let r;
    try { r = await API.get(`/ux/resumo?${qs()}`); } catch (e) { corpo.innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); return; }
    pintarColeta(r.coleta);
    const t = r.totais;
    const porRota = new Map(r.telas.map((x) => [x.rota, { ...x, mortosPct: pct(x.mortos, x.cliques), porVisita: x.visitas ? x.cliques / x.visitas : 0 }]));
    const conhecidas = new Set(GRUPOS.flatMap((x) => x.itens.map((y) => y.rota)));
    const outras = r.telas.filter((x) => !conhecidas.has(x.rota)).map((x) => ({ rota: x.rota, nome: nomeTela(x.rota), sub: false }));
    const grupos = outras.length ? [...GRUPOS, { nome: 'Outras telas', itens: outras }] : GRUPOS;
    const travam = [...porRota.values()].map((x) => ({ ...x, peso: (x.cliques >= 10 ? x.mortosPct : 0) + x.raiva * 8 + (x.visitas ? (x.erros / x.visitas) * 100 : x.erros * 10) }))
      .filter((x) => x.peso >= 12).sort((a, b) => b.peso - a.peso).slice(0, 5);
    const frase = (x) => [x.cliques >= 10 && x.mortosPct >= 12 ? `${x.mortosPct}% dos cliques não fazem nada` : '', x.raiva ? `${num(x.raiva)} ${pl(x.raiva, 'clique de irritação', 'cliques de irritação')}` : '', x.erros ? `${num(x.erros)} ${pl(x.erros, 'aviso de erro', 'avisos de erro')}` : ''].filter(Boolean).join(' · ');
    const kpi = (icone, valor, rotulo, nota = '', alerta = false) => `<div class="ux-kpi${alerta ? ' alerta' : ''}"><i class="bi ${icone}" aria-hidden="true"></i><b>${valor}</b><span>${rotulo}</span>${nota ? `<small>${nota}</small>` : ''}</div>`;
    const barras = (lista, campo) => { const max = Math.max(...lista.map((x) => x[campo]), 1); const tot = lista.reduce((s, x) => s + x[campo], 0) || 1;
      return lista.length ? lista.map((x) => `<div class="ux-barra" title="${esc(x.nome || '—')}: ${num(x[campo])} (${pct(x[campo], tot)}%)"><span class="ux-barra-nome">${esc(x.nome || '—')}</span>
        <span class="ux-barra-trilho"><i style="width:${Math.max(2, (x[campo] / max) * 100)}%"></i></span><span class="ux-barra-n">${num(x[campo])} <small>${pct(x[campo], tot)}%</small></span></div>`).join('') : '<div class="text-muted small">Sem dados no período.</div>'; };
    const alertaCel = (cond, txt) => (cond ? `<span class="ux-alerta"><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ${txt}</span>` : txt);
    const linhaTela = (it) => { const x = porRota.get(it.rota); const vazio = !x;
      return `<tr class="ux-linha${vazio ? ' vazia' : ''}${it.sub ? ' sub' : ''}" data-rota="${esc(it.rota)}" tabindex="0"><td><span class="ux-tela-nome">${it.sub ? '<i class="bi bi-arrow-return-right" aria-hidden="true"></i> ' : ''}${esc(it.nome)}</span></td>
        <td class="text-end">${vazio ? '—' : num(x.visitas)}</td><td class="text-end">${vazio ? '—' : tempo(x.tempo_medio_s)}</td><td class="text-end">${vazio || !x.visitas ? '—' : x.porVisita.toFixed(1).replace('.', ',')}</td>
        <td class="text-end">${vazio || !x.cliques ? '—' : alertaCel(x.cliques >= 10 && x.mortosPct >= 12, `${x.mortosPct}%`)}</td>
        <td class="text-end">${vazio ? '—' : alertaCel(x.raiva > 0, num(x.raiva))}</td><td class="text-end">${vazio ? '—' : alertaCel(x.erros > 0, num(x.erros))}</td></tr>`; };
    corpo.innerHTML = `
      <div class="ux-kpis">
        ${kpi('bi-window', num(t.visitas), pl(t.visitas, 'visita às telas', 'visitas às telas'))}
        ${kpi('bi-cursor', num(t.cliques), pl(t.cliques, 'clique', 'cliques'))}
        ${kpi('bi-stopwatch', tempo(t.tempo_medio_s), 'tempo médio numa tela')}
        ${kpi('bi-slash-circle', `${pct(t.mortos, t.cliques)}%`, 'cliques sem efeito', `${num(t.mortos)} em lugares que não fazem nada`, pct(t.mortos, t.cliques) >= 12)}
        ${kpi('bi-emoji-angry', num(t.raiva), pl(t.raiva, 'clique de irritação', 'cliques de irritação'), '3 cliques seguidos no mesmo lugar', t.raiva > 0)}
        ${kpi('bi-exclamation-octagon', num(t.erros), pl(t.erros, 'aviso de erro visto', 'avisos de erro vistos'), 'mensagens de erro e de atenção', t.erros > 0)}
      </div>
      ${travam.length ? `<section class="card ux-card"><h2 class="ux-card-tit"><i class="bi bi-sign-stop" aria-hidden="true"></i> Onde as pessoas travam</h2>
        <ul class="ux-travam">${travam.map((x) => `<li><button type="button" class="btn btn-link p-0 ux-ver" data-rota="${esc(x.rota)}">${esc(nomeTela(x.rota))}</button> <span>${frase(x)}</span></li>`).join('')}</ul></section>` : ''}
      <section class="card ux-card" id="ux-mapa-card"></section>
      <section class="card ux-card"><h2 class="ux-card-tit"><i class="bi bi-layout-text-window" aria-hidden="true"></i> Telas <span class="ux-sub">na ordem do menu · clique numa linha para ver o mapa de calor</span></h2>
        <div class="table-responsive"><table class="table table-sm align-middle ux-tabela mb-0">
          <thead><tr><th>Tela</th><th class="text-end">Visitas</th><th class="text-end">Tempo médio</th><th class="text-end">Cliques por visita</th><th class="text-end">Sem efeito</th><th class="text-end">Irritação</th><th class="text-end">Erros</th></tr></thead>
          <tbody>${grupos.map((gr) => `<tr class="ux-grupo"><th colspan="7" scope="colgroup">${esc(gr.nome)}</th></tr>${gr.itens.map(linhaTela).join('')}`).join('')}</tbody>
        </table></div></section>
      <div class="ux-duas">
        <section class="card ux-card"><h2 class="ux-card-tit"><i class="bi bi-exclamation-octagon" aria-hidden="true"></i> Erros que aparecem para as pessoas</h2>
          ${r.erros.length ? `<div class="table-responsive"><table class="table table-sm mb-0 ux-tabela"><thead><tr><th>Mensagem</th><th>Tela</th><th class="text-end">Vezes</th></tr></thead>
            <tbody>${r.erros.map((x) => `<tr><td>${esc(x.detalhe)}</td><td class="text-nowrap">${esc(nomeTela(x.rota))}</td><td class="text-end">${num(x.n)}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="text-muted small">Nenhum aviso de erro no período.</div>'}</section>
        <section class="card ux-card"><h2 class="ux-card-tit"><i class="bi bi-hand-index" aria-hidden="true"></i> Mais clicados</h2>
          ${r.alvos.length ? `<div class="table-responsive"><table class="table table-sm mb-0 ux-tabela"><thead><tr><th>Botão ou lugar</th><th>Tela</th><th class="text-end">Cliques</th><th class="text-end">Sem efeito</th></tr></thead>
            <tbody>${r.alvos.map((x) => `<tr><td>${nomeAlvo(x.alvo, x.n, x.mortos)}</td><td class="text-nowrap">${esc(nomeTela(x.rota))}</td><td class="text-end">${num(x.n)}</td><td class="text-end">${x.mortos ? `${pct(x.mortos, x.n)}%` : '—'}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="text-muted small">Sem cliques no período.</div>'}</section>
      </div>
      <div class="ux-duas">
        <section class="card ux-card"><h2 class="ux-card-tit"><i class="bi bi-phone" aria-hidden="true"></i> Celular ou computador <span class="ux-sub">visitas</span></h2>${barras(r.dispositivos, 'visitas')}</section>
        <section class="card ux-card"><h2 class="ux-card-tit"><i class="bi bi-person-badge" aria-hidden="true"></i> Perfis <span class="ux-sub">visitas</span></h2>${barras(r.perfis, 'visitas')}</section>
      </div>`;
    corpo.querySelectorAll('.ux-linha, .ux-ver').forEach((b) => {
      const abrir = () => { st.rota = b.dataset.rota; st.vw = null; mapa(); document.getElementById('ux-mapa-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      b.addEventListener('click', abrir);
      b.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrir(); });
    });
    if (!st.rota) st.rota = ([...porRota.values()].sort((a, b) => b.cliques - a.cliques)[0] || {}).rota || GRUPOS[0].itens[0].rota;
    mapa();
  }

  function pintarColeta(c) {
    const box = el.querySelector('#ux-coleta');
    const desde = c.desde ? new Date(c.desde).toLocaleDateString('pt-BR') : null;
    box.innerHTML = `${c.pode_mudar ? `<span class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="ux-liga" ${c.ligada ? 'checked' : ''}>
      <label class="form-check-label small" for="ux-liga">Coleta ${c.ligada ? 'ligada' : 'desligada'}</label></span>` : `<span class="small">Coleta ${c.ligada ? 'ligada' : 'desligada'}</span>`}
      <small class="text-muted">${desde ? `desde ${desde} · ` : ''}${num(c.eventos)} eventos · ${bytes(c.bytes || 0)} · anônima · guardada sem prazo</small>`;
    el.querySelector('#ux-apagar').classList.toggle('d-none', !c.pode_apagar);
    const sw = box.querySelector('#ux-liga');
    if (sw) sw.addEventListener('change', async () => {
      try { await API.patch('/ux/coleta', { ligada: sw.checked }); toast(sw.checked ? 'Coleta ligada.' : 'Coleta desligada: nada novo é anotado.', 'success'); carregar(); }
      catch (e) { sw.checked = !sw.checked; showError(e); }
    });
  }

  // mapa de calor: a própria tela, numa moldura de notebook ou de celular, na largura (e no zoom) das pessoas que clicaram
  async function mapa() {
    const card = el.querySelector('#ux-mapa-card');
    if (!card || !st.rota) return;
    card.innerHTML = `<h2 class="ux-card-tit"><i class="bi bi-fire" aria-hidden="true"></i> Mapa de calor</h2>${esqueleto('tela')}`;
    let m;
    const titMapa = '<h2 class="ux-card-tit"><i class="bi bi-fire" aria-hidden="true"></i> Mapa de calor</h2>';
    try { m = await API.get(`/ux/mapa?${qs({ rota: st.rota, dispositivo: st.mapaDisp, ...(st.vw ? { vw: st.vw } : {}) })}`); } catch (e) { card.innerHTML = `${titMapa}<div class="alert alert-danger mb-0">${esc(e.message)}</div>`; return; }
    if (!Array.isArray(m.larguras)) { card.innerHTML = `${titMapa}<div class="alert alert-warning mb-0"><i class="bi bi-arrow-repeat" aria-hidden="true"></i> O servidor desta Central ainda está na versão anterior. O mapa aparece depois que a Central for atualizada e reiniciada.</div>`; return; }
    m.visitas = m.visitas || {}; m.alvos = m.alvos || []; m.pontos = m.pontos || [];
    const cel = st.mapaDisp === 'celular';
    const W = m.vw; const VH = Number(m.vh) || (cel ? 844 : 768); const H = Math.min(Math.max(Number(m.dh) || VH, VH), 6000);
    const caminho = m.caminho ? `${m.caminho}${st.rota.includes('?') ? `?${st.rota.split('?')[1]}` : ''}` : st.rota.replace(/:id/g, '1');
    const pontos = m.pontos.filter((p) => !st.soMortos || p.mortos);
    const larg = (l) => `${l.vw} px${l.zoom && Math.abs(l.zoom - 1) > 0.04 ? ` · zoom ${Math.round(l.zoom * 100)}%` : l.zoom ? ' · 100%' : ''} · ${num(l.n)} ${pl(l.n, 'clique', 'cliques')}`;
    const opcoes = grupoOpcoes();
    card.innerHTML = `<div class="ux-mapa-cab">
        <h2 class="ux-card-tit mb-0"><i class="bi bi-fire" aria-hidden="true"></i> Mapa de calor</h2>
        ${seg('mdisp', [['computador', '<i class="bi bi-laptop"></i> Computador'], ['celular', '<i class="bi bi-phone"></i> Celular']], st.mapaDisp)}
        <select class="form-select form-select-sm ux-mapa-tela" aria-label="Tela do mapa">${opcoes}</select>
        <select class="form-select form-select-sm ux-mapa-larg" aria-label="Largura da janela e zoom">${m.larguras.length ? m.larguras.map((l) => `<option value="${l.vw}" ${l.vw === W ? 'selected' : ''}>${larg(l)}</option>`).join('') : `<option value="">${W} px · sem cliques ainda</option>`}</select>
        <span class="form-check form-switch mb-0 ms-auto"><input class="form-check-input" type="checkbox" role="switch" id="ux-mortos" ${st.soMortos ? 'checked' : ''}><label class="form-check-label small" for="ux-mortos">Só os cliques sem efeito</label></span>
      </div>
      <div class="ux-mapa-topo">
          <div class="ux-mapa-nums">
            <div><b>${num(m.visitas.n)}</b><span>${pl(m.visitas.n, 'visita', 'visitas')}</span></div>
            <div><b>${tempo(m.visitas.tempo_medio_s)}</b><span>tempo médio</span></div>
            <div><b>${num(m.cliques)}</b><span>${pl(m.cliques, 'clique', 'cliques')} nesta largura</span></div>
            <div class="${m.mortos && pct(m.mortos, m.cliques) >= 12 ? 'alerta' : ''}"><b>${pct(m.mortos, m.cliques)}%</b><span>sem efeito</span></div>
          </div>
          <div class="ux-legenda" aria-hidden="true"><span>poucos cliques</span><i></i><span>muitos</span></div>
      </div>
      <div class="ux-mapa-onde">
          <div class="${cel ? 'ux-cel' : 'ux-note'}"><div class="${cel ? 'ux-cel-tela' : 'ux-note-tela'}" tabindex="0" aria-label="Tela ${esc(nomeTela(st.rota))} com o mapa de calor (role para ver a página toda)">
            <div class="ux-mapa-caixa"><div class="ux-mapa-palco"><iframe class="ux-mapa-quadro" title="Tela ${esc(nomeTela(st.rota))}" tabindex="-1" loading="lazy"></iframe><canvas class="ux-mapa-calor"></canvas><div class="ux-mapa-dica d-none"></div></div></div>
          </div>${cel ? '' : '<div class="ux-note-base" aria-hidden="true"></div>'}</div>
      </div>
      <div class="ux-mapa-baixo">
          <p class="ux-mapa-info">A tela ao fundo é como você a vê agora, com os dados de agora, na largura ${W} px${m.zoom && Math.abs(m.zoom - 1) > 0.04 ? ` (quem estava com zoom de ${Math.round(m.zoom * 100)}%)` : ''}; os pontos são ${st.dias === 'tudo' ? 'de todo o período' : `dos últimos ${st.dias} dias`}.${m.em_janelas ? ` ${num(m.em_janelas)} cliques em janelas (pop-ups) ficam fora do mapa.` : ''}</p>
        <div>
          ${m.alvos.length ? `<h3 class="ux-mapa-sub">Nesta tela, os mais clicados</h3><ol class="ux-mapa-alvos">${m.alvos.map((a) => `<li><span>${nomeAlvo(a.alvo, a.n, a.mortos)}</span><b>${num(a.n)}</b>${a.mortos ? `<small>${pct(a.mortos, a.n)}% sem efeito</small>` : ''}</li>`).join('')}</ol>` : '<p class="text-muted small mb-0">Ainda sem cliques nesta tela com essa largura.</p>'}
        </div>
      </div>`;
    card.querySelector('.ux-mapa-tela').value = st.rota;
    card.querySelector('.ux-mapa-tela').addEventListener('change', (ev) => { st.rota = ev.target.value; st.vw = null; mapa(); });
    card.querySelector('.ux-mapa-larg').addEventListener('change', (ev) => { st.vw = Number(ev.target.value) || null; mapa(); });
    card.querySelector('#ux-mortos').addEventListener('change', (ev) => { st.soMortos = ev.target.checked; mapa(); });
    card.querySelectorAll('[data-mdisp]').forEach((b) => b.addEventListener('click', () => { st.mapaDisp = b.dataset.mdisp; st.vw = null; mapa(); }));
    const telaEl = card.querySelector(cel ? '.ux-cel-tela' : '.ux-note-tela'); const caixa = card.querySelector('.ux-mapa-caixa'); const palco = card.querySelector('.ux-mapa-palco');
    const quadro = card.querySelector('iframe'); const tela = card.querySelector('canvas'); const dica = card.querySelector('.ux-mapa-dica');
    const escala = Math.min(1, (telaEl.clientWidth || (cel ? 280 : 760)) / W);
    Object.assign(palco.style, { width: `${W}px`, height: `${H}px`, transform: `scale(${escala})` });
    caixa.style.height = `${Math.round(H * escala)}px`; caixa.style.width = `${Math.round(W * escala)}px`;
    telaEl.style.height = `${Math.round(VH * escala)}px`;
    quadro.style.width = `${W}px`; quadro.style.height = `${H}px`;
    quadro.src = `/app.html?uxprev=1${caminho}`;
    tela.width = W; tela.height = H;
    const pos = pontos.map((p) => ({ x: (p.x / 1000) * W, y: p.y, n: p.n, mortos: p.mortos }));
    UxCalor.desenhar(tela, pos, cel ? 22 : 28);
    palco.addEventListener('mousemove', (ev) => {
      const r = palco.getBoundingClientRect(); const x = (ev.clientX - r.left) / escala; const y = (ev.clientY - r.top) / escala;
      const perto = pos.filter((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < 30 * 30);
      if (!perto.length) { dica.classList.add('d-none'); return; }
      const n = perto.reduce((s, p) => s + p.n, 0); const mo = perto.reduce((s, p) => s + p.mortos, 0);
      dica.innerHTML = `<b>${num(n)}</b> ${pl(n, 'clique', 'cliques')} aqui${mo ? `<br>${num(mo)} sem efeito` : ''}`;
      dica.style.left = `${x + 14}px`; dica.style.top = `${y + 14}px`; dica.style.transform = `scale(${1 / escala})`; dica.classList.remove('d-none');
    });
    palco.addEventListener('mouseleave', () => dica.classList.add('d-none'));
  }
  // a lista de telas do mapa: as categorias do menu, com as subcategorias recuadas
  function grupoOpcoes() {
    const extra = st.rota && !GRUPOS.some((g) => g.itens.some((i) => i.rota === st.rota)) ? `<optgroup label="Outras telas"><option value="${esc(st.rota)}">${esc(nomeTela(st.rota))}</option></optgroup>` : '';
    return GRUPOS.map((g) => `<optgroup label="${esc(g.nome)}">${g.itens.map((i) => `<option value="${esc(i.rota)}">${i.sub ? '   ↳ ' : ''}${esc(i.nome)}</option>`).join('')}</optgroup>`).join('') + extra;
  }

  // exportar (CSV do período escolhido, ou tudo) e apagar (admin mestre: tudo ou o que é de antes de um dia)
  el.querySelector('#ux-exportar').addEventListener('click', async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try {
      const de = st.dias === 'tudo' ? '' : new Date(Date.now() - Number(st.dias) * 86400000).toISOString().slice(0, 10);
      const r = await Conexao.buscar(`/api/ux/exportar${de ? `?de=${de}` : ''}`, { headers: { Authorization: `Bearer ${API.token}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Não deu para exportar.');
      const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a');
      a.href = url; a.download = `painel-ux-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Exportado: abre no Excel (separado por ponto e vírgula).', 'success');
    } catch (e) { showError(e); } finally { b.disabled = false; }
  });
  el.querySelector('#ux-apagar').addEventListener('click', async () => {
    const r = await confirmDialog({ title: 'Apagar dados do Painel de UX', confirmText: 'Apagar', danger: true,
      body: `<fieldset class="pd-compra-onde"><legend class="form-label small mb-1">O que apagar</legend>
        <label class="pd-compra-op"><input type="radio" name="ux-ap" value="antes" checked><span><b>O que é de antes de</b><input type="date" class="form-control form-control-sm mt-1" id="ux-ap-data" value="${new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)}"></span></label>
        <label class="pd-compra-op"><input type="radio" name="ux-ap" value="tudo"><span><b>Tudo</b><small>todos os cliques, visitas e erros guardados</small></span></label></fieldset>
        <p class="mt-3 mb-0 small"><b>Não dá para desfazer.</b> Se quiser guardar uma cópia, exporte o CSV antes.</p>`,
      ler: (mm) => { const tudo = mm.querySelector('input[name="ux-ap"]:checked').value === 'tudo'; const d = mm.querySelector('#ux-ap-data').value;
        if (!tudo && !d) { erroCampo(mm.querySelector('#ux-ap-data'), 'Escolha o dia.'); return null; } return tudo ? { tudo: '1' } : { antes_de: d }; } });
    if (!r) return;
    try {
      const conta = await API.get(`/ux/apagar/conta?${new URLSearchParams(r)}`);
      if (!conta.n) { toast('Não há eventos nesse período.', 'info'); return; }
      const ok = await confirmDialog({ title: 'Confirmar', confirmText: `Apagar ${num(conta.n)} eventos`, danger: true, body: `Vão ser apagados <b>${num(conta.n)} eventos</b>${r.tudo ? ' (tudo)' : ` de antes de ${r.antes_de.split('-').reverse().join('/')}`}. Não dá para desfazer.` });
      if (!ok) return;
      const x = await API.request('DELETE', `/ux/eventos?${new URLSearchParams(r)}`);
      toast(`${num(x.apagados)} eventos apagados.`, 'success'); carregar();
    } catch (e) { showError(e); }
  });

  el.querySelectorAll('[data-dias]').forEach((b) => b.addEventListener('click', () => { st.dias = b.dataset.dias === 'tudo' ? 'tudo' : Number(b.dataset.dias); el.querySelectorAll('[data-dias]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar(); }));
  el.querySelectorAll('[data-disp]').forEach((b) => b.addEventListener('click', () => { st.dispositivo = b.dataset.disp; if (b.dataset.disp) st.mapaDisp = b.dataset.disp; el.querySelectorAll('[data-disp]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar(); }));
  el.querySelectorAll('[data-quem]').forEach((b) => b.addEventListener('click', () => {
    st.quem = b.dataset.quem; st.tipo = ''; const sel = el.querySelector('.ux-tipo'); sel.value = ''; sel.classList.toggle('d-none', st.quem !== 'Empresa');
    el.querySelectorAll('[data-quem]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); carregar();
  }));
  el.querySelector('.ux-tipo').addEventListener('change', (ev) => { st.tipo = ev.target.value; carregar(); });
  await carregar();
};
