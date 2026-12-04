// ---------------------------------------------------------------------
// CNPJ das Localizações (02/12/2026): a integração do SGO acha o local do gerente por ele.
//   Guardado só com os 14 caracteres, sem pontuação. Aceita o CNPJ numérico e o alfanumérico da Receita
//   (desde julho de 2026: 12 letras ou números + 2 dígitos verificadores; cada caractere vale o código dele - 48).
// ---------------------------------------------------------------------
const valor = (c) => c.charCodeAt(0) - 48;

function digito(base) {
  const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const soma = [...base].reduce((s, c, i) => s + valor(c) * pesos[i], 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

// tira pontos, barra, traço e espaços; letras em maiúsculas
const normalizar = (v) => String(v ?? '').toUpperCase().replace(/[\s./-]/g, '');

function valido(c) {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
  const d1 = digito(c.slice(0, 12));
  const d2 = digito(c.slice(0, 12) + d1);
  return c.slice(12) === `${d1}${d2}`;
}

// 11222333000181 -> 11.222.333/0001-81
const formatar = (c) => (c && c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c || '');

// para cadastro: undefined = não mexe · null = sem CNPJ · texto = válido · NaN = inválido
function ler(v) {
  if (v === undefined) return undefined;
  const c = normalizar(v);
  if (!c) return null;
  return valido(c) ? c : NaN;
}

module.exports = { normalizar, valido, formatar, ler };
