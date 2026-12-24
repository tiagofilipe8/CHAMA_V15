// ---------------------------------------------------------------------
// Entregas (23/12/2026): a categoria Entregas do menu.
//   registrar(): a entrega feita sem chamado e sem rota. O técnico escolhe o local, põe os itens (pela etiqueta, pela busca ou
//     só escrevendo o nome), tira as fotos, diz quem recebeu e a pessoa assina com o dedo.
//     (24/12/2026) nada é obrigatório: só não grava a entrega totalmente em branco. Tudo o que é entregue fica no inventário
//     da empresa, em uso: o do Estoque da ORCIM sai de lá, o de outro local vem para este e o que ainda não existe é cadastrado
//     (com o nome do local, como no "Já entregue" dos pedidos). Sem local: vale a empresa, se houver só uma.
//     Item de um pedido em andamento é recusado aqui: a entrega dele é pelo pedido, que também muda de etapa.
//   lista() e uma(): todas as entregas (com e sem chamado). Quem vê: a equipe da ORCIM e o Gestor, só da empresa dele.
//   Valor e orçamento: só o Administrador Mestre (values.view).
// ---------------------------------------------------------------------
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const config = require('../config');
const { query, withTransaction } = require('../db');
const regrasArquivo = require('../uploadRules');
const inventario = require('./inventario');
const orcimEstoque = require('./orcimEstoque');
const selo = require('./entregaSelo');
const E = require('./entregas');
const InvCat = require('./invCategorias');
const { etiquetaLimpa, etiquetaRepetida } = require('./etiquetas');
const { has, isManager, isMaster, ehEquipeOrcim, canAccessEntity, entityIdsOf } = require('../middleware/auth');

const { erro, limpa } = E;
const podeVer = (u) => ehEquipeOrcim(u) || isMaster(u) || isManager(u);
const podeRegistrar = (u) => (ehEquipeOrcim(u) || isMaster(u)) && has(u, 'inventory.manage');
const veValor = (u) => has(u, 'values.view');
const numero = (v) => (/^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null);

async function local(id) {
  const n = numero(id);
  return n ? (await query('SELECT l.id, l.name, l.entity_id, e.name AS empresa FROM locations l JOIN entities e ON e.id = l.entity_id WHERE l.id = $1', [n])).rows[0] || null : null;
}
// sem local escolhido: se só há uma empresa com locais, a entrega é dela; com mais de uma não dá para saber
async function semLocal(user) {
  const r = (await query('SELECT e.id, e.name FROM entities e WHERE e.active AND EXISTS (SELECT 1 FROM locations l WHERE l.entity_id = e.id AND l.active) LIMIT 2')).rows;
  const e = r.length === 1 && canAccessEntity(user, r[0].id) ? r[0] : null;
  return { id: null, name: null, entity_id: e ? e.id : null, empresa: e ? e.name : null };
}

// ---------------- o que a tela "Nova entrega" precisa saber do local ----------------
async function preparo(locId, user) {
  const comInv = await inventario.ligado();
  if (!numero(locId)) { const s = await semLocal(user); return { local: null, inventario: comInv, cadastra: comInv && !!s.entity_id, sugestoes: [], ultima: null, pedidos: [] }; }
  const loc = await local(locId);
  if (!loc) throw erro(404, 'Local não encontrado.');
  const pedidos = (await query(`SELECT m.id, m.ticket_id, m.name, m.quantity, m.unit, m.status, m.para_nome FROM ticket_materials m JOIN tickets t ON t.id = m.ticket_id
    WHERE COALESCE(m.location_id, t.location_id) = $1 AND m.status IN ('chegou', 'rota', 'comprado', 'solicitado') AND t.status <> 7
    ORDER BY array_position(ARRAY['rota','chegou','comprado','solicitado'], m.status), m.id LIMIT 60`, [loc.id])).rows;
  return { local: loc, inventario: comInv, cadastra: comInv, sugestoes: await E.quemRecebe({}, {}, loc), ultima: await E.ultimaRubrica(user, loc.id), pedidos };
}

