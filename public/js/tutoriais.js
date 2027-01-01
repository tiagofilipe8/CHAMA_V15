// ---------------------------------------------------------------
// Tutoriais guiados de cada processo da ajuda do menu (o "?" ao lado de cada item).
//   Só apontam e explicam: não salvam nada. Seguem os fluxos de 02/12/2026 (Separar → Iniciar rota → Entregue,
//   Estoque de T.I. no Inventário, Estoque da ORCIM na aba dela). Quando a parte não está na tela (ex.: ainda não
//   tem chamado), o balão explica do mesmo jeito.
// (03/12/2026) Mais passos e mais processos. Quando o tutorial precisa de um chamado (ou de uma rota) e a pessoa não
//   tem nenhum que sirva, entra um exemplo de mentira só na tela dela (exemplo.js); nada é salvo e ele some ao sair.
// (07/12/2026) Fluxos novos: Antes de abrir (checklist), incluir pedido no mesmo chamado, observadores, cargo, equipamento
//   reserva, Adicionar item, o que a pessoa tentou, catálogo em 3 abas, chamados sem data, chaves e checklist das categorias.
// ---------------------------------------------------------------
(() => {
  //   passos pode ser uma função: monta na hora, conforme o perfil de quem vê
  // (22/12/2026) inventário desligado: o passo com semInv: false sai; com semInv: 'texto', a frase muda (titSemInv muda o título)
  //   (23/12/2026) semPreco: a frase para quem não vê preço (só o Administrador Mestre vê)
  const doInventario = (lista) => { const ps = Roles.can(API.user || {}, 'values.view') ? lista : lista.map((p) => (p.semPreco ? { ...p, texto: p.semPreco, titulo: p.titSemPreco || p.titulo, semInv: undefined } : p)); return (Inv.ligado() ? ps : ps.filter((p) => p.semInv !== false)
    .map((p) => (p.semInv ? { ...p, texto: p.semInv, titulo: p.titSemInv || p.titulo } : p))); };
  const def = (id, passos) => Ajuda.registrar(id, (nome) => Tutorial.rodar(nome, doInventario(typeof passos === 'function' ? passos() : passos)));
  const daEquipe = () => ['admin', 'moderator', 'technician'].includes((API.user || {}).role);
  // telas de exemplo (exemplo.js): a lista vazia ganha um registro de mentira enquanto o tutorial está aberto
  //   tipo: 'item' (inventário), 'orcim', 'pedido', 'manut', 'feedback', 'aviso'
  const telaEx = (tipo, dest) => () => Exemplo.tela(tipo, typeof dest === 'function' ? dest() : dest);
  // a equipe abre chamado para uma empresa: sem empresa escolhida, escolhe a primeira para a tela mostrar as categorias
  const escolherEmpresa = () => {
    const s = document.getElementById('nt-entity');
    if (s && !s.value && s.options.length > 1) { s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  const vis = (e) => !!e && e.getBoundingClientRect().width > 0;
  const clicar = (sel) => () => { const e = document.querySelector(sel); if (e) e.click(); };
  // clica só se a parte ainda não estiver aberta
  const abrirSe = (aberto, sel) => () => { if (!vis(document.querySelector(aberto))) clicar(sel)(); };
  const meus = () => document.getElementById('nav-mine')?.getAttribute('href') || '#/mine';
  // a ficha aberta (de um tutorial anterior) esconde a lista de locais em telas menores
  const fecharFicha = () => { if (window.ItemJanela && ItemJanela.aberta && ItemJanela.aberta()) ItemJanela.fechar(); };
  const abrirFicha = () => { if (!document.querySelector('.ij.ij-lado')) document.querySelector('#ig-dois .ig-slot:not(.vazio)')?.click(); };
  const abrirPedidos = () => { const b = document.querySelector('[data-abrir-todos="abrir"]'); if (b && !b.hidden) b.click(); else if (!document.querySelector('.pd-acc[open]')) document.querySelector('.pd-acc > summary')?.click(); };
  // um chamado de verdade que sirva para o passo (filtro) ou, se não tiver, o de exemplo naquele estado
  const chamadoEx = (filtro, qual = 'novo') => () => Exemplo.chamado(filtro, qual);
  const eu = () => (API.user || {}).id;
  const aberto = (t) => [1, 2, 3, 4].includes(Number(t.status));
  const comigo = (t) => String(t.assigned_user_id || '') === String(eu()) && [2, 3].includes(Number(t.status));
  const meu = (t) => String(t.requester_id || '') === String(eu());
  // a lista com o exemplo, se a pessoa ainda não tiver nenhum chamado nela
  //   (se a pessoa já está nessa tela, ela é refeita para o exemplo entrar)
  const listaEx = (dest, qual = 'novo') => async () => {
    await Exemplo.ligar(qual);
    const d = typeof dest === 'function' ? dest() : dest;
    if (String(location.hash).split('?')[0] === String(d).split('?')[0] && typeof router === 'function') await router();
    return d;
  };
  const rotaEx = () => Exemplo.rota();
  // a agenda (ou as Visitas da TI) sem rota nenhuma ganha a rota de exemplo
  const agendaEx = (dest) => async () => { await Exemplo.ligar('novo', { rota: true }); if (String(location.hash).split('?')[0] === dest && typeof router === 'function') await router(); return dest; };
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
    { ir: telaEx('feedback', '#/feedback'), alvo: '.fb-lista-card', titulo: 'Os feedbacks', texto: 'Tudo o que mandaram, do mais novo para o mais velho, com quem mandou, o perfil, o local e a tela em que estava. Cada um novo também chega no sininho.' },
    { alvo: ['.fb-filtro', '[data-fb-sit]'], titulo: 'Filtrar pela situação', texto: '<b>Novos</b> (o número no menu), <b>Em análise</b>, <b>Implementados</b>, <b>Recusados</b>, <b>Lidos</b> e <b>Todos</b>, com quantos tem em cada.' },
    { alvo: ['.fb-versao', '.fb-lista-card'], titulo: 'A versão do sistema', texto: 'Cada feedback guarda a versão e a data da atualização em que foi escrito: dá para saber se já era a versão com a correção.', falta: 'A versão aparece em cada feedback recebido.' },
  ]);
  def('feedback-situacao', [
    { ir: telaEx('feedback', '#/feedback'), alvo: ['.fb-marcar', '.fb-lista-card'], titulo: 'Marcar a situação', texto: '<b>Lido</b> (vi), <b>Em análise</b> (vamos ver), <b>Implementado</b> (já está no sistema) ou <b>Recusado</b> (não vai ser feito). Clicar de novo na situação marcada volta para Novo.', falta: 'Os botões aparecem em cada feedback recebido.' },
    { alvo: ['.fb-item .tg:last-of-type', '.fb-lista-card'], titulo: 'Quem marcou e quando', texto: 'Passe o mouse na situação para ver quem marcou e quando. Quem mandou não recebe resposta: é só para organizar a equipe.' },
    { ir: '#/admin/settings', alvo: '#s-feedback', titulo: 'Ligar e desligar o menu', texto: 'Em <b>Configurações</b>, o menu de feedback liga e desliga. Desligado, some para todos e fica só para você ler o que já chegou: nada é apagado.' },
  ]);
  def('feedback-relatorio', [
    { ir: telaEx('feedback', '#/feedback'), alvo: ['.fb-exportar', '.fb-lista-card'], titulo: 'Exportar o relatório', texto: 'Em <b>Feedbacks recebidos</b>, o botão <b>Exportar relatório (PDF)</b> abre o relatório.' },
    { ir: '#/feedback/relatorio', alvo: '#fbr-de', titulo: 'O período', texto: 'De que dia até que dia (horário de Brasília). Os atalhos pegam os últimos 7 ou 30 dias, ou desde o primeiro feedback.' },
    { alvo: 'input[name="fbr-v"]', titulo: 'A versão do sistema', texto: 'Marque só a versão que quer avaliar (cada uma com a data da atualização e quantos feedbacks tem), ou todas.', falta: 'As versões aparecem quando houver feedback.' },
    { alvo: 'input[name="fbr-s"]', titulo: 'Situação e categoria', texto: 'Escolha o que entra: implementados, em análise, novos, lidos, recusados; e as categorias (sugestões, algo não funcionou, reclamações, dúvidas, outros).' },
    { alvo: 'input[name="fbr-por"]', titulo: 'Como separar', texto: '<b>Por situação</b>: Implementados, Em análise, Ainda não implementados e Recusados, cada um dividido por categoria. Ou <b>por categoria</b>, cada uma dividida pela situação.' },
    { alvo: '#fbr-box', titulo: 'A prévia', texto: 'O documento aparece aqui e muda a cada filtro: primeiro o resumo (quantos de cada, por categoria e por versão), depois os feedbacks separados.' },
    { alvo: '#fbr-pdf', titulo: 'Baixar o PDF', texto: 'Abre a impressão só com o documento: escolha <b>Salvar como PDF</b>. O nome do arquivo já vem com o período.' },
  ]);

  def('feedback-teste', [
    { ir: '#/feedback', alvo: ['.fb-testes-card', '#fb-teste-novo'], titulo: 'Os testes', texto: 'Em <b>Testes</b> ficam os testes do sistema: os que estão acontecendo, os próximos e os encerrados, com quantos feedbacks cada um recebeu.' },
    { alvo: '#fb-teste-novo', titulo: 'Novo teste', texto: '<b>Novo teste</b>: o nome, o dia em que começa, o dia em que termina e o que testar (aparece no aviso do dia).' },
    { alvo: '#nav-feedback', titulo: 'No menu', texto: 'O menu de feedback só aparece enquanto o teste dura, com o nome e as datas dele (ex.: dia 2 de 5). Quando o teste acaba, ele some para todos; só o administrador mestre continua vendo.', antes: () => { if (window.matchMedia('(max-width: 992px)').matches) document.body.classList.add('sidebar-open'); } },
    { alvo: ['#fb-form', '.fb-intro'], titulo: 'O aviso do dia', texto: 'Em cada aparelho, uma vez por dia, abre um aviso do teste com o caminho para mandar feedback e o <b>?</b> de cada menu. Cada feedback guarda em qual teste foi escrito; o relatório em PDF filtra por teste.', antes: () => document.body.classList.remove('sidebar-open') },
  ]);

  // ---------- Sistema: pop-ups de avisos ----------
  const editorAviso = () => { if (!vis(document.querySelector('#av-titulo'))) document.querySelector('#av-novo')?.click(); };
  def('avisos-criar', [
    { ir: '#/avisos', alvo: '#av-novo', titulo: 'Novo pop-up', texto: 'Os pop-ups aparecem na tela de todos (ou só da equipe, ou só das empresas). Só a equipe da ORCIM cadastra.' },
    { antes: editorAviso, alvo: '#av-titulo', titulo: 'Título e mensagem', texto: 'O que todo mundo precisa saber. Links que começam com https:// viram clicáveis.' },
    { antes: editorAviso, alvo: '.av-freq', titulo: 'Quando aparece', texto: '<b>Agora</b> (na hora para quem está logado e no próximo login dos outros), <b>Uma vez</b>, <b>Todo dia</b>, <b>Toda semana</b> (nos dias escolhidos) ou <b>Todo mês</b> (no dia escolhido), entre o começo e o fim.' },
    { antes: editorAviso, alvo: '#av-trava', titulo: 'Tempo na tela', texto: 'Quantos segundos o pop-up fica aberto antes de poder fechar (com a contagem no botão). <b>0</b> = fecha na hora.' },
    { antes: editorAviso, alvo: '#av-voto', titulo: 'Votação', texto: 'Ligada, a pessoa responde com joinha para cima ou para baixo. Os votos vão para o <b>Relatório de votos</b>.' },
    { antes: editorAviso, alvo: '#av-add', titulo: 'Fotos e PDF', texto: 'Anexe fotos ou PDF (até 10 MB cada). O relatório conta quem baixou cada um.' },
    { antes: editorAviso, alvo: '#av-testar', titulo: 'Testar antes de publicar', texto: '<b>Testar pop-up</b> mostra exatamente como vai aparecer, com a trava e os anexos. Nada é registrado.' },
    { antes: editorAviso, alvo: ['#av-publicar', '#av-salvar'], titulo: 'Salvar ou publicar', texto: '<b>Salvar rascunho</b> guarda sem mostrar para ninguém. <b>Salvar e publicar</b> começa a aparecer. Na lista: pausar, encerrar e ver o relatório.' },
  ]);
  def('avisos-relatorio', [
    { ir: async () => { await Exemplo.tela('aviso', '#/avisos/relatorio'); return '#/avisos/relatorio'; }, alvo: ['.av-rel-tab', '#view'], titulo: 'Todos os pop-ups', texto: 'Cada pop-up com quem criou e quando, quando aparece, a trava, quantos viram, os votos e os downloads.' },
    { ir: () => Exemplo.aviso(), alvo: '.av-rel-dados', titulo: 'Os dados do pop-up', texto: 'Quando foi criado, por quem, quando foi publicado, quando aparece, o tempo na tela antes de fechar e para quem.' },
    { alvo: '.av-kpis', titulo: 'Os números', texto: 'Quantas pessoas viram, o tempo médio que ficou aberto, os joinhas para cima e para baixo e os downloads dos anexos.' },
    { alvo: ['.av-kpis ~ .card:last-child', '.av-kpis'], titulo: 'O que cada pessoa fez', texto: 'Quem viu, votou, baixou o anexo e fechou (depois de quantos segundos), com a data e a hora.' },
  ]);

  // ---------- Abrir chamado ----------
  // (31/12/2026) os quadros por assunto ficam sempre à vista; as opções de um assunto flutuam por cima
  const verCategorias = () => escolherEmpresa();
  const abrirUmAssunto = () => { if (!document.querySelector('#nt-cat-box .ca-assunto[aria-expanded="true"]')) document.querySelector('#nt-cat-box .ca-assunto')?.click(); };
  def('chamado-abrir', [
    { ir: '#/new', alvo: ['#nt-where-box', '#nt-where'], titulo: 'Onde está acontecendo', texto: 'O local já vem com o seu posto. Se for em outro lugar, use <b>Alterar</b>.' },
    { alvo: '#nt-contato', titulo: 'Seu nome, cargo e WhatsApp', texto: 'Os três são opcionais e ficam salvos neste aparelho. Com o WhatsApp com DDD, o técnico fala com você direto; o cargo (gerente, caixa, frentista...) ajuda ele a saber com quem está falando.' },
    { alvo: '#nt-obs-box', titulo: 'Quem mais vai acompanhar', texto: 'Opcional: marque um colega, o gestor ou alguém da ORCIM. A pessoa recebe os avisos deste chamado e consegue abri-lo.' },
    { antes: verCategorias, alvo: ['#nt-cat-box .ca-grade', '#nt-cat-box'], titulo: 'Do que você precisa', texto: 'Toque no quadro do assunto. Não achou? <b>Outro problema</b>. Para pedir algo, use <b>Compra de materiais</b> (mouse, cabo, toner), no cartão ao lado, ou <b>Pedir manutenção</b> (conserto de um equipamento com etiqueta).',
      semInv: 'Toque no quadro do assunto. Não achou? <b>Outro problema</b>. Para pedir algo (mouse, cabo, toner), use o cartão <b>Compra de materiais</b>.' },
    { antes: abrirUmAssunto, alvo: ['#nt-cat-box .ca-sub:not([hidden])', '#nt-cat-box'], titulo: 'As opções do assunto', texto: 'Elas aparecem por cima da tela, junto do quadro: toque na que mais parece. O quadro fica marcado com o que você escolheu. Para mudar, é só tocar em outro.' },
    { alvo: '#nt-cat-box', titulo: 'Algumas categorias têm mais', texto: 'Ao escolher, algumas abrem um <b>checklist rápido</b> para tentar resolver sozinho antes de abrir; outras mostram, embaixo da descrição, botões para <b>incluir um pedido de materiais ou de manutenção</b> no mesmo chamado.',
      semInv: 'Ao escolher, algumas abrem um <b>checklist rápido</b> para tentar resolver sozinho antes de abrir; outras mostram, embaixo da descrição, um botão para <b>incluir um pedido de materiais</b> no mesmo chamado.' },
    { alvo: '#nt-desc', titulo: 'Descreva o que você precisa', texto: 'Com as suas palavras: o que está acontecendo, desde quando e o que você já tentou. Quanto mais detalhe, menos a TI precisa perguntar.' },
    { alvo: ['#nt-pick-photo', '#nt-pick-files'], titulo: 'Foto ajuda muito', texto: 'Uma foto da tela com erro ou do equipamento já adianta o atendimento.' },
    { alvo: '#nt-impact-box', titulo: 'Está atrapalhando o trabalho?', texto: 'De <b>Requisição</b> (nada parado) até <b>Operação parada</b> (não dá para trabalhar ou vender). A TI atende primeiro o que está parado: use Operação parada só quando for mesmo.' },
    { alvo: '#nt-step-5', titulo: 'Para quando precisa', texto: 'É opcional: toque no dia em que você precisa disso pronto. O número em cada dia mostra quantos chamados a TI já tem para ele. Sem pressa? Deixe sem data.' },
    { alvo: '#btn-submit', titulo: 'Enviar', texto: 'A equipe de TI recebe na hora e você recebe o número do chamado. Acompanhe em <b>Meus chamados</b>: cada novidade acende o sininho.' },
  ]);
  // (07/12/2026) o checklist "Antes de abrir" da categoria
  def('chamado-antes', [
    { ir: '#/new', antes: verCategorias, alvo: '#nt-cat-box', titulo: 'Antes de abrir, tente isto', texto: 'Em algumas categorias (ex.: Internet ou rede, Impressora), ao escolher abre um checklist com coisas fáceis: apertar os cabos, ver as luzes do equipamento, reiniciar. Muitas vezes resolve em poucos minutos.' },
    { alvo: '#nt-cat-box', titulo: 'Fiz ou Não consegui', texto: 'Marque cada passo. Passo com espera tem a contagem (ex.: depois de reiniciar o modem). O botão de abrir o chamado só libera depois de responder todos.' },
    { alvo: '#nt-cat-box', titulo: 'Resolveu?', texto: '<b>Resolveu!</b> fecha sem abrir chamado. Se não resolveu, <b>Tentei tudo, abrir o chamado</b>: o técnico já vê o que você tentou e não precisa perguntar de novo.' },
    { alvo: '#nt-cat-box', titulo: 'Não dá para tentar agora', texto: 'Se não dá (ex.: o caixa parou e a loja está cheia), <b>Não dá para tentar agora</b> e diga o motivo: o chamado abre e o técnico vê o motivo. O <b>X</b> volta para escolher outra categoria.' },
  ]);
  // (07/12/2026) incluir pedido de materiais ou manutenção numa categoria comum
  const escolherJunto = () => {
    if (document.getElementById('nt-extra')) return;
    const b = [...document.querySelectorAll('#nt-cat-box .ca-op')].find((x) => /Funcionário novo/i.test(x.textContent));
    if (b) b.click();
  };
  def('chamado-incluir', [
    { ir: '#/new', antes: verCategorias, alvo: '#nt-cat-box', titulo: 'Categorias que deixam incluir', texto: 'Algumas categorias deixam pedir junto, no mesmo chamado, <b>materiais</b> (ex.: o computador e o mouse do funcionário novo, o toner da impressora) ou a <b>manutenção</b> de um equipamento (ex.: a impressora que não liga).' },
    { antes: escolherJunto, alvo: ['#nt-extra', '#nt-cat-box'], titulo: 'Embaixo da descrição', texto: '<b>Incluir pedido de materiais</b> abre o catálogo (3 abas) para escolher os itens e a quantidade. <b>Incluir manutenção de equipamento</b> escolhe o equipamento pela etiqueta.' },
    { alvo: ['#nt-extra', '#nt-cat-box'], titulo: 'Tudo no mesmo chamado', texto: 'Os itens seguem pelo pedido (Meus pedidos, rota e entrega) e a manutenção abre junto. Na manutenção, a janela também pergunta se você precisa de um <b>reserva</b> enquanto o seu está no conserto. Para tirar, <b>Tirar</b>.' },
  ]);
  // (07/12/2026) observadores ao abrir
  def('chamado-observador', [
    { ir: '#/new', alvo: '#nt-obs-box', titulo: 'Quem mais vai acompanhar', texto: 'Digite o nome de um colega, do gestor ou de alguém da ORCIM e escolha na lista. Dá para marcar mais de um.' },
    { alvo: '#nt-obs-box', titulo: 'O que a pessoa recebe', texto: 'Os mesmos avisos de quem abriu (mensagens, técnico, situação), e o chamado aparece em <b>Meus chamados</b> dela com um olho. Depois de aberto, o cartão <b>Observadores</b> do chamado mostra quem acompanha.' },
  ]);
  def('chamado-depois', [
    { ir: listaEx(meus), alvo: ['#tickets-body [data-id]', '#tickets-body'], titulo: 'O seu chamado', texto: 'Depois de enviar, ele aparece aqui como <b>Novo</b>. Clique para abrir.' },
    { ir: chamadoEx((t) => meu(t) && aberto(t), 'meu_comigo'), alvo: '.td-info', titulo: 'Quem está cuidando', texto: 'A empresa, o técnico e a situação. <b>Novo</b> → <b>Atribuído</b> (um técnico pegou) → <b>Em andamento</b> → <b>Resolvido</b> → <b>Fechado</b>.' },
    { alvo: '.conversa-card', titulo: 'A conversa', texto: 'Tudo o que a TI escreveu e o que você respondeu. A aba <b>Alterações</b> mostra o que mudou no chamado.' },
    { alvo: ['#act-encerrar-usuario', '.conversa-card'], titulo: 'Resolveu sozinho?', texto: '<b>Resolvi / não preciso mais</b> encerra o chamado dizendo o motivo, para a TI não ir à toa.' },
  ]);
  // (31/12/2026) a compra de materiais é uma janela: abre e espera o catálogo; os passos do formulário fecham
  const abrirCompra = async () => { if (!document.querySelector('.nt-mat-jan')) { await verCategorias(); clicar('.nt-cat-mat')(); } for (let i = 0; i < 20 && !document.querySelector('#nt-mat-lista > *'); i++) await new Promise((r) => { setTimeout(r, 150); }); };
  const fecharCompra = async () => { const j = document.querySelector('.nt-mat-jan'); if (!j) return; bootstrap.Modal.getInstance(j)?.hide(); for (let i = 0; i < 20 && document.querySelector('.nt-mat-jan'); i++) await new Promise((r) => { setTimeout(r, 100); }); };
  const abrirManut = async () => { if (!document.querySelector('.nt-me-modal')) { await verCategorias(); clicar('.nt-cat-manut')(); } for (let i = 0; i < 20 && !document.querySelector('#nt-me-lista .nt-me-item'); i++) await new Promise((r) => { setTimeout(r, 150); }); };
  const fecharManut = async () => { const j = document.querySelector('.nt-me-modal'); if (!j) return; bootstrap.Modal.getInstance(j)?.hide(); for (let i = 0; i < 20 && document.querySelector('.nt-me-modal'); i++) await new Promise((r) => { setTimeout(r, 100); }); };
  def('chamado-material', [
    { ir: '#/new', antes: verCategorias, alvo: ['.nt-cat-mat', '#nt-cat-box'], titulo: 'Compra de materiais', texto: 'Para pedir mouse, cabo, toner, papel e outros itens, toque no cartão <b>Compra de materiais</b>: ele abre uma janela com as sugestões.' },
    { antes: abrirCompra, alvo: ['.nt-mat-tipos', '#nt-mat-box'], titulo: 'Três abas', texto: '<b>Equipamentos</b>, <b>Periféricos</b> e <b>Consumíveis</b>, cada uma com as suas categorias (mouse, teclado, cabos, toner, papel...). A aba escolhida fica lembrada. A busca procura nas 3.' },
    { antes: abrirCompra, alvo: ['#nt-mat-lista', '#nt-mat-box'], titulo: 'Tocar no item', texto: 'Cada toque põe mais um; <b>−</b> e <b>+</b> acertam a quantidade. Cabo pede o tamanho; toner pede a impressora. Não achou? <b>Sugerir um item</b>, no fim da lista: a TI avalia.' },
    { antes: abrirCompra, alvo: ['.nt-mat-pe', '#nt-mat-box'], titulo: 'O seu pedido', texto: 'Aqui aparece o que você já pôs. <b>Incluir no chamado</b> fecha a janela e leva os itens para o formulário; <b>Alterar itens</b> abre de novo.' },
    { antes: fecharCompra, alvo: '#nt-desc', titulo: 'Observação', texto: 'Opcional: modelo, cor, para quem é... O texto vai junto do pedido.' },
    { antes: fecharCompra, alvo: '#btn-submit', titulo: 'Enviar o pedido', texto: 'Você acompanha cada item em <b>Meus pedidos</b>: separado, a caminho e entregue.' },
  ]);
  def('chamado-manutencao', [
    { ir: '#/new', antes: verCategorias, alvo: ['.nt-cat-manut', '#nt-cat-box'], titulo: 'Pedir manutenção', texto: 'Para um equipamento que precisa de conserto ou revisão, toque em <b>Pedir manutenção</b>, em “Quero pedir algo”: ele abre uma janela.' },
    { antes: abrirManut, alvo: ['#nt-me-lista', '.nt-me-modal .modal-body'], titulo: 'Qual equipamento', texto: 'Primeiro vêm os que estão com você e no seu local. Toque no que precisa de conserto, ou busque pela etiqueta (da ORCIM ou da empresa) ou pelo nome. Não sabe a etiqueta? Tem uma opção para isso.' },
    { antes: abrirManut, alvo: ['.nt-me-res', '.nt-me-pe'], titulo: 'Precisa de um reserva?', texto: 'Se não dá para ficar sem o equipamento (ex.: o computador do caixa), marque aqui: a TI leva um parecido para você usar enquanto o seu está no conserto. Depois, <b>Incluir no chamado</b>.' },
    { antes: fecharManut, alvo: '#nt-desc', titulo: 'O que está acontecendo', texto: 'Tela quebrada, não liga, precisa de revisão... Se puder, mande uma foto.' },
    { alvo: '#btn-submit', titulo: 'Enviar', texto: 'A TI busca o equipamento numa rota, conserta e devolve. Você acompanha em <b>Meus pedidos › Pedidos de manutenção</b>: a buscar, retirado, em conserto, pronto, voltando e devolvido.' },
  ]);
  def('chamado-anexos', [
    { ir: '#/new', alvo: '#nt-pick-photo', titulo: 'Tirar foto', texto: 'No celular, tira a foto do problema na hora (a tela com erro, o cabo solto...).' },
    { alvo: '#nt-pick-files', titulo: 'Anexar arquivo', texto: 'Fotos, PDF, Word ou Excel, até 15 MB cada. Dá para mandar mais depois, na conversa do chamado.' },
  ]);

  // ---------- Meus chamados ----------
  def('meus-acompanhar', [
    { ir: listaEx(meus), alvo: '#tickets-body', titulo: 'Os seus chamados', texto: 'Cada um com a situação: Novo, Atribuído, Em andamento, Em pausa, Resolvido ou Fechado. O sininho no menu acende quando algum muda.' },
    { alvo: '[data-view="calendar"]', titulo: 'Calendário', texto: 'Os chamados pelo dia em que você precisa. O sininho marca o que mudou desde a última vez.' },
    { alvo: '#tb-filtros', titulo: 'Filtros', texto: 'Ficam sempre à vista: clique na urgência ou no local para ver só aqueles. Clique de novo para tirar.' },
  ]);
  // (07/12/2026) observador: os chamados que eu acompanho
  // (09/12/2026) Meus chamados em abas
  def('meus-abas', [
    { ir: listaEx(meus), alvo: ['.mc-abas', '#tickets-body'], titulo: 'As abas', texto: '<b>Abertos por mim</b>: os chamados que você abriu. <b>Como observador</b>: os que alguém marcou você para acompanhar. O número de cada aba é quantos estão em aberto.' },
    { alvo: ['.mc-aba[data-aba="equipe"]', '.mc-aba[data-aba="comigo"]', '.mc-abas'], titulo: 'Equipe', texto: 'O gestor tem a aba <b>Da equipe</b>: os chamados das pessoas da empresa, para acompanhar. A equipe da ORCIM tem também <b>Atribuídos a mim</b>.' },
  ]);
  def('meus-observar', [
    { ir: listaEx(meus), alvo: ['.mc-aba[data-aba="observador"]', '#tickets-body'], titulo: 'Os que você acompanha', texto: 'Quando alguém marca você como <b>observador</b>, o chamado aparece em <b>Meus chamados</b>, na aba <b>Como observador</b>, com um olho e você recebe os avisos dele (mensagens, técnico, situação).' },
    { ir: chamadoEx((t) => aberto(t), 'novo'), alvo: ['.td-obs', '.td-info'], titulo: 'Sair', texto: 'No cartão <b>Observadores</b> do chamado, <b>Sair</b> para de receber os avisos. Quem só via o chamado por ser observador deixa de vê-lo.' },
  ]);
  def('meus-conversa', [
    { ir: listaEx(meus, 'comigo'), alvo: '#tickets-body', titulo: 'Abra o chamado', texto: 'Clique no chamado para ver a conversa com a TI.' },
    { ir: chamadoEx((t) => aberto(t), 'comigo'), alvo: '.conversa-card', titulo: 'A conversa', texto: 'As mensagens da TI e as suas, da mais antiga para a mais nova. As novas piscam de amarelo.' },
    { alvo: '#msg-content', titulo: 'Escreva aqui', texto: 'Responda o que a TI perguntou ou conte uma novidade. <b>@</b> cita uma pessoa; <b>#</b> cita outro chamado.' },
    { alvo: ['#td-add-photo', '#td-add-att'], titulo: 'Foto e arquivo', texto: 'Mande a foto ou o arquivo que a TI pediu (até 15 MB cada).' },
    { alvo: '#btn-send-msg', titulo: 'Enviar', texto: 'O técnico é avisado na hora.' },
    { alvo: ['[data-aba="alteracoes"]', '.td-abas'], titulo: 'Alterações', texto: 'Aqui fica o que mudou no chamado: situação, técnico, previsão, itens.' },
  ]);
  def('meus-avaliar', [
    { ir: chamadoEx((t) => meu(t) && Number(t.status) === 5 && t.approval_status === 'pending', 'aprovar'), alvo: ['.pending-box', '#act-approve'], titulo: 'A TI resolveu', texto: 'Quando a TI resolve, o chamado fica <b>Resolvido</b> esperando você conferir, com o que foi feito.' },
    { alvo: ['#act-approve', '.pending-box'], titulo: 'Aprovar e fechar', texto: 'Resolveu? <b>Aprovar e fechar</b>, com a nota do atendimento. Dá para escrever um complemento antes.' },
    { alvo: ['#act-reject', '.pending-box'], titulo: 'Não resolveu', texto: '<b>Reprovar</b> devolve para o técnico, com o que ainda está errado.' },
  ]);
  def('meus-encerrar', [
    { ir: chamadoEx((t) => meu(t) && aberto(t), 'meu_novo'), alvo: ['#act-encerrar-usuario', '.td-info'], titulo: 'Resolvi / não preciso mais', texto: 'Se o problema sumiu, você resolveu sozinho, abriu por engano ou é repetido, encerre aqui: a TI não vai à toa.', falta: 'O botão aparece nos chamados abertos por você.' },
    { alvo: ['#act-encerrar-usuario', '.td-info'], titulo: 'O motivo', texto: 'Escolha o motivo (resolvi sozinho, já foi resolvido, aberto por engano, repetido, não preciso mais) e, se for o caso, conte como resolveu.' },
  ]);
  def('meus-reabrir', [
    { ir: chamadoEx((t) => meu(t) && Number(t.status) === 6 && !t.closed_by_requester && t.reopen_until && new Date(t.reopen_until) > new Date(), 'meu_fechado'), alvo: ['#act-reopen', '.td-info'], titulo: 'O problema voltou?', texto: 'Até 3 dias depois de fechado, <b>Não resolveu? Reabrir</b> devolve o chamado para a TI, com o que aconteceu.', falta: 'O botão aparece em chamados seus fechados há menos de 3 dias.' },
    { alvo: '.td-info', titulo: 'Depois do prazo', texto: 'Passou dos 3 dias, o chamado resolvido fecha sozinho. Se o problema voltar, abra um chamado novo e cite o número do antigo (com <b>#</b>) na descrição.' },
  ]);

  // ---------- Meus pedidos ----------
  def('pedidos-acompanhar', [
    { ir: telaEx('pedido', '#/meus-pedidos'), alvo: '[data-aba="entregas"]', titulo: 'Pedidos de entrega', texto: 'Os materiais que você pediu.' },
    { antes: clicar('[data-aba="entregas"]'), alvo: ['.mp-tempo', '#mp-corpo'], titulo: 'Onde está cada item', texto: 'Pedido → (Comprado) → <b>Separado para rota</b> → <b>A caminho do local</b> → Entregue, com a data de cada etapa e a previsão de entrega.' },
    { alvo: '[data-f="todos"]', titulo: 'Em andamento ou todos', texto: 'Os já entregues ficam em <b>Todos</b>.' },
  ]);
  def('pedidos-recebi', [
    { ir: telaEx('pedido', '#/meus-pedidos'), antes: clicar('[data-aba="entregas"]'), alvo: ['.mp-recebi', '#mp-corpo'], titulo: 'Recebi', texto: 'Quando o item está <b>A caminho do local</b>, aparece <b>Recebi</b>. Clique quando ele chegar: a TI é avisada e o item entra no inventário do seu local.', semInv: 'Quando o item está <b>A caminho do local</b>, aparece <b>Recebi</b>. Clique quando ele chegar: a TI é avisada.', falta: 'O botão aparece quando um item seu está a caminho.' },
  ]);
  def('pedidos-manutencoes', [
    { ir: telaEx('manut', '#/meus-pedidos'), alvo: '[data-aba="manutencoes"]', titulo: 'Pedidos de manutenção', texto: 'Os equipamentos que você mandou para conserto.' },
    { antes: clicar('[data-aba="manutencoes"]'), alvo: '#mp-corpo', titulo: 'A etapa do conserto', texto: 'A buscar, retirado, em conserto, pronto, voltando e devolvido, com a data de cada uma.' },
  ]);

  // ---------- Em atendimento ----------
  def('atend-comecar', [
    { ir: listaEx('#/atendimento', 'comigo'), alvo: '.at-atual', titulo: 'O que você está atendendo', texto: 'O chamado que você está atendendo agora. A equipe vê no Painel o que cada um está fazendo.' },
    { alvo: ['.at-atender', '.at-pagina > .card:nth-child(2)'], titulo: 'Os seus chamados', texto: 'Os que estão com você, do mais urgente (Operação parada) para o menos, com o prazo de cada um.' },
    { alvo: ['.at-atender', '.at-pagina > .card:nth-child(2)'], titulo: 'Atender agora', texto: 'Clique em <b>Atender agora</b> no próximo. Novo ou Atribuído passa para <b>Em andamento</b> e o menu mostra o número que você está atendendo.' },
  ]);
  def('atend-pausar', [
    { ir: '#/atendimento', alvo: ['#at-parar', '.at-atual'], titulo: 'Pausar', texto: '<b>Pausar</b> para de contar o atendimento. Para voltar, <b>Atender agora</b> no mesmo chamado.', falta: 'O botão aparece quando você está atendendo um chamado.' },
  ]);
  def('atend-fechar', [
    { ir: chamadoEx(comigo, 'comigo'), alvo: '#act-resolve', titulo: 'Resolver ou fechar', texto: 'No chamado que está com você, <b>Fechar chamado</b> (ou <b>Resolver chamado</b>, se o seu perfil pede a aprovação de quem abriu).' },
    { alvo: ['#act-resolve', '.td-info'], titulo: 'O que vai junto', texto: 'O que foi feito (quem abriu lê), a causa do problema (vai para o relatório de Causas) e a nota de quem abriu, em perguntas rápidas.' },
    { alvo: '.td-info', titulo: 'Depois de fechar', texto: 'Quem abriu é avisado e ainda pode reabrir em até 3 dias. O que ficou <b>Resolvido</b> fecha sozinho depois disso. Se pediu aprovação, o chamado fica <b>Resolvido</b> até a pessoa aprovar.' },
  ]);

  // ---------- Chamados ----------
  def('tickets-achar', [
    { ir: '#/tickets', alvo: '#f-q', titulo: 'Buscar', texto: 'Pelo número, pelo título, pelo local ou pela pessoa.' },
    { alvo: ['#f-tecnicos-row', '#tb-filtros'], titulo: 'Por técnico', texto: 'Clique em <b>Eu</b>, em <b>Sem técnico</b> ou no nome de um colega. Dá para ligar mais de um; o número é quantos chamados há.' },
    { alvo: '#tb-filtros', titulo: 'Os outros filtros', texto: 'Urgência, empresa e local. O que está ligado fica colorido, e <b>Limpar filtros</b> tira todos.' },
  ]);
  def('tickets-assumir', [
    { ir: listaEx('#/tickets'), alvo: ['#nav-chamados .nav-novos', '#tickets-body'], titulo: 'Os novos', texto: 'O <b>número amarelo</b> no menu mostra os chamados que ainda não têm técnico. Eles aparecem sozinhos na lista quando alguém abre.' },
    { ir: chamadoEx((t) => Number(t.status) === 1 && !t.assigned_user_id, 'novo'), alvo: ['#act-take', '#act-assign', '.td-info'], titulo: 'Assumir ou passar', texto: '<b>Assumir</b> fica com você; <b>Escolher</b> passa para outro técnico, que é avisado.', falta: 'Os botões aparecem para quem pode pegar ou distribuir chamados.' },
    { alvo: ['[data-bs-target="#modal-edit"]', '.td-info'], titulo: 'Triagem', texto: 'Antes de começar, confira a categoria, a urgência, o local e o equipamento em <b>Triagem / editar</b>.', semInv: 'Antes de começar, confira a categoria, a urgência e o local em <b>Triagem / editar</b>.' },
  ]);
  def('tickets-triagem', [
    { ir: chamadoEx((t) => aberto(t), 'novo'), alvo: ['[data-bs-target="#modal-edit"]', '.td-info'], titulo: 'Triagem / editar', texto: 'Corrija o que veio errado: categoria, urgência, local, previsão, equipamento, título e descrição.', semInv: 'Corrija o que veio errado: categoria, urgência, local, previsão, título e descrição.', falta: 'O botão aparece para quem faz a triagem.' },
    { alvo: '.td-info', titulo: 'A urgência manda na fila', texto: 'Operação parada passa na frente de tudo e acende o fogo do Score de urgência. Requisição vai por último.' },
    { alvo: ['.td-abas', '.conversa-card'], titulo: 'Fica registrado', texto: 'Toda mudança entra em <b>Alterações</b>, com quem mudou e quando. Pedido do SGO avisa o SGO do que mudou.' },
  ]);
  def('tickets-conversa', [
    { ir: chamadoEx((t) => aberto(t), 'comigo'), alvo: '#msg-content', titulo: 'Falar com quem abriu', texto: 'Pergunte o que precisa: quem abriu é avisado e responde no próprio chamado. <b>@</b> cita alguém da equipe.' },
    { alvo: ['#act-whatsapp', '.td-info'], titulo: 'Chamar no WhatsApp', texto: 'Se quem abriu deixou o WhatsApp, em <b>Quem pediu</b> aparece o botão <b>WhatsApp</b>: abre a conversa com a mensagem do chamado já escrita.' },
    { alvo: ['#msg-internal', '#msg-content'], titulo: 'Nota interna', texto: 'Marque <b>Nota interna</b> para escrever só para a equipe: quem abriu (e o SGO) nunca vê.', falta: 'A nota interna aparece para quem é da equipe.' },
    { alvo: ['.tl-internal', '.conversa-card'], titulo: 'Como aparece', texto: 'A nota interna fica com o cadeado e o fundo cinza na conversa.' },
  ]);
  def('tickets-situacao', [
    { ir: chamadoEx(comigo, 'comigo'), alvo: ['[data-bs-target="#modal-status"]', '.td-info'], titulo: 'Mudar a situação', texto: 'No cartão <b>Informações</b>, o botão das setas ao lado de <b>Situação</b> muda a situação (Atribuído, Em andamento...) com um comentário.' },
    { alvo: ['#act-pause', '.td-info'], titulo: 'Pausar', texto: '<b>Pausar</b> quando depende de peça, fornecedor, de quem abriu ou de uma visita: diga o motivo e até quando. Em pausa não conta no Score de urgência, e o prazo (SLA) fica parado até o chamado voltar.' },
    { alvo: ['#act-resolve', '.td-info'], titulo: 'Fechar', texto: 'Quando terminar, <b>Fechar chamado</b> com o que foi feito e a causa.' },
  ]);
  // (07/12/2026) observadores, o que a pessoa tentou antes de abrir e Adicionar item
  def('tickets-observadores', [
    { ir: chamadoEx((t) => aberto(t), 'novo'), alvo: ['.td-obs', '.td-info'], titulo: 'Observadores', texto: 'Quem foi marcado para acompanhar: recebe os mesmos avisos de quem abriu e consegue abrir o chamado. Mostra quem marcou cada um.' },
    { alvo: ['.td-obs', '.td-info'], titulo: 'Marcar e tirar', texto: '<b>Marcar</b> busca pelo nome (pessoas da empresa e a equipe da ORCIM). Tiram: quem abriu, quem marcou e quem vê os chamados da empresa; a própria pessoa pode <b>Sair</b>.' },
  ]);
  def('tickets-antes', [
    { ir: chamadoEx((t) => aberto(t), 'novo'), alvo: ['.td-antes', '.conversa-card'], titulo: 'O que já tentaram', texto: 'Se a categoria tem o checklist <b>Antes de abrir</b>, este cartão mostra cada passo: ✓ fez, ✗ não conseguiu. Não precisa perguntar se já reiniciou.', falta: 'O cartão aparece nos chamados de categorias com o checklist ligado.' },
    { alvo: ['.td-antes', '.conversa-card'], titulo: 'E se pulou', texto: 'Se a pessoa disse que não dava para tentar, o cartão fica amarelo com o motivo (ex.: o caixa parou e a loja está cheia).' },
  ]);
  def('tickets-item', [
    { ir: chamadoEx((t) => aberto(t), 'comigo'), alvo: ['.td-add-item', '.td-info'], titulo: 'Adicionar item', texto: 'Viu que o problema precisa de uma peça? <b>Adicionar item</b> abre o catálogo (3 abas): escolha os itens e a quantidade.' },
    { alvo: ['.td-add-item', '.td-info'], titulo: 'Segue pelo pedido', texto: 'O item entra no pedido deste chamado (Pedidos, rota e entrega) e quem abriu é avisado em Meus pedidos. Serve também para mandar o <b>equipamento reserva</b> de uma manutenção.', semInv: 'O item entra no pedido deste chamado (Pedidos, rota e entrega) e quem abriu é avisado em Meus pedidos.' },
  ]);
  def('tickets-vistas', [
    { ir: listaEx('#/tickets'), alvo: '[data-view="list"]', titulo: 'Lista', texto: 'Uma linha por chamado, para achar rápido.' },
    { alvo: '[data-view="board"]', titulo: 'Quadro', texto: 'Uma coluna por situação. Arraste o cartão para outra coluna para mudar o chamado (no celular, segure antes de arrastar).' },
    { alvo: '[data-view="calendar"]', titulo: 'Calendário', texto: 'Os chamados pelo dia em que precisam ficar prontos, com a cor da urgência.' },
    { alvo: ['.board-toolbar', '#tb-filtros'], titulo: 'Filtros e ordem', texto: 'Em cima, a ordem e as colunas. Embaixo, os filtros por técnico, urgência, empresa e local, e os encerrados.' },
  ]);
  def('tickets-sgo', [
    { ir: '#/tickets?busca=SGO', alvo: ['#tickets-body', '#f-q'], titulo: 'Pedidos que vêm do SGO', texto: 'Os gerentes pedem TI pelo SGO e o chamado chega aqui com o selo <b>SGO Postos</b> ou <b>SGO Restaurantes</b>, no nome do usuário do local.' },
    { alvo: ['#tickets-body [data-id]', '#tickets-body'], titulo: 'Quem pediu', texto: 'No chamado, o aviso no topo traz o gerente, o telefone, o pedido, o local e o CNPJ que o SGO mandou.', falta: 'Ainda não chegou pedido do SGO.' },
    { alvo: ['#tickets-body', '#view'], titulo: 'Chamado perdido', texto: 'Se o CNPJ não bate com nenhum local, o chamado entra <b>sem local</b> (com o selo): a TI escolhe o local dentro dele e pode gravar o CNPJ para os próximos pedidos caírem direto.' },
  ]);
  def('tickets-calendario', [
    { ir: '#/tickets', antes: clicar('[data-view="calendar"]'), alvo: '#tickets-body', titulo: 'Calendário', texto: 'Cada dia com as bolinhas da urgência dos chamados.' },
    { alvo: ['#tickets-body select', '#tickets-body'], titulo: 'Por posto', texto: 'Escolha o posto na lista da direita: aparecem a chave (manutenção), a caixinha (entregas), os chamados abertos e o fogo do score.', semInv: 'Escolha o posto na lista da direita: aparecem a caixinha (entregas), os chamados abertos e o fogo do score.' },
    { alvo: ['.tcal-semdata', '#tickets-body'], titulo: 'Sem data', texto: 'Ao lado do calendário, os chamados sem a data escolhida (ex.: sem "Precisa até"), do mais urgente para o menos. Clique para abrir.', falta: 'A coluna aparece quando tem chamado sem a data escolhida.' },
  ]);
  def('equipe-ver', [
    { ir: '#/team-tickets', alvo: ['#tickets-body', '#view'], titulo: 'Chamados da equipe', texto: 'O que as pessoas da sua equipe abriram, para acompanhar.' },
  ]);

  // ---------- Painel e score ----------
  def('painel-ler', [
    { ir: '#/dashboard', alvo: ['.dp-ind', '#view'], titulo: 'Os números do dia', texto: 'Os abertos agora, por urgência, os seus, os fechados hoje e os prazos vencidos. Mudam sozinhos, na hora.' },
    { alvo: ['.dp-tec', '#view'], titulo: 'A equipe', texto: 'O que cada técnico está atendendo agora e o mais urgente da fila de cada um.' },
    { alvo: '#btn-refresh', titulo: 'Atualizar', texto: 'O painel se atualiza sozinho; este botão atualiza na hora.' },
  ]);
  def('painel-novos', [
    { ir: '#/dashboard', alvo: ['.dp-novo-l', '.dp-dist-tit', '#view'], titulo: 'Novos sem técnico', texto: 'Os chamados novos que ainda não têm técnico.' },
    { alvo: ['.dp-tec', '#view'], titulo: 'Para quem passar', texto: 'Veja quem está livre e, no chamado, use <b>Escolher</b> para passar para ele.' },
  ]);
  def('urgencia-entender', [
    { ir: telaEx('urgencia', '#/urgencia'), alvo: ['.ur-formula', '.ur-escala', '#view'], titulo: 'Como o score soma', texto: 'Cada chamado aberto soma pela urgência e pelo tempo; operação parada pesa mais.' },
    { alvo: ['.ur-loc', '.ur-linha', '#view'], titulo: 'Os postos', texto: 'Do mais urgente para o menos. O posto pega fogo quando passa do limite.' },
  ]);
  def('urgencia-parada', () => [
    { ir: telaEx('urgencia', '#/urgencia'), alvo: ['.ur-loc:has(.ur-em-chamas)', '.ur-loc', '#view'], titulo: 'Operação parada', texto: 'Os postos em chamas têm chamado de operação parada: comece por eles. Enquanto houver um aberto, o ícone do Score no menu vira fogo.' },
    ...(daEquipe() ? [{ alvo: 'a[href="#/rotas?montar=1"]', titulo: 'Montar rota', texto: 'Dá para montar a rota direto daqui, já pelos mais urgentes.' }] : []),
  ]);

  // ---------- Ocorrências (21/12/2026) ----------
  def('ocorrencias-registrar', [
    { ir: '#/ocorrencias', alvo: ['#oc-novo', '#view'], titulo: 'Registrar ocorrência', texto: 'Abre a janela: onde e quando aconteceu, o que causou (as mesmas causas do fechamento do chamado), quem causou e o que aconteceu.' },
    { alvo: ['.oc-item', '#oc-lista', '#view'], titulo: 'A lista', texto: 'A borda mostra se atrapalhou (amarelo) ou parou a operação (vermelho). Toda finalização de chamado também registra a sua ocorrência aqui.' },
    { alvo: ['.oc-filtros', '#view'], titulo: 'Achar uma ocorrência', texto: 'Busque pelo nome de quem causou, pelo local, pelo que aconteceu ou pelo número (OC-12). <b>Só sem chamado</b> mostra as que ainda não estão ligadas a um chamado.' },
  ]);
  def('ocorrencias-chamado', [
    { ir: '#/ocorrencias', alvo: ['.oc-editar', '#oc-novo', '#view'], titulo: 'Ligar a um chamado', texto: 'Em <b>Editar ou ligar</b>, escolha <b>Ligar a um chamado</b> e digite o número do chamado (ex.: 19). O sistema confere e mostra o chamado.' },
    { alvo: ['#oc-novo', '#view'], titulo: 'Abrir um chamado agora', texto: 'Quando aconteceu algo sem chamado (ex.: o gerente desligou o nobreak do servidor), registre a ocorrência e escolha <b>Abrir um chamado agora</b>: o chamado abre no local, com a urgência pelo que aconteceu. Quem causou fica só para a ORCIM.' },
  ]);

  // ---------- Rotas ----------
  def('rotas-montar', [
    { ir: '#/rotas', alvo: ['.ro-marcadas', '#view'], titulo: 'As rotas marcadas', texto: 'Em cima ficam as rotas de hoje, as que não foram concluídas e as próximas. A próxima você monta logo embaixo, na mesma tela.' },
    { alvo: ['.ro-col-locais', '#ro-tela'], titulo: '1. Os locais', texto: 'Os locais com chamado aberto, do mais urgente para o menos. <b>Marque</b> os que entram na rota, na lista ou no mapa.' },
    { alvo: ['.ro-varinha', '#ro-tela'], titulo: 'Sugerir rota', texto: 'A sugestão já vem pronta, pelos mais urgentes que ficam no caminho. Mude a quantidade ou ajuste à vontade.' },
    { alvo: ['.ro-quem', '.ro-col-rota'], titulo: 'Dia e técnico', texto: 'Hoje, amanhã ou outro dia, e quem vai. A tela avisa se o técnico já tem rota nesse dia ou se um local já tem visita marcada.' },
    { alvo: ['#ro-ordem', '.ro-col-rota'], titulo: 'Os chamados de cada parada', texto: 'Cada parada mostra os chamados abertos do local, todos marcados. <b>Desmarque</b> os que não vai atender nesta rota: os itens deles ficam fora do que levar.' },
    { alvo: '.ro-passo-bt[data-ir="2"]', titulo: '2. O que levar e agendar', texto: 'Confira o que vai em cada parada e clique em <b>Agendar rota</b>. Quem é dos locais é avisado, e quem abriu chamado marcado também.' },
  ]);
  def('rotas-chamados', [
    { ir: rotaEx, alvo: ['.ro-chk', '.ro-parada'], titulo: 'Os chamados da parada', texto: 'Cada parada tem a lista dos chamados abertos do local, com a urgência, o prazo e o score. Marcado = vai ser atendido nesta rota.', falta: 'Monte uma rota para ver os chamados de cada parada.' },
    { alvo: ['.ro-chk-item', '.ro-chk'], titulo: 'Desmarcar', texto: 'Desmarque o que fica para outra visita: ele fica riscado, os itens de pedido dele saem do <b>O que levar</b> e quem abriu não recebe o aviso desta rota.' },
    { alvo: ['.ro-chk-cab', '.ro-chk'], titulo: 'Quantos vão', texto: 'O topo diz quantos chamados vão (ex.: 2 de 3) e tem <b>Marcar todos</b> / <b>Desmarcar todos</b>. Muda até iniciar a rota e salva sozinho.' },
    { alvo: ['.ro-chk-abrir', '.ro-chk'], titulo: 'Abrir o chamado', texto: 'A setinha abre o chamado numa aba nova, sem perder a rota.' },
  ]);
  def('rotas-mapa', [
    { ir: '#/rotas', antes: clicar('.ro-passo-bt[data-ir="1"]'), alvo: ['#ro-mapa', '#ro-tela'], titulo: 'O mapa', texto: 'Clique num local do mapa para pôr ou tirar da rota. A cor é a urgência do local.' },
    { alvo: ['#ro-add', '#ro-ordem', '#ro-tela'], titulo: 'A lista', texto: 'Também dá para pôr pelo nome e arrastar para mudar a ordem.' },
  ]);
  def('rotas-levar', [
    { ir: agendaEx('#/rotas'), alvo: ['.ro-cartao', '#ro-corpo'], titulo: 'Abra a rota', texto: 'Na agenda, clique na rota do dia.' },
    { ir: rotaEx, alvo: ['.ro-levar-parada', '.ro-parada'], titulo: 'O que levar', texto: 'Em cada parada, o que vai: só o que está <b>Separado para rota</b> e é de um chamado marcado. Desmarque o que fica para outra rota.', falta: 'Abra uma rota para ver o que levar.' },
    { alvo: ['.ro-separar', '.ro-lv-item.indisp', '.ro-levar-parada'], titulo: 'Separar ali mesmo', texto: 'Item ainda como Pedido que tem no Estoque da ORCIM mostra <b>Separar</b>: ele sai da ORCIM e já entra na rota.', titSemInv: 'O que falta separar', semInv: 'O que ainda não foi separado aparece desmarcado: marque se vai levar mesmo assim.' },
  ]);
  def('rotas-concluir', [
    { ir: agendaEx('#/rotas'), alvo: ['.ro-cartao', '#ro-corpo'], titulo: 'Abra a rota', texto: 'Na agenda, clique na rota do dia.' },
    { ir: rotaEx, alvo: ['#ro-comecar', '.ro-cab'], titulo: 'Iniciar rota', texto: 'No dia, ao sair: os itens separados e marcados ficam <b>A caminho do local</b> e quem pediu é avisado. O gestor de cada local fica sabendo o que não vai hoje (inclusive os chamados desmarcados).', falta: 'Abra uma rota para ver o botão.' },
    { alvo: ['[data-entregue]', '.ro-paradas'], titulo: 'Em cada parada', texto: '<b>Entregar</b> abre a janela da entrega: para onde vai, etiqueta, fotos, quem recebeu e a rubrica. <b>Não entregue</b> pede o motivo: volta para separado e vai na próxima rota.', semInv: '<b>Entregar</b> abre a janela da entrega: fotos, quem recebeu e a rubrica. <b>Não entregue</b> pede o motivo: volta para separado e vai na próxima rota.' },
    { alvo: ['#ro-concluir', '.ro-cab'], titulo: 'Concluir', texto: 'No fim do dia, <b>Concluir rota</b>. A rota que passa do dia sem concluir fecha sozinha como <b>não concluída</b> e dá para reagendar.' },
  ]);
  def('rotas-reagendar', [
    { ir: '#/rotas', alvo: ['[data-vista="lista"]', '#ro-corpo'], titulo: 'Rota não concluída', texto: 'A rota que passou do dia sem concluir aparece como <b>Não concluída</b> e fica fechada.' },
    { alvo: ['.ro-cartao', '#ro-corpo'], titulo: 'Reagendar', texto: 'Abra a rota e use <b>Reagendar para outro dia</b>: ela volta a ser agendada, quem é dos locais é avisado e fica no histórico da rota.' },
  ]);
  def('rotas-agenda', [
    { ir: agendaEx('#/rotas'), alvo: ['[data-vista="lista"]', '#ro-corpo'], titulo: 'A agenda das rotas', texto: 'Em <b>Próximas</b>, as rotas de hoje e dos próximos dias; em <b>Mês</b>, o calendário. Cada rota mostra o dia, os locais e o técnico. Quem monta as rotas é a ORCIM.' },
    { alvo: ['.ro-cartao', '#ro-corpo'], titulo: 'Cada rota', texto: 'Os locais na ordem da visita. Quando a rota passa no seu local, ela fica marcada.' },
  ]);
  def('visitas-ver', [
    { ir: agendaEx('#/visitas'), alvo: ['.ag-dia.hoje', '#ro-corpo'], titulo: 'As visitas da TI', texto: 'Os dias em que a TI passa no seu local. Você é avisado quando marcam, mudam ou cancelam.' },
  ]);

  // ---------- Inventário ----------
  def('inv-achar', [
    { ir: telaEx('item', INV), antes: fecharFicha, alvo: '#ig-q', titulo: 'Buscar', texto: 'Pelo nome, pela etiqueta da ORCIM, pela etiqueta da empresa ou pelo nº de série, em todos os locais.' },
    { alvo: ['#ig-lado', '#ig-locais'], titulo: 'Por local ou pessoa', texto: 'Ou escolha o local na lista (a aba <b>Pessoas</b> mostra o que fica com cada pessoa).' },
    { alvo: ['#ig-ativo .ig-abas', '#ig-ativo'], titulo: 'Categorias', texto: 'Os ícones filtram pela categoria; os nomes embaixo, pelo tipo.' },
  ]);
  def('inv-ficha', [
    { ir: telaEx('item', INV), alvo: ['#ig-dois .ig-slot:not(.vazio)', '#ig-dois'], titulo: 'Clique no item', texto: 'A ficha abre ao lado e a tela continua usável. Clicar em outro item troca a ficha.' },
    { antes: abrirFicha, alvo: ['.ij-abas', '.ij'], titulo: 'A ficha', texto: 'Resumo, Manutenção, Fotos, Técnico, Acesso e Histórico.', falta: 'Escolha um local com itens.' },
    { alvo: ['.ij-acoes', '.ij'], titulo: 'O que dá para fazer', texto: 'Editar, Pedir manutenção, Tirar do estoque e Transferir.' },
  ]);
  def('inv-mover', [
    { ir: telaEx('item', INV), antes: fecharFicha, alvo: '#ig-dois', titulo: 'Ativo e Estoque de T.I.', texto: 'À esquerda o que está em uso no local; à direita o que está guardado no Estoque de T.I. do local.' },
    { alvo: ['#ig-dois .ig-slot:not(.vazio)', '#ig-ativo'], titulo: 'Arraste', texto: 'Do Estoque para o Ativo (passa a ser usado) ou do Ativo para o Estoque (fica guardado).' },
    { alvo: ['#ig-lado', '#ig-locais'], titulo: 'Para outro local ou pessoa', texto: 'Solte o item num local da lista ou numa pessoa (aba Pessoas).' },
    { alvo: '#ig-log-bt', titulo: 'Log', texto: 'Tudo o que foi movido, por quem e quando.' },
  ]);
  def('inv-baixa', [
    { ir: telaEx('item', INV), antes: fecharFicha, alvo: ['#ig-estoque', '#ig-dois'], titulo: 'Estoque de T.I.', texto: 'Os itens guardados no local.' },
    { alvo: ['#ig-estoque .ig-slot:not(.vazio)', '#ig-estoque'], titulo: 'Tirar do estoque', texto: 'Arraste para o Ativo, ou abra a ficha e use <b>Tirar do estoque</b> dizendo o motivo. Fica no histórico do item.' },
  ]);
  def('inv-etiqueta', [
    { ir: telaEx(['item', 'sem_etiqueta'], INV), alvo: ['#ig-dois .ig-slot:not(.vazio)', '#ig-dois'], titulo: 'O item', texto: 'Item sem a etiqueta da ORCIM mostra o aviso na ficha.' },
    { antes: abrirFicha, alvo: ['.iv-aviso-etq', '.ij'], titulo: 'Preencher a etiqueta', texto: 'O aviso amarelo <b>Falta a etiqueta da ORCIM</b> tem o campo para preencher ali mesmo, depois de colar a etiqueta.', falta: 'Escolha um local com itens.' },
  ]);
  def('inv-manutencao', [
    { ir: telaEx(['item', 'manut'], INV), antes: abrirFicha, alvo: ['.ij-acoes', '.ij', '#ig-dois'], titulo: 'Pedir manutenção', texto: 'Na ficha do item, <b>Pedir manutenção</b> abre o chamado de conserto já com o item.' },
    { ir: '#/inventario-teste/manutencao', alvo: '#jm-quadro', titulo: 'Acompanhar', texto: 'A manutenção aparece na aba Manutenção, na coluna da etapa.' },
  ]);
  def('inv-novo', [
    { ir: telaEx('item', INV), antes: fecharFicha, alvo: ['#ig-lado', '#ig-locais'], titulo: 'Escolha o local', texto: 'Ou a pessoa que vai ficar com o item.' },
    { alvo: '#ig-novo-bt', titulo: 'Novo item', texto: 'Já vem com o local (ou a pessoa) escolhido. No topo, <b>Escolher do catálogo</b> (3 abas) preenche o nome, a categoria e como é contado. Equipamento pede os campos técnicos da categoria.' },
  ]);

  // ---------- Pedidos ----------
  def('pedidos-lista', [
    { ir: telaEx('pedido', '#/pedidos'), alvo: ['.pd-acc', '#pd-lista'], titulo: 'Cada chamado numa linha', texto: 'O local, quem pediu, os itens e uma bolinha por item com a etapa. Se o chamado já foi fechado, aparece <b>Fechado</b> ao lado do número. Clique na linha para abrir os itens.' },
    { alvo: '#pd-resumo', titulo: 'Filtros', texto: 'Clique numa etapa, num tipo ou em <b>Sem preço</b> para ver só aquilo.' },
  ]);
  def('pedidos-atender', [
    { ir: telaEx('pedido', '#/pedidos'), antes: abrirPedidos, alvo: ['.pd-prox[data-prox="cotar"]', '.pd-prox[data-prox="atender"]', '.pd-prox', '#pd-lista'], titulo: 'Cotar ou Temos em estoque', titSemPreco: 'Atender', semPreco: '<b>Atender</b> pergunta de onde sai o item: do estoque ou de uma compra. A cotação e o preço ficam com o Administrador Mestre; quando já foi comprado, marque <b>Já comprado</b>.', texto: '<b>Cotar</b> abre as cotações: loja, modelo e preço (cole o link e o preço vem sozinho, quando a loja deixa). <b>Comprar esta</b> marca o item como comprado. Se já tem no Estoque da ORCIM, use <b>Temos em estoque</b>.',
      titSemInv: 'Cotar', semInv: '<b>Cotar</b> abre as cotações: loja, modelo e preço (cole o link e o preço vem sozinho, quando a loja deixa). <b>Comprar esta</b> marca o item como comprado.' },
    { alvo: ['.pd-acc[open] .pd-itens', '#pd-lista'], titulo: 'Três caminhos', texto: '<b>Tem no estoque do local</b> (dá baixa e quem pediu pega lá), <b>Separar para a rota</b> (sai do Estoque da ORCIM na hora) ou <b>Comprar</b> (entra no inventário).',
      titSemInv: 'Atalhos', semInv: 'Já comprou ou já entregou e só falta registrar? Os ícones ao lado marcam <b>Já comprado</b> ou <b>Já entregue</b> sem cotação e sem preço.' },
  ]);
  def('pedidos-receber', [
    { ir: telaEx('pedido', '#/pedidos'), antes: abrirPedidos, alvo: ['.pd-prox[data-prox="receber"]', '#pd-lista'], titulo: 'Recebido', texto: 'Quando o que foi comprado chega na ORCIM: fornecedor e nota; se for equipamento, uma ficha por unidade (nº de série obrigatório; a etiqueta pode ficar para depois).', semInv: 'Quando o que foi comprado chega na ORCIM: fornecedor e nota.', falta: 'O botão aparece nos itens comprados.' },
    { alvo: ['.pd-acc[open] .pd-itens', '#pd-lista'], titulo: 'Depois', texto: 'O item fica <b>Separado para rota</b> e vai na próxima rota do local.' },
  ]);
  def('pedidos-entregar', [
    { ir: telaEx('pedido', '#/pedidos'), antes: abrirPedidos, alvo: ['.pd-prox[data-prox="verrota"]', '.pd-prox[data-prox="montar"]', '#pd-lista'], titulo: 'Separado → rota', texto: 'O item separado mostra a rota que vai levar (<b>Rota N</b>) ou <b>Montar rota</b>.' },
    { ir: '#/rotas', alvo: '#ro-corpo', titulo: 'Na rota', texto: 'Ao <b>Iniciar rota</b>, fica a caminho do local; na parada, <b>Entregar</b> ou <b>Não entregue</b>. Quem pediu também pode confirmar com <b>Recebi</b>.' },
    { ir: '#/rotas', alvo: '#ro-corpo', titulo: 'O que registrar', texto: 'Em <b>Entregar</b>: tire <b>fotos</b> do item, toque em <b>Ler código</b> para a câmera ler a etiqueta (ou digite), confira <b>quem recebeu</b> (o gerente do local já vem escrito) e peça a <b>assinatura</b> na tela. Nada é obrigatório.', semInv: 'Em <b>Entregar</b>: tire <b>fotos</b> do item, confira <b>quem recebeu</b> (o gerente do local já vem escrito) e peça a <b>assinatura</b> na tela. Nada é obrigatório.' },
    { ir: telaEx('pedido', '#/pedidos'), antes: abrirPedidos, alvo: ['[data-entrega-ver]', '[data-entrega-juntar]', '#pd-lista'], titulo: 'Depois', texto: '<b>Ver a entrega</b> mostra o que foi registrado, que também fica na ficha do item. Entregou sem registrar? <b>Juntar fotos e assinatura</b> põe depois.', semInv: '<b>Ver a entrega</b> mostra o que foi registrado. Entregou sem registrar? <b>Juntar fotos e assinatura</b> põe depois.' },
  ]);
  def('pedidos-preco', [
    { ir: telaEx('pedido', '#/pedidos'), alvo: ['[data-sem-preco]', '#pd-resumo'], titulo: 'Sem preço', texto: 'Mostra só o que ainda não tem preço. O preço também entra no <b>Recebido</b>.', falta: 'O filtro aparece quando tem item sem preço.' },
  ]);

  // ---------- Estoque da ORCIM ----------
  def('orcim-registrar2', [
    { ir: telaEx('orcim', ORC), alvo: '#ig-novo-bt', titulo: 'Registrar item', texto: 'Cadastra um item no Estoque da ORCIM, livre para os postos. <b>Escolher do catálogo</b> (3 abas: equipamentos, periféricos e consumíveis) já preenche o nome e a categoria.' },
  ]);
  def('orcim-enviar2', [
    { ir: telaEx('orcim', ORC), antes: () => { fecharFicha(); clicar('[data-orcaba="livre"]')(); }, alvo: ['#ig-estoque .ig-grade', '#ig-estoque'], titulo: 'Os itens livres', texto: 'Na aba <b>Livre</b>, o que a ORCIM tem.' },
    { alvo: ['#ig-lado', '#ig-locais'], titulo: 'Arraste para o local', texto: 'Solte o item no local da lista: pergunta se fica guardado no Estoque de T.I. ou já em uso. Para um chamado, use <b>Separar</b> no pedido.' },
  ]);
  def('orcim-separado2', [
    { ir: telaEx('orcim', ORC), alvo: '.ig-situ', titulo: 'As situações', texto: '<b>Todos</b>, <b>Livre</b>, <b>Separado p/ chamados</b> (reservado, esperando a rota), <b>Em conserto</b> e <b>Chegando</b> (comprado).' },
    { antes: clicar('[data-orcaba="todos"]'), alvo: ['#ig-estoque .ig-situ-selo', '#ig-estoque .ig-grade'], titulo: 'O selo no item', texto: 'Em <b>Todos</b>, o selo no canto do item diz a situação, na mesma cor da aba: caixa verde (livre), ingresso azul (separado), carrinho roxo (chegando) e a chave (em conserto).' },
    { antes: clicar('[data-orcaba="separado"]'), alvo: ['#ig-estoque .ig-grade', '#ig-estoque'], titulo: 'Separado', texto: 'Agrupado pelo posto de destino, com a rota que vai levar.' },
  ]);

  // ---------- Manutenção e relatório ----------
  def('jmanut-pedir', [
    { ir: '#/inventario-teste/manutencao', alvo: '#jm-pedir', titulo: 'Pedir manutenção', texto: 'Escolha o item e conte o problema: vira um chamado de manutenção.' },
  ]);
  def('jmanut-etapa', [
    { ir: telaEx('manut', '#/inventario-teste/manutencao'), alvo: '#jm-quadro', titulo: 'O quadro', texto: 'Uma coluna por etapa: A buscar, Retirado, Em conserto, Pronto, Voltando e Devolvido.' },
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
    { alvo: '.rl-grupos', titulo: 'O que vai no PDF', texto: 'Marque os assuntos. <b>Só este</b> deixa marcado apenas aquele grupo.' },
    { alvo: '#rl-ver', titulo: 'Prévia', texto: 'Veja antes de baixar.' },
    { alvo: '#rl-pdf', titulo: 'Baixar PDF', texto: 'O relatório pronto para mandar ou imprimir.' },
  ]);
  // (23/12/2026) o relatório de ocorrências
  // ---------- Entregas (23/12/2026) ----------
  def('entrega-nova', [
    { ir: '#/entregas/nova', alvo: '#et-local', titulo: '1. Local', texto: 'Escolha onde você entregou. Não precisa montar rota.' },
    { alvo: '#et-chamado', titulo: '1. Chamado', texto: 'Os chamados abertos do local aparecem em cartões, com quem pediu e os itens que esperam. Toque no chamado desta entrega, ou em <b>Sem chamado</b>: dá para ligar depois.' },
    { alvo: ['#et-pedidos .et-marcar', '#et-t2'], titulo: '2. Itens entregues', texto: 'Os itens pedidos no chamado já vêm na lista. <b>Marque o que entregou</b>: o item abre etiqueta, nome, modelo e fotos, e passa para Entregue no chamado quando você registrar.' },
    { alvo: '.et-busca', titulo: '2. Pela etiqueta ou pelo nome', texto: '<b>Ler código</b> lê a etiqueta com a câmera, ou escreva o nome. Se a etiqueta já está no inventário, o nome e o modelo se preenchem sozinhos. O que ainda não existe é cadastrado.' },
    { alvo: '#et-varios', titulo: '2. Marcar vários itens', texto: 'Toque em <b>todos os itens entregues</b> no catálogo, acerte as quantidades e ponha tudo na entrega de uma vez.' },
    { alvo: '#et-fica', titulo: '3. Com quem fica', texto: 'O padrão é <b>o local</b>. Dá para escolher um setor, uma pessoa, ou um setor e uma pessoa dele. O item continua contando no local. Vale para todos, e em cada item há <b>Mudar só neste</b>.' },
    { alvo: ['.en-sec-rub', '#et-quem', '#et-local'], titulo: '4. Quem recebeu', texto: 'Quem vai ficar com o item já vem sugerido; sem ninguém, o gerente ou quem pediu. A pessoa assina com o dedo: no celular, <b>Tela cheia</b> dá mais espaço. Nada nesta tela é obrigatório.' },
    { alvo: '#et-ok', titulo: 'Registrar', texto: 'O comprovante abre na hora, com o código da entrega, pronto para imprimir ou salvar em PDF. Os itens entram no inventário e o chamado se atualiza.' },
  ]);
  def('entrega-completar', [
    { ir: '#/entregas', alvo: ['.et-linha', '#et-lista'], titulo: 'Abra a entrega', texto: 'Quando falta a etiqueta ou o modelo de um item, o comprovante mostra o cartão <b>Completar a ficha</b>, com o link de cada um.' },
    { ir: '#/inventario-teste/inventario', alvo: ['#ig-comp:not([hidden])', '.ig-filtros'], titulo: 'Completar', texto: 'No Inventário da empresa, o botão <b>Completar</b> junta os que faltam em todos os locais. Ele só aparece quando há algum. Abra o item e preencha no aviso amarelo.' },
  ]);
  def('entrega-lista', [
    { ir: '#/entregas', alvo: '#et-busca', titulo: 'Busca', texto: 'Procure pelo item, pela etiqueta, por quem recebeu, pelo número do chamado ou pelo código do comprovante.' },
    { alvo: ['#et-chips .tb-grupo', '.ds-filtros'], titulo: 'Filtros', texto: 'Período, local, técnico e se foi assinada.' },
  ]);
  def('entrega-chamado', [
    { ir: '#/entregas', alvo: ['.et-linha', '#et-lista'], titulo: 'Abra a entrega', texto: 'A lista diz <b>sem chamado</b> nas que ainda não foram ligadas a nenhum.' },
    { alvo: ['.et-lig', '.et-linha', '#et-lista'], titulo: 'Ligar a um chamado', texto: 'No comprovante, o cartão <b>Chamado</b> tem o botão <b>Ligar a um chamado</b>. Escolha o chamado e marque os itens que foram entregues: eles passam para Entregue. O código da entrega não muda.' },
  ]);
  def('entrega-codigo', [
    { ir: '#/entregas', alvo: ['.et-l-prova', '#et-lista'], titulo: 'O código', texto: 'Cada entrega ganha um código calculado com os itens, as fotos, quem recebeu e a assinatura. Abra a entrega para ver se ele confere.' },
    { alvo: ['.et-linha', '#et-lista'], titulo: 'Quando não confere', texto: 'Alguém mudou o registro depois da entrega, e a tela diz o que mudou. O QR do papel abre esta mesma conferência.' },
  ]);
  def('entrega-relatorio', [
    { ir: '#/relatorio-entregas', alvo: '.rl-filtros', titulo: 'Período e local', texto: 'Escolha o período, a empresa e o local. A prévia embaixo muda na hora.' },
    { alvo: '#rl-pdf', titulo: 'Baixar PDF', texto: 'Na janela de impressão, escolha <b>Salvar como PDF</b>.' },
  ]);

  def('rel-ocorrencias', [
    { ir: '#/relatorio-ocorrencias', alvo: '.rl-filtros', titulo: 'Período e local', texto: 'Escolha o período, a empresa e o local. A prévia embaixo muda na hora.' },
    { alvo: ['#rl-doc', '#rl-previa'], titulo: 'O que o relatório mostra', texto: 'Quantas foram, quantas pararam a operação, o que causou, onde mais aconteceu, quem causou e a lista completa. Pedidos e chamados abertos por engano ficam fora da conta.' },
    { alvo: '#rl-pdf', titulo: 'Baixar PDF', texto: 'Escolha <b>Salvar como PDF</b>. Ele traz o nome de quem causou: é para uso da ORCIM.' },
  ]);
  // (07/12/2026) Relatórios > Autoatendimento: os mesmos dados na tela
  def('auto-ler', [
    { ir: '#/autoatendimento', alvo: '.au-filtros', titulo: 'Período, empresa e posto', texto: 'Escolha o período (30 dias, 90 dias, este mês...) e, se quiser, uma empresa ou um posto. A tela lembra a escolha.' },
    { alvo: ['#au-antes', '#au-corpo'], titulo: 'Resolvidos sem abrir chamado', texto: 'O checklist <b>Antes de abrir</b>: quantos resolveram sozinhos, por categoria (verde: resolveu; amarelo: abriu; vermelho: pulou) e por pessoa, com os <b>gestores</b> destacados.' },
    { alvo: ['#au-antes', '#au-corpo'], titulo: 'Onde o checklist falha', texto: 'Os passos que mais deram <b>Não consegui</b> (vale reescrever ou pôr uma foto) e por que pularam.' },
    { alvo: ['#au-incluidos', '#au-corpo'], titulo: 'Pedidos incluídos', texto: 'Materiais e manutenção pedidos dentro de um chamado comum e o que a TI adicionou depois. O número do chamado abre ele.', semInv: 'Materiais pedidos dentro de um chamado comum e o que a TI adicionou depois. O número do chamado abre ele.' },
    { alvo: ['#au-reserva', '#au-observadores', '#au-corpo'], titulo: 'Reserva e observadores', texto: 'Quem precisou de equipamento reserva e quem foi marcado para acompanhar os chamados.', titSemInv: 'Observadores', semInv: 'Quem foi marcado para acompanhar os chamados.' },
    { alvo: '#au-pdf', titulo: 'Em PDF', texto: '<b>Baixar em PDF</b> abre os Relatórios em PDF já com estas seções e o mesmo período.' },
  ]);
  // (07/12/2026) o grupo "Autoatendimento e pedidos junto" do relatório
  def('rel-autoatendimento', [
    { ir: '#/relatorios', alvo: ['[data-grupo="na"]', '.rl-grupos'], titulo: 'Autoatendimento', texto: 'Marque este grupo para o relatório trazer as funções novas.' },
    { alvo: ['[data-grupo="na"]', '.rl-grupos'], titulo: 'Resolvidos sem abrir chamado', texto: 'Quantas vezes o checklist <b>Antes de abrir</b> resolveu sozinho, por categoria e por pessoa (gestores destacados), os passos que mais deram "Não consegui" e por que pularam.' },
    { alvo: ['[data-grupo="na"]', '.rl-grupos'], titulo: 'E os outros', texto: 'Os pedidos incluídos em outros chamados (materiais, manutenção e o que a TI adicionou depois), as manutenções com <b>equipamento reserva</b> e os <b>observadores</b>.', semInv: 'Os pedidos incluídos em outros chamados (materiais e o que a TI adicionou depois) e os <b>observadores</b>.' },
    { alvo: '#rl-ver', titulo: 'Prévia', texto: 'Veja na tela e baixe o PDF.' },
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
    { ir: '#/admin/locations', alvo: '#btn-new-loc', titulo: 'Nova localização', texto: 'Posto, restaurante ou escritório, com o endereço, o CNPJ (para os pedidos do SGO) e as coordenadas (para as rotas).' },
    { alvo: '#l-body', titulo: 'A lista', texto: 'O lápis edita; o outro botão desativa o local. O selo <b>@usuário</b> mostra o acesso do posto.' },
    { alvo: ['#l-busca', '#l-body'], titulo: 'Achar', texto: 'Busque pelo nome; <b>inativas</b> mostra as desativadas.' },
  ]);
  def('loc-cnpj', [
    { ir: '#/admin/locations', alvo: ['.l-edit', '#l-body'], titulo: 'CNPJ do local', texto: 'Ao editar o local, o CNPJ (14 dígitos). O pedido do SGO cai no local cujo CNPJ bate; um CNPJ só pode estar em um local.' },
    { alvo: ['.l-edit', '#l-body'], titulo: 'Usuário do local', texto: 'No mesmo lugar, crie o <b>usuário do posto</b>: os chamados do SGO daquele local ficam no nome dele e todos do SGO ligados ao local acompanham.' },
    { ir: '#/admin/integracao', alvo: ['#ig-url', '#view'], titulo: 'Conferir', texto: 'Em <b>APIs de Integração</b> (aba SGO), quantos locais têm CNPJ e quais ainda não têm o usuário do local.' },
  ]);
  def('loc-tecnico', [
    { ir: '#/admin/locations', alvo: ['#btn-resp', '#l-body'], titulo: 'Técnicos responsáveis', texto: 'Abre a lista de todos os locais. Escolha um técnico para cada um, ou ponha o mesmo em todos os que estão sem.' },
    { alvo: '#l-body', titulo: 'O que muda', texto: 'O chamado aberto no local já nasce <b>Atribuído</b> a ele, e o aviso vai direto. O selo azul mostra quem é o responsável; no lápis dá para trocar o de um local só.' },
  ]);
  def('loc-mapa', [
    { ir: '#/admin/locations', alvo: ['.l-edit', '#l-body'], titulo: 'Pôr no mapa', texto: 'Ao editar o local, ponha a latitude e a longitude: é o que as rotas usam no mapa e na distância.' },
  ]);
  def('usu-cadastrar', [
    { ir: '#/admin/users', alvo: ['#u-q', '#u-role'], titulo: 'Achar', texto: 'Busque pelo nome ou filtre pelo perfil e por onde trabalha (ORCIM ou empresas).' },
    { alvo: '#u-body', titulo: 'Onde trabalha', texto: 'A coluna mostra <b>ORCIM</b> (a equipe de TI) ou o nome da empresa cliente de cada pessoa.' },
    { alvo: '#btn-new-user', titulo: 'Novo usuário', texto: 'Primeiro, onde a pessoa trabalha: <b>ORCIM</b> (Moderador ou Técnico, sem empresa) ou <b>Empresa cliente</b> (Gestor ou Usuário, com a empresa e o local). Depois, nome, usuário e senha.' },
  ]);
  // (09/12/2026) Locais que atende: quem roda vários postos (supervisor, folguista, comprador) sem virar gestor
  // (09/12/2026) Consulta Operacional
  def('ci-testar', [
    { ir: '#/consulta/internet', alvo: '.ci-teste', titulo: 'Testar agora', texto: 'O local já vem com o do seu cadastro. Clique em <b>Começar</b>: mede a resposta, o download e o upload deste aparelho em uns 20 segundos.' },
    { alvo: '.ti-conexao', titulo: 'Wi-Fi ou cabo', texto: 'Só vale a rede do posto: o <b>Wi-Fi</b> ou o <b>cabo</b>. No celular Android o sistema vê sozinho; no computador, marque Wi-Fi, cabo ou <b>Não sei</b>. Nos dados móveis (4G/5G) o teste não vale. O relatório separa os testes no celular e no computador/notebook.' },
    { alvo: ['[data-ti="lote"]', '.ci-teste'], titulo: 'Teste de 15 minutos', texto: 'Para internet que cai ou fica lenta de vez em quando: faz 30 testes curtos em 15 minutos. Deixe a janela da Central aberta até o fim. Se a média ficar ruim, o sistema sugere abrir o chamado de internet, já com o resumo.' },
    { alvo: '.ci-hist', titulo: 'Fica gravado', texto: 'Cada teste entra em <b>Testes feitos</b> com a data, o local, quem fez e a conexão (Wi-Fi ou cabo). Assim dá para comparar a internet do local em dias diferentes.' },
    { alvo: '.ci-quem', titulo: 'Testes automáticos', texto: 'Cada conta faz um teste sozinha toda vez que entra, em segundo plano (no celular, só no Wi-Fi). Ele só conta para o local quando é feito na rede de lá. Aqui você separa os <b>Automáticos</b> dos <b>Feitos por alguém</b>.' },
    { alvo: ['.ci-rede-box', '.ci-hist'], titulo: 'É a rede do posto?', texto: 'A Central confere se o teste foi feito na <b>rede do posto</b>, pelo IP e pela operadora. O primeiro teste de quem é do posto registra a rede; fora dela, o teste não conta. A TI confirma ou esquece a rede registrada.' },
  ]);
  def('cs-sefaz', [
    { ir: '#/consulta/sefaz', alvo: '.cs-banner', titulo: 'O resumo', texto: '<b>Verde</b>: a SEFAZ MG está funcionando. <b>Amarelo</b>: instável. <b>Vermelho</b>: fora do ar, a nota pode não sair. Não adianta reiniciar o caixa quando a SEFAZ está fora.' },
    { alvo: '.cs-cards', titulo: 'NFC-e e NF-e', texto: 'A <b>NFC-e</b> é a nota do caixa; a <b>NF-e</b>, a nota fiscal eletrônica. As barrinhas são as últimas 24 horas, uma a cada 5 minutos.' },
    { alvo: '.cs-links', titulo: 'Sites oficiais', texto: 'Os sites da SEFAZ MG e do Portal Nacional, para conferir lá também.' },
  ]);
  def('usu-locais', [
    { ir: '#/admin/users', alvo: ['.u-edit', '#u-body'], titulo: 'Abrir o cadastro', texto: 'No lápis de quem roda vários postos (perfil <b>Usuário</b>), veja <b>Locais que atende</b>, logo abaixo do local.' },
    { alvo: '#u-body', titulo: 'As três opções', texto: '<b>Só o local do cadastro</b> (o padrão), <b>Alguns locais</b> (marque quais) ou <b>Todos os locais</b> da empresa. Vale para o pedido de itens, o inventário, o estoque e a manutenção; o perfil continua o mesmo.', semInv: '<b>Só o local do cadastro</b> (o padrão), <b>Alguns locais</b> (marque quais) ou <b>Todos os locais</b> da empresa. Vale para o pedido de itens; o perfil continua o mesmo.' },
    { alvo: '#u-body', titulo: 'Na lista', texto: 'Quem atende mais de um local aparece com a etiqueta <b>+N locais</b> ou <b>todos os locais</b> na coluna do local.' },
  ]);
  def('usu-perfil', [
    { ir: '#/admin/users', alvo: ['.u-edit', '#u-body'], titulo: 'Mudar o perfil', texto: 'No lápis, escolha o perfil da pessoa.' },
    { ir: '#/admin/roles', alvo: '#pv-role', titulo: 'O que cada perfil faz', texto: 'Em <b>Perfis e permissões</b>, com a prévia de como cada perfil vê o sistema.' },
  ]);
  // vai para o endereço exato (a tela de categorias é a de Materiais com ?ver=categorias: o "ir" comum não troca só o "?")
  const irExato = (h) => () => { if (location.hash !== h) location.hash = h; return h; };
  def('mat-cadastrar', [
    { ir: irExato('#/admin/materials'), alvo: '[data-ir]', titulo: 'Os tipos', texto: 'Equipamentos, periféricos e consumíveis.' },
    { alvo: '#btn-new-mat', titulo: 'Novo material', texto: 'Nome, tipo, a categoria e uma foto ou um ícone da lista: é o que aparece em Requisição de materiais.' },
    { alvo: '#mat-body', titulo: 'Sugestões', texto: 'O que alguém sugeriu ao pedir aparece para você cadastrar.' },
  ]);
  def('mat-ordem', [
    { ir: irExato('#/admin/materials'), alvo: '#mat-ordem', titulo: 'Ordenar por', texto: 'Categoria, ícone ou ordem alfabética. A tabela mostra como fica, com a ordem nova ao lado da antiga.' },
    { alvo: ['#mat-ordem-salvar:not(.d-none)', '#mat-ordem-barra'], titulo: 'Usar esta ordem', texto: 'Grava a ordem: a Requisição de materiais passa a mostrar os itens assim, dentro de cada tipo.' },
  ]);
  def('mat-categorias', [
    { ir: irExato('#/admin/materials'), alvo: '#btn-cats', titulo: 'Categorias do inventário', texto: 'Todo item e todo material tem uma: é a aba onde ele aparece no inventário, com o ícone dela.' },
    { ir: irExato('#/admin/materials?ver=categorias'), alvo: ['.cat-inv-grupo', '#cat-grupos'], titulo: 'Os 3 tipos', texto: 'Equipamentos, periféricos e consumíveis, cada um com as suas categorias.' },
    { alvo: ['[data-editar]', '#cat-grupos'], titulo: 'Nome e ícone', texto: 'O lápis muda o nome, o tipo e o ícone (escolhido numa lista).' },
    { alvo: ['[data-excluir]:not([disabled])', '#cat-grupos'], titulo: 'Excluir', texto: 'Os itens da categoria vão para outra do mesmo tipo. As do sistema (cadeado) não são excluídas.' },
    { alvo: '#cat-nova', titulo: 'Nova categoria', texto: 'Nome, tipo e ícone.' },
  ]);
  def('cat-criar', [
    { ir: '#/admin/categories', alvo: '#op-chips', titulo: 'Perfis de opções', texto: 'Cada empresa usa um perfil com as categorias do Abrir chamado.' },
    { alvo: ['#cat-tabs', '#cat-tab-body'], titulo: 'Categorias e opções', texto: 'As categorias e as opções de cada uma. No perfil Padrão a lista não muda; o assunto, as chaves "Pode incluir no chamado" e o checklist "Antes de abrir" funcionam em qualquer perfil.' },
  ]);
  def('cat-assunto', [
    { ir: '#/admin/categories', alvo: ['.cat-assunto-cel', '#cat-tab-body'], titulo: 'Assunto', texto: 'O Abrir chamado mostra as categorias separadas por assunto. Enquanto diz <b>(automático)</b>, o assunto sai do nome da categoria.' },
    { alvo: ['.cat-assunto', '#cat-tab-body'], titulo: 'Mudar o assunto', texto: 'Escolha outro na lista: grava na hora e vale para todos. <b>Quero pedir algo</b> põe a categoria junto dos pedidos; <b>Quadro só dela</b> deixa ela separada, num quadro próprio. Os chamados antigos não mudam.' },
  ]);
  def('cat-incluir', [
    { ir: '#/admin/categories', alvo: ['.cat-junto-cel', '#cat-tab-body'], titulo: 'Pode incluir no chamado', texto: 'Duas chaves por categoria: <b>Pedido de materiais</b> e <b>Manutenção</b>. Ligadas, o Abrir chamado mostra o botão logo abaixo da categoria, e o pedido entra no mesmo chamado.', semInv: 'Uma chave por categoria: <b>Pedido de materiais</b>. Ligada, o Abrir chamado mostra o botão logo abaixo da categoria, e o pedido entra no mesmo chamado.' },
    { alvo: ['.cat-junto-cel', '#cat-tab-body'], titulo: 'Quando ligar', texto: 'Ligue onde quem abre já sabe do que precisa (o toner da impressora, o kit do funcionário novo, o nobreak para o conserto). Onde só a TI decide depois de olhar, deixe desligado: o técnico usa <b>Adicionar item</b> no chamado.' },
  ]);
  def('cat-prazo', [
    { ir: '#/admin/categories', alvo: ['#cat-tabs [data-tab="impact"]', '#cat-tabs'], titulo: 'Aba Urgência', texto: 'Cada urgência tem o seu prazo (SLA): na coluna <b>Prazo (SLA)</b>, o número e se são horas ou dias. Grava ao sair do campo.' },
    { alvo: '#cat-tab-body', titulo: 'Como conta', texto: 'Horas corridas desde a abertura, só para chamados novos; em pausa o relógio para. Se a urgência mudar, o prazo acompanha. Em branco, vale o prazo da empresa.' },
  ]);
  def('cat-checklist', [
    { ir: '#/admin/categories', alvo: ['.cat-antes', '#cat-tab-body'], titulo: 'Antes de abrir', texto: 'O botão de checklist de cada categoria monta os passos fáceis que a pessoa tenta antes de abrir (com foto e espera, se precisar) e o tempo mínimo com o pop-up aberto.' },
    { alvo: ['.cat-antes-cel', '#cat-tab-body'], titulo: 'Ligar e acompanhar', texto: 'A coluna <b>Antes de abrir</b> mostra se está ligado e, nos últimos 30 dias, quantos resolveram sozinhos, abriram chamado ou pularam. <b>Ver como fica</b> mostra o pop-up sem gravar nada.' },
  ]);
  def('perfis-ajustar', [
    { ir: '#/admin/roles', alvo: ['#view table', '#view'], titulo: 'As permissões', texto: 'Marque o que cada perfil pode ver e fazer.' },
    { alvo: '#pv-start', titulo: 'Prévia', texto: 'Veja o sistema como aquele perfil vê.' },
    { alvo: '#rp-save', titulo: 'Salvar', texto: 'As mudanças valem na hora.' },
  ]);
  def('config-mudar', [
    { ir: '#/admin/settings', alvo: '#s-appname', titulo: 'Nome e visual', texto: 'O nome, a logo e o fundo da tela de entrar.' },
    { alvo: '#s-notify-email', titulo: 'Avisos', texto: 'E-mail e WhatsApp para a equipe e para quem abriu o chamado.' },
    { alvo: '#s-chat', titulo: 'Chat interno', texto: 'Liga e desliga o chat entre as pessoas do sistema.' },
    { alvo: '#s-feedback', titulo: 'Menu de feedback', texto: 'Liga e desliga o menu das semanas de teste. Desligado, os feedbacks continuam guardados para o administrador mestre.' },
    { alvo: '#btn-save-settings', titulo: 'Salvar', texto: 'Grava as configurações. O menu muda na hora.' },
  ]);
  // (22/12/2026) a chave do inventário e o backup com a versão anotada
  def('config-inventario', [
    { ir: '#/admin/settings', alvo: '#cfg-inventario', titulo: 'Inventário', texto: 'Uma chave só. Desligado, some das telas de todos: o grupo Equipamentos, a Manutenção, o tipo Solicitar manutenção e a escolha do equipamento. <b>Nada é apagado.</b>' },
    { alvo: '.cfg-inv-pe', titulo: 'O que está guardado', texto: 'Quantos itens e manutenções existem, e quem ligou ou desligou por último.' },
    { alvo: '#s-inventario', titulo: 'Ligar de novo', texto: 'Vale na hora, para todos, e volta tudo como estava. Enquanto está desligado, os Pedidos continuam andando, mas não entram no inventário: o que foi entregue assim aparece numa lista aqui.' },
  ]);
  def('config-backup', [
    { ir: '#/admin/settings', alvo: ['.bk-versao', '#bk-versao'], titulo: 'As duas versões', texto: 'A do sistema e a do banco. O número do meio da versão do sistema é o do banco: o sistema v1.4.0 usa o banco 4. Se não baterem, falta atualizar o banco no servidor.' },
    { alvo: '#btn-backup-now', titulo: 'Gerar backup', texto: 'Dá para escrever uma anotação ("antes da troca do servidor"). A versão, a data e quem fez vão junto, dentro do arquivo.' },
    { alvo: '#backup-list', titulo: 'A lista', texto: 'Cada backup diz se o banco dele bate com este sistema, se é mais antigo (é atualizado ao voltar) ou se precisa de um sistema mais novo.' },
  ]);
  def('sgo-locais', [
    { ir: '#/admin/integracao', alvo: ['#ig-url', '#view'], titulo: 'Os locais do SGO', texto: 'Quantos locais têm CNPJ cadastrado: o pedido do SGO cai no local pelo CNPJ.' },
    { alvo: ['#ig-url', '#view'], titulo: 'Usuário do local', texto: 'Logo abaixo, em quantos locais já existe o usuário do local e quais faltam (com o link para Localizações). Sem ele, o pedido fica no nome da integração.' },
    { alvo: ['.ig-perdidos', '#view'], titulo: 'Chamados perdidos', texto: 'Os pedidos que chegaram com um CNPJ que não bate com nenhum local: abra e escolha o local.', falta: 'Aparece quando tiver chamado perdido.' },
  ]);
  def('sgo-chave', [
    { ir: '#/admin/integracao', alvo: '#ig-url', titulo: 'O endereço', texto: 'O endereço que o SGO usa para abrir chamados aqui.' },
    { alvo: '[data-acao]', titulo: 'Gerar a chave', texto: 'Gere a chave e passe para o pessoal do SGO.' },
    { alvo: '#ig-salvar', titulo: 'As regras', texto: 'A nota e a urgência de cada tipo de pedido do SGO.' },
  ]);
})();
