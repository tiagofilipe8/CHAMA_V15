// ---------------------------------------------------------------------
// SEFAZ MG: está no ar? (Consulta Operacional, 09/12/2026)
//   Só fontes oficiais, sem certificado digital e sem mandar dado nenhum (CNPJ, nota, pessoa):
//   - portal_nfe_mg: a página pública "Disponibilidade" do Portal Nacional da NF-e (Receita / ENCAT), linha MG
//     e a da contingência SVC-AN. É a própria SEFAZ que testa os serviços (verde, amarelo, vermelho).
//   - nfce_mg e nfe_mg: o servidor da SEFAZ MG que recebe as notas (NFC-e do caixa e NF-e) responde? Abre a conexão
//     segura e vê se ele atende; sem o certificado da empresa ele recusa logo depois, o que já mostra que está no ar.
//   A cada 5 minutos (e no "Verificar agora", no máximo 1 vez por minuto) grava em sefaz_checagens e guarda 7 dias.
// ---------------------------------------------------------------------
const tls = require('tls');
const { query } = require('../db');

const PORTAL = 'https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx';
const SERVIDORES = { nfce_mg: 'nfce.fazenda.mg.gov.br', nfe_mg: 'nfe.fazenda.mg.gov.br' };
const LENTO_MS = 3000; // servidor que leva mais de 3 s para responder conta como lento
const INTERVALO = 5 * 60 * 1000;
const NOMES = {
  'Autorização4': 'Autorização (emitir a nota)',
  'Retorno Autorização4': 'Retorno da autorização',
  'Inutilização4': 'Inutilização de numeração',
  'Consulta Protocolo4': 'Consulta da nota',
  'Status Serviço4': 'Status do serviço',
  'Consulta Cadastro4': 'Consulta de cadastro',
  'Recepção Evento4': 'Eventos (cancelamento, carta de correção)',
};
const PRINCIPAIS = ['Autorização4', 'Retorno Autorização4', 'Status Serviço4'];

const limpar = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&#233;/g, 'é').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// a página do portal pede um cookie (redireciona com AspxAutoDetectCookieSupport): segue os redirecionamentos levando o cookie
// (10/12/2026) com o https do Node, e não mais o fetch: num servidor o fetch dava só "fetch failed", sem o motivo.
//   - IPv4 e 15 s de espera; o motivo exato do erro (código) fica gravado na leitura.
//   - A verificação do certificado continua ligada. O portal usa a cadeia nova do Let's Encrypt (YR2 > Root YR > ISRG
//     Root X1) e um Node antigo não conhece o Root YR: os intermediários públicos vão junto (server/certs), para o Node
//     completar a cadeia até a ISRG Root X1, que ele já conhece.
const https = require('https');
const fs = require('fs');
const path = require('path');
let CAS = null;
function cas() {
  if (CAS) return CAS;
  let extras = [];
  try {
    const pem = fs.readFileSync(path.join(__dirname, '..', 'certs', 'portal-nfe-intermediarios.pem'), 'utf8');
    extras = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
  } catch { /* sem o arquivo: só as raízes do Node */ }
  CAS = [...tls.rootCertificates, ...extras];
  return CAS;
}
function pedir(url, cookies) {
  return new Promise((ok, falha) => {
    const u = new URL(url);
    const req = https.request({
      host: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: 'GET', family: 4, servername: u.hostname,
      ca: cas(), timeout: 15000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Central de Servicos; consulta de disponibilidade)', Accept: 'text/html',
        Cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; '),
      },
    }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes).toString('utf8') }));
      res.on('error', falha);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('não respondeu em 15 s'), { code: 'TIMEOUT' })));
    req.on('error', falha);
    req.end();
  });
}
async function baixarPortal(url0 = PORTAL) {
  let url = url0; const cookies = {};
  for (let i = 0; i < 6; i += 1) {
    const r = await pedir(url, cookies);
    [].concat(r.headers['set-cookie'] || []).forEach((c) => { const [kv] = String(c).split(';'); const p = kv.indexOf('='); if (p > 0) cookies[kv.slice(0, p).trim()] = kv.slice(p + 1).trim(); });
    if (r.status >= 300 && r.status < 400 && r.headers.location) { url = new URL(r.headers.location, url).toString(); continue; }
    if (r.status !== 200) throw new Error(`portal respondeu ${r.status}`);
    return r.corpo;
  }
  throw new Error('portal: redirecionamentos demais');
}

// lê a tabela "Visão Geral de Disponibilidade": as colunas e as linhas MG e SVC-AN
function lerTabela(html) {
  const i = html.indexOf('>MG</td>');
  if (i < 0) throw new Error('portal: linha MG não encontrada');
  const t0 = html.lastIndexOf('<table', i);
  const tabela = html.slice(t0, html.indexOf('</table>', i));
  const colunas = [...tabela.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => limpar(m[1]));
  const linha = (sigla) => {
    const tr = [...tabela.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]).find((x) => new RegExp(`<td[^>]*>\\s*${sigla}\\s*</td>`).test(x));
    if (!tr) return null;
    const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    return colunas.slice(1).map((c, k) => {
      const cor = (/bola_(verde|amarela|vermelha)/.exec(tds[k + 1] || '') || [])[1] || '';
      return { chave: c, nome: NOMES[c] || c.replace(/4$/, ''), cor };
    }).filter((s) => NOMES[s.chave]);
  };
  const cap = /Última Verificação:\s*([\d/]+\s+[\d:]+)/.exec(html);
  return { mg: linha('MG'), svc: linha('SVC-AN'), verificado_portal: cap ? cap[1] : null };
}

