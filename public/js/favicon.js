// (18/12/2026) Ícone da aba do navegador: a nuvem da ORCIM, piscando de leve (o azul normal e um azul claro).
//   Com aviso não lido no sininho, ganha no canto uma bolinha amarela com o número (até 9; acima disso, "9+").
//   Quem prefere menos animação no aparelho vê a nuvem parada. As imagens são montadas aqui mesmo (sem buscar no servidor).
(function iconeDaAba() {
  const desenhar = (corpo, fundo, n) => {
    const txt = n > 9 ? '9+' : String(n);
    const bolinha = n > 0 ? `<circle cx="47" cy="17" r="17" fill="#facc15" stroke="#ffffff" stroke-width="3"/><text x="47" y="${n > 9 ? 23.5 : 25}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${n > 9 ? 19 : 25}" fill="#422006">${txt}</text>` : '';
    return 'data:image/svg+xml,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${fundo}"/><g transform="translate(2 10) scale(0.94)"><path fill="${corpo}" d="M13 42C6 42 1 37 1 30.5S6 19 13 19.5C14 11 20.5 6 27.5 7.5 31 2.5 36.5 0 42 1c9 1.5 15.5 9 14.5 18.5C61 21 63.5 25.5 63 31c-.5 6.5-6 11-12.5 11z"/><path fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" d="M21 15.5c3.5-.5 6 2.5 5.5 6M44 9.5c4 .5 6.5 4.5 5.5 8.5"/></g>${bolinha}</svg>`);
  };
  let link = document.querySelector('link[rel="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.type = 'image/svg+xml';
  let avisos = 0; let acesaAgora = false;
  const pintar = () => { link.href = acesaAgora ? desenhar('#4fa3d1', '#e6f0f7', avisos) : desenhar('#015f92', '#ffffff', avisos); };
  // o número do sininho (#notif-count): escondido = nenhum aviso
  const sino = document.getElementById('notif-count');
  const lerSino = () => {
    const n = sino && !sino.classList.contains('d-none') ? parseInt(String(sino.textContent).replace(/\D/g, ''), 10) || 0 : 0;
    if (n !== avisos) { avisos = n; pintar(); }
  };
  if (sino) new MutationObserver(lerSino).observe(sino, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  lerSino(); pintar();
  window.IconeDaAba = { avisos: () => avisos };
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  setInterval(() => { acesaAgora = !acesaAgora; pintar(); }, 900);
}());
