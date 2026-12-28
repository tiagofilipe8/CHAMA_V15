// ---------------------------------------------------------------
// Views.inventory — Orcim Inventário
// ---------------------------------------------------------------

// INV_TYPES, INV_STATUS, INV_ICONES, invEstado e Item.titulo ficam em /js/item.js (usados em todas as telas)
const INV_COM_ACESSO = ['COMPUTER', 'NOTEBOOK']; // AnyDesk e acesso mestre
const invMoeda = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const invVeSegredos = () => Roles.can(API.user || {}, 'inventory.secrets'); // senhas
const invVePreco = () => Roles.can(API.user || {}, 'values.view'); // (23/12/2026) preço e orçamento: só o Administrador Mestre
window.invMoeda = invMoeda;

// <img> nao envia Authorization — usa ?token= na URL
function invPhotoUrl(assetId, photoId) {
  const t = API.token ? `?token=${encodeURIComponent(API.token)}` : '';
  return `/api/inventory/assets/${assetId}/photos/${photoId}/file${t}`;
}

// padrao (só no item novo): { entity_id, location_id, status, pessoa: { uid, nome } } — já vem com o local ou a pessoa escolhidos
async function openAssetModal(asset, cb, padrao = {}) {
  const user = API.user || {};
  const ents = await API.get('/entities').catch(()=>[]);
  const isEdit = asset != null && asset !== '';
  let a = null;
  if (isEdit) {
    const id = (asset && typeof asset === 'object') ? asset.id : asset;
    try { a = await API.get('/inventory/assets/' + id); } catch {}
    if (!a && asset && typeof asset === 'object') a = asset;
    if (!a) { toast('Não foi possível carregar o ativo', 'danger'); return; }
  }
  const m = document.createElement('div'); m.className='modal fade';
  const up = (v) => (v==null?'':String(v));
  m.innerHTML = `<div class="modal-dialog modal-lg"><div class="modal-content">
    <div class="modal-header"><h6>${isEdit?'Editar item':'Novo item'}</h6><button class="btn-close" data-bs-dismiss="modal"></button></div>
    <div class="modal-body">
      ${isEdit ? '' : CatalogoAbas.caixa('a-cat')}
      <div class="row">
        <div class="col-md-8 mb-2"><label class="form-label small">Nome *</label><input class="form-control inv-upper" id="a-name" value="${esc(up(a?.name).toUpperCase())}"></div>
        <div class="col-md-4 mb-2"><label class="form-label small">Categoria *</label><select class="form-select" id="a-type">${InvCat.opcoes(a?.type)}</select></div>
      </div>
      <!-- as duas etiquetas: qualquer uma acha o item (no SGO o gerente digita a que estiver no equipamento) -->
      <div class="row" id="a-etq-row">
        <div class="col-md-4 mb-2"><label class="form-label small" for="a-tag"><i class="bi bi-upc"></i> Etiqueta da ORCIM</label>
          <div class="input-group"><input class="form-control inv-upper inv-etq" id="a-tag" maxlength="60" autocomplete="off" value="${esc(up(a?.asset_tag).toUpperCase())}">${Leitor.botao('#a-tag')}</div></div>
        <div class="col-md-4 mb-2"><label class="form-label small" for="a-tag-emp"><i class="bi bi-tag-fill"></i> Etiqueta da <span id="a-tag-emp-nome">empresa</span></label>
          <input class="form-control inv-upper inv-etq" id="a-tag-emp" maxlength="60" autocomplete="off" value="${esc(up(a?.etiqueta_empresa).toUpperCase())}"></div>
        <div class="col-md-4 mb-2 inv-etq-dica"><small class="text-muted">Preencha as que estiverem coladas no equipamento. Sempre em maiúsculas; qualquer uma das duas acha o item.</small></div>
      </div>
      <div class="row" id="a-fab-row">
        <div class="col-md-4 mb-2"><label class="form-label small">Fabricante</label><input class="form-control inv-upper" id="a-man" value="${esc(up(a?.manufacturer).toUpperCase())}"></div>
        <div class="col-md-4 mb-2"><label class="form-label small">Modelo</label><input class="form-control inv-upper" id="a-model" value="${esc(up(a?.model).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" id="a-serial-col"><label class="form-label small">Nº de série</label><input class="form-control inv-upper" id="a-serial" value="${esc(up(a?.serial_number).toUpperCase())}"></div>
      </div>
      <div class="row" id="a-estado-row">
        <div class="col-md-3 mb-2"><label class="form-label small">Estado</label><select class="form-select" id="a-status">${Object.entries(INV_STATUS).map(([k,v])=>`<option value="${k}" ${(a?.status||padrao.status||'OPERATING')===k?'selected':''}>${v}</option>`).join('')}</select></div>
        <div class="col-md-4 mb-2"><label class="form-label small">Empresa *</label><select class="form-select" id="a-entity">${ents.filter(e=>e.active).map(e=>`<option value="${e.id}" ${String(a ? a.entity_id : padrao.entity_id)===String(e.id)?'selected':''}>${esc(e.name)}</option>`).join('')}</select></div>
        <div class="col-md-5 mb-2"><label class="form-label small" for="a-loc">Local</label><select class="form-select" id="a-loc"><option value="">Sem local</option></select></div>
        <div class="col-md-4 mb-2"><label class="form-label small" for="a-dono">Com quem fica <span class="text-muted">(opcional)</span></label><select class="form-select" id="a-dono"><option value="">Com o local</option></select></div>
        <div class="col-md-4 mb-2 d-none" id="a-dono-nome-col"><label class="form-label small" for="a-dono-nome" id="a-dono-nome-rot">Nome da pessoa</label><input class="form-control" id="a-dono-nome" maxlength="120" autocomplete="off" list="a-dono-lista" value="${esc(a?.dono_nome || '')}"><datalist id="a-dono-lista"></datalist></div>
        <div class="col-md-4 mb-2 d-none" id="a-dono-tel-col"><label class="form-label small" for="a-dono-tel">Telefone <span class="text-muted">(opcional)</span></label><input class="form-control" id="a-dono-tel" maxlength="40" placeholder="(31) 99999-9999" value="${esc(a?.dono_telefone || '')}"></div>
        <div class="col-12 form-text text-warning-emphasis mt-0 mb-2 d-none" id="a-onde-trava"><i class="bi bi-lock" aria-hidden="true"></i> Só a equipe da ORCIM transfere este item para outro local ou pessoa.</div>
      </div>
      ${isEdit && a.controle === 'quantidade' && Number(a.quantity) > 1 ? `<div class="inv-sep d-none" id="a-sep">
        <label class="inv-sep-tit" for="a-sep-n"><i class="bi bi-layers-half" aria-hidden="true"></i> Esta pilha tem ${Number(a.quantity)} unidades. Quantas mudam?</label>
        <div class="inv-sep-linha"><input class="form-control" id="a-sep-n" type="number" min="1" max="${Number(a.quantity)}" step="1" value="${Number(a.quantity)}" inputmode="numeric">
          <span class="inv-sep-de">de ${Number(a.quantity)}</span><span class="inv-sep-dica" id="a-sep-dica" aria-live="polite"></span></div>
      </div>` : ''}
      <!-- (15/12/2026) como é contado, a quantidade e o preço na mesma linha -->
      <div class="row">
        <div class="col-md-5 mb-2"><span class="form-label small d-block" id="a-controle-tit">Como é contado</span>
          <input type="hidden" id="a-controle" value="${a?.controle === 'quantidade' ? 'quantidade' : 'unidade'}">
          <div class="seg inv-controle" role="group" aria-labelledby="a-controle-tit">
            <button type="button" data-controle="unidade"><i class="bi bi-upc" aria-hidden="true"></i> Por unidade</button>
            <button type="button" data-controle="quantidade"><i class="bi bi-stack" aria-hidden="true"></i> Por quantidade</button>
          </div>
          <div class="form-text mt-1" id="a-controle-dica"></div></div>
        <div class="col-md-3 col-6 mb-2 ${a?.controle === 'quantidade' ? '' : 'd-none'}" id="a-qtd-box"><label class="form-label small" for="a-qtd">Quantidade</label>
          <input class="form-control" id="a-qtd" type="number" min="0" step="1" inputmode="numeric" value="${a?.quantity ?? 1}"></div>
        ${invVePreco() ? `<div class="col-md-4 col-6 mb-2"><label class="form-label small" for="a-price">Preço (R$) <span class="text-muted" id="a-price-un">${a?.controle === 'quantidade' ? 'por unidade' : ''}</span> <i class="bi bi-lock" title="Só gestores, técnicos e o admin mestre veem"></i></label>
          <input class="form-control" id="a-price" type="number" min="0" step="0.01" value="${a?.price ?? ''}" placeholder="0,00"></div>` : ''}
      </div>
      <div class="inv-acesso ${INV_COM_ACESSO.includes(a?.type || 'COMPUTER') ? '' : 'd-none'}" id="a-acesso">
        <div class="inv-acesso-tit"><i class="bi bi-pc-display"></i> Acesso remoto (computador e notebook)</div>
        <div class="row">
          <div class="col-md-4 mb-2"><label class="form-label small">AnyDesk (ID)</label><input class="form-control" id="a-anydesk" value="${esc(up(a?.anydesk_id))}" placeholder="123 456 789"></div>
          ${invVeSegredos() ? `<div class="col-md-4 mb-2"><label class="form-label small">Senha do AnyDesk <i class="ic-equipe" title="Só a equipe vê"></i></label>
            <input class="form-control" id="a-anydesk-pw" type="password" autocomplete="new-password" placeholder="${a?.tem_senha_anydesk ? '•••••• (em branco = manter)' : ''}"></div>` : ''}
        </div>
        ${invVeSegredos() ? `<div class="row">
          <div class="col-md-4 mb-2"><label class="form-label small">Acesso mestre ORCIM: usuário <i class="ic-equipe" title="Só a equipe vê"></i></label>
            <input class="form-control" id="a-master-user" autocomplete="off" placeholder="${a?.tem_acesso_mestre ? '•••••• (em branco = manter)' : ''}"></div>
          <div class="col-md-4 mb-2"><label class="form-label small">Acesso mestre ORCIM: senha <i class="ic-equipe" title="Só a equipe vê"></i></label>
            <input class="form-control" id="a-master-pw" type="password" autocomplete="new-password" placeholder="${a?.tem_acesso_mestre ? '•••••• (em branco = manter)' : ''}"></div>
          ${isEdit && (a?.tem_senha_anydesk || a?.tem_acesso_mestre) ? `<div class="col-md-4 mb-2 d-flex align-items-end"><div class="form-check"><input class="form-check-input" type="checkbox" id="a-apagar-senhas"><label class="form-check-label small" for="a-apagar-senhas">Apagar as senhas guardadas</label></div></div>` : ''}
        </div>
        <div class="form-text mt-0 mb-2"><i class="bi bi-shield-lock"></i> As senhas ficam criptografadas. Só gestores, técnicos e o admin mestre veem, e quem vê fica registrado no histórico.</div>` : ''}
      </div>
      <div class="inv-mais" id="a-mais">
        <button type="button" class="inv-mais-bt d-none" id="a-mais-bt" aria-expanded="false" aria-controls="a-mais-corpo"><i class="bi bi-chevron-right" aria-hidden="true"></i> Mais detalhes <span class="inv-mais-sub">opcional · fabricante, modelo, setor</span></button>
        <div id="a-mais-corpo">
          ${isEdit && (a.purchase_date || a.fornecedor || a.nota_fiscal) ? `<div class="inv-lote-info d-none" id="a-lote-info"><i class="bi bi-receipt" aria-hidden="true"></i> Última compra registrada: ${[a.purchase_date ? String(a.purchase_date).slice(0, 10).split('-').reverse().join('/') : '', a.fornecedor ? esc(a.fornecedor) : '', a.nota_fiscal ? `NF ${esc(a.nota_fiscal)}` : ''].filter(Boolean).join(' · ')}. A compra completa de cada lote fica no Pedido.</div>` : ''}
      <div class="row">
        <div class="col-md-4 mb-2" id="a-dept-col"><label class="form-label small">Sala ou setor <span class="text-muted">(anotação)</span></label><input class="form-control inv-upper" id="a-dept" value="${esc(up(a?.department).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-lote><label class="form-label small">Data de compra</label><input class="form-control" id="a-purchase" type="date" value="${a?.purchase_date ? a.purchase_date.slice(0,10):''}"></div>
        <div class="col-md-4 mb-2" data-lote><label class="form-label small">Garantia até</label><input class="form-control" id="a-warranty" type="date" value="${a?.warranty_expiration ? a.warranty_expiration.slice(0,10):''}"></div>
      </div>
      <div class="row">
        <div class="col-md-8 mb-2" data-lote><label class="form-label small">Fornecedor</label><input class="form-control" id="a-fornecedor" maxlength="120" value="${esc(up(a?.fornecedor))}" placeholder="loja ou distribuidor"></div>
        <div class="col-md-4 mb-2" data-lote><label class="form-label small">Nota fiscal</label><input class="form-control" id="a-nota" maxlength="60" value="${esc(up(a?.nota_fiscal))}" placeholder="número da NF"></div>
      </div>
      <div class="row">
        <div class="col-12 mb-2" data-lote="desc"><label class="form-label small">Descrição</label><input class="form-control inv-upper" id="a-desc" value="${esc(up(a?.description).toUpperCase())}"></div>
      </div>
        </div>
      </div>
      <div class="row">
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER,PRINTER,NETWORK_DEVICE,UPS,MOBILE_DEVICE"><label class="form-label small">IP</label><input class="form-control inv-upper" id="a-ip" value="${esc(up(a?.ip_address).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER,PRINTER,NETWORK_DEVICE,MOBILE_DEVICE"><label class="form-label small">MAC</label><input class="form-control inv-upper" id="a-mac" value="${esc(up(a?.mac_address).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER"><label class="form-label small">Memória</label><input class="form-control inv-upper" id="a-mem" value="${esc(up(a?.memory_info).toUpperCase())}"></div>
      </div>
      <div class="row">
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER"><label class="form-label small">HD</label><input class="form-control inv-upper" id="a-hd" value="${esc(up(a?.hd_info).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER"><label class="form-label small">CPU</label><input class="form-control inv-upper" id="a-cpu" value="${esc(up(a?.cpu_info).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER,MOBILE_DEVICE"><label class="form-label small">S.O</label><input class="form-control inv-upper" id="a-os" value="${esc(up(a?.os_info).toUpperCase())}"></div>
      </div>
      <div class="row">
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK,SERVER"><label class="form-label small">Licenciamento</label><input class="form-control inv-upper" id="a-lic" value="${esc(up(a?.license_info).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-tipos="PRINTER"><label class="form-label small">Toner</label><input class="form-control inv-upper" id="a-toner" value="${esc(up(a?.toner).toUpperCase())}"></div>
        <div class="col-md-4 mb-2" data-tipos="PRINTER"><label class="form-label small">Cilindro</label><input class="form-control inv-upper" id="a-cilindro" value="${esc(up(a?.cilindro).toUpperCase())}"></div>
      </div>
      <div class="row">
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK"><label class="form-label small">Webcam</label>
          <div class="d-flex gap-4 pt-1">
            <div class="form-check">
              <input class="form-check-input" type="radio" name="a-webcam" id="a-webcam-yes" value="1" ${a?.webcam===true?'checked':''}>
              <label class="form-check-label" for="a-webcam-yes">Sim</label>
            </div>
            <div class="form-check">
              <input class="form-check-input" type="radio" name="a-webcam" id="a-webcam-no" value="0" ${a?.webcam===false?'checked':''}>
              <label class="form-check-label" for="a-webcam-no">Não</label>
            </div>
          </div>
        </div>
        <div class="col-md-4 mb-2" data-tipos="COMPUTER,NOTEBOOK"><label class="form-label small">Porta Ethernet</label>
          <div class="d-flex gap-4 pt-1">
            <div class="form-check">
              <input class="form-check-input" type="radio" name="a-eth" id="a-eth-yes" value="1" ${a?.eth_port===true?'checked':''}>
              <label class="form-check-label" for="a-eth-yes">Sim</label>
            </div>
            <div class="form-check">
              <input class="form-check-input" type="radio" name="a-eth" id="a-eth-no" value="0" ${a?.eth_port===false?'checked':''}>
              <label class="form-check-label" for="a-eth-no">Não</label>
            </div>
          </div>
        </div>
      </div>
      <div class="mb-2"><label class="form-label small">Observações</label><textarea class="form-control" id="a-notes" rows="2">${esc(up(a?.notes))}</textarea></div>
    </div>
    <div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-primary" id="a-save">Salvar</button></div>
  </div></div>`;
  document.body.appendChild(m);
  m.querySelectorAll('.inv-upper').forEach(el => {
    el.style.textTransform = 'uppercase';
    el.addEventListener('input', () => {
      const pos = el.selectionStart;
      el.value = el.value.toUpperCase();
      try { el.setSelectionRange(pos, pos); } catch {}
    });
  });
  const modal = new bootstrap.Modal(m);
  if (user.role==='client') { m.querySelector('#a-entity').value = String(user.entity_id); m.querySelector('#a-entity').disabled = true; }
  // locais (postos) da empresa escolhida
  const selLoc = m.querySelector('#a-loc');
  const carregarLocais = async () => {
    const ent = m.querySelector('#a-entity').value;
    let locs = [];
    try { locs = ent ? await API.get(`/locations?entity_id=${ent}&active=true`) : []; } catch {}
    const atual = selLoc.value || (a && String(a.entity_id) === String(ent) ? String(a.location_id || '')
      : !a && padrao.location_id && String(padrao.entity_id) === String(ent) ? String(padrao.location_id) : '');
    // o local de agora continua na lista mesmo se ela não vier: salvar não pode tirar o item de lá
    if (a && a.location_id && String(a.entity_id) === String(ent) && !locs.some((l) => String(l.id) === String(a.location_id))) locs.unshift({ id: a.location_id, name: a.location_name || 'Local de agora' });
    selLoc.innerHTML = '<option value="">Sem local</option>' + locs.map((l) => `<option value="${l.id}">${esc(l.name)}${l.city ? ` (${esc(l.city)})` : ''}</option>`).join('');
    selLoc.value = locs.some((l) => String(l.id) === atual) ? atual : '';
  };
  // Onde fica: num local e, se for o caso, com um setor ou uma pessoa de lá (28/12/2026: um não tira o outro; sem local, só com a pessoa)
  const tinhaDono = !!(a && (a.responsible_user_id || a.dono_nome));
  // transferir (de local, de pessoa, entre local e pessoa) é só da equipe da ORCIM (permissão "Transferir itens entre locais")
  const podeTransferir = Roles.can(user, 'stock.transfer');
  const travado = isEdit && !podeTransferir && !!(a.location_id || a.responsible_user_id || a.dono_nome);
  let pessoasLista = [];
  const selDono = m.querySelector('#a-dono');
  const inDonoNome = m.querySelector('#a-dono-nome');
  const OUTRA = '__nome';
  const contaEscolhida = () => pessoasLista.find((x) => String(x.id) === selDono.value) || null;
  // o nome: de quem não tem conta, ou da pessoa dentro do setor escolhido
  const pintarOnde = () => {
    const c = contaEscolhida(); const setor = !!(c && c.conta_setor); const livre = selDono.value === OUTRA;
    m.querySelector('#a-dono-nome-col').classList.toggle('d-none', !livre && !setor); m.querySelector('#a-dono-tel-col').classList.toggle('d-none', !selDono.value);
    m.querySelector('#a-dono-nome-rot').innerHTML = setor ? 'Pessoa do setor <span class="text-muted">(opcional)</span>' : 'Nome da pessoa';
    m.querySelector('#a-dono-lista').innerHTML = setor ? (c.pessoas_setor || []).map((n) => `<option value="${esc(n)}">`).join('') : '';
  };
  selDono.addEventListener('change', () => {
    // trocou de conta: o nome de antes era de outro
    if (selDono.value !== String(a?.responsible_user_id || (a?.dono_nome ? OUTRA : ''))) inDonoNome.value = ''; else inDonoNome.value = a?.dono_nome || '';
    pintarOnde();
    if (selDono.value === OUTRA) inDonoNome.focus();
    // pessoa cadastrada: sugere o telefone do cadastro
    const p = pessoasLista.find((x) => String(x.id) === selDono.value);
    const tel = m.querySelector('#a-dono-tel');
    if (p && p.phone && !tel.value.trim()) tel.value = p.phone;
  });
  if (travado) {
    m.querySelector('#a-loc').disabled = true; selDono.disabled = true; inDonoNome.disabled = true;
    m.querySelector('#a-onde-trava').classList.remove('d-none');
  }
  const carregarPessoas = async () => {
    const ent = m.querySelector('#a-entity').value;
    let pessoas = [];
    try { pessoas = ent ? await API.get(`/inventory/pessoas?entity_id=${ent}`) : []; } catch {}
    pessoasLista = pessoas;
    const novaPessoa = !a && padrao.pessoa && String(padrao.entity_id || '') === String(ent) ? padrao.pessoa : null;
    if (novaPessoa && !novaPessoa.uid && novaPessoa.nome && !inDonoNome.value) inDonoNome.value = novaPessoa.nome;
    const atual = selDono.value || (a?.responsible_user_id ? String(a.responsible_user_id) : a?.dono_nome ? OUTRA : '') || (novaPessoa ? (novaPessoa.uid ? String(novaPessoa.uid) : OUTRA) : '');
    // quem já estava com o item continua na lista, mesmo que seja de outra empresa
    if (a?.responsible_user_id && !pessoas.some((p) => String(p.id) === String(a.responsible_user_id))) pessoas.unshift({ id: a.responsible_user_id, name: a.responsible_name || `Usuário ${a.responsible_user_id}` });
    const grupo = (rot, l) => (l.length ? `<optgroup label="${rot}">${l.map((p) => `<option value="${p.id}">${esc(p.name)}${p.location_name ? ` (${esc(p.location_name)})` : ''}</option>`).join('')}</optgroup>` : '');
    selDono.innerHTML = `<option value="">Com o local</option><option value="${OUTRA}">Escrever um nome…</option>${grupo('Setores', pessoas.filter((p) => p.conta_setor))}${grupo('Pessoas', pessoas.filter((p) => !p.conta_setor))}`;
    selDono.value = [...selDono.options].some((o) => o.value === atual) ? atual : '';
    pintarOnde();
  };
  const nomeEtqEmp = () => { const s = m.querySelector('#a-entity'); const o = s.options[s.selectedIndex]; m.querySelector('#a-tag-emp-nome').textContent = o ? o.textContent : 'empresa'; };
  nomeEtqEmp();
  m.querySelector('#a-entity').addEventListener('change', nomeEtqEmp);
  m.querySelector('#a-entity').addEventListener('change', () => { selLoc.value = ''; if (selDono.value !== OUTRA) selDono.value = ''; listas = Promise.all([carregarLocais(), carregarPessoas()]); });
  let listas = Promise.all([carregarLocais(), carregarPessoas()]); // salvar espera as listas
  pintarOnde();
  // AnyDesk e acesso mestre: só para computador e notebook
  m.querySelector('#a-type').addEventListener('change', (e) => {
    m.querySelector('#a-acesso').classList.toggle('d-none', !INV_COM_ACESSO.includes(e.target.value));
    // periférico novo, sem etiqueta: sugere contar por quantidade
    if (!isEdit && INV_GRUPO[e.target.value] && INV_GRUPO[e.target.value] !== 'equipamento' && !m.querySelector('#a-tag').value.trim() && !m.querySelector('#a-tag-emp').value.trim()) { m.querySelector('#a-controle').value = 'quantidade'; m.querySelector('#a-controle').dispatchEvent(new Event('change')); }
  });
  // campos técnicos conforme a categoria (os que já têm valor continuam à vista)
  const pintarTec = () => {
    const tp = m.querySelector('#a-type').value;
    m.querySelectorAll('[data-tipos]').forEach((d) => {
      const temValor = [...d.querySelectorAll('input')].some((i) => (i.type === 'radio' ? i.checked : i.value.trim()));
      d.classList.toggle('d-none', !d.dataset.tipos.split(',').includes(tp) && !temValor);
    });
  };
  pintarTec();
  m.querySelector('#a-type').addEventListener('change', pintarTec);
  // item novo: escolher do catálogo (3 abas e as categorias) preenche o nome, a categoria e como é contado
  if (!isEdit) {
    CatalogoAbas.ligar(m.querySelector('#a-cat'), (x) => {
      m.querySelector('#a-name').value = String(x.name || '').toUpperCase();
      const tp = m.querySelector('#a-type'); tp.value = CatalogoAbas.catDe(x); tp.dispatchEvent(new Event('change'));
      const ctl = m.querySelector('#a-controle'); ctl.value = x.tipo === 'equipamento' ? 'unidade' : 'quantidade'; ctl.dispatchEvent(new Event('change'));
    });
  }
  // (15/12/2026) contado por quantidade (mouse, teclado, cabo): cadastro enxuto. Sem etiquetas e nº de série (a não ser que já
  // tenham valor); fabricante, modelo e setor ficam em "Mais detalhes", fechado (abre sozinho se algum já estiver preenchido).
  // Nota fiscal, garantia, fornecedor, data de compra e descrição saem: a pilha junta lotes diferentes e a compra de cada lote
  // fica no Pedido (só aparece a linha da última compra registrada). Por unidade: tudo à vista, como antes.
  const ctlIn = m.querySelector('#a-controle');
  const fabRow = m.querySelector('#a-fab-row'); const estadoRow = m.querySelector('#a-estado-row');
  const maisBt = m.querySelector('#a-mais-bt'); const maisCorpo = m.querySelector('#a-mais-corpo');
  const temValor = (box) => [...box.querySelectorAll('input, textarea')].some((i) => (i.type === 'radio' || i.type === 'checkbox' ? i.checked : String(i.value || '').trim()));
  let maisAberto = null;
  const pintarModo = () => {
    const q = ctlIn.value === 'quantidade';
    m.querySelectorAll('[data-controle]').forEach((b) => { const on = b.dataset.controle === ctlIn.value; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    m.querySelector('#a-controle-dica').textContent = q ? 'Sem etiqueta, contados juntos (mouse, teclado, cabo).' : 'Um cadastro por equipamento, com etiqueta (monitor, PC, impressora, nobreak).';
    m.querySelector('#a-qtd-box').classList.toggle('d-none', !q);
    const pu = m.querySelector('#a-price-un'); if (pu) pu.textContent = q ? 'por unidade' : '';
    m.querySelector('#a-etq-row').classList.toggle('d-none', q && !temValor(m.querySelector('#a-etq-row')));
    m.querySelector('#a-serial-col').classList.toggle('d-none', q && !m.querySelector('#a-serial').value.trim());
    if (q && fabRow.parentElement !== maisCorpo) maisCorpo.prepend(fabRow);
    if (!q && fabRow.parentElement === maisCorpo) estadoRow.before(fabRow);
    m.querySelectorAll('[data-lote]').forEach((c) => c.classList.toggle('d-none', q && (c.dataset.lote !== 'desc' || !temValor(c))));
    const lote = m.querySelector('#a-lote-info'); if (lote) { lote.classList.toggle('d-none', !q); if (maisCorpo.lastElementChild !== lote) maisCorpo.append(lote); }
    if (q && maisAberto === null) maisAberto = temValor(fabRow) || temValor(m.querySelector('#a-dept-col'));
    const aberto = !q || !!maisAberto;
    maisBt.classList.toggle('d-none', !q);
    maisBt.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    maisCorpo.classList.toggle('d-none', !aberto);
  };
  m.querySelectorAll('[data-controle]').forEach((b) => b.addEventListener('click', () => {
    if (ctlIn.value === b.dataset.controle) return;
    ctlIn.value = b.dataset.controle; ctlIn.dispatchEvent(new Event('change'));
  }));
  maisBt.addEventListener('click', () => { maisAberto = maisBt.getAttribute('aria-expanded') !== 'true'; pintarModo(); });
  ctlIn.addEventListener('change', pintarModo);
  pintarModo();
  // (15/12/2026) pilha (contado por quantidade): mudar o estado ou o lugar pode ser de só algumas unidades
  const pilha = isEdit && a.controle === 'quantidade';
  const NP = pilha ? Number(a.quantity) || 0 : 0;
  const sepBox = m.querySelector('#a-sep');
  const sepN = m.querySelector('#a-sep-n');
  let sepMexeu = false;
  const chaveDono = (uid, nome) => `${uid || ''}|${String(nome || '').trim().toLowerCase()}`; const donoAntes = a ? chaveDono(a.responsible_user_id, a.dono_nome) : '|';
  const donoAgora = () => { const c = contaEscolhida(); return selDono.value === OUTRA ? chaveDono(null, inDonoNome.value) : selDono.value ? chaveDono(selDono.value, c && c.conta_setor ? inDonoNome.value : '') : '|'; };
  const mudouEstadoOuLugar = () => {
    if (!pilha) return false;
    if (m.querySelector('#a-status').value !== a.status) return true;
    if (travado) return false;
    if (m.querySelector('#a-entity').value !== String(a.entity_id)) return true;
    return (!!(selLoc.value || selDono.value) && selLoc.value !== String(a.location_id || '')) || donoAgora() !== donoAntes;
  };
  const pintarSep = () => {
    if (!sepBox) return;
    const mudou = mudouEstadoOuLugar();
    sepBox.classList.toggle('d-none', !mudou);
    if (!mudou) { sepMexeu = false; return; }
    // estragou, foi para o conserto ou sumiu: costuma ser uma unidade só; mudar de lugar costuma ser a pilha toda
    const st = m.querySelector('#a-status').value;
    if (!sepMexeu) sepN.value = st !== a.status && ['BROKEN', 'REPAIR', 'LOST', 'DISPOSED'].includes(st) ? 1 : NP;
    const n = parseInt(sepN.value, 10);
    const antes = [a.location_id ? (a.location_name || 'no local') : '', tinhaDono ? `com ${Item.comQuem(a) || a.dono_nome}` : ''].filter(Boolean).join(', ');
    m.querySelector('#a-sep-dica').textContent = !(n >= 1 && n <= NP) ? `Escolha de 1 a ${NP}.`
      : n === NP ? `Todas as ${NP} mudam juntas.`
      : `Mud${n === 1 ? 'a 1' : `am ${n}`}; as outras ${NP - n} continuam ${(INV_STATUS[a.status] || a.status).toLowerCase()} · ${antes}.`;
  };
  if (pilha) {
    sepN?.addEventListener('input', () => { sepMexeu = true; pintarSep(); });
    m.querySelector('#a-status').addEventListener('change', () => { sepMexeu = false; pintarSep(); });
    ['#a-entity', '#a-loc', '#a-dono'].forEach((s) => m.querySelector(s).addEventListener('change', pintarSep));
    inDonoNome.addEventListener('input', pintarSep);
  }
  m.querySelector('#a-save').onclick = async ()=>{
    await listas;
    const val = (sel) => m.querySelector(sel).value.trim().toUpperCase() || null;
    const body = {
      name: val('#a-name'),
      asset_tag: val('#a-tag'),
      etiqueta_empresa: val('#a-tag-emp'),
      fornecedor: m.querySelector('#a-fornecedor').value.trim() || null,
      nota_fiscal: m.querySelector('#a-nota').value.trim() || null,
      type: m.querySelector('#a-type').value,
      status: m.querySelector('#a-status').value,
      manufacturer: val('#a-man'),
      model: val('#a-model'),
      serial_number: val('#a-serial'),
      entity_id: parseInt(m.querySelector('#a-entity').value,10)||null,
      location_id: selLoc.value || null,
      anydesk_id: INV_COM_ACESSO.includes(m.querySelector('#a-type').value) ? (m.querySelector('#a-anydesk').value.trim() || null) : (a?.anydesk_id ? null : undefined),
      department: val('#a-dept'),
      warranty_expiration: m.querySelector('#a-warranty').value||null,
      purchase_date: m.querySelector('#a-purchase').value||null,
      description: val('#a-desc'),
      notes: m.querySelector('#a-notes').value.trim() || null,
      ip_address: val('#a-ip'),
      mac_address: val('#a-mac'),
      memory_info: val('#a-mem'),
      hd_info: val('#a-hd'),
      cpu_info: val('#a-cpu'),
      os_info: val('#a-os'),
      license_info: val('#a-lic'),
      toner: val('#a-toner'),
      cilindro: val('#a-cilindro'),
      webcam: (() => { const el = m.querySelector('input[name="a-webcam"]:checked'); return el ? el.value === '1' : null; })(),
      eth_port: (() => { const el = m.querySelector('input[name="a-eth"]:checked'); return el ? el.value === '1' : null; })(),
    };
    body.controle = m.querySelector('#a-controle').value;
    if (body.controle === 'quantidade') {
      body.quantity = parseInt(m.querySelector('#a-qtd').value, 10);
      if (!(body.quantity >= 0)) { erroCampo(m.querySelector('#a-qtd'), 'Coloque quantas unidades há (0 se acabou).'); return; }
    }
    if (!body.name) { erroCampo(m.querySelector('#a-name'), 'Escreva o nome do item.'); return; }
    if (!body.entity_id) { erroCampo(m.querySelector('#a-entity'), 'Escolha a empresa do item.'); return; }
    // com quem: a conta (de um setor, com o nome de quem do setor está com ele, ou de uma pessoa) ou só o nome
    const conta = contaEscolhida(); const nomeDono = inDonoNome.value.trim().replace(/\s+/g, ' ');
    if (selDono.value === OUTRA && !nomeDono) { erroCampo(inDonoNome, 'Escreva o nome de quem fica com o item.'); return; }
    if (!travado && !selLoc.value && !selDono.value) { erroCampo(selLoc, 'Escolha o local onde o item fica, ou com quem ele fica.'); return; }
    body.responsible_user_id = selDono.value && selDono.value !== OUTRA ? Number(selDono.value) : null;
    body.dono_nome = selDono.value === OUTRA ? nomeDono : null;
    if (conta && conta.conta_setor) body.pessoa_setor = nomeDono || null;
    body.dono_telefone = selDono.value ? (m.querySelector('#a-dono-tel').value.trim() || null) : null;
    if (travado) {
      // sem a permissão de transferir: onde o item fica não muda por aqui
      ['location_id', 'responsible_user_id', 'dono_nome', 'pessoa_setor', 'dono_telefone', 'entity_id'].forEach((k) => delete body[k]);
    } else if (isEdit) {
      // mudou de local, ou deixou de estar com alguém: confirma. Entre pessoas: sugere nome e telefone e pede confirmação dupla.
      //   Só passar a ter quem cuide, no mesmo local, não é transferência: salva direto
      const outroLocal = !!a.location_id && String(body.location_id || '') !== String(a.location_id); const trocouDono = tinhaDono && donoAgora() !== donoAntes;
      if (outroLocal || trocouDono) {
        const locTxt = selLoc.value ? selLoc.selectedOptions[0].textContent : ''; const donoTxt = !selDono.value ? '' : selDono.value === OUTRA ? nomeDono : [conta ? conta.name : selDono.selectedOptions[0].textContent, body.pessoa_setor].filter(Boolean).join(' · ');
        const deTxt = outroLocal ? (a.location_name || 'o local') : (Item.comQuem(a) || a.dono_nome || 'a pessoa'); const paraTxt = [outroLocal || !donoTxt ? locTxt : '', donoTxt].filter(Boolean).join(', com ');
        if (!outroLocal && donoTxt) {
          const r = await Item.transferirPessoa({ nome: a.name, de: deTxt, para: donoTxt, telefone: body.dono_telefone || (conta || {}).phone || '', nomeLivre: !!body.dono_nome });
          if (!r) return;
          if (body.dono_nome) body.dono_nome = r.nome;
          body.dono_telefone = r.telefone || null;
        } else if (!await Item.confirmarTransferencia({ nome: a.name, de: deTxt, para: paraTxt })) return;
      }
    }
    const pr = m.querySelector('#a-price'); // o campo só existe para quem vê preço
    if (pr) body.price = pr.value === '' ? null : Number(pr.value);
    if (invVeSegredos()) {
      const apagar = m.querySelector('#a-apagar-senhas')?.checked;
      const pw = (sel) => { const el = m.querySelector(sel); return el && el.value !== '' ? el.value : undefined; };
      if (apagar) { body.anydesk_password = ''; body.master_user = ''; body.master_password = ''; }
      if (pw('#a-anydesk-pw') !== undefined) body.anydesk_password = pw('#a-anydesk-pw');
      if (pw('#a-master-user') !== undefined) body.master_user = pw('#a-master-user');
      if (pw('#a-master-pw') !== undefined) body.master_password = pw('#a-master-pw');
    }
    if (body.anydesk_id === undefined) delete body.anydesk_id;
    // (15/12/2026) pilha que muda de estado ou de lugar: as unidades mudam pela rota da pilha (separa, ou soma numa pilha igual)
    const pelaPilha = pilha && body.controle === 'quantidade' && mudouEstadoOuLugar();
    let unidades = NP;
    if (pelaPilha) {
      if (sepN) unidades = parseInt(sepN.value, 10);
      if (!(unidades >= 1 && unidades <= NP)) { erroCampo(sepN, `Diga quantas unidades mudam: de 1 a ${NP}.`); return; }
      if (body.quantity !== NP) { erroCampo(m.querySelector('#a-qtd'), 'Mude a quantidade ou o estado e o lugar, um de cada vez: salve um e depois o outro.'); return; }
    }
    try {
      if (pelaPilha) {
        const MOVE = ['status', 'entity_id', 'location_id', 'responsible_user_id', 'dono_nome', 'dono_telefone', 'pessoa_setor'];
        const mov = { unidades }; MOVE.forEach((k) => { if (body[k] !== undefined) mov[k] = body[k]; });
        const resto = { ...body }; MOVE.forEach((k) => delete resto[k]); delete resto.quantity;
        await API.patch('/inventory/assets/' + a.id, resto);
        const r = await API.post(`/inventory/assets/${a.id}/separar`, mov);
        toast(unidades < NP ? `${unidades} un mudaram; ficaram ${r.origem.quantity} na pilha.` : r.destino.somou ? `As ${unidades} un somaram na pilha igual.` : 'Ativo salvo', 'success');
        modal.hide(); m.addEventListener('hidden.bs.modal', () => m.remove()); if (cb) cb();
        return;
      }
      if (isEdit) await API.patch('/inventory/assets/' + a.id, body);
      else await API.post('/inventory/assets', body);
      modal.hide(); m.addEventListener('hidden.bs.modal', ()=>m.remove());
      toast('Ativo salvo','success'); if(cb) cb();
    } catch(e){ showError(e); }
  };
  modal.show();
}


Views.inventory = async function inventory(el) {
  const user = API.user || {};
  let prefs = { abertos: {} };
  try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('inv_prefs') || '{}') }; } catch { /* padrão */ }
  const salvar = () => { try { localStorage.setItem('inv_prefs', JSON.stringify(prefs)); } catch { /* sem armazenamento */ } };
  el.innerHTML = `
    ${Roles.presoAoLocal(user) ? `<div class="es-meu-local mb-2"><i class="bi bi-geo-alt-fill"></i><span>${user.location_name ? `Inventário de <b>${esc(user.location_name)}</b>. Você vê só os itens do seu local; para pedir conserto de um item, abra a ficha dele e clique em <b>Pedir manutenção</b>.` : 'Seu usuário não está ligado a um local. Peça ao gestor para escolher o local no seu cadastro.'}</span></div>` : ''}
    <div class="card panel-card mb-3">
      <div class="card-body py-2 iv-filtros ds-filtros">
        <div class="iv-busca"><i class="bi bi-search"></i><input class="form-control form-control-sm" id="inv-q" placeholder="Buscar etiqueta, nome, serial, AnyDesk..."></div>
        <select class="form-select form-select-sm ${Roles.presoAoLocal(user) ? 'd-none' : ''}" id="inv-entity"><option value="">Todas as empresas</option></select>
        <select class="form-select form-select-sm ${Roles.presoAoLocal(user) ? 'd-none' : ''}" id="inv-loc"><option value="">Todos os locais</option></select>
        <select class="form-select form-select-sm" id="inv-type">
          <option value="">Todas as categorias</option>
          ${Object.entries(INV_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
        </select>
        <select class="form-select form-select-sm" id="inv-status">
          <option value="">Todos os estados</option>
          ${Object.entries(INV_STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
        </select>
        ${Roles.can(user, 'inventory.manage') ? '<button type="button" class="btn btn-sm btn-outline-secondary iv-completar" id="inv-comp" aria-pressed="false" title="Itens que chegaram por uma entrega sem a etiqueta ou sem o modelo"><i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> Completar</button>' : ''}
        ${invVePreco() ? `<select class="form-select form-select-sm" id="inv-ordem" title="Ordem dos locais"><option value="nome">Locais por nome</option><option value="valor">Locais por valor (maior primeiro)</option></select>` : ''}
        ${Roles.can(user, 'inventory.manage') ? `<span class="ms-auto d-flex gap-2">
          <button class="btn btn-outline-secondary btn-sm" id="btn-agents"><i class="bi bi-cpu"></i> Agentes</button>
          <button class="btn btn-primary btn-sm" id="btn-new-asset"><i class="bi bi-plus-lg"></i> Novo equipamento</button>
        </span>` : ''}
      </div>
    </div>
    <div class="iv-resumo small text-muted mb-2" id="inv-resumo"></div>
    <div id="inv-grid">${spinner()}</div>`;

  const selEnt = document.getElementById('inv-entity'); const selLoc = document.getElementById('inv-loc');
  try {
    const ents = await API.get('/entities');
    selEnt.innerHTML = '<option value="">Todas as empresas</option>' + ents.filter((e) => e.active).map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
    if (user.role === 'client') { selEnt.value = String(user.entity_id || ''); selEnt.disabled = true; }
  } catch { /* sem filtro */ }
  const carregarLocais = async () => {
    let locs = [];
    try { locs = await API.get(`/locations?active=true${selEnt.value ? `&entity_id=${selEnt.value}` : ''}`); } catch { /* sem lista */ }
    const permitidos = Roles.locaisPermitidos(user); // (09/12/2026) quem atende vários locais vê só os seus
    if (permitidos) locs = locs.filter((l) => permitidos.includes(String(l.id)));
    selLoc.innerHTML = `<option value="">${permitidos ? 'Todos os seus locais' : 'Todos os locais'}</option>` + locs.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
  };
  // #/inventory?local=ID (link do selo de local): já abre filtrado naquele posto
  const localPedido = (location.hash.match(/[?&]local=(\d+)/) || [])[1];
  if (localPedido) {
    try {
      const todos = await API.get('/locations');
      const L = todos.find((l) => String(l.id) === localPedido);
      if (L && !selEnt.disabled) selEnt.value = String(L.entity_id || '');
      if (L) prefs.abertos[`${L.entity_id}:${L.id}`] = true;
    } catch { /* sem o filtro */ }
  }
  await carregarLocais();
  if (localPedido && [...selLoc.options].some((o) => o.value === localPedido)) selLoc.value = localPedido;

  // #/inventory?completar=1: só o que chegou sem a etiqueta ou sem o modelo
  const btComp = document.getElementById('inv-comp'); const soFalta = () => !!btComp && btComp.getAttribute('aria-pressed') === 'true';
  if (btComp && /[?&]completar=1/.test(location.hash)) btComp.setAttribute('aria-pressed', 'true');
  btComp?.addEventListener('click', () => { btComp.setAttribute('aria-pressed', String(!soFalta())); load(); });

  const hoje = new Date().toISOString().slice(0, 10);
  const linha = (a) => {
    const manutVencida = a.next_maintenance_date && String(a.next_maintenance_date).slice(0, 10) <= hoje && !['DISPOSED', 'LOST'].includes(a.status);
    const detalhe = [[a.manufacturer, a.model].filter(Boolean).join(' '), a.serial_number ? `S/N ${a.serial_number}` : '', a.responsible_name ? `com ${Item.comQuem(a)}` : '']
      .filter(Boolean).join(' · ');
    // o local já é o grupo da lista: aqui vão estado, etiqueta e etapa do pedido
    return `<a class="iv-item est-borda-${esc(a.status)}" href="#/inventory/${a.id}">
      <span class="iv-tx">${Item.titulo(a, { link: false, local: false, semEtiqueta: true,
        depois: `<small>${esc(detalhe || INV_TYPES[a.type] || '')}</small>` })}</span>
      <span class="iv-marcas">
        ${a.completar ? '<span class="iv-falta-etq" title="Chegou por uma entrega sem a etiqueta ou sem o modelo"><i class="bi bi-exclamation-triangle-fill"></i> completar</span>' : ''}
        ${a.display_photo_id || a.photos_count ? '<i class="bi bi-camera" title="Tem foto"></i>' : ''}
        ${a.anydesk_id ? '<i class="bi bi-pc-display-horizontal" title="Tem AnyDesk"></i>' : ''}
        ${manutVencida ? '<i class="bi bi-tools text-danger" title="Manutenção vencida"></i>' : ''}
        ${a.agent_status === 'ONLINE' ? '<i class="bi bi-wifi text-success" title="Agente online"></i>' : ''}
      </span>
      ${invVePreco() ? `<span class="iv-preco">${a.price !== null && a.price !== undefined ? (a.controle === 'quantidade' ? `${invMoeda(Number(a.price) * Number(a.quantity || 0))}<small class="d-block text-muted">${invMoeda(a.price)}/un</small>` : invMoeda(a.price)) : ''}</span>` : ''}
    </a>`;
  };

  const load = async () => {
    const p = new URLSearchParams();
    const q = document.getElementById('inv-q').value.trim();
    const t = document.getElementById('inv-type').value;
    const s = document.getElementById('inv-status').value;
    if (q) p.set('q', q);
    if (t) p.set('type', t);
    if (s) p.set('status', s);
    if (selEnt.value) p.set('entity_id', selEnt.value);
    if (selLoc.value) p.set('location_id', selLoc.value);
    if (soFalta()) p.set('completar', '1');
    p.set('limit', '500');
    const grid = document.getElementById('inv-grid');
    let assets;
    try { assets = await API.get('/inventory/assets?' + p); } catch (e) { showError(e); return; }
    const porEstado = {};
    assets.forEach((a) => { porEstado[a.status] = (porEstado[a.status] || 0) + 1; });
    document.getElementById('inv-resumo').innerHTML = assets.length
      ? `${assets.length} equipamento(s) · ${Object.entries(porEstado).map(([k, n]) => `${invEstado(k)} ${n}`).join(' ')}` : '';
    if (!assets.length && soFalta()) { grid.innerHTML = emptyState('Nada para completar', 'Tudo o que chegou pelas entregas tem etiqueta e modelo.', 'bi-check2-circle'); return; }
    if (!assets.length) { grid.innerHTML = emptyState('Nenhum equipamento', 'Cadastre o primeiro equipamento ou mude os filtros.', 'bi-hdd'); return; }
    // local -> categoria -> itens
    const locais = new Map();
    assets.forEach((a) => {
      // item que fica com uma pessoa (sem local): grupo "Com pessoas"
      const comPessoa = !a.location_id && !!a.responsible_name;
      const k = `${a.entity_id}:${a.location_id || (comPessoa ? 'pessoas' : '')}`;
      if (!locais.has(k)) locais.set(k, { nome: a.location_name || (comPessoa ? 'Com pessoas' : 'Sem local definido'), pessoas: comPessoa, empresa: a.entity_name, tipos: new Map(), n: 0, valor: 0 });
      const L = locais.get(k);
      if (!L.tipos.has(a.type)) L.tipos.set(a.type, []);
      L.tipos.get(a.type).push(a); L.n += a.controle === 'quantidade' ? Number(a.quantity || 0) : 1;
      if (!['DISPOSED', 'LOST', 'BROKEN'].includes(a.status)) L.valor += Number(a.price || 0) * (a.controle === 'quantidade' ? Number(a.quantity || 0) : 1);
    });
    const ordem = [...locais.entries()].sort((x, y) => (prefs.ordem === 'valor' && invVePreco() ? y[1].valor - x[1].valor : 0)
      || (x[1].nome === 'Sem local definido') - (y[1].nome === 'Sem local definido') || !!x[1].pessoas - !!y[1].pessoas || x[1].nome.localeCompare(y[1].nome));
    // empresa -> locais (subcategoria) -> categorias. A empresa principal (Grupo Beija-flor) vem primeiro.
    const empresas = new Map();
    ordem.forEach(([k, L]) => {
      const eid = k.split(':')[0];
      if (!empresas.has(eid)) empresas.set(eid, { id: eid, nome: L.empresa || 'Sem empresa', locais: [], n: 0, valor: 0 });
      const E = empresas.get(eid); E.locais.push([k, L]); E.n += L.n; E.valor += L.valor;
    });
    const principal = (E) => (/beija/i.test(E.nome) ? 0 : 1);
    const ordemEmp = [...empresas.values()].sort((x, y) => principal(x) - principal(y)
      || (prefs.ordem === 'valor' && invVePreco() ? y.valor - x.valor : 0) || x.nome.localeCompare(y.nome));
    const blocoLocal = ([k, L]) => {
      const aberto = prefs.abertos[k] !== false;
      return `<details class="card panel-card iv-local mb-2" data-k="${esc(k)}" ${aberto ? 'open' : ''}>
        <summary class="iv-local-cab">
          <i class="bi bi-chevron-right iv-seta"></i><i class="bi ${L.pessoas ? 'bi-people-fill' : 'bi-geo-alt-fill'} iv-pin"></i>
          <b>${esc(L.nome)}</b>
          <span class="iv-chips">${[...L.tipos.entries()].map(([tp, it]) => `<span class="iv-chip" title="${esc(INV_TYPES[tp] || tp)}"><i class="bi ${INV_ICONES[tp] || 'bi-box'}"></i>${it.length}</span>`).join('')}</span>
          <span class="iv-local-n">${L.n} item(ns)${invVePreco() && L.valor ? ` · ${invMoeda(L.valor)}` : ''}</span>
        </summary>
        ${[...L.tipos.entries()].sort((x, y) => (INV_TYPES[x[0]] || '').localeCompare(INV_TYPES[y[0]] || '')).map(([tp, itens]) => `
          <div class="iv-tipo">
            <div class="iv-tipo-cab"><i class="bi ${INV_ICONES[tp] || 'bi-box'}"></i>${esc(INV_TYPES[tp] || tp)} <span>${itens.length}</span></div>
            ${itens.sort((x, y) => String(x.name).localeCompare(String(y.name))).map(linha).join('')}
          </div>`).join('')}
      </details>`;
    };
    grid.innerHTML = ordemEmp.map((E) => {
      const aberta = prefs.abertos[`emp:${E.id}`] !== false;
      return `<details class="iv-emp ${principal(E) === 0 ? 'principal' : ''}" data-k="emp:${esc(E.id)}" ${aberta ? 'open' : ''}>
        <summary class="iv-emp-cab">
          <i class="bi bi-chevron-right iv-seta"></i><span class="iv-emp-ico"><i class="bi bi-building"></i></span>
          <b>${esc(E.nome)}</b>
          <span class="iv-emp-n">${E.locais.length} local(is) · ${E.n} item(ns)${invVePreco() && E.valor ? ` · <b>${invMoeda(E.valor)}</b>` : ''}</span>
        </summary>
        <div class="iv-emp-corpo">${E.locais.map(blocoLocal).join('')}</div>
      </details>`;
    }).join('');
    grid.querySelectorAll('.iv-emp').forEach((d) => d.addEventListener('toggle', (ev) => { if (ev.target !== d) return; prefs.abertos[d.dataset.k] = d.open; salvar(); }));
    grid.querySelectorAll('.iv-local').forEach((d) => d.addEventListener('toggle', () => { prefs.abertos[d.dataset.k] = d.open; salvar(); }));
  };

  let espera = null;
  document.getElementById('inv-q').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(load, 300); });
  ['inv-type', 'inv-status', 'inv-loc'].forEach((id) => document.getElementById(id).addEventListener('change', load));
  const selOrdem = document.getElementById('inv-ordem');
  if (selOrdem) { selOrdem.value = prefs.ordem === 'valor' ? 'valor' : 'nome'; selOrdem.addEventListener('change', () => { prefs.ordem = selOrdem.value; salvar(); load(); }); }
  selEnt.addEventListener('change', async () => { await carregarLocais(); load(); });
  const btNovo = document.getElementById('btn-new-asset'); if (btNovo) btNovo.onclick = () => openAssetModal(null, load);
  const btAg = document.getElementById('btn-agents'); if (btAg) btAg.onclick = () => { location.hash = '#/inventory/agents'; };
  await load();
};
Views.inventory.openAssetModal = openAssetModal;

