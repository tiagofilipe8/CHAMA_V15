const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const config = require('../config');
const settingsStore = require('./settingsStore');

const readline = require('readline');
const { pipeline } = require('stream/promises');

const execFileP = promisify(execFile);
const backupsDir = config.backupsDir;

const { query } = require('../db');
const banco = require('../bancoVersao');
const versao = require('../versao');
const inventario = require('./inventario');

// backup-AAAAMMDD-HHMMSS-v1.1.0-banco1.sql (banco de antes dos números: -banco-sem-numero; os arquivos de antes de 22/12/2026 não têm a versão no nome)
const NAME_RE = /^backup-\d{8}(-\d{6})?(-v\d+\.\d+\.\d+)?(-banco(\d+|-sem-numero))?\.sql$/;
const MARCA = '-- Anotação: ';

function ensureDir() {
  if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });
}

function pgDumpPath() {
  if (process.env.PG_DUMP_PATH && fs.existsSync(process.env.PG_DUMP_PATH)) return process.env.PG_DUMP_PATH;
  return pgBin('pg_dump');
}

// psql do mesmo PostgreSQL (para importar)
function psqlPath() {
  if (process.env.PSQL_PATH && fs.existsSync(process.env.PSQL_PATH)) return process.env.PSQL_PATH;
  if (process.env.PG_DUMP_PATH) {
    const p = path.join(path.dirname(process.env.PG_DUMP_PATH), process.platform === 'win32' ? 'psql.exe' : 'psql');
    if (fs.existsSync(p)) return p;
  }
  return pgBin('psql');
}

function pgBin(nome) {
  const programDirs = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.ProgramW6432,
  ].filter(Boolean);
  for (const pf of programDirs) {
    const base = path.join(pf, 'PostgreSQL');
    let versions = [];
    try { versions = fs.readdirSync(base); } catch {}
    for (const v of [...versions].sort().reverse()) {
      const p = path.join(base, v, 'bin', `${nome}.exe`);
      if (fs.existsSync(p)) return p;
    }
  }
  return nome;
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function safeName(n) {
  const base = path.basename(String(n || ''));
  return NAME_RE.test(base) ? base : null;
}

function filePath(name) {
  return path.join(backupsDir, name);
}

// { motivo, nota, por }: vão na anotação do começo do arquivo
async function createBackup(op = {}) {
  ensureDir();
  const anotacao = await anotar(op);
  let name = nomeNovo(anotacao);
  // dois backups no mesmo segundo nao podem se sobrescrever: o ".parcial" guarda o lugar enquanto o pg_dump trabalha
  for (;;) {
    try {
      if (fs.existsSync(filePath(name))) throw Object.assign(new Error('existe'), { code: 'EEXIST' });
      fs.closeSync(fs.openSync(`${filePath(name)}.parcial`, 'wx'));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      await new Promise((ok) => setTimeout(ok, 1000));
      name = nomeNovo(anotacao);
    }
  }
  const file = filePath(name);
  const cru = `${file}.parcial`; // só vira backup depois de completo e anotado
  const args = [
    '-h', config.db.host,
    '-p', String(config.db.port),
    '-U', config.db.user,
    '-d', config.db.name,
    '--format=plain',
    '--exclude-schema=preview_*', // copias da Visualizacao de cargos
    '--no-owner',
    '--no-privileges',
    '--clean',
    '--if-exists',
    '-f', cru,
  ];
  try {
    await execFileP(pgDumpPath(), args, {
      env: { ...process.env, PGPASSWORD: config.db.password },
      timeout: 600000,
    });
    fs.writeFileSync(file, cabecalho(anotacao));
    await pipeline(fs.createReadStream(cru), fs.createWriteStream(file, { flags: 'a' }));
  } catch (e) {
    try { fs.unlinkSync(file); } catch { /* nem começou */ }
    throw e;
  } finally {
    try { fs.unlinkSync(cru); } catch { /* o pg_dump não chegou a criar */ }
  }
  const st = fs.statSync(file);
  return { name, size: st.size, created_at: st.mtime.toISOString(), anotacao, situacao: situacaoDe(anotacao) };
}

