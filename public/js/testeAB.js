// ---------------------------------------------------------------
// Teste A/B (28/12/2026): a chave A | B no alto, ao lado do mapa de calor. Só o administrador vê.
//   A = a versão de hoje; B = a versão em teste. A escolha fica guardada só neste computador (localStorage 'ux_ab'):
//   ninguém mais muda de versão. Quem não é administrador vê sempre a A, mesmo neste computador.
//   O Painel de UX anota as duas separadas (a B entra com ?aba=versao-b), para comparar os cliques e o tempo.
//   Nova tela em teste: uma linha em TELAS e, na tela, AB.b() para saber qual desenhar.
// ---------------------------------------------------------------
const AB = (() => {
  const CHAVE = 'ux_ab';
  const ABA = 'versao-b';
  const TELAS = [{ re: /^#\/rotas(\/|\?|$)/, nome: 'Rotas' }];
  const admin = () => typeof API !== 'undefined' && !!API && !!API.user && Roles.isMaster(API.user);
  const temTeste = (hash = location.hash) => TELAS.some((t) => t.re.test(hash));
  const abaB = () => new URLSearchParams((location.hash.split('?')[1] || '')).get('aba') === ABA;
  const guardada = () => { try { return localStorage.getItem(CHAVE) === 'b' ? 'b' : 'a'; } catch { return 'a'; } };
  // a versão que vale agora: dentro do Painel de UX, a que foi pedida no endereço; fora dele, a deste computador
  const versao = () => { if (window.UX_PREVIEW) return abaB() ? 'b' : 'a'; return admin() ? guardada() : 'a'; };
  const b = () => versao() === 'b';
  // o que o Painel de UX anota no fim do endereço da tela
  const marca = (hash = location.hash) => (temTeste(hash) && b() ? `?aba=${ABA}` : '');
  const botao = () => document.getElementById('btn-ab');
  let redesenhar = null; // a tela aberta pode trocar de versão sem perder o que a pessoa já marcou

  function pintar() {
    const el = botao(); if (!el) return;
    el.classList.toggle('d-none', !admin() || !!window.UX_PREVIEW);
    const emB = b(); const vale = temTeste();
    el.classList.toggle('na-b', emB); el.classList.toggle('sem-teste', !vale);
    el.setAttribute('aria-checked', String(emB));
    el.title = `${emB ? 'Vendo a versão B, em teste. Clique para voltar à A.' : 'Vendo a versão A, a de hoje. Clique para ver a B, em teste.'} Só muda neste computador.${vale ? '' : ` Vale em: ${TELAS.map((t) => t.nome).join(', ')}.`}`;
  }
  function trocar() {
    const nova = guardada() === 'b' ? 'a' : 'b';
    try { localStorage.setItem(CHAVE, nova); } catch { toast('Este navegador não deixou guardar a escolha.', 'warning'); return; }
    pintar();
    const nomes = TELAS.map((t) => t.nome).join(', ');
    toast(`${nova === 'b' ? 'Versão B, em teste' : 'Versão A, a de hoje'}: só neste computador.${temTeste() ? '' : ` Ela vale em: ${nomes}.`}`, 'info');
    if (!temTeste()) return;
    if (window.UxColeta) UxColeta.trocouVersao();
    if (redesenhar && redesenhar()) { if (typeof activeNav === 'function') activeNav(); return; }
    if (typeof router === 'function') router();
  }
  function ligarBotao() {
    const el = botao(); if (!el) return;
    if (!el.dataset.ligado) { el.dataset.ligado = '1'; el.addEventListener('click', trocar); window.addEventListener('hashchange', pintar); }
    pintar();
  }
  return { b, versao, marca, temTeste, ligarBotao, trocar, ABA, TELAS,
    // a tela aberta diz como se redesenhar; devolve false quando já saiu da tela (aí o sistema abre de novo)
    aoTrocar(f) { redesenhar = f; } };
})();
window.AB = AB;