// Histórico do equipamento em português: alterações, senhas vistas, baixas, devoluções e transferências
const INV_CAMPOS = {
  name: 'Nome', asset_tag: 'Etiqueta da ORCIM', etiqueta_empresa: 'Etiqueta da empresa', fornecedor: 'Fornecedor', nota_fiscal: 'Nota fiscal', type: 'Categoria', status: 'Estado', manufacturer: 'Fabricante', model: 'Modelo',
  serial_number: 'Nº de série', description: 'Descrição', location: 'Local (anotação)', location_id: 'Local (posto)', department: 'Setor',
  responsible_user_id: 'Responsável', dono: 'Fica com', dono_telefone: 'Telefone do dono', purchase_date: 'Data de compra', warranty_expiration: 'Garantia', notes: 'Observações',
  price: 'Preço', anydesk_id: 'AnyDesk', anydesk_password: 'Senha do AnyDesk', master_user: 'Usuário do acesso mestre',
  master_password: 'Senha do acesso mestre', entity_id: 'Empresa', next_maintenance_date: 'Próxima manutenção',
  next_maintenance_notes: 'Plano de manutenção', ip_address: 'IP', mac_address: 'MAC', memory_info: 'Memória', hd_info: 'HD',
  cpu_info: 'CPU', os_info: 'Sistema', license_info: 'Licença', toner: 'Toner', cilindro: 'Cilindro', webcam: 'Webcam', eth_port: 'Porta Ethernet',
};
function invValor(campo, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (campo === 'status') return INV_STATUS[v] || v;
  if (campo === 'type') return INV_TYPES[v] || v;
  if (campo === 'price' && v !== '•••') return invMoeda(v);
  return v;
}
function invLogHtml(a) {
  const eventos = [];
  (a.history || []).forEach((h) => {
    if (['StockWithdraw', 'StockReturn', 'StockTransfer', 'OrcimTransfer'].includes(h.action)) return; // vêm das movimentações, mais completas
    let titulo; let detalhe = '';
    if (h.action === 'AssetCreated') titulo = 'Cadastrado no inventário';
    else if (h.action === 'SecretViewed') titulo = `Viu ${h.field === 'mestre' ? 'o acesso mestre' : h.field === 'anydesk' ? 'a senha do AnyDesk' : 'as senhas'}`;
    else if (h.action === 'SecretChanged') titulo = `${INV_CAMPOS[h.field] || h.field} ${h.new_value || 'alterada'}`;
    else if (h.action === 'AssetTransferred') titulo = 'Mudou de empresa';
    else if (h.action === 'StockReplaced') { titulo = 'Foi substituído por outro item'; detalhe = esc(h.new_value || ''); }
    else if (h.action === 'AssetSplit') { titulo = h.field === 'location_id' ? 'Mudou de lugar' : 'Pilha: unidades mudaram'; detalhe = h.old_value ? `${esc(h.old_value)} → ${esc(h.new_value)}` : esc(h.new_value || ''); }
    else if (h.field === 'quantity') { titulo = 'Quantidade'; detalhe = h.old_value ? `${esc(h.old_value)} → ${esc(h.new_value)}` : esc(h.new_value || ''); }
    else { titulo = `Alterou ${INV_CAMPOS[h.field] || h.field || 'dados'}`; detalhe = `${esc(invValor(h.field, h.old_value))} → ${esc(invValor(h.field, h.new_value))}`; }
    eventos.push({ quando: h.created_at, icone: h.action.startsWith('Secret') ? 'bi-key' : h.action === 'StockReplaced' ? 'bi-arrow-repeat' : 'bi-pencil', titulo, detalhe, quem: h.user_name || 'Agente' });
  });
  (a.movements || []).forEach((m) => {
    const daOrcim = m.kind === 'transfer' && !m.from_entity_id && m.to_entity_id;
    const de = daOrcim ? 'Estoque da ORCIM' : (m.from_location_name || m.from_entity_name); const para = m.to_location_name || m.to_entity_name;
    const tipo = { withdraw: ['bi-box-arrow-up', 'Baixa no estoque (pegou o item)'], return: ['bi-box-arrow-in-down', 'Devolvido ao estoque'],
      transfer: daOrcim ? ['bi-boxes', 'Veio do Estoque da ORCIM'] : ['bi-arrow-left-right', 'Transferido de unidade'], entry: ['bi-box-seam', m.to_entity_id ? 'Entrou no estoque' : 'Entrou no Estoque da ORCIM'] }[m.kind] || ['bi-dot', m.kind];
    const partes = [];
    if (m.quantity > 1) partes.push(`<b>${m.quantity} un</b>`);
    if (m.reason_name) partes.push(`<b>Motivo:</b> ${esc(m.reason_name)}`);
    if (m.replaced_asset_id) partes.push(`<b>Substitui:</b> <a href="#/inventory/${m.replaced_asset_id}">${esc([m.replaced_tag, m.replaced_name].filter(Boolean).join(' · ') || 'item')}</a>`);
    if (m.kind === 'transfer' || (m.kind === 'withdraw' && de !== para)) partes.push(`${esc(de || '—')} → ${esc(para || '—')}`);
    else if (para) partes.push(`<b>Onde:</b> ${esc(para)}`);
    if (m.note) partes.push(`<i>${esc(m.note)}</i>`);
    if (m.price !== undefined && m.price !== null && invVePreco()) partes.push(invMoeda(m.price));
    eventos.push({ quando: m.created_at, icone: tipo[0], titulo: tipo[1], detalhe: partes.join(' · '), quem: m.user_name || '—', mov: m.kind });
  });
  eventos.sort((x, y) => String(y.quando).localeCompare(String(x.quando)));
  return eventos.map((e) => `<div class="list-group-item small inv-log ${e.mov ? `mov-${e.mov}` : ''}">
    <div class="fw-semibold"><i class="bi ${e.icone} me-1"></i>${esc(e.titulo)}</div>
    ${e.detalhe ? `<div>${e.detalhe}</div>` : ''}
    <div class="text-muted">${fmt.dateTime(e.quando)} · ${esc(e.quem)}</div></div>`).join('');
}