// ---------------- procurar o item (etiqueta exata primeiro, depois pelo nome) ----------------
const SITUACAO = { OPERATING: 'Operando', REPAIR: 'Em conserto', BROKEN: 'Estragado', ORDERED: 'A caminho', READY: 'Separado', STOCK: 'No estoque', DISPOSED: 'Descartado', LOST: 'Extraviado' };
async function procurar(texto, locId, user) {
  if (!(await inventario.ligado())) return [];
  const t = limpa(texto, 80);
  if (!t || t.length < 2) return [];
  const loc = (await local(locId)) || (await semLocal(user));
  const { rows } = await query(`SELECT a.id, a.name, a.asset_tag, a.etiqueta_empresa, a.serial_number, a.status, a.controle, a.quantity, a.entity_id, a.location_id,
      l.name AS local, e.name AS empresa,
      (SELECT m.ticket_id FROM ticket_materials m WHERE a.id = ANY(m.asset_ids) AND m.status NOT IN ('entregue', 'cancelado') LIMIT 1) AS pedido,
      (upper(a.asset_tag) = upper($1) OR upper(a.etiqueta_empresa) = upper($1)) AS exata
    FROM assets a LEFT JOIN locations l ON l.id = a.location_id LEFT JOIN entities e ON e.id = a.entity_id
    WHERE a.status NOT IN ('DISPOSED', 'LOST') AND (a.controle <> 'quantidade' OR a.quantity > 0)
      AND (a.entity_id IS NULL OR a.entity_id = $3 OR upper(a.asset_tag) = upper($1))
      AND (upper(a.asset_tag) = upper($1) OR upper(a.etiqueta_empresa) = upper($1) OR a.name ILIKE $2 OR a.asset_tag ILIKE $2 OR a.serial_number ILIKE $2)
    ORDER BY exata DESC NULLS LAST, (a.entity_id IS NULL) DESC, a.name, a.id LIMIT 12`, [t, `%${t.replace(/[\\%_]/g, '\\$&')}%`, loc.entity_id]);
  return rows.map((a) => ({
    id: String(a.id), nome: a.name, etiqueta: a.asset_tag || null, exata: !!a.exata, controle: a.controle, quantidade: Number(a.quantity) || 0,
    situacao: SITUACAO[a.status] || a.status, onde: a.entity_id === null ? 'Estoque da ORCIM' : a.local || a.empresa, aviso: impede(a, loc),
  }));
}
// por que este item não entra numa entrega sem chamado (null = pode)
function impede(a, loc) {
  if (a.pedido) return `É do pedido do chamado #${a.pedido}. Entregue pelo pedido, para ele mudar de etapa também.`;
  if (a.entity_id !== null && loc && loc.entity_id && String(a.entity_id) !== String(loc.entity_id)) return `É de outra empresa (${a.empresa}). Transfira o item no Inventário antes.`;
  if (['DISPOSED', 'LOST'].includes(a.status)) return `Está como ${SITUACAO[a.status]} no inventário.`;
  if (a.entity_id === null && a.status !== 'STOCK') return 'Ainda não está disponível no Estoque da ORCIM.';
  return null;
}

