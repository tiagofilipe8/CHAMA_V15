// ---------------------------------------------------------------
// Ajuda do menu: um "?" ao lado de cada item do menu lateral.
//   O clique abre uma aba com os processos daquele menu (ex.: em Rotas, "Montar uma rota").
//   Cada processo tem um tutorial guiado (tutoriais.js), que mostra passo a passo na própria tela (tutorial.js).
//   Processo sem tutorial aparece como "em breve".
//   Para ligar um tutorial: Ajuda.registrar('rotas-montar', (nome) => Tutorial.rodar(nome, [...passos]))
//   Revisados em 02/12/2026 com os fluxos de agora (Separar → Iniciar rota → Entregue; Estoque de T.I. no Inventário).
//   (03/12/2026) Mais processos: depois de abrir, encerrar e reabrir; triagem, conversa e nota interna, situação e
//   pausa, pedidos do SGO; os chamados de cada parada da rota e reagendar; situação dos feedbacks; CNPJ e usuário do
//   local; conferir o SGO. Sem um chamado ou uma rota para mostrar, o tutorial usa um exemplo só na tela da pessoa.
//   (07/12/2026) Fluxos novos: checklist "Antes de abrir", incluir pedido de materiais ou manutenção no mesmo chamado,
//   observadores, cargo de quem pede, equipamento reserva, Adicionar item, catálogo em 3 abas, chamados sem data ao
//   lado do calendário, as chaves e o checklist das categorias e o relatório de quem resolveu sem abrir chamado.
// ---------------------------------------------------------------
const Ajuda = (() => {
  // chave: o endereço do menu sem o "?..." (ou um nome especial: abrir-chamado, meus-chamados)
  //   cada processo: [id, nome, o que é, permissão (opcional: só aparece para quem tem)]
  const PROCESSOS = {
    '#/feedback': [
      ['feedback-mandar', 'Mandar um feedback', 'Dúvida, reclamação, sugestão ou algo que não funcionou.'],
      ['feedback-ler', 'Ler os feedbacks', 'Tudo o que mandaram, com a versão do sistema (só o administrador mestre).', 'mestre'],
      ['feedback-situacao', 'Marcar lido, em análise, implementado ou recusado', 'Organizar os feedbacks e ligar ou desligar o menu.', 'mestre'],
      ['feedback-relatorio', 'Exportar o relatório em PDF', 'Por período e versão, separado pelo que foi implementado, está em análise, ainda não foi e foi recusado.', 'mestre'],
      ['feedback-teste', 'Criar um teste', 'O nome e os dias do teste: o menu só aparece nesses dias, com o nome e as datas.', 'mestre'],
    ],
    'abrir-chamado': [
      ['chamado-abrir', 'Abrir um chamado', 'O local, seu nome, cargo e WhatsApp (opcionais), tocar no quadro do assunto, descrever e enviar.'],
      ['chamado-antes', 'Tentar resolver antes de abrir', 'Em algumas categorias aparece um checklist rápido: se resolver, nem precisa abrir o chamado.'],
      ['chamado-incluir', 'Incluir um pedido no mesmo chamado', 'Em algumas categorias (ex.: Funcionário novo) dá para pedir materiais ou manutenção junto.'],
      ['chamado-observador', 'Marcar quem mais vai acompanhar', 'Um colega, o gestor ou alguém da ORCIM recebe os avisos do chamado.'],
      ['chamado-depois', 'O que acontece depois de enviar', 'As etapas do chamado, a conversa e o encerrar.'],
      ['chamado-material', 'Compra de materiais', 'Mouse, cabo, toner e outros itens: a janela com as sugestões, em 3 abas (equipamentos, periféricos e consumíveis).'],
      ['chamado-manutencao', 'Pedir manutenção de um equipamento', 'Achar o equipamento pela etiqueta, pedir o conserto e, se precisar, um equipamento reserva.'],
      ['chamado-anexos', 'Mandar foto ou arquivo', 'Tirar a foto do problema ou anexar um arquivo.'],
    ],
    'meus-chamados': [
      ['meus-acompanhar', 'Acompanhar os meus chamados', 'Ver em que etapa cada chamado está e o que mudou.'],
      ['meus-abas', 'As abas: abertos por mim, observador e equipe', 'Separar os que você abriu, os que acompanha e, para o gestor, os da equipe.'],
      ['meus-conversa', 'Conversar com o técnico', 'Responder no chamado e mandar o que a TI pediu.'],
      ['meus-avaliar', 'Aprovar a solução', 'Conferir o que a TI fez e aprovar ou reprovar.'],
      ['meus-encerrar', 'Encerrar: resolvi ou não preciso mais', 'Avisar a TI para não ir à toa, com o motivo.'],
      ['meus-reabrir', 'Reabrir um chamado', 'O problema voltou depois de fechado (até 3 dias).'],
      ['meus-observar', 'Chamados que você acompanha', 'Quando alguém marca você como observador: o olho na lista, os avisos e o Sair.'],
    ],
    '#/meus-pedidos': [
      ['pedidos-acompanhar', 'Acompanhar um pedido de material', 'Ver se já foi separado, quando sai na rota e quando chega.'],
      ['pedidos-recebi', 'Confirmar que recebi', 'Avisar que o item chegou (quando está a caminho do local).'],
      ['pedidos-manutencoes', 'Acompanhar uma manutenção', 'Ver em que etapa está o conserto do equipamento.'],
    ],
    '#/atendimento': [
      ['atend-comecar', 'Atender um chamado', 'Escolher o chamado que você está atendendo agora.'],
      ['atend-pausar', 'Pausar e voltar ao atendimento', 'Parar um chamado e continuar depois.'],
      ['atend-fechar', 'Fechar o chamado', 'Os 2 passos para fechar, com a avaliação de quem abriu.'],
    ],
    '#/tickets': [
      ['tickets-achar', 'Achar um chamado', 'Buscar e filtrar por posto, situação e urgência.'],
      ['tickets-assumir', 'Pegar um chamado novo', 'Assumir os novos que ainda não têm técnico.', 'ticket.take'],
      ['tickets-triagem', 'Fazer a triagem', 'Corrigir categoria, urgência, local e equipamento.', 'ticket.triage'],
      ['tickets-conversa', 'Conversar, chamar no WhatsApp e nota interna', 'Falar com quem abriu (no chamado ou no WhatsApp que ela deixou) ou só com a equipe.', 'equipe'],
      ['tickets-situacao', 'Mudar a situação e pausar', 'Em andamento, em pausa com motivo e fechar.', 'ticket.work'],
      ['tickets-sgo', 'Pedidos que vêm do SGO', 'O selo, quem pediu e o chamado perdido (sem local).', 'equipe'],
      ['tickets-observadores', 'Observadores do chamado', 'Quem acompanha o chamado, marcar mais gente e tirar.'],
      ['tickets-antes', 'Ver o que a pessoa tentou antes de abrir', 'O checklist que ela respondeu (ou o motivo de pular).', 'equipe'],
      ['tickets-item', 'Pedir uma peça dentro do chamado', 'O Adicionar item: a peça (ou o equipamento reserva) entra no pedido do mesmo chamado.', 'equipe'],
      ['tickets-vistas', 'Trocar a vista', 'Lista, quadro ou calendário de necessidade.'],
      ['tickets-calendario', 'Usar o calendário por posto', 'Filtrar por posto, ver entregas e manutenções e os chamados sem data, ao lado.'],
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
    '#/ocorrencias': [
      ['ocorrencias-registrar', 'Registrar uma ocorrência', 'O que deu errado, onde, quem causou e se parou a operação.', 'equipe'],
      ['rel-ocorrencias', 'Tirar o relatório em PDF', 'Com o período e o local que estão na tela.', 'equipe'],
      ['ocorrencias-chamado', 'Ligar a um chamado (ou abrir um)', 'Pelo número do chamado, ou abrir o chamado na hora já com a ocorrência.', 'equipe'],
    ],
    '#/rotas': [
      ['rotas-montar', 'Montar uma rota', 'Na própria tela de Rotas: os locais, o dia e o técnico, o que levar e agendar.', 'equipe'],
      ['rotas-mapa', 'Usar o mapa', 'Pôr e tirar locais da rota clicando no mapa.', 'equipe'],
      ['rotas-chamados', 'Escolher os chamados de cada parada', 'A lista de chamados do local: desmarque o que fica para outra visita.', 'equipe'],
      ['rotas-levar', 'Separar e conferir o que levar', 'Só vai o que está separado; dá para separar ali o que tem na ORCIM.', 'equipe'],
      ['rotas-concluir', 'Iniciar, entregar e concluir a rota', 'Iniciar rota, Entregar ou Não entregue em cada parada e Concluir.', 'equipe'],
      ['rotas-reagendar', 'Reagendar uma rota não concluída', 'A rota que passou do dia sem concluir.', 'equipe'],
      ['rotas-agenda', 'Ver a agenda das rotas', 'Quando a ORCIM passa nos locais da empresa (só para ver).', 'fora_equipe'],
    ],
    '#/visitas': [
      ['visitas-ver', 'Ver quando a TI vem', 'As visitas marcadas para o seu local.'],
    ],
    '#/consulta/internet': [
      ['ci-testar', 'Testar a internet', 'Medir agora e ver os testes gravados com a data. Cada conta faz um sozinha ao entrar no sistema.'],
    ],
    '#/consulta/sefaz': [
      ['cs-sefaz', 'A SEFAZ MG está no ar?', 'O que cada cor quer dizer e os sites oficiais.'],
    ],
    '#/inventario-teste/inventario': [
      ['inv-achar', 'Achar um item', 'Buscar pelo nome, pela etiqueta da ORCIM ou pela da empresa.'],
      ['inv-ficha', 'Ver a ficha de um item', 'Clicar no item abre a ficha ao lado: entrega, manutenção, fotos e histórico.'],
      ['inv-mover', 'Mover um item', 'Arrastar entre o Ativo e o Estoque de T.I. do local, outro local ou uma pessoa.', 'inventory.manage'],
      ['inv-baixa', 'Tirar um item do estoque', 'Arrastar para o Ativo ou dar baixa pela ficha, dizendo o motivo.', 'stock.withdraw'],
      ['inv-etiqueta', 'Preencher a etiqueta da ORCIM', 'Quando o item ainda não tem a etiqueta colada.', 'inventory.manage'],
      ['inv-manutencao', 'Pedir manutenção de um item', 'Abrir o chamado de conserto a partir do item.'],
      ['inv-novo', 'Cadastrar um item novo', 'O botão Novo item já vem com o local escolhido; "Escolher do catálogo" preenche o nome e a categoria.', 'inventory.manage'],
    ],
    '#/pedidos': [
      ['pedidos-lista', 'Ler a lista de pedidos', 'Cada chamado numa linha: abra para ver os itens.'],
      ['pedidos-atender', 'Atender um pedido', 'Dizer de onde sai: estoque do local, separar da ORCIM ou comprar.', 'equipe'],
      ['pedidos-receber', 'Receber o que chegou na ORCIM', 'Fornecedor e nota; se for equipamento, série e etiqueta de cada unidade.', 'equipe'],
      ['pedidos-entregar', 'Levar na rota e entregar', 'O separado vai na rota do local; na parada, fotos, etiqueta, quem recebeu e a assinatura.'],
      ['pedidos-preco', 'Achar os itens sem preço', 'O filtro "Sem preço" no topo da lista (só o administrador vê preço).', 'mestre'],
    ],
    '#/inventario-teste/orcim': [
      ['orcim-registrar2', 'Registrar um item no Estoque da ORCIM', 'O botão Registrar item no topo, com o catálogo em 3 abas.'],
      ['orcim-enviar2', 'Mandar um item para um posto (sem chamado)', 'Arrastar para o local na lista. Para um chamado, Separar no pedido.'],
      ['orcim-separado2', 'Ver a situação de cada item', 'Todos, Livre, Separado, Em conserto e Chegando; o selo no item diz a situação.'],
    ],
    '#/inventario-teste/manutencao': [
      ['jmanut-pedir', 'Pedir manutenção', 'Escolher o item e contar o problema.'],
      ['jmanut-etapa', 'Mudar a etapa de uma manutenção', 'A buscar, retirado, em conserto, pronto, voltando e devolvido.'],
    ],
    '#/inventario-teste/relatorio': [
      ['jrel-ler', 'Ler o relatório do inventário', 'Placar dos postos, retiradas por motivo e por mês.'],
    ],
    '#/causas': [
      ['causas-ver', 'Ver por que os chamados abrem', 'As causas por posto e por razão.'],
      ['causas-notas', 'Ver as notas', 'Como os atendimentos foram avaliados.'],
    ],
    '#/autoatendimento': [
      ['auto-ler', 'Ler o autoatendimento', 'Quem resolveu sem abrir chamado, os pedidos incluídos em outros chamados, o reserva e os observadores.'],
    ],
    '#/relatorios': [
      ['rel-pdf', 'Gerar um relatório em PDF', 'Escolher o período e baixar.'],
      ['rel-autoatendimento', 'Ver quem resolveu sem abrir chamado', 'O Antes de abrir, os pedidos incluídos em outros chamados, o equipamento reserva e os observadores.'],
    ],
    '#/entregas/nova': [
      ['entrega-nova', 'Registrar uma entrega', 'Em quatro passos: o local e o chamado, os itens (etiqueta, nome, modelo e fotos), com quem fica e quem recebeu. Nada é obrigatório.', 'inventory.manage'],
    ],
    '#/entregas': [
      ['entrega-lista', 'Achar uma entrega', 'Pelo item, pela etiqueta, por quem recebeu ou pelo código do comprovante.'],
      ['entrega-completar', 'Completar a ficha do item', 'Quando a entrega foi registrada sem a etiqueta ou sem o modelo.', 'inventory.manage'],
      ['entrega-chamado', 'Ligar uma entrega a um chamado', 'Quando ela foi registrada sem o chamado, ou faltou marcar um item.', 'inventory.manage'],
      ['entrega-codigo', 'Conferir o código', 'O que é o código do comprovante e o que quer dizer quando ele não confere.'],
    ],
    '#/relatorio-entregas': [
      ['entrega-relatorio', 'Tirar o relatório de entregas', 'Escolher o período e o local e baixar o PDF.'],
    ],
    '#/relatorio-ocorrencias': [
      ['rel-ocorrencias', 'Tirar o relatório de ocorrências', 'Escolher o período e o local e baixar o PDF.', 'equipe'],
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
      ['loc-cnpj', 'CNPJ e usuário do local', 'Para os pedidos do SGO caírem no local certo.'],
      ['loc-tecnico', 'Escolher o técnico responsável', 'O chamado aberto no local já nasce com ele.'],
    ],
    '#/admin/users': [
      ['usu-cadastrar', 'Cadastrar uma pessoa', 'ORCIM ou empresa, o perfil, o local e o acesso.'],
      ['usu-perfil', 'Mudar o perfil de alguém', 'O que a pessoa pode ver e fazer.'],
      ['usu-locais', 'Pessoa que atende vários locais', 'Supervisor, folguista ou comprador: onde pede entrega e vê o inventário.'],
    ],
    '#/admin/materials': [
      ['mat-cadastrar', 'Cadastrar um material', 'Equipamento, periférico ou consumível do catálogo, com foto ou ícone.'],
      ['mat-ordem', 'Mudar a ordem da lista', 'Por categoria, ícone ou ordem alfabética: é a ordem da requisição.'],
      ['mat-categorias', 'Categorias do inventário', 'Criar, mudar o nome e o ícone, e excluir.'],
    ],
    '#/admin/categories': [
      ['cat-criar', 'Criar uma categoria de chamado', 'E as opções que aparecem ao abrir o chamado.'],
      ['cat-assunto', 'Escolher o assunto de cada categoria', 'Em qual quadro do Abrir chamado ela aparece.'],
      ['cat-incluir', 'Ligar pedido de materiais e manutenção', 'As chaves "Pode incluir no chamado" de cada categoria.'],
      ['cat-prazo', 'Mudar o prazo de cada urgência', 'O SLA dos chamados novos, em horas ou dias.'],
      ['cat-checklist', 'Montar o checklist Antes de abrir', 'Os passos fáceis que a pessoa tenta antes de abrir o chamado.'],
    ],
    '#/admin/roles': [
      ['perfis-ajustar', 'Ajustar as permissões de um perfil', 'O que cada perfil pode ver e fazer.'],
    ],
    '#/admin/settings': [
      ['config-mudar', 'Mudar as configurações', 'Avisos, chat, menu de feedback e outras opções.'],
      ['config-inventario', 'Ligar ou desligar o inventário', 'Some das telas de todos sem apagar nada, e volta como estava.'],
      ['config-backup', 'Guardar uma cópia do banco', 'O backup com a versão do sistema, a do banco e a sua anotação.'],
    ],
    '#/avisos': [
      ['avisos-criar', 'Criar e publicar um pop-up', 'Quando aparece, tempo na tela, votação, fotos e PDF, testar e publicar.'],
    ],
    '#/avisos/relatorio': [
      ['avisos-relatorio', 'Ler o relatório de votos', 'Quem viu, votou, baixou e quanto tempo ficou aberto.'],
    ],
    '#/admin/integracao': [
      ['sgo-chave', 'Ligar o SGO', 'Gerar a chave e passar para o pessoal do SGO.'],
      ['sgo-locais', 'Conferir os locais do SGO', 'CNPJ, usuário do local e chamados perdidos.'],
    ],
  };
  const tutoriais = {}; // id do processo -> função que guia a pessoa (tutoriais.js)
  // (22/12/2026) inventário desligado: os processos que são só dele somem, e estes mudam a frase
  const SO_INVENTARIO = new Set(['chamado-manutencao', 'pedidos-manutencoes', 'mat-categorias']);
  const SEM_INVENTARIO = {
    'chamado-incluir': 'Em algumas categorias (ex.: Funcionário novo) dá para pedir materiais junto.',
    'tickets-triagem': 'Corrigir categoria, urgência e local.',
    'tickets-item': 'O Adicionar item: a peça entra no pedido do mesmo chamado.',
    'tickets-calendario': 'Filtrar por posto, ver as entregas e os chamados sem data, ao lado.',
    'rotas-levar': 'O que está separado já vai marcado; o que falta separar você marca se for levar.',
    'pedidos-atender': 'Cotar, escolher a loja e marcar como comprado.',
    'pedidos-receber': 'Fornecedor e nota do que chegou.',
    'auto-ler': 'Quem resolveu sem abrir chamado, os pedidos incluídos em outros chamados e os observadores.',
    'rel-autoatendimento': 'O Antes de abrir, os pedidos incluídos em outros chamados e os observadores.',
    'usu-locais': 'Supervisor, folguista ou comprador: para onde pede entrega.',
    'cat-incluir': 'A chave "Pode incluir no chamado" de cada categoria.',
  };
  const NOME_SEM_INVENTARIO = { 'cat-incluir': 'Ligar pedido de materiais' };
  // os processos de um menu que esta pessoa pode fazer
  // 4º campo: uma permissão, 'mestre', 'equipe' (equipe da ORCIM) ou 'fora_equipe' (Gestor e Usuário)
  const daEquipe = (u) => Roles.isMaster(u) || ['admin', 'moderator', 'technician'].includes(u.role);
  const processos = (chave) => (PROCESSOS[chave] || []).filter(([id, , , perm]) => {
    const u = API.user || {};
    if (!Inv.ligado() && SO_INVENTARIO.has(id)) return false;
    if (!perm) return true;
    if (perm === 'mestre') return Roles.isMaster(u);
    if (perm === 'equipe') return daEquipe(u);
    if (perm === 'fora_equipe') return !daEquipe(u);
    return Roles.can(u, perm);
  }).map((p) => (Inv.ligado() || !SEM_INVENTARIO[p[0]] ? p : [p[0], NOME_SEM_INVENTARIO[p[0]] || p[1], SEM_INVENTARIO[p[0]], p[3]]));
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
    const lista = processos(bt.dataset.ajuda);
    if (!lista.length) lista.push(['tela-geral', `Como usar ${nome}`, 'O que dá para fazer nesta tela.']);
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
      <div class="ajuda-pe"><i class="bi bi-play-circle"></i> Clique num processo: o passo a passo aparece na própria tela (Esc sai).</div>`;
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
    if (tutoriais[id]) { fechar(); tutoriais[id](nome); return; }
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

  return { marcar, abrir, fechar, iniciar, registrar, processos, PROCESSOS };
})();
window.Ajuda = Ajuda;