async function checarPortal() {
  const t0 = Date.now();
  try {
    const d = lerTabela(await baixarPortal());
    const principais = d.mg.filter((s) => PRINCIPAIS.includes(s.chave));
    const situacao = principais.some((s) => s.cor === 'vermelha') ? 'falha'
      : d.mg.some((s) => s.cor === 'vermelha' || s.cor === 'amarela') ? 'lento' : 'ok';
    return { alvo: 'portal_nfe_mg', situacao, ms: Date.now() - t0, detalhe: d };
  } catch (e) {
    // o motivo exato (ex.: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY: ...", "ENOTFOUND", "TIMEOUT"), para a ORCIM ver na tela
    const motivo = `${e.code ? `${e.code}: ` : ''}${String(e.message || e)}${e.cause ? ` (${e.cause.code || e.cause.message || ''})` : ''}`;
    return { alvo: 'portal_nfe_mg', situacao: 'sem_leitura', ms: Date.now() - t0, detalhe: { erro: motivo.slice(0, 240) } };
  }
}

// o servidor responde? (conexão segura; o "handshake failure" sem certificado também é resposta)
function sondar(alvo, host) {
  return new Promise((fim) => {
    const t0 = Date.now(); let feito = false;
    const acabar = (situacao, detalhe) => { if (feito) return; feito = true; try { s.destroy(); } catch { /* já fechou */ } const ms = Date.now() - t0; fim({ alvo, situacao: situacao === 'ok' && ms > LENTO_MS ? 'lento' : situacao, ms, detalhe: { host, ...detalhe } }); };
    const s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 12000 });
    s.on('secureConnect', () => acabar('ok', { resposta: 'conexão aceita' }));
    s.on('error', (e) => {
      const m = String(e.code || '') + ' ' + String(e.message || '');
      if (/ALERT|HANDSHAKE|alert|handshake/.test(m)) acabar('ok', { resposta: 'respondeu (pede o certificado da empresa)' });
      else acabar('falha', { resposta: (e.code || 'erro').toString().slice(0, 60) });
    });
    s.on('timeout', () => acabar('falha', { resposta: 'não respondeu em 12 s' }));
  });
}

let rodando = null;
let ultima = 0;
async function checar() {
  if (rodando) return rodando;
  rodando = (async () => {
    try {
      const res = await Promise.all([checarPortal(), ...Object.entries(SERVIDORES).map(([a, h]) => sondar(a, h))]);
      for (const r of res) {
        await query('INSERT INTO sefaz_checagens (alvo, situacao, ms, detalhe) VALUES ($1, $2, $3, $4)', [r.alvo, r.situacao, r.ms, JSON.stringify(r.detalhe || {})]);
      }
      await query("DELETE FROM sefaz_checagens WHERE created_at < now() - interval '7 days'");
      ultima = Date.now();
      return res;
    } finally { rodando = null; }
  })();
  return rodando;
}

// resumo para a tela: a última leitura de cada alvo, se ficou instável na última hora e as últimas 24 h
async function resumo() {
  const { rows } = await query(
    `SELECT alvo, situacao, ms, detalhe, created_at FROM sefaz_checagens
      WHERE created_at > now() - interval '24 hours' ORDER BY created_at`);
  const porAlvo = {};
  for (const r of rows) (porAlvo[r.alvo] = porAlvo[r.alvo] || []).push(r);
  const umaHora = Date.now() - 60 * 60 * 1000;
  const montar = (alvo) => {
    const l = porAlvo[alvo] || [];
    const ult = l[l.length - 1] || null;
    const hora = l.filter((r) => new Date(r.created_at).getTime() >= umaHora);
    let estado = 'sem_dados';
    if (ult) {
      if (ult.situacao === 'sem_leitura') estado = 'sem_leitura';
      else if (ult.situacao === 'falha') estado = 'fora';
      else if (ult.situacao === 'lento' || hora.some((r) => r.situacao === 'falha' || r.situacao === 'lento')) estado = 'instavel';
      else estado = 'ok';
    }
    return {
      alvo, estado,
      ultima: ult ? { situacao: ult.situacao, ms: ult.ms, detalhe: ult.detalhe, em: ult.created_at } : null,
      falhas_hora: hora.filter((r) => r.situacao === 'falha').length,
      falhas_24h: l.filter((r) => r.situacao === 'falha').length,
      lentas_24h: l.filter((r) => r.situacao === 'lento').length,
      leituras_24h: l.length,
      linha: l.map((r) => ({ em: r.created_at, s: r.situacao, ms: r.ms })),
    };
  };
  return { alvos: { portal_nfe_mg: montar('portal_nfe_mg'), nfce_mg: montar('nfce_mg'), nfe_mg: montar('nfe_mg') }, intervalo_min: INTERVALO / 60000 };
}

const idadeUltima = () => (ultima ? Date.now() - ultima : Infinity);

let timer = null;
function startScheduler() {
  if (timer || process.env.SEFAZ_MONITOR_DISABLED === '1') return;
  timer = setInterval(() => { checar().catch(() => {}); }, INTERVALO);
  if (timer.unref) timer.unref();
  setTimeout(() => { checar().catch(() => {}); }, 15000).unref?.();
}

module.exports = { checar, resumo, idadeUltima, startScheduler, lerTabela, baixarPortal };