// ---------------- registrar ----------------
function lerItens(req) {
  let d; try { d = JSON.parse(req.body.dados || '{}'); } catch { d = {}; }
  const brutos = Array.isArray(d.itens) ? d.itens : [];
  if (brutos.length > 40) throw erro(422, 'Até 40 itens por entrega. Faça outra entrega com o resto.');
  const itens = brutos.map((i, n) => {
    const qtd = parseInt(i && i.qtd, 10) || 1;
    if (qtd < 1 || qtd > 9999) throw erro(422, 'A quantidade vai de 1 a 9999.', { campo: 'item' });
    return { nome: limpa(i && i.nome, 160), qtd, un: limpa(i && i.un, 12) || 'un', asset_id: numero(i && i.asset_id), etiqueta: etiquetaLimpa(i && i.etiqueta), como: i && i.como === 'camera' ? 'camera' : 'digitada', fotos: (req.files || []).filter((f) => f.fieldname === `foto_${n}`) };
  }).filter((i) => i.nome || i.asset_id || i.etiqueta);
  const vistos = new Set();
  itens.forEach((i) => { if (i.asset_id && vistos.has(i.asset_id)) throw erro(422, `${i.nome || 'O mesmo item'} está duas vezes na lista.`, { campo: 'item' }); vistos.add(i.asset_id);
    const e = i.etiqueta && !i.asset_id ? `#${i.etiqueta}` : null; if (e && vistos.has(e)) throw erro(422, `A etiqueta ${i.etiqueta} está duas vezes na lista.`, { campo: 'item' }); if (e) vistos.add(e); });
  return { itens, gerais: (req.files || []).filter((f) => f.fieldname === 'foto_geral'), locationId: numero(d.location_id), destino: d.destino === 'estoque' ? 'estoque' : 'uso', observacao: limpa(d.observacao, 500) };
}

