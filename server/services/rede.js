// ---------------------------------------------------------------------
// Teste de internet: é a rede do posto? (09/12/2026)
//   O navegador manda o IP público que a Cloudflare viu no teste. A Central compara com a rede conhecida do posto
//   (locais_rede: o IP e a operadora, aprendidos no primeiro teste feito no Wi-Fi ou no cabo por quem é do posto;
//   a TI confirma ou esquece). A operadora (número do sistema autônomo, ASN, e o nome) vem do registro oficial de IPs
//   do Brasil, o Registro.br (RDAP), só quando precisa comparar; fica 24 h em memória.
//   Resultado de cada teste:
//     confirmada       mesmo IP da rede do posto
//     mesma_operadora  outro IP, mas da mesma operadora (IP dinâmico): conta, com aviso
//     diferente        outra operadora: não é a rede do posto, o teste não conta (desconsiderado)
//     aprendida        o posto não tinha rede: este teste registrou
//     sem_referencia   o posto não tem rede e quem testou não é do posto (não registra)
//     nao_verificada   o navegador não mandou o IP
//   LGPD: o IP fica guardado só como a rede do posto (dado da empresa). No teste fica só o resultado e o nome da
//   operadora; o IP de um teste que não bateu (pode ser o celular de alguém) não é guardado.
// ---------------------------------------------------------------------
const net = require('net');
const { query } = require('../db');

// nomes curtos das operadoras mais comuns (pelo ASN); as outras ficam com o nome do registro
const APELIDOS = { 18881: 'Vivo', 26599: 'Vivo', 27699: 'Vivo', 28573: 'Claro', 4230: 'Claro', 26615: 'TIM', 7738: 'Oi', 8167: 'Oi', 16735: 'Algar' };
const cache = new Map(); // ip -> { em, v }

// o nome do registro sem o sufixo da empresa (LTDA, EIRELI, S.A., ME, EPP)
const limparNome = (n) => String(n || '').trim().replace(/[\s,.-]+(LTDA|EIRELI|S\/?A|S\.A|ME|EPP)\.?$/i, '').replace(/[\s,.-]+(LTDA|EIRELI|S\/?A|S\.A|ME|EPP)\.?$/i, '').trim();
const ipValido = (ip) => { const s = String(ip || '').trim(); return net.isIP(s) ? s : null; };

// guarda a resposta: a operadora por 24 h; "não achei" (IP de fora do Brasil) por 1 h; uma falha (lento, fora do ar,
//   muitos pedidos) não fica guardada, para a próxima tentar de novo
async function provedorDoIp(ip) {
  const c = cache.get(ip);
  if (c && Date.now() < c.ate) return c.v;
  for (let tentativa = 0; tentativa < 2; tentativa += 1) {
    try {
      const r = await fetch(`https://rdap.registro.br/ip/${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/rdap+json' } });
      if (r.ok) {
        const j = await r.json();
        const reg = (j.entities || []).find((e) => (e.roles || []).includes('registrant')) || {};
        const fn = (((reg.vcardArray || [])[1] || []).find((x) => x[0] === 'fn') || [])[3];
        const asn = Number(j.nicbr_autnum) || null;
        const v = { asn, provedor: (APELIDOS[asn] || limparNome(fn) || (asn ? `AS${asn}` : '')).slice(0, 120) || null };
        if (cache.size > 500) cache.clear();
        cache.set(ip, { ate: Date.now() + 24 * 3600 * 1000, v });
        return v;
      }
      await r.arrayBuffer().catch(() => {});
      if (r.status === 404) { cache.set(ip, { ate: Date.now() + 3600 * 1000, v: null }); return null; }
      console.warn(`[rede] Registro.br respondeu ${r.status}`);
    } catch (e) { console.warn(`[rede] Registro.br sem resposta (${e.name})`); }
    if (tentativa === 0) await new Promise((x) => setTimeout(x, 1000));
  }
  return null;
}

// compara o teste com a rede conhecida do posto (e aprende, se for o caso)
//   confiavel: quem testou é do posto (usuário do local ou com o cadastro nesse local)
async function avaliar({ locId, ip, conexao, confiavel }) {
  if (!locId || conexao === 'movel') return { resultado: null, provedor: null };
  const meuIp = ipValido(ip);
  if (!meuIp) return { resultado: 'nao_verificada', provedor: null };
  const { rows: refs } = await query('SELECT * FROM locais_rede WHERE location_id = $1 ORDER BY id', [locId]);
  // rede do posto guardada sem a operadora (o registro não respondeu na hora): completa agora
  for (const ref of refs.filter((x) => !x.asn)) {
    const pr = await provedorDoIp(ref.ip);
    if (pr && pr.asn) { await query('UPDATE locais_rede SET asn = $2, provedor = $3 WHERE id = $1', [ref.id, pr.asn, pr.provedor]); ref.asn = pr.asn; ref.provedor = pr.provedor; }
  }
  const igual = refs.find((r) => r.ip === meuIp);
  if (igual) {
    await query('UPDATE locais_rede SET ultimo_visto = now(), testes = testes + 1 WHERE id = $1', [igual.id]);
    return { resultado: 'confirmada', provedor: igual.provedor };
  }
  if (!refs.length && !confiavel) return { resultado: 'sem_referencia', provedor: null };
  const p = await provedorDoIp(meuIp);
  if (!refs.length) {
    await query('INSERT INTO locais_rede (location_id, ip, asn, provedor) VALUES ($1, $2, $3, $4)', [locId, meuIp, p && p.asn, p && p.provedor]);
    return { resultado: 'aprendida', provedor: p && p.provedor };
  }
  const mesma = p && p.asn ? refs.find((r) => Number(r.asn) === Number(p.asn)) : null;
  if (mesma) {
    // IP dinâmico: quem é do posto atualiza o IP conhecido (o próximo teste daqui confirma)
    if (confiavel) await query('UPDATE locais_rede SET ip = $2, ultimo_visto = now(), testes = testes + 1 WHERE id = $1', [mesma.id, meuIp]);
    return { resultado: 'mesma_operadora', provedor: mesma.provedor || p.provedor };
  }
  return { resultado: 'diferente', provedor: p && p.provedor };
}

module.exports = { avaliar, provedorDoIp, ipValido, limparNome };
