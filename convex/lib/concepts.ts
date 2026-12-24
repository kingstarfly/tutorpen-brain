// Deterministic concept models for Singapore primary maths. Each concept can
// solve an instance, name the classic wrong path, and breed isomorphic twins.
import {
  add,
  div,
  evaluate,
  isInteger,
  mul,
  rat,
  show,
  sub,
  type Rational,
} from './rational';

export type FractionRemainder = {
  concept: 'fraction_of_remainder';
  whole: number;
  f1: [number, number];
  f2: [number, number];
};
export type TwoKinds = {
  concept: 'two_kinds_total';
  count: number;
  total: number;
  perA: number;
  perB: number;
};
export type Expression = { concept: 'expression'; expression: string };
export type ProblemSpec = FractionRemainder | TwoKinds | Expression;

export type MisconceptionId =
  | 'fraction_of_remainder_vs_whole'
  | 'ignored_second_constraint'
  | 'arithmetic_slip'
  | 'none';

export const misconceptions: Record<
  MisconceptionId,
  { label: string; plain: string; dinnerPrompt: string }
> = {
  fraction_of_remainder_vs_whole: {
    label: 'Fraction of remainder vs. whole',
    plain:
      'Takes the second fraction from the starting amount instead of from what is left.',
    dinnerPrompt:
      'Cut a pizza or a fruit together. Give away a quarter, then ask: "If I give you a third of what is left, a third of what, exactly?" Let your child point to the whole before any numbers.',
  },
  ignored_second_constraint: {
    label: 'Checks one clue, not both',
    plain:
      'Finds numbers that fit the head count but stops before testing the second total.',
    dinnerPrompt:
      'Count chairs and stools at home: "There are 6 seats and 22 legs. Is 3 and 3 right? How do we know?" Ask for both checks out loud.',
  },
  arithmetic_slip: {
    label: 'Calculation slip',
    plain: 'The method fits, but one calculation does not balance.',
    dinnerPrompt:
      'Ask your child to read one working line aloud and estimate first: "Should this be more or less than 20?" Estimating before computing catches slips.',
  },
  none: {
    label: 'Sound working',
    plain: 'No recurring misconception was seen.',
    dinnerPrompt:
      'Ask your child to teach you one step: "Why did you do that first?" Explaining keeps a sound method strong.',
  },
};

export type Solution = {
  answer: Rational;
  /** Arithmetic the verifier must reproduce, in order. `expr` uses only + - * / ( ). */
  checks: { id: string; label: string; expr: string; expected: string }[];
  /** What the classic misconception would give, when the concept has one. */
  trap?: { misconception: MisconceptionId; expr: string; value: string };
};

const frac = ([n, d]: [number, number]) => rat(n, d);
const positiveInt = (n: number) => Number.isSafeInteger(n) && n > 0;

export function validSpec(spec: ProblemSpec): boolean {
  try {
    if (spec.concept === 'expression') {
      evaluate(spec.expression);
      return true;
    }
    if (spec.concept === 'fraction_of_remainder') {
      const ok = ([n, d]: [number, number]) =>
        positiveInt(n) && positiveInt(d) && n < d && d <= 12;
      return (
        positiveInt(spec.whole) &&
        spec.whole <= 100_000 &&
        ok(spec.f1) &&
        ok(spec.f2)
      );
    }
    return (
      [spec.count, spec.total, spec.perA, spec.perB].every(positiveInt) &&
      spec.perA !== spec.perB &&
      spec.count <= 10_000 &&
      spec.perA <= 100 &&
      spec.perB <= 100
    );
  } catch {
    return false;
  }
}

export function solve(spec: ProblemSpec): Solution | null {
  if (!validSpec(spec)) return null;
  if (spec.concept === 'expression') {
    const answer = evaluate(spec.expression);
    return {
      answer,
      checks: [
        {
          id: 'answer',
          label: 'Answer',
          expr: spec.expression,
          expected: show(answer),
        },
      ],
    };
  }
  if (spec.concept === 'fraction_of_remainder') {
    const whole = rat(spec.whole);
    const first = mul(whole, frac(spec.f1));
    const left = sub(whole, first);
    const second = mul(left, frac(spec.f2));
    const answer = sub(left, second);
    const f = (x: [number, number]) => `(${x[0]}/${x[1]})`;
    const w = spec.whole;
    const trapValue = sub(left, mul(whole, frac(spec.f2)));
    return {
      answer,
      checks: [
        {
          id: 'first',
          label: 'First share',
          expr: `${w} * ${f(spec.f1)}`,
          expected: show(first),
        },
        {
          id: 'left',
          label: 'Left after the first share',
          expr: `${w} - ${w} * ${f(spec.f1)}`,
          expected: show(left),
        },
        {
          id: 'second',
          label: 'Second share (of what is left)',
          expr: `(${w} - ${w} * ${f(spec.f1)}) * ${f(spec.f2)}`,
          expected: show(second),
        },
        {
          id: 'answer',
          label: 'Left at the end',
          expr: `(${w} - ${w} * ${f(spec.f1)}) * (1 - ${f(spec.f2)})`,
          expected: show(answer),
        },
      ],
      trap: {
        misconception: 'fraction_of_remainder_vs_whole',
        expr: `${w} - ${w} * ${f(spec.f1)} - ${w} * ${f(spec.f2)}`,
        value: show(trapValue),
      },
    };
  }
  // a + b = count, a*perA + b*perB = total  =>  a = (total - perB*count) / (perA - perB)
  const { count, total, perA, perB } = spec;
  const a = div(rat(total - perB * count), rat(perA - perB));
  const b = sub(rat(count), a);
  if (!isInteger(a) || !isInteger(b) || a.n < 0n || b.n < 0n) return null;
  return {
    answer: a,
    checks: [
      {
        id: 'answer',
        label: 'First kind',
        expr: `(${total} - ${perB} * ${count}) / (${perA} - ${perB})`,
        expected: show(a),
      },
      {
        id: 'count',
        label: 'Both kinds add to the count',
        expr: `${show(a)} + ${show(b)}`,
        expected: `${count}`,
      },
      {
        id: 'total',
        label: 'Both kinds give the total',
        expr: `${show(a)} * ${perA} + ${show(b)} * ${perB}`,
        expected: show(add(mul(a, rat(perA)), mul(b, rat(perB)))),
      },
    ],
  };
}

