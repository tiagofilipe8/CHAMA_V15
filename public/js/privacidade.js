// ---------------------------------------------------------------
// Política de privacidade (LGPD, Lei 13.709/2018) — 03/12/2026
//   O mesmo texto na tela do sistema (#/privacidade) e na página pública (/privacidade.html, sem login).
//   O administrador mestre preenche quem é o controlador e o encarregado (Configurações > Privacidade);
//   o resto do texto descreve o que este sistema faz de verdade com os dados.
//   Privacidade.html(d): d = { app_name, controlador, encarregado, contato, atualizada_em }
// ---------------------------------------------------------------
const Privacidade = (() => {
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const falta = (txt) => `<span class="pv-falta">${e(txt)}</span>`;
  // o que fica guardado no navegador do aparelho e é da pessoa (sai no "Limpar os dados deste aparelho")
  const CHAVES_PESSOAIS = ['chamado_contato'];
  const PREFIXOS_PESSOAIS = ['ultimo_posto_', 'tut_inicial_', 'teste_popup_'];

  function limparAparelho() {
    let n = 0;
    try {
      Object.keys(localStorage).forEach((k) => {
        if (CHAVES_PESSOAIS.includes(k) || PREFIXOS_PESSOAIS.some((p) => k.startsWith(p))) { localStorage.removeItem(k); n += 1; }
      });
    } catch { /* navegador sem armazenamento */ }
    return n;
  }

  function html(d = {}) {
    const app = e(d.app_name || 'Central de Serviços');
    const controlador = d.controlador ? e(d.controlador) : falta('[nome da empresa responsável: preencher em Configurações > Privacidade]');
    const encarregado = d.encarregado ? e(d.encarregado) : falta('[nome do encarregado: preencher em Configurações > Privacidade]');
    const contato = d.contato ? e(d.contato) : falta('[e-mail ou telefone para falar sobre privacidade]');
    const data = d.atualizada_em ? new Date(`${String(d.atualizada_em).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '03/12/2026';
    return `
      <article class="pv-doc">
        <h1>Política de privacidade</h1>
        <p class="pv-sub">${app} · atualizada em ${data}</p>
        <p>Esta política explica, em linguagem simples, quais dados pessoais a ${app} usa, para quê, com quem e por quanto tempo,
          e como você exerce os seus direitos, de acordo com a Lei Geral de Proteção de Dados (LGPD, Lei nº 13.709/2018).</p>

        <h2>1. Quem cuida dos dados</h2>
        <p>Responsável pelos dados (controlador): <b>${controlador}</b>. A equipe de TI da ORCIM opera o sistema e atende os chamados.
          Encarregado de dados (DPO): <b>${encarregado}</b>, contato: <b>${contato}</b>.</p>

        <h2>2. Quais dados usamos</h2>
        <ul>
          <li><b>Da sua conta:</b> nome, usuário, e-mail, telefone, perfil, empresa e local.</li>
          <li><b>Dos chamados:</b> o que você escreve, fotos e arquivos anexados, o local, o equipamento, a conversa e o histórico do atendimento.</li>
          <li><b>Contato do chamado (opcional):</b> o nome e o WhatsApp com DDD que você informa ao abrir um chamado.</li>
          <li><b>De quem recebe uma entrega (opcional):</b> nome, cargo, telefone e assinatura feita na tela, com as fotos do item entregue. O telefone e a assinatura só
            aparecem para a equipe da ORCIM e para os gestores da empresa.</li>
          <li><b>Do uso do sistema:</b> data e hora das ações importantes, como mudar a situação de um chamado, retirar itens do estoque,
            ver senhas de equipamentos, responder ou votar nos avisos e mandar feedback.</li>
          <li><b>Uso das telas, sem identificar você:</b> onde se clica em cada tela, quanto tempo fica nela e os avisos de erro que aparecem.
            Também contamos os cliques que não fizeram nada e os repetidos no mesmo lugar, que mostram onde a tela confunde.
            Não guardamos quem clicou, o endereço de internet (IP) nem o que você digita; só o tipo de perfil (por exemplo, Gestor), o tamanho da
            tela e se é celular ou computador. Só a equipe da ORCIM vê (Painel de UX).</li>
          <li><b>Dos testes de internet:</b> a velocidade medida, a data, o local, o aparelho e a conta que fez. Cada conta faz um teste sozinha ao entrar, em segundo plano,
            para a TI acompanhar a internet de cada local; no celular, só no Wi-Fi. O automático da sua conta aparece para o gestor e os colegas sem o seu nome e só quando foi feito
            na rede do local; se você entrou de outro lugar, só você e a equipe da ORCIM veem. O endereço da rede do local (IP) só a equipe da ORCIM vê.
            A medição usa os servidores da Cloudflare, e a operadora é consultada no Registro.br.</li>
          <li><b>No seu aparelho (navegador):</b> a sessão de acesso, preferências (modo escuro, som), o último local escolhido, o nome e o
            WhatsApp do último chamado (para já vir preenchido) e se você já viu o tutorial e os avisos. Isso fica só no aparelho;
            não usamos cookies de propaganda nem de rastreamento.</li>
        </ul>

        <h2>3. Para que usamos e com qual base legal</h2>
        <ul>
          <li><b>Atender os seus chamados</b>, organizar visitas, rotas, entregas de material e manutenções: para cumprir o serviço de suporte
            de TI contratado e pelo legítimo interesse em manter os equipamentos e sistemas funcionando.</li>
          <li><b>Falar com você sobre o chamado</b>, inclusive pelo WhatsApp que você informou: com o seu consentimento, dado ao preencher o
            WhatsApp e enviar o chamado.</li>
          <li><b>Comprovar a entrega dos equipamentos e materiais</b>, com quem recebeu e a assinatura: legítimo interesse em controlar o patrimônio.</li>
          <li><b>Segurança e registro de quem fez o quê</b>, para evitar e apurar erros e abusos: legítimo interesse e cumprimento de obrigações legais.</li>
          <li><b>Melhorar o sistema</b> com os feedbacks, as notas, os votos nos avisos e o uso anônimo das telas: legítimo interesse.</li>
        </ul>

        <h2>4. Contato pelo chamado</h2>
        <p>Ao informar o seu WhatsApp e enviar o chamado, você concorda que a equipe de TI fale com você por ele <b>somente sobre aquele chamado</b>
          (perguntas, combinar a visita, avisar que terminou). Não mandamos propaganda. O WhatsApp é um serviço de outra empresa, com política
          de privacidade própria. Você pode deixar o campo em branco e acompanhar tudo pelo próprio chamado.</p>

        <h2>5. Com quem compartilhamos</h2>
        <ul>
          <li>A equipe de TI da ORCIM e, conforme o perfil de cada um, os gestores da sua empresa.</li>
          <li>Serviços necessários para o sistema funcionar: hospedagem, e-mail e WhatsApp, só no necessário.</li>
          <li>Autoridades, quando a lei ou uma ordem judicial exigir.</li>
        </ul>
        <p>Não vendemos nem alugamos dados pessoais.</p>

        <h2>6. Por quanto tempo guardamos</h2>
        <p>Enquanto a sua conta estiver ativa e pelo tempo necessário para manter o histórico dos atendimentos e cumprir obrigações legais.
          Depois disso, os dados são apagados ou anonimizados. O que fica no seu aparelho fica até você limpar (botão abaixo).</p>
        <p>O comprovante de uma entrega (fotos, quem recebeu e assinatura) fica guardado em Entregas, junto do chamado e da ficha do item, enquanto eles existirem. Ele tem um código, calculado com esses dados, que serve só para mostrar se algo mudou depois. O código não revela os dados.</p>
        <p>O uso das telas (cliques e tempo) fica sem prazo, porque não é ligado ao seu nome. O administrador pode apagar a qualquer momento.</p>

        <h2>7. Como protegemos</h2>
        <p>Acesso só com usuário e senha, perfis que limitam o que cada pessoa vê e faz, registro de quem viu senhas de equipamentos e cópias de
          segurança do banco de dados.</p>

        <h2>8. Os seus direitos</h2>
        <p>Você pode pedir, a qualquer momento: a confirmação de que tratamos os seus dados e o acesso a eles; a correção de dados errados ou
          desatualizados; a anonimização, o bloqueio ou a eliminação do que for desnecessário; a portabilidade; a informação sobre com quem
          compartilhamos; e a revogação do consentimento (por exemplo, para não ser mais chamado no WhatsApp). Fale com o encarregado
          (<b>${contato}</b>). Você também pode reclamar na Autoridade Nacional de Proteção de Dados (ANPD).</p>

        <h2>9. Mudanças nesta política</h2>
        <p>Quando esta política mudar, a data lá em cima muda junto.</p>

        <div class="pv-limpar">
          <button type="button" class="btn btn-outline-secondary btn-sm" data-pv-limpar><i class="bi bi-eraser"></i> Limpar os dados deste aparelho</button>
          <small>Apaga o nome e o WhatsApp salvos, o último local escolhido e os avisos já vistos neste navegador. Não sai da sua conta.</small>
        </div>
      </article>`;
  }

  // liga o botão "Limpar os dados deste aparelho" dentro de raiz
  function ligar(raiz, avisar) {
    const b = raiz.querySelector('[data-pv-limpar]');
    if (!b) return;
    b.addEventListener('click', () => {
      const n = limparAparelho();
      const msg = n ? 'Pronto: os dados deste aparelho foram apagados.' : 'Não havia dados salvos neste aparelho.';
      if (avisar) avisar(msg); else b.insertAdjacentHTML('afterend', ` <b class="ms-2">${e(msg)}</b>`);
    });
  }

  return { html, ligar, limparAparelho };
})();
window.Privacidade = Privacidade;

// a tela dentro do sistema (#/privacidade)
if (typeof Views !== 'undefined') {
  Views.privacidade = async function privacidade(el) {
    let d = {};
    try { d = await API.get('/settings/privacidade'); } catch { /* texto padrão */ }
    el.innerHTML = `<div class="card panel-card pv-card"><div class="card-body">${Privacidade.html(d)}</div></div>`;
    Privacidade.ligar(el, (msg) => toast(msg, 'success'));
  };
}
