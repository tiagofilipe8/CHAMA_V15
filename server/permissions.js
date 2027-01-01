// ---------------------------------------------------------------------
// Catalogo de permissoes por perfil
//   O Administrador Mestre (role 'admin') sempre tem todas.
//   Os demais perfis tem as permissoes marcadas em "Perfis e permissoes"
//   (tabela role_permissions). Os padroes abaixo reproduzem o comportamento
//   que o sistema ja tinha antes da tela existir.
// ---------------------------------------------------------------------

// Perfis configuraveis (chave usada na tabela role_permissions)
const ROLE_KEYS = [
  { key: 'moderator', label: 'Moderador', role: 'moderator' },
  { key: 'technician', label: 'Técnico', role: 'technician' },
  { key: 'manager', label: 'Gestor', role: 'client', client_level: 2 },
  { key: 'user', label: 'Usuário', role: 'client', client_level: 1 },
];

// Agrupadas pelo que a pessoa faz. 'help' aparece em letra pequena embaixo, na tela.
const PERMISSIONS = [
  // O que a pessoa enxerga
  { key: 'ticket.view_company', group: 'Ver chamados', label: 'Chamados da própria empresa', help: 'Todos os chamados da empresa dela (e das que acompanha), não só os que ela abriu.' },
  { key: 'ticket.view_all', group: 'Ver chamados', label: 'Chamados de todas as empresas', help: 'Para a equipe de TI.' },
  { key: 'ticket.internal', group: 'Ver chamados', label: 'Notas internas', help: 'Ver e escrever recados que o solicitante não vê.' },
  { key: 'ticket.rating', group: 'Ver chamados', label: 'Causa e nota do encerramento', help: 'O que causou o problema e a nota dada ao usuário.' },
  // Quem pede
  { key: 'ticket.create', group: 'Pedir', label: 'Abrir chamados' },
  { key: 'ticket.cancel', group: 'Pedir', label: 'Cancelar e reabrir os próprios chamados' },
  { key: 'ticket.approve', group: 'Pedir', label: 'Aprovar ou reprovar a solução', help: 'Quando o técnico pede aprovação antes de fechar.' },
  // Quem atende
  { key: 'ticket.take', group: 'Atender', label: 'Assumir chamados sem técnico' },
  { key: 'ticket.work', group: 'Atender', label: 'Atender os chamados que estão com ele', help: 'Mudar a situação, editar, marcar "Em atendimento" e registrar a solução.' },
  { key: 'ticket.status_any', group: 'Atender', label: 'Mudar a situação de qualquer chamado que vê' },
  { key: 'ticket.resolve_direct', group: 'Atender', label: 'Fechar o chamado sem pedir aprovação ao solicitante', help: 'O solicitante ainda pode reabrir em até 3 dias.' },
  // Quem coordena
  { key: 'ticket.triage', group: 'Coordenar', label: 'Triagem', help: 'Ajustar categoria, urgência, local, previsão e equipamento.' },
  { key: 'ticket.assign', group: 'Coordenar', label: 'Escolher ou trocar o técnico' },
  { key: 'ticket.manager_note', group: 'Coordenar', label: 'Instruções de gestor', help: 'Mensagem destacada para a equipe dentro do chamado.' },
  // Painel e equipamentos
  { key: 'dashboard.view', group: 'Painel e equipamentos', label: 'Ver o painel' },
  { key: 'inventory.view', group: 'Painel e equipamentos', label: 'Ver o inventário' },
  { key: 'inventory.manage', group: 'Painel e equipamentos', label: 'Cadastrar e editar equipamentos', help: 'Inclui devolver itens ao estoque. Transferir entre locais é a permissão de baixo, em Estoque de T.I.' },
  { key: 'inventory.secrets', group: 'Painel e equipamentos', label: 'Ver senhas dos equipamentos', help: 'Senha do AnyDesk e acesso mestre da Orcim. Quem vê uma senha fica registrado no histórico.' },
  // (23/12/2026) preço, cotação e orçamento são só do Administrador Mestre: travada desligada em todos os perfis (FIXAS)
  { key: 'values.view', group: 'Painel e equipamentos', label: 'Ver preços, cotações e orçamento', help: 'Só o Administrador Mestre: preços, cotações, totais e custos no sistema todo. Não dá para liberar para outro perfil.' },
  // Estoque de T.I.
  { key: 'stock.withdraw', group: 'Estoque de T.I.', label: 'Ver o estoque e dar baixa nos itens', help: 'Pegar um item do estoque do posto, dizendo o motivo. Fica registrado no histórico do item.' },
  { key: 'stock.report', group: 'Estoque de T.I.', label: 'Relatório de inventário', help: 'Quantidade de itens e retiradas do estoque por motivo e por local. Os valores em dinheiro são só do Administrador Mestre.' },
  { key: 'stock.transfer', group: 'Estoque de T.I.', label: 'Transferir itens entre locais', help: 'Mudar um item de um posto para outro (ou de empresa). Só a equipe da ORCIM: nem gestores, nem usuários.' },
  // Cadastros da própria empresa
  { key: 'users.manage', group: 'Cadastros da empresa', label: 'Usuários', help: 'Criar e editar os acessos das pessoas. Quem cadastra é a ORCIM: o Gestor não.' },
  { key: 'locations.manage', group: 'Cadastros da empresa', label: 'Localizações', help: 'Postos, restaurantes e escritórios. Quem cadastra é a ORCIM: o Gestor não.' },
  { key: 'materials.manage', group: 'Cadastros da empresa', label: 'Lista de materiais', help: 'Consumíveis, periféricos e equipamentos que podem ser pedidos no chamado "Requisição de materiais". Quem cadastra é a ORCIM: o Gestor não.' },
];

