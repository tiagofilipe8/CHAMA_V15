// ---------------------------------------------------------------
// APIs de Integração (só o administrador mestre). Duas abas (17/12/2026):
//   SGO: os pedidos de TI que chegam do SGO Operação Postos e do SGO Restaurantes.
//   Sistema de T.I. Beija-flor: a chave com que o sistema de T.I. do Grupo Beija-flor lê o inventário e os pedidos de compra.
//   Os gerentes dos postos e dos restaurantes pedem TI pelo SGO; o SGO manda o pedido para cá
//   pela API pública /api/publico/sgo com a chave da sua origem no cabeçalho x-sge-chave.
//   Aqui: gerar ou colar a chave de cada SGO, desligar, ver se está chegando pedido e ajustar
//   a nota mínima da avaliação e a urgência de cada prioridade do SGO.
// ---------------------------------------------------------------
Views.integracao = async function integracao(el) {
  if (!(await guardRole('admin'))) return;
  el.innerHTML = spinner();
  const base = `${location.origin}/api/publico/sgo`;
  // (22/12/2026) inventário desligado: a integração continua respondendo, com os dados como estavam
  const avisoInv = () => (Inv.ligado() ? '' : `<div class="alert alert-warning small mb-3"><i class="bi bi-pause-circle me-1"></i> <b>O inventário está desligado.</b> Esta integração continua no ar: os pedidos seguem mudando, e os itens do inventário ficam como estavam até ele ser ligado de novo em <a href="#/admin/settings?ver=inventario">Configurações</a>.</div>`);
  const baseTi = `${location.origin}/api/publico/ti`; // sistema de T.I. do Grupo Beija-flor: inventário e compras
  const abaUrl = new URLSearchParams(location.hash.split('?')[1] || '').get('aba');
  let aba = abaUrl === 'ti' || abaUrl === 'sgo' ? abaUrl : (localStorage.getItem('integ_aba') === 'ti' ? 'ti' : 'sgo');
  try { localStorage.setItem('integ_aba', aba); } catch { /* sem armazenamento */ }
  // o que o sistema de T.I. lê (todas com a chave da origem "ti" no cabeçalho x-sge-chave; só leitura)
  const CHAMADAS_TI = [
    ['GET /inventario?desde=', 'Os itens do inventário da empresa criados ou mudados desde a data: categoria, situação, local, etiquetas, preço, compra, ficha técnica e com quem está.'],
    ['GET /compras?desde=', 'Os itens pedidos nos chamados (Requisição de materiais e os que o técnico acrescenta): etapas, cotações com quem fez, loja, preço e as unidades que entraram no inventário.'],
    ['GET /manutencoes?desde=', 'Os pedidos de manutenção dos itens, com as etapas, a previsão e a solução.'],
    ['GET /movimentacoes?desde=', 'Entradas, retiradas, devoluções e transferências de estoque, com o motivo e de onde para onde.'],
    ['GET /historico?desde=', 'Cada mudança de campo dos itens: o que mudou, de quê para quê, quem e quando.'],
    ['GET /catalogo', 'Categorias do inventário, situações, etapas dos pedidos e o detalhe da origem.'],
    ['GET /locais', 'Os locais com CNPJ, para casar os locais dos dois sistemas.'],
  ];
  const exemploTi = `curl "${baseTi}/inventario?desde=2026-12-01T00:00:00Z" \\
  -H "x-sge-chave: SUA_CHAVE"`;
  const PRIO_SGO = [
    ['critica', 'Crítica', 'parou a operação'],
    ['alta', 'Alta', 'atrapalha bastante'],
    ['normal', 'Normal', 'dá para esperar um pouco'],
    ['baixa', 'Baixa', 'sem pressa'],
  ];
  // o que o SGO pode chamar (todas com a chave no cabeçalho x-sge-chave)
  const CHAMADAS = [
    ['GET /catalogo', 'Categorias, urgências, materiais e motivos de encerramento, para a tela do gerente.'],
    ['GET /locais', 'Os locais com CNPJ cadastrado (para conferir com os do SGO).'],
    ['GET /locais/{cnpj}/equipamentos', 'Equipamentos em uso no local, com as etiquetas da ORCIM e da empresa.'],
    ['GET /calendario', 'Quantos chamados precisam ficar prontos em cada dia (para escolher a data).'],
    ['POST /chamados', 'Abre o chamado no local cujo CNPJ bate com o do gerente.'],
    ['GET /notificacoes?desde=', 'Os avisos dos chamados do SGO, com o número do chamado.'],
    ['POST /chamados/{id}/encerrar', 'O próprio gerente encerra, com o motivo e o texto.'],
    ['GET /chamados?desde=', 'O andamento dos pedidos (situação, itens, manutenção, quantos comentários).'],
    ['GET /chamados/{id}/comentarios', 'A conversa do chamado, para todos da unidade lerem.'],
    ['POST /chamados/{id}/comentarios', 'Qualquer pessoa da unidade comenta (entra como o usuário do local).'],
  ];
  // chamados perdidos: o CNPJ do pedido não bateu com nenhum local (a TI escolhe o local dentro do chamado)
  function perdidosCard() {
    const p = dados.perdidos || [];
    if (!p.length) return '';
    return `<div class="card panel-card mb-3 border-warning">
      <div class="card-header"><i class="bi bi-geo-alt me-1"></i> Chamados perdidos <span class="tg tg-amber">${p.length}</span>
        <small class="text-muted ms-1">vieram do SGO com um CNPJ que não está em nenhum local: abra e escolha o local</small></div>
      <div class="card-body p-0"><table class="table table-sm mb-0 align-middle">
        <tbody>${p.map((t) => `<tr><td><a href="#/tickets/${t.id}">${ingresso(t.id)}</a></td><td>${esc(ORIGEM_SGO[t.origem] || t.origem)}</td>
          <td>${t.sgo_cnpj ? `CNPJ ${esc(fmtCnpj(t.sgo_cnpj))}` : '<span class="text-muted">sem CNPJ</span>'}${t.sgo_unidade ? ` · ${esc(t.sgo_unidade)}` : ''}</td>
          <td>${esc(t.solicitante_nome || '')}</td><td class="text-muted small">${fmt.dateTime(t.created_at)}</td></tr>`).join('')}</tbody>
      </table></div></div>`;
  }
  // quantos locais já têm CNPJ (sem CNPJ, o pedido do SGO daquele local não acha onde abrir)
  function locaisCnpj() {
    const l = dados.locais || {};
    if (!l.total) return '';
    const todos = l.com_cnpj === l.total;
    return `<div class="small mt-2 ${todos ? 'text-success' : 'text-warning-emphasis'}"><i class="bi ${todos ? 'bi-check-circle' : 'bi-exclamation-triangle'} me-1"></i>
      CNPJ cadastrado em <b>${l.com_cnpj} de ${l.total}</b> locais ativos.${todos ? '' : ` Faltam: ${esc(l.sem_cnpj || '')}. <a href="#/admin/locations">Cadastrar em Localizações</a>`}</div>`;
  }
  // usuário do local: o pedido do SGO fica no nome dele e todos da unidade no SGO acompanham por ele
  function locaisUsuario() {
    const u = dados.usuarios || {};
    if (!u.total) return '';
    const sem = u.sem || [];
    const todos = !sem.length;
    return `<div class="small mt-1 ${todos ? 'text-success' : 'text-warning-emphasis'}"><i class="bi ${todos ? 'bi-check-circle' : 'bi-person-exclamation'} me-1"></i>
      Usuário do local em <b>${u.total - sem.length} de ${u.total}</b> locais ativos: os pedidos do SGO ficam no nome dele e todos da unidade acompanham.${todos ? ''
        : ` Sem usuário (o pedido fica no nome da integração): ${esc(sem.join(', '))}. <a href="#/admin/locations">Criar em Localizações</a>, com o mesmo nome do local`}</div>`;
  }
  const SITUACOES = [
    ['RECEBIDO', 'chegou e está na fila'],
    ['COM_TECNICO', 'já tem técnico responsável'],
    ['EM_ATENDIMENTO', 'o técnico está trabalhando nele'],
    ['AGUARDANDO', 'esperando peça, compra, conserto ou o próprio gerente'],
    ['AGUARDANDO_AVALIACAO', 'resolvido; o gerente avalia no SGO'],
    ['ENCERRADO', 'avaliado ou fechado'],
    ['CANCELADO', 'cancelado (o motivo vai junto)'],
  ];
  const copiar = (txt) => {
    const ok = () => toast('Copiado', 'success');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(ok, () => copiaVelha(txt, ok));
    else copiaVelha(txt, ok);
  };
  // fora de https o navegador bloqueia a área de transferência: usa o jeito antigo
  function copiaVelha(txt, ok) {
    const t = document.createElement('textarea');
    t.value = txt; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); ok(); } catch { toast('Não deu para copiar: selecione e copie à mão.', 'warning'); }
    t.remove();
  }

  let dados;
  const carregar = async () => {
    try { dados = await API.get('/integracao'); } catch (e) { el.innerHTML = ''; showError(e); return false; }
    return true;
  };

  function estado(o) {
    if (o.ativa && o.ultimo_uso) return '<span class="tg tg-green"><i class="bi bi-check-circle-fill"></i> Ligada e recebendo</span>';
    if (o.ativa) return '<span class="tg tg-amber"><i class="bi bi-hourglass-split"></i> Ligada, esperando o 1º pedido</span>';
    if (o.gerada_em) return '<span class="tg tg-red"><i class="bi bi-plug"></i> Desligada</span>';
    return '<span class="tg tg-gray"><i class="bi bi-dash-circle"></i> Ainda sem chave</span>';
  }

  function cartao(o) {
    const icone = o.origem === 'sgo_postos' ? 'bi-fuel-pump' : 'bi-cup-hot';
    return `
      <div class="col-lg-6">
        <div class="card panel-card h-100 integ-origem" data-origem="${esc(o.origem)}">
          <div class="card-header d-flex align-items-center gap-2">
            <i class="bi ${icone}"></i> <b>${esc(o.nome)}</b>
            <span class="ms-auto">${estado(o)}</span>
          </div>
          <div class="card-body">
            <div class="integ-numeros">
              <div><b>${o.pedidos}</b><span>pedidos</span></div>
              <div><b>${o.abertos}</b><span>abertos</span></div>
              <div><b>${o.avaliados}</b><span>avaliados</span></div>
            </div>
            <table class="table table-sm mb-3 info-table">
              <tbody>
                <tr><th>Chave</th><td>${o.gerada_em ? `${o.ativa ? 'criada' : 'desligada; a última foi criada'} em ${fmt.dateTime(o.gerada_em)}${o.gerada_por_nome ? ` por ${esc(o.gerada_por_nome)}` : ''}` : '<span class="text-muted">nenhuma ainda</span>'}</td></tr>
                <tr><th>Último contato</th><td>${o.ultimo_uso ? `${fmt.timeAgo(o.ultimo_uso)} <small class="text-muted">(${fmt.dateTime(o.ultimo_uso)})</small>` : '<span class="text-muted">nunca</span>'}</td></tr>
                <tr><th>Último pedido</th><td>${o.ultimo_pedido ? fmt.dateTime(o.ultimo_pedido) : '<span class="text-muted">—</span>'}${o.pedidos ? ` · <a href="#/tickets?busca=${encodeURIComponent(ORIGEM_SGO[o.origem] || o.nome)}">ver chamados</a>` : ''}</td></tr>
                <tr><th>Aviso na hora</th><td>${o.aviso ? `<span class="tg tg-green"><i class="bi bi-broadcast"></i> ligado</span> <small class="text-muted">${esc(o.aviso.url)}</small>` : '<span class="text-muted">desligado: o SGO busca os avisos a cada 2 minutos</span>'}</td></tr>
              </tbody>
            </table>
            <div class="d-flex flex-wrap gap-2">
              <button class="btn btn-primary btn-sm" data-acao="gerar"><i class="bi bi-key"></i> ${o.ativa ? 'Trocar a chave' : 'Gerar chave'}</button>
              <button class="btn btn-outline-secondary btn-sm" data-acao="aviso" title="Opcional: a Central avisa o SGO na hora, além da busca a cada 2 minutos"><i class="bi bi-broadcast"></i> Aviso na hora</button>
              <button class="btn btn-outline-secondary btn-sm" data-acao="colar"><i class="bi bi-clipboard-plus"></i> Colar uma chave</button>
              ${o.ativa ? '<button class="btn btn-outline-danger btn-sm ms-auto" data-acao="desligar"><i class="bi bi-plug"></i> Desligar</button>' : ''}
            </div>
          </div>
        </div>
      </div>`;
  }

  // sistema de T.I. do Grupo Beija-flor: só lê o inventário e as compras (a chave dele não abre as rotas do SGO)
  function cartaoTi(o) {
    const est = o.ativa && o.ultimo_uso ? '<span class="tg tg-green"><i class="bi bi-check-circle-fill"></i> Ligada e lendo</span>'
      : o.ativa ? '<span class="tg tg-amber"><i class="bi bi-hourglass-split"></i> Ligada, esperando a 1ª leitura</span>'
        : o.gerada_em ? '<span class="tg tg-red"><i class="bi bi-plug"></i> Desligada</span>'
          : '<span class="tg tg-gray"><i class="bi bi-dash-circle"></i> Ainda sem chave</span>';
    return `
      <div class="card panel-card mb-3 integ-origem" data-origem="ti">
        <div class="card-header d-flex align-items-center gap-2">
          <i class="bi bi-pc-display"></i> <b>${esc(o.nome)}</b> <span class="small text-muted">inventário e compras, só leitura</span>
          <span class="ms-auto">${est}</span>
        </div>
        <div class="card-body">
          ${avisoInv()}
          <p class="small text-muted mb-2">O sistema de T.I. do Grupo Beija-flor busca a cada 15 minutos os itens do inventário da empresa (com a ficha técnica e com quem está), os itens de pedido
            (etapas, cotações, preço), as manutenções, as movimentações de estoque e o histórico de cada item que mudaram, e marca a origem deles como <b>Orcim</b>. Esta chave só lê: não abre chamado nem usa as rotas do SGO.
            Os itens do Estoque da ORCIM, senhas, acessos, IP, MAC e telefones não saem (nem no histórico).</p>
          <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
            <span class="small text-muted">Endereço</span>
            <code class="integ-url">${esc(baseTi)}</code>
            <button class="btn btn-sm btn-outline-secondary" id="ig-copiar-url-ti" title="Copiar o endereço"><i class="bi bi-clipboard"></i> Copiar</button>
          </div>
          <table class="table table-sm mb-3 info-table">
            <tbody>
              <tr><th>Chave</th><td>${o.gerada_em ? `${o.ativa ? 'criada' : 'desligada; a última foi criada'} em ${fmt.dateTime(o.gerada_em)}${o.gerada_por_nome ? ` por ${esc(o.gerada_por_nome)}` : ''}` : '<span class="text-muted">nenhuma ainda</span>'}</td></tr>
              <tr><th>Última leitura</th><td>${o.ultimo_uso ? `${fmt.timeAgo(o.ultimo_uso)} <small class="text-muted">(${fmt.dateTime(o.ultimo_uso)})</small>` : '<span class="text-muted">nunca</span>'}</td></tr>
            </tbody>
          </table>
          <div class="d-flex flex-wrap gap-2">
            <button class="btn btn-primary btn-sm" data-acao="gerar"><i class="bi bi-key"></i> ${o.ativa ? 'Trocar a chave' : 'Gerar chave'}</button>
            <button class="btn btn-outline-secondary btn-sm" data-acao="colar"><i class="bi bi-clipboard-plus"></i> Colar uma chave</button>
            ${o.ativa ? '<button class="btn btn-outline-danger btn-sm ms-auto" data-acao="desligar"><i class="bi bi-plug"></i> Desligar</button>' : ''}
          </div>
        </div>
      </div>`;
  }

  function desenhar() {
    const { origens, config, urgencias } = dados;
    const opUrg = (atual) => urgencias.map((u) => `<option value="${u.priority}" ${Number(atual) === Number(u.priority) ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
    const exemplo = `curl -X POST "${base}/chamados" \\
  -H "x-sge-chave: SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{"idExterno":"TESTE-1","cnpj":"11.222.333/0001-81","solicitante":{"nome":"Fulano"},
       "descricao":"Teste da integração: pode cancelar","prioridade":"baixa"}'`;
    const abasHtml = `<nav class="mc-abas integ-abas" aria-label="APIs de Integração">
        <a class="mc-aba ${aba === 'sgo' ? 'ativa' : ''}" href="#/admin/integracao?aba=sgo" ${aba === 'sgo' ? 'aria-current="page"' : ''}><i class="bi bi-shop"></i> SGO <small>postos e restaurantes</small></a>
        <a class="mc-aba ${aba === 'ti' ? 'ativa' : ''}" href="#/admin/integracao?aba=ti" ${aba === 'ti' ? 'aria-current="page"' : ''}><i class="bi bi-pc-display"></i> Sistema de T.I. Beija-flor <small>inventário e compras</small></a>
      </nav>`;
    if (aba === 'ti') {
      el.innerHTML = `
      <div style="max-width:1060px">
        ${abasHtml}
        ${dados.ti ? cartaoTi(dados.ti) : '<div class="alert alert-warning">A origem do sistema de T.I. ainda não existe neste servidor: falta atualizar o banco (npm run init).</div>'}
        <div class="row g-3">
          <div class="col-lg-7">
            <div class="card panel-card h-100">
              <div class="card-header"><i class="bi bi-diagram-3 me-1"></i> O que o sistema de T.I. lê</div>
              <div class="card-body p-0">
                <table class="table table-sm mb-0 info-table integ-ti-lista">
                  <tbody>${CHAMADAS_TI.map(([c, d]) => `<tr><th><code>${esc(c)}</code></th><td>${d}</td></tr>`).join('')}</tbody>
                </table>
              </div>
            </div>
          </div>
          <div class="col-lg-5">
            <div class="card panel-card mb-3">
              <div class="card-header"><i class="bi bi-tag me-1"></i> Origem dos produtos</div>
              <div class="card-body small">
                <p class="mb-2">Tudo o que sai daqui chega lá com a origem <b>Orcim</b>. A origem <b>Setor de compras</b> fica para o que o sistema de T.I. cadastra por conta própria.</p>
                <p class="mb-0 text-muted">Junto vai o detalhe de como chegou: estoque da ORCIM, estoque do local, compra direta no local, compra pela ORCIM ou cadastro direto no inventário.</p>
              </div>
            </div>
            <div class="card panel-card">
              <div class="card-header d-flex align-items-center"><i class="bi bi-terminal me-1"></i> Teste rápido
                <button class="btn btn-sm btn-link ms-auto p-0" id="ig-copiar-ex-ti"><i class="bi bi-clipboard"></i> Copiar</button></div>
              <div class="card-body">
                <pre class="integ-pre mb-2">${esc(exemploTi)}</pre>
                <div class="form-text">Troque <code>SUA_CHAVE</code> pela chave desta aba. Cada resposta vem em páginas de 500 (<code>&amp;pagina=2</code>...) e diz se tem mais.</div>
              </div>
            </div>
          </div>
        </div>
      </div>`;
    } else {
    el.innerHTML = `
      <div style="max-width:1060px">
        ${abasHtml}
        <div class="card panel-card mb-3">
          <div class="card-body">
            <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
              <span class="small text-muted">Endereço da integração</span>
              <code class="integ-url" id="ig-url">${esc(base)}</code>
              <button class="btn btn-sm btn-outline-secondary" id="ig-copiar-url" title="Copiar o endereço"><i class="bi bi-clipboard"></i> Copiar</button>
            </div>
            <div class="small text-muted">Cada SGO tem a sua chave e manda no cabeçalho <code>x-sge-chave</code>. A chave só aparece na hora em que é gerada:
              aqui fica guardada apenas uma impressão dela, então ninguém consegue ler a chave depois, nem pelo banco.
              Trocar a chave derruba a anterior na hora.</div>
            ${locaisCnpj()}
            ${locaisUsuario()}
          </div>
        </div>

        <div class="row g-3 mb-3">${origens.map(cartao).join('')}</div>
        ${perdidosCard()}

        <div class="row g-3">
          <div class="col-lg-6">
            <div class="card panel-card h-100">
              <div class="card-header"><i class="bi bi-sliders me-1"></i> Regras dos pedidos do SGO</div>
              <div class="card-body">
                <label class="form-label small mb-1">Nota mínima da avaliação</label>
                <div class="d-flex align-items-center gap-2 mb-1">
                  <select class="form-select form-select-sm" id="ig-nota" style="max-width:90px">
                    ${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === config.notaMinima ? 'selected' : ''}>${n}</option>`).join('')}
                  </select>
                  <span class="small">estrelas ou mais encerram o chamado</span>
                </div>
                <div class="form-text mb-3">Abaixo disso (com comentário obrigatório) o chamado volta a ser atendido e o técnico é avisado.</div>
                <label class="form-label small mb-1">Prioridade do SGO vira qual urgência aqui</label>
                <table class="table table-sm align-middle mb-3 integ-prio">
                  <tbody>${PRIO_SGO.map(([k, nome, dica]) => `
                    <tr><th><b>${nome}</b><br><small class="text-muted">${dica}</small></th>
                      <td><select class="form-select form-select-sm" data-prio="${k}">${opUrg(config.prioridades[k])}</select></td></tr>`).join('')}
                  </tbody>
                </table>
                <button class="btn btn-primary btn-sm" id="ig-salvar"><i class="bi bi-check2"></i> Salvar regras</button>
              </div>
            </div>
          </div>
          <div class="col-lg-6">
            <div class="card panel-card mb-3">
              <div class="card-header"><i class="bi bi-signpost-split me-1"></i> O que o SGO vê em cada pedido</div>
              <div class="card-body p-0">
                <table class="table table-sm mb-0 info-table">
                  <tbody>${SITUACOES.map(([s, d]) => `<tr><th><code>${s}</code></th><td>${d}</td></tr>`).join('')}</tbody>
                </table>
              </div>
            </div>
            <div class="card panel-card mb-3">
              <div class="card-header"><i class="bi bi-diagram-3 me-1"></i> O que o SGO pode chamar</div>
              <div class="card-body p-0">
                <table class="table table-sm mb-0 info-table">
                  <tbody>${CHAMADAS.map(([c, d]) => `<tr><th><code>${esc(c)}</code></th><td>${d}</td></tr>`).join('')}</tbody>
                </table>
              </div>
            </div>
            <div class="card panel-card">
              <div class="card-header d-flex align-items-center"><i class="bi bi-terminal me-1"></i> Teste rápido
                <button class="btn btn-sm btn-link ms-auto p-0" id="ig-copiar-ex"><i class="bi bi-clipboard"></i> Copiar</button></div>
              <div class="card-body">
                <pre class="integ-pre mb-2">${esc(exemplo)}</pre>
                <div class="form-text">Troque <code>SUA_CHAVE</code> e o CNPJ (de um local cadastrado em Localizações). Mandar de novo o mesmo <code>idExterno</code> não cria outro chamado: volta o mesmo número.</div>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    }
    el.querySelector('#ig-copiar-url')?.addEventListener('click', () => copiar(base));
    el.querySelector('#ig-copiar-ex')?.addEventListener('click', () => copiar(exemplo));
    el.querySelector('#ig-copiar-ex-ti')?.addEventListener('click', () => copiar(exemploTi));
    el.querySelector('#ig-copiar-url-ti')?.addEventListener('click', () => copiar(baseTi));
    el.querySelectorAll('.integ-origem').forEach((card) => {
      const o = card.dataset.origem === 'ti' ? dados.ti : origens.find((x) => x.origem === card.dataset.origem);
      card.querySelectorAll('[data-acao]').forEach((b) => { b.onclick = () => acoes[b.dataset.acao](o, b); });
    });
    if (el.querySelector('#ig-salvar')) el.querySelector('#ig-salvar').onclick = async (ev) => {
      const b = ev.currentTarget;
      const prioridades = {};
      el.querySelectorAll('[data-prio]').forEach((s) => { prioridades[s.dataset.prio] = Number(s.value); });
      b.disabled = true;
      try {
        await API.request('PUT', '/integracao/config', { notaMinima: Number(el.querySelector('#ig-nota').value), prioridades });
        toast('Regras salvas', 'success');
      } catch (e) { showError(e); } finally { b.disabled = false; }
    };
  }

  // modal simples (o confirmDialog só tem texto)
  function abrirModal(titulo, corpo, rodape) {
    const m = document.createElement('div');
    m.className = 'modal fade';
    m.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title">${esc(titulo)}</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">${corpo}</div>
      <div class="modal-footer">${rodape}</div></div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m, { backdrop: 'static' });
    m.addEventListener('hidden.bs.modal', () => m.remove());
    modal.show();
    return { m, fechar: () => modal.hide() };
  }

  async function recarregar() {
    if (await carregar()) desenhar();
  }

  function mostrarChave(o, chave) {
    const { m } = abrirModal(`Chave do ${o.nome}`, `
      <div class="alert alert-warning small py-2"><i class="bi bi-eye me-1"></i> Ela aparece <b>só agora</b>. Fechou, não dá para ver de novo (aí é gerar outra).</div>
      <div class="integ-chave mb-2"><code id="ig-chave">${esc(chave)}</code></div>
      <button class="btn btn-outline-secondary btn-sm mb-3" id="ig-copiar-chave"><i class="bi bi-clipboard"></i> Copiar a chave</button>
      <ul class="small text-muted mb-0 ps-3">
        ${o.origem === 'ti'
          ? `<li>Cole no Painel Beija-Flor, em Configurações, no cartão Integração com a Orcim, junto com o endereço <code>${esc(location.origin)}</code>.</li>`
          : `<li>Cole no SGO, no lugar da chave da integração com a TI, junto com o endereço <code>${esc(base)}</code>.</li>`}
        <li>Mande o endereço e a chave em mensagens separadas. Não cole a chave em grupo nem em e-mail aberto.</li>
        <li>Vazou? Gere outra aqui: a anterior para de funcionar na hora.</li>
      </ul>`, '<button type="button" class="btn btn-primary" data-bs-dismiss="modal">Já guardei</button>');
    m.querySelector('#ig-copiar-chave').onclick = () => copiar(chave);
  }

  const acoes = {
    async gerar(o, b) {
      if (o.ativa) {
        const ok = await confirmDialog({
          title: `Trocar a chave do ${o.nome}?`,
          body: o.origem === 'ti'
            ? '<p class="mb-0">A chave atual <b>para de funcionar agora</b>. O sistema de T.I. para de ler o inventário até alguém colar a chave nova lá.</p>'
            : '<p class="mb-0">A chave atual <b>para de funcionar agora</b>. O SGO fica sem mandar pedidos até alguém colar a chave nova lá.</p>',
          confirmText: 'Trocar a chave', danger: true,
        });
        if (!ok) return;
      }
      b.disabled = true;
      try {
        const r = await API.post(`/integracao/${o.origem}/chave`, {});
        await recarregar();
        mostrarChave(o, r.chave);
      } catch (e) { showError(e); b.disabled = false; }
    },
    colar(o) {
      const { m, fechar } = abrirModal(`Colar a chave do ${o.nome}`, `
        <p class="small mb-2">Use quando a chave foi criada do lado do ${o.origem === 'ti' ? 'sistema de T.I.' : 'SGO'} e você só precisa cadastrá-la aqui.</p>
        <input class="form-control font-monospace" id="ig-colada" autocomplete="off" spellcheck="false" placeholder="cole a chave aqui">
        <div class="form-text">De 24 a 200 caracteres, sem espaços. Uma chave diferente para cada sistema.${o.ativa ? ' <b>A chave atual deixa de valer.</b>' : ''}</div>
        <div class="text-danger small mt-1" id="ig-colada-erro"></div>`,
        '<button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button><button type="button" class="btn btn-primary" id="ig-colada-ok">Guardar a chave</button>');
      const inp = m.querySelector('#ig-colada');
      const erroEl = m.querySelector('#ig-colada-erro');
      m.addEventListener('shown.bs.modal', () => inp.focus());
      m.querySelector('#ig-colada-ok').onclick = async (ev) => {
        const chave = inp.value.trim();
        if (chave.length < 24 || chave.length > 200 || /\s/.test(chave)) { erroEl.textContent = 'A chave precisa ter de 24 a 200 caracteres, sem espaços.'; return; }
        ev.currentTarget.disabled = true;
        try {
          await API.post(`/integracao/${o.origem}/chave`, { chave });
          fechar();
          toast(`Chave do ${o.nome} guardada`, 'success');
          await recarregar();
        } catch (e) { erroEl.textContent = e.message; ev.currentTarget.disabled = false; }
      };
    },
    async aviso(o) {
      const a = o.aviso || {};
      const { m, fechar } = abrirModal(`Aviso na hora · ${o.nome}`, `
        <p class="small mb-2">Opcional. Sem isto, o SGO busca os avisos a cada 2 minutos. Com o endereço, a Central também manda cada aviso
          para o SGO assim que ele acontece (POST com <code>{ evento, notificacao }</code>), com a chave do SGO no cabeçalho <code>x-central-chave</code>.</p>
        <label class="form-label small mb-1">Endereço do SGO que recebe os avisos</label>
        <input class="form-control form-control-sm mb-2" id="ig-av-url" placeholder="https://sgo.exemplo.com.br/api/avisos-ti" value="${esc(a.url || '')}">
        <label class="form-label small mb-1">Chave do SGO ${a.comChave ? '<span class="text-muted">(já tem uma; deixe vazio para manter)</span>' : ''}</label>
        <input class="form-control form-control-sm" id="ig-av-chave" autocomplete="off" placeholder="a chave que o SGO passar">
        <div class="small text-danger mt-2" id="ig-av-erro"></div>`,
      `${a.url ? '<button class="btn btn-outline-danger btn-sm me-auto" id="ig-av-desligar">Desligar</button><button class="btn btn-outline-secondary btn-sm" id="ig-av-teste">Mandar um teste</button>' : ''}
        <button class="btn btn-primary btn-sm" id="ig-av-ok">Salvar</button>`);
      const erroEl = m.querySelector('#ig-av-erro');
      m.querySelector('#ig-av-ok').onclick = async (ev) => {
        ev.currentTarget.disabled = true;
        try {
          await API.request('PUT', `/integracao/${o.origem}/aviso`, { url: m.querySelector('#ig-av-url').value.trim(), chave: m.querySelector('#ig-av-chave').value.trim() });
          fechar(); toast('Aviso na hora salvo', 'success'); await recarregar();
        } catch (e) { erroEl.textContent = e.message; ev.currentTarget.disabled = false; }
      };
      m.querySelector('#ig-av-teste')?.addEventListener('click', async (ev) => {
        ev.currentTarget.disabled = true;
        try { const r = await API.post(`/integracao/${o.origem}/aviso/teste`, {}); if (r.ok) toast('O SGO recebeu o teste', 'success'); else erroEl.textContent = r.erro || 'O SGO não recebeu.'; } catch (e) { erroEl.textContent = e.message; }
        ev.currentTarget.disabled = false;
      });
      m.querySelector('#ig-av-desligar')?.addEventListener('click', async () => {
        try { await API.del(`/integracao/${o.origem}/aviso`); fechar(); toast('Aviso na hora desligado', 'success'); await recarregar(); } catch (e) { erroEl.textContent = e.message; }
      });
    },
    async desligar(o) {
      const ok = await confirmDialog({
        title: `Desligar o ${o.nome}?`,
        body: o.origem === 'ti'
          ? '<p class="mb-0">A chave para de funcionar e o sistema de T.I. não consegue mais ler o inventário nem as compras. O que ele já leu continua lá. Para religar, gere ou cole uma chave.</p>'
          : '<p class="mb-0">A chave para de funcionar e o SGO não consegue mais mandar nem consultar pedidos. Os chamados que já chegaram continuam aqui. Para religar, gere ou cole uma chave.</p>',
        confirmText: 'Desligar', danger: true,
      });
      if (!ok) return;
      try {
        await API.del(`/integracao/${o.origem}/chave`);
        toast(`${o.nome} desligado`, 'success');
        await recarregar();
      } catch (e) { showError(e); }
    },
  };

  await recarregar();
};
