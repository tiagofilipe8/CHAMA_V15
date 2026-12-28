// ---------------------------------------------------------------
// app.js — bootstrap, roteamento, socket e shell da aplicacao
// ---------------------------------------------------------------

// Menu lateral montado a partir das permissoes do perfil
//  - no topo: Abrir chamado (destaque) e Meus chamados (com sininho de novidade)
//  - Atendimento: chamados, painel, score de urgência e rotas
//  - Relatórios: relatórios em PDF, relatório de ocorrências (23/12/2026), causas e notas, autoatendimento
//  - Equipamentos: o Inventário (modo jogo) e as outras abas do modo jogo
//  - Locais: localizacoes (empresa > posto)
//  - Cadastros: usuarios, empresas, materiais, categorias
//  - Sistema: perfis e permissoes, configuracoes (so o Administrador Mestre)
function buildNav(u) {
  const can = (perm) => Roles.can(u, perm);
  const master = Roles.isMaster(u);
  const client = Roles.isClient(u);
  const items = [];
  const grupo = (titulo, g, lista) => {
    if (lista.length) items.push({ group: titulo, g }, ...lista.map((i) => ({ ...i, g })));
  };

  // Menu de feedback: bem no topo, só nas semanas de teste (07/12/2026). Aparece enquanto houver um teste marcado
  //   para hoje (o mestre cria no próprio menu, com nome e datas), mostrando o nome e as datas, e some sozinho quando
  //   o teste acaba (TesteDoDia.carregar refaz o menu na virada do dia). Só o administrador mestre lê os feedbacks;
  //   ele sempre vê o menu (cria os testes e lê o que chegou), com "só você vê" fora dos testes.
  //   Desligado em Configurações, some para todos, menos o mestre.
  const tt = window.TESTE_ATUAL || {};
  const emTeste = window.FEEDBACK_LIGADO !== false && !!tt.atual;
  if (emTeste || Roles.isMaster(u)) {
    const desc = window.FEEDBACK_LIGADO === false ? 'Desligado para os outros (Configurações)'
      : tt.atual ? `Teste: ${tt.atual.nome} · ${TesteDoDia.rotulo(tt.atual, tt.hoje)}`
        : tt.proximo ? `Só você vê · próximo teste: ${tt.proximo.nome} · ${TesteDoDia.rotulo(tt.proximo)}`
          : 'Só você vê: nenhum teste marcado';
    items.push({ feedback: true, href: '#/feedback', icon: 'bi-megaphone', label: 'Menu de feedback', desc, teste: emTeste });
  }
  // Abrir chamado: a acao principal do sistema, sempre no topo do menu e em destaque
  if (can('ticket.create')) items.push({ cta: true, href: '#/new', icon: 'bi-plus-lg', label: 'Abrir chamado' });
  // Meus chamados (os que abri e os que estao comigo), logo abaixo, com sininho de novidade.
  // Para o cliente a lista "Chamados" ja e a dele: o atalho aponta para ela e ela sai do grupo.
  const listaJaEMinha = client || (!can('ticket.view_all') && !can('ticket.view_company'));
  items.push({ top: true, href: listaJaEMinha ? '#/tickets' : '#/mine', icon: 'bi-ticket-detailed', label: 'Meus chamados' });
  // (21/12/2026) as abas de Meus chamados (Abertos por mim, Como observador) ficam só no alto da tela, não no menu
  // Meus pedidos: os pedidos de material que eu fiz, com sininho quando mudam (a caminho, chegou, entregue...)
  if (can('ticket.create')) {
    // (21/12/2026) dois itens separados no menu: os pedidos de entrega (Meus pedidos) e os pedidos de manutenção
    items.push({ pedidos: true, href: '#/meus-pedidos?aba=entrega', icon: 'bi-bag-check', label: 'Meus pedidos' });
    if (Inv.ligado()) items.push({ topo: true, id: 'nav-manut', href: '#/meus-pedidos?aba=manutencoes', icon: 'bi-tools', label: 'Pedidos de manutenção' });
  }
  // Em atendimento (quem atende chamados): o chamado que a pessoa está atendendo agora
  if (Atendimento.pode(u)) items.push({ atend: true, href: '#/atendimento', icon: 'bi-play-circle', label: 'Em atendimento' });
  // Chat interno (todo mundo), com a bolinha de mensagens não lidas
  if (window.CHAT_LIGADO) items.push({ chat: true, href: '#/chat', icon: 'bi-chat-dots', label: 'Chat' });

  // Atendimento: Chamados primeiro (a tela de trabalho, com os "N novos"), o Painel (a visão do momento),
  //   o Score de urgência (onde tem "incêndio" de operação parada) e as Rotas
  const atendimento = [];
  const ticketsLabel = can('ticket.view_all') ? 'Lista de chamados' : 'Chamados da empresa';
  if (!listaJaEMinha) atendimento.push({ chamados: true, href: '#/tickets', icon: 'bi-journal-text', label: ticketsLabel });
  if (client && can('ticket.view_company')) atendimento.push({ href: '#/team-tickets', icon: 'bi-people', label: 'Chamados da equipe' });
  if (can('dashboard.view')) atendimento.push({ href: '#/dashboard', icon: 'bi-speedometer2', label: 'Painel' });
  if (can('dashboard.view')) atendimento.push({ href: '#/urgencia', icon: 'bi-fire', label: 'Score de urgência' });
  // (21/12/2026) Ocorrências: o que deu errado nos locais (quem causou, o que aconteceu); só a equipe da ORCIM
  if (['admin', 'moderator', 'technician'].includes(u.role)) atendimento.push({ href: '#/ocorrencias', icon: 'bi-exclamation-triangle', label: 'Ocorrências' });
  // (21/12/2026) Pedidos: os pedidos de material dos chamados (cotar, comprar, entregar) ficam em Atendimento, logo antes das Rotas que os levam
  if (!Roles.semInventario(u) && can('inventory.view') && !Roles.restritoALocais(u)) atendimento.push({ href: '#/pedidos', icon: 'bi-cart3', label: 'Pedidos' });
  // (21/12/2026) Manutenção (itens a buscar, em conserto, voltando): também em Atendimento, logo depois dos Pedidos
  if (Inv.ligado() && !Roles.semInventario(u) && (can('inventory.view') || can('stock.withdraw'))) atendimento.push({ href: '#/inventario-teste/manutencao', icon: 'bi-tools', label: 'Manutenção' });
  // Rotas: agenda (hoje e próximos dias), montar rota e a página de cada rota; o contador mostra as rotas de hoje
  if (can('dashboard.view')) atendimento.push({ rotas: true, href: '#/rotas', icon: 'bi-signpost-split', label: 'Rotas' });
  // quem não vê o painel (gestor, usuário): as visitas da TI planejadas para o seu local
  if (!can('dashboard.view')) atendimento.push({ href: '#/visitas', icon: 'bi-truck', label: 'Visitas da TI' });
  // so um item: fica solto, sem titulo de grupo
  if (atendimento.length === 1) items.push({ ...atendimento[0], g: 'g-solto' });
  else grupo('Atendimento', 'g-atend', atendimento);

  // (23/12/2026) Entregas: registrar uma entrega sem chamado, ver todas com o código conferido e tirar o relatório.
  //   A equipe da ORCIM vê tudo; o Gestor vê as da empresa dele; o Usuário vê as dele em Meus pedidos
  const entregas = [];
  const equipe = ['admin', 'moderator', 'technician'].includes(u.role);
  if (equipe && can('inventory.manage')) entregas.push({ href: '#/entregas/nova', icon: 'bi-box-arrow-in-down', label: 'Nova entrega' });
  if (equipe || Roles.isManager(u)) {
    entregas.push({ href: '#/entregas', icon: 'bi-clipboard-check', label: 'Entregas feitas' });
    if (can('dashboard.view')) entregas.push({ href: '#/relatorio-entregas', icon: 'bi-file-earmark-pdf', label: 'Relatório de entregas' });
  }
  grupo('Entregas', 'g-entregas', entregas);

  // Equipamentos: só o estilo jogo e as suas subcategorias (as mesmas abas do topo da tela: Inventário,
  //   Estoque da ORCIM e Relatório; os Pedidos e a Manutenção ficam em Atendimento desde 21/12/2026). As telas antigas (Inventário da Empresa, Estoque de T.I., Pedidos,
  //   Itens em manutenção, Estoque da ORCIM e Relatório de inventário) saíram do menu, mas continuam abrindo pelos links.
  const equip = [];
  // perfil Usuário: vê o inventário e as manutenções só do local do seu cadastro
  const doLocal = Roles.restritoALocais(u);
  // (09/12/2026) o perfil Usuário não vê o inventário da empresa (os pedidos de manutenção ficam em Meus pedidos)
  // (22/12/2026) desligado em Configurações: o grupo inteiro some (os dados ficam guardados)
  if (Inv.ligado() && !Roles.semInventario(u) && (can('inventory.view') || can('stock.withdraw'))) {
    // o Inventário (a aba Inventário do modo jogo) e, ligadas pelo "L", as outras abas do modo jogo
    equip.push({ href: '#/inventario-teste/inventario', icon: 'bi-controller', label: 'Inventário da empresa' });
    // Estoque da ORCIM (o estoque da equipe da ORCIM): logo abaixo, na mesma ordem das abas do topo, com o ícone cor de papelão
    if (can('inventory.manage') && (master || can('ticket.view_all'))) equip.push({ cor: 'cor-orcim', href: '#/inventario-teste/orcim', icon: 'bi-boxes', label: 'Estoque da ORCIM', sub: true });
    if (can('stock.report')) equip.push({ href: '#/inventario-teste/relatorio', icon: 'bi-bar-chart-line', label: 'Relatório', sub: true });
  }
  grupo('Equipamentos', 'g-equip', equip);

  // Consulta Operacional (09/12/2026): o que o posto confere antes de chamar a TI, para todos os perfis
  grupo('Consulta Operacional', 'g-consulta', [
    { href: '#/consulta/internet', icon: 'bi-speedometer2', label: 'Teste de internet' },
    { href: '#/consulta/sefaz', icon: 'bi-receipt', label: 'SEFAZ MG (nota fiscal)' },
    // (14/12/2026) só a equipe da ORCIM: quem está com o sistema aberto e o teste de internet a distância
    ...(['admin', 'moderator', 'technician'].includes(u.role) ? [{ href: '#/consulta/online', icon: 'bi-broadcast', label: 'Quem está online' }] : []),
  ]);

  // Relatórios (23/12/2026: em ordem de uso): o PDF com tudo, o de ocorrências (só a ORCIM), e as telas de causas e de autoatendimento
  const relatorios = [];
  if (can('dashboard.view')) relatorios.push({ href: '#/relatorios', icon: 'bi-file-earmark-pdf', label: 'Relatórios em PDF' });
  if (can('dashboard.view') && ['admin', 'moderator', 'technician'].includes(u.role)) relatorios.push({ href: '#/relatorio-ocorrencias', icon: 'bi-exclamation-triangle', label: 'Relatório de ocorrências' });
  if (can('dashboard.view') && can('ticket.rating')) relatorios.push({ href: '#/causas', icon: 'bi-clipboard-data', label: 'Causas e notas' });
  // (07/12/2026) Autoatendimento: quem resolveu sem abrir chamado (Antes de abrir), pedidos incluídos, reserva e observadores
  if (can('dashboard.view')) relatorios.push({ href: '#/autoatendimento', icon: 'bi-stars', label: 'Autoatendimento' });
  grupo('Relatórios', 'g-rel', relatorios);

  // Locais: Empresas e, logo abaixo (ligada por um "L"), as Localizações de cada empresa
  const locais = [];
  if (master) locais.push({ href: '#/admin/entities', icon: 'bi-building', label: window.EMPRESA_UNICA ? 'Dados da empresa' : 'Empresas' });
  if (can('locations.manage')) locais.push({ href: '#/admin/locations', icon: 'bi-geo-alt', label: 'Localizações', sub: master });
  grupo('Locais', 'g-locais', locais);

  const cadastros = [];
  if (can('users.manage')) cadastros.push({ href: '#/admin/users', icon: 'bi-people', label: 'Usuários' });
  // Materiais e, ligados por um "L", os 3 tipos: consumíveis, equipamentos (com etiqueta) e periféricos
  if (can('materials.manage')) {
    cadastros.push({ href: '#/admin/materials', icon: 'bi-box-seam', label: 'Materiais' });
    cadastros.push({ href: '#/admin/materials?tipo=equipamento', icon: 'bi-pc-display', label: 'Equipamentos', sub: true });
    cadastros.push({ href: '#/admin/materials?tipo=periferico', icon: 'bi-mouse2', label: 'Periféricos', sub: true });
    cadastros.push({ href: '#/admin/materials?tipo=consumivel', icon: 'bi-droplet-half', label: 'Consumíveis', sub: true });
    if (Inv.ligado()) cadastros.push({ href: '#/admin/materials?ver=categorias', icon: 'bi-tags', label: 'Categorias', sub: true });
  }
  if (master) cadastros.push({ href: '#/admin/categories', icon: 'bi-diagram-3', label: 'Categorias e opções' });
  grupo('Cadastros', 'g-cad', cadastros);

  // Pop-ups de avisos (03/12/2026): toda a equipe da ORCIM configura; o Relatório de votos fica logo abaixo
  const popups = ['admin', 'moderator', 'technician'].includes(u.role) ? [
    { href: '#/avisos', icon: 'bi-window-stack', label: 'Configurar pop-up de avisos' },
    { href: '#/avisos/relatorio', icon: 'bi-hand-thumbs-up', label: 'Relatório de votos', sub: true },
  ] : [];
  // (16/12/2026) Painel de UX: cliques, mapas de calor e erros de cada tela (equipe da ORCIM)
  const painelUx = ['admin', 'moderator', 'technician'].includes(u.role) ? [{ href: '#/sistema/ux', icon: 'bi-cursor', label: 'Painel de UX' }] : [];
  // (17/12/2026) o Painel de UX é o último do menu
  grupo('Sistema', 'g-sis', [...(master ? [
    { href: '#/admin/roles', icon: 'bi-shield-check', label: 'Perfis e permissões' },
    { href: '#/admin/settings', icon: 'bi-gear', label: 'Configurações' },
    { href: '#/admin/integracao', icon: 'bi-plug', label: 'APIs de Integração' },
  ] : []), ...popups, ...painelUx]);
  return items;
}

