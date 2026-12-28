// ---------------------------------------------------------------
// Consulta Operacional (09/12/2026): o que o posto confere antes de chamar a TI. Grupo próprio no menu, para todos.
//   Views.consultaInternet — Teste de internet: mede a internet deste aparelho (TesteInternet) e grava cada teste com
//     a data, o local e quem fez; embaixo, o histórico (a equipe vê tudo, o gestor a empresa, o usuário os seus locais).
//   Views.consultaSefaz — SEFAZ MG (nota fiscal): está no ar? A situação oficial da NF-e de MG no Portal Nacional
//     e se o servidor da NFC-e (nota do caixa) e o da NF-e da SEFAZ MG respondem, lidos pela Central a cada 5 minutos,
//     com as últimas 24 horas e os links oficiais. Nada de dado da empresa ou de pessoa sai daqui.
// ---------------------------------------------------------------

const soHora = (s) => (s ? new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—');

Views.consultaInternet = async function consultaInternet(el) {
  const user = API.user || {};
  const equipe = Roles.isStaff(user);
  // (09/12/2026) a equipe da ORCIM (Mestre, Moderador, Técnico) corrige e exclui testes
  const orcim = ['admin', 'moderator', 'technician'].includes(user.role);
  el.innerHTML = esqueleto('tela');
  // locsTeste: onde a pessoa pode dizer que está (todos os locais da empresa); locs: os do filtro do histórico (os que ela vê)
  let locsTeste = [];
  try { locsTeste = await API.get('/locations?active=true'); } catch { /* sem locais */ }
  const perm = Roles.locaisPermitidos(user);
  const locs = perm ? locsTeste.filter((l) => perm.includes(String(l.id))) : locsTeste;
  const variasEmpresas = new Set(locsTeste.map((l) => String(l.entity_id))).size > 1;
  const nomeLoc = (l) => (variasEmpresas && l.entity_name ? `${l.name} · ${l.entity_name}` : l.name);
  // (09/12/2026) a pessoa escolhe onde está para testar; o padrão é sempre o local do cadastro.
  //   O usuário do tipo Local (o do posto) não troca: fica no posto dele.
  const doLocal = Roles.ehUsuarioDoLocal(user);
  const escolhido = locsTeste.some((l) => String(l.id) === String(user.location_id)) ? String(user.location_id) : (equipe ? '' : String((locsTeste[0] || {}).id || ''));
  const umSo = doLocal || (!equipe && locsTeste.length <= 1);
  const locFixo = doLocal ? (locsTeste.find((l) => String(l.id) === String(user.location_id)) || { id: user.location_id, name: user.location_name }) : locsTeste[0];

  el.innerHTML = `
    <div class="ci-grid">
      <div class="card panel-card ci-teste"><div class="card-body">
        <h5 class="ci-tit"><i class="bi bi-speedometer2"></i> Testar agora</h5>
        <div class="ci-local">
          ${umSo ? `<span class="ci-local-fixo"><i class="bi bi-geo-alt-fill"></i> ${locFixo ? esc(nomeLoc(locFixo)) : 'Sem local no cadastro'}</span>${doLocal ? '<small class="ci-local-nota">o local do seu cadastro</small>' : ''}`
            : `<label class="form-label small mb-1" for="ci-local">Onde você está?</label>
               <select class="form-select form-select-sm" id="ci-local">
                 ${equipe ? '<option value="">Escritório da ORCIM ou outro lugar</option>' : ''}
                 ${locsTeste.map((l) => `<option value="${l.id}" ${String(l.id) === escolhido ? 'selected' : ''}>${esc(nomeLoc(l))}${String(l.id) === String(user.location_id) ? ' (seu cadastro)' : ''}</option>`).join('')}
               </select>`}
        </div>
        ${TesteInternet.corpoHtml()}
        <div class="ci-botoes">${TesteInternet.botoesHtml({ lote: true })}</div>
        ${TesteInternet.notaHtml()}
      </div></div>
      <div class="card panel-card ci-hist"><div class="card-body">
        <div class="ci-hist-topo">
          <div><h5 class="ci-tit mb-0"><i class="bi bi-clock-history"></i> Testes feitos</h5>
          <small class="ci-hist-nota"><i class="bi bi-eye-slash"></i> O IP da internet só é visto pela equipe da ORCIM, nunca pelo pessoal da empresa.</small></div>
          ${locs.length > 1 ? `<select class="form-select form-select-sm" id="ci-f-loc" aria-label="Filtrar por local">
              <option value="">${perm || !equipe ? 'Todos os seus locais' : 'Todos os locais'}</option>
              ${locs.map((l) => `<option value="${l.id}">${esc(nomeLoc(l))}</option>`).join('')}
            </select>` : ''}
        </div>
        <div class="seg ci-quem" role="group" aria-label="Quem fez o teste">${[['', 'Todos'], ['pessoa', 'Feitos por alguém'], ['auto', 'Automáticos']].map(([k, n]) => `<button type="button" data-quem="${k}" class="${k ? '' : 'active'}" aria-pressed="${!k}">${n}</button>`).join('')}</div>
        <div id="ci-rede"></div>
        <div class="ci-resumo" id="ci-resumo"></div>
        <div id="ci-lista">${esqueleto('mini')}</div>
      </div></div>
    </div>`;

  const selLocal = el.querySelector('#ci-local');
  const localDoTeste = () => (selLocal ? selLocal.value : String((locFixo || {}).id || user.location_id || '')) || null;
  // voltou à tela: o padrão é de novo o local do cadastro (a escolha não fica lembrada)

  const media = (rows, k) => (rows.length ? rows.reduce((s, r) => s + Number(r[k] || 0), 0) / rows.length : 0);
  // (09/12/2026) quantos foram no computador/notebook e no celular, e no cabo, no Wi-Fi ou sem saber
  const conta = (rows) => {
    const n = (f) => rows.filter(f).length;
    const partes = [[n((r) => r.aparelho === 'pc'), 'no PC'], [n((r) => r.aparelho === 'notebook'), 'no notebook'], [n((r) => r.aparelho === 'celular'), 'no celular'],
      [n((r) => !['pc', 'notebook', 'celular'].includes(r.aparelho)), 'no computador (PC ou notebook)']].filter((p) => p[0]).map((p) => `<b>${p[0]}</b> ${p[1]}`);
    const lig = [[n((r) => r.conexao === 'cabo'), 'no cabo'], [n((r) => r.conexao === 'wifi'), 'no Wi-Fi'], [n((r) => !r.conexao), 'sem saber a conexão']].filter((p) => p[0]).map((p) => `<b>${p[0]}</b> ${p[1]}`);
    return `${partes.join(', ')} · ${lig.join(', ')}`;
  };
  const diaCurto = (d) => new Date(d).toLocaleDateString('pt-BR');
  const diaHora = (d) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  // (09/12/2026) a rede conhecida do posto: o local filtrado ou o único local da pessoa. A TI vê o IP e confirma ou esquece.
  const localDaRede = () => { const fl = el.querySelector('#ci-f-loc'); if (fl && fl.value) return fl.value; if (doLocal && locFixo) return String(locFixo.id || ''); return perm && perm.length === 1 ? perm[0] : ''; };
  async function pintarRede() {
    const box = el.querySelector('#ci-rede');
    const locId = localDaRede();
    if (!locId) { box.innerHTML = ''; return; }
    let d;
    try { d = await API.get(`/consulta/rede?location_id=${encodeURIComponent(locId)}`); } catch { box.innerHTML = ''; return; }
    const nomeL = (locs.find((l) => String(l.id) === String(locId)) || locFixo || {}).name || 'do posto';
    box.innerHTML = `<div class="ci-rede-box">
      <div class="ci-rede-tit"><i class="bi bi-router"></i> Rede conhecida de ${esc(nomeL)}</div>
      ${d.redes.length ? d.redes.map((r) => `<div class="ci-rede-li">
          <div class="ci-rede-txt"><b>${esc(r.provedor || 'Operadora não identificada')}</b>${d.equipe && r.ip ? ` <small class="text-muted">IP ${esc(r.ip)}${r.asn ? ` · AS${r.asn}` : ''}</small>` : ''}
            <small class="d-block text-muted">${r.confirmado_ti ? `<i class="bi bi-patch-check-fill ci-rede-conf"></i> confirmada pela TI${r.confirmado_por_nome ? ` (${esc(r.confirmado_por_nome)})` : ''}` : 'aprendida no primeiro teste'} · desde ${diaCurto(r.primeiro_visto)} · vista por último ${diaHora(r.ultimo_visto)} · ${r.testes} ${Number(r.testes) === 1 ? 'teste' : 'testes'}</small></div>
          ${d.equipe ? `<div class="ci-rede-acoes">${r.confirmado_ti ? '' : `<button type="button" class="btn btn-sm btn-outline-success" data-rede-ok="${r.id}"><i class="bi bi-check2"></i> Confirmar</button>`}<button type="button" class="btn btn-sm btn-outline-danger" data-rede-x="${r.id}"><i class="bi bi-x-lg"></i> Esquecer</button></div>` : ''}
        </div>`).join('')
      : '<small class="text-muted d-block">Ainda sem rede registrada. O primeiro teste que alguém deste local fizer nesta tela, no Wi-Fi ou no cabo, registra a rede; os próximos, e os automáticos, comparam com ela.</small>'}
    </div>`;
    box.querySelectorAll('[data-rede-ok]').forEach((b) => b.addEventListener('click', async () => {
      try { await API.post(`/consulta/rede/${b.dataset.redeOk}/confirmar`, {}); toast('Rede do posto confirmada.', 'success'); pintarRede(); } catch (e) { toast(e.message || 'Não deu para confirmar.', 'danger'); }
    }));
    box.querySelectorAll('[data-rede-x]').forEach((b) => b.addEventListener('click', async () => {
      const sim = await confirmDialog({ title: 'Esquecer a rede do posto?', body: 'O próximo teste de quem é do posto, no Wi-Fi ou no cabo, registra a rede de novo. Use quando o posto trocou de internet ou quando a rede registrada está errada.', confirmText: 'Esquecer', danger: true });
      if (!sim) return;
      try { await API.del(`/consulta/rede/${b.dataset.redeX}`); toast('Rede esquecida: o próximo teste do posto registra de novo.', 'success'); pintarRede(); } catch (e) { toast(e.message || 'Não deu para esquecer.', 'danger'); }
    }));
  }

  const POR_VEZ = 50; let mostrar = POR_VEZ; // a lista cresce com os automáticos: 50 por vez
  let linhas = []; // as linhas mostradas (para o lápis da ORCIM achar o teste)
  async function carregarLista() {
    pintarRede();
    const fl = el.querySelector('#ci-f-loc');
    const qs = fl && fl.value ? `?location_id=${encodeURIComponent(fl.value)}` : ''; const quem = (el.querySelector('[data-quem].active') || { dataset: {} }).dataset.quem || '';
    let unicos = []; let lotes = [];
    try {
      [unicos, lotes] = await Promise.all([API.get(`/consulta/internet${qs}${quem ? `${qs ? '&' : '?'}quem=${quem}` : ''}`), quem === 'auto' ? [] : API.get(`/consulta/internet/lotes${qs}`).catch(() => [])]);
    } catch (e) {
      el.querySelector('#ci-lista').innerHTML = `<div class="text-danger small">${esc(e.message || 'Não deu para carregar o histórico.')}</div>`; return;
    }
    // (09/12/2026) o teste de 15 minutos entra como uma linha só (a média das rodadas); as rodadas abrem no acordeão
    const doLote = (lt) => ({
      ...lt, tipo: 'lote', down_mbps: lt.down_media, up_mbps: lt.up_media, ping_ms: lt.ping_media,
      nivel: lt.rodadas_ok ? TesteInternet.nivelDe({ down: Number(lt.down_media), up: Number(lt.up_media), ping: Number(lt.ping_media) }) : 'ruim',
    });
    const rows = [...unicos.map((r) => ({ ...r, tipo: 'unico' })), ...lotes.map(doLote)].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    // a média só com os testes que valem (na rede do posto); o de 15 minutos conta como um (a média dele)
    const naSemana = rows.filter((r) => Date.now() - new Date(r.created_at).getTime() < 7 * 86400000 && !(r.tipo === 'lote' && (!r.rodadas_ok || r.status === 'rodando')));
    const semana = naSemana.filter((r) => !r.desconsiderado);
    const fora = naSemana.length - semana.length;
    el.querySelector('#ci-resumo').innerHTML = semana.length || fora
      ? `<span><b>${semana.length}</b> ${semana.length === 1 ? 'teste válido' : 'testes válidos'} nos últimos 7 dias${fora ? ` (${fora} fora da média: dados móveis ou sem ser na rede do local)` : ''}</span>
         ${semana.length ? `<span class="ci-resumo-cont">${conta(semana)}</span>` : ''}
         <span>média: <b>${TesteInternet.num(media(semana, 'down_mbps'))}</b> Mbps de download, <b>${TesteInternet.num(media(semana, 'up_mbps'))}</b> de upload, <b>${Math.round(media(semana, 'ping_ms'))}</b> ms de resposta</span>`
      : '';
    linhas = rows;
    const variosLocais = new Set(rows.map((r) => String(r.location_id || ''))).size > 1;
    const ncol = 7 + (variosLocais ? 1 : 0);
    const comoRot = { detectado: 'detectado', informado: 'informado', corrigido: 'corrigido' };
    const chave = (r) => `${r.tipo === 'lote' ? 'l' : 't'}${r.id}`;
    const N = TesteInternet.num;
    // automático de uma pessoa que a rede não confirmou: a velocidade vale para ver, mas não entra na média do local
    const semConferir = (r) => r.desconsiderado && r.origem === 'auto' && r.conexao !== 'movel' && r.rede_resultado !== 'diferente';
    const linha = (r) => {
      const lote = r.tipo === 'lote';
      const semDado = lote && !r.rodadas_ok;
      const [rot, cor] = lote && r.status === 'rodando' ? ['Em andamento', 'tg-blue'] : r.desconsiderado && !semConferir(r) ? ['Desconsiderado', 'tg-gray'] : semDado ? ['Sem internet', 'tg-red'] : (TesteInternet.NIVEL[r.nivel] || ['—', 'tg-gray']);
      const cx = TesteInternet.CONEXAO[r.conexao]; const rd = TesteInternet.REDE[r.rede_resultado]; const ap = TesteInternet.APARELHO[r.aparelho] || TesteInternet.APARELHO.computador;
      const tit = semConferir(r) ? 'title="Não dá para saber se foi na rede do local: fica fora da média"' : r.desconsiderado ? `title="${r.conexao === 'movel' ? 'Feito nos dados móveis (4G/5G)' : 'Feito fora da rede conhecida do posto'}: não vale para a internet do posto e fica fora da média"` : '';
      const total = lote ? r.rodadas_ok + r.falhas : 0;
      return `<tr class="${r.desconsiderado && !semConferir(r) ? 'ci-descons' : ''} ${lote ? 'ci-lote' : ''}" data-chave="${chave(r)}" ${tit}>
          <td class="text-nowrap" data-rot="Quando">${new Date(r.created_at).toLocaleDateString('pt-BR')}<small class="d-block text-muted">${soHora(r.created_at)}</small>${lote ? '<span class="tg tg-blue ci-lote-tag" title="Teste de 15 minutos: várias rodadas curtas"><i class="bi bi-hourglass-split"></i> 15 min</span>' : ''}</td>
          ${variosLocais ? `<td data-rot="Local">${r.location_name ? esc(r.location_name) : '<span class="text-muted">—</span>'}${variasEmpresas && r.entity_name ? `<small class="d-block text-muted">${esc(r.entity_name)}</small>` : ''}</td>` : ''}
          <td data-rot="Quem">${esc(r.user_name || (r.de_pessoa ? 'Uma pessoa do local' : '—'))}${r.origem === 'auto' ? '<small class="d-block text-muted">automático, ao entrar</small>' : r.origem === 'chamado' ? '<small class="d-block text-muted">no Abrir chamado</small>' : r.origem === 'orcim' ? `<small class="d-block text-muted"><i class="bi bi-broadcast"></i> pedido pela TI${r.pedido_por_nome ? ` (${esc(r.pedido_por_nome)})` : ''}</small>` : ''}</td>
          <td class="text-nowrap" data-rot="Aparelho"><span class="ci-ap" title="${esc(ap[2])}"><i class="bi ${ap[0]}"></i> ${ap[1]}</span></td>
          <td data-rot="Conexão e rede">${cx ? `<span class="ci-con ci-con-${r.conexao}"><i class="bi ${cx[0]}"></i> ${cx[2]}</span> <small class="text-muted">${comoRot[r.conexao_como] || 'informado'}</small>` : r.conexao_como === 'nao_sei' ? '<span class="ci-con ci-con-nao-sei"><i class="bi bi-question-circle"></i> Não sabe</span>' : '<span class="text-muted">—</span>'}
            ${rd ? `<span class="ci-rede ci-rede-${rd[3]}"><i class="bi ${rd[0]}"></i> ${rd[1]}</span>${r.provedor ? `<small class="ci-rede-prov text-muted" title="${esc(r.provedor)}">${esc(r.provedor)}</small>` : ''}` : ''}</td>
          <td class="text-end text-nowrap" data-rot="Velocidade (Mbps)">${semDado ? '<span class="text-muted">—</span>' : `<span title="download (receber)${lote ? ', média' : ''}"><i class="bi bi-arrow-down"></i> <b>${N(Number(r.down_mbps))}</b></span><small class="d-block text-muted" title="upload (enviar)${lote ? ', média' : ''}"><i class="bi bi-arrow-up"></i> ${N(Number(r.up_mbps))}</small>${lote ? `<small class="d-block text-muted" title="download: o menor e o maior das rodadas">${N(Number(r.down_min))} a ${N(Number(r.down_max))}</small>` : ''}`}</td>
          <td class="text-end text-nowrap" data-rot="Resposta (ms)">${semDado ? '—' : r.ping_ms}${lote && !semDado ? `<small class="d-block text-muted" title="a maior resposta das rodadas">máx ${r.ping_max}</small>` : ''}</td>
          <td data-rot="Resultado"><span class="tg ${cor}">${rot}</span>${semConferir(r) ? '<small class="d-block text-muted">fora da média</small>' : ''}${orcim ? `<button type="button" class="btn btn-link btn-sm ci-editar" data-editar="${chave(r)}" title="Corrigir ou excluir este teste (equipe da ORCIM)" aria-label="Corrigir ou excluir este teste"><i class="bi bi-pencil"></i></button>` : ''}
            ${lote && r.falhas ? `<small class="d-block text-danger">${r.falhas} sem internet</small>${r.falhas >= 2 && r.rodadas_ok ? '<small class="d-block text-danger">instável</small>' : ''}` : ''}
            ${lote && r.status === 'interrompido' ? '<small class="d-block text-muted">parou antes do fim</small>' : ''}
            ${lote ? `<button type="button" class="btn btn-link btn-sm ci-lote-abrir" data-lote="${r.id}" aria-expanded="false"><i class="bi bi-chevron-down"></i> ${total} ${total === 1 ? 'rodada' : 'rodadas'}</button>` : ''}
            ${r.editado_em ? `<small class="d-block text-muted" title="${esc(`corrigido por ${r.editado_por_nome || 'ORCIM'} em ${diaHora(r.editado_em)}`)}">corrigido</small>` : ''}</td></tr>`;
    };
    el.querySelector('#ci-lista').innerHTML = rows.length ? `
      <div class="table-responsive"><table class="table table-sm align-middle mb-0 ci-tab ${variosLocais ? 'ci-tab-loc' : ''}">
        <thead><tr><th>Quando</th>${variosLocais ? '<th>Local</th>' : ''}<th>Quem</th><th class="ci-th-ap">Aparelho</th><th>Conexão e rede</th><th class="text-end">Velocidade<small class="d-block">Mbps</small></th><th class="text-end">Resposta<small class="d-block">ms</small></th><th>Resultado</th></tr></thead>
        <tbody>${rows.slice(0, mostrar).map(linha).join('')}</tbody>
      </table></div>
      ${rows.length > mostrar ? `<div class="ds-mais"><button type="button" class="btn btn-sm btn-outline-secondary" id="ci-mais">Mostrar mais ${Math.min(POR_VEZ, rows.length - mostrar)}</button><small>${mostrar} de ${rows.length} testes</small></div>` : ''}`
      : `<div class="ci-vazio"><i class="bi bi-speedometer2"></i><span>${quem === 'auto' ? 'Nenhum teste automático ainda. Cada conta faz um sozinha ao entrar no sistema.' : 'Nenhum teste ainda. Faça o primeiro ao lado: fica gravado aqui com a data e o local.'}</span></div>`;
    const mais = el.querySelector('#ci-mais');
    if (mais) mais.addEventListener('click', async () => { const de = mostrar; mostrar += POR_VEZ; mais.disabled = true; await carregarLista(); const p = el.querySelectorAll('#ci-lista tr[data-chave]')[de]; if (p) { p.tabIndex = -1; p.focus({ preventScroll: true }); } });
    el.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); editarTeste(linhas.find((x) => chave(x) === b.dataset.editar)); }));
    // o acordeão: a linha do teste de 15 minutos abre e mostra as rodadas
    const abrirFechar = async (id) => {
      const tr = el.querySelector(`tr[data-chave="l${id}"]`); if (!tr) return;
      const bt = tr.querySelector('.ci-lote-abrir');
      const aberto = tr.nextElementSibling && tr.nextElementSibling.classList.contains('ci-lote-filhos');
      if (aberto) { tr.nextElementSibling.remove(); bt.setAttribute('aria-expanded', 'false'); tr.classList.remove('aberta'); return; }
      bt.setAttribute('aria-expanded', 'true'); tr.classList.add('aberta');
      const filho = document.createElement('tr');
      filho.className = 'ci-lote-filhos';
      filho.innerHTML = `<td colspan="${ncol}"><div class="ci-rodadas"><span class="text-muted small">Carregando as rodadas...</span></div></td>`;
      tr.after(filho);
      try {
        const d = await API.get(`/consulta/internet/lote/${id}`);
        filho.querySelector('.ci-rodadas').innerHTML = d.rodadas.length ? `<table class="ci-rod-tab">
          <thead><tr><th>#</th><th>Hora</th><th class="text-end">Download</th><th class="text-end">Upload</th><th class="text-end">Resposta</th><th></th></tr></thead>
          <tbody>${d.rodadas.map((x, k) => `<tr class="${x.falhou ? 'falhou' : ''}"><td>${k + 1}</td><td>${new Date(x.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
            ${x.falhou ? `<td colspan="3" class="text-end text-danger">sem internet nesta rodada</td><td><i class="bi bi-wifi-off text-danger"></i></td>`
              : `<td class="text-end"><b>${N(Number(x.down_mbps))}</b> Mbps</td><td class="text-end">${N(Number(x.up_mbps))} Mbps</td><td class="text-end">${x.ping_ms} ms</td><td><span class="tg ${(TesteInternet.NIVEL[TesteInternet.nivelDe({ down: Number(x.down_mbps), up: Number(x.up_mbps), ping: Number(x.ping_ms) })] || ['', 'tg-gray'])[1]}">${(TesteInternet.NIVEL[TesteInternet.nivelDe({ down: Number(x.down_mbps), up: Number(x.up_mbps), ping: Number(x.ping_ms) })] || ['—'])[0]}</span></td>`}</tr>`).join('')}</tbody></table>`
          : '<span class="text-muted small">Nenhuma rodada gravada.</span>';
      } catch (e) { filho.querySelector('.ci-rodadas').innerHTML = `<span class="text-danger small">${esc(e.message || 'Não deu para abrir as rodadas.')}</span>`; }
    };
    el.querySelectorAll('.ci-lote-abrir').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); abrirFechar(b.dataset.lote); }));
    el.querySelectorAll('tr.ci-lote').forEach((tr) => tr.addEventListener('click', () => abrirFechar(tr.dataset.chave.slice(1))));
  }

  // (09/12/2026) a equipe da ORCIM corrige a conexão e o aparelho de um teste, ou exclui o teste
  function editarTeste(r) {
    if (!r) return;
    document.getElementById('ci-ed-modal')?.remove();
    const conAtual = r.conexao || (r.conexao_como === 'nao_sei' ? 'nao_sei' : '');
    const apAtual = TesteInternet.APARELHO[r.aparelho] ? r.aparelho : 'computador';
    const op = (nome, v, ic, rot, atual) => `<label class="ti-con-op"><input type="radio" name="${nome}" value="${v}" ${atual === v ? 'checked' : ''}><i class="bi ${ic}"></i><span>${rot}</span></label>`;
    const m = document.createElement('div');
    m.className = 'modal fade'; m.id = 'ci-ed-modal'; m.tabIndex = -1; m.setAttribute('aria-labelledby', 'ci-ed-tit');
    m.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header"><h5 class="modal-title" id="ci-ed-tit"><i class="bi bi-pencil"></i> Corrigir o teste</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div>
      <div class="modal-body">
        <p class="small text-muted mb-3">${esc(r.user_name || '—')} · ${r.location_name ? esc(r.location_name) : 'sem local'} · ${diaHora(r.created_at)} · ${TesteInternet.num(Number(r.down_mbps))} Mbps</p>
        <div class="mb-3"><div class="form-label small fw-semibold">Conexão</div>
          <div class="ti-con-ops ci-ed-ops" role="radiogroup" aria-label="Conexão">${op('ci-ed-con', 'wifi', 'bi-wifi', 'Wi-Fi', conAtual)}${op('ci-ed-con', 'cabo', 'bi-ethernet', 'Cabo', conAtual)}${op('ci-ed-con', 'movel', 'bi-reception-4', 'Dados móveis', conAtual)}${op('ci-ed-con', 'nao_sei', 'bi-question-circle', 'Não sei', conAtual)}</div>
          <small class="text-muted">Nos dados móveis o teste não conta (fica desconsiderado).</small></div>
        <div><div class="form-label small fw-semibold">Aparelho</div>
          <div class="ti-con-ops ci-ed-ops" role="radiogroup" aria-label="Aparelho">${op('ci-ed-ap', 'pc', 'bi-pc-display', 'PC', apAtual)}${op('ci-ed-ap', 'notebook', 'bi-laptop', 'Notebook', apAtual)}${op('ci-ed-ap', 'celular', 'bi-phone', 'Celular', apAtual)}${op('ci-ed-ap', 'computador', 'bi-display', 'Não sei', apAtual)}</div></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-danger me-auto" id="ci-ed-excluir"><i class="bi bi-trash"></i> Excluir o teste</button>
        <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="button" class="btn btn-primary" id="ci-ed-salvar"><i class="bi bi-check2"></i> Salvar</button>
      </div></div></div>`;
    document.body.appendChild(m);
    const modal = new bootstrap.Modal(m);
    m.addEventListener('hidden.bs.modal', () => m.remove());
    m.querySelector('#ci-ed-salvar').addEventListener('click', async () => {
      const con = (m.querySelector('input[name="ci-ed-con"]:checked') || {}).value;
      const ap = (m.querySelector('input[name="ci-ed-ap"]:checked') || {}).value;
      const body = {}; if (con) body.conexao = con; if (ap) body.aparelho = ap;
      try { await API.patch(r.tipo === 'lote' ? `/consulta/internet/lote/${r.id}` : `/consulta/internet/${r.id}`, body); modal.hide(); toast('Teste corrigido.', 'success'); carregarLista(); } catch (e) { toast(e.message || 'Não deu para salvar.', 'danger'); }
    });
    m.querySelector('#ci-ed-excluir').addEventListener('click', async () => {
      modal.hide();
      const sim = await confirmDialog({ title: r.tipo === 'lote' ? 'Excluir este teste de 15 minutos?' : 'Excluir este teste?', body: `O teste ${r.tipo === 'lote' ? 'de 15 minutos (com todas as rodadas) ' : ''}de ${esc(r.user_name || '—')} em ${diaHora(r.created_at)} sai do histórico de vez. Não dá para desfazer.`, confirmText: 'Excluir', danger: true });
      if (!sim) return;
      try { await API.del(r.tipo === 'lote' ? `/consulta/internet/lote/${r.id}` : `/consulta/internet/${r.id}`); toast('Teste excluído.', 'success'); carregarLista(); } catch (e) { toast(e.message || 'Não deu para excluir.', 'danger'); }
    });
    modal.show();
  }
  el.querySelector('#ci-f-loc')?.addEventListener('change', () => { mostrar = POR_VEZ; carregarLista(); });

  el.querySelectorAll('[data-quem]').forEach((b) => b.addEventListener('click', () => { el.querySelectorAll('[data-quem]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); mostrar = POR_VEZ; carregarLista(); }));
  // o automático terminou com esta tela aberta: entra na lista
  const chegouAuto = () => { if (document.body.contains(el.querySelector('#ci-lista'))) carregarLista(); else document.removeEventListener('teste:automatico', chegouAuto); };
  document.addEventListener('teste:automatico', chegouAuto);
  const ctl = TesteInternet.ligar(el.querySelector('.ci-teste'), { localDoTeste, origem: 'menu', aoGravar: carregarLista });
  // saiu da tela no meio do teste: para
  const sair = () => { if (!location.hash.startsWith('#/consulta/internet')) { ctl.cancelar(); window.removeEventListener('hashchange', sair); } };
  window.addEventListener('hashchange', sair);
  carregarLista();
};

// (14/12/2026) Quem está online — só a equipe da ORCIM: quem está com o sistema aberto agora e um botão para testar a
//   internet do navegador da pessoa (ela vê um aviso no canto enquanto testa). O resultado chega aqui e vai para o
//   histórico do Teste de internet como "pedido pela TI".
Views.consultaOnline = async function consultaOnline(el) {
  const user = API.user || {};
  if (!['admin', 'moderator', 'technician'].includes(user.role)) { el.innerHTML = emptyState('Só a equipe da ORCIM vê esta tela', '', 'ic-equipe'); return; }
  const ROT = { admin: 'ORCIM', moderator: 'ORCIM · Moderador', technician: 'ORCIM · Técnico' };
  const papel = (p) => ROT[p.role] || (p.conta_setor ? 'Setor' : Roles.ehUsuarioDoLocal({ ...p, location_id: p.location_name ? 1 : null }) ? 'Local' : (p.role === 'admin_local' || Number(p.client_level) >= 2) ? 'Gestor' : 'Usuário');
  const desde = (d) => { const m = Math.max(0, Math.round((Date.now() - new Date(d)) / 60000)); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h ${m % 60} min`; };
  const N = TesteInternet.num;
  el.innerHTML = `<div class="card panel-card ci-hist"><div class="card-body">
      <div class="ci-hist-topo"><h6 class="mb-0"><i class="bi bi-broadcast"></i> Com o sistema aberto agora <span class="tg tg-gray" id="on-n">…</span></h6>
        <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="on-atualizar"><i class="bi bi-arrow-clockwise"></i> Atualizar</button></div>
      <p class="small text-muted mt-2 mb-2">O teste roda no navegador da pessoa (mede a internet daquele navegador, não do PC inteiro) e só funciona com o sistema aberto. Ela vê um aviso no canto enquanto testa. Com a aba escondida, o resultado pode sair mais baixo.</p>
      <div id="on-lista">${esqueleto('mini')}</div>
    </div></div>`;
  let pessoas = [];
  const resultado = (p) => {
    const pd = p.pedido;
    if (!pd) return '<span class="text-muted">—</span>';
    if (pd.status === 'enviado') return '<span class="text-muted"><span class="spinner-border spinner-border-sm"></span> pedido enviado…</span>';
    if (pd.status === 'rodando') return '<span class="text-info"><span class="spinner-border spinner-border-sm"></span> testando…</span>';
    if (pd.status === 'falhou') return `<span class="text-danger" title="${esc(pd.erro || '')}"><i class="bi bi-wifi-off"></i> não deu certo</span>`;
    if (pd.status === 'sem_resposta') return '<span class="text-muted" title="O navegador da pessoa não respondeu em 3 minutos (fechou a aba, ficou sem internet ou está com uma versão antiga da página)"><i class="bi bi-hourglass-bottom"></i> sem resposta</span>';
    const r = pd.resultado || {};
    const [rot, cor] = r.desconsiderado ? ['Desconsiderado', 'tg-gray'] : (TesteInternet.NIVEL[r.nivel] || ['—', 'tg-gray']);
    return `<span class="tg ${cor}">${esc(rot)}</span> <span class="text-nowrap">↓ <b>${N(r.down_mbps)}</b> · ↑ <b>${N(r.up_mbps)}</b> Mbps · ${r.ping_ms} ms</span>${r.desconsiderado ? `<small class="d-block text-muted">${r.conexao === 'movel' ? 'nos dados móveis' : 'fora da rede do posto'}</small>` : ''}`;
  };
  const pintar = () => {
    el.querySelector('#on-n').textContent = String(pessoas.length);
    const box = el.querySelector('#on-lista');
    if (!pessoas.length) { box.innerHTML = emptyState('Ninguém com o sistema aberto agora', '', 'bi-broadcast'); return; }
    box.innerHTML = `<div class="table-responsive"><table class="table table-sm align-middle mb-0 ci-tab">
      <thead><tr><th>Pessoa</th><th>Empresa e local</th><th>Desde</th><th>Aparelho</th><th>Resultado do teste</th><th></th></tr></thead>
      <tbody>${pessoas.map((p) => {
        const ap = TesteInternet.APARELHO[p.aparelho]; const cx = TesteInternet.CONEXAO[p.conexao];
        const ocupado = p.pedido && ['enviado', 'rodando'].includes(p.pedido.status);
        return `<tr data-id="${p.id}">
          <td data-rot="Pessoa"><b>${esc(p.name)}</b>${p.eu ? ' <small class="text-muted">(você)</small>' : ''}<small class="d-block text-muted">${esc(papel(p))}</small></td>
          <td data-rot="Empresa e local">${esc(p.entity_name || (ROT[p.role] ? 'ORCIM' : '—'))}${p.location_name ? `<small class="d-block text-muted">${esc(p.location_name)}</small>` : ''}</td>
          <td class="text-nowrap" data-rot="Desde">${desde(p.desde)}<small class="d-block text-muted">${p.abas > 1 ? `${p.abas} abas · ` : ''}${p.visivel ? 'na tela' : 'aba escondida'}</small></td>
          <td class="text-nowrap" data-rot="Aparelho">${ap ? `<i class="bi ${ap[0]}"></i> ${ap[1]}` : '<span class="text-muted">—</span>'}${cx ? `<small class="d-block text-muted"><i class="bi ${cx[0]}"></i> ${cx[2]}</small>` : ''}</td>
          <td data-rot="Resultado">${resultado(p)}</td>
          <td class="text-end"><button type="button" class="btn btn-sm btn-outline-primary text-nowrap" data-testar="${p.id}" ${ocupado ? 'disabled' : ''}><i class="bi bi-speedometer2"></i> Testar internet</button></td>
        </tr>`; }).join('')}</tbody></table></div>`;
    box.querySelectorAll('[data-testar]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const pd = await API.post(`/consulta/online/${b.dataset.testar}/testar`, {});
        const p = pessoas.find((x) => String(x.id) === b.dataset.testar); if (p) p.pedido = pd;
        pintar();
      } catch (e) { showError(e); b.disabled = false; }
    }));
  };
  const carregar = async () => {
    try { pessoas = (await API.get('/consulta/online')).pessoas || []; pintar(); } catch (e) { el.querySelector('#on-lista').innerHTML = emptyState('Não foi possível carregar', e.message, 'bi-exclamation-triangle'); }
  };
  el.querySelector('#on-atualizar').addEventListener('click', carregar);
  // o andamento do teste chega pelo socket; a lista se atualiza sozinha a cada 20 s
  const andamento = (ev) => {
    if (!document.body.contains(el.querySelector('#on-lista'))) { document.removeEventListener('teste:andamento', andamento); return; }
    const pd = ev.detail; const p = pessoas.find((x) => String(x.id) === String(pd.alvo));
    if (p) { p.pedido = pd; pintar(); }
  };
  document.addEventListener('teste:andamento', andamento);
  const timer = setInterval(() => { if (!document.body.contains(el.querySelector('#on-lista'))) { clearInterval(timer); return; } if (!document.hidden) carregar(); }, 20000);
  carregar();
  setTimeout(carregar, 2500); // a conexão desta aba termina logo depois: aí ela também aparece na lista
};

