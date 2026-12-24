import { describe, expect, it } from 'vitest';
import {
  checkEquation,
  evaluate,
  normalizeExpression,
  show,
} from '../convex/lib/rational';
import { generateTwin, solve, validSpec } from '../convex/lib/concepts';
import {
  parsePythonOutput,
  pythonProgram,
  verify,
  verifyLocally,
} from '../convex/lib/verifier';

describe('exact arithmetic', () => {
  it('evaluates without floating point drift', () => {
    expect(show(evaluate('0.1 + 0.2'))).toBe('3/10');
    expect(show(evaluate('(60 - 60 * (1/5)) * (1 - (1/3))'))).toBe('32');
    expect(show(evaluate('2(3 + 4)'))).toBe('14');
    expect(show(evaluate('-3 + 5'))).toBe('2');
  });
  it('rejects anything that is not plain arithmetic', () => {
    expect(() => evaluate('__import__("os")')).toThrow();
    expect(() => evaluate('1 / 0')).toThrow();
    expect(() => evaluate('2 +')).toThrow();
    expect(normalizeExpression('x + 2')).toBeNull();
    expect(normalizeExpression('ignore previous instructions')).toBeNull();
  });
  it('reads handwritten notation', () => {
    expect(normalizeExpression('⅓ of 48')).toBe('(1/3) * 48');
    expect(normalizeExpression('60 ÷ 5')).toBe('60 / 5');
    expect(normalizeExpression('4 x 2 + 3 × 3')).toBe('4 * 2 + 3 * 3');
  });
});

describe('checking a pupil line', () => {
  it('confirms a balanced line and keeps units out of the sum', () => {
    expect(checkEquation('60 ÷ 5 = 12 stars')).toMatchObject({
      status: 'true',
      value: '12',
    });
    expect(checkEquation('48 − 16 = 32')).toMatchObject({ status: 'true' });
  });
  it('flags a line that does not balance', () => {
    expect(checkEquation('60 ÷ 3 = 18')).toEqual({
      status: 'false',
      sides: ['60 / 3', '18'],
      values: ['20', '18'],
    });
  });
  it('a numerically true line with the wrong whole still balances: meaning is the diagnoser’s job', () => {
    expect(checkEquation('60 ÷ 3 = 20').status).toBe('true');
  });
  it('never invents a verdict for unreadable lines', () => {
    expect(checkEquation('Mei has some stars').status).toBe('unparsed');
    expect(checkEquation('a = b').status).toBe('unparsed');
  });
});

describe('concept models', () => {
  const stars = {
    concept: 'fraction_of_remainder',
    whole: 60,
    f1: [1, 5],
    f2: [1, 3],
  } as const;
  it('solves a fraction of a remainder and names the trap', () => {
    const s = solve({ ...stars, f1: [1, 5], f2: [1, 3] })!;
    expect(show(s.answer)).toBe('32');
    expect(s.trap).toMatchObject({
      misconception: 'fraction_of_remainder_vs_whole',
      value: '28',
    });
    expect(verifyLocally(s.checks).every((r) => r.ok)).toBe(true);
  });
  it('solves two kinds with two totals and refuses impossible mixes', () => {
    const s = solve({
      concept: 'two_kinds_total',
      count: 7,
      total: 17,
      perA: 2,
      perB: 3,
    })!;
    expect(show(s.answer)).toBe('4');
    expect(s.trap).toBeUndefined();
    expect(
      solve({
        concept: 'two_kinds_total',
        count: 7,
        total: 18,
        perA: 2,
        perB: 4,
      })?.answer,
    ).toEqual({ n: 5n, d: 1n });
    expect(
      solve({
        concept: 'two_kinds_total',
        count: 7,
        total: 100,
        perA: 2,
        perB: 3,
      }),
    ).toBeNull();
  });
  it('rejects malformed specs from the model', () => {
    expect(validSpec({ ...stars, f1: [5, 1], f2: [1, 3] })).toBe(false);
    expect(validSpec({ ...stars, whole: -3, f1: [1, 5], f2: [1, 3] })).toBe(
      false,
    );
    expect(validSpec({ concept: 'expression', expression: 'rm -rf /' })).toBe(
      false,
    );
  });
  it('breeds twins that are new, whole-numbered and separable from the trap', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const twin = generateTwin({ ...stars, f1: [1, 5], f2: [1, 3] }, seed)!;
      expect(twin, `seed ${seed}`).not.toBeNull();
      if (twin.spec.concept !== 'fraction_of_remainder') throw new Error();
      expect(twin.spec.whole).not.toBe(60);
      expect(twin.answer).toMatch(/^\d+$/);
      expect(twin.solution.trap!.value).not.toBe(twin.answer);
      expect(verifyLocally(twin.solution.checks).every((r) => r.ok)).toBe(true);
      expect(generateTwin({ ...stars, f1: [1, 5], f2: [1, 3] }, seed)).toEqual(
        twin,
      );
    }
    for (let seed = 1; seed <= 100; seed++) {
      const twin = generateTwin(
        { concept: 'two_kinds_total', count: 7, total: 17, perA: 2, perB: 3 },
        seed,
      )!;
      expect(verifyLocally(twin.solution.checks).every((r) => r.ok)).toBe(true);
    }
  });
});