// ---------------- A anotação (22/12/2026) ----------------
//   Vai em comentários no começo do próprio .sql: a versão do sistema e a do banco, quando, por quem, por quê e a nota.
//   Fica no arquivo mesmo depois de baixado ou levado para outro computador, e a importação confere antes de trocar o banco.
const MOTIVOS = { manual: 'Gerado em Configurações', automatico: 'Automático do dia', antes_de_importar: 'Antes de importar outro banco', atualizacao: 'Antes de atualizar o servidor' };
async function anotar({ motivo = 'manual', nota = '', por = null } = {}) {
  const [v, chave, n] = await Promise.all([
    banco.doBanco(query),
    query("SELECT 1 FROM settings WHERE key = 'inventario.enabled'").then((r) => r.rows.length > 0), // sem a chave, o banco é de antes dela
    query(`SELECT (SELECT count(*) FROM tickets)::int AS chamados, (SELECT count(*) FROM users)::int AS usuarios,
                  (SELECT count(*) FROM assets)::int AS itens_inventario`).then((r) => r.rows[0]),
  ]);
  return {
    sistema: versao.versao, commit: versao.commit || null, banco: v ? v.numero : null, impressao: v ? v.impressao : null,
    em: new Date().toISOString(), motivo: MOTIVOS[motivo] ? motivo : 'manual', por: por || null,
    nota: String(nota || '').trim().replace(/\s+/g, ' ').slice(0, 300) || null, ...n, inventario_ligado: chave ? await inventario.ligado() : null,
  };
}
const conta = (n, um, varios) => `${n} ${Number(n) === 1 ? um : varios}`;
function cabecalho(a) {
  const quando = new Date(a.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  return [
    '-- Backup da Central de Serviços',
    `-- Sistema ${a.sistema}${a.commit ? ` (${a.commit})` : ''} · Banco ${a.banco ?? 'sem número'} · ${quando}${a.por ? ` · ${a.por}` : ''}`,
    `-- ${MOTIVOS[a.motivo]}${a.nota ? `: ${a.nota}` : ''}`,
    `-- ${conta(a.chamados, 'chamado', 'chamados')}, ${conta(a.usuarios, 'usuário', 'usuários')}, ${conta(a.itens_inventario, 'item', 'itens')} no inventário${a.inventario_ligado === null ? '' : ` (${a.inventario_ligado ? 'ligado' : 'desligado'})`}`,
    `${MARCA}${JSON.stringify(a)}`, '', '',
  ].join('\n');
}
function lerAnotacao(arquivo) {
  let fd;
  try {
    fd = fs.openSync(arquivo, 'r');
    const b = Buffer.alloc(8192);
    const linha = b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)).split(/\r?\n/).find((l) => l.startsWith(MARCA));
    const a = linha ? JSON.parse(linha.slice(MARCA.length)) : null;
    return a && typeof a === 'object' ? a : null;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
// o banco do backup diante do que este sistema usa: 'igual', 'antigo' (é atualizado ao voltar), 'novo' (precisa de um sistema mais novo) ou 'sem'
function situacaoDe(a) {
  if (!a || !Number.isInteger(a.banco)) return 'sem';
  const n = banco.atual().numero;
  return a.banco === n ? 'igual' : a.banco < n ? 'antigo' : 'novo';
}
// o número é o do banco que está sendo salvo, não o que este sistema espera
const nomeNovo = (a) => `backup-${stamp()}-${versao.versao}-banco${Number.isInteger(a.banco) ? a.banco : '-sem-numero'}.sql`;

// a versão do sistema e a do banco lado a lado, com as versões por que este banco passou
async function versoes() {
  const v = banco.atual();
  const h = await query('SELECT numero, sistema, nota, aplicada_em FROM banco_versoes ORDER BY id DESC LIMIT 30').then((r) => r.rows).catch(() => []);
  const doBanco = await banco.doBanco(query);
  return { sistema: versao.versao, commit: versao.commit || null, data: versao.data, banco: v.numero, banco_nota: v.nota,
    aplicada: doBanco, confere: !!doBanco && doBanco.numero === v.numero && doBanco.impressao === v.impressao, historico: h };
}

function listBackups() {
  ensureDir();
  return fs.readdirSync(backupsDir)
    .filter((n) => n.endsWith('.sql'))
    .map((n) => {
      const st = fs.statSync(filePath(n));
      const anotacao = lerAnotacao(filePath(n));
      return { name: n, size: st.size, created_at: st.mtime.toISOString(), anotacao, situacao: situacaoDe(anotacao) };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// ---------------- Importar (restaurar) um backup ----------------
//   Aceita so o SQL gerado pelo pg_dump (o "Gerar backup agora" daqui ou um pg_dump manual).
//   Antes de tudo gera um backup automatico do banco atual. A troca roda numa transacao so:
//   se der qualquer erro, o banco fica exatamente como estava.
//   Por seguranca, recusa comandos do psql (linhas com "\") e comandos que mexem fora do banco.
const PROIBIDO = /^\s*(COPY\b[^;]*\bPROGRAM\b|ALTER\s+SYSTEM|(CREATE|ALTER|DROP)\s+(ROLE|USER|DATABASE|TABLESPACE)\b|CREATE\s+(OR\s+REPLACE\s+)?(FUNCTION|PROCEDURE)\b[^;]*\bLANGUAGE\s+(c|plpython|plperlu|plsh)|LOAD\s)/i;

// apaga tudo que e do sistema no esquema public (sem tocar nas extensoes, que podem ser de outro dono)
const LIMPAR = `DO $limpar$ DECLARE r record; BEGIN
  FOR r IN SELECT nspname FROM pg_namespace WHERE nspname ~ '^preview_[0-9]+$' LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', r.nspname);
  END LOOP;
  FOR r IN SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e') LOOP
    EXECUTE format('DROP %s IF EXISTS public.%I CASCADE',
      CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE'
                     WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END, r.relname);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || r.f || ' CASCADE';
  END LOOP;
  FOR r IN SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname = 'public' AND t.typtype IN ('e','d')
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e') LOOP
    EXECUTE format('DROP TYPE IF EXISTS public.%I CASCADE', r.typname);
  END LOOP;
END $limpar$;`;

// Le o arquivo enviado, confere e grava uma copia "limpa" pronta para o psql
async function prepararImportacao(origem, destino) {
  const entrada = fs.createReadStream(origem, { encoding: 'utf8' });
  const linhas = readline.createInterface({ input: entrada, crlfDelay: Infinity });
  const saida = fs.createWriteStream(destino, { encoding: 'utf8' });
  const escrever = (t) => new Promise((ok) => { if (!saida.write(t)) saida.once('drain', ok); else ok(); });
  let n = 0; let ehDump = false; let temChamados = false; let emCopy = false; let erro = null;
  await escrever(`${LIMPAR}\n`);
  try {
    for await (const linha of linhas) {
      n += 1;
      if (n === 1 && linha.charCodeAt(0) === 0xfeff) { erro = 'O arquivo foi salvo com BOM; gere de novo pelo pg_dump.'; break; }
      if (n <= 30 && /^-- PostgreSQL database dump/.test(linha)) ehDump = true;
      if (emCopy) {
        if (linha === '\\.') emCopy = false;
        await escrever(`${linha}\n`);
        continue;
      }
      if (/^COPY\s.+\sFROM\s+stdin;\s*$/i.test(linha)) { emCopy = true; await escrever(`${linha}\n`); continue; }
      if (linha.startsWith('\\')) {
        if (/^\\(restrict|unrestrict)\b/.test(linha)) continue; // protecao do pg_dump novo; a conferencia e feita aqui
        erro = `Linha ${n}: comando do psql não permitido (${linha.slice(0, 30)}).`; break;
      }
      if (/^SET\s+transaction_timeout\b/i.test(linha)) continue; // nao existe antes do PostgreSQL 17
      if (/^(DROP\s+EXTENSION|COMMENT\s+ON\s+EXTENSION)\b/i.test(linha)) continue; // extensoes ficam como estao
      if (/^CREATE\s+TABLE\s+(public\.)?tickets\s*\(/i.test(linha)) temChamados = true;
      if (PROIBIDO.test(linha)) { erro = `Linha ${n}: comando não permitido num backup (${linha.slice(0, 40)}).`; break; }
      await escrever(`${linha}\n`);
    }
  } finally {
    linhas.close(); entrada.destroy();
    await new Promise((ok) => saida.end(ok));
  }
  if (!erro && !ehDump) erro = 'Este arquivo não é um backup do PostgreSQL (pg_dump em SQL).';
  if (!erro && emCopy) erro = 'O arquivo está incompleto (terminou no meio dos dados).';
  if (!erro && !temChamados) erro = 'Este backup não é do sistema de chamados (não tem a tabela de chamados).';
  if (erro) { try { fs.unlinkSync(destino); } catch { /* ok */ } throw Object.assign(new Error(erro), { publico: true }); }
}

let importando = false;
async function importBackup(origem, { por = null } = {}) {
  if (importando) throw Object.assign(new Error('Já tem uma importação em andamento.'), { publico: true });
  importando = true;
  ensureDir();
  const limpo = path.join(backupsDir, `_importar-${stamp()}.sql`);
  try {
    const a = lerAnotacao(origem);
    if (situacaoDe(a) === 'novo') {
      throw Object.assign(new Error(`Este backup é do banco ${a.banco} (sistema ${a.sistema}) e esta Central usa o banco ${banco.atual().numero} (sistema ${versao.versao}). Atualize a Central antes de importar.`), { publico: true });
    }
    await prepararImportacao(origem, limpo);
    const seguranca = await createBackup({ motivo: 'antes_de_importar', por }); // copia do banco atual antes de trocar
    try {
      await execFileP(psqlPath(), [
        '-X', '-q', '--single-transaction', '-v', 'ON_ERROR_STOP=1',
        '-h', config.db.host, '-p', String(config.db.port), '-U', config.db.user, '-d', config.db.name,
        '-f', limpo,
      ], { env: { ...process.env, PGPASSWORD: config.db.password }, timeout: 1800000, maxBuffer: 20 * 1024 * 1024 });
    } catch (err) {
      const msg = String(err.stderr || err.message || err).split('\n').find((l) => /ERRO|ERROR/i.test(l)) || String(err.message || err);
      const limpa = msg.replace(/^psql:.*?:\d+:\s*/, '').trim(); // tira o caminho do arquivo no servidor
      throw Object.assign(new Error(`A importação falhou e o banco não foi alterado. ${limpa.slice(0, 300)}`), { publico: true, seguranca: seguranca.name });
    }
    // completa o banco importado com o que esta versao do sistema precisa (mesmo passo do "npm run init")
    let avisoInit = null;
    try {
      await execFileP(process.execPath, [path.join(__dirname, '..', 'init.js')], { cwd: path.join(__dirname, '..', '..'), timeout: 600000 });
    } catch (err) {
      avisoInit = 'O banco foi importado, mas a atualização da estrutura falhou. Rode "npm run init" no servidor.';
      console.error('[backup] init depois da importação:', err.message);
    }
    try { await settingsStore.getAll(true); } catch { /* recarrega depois */ }
    return { ok: true, seguranca: seguranca.name, aviso: avisoInit };
  } finally {
    importando = false;
    try { fs.unlinkSync(limpo); } catch { /* ja removido */ }
  }
}

async function deleteBackup(name) {
  const safe = safeName(name);
  if (!safe) throw new Error('Nome de backup inválido.');
  await fs.promises.unlink(filePath(safe));
}

// ---------------- Backup automatico diario ----------------
let timer = null;
let lastRunDay = null;

async function maybeAutoBackup() {
  try {
    const s = await settingsStore.getAll();
    if (!s['backup.auto_enabled']) return;
    const hour = parseInt(s['backup.auto_hour'] || '3', 10);
    if (Number.isNaN(hour)) return;
    const now = new Date();
    if (now.getHours() !== hour) return;
    const day = now.toISOString().slice(0, 10);
    if (lastRunDay === day) return;
    lastRunDay = day;
    const info = await createBackup({ motivo: 'automatico' });
    console.log(`[backup] backup automático criado: ${info.name} (${info.size} bytes)`);
  } catch (err) {
    console.error('[backup] erro no backup automático:', err.message);
  }
}

function startScheduler() {
  if (timer) return;
  timer = setInterval(maybeAutoBackup, 60 * 1000);
  if (timer.unref) timer.unref();
}

module.exports = {
  createBackup,
  versoes,
  lerAnotacao,
  situacaoDe,
  listBackups,
  deleteBackup,
  importBackup,
  prepararImportacao,
  safeName,
  filePath,
  startScheduler,
  backupsDir,
};