// equipamento (por unidade) sem a etiqueta da ORCIM, ou que chegou por uma entrega sem o modelo: o aviso para completar (na ficha e na janela do item)
const TAG_FIM = ['DISPOSED', 'LOST'];
function invAvisoEtqHtml(a) {
  const unidade = a.controle !== 'quantidade' && !TAG_FIM.includes(a.status);
  const etq = unidade && !a.asset_tag; const mod = unidade && !!a.completar && !a.model; if (!etq && !mod) return '';
  const pode = Roles.can(API.user || {}, 'inventory.manage');
  return `<div class="iv-aviso-etq" id="iv-aviso-etq"><i class="bi ${etq ? 'bi-upc-scan' : 'bi-pencil-square'} iv-aviso-ico"></i>
    <span class="iv-aviso-tx"><b>${etq && mod ? 'Faltam a etiqueta da ORCIM e o modelo.' : etq ? 'Falta a etiqueta da ORCIM.' : 'Falta o modelo.'}</b> ${!pode ? (etq ? 'A TI cola a etiqueta e preenche na próxima visita.' : 'A TI preenche na próxima visita.') : etq ? 'Cole a etiqueta da ORCIM no equipamento e preencha aqui.' : 'Está na placa ou na nota do equipamento.'}
      ${etq && a.etiqueta_empresa ? `<small>A etiqueta da ${esc(a.entity_name || 'empresa')} já está: <b>${esc(String(a.etiqueta_empresa).toUpperCase())}</b>.</small>` : ''}</span>
    ${pode ? `<form class="iv-aviso-form" id="iv-etq-form" autocomplete="off">${etq ? `<input class="form-control form-control-sm inv-upper" id="iv-etq-in" maxlength="60" placeholder="Etiqueta da ORCIM" aria-label="Etiqueta da ORCIM">${Leitor.botao('#iv-etq-in', { cls: 'btn-sm btn-outline-primary' })}` : ''}
      ${mod ? '<input class="form-control form-control-sm inv-upper" id="iv-mod-in" maxlength="120" placeholder="Modelo" aria-label="Modelo">' : ''}
      <button class="btn btn-sm btn-primary" type="submit"><i class="bi bi-check-lg"></i> Salvar</button></form>` : ''}</div>`;
}