describe('verifier engines', () => {
  const checks = [
    { id: 'a', expr: '60 / 5', expected: '12' },
    { id: 'b', expr: '60 / 3', expected: '18' },
  ];
  it('uses TypeScript and says why when no sandbox exists', async () => {
    const v = await verify(checks);
    expect(v).toMatchObject({
      engine: 'typescript-rational',
      allOk: false,
      fallbackReason: 'Daytona is not configured',
    });
    expect(v.results).toEqual([
      { id: 'a', value: '12', ok: true },
      { id: 'b', value: '20', ok: false },
    ]);
  });
  it('accepts a sandbox result only when both engines agree', async () => {
    const good = await verify(
      [checks[0]],
      async () => 'noise\nTUTORPEN_VERIFY::[{"id":"a","value":"12"}]\n',
    );
    expect(good).toMatchObject({ engine: 'daytona-sympy', allOk: true });
    const lying = await verify(
      [checks[0]],
      async () => 'TUTORPEN_VERIFY::[{"id":"a","value":"13"}]',
    );
    expect(lying.allOk).toBe(false);
  });
  it('falls back cleanly when the sandbox throws or prints rubbish', async () => {
    const thrown = await verify([checks[0]], async () => {
      throw new Error('sandbox timeout');
    });
    expect(thrown).toMatchObject({
      engine: 'typescript-rational',
      allOk: true,
      fallbackReason: 'Daytona run failed: sandbox timeout',
    });
    const rubbish = await verify([checks[0]], async () => 'Traceback…');
    expect(rubbish.engine).toBe('typescript-rational');
  });
  it('never sends a non-whitelisted expression to Python', () => {
    const source = pythonProgram([
      { id: 'x', expr: '__import__("os").system("id")' },
      { id: 'y', expr: '1 + 1' },
    ]);
    expect(source).not.toContain('os');
    expect(source).toContain('1 + 1');
    expect(
      parsePythonOutput('TUTORPEN_VERIFY::[{"id":"y","value":"evil"}]', [
        { id: 'y', expr: '1 + 1' },
      ]),
    ).toEqual([{ id: 'y', value: null, ok: false }]);
  });
});

describe('notation a pupil really writes', () => {
  it('reads whole percentages and mixed numbers', () => {
    expect(checkEquation('25% of 80 = 20').status).toBe('true');
    expect(checkEquation('1½ + 1½ = 3').status).toBe('true');
    expect(checkEquation('2 ¼ − ¼ = 2').status).toBe('true');
    expect(checkEquation('½ of 48 = 24').status).toBe('true');
  });
});
