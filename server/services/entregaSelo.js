// ---------------------------------------------------------------------
// Código de verificação da entrega (23/12/2026): um SHA-256 do comprovante inteiro.
//   Entra na conta: a data, a empresa, o local, o pedido, os itens (com a etiqueta e, desde 28/12/2026, o modelo e com quem ficou), quem recebeu (nome, cargo e telefone),
//   quem entregou, a observação e o conteúdo de cada foto e da rubrica. Trocar qualquer um deles muda o código.
//   O código é calculado na hora de gravar e guardado com o texto que deu origem a ele. "Conferir" refaz a conta com o que
//   está no sistema agora e diz o que mudou. O valor em dinheiro NÃO entra: só o administrador vê, e pode ser posto depois.
//   O que ele prova: que nada mudou desde a entrega. A prova mais forte é o código que saiu no PDF ou no celular de quem recebeu.
// ---------------------------------------------------------------------
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const config = require('../config');
const { query } = require('../db');

const PASTA = path.join(config.uploadsDir, 'entregas');
const RAIZ = path.dirname(config.uploadsDir);
const sha = (dado) => crypto.createHash('sha256').update(dado).digest('hex');
async function shaDoArquivo(arquivo) {
  try { return sha(await fs.promises.readFile(arquivo)); } catch { return 'ausente'; }
}
// storage_path é gravado como "uploads/…": vale a pasta de envios configurada
const doEnvio = (p) => path.join(config.uploadsDir, String(p || '').replace(/^\/?uploads\//, ''));

const NOMES = {
  em: 'a data', empresa: 'a empresa', local: 'o local', pedido: 'o número do pedido', itens: 'os itens', recebeu: 'quem recebeu',
  entregue_por: 'quem entregou', observacao: 'a observação', fotos: 'as fotos', rubrica: 'a assinatura',
};

// o comprovante como está agora, sempre na mesma ordem (a conta depende da ordem)
async function conteudo(q, id) {
  const e = (await q(`SELECT e.*, to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS em FROM entregas e WHERE e.id = $1`, [id])).rows[0];
  if (!e) return null;
  const arq = (await q(`SELECT storage_path FROM asset_photos WHERE entrega_id = $1
    UNION ALL SELECT storage_path FROM ticket_attachments WHERE entrega_id = $1
    UNION ALL SELECT storage_path FROM entrega_fotos WHERE entrega_id = $1`, [id])).rows;
  const fotos = (await Promise.all(arq.map((a) => shaDoArquivo(doEnvio(a.storage_path))))).sort();
  return {
    linha: e,
    dados: {
      versao: 1, entrega: String(e.id), em: e.em, empresa: e.empresa_nome || null, local: e.local_nome || null, pedido: e.pedido_num ? String(e.pedido_num) : null,
      itens: (e.itens || []).map((i) => ({ nome: i.nome, qtd: Number(i.qtd) || 1, un: i.un || 'un', etiqueta: i.etiqueta || null, ...(i.modelo ? { modelo: i.modelo } : {}), ...(i.setor ? { setor: i.setor } : {}), ...(i.pessoa ? { pessoa: i.pessoa } : {}) })),
      recebeu: { nome: e.recebeu_nome || null, cargo: e.recebeu_cargo || null, telefone: e.recebeu_telefone || null },
      entregue_por: e.entregue_por_nome || null, observacao: e.observacao || null,
      fotos, rubrica: e.assinatura ? await shaDoArquivo(path.join(PASTA, path.basename(e.assinatura))) : null,
    },
  };
}

// grava o código (dentro da transação da entrega, com as fotos já no lugar)
async function selar(q, id) {
  const c = await conteudo(q, id);
  const texto = JSON.stringify(c.dados); const hash = sha(texto);
  await q('UPDATE entregas SET hash = $2, hash_texto = $3 WHERE id = $1', [id, hash, texto]);
  return hash;
}

// refaz a conta agora: { situacao: 'confere' | 'mudou' | 'sem_codigo', hash, mudou: ['a rubrica', …] }
async function conferir(id) {
  const c = await conteudo(query, id);
  if (!c) return null;
  const { hash, hash_texto: texto } = c.linha;
  if (!hash) return { situacao: 'sem_codigo', hash: null, mudou: [] };
  const mudou = [];
  if (sha(String(texto || '')) !== hash) mudou.push('o código guardado');
  let antes = {}; try { antes = JSON.parse(texto); } catch { /* já entrou como "o código guardado" */ }
  Object.keys(NOMES).forEach((k) => { if (JSON.stringify(antes[k] ?? null) !== JSON.stringify(c.dados[k] ?? null)) mudou.push(NOMES[k]); });
  const sumiram = c.dados.fotos.filter((f) => f === 'ausente').length + Math.max(0, (antes.fotos || []).length - c.dados.fotos.length);
  return { situacao: mudou.length ? 'mudou' : 'confere', hash, mudou, fotos_que_faltam: sumiram, conferido_em: new Date().toISOString() };
}

module.exports = { selar, conferir, sha, RAIZ };
