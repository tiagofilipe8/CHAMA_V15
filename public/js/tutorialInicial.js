// ---------------------------------------------------------------
// Tutorial inicial (03/12/2026): um passeio rápido pelos menus principais do perfil da pessoa, só mostrando o que é
//   cada um, e onde ficam os passo a passos de cada menu (o "?" ao lado de cada item do menu, ajuda.js).
//   - O "?" discreto no topo, à esquerda da lua (modo escuro / claro), abre o passeio a qualquer hora.
//   - Na primeira vez que a pessoa entra neste computador (neste navegador), pergunta se ela quer ver:
//     "Desejo ver o tutorial inicial" (o botão colorido) ou "Não preciso do tutorial". A resposta fica guardada no
//     navegador (localStorage "tut_inicial_<id da pessoa>"): não pergunta de novo, fica só o "?" do topo.
//   - Na Visualização de cargos não pergunta; o "?" mostra o passeio do perfil da prévia.
//   Os passos saem do menu que está na tela: cada perfil vê só os menus que tem.
// ---------------------------------------------------------------
const TutorialInicial = (() => {
  const chave = (u) => `tut_inicial_${u && u.id}`;
  // sem como ler o navegador (modo privado, bloqueado): não pergunta, para não perguntar toda vez
  function jaRespondeu(u) { try { return !!localStorage.getItem(chave(u)); } catch { return true; } }
  function guardar(u, resp) { try { localStorage.setItem(chave(u), `${resp} ${new Date().toISOString()}`); } catch { /* fica sem guardar */ } }

  // celular e tablet: o menu lateral fica escondido; abre durante os passos do menu e fecha no fim
  const celular = () => window.matchMedia('(max-width: 992px)').matches;
  let abriuMenu = false;
  const abrirMenu = () => {
    document.body.classList.remove('tut-mostra-ajuda');
    if (celular() && !document.body.classList.contains('sidebar-open')) { document.body.classList.add('sidebar-open'); abriuMenu = true; }
  };
  const fecharMenu = () => {
    document.body.classList.remove('tut-mostra-ajuda');
    if (abriuMenu) document.body.classList.remove('sidebar-open');
    abriuMenu = false;
  };
  const limpar = () => fecharMenu();

  const NAV = '#side-nav';
  const ach = (sel) => document.querySelector(sel);
  const rotulo = (a) => (a ? ((a.querySelector('span') || a).textContent || '').trim() : '');
  const semQuery = (h) => String(h || '').split('?')[0];

  // o que é cada menu, em uma linha (c: o lado e o perfil da pessoa)
  const DESC = {
    '#/dashboard': () => 'a visão do momento: abertos, vencidos, urgências e o que precisa ficar pronto',
    '#/urgencia': () => 'onde a operação está parada: os chamados que mais pesam aparecem primeiro',
    '#/rotas': (c) => (c.orcim ? 'as visitas aos locais: montar a rota, os chamados e o material de cada parada' : 'as visitas da TI aos locais da sua empresa'),
    '#/visitas': () => 'quando a TI vai passar no seu local e o que vai levar',
    '#/team-tickets': () => 'os chamados que as pessoas da sua empresa abriram',
    '#/inventario-teste/inventario': (c) => (c.usuario ? 'os equipamentos do seu local; dali também se pede manutenção' : 'os equipamentos de cada local'),
    '#/inventario-teste/orcim': () => 'o estoque da equipe da ORCIM',
    '#/pedidos': () => 'os pedidos de material dos locais',
    '#/inventario-teste/manutencao': () => 'os equipamentos em conserto',
    '#/inventario-teste/relatorio': () => 'retiradas, manutenções e itens de cada local',
    '#/causas': () => 'por que os chamados abrem e fecham, e as notas',
    '#/relatorios': () => 'relatórios da TI prontos para baixar em PDF',
    '#/relatorio-ocorrencias': () => 'o que deu errado, onde e quem causou, em PDF',
    '#/entregas/nova': () => 'registrar o que você entregou, marcar os itens do chamado e pegar a assinatura de quem recebeu',
    '#/entregas': (c) => (c.orcim ? 'todas as entregas, com o comprovante e o código de cada uma' : 'as entregas nos locais da sua empresa, com o comprovante de cada uma'),
    '#/relatorio-entregas': () => 'as entregas do período, prontas para baixar em PDF',
    '#/admin/entities': () => 'os dados da empresa',
    '#/admin/locations': () => 'postos, restaurantes e escritórios, com CNPJ e usuário do local',
    '#/admin/users': () => 'os acessos das pessoas',
    '#/admin/materials': () => 'o que pode ser pedido no chamado de material',
    '#/admin/categories': () => 'os assuntos da tela de abrir chamado',
    '#/admin/roles': () => 'o que cada perfil pode fazer, e ver o sistema como outro perfil',
    '#/admin/settings': () => 'e-mail, WhatsApp, inventário, backup e o menu de feedback',
    '#/admin/integracao': () => 'a ligação com o SGO (pedidos que vêm das unidades)',
    '#/avisos': () => 'os pop-ups que aparecem na tela de todos: na hora, todo dia, toda semana ou todo mês',
    '#/avisos/relatorio': () => 'quem viu, votou e baixou cada pop-up',
  };

  // os itens de um grupo do menu, em lista: o item principal e, entre parênteses, os que ficam logo abaixo dele
  function listaDoGrupo(sec, c, tirar = []) {
    const linhas = [];
    sec.querySelectorAll('a.nav-item').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (tirar.includes(a.id)) return;
      if (a.classList.contains('nav-sub') && linhas.length) { linhas[linhas.length - 1].subs.push(rotulo(a)); return; }
      const d = DESC[semQuery(href)];
      linhas.push({ nome: rotulo(a), desc: d ? d(c) : '', subs: [] });
    });
    if (!linhas.length) return '';
    return `<ul class="tut-lista">${linhas.map((l) => `<li><b>${esc(l.nome)}</b>${l.desc ? `: ${esc(l.desc)}` : ''}${l.subs.length ? ` <small class="text-muted">(logo abaixo: ${esc(l.subs.join(', '))})</small>` : ''}</li>`).join('')}</ul>`;
  }

  function passos(u) {
    const c = {
      master: Roles.isMaster(u),
      orcim: ['admin', 'moderator', 'technician'].includes(u.role),
      gestor: Roles.isManager(u) || u.role === 'admin_local',
      usuario: u.role === 'client' && Number(u.client_level) !== 2,
    };
    const primeiro = String(u.name || u.username || '').replace(/^Prévia:\s*/, '').trim().split(/\s+/)[0];
    const L = [];
    const doMenu = (p) => L.push({ ...p, antes: abrirMenu });

    L.push({
      titulo: `Olá${primeiro && !u.preview ? `, ${primeiro}` : ''}!`,
      texto: `Um passeio rápido pelos menus do seu perfil (<b>${esc(Roles.label(u))}</b>), só mostrando o que é cada um. Leva menos de 1 minuto.
        Use <b>Próximo</b> ou as setas do teclado; <b>Esc</b> sai.`,
      antes: fecharMenu,
    });

    const comManut = Inv.ligado() ? ' e manutenção' : ''; // (22/12/2026)
    if (ach(`${NAV} .nav-cta`)) {
      doMenu({ alvo: `${NAV} .nav-cta`, titulo: 'Abrir chamado',
        texto: c.orcim ? `Para registrar um chamado: seu ou de alguém que ligou pedindo ajuda. Também pede material${comManut}.`
          : `Precisa da TI? Comece aqui: escolha o assunto, descreva o que você precisa e envie. Também é por aqui que se pede material${comManut}.` });
    }
    if (ach('#nav-mine')) {
      const pedidos = !ach('#nav-pedidos') ? '' : !Inv.ligado() ? ' Logo abaixo, <b>Meus pedidos</b>: o material que você pediu, de separado a entregue.' : ' Logo abaixo, <b>Meus pedidos</b>: os <b>pedidos de entrega</b> (o material que você pediu, de separado a entregue) e os <b>pedidos de manutenção</b> (o equipamento que a TI busca, conserta e devolve).';
      doMenu({ alvo: '#nav-mine', titulo: 'Meus chamados',
        texto: `${c.orcim ? 'Os chamados que você abriu e os que estão com você.' : 'Os chamados que você abriu, com a etapa de cada um.'} O sininho ao lado avisa quando algo muda.${pedidos}` });
    }
    if (ach('#nav-atend')) {
      doMenu({ alvo: '#nav-atend', titulo: 'Em atendimento', texto: 'O chamado que você está atendendo agora. Dá para pausar e voltar a ele depois.' });
    }
    if (ach('#nav-chamados')) {
      doMenu({ alvo: '#nav-chamados', titulo: rotulo(ach('#nav-chamados')) || 'Chamados',
        texto: Roles.can(u, 'ticket.view_all')
          ? '<b>Todos os chamados de todas as empresas</b>: a tela de trabalho da equipe. O número ao lado mostra os novos esperando técnico. Dá para ver em lista, quadro ou calendário.'
          : 'Todos os chamados da sua empresa, não só os seus. Dá para ver em lista, quadro ou calendário.' });
    }
    // o resto do grupo Atendimento (painel, score de urgência, rotas; ou as visitas da TI)
    const atend = ach(`${NAV} .nav-sec[data-sec="g-atend"]`);
    const resto = atend ? listaDoGrupo(atend, c, ['nav-chamados']) : '';
    if (resto) doMenu({ alvo: `${NAV} .nav-sec[data-sec="g-atend"]`, titulo: 'Atendimento', texto: `${ach('#nav-chamados') ? 'Também aqui:' : 'Aqui ficam:'}${resto}` });
    else if (ach(`${NAV} a[href="#/visitas"]`)) doMenu({ alvo: `${NAV} a[href="#/visitas"]`, titulo: 'Visitas da TI', texto: 'Quando a TI vai passar no seu local e o que vai levar.' });

    const grupos = [
      ['g-equip', 'Equipamentos', c.usuario ? '' : 'Inventário e estoque. As abas no topo da tela levam de um para o outro (os pedidos e a manutenção ficam em Atendimento).'],
      ['g-rel', 'Relatórios', ''],
    ];
    grupos.forEach(([g, titulo, intro]) => {
      const sec = ach(`${NAV} .nav-sec[data-sec="${g}"]`);
      const lista = sec ? listaDoGrupo(sec, c) : '';
      if (lista) doMenu({ alvo: `${NAV} .nav-sec[data-sec="${g}"]`, titulo, texto: `${intro}${lista}` });
    });
    // cadastros e sistema (o mestre; ou quem recebeu algum cadastro): num passo só
    const adm = ['g-locais', 'g-cad', 'g-sis'].map((g) => ach(`${NAV} .nav-sec[data-sec="${g}"]`)).filter(Boolean);
    if (adm.length) {
      const lista = adm.map((sec) => listaDoGrupo(sec, c)).join('');
      const ultimo = adm[adm.length - 1].dataset.sec;
      const soSistema = adm.length === 1 && ultimo === 'g-sis';
      doMenu({ alvo: `${NAV} .nav-sec[data-sec="${ultimo}"]`, titulo: c.master ? 'Cadastros e sistema' : soSistema ? 'Sistema' : 'Cadastros e sistema',
        texto: `${c.master ? 'Só você (Administrador Mestre) vê os cadastros e as configurações. Os pop-ups, toda a equipe da ORCIM:' : soSistema ? 'Para a equipe da ORCIM:' : 'O que o seu perfil pode cadastrar e configurar:'}${lista}` });
    }
    if (ach('#nav-feedback')) {
      doMenu({ alvo: '#nav-feedback', titulo: 'Menu de feedback',
        texto: c.master ? 'Os feedbacks das semanas de teste chegam aqui: você marca a situação de cada um e exporta o relatório em PDF.'
          : 'Nas semanas de teste, conte aqui dúvidas, problemas e ideias sobre o sistema. Vale tudo, do jeito que vier.' });
    }
    // o "?" ao lado de cada menu: onde ficam os tutoriais de cada coisa
    const interrogacao = ['#nav-mine + .nav-ajuda', `${NAV} .nav-linha-cta .nav-ajuda`, `${NAV} .nav-ajuda`];
    if (interrogacao.some((s) => ach(s))) {
      L.push({ alvo: interrogacao, titulo: 'Tutorial de cada menu: o ?',
        texto: `Cada item do menu tem um <b><i class="bi bi-question-circle"></i></b> ao lado. Ele abre os passo a passos daquele menu, como
          <i>abrir um chamado</i>${c.orcim ? ', <i>assumir um chamado</i> ou <i>montar uma rota</i>' : ' ou <i>aprovar a solução</i>'}, mostrando na própria tela onde clicar.`,
        antes: () => { abrirMenu(); document.body.classList.add('tut-mostra-ajuda'); } });
    }
    if (ach('#btn-notif')) {
      L.push({ alvo: '#btn-notif', titulo: 'Notificações', antes: fecharMenu,
        texto: `O sino avisa o que mudou nos seus chamados${c.orcim ? ' e os chamados novos que chegaram' : ''}.` });
    }
    L.push({ alvo: '#btn-tut-inicial', titulo: 'Para ver de novo', antes: fecharMenu,
      texto: 'Este passeio fica neste <b><i class="bi bi-question-circle"></i></b> aqui em cima, ao lado do modo escuro. Bom trabalho!' });
    return L;
  }

  function iniciar() {
    const u = API.user || {};
    document.getElementById('tut-inicial-pergunta')?.remove();
    Tutorial.rodar('Tutorial inicial', passos(u));
    window.addEventListener('tutorial:fim', limpar, { once: true });
  }

  // recusou: só mostra onde fica o "?" do topo, para ver depois se quiser
  function mostrarOndeFica() {
    const b = document.getElementById('btn-tut-inicial');
    if (!b) return;
    b.classList.add('tut-aqui');
    setTimeout(() => b.classList.remove('tut-aqui'), 3600);
    toast('Tudo bem. Se quiser ver depois, o tutorial inicial fica no ? lá em cima, ao lado do modo escuro.', 'info');
  }

  // a pergunta da primeira vez neste computador (termina quando a pessoa responde; com "sim", quando o passeio acaba)
  function perguntar(u) {
    return new Promise((acabou) => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.id = 'tut-inicial-pergunta';
      m.tabIndex = -1;
      m.setAttribute('aria-labelledby', 'tut-boas-tit');
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered" style="max-width: 420px"><div class="modal-content tut-boas"><div class="modal-body">
          <div class="tut-boas-ic" aria-hidden="true"><i class="bi bi-signpost-2"></i></div>
          <h5 id="tut-boas-tit">Primeira vez por aqui?</h5>
          <p>Um passeio rápido mostra os menus do seu perfil e onde achar o passo a passo de cada um. Leva menos de 1 minuto.</p>
          <div class="d-grid gap-2">
            <button type="button" class="btn btn-primary btn-lg" data-r="sim"><i class="bi bi-play-fill"></i> Desejo ver o tutorial inicial</button>
            <button type="button" class="btn btn-outline-secondary" data-r="nao">Não preciso do tutorial</button>
          </div>
          <p class="tut-boas-pe text-muted">Dá para ver quando quiser no <i class="bi bi-question-circle"></i> do topo, ao lado do modo escuro.</p>
        </div></div></div>`;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m, { backdrop: 'static', keyboard: true });
      let resp = 'nao';
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        resp = b.dataset.r;
        modal.hide();
      });
      m.addEventListener('shown.bs.modal', () => m.querySelector('[data-r="sim"]').focus());
      m.addEventListener('hidden.bs.modal', () => {
        m.remove();
        guardar(u, resp);
        if (resp === 'sim') {
          iniciar();
          window.addEventListener('tutorial:fim', () => acabou(), { once: true });
        } else { mostrarOndeFica(); acabou(); }
      });
      modal.show();
    });
  }

  // ao entrar no sistema: pergunta só na primeira vez da pessoa neste navegador (e nunca na prévia).
  //   Entra primeiro na fila dos pop-ups (popups.js): o aviso do teste e os avisos esperam o passeio acabar
  function talvezPerguntar() {
    const u = API.user || {};
    if (!u.id || u.preview || API.inPreview || jaRespondeu(u)) return;
    const abrir = () => (jaRespondeu(u) || document.getElementById('tut-inicial-pergunta') ? null : perguntar(u));
    if (window.FilaPopups) FilaPopups.por(abrir, 1, 'tutorial_inicial');
    else setTimeout(abrir, 900);
  }

  function ligar() {
    const b = document.getElementById('btn-tut-inicial');
    if (b) b.onclick = () => iniciar();
  }

  return { ligar, iniciar, talvezPerguntar, passos, jaRespondeu };
})();
window.TutorialInicial = TutorialInicial;