// grava o que faltava (item de empresa pelo inventário; item da ORCIM pelo Estoque da ORCIM). Dá para salvar só um dos dois
function invLigarAvisoEtq(a, el, depois) {
  const f = el.querySelector('#iv-etq-form');
  if (!f) return;
  const campos = [...f.querySelectorAll('input')];
  campos.forEach((inp) => inp.addEventListener('input', () => { const p = inp.selectionStart; inp.value = inp.value.toUpperCase(); inp.setSelectionRange(p, p); }));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = (s) => (f.querySelector(s)?.value || '').trim().toUpperCase(); const tag = val('#iv-etq-in'); const modelo = val('#iv-mod-in');
    if (!tag && !modelo) { campos[0].focus(); return; }
    const bt = f.querySelector('[type="submit"]'); bt.disabled = true;
    try {
      await API.patch(a.entity_id === null ? `/orcim/${a.id}` : `/inventory/assets/${a.id}`, { ...(tag ? { asset_tag: tag } : {}), ...(modelo ? { model: modelo } : {}) });
      toast(tag && modelo ? 'Etiqueta e modelo salvos.' : tag ? `Etiqueta da ORCIM ${tag} salva.` : 'Modelo salvo.', 'success');
      if (depois) depois(); else Views.assetDetail(a.id, el);
    } catch (err) { bt.disabled = false; showError(err); }
  });
}