async function registrar(req, user) {
  if (!podeRegistrar(user)) throw erro(403, 'Só a equipe da ORCIM registra entregas.');
  const comp = E.ler(req);
  if (!comp) throw erro(422, 'Os dados da entrega chegaram incompletos. Tente de novo.');
  const d = lerItens(req);
  if (!d.locationId && !d.itens.length && !d.gerais.length && !d.observacao && !comp.recebeu.nome && !comp.assinatura && !comp.assinaturaDe) throw erro(422, 'A entrega está em branco. Ponha uma foto, um item ou a assinatura.');
  const loc = d.locationId ? await local(d.locationId) : await semLocal(user);
  if (!loc || (d.locationId && !canAccessEntity(user, loc.entity_id))) throw erro(422, 'Este local não existe mais. Escolha outro, ou deixe sem local.', { campo: 'local' });
  const comInv = await inventario.ligado();
  let prova = null;
  try {
    return await withTransaction(async (q) => {
      const lista = []; const ligados = []; const posicao = []; const todos = []; const criados = [];
      for (const i of d.itens) {
        let a = null;
        if (comInv && (i.asset_id || i.etiqueta)) {
          a = (await q(`SELECT a.*, e.name AS empresa, (SELECT m.ticket_id FROM ticket_materials m WHERE a.id = ANY(m.asset_ids) AND m.status NOT IN ('entregue', 'cancelado') LIMIT 1) AS pedido
            FROM assets a LEFT JOIN entities e ON e.id = a.entity_id WHERE ${i.asset_id ? 'a.id = $1' : 'upper(a.asset_tag) = $1'} ORDER BY a.id LIMIT 1 FOR UPDATE OF a`, [i.asset_id || i.etiqueta])).rows[0] || null;
          if (i.asset_id && !a) throw erro(409, `${i.nome || 'Um item'} não está mais no inventário. Tire da lista e procure de novo.`, { campo: 'item' });
        }
        const nao = a && impede(a, loc);
        if (nao) throw erro(409, `${a.name}: ${nao}`, { campo: 'item' });
        const nome = a ? a.name : i.nome || `Item com a etiqueta ${i.etiqueta}`;
        let ids = [];
        if (a) ids = [await mover(q, a, i, { loc, destino: d.destino, user })];
        else if (comInv && loc.entity_id) { ids = await cadastrar(q, { ...i, nome }, { loc, destino: d.destino, user }); criados.push(...ids); }
        posicao.push(lista.length); ligados.push(ids[0] || null); todos.push(...ids);
        const etiqueta = i.etiqueta || (a ? etiquetaLimpa(a.asset_tag) : null); const como = i.etiqueta ? i.como : null;
        // um equipamento por linha, com a ficha de cada um; o resto é uma linha com a quantidade
        if (ids.length > 1) ids.forEach((id, k) => lista.push({ nome, qtd: 1, un: i.un, etiqueta: k ? null : etiqueta, como: k ? null : como, asset_id: id }));
        else lista.push({ nome, qtd: (a ? a.controle !== 'quantidade' : ids.length && i.etiqueta) ? 1 : i.qtd, un: i.un, etiqueta, como, asset_id: ids[0] || null });
      }
      const rubrica = await E.rubricaDe(q, comp, user, loc.id);
      const total = lista.reduce((s, i) => s + i.qtd, 0);
      const e = (await q(`INSERT INTO entregas (entity_id, location_id, item_nome, quantity, recebeu_nome, recebeu_cargo, recebeu_telefone, assinatura, entregue_por, itens, empresa_nome, local_nome, entregue_por_nome, observacao)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14) RETURNING id`,
      [loc.entity_id, loc.id, lista.length ? lista[0].nome + (lista.length > 1 ? ` e mais ${lista.length - 1}` : '') : 'Entrega sem item escrito', total, comp.recebeu.nome, comp.recebeu.cargo, comp.recebeu.telefone, rubrica, user.id,
        JSON.stringify(lista), loc.empresa, loc.name, user.name || null, d.observacao])).rows[0];
      for (const id of new Set(todos)) {
        const i = lista.find((x) => x.asset_id === id);
        await q('INSERT INTO entrega_itens (entrega_id, asset_id, etiqueta, etiqueta_como) VALUES ($1,$2,$3,$4)', [e.id, id, i && i.como ? i.etiqueta : null, i ? i.como : null]);
      }
      for (const id of new Set(criados)) await q("INSERT INTO asset_history (asset_id, user_id, action, field, new_value) VALUES ($1,$2,'AssetCreated','name',$3)", [id, user.id, `entrega ${e.id}`]);
      if (criados.length) await q('UPDATE assets SET notes = $2 WHERE id = ANY($1::bigint[]) AND notes IS NULL', [criados, `Entrega ${e.id}`]);
      const mudar = []; let n = 0;
      if (comp.assinatura) mudar.push([comp.assinatura.path, path.join(E.PASTA, rubrica)]);
      // as fotos tiradas sem item nenhum ficam só na entrega (posição -1)
      const comFoto = [...d.itens.map((i, k) => ({ fotos: i.fotos, id: ligados[k], pos: posicao[k] })), { fotos: d.gerais, id: null, pos: -1 }];
      for (const g of comFoto) {
        for (const f of g.fotos) {
          n += 1;
          const nome = path.basename(f.path); const mostra = `Entrega ${e.id} - foto ${n}${path.extname(nome)}`;
          const sub = g.id ? ['assets', g.id] : ['entregas', 'fotos']; const caminho = ['uploads', ...sub, nome].join('/');
          if (g.id) await q('INSERT INTO asset_photos (asset_id, file_name, storage_path, mime_type, file_size, caption, uploaded_by, entrega_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [g.id, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size, `Entrega em ${loc.name}`, user.id, e.id]);
          else await q('INSERT INTO entrega_fotos (entrega_id, item, file_name, storage_path, mime_type, file_size) VALUES ($1,$2,$3,$4,$5,$6)', [e.id, g.pos, mostra, caminho, regrasArquivo.tipoCanonico(nome), f.size]);
          mudar.push([f.path, path.join(config.uploadsDir, ...sub, nome)]);
        }
      }
      prova = await E.guardarESelar(q, e.id, mudar);
      return { id: String(e.id), hash: prova.hash, codigo: E.codigoCurto(prova.hash), itens: lista.length, fotos: n };
    });
  } catch (e) { if (prova) prova.desfazer(); throw e; }
}

// o item vai para o local da entrega. Devolve o id do registro que ficou lá
async function mover(q, a, i, { loc, destino, user }) {
  const porQtd = a.controle === 'quantidade'; const tem = Number(a.quantity) || 0; const n = porQtd ? i.qtd : 1; const lugar = loc.name || loc.empresa || 'sem local';
  if (porQtd && n > tem) throw erro(409, `${a.name}: tem ${tem} ${tem === 1 ? 'unidade' : 'unidades'}, e a entrega pede ${n}.`, { campo: 'item' });
  if (a.entity_id === null) {
    if (!loc.entity_id) throw erro(422, `${a.name} sai do Estoque da ORCIM. Escolha o local, para saber para qual empresa vai.`, { campo: 'local' });
    return String(await orcimEstoque.transferir(q, { item: a, ent: { id: loc.entity_id, name: loc.empresa }, loc, destino, qtd: n, userId: user.id, nota: `Entregue em ${lugar} (do Estoque da ORCIM)` }));
  }
  // em conserto ou estragado continua assim: quem muda é a Manutenção
  const estado = ['REPAIR', 'BROKEN'].includes(a.status) ? a.status : destino === 'estoque' ? 'STOCK' : 'OPERATING';
  const onde = loc.id || a.location_id; const mesmo = String(a.location_id) === String(onde);
  // já está no local e como deve ficar: só fica o comprovante. Do Estoque de T.I. do próprio local, passa a ficar em uso
  if (mesmo && a.status === estado) return String(a.id);
  const de = a.location_id ? ((await q('SELECT name FROM locations WHERE id = $1', [a.location_id])).rows[0] || {}).name || '' : a.dono_nome ? `com ${a.dono_nome}` : '';
  let id = a.id;
  if (porQtd && n < tem) {
    await q('UPDATE assets SET quantity = quantity - $2 WHERE id = $1', [a.id, n]);
    id = (await q(`INSERT INTO assets (entity_id, location_id, name, type, status, manufacturer, model, notes, price, controle, quantity, created_by)
      SELECT entity_id, $2, name, type, $3, manufacturer, model, notes, price, 'quantidade', $4, $5 FROM assets WHERE id = $1 RETURNING id`, [a.id, onde, estado, n, user.id])).rows[0].id;
  } else {
    await q('UPDATE assets SET location_id = $2, status = $3, responsible_user_id = CASE WHEN $4 THEN responsible_user_id END, dono_nome = CASE WHEN $4 THEN dono_nome END, updated_at = now() WHERE id = $1', [a.id, onde, estado, mesmo]);
  }
  const un = porQtd ? ` de ${n} un` : '';
  if (mesmo) await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','status',$3,$4)", [id, user.id, a.status, estado]);
  else await q("INSERT INTO asset_history (asset_id, user_id, action, field, old_value, new_value) VALUES ($1,$2,'AssetUpdated','location_id',$3,$4)", [id, user.id, de, `${lugar} (entrega${un})`]);
  await q(`INSERT INTO stock_movements (asset_id, kind, user_id, reason_name, from_entity_id, to_entity_id, from_location_id, to_location_id, price, note, quantity) VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10)`,
    [id, mesmo && a.status === 'STOCK' ? 'withdraw' : 'transfer', user.id, mesmo ? 'Entrega' : null, a.entity_id, a.location_id, onde, a.price == null ? null : Number(a.price) * n, `Entregue em ${lugar}`, n]);
  return String(id);
}

// ---------------- o que ainda não existe no inventário é cadastrado na entrega ----------------
// a categoria pelo nome: primeiro o catálogo de materiais, depois a primeira palavra. Dá para corrigir na ficha
const PELA_PALAVRA = [
  [/^(monitor|tela)\b/, 'MONITOR'], [/^(notebook|laptop|note)\b/, 'NOTEBOOK'], [/^(computador|pc|cpu|gabinete|desktop|mini pc|totem)\b/, 'COMPUTER'], [/^servidor\b/, 'SERVER'],
  [/^(impressora|multifuncional)\b/, 'PRINTER'], [/^(nobreak|no break)\b/, 'UPS'], [/^(roteador|switch|modem|access point|antena|repetidor|onu)\b/, 'NETWORK_DEVICE'], [/^(celular|tablet|smartphone|telefone)\b/, 'MOBILE_DEVICE'],
  [/^(mouse|teclado|cabo|fonte|adaptador|headset|fone|webcam|hub|suporte|pen ?drive|carregador|mousepad|filtro|extensao|bateria|memoria|ssd|hd|conector|leitor|caixa de som|kit)\b/, 'PERIPHERAL'],
  [/^(toner|bobina|papel|cartucho|tinta|etiqueta|ribbon|cilindro|pilha)s?\b/, 'CONSUMIVEL'],
];
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
async function categoria(q, nome) {
  const n = semAcento(nome);
  const cat = (await q('SELECT name, tipo, asset_type FROM materials')).rows.map((m) => ({ ...m, k: semAcento(m.name) })).filter((m) => m.k);
  const m = cat.find((x) => x.k === n) || cat.filter((x) => n.startsWith(`${x.k} `)).sort((a, b) => b.k.length - a.k.length)[0] || cat.find((x) => x.k.startsWith(`${n} `));
  if (m) return InvCat.doMaterial(m.tipo, m.asset_type);
  const p = PELA_PALAVRA.find(([re]) => re.test(n));
  return p && InvCat.existe(p[1]) ? p[1] : 'OTHER';
}
// Devolve os ids: equipamento é um por unidade; periférico e consumível, um registro com a quantidade
async function cadastrar(q, i, { loc, destino, user }) {
  const tipo = await categoria(q, i.nome); const estado = destino === 'estoque' ? 'STOCK' : 'OPERATING';
  const nome = `${i.nome.toUpperCase()}${loc.name ? ` (${loc.name.toUpperCase()})` : ''}`.slice(0, 200);
  if (i.etiqueta) { const ja = await etiquetaRepetida({ tag: i.etiqueta, q }); if (ja) throw erro(409, ja, { campo: 'item' }); }
  const porQtd = !i.etiqueta && (InvCat.grupo(tipo) !== 'equipamento' || i.qtd > 40 || (tipo === 'OTHER' && i.qtd > 1));
  const ids = [];
  for (let k = 0; k < (porQtd || i.etiqueta ? 1 : i.qtd); k += 1) {
    const r = await q('INSERT INTO assets (entity_id, location_id, name, type, status, asset_tag, controle, quantity, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [loc.entity_id, loc.id, nome, tipo, estado, i.etiqueta, porQtd ? 'quantidade' : 'unidade', porQtd ? i.qtd : 1, user.id]);
    const id = String(r.rows[0].id); ids.push(id);
    if (estado === 'STOCK') await q("INSERT INTO stock_movements (asset_id, kind, user_id, to_entity_id, to_location_id, note, quantity) VALUES ($1,'entry',$2,$3,$4,$5,$6)", [id, user.id, loc.entity_id, loc.id, `Entregue em ${loc.name || loc.empresa}`, porQtd ? i.qtd : 1]);
  }
  return ids;
}

// ---------------- mostrar ----------------
// o valor: o que o administrador escreveu; senão o preço do pedido; senão o preço dos itens no inventário
const VALOR = `COALESCE(e.valor, tm.price * e.quantity, (SELECT sum(a.price * COALESCE((x->>'qtd')::int, 1)) FROM jsonb_array_elements(COALESCE(e.itens, '[]'::jsonb)) x JOIN assets a ON a.id = NULLIF(x->>'asset_id', '')::bigint))`;
const DE = 'FROM entregas e LEFT JOIN ticket_materials tm ON tm.id = e.ticket_material_id LEFT JOIN locations l ON l.id = e.location_id LEFT JOIN entities en ON en.id = e.entity_id LEFT JOIN users u ON u.id = e.entregue_por';
const FOTOS = '(SELECT count(*) FROM asset_photos p WHERE p.entrega_id = e.id) + (SELECT count(*) FROM ticket_attachments x WHERE x.entrega_id = e.id) + (SELECT count(*) FROM entrega_fotos f WHERE f.entrega_id = e.id)';
const ITENS = "COALESCE(e.itens, jsonb_build_array(jsonb_build_object('nome', e.item_nome, 'qtd', e.quantity, 'un', 'un')))";
const campos = (user) => `e.id, e.ticket_id, e.ticket_material_id, e.created_at AS quando, e.quantity, ${ITENS} AS itens, e.location_id, e.entity_id, COALESCE(e.local_nome, l.name) AS local, COALESCE(e.empresa_nome, en.name) AS empresa,
  e.entregue_por AS tecnico_id, COALESCE(e.entregue_por_nome, u.name) AS entregue_por, e.recebeu_nome, e.recebeu_cargo, (e.assinatura IS NOT NULL) AS tem_rubrica, (${FOTOS})::int AS fotos, e.hash, e.anulada_em, e.observacao
  ${veValor(user) ? `, (${VALOR})::float AS valor` : ''}`;

// o que a pessoa pode ver: a ORCIM tudo; o Gestor só a empresa dele
function alcance(user, p) {
  const ents = entityIdsOf(user);
  if (ents === null) return '';
  p.push(ents.map(String)); return ` AND e.entity_id::text = ANY($${p.length}::text[])`;
}
const dia = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s)) ? s : null);

