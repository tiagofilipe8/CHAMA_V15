// ---------------------------------------------------------------
// Tutoriais guiados de cada processo da ajuda do menu (o "?" ao lado de cada item).
//   Só apontam e explicam: não salvam nada. Seguem os fluxos de 02/12/2026 (Separar → Iniciar rota → Entregue,
//   Estoque de T.I. no Inventário, Estoque da ORCIM na aba dela). Quando a parte não está na tela (ex.: ainda não
//   tem chamado), o balão explica do mesmo jeito.
// ---------------------------------------------------------------
(() => {
  const def = (id, passos) => Ajuda.registrar(id, (nome) => Tutorial.rodar(nome, passos));
  const vis = (e) => !!e && e.getBoundingClientRect().width > 0;
  const clicar = (sel) => () => { const e = document.querySelector(sel); if (e) e.click(); };
  // clica só se a parte ainda não estiver aberta
  const abrirSe = (aberto, sel) => () => { if (!vis(document.querySelector(aberto))) clicar(sel)(); };
  const link = (sel) => () => document.querySelector(sel)?.getAttribute('href') || null;
  const meus = () => document.getElementById('nav-mine')?.getAttribute('href') || '#/mine';
  // a linha da lista (ou o cartão do quadro) leva o número do chamado em data-id
  const primeiroChamado = () => { const r = document.querySelector('#tickets-body [data-id]'); return r ? `#/tickets/${r.dataset.id}` : null; };
  const primeiraRota = link('#ro-corpo a[href^="#/rotas/"]:not([href="#/rotas/nova"])');
  // a ficha aberta (de um tutorial anterior) esconde a lista de locais em telas menores
  const fecharFicha = () => { if (window.ItemJanela && ItemJanela.aberta && ItemJanela.aberta()) ItemJanela.fechar(); };
  const abrirFicha = () => { if (!document.querySelector('.ij.ij-lado')) document.querySelector('#ig-dois .ig-slot:not(.vazio)')?.click(); };
  const abrirPedidos = () => { const b = document.querySelector('[data-abrir-todos="abrir"]'); if (b && !b.hidden) b.click(); else if (!document.querySelector('.pd-acc[open]')) document.querySelector('.pd-acc > summary')?.click(); };
  const INV = '#/inventario-teste/inventario';
  const ORC = '#/inventario-teste/orcim';

  // ---------- Menu de feedback ----------
  def('feedback-mandar', [
    { ir: '#/feedback', alvo: '.fb-intro', titulo: 'Para que serve', texto: 'Nestas semanas de teste, conte qualquer coisa sobre o sistema. Só o administrador lê.' },
    { alvo: '.fb-tipos', titulo: 'O tipo', texto: 'Dúvida, reclamação, sugestão, algo que não funcionou ou outro.' },
    { alvo: '#fb-texto', titulo: 'Escreva', texto: 'Do jeito que vier: o que você tentou fazer, o que aconteceu, o que esperava.' },
    { alvo: '#fb-tela', titulo: 'A tela', texto: 'Vai junto a tela em que você estava antes de abrir o feedback. Não é sobre ela? <b>não é sobre ela</b>.' },
    { alvo: '#fb-enviar', titulo: 'Enviar', texto: 'Pode mandar quantos quiser.' },
  ]);
  def('feedback-ler', [
    { ir: '#/feedback', alvo: '.fb-lista-card', titulo: 'Os feedbacks', texto: 'Tudo o que mandaram, do mais novo para o mais velho, com quem mandou e a tela. Cada um novo também chega no sininho.' },
    { alvo: '[data-fb-sit]', titulo: 'Não lidos ou todos', texto: 'Marque como lido o que você já viu; o número no menu mostra os não lidos.' },
  ]);

  // ---------- Abrir chamado ----------
  def('chamado-abrir', [
    { ir: '#/new', alvo: ['#nt-where-box', '#nt-where'], titulo: 'Onde está acontecendo', texto: 'O local já vem com o seu posto. Se for em outro lugar, use <b>Alterar</b>.' },
    { alvo: '#nt-cat-box', titulo: 'Do que você precisa', texto: 'Escolha o que mais parece com o problema: computador, internet, impressora, acesso...' },
    { alvo: '#nt-desc', titulo: 'Conte o que aconteceu', texto: 'Com as suas palavras: o que aconteceu, desde quando e o que você já tentou.' },
    { alvo: '#nt-impact-box', titulo: 'Está atrapalhando o trabalho?', texto: 'De <b>Requisição</b> (nada parado) até <b>Operação parada</b>. A TI atende primeiro o que está parado.' },
    { alvo: '#nt-step-4', titulo: 'Para quando precisa', texto: 'Sem pressa, até sexta, amanhã, hoje ou um dia que você escolhe.' },
    { alvo: '#btn-submit', titulo: 'Enviar', texto: 'A equipe de TI recebe na hora. Você acompanha em <b>Meus chamados</b>.' },
  ]);
  def('chamado-material', [
    { ir: '#/new', alvo: '.nt-cat-mat', titulo: 'Requisição de materiais', texto: 'Para pedir mouse, cabo, toner, papel e outros itens, escolha <b>Requisição de materiais</b>.' },
    { antes: abrirSe('#nt-mat-box', '.nt-cat-mat'), alvo: '#nt-mat-box', titulo: 'Quais materiais', texto: 'Use o <b>+</b> de cada item para a quantidade. Não achou? <b>Sugerir um item</b>.' },
    { alvo: '#nt-para-box', titulo: 'Para quem é', texto: 'Para o local do chamado, para você, para outra pessoa ou para outro local. Quando é para uma pessoa, o item fica com ela na entrega.' },
    { alvo: '#btn-submit', titulo: 'Enviar o pedido', texto: 'Você acompanha cada item em <b>Meus pedidos</b>: separado, a caminho e entregue.' },
  ]);
  def('chamado-manutencao', [
    { ir: '#/new', alvo: '.nt-cat-manut', titulo: 'Solicitar manutenção', texto: 'Para um equipamento que precisa de conserto ou revisão, escolha <b>Solicitar manutenção</b>.' },
    { antes: abrirSe('#nt-manut-box', '.nt-cat-manut'), alvo: ['#nt-manut-btn', '#nt-manut-box'], titulo: 'Qual equipamento', texto: 'Ache pela etiqueta da ORCIM, pela da empresa ou pelo nome. Mouse, teclado e toner você pede em Requisição de materiais.' },
    { alvo: '#nt-desc', titulo: 'O que está acontecendo', texto: 'Tela quebrada, não liga, precisa de revisão...' },
    { alvo: '#btn-submit', titulo: 'Enviar', texto: 'A TI busca o equipamento numa rota, conserta e devolve. Você acompanha em <b>Meus pedidos › Pedidos de manutenção</b>.' },
  ]);
  def('chamado-anexos', [
    { ir: '#/new', alvo: '#nt-pick-photo', titulo: 'Tirar foto', texto: 'No celular, tira a foto do problema na hora (a tela com erro, o cabo solto...).' },
    { alvo: '#nt-pick-files', titulo: 'Anexar arquivo', texto: 'Fotos, PDF, Word ou Excel, até 15 MB cada. Dá para mandar mais depois, na conversa do chamado.' },
  ]);

  // ---------- Meus chamados ----------
  def('meus-acompanhar', [
    { ir: meus, alvo: '#tickets-body', titulo: 'Os seus chamados', texto: 'Cada um com a situação: Novo, Atribuído, Em andamento, Em pausa, Resolvido ou Fechado.' },
    { alvo: '[data-view="calendar"]', titulo: 'Calendário', texto: 'Os chamados pelo dia em que você precisa. O sininho marca o que mudou desde a última vez.' },
    { alvo: '#tb-toggle', titulo: 'Filtros', texto: 'Por situação, urgência e local.' },
  ]);
  def('meus-conversa', [
    { ir: meus, alvo: '#tickets-body', titulo: 'Abra o chamado', texto: 'Clique no chamado para ver a conversa com a TI.' },
    { ir: primeiroChamado, alvo: '#msg-content', titulo: 'Escreva aqui', texto: 'Responda o que a TI perguntou ou conte uma novidade.', falta: 'Abra um chamado seu para ver a conversa.' },
    { alvo: ['#td-add-photo', '#td-add-att'], titulo: 'Foto e arquivo', texto: 'Mande a foto ou o arquivo que a TI pediu.' },
    { alvo: '#btn-send-msg', titulo: 'Enviar', texto: 'O técnico é avisado na hora.' },
  ]);
  def('meus-avaliar', [
    { ir: meus, alvo: '#tickets-body', titulo: 'Chamado resolvido', texto: 'Quando a TI resolve, o chamado fica <b>Resolvido</b> esperando você.' },
    { ir: primeiroChamado, alvo: ['#act-approve', '#act-reopen'], titulo: 'Aprovar e fechar', texto: 'Resolveu? <b>Aprovar e fechar</b>, com a nota do atendimento. Não resolveu? <b>Reprovar</b>. Já fechado e o problema voltou? <b>Reabrir</b> (até 3 dias).', falta: 'Os botões aparecem quando um chamado seu está Resolvido.' },
  ]);

  // ---------- Meus pedidos ----------
  def('pedidos-acompanhar', [
    { ir: '#/meus-pedidos', alvo: '[data-aba="entregas"]', titulo: 'Pedidos de entrega', texto: 'Os materiais que você pediu.' },
    { antes: clicar('[data-aba="entregas"]'), alvo: ['.mp-tempo', '#mp-corpo'], titulo: 'Onde está cada item', texto: 'Pedido → (Comprado) → <b>Separado para rota</b> → <b>A caminho do local</b> → Entregue, com a data de cada etapa e a previsão de entrega.' },
    { alvo: '[data-f="todos"]', titulo: 'Em andamento ou todos', texto: 'Os já entregues ficam em <b>Todos</b>.' },
  ]);
  def('pedidos-recebi', [
    { ir: '#/meus-pedidos', antes: clicar('[data-aba="entregas"]'), alvo: ['.mp-recebi', '#mp-corpo'], titulo: 'Recebi', texto: 'Quando o item está <b>A caminho do local</b>, aparece <b>Recebi</b>. Clique quando ele chegar: a TI é avisada e o item entra no inventário do seu local.', falta: 'O botão aparece quando um item seu está a caminho.' },
  ]);
  def('pedidos-manutencoes', [
    { ir: '#/meus-pedidos', alvo: '[data-aba="manutencoes"]', titulo: 'Pedidos de manutenção', texto: 'Os equipamentos que você mandou para conserto.' },
    { antes: clicar('[data-aba="manutencoes"]'), alvo: '#mp-corpo', titulo: 'A etapa do conserto', texto: 'A buscar, retirado, em conserto, pronto, voltando e devolvido, com a data de cada uma.' },
  ]);

  // ---------- Em atendimento ----------
  def('atend-comecar', [
    { ir: '#/atendimento', alvo: '.at-atual', titulo: 'O que você está atendendo', texto: 'O chamado que você está atendendo agora. A equipe vê no Painel o que cada um está fazendo.' },
    { alvo: ['.at-atender', '.at-pagina > .card:nth-child(2)'], titulo: 'Atender agora', texto: 'Escolha o próximo na lista (do mais urgente para o menos) e clique em <b>Atender agora</b>. Novo ou Atribuído passa para Em andamento.' },
  ]);
  def('atend-pausar', [
    { ir: '#/atendimento', alvo: ['#at-parar', '.at-atual'], titulo: 'Pausar', texto: '<b>Pausar</b> para de contar o atendimento. Para voltar, <b>Atender agora</b> no mesmo chamado.', falta: 'O botão aparece quando você está atendendo um chamado.' },
  ]);
  def('atend-fechar', [
    { ir: '#/atendimento', alvo: ['.at-atual a.btn', '.at-atual'], titulo: 'Abra o chamado', texto: 'Abra o chamado que você está atendendo.' },
    { ir: link('.at-atual a[href^="#/tickets/"]'), alvo: '#act-resolve', titulo: 'Resolver ou fechar', texto: 'Conte o que foi feito e avalie quem abriu (perguntas rápidas). Quem abriu confirma e dá a nota; se não resolveu, reabre em até 3 dias.', falta: 'Abra o chamado que você está atendendo para ver o botão.' },
  ]);

  // ---------- Chamados ----------
  def('tickets-achar', [
    { ir: '#/tickets', alvo: '#f-q', titulo: 'Buscar', texto: 'Pelo número, pelo título, pelo local ou pela pessoa.' },
    { alvo: '#tb-toggle', titulo: 'Filtros', texto: 'Situação, urgência, local e técnico.' },
  ]);
  def('tickets-assumir', [
    { ir: '#/tickets', alvo: '#tickets-body', titulo: 'Os novos', texto: 'Os chamados <b>Novos</b> ainda não têm técnico.' },
    { ir: primeiroChamado, alvo: ['#act-take', '#act-assign'], titulo: 'Assumir ou passar', texto: '<b>Assumir</b> fica com você; <b>Escolher</b> passa para outro técnico.', falta: 'Abra um chamado novo para ver os botões.' },
  ]);
  def('tickets-vistas', [
    { ir: '#/tickets', alvo: '[data-view="list"]', titulo: 'Lista', texto: 'Uma linha por chamado, para achar rápido.' },
    { alvo: '[data-view="board"]', titulo: 'Quadro', texto: 'Uma coluna por situação.' },
    { alvo: '[data-view="calendar"]', titulo: 'Calendário', texto: 'Os chamados pelo dia em que precisam ficar prontos.' },
  ]);
  def('tickets-calendario', [
    { ir: '#/tickets', antes: clicar('[data-view="calendar"]'), alvo: '#tickets-body', titulo: 'Calendário', texto: 'Cada dia com as bolinhas da urgência dos chamados.' },
    { alvo: ['#tickets-body select', '#tickets-body'], titulo: 'Por posto', texto: 'Escolha o posto na lista da direita: aparecem a chave (manutenção), a caixinha (entregas), os chamados abertos e o fogo do score.' },
  ]);
  def('equipe-ver', [
    { ir: '#/team-tickets', alvo: ['#tickets-body', '#view'], titulo: 'Chamados da equipe', texto: 'O que as pessoas da sua equipe abriram, para acompanhar.' },
  ]);

  // ---------- Painel e score ----------
  def('painel-ler', [
    { ir: '#/dashboard', alvo: ['.dp-ind', '#view'], titulo: 'Os números do dia', texto: 'Abertos, vencidos, urgências e o que precisa ficar pronto.' },
    { alvo: ['.dp-tec', '#view'], titulo: 'A equipe', texto: 'O que cada técnico está atendendo agora e o mais urgente da fila de cada um.' },
    { alvo: '#btn-refresh', titulo: 'Atualizar', texto: 'O painel se atualiza sozinho; este botão atualiza na hora.' },
  ]);
  def('painel-novos', [
    { ir: '#/dashboard', alvo: ['.dp-novo-l', '.dp-dist-tit', '#view'], titulo: 'Novos sem técnico', texto: 'Os chamados novos que ainda não têm técnico.' },
    { alvo: ['.dp-tec', '#view'], titulo: 'Para quem passar', texto: 'Veja quem está livre e, no chamado, use <b>Escolher</b> para passar para ele.' },
  ]);
  def('urgencia-entender', [
    { ir: '#/urgencia', alvo: ['.ur-formula', '.ur-escala', '#view'], titulo: 'Como o score soma', texto: 'Cada chamado aberto soma pela urgência e pelo tempo; operação parada pesa mais.' },
    { alvo: ['.ur-loc', '.ur-linha', '#view'], titulo: 'Os postos', texto: 'Do mais urgente para o menos. O posto pega fogo quando passa do limite.' },
  ]);
  def('urgencia-parada', [
    { ir: '#/urgencia', alvo: ['.ur-em-chamas', '.ur-fogo', '.ur-loc', '#view'], titulo: 'Operação parada', texto: 'Os postos em chamas têm chamado de operação parada: comece por eles. Enquanto houver um aberto, o ícone do Score no menu vira fogo.' },
    { alvo: 'a[href="#/rotas/nova"]', titulo: 'Montar rota', texto: 'Dá para montar a rota direto daqui, já pelos mais urgentes.' },
  ]);

  // ---------- Rotas ----------
  def('rotas-montar', [
    { ir: '#/rotas', alvo: 'a[href="#/rotas/nova"]', titulo: 'Montar rota', texto: 'Começa aqui.' },
    { ir: '#/rotas/nova', alvo: ['.ro-passo-bt[data-ir="1"]', '#ro-dia'], titulo: '1. Dia e técnico', texto: 'Escolha o dia (hoje, amanhã ou outro) e o técnico.' },
    { alvo: '.ro-passo-bt[data-ir="2"]', titulo: '2. Locais e ordem', texto: 'Os locais (pelo mapa ou pela lista) e a ordem de visita; o sistema sugere a ordem pela urgência.' },
    { alvo: '.ro-passo-bt[data-ir="3"]', titulo: '3. O que levar e agendar', texto: 'Confira o que vai em cada parada e clique em <b>Agendar rota</b>. Quem é dos locais é avisado.' },
  ]);
  def('rotas-mapa', [
    { ir: '#/rotas/nova', antes: () => { clicar('[data-dia]')(); clicar('.ro-passo-bt[data-ir="2"]')(); }, alvo: ['#ro-mapa', '#ro-tela'], titulo: 'O mapa', texto: 'Clique num local do mapa para pôr ou tirar da rota. A cor é a urgência do local.' },
    { alvo: ['#ro-add', '#ro-ordem', '#ro-tela'], titulo: 'A lista', texto: 'Também dá para pôr pelo nome e arrastar para mudar a ordem.' },
  ]);
  def('rotas-levar', [
    { ir: '#/rotas', alvo: '#ro-corpo', titulo: 'Abra a rota', texto: 'Na agenda, clique na rota do dia.' },
    { ir: primeiraRota, alvo: ['.ro-levar-parada', '.ro-parada'], titulo: 'O que levar', texto: 'Em cada parada, o que vai: só o que está <b>Separado para rota</b>. Desmarque o que fica para outra rota.', falta: 'Abra uma rota para ver o que levar.' },
    { alvo: ['.ro-separar', '.ro-lv-item.indisp', '.ro-levar-parada'], titulo: 'Separar ali mesmo', texto: 'Item ainda como Pedido que tem no Estoque da ORCIM mostra <b>Separar</b>: ele sai da ORCIM e já entra na rota.' },
  ]);
  def('rotas-concluir', [
    { ir: '#/rotas', alvo: '#ro-corpo', titulo: 'Abra a rota', texto: 'Na agenda, clique na rota do dia.' },
    { ir: primeiraRota, alvo: ['#ro-comecar', '.ro-cab'], titulo: 'Iniciar rota', texto: 'No dia, ao sair: os itens separados e marcados ficam <b>A caminho do local</b> e quem pediu é avisado.', falta: 'Abra uma rota para ver o botão.' },
    { alvo: ['[data-entregue]', '.ro-paradas'], titulo: 'Em cada parada', texto: '<b>Entregue</b> (em uso ou no Estoque de T.I.) ou <b>Não entregue</b> com o motivo: volta para separado e vai na próxima rota.' },
    { alvo: ['#ro-concluir', '.ro-cab'], titulo: 'Concluir', texto: 'No fim do dia, <b>Concluir rota</b>. A rota que passa do dia sem concluir fecha sozinha e dá para reagendar.' },
  ]);
  def('rotas-agenda', [
    { ir: '#/rotas', alvo: ['[data-vista="lista"]', '#ro-corpo'], titulo: 'A agenda das rotas', texto: 'Em <b>Próximas</b>, as rotas de hoje e dos próximos dias; em <b>Mês</b>, o calendário. Cada rota mostra o dia, os locais e o técnico. Quem monta as rotas é a ORCIM.' },
    { alvo: ['.ro-cartao', '#ro-corpo'], titulo: 'Cada rota', texto: 'Os locais na ordem da visita. Quando a rota passa no seu local, ela fica marcada.' },
  ]);
  def('visitas-ver', [
    { ir: '#/visitas', alvo: ['.ag-dia.hoje', '#ro-corpo'], titulo: 'As visitas da TI', texto: 'Os dias em que a TI passa no seu local. Você é avisado quando marcam, mudam ou cancelam.' },
  ]);

  // ---------- Inventário ----------
  def('inv-achar', [
    { ir: INV, antes: fecharFicha, alvo: '#ig-q', titulo: 'Buscar', texto: 'Pelo nome, pela etiqueta da ORCIM, pela etiqueta da empresa ou pelo nº de série, em todos os locais.' },
    { alvo: ['#ig-lado', '#ig-locais'], titulo: 'Por local ou pessoa', texto: 'Ou escolha o local na lista (a aba <b>Pessoas</b> mostra o que fica com cada pessoa).' },
    { alvo: ['#ig-ativo .ig-abas', '#ig-ativo'], titulo: 'Categorias', texto: 'Os ícones filtram pela categoria; os nomes embaixo, pelo tipo.' },
  ]);
  def('inv-ficha', [
    { ir: INV, alvo: ['#ig-dois .ig-slot:not(.vazio)', '#ig-dois'], titulo: 'Clique no item', texto: 'A ficha abre ao lado e a tela continua usável. Clicar em outro item troca a ficha.' },
    { antes: abrirFicha, alvo: ['.ij-abas', '.ij'], titulo: 'A ficha', texto: 'Resumo, Manutenção, Fotos, Técnico, Acesso e Histórico.', falta: 'Escolha um local com itens.' },
    { alvo: ['.ij-acoes', '.ij'], titulo: 'O que dá para fazer', texto: 'Editar, Pedir manutenção, Tirar do estoque e Transferir.' },
  ]);
  def('inv-mover', [
    { ir: INV, antes: fecharFicha, alvo: '#ig-dois', titulo: 'Ativo e Estoque de T.I.', texto: 'À esquerda o que está em uso no local; à direita o que está guardado no Estoque de T.I. do local.' },
    { alvo: ['#ig-dois .ig-slot:not(.vazio)', '#ig-ativo'], titulo: 'Arraste', texto: 'Do Estoque para o Ativo (passa a ser usado) ou do Ativo para o Estoque (fica guardado).' },
    { alvo: ['#ig-lado', '#ig-locais'], titulo: 'Para outro local ou pessoa', texto: 'Solte o item num local da lista ou numa pessoa (aba Pessoas).' },
    { alvo: '#ig-log-bt', titulo: 'Log', texto: 'Tudo o que foi movido, por quem e quando.' },
  ]);
  def('inv-baixa', [
    { ir: INV, antes: fecharFicha, alvo: ['#ig-estoque', '#ig-dois'], titulo: 'Estoque de T.I.', texto: 'Os itens guardados no local.' },
    { alvo: ['#ig-estoque .ig-slot:not(.vazio)', '#ig-estoque'], titulo: 'Tirar do estoque', texto: 'Arraste para o Ativo, ou abra a ficha e use <b>Tirar do estoque</b> dizendo o motivo. Fica no histórico do item.' },
  ]);
  def('inv-etiqueta', [
    { ir: INV, alvo: ['#ig-dois .ig-slot:not(.vazio)', '#ig-dois'], titulo: 'O item', texto: 'Item sem a etiqueta da ORCIM mostra o aviso na ficha.' },
    { antes: abrirFicha, alvo: ['.iv-aviso-etq', '.ij'], titulo: 'Preencher a etiqueta', texto: 'O aviso amarelo <b>Falta a etiqueta da ORCIM</b> tem o campo para preencher ali mesmo, depois de colar a etiqueta.', falta: 'Escolha um local com itens.' },
  ]);
  def('inv-manutencao', [
    { ir: INV, antes: abrirFicha, alvo: ['.ij-acoes', '.ij', '#ig-dois'], titulo: 'Pedir manutenção', texto: 'Na ficha do item, <b>Pedir manutenção</b> abre o chamado de conserto já com o item.' },
    { ir: '#/inventario-teste/manutencao', alvo: '#jm-quadro', titulo: 'Acompanhar', texto: 'A manutenção aparece na aba Manutenção, na coluna da etapa.' },
  ]);
  def('inv-novo', [
    { ir: INV, antes: fecharFicha, alvo: ['#ig-lado', '#ig-locais'], titulo: 'Escolha o local', texto: 'Ou a pessoa que vai ficar com o item.' },
    { alvo: '#ig-novo-bt', titulo: 'Novo item', texto: 'Já vem com o local (ou a pessoa) escolhido. Equipamento pede os campos técnicos da categoria; o item tem sempre um local ou uma pessoa.' },
  ]);

  // ---------- Pedidos ----------
  def('pedidos-lista', [
    { ir: '#/pedidos', alvo: ['.pd-acc', '#pd-lista'], titulo: 'Cada chamado numa linha', texto: 'O local, quem pediu, os itens e uma bolinha por item com a etapa. Clique na linha para abrir os itens.' },
    { alvo: '#pd-resumo', titulo: 'Filtros', texto: 'Clique numa etapa, num tipo ou em <b>Sem preço</b> para ver só aquilo.' },
  ]);
  def('pedidos-atender', [
    { ir: '#/pedidos', antes: abrirPedidos, alvo: ['.pd-prox[data-prox="atender"]', '.pd-prox', '#pd-lista'], titulo: 'Atender', texto: 'Clique no item (ou em <b>Atender</b>) e diga de onde ele sai.' },
    { alvo: ['.pd-acc[open] .pd-itens', '#pd-lista'], titulo: 'Três caminhos', texto: '<b>Tem no estoque do local</b> (dá baixa e quem pediu pega lá), <b>Separar para a rota</b> (sai do Estoque da ORCIM na hora) ou <b>Comprar</b> (entra no inventário com o preço).' },
  ]);
  def('pedidos-receber', [
    { ir: '#/pedidos', antes: abrirPedidos, alvo: ['.pd-prox[data-prox="receber"]', '#pd-lista'], titulo: 'Receber', texto: 'Quando o que foi comprado chega na ORCIM: preço, fornecedor e nota; se for equipamento, uma ficha por unidade (nº de série obrigatório; a etiqueta pode ficar para depois).', falta: 'O botão aparece nos itens comprados.' },
    { alvo: ['.pd-acc[open] .pd-itens', '#pd-lista'], titulo: 'Depois', texto: 'O item fica <b>Separado para rota</b> e vai na próxima rota do local.' },
  ]);
  def('pedidos-entregar', [
    { ir: '#/pedidos', antes: abrirPedidos, alvo: ['.pd-prox[data-prox="verrota"]', '.pd-prox[data-prox="montar"]', '#pd-lista'], titulo: 'Separado → rota', texto: 'O item separado mostra a rota que vai levar (<b>Rota N</b>) ou <b>Montar rota</b>.' },
    { ir: '#/rotas', alvo: '#ro-corpo', titulo: 'Na rota', texto: 'Ao <b>Iniciar rota</b>, fica a caminho do local; na parada, <b>Entregue</b> ou <b>Não entregue</b>. Quem pediu também pode confirmar com <b>Recebi</b>.' },
  ]);
  def('pedidos-preco', [
    { ir: '#/pedidos', alvo: ['[data-sem-preco]', '#pd-resumo'], titulo: 'Sem preço', texto: 'Mostra só o que ainda não tem preço. O preço também entra no <b>Receber</b>.', falta: 'O filtro aparece quando tem item sem preço.' },
  ]);

  // ---------- Estoque da ORCIM ----------
  def('orcim-registrar2', [
    { ir: ORC, alvo: '#ig-novo-bt', titulo: 'Registrar item', texto: 'Cadastra um item no Estoque da ORCIM, livre para os postos.' },
  ]);
  def('orcim-enviar2', [
    { ir: ORC, antes: () => { fecharFicha(); clicar('[data-orcaba="livre"]')(); }, alvo: ['#ig-estoque .ig-grade', '#ig-estoque'], titulo: 'Os itens livres', texto: 'Na aba <b>Livre</b>, o que a ORCIM tem.' },
    { alvo: ['#ig-lado', '#ig-locais'], titulo: 'Arraste para o local', texto: 'Solte o item no local da lista: pergunta se fica guardado no Estoque de T.I. ou já em uso. Para um chamado, use <b>Separar</b> no pedido.' },
  ]);
  def('orcim-separado2', [
    { ir: ORC, alvo: '.ig-situ', titulo: 'As situações', texto: '<b>Todos</b>, <b>Livre</b>, <b>Separado p/ chamados</b> (reservado, esperando a rota), <b>Em conserto</b> e <b>Chegando</b> (comprado).' },
    { antes: clicar('[data-orcaba="todos"]'), alvo: ['#ig-estoque .ig-situ-selo', '#ig-estoque .ig-grade'], titulo: 'O selo no item', texto: 'Em <b>Todos</b>, o selo no canto do item diz a situação, na mesma cor da aba: caixa verde (livre), ingresso azul (separado), carrinho roxo (chegando) e a chave (em conserto).' },
    { antes: clicar('[data-orcaba="separado"]'), alvo: ['#ig-estoque .ig-grade', '#ig-estoque'], titulo: 'Separado', texto: 'Agrupado pelo posto de destino, com a rota que vai levar.' },
  ]);

  // ---------- Manutenção e relatório ----------
  def('jmanut-pedir', [
    { ir: '#/inventario-teste/manutencao', alvo: '#jm-pedir', titulo: 'Pedir manutenção', texto: 'Escolha o item e conte o problema: vira um chamado de manutenção.' },
  ]);
  def('jmanut-etapa', [
    { ir: '#/inventario-teste/manutencao', alvo: '#jm-quadro', titulo: 'O quadro', texto: 'Uma coluna por etapa: A buscar, Retirado, Em conserto, Pronto, Voltando e Devolvido.' },
    { alvo: ['#jm-quadro .ig-slot:not(.vazio)', '#jm-quadro'], titulo: 'Mudar a etapa', texto: 'Arraste o item para a próxima coluna; quem pediu é avisado.' },
    { alvo: '#jm-locais', titulo: 'Por local', texto: 'Filtre pelo local.' },
  ]);
  def('jrel-ler', [
    { ir: '#/inventario-teste/relatorio', alvo: '[data-dias]', titulo: 'Período', texto: '30 dias, 90 dias ou 1 ano.' },
    { alvo: '[data-escopo]', titulo: 'O que entra', texto: 'O inventário todo ou só o estoque.' },
    { alvo: '#jr-corpo', titulo: 'O placar', texto: 'Placar dos postos, retiradas por motivo e por mês, e a coleção por categoria.' },
  ]);

  // ---------- Relatórios ----------
  def('causas-ver', [
    { ir: '#/causas', alvo: ['#cz-posto', '#cz-ano'], titulo: 'Filtros', texto: 'Período, ano, mês e posto.' },
    { alvo: ['[data-modo]', '#cz-corpo'], titulo: 'Total, por posto, por razão', texto: 'Escolha uma causa e veja o ranking dos postos.' },
  ]);
  def('causas-notas', [
    { ir: '#/causas', alvo: '#cz-corpo', titulo: 'As notas', texto: 'Como quem abriu avaliou os atendimentos e como a equipe avaliou quem abriu.' },
  ]);
  def('rel-pdf', [
    { ir: '#/relatorios', alvo: '[data-preset]', titulo: 'Período', texto: 'Este mês, mês passado, últimos 3 meses, este ano...' },
    { alvo: ['#rl-ent', '#rl-posto'], titulo: 'Empresa e local', texto: 'Tudo ou só uma empresa ou local.' },
    { alvo: '#rl-ver', titulo: 'Prévia', texto: 'Veja antes de baixar.' },
    { alvo: '#rl-pdf', titulo: 'Baixar PDF', texto: 'O relatório pronto para mandar ou imprimir.' },
  ]);
  def('chat-conversar', [
    { ir: '#/chat', alvo: '#view', titulo: 'Conversas', texto: 'Mande mensagem para uma pessoa ou um grupo da equipe.' },
  ]);

  // ---------- Locais e cadastros ----------
  def('emp-editar', [
    { ir: '#/admin/entities', alvo: ['.ent-edit', '#ent-grid'], titulo: 'Editar', texto: 'Nome, contatos e logo da empresa.' },
    { alvo: '[data-aba-ent]', titulo: 'Base da ORCIM', texto: 'Na aba <b>Base da ORCIM</b>, o endereço de onde as rotas saem.' },
  ]);
  def('loc-cadastrar', [
    { ir: '#/admin/locations', alvo: '#btn-new-loc', titulo: 'Nova localização', texto: 'Posto, restaurante ou escritório, com o endereço.' },
    { alvo: '#l-body', titulo: 'A lista', texto: 'O lápis edita; o outro botão desativa o local.' },
  ]);
  def('loc-mapa', [
    { ir: '#/admin/locations', alvo: ['.l-edit', '#l-body'], titulo: 'Pôr no mapa', texto: 'Ao editar o local, ponha a latitude e a longitude: é o que as rotas usam no mapa e na distância.' },
  ]);
  def('usu-cadastrar', [
    { ir: '#/admin/users', alvo: '#btn-new-user', titulo: 'Novo usuário', texto: 'Nome, usuário, perfil (Técnico, Gestor, Usuário...), empresa e local.' },
    { alvo: ['#u-q', '#u-role'], titulo: 'Achar', texto: 'Busque pelo nome ou filtre pelo perfil.' },
  ]);
  def('usu-perfil', [
    { ir: '#/admin/users', alvo: ['.u-edit', '#u-body'], titulo: 'Mudar o perfil', texto: 'No lápis, escolha o perfil da pessoa.' },
    { ir: '#/admin/roles', alvo: '#pv-role', titulo: 'O que cada perfil faz', texto: 'Em <b>Perfis e permissões</b>, com a prévia de como cada perfil vê o sistema.' },
  ]);
  def('mat-cadastrar', [
    { ir: '#/admin/materials', alvo: '[data-ir]', titulo: 'Os tipos', texto: 'Equipamentos, periféricos e consumíveis.' },
    { alvo: '#btn-new-mat', titulo: 'Novo material', texto: 'Nome, foto e o tipo: é o que aparece em Requisição de materiais.' },
    { alvo: '#mat-body', titulo: 'Sugestões', texto: 'O que alguém sugeriu ao pedir aparece para você cadastrar.' },
  ]);
  def('cat-criar', [
    { ir: '#/admin/categories', alvo: '#op-chips', titulo: 'Perfis de opções', texto: 'Cada empresa usa um perfil com as categorias do Abrir chamado.' },
    { alvo: ['#cat-tabs', '#cat-tab-body'], titulo: 'Categorias e opções', texto: 'As categorias e as opções de cada uma.' },
  ]);
  def('perfis-ajustar', [
    { ir: '#/admin/roles', alvo: ['#view table', '#view'], titulo: 'As permissões', texto: 'Marque o que cada perfil pode ver e fazer.' },
    { alvo: '#pv-start', titulo: 'Prévia', texto: 'Veja o sistema como aquele perfil vê.' },
    { alvo: '#rp-save', titulo: 'Salvar', texto: 'As mudanças valem na hora.' },
  ]);
  def('config-mudar', [
    { ir: '#/admin/settings', alvo: '#s-appname', titulo: 'Nome e visual', texto: 'O nome, a logo e o fundo da tela de entrar.' },
    { alvo: '#s-notify-email', titulo: 'Avisos', texto: 'E-mail e WhatsApp para a equipe e para quem abriu o chamado.' },
    { alvo: '#btn-save-settings', titulo: 'Salvar', texto: 'Grava as configurações.' },
  ]);
  def('sgo-chave', [
    { ir: '#/admin/integracao', alvo: '#ig-url', titulo: 'O endereço', texto: 'O endereço que o SGO usa para abrir chamados aqui.' },
    { alvo: '[data-acao]', titulo: 'Gerar a chave', texto: 'Gere a chave e passe para o pessoal do SGO.' },
    { alvo: '#ig-salvar', titulo: 'As regras', texto: 'A nota e a urgência de cada tipo de pedido do SGO.' },
  ]);
})();
