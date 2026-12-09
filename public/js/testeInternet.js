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

  // resposta: 8 pedidos vazios seguidos; o primeiro abre a conexão e não conta; desconta o tempo do servidor
  async function medirResposta(t, aoAndar) {
    const tempos = [];
    for (let i = 0; i < 8 && !t.cancelado; i += 1) {
      const t0 = agora();
      const r = await fetch(`${CF}/__down?bytes=0&measId=${id()}`, { cache: 'no-store', signal: t.ctl.signal });
      await r.arrayBuffer();
      const st = /dur=([\d.]+)/.exec(r.headers.get('server-timing') || '');
      const ms = Math.max(1, agora() - t0 - (st ? Number(st[1]) : 0));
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

  // download: 4 downloads ao mesmo tempo, repetindo, até o tempo acabar
  async function medirDown(t, aoAndar) {
    const ctl = new AbortController(); t.fases.push(ctl);
    let bytes = 0; let erro = null;
    const fluxo = async () => {
      while (!ctl.signal.aborted) {
        const r = await fetch(`${CF}/__down?bytes=25000000&measId=${id()}`, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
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
    let bytes = 0; let erro = null;
    const pedaco = new Blob([new Uint8Array(4e6)]);
    const abertos = new Set();
    ctl.signal.addEventListener('abort', () => abertos.forEach((x) => x.abort()));
    const enviar = () => new Promise((ok, falha) => {
      const x = new XMLHttpRequest(); let antes = 0;
      abertos.add(x);
      x.open('POST', `${CF}/__up?measId=${id()}`);
      x.upload.onprogress = (e) => { bytes += e.loaded - antes; antes = e.loaded; if (bytes > LIMITE_UP) ctl.abort(); };
      x.onload = () => { abertos.delete(x); ok(); };
      x.onabort = () => { abertos.delete(x); ok(); };
      x.onerror = () => { abertos.delete(x); falha(new Error('rede')); };
      x.send(pedaco);
    });
    const fluxo = async () => { while (!ctl.signal.aborted) await enviar(); };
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
  const textoDoResultado = (r) => {
    const d = new Date();
    const quando = `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    return `Teste de internet em ${quando}: download ${num(r.down)} Mbps, upload ${num(r.up)} Mbps, resposta ${Math.round(r.ping)} ms. ${veredito(r)[2]}`;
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
    <div class="ti-medidas">
      <div class="ti-med" data-ti="ping"><span class="ti-rot"><i class="bi bi-reply"></i> Resposta</span><b class="ti-num">—</b><small>ms</small></div>
      <div class="ti-med" data-ti="down"><span class="ti-rot"><i class="bi bi-arrow-down"></i> Download</span><b class="ti-num">—</b><small>Mbps</small></div>
      <div class="ti-med" data-ti="up"><span class="ti-rot"><i class="bi bi-arrow-up"></i> Upload</span><b class="ti-num">—</b><small>Mbps</small></div>
    </div>
    <div class="ti-barra" aria-hidden="true"><span data-ti="barra"></span></div>
    <div class="ti-status" data-ti="status" role="status" aria-live="polite">Clique em <b>Começar</b>. Durante o teste, evite baixar ou assistir vídeos neste aparelho.</div>
    <div class="ti-veredito d-none" data-ti="veredito"></div>`;
  const botoesHtml = () => `
    <button type="button" class="btn btn-outline-secondary d-none" data-ti="copiar"><i class="bi bi-clipboard"></i> Copiar resultado</button>
    <button type="button" class="btn btn-outline-primary d-none" data-ti="chamado"><i class="bi bi-journal-plus"></i> Colocar no chamado</button>
    <button type="button" class="btn btn-primary" data-ti="comecar"><i class="bi bi-play-fill"></i> Começar</button>`;
  const notaHtml = () => '<div class="ti-nota">Resposta: quanto tempo a internet leva para responder (menor é melhor). Download: receber (abrir sistemas, páginas). Upload: enviar (notas, fotos, câmeras). Usa os servidores da Cloudflare e gasta dados: até uns 150 MB numa internet rápida.</div>';

  // liga os botões e roda o teste dentro de "raiz" (a janela ou o cartão da tela)
  //   opts: localDoTeste() -> id do local (ou null), origem 'menu' | 'chamado', aoGravar(), noChamado (mostra "Colocar no chamado"), aoColocar()
  function ligar(raiz, opts = {}) {
    const $ = (k) => raiz.querySelector(`[data-ti="${k}"]`);
    const status = (h) => { $('status').innerHTML = h; };
    const barra = (p) => { $('barra').style.width = `${Math.round(p * 100)}%`; };
    const mostrar = (k, v, ativo) => { const el = $(k); el.querySelector('.ti-num').textContent = v; el.classList.toggle('ativo', !!ativo); };
    let ultimo = null; let atual = null;

    async function rodar() {
      const t = { cancelado: false, ctl: new AbortController(), fases: [] };
      atual = t; ultimo = null;
      const bt = $('comecar');
      bt.disabled = true; bt.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Testando...';
      $('veredito').classList.add('d-none');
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
        ultimo = { ping, down, up };
        const [cls, ic, frase, nivel] = veredito(ultimo);
        const v = $('veredito');
        v.className = `ti-veredito ${cls}`;
        v.innerHTML = `<i class="bi ${ic}"></i><span>${frase}</span>`;
        $('copiar').classList.remove('d-none');
        $('chamado').classList.toggle('d-none', !opts.noChamado);
        // grava no histórico (com a data, o local e quem fez)
        const loc = opts.localDoTeste ? opts.localDoTeste() : null;
        let gravou = false;
        try {
          await API.post('/consulta/internet', { down_mbps: down, up_mbps: up, ping_ms: ping, nivel, aparelho: aparelho(), origem: opts.origem || 'menu', location_id: loc || null });
          gravou = true;
        } catch { /* sem gravar */ }
        const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        status(`${gravou ? `Pronto: gravado no histórico às ${hora}.` : 'Pronto, mas não deu para gravar no histórico.'} ${opts.noChamado ? 'Coloque o resultado no chamado: ajuda a TI.' : ''}`);
        if (gravou && opts.aoGravar) opts.aoGravar();
      } catch (e) {
        if (t.cancelado) return;
        barra(0);
        const v = $('veredito');
        v.className = 'ti-veredito ruim';
        v.innerHTML = '<i class="bi bi-wifi-off"></i><span>Não consegui falar com o servidor de teste. A internet pode estar fora do ar, ou a rede deste local bloqueia o teste.</span>';
        status('O teste parou.');
      } finally {
        t.fases.forEach((c) => c.abort());
        if (!t.cancelado) { bt.disabled = false; bt.innerHTML = `<i class="bi bi-arrow-repeat"></i> ${ultimo ? 'Testar de novo' : 'Tentar de novo'}`; }
        if (atual === t) atual = null;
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
    const cancelar = () => { if (atual) { atual.cancelado = true; atual.ctl.abort(); atual.fases.forEach((c) => c.abort()); atual = null; } };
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

  return { abrir, ligar, corpoHtml, botoesHtml, notaHtml, NIVEL, num };
})();
window.TesteInternet = TesteInternet;