// Permissões que só funcionam junto com outra. Ao salvar (e na tela) a dependência é ajustada:
//   marcar a de cima marca a que ela precisa; desmarcar a necessária desmarca as que dependem dela.
//   "ver chamados": precisa de uma das duas (da própria empresa OU de todas as empresas).
const VER_CHAMADOS = ['ticket.view_company', 'ticket.view_all'];
const DEPENDENCIAS = {
  'ticket.triage': VER_CHAMADOS,
  'ticket.assign': VER_CHAMADOS,
  'ticket.status_any': VER_CHAMADOS,
  'ticket.manager_note': VER_CHAMADOS,
  'ticket.take': VER_CHAMADOS,
  'ticket.resolve_direct': ['ticket.status_any', 'ticket.work'],
  'inventory.manage': ['inventory.view'],
  'inventory.secrets': ['inventory.view'],
  'stock.transfer': ['inventory.manage'],
};

// Corrige uma linha da matriz ({ perm: bool }): marca a dependência que faltar
// (a primeira da lista) e devolve o que mudou, para avisar na tela.
function normalizarPerfil(perms) {
  const ajustes = [];
  Object.entries(DEPENDENCIAS).forEach(([perm, precisa]) => {
    if (perms[perm] && !precisa.some((k) => perms[k])) {
      perms[precisa[0]] = true;
      ajustes.push({ perm, marcou: precisa[0] });
    }
  });
  return ajustes;
}

// Somente o Administrador Mestre (nao aparecem como caixas de selecao)
const MASTER_ONLY = [
  'Gerenciar empresas',
  'Gerenciar categorias, urgências e causas',
  'Configurações do sistema (e-mail, WhatsApp, backup)',
  'Editar perfis e permissões',
  'Visualização de cargos',
];

