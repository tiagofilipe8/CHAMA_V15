// Versão do sistema: aparece no fim do menu e vai junto em cada feedback (03/12/2026).
//   texto: "v<versão do package.json> · <commit curto>"; data: quando essa versão foi feita (a data do commit).
//   No Render o commit vem da variável RENDER_GIT_COMMIT (o próprio Render preenche a cada publicação);
//   na máquina local, do git. Sem o programa git instalado (ex.: só o GitHub Desktop), lê direto a pasta .git:
//   o commit pelo HEAD e a data pela última vez que o ramo mudou (commit ou pull = a atualização do sistema).
//   Sem nada disso, a data é quando o servidor ligou.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { version } = require('../package.json');

const raiz = path.join(__dirname, '..');
const git = (args) => execFileSync('git', args, { cwd: raiz, stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 }).toString().trim();

// sem o programa git: o commit e a data direto dos arquivos da pasta .git
function pelaPastaGit() {
  try {
    const dir = path.join(raiz, '.git');
    const head = fs.readFileSync(path.join(dir, 'HEAD'), 'utf8').trim();
    if (/^[0-9a-f]{40}$/i.test(head)) return { commit: head.slice(0, 7), data: fs.statSync(path.join(dir, 'HEAD')).mtime };
    const ref = (head.match(/^ref:\s*(.+)$/) || [])[1];
    if (!ref) return null;
    const arq = path.join(dir, ref);
    if (fs.existsSync(arq)) return { commit: fs.readFileSync(arq, 'utf8').trim().slice(0, 7), data: fs.statSync(arq).mtime };
    const packed = fs.readFileSync(path.join(dir, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
    return packed ? { commit: packed.slice(0, 7), data: fs.statSync(path.join(dir, 'packed-refs')).mtime } : null;
  } catch {
    return null;
  }
}

function lerVersao() {
  if (process.env.RENDER_GIT_COMMIT) return { commit: process.env.RENDER_GIT_COMMIT.slice(0, 7), data: null };
  try {
    const commit = git(['rev-parse', '--short=7', 'HEAD']);
    let data = null;
    try { data = new Date(git(['show', '-s', '--format=%cI', 'HEAD'])); } catch { /* sem a data */ }
    if (commit) return { commit, data: data && !Number.isNaN(data.getTime()) ? data : null };
  } catch { /* sem o programa git */ }
  return pelaPastaGit() || { commit: '', data: null };
}

const lida = lerVersao();
const ligouEm = new Date();
module.exports = {
  texto: lida.commit ? `v${version} · ${lida.commit}` : `v${version}`,
  versao: `v${version}`,
  commit: lida.commit,
  // a data desta versão (ou, sem como saber, quando o servidor ligou)
  data: (lida.data || ligouEm).toISOString(),
};
