// Turns an untrusted model reading into what the pupil sees. The model may
// transcribe and point; every number and every verdict comes from the verifier.
import { z } from 'zod';
import {
  misconceptions,
  solve,
  validSpec,
  type MisconceptionId,
  type ProblemSpec,
  type Solution,
} from './concepts';
import { checkEquation, eq, parseRational, show, evaluate } from './rational';
import type { Check } from './verifier';

const unit = z.number().min(0).max(1);
export const ReadingSchema = z.object({
  question: z.string().max(600),
  lines: z
    .array(
      z.object({
        text: z.string().max(160),
        box: z.array(unit).length(4),
        /** The pupil crossed this line out: abandoned work, never a slip. */
        struck: z.boolean().optional(),
      }),
    )
    .max(14),
  firstWrongLine: z.number().int().min(0).max(13).nullable(),
  misconception: z.enum([
    'fraction_of_remainder_vs_whole',
    'ignored_second_constraint',
    'arithmetic_slip',
    'none',
  ]),
  concept: z.enum([
    'fraction_of_remainder',
    'two_kinds_total',
    'expression',
    'other',
  ]),
  /** Numbers copied from the printed question, in the order the concept needs. */
  numbers: z.array(z.number().int().min(0).max(100000)).max(6),
  expression: z.string().max(200).nullable(),
  pupilAnswer: z.string().max(20).nullable(),
  pointingQuestion: z.string().max(240),
  observation: z.string().max(240),
  uncertain: z.boolean(),
});
export type Reading = z.infer<typeof ReadingSchema>;

export function specFromReading(reading: Reading): ProblemSpec | null {
  const n = reading.numbers;
  let spec: ProblemSpec | null = null;
  if (reading.concept === 'fraction_of_remainder' && n.length >= 5)
    spec = {
      concept: 'fraction_of_remainder',
      whole: n[0],
      f1: [n[1], n[2]],
      f2: [n[3], n[4]],
    };
  else if (reading.concept === 'two_kinds_total' && n.length >= 4)
    spec = {
      concept: 'two_kinds_total',
      count: n[0],
      total: n[1],
      perA: n[2],
      perB: n[3],
    };
  else if (reading.concept === 'expression' && reading.expression)
    spec = { concept: 'expression', expression: reading.expression };
  return spec && validSpec(spec) ? spec : null;
}

const clampBox = (b: number[]): number[] => {
  const x = Math.min(Math.max(b[0], 0), 1);
  const y = Math.min(Math.max(b[1], 0), 1);
  return [
    x,
    y,
    Math.min(Math.max(b[2], 0.02), 1 - x),
    Math.min(Math.max(b[3], 0.02), 1 - y),
  ].map((v) => Math.round(v * 1000) / 1000);
};

const hintTemplates: Record<MisconceptionId, string> = {
  fraction_of_remainder_vs_whole:
    'Look at the line I circled. Which amount is this fraction a part of: what there was at the start, or what was left?',
  ignored_second_constraint:
    'Your numbers fit one clue. Which other clue in the question can you test them against?',
  arithmetic_slip:
    'Your method fits. Try the circled line again slowly: does it balance when you check it another way?',
  none: 'Every calculation I could check on your page balances. Can you tell me why you chose your first step?',
};

/** A model-written hint may point; it may not calculate or introduce numbers. */
export function safeHint(candidate: string, transcript: string): string | null {
  const text = candidate.trim().replace(/\s+/g, ' ');
  if (text.length < 12 || text.length > 220 || !text.includes('?')) return null;
  if (/[=×÷*]|https?:|\bthe answer\b/i.test(text)) return null;
  const seen = new Set(transcript.match(/\d+/g) ?? []);
  for (const number of text.match(/\d+/g) ?? [])
    if (!seen.has(number)) return null;
  return text;
}

export type Diagnosis = {
  spec: ProblemSpec | null;
  solution: Solution | null;
  lines: {
    text: string;
    box: number[];
    check: 'true' | 'false' | 'unparsed';
  }[];
  callouts: { box: number[]; label: string; tone: 'look' | 'sound' }[];
  firstWrongLine: number | null;
  misconception: MisconceptionId;
  misconceptionProven: boolean;
  hint: string;
  observation: string;
  uncertain: boolean;
  /** Everything the verifier must reproduce before any of the above is shown as checked. */
  checks: Check[];
};