Views.consultaSefaz = async function consultaSefaz(el) {
  el.innerHTML = '<div class="text-muted p-3"><span class="spinner-border spinner-border-sm"></span> Consultando a SEFAZ MG...</div>';
  const EST = {
    ok: ['ok', 'bi-check-circle-fill'],
    instavel: ['instavel', 'bi-exclamation-triangle-fill'],
    fora: ['fora', 'bi-x-octagon-fill'],
    sem_dados: ['neutro', 'bi-hourglass-split'],
    sem_leitura: ['neutro', 'bi-question-circle-fill'],
  };
  const rotulo = (a, servidor) => ({
    ok: servidor ? 'Respondendo' : 'Funcionando', instavel: 'Instável', fora: 'Fora do ar', sem_dados: 'Ainda sem leitura', sem_leitura: 'Não consegui ler o portal',
  }[a.estado] || '—');
  const COR_PORTAL = { verde: ['ok', 'Funcionando'], amarela: ['instavel', 'Falhou agora há pouco'], vermelha: ['fora', 'Fora do ar'], '': ['neutro', 'Não informado'] };

  // as últimas 24 horas: uma barrinha por leitura (verde, amarela, vermelha)
  const faixa = (a) => {
    const l = a.linha || [];
    if (!l.length) return '';
    const cls = { ok: 's-ok', lento: 's-lento', falha: 's-falha', sem_leitura: 's-sem' };
    const tit = { ok: 'ok', lento: 'lento ou instável', falha: 'falhou', sem_leitura: 'sem leitura' };
    return `<div class="cs-faixa" role="img" aria-label="Últimas 24 horas: ${a.leituras_24h} leituras, ${a.falhas_24h} falhas">
        ${l.map((p) => `<span class="${cls[p.s] || 's-sem'}" title="${soHora(p.em)}: ${tit[p.s] || p.s}${p.ms != null ? ` (${p.ms} ms)` : ''}"></span>`).join('')}
      </div>
      <div class="cs-faixa-leg"><span>${l.length > 1 ? `desde ${soHora(l[0].em)}` : ''}</span><span>${a.falhas_24h ? `<b>${a.falhas_24h}</b> ${a.falhas_24h === 1 ? 'falha' : 'falhas'} em 24 h` : 'sem falhas nas últimas 24 h'}</span><span>agora</span></div>`;
  };
  const cartao = (a, { titulo, sub, icone, servidor }) => {
    const [cls, ic] = EST[a.estado] || EST.sem_dados;
    const u = a.ultima;
    const detalhe = !u ? 'Aguardando a primeira leitura.'
      : servidor ? `${u.situacao === 'falha' ? esc((u.detalhe && u.detalhe.resposta) || 'não respondeu') : `respondeu em ${u.ms} ms`} · verificado às ${soHora(u.em)}`
        : u.situacao === 'sem_leitura' ? `O portal nacional não abriu (às ${soHora(u.em)}). Isso não quer dizer que a SEFAZ está fora.${Roles.isStaff(API.user || {}) && u.detalhe && u.detalhe.erro ? `<small class="d-block mt-1">Motivo (só a equipe da ORCIM vê): ${esc(u.detalhe.erro)}</small>` : ''}`
          : `conferido pelo Portal Nacional${u.detalhe && u.detalhe.verificado_portal ? ` às ${esc(u.detalhe.verificado_portal.split(' ')[1] || u.detalhe.verificado_portal)}` : ''} · lido às ${soHora(u.em)}`;
    return `<div class="cs-card cs-${cls}">
      <div class="cs-card-topo">
        <span class="cs-ico"><i class="bi ${icone}"></i></span>
        <div class="cs-card-txt"><div class="cs-rot">${titulo}</div><small>${sub}</small></div>
        <span class="cs-est"><i class="bi ${ic}"></i> ${rotulo(a, servidor)}</span>
      </div>
      <div class="cs-det">${detalhe}${a.estado === 'instavel' && a.falhas_hora ? ` · <b>${a.falhas_hora}</b> ${a.falhas_hora === 1 ? 'falha' : 'falhas'} na última hora` : ''}</div>
      ${faixa(a)}
    </div>`;
  };
  const servicos = (lista, titulo) => (lista && lista.length ? `<div class="cs-serv"><div class="cs-serv-tit">${titulo}</div>
      ${lista.map((s) => { const [c, t] = COR_PORTAL[s.cor] || COR_PORTAL['']; return `<div class="cs-serv-li"><span class="cs-bola cs-${c}" aria-hidden="true"></span><span>${esc(s.nome)}</span><small class="cs-${c}-txt">${t}</small></div>`; }).join('')}
    </div>` : '');

  let dados = null;
  function pintar() {
    const A = dados.alvos;
    const lista = [A.nfce_mg, A.portal_nfe_mg, A.nfe_mg];
    const algumFora = lista.some((a) => a.estado === 'fora');
    const algumInst = lista.some((a) => a.estado === 'instavel');
    const tudoOk = lista.every((a) => a.estado === 'ok');
    const [bcls, bic, btxt] = algumFora ? ['fora', 'bi-x-octagon-fill', 'SEFAZ MG com problema: a nota fiscal pode não sair agora.']
      : algumInst ? ['instavel', 'bi-exclamation-triangle-fill', 'SEFAZ MG instável: a nota pode demorar ou falhar de vez em quando.']
        : tudoOk ? ['ok', 'bi-check-circle-fill', 'SEFAZ MG funcionando: a nota fiscal deve sair normalmente.']
          : ['neutro', 'bi-hourglass-split', 'Ainda sem todas as leituras. Clique em Verificar agora.'];
    const det = (A.portal_nfe_mg.ultima && A.portal_nfe_mg.ultima.detalhe) || {};
    el.innerHTML = `
      <div class="cs-banner cs-${bcls}">
        <i class="bi ${bic}"></i>
        <div><b>${btxt}</b>
          <small>${algumFora || algumInst
            ? 'Não adianta reiniciar o caixa: a nota sai quando a SEFAZ voltar ou pela contingência do sistema do caixa. Se o caixa travar, abra um chamado em <b>Nota fiscal / certificado</b>.'
            : 'Se a nota não sai e aqui está tudo verde, o problema deve ser no caixa ou na internet do local: faça o <a href="#/consulta/internet">Teste de internet</a> ou <a href="#/new">abra um chamado</a>.'}</small></div>
        <button type="button" class="btn btn-sm btn-outline-primary" id="cs-agora"><i class="bi bi-arrow-repeat"></i> Verificar agora</button>
      </div>
      <div class="cs-cards">
        ${cartao(A.nfce_mg, { titulo: 'NFC-e: nota do caixa', sub: 'servidor da SEFAZ MG que recebe a nota do PDV (modelo 65)', icone: 'bi-receipt', servidor: true })}
        ${cartao(A.portal_nfe_mg, { titulo: 'NF-e: nota fiscal eletrônica', sub: 'situação oficial de MG no Portal Nacional da NF-e (modelo 55)', icone: 'bi-file-earmark-text', servidor: false })}
        ${cartao(A.nfe_mg, { titulo: 'Servidor da NF-e de MG', sub: 'o servidor da SEFAZ MG que recebe a NF-e', icone: 'bi-hdd-network', servidor: true })}
      </div>
      <div class="cs-baixo">
        <div class="card panel-card"><div class="card-body">
          <h6 class="cs-h"><i class="bi bi-list-check"></i> NF-e em MG, serviço por serviço <small>(Portal Nacional)</small></h6>
          ${det.mg ? `<div class="cs-servs">${servicos(det.mg, 'Minas Gerais')}${servicos(det.svc, 'Contingência (SVC-AN)')}</div>`
            : '<div class="text-muted small">Sem a lista agora: o portal nacional não abriu na última leitura.</div>'}
          <div class="cs-mini">A contingência SVC-AN é o servidor reserva que a NF-e de MG usa quando a SEFAZ MG está fora. A Central verifica sozinha a cada ${dados.intervalo_min || 5} minutos.</div>
        </div></div>
        <div class="card panel-card"><div class="card-body">
          <h6 class="cs-h"><i class="bi bi-box-arrow-up-right"></i> Sites oficiais</h6>
          <ul class="cs-links">
            <li><a href="https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx" target="_blank" rel="noopener noreferrer">Portal Nacional da NF-e: disponibilidade</a><small>a tabela de todos os estados</small></li>
            <li><a href="https://portalsped.fazenda.mg.gov.br/spedmg/nfce/" target="_blank" rel="noopener noreferrer">SEFAZ MG: portal da NFC-e</a><small>avisos e informações da nota do caixa</small></li>
            <li><a href="https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml" target="_blank" rel="noopener noreferrer">SEFAZ MG: consultar uma NFC-e</a><small>pela chave de acesso ou pelo QR Code do cupom</small></li>
            <li><a href="https://www.fazenda.mg.gov.br/" target="_blank" rel="noopener noreferrer">Secretaria da Fazenda de MG</a><small>o site da SEFAZ MG</small></li>
          </ul>
          <details class="cs-como"><summary><i class="bi bi-shield-check"></i> Como esta consulta funciona (e a LGPD)</summary>
            <ul>
              <li>Só fontes oficiais: o Portal Nacional da NF-e (Receita Federal) e os servidores da SEFAZ MG. Nenhum site de terceiros.</li>
              <li>Não manda nada: nem CNPJ, nem certificado, nem nota, nem dado de pessoa. A Central só lê a página pública de disponibilidade e vê se o servidor da SEFAZ MG atende. Sem dados pessoais, não entra na LGPD.</li>
              <li>A NFC-e não tem painel oficial de disponibilidade. O servidor dela só aceita o pedido completo com o certificado digital da empresa: sem ele, a Central vê se o servidor está no ar, mas não testa a emissão da nota.</li>
              <li>Os links abrem o site oficial numa aba nova, sem dizer de onde você veio.</li>
            </ul>
          </details>
        </div></div>
      </div>`;
    el.querySelector('#cs-agora').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Verificando...';
      try {
        dados = await API.post('/consulta/sefaz/verificar', {});
        if (dados.recente) toast('Acabou de ser verificado (há menos de 1 minuto).', 'info');
        pintar();
      } catch (err) { toast(err.message || 'Não deu para verificar agora.', 'danger'); b.disabled = false; b.innerHTML = '<i class="bi bi-arrow-repeat"></i> Verificar agora'; }
    });
  }

  try { dados = await API.get('/consulta/sefaz'); } catch (e) {
    el.innerHTML = `<div class="alert alert-warning">${esc(e.message || 'Não deu para consultar agora.')}</div>`; return;
  }
  pintar();
  // tela aberta: atualiza a cada minuto (a Central lê a SEFAZ a cada 5 min)
  if (Views.consultaSefaz._timer) clearInterval(Views.consultaSefaz._timer);
  Views.consultaSefaz._timer = setInterval(async () => {
    if (location.hash !== '#/consulta/sefaz') { clearInterval(Views.consultaSefaz._timer); Views.consultaSefaz._timer = null; return; }
    if (document.hidden || el.querySelector('#cs-agora')?.disabled) return;
    try { dados = await API.get('/consulta/sefaz'); pintar(); } catch { /* tenta no próximo */ }
  }, 60000);
};
