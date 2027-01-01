// npm run versionar-banco -- "o que mudou": dá um número novo à estrutura do banco e acerta a versão do sistema
//   (o número do meio do package.json). Sem mudança na estrutura, não faz nada.
const fs = require('fs');
const path = require('path');
const banco = require('./bancoVersao');

const nota = process.argv.slice(2).join(' ').trim();
const lista = banco.ler();
const ultima = lista[lista.length - 1];
const imp = banco.impressao();
if (ultima && ultima.impressao === imp) {
  console.log(`A estrutura não mudou: continua no banco ${ultima.numero}.`);
  process.exit(0);
}
if (!nota) {
  console.error('Diga o que mudou: npm run versionar-banco -- "coluna nova em ..."');
  process.exit(1);
}
const numero = (ultima ? ultima.numero : 0) + 1;
lista.push({ numero, data: new Date().toLocaleDateString('sv-SE'), impressao: imp, nota });
fs.writeFileSync(banco.ARQUIVO, `${JSON.stringify(lista, null, 2)}\n`);
let versao = '';
for (const [arq, vezes] of [['package.json', 1], ['package-lock.json', 2]]) {
  const p = path.join(__dirname, '..', arq);
  if (!fs.existsSync(p)) continue;
  let n = 0;
  const s = fs.readFileSync(p, 'utf8').replace(/("version": ")(\d+)\.\d+\.\d+(")/g, (tudo, a, maior, c) => {
    n += 1; if (n > vezes) return tudo;
    versao = `${maior}.${numero}.0`; return `${a}${versao}${c}`;
  });
  fs.writeFileSync(p, s);
}
console.log(`Banco ${numero}, sistema v${versao}: ${nota}`);
