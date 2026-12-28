// Teste de velocidade da internet (09/12/2026): mede a internet do aparelho de quem está usando (computador ou
//   celular), sem sair da Central, com os servidores da Cloudflare (speed.cloudflare.com): resposta (ms), download
//   e upload (Mbps). Fica em Consulta Operacional > Teste de internet (na própria tela) e no Abrir chamado (categoria
//   Internet ou rede, numa janela que põe o resultado na descrição). Cada teste terminado fica gravado no histórico,
//   com a data, o local e quem fez (POST /api/consulta/internet).
//   (09/12/2026) Teste de 15 minutos (começa na tela do menu): 30 rodadas curtas, uma a cada 30 s, juntas num lote; roda
//   fora da tela (dá para ir a outros menus) com a ampulheta na lateral; no fim, a média e as quedas, e se ficou ruim ou
//   instável sugere abrir o chamado de internet (já com o resumo na descrição).
const TesteInternet = (() => {
  const CF = 'https://speed.cloudflare.com';
  // o teste único: cada fase (download e upload) dura até 7 s, o primeiro 1,5 s não conta (a conexão ainda acelera) e
  //   para antes numa internet muito rápida (~120 MB de download, ~40 MB de upload). A rodada do teste de 15 minutos é
  //   curta e leve: 3 s de cada, até ~15 MB e ~5 MB, já em pedaços pequenos.
  const CFG_UNICO = { tempo: 7000, aquecer: 1500, limiteDown: 120e6, limiteUp: 40e6, nivelDown: 0, nivelUp: 0, pings: 8 };
  const CFG_RODADA = { tempo: 3000, aquecer: 1000, limiteDown: 15e6, limiteUp: 5e6, nivelDown: 2, nivelUp: 1, pings: 5 };
  // (23/12/2026) o automático (ao entrar): 4 s de cada, até ~40 MB e ~12 MB
  const CFG_AUTO = { tempo: 4000, aquecer: 1000, limiteDown: 40e6, limiteUp: 12e6, nivelDown: 1, nivelUp: 1, pings: 6 };
  const agora = () => performance.now();
  const id = () => Math.random().toString(36).slice(2);
  const num = (n) => (n >= 100 ? String(Math.round(n)) : Number(n).toFixed(1).replace('.', ','));
  const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const aparelho = () => (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'celular' : 'computador');
  // (09/12/2026) a conexão: só vale a rede do posto (Wi-Fi ou cabo). O celular Android diz qual é (navigator.connection);
  //   nos dados móveis (4G/5G) o teste não começa. No computador e no iPhone o navegador não diz: a pessoa marca Wi-Fi,
  //   cabo ou "Não sei" (fica lembrado neste aparelho); o sistema não supõe nada. Vai para o histórico como "detectado",
  //   "informado" ou "não sabe", junto com o aparelho (celular ou computador/notebook).
  const rede = () => navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  const tipoDetectado = () => { const t = (rede() || {}).type; return t === 'wifi' ? 'wifi' : t === 'ethernet' ? 'cabo' : t === 'cellular' ? 'movel' : ''; };
  // (09/12/2026) o aparelho: [ícone, rótulo, explicação]. O celular vem do navegador; o notebook, da bateria (fora da
  //   tomada ou sem estar cheia); um PC e um notebook na tomada e cheio parecem iguais para o navegador: "Computador".
  const APARELHO = {
    celular: ['bi-phone', 'Celular', 'celular ou tablet'],
    notebook: ['bi-laptop', 'Notebook', 'notebook (o sistema viu a bateria)'],
    pc: ['bi-pc-display', 'PC', 'computador de mesa'],
    computador: ['bi-display', 'Computador', 'PC ou notebook na tomada: o navegador não deixa saber qual'],
  };
  const CONEXAO = { wifi: ['bi-wifi', 'Wi-Fi do posto', 'Wi-Fi'], cabo: ['bi-ethernet', 'Cabo de rede', 'Cabo'], movel: ['bi-reception-4', 'Dados móveis (4G/5G)', 'Dados móveis'] };

  // resposta: 8 pedidos vazios seguidos; o primeiro abre a conexão e não conta; desconta o tempo do servidor
  async function medirResposta(t, aoAndar) {
    const tempos = [];
    for (let i = 0; i < t.cfg.pings && !t.cancelado; i += 1) {
      const t0 = agora();
      const r = await fetch(`${CF}/__down?bytes=0&measId=${id()}`, { cache: 'no-store', signal: t.ctl.signal });
      await r.arrayBuffer();
      const st = /dur=([\d.]+)/.exec(r.headers.get('server-timing') || '');
      const ms = Math.max(1, agora() - t0 - (st ? Number(st[1]) : 0));
      if (!t.ip) t.ip = r.headers.get('cf-meta-ip') || ''; // o IP público desta internet (para conferir a rede do posto)
      if (i > 0) { tempos.push(ms); aoAndar(mediana(tempos)); }
    }
    return mediana(tempos);
  }

  // janela de medida: a cada 0,2 s calcula a velocidade dos bytes que passaram depois do aquecimento
  function janela(ctl, bytes, aoAndar, cfg) {
    return new Promise((fim) => {
      const t0 = agora(); let marcaT = 0; let marcaB = 0; let mbps = 0;
      const it = setInterval(() => {
        const t = agora() - t0; const b = bytes();
        if (!marcaT && t >= cfg.aquecer) { marcaT = agora(); marcaB = b; }
        mbps = marcaT && agora() - marcaT > 300 ? ((b - marcaB) * 8) / ((agora() - marcaT) / 1000) / 1e6 : (b * 8) / (t / 1000) / 1e6;
        aoAndar(mbps, Math.min(1, t / cfg.tempo));
        if (t >= cfg.tempo || ctl.signal.aborted) { clearInterval(it); ctl.abort(); fim(mbps); }
      }, 200);
    });
  }

  // (09/12/2026) depois de muitos testes seguidos na mesma internet, a Cloudflare recusa por um tempo os pedaços grandes
  //   (429 "muitos pedidos", que o navegador vê como falha de rede). Então, se um pedaço é recusado, os envios passam
  //   para o tamanho seguinte, menor; o teste só para se nem o menor passar.
  const TAMANHOS_DOWN = [25e6, 10e6, 2e6, 5e5];
  const TAMANHOS_UP = [4e6, 1e6, 25e4];

  // download: 4 downloads ao mesmo tempo, repetindo, até o tempo acabar
  async function medirDown(t, aoAndar) {
    const ctl = new AbortController(); t.fases.push(ctl);
    const cfg = t.cfg;
    let bytes = 0; let erro = null; let nivel = cfg.nivelDown;
    const fluxo = async () => {
      while (!ctl.signal.aborted) {
        const n = nivel;
        let r;
        try {
          r = await fetch(`${CF}/__down?bytes=${TAMANHOS_DOWN[n]}&measId=${id()}`, { cache: 'no-store', signal: ctl.signal });
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        } catch (e) {
          if (ctl.signal.aborted) return;
          if (n + 1 >= TAMANHOS_DOWN.length) throw e; // nem o menor pedaço passou
          if (nivel === n) nivel = n + 1; // desce um tamanho (vale para os 4 downloads)
          continue;
        }
        const rd = r.body.getReader();
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          bytes += value.length;
          if (bytes > cfg.limiteDown) ctl.abort();
        }
      }
    };
    for (let i = 0; i < 4; i += 1) fluxo().catch((e) => { if (!ctl.signal.aborted) erro = e; });
    const mbps = await janela(ctl, () => bytes, aoAndar, cfg);
    if (!bytes) throw erro || new Error('sem resposta');
    return mbps;
  }

  // upload: 3 envios ao mesmo tempo (o navegador conta o que já saiu), repetindo, até o tempo acabar
  async function medirUp(t, aoAndar) {
    const ctl = new AbortController(); t.fases.push(ctl);
    const cfg = t.cfg;
    let bytes = 0; let erro = null; let nivel = cfg.nivelUp;
    const pedacos = TAMANHOS_UP.map((n) => new Blob([new Uint8Array(n)]));
    const abertos = new Set();
    ctl.signal.addEventListener('abort', () => abertos.forEach((x) => x.abort()));
    const enviar = (n) => new Promise((ok, falha) => {
      const x = new XMLHttpRequest(); let antes = 0;
      abertos.add(x);
      x.open('POST', `${CF}/__up?measId=${id()}`);
      x.upload.onprogress = (e) => { bytes += e.loaded - antes; antes = e.loaded; if (bytes > cfg.limiteUp) ctl.abort(); };
      x.onload = () => { abertos.delete(x); if (x.status >= 400) falha(new Error(`HTTP ${x.status}`)); else ok(); };
      x.onabort = () => { abertos.delete(x); ok(); };
      x.onerror = () => { abertos.delete(x); falha(new Error('rede')); };
      x.send(pedacos[n]);
    });
    const fluxo = async () => {
      while (!ctl.signal.aborted) {
        const n = nivel;
        try { await enviar(n); } catch (e) {
          if (ctl.signal.aborted) return;
          if (n + 1 >= TAMANHOS_UP.length) throw e; // nem o menor pedaço passou
          if (nivel === n) nivel = n + 1; // desce um tamanho (vale para os 3 envios)
        }
      }
    };
    for (let i = 0; i < 3; i += 1) fluxo().catch((e) => { if (!ctl.signal.aborted) { erro = e; } });
    const mbps = await janela(ctl, () => bytes, aoAndar, cfg);
    if (!bytes) throw erro || new Error('sem resposta');
    return mbps;
  }

  // o que o resultado quer dizer, em palavras simples: [classe, ícone, frase, nível gravado]
  function veredito(r) {
    if (r.down < 3 || r.ping > 300) return ['ruim', 'bi-x-octagon-fill', 'Internet muito lenta: sistemas, maquininhas e o PDV podem travar.', 'ruim'];
    if (r.down < 10 || r.up < 2 || r.ping > 150) return ['media', 'bi-exclamation-triangle-fill', 'Internet lenta: dá para o básico, mas pode demorar.', 'media'];
    if (r.down < 50) return ['boa', 'bi-check-circle-fill', 'Internet boa para o dia a dia.', 'boa'];
    return ['boa', 'bi-check-circle-fill', 'Internet rápida.', 'rapida'];
  }
  const NIVEL = { ruim: ['Muito lenta', 'tg-red'], media: ['Lenta', 'tg-amber'], boa: ['Boa', 'tg-green'], rapida: ['Rápida', 'tg-green'] };
  // (09/12/2026) é a rede do posto? [ícone, rótulo curto, no texto do chamado, classe]
  const REDE = {
    confirmada: ['bi-shield-check', 'Rede do posto', 'rede do posto confirmada', 'ok'],
    mesma_operadora: ['bi-shield-exclamation', 'Mesma operadora', 'mesma operadora do posto, mas o IP mudou', 'aviso'],
    diferente: ['bi-shield-x', 'Outra rede', 'não é a rede do posto', 'ruim'],
    aprendida: ['bi-shield-plus', 'Rede registrada', 'rede do posto registrada agora', 'ok'],
    sem_referencia: ['bi-shield', 'Sem referência', 'o posto ainda não tem rede registrada', 'neutro'],
    nao_verificada: ['bi-question-circle', 'Não verificada', 'rede não verificada', 'neutro'],
  };
  const textoDoResultado = (r) => {
    const d = new Date();
    const quando = `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    const rd = REDE[r.rede] ? `, ${REDE[r.rede][2]}${r.provedor ? ` (${r.provedor})` : ''}` : '';
    const nao = r.conexao === 'movel' ? 'Feito nos dados móveis: não vale para a internet do posto.'
      : r.rede === 'diferente' ? 'Feito fora da rede do posto: não vale para a internet do posto.' : veredito(r)[2];
    const lig = r.conexao ? ` ${{ wifi: 'no Wi-Fi do posto', cabo: 'no cabo de rede', movel: 'nos dados móveis (4G/5G)' }[r.conexao]}` : '';
    const cx = `${{ celular: 'celular', notebook: 'notebook', pc: 'PC' }[r.aparelho] || 'computador'}${lig}${rd}`;
    return `Teste de internet em ${quando} (${cx}): download ${num(r.down)} Mbps, upload ${num(r.up)} Mbps, resposta ${Math.round(r.ping)} ms. ${nao}`;
  };
  // a frase que aparece no fim do teste sobre a rede
  const fraseRede = (res, provedor) => {
    const op = provedor ? ` (${esc(provedor)})` : '';
    return {
      confirmada: `Rede do posto confirmada${op}.`,
      mesma_operadora: `Mesma operadora da rede do posto${op}, mas o IP mudou (normal em internet com IP dinâmico): o teste conta.`,
      diferente: `Esta não é a rede conhecida do posto${op}: o teste não conta. Use o Wi-Fi ou o cabo do posto.`,
      aprendida: `Rede do posto registrada agora${op}: os próximos testes daqui comparam com ela.`,
      sem_referencia: 'O posto ainda não tem rede registrada: o primeiro teste de quem é do posto, no Wi-Fi ou no cabo, registra.',
      nao_verificada: 'Não deu para conferir se é a rede do posto.',
    }[res] || '';
  };

  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch { /* sem a área de transferência (http) */ }
    const ta = document.createElement('textarea');
    ta.value = texto; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* sem cópia */ }
    ta.remove();
    return ok;
  }

  // as partes da tela (a mesma na janela e no menu)
  const corpoHtml = () => `
    <p class="ti-intro">Mede a internet <b>deste aparelho</b>, agora, no lugar onde você está. Leva uns 20 segundos.</p>
    <div class="ti-conexao" data-ti="conexao"></div>
    <div class="ti-medidas">
      <div class="ti-med" data-ti="ping"><span class="ti-rot"><i class="bi bi-reply"></i> Resposta</span><b class="ti-num">—</b><small>ms</small></div>
      <div class="ti-med" data-ti="down"><span class="ti-rot"><i class="bi bi-arrow-down"></i> Download</span><b class="ti-num">—</b><small>Mbps</small></div>
      <div class="ti-med" data-ti="up"><span class="ti-rot"><i class="bi bi-arrow-up"></i> Upload</span><b class="ti-num">—</b><small>Mbps</small></div>
    </div>
    <div class="ti-barra" aria-hidden="true"><span data-ti="barra"></span></div>
    <div class="ti-status" data-ti="status" role="status" aria-live="polite">Clique em <b>Começar</b>. Durante o teste, evite baixar ou assistir vídeos neste aparelho.</div>
    <div class="ti-lote-box d-none" data-ti="lote-box"></div>
    <div class="ti-veredito d-none" data-ti="veredito"></div>
    <div class="ti-rede d-none" data-ti="rede"></div>
    <div class="ti-sugere d-none" data-ti="sugere"></div>`;
  const botoesHtml = ({ lote = false } = {}) => `
    <button type="button" class="btn btn-outline-secondary d-none" data-ti="copiar"><i class="bi bi-clipboard"></i> Copiar resultado</button>
    <button type="button" class="btn btn-outline-primary d-none" data-ti="chamado"><i class="bi bi-journal-plus"></i> Colocar no chamado</button>
    ${lote ? '<button type="button" class="btn btn-outline-primary" data-ti="lote" title="30 testes curtos em 15 minutos: mostra se a internet cai ou fica lenta de vez em quando"><i class="bi bi-hourglass-split"></i> Teste de 15 minutos</button>' : ''}
    <button type="button" class="btn btn-primary" data-ti="comecar"><i class="bi bi-play-fill"></i> Começar</button>`;
  const notaHtml = () => '<div class="ti-nota">Resposta: quanto tempo a internet leva para responder (menor é melhor). Download: receber (abrir sistemas, páginas). Upload: enviar (notas, fotos, câmeras). Usa os servidores da Cloudflare e gasta dados: até uns 150 MB numa internet rápida. A Central também confere se é a rede do posto, pelo IP público e pela operadora (no Registro.br, o registro oficial de IPs do Brasil); o IP fica guardado só como a rede conhecida do posto e só a equipe da ORCIM vê.</div>';

  // ---------- teste de 15 minutos (09/12/2026): roda fora da tela ----------
  //   O lote corre aqui no módulo, não na tela: a pessoa pode ir para outros menus da Central e o teste continua; só
  //   fechar ou recarregar a aba para (pede confirmação). A tela, quando aberta, se inscreve para mostrar o andamento;
  //   a lateral (e, no celular, um selo em cima da barra de baixo) mostra a ampulheta girando com o tempo que falta.
  //   (ti_lote_cfg no localStorage muda o número de rodadas e o intervalo: só para os testes da TI)
  const LOTE_PADRAO = { rodadas: 30, intervalo: 30000 };
  const cfgLote = () => { try { return { ...LOTE_PADRAO, ...JSON.parse(localStorage.getItem('ti_lote_cfg') || '{}') }; } catch { return LOTE_PADRAO; } };
  const segurar = (e) => { e.preventDefault(); e.returnValue = ''; };
  const mediaDe = (rs, k) => (rs.length ? rs.reduce((a, r) => a + r[k], 0) / rs.length : 0);
  const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const esperar = (ms, t) => new Promise((ok) => {
    const fim = Date.now() + ms;
    const tic = () => { if (t.parar || Date.now() >= fim) { ok(); return; } setTimeout(tic, 500); };
    tic();
  });
  let L = null; // o teste de 15 minutos em andamento
  let ultimoLote = null; // o resultado do último (para quem volta à tela depois que terminou)
  const ouvintes = new Set(); // as telas abertas que mostram o andamento
  let relogio = null;
  const faltaDoLote = () => (L ? L.inicio + L.total * L.intervalo - Date.now() : 0);

  // a ampulheta na lateral (e no celular, em cima da barra de baixo); clicar volta para o Teste de internet
  function indicador() {
    const ids = ['ti-lote-lateral', 'ti-lote-flutua'];
    if (!L) { ids.forEach((id) => document.getElementById(id)?.remove()); return; }
    const html = `<i class="bi bi-hourglass-split ti-ampulheta" aria-hidden="true"></i><span class="ti-ind-tx"><b>Teste de internet</b><small>faltam ${mmss(faltaDoLote())} · rodada ${Math.max(1, L.k)} de ${L.total}</small></span>`;
    const criar = (id, cls, por) => {
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('a'); el.id = id; el.className = cls; el.href = '#/consulta/internet';
        el.title = 'Teste de 15 minutos em andamento: clique para ver';
        el.setAttribute('aria-label', 'Teste de internet de 15 minutos em andamento: abrir');
        if (!por(el)) return;
      }
      el.innerHTML = html;
    };
    criar('ti-lote-lateral', 'ti-lote-ind ti-lote-lateral', (el) => { const nav = document.getElementById('side-nav'); if (!nav) return false; nav.after(el); return true; });
    criar('ti-lote-flutua', 'ti-lote-ind ti-lote-flutua', (el) => { document.body.appendChild(el); return true; });
    const fl = document.getElementById('ti-lote-flutua');
    if (fl) fl.hidden = location.hash.startsWith('#/consulta/internet');
  }
  window.addEventListener('hashchange', () => indicador());
  const emitir = (tipo) => { ouvintes.forEach((o) => { try { o(tipo); } catch (e) { console.warn('[teste-internet]', e); } }); indicador(); };

  const textoDoLote = (l, res) => {
    const ini = new Date(l.inicio);
    const quando = `${ini.toLocaleDateString('pt-BR')} ${ini.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    const lig = l.conexao ? ` ${{ wifi: 'no Wi-Fi do posto', cabo: 'no cabo de rede' }[l.conexao] || ''}` : '';
    const rd = REDE[l.rede] ? `, ${REDE[l.rede][2]}${l.provedor ? ` (${l.provedor})` : ''}` : '';
    const ds = l.rodadas.map((r) => r.down);
    return `Teste de internet de 15 minutos em ${quando} (${{ celular: 'celular', notebook: 'notebook', pc: 'PC' }[l.aparelho] || 'computador'}${lig}${rd}): ${l.rodadas.length} rodadas${l.falhas ? ` e ${l.falhas} sem internet` : ''}. Download médio ${num(res.down)} Mbps (mínimo ${num(Math.min(...ds))}, máximo ${num(Math.max(...ds))}), upload médio ${num(res.up)} Mbps, resposta média ${Math.round(res.ping)} ms. ${veredito(res)[2]}${l.falhas >= 2 ? ' A internet caiu em algumas rodadas: está instável.' : ''}`;
  };
  // o resumo do lote: a média das rodadas, as quedas e o que fazer
  function resumoDoLote(l, parado) {
    const rs = l.rodadas; const n = rs.length;
    const res = { down: mediaDe(rs, 'down'), up: mediaDe(rs, 'up'), ping: mediaDe(rs, 'ping') };
    const instavel = l.falhas >= 2;
    const [cls, ic, frase, nivel] = n ? veredito(res) : ['ruim', 'bi-wifi-off', 'Nenhuma rodada conseguiu falar com a internet.', 'ruim'];
    const ruim = !n || nivel === 'ruim' || nivel === 'media' || instavel;
    return {
      id: l.id, n, falhas: l.falhas, res, instavel, ruim, nivel, cls, ic, frase, parado, rede: l.rede, provedor: l.provedor,
      aparelho: l.aparelho, conexao: l.conexao, minutos: Math.round((Date.now() - l.inicio) / 60000), visto: false,
      texto: n ? textoDoLote(l, res) : `Teste de internet de 15 minutos: nenhuma das ${l.falhas} rodadas conseguiu falar com a internet (sem internet o tempo todo).`,
    };
  }

  // começa o teste de 15 minutos (a tela chama; depois ele segue sozinho)
  async function iniciarLote({ localId, aparelho, con, origem }) {
    if (L) return { erro: 'Já tem um teste de 15 minutos rodando.' };
    pararAuto();
    const cfg = cfgLote();
    const t = { cancelado: false, parar: false, ctl: new AbortController(), fases: [], cfg: CFG_RODADA };
    // o IP (para conferir a rede do posto, uma vez) e o começo do lote
    try { const tr = await fetch(`${CF}/cdn-cgi/trace`, { cache: 'no-store' }).then((x) => x.text()); t.ip = ((/^ip=(.+)$/m.exec(tr) || [])[1] || '').trim(); } catch { /* sem o IP */ }
    let lt;
    try {
      lt = await API.post('/consulta/internet/lote', { location_id: localId || null, aparelho, conexao: con.conexao, conexao_como: con.como, ip_publico: t.ip || null, rodadas: cfg.rodadas, origem: origem || 'menu' });
    } catch (e) { return { erro: e.message || 'Não deu para começar o teste de 15 minutos.' }; }
    L = { id: lt.id, total: cfg.rodadas, intervalo: cfg.intervalo, inicio: Date.now(), k: 0, fase: 'medindo', proxima: 0, rodadas: [], falhas: 0,
      rede: lt.rede_resultado, provedor: lt.provedor, aparelho, conexao: con.conexao, t, medida: {} };
    ultimoLote = null;
    window.addEventListener('beforeunload', segurar);
    relogio = setInterval(() => emitir('relogio'), 1000);
    emitir('inicio');
    rodarLote();
    return { ok: true };
  }
  const pararLote = () => { if (L) { L.t.parar = true; L.t.fases.forEach((c) => c.abort()); } };

  async function rodarLote() {
    const t = L.t;
    const limite = L.inicio + L.total * L.intervalo + 120000; // com a aba escondida o navegador atrasa: termina no tempo
    for (let k = 1; k <= L.total && !t.parar && Date.now() < limite; k += 1) {
      const ini = Date.now();
      t.fases = []; L.k = k; L.fase = 'medindo'; L.medida = {};
      emitir('rodada');
      try {
        const ping = await medirResposta(t, (ms) => { L.medida.ping = ms; emitir('medida'); });
        const down = await medirDown(t, (v) => { L.medida.down = v; emitir('medida'); });
        const up = await medirUp(t, (v) => { L.medida.up = v; emitir('medida'); });
        if (t.parar) break;
        L.medida = { ping, down, up, pronta: true };
        L.rodadas.push({ ping, down, up });
        await API.post('/consulta/internet', { lote_id: L.id, down_mbps: down, up_mbps: up, ping_ms: ping, nivel: veredito({ ping, down, up })[3] }).catch(() => {});
      } catch (e) {
        if (t.parar) break;
        console.warn('[teste-internet] rodada sem internet', e); // ajuda a TI a ver o motivo no console
        L.falhas += 1; // sem internet nesta rodada
        await API.post('/consulta/internet', { lote_id: L.id, falhou: true }).catch(() => {});
      }
      emitir('parcial');
      if (k < L.total) { L.fase = 'esperando'; L.proxima = ini + L.intervalo; emitir('esperando'); await esperar(L.proxima - Date.now(), t); }
    }
    window.removeEventListener('beforeunload', segurar);
    clearInterval(relogio); relogio = null;
    await API.post(`/consulta/internet/lote/${L.id}/fim`, { status: t.parar ? 'interrompido' : 'concluido' }).catch(() => {});
    ultimoLote = resumoDoLote(L, t.parar);
    L = null;
    const comTela = ouvintes.size > 0;
    emitir('fim');
    // terminou com a pessoa em outro menu: avisa (o resultado fica esperando no Teste de internet)
    if (!comTela) {
      toast(`Teste de internet de 15 minutos terminou: ${ultimoLote.frase}${ultimoLote.instavel ? ' A internet caiu em algumas rodadas.' : ''}${ultimoLote.ruim ? ' Abra o Teste de internet para abrir o chamado.' : ''}`, ultimoLote.ruim ? 'warning' : 'success');
    }
  }

  // liga os botões e roda o teste dentro de "raiz" (a janela ou o cartão da tela)
  //   opts: localDoTeste() -> id do local (ou null), origem 'menu' | 'chamado', aoGravar(), noChamado (mostra "Colocar no chamado"), aoColocar()
  function ligar(raiz, opts = {}) {
    const $ = (k) => raiz.querySelector(`[data-ti="${k}"]`);
    const status = (h) => { $('status').innerHTML = h; };
    const barra = (p) => { $('barra').style.width = `${Math.round(p * 100)}%`; };
    const mostrar = (k, v, ativo) => { const el = $(k); el.querySelector('.ti-num').textContent = v; el.classList.toggle('ativo', !!ativo); };
    let ultimo = null; let atual = null;
    let aparelhoAtual = aparelho();
    if (aparelhoAtual === 'computador' && navigator.getBattery) {
      navigator.getBattery().then((bt) => { if (!bt.charging || bt.level < 1) aparelhoAtual = 'notebook'; }).catch(() => {});
    }
    const uid = Math.random().toString(36).slice(2, 7);
    let escolhida = '';
    try { escolhida = localStorage.getItem('ti_conexao') || ''; } catch { /* sem armazenamento */ }
    if (!['wifi', 'cabo', 'nao_sei'].includes(escolhida)) escolhida = '';
    const conexaoAgora = () => {
      const d = tipoDetectado();
      if (d) return { conexao: d, como: 'detectado' };
      if (escolhida === 'nao_sei') return { conexao: null, como: 'nao_sei' };
      return escolhida ? { conexao: escolhida, como: 'informado' } : null;
    };
    function pintarConexao() {
      const box = $('conexao'); const d = tipoDetectado(); const bt = $('comecar');
      if (d === 'movel') {
        box.innerHTML = `<div class="ti-con-aviso" role="alert"><i class="bi bi-reception-4"></i><span><b>Você está nos dados móveis (4G/5G).</b> Esse teste não vale: ligue o Wi-Fi do posto ou faça no computador do posto.</span></div>`;
      } else if (d) {
        box.innerHTML = `<div class="ti-con-ok"><i class="bi ${CONEXAO[d][0]}"></i><span>Conectado no <b>${CONEXAO[d][1]}</b> <small>(o aparelho informou)</small></span></div>`;
      } else {
        box.innerHTML = `<div class="ti-con-perg"><span class="ti-con-tit">Como este aparelho está ligado à internet?</span>
          <div class="ti-con-ops" role="radiogroup" aria-label="Como este aparelho está ligado à internet">
            ${[['wifi', CONEXAO.wifi[0], 'Wi-Fi'], ['cabo', CONEXAO.cabo[0], 'Cabo'], ['nao_sei', 'bi-question-circle', 'Não sei']].map(([k, ic, rot]) => `<label class="ti-con-op"><input type="radio" name="ti-con-${uid}" value="${k}" ${escolhida === k ? 'checked' : ''}><i class="bi ${ic}"></i><span>${rot}</span></label>`).join('')}
          </div>
          <small>Se não souber, marque <b>Não sei</b>. No 4G/5G do celular o teste não vale: tem que ser a rede do posto.</small></div>`;
        box.querySelectorAll('input').forEach((i) => i.addEventListener('change', () => {
          escolhida = i.value;
          try { localStorage.setItem('ti_conexao', escolhida); } catch { /* sem armazenamento */ }
          pintarConexao();
        }));
      }
      if (!atual) { bt.disabled = !conexaoAgora() || d === 'movel' || !!L; if ($('lote')) $('lote').disabled = bt.disabled; }
    }

    async function rodar() {
      const con0 = conexaoAgora();
      if (!con0 || con0.conexao === 'movel' || L) { pintarConexao(); return; }
      const t = { cancelado: false, ctl: new AbortController(), fases: [], cfg: CFG_UNICO };
      pararAuto(); atual = t; manual = t; ultimo = null;
      const bt = $('comecar');
      bt.disabled = true; bt.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Testando...';
      if ($('lote')) $('lote').disabled = true;
      $('veredito').classList.add('d-none'); $('rede').classList.add('d-none'); $('sugere').classList.add('d-none');
      $('copiar').classList.add('d-none'); $('chamado').classList.add('d-none');
      ['ping', 'down', 'up'].forEach((k) => mostrar(k, '—'));
      try {
        status('Medindo a resposta...'); barra(0.02);
        const ping = await medirResposta(t, (ms) => { mostrar('ping', String(Math.round(ms)), true); barra(0.08); });
        if (t.cancelado) return;
        mostrar('ping', String(Math.round(ping)));
        status('Medindo o download (receber)...');
        const down = await medirDown(t, (v, f) => { mostrar('down', num(v), true); barra(0.1 + f * 0.45); });
        if (t.cancelado) return;
        mostrar('down', num(down));
        status('Medindo o upload (enviar)...');
        const up = await medirUp(t, (v, f) => { mostrar('up', num(v), true); barra(0.55 + f * 0.45); });
        if (t.cancelado) return;
        mostrar('up', num(up));
        barra(1);
        // a conexão no fim: se o aparelho passou para os dados móveis no meio, o teste não conta
        const movelNoFim = tipoDetectado() === 'movel';
        const con = movelNoFim ? { conexao: 'movel', como: 'detectado' } : (conexaoAgora() || con0);
        ultimo = { ping, down, up, conexao: con.conexao, aparelho: aparelhoAtual };
        const [cls, ic, frase, nivel] = veredito(ultimo);
        const v = $('veredito');
        v.className = `ti-veredito ${movelNoFim ? 'media' : cls}`;
        v.innerHTML = movelNoFim
          ? '<i class="bi bi-reception-4"></i><span>O aparelho passou para os dados móveis no meio do teste: este resultado não conta (fica no histórico como desconsiderado).</span>'
          : `<i class="bi ${ic}"></i><span>${frase}</span>`;
        $('copiar').classList.remove('d-none');
        $('chamado').classList.toggle('d-none', !opts.noChamado);
        // grava no histórico (com a data, o local e quem fez); a Central diz se é a rede do posto
        const loc = opts.localDoTeste ? opts.localDoTeste() : null;
        if (!t.ip) { // sem o IP no cabeçalho: pergunta à Cloudflare (só o IP)
          try { const tr = await fetch(`${CF}/cdn-cgi/trace`, { cache: 'no-store' }).then((x) => x.text()); t.ip = ((/^ip=(.+)$/m.exec(tr) || [])[1] || '').trim(); } catch { /* sem o IP */ }
        }
        let gravou = false; let resp = null;
        try {
          resp = await API.post('/consulta/internet', { down_mbps: down, up_mbps: up, ping_ms: ping, nivel, aparelho: aparelhoAtual, origem: opts.origem || 'menu', location_id: loc || null, conexao: con.conexao, conexao_como: con.como, ip_publico: t.ip || null });
          gravou = true;
        } catch { /* sem gravar */ }
        const resRede = resp && resp.rede_resultado;
        ultimo.rede = resRede || null; ultimo.provedor = (resp && resp.provedor) || null;
        if (resRede) {
          const [icR, , , clsR] = REDE[resRede] || REDE.nao_verificada;
          const rEl = $('rede');
          rEl.className = `ti-rede ti-rede-${clsR}`;
          rEl.innerHTML = `<i class="bi ${icR}"></i><span>${fraseRede(resRede, ultimo.provedor)}</span>`;
          if (resRede === 'diferente' && !movelNoFim) { // fora da rede do posto: o resultado não conta
            v.className = 'ti-veredito media';
            v.innerHTML = '<i class="bi bi-shield-x"></i><span>Este teste foi feito fora da rede do posto: não conta (fica no histórico como desconsiderado).</span>';
          }
        }
        const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        status(`${gravou ? `Pronto: gravado no histórico às ${hora}${con.conexao ? ` (${CONEXAO[con.conexao][2]})` : ''}.` : 'Pronto, mas não deu para gravar no histórico.'} ${opts.noChamado && !movelNoFim && resRede !== 'diferente' ? 'Coloque o resultado no chamado: ajuda a TI.' : ''}`);
        if (gravou && opts.aoGravar) opts.aoGravar();
      } catch (e) {
        console.warn('[teste-internet]', e); // ajuda a TI a ver o motivo no console do navegador
        if (t.cancelado) return;
        barra(0);
        const v = $('veredito');
        v.className = 'ti-veredito ruim';
        v.innerHTML = '<i class="bi bi-wifi-off"></i><span>Não consegui falar com o servidor de teste. A internet pode estar fora do ar, ou a rede deste local bloqueia o teste.</span>';
        status('O teste parou.');
      } finally {
        t.fases.forEach((c) => c.abort());
        if (atual === t) atual = null; if (manual === t) manual = null;
        if (!t.cancelado) { bt.innerHTML = `<i class="bi bi-arrow-repeat"></i> ${ultimo ? 'Testar de novo' : 'Tentar de novo'}`; pintarConexao(); }
      }
    }

    // ---------- teste de 15 minutos: a tela mostra o andamento (o teste roda no módulo, fora da tela) ----------
    const tagLote = () => `<span class="tg tg-amber ti-lote-tag"><i class="bi bi-hourglass-split ti-ampulheta"></i> Teste de 15 min · rodada ${Math.max(1, L.k)} de ${L.total} · faltam ${mmss(faltaDoLote())}</span> `;
    function pintarAndamento(tipo) {
      if (!L) return;
      const bt = $('comecar'); const btL = $('lote');
      bt.disabled = true;
      if (btL) { btL.disabled = true; btL.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Testando...'; }
      if (!$('lote-box')) return;
      // a janela do Abrir chamado não mostra o andamento: só avisa que tem um rodando
      if (!btL) { status('Tem um teste de internet de 15 minutos rodando: espere terminar para fazer outro.'); return; }
      const caixa = $('lote-box');
      if (caixa.classList.contains('d-none')) {
        ['veredito', 'rede', 'sugere', 'copiar', 'chamado'].forEach((k) => $(k).classList.add('d-none'));
        caixa.className = 'ti-lote-box';
        caixa.innerHTML = `<div class="ti-lote-aviso" role="note"><i class="bi bi-exclamation-diamond-fill"></i>
          <span><b>Pode usar outros menus da Central e outros programas</b>: o teste continua e a ampulheta na lateral mostra quanto falta. Só não feche nem recarregue esta aba, e não deixe o computador desligar a tela ou suspender: aí o teste para.</span>
          <button type="button" class="btn btn-sm btn-outline-danger" data-ti="parar"><i class="bi bi-stop-fill"></i> Parar</button></div>
          <div class="ti-lote-parcial" data-ti="parcial"></div>`;
        caixa.querySelector('[data-ti="parar"]').addEventListener('click', pararLote);
      }
      const md = L.medida || {};
      if (tipo === 'rodada' || tipo === 'inicio' || tipo === 'montou') ['ping', 'down', 'up'].forEach((k) => mostrar(k, '—'));
      if (md.ping != null) mostrar('ping', String(Math.round(md.ping)), L.fase === 'medindo' && !md.pronta);
      if (md.down != null) mostrar('down', num(md.down), L.fase === 'medindo' && !md.pronta);
      if (md.up != null) mostrar('up', num(md.up), L.fase === 'medindo' && !md.pronta);
      status(`${tagLote()}${L.fase === 'esperando' ? `Próxima rodada em ${Math.max(0, Math.ceil((L.proxima - Date.now()) / 1000))} s.` : L.k ? `Medindo a rodada ${L.k}...` : 'Começando...'}`);
      barra((L.rodadas.length + L.falhas) / L.total);
      const rs = L.rodadas;
      $('parcial').innerHTML = rs.length || L.falhas ? `Até agora: <b>${rs.length}</b> ${rs.length === 1 ? 'rodada' : 'rodadas'}${rs.length ? ` · média <i class="bi bi-arrow-down"></i> <b>${num(mediaDe(rs, 'down'))}</b> <i class="bi bi-arrow-up"></i> ${num(mediaDe(rs, 'up'))} Mbps · ${Math.round(mediaDe(rs, 'ping'))} ms` : ''}${L.falhas ? ` · <b class="text-danger">${L.falhas} sem internet</b>` : ''}` : '';
    }
    // o resultado (na hora em que termina, ou quando a pessoa volta à tela depois)
    function pintarFim(r) {
      if (!r || !$('lote-box')) return;
      r.visto = true;
      const btL = $('lote');
      $('lote-box').className = 'ti-lote-box d-none';
      if (btL) btL.innerHTML = '<i class="bi bi-hourglass-split"></i> Teste de 15 minutos';
      $('comecar').innerHTML = '<i class="bi bi-play-fill"></i> Começar';
      pintarConexao();
      if (!btL) { status('Pronto: o teste de 15 minutos terminou.'); return; }
      if (r.n) { mostrar('ping', String(Math.round(r.res.ping))); mostrar('down', num(r.res.down)); mostrar('up', num(r.res.up)); }
      barra(1);
      const v = $('veredito');
      v.className = `ti-veredito ${!r.n || r.nivel === 'ruim' ? 'ruim' : r.ruim ? 'media' : r.cls}`;
      v.innerHTML = !r.n
        ? `<i class="bi bi-wifi-off"></i><span><b>${r.parado ? 'Teste parado antes do fim. ' : ''}Sem internet:</b> ${r.falhas ? `nenhuma das ${r.falhas} ${r.falhas === 1 ? 'rodada conseguiu' : 'rodadas conseguiu'} falar com a internet.` : 'nenhuma rodada foi feita.'}</span>`
        : `<i class="bi ${r.instavel && !r.ruim ? 'bi-exclamation-triangle-fill' : r.ic}"></i><span><b>${r.parado ? 'Teste parado antes do fim. ' : ''}Média de ${r.n} ${r.n === 1 ? 'rodada' : 'rodadas'}${r.falhas ? ` (${r.falhas} sem internet)` : ''}:</b> ${r.frase}${r.instavel ? ' A internet caiu em algumas rodadas: está instável.' : ''}</span>`;
      if (r.rede) {
        const [icR, , , clsR] = REDE[r.rede] || REDE.nao_verificada;
        const rEl = $('rede'); rEl.className = `ti-rede ti-rede-${clsR}`;
        rEl.innerHTML = `<i class="bi ${icR}"></i><span>${fraseRede(r.rede, r.provedor)}</span>`;
      }
      ultimo = { ...r.res, conexao: r.conexao, aparelho: r.aparelho, rede: r.rede, provedor: r.provedor, texto: r.texto };
      $('copiar').classList.remove('d-none');
      // ruim ou instável (e feito na rede do posto): sugere abrir o chamado de internet, já com o resumo
      if (r.ruim && r.rede !== 'diferente') {
        const sg = $('sugere');
        sg.className = 'ti-sugere';
        sg.innerHTML = `<i class="bi bi-journal-plus"></i><span><b>A internet não ficou boa ${r.minutos <= 1 ? 'neste teste' : `nesses ${r.minutos} minutos`}.</b> Quer abrir um chamado de internet? O resumo do teste já vai na descrição.</span>
          <button type="button" class="btn btn-sm btn-primary" data-ti="abrir-chamado"><i class="bi bi-plus-lg"></i> Abrir chamado de internet</button>`;
        sg.querySelector('[data-ti="abrir-chamado"]').addEventListener('click', () => {
          try { sessionStorage.setItem('nt_desc_pronta', r.texto); } catch { /* sem armazenamento */ }
          location.hash = '#/new?internet=1';
        });
      }
      status(`Pronto: o teste de 15 minutos ficou no histórico numa linha só (clique nela para ver as ${r.n + r.falhas} rodadas).`);
      if (opts.aoGravar) opts.aoGravar(r.id);
    }
    const ouvinte = (tipo) => { if (tipo === 'fim') pintarFim(ultimoLote); else pintarAndamento(tipo); };
    ouvintes.add(ouvinte);
    async function comecarLote() {
      const con0 = conexaoAgora();
      if (!con0 || con0.conexao === 'movel' || L || atual) { pintarConexao(); return; }
      const bt = $('comecar'); const btL = $('lote');
      bt.disabled = true; btL.disabled = true; btL.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Testando...';
      ['veredito', 'rede', 'sugere', 'copiar', 'chamado'].forEach((k) => $(k).classList.add('d-none'));
      ['ping', 'down', 'up'].forEach((k) => mostrar(k, '—'));
      status('Começando o teste de 15 minutos...'); barra(0);
      const r = await iniciarLote({ localId: opts.localDoTeste ? opts.localDoTeste() : null, aparelho: aparelhoAtual, con: con0, origem: opts.origem });
      if (r.erro) { btL.innerHTML = '<i class="bi bi-hourglass-split"></i> Teste de 15 minutos'; pintarConexao(); status(esc(r.erro)); }
    }
    $('lote')?.addEventListener('click', comecarLote);
    // a tela abriu com um teste de 15 minutos rodando (ou que terminou com a pessoa em outro menu)
    if (L) pintarAndamento('montou');
    else if (ultimoLote && !ultimoLote.visto && $('lote')) pintarFim(ultimoLote);

    $('comecar').addEventListener('click', rodar);
    $('copiar').addEventListener('click', async () => {
      if (!ultimo) return;
      toast(await copiar(ultimo.texto || textoDoResultado(ultimo)) ? 'Resultado copiado. Cole na descrição ou na conversa do chamado.' : 'Não deu para copiar neste navegador.', 'info');
    });
    $('chamado').addEventListener('click', () => {
      const d = document.getElementById('nt-desc');
      if (!ultimo || !d) return;
      const linha = textoDoResultado(ultimo);
      d.value = d.value.trim() ? `${d.value.trim()}\n\n${linha}` : linha;
      d.dispatchEvent(new Event('input', { bubbles: true }));
      if (opts.aoColocar) opts.aoColocar();
      toast('Resultado do teste colocado na descrição do chamado.', 'success');
      setTimeout(() => { d.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 350);
    });
    // o celular trocou de rede (ligou o Wi-Fi, caiu para o 4G): atualiza na hora
    const rd = rede();
    if (rd && rd.addEventListener) rd.addEventListener('change', pintarConexao);
    pintarConexao();
    const cancelar = () => {
      if (rd && rd.removeEventListener) rd.removeEventListener('change', pintarConexao);
      ouvintes.delete(ouvinte); // o teste de 15 minutos continua (roda fora da tela)
      if (atual) { atual.cancelado = true; atual.ctl.abort(); atual.fases.forEach((c) => c.abort()); atual = null; }
    };
    return { cancelar, rodando: () => !!atual };
  }

  // a janela (Abrir chamado): o teste do local do chamado, com "Colocar no chamado"
  // (14/12/2026) teste pedido pela ORCIM (Consulta Operacional > Quem está online): roda o teste único aqui, sem
  //   abrir tela, com um aviso no canto ("A TI está testando a sua internet"); grava no histórico como pedido da ORCIM.
  let remotoRodando = false;
  function avisoRemoto(html, fechar) {
    let a = document.getElementById('ti-remoto-aviso');
    if (!a) {
      a = document.createElement('div'); a.id = 'ti-remoto-aviso'; a.setAttribute('role', 'status');
      a.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2000;max-width:340px;background:var(--card,#fff);border:1px solid var(--border,#dddddd);'
        + 'border-left:4px solid #0e7490;border-radius:10px;padding:10px 12px;box-shadow:0 6px 20px rgba(36, 36, 36, .18);font-size:.875rem;display:flex;gap:9px;align-items:flex-start';
      document.body.appendChild(a);
    }
    a.innerHTML = html;
    clearTimeout(a._t);
    if (fechar) a._t = setTimeout(() => a.remove(), fechar);
  }
  async function semTela(t, extra) {
    const ping = await medirResposta(t, () => {});
    const down = await medirDown(t, () => {});
    const up = await medirUp(t, () => {});
    if (t.cancelado) return null;
    const [, , , nivel] = veredito({ ping, down, up });
    let { ip } = t;
    if (!ip) try { const tr = await fetch(`${CF}/cdn-cgi/trace`, { cache: 'no-store' }).then((x) => x.text()); ip = ((/^ip=(.+)$/m.exec(tr) || [])[1] || '').trim(); } catch { /* sem o IP */ }
    // a conexão: a que o navegador diz ou a que a pessoa marcou neste aparelho (Wi-Fi, cabo ou não sei)
    let marcada = ''; try { marcada = localStorage.getItem('ti_conexao') || ''; } catch { /* sem armazenamento */ }
    const det = tipoDetectado();
    const con = det ? { conexao: det, como: 'detectado' } : ['wifi', 'cabo'].includes(marcada) ? { conexao: marcada, como: 'informado' } : { conexao: null, como: marcada === 'nao_sei' ? 'nao_sei' : null };
    const loc = API.user && API.user.location_id ? Number(API.user.location_id) : null;
    await API.post('/consulta/internet', { down_mbps: down, up_mbps: up, ping_ms: ping, nivel, aparelho: aparelho(), origem: 'menu',
      location_id: loc, conexao: con.conexao, conexao_como: con.como, ip_publico: ip || null, ...extra });
    return { ping, down, up };
  }

  // (23/12/2026) Automático: a conta faz um teste sozinha toda vez que entra, em segundo plano, sem avisar na tela; fica no
  //   histórico como "automático, ao entrar". Entrar = um login novo, ou abrir o sistema de novo com o mesmo login depois
  //   de 1 hora (recarregar a página ou abrir outra aba não conta). Se a pessoa (ou a ORCIM) começar um teste no meio, o
  //   automático para e dá a vez. Se a medição falhar, tenta mais uma vez 1 minuto depois.
  //   (28/12/2026) Era só a conta do local; agora são todas. O teste gasta uns 50 MB: no celular e no tablet, só quando o
  //   aparelho confirma que está no Wi-Fi (o iPhone não diz, então não faz), e nunca com a economia de dados ligada.
  let auto = null; let manual = null; // manual: o teste que a pessoa começou na tela (enquanto ele roda, o automático não começa)
  const pararAuto = () => { if (auto) { auto.cancelado = true; auto.ctl.abort(); auto.fases.forEach((c) => c.abort()); auto = null; } };
  const HORA = 3600e3;
  const semGastar = () => {
    const t = tipoDetectado(); if (t === 'movel' || (rede() || {}).saveData) return false;
    const portatil = aparelho() === 'celular' || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // o iPad se apresenta como Mac
    return !portatil || !!t;
  };
  function automatico({ espera = 8000, repetir = 60000 } = {}) {
    const u = API.user;
    if (!u || !API.token || API.inPreview || window.UX_PREVIEW) return;
    const marca = API.token.slice(-16); // o login de agora
    const jaFez = () => { try { const x = JSON.parse(localStorage.getItem('ti_auto') || '{}'); return x.marca === marca && Date.now() - x.em < HORA; } catch { return false; } };
    if (jaFez()) return;
    const tentar = async (vez) => {
      if (!API.token || API.token.slice(-16) !== marca) return; // saiu nesse meio tempo
      // a Central ainda sem esta novidade gravaria o teste da pessoa como se fosse feito no posto
      if (vez === 1 && (jaFez() || !semGastar() || (!Roles.ehUsuarioDoLocal(u) && !(await API.get('/consulta/internet/automatico').then((x) => x.todas, () => false))))) return;
      if (auto || remotoRodando || L || (manual && !manual.cancelado) || !semGastar()) return;
      if (vez === 1) {
        if (jaFez()) return; // outra aba, aberta junto, já começou
        try { localStorage.setItem('ti_auto', JSON.stringify({ marca, em: Date.now() })); } catch { /* sem armazenamento */ }
      }
      const t = { cancelado: false, ctl: new AbortController(), fases: [], cfg: CFG_AUTO };
      auto = t;
      try {
        if (await semTela(t, { origem: 'auto' })) document.dispatchEvent(new CustomEvent('teste:automatico'));
      } catch (e) {
        if (t.cancelado) return;
        console.warn('[teste-internet] automático', e);
        if (vez === 1) setTimeout(() => tentar(2), repetir);
      } finally {
        t.fases.forEach((c) => c.abort());
        if (auto === t) auto = null;
      }
    };
    setTimeout(() => tentar(1), espera);
  }

  async function remoto(d) {
    if (!d || !d.pedido_id) return;
    const contar = (status, erro) => API.post(`/consulta/online/pedido/${d.pedido_id}`, { status, erro }).catch(() => {});
    if (remotoRodando || L) { contar('falhou', 'A pessoa já está com um teste de internet rodando.'); return; }
    remotoRodando = true; pararAuto();
    const quem = d.por_nome ? `A TI (${esc(d.por_nome)})` : 'A TI';
    avisoRemoto(`<span class="spinner-border spinner-border-sm text-info mt-1"></span><span><b>${quem} está testando a sua internet.</b><br>Leva uns 20 segundos. Pode continuar usando o sistema.</span>`);
    contar('rodando');
    const t = { cancelado: false, ctl: new AbortController(), fases: [], cfg: CFG_UNICO };
    try {
      const { down, up } = await semTela(t, { pedido_id: d.pedido_id });
      avisoRemoto(`<i class="bi bi-check-circle-fill text-success mt-1"></i><span><b>Teste de internet feito.</b><br>Download ${num(down)} Mbps · upload ${num(up)} Mbps. O resultado foi para a TI.</span>`, 8000);
    } catch (e) {
      console.warn('[teste-internet] teste pedido pela TI', e);
      contar('falhou', 'O navegador não conseguiu falar com o servidor de medição (a internet pode estar fora ou a rede bloqueia o teste).');
      avisoRemoto('<i class="bi bi-wifi-off text-danger mt-1"></i><span><b>O teste de internet pedido pela TI não deu certo.</b><br>A internet pode estar fora do ar ou a rede bloqueia o teste.</span>', 10000);
    } finally {
      t.fases.forEach((c) => c.abort());
      remotoRodando = false;
    }
  }

  function abrir(opts = {}) {
    document.getElementById('ti-modal')?.remove();
    const m = document.createElement('div');
    m.className = 'modal fade'; m.id = 'ti-modal'; m.tabIndex = -1;
    m.setAttribute('aria-labelledby', 'ti-tit');
    m.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="ti-tit"><i class="bi bi-speedometer2"></i> Teste de internet</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button>
      </div>
      <div class="modal-body">${corpoHtml()}${notaHtml()}</div>
      <div class="modal-footer">${botoesHtml()}</div>
    </div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    const ctl = ligar(m, { ...opts, noChamado: !!document.getElementById('nt-desc'), aoColocar: () => modal.hide() });
    m.addEventListener('hidden.bs.modal', () => { ctl.cancelar(); m.remove(); });
    modal.show();
  }

  // o que a aba informa para a lista "Quem está online" (aparelho, conexão, se está à vista)
  const presenca = () => ({ aparelho: aparelho(), conexao: tipoDetectado() || null, visivel: document.visibilityState !== 'hidden' });
  return { abrir, ligar, remoto, automatico, presenca, corpoHtml, botoesHtml, notaHtml, NIVEL, CONEXAO, REDE, APARELHO, num, nivelDe: (r) => veredito(r)[3] };
})();
window.TesteInternet = TesteInternet;