// Quem é da ORCIM faz o trabalho de TI; quem é da empresa cliente acompanha (02/12/2026, marco perfis_orcim_empresa):
//   - Moderador: coordena (triagem e técnico) e também atende; vê senhas
//   - Técnico: atende, faz a triagem e muda a situação de qualquer chamado
//   - Gestor: acompanha a empresa (painel, score, rotas, causas e notas, estoque e dar baixa);
//     não faz triagem, não escolhe técnico, não muda a situação nem fecha, não vê senhas e não mexe em equipamentos
//   (23/12/2026) dinheiro (preço, cotação, orçamento, custo): só o Administrador Mestre, no sistema todo
const DEFAULTS = {
  moderator: [
    'ticket.create', 'ticket.view_all', 'ticket.triage', 'ticket.assign', 'ticket.take', 'ticket.work',
    'ticket.status_any', 'ticket.resolve_direct', 'ticket.cancel', 'ticket.internal', 'ticket.rating',
    'dashboard.view', 'inventory.view', 'inventory.manage', 'inventory.secrets',
    'stock.withdraw', 'stock.transfer', 'stock.report',
  ],
  technician: [
    'ticket.create', 'ticket.view_all', 'ticket.triage', 'ticket.take', 'ticket.work', 'ticket.status_any',
    'ticket.cancel', 'ticket.resolve_direct', 'ticket.internal', 'ticket.rating', 'dashboard.view',
    'inventory.view', 'inventory.manage', 'inventory.secrets', 'stock.withdraw', 'stock.transfer', 'stock.report',
  ],
  // Gestor = chefe da empresa cliente (absorveu o antigo Administrador Local).
  //   Não cadastra usuário, material nem local: os cadastros são da ORCIM (02/12/2026; marco gestor_sem_cadastros)
  manager: [
    'ticket.create', 'ticket.view_company', 'ticket.approve', 'ticket.cancel', 'ticket.manager_note',
    'ticket.rating', 'dashboard.view', 'inventory.view', 'stock.withdraw', 'stock.report',
  ],
  // o Usuário vê só o que está em uso no local do seu cadastro (localFixo); o estoque é da equipe (02/12/2026)
  user: ['ticket.create', 'ticket.approve', 'ticket.cancel', 'inventory.view'],
};

// O que muda nos perfis já gravados (uma vez só, marco perfis_orcim_empresa no schema.sql)
const AJUSTE_ORCIM_EMPRESA = {
  tirar: { manager: ['ticket.triage', 'ticket.assign', 'ticket.status_any', 'ticket.resolve_direct', 'inventory.secrets', 'inventory.manage'] },
  dar: {
    manager: ['dashboard.view', 'ticket.rating', 'stock.report', 'stock.withdraw'],
    moderator: ['stock.report', 'inventory.secrets', 'ticket.take', 'ticket.work'],
    technician: ['ticket.triage', 'stock.report', 'ticket.status_any'],
  },
};

const ALL_KEYS = PERMISSIONS.map((p) => p.key);

// Travadas pelo lado de cada perfil (03/12/2026): não dependem das caixas da tela, valem sempre.
//   - a equipe da ORCIM (Moderador e Técnico) sempre vê os chamados de todas as empresas: o menu "Lista de chamados"
//   - quem é da empresa cliente (Gestor e Usuário) nunca vê as outras empresas nem transfere itens entre locais
//   - (23/12/2026) preços, cotações e orçamento: só o Administrador Mestre
//   Na tela "Perfis e permissões" essas caixas aparecem travadas, com o cadeado.
const FIXAS = {
  moderator: { 'ticket.view_all': true, 'values.view': false },
  technician: { 'ticket.view_all': true, 'values.view': false },
  manager: { 'ticket.view_all': false, 'stock.transfer': false, 'values.view': false },
  user: { 'ticket.view_all': false, 'stock.transfer': false, 'values.view': false },
};

function roleKeyOf(user) {
  if (!user) return null;
  if (user.role === 'client') return Number(user.client_level) === 2 ? 'manager' : 'user';
  if (user.role === 'admin_local') return 'manager';
  return user.role;
}

// o valor travado desta permissão para o perfil da pessoa (undefined = segue a tela)
const valorFixo = (user, perm) => (FIXAS[roleKeyOf(user)] || {})[perm];

// a lista de permissões da pessoa já com as travadas (o que vai para a tela e o que o servidor confere)
function aplicarFixas(roleKey, perms) {
  const fixas = FIXAS[roleKey] || {};
  const set = new Set(perms || []);
  Object.entries(fixas).forEach(([k, v]) => (v ? set.add(k) : set.delete(k)));
  return ALL_KEYS.filter((k) => set.has(k));
}

module.exports = {
  ROLE_KEYS, PERMISSIONS, MASTER_ONLY, DEFAULTS, ALL_KEYS, roleKeyOf, DEPENDENCIAS, normalizarPerfil, AJUSTE_ORCIM_EMPRESA,
  FIXAS, valorFixo, aplicarFixas,
};