Views.assetDetail = async function assetDetail(id, el) {
  const user = API.user || {};
  const a = await API.get('/inventory/assets/' + id).catch(e=>{ el.innerHTML=emptyState('Não foi possível abrir o equipamento', e.message,'bi-exclamation-triangle'); return null; });
  if (!a) return;
  if (window.migalhaDetalhe) window.migalhaDetalhe(`${a.name}${a.asset_tag ? ` (${a.asset_tag})` : ''}`.slice(0, 70));
  const faltaEtq = a.controle !== 'quantidade' && !a.asset_tag && !TAG_FIM.includes(a.status);
  const avisoEtq = invAvisoEtqHtml(a);
  el.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h4 class="mb-0">${Item.titulo(a, { link: false, semEtiqueta: true }).replace('class="it-tit"', 'class="it-tit it-grande"')}</h4>
      <div class="d-flex gap-2 flex-wrap iv-ficha-botoes">
        ${a.entity_id !== null && !a.manut_status && Roles.can(user, 'ticket.create') && !['DISPOSED', 'LOST', 'ORDERED'].includes(a.status) ? `<a class="btn btn-sm btn-warning" href="#/new?entity_id=${a.entity_id}&asset_id=${a.id}&manutencao=1" title="Abre um chamado para a TI buscar e consertar este item"><i class="bi bi-tools"></i> Pedir manutenção</a>` : ''}
        ${a.manut_status ? `<a class="btn btn-sm btn-outline-warning" href="#/inventario-teste/manutencao"><i class="bi bi-tools"></i> Ver a manutenção</a>` : ''}
        ${a.entity_id === null ? '<a class="btn btn-sm btn-outline-primary" href="#/orcim"><i class="bi bi-boxes"></i> Abrir no Estoque da ORCIM</a>' : !Roles.can(user, 'inventory.manage') ? '' : `
        ${Roles.can(user, 'inventory.manage') ? '<button class="btn btn-sm btn-outline-secondary" id="btn-transferir"><i class="bi bi-arrow-left-right"></i> Transferir</button>' : ''}
        <button class="btn btn-sm btn-outline-secondary" id="btn-edit-asset"><i class="bi bi-pencil"></i> Editar</button>
        <button class="btn btn-sm btn-outline-primary" id="btn-provision"><i class="bi bi-cpu"></i> Gerar token Agent</button>
        <button class="btn btn-sm btn-outline-danger" id="btn-del-asset"><i class="bi bi-trash"></i></button>`}
      </div>
    </div>
    ${avisoEtq}
    <div class="row g-3">
      <div class="col-lg-8">
        <div class="card panel-card mb-3"><div class="card-header">Identificação</div><div class="card-body small">
          <div class="row"><div class="col-6"><b>Nome:</b> ${esc(a.name||'—')}</div><div class="col-6"><b>Etiqueta da ORCIM:</b> ${a.asset_tag ? `<span class="it-chip it-etq"><i class="bi bi-upc"></i>${esc(String(a.asset_tag).toUpperCase())}</span>` : faltaEtq ? '<span class="iv-falta-etq"><i class="bi bi-exclamation-triangle-fill"></i> falta</span>' : '—'}</div></div>
          ${a.entity_id !== null ? `<div class="row"><div class="col-6"><b>Cliente:</b> ${esc(a.entity_name||'—')}</div><div class="col-6"><b>Etiqueta da ${esc(a.entity_name || 'empresa')}:</b> ${a.etiqueta_empresa ? `<span class="it-chip it-etq it-etq-emp"><i class="bi bi-tag-fill"></i>${esc(String(a.etiqueta_empresa).toUpperCase())}</span>` : '—'}</div></div>` : ''}
          <div class="row"><div class="col-6"><b>Categoria:</b> ${INV_TYPES[a.type]||a.type}</div><div class="col-6"><b>Estado:</b> ${invEstado(a.status)}</div></div>
          <div class="row"><div class="col-6"><b>Onde fica:</b> ${Item.tags(a, { estado: false, etiqueta: false, etapa: false, manut: false, pessoa: false }) || '—'}</div>${invVePreco() ? `<div class="col-6"><b>Preço:</b> ${a.controle === 'quantidade' ? `${invMoeda(a.price)} por unidade · ${a.quantity} un = <b>${invMoeda(Number(a.price || 0) * Number(a.quantity || 0))}</b>` : invMoeda(a.price)}</div>` : ''}</div>
          ${a.controle === 'quantidade' ? `<div class="row"><div class="col-6"><b>Quantidade:</b> ${a.quantity} un <small class="text-muted">(sem etiqueta, contado por quantidade)</small></div></div>` : ''}
          <div class="row"><div class="col-6"><b>Fabricante:</b> ${esc(a.manufacturer||'—')}</div><div class="col-6"><b>Modelo:</b> ${esc(a.model||'—')}</div></div>
          <div class="row"><div class="col-6"><b>N° Série / TAG:</b> ${esc(a.serial_number||'—')}</div></div>
          <div class="row">${a.location ? `<div class="col-6"><b>Local (anotação antiga):</b> ${esc(a.location)}</div>` : ''}<div class="col-6"><b>Setor:</b> ${esc(a.department||'—')}</div></div>
          <div class="row"><div class="col-6"><b>${a.location_id ? 'Com quem está:' : 'Fica com:'}</b> ${a.responsible_name ? `<i class="bi bi-person-fill text-muted"></i> ${esc(Item.comQuem(a))}${a.dono_nome && !a.responsible_user_id ? ' <small class="text-muted">(sem cadastro)</small>' : ''}${a.dono_contato ? ` · <i class="bi bi-telephone text-muted"></i> ${esc(a.dono_contato)}` : ''}` : '—'}</div><div class="col-6"><b>Data de compra:</b> ${a.purchase_date ? String(a.purchase_date).slice(0,10) : '—'}</div></div>
          <div class="row"><div class="col-6"><b>Garantia até:</b> ${a.warranty_expiration ? String(a.warranty_expiration).slice(0,10) : '—'}</div>${['admin', 'moderator', 'technician'].includes((API.user || {}).role) ? `<div class="col-6"><b>IP:</b> ${esc(a.ip_address||'—')}</div>` : ''}</div>
          <div class="row">${['admin', 'moderator', 'technician'].includes((API.user || {}).role) ? `<div class="col-6"><b>MAC:</b> ${esc(a.mac_address||'—')}</div>` : ''}<div class="col-6"><b>Memória:</b> ${esc(a.memory_info||'—')}</div></div>
          <div class="row"><div class="col-6"><b>HD:</b> ${esc(a.hd_info||'—')}</div><div class="col-6"><b>CPU:</b> ${esc(a.cpu_info||'—')}</div></div>
          <div class="row"><div class="col-6"><b>S.O:</b> ${esc(a.os_info||'—')}</div><div class="col-6"><b>Licenciamento:</b> ${esc(a.license_info||'—')}</div></div>
          <div class="row"><div class="col-6"><b>Webcam:</b> ${a.webcam===true?'SIM':a.webcam===false?'NÃO':'—'}</div><div class="col-6"><b>Porta Ethernet:</b> ${a.eth_port===true?'SIM':a.eth_port===false?'NÃO':'—'}</div></div>
          <div class="row"><div class="col-6"><b>Toner:</b> ${esc(a.toner||'—')}</div><div class="col-6"><b>Cilindro:</b> ${esc(a.cilindro||'—')}</div></div>
          <div class="mt-2"><b>Descrição:</b> ${esc(a.description||'—')}</div>
          <div class="mt-2"><b>Observações:</b> ${esc(a.notes||'—')}</div>
          <div class="mt-2"><b>Agente:</b> ${a.agent ? `<span class="badge text-bg-${a.agent.status==='ONLINE'?'success':'secondary'}">${a.agent.status}</span> ${a.agent.version||''} último: ${a.agent.last_seen_at ? fmt.timeAgo(a.agent.last_seen_at):'nunca'}` : 'sem agente'}</div>
        </div></div>

        ${INV_COM_ACESSO.includes(a.type) || a.anydesk_id || a.tem_acesso_mestre ? `<div class="card panel-card mb-3"><div class="card-header"><i class="bi bi-pc-display me-1"></i> Acesso remoto</div><div class="card-body small inv-acessos">
          <div class="inv-ac"><span>AnyDesk</span><b>${esc(a.anydesk_id || '—')}</b>${a.anydesk_id ? `<button class="btn btn-sm btn-link p-0 inv-copiar" data-copiar="${esc(a.anydesk_id)}" title="Copiar"><i class="bi bi-clipboard"></i></button>` : ''}</div>
          ${invVeSegredos() ? `
          <div class="inv-ac"><span>Senha do AnyDesk</span><b id="sec-anydesk">${a.tem_senha_anydesk ? '••••••••' : '—'}</b>${a.tem_senha_anydesk ? '<button class="btn btn-sm btn-outline-secondary inv-mostrar" data-quais="anydesk"><i class="bi bi-eye"></i> Mostrar</button>' : ''}</div>
          <div class="inv-ac"><span>Acesso mestre ORCIM</span><b id="sec-mestre">${a.tem_acesso_mestre ? '•••••••• / ••••••••' : '—'}</b>${a.tem_acesso_mestre ? '<button class="btn btn-sm btn-outline-secondary inv-mostrar" data-quais="mestre"><i class="bi bi-eye"></i> Mostrar</button>' : ''}</div>
          <div class="text-muted mt-1"><i class="bi bi-shield-lock"></i> Ver uma senha fica registrado no histórico.</div>` : ''}
        </div></div>` : ''}

        <div class="card panel-card mb-3"><div class="card-header d-flex justify-content-between align-items-center"><span><i class="bi bi-images me-1"></i> Fotos</span><button class="btn btn-sm btn-primary" id="btn-add-photo"><i class="bi bi-camera"></i> Adicionar</button></div>
          <div class="card-body">
            <div class="row g-2" id="photo-grid">${(a.photos||[]).map(p=>`
              <div class="col-4">
                <div class="border rounded p-1 text-center ${p.is_primary?'border-primary':''}">
                  <img src="${invPhotoUrl(a.id, p.id)}" style="width:100%;height:120px;object-fit:cover;border-radius:6px;cursor:pointer" class="photo-item" data-id="${p.id}">
                  <div class="small text-truncate mt-1">${esc(p.caption||p.file_name)} ${p.is_primary?'<span class="badge text-bg-primary">principal</span>':''}</div>
                  <div class="d-flex gap-1 justify-content-center mt-1">
                    <button class="btn btn-sm btn-outline-primary btn-photo-primary" data-id="${p.id}" title="Definir principal"><i class="bi bi-star"></i></button>
                    <button class="btn btn-sm btn-outline-danger btn-photo-del" data-id="${p.id}" title="Excluir"><i class="bi bi-trash"></i></button>
                  </div>
                </div>
              </div>`).join('') || '<div class="text-muted small">Nenhuma foto</div>'}
            </div>
            <input type="file" id="photo-input" accept="image/jpeg,image/png,image/webp" hidden>
          </div>
        </div>

        <div class="card panel-card mb-3">
          <div class="card-header d-flex justify-content-between align-items-center">
            <span><i class="bi bi-wrench me-1"></i> Manutenções</span>
            <button class="btn btn-sm btn-primary" id="btn-add-maint"><i class="bi bi-plus-lg"></i> Registrar</button>
          </div>
          <div class="card-body small border-bottom" id="maint-plan">
            <div class="d-flex justify-content-between align-items-start">
              <div>
                <div class="fw-semibold">Próxima manutenção</div>
                <div class="mt-1"><b>Data:</b> ${a.next_maintenance_date ? (() => { const d = String(a.next_maintenance_date).slice(0,10); const over = d <= new Date().toISOString().slice(0,10); return over ? `<span class="badge text-bg-danger">VENCIDA ${d}</span>` : d; })() : '<span class="text-muted">—</span>'}</div>
                ${a.next_maintenance_notes ? `<div class="mt-1"><b>O que será feito:</b> ${esc(a.next_maintenance_notes)}</div>` : ''}
              </div>
              <div class="d-flex gap-1">
                ${a.next_maintenance_date ? `<button class="btn btn-sm btn-success" id="btn-complete-plan" title="Concluir manutenção"><i class="bi bi-check-lg"></i> Concluir</button>` : ''}
                <button class="btn btn-sm btn-outline-secondary" id="btn-edit-plan" title="Editar plano"><i class="bi bi-pencil"></i></button>
              </div>
            </div>
            <div id="plan-edit" class="mt-2" style="display:none">
              <div class="row g-2">
                <div class="col-md-3"><label class="form-label small">Data</label><input type="date" class="form-control" id="p-date" value="${a.next_maintenance_date ? String(a.next_maintenance_date).slice(0,10) : ''}"></div>
                <div class="col-md-9"><label class="form-label small">O que será feito *</label><textarea class="form-control" id="p-notes" rows="2">${esc(a.next_maintenance_notes||'')}</textarea></div>
              </div>
              <div class="d-flex gap-2 mt-2">
                <button class="btn btn-sm btn-primary" id="p-save">Salvar plano</button>
                <button class="btn btn-sm btn-outline-secondary" id="p-cancel">Cancelar</button>
              </div>
            </div>
            <div id="plan-complete" class="mt-2" style="display:none">
              ${a.next_maintenance_notes ? `<div class="mb-2 p-2 border rounded bg-body-secondary small"><b>Agendado:</b> ${esc(a.next_maintenance_notes)}</div>` : ''}
              <div class="row g-2">
                <div class="col-md-3"><label class="form-label small">Data da execução *</label><input type="date" class="form-control" id="pc-date" value="${new Date().toISOString().slice(0,10)}"></div>
                <div class="col-md-9"><label class="form-label small">Manutenção executada *</label><textarea class="form-control" id="pc-desc" rows="2" placeholder="Documente o que foi feito..."></textarea></div>
              </div>
              <div class="d-flex gap-2 mt-2">
                <button class="btn btn-sm btn-success" id="pc-save">Concluir e registrar</button>
                <button class="btn btn-sm btn-outline-secondary" id="pc-cancel">Cancelar</button>
              </div>
            </div>
          </div>
          <div id="maint-form" class="card-body border-bottom" style="display:none">
            <div class="row g-2">
              <div class="col-md-3"><label class="form-label small">Data *</label><input type="date" class="form-control" id="m-date" value="${new Date().toISOString().slice(0,10)}"></div>
              <div class="col-md-9"><label class="form-label small">O que foi feito *</label><textarea class="form-control" id="m-desc" rows="2" placeholder="Ex.: limpeza, troca de pasta térmica, atualização..."></textarea></div>
            </div>
            <div class="d-flex gap-2 mt-2">
              <button class="btn btn-sm btn-primary" id="m-save">Salvar manutenção</button>
              <button class="btn btn-sm btn-outline-secondary" id="m-cancel">Cancelar</button>
            </div>
          </div>
          <div class="list-group list-group-flush" id="maint-list">${(a.maintenances||[]).map(m => {
            const canEdit = user.role === 'admin' || String(user.id) === String(m.created_by);
            const d = String(m.performed_at).slice(0,10);
            const raw = String(m.description||'');
            const mAg = raw.match(/^Agendado:\s*([\s\S]*?)\n\nExecutado:\s*([\s\S]*)$/);
            let bodyHtml;
            if (mAg) {
              bodyHtml = `<div class="mt-1"><span class="badge text-bg-info me-1">Agendado</span><span class="maint-desc" style="white-space:pre-wrap">${esc(mAg[1].trim())}</span></div>
                <div class="mt-1"><span class="badge text-bg-success me-1">Executado</span><span class="maint-desc" style="white-space:pre-wrap">${esc(mAg[2].trim())}</span></div>`;
            } else {
              bodyHtml = `<div class="mt-1 maint-desc" style="white-space:pre-wrap">${esc(raw)}</div>`;
            }
            return `<div class="list-group-item small" data-mid="${m.id}">
              <div class="d-flex justify-content-between align-items-start">
                <div>
                  <span class="badge text-bg-secondary me-1">${d}</span>
                  <span class="text-muted">${fmt.timeAgo(m.created_at)} · ${esc(m.created_by_name||'—')}</span>
                </div>
                ${canEdit ? `<button class="btn btn-sm btn-link p-0 text-decoration-none btn-edit-maint" data-mid="${m.id}" title="Alterar"><i class="bi bi-pencil"></i></button>` : ''}
              </div>
              ${bodyHtml}
              <div class="mt-2 maint-edit-box" data-mid="${m.id}" style="display:none">
                <input type="date" class="form-control form-control-sm mb-1" value="${d}">
                <textarea class="form-control form-control-sm mb-1" rows="3">${esc(raw)}</textarea>
                <div class="d-flex gap-2">
                  <button class="btn btn-sm btn-primary btn-save-maint" data-mid="${m.id}">Salvar</button>
                  <button class="btn btn-sm btn-outline-secondary btn-cancel-maint" data-mid="${m.id}">Cancelar</button>
                </div>
              </div>
            </div>`;
          }).join('') || '<div class="p-3 text-muted small">Nenhuma manutenção registrada</div>'}
          </div>
        </div>

        <div class="card panel-card mb-3"><div class="card-header">Hardware / Sistema</div><div class="card-body small">
          ${a.computer ? `
            <div><b>SO:</b> ${esc(a.computer.os_name||'')} ${esc(a.computer.os_version||'')} (${esc(a.computer.os_arch||'')})</div>
            <div><b>CPU:</b> ${esc(a.computer.cpu_manufacturer||'')} ${esc(a.computer.cpu_model||'')} ${a.computer.cpu_cores?`· ${a.computer.cpu_cores} cores`:''}</div>
            <div><b>Placa-mãe:</b> ${esc(a.computer.motherboard_manufacturer||'')} ${esc(a.computer.motherboard_model||'')}</div>
            <div><b>Memória:</b> ${(a.memory||[]).map(m=>`${m.capacity_gb}GB ${m.type||''} ${m.slot||''}`).join(', ')||'—'}</div>
            <div><b>Armazenamento:</b> ${(a.storage||[]).map(s=>`${s.model||''} ${s.capacity_gb}GB ${s.type||''}`).join(', ')||'—'}</div>
            <div><b>Rede:</b> ${(a.network||[]).map(n=>`${n.name||''} ${n.ip||''} ${n.mac||''}`).join('<br>')||'—'}</div>
            <div class="mt-2"><b>Software (${(a.software||[]).length}):</b> ${(a.software||[]).slice(0,10).map(s=>`${esc(s.name)} ${esc(s.version||'')}`).join(', ')||'—'} ${(a.software||[]).length>10?`+${(a.software||[]).length-10} mais`:''}</div>
          ` : '<span class="text-muted">Sem coleta de hardware (aguardando Agent)</span>'}
        </div></div>
      </div>
      <div class="col-lg-4">
        ${(a.entregas || []).map((e, i) => `<div class="card panel-card mb-3"><div class="card-header"><i class="bi bi-truck me-1"></i> ${i ? 'Entrega anterior' : 'Entrega'}</div><div class="card-body">${Entrega.cartao(e)}</div></div>`).join('')}
        <div class="card panel-card mb-3"><div class="card-header">Chamados deste equipamento</div><div class="list-group list-group-flush" id="asset-tickets">${(a.tickets||[]).map(t=>`<a href="#/tickets/${t.id}" class="list-group-item list-group-item-action small">${ingresso(t.number)} ${esc(t.title)}<br><span class="badge text-bg-secondary">${t.status}</span></a>`).join('') || '<div class="p-3 text-muted small">Nenhuma OS vinculada</div>'}</div>
          <div class="card-body"><button class="btn btn-sm btn-outline-primary w-100" id="btn-new-os-asset"><i class="bi bi-plus-lg"></i> Nova OS para este ativo</button></div>
        </div>
        <div class="card panel-card"><div class="card-header"><i class="bi bi-clock-history me-1"></i> Histórico (log)</div><div class="list-group list-group-flush" style="max-height:520px;overflow:auto">${invLogHtml(a) || '<div class="p-3 text-muted small">Sem histórico</div>'}</div></div>
      </div>
    </div>
    <div id="provision-area" class="mt-2"></div>`;

  // item do Estoque da ORCIM: editar, transferir e excluir ficam na tela da ORCIM
  const noBotao = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
  noBotao('btn-edit-asset', ()=> Views.inventory.openAssetModal(a.id, ()=> Views.assetDetail(a.id, el)));
  invLigarAvisoEtq(a, el);
  // senhas: busca na hora (fica no histórico) e some depois de 30 s
  el.querySelectorAll('.inv-mostrar').forEach((b) => b.addEventListener('click', async () => {
    try {
      const s = await API.get(`/inventory/assets/${a.id}/secrets?quais=${b.dataset.quais}`);
      const alvo = el.querySelector(b.dataset.quais === 'anydesk' ? '#sec-anydesk' : '#sec-mestre');
      const txt = b.dataset.quais === 'anydesk' ? (s.anydesk_password || '(vazia)') : `${s.master_user || '(sem usuário)'} / ${s.master_password || '(sem senha)'}`;
      alvo.innerHTML = `<code>${esc(txt)}</code> <button class="btn btn-sm btn-link p-0 inv-copiar" title="Copiar senha"><i class="bi bi-clipboard"></i></button>`;
      alvo.querySelector('.inv-copiar').onclick = () => { navigator.clipboard.writeText(b.dataset.quais === 'anydesk' ? (s.anydesk_password || '') : (s.master_password || '')); toast('Copiado', 'success'); };
      b.disabled = true;
      setTimeout(() => { alvo.textContent = b.dataset.quais === 'anydesk' ? '••••••••' : '•••••••• / ••••••••'; b.disabled = false; }, 30000);
    } catch (e) { showError(e); }
  }));
  el.querySelectorAll('.inv-copiar[data-copiar]').forEach((b) => b.addEventListener('click', () => { navigator.clipboard.writeText(b.dataset.copiar); toast('Copiado', 'success'); }));
  const btnDev = document.getElementById('btn-devolver');
  if (btnDev) btnDev.onclick = () => Estoque.devolver(a, () => Views.assetDetail(a.id, el));
  const btnTr = document.getElementById('btn-transferir');
  if (btnTr) btnTr.onclick = () => Estoque.transferir(a, () => Views.assetDetail(a.id, el));
  noBotao('btn-del-asset', async ()=>{
    if (!await confirmDialog({title:'Excluir ativo', body:'Excluir permanentemente este ativo? Fotos e histórico serão removidos.', confirmText:'Excluir', danger:true})) return;
    try{ await API.del('/inventory/assets/' + a.id); toast('Ativo excluído','warning'); location.hash='#/inventario-teste/inventario'; }catch(e){ showError(e); }
  });
  noBotao('btn-provision', async ()=>{
    try{
      const r = await API.post('/inventory/agents/provision', { entity_id: a.entity_id });
      document.getElementById('provision-area').innerHTML = `<div class="alert alert-success"><b>Token de instalação:</b> <code>${esc(r.token)}</code> <button class="btn btn-sm btn-outline-secondary ms-2" onclick="navigator.clipboard.writeText('${esc(r.token)}');toast('Copiado','success')"><i class="bi bi-clipboard"></i></button><br><small>Validade 24h<span class=""> · Entidade: ${esc(a.entity_name)}</span></small></div>`;
    }catch(e){ showError(e); }
  });
  if (a.entity_id === null) document.getElementById('btn-new-os-asset')?.remove();
  else noBotao('btn-new-os-asset', ()=> { location.hash = `#/new?entity_id=${a.entity_id}&asset_id=${a.id}`; });

  // manutencoes
  const maintForm = document.getElementById('maint-form');
  document.getElementById('btn-add-maint').onclick = () => {
    const show = maintForm.style.display === 'none';
    maintForm.style.display = show ? '' : 'none';
    if (show) document.getElementById('m-desc').focus();
  };
  document.getElementById('m-cancel').onclick = () => { maintForm.style.display = 'none'; };
  document.getElementById('m-save').onclick = async () => {
    const body = {
      performed_at: document.getElementById('m-date').value || null,
      description: document.getElementById('m-desc').value.trim(),
    };
    if (!body.performed_at || !body.description) { toast('Data e descrição são obrigatórias','warning'); return; }
    try {
      await API.post(`/inventory/assets/${a.id}/maintenances`, body);
      toast('Manutenção registrada','success');
      Views.assetDetail(a.id, el);
    } catch(e){ showError(e); }
  };

  // plano da proxima manutencao
  const planEdit = document.getElementById('plan-edit');
  const planComplete = document.getElementById('plan-complete');
  document.getElementById('btn-edit-plan').onclick = () => {
    planComplete.style.display = 'none';
    const show = planEdit.style.display === 'none';
    planEdit.style.display = show ? '' : 'none';
    if (show) document.getElementById('p-date').focus();
  };
  document.getElementById('p-cancel').onclick = () => { planEdit.style.display = 'none'; };
  document.getElementById('p-save').onclick = async () => {
    const date = document.getElementById('p-date').value || null;
    const notes = document.getElementById('p-notes').value.trim() || null;
    if (date && !notes) { toast('Descreva o que será feito na próxima manutenção','warning'); return; }
    try {
      await API.patch(`/inventory/assets/${a.id}`, { next_maintenance_date: date, next_maintenance_notes: notes });
      toast('Plano de manutenção salvo','success');
      Views.assetDetail(a.id, el);
    } catch(e){ showError(e); }
  };

  const btnCompletePlan = document.getElementById('btn-complete-plan');
  if (btnCompletePlan) {
    btnCompletePlan.onclick = () => {
      planEdit.style.display = 'none';
      const show = planComplete.style.display === 'none';
      planComplete.style.display = show ? '' : 'none';
      if (show) document.getElementById('pc-desc').focus();
    };
    document.getElementById('pc-cancel').onclick = () => { planComplete.style.display = 'none'; };
    document.getElementById('pc-save').onclick = async () => {
      const performedAt = document.getElementById('pc-date').value || null;
      const description = document.getElementById('pc-desc').value.trim();
      if (!performedAt || !description) { toast('Data e descrição da execução são obrigatórias','warning'); return; }
      try {
        const plano = (a.next_maintenance_notes || '').trim();
        const full = plano
          ? `Agendado: ${plano}\n\nExecutado: ${description}`
          : `Executado: ${description}`;
        await API.post(`/inventory/assets/${a.id}/maintenances`, {
          performed_at: performedAt,
          description: full,
        });
        await API.patch(`/inventory/assets/${a.id}`, { next_maintenance_date: null, next_maintenance_notes: null });
        toast('Manutenção concluída e registrada no histórico','success');
        Views.assetDetail(a.id, el);
      } catch(e){ showError(e); }
    };
  }

  el.querySelectorAll('.btn-edit-maint').forEach(b => b.addEventListener('click', () => {
    const box = el.querySelector(`.maint-edit-box[data-mid="${b.dataset.mid}"]`);
    if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
  }));
  el.querySelectorAll('.btn-cancel-maint').forEach(b => b.addEventListener('click', () => {
    const box = el.querySelector(`.maint-edit-box[data-mid="${b.dataset.mid}"]`);
    if (box) box.style.display = 'none';
  }));
  el.querySelectorAll('.btn-save-maint').forEach(b => b.addEventListener('click', async () => {
    const box = el.querySelector(`.maint-edit-box[data-mid="${b.dataset.mid}"]`);
    const body = {
      performed_at: box.querySelector('input[type="date"]').value || null,
      description: box.querySelector('textarea').value.trim(),
    };
    if (!body.performed_at || !body.description) { toast('Data e descrição são obrigatórias','warning'); return; }
    try {
      await API.patch(`/inventory/assets/${a.id}/maintenances/${b.dataset.mid}`, body);
      toast('Manutenção atualizada','success');
      Views.assetDetail(a.id, el);
    } catch(e){ showError(e); }
  }));

  // fotos
  const photoInput = document.getElementById('photo-input');
  document.getElementById('btn-add-photo').onclick = ()=> photoInput.click();
  photoInput.onchange = async ()=>{
    const file = photoInput.files[0]; if(!file) return;
    const caption = await perguntarTexto({ title: 'Enviar foto', label: 'Legenda da foto (opcional)', confirmText: 'Enviar foto' });
    if (caption === null) { photoInput.value = ''; return; }
    const fd = new FormData(); fd.append('photo', file); fd.append('caption', caption);
    try{ await API.post(`/inventory/assets/${a.id}/photos`, fd, true); toast('Foto enviada','success'); Views.assetDetail(a.id, el); }catch(e){ showError(e); }
  };
  el.querySelectorAll('.btn-photo-primary').forEach(b=> b.addEventListener('click', async()=>{ try{ await API.post(`/inventory/assets/${a.id}/photos/${b.dataset.id}/primary`); toast('Foto principal definida','success'); Views.assetDetail(a.id, el); }catch(e){ showError(e); }}));
  el.querySelectorAll('.btn-photo-del').forEach(b=> b.addEventListener('click', async()=>{ if(!await confirmDialog({title:'Excluir foto', confirmText:'Excluir', danger:true})) return; try{ await API.del(`/inventory/assets/${a.id}/photos/${b.dataset.id}`); toast('Foto excluída','warning'); Views.assetDetail(a.id, el); }catch(e){ showError(e); }}));
  el.querySelectorAll('.photo-item').forEach(img=> img.addEventListener('click', ()=> window.open(img.src, '_blank')));
  // quem só vê o inventário (ex.: perfil Usuário): sem os botões de cadastrar foto e manutenção
  if (!Roles.can(user, 'inventory.manage')) {
    ['btn-add-photo', 'btn-add-maint', 'btn-edit-plan'].forEach((id) => document.getElementById(id)?.remove());
    el.querySelectorAll('.btn-photo-primary, .btn-photo-del, .btn-edit-maint').forEach((b) => b.remove());
  }
};

