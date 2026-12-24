// ---------------------------------------------------------------
// Leitor da etiqueta (23/12/2026): lê o código de barras pela câmera e põe o número no campo.
//   Dois jeitos, e o sistema escolhe sozinho:
//   - ao vivo: aponta e lê (o navegador só libera a câmera ao vivo em endereço seguro, https, ou no próprio computador);
//   - foto: abre a câmera do celular, tira a foto da etiqueta e lê dela. Funciona em qualquer endereço.
//   A leitura acontece no aparelho, com o zxing-wasm que está em /vendor/zxing (nada sai para fora).
//   Uso: um botão com data-ler="seletor do campo" (dentro do mesmo data-ler-caixa, formulário ou janela). O campo recebe
//   o número, data-como="camera" e os eventos input e change. Escreveu à mão depois: volta a ser "digitada".
// ---------------------------------------------------------------
const Leitor = (() => {
  const PASTA = '/vendor/zxing/';
  let motor = null;
  function carregar() {
    if (!motor) {
      motor = new Promise((ok, falha) => {
        const s = document.createElement('script');
        s.src = `${PASTA}zxing-reader.js?v=3.1.9`;
        s.onload = () => { try { ZXingWASM.prepareZXingModule({ overrides: { locateFile: (arq) => PASTA + arq } }); ok(ZXingWASM); } catch (e) { falha(e); } };
        s.onerror = () => falha(new Error('Não deu para carregar o leitor. Confira a conexão ou digite o número.'));
        document.head.appendChild(s);
      }).catch((e) => { motor = null; throw e; });
    }
    return motor;
  }
  const FORMATOS = ['Code128', 'Code39', 'Code93', 'Codabar', 'EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF', 'QRCode', 'DataMatrix'];
  // o que pode ser uma etiqueta: 3 a 60 letras e números. ITF curto costuma ser leitura errada de um pedaço de outro código
  function limpo(r) {
    const t = String(r.text || '').trim().replace(/^\*|\*$/g, '').toUpperCase();
    if (t.length < 3 || t.length > 60 || /[^\x20-\x7e]/.test(t) || /^HTTPS?:/.test(t)) return null;
    return /^ITF/.test(r.format) && t.length < 6 ? null : t;
  }
  async function decodificar(imagem) {
    const Z = await carregar();
    const r = await Z.readBarcodes(imagem, { formats: FORMATOS, tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 6 });
    return [...new Set(r.filter((x) => x.isValid !== false).map(limpo).filter(Boolean))];
  }

  // a imagem do arquivo já na posição certa (o celular guarda deitada e anota a rotação)
  async function abrirImagem(arquivo) {
    if (window.createImageBitmap) { try { return await createImageBitmap(arquivo, { imageOrientation: 'from-image' }); } catch { /* tenta do outro jeito */ } }
    return new Promise((ok, falha) => {
      const i = new Image(); const u = URL.createObjectURL(arquivo);
      i.onload = () => { URL.revokeObjectURL(u); ok(i); };
      i.onerror = () => { URL.revokeObjectURL(u); falha(new Error('Este arquivo não abriu como foto. Use JPG, PNG ou WebP.')); };
      i.src = u;
    });
  }
  // desenha num canvas com o maior lado até "lado"; "parte": só o meio (0.6 = 60% do centro)
  function desenhar(img, lado, parte = 1) {
    const w0 = img.naturalWidth || img.videoWidth || img.width; const h0 = img.naturalHeight || img.videoHeight || img.height;
    const sw = w0 * parte; const sh = h0 * parte; const k = Math.min(1, lado / Math.max(sw, sh));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
    x.drawImage(img, (w0 - sw) / 2, (h0 - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    return c;
  }
  const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height);

  async function daFoto(arquivo) {
    const img = await abrirImagem(arquivo);
    for (const [lado, parte] of [[1600, 1], [2600, 1], [1800, 0.5]]) {
      const achou = await decodificar(pixels(desenhar(img, lado, parte)));
      if (achou.length) return achou;
    }
    return [];
  }

  // abre a câmera (ou os arquivos, no computador). Precisa ser chamado direto do clique
  function escolherFoto() {
    return new Promise((ok) => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.setAttribute('capture', 'environment'); i.hidden = true; i.className = 'le-arquivo';
      i.addEventListener('change', () => { ok(i.files[0] || null); i.remove(); });
      i.addEventListener('cancel', () => { ok(null); i.remove(); });
      document.body.appendChild(i); i.click();
    });
  }
  const temAoVivo = () => !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  // camada por cima de tudo; dentro da janela aberta, para o foco não escapar
  function camada(html, rotulo) {
    const m = document.createElement('div');
    m.className = 'le-sobre'; m.tabIndex = -1; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', rotulo);
    m.innerHTML = html;
    const abertas = document.querySelectorAll('.modal.show');
    (abertas[abertas.length - 1] || document.body).appendChild(m);
    m.focus({ preventScroll: true });
    return m;
  }

  function aoVivo() {
    return new Promise((ok) => {
      const m = camada(`<div class="le-caixa">
          <div class="le-topo"><b>Aponte para o código de barras</b><button type="button" class="btn-close btn-close-white" data-sair aria-label="Fechar"></button></div>
          <div class="le-palco"><video playsinline muted></video><span class="le-mira" aria-hidden="true"></span></div>
          <p class="le-msg" role="status">Abrindo a câmera…</p>
          <div class="le-acoes"><button type="button" class="btn btn-light" data-luz hidden aria-pressed="false"><i class="bi bi-lightbulb" aria-hidden="true"></i> Luz</button>
            <button type="button" class="btn btn-light" data-foto><i class="bi bi-camera" aria-hidden="true"></i> Usar uma foto</button></div></div>`, 'Ler o código de barras');
      const video = m.querySelector('video'); const msg = m.querySelector('.le-msg');
      let fluxo = null; let fim = false; let antes = null;
      const sair = (v) => { if (fim) return; fim = true; if (fluxo) fluxo.getTracks().forEach((t) => t.stop()); m.remove(); ok(v); };
      m.querySelector('[data-sair]').addEventListener('click', () => sair(null));
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sair(null); } });
      m.querySelector('[data-foto]').addEventListener('click', () => sair(escolherFoto()));
      const ler = async () => {
        if (fim) return;
        try {
          if (video.readyState >= 2) {
            const achou = await decodificar(pixels(desenhar(video, 1280)));
            // o mesmo número duas vezes seguidas: evita leitura errada com a mão tremendo
            if (achou.length === 1 && achou[0] === antes) { if (navigator.vibrate) navigator.vibrate(60); sair(achou[0]); return; }
            antes = achou.length === 1 ? achou[0] : null;
            if (achou.length > 1) msg.textContent = 'Há mais de um código na imagem: chegue mais perto do código da ORCIM.';
          }
        } catch (e) { msg.textContent = e.message; }
        setTimeout(ler, 120);
      };
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }).then(async (f) => {
        fluxo = f; if (fim) { f.getTracks().forEach((t) => t.stop()); return; }
        video.srcObject = f; await video.play().catch(() => {});
        msg.textContent = 'Deixe o código dentro da faixa, com luz.';
        const trilha = f.getVideoTracks()[0]; const pode = trilha.getCapabilities ? trilha.getCapabilities() : {};
        if (pode.torch) {
          const luz = m.querySelector('[data-luz]'); luz.hidden = false; let ligada = false;
          luz.addEventListener('click', async () => { try { await trilha.applyConstraints({ advanced: [{ torch: !ligada }] }); ligada = !ligada; luz.setAttribute('aria-pressed', String(ligada)); } catch { luz.hidden = true; } });
        }
        ler();
      }).catch((e) => { if (!fim) msg.textContent = e.name === 'NotAllowedError' ? 'A câmera não foi liberada. Use uma foto ou digite o número.' : 'Não achei uma câmera ao vivo. Use uma foto ou digite o número.'; });
    });
  }

  function escolherCodigo(codigos) {
    return new Promise((ok) => {
      const m = camada(`<div class="le-caixa le-escolha"><div class="le-topo"><b>Achei mais de um código. Qual é o da etiqueta?</b><button type="button" class="btn-close btn-close-white" data-sair aria-label="Fechar"></button></div>
        <div class="le-lista">${codigos.map((c) => `<button type="button" class="btn btn-light" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>`, 'Escolher o código');
      const sair = (v) => { m.remove(); ok(v); };
      m.querySelector('[data-sair]').addEventListener('click', () => sair(null));
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sair(null); } });
      m.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => sair(b.dataset.c)));
      m.querySelector('[data-c]').focus();
    });
  }

  // devolve o número ou null (a pessoa desistiu ou não achou: o aviso já apareceu). ocupado(true/false): enquanto lê a foto
  async function ler(ocupado = () => {}) {
    carregar().catch(() => {}); // já vai carregando enquanto a pessoa tira a foto
    let r = temAoVivo() ? aoVivo() : escolherFoto();
    r = await r;
    if (!r || typeof r === 'string') return r;
    ocupado(true);
    try {
      const achou = await daFoto(r);
      if (!achou.length) { toast('Não achei o código de barras na foto. Tente mais perto, com luz e sem tremer, ou digite o número.', 'warning'); return null; }
      return achou.length === 1 ? achou[0] : await escolherCodigo(achou);
    } catch (e) { showError(e); return null; } finally { ocupado(false); }
  }

  const botao = (alvo, { nome = 'Ler código', cls = 'btn-outline-primary' } = {}) => `<button type="button" class="btn ${cls} le-bt" data-ler="${esc(alvo)}" title="Ler o código de barras com a câmera"><i class="bi bi-upc-scan" aria-hidden="true"></i><span>${esc(nome)}</span></button>`;
  const campoDe = (b) => (b.closest('[data-ler-caixa], form, .modal') || document).querySelector(b.dataset.ler);
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-ler]');
    if (!b) return;
    ev.preventDefault();
    const campo = campoDe(b); if (!campo) return;
    const ic = b.querySelector('.bi'); const era = ic ? ic.className : '';
    const v = await ler((on) => { b.disabled = on; if (ic) ic.className = on ? 'spinner-border spinner-border-sm' : era; });
    if (!v) { if (campo.isConnected && window.matchMedia('(hover: hover)').matches) campo.focus(); return; }
    campo.value = v; campo.dataset.como = 'camera';
    campo.dispatchEvent(new CustomEvent('input', { bubbles: true })); campo.dispatchEvent(new CustomEvent('change', { bubbles: true }));
  });
  document.addEventListener('input', (ev) => { if (ev.isTrusted && ev.target.dataset && ev.target.dataset.como) ev.target.dataset.como = 'digitada'; });

  return { ler, daFoto, botao, abrirImagem, desenhar, temAoVivo };
})();
window.Leitor = Leitor;