async function lista(f, user) {
  const p = []; let w = `WHERE TRUE${alcance(user, p)}`;
  const mais = (sql, v) => { p.push(v); w += ` AND ${sql.replaceAll('?', `$${p.length}`)}`; };
  if (dia(f.de)) mais('e.created_at >= ?::date', f.de);
  if (dia(f.ate)) mais('e.created_at < (?::date + 1)', f.ate);
  if (numero(f.location_id)) mais('e.location_id = ?', f.location_id);
  if (numero(f.entity_id)) mais('e.entity_id = ?', f.entity_id);
  const texto = limpa(f.q, 80);
  if (texto) {
    const cod = texto.replace(/[-\s]/g, '').toLowerCase();
    const como = `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
    if (/^[0-9a-f]{8,64}$/.test(cod)) { p.push(`${cod}%`, como); w += ` AND (e.hash LIKE $${p.length - 1} OR ${ITENS}::text ILIKE $${p.length})`; }
    else {
      p.push(como); const n = `$${p.length}`; let ou = '';
      const num = texto.replace(/^#/, ''); // o número do chamado
      if (/^\d{1,12}$/.test(num)) { p.push(num); ou = ` OR e.ticket_id::text = $${p.length} OR e.pedido_num = $${p.length}`; }
      w += ` AND (${ITENS}::text ILIKE ${n} OR e.recebeu_nome ILIKE ${n} OR COALESCE(e.local_nome, l.name) ILIKE ${n} OR COALESCE(e.entregue_por_nome, u.name) ILIKE ${n}${ou})`;
    }
  }
  const { rows } = await query(`SELECT ${campos(user)} ${DE} ${w} ORDER BY e.created_at DESC, e.id DESC LIMIT 501`, p);
  return { entregas: rows.slice(0, 500), mais: rows.length > 500, ve_valor: veValor(user), registra: podeRegistrar(user) };
}

async function uma(id, user, base) {
  if (!numero(id)) return null;
  const p = [id]; const w = alcance(user, p);
  const e = (await query(`SELECT ${campos(user)}, e.recebeu_telefone, e.valor AS valor_posto, e.anulada_motivo, ua.name AS anulada_por, tm.cotacoes, tm.price AS preco_pedido, t.title AS chamado_titulo, t.status AS chamado_status
    ${DE} LEFT JOIN users ua ON ua.id = e.anulada_por LEFT JOIN tickets t ON t.id = e.ticket_id WHERE e.id = $1${w}`, p)).rows[0];
  if (!e) return null;
  const [doItem, doChamado, soltas] = await Promise.all([
    query('SELECT id, asset_id FROM asset_photos WHERE entrega_id = $1 ORDER BY id', [id]),
    query('SELECT id, ticket_id FROM ticket_attachments WHERE entrega_id = $1 ORDER BY id', [id]),
    query('SELECT id, item FROM entrega_fotos WHERE entrega_id = $1 ORDER BY id', [id]),
  ]);
  const { cotacoes, preco_pedido: precoPedido, valor_posto: valorPosto, ...x } = e;
  const out = {
    ...x, codigo: E.codigoCurto(e.hash), lista_fotos: [
      ...doItem.rows.map((f) => ({ url: `/api/inventory/assets/${f.asset_id}/photos/${f.id}/file`, asset_id: String(f.asset_id) })),
      ...doChamado.rows.map((f) => ({ url: `/api/tickets/${f.ticket_id}/attachments/${f.id}/file`, asset_id: null })),
      ...soltas.rows.map((f) => ({ url: `/api/entregas/foto/${f.id}`, item: f.item }))],
    conferencia: await selo.conferir(id), pode_anular: isMaster(user) && !e.anulada_em, ve_valor: veValor(user),
  };
  // o QR do comprovante leva para esta página, com o código que saiu no papel: se um dia forem diferentes, a tela avisa
  if (e.hash) { out.link = `${base}/app.html#/entregas/${e.id}?codigo=${e.hash.slice(0, 16)}`; out.qr = await QRCode.toString(out.link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }); }
  if (veValor(user)) out.orcamento = { posto: valorPosto === null ? null : Number(valorPosto), preco_pedido: precoPedido === null ? null : Number(precoPedido), cotacoes: (cotacoes || []).map((c) => ({ loja: c.loja, modelo: c.modelo, preco: c.preco, link: c.link, escolhida: !!c.escolhida, por_nome: c.por_nome || null })) };
  return out;
}

async function foto(id, user) {
  const p = [numero(id) || 0]; const w = alcance(user, p);
  const f = (await query(`SELECT f.storage_path, f.mime_type FROM entrega_fotos f JOIN entregas e ON e.id = f.entrega_id WHERE f.id = $1${w}`, p)).rows[0];
  if (!f || !podeVer(user)) return null;
  const arquivo = path.join(config.uploadsDir, 'entregas', 'fotos', path.basename(f.storage_path));
  return fs.existsSync(arquivo) ? { arquivo, tipo: f.mime_type } : null;
}

async function porValor(id, v, user) {
  if (!veValor(user)) throw erro(403, 'Só o Administrador Mestre vê e muda o valor.');
  const n = v === null || v === undefined || v === '' ? null : Number(String(v).replace(',', '.'));
  if (n !== null && (!Number.isFinite(n) || n < 0 || n >= 1e10)) throw erro(422, 'Valor inválido.', { campo: 'valor' });
  const r = await query('UPDATE entregas SET valor = $2 WHERE id = $1 RETURNING id', [numero(id) || 0, n]);
  if (!r.rows.length) throw erro(404, 'Entrega não encontrada.');
}

async function anular(id, motivo, user) {
  if (!isMaster(user)) throw erro(403, 'Só o Administrador Mestre anula uma entrega.');
  const m = limpa(motivo, 300);
  if (!m) throw erro(422, 'Escreva por que a entrega está sendo anulada.', { campo: 'motivo' });
  const r = await query('UPDATE entregas SET anulada_em = now(), anulada_por = $2, anulada_motivo = $3 WHERE id = $1 AND anulada_em IS NULL RETURNING id', [numero(id) || 0, user.id, m]);
  if (!r.rows.length) throw erro(409, 'Esta entrega não existe ou já foi anulada.');
}

module.exports = { podeVer, podeRegistrar, preparo, procurar, registrar, lista, uma, foto, porValor, anular, VALOR, ITENS, FOTOS, DE };