Views.agents = async function agents(el){
  el.innerHTML = `<div class="card panel-card"><div class="table-responsive"><table class="table table-hover mb-0"><thead><tr><th>Agent ID</th><th>Ativo</th><th class="">Empresa</th><th>Versão</th><th>Status</th><th>Último contato</th></tr></thead><tbody id="agents-body">${spinner()}</tbody></table></div></div>`;
  try{
    const agents = await API.get('/inventory/agents');
    document.getElementById('agents-body').innerHTML = agents.length ? agents.map(a=>`
      <tr>
        <td><code class="small">${esc(a.agent_id.slice(0,16))}…</code></td>
        <td>${a.asset_name ? `<a href="#/inventory/${a.asset_id}">${esc(a.asset_name)}</a>` : '—'}</td>
        <td class="">${esc(a.entity_name||'')}</td>
        <td>${esc(a.version||'—')}</td>
        <td><span class="badge text-bg-${a.status==='ONLINE'?'success':a.status==='OFFLINE'?'warning':'secondary'}">${a.status}</span></td>
        <td class="small text-muted">${a.last_seen_at ? fmt.timeAgo(a.last_seen_at) : 'nunca'}</td>
      </tr>`).join('') : `<tr><td colspan="6" class="text-center py-4 text-muted">Nenhum agente registrado</td></tr>`;
  }catch(e){ showError(e); }
};
