// ---------------------------------------------------------------
// Mapa de calor (16/12/2026): o desenho (uma cor só, do claro ao escuro) e o mapa em cima da própria tela aberta.
//   Botão do alto (o fogo, ao lado do "?"), só para a equipe da ORCIM: liga e desliga o calor desta tela, com a largura e o
//   zoom da janela de quem está vendo (em 80% a janela "fica" mais larga, e cada largura tem o seu mapa). Não deixa clicar no calor.
// ---------------------------------------------------------------
const UxCalor = (() => {
  // uma cor só (laranja-avermelhado): do claro e transparente (poucos cliques) ao escuro e forte (muitos)
  function desenhar(canvas, pontos, raio) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!pontos.length) return;
    const max = Math.max(...pontos.map((p) => p.n));
    pontos.forEach((p) => {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, raio);
      g.addColorStop(0, `rgba(0,0,0,${Math.min(1, 0.18 + 0.82 * (p.n / max))})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(p.x - raio, p.y - raio, raio * 2, raio * 2);
    });
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height); const d = img.data;
    const de = [253, 208, 162]; const meio = [241, 105, 19]; const ate = [166, 54, 3];
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]; if (!a) continue;
      const t = a / 255; const [c1, c2, u] = t < 0.5 ? [de, meio, t * 2] : [meio, ate, (t - 0.5) * 2];
      d[i] = c1[0] + (c2[0] - c1[0]) * u; d[i + 1] = c1[1] + (c2[1] - c1[1]) * u; d[i + 2] = c1[2] + (c2[2] - c1[2]) * u;
      d[i + 3] = Math.min(235, 60 + a * 0.85);
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---- o mapa em cima da tela aberta ----
  let aberto = false; let dias = 30; let quem = ''; let soMortos = false; let ultimo = null; let espera = null;
  let cvTela = null; let cvFixo = null; let caixa = null;
  const equipe = () => ['admin', 'moderator', 'technician'].includes((typeof API !== 'undefined' && API && API.user && API.user.role) || '');
  const botao = () => document.getElementById('btn-calor');
  const num = (n) => Number(n || 0).toLocaleString('pt-BR');
  function pintarBotao() { const b = botao(); if (!b) return; b.classList.toggle('on', aberto); b.setAttribute('aria-pressed', String(aberto)); }
  function limpar() { [cvTela, cvFixo, caixa].forEach((e) => e && e.remove()); cvTela = null; cvFixo = null; caixa = null; }
  async function carregar() {
    if (!aberto) return;
    const r = UxColeta.rotaDe();
    const disp = innerWidth < 768 ? 'celular' : 'computador';
    const vw = innerWidth;
    let m;
    try { m = await API.get(`/ux/mapa?rota=${encodeURIComponent(r.rota)}&dispositivo=${disp}&vw=${vw}&exato=1&dias=${dias}${quem ? `&perfil=${quem}` : ''}`); } catch (e) { showError(e); fechar(); return; }
    if (m && !m.pontos) m.pontos = [];
    if (!aberto) return;
    ultimo = m; desenharTudo();
  }
  function desenharTudo() {
    const m = ultimo; if (!m) return;
    limpar();
    const de = document.documentElement; const W = Math.max(de.scrollWidth, innerWidth); const H = Math.max(de.scrollHeight, innerHeight);
    const pts = m.pontos.filter((p) => !soMortos || p.mortos);
    cvTela = document.createElement('canvas'); cvTela.className = 'ux-calor-pagina'; cvTela.width = W; cvTela.height = H; cvTela.setAttribute('aria-hidden', 'true');
    cvFixo = document.createElement('canvas'); cvFixo.className = 'ux-calor-fixo'; cvFixo.width = innerWidth; cvFixo.height = innerHeight; cvFixo.setAttribute('aria-hidden', 'true');
    document.body.append(cvTela, cvFixo);
    const raio = innerWidth < 768 ? 20 : 26;
    desenhar(cvTela, pts.filter((p) => p.camada === 'tela').map((p) => ({ ...p, x: (p.x / 1000) * innerWidth })), raio);
    desenhar(cvFixo, pts.filter((p) => p.camada === 'fixo').map((p) => ({ ...p, x: (p.x / 1000) * innerWidth })), raio);
    const zoomTxt = m.zoom ? ` (${Math.round(m.zoom * 100)}%)` : '';
    const nome = window.pageTitleFromPath ? pageTitleFromPath(location.hash.replace(/\/\d+(?=\/|$|\?)/g, '/1')) : '';
    caixa = document.createElement('div'); caixa.className = 'ux-calor-caixa'; caixa.setAttribute('role', 'region'); caixa.setAttribute('aria-label', 'Mapa de calor desta tela');
    caixa.innerHTML = `<div class="ux-calor-tit"><i class="bi bi-fire" aria-hidden="true"></i> Mapa de calor<span>${esc(nome)}</span>
        <button type="button" class="ux-calor-x" aria-label="Fechar o mapa de calor" title="Fechar (Esc)"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div>
      <div class="ux-calor-info">${m.cliques ? `<b>${num(m.cliques)}</b> clique${m.cliques > 1 ? 's' : ''}${m.mortos ? ` · ${num(m.mortos)} sem efeito` : ''}` : 'Ainda não há cliques nesta tela com a largura da sua janela.'}
        <small>janela de ${m.vw} px${zoomTxt} · ${m.dispositivo || (innerWidth < 768 ? 'celular' : 'computador')}${m.em_janelas ? ` · ${num(m.em_janelas)} em pop-ups (fora do mapa)` : ''}</small></div>
      <div class="ux-calor-ctl">
        <select class="form-select form-select-sm" aria-label="Período">${[[7, '7 dias'], [30, '30 dias'], [90, '90 dias'], ['tudo', 'Tudo']].map(([v, t]) => `<option value="${v}" ${String(v) === String(dias) ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <select class="form-select form-select-sm ux-calor-quem" aria-label="De quem são os cliques">${[['', 'Todos'], ['ORCIM', 'Equipe ORCIM'], ['Empresa', 'Empresa']].map(([v, t]) => `<option value="${v}" ${v === quem ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <label class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" ${soMortos ? 'checked' : ''}> <span class="form-check-label">Só sem efeito</span></label>
        <a href="#/sistema/ux" class="ux-calor-painel">Painel de UX</a></div>
      <div class="ux-legenda" aria-hidden="true"><span>poucos</span><i></i><span>muitos</span></div>`;
    document.body.appendChild(caixa);
    caixa.querySelector('.ux-calor-x').addEventListener('click', fechar);
    caixa.querySelector('select').addEventListener('change', (e) => { dias = e.target.value; carregar(); });
    caixa.querySelector('.ux-calor-quem').addEventListener('change', (e) => { quem = e.target.value; carregar(); });
    caixa.querySelector('input[type="checkbox"]').addEventListener('change', (e) => { soMortos = e.target.checked; desenharTudo(); });
  }
  function abrir() { aberto = true; pintarBotao(); carregar(); }
  function fechar() { aberto = false; ultimo = null; limpar(); pintarBotao(); }
  function alternar() { if (aberto) fechar(); else abrir(); }
  // trocou de tela: o mapa da tela nova (depois que ela desenha); mudou o tamanho da janela: busca de novo (outra largura)
  window.addEventListener('hashchange', () => { if (!aberto) return; limpar(); clearTimeout(espera); espera = setTimeout(carregar, 1500); });
  window.addEventListener('resize', () => { if (!aberto) return; clearTimeout(espera); espera = setTimeout(carregar, 400); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aberto && !document.querySelector('.modal.show')) fechar(); });
  function ligarBotao() {
    const b = botao(); if (!b) return;
    b.classList.toggle('d-none', !equipe() || window.UX_PREVIEW);
    if (!b.dataset.ligado) { b.dataset.ligado = '1'; b.addEventListener('click', alternar); }
  }
  return { desenhar, abrir, fechar, alternar, ligarBotao, get aberto() { return aberto; } };
})();
window.UxCalor = UxCalor;