// --- Isomorphic twins -------------------------------------------------------

/** Small deterministic PRNG so a twin can be regenerated and re-proven from its seed. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(rand: () => number, items: readonly T[]): T =>
  items[Math.floor(rand() * items.length)];

const fractionStories = [
  { who: 'Devi', item: 'seashells', a: 'Hana', b: 'Imran', verb: 'gives' },
  { who: 'Kai', item: 'marbles', a: 'Lina', b: 'Omar', verb: 'gives' },
  { who: 'Priya', item: 'bookmarks', a: 'Ravi', b: 'Siti', verb: 'gives' },
  { who: 'Wei', item: 'curry puffs', a: 'Zara', b: 'Tom', verb: 'sells' },
] as const;
const kindStories = [
  { place: 'At a farm', a: 'goats', b: 'hens', unit: 'legs', pa: 4, pb: 2 },
  {
    place: 'In a car park',
    a: 'cars',
    b: 'motorcycles',
    unit: 'wheels',
    pa: 4,
    pb: 2,
  },
  {
    place: 'At a hawker centre',
    a: 'tables',
    b: 'stools',
    unit: 'legs',
    pa: 4,
    pb: 3,
  },
] as const;

export type Twin = {
  spec: ProblemSpec;
  seed: number;
  question: string[];
  answer: string;
  answerUnit: string;
  solution: Solution;
};

const fractionText = ([n, d]: [number, number]) => `${n}/${d}`;

/**
 * Same concept, new numbers and a new story. Every twin is solved by the
 * deterministic model above; the caller must still run `solution.checks`
 * through the verifier before showing the answer key.
 */
export function generateTwin(spec: ProblemSpec, seed: number): Twin | null {
  const rand = mulberry32(seed);
  for (let attempt = 0; attempt < 200; attempt++) {
    if (spec.concept === 'fraction_of_remainder') {
      const d1 = pick(rand, [3, 4, 5, 6, 8]);
      const d2 = pick(rand, [2, 3, 4, 5]);
      const whole = d1 * d2 * (2 + Math.floor(rand() * 9));
      const f1: [number, number] = [1, d1];
      const f2: [number, number] = [d2 > 2 && rand() < 0.3 ? 2 : 1, d2];
      const twin: FractionRemainder = {
        concept: 'fraction_of_remainder',
        whole,
        f1,
        f2,
      };
      if (whole === spec.whole || whole > 240) continue;
      const solution = solve(twin);
      // The trap must give a different whole number, or the twin cannot tell
      // the misconception apart from sound reasoning.
      if (
        !solution ||
        !solution.checks.every((c) => /^\d+$/.test(c.expected)) ||
        !solution.trap ||
        solution.trap.value === show(solution.answer) ||
        !/^\d+$/.test(solution.trap.value)
      )
        continue;
      const s = pick(rand, fractionStories);
      return {
        spec: twin,
        seed,
        question: [
          `${s.who} has ${whole} ${s.item}. ${s.who} ${s.verb} ${fractionText(f1)} of them to ${s.a}.`,
          `Then ${s.who} ${s.verb} ${fractionText(f2)} of the remaining ${s.item} to ${s.b}.`,
          `How many ${s.item} does ${s.who} have left?`,
        ],
        answer: show(solution.answer),
        answerUnit: s.item,
        solution,
      };
    }
    if (spec.concept === 'two_kinds_total') {
      const s = pick(rand, kindStories);
      const a = 2 + Math.floor(rand() * 7);
      const b = 2 + Math.floor(rand() * 7);
      if (a === b) continue;
      const twin: TwoKinds = {
        concept: 'two_kinds_total',
        count: a + b,
        total: a * s.pa + b * s.pb,
        perA: s.pa,
        perB: s.pb,
      };
      if (twin.count === spec.count && twin.total === spec.total) continue;
      const solution = solve(twin);
      if (!solution) continue;
      return {
        spec: twin,
        seed,
        question: [
          `${s.place}, there are ${twin.count} ${s.a} and ${s.b}.`,
          `There are ${twin.total} ${s.unit} altogether.`,
          `How many ${s.a} are there?`,
        ],
        answer: show(solution.answer),
        answerUnit: s.a,
        solution,
      };
    }
    if (spec.concept !== 'expression') return null;
    // Nudge every number, keep the structure, and keep the result a whole number.
    const expression = spec.expression.replace(/\d+/g, (n) =>
      Number(n) < 2 ? n : `${Number(n) + 1 + Math.floor(rand() * 4)}`,
    );
    const twin: Expression = { concept: 'expression', expression };
    const solution = expression === spec.expression ? null : solve(twin);
    if (!solution || !isInteger(solution.answer) || solution.answer.n < 0n)
      continue;
    return {
      spec: twin,
      seed,
      question: [
        `Work out ${expression.replace(/\*/g, '×').replace(/\//g, '÷')}.`,
        'Estimate first, then calculate and check.',
      ],
      answer: show(solution.answer),
      answerUnit: '',
      solution,
    };
  }
  return null;
}