let socket = null;

function currentUser() {
  return API.user || {};
}

function pageTitleFromPath(h) {
  const path = ((h || location.hash).replace(/^#/, '') || '/dashboard').split('?')[0];
  // (21/12/2026) Meus pedidos e Pedidos de manutenção são itens separados do menu (a mesma tela, uma aba cada)
  if (path === '/meus-pedidos' && /aba=manut/.test(h || location.hash)) return 'Pedidos de manutenção';
  const map = {
    '/dashboard': 'Painel de chamados',
    '/tickets': Roles.can(API.user, 'ticket.view_all') ? 'Lista de chamados' : 'Chamados',
    '/team-tickets': 'Chamados da equipe',
    '/mine': 'Meus chamados',
    '/watching': 'Meus chamados',
    '/meus-pedidos': 'Meus pedidos',
    '/feedback': 'Menu de feedback',
    '/feedback/relatorio': 'Relatório de feedback',
    '/privacidade': 'Política de privacidade',
    '/avisos': 'Configurar pop-up de avisos',
    '/avisos/relatorio': 'Relatório de votos',
    '/atendimento': 'Em atendimento',
    '/causas': 'Causas e notas',
    '/relatorios': 'Relatórios em PDF',
    '/relatorio-ocorrencias': 'Relatório de ocorrências',
    '/entregas': 'Entregas feitas',
    '/entregas/nova': 'Nova entrega',
    '/relatorio-entregas': 'Relatório de entregas',
    '/autoatendimento': 'Autoatendimento',
    '/urgencia': 'Score de urgência',
    '/ocorrencias': 'Ocorrências',
    '/rotas': 'Rotas',
    '/rotas/nova': /editar=/.test(location.hash) ? 'Editar rota' : 'Montar rota',
    '/visitas': 'Visitas da TI',
    '/consulta/internet': 'Teste de internet',
    '/consulta/sefaz': 'SEFAZ MG (nota fiscal)',
    '/consulta/online': 'Quem está online',
    '/sistema/ux': 'Painel de UX',
    '/chat': 'Chat',
    '/estoque': 'Estoque de T.I.',
    '/pedidos': 'Pedidos',
    '/manutencao': 'Itens em manutenção',
    '/inventario/relatorio': 'Relatório de inventário',
    '/inventario-teste': 'Inventário da empresa',
    '/inventario-teste/inventario': 'Inventário da empresa',
    '/inventario-teste/pedidos': 'Pedidos',
    '/inventario-teste/orcim': 'Estoque da ORCIM',
    '/inventario-teste/manutencao': 'Manutenção',
    '/inventario-teste/relatorio': 'Relatório',
    '/admin/locations': 'Localizações',
    '/admin/materials': /ver=categorias/.test(location.hash) ? 'Categorias do inventário'
      : ({ consumivel: 'Consumíveis', equipamento: 'Equipamentos', periferico: 'Periféricos' })[(location.hash.match(/tipo=(\w+)/) || [])[1]] || 'Materiais',
    '/inventory': Roles.presoAoLocal(currentUser()) ? 'Inventário do local' : 'Inventário da empresa',
    '/orcim': 'Estoque da ORCIM',
    '/inventory/agents': 'Agentes',
    '/new': 'Abrir chamado',
    '/admin/users': 'Usuários',
    '/admin/entities': window.EMPRESA_UNICA ? 'Dados da empresa' : 'Empresas',
    '/admin/categories': 'Categorias e opções',
    '/admin/settings': 'Configurações',
    '/admin/roles': 'Perfis e permissões',
    '/admin/integracao': 'APIs de Integração',
    '/perfil': 'Minha conta',
  };
  if (path.startsWith('/tickets/')) return 'Chamado';
  if (path.startsWith('/chat/')) return 'Chat';
  if (path.startsWith('/inventory/')) return 'Equipamento';
  if (/^\/rotas\/\d+$/.test(path)) return 'Rota';
  if (/^\/entregas\/\d+$/.test(path)) return 'Comprovante de entrega';
  return map[path] || 'Sistema';
}

// Frase curta embaixo do titulo: para que serve a pagina aberta
function pageDescFromPath() {
  const u = currentUser();
  const path = (location.hash.replace(/^#/, '') || '/dashboard').split('?')[0];
  // (21/12/2026) uma descrição para cada item do menu
  if (path === '/meus-pedidos') return /aba=manut/.test(location.hash) ? 'Os equipamentos que você mandou consertar: a buscar, em conserto, voltando e devolvido.' : 'Os materiais que você pediu: pedido, comprado, na ORCIM, a caminho e entregue.';
  const listaTickets = Roles.can(u, 'ticket.view_all')
    ? 'Todos os chamados, para acompanhar, distribuir e atender.'
    : (Roles.can(u, 'ticket.view_company') && !Roles.isClient(u))
      ? 'Todos os chamados da sua empresa.'
      : 'Os chamados que você abriu e o andamento de cada um.';
  const map = {
    '/dashboard': 'Resumo do atendimento: chamados abertos, urgências e o que precisa ficar pronto em cada dia.',
    '/atendimento': 'O chamado que você está atendendo agora e a sua fila, do mais urgente para o menos urgente.',
    '/causas': 'Por que abrem e por que fecham os chamados, e a nota de cada local e usuário com a TI.',
    '/relatorios': 'Escolha o período e os relatórios, veja a prévia e baixe tudo num PDF formatado.',
    '/relatorio-ocorrencias': 'O que deu errado, onde, quem causou e se parou a operação. Pronto para baixar em PDF.',
    '/entregas': 'O que foi entregue em cada local, quem recebeu e quem assinou. Cada entrega tem um código que mostra se algo mudou depois.',
    '/entregas/nova': 'Escolha o chamado, marque o que entregou e peça a assinatura. O comprovante sai com um código, e nada é obrigatório.',
    '/relatorio-entregas': `As entregas do período por local e por técnico, com o código de cada uma${Roles.can(u, 'values.view') ? ' e o valor' : ''}. Pronto para baixar em PDF.`,
    '/autoatendimento': `Quem resolveu sem abrir chamado no "Antes de abrir", os pedidos incluídos em outros chamados${Inv.ligado() ? ', o equipamento reserva' : ''} e os observadores.`,
    '/urgencia': 'Os locais em ordem de urgência: soma do score dos chamados abertos (urgência, atraso e prazo).',
    '/ocorrencias': 'O que deu errado nos locais: quem causou, o que aconteceu e o que foi feito. Ligue a um chamado pelo número ou abra um na hora.',
    '/rotas': ['admin', 'moderator', 'technician'].includes(u.role)
      ? 'As rotas da TI: as de hoje, as que ficaram sem concluir e as dos próximos dias. Monte uma rota nova pelos locais mais urgentes.'
      : 'As rotas da TI: as de hoje, as que ficaram sem concluir e as dos próximos dias. Quem monta as rotas é a ORCIM.',
    '/rotas/nova': window.AB && AB.b() ? 'Marque os chamados e os itens que vai levar. A rota se monta ao lado, com a ordem, o dia e o técnico.'
      : 'Escolha o dia e o técnico, depois quantos e quais locais e a ordem, e por fim o que levar.',
    '/visitas': 'Os dias em que a TI vai passar no seu local (rotas planejadas pelos técnicos).',
    '/consulta/internet': 'Mede a internet deste aparelho agora. Cada teste fica gravado com a data e o local.',
    '/consulta/online': 'Quem está com o sistema aberto agora. Dá para testar a internet do navegador da pessoa daqui.',
    '/sistema/ux': 'Onde as pessoas clicam em cada tela, quanto tempo ficam, onde travam e os erros que veem. Anônimo: não diz quem.',
    '/consulta/sefaz': 'A SEFAZ MG está no ar? A nota do caixa (NFC-e) e a nota fiscal eletrônica (NF-e), conferidas a cada 5 minutos.',
    '/tickets': listaTickets,
    '/mine': 'Os chamados que você abriu, os que estão com você e os que você acompanha (observador). O sininho marca os que tiveram novidade.',
    '/watching': 'Como observador: os chamados em que você foi marcado para acompanhar. Você recebe os avisos, mas não é o responsável.',
    '/feedback': 'Semanas de teste: escreva dúvidas, reclamações e sugestões sobre o sistema. Só o administrador mestre lê.',
    '/privacidade': 'Quais dados o sistema usa, para quê e os seus direitos (LGPD).',
    '/avisos': 'Pop-ups que aparecem na tela de todos: na hora, todo dia, toda semana ou todo mês. Só a equipe da ORCIM cadastra.',
    '/avisos/relatorio': 'Quem viu cada pop-up, quanto tempo ficou aberto, os votos e os downloads dos anexos.',
    '/feedback/relatorio': 'Os feedbacks em PDF, separados pelo que foi implementado, está em análise, ainda não foi e foi recusado, e por categoria.',
    '/meus-pedidos': 'Acompanhe o que você pediu: entregas de material (pedido, comprado, na ORCIM, a caminho, entregue) e manutenções de itens (a buscar, em conserto, voltando, devolvido).',
    '/team-tickets': 'Os chamados de todas as pessoas das empresas que você acompanha.',
    '/new': 'Conte o problema e onde ele está. A equipe de TI recebe o chamado na hora.',
    '/inventory': 'Computadores, impressoras e outros equipamentos de cada empresa: o que são, onde estão, quanto custaram e em que estado estão.',
    '/orcim': 'Tudo o que está na ORCIM: os itens livres da ORCIM e o que é dos postos (separado para chamados, em conserto ou chegando).',
    '/chat': 'Converse com a equipe. Use @ para citar alguém e # para marcar um chamado.',
    '/estoque': 'Itens guardados no estoque de cada posto. Quem pega um item dá baixa aqui, dizendo o motivo.',
    '/pedidos': Inv.ligado() ? 'Chamados com pedido de material e clique no item para dizer de onde ele sai (estoque do local, ORCIM ou compra).' : 'Os chamados com pedido de material: cote, compre, leve na rota e entregue cada item.',
    '/manutencao': 'Itens que precisam de conserto: peça a manutenção de um item e acompanhe até ele voltar para o local.',
    '/inventario/relatorio': 'Quanto vale o inventário, por que os itens saem do estoque e quanto custam as retiradas. Filtre por estoque de T.I. ou por localidade.',
    '/inventory/agents': 'Programas instalados nos computadores que enviam o inventário sozinhos.',
    '/inventario-teste': 'O inventário em estilo videogame: escolha o local ou a pessoa e arraste os itens para mover. Tudo fica no histórico.',
    '/inventario-teste/inventario': 'O inventário em estilo videogame: escolha o local ou a pessoa e arraste os itens para mover. Tudo fica no histórico.',
    '/inventario-teste/orcim': 'O Estoque da ORCIM no estilo do inventário: arraste um item para um local na lista para mandar para lá. Item para um chamado: separe pelo pedido.',
    '/inventario-teste/pedidos': 'Os pedidos de material como missões de entrega: arraste cada item para a próxima etapa. Os itens de operação parada pegam fogo.',
    '/inventario-teste/manutencao': 'A oficina: cada item em manutenção numa coluna da etapa do conserto. Arraste para mudar a etapa; quem pediu é avisado.',
    '/inventario-teste/relatorio': 'Tela de status do inventário: placar dos postos, retiradas por motivo e por mês, e a coleção por categoria.',
    '/admin/locations': `Lugares atendidos (lojas, postos, setores). Cada chamado ${Inv.ligado() ? 'e equipamento ' : ''}fica ligado a um local.`,
    '/admin/users': 'Quem acessa o sistema, de qual empresa e local, e com qual perfil.',
    '/admin/entities': window.EMPRESA_UNICA ? 'Nome, logo e contatos da empresa.' : 'Empresas atendidas: nome, logo e contatos de cada uma.',
    '/admin/materials': /ver=categorias/.test(location.hash) ? 'As categorias dos itens do inventário (equipamentos, periféricos e consumíveis): nome, ícone, criar e excluir.'
      : 'O que pode ser pedido no chamado "Requisição de materiais": consumíveis (papel, toner), equipamentos (com etiqueta) e periféricos (mouse, teclado).',
    '/admin/categories': 'Tipos de problema, níveis de urgência e causas de encerramento usados nos chamados.',
    '/admin/roles': 'O que cada perfil (Técnico, Gestor, Usuário...) pode ver e fazer no sistema.',
    '/admin/settings': 'Opções gerais: nome do sistema, avisos por e-mail e WhatsApp, inventário e backup.',
    '/admin/integracao': 'Chaves do SGO Operação Postos e do SGO Restaurantes (os gerentes pedem TI por lá e o pedido chega aqui) e do sistema de T.I. do Grupo Beija-flor (lê o inventário e as compras).',
    '/perfil': 'Seus dados de contato e sua senha.',
  };
  if (/^\/tickets\/\d+/.test(path)) return 'Situação, conversa e histórico do chamado.';
  if (/^\/chat\/\d+/.test(path)) return 'Converse com a equipe. Use @ para citar alguém e # para marcar um chamado.';
  if (/^\/inventory\/\d+/.test(path)) return 'Dados do equipamento e os chamados ligados a ele.';
  if (/^\/rotas\/\d+$/.test(path)) return 'Paradas, chamados e o que levar. Separe os itens, inicie a rota no dia (eles ficam a caminho do local) e conclua no fim.';
  return map[path] || '';
}

// Ícone do Score de urgência pega fogo quando há chamado de operação parada em aberto
let alertaParada = 0;
let alertaNovos = 0;
function pintarAlertaUrgencia() {
  // Atendimento > Lista de chamados: quantos chamados novos (ainda sem técnico) estão esperando. Só o número, para o nome
  //   do menu caber; "novos" fica para o leitor de tela e para o título ao passar o mouse
  const nv = document.querySelector('#nav-chamados .nav-novos');
  if (nv) {
    nv.classList.toggle('d-none', !alertaNovos);
    nv.querySelector('b').textContent = alertaNovos > 99 ? '99+' : String(alertaNovos);
    nv.querySelector('span').textContent = alertaNovos === 1 ? ' novo' : ' novos';
    nv.title = alertaNovos === 1 ? '1 chamado novo esperando técnico' : `${alertaNovos} chamados novos esperando técnico`;
  }
  const a = document.querySelector('#side-nav a[href="#/urgencia"]');
  if (!a) return;
  a.classList.toggle('nav-em-chamas', alertaParada > 0);
  // (15/12/2026) o ícone é sempre o fogo: aceso com chamado de operação parada em aberto; sem ele, o fogo apagado (cinza)
  const ic = a.querySelector('i.bi');
  if (ic) { ic.classList.add('bi-fire'); ic.classList.remove('bi-thermometer-half'); }
  a.classList.toggle('nav-fogo-apagado', !alertaParada);
  a.title = alertaParada ? `${alertaParada} chamado(s) de operação parada em aberto` : '';
}
// Rotas: quantas rotas de hoje ainda não foram concluídas ("2 hoje" ao lado do item do menu)
let rotasHoje = 0;
function pintarRotasHoje() {
  const b = document.querySelector('#nav-rotas .nav-rotas-n');
  if (!b) return;
  b.classList.toggle('d-none', !rotasHoje);
  b.textContent = `${rotasHoje} hoje`;
}
async function carregarRotasHoje() {
  if (!Roles.can(currentUser(), 'dashboard.view')) return;
  try { rotasHoje = (await API.get('/rotas/hoje')).n || 0; } catch { rotasHoje = 0; }
  pintarRotasHoje();
}
window.recarregarRotasHoje = carregarRotasHoje;
let esperaAlerta = null;
function carregarAlertaUrgencia() {
  if (!Roles.can(currentUser(), 'dashboard.view')) return;
  clearTimeout(esperaAlerta);
  esperaAlerta = setTimeout(async () => {
    try { const r = await API.get('/dashboard/urgencia/alerta'); alertaParada = r.parada || 0; alertaNovos = r.novos || 0; } catch { alertaParada = 0; alertaNovos = 0; }
    pintarAlertaUrgencia();
  }, 400);
}

// ---------------- Avisos do menu sempre em dia ----------------
//   Chamados novos, fogo do Score de urgência, sininhos (Meus chamados, Meus pedidos, notificações), rotas de hoje,
//   Em atendimento, chat e feedback são recarregados juntos, do servidor. Roda quando chega novidade em tempo real,
//   quando a conexão volta (servidor reiniciado), quando a pessoa volta para a aba e, por garantia, a cada minuto:
//   assim um aviso some quando o chamado deixa de existir ou de precisar de atenção, mesmo sem evento.
let esperaSinc = null;
let ultimaSinc = Date.now();
function sincronizarAvisos(espera = 600) {
  if (!API.token) return;
  clearTimeout(esperaSinc);
  esperaSinc = setTimeout(() => {
    ultimaSinc = Date.now();
    loadBell();
    carregarAlertaUrgencia();
    carregarRotasHoje();
    Atendimento.carregar(true);
    if (window.CHAT_LIGADO) Chat.carregarBolinha();
    if (window.FeedbackNav) FeedbackNav.contar();
    // pop-ups: os avisos que chegaram e o teste do dia (vira o dia com o sistema aberto)
    if (window.UX_PREVIEW) return;
    if (window.Avisos) Avisos.verificar();
    if (window.TesteDoDia) TesteDoDia.talvez();
  }, espera);
}
window.sincronizarAvisos = sincronizarAvisos;

// Evento de chamado (04/12/2026): só os contadores do menu da equipe (parada / novos e quem está atendendo), no máximo
//   uma vez a cada 5 s, e nada com a aba escondida (ao voltar, a sincronização normal já roda). Cliente: o sininho
//   e "Meus chamados" se atualizam pelo notification:new.
let esperaCham = null; let ultimaCham = 0;
function sincronizarChamados() {
  const u = currentUser();
  if (!API.token || !u || Roles.isClient(u) || document.hidden || esperaCham) return;
  esperaCham = setTimeout(() => {
    esperaCham = null; ultimaCham = Date.now();
    carregarAlertaUrgencia();
    Atendimento.carregar(true);
  }, Math.max(600, 5000 - (Date.now() - ultimaCham)) + Math.floor(Math.random() * 1500)); // sorteio: a equipe não pede tudo no mesmo instante
}

function renderNav() {
  const user = currentUser();
  const nav = document.getElementById('side-nav');
  const items = buildNav(user);
  // Grupos (Atendimento, Equipamentos, Locais, Cadastros, Sistema): sempre abertos, o titulo so organiza
  let html = '';
  let aberto = false;
  const fecha = () => { if (aberto) html += '</div></div>'; aberto = false; };
  items.forEach((it) => {
    if (it.cta) {
      html += `<a class="nav-cta" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span></a>`;
    } else if (it.feedback) {
      html += `<a class="nav-item nav-feedback${it.teste ? ' em-teste' : ''}" id="nav-feedback" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span>`
        + `<b class="nav-fb-n d-none" title="Feedbacks não lidos"></b><small class="nav-fb-desc">${esc(it.desc)}</small></a>`;
    } else if (it.top) {
      html += `<a class="nav-item nav-top" id="nav-mine" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span>`
        + '<span class="nav-bell d-none" title="Seus chamados tiveram novidade"><i class="bi bi-bell-fill"></i><b></b></span></a>';
    } else if (it.group) {
      fecha();
      html += `<div class="nav-sec" data-sec="${it.g || ''}">`
        + `<div class="nav-group ${it.g || ''}" id="nav-tit-${it.g || ''}"><span>${esc(it.group)}</span></div>`
        + `<div class="nav-sec-body" id="nav-sec-${it.g || ''}" role="group" aria-labelledby="nav-tit-${it.g || ''}">`;
      aberto = true;
    } else if (it.sep) {
      html += '<hr class="nav-sep">';
    } else if (it.pedidos) {
      html += `<a class="nav-item nav-top" id="nav-pedidos" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span>`
        + '<span class="nav-bell d-none" title="Seus pedidos tiveram novidade"><i class="bi bi-bell-fill"></i><b></b></span></a>';
    } else if (it.topo) {
      html += `<a class="nav-item nav-top"${it.id ? ` id="${it.id}"` : ''} href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span></a>`;
    } else if (it.rotas) {
      html += `<a class="nav-item" id="nav-rotas" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span>`
        + '<span class="nav-rotas-n d-none" title="Rotas de hoje ainda não concluídas"></span></a>';
    } else if (it.chat) {
      html += `<a class="nav-item nav-top" id="nav-chat" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span>`
        + '<b class="nav-chat-n d-none" title="Mensagens não lidas"></b></a>';
    } else {
      html += it.atend
        ? `<a class="nav-item nav-atend" id="nav-atend" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span><span class="nav-atend-num"></span></a>`
        : it.chamados
          ? `<a class="nav-item" id="nav-chamados" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span><span class="nav-novos d-none" title="Chamados novos esperando técnico"><b></b><span class="visually-hidden"></span></span></a>`
          : `<a class="nav-item ${it.g || ''}${it.sub ? ' nav-sub' : ''}${it.cor ? ` ${it.cor}` : ''}" href="${it.href}"><i class="bi ${it.icon}"></i><span>${it.label}</span></a>`;
    }
  });
  fecha();
  nav.innerHTML = html;
  if (window.FeedbackNav) FeedbackNav.contar();
  // o "?" ao lado de cada item: abre a ajuda com os processos daquele menu (public/js/ajuda.js)
  if (window.Ajuda) Ajuda.marcar(nav);
  montarAbas(items);
  pintarNovidades();
  Atendimento.carregar();
  Chat.pintarBolinha();
  pintarAlertaUrgencia();
  pintarRotasHoje();

  // identities
  const name = user.name || user.username;
  document.getElementById('side-user-name').textContent = name;
  document.getElementById('side-user-role').textContent =
    Roles.label(user) + (user.location_name ? ` · ${user.location_name}` : '');
  const avatar = document.getElementById('side-avatar');
  avatar.textContent = name ? name.trim().charAt(0).toUpperCase() : '?';
  document.getElementById('page-title').textContent = pageTitleFromPath();

  // identidade da entidade no menu lateral
  if (Roles.isStaff(user)) {
    document.getElementById('side-title').textContent = 'Central de Serviços';
    if (user.entity_logo) {
      const logoBox = document.getElementById('side-logo');
      logoBox.innerHTML = ''; logoBox.classList.remove('orcim');
      const img = document.createElement('img');
      img.src = user.entity_logo;
      img.alt = user.entity_name || 'Logo da entidade';
      img.title = user.entity_name || '';
      logoBox.appendChild(img);
    }
  } else if (user.entity_logo) {
    const logoBox = document.getElementById('side-logo');
    logoBox.innerHTML = ''; logoBox.classList.remove('orcim');
    const img = document.createElement('img');
    img.src = user.entity_logo;
    img.alt = user.entity_name || 'Logo da entidade';
    img.title = user.entity_name || '';
    logoBox.appendChild(img);
    document.getElementById('side-title').textContent = user.entity_name || 'Central de Serviços';
  }
}

// Selo do grupo ao lado do título (mesma cor do grupo no menu)
function moduloAtual() {
  const p = location.hash.replace(/^#/, '') || '/dashboard';
  if (p.startsWith('/inventario-teste/manutencao') || p.startsWith('/manutencao')) return ['Atendimento', 'tg-blue', 'bi-headset']; // (21/12/2026) Manutenção foi para Atendimento
  if (p.startsWith('/inventory') || p.startsWith('/inventario') || p.startsWith('/estoque') || p.startsWith('/orcim')) return ['Equipamentos', 'tg-amber', 'bi-hdd-stack'];
  if (p.startsWith('/chat')) return ['Chat', 'tg-teal', 'bi-chat-dots'];
  if (p.startsWith('/consulta')) return ['Consulta Operacional', 'tg-cyan', 'bi-search'];
  if (p.startsWith('/admin/locations')) return ['Locais', 'tg-teal', 'bi-geo-alt'];
  if (p.startsWith('/admin/roles') || p.startsWith('/admin/settings') || p.startsWith('/admin/integracao') || p.startsWith('/avisos') || p.startsWith('/sistema')) return ['Sistema', 'tg-gray', 'bi-gear'];
  if (p.startsWith('/admin')) return ['Cadastros', 'tg-violet', 'bi-folder2-open'];
  if (p === '/perfil') return ['Minha conta', 'tg-gray', 'bi-person'];
  if (p.startsWith('/feedback')) return ['Feedback', 'tg-amber', 'bi-megaphone'];
  if (p.startsWith('/entregas') || p.startsWith('/relatorio-entregas')) return ['Entregas', 'tg-green', 'bi-clipboard-check'];
  if (p.startsWith('/causas') || p.startsWith('/relatorio') || p.startsWith('/autoatendimento')) return ['Relatórios', 'tg-pink', 'bi-file-earmark-bar-graph'];
  return ['Atendimento', 'tg-blue', 'bi-headset'];
}
// ---------------- Migalhas (você está em: Início › Grupo › Página › Detalhe) ----------------
let migalhaExtra = null; // texto do item aberto (ex.: título do chamado), preenchido pela própria tela
function migalhasDoCaminho() {
  const u = currentUser();
  const can = (p) => Roles.can(u, p);
  const path = (location.hash.replace(/^#/, '') || '/dashboard').split('?')[0];
  const inicio = can('dashboard.view') ? '#/dashboard' : '#/tickets';
  const [grupo, cor, icone] = moduloAtual();
  const hrefGrupo = {
    Atendimento: inicio,
    Equipamentos: '#/inventario-teste/inventario',
    Locais: Roles.isMaster(u) ? '#/admin/entities' : '#/admin/locations',
    Cadastros: can('users.manage') ? '#/admin/users' : null,
    Sistema: Roles.isMaster(u) ? '#/admin/settings' : ['moderator', 'technician'].includes(u.role) ? '#/avisos' : null,
    Relatórios: '#/relatorios',
    Entregas: '#/entregas',
    Feedback: '#/feedback',
    Chat: '#/chat',
    'Minha conta': '#/perfil',
  }[grupo] || null;
  const lista = [{ txt: 'Início', href: inicio, icon: 'bi-house-door-fill', casa: true }];
  lista.push({ txt: grupo, href: hrefGrupo, icon: icone, cor });
  let m;
  if ((m = path.match(/^\/tickets\/(\d+)/))) {
    lista.push({ txt: can('ticket.view_all') ? 'Lista de chamados' : 'Meus chamados', href: '#/tickets' });
    lista.push({ txt: migalhaExtra || `Chamado #${m[1]}` });
  } else if ((m = path.match(/^\/inventory\/(\d+)/))) {
    lista.push({ txt: 'Inventário da empresa', href: '#/inventario-teste/inventario' });
    lista.push({ txt: migalhaExtra || `Equipamento #${m[1]}` });
  } else if (path === '/inventory/agents') {
    lista.push({ txt: 'Inventário da empresa', href: '#/inventario-teste/inventario' }, { txt: 'Agentes' });
  } else if (path === '/estoque' && can('inventory.view')) {
    lista.push({ txt: 'Inventário da empresa', href: '#/inventario-teste/inventario' }, { txt: 'Estoque de T.I.' });
  } else if (/^\/chat\/\d+/.test(path)) {
    lista.push({ txt: migalhaExtra || 'Conversa' });
  } else if (path === '/avisos/relatorio') {
    lista.push({ txt: 'Configurar pop-up de avisos', href: '#/avisos' }, { txt: 'Relatório de votos' });
  } else if (path === '/feedback/relatorio') {
    lista.push({ txt: 'Menu de feedback', href: '#/feedback' }, { txt: 'Relatório' });
  } else if (/^\/entregas\/\d/.test(path)) {
    lista.push({ txt: 'Entregas feitas', href: '#/entregas' }, { txt: migalhaExtra || 'Comprovante' });
  } else if (/^\/rotas\//.test(path)) {
    lista.push({ txt: 'Rotas', href: '#/rotas' }, { txt: migalhaExtra || pageTitleFromPath() });
  } else {
    const titulo = pageTitleFromPath();
    if (titulo && titulo !== grupo) lista.push({ txt: titulo });
  }
  // o último é a página aberta (sem link); itens repetidos em seguida saem
  const out = lista.filter((it, i) => i === 0 || it.txt !== lista[i - 1].txt);
  out[out.length - 1].atual = true;
  return out;
}
function pintarMigalhas() {
  const nav = document.getElementById('migalhas');
  if (!nav) return;
  const itens = migalhasDoCaminho();
  nav.innerHTML = `<ol>${itens.map((it) => {
    const conteudo = `${it.icon ? `<i class="bi ${it.icon}"></i>` : ''}<span>${esc(it.txt)}</span>`;
    const cls = ['mg-it', it.casa ? 'mg-casa' : '', it.cor ? `mg-grupo ${it.cor}` : '', it.atual ? 'mg-atual' : ''].filter(Boolean).join(' ');
    return `<li class="${cls}">${it.href && !it.atual ? `<a href="${it.href}">${conteudo}</a>` : `<span${it.atual ? ' aria-current="page"' : ''}>${conteudo}</span>`}</li>`;
  }).join('<li class="mg-sep" aria-hidden="true"><i class="bi bi-chevron-right"></i></li>')}</ol>`;
}
// a tela aberta pode trocar o último item (ex.: "#16 · Impressora não liga")
window.migalhaDetalhe = (texto) => { migalhaExtra = texto || null; pintarMigalhas(); };
window.addEventListener('hashchange', () => { migalhaExtra = null; });

function marcarModulo() {
  pintarMigalhas();
  const el = document.getElementById('page-modulo');
  if (!el) return;
  const [nome, cor, icone] = moduloAtual();
  el.className = `tg page-modulo ${cor}`;
  el.innerHTML = `<i class="bi ${icone}"></i>${nome}`;
  const desc = document.getElementById('page-desc');
  if (desc) desc.textContent = pageDescFromPath();
}

// Tema: Claro, Escuro e Escuro quente (cinza quente, 07/12/2026), guardado no navegador ('tema': light | dark | quente).
//   O Escuro quente é o mesmo modo escuro (data-bs-theme="dark") com data-tema="quente": só as cores mudam (app.css).
//   Cada clique no botão do tema passa para o próximo (sem menu); o ícone do botão mostra o tema de agora.
const TEMAS = { light: ['Claro', 'bi-sun-fill'], dark: ['Escuro', 'bi-moon-stars-fill'], quente: ['Escuro quente', 'bi-cup-hot-fill'] };
function temaAtual() {
  try { const t = localStorage.getItem('tema'); if (TEMAS[t]) return t; } catch { /* sem armazenamento */ }
  return document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light';
}
function aplicarTema(tema) {
  if (!TEMAS[tema]) tema = 'light';
  document.documentElement.setAttribute('data-bs-theme', tema === 'light' ? 'light' : 'dark');
  if (tema === 'quente') document.documentElement.setAttribute('data-tema', 'quente'); else document.documentElement.removeAttribute('data-tema');
  const b = document.getElementById('btn-tema');
  if (b) {
    b.innerHTML = `<i class="bi ${TEMAS[tema][1]}"></i>`;
    const ordem = Object.keys(TEMAS);
    const prox = TEMAS[ordem[(ordem.indexOf(tema) + 1) % ordem.length]][0];
    b.title = `Tema: ${TEMAS[tema][0]} (clique para ${prox})`;
    b.setAttribute('aria-label', `Tema: ${TEMAS[tema][0]}. Clique para mudar para ${prox}`);
    b.dataset.tema = tema;
  }
}
// cada clique passa para o próximo tema: Claro -> Escuro -> Escuro quente -> Claro
function alternarTema() {
  const ordem = Object.keys(TEMAS);
  const novo = ordem[(ordem.indexOf(temaAtual()) + 1) % ordem.length];
  try { localStorage.setItem('tema', novo); } catch { /* sem armazenamento */ }
  aplicarTema(novo);
}

// ---------------- Celular: barra de abas embaixo ----------------
//   3 telas mais usadas pelo perfil + "Abrir chamado" no meio + "Menu" (abre o menu lateral). O resto fica no Menu.
//   As bolinhas de novidade copiam as do menu lateral.
function montarAbas(items) {
  const bar = document.getElementById('tabbar');
  if (!bar) return;
  const u = currentUser();
  const acha = (href) => items.find((i) => i.href === href && !i.cta);
  const equipe = Roles.can(u, 'dashboard.view');
  const cand = equipe
    ? [['#/dashboard', 'Painel'], [acha('#/tickets') ? '#/tickets' : '#/mine', 'Chamados'], ['#/rotas', 'Rotas'], ['#/inventario-teste/inventario', 'Inventário']]
    : [[acha('#/mine') ? '#/mine' : '#/tickets', 'Chamados'], ['#/meus-pedidos?aba=entrega', 'Pedidos'], ['#/inventario-teste/inventario', 'Inventário'], ['#/inventario-teste/manutencao', 'Manutenção'], ['#/visitas', 'Visitas']];
  const abas = cand.filter(([h]) => acha(h)).slice(0, 3).map(([href, label]) => ({ href, label, icon: acha(href).icon }));
  const ESPELHO = { '#/mine': '#nav-mine .nav-bell b', '#/meus-pedidos?aba=entrega': '#nav-pedidos .nav-bell b', '#/rotas': '#nav-rotas.nav-item .nav-rotas-n' };
  if (!equipe) ESPELHO['#/tickets'] = '#nav-mine .nav-bell b';
  else ESPELHO['#/tickets'] = '#nav-chamados .nav-novos b';
  const aba = (a) => `<a class="tab" href="${a.href}" data-tab="${a.href}"><span class="tab-ico"><i class="bi ${a.icon}"></i><b class="tab-n d-none" ${ESPELHO[a.href] ? `data-espelho="${ESPELHO[a.href]}"` : ''}></b></span><span class="tab-tx">${esc(a.label)}</span></a>`;
  const novo = Roles.can(u, 'ticket.create') ? '<a class="tab tab-novo" href="#/new" data-tab="#/new" aria-label="Abrir chamado"><span class="tab-mais"><i class="bi bi-plus-lg"></i></span><span class="tab-tx">Abrir</span></a>' : '';
  const menu = '<button type="button" class="tab" id="tab-menu" aria-label="Abrir o menu" aria-controls="sidebar"><span class="tab-ico"><i class="bi bi-list"></i></span><span class="tab-tx">Menu</span></button>';
  bar.innerHTML = [aba(abas[0] || { href: '#/perfil', label: 'Conta', icon: 'bi-person' }), abas[1] ? aba(abas[1]) : '', novo, abas[2] ? aba(abas[2]) : '', menu].join('');
  bar.style.setProperty('--abas', bar.children.length);
  document.body.classList.add('tem-abas');
  bar.querySelector('#tab-menu').onclick = (ev) => { ev.stopPropagation(); document.body.classList.toggle('sidebar-open'); };
  espelharBolinhas();
  // as bolinhas do menu lateral mudam sozinhas (novidades, rotas de hoje): as das abas acompanham
  if (!montarAbas.obs) {
    montarAbas.obs = new MutationObserver(() => espelharBolinhas());
    montarAbas.obs.observe(document.getElementById('side-nav'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  }
}
function espelharBolinhas() {
  document.querySelectorAll('#tabbar [data-espelho]').forEach((b) => {
    const src = document.querySelector(b.dataset.espelho);
    const vis = src && !src.closest('.d-none') && !src.classList.contains('d-none') && src.textContent.trim();
    b.classList.toggle('d-none', !vis);
    b.textContent = vis ? src.textContent.trim() : '';
  });
}

function activeNav() {
  marcarModulo();
  const fab = document.getElementById('fab-novo');
  if (fab) fab.classList.toggle('show', Roles.can(currentUser(), 'ticket.create') && !/^#\/new/.test(location.hash));
  // celular: a aba da tela atual fica acesa (a página de um chamado acende "Chamados")
  const atual = location.hash.split('?')[0] || '#/';
  document.querySelectorAll('#tabbar [data-tab]').forEach((a) => {
    const t = a.dataset.tab.split('?')[0];
    // "Chamados" acende na lista (#/tickets ou #/mine) e na página de um chamado
    const chamados = ['#/tickets', '#/mine', '#/watching', '#/team-tickets'];
    a.classList.toggle('active', atual === t || atual.startsWith(t + '/') || (chamados.includes(t) && (chamados.includes(atual) || /^#\/tickets\/\d/.test(atual))));
    if (a.classList.contains('active')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const path = location.hash.replace(/^#/, '');
  // quando um item do menu bate exatamente com a tela (ex.: Agenda de rotas), só ele fica marcado
  const itens = [...document.querySelectorAll('#side-nav .nav-item')];
  const exato = itens.some((a) => (a.getAttribute('href') || '').replace(/^#/, '') === path && path.includes('?'));
  itens.forEach((a) => {
    const href = a.getAttribute('href') || '';
    const target = href.replace(/^#/, '');
    a.classList.toggle('active',
      target === '/dashboard' ? path === target
        : path === target || (path.startsWith(target + '/') && !(target === '/entregas' && path.startsWith('/entregas/nova'))) || (!exato && path.startsWith(target + '?')));
  });
  const cta = document.querySelector('#side-nav .nav-cta');
  if (cta) cta.classList.toggle('active', /^\/new($|\?)/.test(path));
  // (21/12/2026) sem as subcategorias no menu: a aba "Como observador" acende o Meus chamados
  if (/^\/watching($|\?)/.test(path)) document.querySelector('#nav-mine')?.classList.add('active');
  // (16/12/2026) na tela do chamado, o título e o subtítulo da página somem (o cabeçalho do chamado já faz esse papel)
  document.body.classList.toggle('tela-chamado', /^\/tickets\/\d+/.test(path));
}


// ---------------- Roteador ----------------
const routes = [
  { re: /^#\/dashboard$/, view: () => Views.dashboard },
  { re: /^#\/tickets(\?.*)?$/, view: () => Views.tickets },
  { re: /^#\/team-tickets$/, view: () => (el) => Views.tickets(el, { team: true }) },
  { re: /^#\/watching$/, view: () => (el) => Views.tickets(el, { watching: true }) }, // chamados que eu acompanho (observador)
  { re: /^#\/mine(\?.*)?$/, view: () => (el) => Views.tickets(el, { mine: true }) },
  { re: /^#\/atendimento$/, view: () => Views.atendimento },
  { re: /^#\/causas$/, view: () => Views.causas },
  { re: /^#\/relatorios$/, view: () => Views.relatorios },
  { re: /^#\/relatorio-ocorrencias$/, view: () => (el) => Views.relatorios(el, { so: 'oc' }) },
  { re: /^#\/relatorio-entregas$/, view: () => (el) => Views.relatorios(el, { so: 'en' }) },
  { re: /^#\/entregas$/, view: () => Views.entregas },
  { re: /^#\/entregas\/nova(\?.*)?$/, view: () => Views.entregaNova },
  { re: /^#\/entregas\/(\d+)(\?.*)?$/, view: (m) => (el) => Views.entregaUma(m[1], el) },
  { re: /^#\/autoatendimento$/, view: () => Views.autoatendimento },
  { re: /^#\/urgencia$/, view: () => Views.urgencia },
  { re: /^#\/ocorrencias$/, view: () => Views.ocorrencias },
  { re: /^#\/rotas(\?.*)?$/, view: () => Views.rotas },
  { re: /^#\/rotas\/nova(\?.*)?$/, view: () => Views.rotaNova },
  { re: /^#\/rotas\/(\d+)(\?.*)?$/, view: (m) => (el) => Views.rota(m[1], el) },
  { re: /^#\/visitas$/, view: () => Views.visitas },
  { re: /^#\/consulta\/internet$/, view: () => Views.consultaInternet },
  { re: /^#\/consulta\/sefaz$/, view: () => Views.consultaSefaz },
  { re: /^#\/consulta\/online$/, view: () => Views.consultaOnline },
  { re: /^#\/sistema\/ux$/, view: () => Views.uxPainel },
  { re: /^#\/chat$/, view: () => Views.chat },
  { re: /^#\/chat\/(\d+)$/, view: (m) => Views.chatConversa(m[1]) },
  { re: /^#\/estoque(\?.*)?$/, view: () => () => { const loc = new URLSearchParams(location.hash.split('?')[1] || '').get('local'); location.replace(loc ? `#/inventario-teste/inventario?local=${loc}` : '#/inventario-teste/inventario'); } }, // a página saiu: o estoque do local fica no Inventário
  { re: /^#\/pedidos$/, view: () => Views.pedidos },
  { re: /^#\/manutencao$/, view: () => Views.manutencao },
  { re: /^#\/meus-pedidos(\?.*)?$/, view: () => Views.meusPedidos },
  { re: /^#\/feedback$/, view: () => Views.feedback },
  { re: /^#\/feedback\/relatorio$/, view: () => Views.feedbackRelatorio },
  { re: /^#\/privacidade$/, view: () => Views.privacidade },
  { re: /^#\/avisos$/, view: () => Views.avisos },
  { re: /^#\/avisos\/relatorio(\?.*)?$/, view: () => Views.avisosRelatorio },
  { re: /^#\/orcim$/, view: () => () => { location.replace('#/inventario-teste/orcim'); } }, // a página antiga saiu: a aba Estoque da ORCIM
  { re: /^#\/inventario\/relatorio$/, view: () => Views.estoqueRelatorio },
  { re: /^#\/inventario-teste$/, view: () => Views.inventarioTeste },
  { re: /^#\/inventario-teste\/inventario(\?.*)?$/, view: () => Views.inventarioTeste },
  { re: /^#\/inventario-teste\/pedidos$/, view: () => () => { location.replace('#/pedidos'); } }, // o quadro saiu: Pedidos é a lista
  { re: /^#\/inventario-teste\/orcim$/, view: () => (el) => Views.inventarioTeste(el, { modo: 'orcim' }) },
  { re: /^#\/inventario-teste\/manutencao$/, view: () => Views.jogoManutencao },
  { re: /^#\/inventario-teste\/relatorio$/, view: () => Views.jogoRelatorio },
  { re: /^#\/estoque\/relatorio$/, view: () => () => { location.replace('#/inventario/relatorio'); } }, // endereço antigo
  { re: /^#\/admin\/locations(\?.*)?$/, view: () => Views.adminLocations },
  { re: /^#\/tickets\/(\d+)(\?.*)?$/, view: (m) => Views.ticketDetail(m[1]) },
  { re: /^#\/new(\?.*)?$/, view: () => Views.newTicket },
  { re: /^#\/inventory(\?.*)?$/, view: () => Views.inventory },
  { re: /^#\/inventory\/agents$/, view: () => Views.agents },
  { re: /^#\/inventory\/(\d+)$/, view: (m) => (el) => Views.assetDetail(m[1], el) },
  { re: /^#\/admin\/users$/, view: () => Views.adminUsers },
  { re: /^#\/admin\/materials(\?.*)?$/, view: () => Views.adminMaterials },
  { re: /^#\/admin\/entities(\?.*)?$/, view: () => Views.adminEntities },
  { re: /^#\/admin\/categories$/, view: () => Views.adminCategories },
  { re: /^#\/admin\/settings(\?.*)?$/, view: () => Views.adminSettings },
  { re: /^#\/admin\/integracao(\?.*)?$/, view: () => Views.integracao },
  { re: /^#\/admin\/roles$/, view: () => Views.adminRoles },
  { re: /^#\/perfil$/, view: () => Views.profile },
];

async function router() {
  if (!API.token) { location.href = '/'; return; }
  // (21/12/2026) "#/" (Ir para o início, fim do tutorial) vai para a tela inicial de quem entrou
  if (location.hash === '#/' || location.hash === '#') { location.replace(Roles.can(currentUser(), 'dashboard.view') ? '#/dashboard' : '#/tickets'); return; }
  renderNav();
  activeNav();
  const hash = location.hash || '#/dashboard';
  const viewEl = document.getElementById('view');
  // (09/12/2026) o perfil Usuário não vê o inventário da empresa: um link antigo leva aos pedidos de manutenção dele
  if (Roles.semInventario(currentUser()) && /^#\/(inventario-teste|inventario|inventory|estoque|manutencao)(\/|\?|$)/.test(hash)) {
    location.replace('#/meus-pedidos?aba=manutencoes');
    return;
  }
  // trocou de tela: fecha janelas (modais) e menus que ficaram abertos
  document.querySelectorAll('.modal.show').forEach((m) => bootstrap.Modal.getInstance(m)?.hide());
  document.querySelector('.menu-mover')?.remove();
  // (22/12/2026) inventário desligado: um link antigo (aviso, favorito) explica e mostra a saída. Os pedidos seguem na tela deles
  if (!Inv.ligado() && Inv.tela(hash)) {
    if (/^#\/new\?/.test(hash)) { location.replace('#/new'); return; }
    if (/^#\/meus-pedidos/.test(hash)) { location.replace('#/meus-pedidos?aba=entrega'); return; }
    window.novidadeAberta = null;
    viewEl.innerHTML = Inv.vazio(currentUser());
    return;
  }
  // abriu um chamado: as notificacoes dele contam como lidas (some o sininho dele)
  const aberto = hash.match(/^#\/tickets\/(\d+)/);
  // guarda desde quando ele tinha novidade (a tela do chamado faz piscar o que mudou depois disso)
  if (aberto) {
    const desde = novidadeDesde[aberto[1]];
    if (desde) window.novidadeAberta = { id: aberto[1], desde };
    else if (!window.novidadeAberta || window.novidadeAberta.id !== aberto[1]) window.novidadeAberta = null;
  } else window.novidadeAberta = null;
  if (aberto && (novidades.includes(Number(aberto[1])) || novidadeDesde[aberto[1]])) {
    API.post('/notifications/read', { ticket_id: Number(aberto[1]) }).then(loadBell).catch(() => {});
  }
  for (const r of routes) {
    const m = hash.match(r.re);
    if (m) {
      const render = r.view(m);
      if (typeof render === 'function') {
        viewEl.innerHTML = esqueleto(/^#\/(tickets|mine|watching|team-tickets|pedidos|meus-pedidos|manutencao|admin\/(users|locations|materials))(\?|$)/.test(hash) ? 'lista' : 'tela');
        try { await render(viewEl); } catch (e) { showError(e); }
      } else if (typeof render === 'string') {
        viewEl.innerHTML = render;
      }
      return;
    }
  }
  viewEl.innerHTML = emptyState('Página não encontrada', 'Esse endereço não existe (ou mudou).', 'bi-compass', { href: '#/', label: 'Ir para o início', icon: 'bi-house-door' });
}

async function guardRole(...roles) {
  const u = currentUser();
  if (!roles.includes(u.role)) {
    location.hash = '#/dashboard';
    toast('Acesso restrito a ' + roles.map((r) => LABELS.role[r]).join('/') + '.', 'warning');
    return false;
  }
  return true;
}

// ---------------- Socket em tempo real ----------------
function connectSocket() {
  if (window.UX_PREVIEW) return;
  if (!API.token) return;
  socket = io({ auth: { token: API.token } });
  // a conexão voltou (servidor reiniciado, rede caiu): o que mudou nesse meio tempo não chegou como aviso
  let jaConectou = false;
  socket.on('connect', () => { if (jaConectou) sincronizarAvisos(0); jaConectou = true; avisarPresenca(); });
  // (14/12/2026) Quem está online: a aba conta o aparelho, a conexão e se está à vista; a ORCIM pode pedir um teste de internet
  const avisarPresenca = () => { if (socket && window.TesteInternet && TesteInternet.presenca) socket.emit('presenca', TesteInternet.presenca()); };
  document.addEventListener('visibilitychange', avisarPresenca);
  socket.on('teste:pedido', (d) => { if (window.TesteInternet && TesteInternet.remoto) TesteInternet.remoto(d); });
  socket.on('teste:andamento', (p) => document.dispatchEvent(new CustomEvent('teste:andamento', { detail: p })));
  // (23/12/2026) a Central caiu com a tela parada: avisa antes de a pessoa clicar em algo (uma troca rápida de rede não conta)
  socket.on('disconnect', (motivo) => { if (motivo !== 'io client disconnect') setTimeout(() => { if (socket && !socket.connected && !document.hidden) Conexao.conferir(); }, 3000); });
  // pop-up de aviso publicado agora pela equipe da ORCIM: aparece na hora
  // (22/12/2026) o Administrador Mestre ligou ou desligou o inventário
  socket.on('inventario:mudou', (d) => { if (!API.inPreview) Inv.mudou(!!(d && d.ligado)); });
  socket.on('aviso:novo', () => { if (window.Avisos) Avisos.verificar(); });

  // várias mudanças seguidas = uma atualização só do painel (no máximo uma a cada 5 s)
  let esperaPainel = null; let ultimoPainel = 0;
  const atualizarPainel = () => {
    clearTimeout(esperaPainel);
    esperaPainel = setTimeout(() => {
      ultimoPainel = Date.now();
      if (location.hash === '#/dashboard') Views.dashboard(document.getElementById('view'), { silent: true });
    }, Math.max(400, 3000 - (Date.now() - ultimoPainel)));
  };
  // o Score de urgência aberto: recarrega sem piscar (várias mudanças seguidas = uma recarga só)
  let esperaUrgencia = null;
  const atualizarUrgencia = () => {
    clearTimeout(esperaUrgencia);
    esperaUrgencia = setTimeout(() => {
      if (location.hash === '#/urgencia' && !document.querySelector('.modal.show')) Views.urgencia(document.getElementById('view'), { silent: true });
    }, 1500);
  };
  // chamado novo ou alterado: a tela aberta se atualiza sozinha (Painel, o próprio chamado, as listas de
  //   chamados com ou sem busca no endereço, e o Score de urgência). Antes, o chamado NOVO só avisava e
  //   atualizava o menu: na lista de Chamados da equipe ele só aparecia ao recarregar a página (03/12/2026).
  //   (04/12/2026) Aba escondida (o sistema aberto o dia todo no posto): não recarrega nada; ao voltar, atualiza uma vez.
  //   Evento de chamado não refaz mais a sincronização inteira (sininho, avisos, feedback, rotas...): o sininho chega
  //   pelo notification:new e os pop-ups pelo aviso:novo; aqui só os contadores do menu da equipe (sincronizarChamados).
  let telaPendente = false;
  const atualizarTela = (tk) => {
    if (document.hidden) { telaPendente = true; return; }
    if (location.hash === '#/dashboard') atualizarPainel();
    else if (tk && tk.id && location.hash === `#/tickets/${tk.id}`) atualizarChamadoAberto(tk.id);
    else if (/^#\/(tickets|team-tickets|mine)(\?.*)?$/.test(location.hash) && Views.tickets.refresh) Views.tickets.refresh(tk);
    else if (location.hash === '#/urgencia') atualizarUrgencia();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !telaPendente) return;
    telaPendente = false;
    sincronizarChamados();
    atualizarTela(null);
  });
  // (16/12/2026) chamado novo: bip curto pela urgência em qualquer tela (respeita o botão de som); no Painel, também a voz.
  //   Quem abriu o chamado não ouve nem recebe o aviso do próprio chamado.
  const URG = { 1: 'Requisição', 2: 'Operação prejudicada', 3: 'Parada iminente', 4: 'Operação parada' };
  socket.on('ticket:new', (tk) => {
    sincronizarChamados();
    const meu = String(tk.requester_id || '') === String(currentUser().id || '');
    if (!meu) {
      if (location.hash === '#/dashboard') Voice.announceNewTicket(tk);
      else {
        Voice.bipUrgencia(tk.priority);
        toast(`Novo chamado ${tk.number}${URG[tk.priority] ? ` · ${URG[tk.priority]}` : ''} — ${tk.title}`, 'success');
      }
    }
    atualizarTela(tk);
  });
  socket.on('ticket:update', (tk) => {
    sincronizarChamados();
    atualizarTela(tk);
  });

  socket.on('chat:message', (m) => Chat.chegou(m));
  socket.on('chat:deleted', (d) => Chat.apagada(d));

  socket.on('notification:new', (n) => {
    loadBell();
    // sem aviso repetido: nao avisa do chamado que ja esta aberto na tela,
    // nem repete o mesmo titulo em poucos segundos
    if (n.ticket_id && location.hash === `#/tickets/${n.ticket_id}`) return;
    if (n.link && location.hash === n.link) return; // a conversa citada já está aberta
    const chave = `${n.ticket_id || ''}|${n.title}`;
    if (ultimosAvisos.has(chave)) return;
    ultimosAvisos.add(chave);
    setTimeout(() => ultimosAvisos.delete(chave), 5000);
    toast(n.title, 'info');
  });
}
const ultimosAvisos = new Set();
// (23/12/2026) a conexão voltou: a tela que não tinha carregado carrega sozinha (sem perder o que a pessoa está escrevendo)
document.addEventListener('conexao:voltou', (e) => { if (API.token && e.detail.recarregar && !editandoNaTela(document.getElementById('view'))) router(); });

// A pessoa esta escrevendo algo na tela do chamado? (mensagem, modal aberto, campo em foco)
function editandoNaTela(viewEl) {
  if (document.querySelector('.modal.show')) return true;
  const a = document.activeElement;
  if (a && viewEl.contains(a) && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName) && a.type !== 'file') return true;
  for (const c of viewEl.querySelectorAll('textarea, input[type="text"], input:not([type])')) {
    if (c.value && c.value !== c.defaultValue) return true;
  }
  return false;
}

// Chamado aberto mudou (outra pessoa mexeu). Se ninguem esta digitando, atualiza na hora;
// se esta digitando, mostra um aviso para atualizar quando quiser (nada do que foi digitado se perde).
function atualizarChamadoAberto(id) {
  const viewEl = document.getElementById('view');
  const recarregar = async () => {
    const rascunho = viewEl.querySelector('#msg-content')?.value || '';
    await Views.ticketDetail(id)(viewEl, { silent: true });
    const campo = viewEl.querySelector('#msg-content');
    if (campo && rascunho && !campo.value) campo.value = rascunho;
  };
  if (!editandoNaTela(viewEl)) { recarregar(); return; }
  if (viewEl.querySelector('#aviso-atualizado')) return;
  const aviso = document.createElement('div');
  aviso.id = 'aviso-atualizado';
  aviso.className = 'alert alert-info d-flex align-items-center justify-content-between gap-2 py-2 mb-2 aviso-atualizado';
  aviso.setAttribute('role', 'status');
  aviso.innerHTML = `<span><i class="bi bi-arrow-repeat me-1"></i>Este chamado teve novidades. O que você está escrevendo continua aqui.</span>
    <button type="button" class="btn btn-sm btn-primary">Mostrar novidades</button>`;
  aviso.querySelector('button').onclick = () => { aviso.remove(); recarregar(); };
  viewEl.prepend(aviso);
}

// ---------------- Em atendimento ----------------
// O chamado que o técnico (ou o Administrador Mestre) está atendendo agora. Aparece no menu
// ("Em atendimento #12"), no Painel (card Equipe) e no chamado (botão Atender agora / pausar).
const Atendimento = {
  atualId: null,
  dados: null,
  _quando: 0,
  pode: (u) => !!u && (Roles.isMaster(u) || Roles.can(u, 'ticket.work')),
  async carregar(forcar = false) {
    const u = currentUser();
    if (!this.pode(u)) return null;
    if (!forcar && this.dados && Date.now() - this._quando < 20000) { this.pintarMenu(); return this.dados; }
    try {
      this.dados = await API.get('/tickets/atendimento');
      this._quando = Date.now();
      this.atualId = this.dados.atual ? this.dados.atual.id : null;
    } catch { /* sem rede: mantém o que tinha */ }
    this.pintarMenu();
    return this.dados;
  },
  pintarMenu() {
    const a = document.getElementById('nav-atend');
    if (!a) return;
    const atual = this.dados && this.dados.atual;
    a.classList.toggle('ativo', !!atual);
    a.querySelector('.nav-atend-num').innerHTML = atual ? `<i class="dp-pulso"></i>${ingresso(atual.id)}` : '';
    a.title = atual ? `Atendendo agora: #${atual.id} ${atual.title}` : 'Nenhum chamado em atendimento — clique para escolher';
  },
  async atender(id) { await API.post(`/tickets/${id}/atender`, {}); await this.carregar(true); },
  async parar() { await API.post('/tickets/atendimento/parar', {}); await this.carregar(true); },
};
window.Atendimento = Atendimento;

Views.atendimento = async function atendimento(el) {
  const u = currentUser();
  if (!Atendimento.pode(u)) { location.hash = '#/mine'; return; }
  const d = await Atendimento.carregar(true);
  if (!d) { el.innerHTML = emptyState('Não foi possível carregar', 'Tente de novo em instantes.', 'bi-exclamation-triangle'); return; }
  const TOM = { 4: 'u-stop', 3: 'u-soon', 2: 'u-slow', 1: 'u-req' };
  const URG = { 4: 'Operação parada', 3: 'Parada iminente', 2: 'Operação prejudicada', 1: 'Requisição' };
  const a = d.atual;
  const precisa = (t) => (t.needed_by ? `precisa até ${fmt.date(String(t.needed_by).slice(0, 10) + 'T12:00:00')}` : '');
  const atrasado = (t) => t.needed_by && String(t.needed_by).slice(0, 10) < CalendarUI.todayIso();
  const outros = d.meus.filter((t) => !a || String(t.id) !== String(a.id));
  const porUrg = [4, 3, 2, 1].map((p) => [p, outros.filter((t) => Number(t.priority) === p)]).filter(([, l]) => l.length);

  el.innerHTML = `
    <div class="at-pagina">
      <div class="card panel-card at-atual ${a ? TOM[a.priority] || 'u-req' : 'vazio'}">
        ${a ? `
          <div class="at-atual-cab"><i class="dp-pulso"></i> Atendendo agora <span class="text-muted">· desde ${esc(fmt.timeAgo(d.desde))}</span></div>
          <div class="at-atual-tit">${ingresso(a.id)} ${esc(a.title)}</div>
          <div class="at-atual-meta">
            <span class="tg tg-gray">${esc(a.impact_name || URG[a.priority] || '')}</span> ${badgeStatus(a.status)}
            ${a.location_name ? `<span><i class="bi bi-geo-alt"></i>${esc(a.location_name)}</span>` : ''}
            ${a.requester_name ? `<span><i class="bi bi-person"></i>${esc(a.requester_name)}</span>` : ''}
            ${precisa(a) ? `<span class="${atrasado(a) ? 'text-danger fw-semibold' : ''}"><i class="bi bi-calendar-event"></i>${precisa(a)}</span>` : ''}
          </div>
          <div class="at-atual-acoes">
            <a class="btn btn-primary btn-sm" href="#/tickets/${a.id}"><i class="bi bi-box-arrow-up-right"></i> Abrir o chamado</a>
            <button class="btn btn-outline-secondary btn-sm" id="at-parar"><i class="bi bi-pause-fill"></i> Pausar</button>
          </div>` : `
          <div class="at-vazio"><i class="bi bi-cup-hot"></i>
            <div><b>Você não está atendendo nenhum chamado agora.</b>
              <div class="small text-muted">Escolha abaixo o que vai atender. A equipe vê no Painel o que cada um está fazendo.</div></div></div>`}
      </div>

      <div class="card panel-card">
        <div class="dp-bloco-cab"><span><i class="bi bi-list-task"></i> ${a ? 'Seus outros chamados' : 'Seus chamados em aberto'}</span>
          <span class="small text-muted">do mais urgente para o menos urgente</span></div>
        ${porUrg.length ? porUrg.map(([p, lista]) => `
          <div class="at-grupo ${TOM[p]}"><i></i>${URG[p]} <b>${lista.length}</b></div>
          ${lista.map((t) => `
            <div class="at-item ${TOM[t.priority] || 'u-req'}">
              <div class="at-item-tx">
                <a href="#/tickets/${t.id}" class="at-item-tit">${ingresso(t.id)} ${esc(t.title)}</a>
                <div class="at-item-meta">${badgeStatus(t.status)}
                  ${t.location_name ? `<span><i class="bi bi-geo-alt"></i>${esc(t.location_name)}</span>` : ''}
                  ${precisa(t) ? `<span class="${atrasado(t) ? 'text-danger fw-semibold' : ''}">${precisa(t)}</span>` : ''}</div>
              </div>
              <button class="btn btn-sm btn-outline-success at-atender" data-id="${t.id}"><i class="bi bi-play-fill"></i> Atender agora</button>
            </div>`).join('')}`).join('')
    : `<div class="dp-vazio">${a ? 'Nenhum outro chamado com você.' : 'Nenhum chamado com você agora. Os chamados atribuídos a você aparecem aqui.'}</div>`}
      </div>
      <p class="small text-muted mt-2"><i class="bi bi-info-circle"></i> Começar a atender um chamado <b>Novo</b> ou <b>Atribuído</b> muda a situação para <b>Em andamento</b>.
        Quando você resolve, fecha ou passa o chamado para outro técnico, ele sai daqui sozinho.</p>
    </div>`;

  el.querySelector('#at-parar')?.addEventListener('click', async () => {
    try { await Atendimento.parar(); toast('Atendimento pausado.', 'info'); Views.atendimento(el); } catch (e) { showError(e); }
  });
  el.querySelectorAll('.at-atender').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await Atendimento.atender(b.dataset.id); toast(`Agora você está atendendo o #${b.dataset.id}.`, 'success'); Views.atendimento(el); }
    catch (e) { b.disabled = false; showError(e); }
  }));
};

// Chamados meus (abertos por mim ou comigo) com notificacao nao lida
let novidades = [];
let novidadeDesde = {}; // { id do chamado: aviso mais antigo não lido }
function pintarNovidades() {
  const n = novidades.length;
  const b = document.querySelector('#nav-mine .nav-bell');
  if (b) {
    b.classList.toggle('d-none', n === 0);
    b.querySelector('b').textContent = n > 99 ? '99+' : String(n);
    b.title = n === 1 ? '1 chamado seu teve novidade' : `${n} chamados seus tiveram novidade`;
  }
  document.querySelectorAll('[data-tk-novidade]').forEach((el) => {
    const tem = novidades.includes(Number(el.dataset.tkNovidade));
    el.classList.toggle('d-none', !tem);
    // o card (ou a linha) fica amarelinho enquanto precisa de atenção
    const caixa = el.closest('.kcard, .ticket-row');
    if (caixa) caixa.classList.toggle('atencao', tem || caixa.dataset.semTecnico === '1');
  });
}
window.temNovidade = (id) => novidades.includes(Number(id));
// precisa de atenção: teve novidade, ou está aberto sem técnico e a pessoa pode assumir ou escolher
window.semTecnicoParaMim = (t) => !t.assigned_user_id && !t.assigned_name && [1, 2, 3, 4].includes(Number(t.status))
  && (Roles.can(API.user || {}, 'ticket.take') || Roles.can(API.user || {}, 'ticket.assign'));
// pedidos com novidade (sininho de "Meus pedidos")
let novidadesPedidos = [];
window.pedidoTemNovidade = (id) => novidadesPedidos.includes(Number(id));
function pintarNovidadesPedidos() {
  const n = novidadesPedidos.length;
  const b = document.querySelector('#nav-pedidos .nav-bell');
  if (b) {
    b.classList.toggle('d-none', n === 0);
    b.querySelector('b').textContent = n > 99 ? '99+' : String(n);
    b.title = n === 1 ? '1 pedido seu teve novidade' : `${n} pedidos seus tiveram novidade`;
  }
  document.querySelectorAll('[data-pd-novidade]').forEach((el) => {
    el.classList.toggle('d-none', !novidadesPedidos.includes(Number(el.dataset.pdNovidade)));
  });
}
window.recarregarSino = () => loadBell();
// o calendário escuta para pôr/tirar o sininho das bolinhas
let novidadesAntes = '';
function avisarNovidades() {
  const k = novidades.slice().sort().join(',');
  if (k === novidadesAntes) return;
  novidadesAntes = k;
  document.dispatchEvent(new CustomEvent('novidades'));
}

async function loadBell() {
  try {
    const data = await API.get('/notifications');
    novidades = (Array.isArray(data.mine_tickets) ? data.mine_tickets : []).map(Number);
    novidadeDesde = data.novidade_desde || {};
    pintarNovidades();
    avisarNovidades();
    const antesPd = novidadesPedidos.slice().sort().join(',');
    novidadesPedidos = (Array.isArray(data.mine_orders) ? data.mine_orders : []).map(Number);
    pintarNovidadesPedidos();
    if (novidadesPedidos.slice().sort().join(',') !== antesPd) document.dispatchEvent(new CustomEvent('novidades-pedidos'));
    const countEl = document.getElementById('notif-count');
    const listEl = document.getElementById('notif-list');
    countEl.classList.toggle('d-none', data.unread === 0);
    countEl.textContent = data.unread > 99 ? '99+' : data.unread;
    // (16/12/2026) o sininho mostra só as notificações novas; clicar numa (ou no ×) tira ela da lista na hora.
    //   As já lidas ficam em "Ver as lidas", embaixo.
    const hrefDe = (n) => (n.link && /^#\/[\w/?=&-]*$/.test(n.link) ? n.link : n.ticket_id ? `#/tickets/${n.ticket_id}` : (String(n.title).includes('Manutenção') || !Inv.ligado() ? '#/' : '#/inventario-teste/inventario'));
    const item = (n, nova) => `<div class="notif-item ${nova ? 'unread' : 'lida'}" data-id="${n.id}" data-ticket="${n.ticket_id || ''}">
        <a class="notif-link" href="${hrefDe(n)}"><div class="notif-title">${esc(n.title)}</div><div class="notif-msg">${esc(n.message)}</div><small class="text-muted">${fmt.timeAgo(n.created_at)}</small></a>
        ${nova ? '<button type="button" class="notif-x" title="Dispensar" aria-label="Dispensar esta notificação"><i class="bi bi-x-lg" aria-hidden="true"></i></button>' : ''}</div>`;
    const novas = data.list.filter((n) => !n.is_read);
    const lidas = data.list.filter((n) => n.is_read).slice(0, 20);
    const vazio = '<div class="notif-vazio"><i class="bi bi-check2-circle" aria-hidden="true"></i> Tudo em dia: nenhuma notificação nova.</div>';
    const verLidas = listEl.querySelector('.notif-lidas:not(.d-none)') !== null;
    listEl.innerHTML = `<div class="notif-novas">${novas.length ? novas.map((n) => item(n, true)).join('') : vazio}</div>`
      + (lidas.length ? `<button type="button" class="notif-ver-lidas" aria-expanded="${verLidas}">${verLidas ? 'Esconder as lidas' : `Ver as lidas (${lidas.length})`}</button>
        <div class="notif-lidas ${verLidas ? '' : 'd-none'}">${lidas.map((n) => item(n, false)).join('')}</div>` : '');
    document.getElementById('btn-notif-read').classList.toggle('d-none', !novas.length);
    let naoLidas = data.unread;
    const tirar = (els) => {
      els.forEach((x) => x.classList.add('saindo'));
      naoLidas = Math.max(0, naoLidas - els.length);
      countEl.classList.toggle('d-none', naoLidas === 0);
      countEl.textContent = naoLidas > 99 ? '99+' : naoLidas;
      setTimeout(() => {
        els.forEach((x) => x.remove());
        const box = listEl.querySelector('.notif-novas');
        if (box && !box.querySelector('.notif-item')) { box.innerHTML = vazio; document.getElementById('btn-notif-read').classList.add('d-none'); }
      }, 180);
    };
    // clicar na notificação: marca como lidas as daquele chamado, tira da lista e abre
    listEl.querySelectorAll('.notif-item.unread').forEach((el) => {
      el.querySelector('.notif-link').addEventListener('click', () => {
        const tid = el.dataset.ticket ? Number(el.dataset.ticket) : null;
        tirar(tid ? [...listEl.querySelectorAll(`.notif-item.unread[data-ticket="${tid}"]`)] : [el]);
        API.post('/notifications/read', tid ? { ticket_id: tid } : { id: Number(el.dataset.id) }).then(() => loadBell()).catch(() => {});
      });
      // o ×: dispensa só esta, sem abrir e sem fechar o sininho
      el.querySelector('.notif-x').addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        tirar([el]);
        API.post('/notifications/read', { id: Number(el.dataset.id) }).catch(() => {});
      });
    });
    const bt = listEl.querySelector('.notif-ver-lidas');
    if (bt) bt.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const box = listEl.querySelector('.notif-lidas'); const abrir = box.classList.contains('d-none');
      box.classList.toggle('d-none', !abrir); bt.setAttribute('aria-expanded', String(abrir));
      bt.textContent = abrir ? 'Esconder as lidas' : `Ver as lidas (${lidas.length})`;
    });
  } catch {}
}

// ---------------- Boot ----------------
async function boot() {
  if (!API.token) { location.href = '/'; return; }

  // Valida sessao e atualiza dados do usuario
  try {
    const me = await API.get('/auth/me');
    API.user = me.user;
  } catch {
    API.logout();
    location.href = '/';
    return;
  }

  // Identidade visual e preferencias de voz
  try {
    const s = await (await fetch('/api/settings/public')).json();
    document.title = s.app_name || 'Central de Serviços';
    window.CHAT_LIGADO = !!s.chat_enabled;
    window.FEEDBACK_LIGADO = s.feedback_enabled !== false;
    // (22/12/2026) um servidor ainda sem a chave não manda nada: fica ligado, como era
    window.INVENTARIO_LIGADO = s.inventario_enabled !== false;
    document.getElementById('side-title').textContent = s.app_name || 'Central de Serviços';
    if (s.versao) document.getElementById('side-versao').textContent = `Versão ${s.versao}`;
    const logoBox = document.getElementById('side-logo');
    if (s.logo) {
      logoBox.innerHTML = ''; logoBox.classList.remove('orcim');
      const img = document.createElement('img');
      img.src = s.logo; img.alt = 'Logo';
      logoBox.appendChild(img);
    }
    Voice.init(s);
    if (!s['app.voice_enabled']) {
      document.getElementById('btn-voice').classList.add('off');
      document.getElementById('voice-icon').className = 'bi bi-volume-mute-fill';
      document.getElementById('btn-voice').setAttribute('aria-pressed', 'false');
    }
  } catch {}

  // Empresa única (Grupo Beija-Flor): esconde o que só serve para várias empresas
  try {
    const ents = (await API.get('/entities')).filter((e) => e.active);
    window.EMPRESA_UNICA = ents.length <= 1 ? (ents[0] || null) : null;
    document.body.classList.toggle('empresa-unica', ents.length <= 1);
  } catch {}

  // o teste do dia (nome e datas) aparece no menu lateral; as categorias do inventário (nome e ícone) e os ícones
  //   escolhidos no cadastro de materiais valem em todas as telas
  await Promise.all([
    window.TesteDoDia ? TesteDoDia.carregar(true) : null,
    window.InvCat ? InvCat.carregar() : null,
    window.carregarIconesMat ? carregarIconesMat() : null,
  ]);
  renderPreviewBar();
  renderNav();
  connectSocket();
  TesteInternet.automatico(); // (28/12/2026) toda conta: um teste de internet sozinho, em segundo plano, ao entrar
  loadBell();
  if (window.CHAT_LIGADO) Chat.carregarBolinha();
  carregarAlertaUrgencia();
  carregarRotasHoje();
  // os avisos do menu acompanham o servidor: ao voltar para a aba (se faz mais de 15 s) e a cada minuto com a aba à vista
  const voltou = () => { if (!document.hidden && Date.now() - ultimaSinc > 15000) sincronizarAvisos(0); };
  document.addEventListener('visibilitychange', voltou);
  window.addEventListener('focus', voltou);
  setInterval(() => { if (!document.hidden) sincronizarAvisos(0); }, 60000);

  // eventos do shell
  document.getElementById('btn-logout').onclick = logout;
  aplicarTema(temaAtual());
  document.getElementById('btn-tema').onclick = alternarTema;
  // o "?" discreto ao lado da lua: o tutorial inicial (os menus do perfil), quando a pessoa quiser
  if (window.TutorialInicial && !window.UX_PREVIEW) TutorialInicial.ligar();
  document.getElementById('btn-side-toggle').onclick = (ev) => {
    ev.stopPropagation();
    document.body.classList.toggle('sidebar-open');
  };
  // tablet/celular: fecha o menu ao escolher uma opcao ou ao tocar fora dele
  const closeSidebar = () => document.body.classList.remove('sidebar-open');
  document.getElementById('side-nav').addEventListener('click', (ev) => {
    if (ev.target.closest('a')) closeSidebar();
  });
  // (17/12/2026) Chamados pelo menu (ou pela barra de baixo): abre sem filtro; se já estava na tela, recarrega limpa
  const chamadosLimpo = (ev) => {
    const a = ev.target.closest('a[href="#/tickets"]');
    if (!a) return;
    try { sessionStorage.setItem('tk_menu_limpo', '1'); } catch { /* sem sessionStorage */ }
    if (location.hash === '#/tickets') { ev.preventDefault(); router(); }
  };
  document.getElementById('side-nav').addEventListener('click', chamadosLimpo);
  document.getElementById('tabbar')?.addEventListener('click', chamadosLimpo);
  document.querySelector('.app-main').addEventListener('click', () => {
    if (document.body.classList.contains('sidebar-open')) closeSidebar();
  });
  window.addEventListener('hashchange', closeSidebar);
  document.getElementById('btn-voice').onclick = () => {
    Voice.enabled = !Voice.enabled;
    const el = document.getElementById('btn-voice');
    const ic = document.getElementById('voice-icon');
    el.classList.toggle('off', !Voice.enabled);
    ic.className = Voice.enabled ? 'bi bi-volume-up-fill' : 'bi bi-volume-mute-fill';
    localStorage.setItem('os_voice', Voice.enabled ? '1' : '0');
    // (16/12/2026) ligou o som: toca o bip de um chamado novo, para conferir o volume
    if (Voice.enabled) Voice.bipUrgencia(2);
    el.title = Voice.enabled ? 'Som ligado: bip a cada chamado novo, pela urgência. Clique para desligar.' : 'Som desligado. Clique para ligar.';
    el.setAttribute('aria-pressed', Voice.enabled ? 'true' : 'false');
  };
  document.getElementById('btn-notif-read').onclick = async () => {
    await API.post('/notifications/read').catch(() => {});
    loadBell();
  };

  // restaura preferencia de voz salva
  const savedVoice = localStorage.getItem('os_voice');
  if (savedVoice) {
    Voice.enabled = savedVoice === '1';
    const el = document.getElementById('btn-voice');
    el.classList.toggle('off', !Voice.enabled);
    document.getElementById('voice-icon').className =
      Voice.enabled ? 'bi bi-volume-up-fill' : 'bi bi-volume-mute-fill';
    el.setAttribute('aria-pressed', Voice.enabled ? 'true' : 'false');
  }

  window.addEventListener('hashchange', router);
  router();
  // os pop-ups, um de cada vez: a pergunta do tutorial inicial (primeira vez neste computador), o teste do dia
  //   (uma vez por dia em cada aparelho) e os avisos da equipe da ORCIM (popups.js)
  // (14/12/2026) primeiro acesso de quem tem conta própria: confere o e-mail e o WhatsApp (antes dos outros pop-ups)
  if (window.UxColeta) UxColeta.iniciar();
  if (window.UxCalor) UxCalor.ligarBotao();
  if (window.AB) AB.ligarBotao();
  if (window.UX_PREVIEW) return;
  if (window.ConferirDados) ConferirDados.talvez();
  if (window.TutorialInicial) TutorialInicial.talvezPerguntar();
  if (window.TesteDoDia) TesteDoDia.talvez();
  if (window.Avisos) Avisos.verificar();
}

async function exitPreview() {
  await API.endPreview();
  location.href = '/app.html#/admin/roles';
  location.reload();
}

// Faixa fixa no topo enquanto o admin ve o sistema como outro perfil
function renderPreviewBar() {
  const u = currentUser();
  document.body.classList.toggle('in-preview', !!u.preview);
  if (!u.preview) return;
  const bar = document.createElement('div');
  bar.className = 'preview-bar';
  bar.innerHTML = `
    <i class="bi bi-eye-fill"></i>
    <div class="pv-text">Você está vendo o sistema como <b>${esc(u.preview.role_label || Roles.label(u))}</b>${u.entity_name ? ` em ${esc(u.entity_name)}` : ''}.
      <span class="pv-sub">É uma cópia provisória: nada do que fizer aqui muda os dados reais nem envia avisos.</span></div>
    <button class="btn btn-sm btn-outline-light" id="btn-pv-pode" aria-expanded="false" aria-controls="pv-pode"><i class="bi bi-list-check"></i> O que este perfil pode</button>
    <button class="btn btn-sm btn-light" id="btn-exit-preview"><i class="bi bi-box-arrow-left"></i> Sair da prévia</button>
    <div class="pv-pode-box d-none" id="pv-pode"></div>`;
  document.querySelector('.app-main').prepend(bar);
  bar.querySelector('#btn-exit-preview').onclick = exitPreview;
  // o que este perfil pode e não pode, das permissões salvas (as mesmas que valem nesta prévia)
  const { pode, nao } = resumoPerfil(u.permissions);
  const caixa = bar.querySelector('#pv-pode');
  caixa.innerHTML = `<div><b><i class="bi bi-check2-circle"></i> Pode</b><ul>${pode.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
    ${nao.length ? `<div><b><i class="bi bi-slash-circle"></i> Não pode</b><ul>${nao.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}`;
  bar.querySelector('#btn-pv-pode').onclick = (e) => {
    const aberto = caixa.classList.toggle('d-none') === false;
    e.currentTarget.setAttribute('aria-expanded', String(aberto));
  };
}

function logout() {
  if (API.inPreview) { exitPreview(); return; }
  API.logout();
  location.href = '/';
}

document.addEventListener('DOMContentLoaded', boot);

// ---------------- Celular: tabela larga rola dentro do cartão ----------------
//   (sem isso o navegador do celular encolhe a página inteira para caber a tabela)
(function embrulharTabelas() {
  const view = document.getElementById('view');
  if (!view || !window.MutationObserver) return;
  const embrulha = () => view.querySelectorAll('table').forEach((tb) => {
    if (tb.closest('.table-responsive, .rolagem-x, .modal')) return;
    const w = document.createElement('div');
    w.className = 'table-responsive rolagem-x';
    tb.parentNode.insertBefore(w, tb); w.appendChild(tb);
  });
  let fila = null;
  new MutationObserver(() => { if (fila) return; fila = requestAnimationFrame(() => { fila = null; embrulha(); }); }).observe(view, { childList: true, subtree: true });
}());
// descrição da página (topo): no celular fica numa linha; tocar abre e fecha
document.getElementById('page-desc')?.addEventListener('click', (e) => e.currentTarget.classList.toggle('aberta'));
