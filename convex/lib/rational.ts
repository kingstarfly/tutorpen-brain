// Exact rational arithmetic and a safe expression evaluator. No eval, no floats.
export type Rational = { n: bigint; d: bigint };

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};
export function rat(n: bigint | number, d: bigint | number = 1n): Rational {
  let nn = BigInt(n);
  let dd = BigInt(d);
  if (dd === 0n) throw new Error('Division by zero');
  if (dd < 0n) [nn, dd] = [-nn, -dd];
  const g = gcd(nn, dd) || 1n;
  return { n: nn / g, d: dd / g };
}
export const add = (a: Rational, b: Rational) =>
  rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rational, b: Rational) =>
  rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rational, b: Rational) => rat(a.n * b.n, a.d * b.d);
export const div = (a: Rational, b: Rational) => rat(a.n * b.d, a.d * b.n);
export const eq = (a: Rational, b: Rational) => a.n === b.n && a.d === b.d;
export const isInteger = (a: Rational) => a.d === 1n;
export const show = (a: Rational) => (a.d === 1n ? `${a.n}` : `${a.n}/${a.d}`);
export const toNumber = (a: Rational) => Number(a.n) / Number(a.d);

const VULGAR: Record<string, string> = {
  '½': '(1/2)',
  '⅓': '(1/3)',
  '⅔': '(2/3)',
  '¼': '(1/4)',
  '¾': '(3/4)',
  '⅕': '(1/5)',
  '⅖': '(2/5)',
  '⅗': '(3/5)',
  '⅘': '(4/5)',
  '⅙': '(1/6)',
  '⅚': '(5/6)',
  '⅛': '(1/8)',
  '⅜': '(3/8)',
  '⅝': '(5/8)',
  '⅞': '(7/8)',
};

/** The only characters a normalized expression may contain. Also enforced before any expression reaches Python. */
export const SAFE_EXPRESSION = /^[0-9+\-*/(). ]{1,200}$/;

/**
 * Turn a handwritten-style expression ("⅓ of 48", "60 ÷ 5", "4 x 2") into
 * plain + - * / ( ) arithmetic. Returns null when anything else is left over
 * (units, words, variables), so unreadable lines are never "verified".
 */
export function normalizeExpression(raw: string): string | null {
  let s = raw.trim();
  for (const [k, v] of Object.entries(VULGAR)) {
    // A mixed number ("1½") is the whole plus the fraction, not a product.
    s = s.replace(
      new RegExp(`(\\d+)\\s*${k}`, 'g'),
      (_m, whole: string) => `(${whole}+${v.slice(1, -1)})`,
    );
    s = s.split(k).join(v);
  }
  s = s
    .replace(/[×✕·]/g, '*')
    .replace(/(?<=[\d)\s])[xX](?=[\s(\d])/g, '*')
    .replace(/[÷:]/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/\bof\b/gi, '*')
    .replace(/[$,]/g, '')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)')
    .replace(/\s+/g, ' ')
    .trim();
  return SAFE_EXPRESSION.test(s) && /\d/.test(s) ? s : null;
}

export function evaluate(expression: string): Rational {
  if (!SAFE_EXPRESSION.test(expression)) throw new Error('Unsafe expression');
  const tokens = expression.match(/\d+(?:\.\d+)?|[+\-*/()]/g) ?? [];
  if (tokens.join('') !== expression.replace(/\s+/g, ''))
    throw new Error('Unreadable expression');
  let i = 0;
  const peek = () => tokens[i];
  const primary = (): Rational => {
    const t = tokens[i++];
    if (t === undefined) throw new Error('Unexpected end');
    if (t === '(') {
      const value = sum();
      if (tokens[i++] !== ')') throw new Error('Missing )');
      return value;
    }
    if (t === '-') return sub(rat(0), primary());
    if (t === '+') return primary();
    if (!/^\d/.test(t)) throw new Error(`Unexpected ${t}`);
    const [whole, frac = ''] = t.split('.');
    return rat(BigInt(whole + frac), 10n ** BigInt(frac.length));
  };
  const product = (): Rational => {
    let left = primary();
    while (peek() === '*' || peek() === '/' || peek() === '(') {
      // "2(3)" is implicit multiplication.
      const op = peek() === '(' ? '*' : tokens[i++];
      const right = primary();
      left = op === '*' ? mul(left, right) : div(left, right);
    }
    return left;
  };
  function sum(): Rational {
    let left = product();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[i++];
      const right = product();
      left = op === '+' ? add(left, right) : sub(left, right);
    }
    return left;
  }
  const value = sum();
  if (i !== tokens.length) throw new Error('Trailing input');
  return value;
}

export function parseRational(text: string): Rational | null {
  const m = /^(-?\d+)(?:\/(\d+))?$/.exec(text.trim());
  if (!m || m[2] === '0') return null;
  return rat(BigInt(m[1]), m[2] ? BigInt(m[2]) : 1n);
}

export type EquationVerdict =
  | { status: 'true'; sides: string[]; value: string }
  | { status: 'false'; sides: string[]; values: string[] }
  | { status: 'unparsed' };

/** Split "60 ÷ 5 = 12 stars" into arithmetic sides (units after a number are dropped). */
export function equationSides(line: string): string[] | null {
  const parts = line.split('=');
  if (parts.length < 2) return null;
  const sides: string[] = [];
  for (const part of parts) {
    const stripped = part
      .replace(/^[\s]*(?:step\s*\d+[:.)]?|\(?[a-z]\)|\d+[.)])\s+/i, '')
      .replace(/(?<=[\d)⅓½¼¾⅕⅔⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*[a-zA-Z][a-zA-Z ]*\.?\s*$/, '');
    const normalized = normalizeExpression(stripped);
    if (!normalized) return null;
    sides.push(normalized);
  }
  return sides;
}

export function checkEquation(line: string): EquationVerdict {
  const sides = equationSides(line);
  if (!sides) return { status: 'unparsed' };
  try {
    const values = sides.map(evaluate);
    return values.every((v) => eq(v, values[0]))
      ? { status: 'true', sides, value: show(values[0]) }
      : { status: 'false', sides, values: values.map(show) };
  } catch {
    return { status: 'unparsed' };
  }
}
