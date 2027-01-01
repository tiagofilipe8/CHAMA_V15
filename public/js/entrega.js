// ---------------------------------------------------------------
// Entrega no local (23/12/2026): uma janela só, usada nos Pedidos, no chamado, na parada da rota e no quadro de pedidos.
//   Para onde vai o item · fotos e etiqueta de cada unidade (lida pela câmera ou digitada) · quem recebeu (o gerente do local
//   já vem escrito) · rubrica com o dedo. Nada é obrigatório. Se o envio falhar, a janela continua aberta com tudo.
//   O que foi registrado fica na ficha do item (e no pedido): Entrega.cartao() desenha, igual nos dois lugares.
// ---------------------------------------------------------------
const Entrega = (() => {
  const DESTINOS = [['inventario', 'bi-hdd-stack', 'Em uso no local'], ['estoque', 'bi-box-seam', 'Estoque de T.I. do local'], ['nenhum', 'bi-recycle', 'Consumível (só entregar)']];
  const CARGOS = ['Gerente', 'Subgerente', 'Encarregado', 'Caixa', 'Frentista', 'Atendente', 'Administrativo'];
  const fone = (v) => { const d = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11); return d.length < 3 ? d : `(${d.slice(0, 2)}) ${d.length > 10 ? `${d.slice(2, 7)}-${d.slice(7)}` : d.length > 6 ? `${d.slice(2, 6)}-${d.slice(6)}` : d.slice(2)}`; };
  const toque = () => window.matchMedia('(pointer: coarse)').matches;

  // foto do celular (3 a 8 MB) vira JPEG de até 1600 px (uns 300 KB): sobe rápido no sinal do posto
  async function diminuir(arquivo) {
    const c = Leitor.desenhar(await Leitor.abrirImagem(arquivo), 1600);
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    return b && b.size < arquivo.size ? b : (/^image\/(jpeg|png|webp)$/.test(arquivo.type) ? arquivo : b);
  }

  // ---------------- rubrica ----------------
  function Rubrica(canvas, aoMudar) {
    const tracos = []; let atual = null; let larg = 0;
    const cx = canvas.getContext('2d');
    const medir = () => {
      const r = canvas.getBoundingClientRect(); if (!r.width) return;
      const k = window.devicePixelRatio || 1; canvas.width = Math.round(r.width * k); canvas.height = Math.round(r.height * k);
      if (larg && larg !== r.width) { const e = r.width / larg; tracos.forEach((t) => t.forEach((p) => { p.x *= e; p.y *= e; })); } // virou o celular: o traço acompanha
      larg = r.width;
      if (tracos.length) { const c = caixa(); const e = Math.min(1, (r.width - 24) / Math.max(1, c.w), (r.height - 24) / Math.max(1, c.h)); if (c.x < 0 || c.y < 0 || c.x + c.w > r.width || c.y + c.h > r.height) tracos.forEach((t) => t.forEach((p) => { p.x = (p.x - c.x) * e + (r.width - c.w * e) / 2; p.y = (p.y - c.y) * e + (r.height - c.h * e) / 2; })); }
      pintar(cx, k);
    };
    function pintar(c, k, dx = 0, dy = 0) {
      c.setTransform(k, 0, 0, k, -dx * k, -dy * k); c.clearRect(dx, dy, c.canvas.width / k, c.canvas.height / k);
      c.lineWidth = 2.4; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#111827'; c.fillStyle = '#111827';
      tracos.forEach((t) => {
        if (t.length === 1) { c.beginPath(); c.arc(t[0].x, t[0].y, 1.6, 0, 7); c.fill(); return; }
        c.beginPath(); c.moveTo(t[0].x, t[0].y);
        for (let i = 1; i < t.length - 1; i += 1) c.quadraticCurveTo(t[i].x, t[i].y, (t[i].x + t[i + 1].x) / 2, (t[i].y + t[i + 1].y) / 2);
        c.lineTo(t[t.length - 1].x, t[t.length - 1].y); c.stroke();
      });
    }
    const ponto = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); atual = [ponto(e)]; tracos.push(atual); pintar(cx, window.devicePixelRatio || 1); aoMudar(); });
    canvas.addEventListener('pointermove', (e) => { if (!atual) return; (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach((x) => atual.push(ponto(x))); if (!e.getCoalescedEvents || !e.getCoalescedEvents().length) atual.push(ponto(e)); pintar(cx, window.devicePixelRatio || 1); });
    const soltar = () => { atual = null; };
    canvas.addEventListener('pointerup', soltar); canvas.addEventListener('pointercancel', soltar);
    const obs = new ResizeObserver(medir); obs.observe(canvas);
    const caixa = () => { const p = tracos.flat(); const xs = p.map((q) => q.x); const ys = p.map((q) => q.y); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
    return {
      // um toque sem querer não conta como rubrica
      // guardar e pôr de volta: o quadro é redesenhado quando troca o local
      tracos: () => tracos.map((t) => t.map((p) => ({ x: p.x, y: p.y }))),
      por: (l) => { tracos.push(...l); pintar(cx, window.devicePixelRatio || 1); aoMudar(); },
      vazia: () => { if (!tracos.length) return true; const c = caixa(); return c.w + c.h < 14; },
      limpar: () => { tracos.length = 0; pintar(cx, window.devicePixelRatio || 1); aoMudar(); },
      fim: () => obs.disconnect(),
      // PNG só com o traço (sem o papel vazio em volta), em fundo branco
      imagem: () => new Promise((ok) => {
        const b = caixa(); const f = 12; const k = 2; const c = document.createElement('canvas'); c.width = Math.ceil((b.w + f * 2) * k); c.height = Math.ceil((b.h + f * 2) * k);
        const x = c.getContext('2d'); pintar(x, k, b.x - f, b.y - f); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        c.toBlob(ok, 'image/png');
      }),
    };
  }

  // ---------------- quem recebeu e a rubrica (na janela e na Nova entrega) ----------------
  //   p: { sugestoes, ultima }. ligarQuem devolve ler() = { recebeu, assinatura_de, imagem } ou null (já mostrou o erro no campo)
  const horaDe = (u) => (u ? new Date(u.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
  //   p.sugestoes muda na tela: quem vai ficar com o item (Nova entrega) entra na frente das outras. op.titulo: o título da seção
  const sugsHtml = (l, nome) => (l.length > 1 || (l.length && !nome) ? l.map((s, i) => `<button type="button" class="en-chip" data-ux-rotulo="Quem recebeu: ${esc(s.quem)}" data-sug="${i}" aria-pressed="false"><small>${esc(s.quem)}</small>${esc(s.nome)}</button>`).join('') : '');
  function quemHtml(p, id, ini = null, op = {}) {
    const ger = ini || (p.sugestoes[0] && p.sugestoes[0].quem === 'Gerente' ? p.sugestoes[0] : {});
    return `<section class="en-sec" aria-labelledby="${id}-s2"><h6 id="${id}-s2">${op.titulo || 'Quem recebeu'}</h6>
            <div class="en-sug" role="group" aria-label="Preencher com" data-sugs>${sugsHtml(p.sugestoes, ger.nome)}</div>
            <div class="en-quem">
              <div class="en-quem-nome"><label class="form-label" for="${id}-n">Nome</label><input class="form-control" id="${id}-n" data-q="nome" maxlength="120" autocomplete="off" autocapitalize="words" value="${esc(ger.nome || '')}"></div>
              <div><label class="form-label" for="${id}-c">Cargo</label><input class="form-control" id="${id}-c" data-q="cargo" maxlength="80" autocomplete="off" list="${id}-cs" value="${esc(ger.cargo || '')}"><datalist id="${id}-cs">${CARGOS.map((c) => `<option value="${c}">`).join('')}</datalist></div>
              <div><label class="form-label" for="${id}-f">Telefone com DDD</label><input class="form-control" id="${id}-f" data-q="telefone" type="tel" inputmode="tel" autocomplete="off" maxlength="16" placeholder="(31) 99999-8888" value="${esc(fone(ger.telefone))}"></div>
            </div></section>
          <section class="en-sec en-sec-rub" aria-labelledby="${id}-s3"><div class="en-rub-cab"><h6 id="${id}-s3">Assinatura</h6><span class="en-rub-bts"><button type="button" class="btn btn-sm btn-link" data-limpar hidden>Limpar</button>${toque() ? '<button type="button" class="btn btn-sm btn-outline-secondary" data-cheia><i class="bi bi-arrows-fullscreen" aria-hidden="true"></i> Tela cheia</button><button type="button" class="btn btn-primary" data-pronto>Pronto</button>' : ''}</span></div>
            ${p.ultima ? `<button type="button" class="btn btn-outline-primary btn-sm en-mesma" data-ux-rotulo="Usar a assinatura de antes" data-mesma aria-pressed="false"><i class="bi bi-vector-pen" aria-hidden="true"></i> <span>Usar a assinatura de ${esc(p.ultima.nome)}, das ${horaDe(p.ultima)}</span></button>` : ''}
            <div class="en-papel" data-papel><canvas aria-label="Espaço para assinar com o dedo ou o mouse"></canvas><span class="en-papel-dica" data-dica-papel>Assine aqui com o ${toque() ? 'dedo' : 'mouse'}</span></div>
            <img class="en-rubrica d-none" data-img alt="Assinatura de quem recebeu"></section>`;
  }
  function ligarQuem(raiz, p, aoMexer) {
    const $ = (s) => raiz.querySelector(s); const $$ = (s) => [...raiz.querySelectorAll(s)];
    const campo = (k) => $(`[data-q="${k}"]`); let mesma = false; const hora = horaDe(p.ultima);
    const atualizarPapel = () => { const v = rub.vazia(); $('[data-limpar]').hidden = v || mesma; $('[data-dica-papel]').hidden = !v; if (!v) aoMexer(); };
    const rub = Rubrica($('.en-papel canvas'), () => setTimeout(atualizarPapel));
    $('.en-papel canvas').addEventListener('pointerup', atualizarPapel);
    $('[data-limpar]').addEventListener('click', () => rub.limpar());
    // celular: a pessoa assina na tela inteira; "Pronto" (ou o Voltar do teclado) devolve o tamanho normal
    const cheia = (on) => { $('.en-sec-rub').classList.toggle('en-cheia', on); document.documentElement.classList.toggle('en-assinando', on); };
    $('[data-cheia]')?.addEventListener('click', () => { if (mesma) usarMesma(false); cheia(true); });
    $('[data-pronto]')?.addEventListener('click', () => cheia(false));
    raiz.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('.en-cheia')) { e.stopPropagation(); cheia(false); } });
    const ligarSugs = () => $$('[data-sug]').forEach((b) => b.addEventListener('click', () => { if (mesma) usarMesma(false); quem(p.sugestoes[Number(b.dataset.sug)]); aoMexer(); }));
    const marcarSug = () => $$('[data-sug]').forEach((b) => b.setAttribute('aria-pressed', String(p.sugestoes[Number(b.dataset.sug)].nome.toLowerCase() === campo('nome').value.trim().toLowerCase())));
    const quem = (s) => { campo('nome').value = s.nome || ''; campo('cargo').value = s.cargo || ''; campo('telefone').value = fone(s.telefone); $$('.campo-erro').forEach((x) => x.remove()); $$('.is-invalid').forEach((x) => x.classList.remove('is-invalid')); marcarSug(); };
    const usarMesma = (on) => {
      mesma = on; const b = $('[data-mesma]'); if (!b) return;
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on);
      b.querySelector('span').textContent = on ? `Assinatura de ${p.ultima.nome}, das ${hora}. Tocar para assinar de novo` : `Usar a assinatura de ${p.ultima.nome}, das ${hora}`;
      $('[data-papel]').classList.toggle('d-none', on); const img = $('[data-img]'); img.classList.toggle('d-none', !on);
      if (on) { img.src = urlRubrica(p.ultima.id); quem(p.ultima); }
      atualizarPapel();
    };
    ligarSugs();
    $('[data-mesma]')?.addEventListener('click', () => usarMesma(!mesma));
    campo('nome').addEventListener('input', () => { aoMexer(); if (mesma) usarMesma(false); marcarSug(); });
    campo('telefone').addEventListener('input', (e) => { const c = e.target; if (c.selectionStart === c.value.length) c.value = fone(c.value); });
    campo('telefone').addEventListener('blur', (e) => { e.target.value = fone(e.target.value); });
    marcarSug();
    return {
      // quem vai ficar com o item: entra na frente das sugestões (null tira)
      sugerir(s) {
        const k = (n) => String(n || '').trim().toLowerCase(); p.sugestoes = p.sugestoes.filter((x) => !x.fica);
        if (s && s.nome) { const ja = p.sugestoes.find((x) => k(x.nome) === k(s.nome)) || {}; p.sugestoes = [{ quem: 'Vai ficar com o item', nome: s.nome, cargo: s.cargo || ja.cargo || null, telefone: s.telefone || ja.telefone || null, fica: true }, ...p.sugestoes.filter((x) => x !== ja)]; }
        $('[data-sugs]').innerHTML = sugsHtml(p.sugestoes, campo('nome').value.trim()); ligarSugs(); marcarSug();
      },
      preencher: (s) => quem(s || {}),
      campo, usarMesma, ehMesma: () => mesma, tracos: () => (mesma ? [] : rub.tracos()), porTracos: (l) => rub.por(l), fim: () => { rub.fim(); document.documentElement.classList.remove('en-assinando'); },
      valores: () => ({ nome: campo('nome').value.trim(), cargo: campo('cargo').value.trim(), telefone: campo('telefone').value.replace(/\D/g, '') }),
      ler() {
        const recebeu = this.valores(); const tem = !mesma && !rub.vazia();
        if (recebeu.telefone && !/^\d{10,11}$/.test(recebeu.telefone)) { erroCampo(campo('telefone'), 'Escreva o DDD e o número.'); return null; }
        return { recebeu, assinatura_de: mesma ? p.ultima.id : undefined, imagem: tem ? () => rub.imagem() : null };
      },
    };
  }

  // ---------------- fotos (na janela e na Nova entrega) ----------------
  const botoesFoto = () => `<div class="en-fotos"><div class="en-minis" data-minis></div>
          <button type="button" class="en-add" data-foto><i class="bi bi-camera" aria-hidden="true"></i><span>${toque() ? 'Tirar foto' : 'Pôr fotos'}</span></button>
          ${toque() ? '<button type="button" class="en-add en-add-2" data-galeria><i class="bi bi-images" aria-hidden="true"></i><span>Da galeria</span></button>' : ''}</div>`;
  //   lista: as fotos do item ([{ blob, src, nome }]); total(): quantas a entrega já tem
  function ligarFotos(b, lista, { total, aoMexer, dentroDe }) {
    const minis = b.querySelector('[data-minis]');
    const desenhar = () => { minis.innerHTML = Galeria.miniaturas(lista, { remover: true, rotulo: 'Fotos da entrega' }); Galeria.ligar(minis, lista, { dentroDe, aoTirar: (i) => { URL.revokeObjectURL(lista[i].src); lista.splice(i, 1); desenhar(); } }); };
    const pegar = (camera) => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.hidden = true; i.className = 'en-arquivo';
      if (camera) i.setAttribute('capture', 'environment'); else i.multiple = true;
      i.addEventListener('change', async () => {
        const arquivos = [...i.files]; i.remove(); const bt = b.querySelector('[data-foto]'); bt.disabled = true;
        for (const f of arquivos) {
          if (total() >= 40) { toast('No máximo 40 fotos por entrega.', 'warning'); break; }
          try { const blob = await diminuir(f); lista.push({ blob, src: URL.createObjectURL(blob), nome: `Foto ${lista.length + 1}` }); aoMexer(); desenhar(); } catch (e) { showError(e); }
        }
        bt.disabled = false;
      });
      i.addEventListener('cancel', () => i.remove());
      document.body.appendChild(i); i.click();
    };
    b.querySelector('[data-foto]').addEventListener('click', () => pegar(toque()));
    b.querySelector('[data-galeria]')?.addEventListener('click', () => pegar(false));
    desenhar();
  }
  const extFoto = (f) => `foto.${/png/.test(f.blob.type) ? 'png' : /webp/.test(f.blob.type) ? 'webp' : 'jpg'}`;

  // ---------------- etiqueta e fotos de cada unidade (na janela e na Nova entrega) ----------------
  //   unidades: [{ etiqueta, modelo }] como o pedido conhece. valores: o que já foi preenchido ([{ etiqueta, como, modelo }]), para redesenhar
  //   nome: (28/12/2026) o nome do item, para corrigir na hora (só na Nova entrega). undefined = sem o campo
  const campoNome = (id, nome) => `<div class="en-nome"><label class="form-label" for="${id}-n">Nome do item</label><input class="form-control" id="${id}-n" data-nome maxlength="160" autocomplete="off" placeholder="Ex.: Monitor" value="${esc(nome || '')}"></div>`;
  const campoModelo = (id, modelo) => `<div class="en-mod"><label class="form-label" for="${id}">Modelo</label><input class="form-control inv-upper" id="${id}" data-mod maxlength="120" autocomplete="off" autocapitalize="characters" placeholder="Ex.: 24MK430H" value="${esc(modelo || '')}"></div>`;
  const campoEtiqueta = (id, { valor = '', camera = false, dica = 'Leia ou digite o número', nota = '' } = {}) => `<div class="en-etq"><label class="form-label" for="${id}">Etiqueta da ORCIM</label>
          <div class="input-group"><input class="form-control inv-etq inv-upper" id="${id}" data-etq maxlength="60" autocomplete="off" autocapitalize="characters" placeholder="${dica}" value="${esc(valor)}"${camera ? ' data-como="camera"' : ''}>${Leitor.botao('[data-etq]')}</div>
          <small class="en-etq-nota" data-nota aria-live="polite">${nota}</small></div>`;
  const unidadesHtml = (unidades, id, { porUnidade, valores = [], nome }) => `${nome !== undefined && unidades.length > 1 ? `<div class="en-campos">${campoNome(id, nome)}</div>` : ''}${unidades.map((u, i) => { const v = valores[i] || {}; return `<div class="en-un" data-u="${i}" data-ler-caixa>
        ${unidades.length > 1 ? `<div class="en-un-tit">Unidade ${i + 1} de ${unidades.length}</div>` : ''}
        <div class="en-campos">${porUnidade ? campoEtiqueta(`${id}-e${i}`, { valor: v.etiqueta, camera: v.como === 'camera', dica: u.etiqueta ? 'Leia para conferir' : undefined, nota: u.etiqueta ? `A deste item é a <b>${esc(u.etiqueta)}</b>.` : '' }) : ''}
          ${nome !== undefined && unidades.length === 1 ? campoNome(id, nome) : ''}${campoModelo(`${id}-m${i}`, v.modelo || u.modelo)}</div>
        ${botoesFoto()}
      </div>`; }).join('')}`;
  // a etiqueta que o inventário já conhece (null = nova). Quem não pode procurar só não vê o aviso
  async function acharEtiqueta(tag, local) {
    try { return (await API.get(`/entregas/procurar?q=${encodeURIComponent(tag)}${local ? `&location_id=${local}` : ''}`)).find((a) => a.exata) || null; } catch { return undefined; }
  }
  //   fotos: uma lista por unidade
  //   local(): onde é a entrega, para procurar a etiqueta. aoAchar(item do inventário): a etiqueta é de um item que já existe
  function ligarUnidades(raiz, unidades, fotos, { total, aoMexer, dentroDe, local = () => '', aoAchar = () => {} }) {
    const etqs = unidades.map((u) => u.etiqueta).filter(Boolean).map((x) => x.toUpperCase());
    // confere na hora com a etiqueta do item
    const conferir = (b) => {
      const i = b.querySelector('[data-etq]'); const v = i.value.trim().toUpperCase(); const n = b.querySelector('[data-nota]'); const minha = unidades[Number(b.dataset.u)].etiqueta;
      n.className = 'en-etq-nota';
      if (!v) n.innerHTML = minha ? `A deste item é a <b>${esc(minha)}</b>.` : '';
      else if (etqs.includes(v)) { n.classList.add('ok'); n.innerHTML = '<i class="bi bi-check-circle-fill" aria-hidden="true"></i> Confere com o item do pedido.'; }
      else if (etqs.length && etqs.length === unidades.length) { n.classList.add('nao'); n.innerHTML = `<i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> O item deste pedido tem a etiqueta <b>${esc(etqs.join(', '))}</b>. Confira se pegou o item certo.`; }
      else { if (i.dataset.como === 'camera') { n.classList.add('ok'); n.innerHTML = '<i class="bi bi-check-circle-fill" aria-hidden="true"></i> Lida pela câmera.'; } else n.innerHTML = ''; procurar(b, i, n, v); }
    };
    // a etiqueta já está em algum item? Do Estoque da ORCIM: é ele que sai, e o nome e o modelo se preenchem
    const espera = new WeakMap();
    function procurar(b, i, n, v) {
      clearTimeout(espera.get(b)); if (v.length < 2) return;
      espera.set(b, setTimeout(async () => {
        const a = await acharEtiqueta(v, local()); if (a === undefined || !b.isConnected || i.value.trim().toUpperCase() !== v) return;
        const mod = b.querySelector('[data-mod]'); if (mod.dataset.auto && mod.value === mod.dataset.auto) { mod.value = ''; delete mod.dataset.auto; }
        const lida = i.dataset.como === 'camera' ? 'Lida pela câmera. ' : '';
        if (!a) { n.className = 'en-etq-nota ok'; n.innerHTML = `<i class="bi bi-check-circle-fill" aria-hidden="true"></i> ${lida}Etiqueta nova: vai para a ficha deste item.`; return; }
        if (!a.aviso && a.onde === 'Estoque da ORCIM') {
          n.className = 'en-etq-nota ok'; n.innerHTML = `<i class="bi bi-check-circle-fill" aria-hidden="true"></i> ${lida}É <b>${esc(a.nome)}</b>, do Estoque da ORCIM. É ele que sai de lá.`;
          if (a.modelo && !mod.value.trim()) { mod.value = a.modelo; mod.dataset.auto = a.modelo; } aoAchar(a); aoMexer(); return;
        }
        n.className = 'en-etq-nota nao'; n.innerHTML = `<i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> Esta etiqueta já é de <b>${esc(a.nome)}</b> (${esc(a.onde || 'inventário')}). Confira o número.`;
      }, i.dataset.como === 'camera' ? 0 : 400));
    }
    // o modelo da primeira unidade serve para as outras, até alguém escrever um diferente
    const mods = [...raiz.querySelectorAll('.en-un [data-mod]')]; let doPrimeiro = mods.length ? mods[0].value : '';
    mods.forEach((x, k) => x.addEventListener('input', () => { delete x.dataset.auto; if (!k) { mods.slice(1).forEach((y) => { if (!y.value.trim() || y.value === doPrimeiro) y.value = x.value; }); doPrimeiro = x.value; } aoMexer(); }));
    raiz.querySelectorAll('.en-un').forEach((b) => {
      const e = b.querySelector('[data-etq]'); if (e && e.value) conferir(b);
      e?.addEventListener('input', () => { limparErroCampo(e); conferir(b); aoMexer(); });
      ligarFotos(b, fotos[Number(b.dataset.u)], { total, aoMexer, dentroDe });
    });
  }
  const lerUnidades = (raiz) => [...raiz.querySelectorAll('.en-un')].map((b) => { const e = b.querySelector('[data-etq]'); const m = b.querySelector('[data-mod]'); return { etiqueta: e ? e.value.trim().toUpperCase() : '', como: e && e.dataset.como === 'camera' ? 'camera' : 'digitada', modelo: m ? m.value.trim().toUpperCase() : '' }; });

  // ---------------- a janela ----------------
  //   op: { ticketId, mid, depois (true = o item já foi entregue: só junta o comprovante) }. Devolve true quando registrou
  async function abrir({ ticketId, mid, depois = false }) {
    const url = `/tickets/${ticketId}/materials/${mid}`;
    const p = await API.get(`${url}/entrega/preparo`);
    const comDestino = !depois && p.inventario && !p.para_pessoa;
    const id = `en${Date.now().toString(36)}`;
    return new Promise((resolve) => {
      const m = document.createElement('div');
      m.className = 'modal fade en-modal'; m.setAttribute('aria-labelledby', `${id}-t`);
      m.innerHTML = `<div class="modal-dialog modal-dialog-scrollable modal-fullscreen-sm-down"><form class="modal-content" novalidate autocomplete="off">
        <div class="modal-header"><h5 class="modal-title" id="${id}-t">${depois ? 'Comprovante da entrega' : 'Entregar no local'}</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
        <div class="modal-body">
          <div class="en-item"><b>${p.item.quantity} ${esc(p.item.unit)} · ${esc(p.item.nome)}</b>${p.item.detalhe ? ` <small>(${esc(p.item.detalhe)})</small>` : ''}
            <small class="en-item-onde"><i class="bi bi-geo-alt" aria-hidden="true"></i> ${esc(p.local ? p.local.name : 'Local do pedido')}${p.para_pessoa ? ` · para ${esc(p.para_pessoa)}` : ''}${p.sai_da_orcim ? ' · sai do Estoque da ORCIM' : ''}</small></div>
          ${comDestino ? `<fieldset class="en-sec"><legend>Para onde vai</legend><div class="en-destinos">${DESTINOS.map(([v, ic, n]) => `<label class="en-destino"><input type="radio" name="${id}-d" value="${v}" ${v === p.destino ? 'checked' : ''}><span><i class="bi ${ic}" aria-hidden="true"></i> ${n}</span></label>`).join('')}</div></fieldset>` : ''}
          <section class="en-sec" aria-labelledby="${id}-s1"><h6 id="${id}-s1">${p.por_unidade ? 'Etiqueta, modelo e fotos' : 'Modelo e fotos'}</h6><div class="en-uns">${unidadesHtml(p.unidades, id, { porUnidade: p.por_unidade })}</div></section>
          ${quemHtml(p, id)}
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button><button type="submit" class="btn btn-primary" data-ok><i class="bi bi-check2-circle" aria-hidden="true"></i> ${depois ? 'Salvar comprovante' : 'Confirmar entrega'}</button></div>
      </form></div>`;
      document.body.appendChild(m);
      const $ = (s, r = m) => r.querySelector(s); const $$ = (s, r = m) => [...r.querySelectorAll(s)];
      const bm = new bootstrap.Modal(m, { backdrop: 'static' });
      const fotos = p.unidades.map(() => []); // [{ blob, src, nome }] de cada unidade
      let feito = false; let enviando = false; let sairMesmo = false; let mexeu = false; const mexer = () => { mexeu = true; };
      const quem = ligarQuem(m, p, mexer);

      ligarUnidades(m, p.unidades, fotos, { total: () => fotos.flat().length, aoMexer: mexer, dentroDe: m, local: () => (p.local && p.local.id) || '' });
      // consumível não tem etiqueta nem ficha
      const trocouDestino = () => { const d = $(`[name="${id}-d"]:checked`); const semFicha = !!d && d.value === 'nenhum'; $$('.en-campos').forEach((x) => x.classList.toggle('d-none', semFicha)); };
      $$(`[name="${id}-d"]`).forEach((r) => r.addEventListener('change', trocouDestino)); trocouDestino();

      $('form').addEventListener('submit', async (ev) => {
        ev.preventDefault(); if (enviando) return;
        const destino = ($(`[name="${id}-d"]:checked`) || {}).value || p.destino;
        const assinou = quem.ler(); if (!assinou) return;
        const { recebeu } = assinou;
        const unidades = lerUnidades(m).map((u) => (destino === 'nenhum' ? { etiqueta: '', como: 'digitada', modelo: '' } : u));
        if (depois && !fotos.flat().length && !unidades.some((x) => x.etiqueta || x.modelo) && !recebeu.nome && !assinou.imagem) { toast('Ponha uma foto, a etiqueta, o modelo, quem recebeu ou a assinatura.', 'warning'); return; }
        const fd = new FormData();
        fd.append('dados', JSON.stringify({ destino, unidades, recebeu, assinatura_de: assinou.assinatura_de }));
        fotos.forEach((l, i) => l.forEach((f) => fd.append(`foto_${i}`, f.blob, extFoto(f))));
        if (assinou.imagem) fd.append('assinatura', await assinou.imagem(), 'rubrica.png');
        const ok = $('[data-ok]'); const era = ok.innerHTML; enviando = true; ok.disabled = true; ok.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Enviando…';
        try {
          await API.post(`${url}/${depois ? 'comprovante' : 'entregar'}`, fd, true);
          feito = true; enviando = false; toast(depois ? `${p.item.nome}: comprovante salvo.` : `${p.item.nome}: entregue e registrado.`, 'success'); bm.hide();
        } catch (e) {
          // a janela fica aberta, com as fotos e a rubrica
          enviando = false; ok.disabled = false; ok.innerHTML = era;
          const d = e.data || {}; const alvo = d.campo === 'etiqueta' ? $$('[data-etq]').find((x) => x.value.trim().toUpperCase() === d.etiqueta) : d.campo ? quem.campo(d.campo) : null;
          if (d.campo === 'assinatura' && quem.ehMesma()) quem.usarMesma(false);
          if (alvo) erroCampo(alvo, e.message); else showError(e);
        }
      });

      m.addEventListener('hide.bs.modal', (ev) => {
        if (ev.target !== m || feito || sairMesmo) return;
        if (enviando) { ev.preventDefault(); return; }
        if (!mexeu) return;
        ev.preventDefault();
        confirmDialog({ title: 'Sair sem registrar?', body: 'As fotos, a etiqueta e a assinatura desta entrega vão ser perdidas.', confirmText: 'Sair sem registrar', danger: true }).then((s) => { if (s) { sairMesmo = true; bm.hide(); } });
      });
      m.addEventListener('hidden.bs.modal', (ev) => { if (ev.target !== m) return; quem.fim(); fotos.flat().forEach((f) => URL.revokeObjectURL(f.src)); m.remove(); if (document.querySelector('.modal.show')) document.body.classList.add('modal-open'); resolve(feito); });
      bm.show();
    });
  }

  // ---------------- mostrar o que foi registrado ----------------
  const comToken = (u) => `${u}?token=${encodeURIComponent(API.token || '')}`;
  // o código curto (o começo do código completo): o que se confere no papel e no celular
  const codigo = (h) => (h ? `${h.slice(0, 4)}-${h.slice(4, 8)}`.toUpperCase() : '');
  const veEntregas = () => ['admin', 'moderator', 'technician'].includes((API.user || {}).role) || Roles.isManager(API.user || {});
  const urlRubrica = (id) => comToken(`/api/entregas/${id}/rubrica`);
  const fotosDe = (e) => [...e.fotos_item.map((f, i) => ({ src: comToken(`/api/inventory/assets/${f.asset_id}/photos/${f.id}/file`), nome: `Foto da entrega ${i + 1}` })), ...e.fotos_chamado.map((f, i) => ({ src: comToken(`/api/tickets/${f.ticket_id}/attachments/${f.id}/file`), nome: `Foto da entrega ${i + 1}` }))];
  // com quem ficou: "Setor · Pessoa" ('' = com o local). Os itens da entrega costumam ficar todos com o mesmo
  const ficou = (i) => [i.setor, i.pessoa].filter(Boolean).join(' · ');
  const diferentes = (l) => [...new Set(l.filter(Boolean))];
  //   op.pedido: false no próprio pedido (não repete o link para ele)
  function cartao(e, { pedido = true } = {}) {
    const etq = e.itens.filter((i) => i.etiqueta); const mods = diferentes(e.itens.map((i) => i.modelo)); const com = diferentes(e.itens.map(ficou)); const f = fotosDe(e); const tel = e.recebeu_telefone;
    const lin = (r, v) => (v ? `<div><dt>${r}</dt><dd>${v}</dd></div>` : '');
    return `<div class="en-cartao">
      <dl class="en-dados">
        ${lin('Entregue em', `${esc(fmt.dateTime(e.quando))}${e.entregue_por ? ` por ${esc(e.entregue_por)}` : ''}`)}
        ${lin('Local', esc(e.local || ''))}
        ${e.hash ? lin('Código da entrega', veEntregas() ? `<a class="en-num" href="#/entregas/${e.id}">${codigo(e.hash)}</a>` : `<span class="en-num">${codigo(e.hash)}</span>`) : ''}
        ${pedido && e.ticket_id ? lin('Pedido', `<a href="#/tickets/${e.ticket_id}">${ingresso(e.ticket_id)}</a>`) : ''}
        ${etq.length ? lin(etq.length > 1 ? 'Etiquetas' : 'Etiqueta', etq.map((i) => `<b class="en-num">${esc(i.etiqueta)}</b> <small>${i.como === 'camera' ? 'lida pela câmera' : 'digitada'}</small>`).join('<br>')) : ''}
        ${mods.length ? lin(mods.length > 1 ? 'Modelos' : 'Modelo', mods.map(esc).join('<br>')) : ''}${com.length ? lin('Ficou com', com.map(esc).join('<br>')) : ''}
        ${e.recebeu_nome ? lin('Recebido por', `<b>${esc(e.recebeu_nome)}</b>${e.recebeu_cargo ? `, ${esc(e.recebeu_cargo)}` : ''}${tel ? `<br>${tel.length === 11 ? `<a href="${esc(linkWhatsapp(tel))}" target="_blank" rel="noopener"><i class="bi bi-whatsapp" aria-hidden="true"></i> ${esc(fone(tel))}</a>` : esc(fone(tel))}` : ''}`) : ''}
      </dl>
      ${e.tem_rubrica ? `<figure class="en-rub-fig"><img class="en-rubrica" src="${urlRubrica(e.id)}" alt="Assinatura de ${esc(e.recebeu_nome || 'quem recebeu')}" loading="lazy"><figcaption>Assinatura</figcaption></figure>` : e.rubrica_oculta ? '<p class="en-nota"><i class="bi bi-vector-pen" aria-hidden="true"></i> Assinado por quem recebeu.</p>' : ''}
      ${f.length ? Galeria.miniaturas(f, { rotulo: 'Fotos da entrega' }) : ''}
    </div>`;
  }
  // clicar numa foto do cartão abre grande (vale para todo cartão, em qualquer tela)
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('.en-cartao [data-gal]'); if (!b) return;
    const lista = [...b.closest('.en-cartao').querySelectorAll('[data-gal]')].map((x) => ({ src: x.querySelector('img').src, nome: x.title }));
    Galeria.abrir(lista, Number(b.dataset.gal), { dentroDe: b.closest('.modal') || document.body });
  });

  async function ver(ticketId, mid) {
    const e = await API.get(`/tickets/${ticketId}/materials/${mid}/entrega`);
    const m = document.createElement('div'); m.className = 'modal fade en-modal'; m.setAttribute('aria-label', 'Comprovante da entrega');
    m.innerHTML = `<div class="modal-dialog modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h5 class="modal-title">Comprovante da entrega</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body"><div class="en-item">${(e.lista && e.lista.length ? e.lista : [{ nome: e.item_nome, qtd: e.quantity }]).map((i) => `<b class="d-block">${i.qtd} ${esc(i.un || 'un')} · ${esc(i.nome)}</b>`).join('')}</div>${cartao(e, { pedido: false })}</div></div></div>`;
    document.body.appendChild(m); const bm = new bootstrap.Modal(m); m.addEventListener('hidden.bs.modal', () => m.remove()); bm.show();
  }
  // no item do pedido já entregue: ver o comprovante ou, para quem entrega, juntar um
  const podeJuntar = () => Roles.can(API.user || {}, 'inventory.manage');
  const SELO = '<span class="tg tg-green en-selo"><i class="bi bi-vector-pen" aria-hidden="true"></i> Entregue e assinado</span>';
  const botaoDoItem = (m, ticketId) => (m.status !== 'entregue' ? '' : m.entrega_id ? `${m.entrega_assinada ? SELO : ''}<button type="button" class="btn btn-sm btn-link en-ver" data-entrega-ver="${m.id}" data-t="${ticketId}"><i class="bi bi-receipt" aria-hidden="true"></i> Ver a entrega</button>`
    : podeJuntar() ? `<button type="button" class="btn btn-sm btn-link en-ver" data-entrega-juntar="${m.id}" data-t="${ticketId}"><i class="bi bi-camera" aria-hidden="true"></i> Juntar fotos e assinatura</button>` : '');
  // ---------------- no chamado (24/12/2026): o que foi entregue, quem recebeu e se assinou ----------------
  const SEM_ASSINATURA = '<span class="tg tg-gray">Entregue, sem assinatura</span>';
  const valendo = (t) => (t.entregas || []).filter((e) => !e.anulada_em);
  // ao lado da situação: só quando não falta mais nada do pedido
  function seloDoChamado(t) {
    const v = valendo(t); const ms = (t.materials || []).filter((m) => m.status !== 'cancelado'); if (!v.length || ms.some((m) => m.status !== 'entregue')) return '';
    return (ms.length ? ms.every((m) => m.entrega_assinada) : v.some((e) => e.assinada)) ? SELO : '';
  }
  function cartaoDoChamado(t) {
    if (!(t.entregas || []).length) return '';
    const um = (e) => {
      const quem = [e.recebeu_nome ? `Recebido por <b>${esc(e.recebeu_nome)}</b>${e.recebeu_cargo ? ` (${esc(e.recebeu_cargo)})` : ''}` : '', e.local ? `em ${esc(e.local)}` : ''].filter(Boolean).join(' ');
      // unidades do mesmo item numa linha só (no comprovante cada uma tem a sua etiqueta)
      const juntos = new Map(); e.itens.forEach((i) => { const k = [i.nome, i.un, i.modelo, ficou(i)].join('|'); const j = juntos.get(k); if (j) { j.qtd += Number(i.qtd) || 1; if (i.etiqueta) j.etqs.push(i.etiqueta); } else juntos.set(k, { ...i, qtd: Number(i.qtd) || 1, etqs: i.etiqueta ? [i.etiqueta] : [] }); });
      const det = (i) => [i.modelo ? esc(i.modelo) : '', i.etqs.length ? `etiqueta${i.etqs.length > 1 ? 's' : ''} <span class="en-num">${i.etqs.map(esc).join(', ')}</span>` : '', ficou(i) ? `ficou com ${esc(ficou(i))}` : ''].filter(Boolean).join(' · ');
      const itens = juntos.size ? [...juntos.values()].map((i) => `<li>${i.qtd} ${esc(i.un || 'un')} · ${esc(i.nome)}${det(i) ? `<small>${det(i)}</small>` : ''}</li>`).join('') : '<li class="vazio">Sem item escrito</li>';
      return `<li class="en-ch-it ${e.anulada_em ? 'anulada' : ''}">
        <div class="en-ch-cab">${e.anulada_em ? '<span class="tg tg-red">Entrega anulada</span>' : e.assinada ? SELO : SEM_ASSINATURA}<span>${esc(fmt.dateTime(e.quando))}</span></div>
        <ul class="en-ch-itens">${itens}</ul>
        ${quem ? `<div class="en-ch-quem">${quem}</div>` : ''}
        <div class="en-ch-pe"><span>${[e.entregue_por ? `Entregue por ${esc(e.entregue_por)}` : '', e.fotos ? `${e.fotos} foto${e.fotos > 1 ? 's' : ''}` : '', e.hash ? `código <span class="en-num">${codigo(e.hash)}</span>` : ''].filter(Boolean).join(' · ')}</span>${veEntregas() ? `<a class="btn btn-sm btn-outline-secondary" href="#/entregas/${e.id}"><i class="bi bi-receipt" aria-hidden="true"></i> Ver o comprovante</a>` : ''}</div>
      </li>`;
    };
    return `<section class="card panel-card mb-3 en-ch" aria-labelledby="en-ch-t"><div class="card-header"><span id="en-ch-t"><i class="bi bi-clipboard-check me-1" aria-hidden="true"></i> ${t.entregas.length > 1 ? `Entregas (${t.entregas.length})` : 'Entrega'}</span></div><ul class="en-ch-lista">${t.entregas.map(um).join('')}</ul></section>`;
  }

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-entrega-ver], [data-entrega-juntar]'); if (!b) return;
    ev.preventDefault(); b.disabled = true;
    try {
      if (b.dataset.entregaVer) await ver(b.dataset.t, b.dataset.entregaVer);
      else if (await abrir({ ticketId: b.dataset.t, mid: b.dataset.entregaJuntar, depois: true })) { b.innerHTML = '<i class="bi bi-receipt" aria-hidden="true"></i> Ver a entrega'; b.dataset.entregaVer = b.dataset.entregaJuntar; delete b.dataset.entregaJuntar; }
    } catch (e) { showError(e); } finally { b.disabled = false; }
  });

  return { abrir, ver, cartao, botaoDoItem, codigo, comToken, urlRubrica, quemHtml, ligarQuem, botoesFoto, ligarFotos, unidadesHtml, ligarUnidades, lerUnidades, campoEtiqueta, campoModelo, campoNome, acharEtiqueta, ficou, seloDoChamado, cartaoDoChamado, extFoto, toque, fone, veEntregas };
})();
window.Entrega = Entrega;
