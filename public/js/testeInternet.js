// Teste de velocidade da internet (09/12/2026): mede a internet do aparelho de quem está usando (computador ou
//   celular), sem sair da Central, com os servidores da Cloudflare (speed.cloudflare.com): resposta (ms), download
//   e upload (Mbps). Fica em Consulta Operacional > Teste de internet (na própria tela) e no Abrir chamado (categoria
//   Internet ou rede, numa janela que põe o resultado na descrição). Cada teste terminado fica gravado no histórico,
//   com a data, o local e quem fez (POST /api/consulta/internet).
const TesteInternet = (() => {
  const CF = 'https://speed.cloudflare.com';
  const TEMPO = 7000; // cada fase (download e upload) dura até 7 s
  const AQUECER = 1500; // o primeiro 1,5 s não conta (a conexão ainda está acelerando)
  const LIMITE_DOWN = 120e6; // para antes numa internet muito rápida: no máximo ~120 MB de download
  const LIMITE_UP = 40e6; // e ~40 MB de upload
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
    for (let i = 0; i < 8 && !t.cancelado; i += 1) {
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
  function janela(ctl, bytes, aoAndar) {
    return new Promise((fim) => {
      const t0 = agora(); let marcaT = 0; let marcaB = 0; let mbps = 0;
      const it = setInterval(() => {
        const t = agora() - t0; const b = bytes();
        if (!marcaT && t >= AQUECER) { marcaT = agora(); marcaB = b; }
        mbps = marcaT && agora() - marcaT > 300 ? ((b - marcaB) * 8) / ((agora() - marcaT) / 1000) / 1e6 : (b * 8) / (t / 1000) / 1e6;
        aoAndar(mbps, Math.min(1, t / TEMPO));
        if (t >= TEMPO || ctl.signal.aborted) { clearInterval(it); ctl.abort(); fim(mbps); }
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
    let bytes = 0; let erro = null; let nivel = 0;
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
          if (bytes > LIMITE_DOWN) ctl.abort();
        }
      }
    };
    for (let i = 0; i < 4; i += 1) fluxo().catch((e) => { if (!ctl.signal.aborted) erro = e; });
    const mbps = await janela(ctl, () => bytes, aoAndar);
    if (!bytes) throw erro || new Error('sem resposta');
    return mbps;
  }

  // upload: 3 envios ao mesmo tempo (o navegador conta o que já saiu), repetindo, até o tempo acabar
  async function medirUp(t, aoAndar) {
    const ctl = new AbortController(); t.fases.push(ctl);
    let bytes = 0; let erro = null; let nivel = 0;
    const pedacos = TAMANHOS_UP.map((n) => new Blob([new Uint8Array(n)]));
    const abertos = new Set();
    ctl.signal.addEventListener('abort', () => abertos.forEach((x) => x.abort()));
    const enviar = (n) => new Promise((ok, falha) => {
      const x = new XMLHttpRequest(); let antes = 0;
      abertos.add(x);
      x.open('POST', `${CF}/__up?measId=${id()}`);
      x.upload.onprogress = (e) => { bytes += e.loaded - antes; antes = e.loaded; if (bytes > LIMITE_UP) ctl.abort(); };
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
    const mbps = await janela(ctl, () => bytes, aoAndar);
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
    <div class="ti-veredito d-none" data-ti="veredito"></div>
    <div class="ti-rede d-none" data-ti="rede"></div>`;
  const botoesHtml = () => `
    <button type="button" class="btn btn-outline-secondary d-none" data-ti="copiar"><i class="bi bi-clipboard"></i> Copiar resultado</button>
    <button type="button" class="btn btn-outline-primary d-none" data-ti="chamado"><i class="bi bi-journal-plus"></i> Colocar no chamado</button>
    <button type="button" class="btn btn-primary" data-ti="comecar"><i class="bi bi-play-fill"></i> Começar</button>`;
  const notaHtml = () => '<div class="ti-nota">Resposta: quanto tempo a internet leva para responder (menor é melhor). Download: receber (abrir sistemas, páginas). Upload: enviar (notas, fotos, câmeras). Usa os servidores da Cloudflare e gasta dados: até uns 150 MB numa internet rápida. A Central também confere se é a rede do posto, pelo IP público e pela operadora (no Registro.br, o registro oficial de IPs do Brasil); o IP fica guardado só como a rede conhecida do posto e só a equipe da ORCIM vê.</div>';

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
      if (!atual) bt.disabled = !conexaoAgora() || d === 'movel';
    }

    async function rodar() {
      const con0 = conexaoAgora();
      if (!con0 || con0.conexao === 'movel') { pintarConexao(); return; }
      const t = { cancelado: false, ctl: new AbortController(), fases: [] };
      atual = t; ultimo = null;
      const bt = $('comecar');
      bt.disabled = true; bt.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Testando...';
      $('veredito').classList.add('d-none'); $('rede').classList.add('d-none');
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
        if (atual === t) atual = null;
        if (!t.cancelado) { bt.innerHTML = `<i class="bi bi-arrow-repeat"></i> ${ultimo ? 'Testar de novo' : 'Tentar de novo'}`; pintarConexao(); }
      }
    }

    $('comecar').addEventListener('click', rodar);
    $('copiar').addEventListener('click', async () => {
      if (!ultimo) return;
      toast(await copiar(textoDoResultado(ultimo)) ? 'Resultado copiado. Cole na descrição ou na conversa do chamado.' : 'Não deu para copiar neste navegador.', 'info');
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
      if (atual) { atual.cancelado = true; atual.ctl.abort(); atual.fases.forEach((c) => c.abort()); atual = null; }
    };
    return { cancelar, rodando: () => !!atual };
  }

  // a janela (Abrir chamado): o teste do local do chamado, com "Colocar no chamado"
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

  return { abrir, ligar, corpoHtml, botoesHtml, notaHtml, NIVEL, CONEXAO, REDE, APARELHO, num };
})();
window.TesteInternet = TesteInternet;
