// ---------------------------------------------------------------
// Ajuda do menu: um "?" ao lado de cada item do menu lateral.
//   O clique abre uma aba com os processos daquele menu (ex.: em Rotas, "Montar uma rota").
//   Cada processo vai ter um tutorial guiado, que guia a pessoa passo a passo na própria tela.
//   Enquanto o tutorial de um processo não existe, ele aparece como "em breve".
//
//   Para ligar um tutorial: Ajuda.registrar('rotas-montar', () => { ...guia a pessoa... })
//   Os processos abaixo são um RASCUNHO para o Lucas revisar (nomes, ordem e o que entra).
// ---------------------------------------------------------------
const Ajuda = (() => {
  // chave: o endereço do menu sem o "?..." (ou um nome especial: abrir-chamado, meus-chamados)
  //   cada processo: [id, nome, o que é]
  const PROCESSOS = {
    'abrir-chamado': [
      ['chamado-abrir', 'Abrir um chamado', 'Escolher o assunto, contar o que aconteceu e enviar.'],
      ['chamado-material', 'Pedir material', 'Pedir mouse, cabo, toner e outros itens para o seu local.'],
      ['chamado-manutencao', 'Pedir manutenção de um equipamento', 'Achar o equipamento pela etiqueta e pedir o conserto.'],
      ['chamado-anexos', 'Mandar foto ou áudio', 'Anexar uma foto do problema ou gravar um áudio explicando.'],
    ],
    'meus-chamados': [
      ['meus-acompanhar', 'Acompanhar os meus chamados', 'Ver em que etapa cada chamado está e o que mudou.'],
      ['meus-conversa', 'Conversar com o técnico', 'Responder no chamado e mandar o que a TI pediu.'],
      ['meus-avaliar', 'Avaliar o atendimento', 'Dar a nota quando o chamado for fechado.'],
    ],
    '#/meus-pedidos': [
      ['pedidos-acompanhar', 'Acompanhar um pedido de material', 'Ver se já foi comprado, se chegou na ORCIM e quando vem.'],
      ['pedidos-recebi', 'Confirmar que recebi', 'Avisar que o item chegou no local.'],
      ['pedidos-manutencoes', 'Acompanhar uma manutenção', 'Ver em que etapa está o conserto do equipamento.'],
    ],
    '#/atendimento': [
      ['atend-comecar', 'Atender um chamado', 'Começar o atendimento e registrar o que foi feito.'],
      ['atend-pausar', 'Pausar e voltar ao atendimento', 'Parar um chamado e continuar depois.'],
      ['atend-fechar', 'Fechar o chamado', 'Os 2 passos para fechar, com a avaliação de quem abriu.'],
    ],
    '#/tickets': [
      ['tickets-achar', 'Achar um chamado', 'Buscar e filtrar por posto, situação e urgência.'],
      ['tickets-assumir', 'Pegar um chamado novo', 'Assumir os novos que ainda não têm técnico.'],
      ['tickets-vistas', 'Trocar a vista', 'Lista, quadro ou calendário de necessidade.'],
      ['tickets-calendario', 'Usar o calendário por posto', 'Filtrar o calendário e ver entregas e manutenções de cada posto.'],
    ],
    '#/team-tickets': [
      ['equipe-ver', 'Ver os chamados da equipe', 'Acompanhar o que a sua equipe abriu.'],
    ],
    '#/dashboard': [
      ['painel-ler', 'Ler o painel do dia', 'Abertos, vencidos, urgências e o que precisa ficar pronto.'],
      ['painel-novos', 'Distribuir os novos sem técnico', 'Passar cada chamado novo para um técnico.'],
    ],
    '#/urgencia': [
      ['urgencia-entender', 'Entender o score de urgência', 'O que soma pontos e por que um posto pega fogo.'],
      ['urgencia-parada', 'Achar as operações paradas', 'Ver primeiro os postos que estão sem conseguir trabalhar.'],
    ],
    '#/rotas': [
      ['rotas-montar', 'Montar uma rota', 'Dia e técnico, locais e ordem, o que levar e agendar.'],
      ['rotas-mapa', 'Usar o mapa', 'Pôr e tirar locais da rota clicando no mapa.'],
      ['rotas-levar', 'Conferir o que levar', 'Os itens de cada parada antes de sair.'],
      ['rotas-concluir', 'Fazer e concluir a rota', 'Marcar cada parada e fechar a rota no fim do dia.'],
    ],
    '#/visitas': [
      ['visitas-ver', 'Ver quando a TI vem', 'As visitas marcadas para o seu local.'],
    ],
    '#/inventario-teste/inventario': [
      ['inv-achar', 'Achar um item', 'Buscar pelo nome, pela etiqueta da ORCIM ou pela da empresa.'],
      ['inv-mover', 'Mover um item', 'Arrastar entre o Ativo, o Estoque de T.I., outro local ou uma pessoa.'],
      ['inv-baixa', 'Tirar um item do estoque', 'Dar baixa dizendo o motivo.'],
      ['inv-etiqueta', 'Preencher a etiqueta da ORCIM', 'Quando o item ainda não tem a etiqueta colada.'],
      ['inv-manutencao', 'Pedir manutenção de um item', 'Abrir o chamado de conserto a partir do item.'],
      ['inv-novo', 'Cadastrar um item novo', 'O botão Novo item já vem com o local escolhido.'],
      ['orcim-registrar', 'Registrar um item no Estoque da ORCIM', 'Escolha Estoque da ORCIM no topo da lista e use Registrar item.'],
      ['orcim-enviar', 'Mandar um item da ORCIM para um posto', 'Arrastar do Estoque da ORCIM para o local na lista.'],
      ['orcim-separado', 'Ver o que está separado para chamados', 'As abas Separado, Em conserto e Chegando, com a rota de cada um.'],
    ],
    '#/pedidos': [
      ['pedidos-atender', 'Atender um pedido', 'Dizer de onde sai: estoque do posto, Estoque da ORCIM ou compra.'],
      ['pedidos-receber', 'Receber o que chegou na ORCIM', 'Preço, fornecedor e nota; se for equipamento, série e etiqueta de cada unidade.'],
      ['pedidos-entregar', 'Levar e entregar no posto', 'Pela rota ou direto, e quem pediu confirma.'],
      ['pedidos-preco', 'Achar os itens sem preço', 'O filtro "Sem preço" no topo da lista.'],
    ],
    '#/estoque': [
      ['estoque-baixa', 'Tirar um item do estoque', 'Quem pega um item do Estoque de T.I. dá baixa dizendo o motivo.'],
      ['estoque-caminho', 'Ver o que está a caminho do posto', 'O que está separado na ORCIM ou foi comprado para o posto.'],
      ['estoque-transferir', 'Transferir para outro posto', 'Mandar um item guardado para outro local.'],
    ],
    '#/inventario-teste/orcim': [
      ['orcim-registrar2', 'Registrar um item no Estoque da ORCIM', 'O botão Registrar item no topo.'],
      ['orcim-enviar2', 'Mandar um item para um posto', 'Arrastar o item para o local na lista à esquerda.'],
      ['orcim-separado2', 'Ver o que está separado para chamados', 'As abas Separado, Em conserto e Chegando, com a rota de cada um.'],
    ],
    '#/inventario-teste/manutencao': [
      ['jmanut-etapa', 'Mudar a etapa de uma manutenção', 'A buscar, retirado, em conserto, pronto, voltando e devolvido.'],
    ],
    '#/inventario-teste/relatorio': [
      ['jrel-ler', 'Ler o relatório do inventário', 'Placar dos postos, retiradas por motivo e por mês.'],
    ],
    '#/causas': [
      ['causas-ver', 'Ver por que os chamados abrem', 'As causas por posto e por razão.'],
      ['causas-notas', 'Ver as notas', 'Como os atendimentos foram avaliados.'],
    ],
    '#/relatorios': [
      ['rel-pdf', 'Gerar um relatório em PDF', 'Escolher o período e baixar.'],
    ],
    '#/chat': [
      ['chat-conversar', 'Conversar com a equipe', 'Mandar mensagem para uma pessoa ou um grupo.'],
    ],
    '#/admin/entities': [
      ['emp-editar', 'Editar os dados da empresa', 'Nome, contatos e logo.'],
    ],
    '#/admin/locations': [
      ['loc-cadastrar', 'Cadastrar um local', 'Novo posto, restaurante ou escritório.'],
      ['loc-mapa', 'Pôr o local no mapa', 'As coordenadas usadas nas rotas.'],
    ],
    '#/admin/users': [
      ['usu-cadastrar', 'Cadastrar uma pessoa', 'Criar o acesso e escolher o perfil e o local.'],
      ['usu-perfil', 'Mudar o perfil de alguém', 'O que a pessoa pode ver e fazer.'],
    ],
    '#/admin/materials': [
      ['mat-cadastrar', 'Cadastrar um material', 'Equipamento, periférico ou consumível do catálogo.'],
    ],
    '#/admin/categories': [
      ['cat-criar', 'Criar uma categoria de chamado', 'E as opções que aparecem ao abrir o chamado.'],
    ],
    '#/admin/roles': [
      ['perfis-ajustar', 'Ajustar as permissões de um perfil', 'O que cada perfil pode ver e fazer.'],
    ],
    '#/admin/settings': [
      ['config-mudar', 'Mudar as configurações', 'Avisos, horários e outras opções do sistema.'],
    ],
    '#/admin/integracao': [
      ['sgo-chave', 'Ligar o SGO', 'Gerar a chave e passar para o pessoal do SGO.'],
    ],
  };
  const tutoriais = {}; // id do processo -> função que guia a pessoa (os tutoriais vêm depois)
  let painel = null;
  let botaoAberto = null;
  const chaveDe = (a) => (a.classList.contains('nav-cta') ? 'abrir-chamado' : a.id === 'nav-mine' ? 'meus-chamados' : String(a.getAttribute('href') || '').split('?')[0]);
  const nomeDe = (a) => (a.querySelector('span') ? a.querySelector('span').textContent.trim() : a.textContent.trim());

  // põe o "?" ao lado de cada item do menu (cada item fica numa linha com o seu "?")
  function marcar(nav) {
    fechar();
    nav.querySelectorAll('a.nav-item, a.nav-cta').forEach((a) => {
      if (a.parentElement.classList.contains('nav-linha')) return;
      const linha = document.createElement('div');
      linha.className = `nav-linha${a.classList.contains('nav-cta') ? ' nav-linha-cta' : ''}`;
      a.replaceWith(linha);
      linha.appendChild(a);
      const nome = nomeDe(a);
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'nav-ajuda';
      bt.dataset.ajuda = chaveDe(a);
      bt.title = `Como usar: ${nome}`;
      bt.setAttribute('aria-label', `Ajuda: como usar ${nome}`);
      bt.setAttribute('aria-haspopup', 'dialog');
      bt.setAttribute('aria-expanded', 'false');
      bt.innerHTML = '<i class="bi bi-question-circle"></i>';
      linha.appendChild(bt);
    });
    if (!nav.dataset.ajudaLigada) {
      nav.dataset.ajudaLigada = '1';
      nav.addEventListener('click', (e) => {
        const bt = e.target.closest('.nav-ajuda');
        if (!bt) return;
        e.preventDefault();
        e.stopPropagation();
        if (botaoAberto === bt) fechar(); else abrir(bt);
      });
    }
  }

  function fechar() {
    if (painel) { painel.remove(); painel = null; }
    if (botaoAberto) { botaoAberto.setAttribute('aria-expanded', 'false'); botaoAberto = null; }
  }

  // a aba de ajuda do menu: o nome do menu e os processos dele
  function abrir(bt) {
    fechar();
    const a = bt.parentElement.querySelector('a');
    const nome = nomeDe(a);
    const icone = (a.querySelector('i') || {}).className || 'bi bi-question-circle';
    const lista = PROCESSOS[bt.dataset.ajuda] || [['tela-geral', `Como usar ${nome}`, 'O que dá para fazer nesta tela.']];
    painel = document.createElement('div');
    painel.className = 'ajuda-painel';
    painel.setAttribute('role', 'dialog');
    painel.setAttribute('aria-label', `Ajuda: ${nome}`);
    painel.innerHTML = `<div class="ajuda-cab"><span class="ajuda-ico"><i class="${esc(icone)}"></i></span>
        <div class="ajuda-tit"><b>${esc(nome)}</b><small>Escolha um processo para ver passo a passo</small></div>
        <button type="button" class="ajuda-fechar" aria-label="Fechar a ajuda"><i class="bi bi-x-lg"></i></button></div>
      <ol class="ajuda-lista">${lista.map(([id, proc, desc], i) => `<li><button type="button" class="ajuda-proc" data-proc="${esc(id)}">
          <span class="ajuda-n">${i + 1}</span><span class="ajuda-tx"><b>${esc(proc)}</b><small>${esc(desc)}</small></span>
          ${tutoriais[id] ? '<i class="bi bi-play-circle-fill ajuda-ir"></i>' : '<span class="ajuda-breve">em breve</span>'}</button></li>`).join('')}</ol>
      <div class="ajuda-pe"><i class="bi bi-signpost-2"></i> Cada processo vai ter um tutorial guiado na própria tela.</div>`;
    document.body.appendChild(painel);
    botaoAberto = bt;
    bt.setAttribute('aria-expanded', 'true');
    // ao lado do menu, na altura do item (no celular, embaixo, como uma folha)
    if (window.innerWidth >= 768) {
      const lado = (document.getElementById('sidebar') || bt.closest('aside') || document.body).getBoundingClientRect();
      const r = bt.getBoundingClientRect();
      painel.style.left = `${Math.round(Math.max(lado.right, r.right) + 10)}px`;
      painel.style.top = `${Math.round(Math.max(8, Math.min(r.top - 14, window.innerHeight - painel.offsetHeight - 8)))}px`;
    }
    painel.querySelector('.ajuda-fechar').addEventListener('click', () => { fechar(); bt.focus(); });
    painel.querySelectorAll('.ajuda-proc').forEach((p) => p.addEventListener('click', () => {
      const [, proc] = lista.find(([id]) => id === p.dataset.proc) || [];
      iniciar(p.dataset.proc, proc);
    }));
    const primeiro = painel.querySelector('.ajuda-proc');
    if (primeiro) primeiro.focus({ preventScroll: true });
  }

  // começa o tutorial guiado do processo (enquanto não existe, avisa que está sendo preparado)
  function iniciar(id, nome) {
    if (tutoriais[id]) { fechar(); tutoriais[id](); return; }
    toast(`O passo a passo de "${nome}" ainda está sendo preparado.`, 'info');
  }
  function registrar(id, fn) { tutoriais[id] = fn; }

  // fecha com Esc, clicando fora ou mudando de tela
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && painel) { const b = botaoAberto; fechar(); if (b) b.focus(); } });
  document.addEventListener('click', (e) => { if (painel && !painel.contains(e.target) && !e.target.closest('.nav-ajuda')) fechar(); });
  window.addEventListener('hashchange', fechar);
  // (no celular a barra do navegador some e aparece ao rolar: só fecha se a largura mudar)
  let largura = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== largura) { largura = window.innerWidth; fechar(); } });

  return { marcar, abrir, fechar, iniciar, registrar, PROCESSOS };
})();
window.Ajuda = Ajuda;