export function diagnose(reading: Reading): Diagnosis {
  const lines = reading.lines
    .filter((l) => l.text.trim())
    .map((l) => {
      const verdict = l.struck
        ? ({ status: 'unparsed' } as const)
        : checkEquation(l.text);
      return { text: l.text.trim(), box: clampBox(l.box), verdict };
    });
  const spec = specFromReading(reading);
  const solution = spec ? solve(spec) : null;
  const pupil = reading.pupilAnswer
    ? parseRational(reading.pupilAnswer.replace(/[^\d/-]/g, ''))
    : null;
  const checks: Check[] = [];
  lines.forEach((l, i) => {
    if (l.verdict.status === 'unparsed') return;
    l.verdict.sides.forEach((expr, j) =>
      checks.push({
        id: `line${i}.${j}`,
        expr,
        expected: show(evaluate(expr)),
      }),
    );
  });
  for (const c of solution?.checks ?? [])
    checks.push({ id: `key.${c.id}`, expr: c.expr, expected: c.expected });
  if (solution?.trap)
    checks.push({
      id: 'trap',
      expr: solution.trap.expr,
      expected: solution.trap.value,
    });

  // Two kinds: a whole-number answer that fits the count but not the total is
  // proof the second clue was never tested.
  let missedTotal = false;
  if (spec?.concept === 'two_kinds_total' && solution && pupil) {
    const guess = Number(pupil.n);
    if (
      pupil.d === 1n &&
      guess >= 0 &&
      guess <= spec.count &&
      !eq(pupil, solution.answer)
    ) {
      const expr = `${guess} * ${spec.perA} + ${spec.count - guess} * ${spec.perB}`;
      const total = evaluate(expr);
      // If the working already computes that total, the clue was tested.
      const tested = lines.some(
        (l) =>
          l.verdict.status !== 'unparsed' &&
          // A worked sum, not a bare number that happens to match.
          l.verdict.sides.some(
            (side) => /[+*]/.test(side) && eq(evaluate(side), total),
          ),
      );
      if (!tested) {
        missedTotal = true;
        checks.push({ id: 'pupil.total', expr, expected: show(total) });
      }
    }
  }

  const firstFalse = lines.findIndex((l) => l.verdict.status === 'false');
  const modelLine =
    reading.firstWrongLine !== null && reading.firstWrongLine < lines.length
      ? reading.firstWrongLine
      : null;
  const trapValue = solution?.trap ? parseRational(solution.trap.value) : null;

  let misconception: MisconceptionId = reading.misconception;
  let proven = false;
  let firstWrongLine = modelLine;
  const unreadable = reading.uncertain || lines.length === 0;

  if (unreadable) {
    misconception = 'none';
    firstWrongLine = null;
  } else if (
    solution &&
    pupil &&
    eq(pupil, solution.answer) &&
    firstFalse < 0
  ) {
    // The verifier reproduced the pupil's answer: never flag sound work.
    misconception = 'none';
    proven = true;
    firstWrongLine = null;
  } else if (firstFalse >= 0) {
    // A line that does not balance is certain; it explains a wrong answer
    // before any misconception does.
    misconception = 'arithmetic_slip';
    proven = true;
    firstWrongLine = firstFalse;
  } else if (solution?.trap && pupil && trapValue && eq(pupil, trapValue)) {
    misconception = solution.trap.misconception;
    proven = true;
    firstWrongLine ??= lines.length - 1;
  } else if (missedTotal && firstFalse < 0) {
    misconception = 'ignored_second_constraint';
    proven = true;
    firstWrongLine ??= lines.length - 1;
  } else if (misconception === 'arithmetic_slip' || firstWrongLine === null) {
    // The model claims a slip no line shows, or names no line: not enough to point.
    misconception = 'none';
    firstWrongLine = null;
  }

  const transcript = [reading.question, ...lines.map((l) => l.text)].join(' ');
  const pointing =
    firstWrongLine === null && misconception !== 'none'
      ? null
      : safeHint(reading.pointingQuestion, transcript);
  const hint = unreadable
    ? 'I cannot read this page clearly enough to help yet. Could you retake the photo closer, with the whole working in view?'
    : misconception === 'none' && !proven
      ? 'I could not check this working against the question, so I will not guess. Which step would you like to talk through?'
      : misconception === 'none' ||
          // The verifier overruled the reader, so the reader's question is about something else.
          misconception !== reading.misconception
        ? hintTemplates[misconception]
        : (pointing ?? hintTemplates[misconception]);

  const callouts: Diagnosis['callouts'] = [];
  if (!unreadable) {
    lines.forEach((l, i) => {
      if (i === firstWrongLine)
        callouts.push({ box: l.box, label: 'Look here', tone: 'look' });
      else if (
        l.verdict.status === 'true' &&
        (firstWrongLine === null || i < firstWrongLine) &&
        callouts.filter((c) => c.tone === 'sound').length < 4
      )
        callouts.push({ box: l.box, label: 'Balances', tone: 'sound' });
    });
  }

  return {
    spec,
    solution,
    lines: lines.map((l) => ({
      text: l.text,
      box: l.box,
      check: l.verdict.status,
    })),
    callouts,
    firstWrongLine,
    misconception,
    misconceptionProven: proven && misconception !== 'none',
    hint,
    observation: unreadable
      ? 'The page was too unclear to read.'
      : proven || misconception === 'none'
        ? misconceptions[misconception].plain
        : `Possibly: ${misconceptions[misconception].plain}`,
    uncertain: unreadable || (!proven && misconception === 'none'),
    checks,
  };
}
