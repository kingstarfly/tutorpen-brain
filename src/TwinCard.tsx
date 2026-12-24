import { useState } from 'react';
import { useMutation } from 'convex/react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../convex/_generated/api';
import type { Doc, Id } from '../convex/_generated/dataModel';
import { misconceptions, type MisconceptionId } from '../convex/lib/concepts';

type Twin = {
  _id: Id<'twins'>;
  question: string[];
  answerUnit: string;
  engine: 'daytona-sympy' | 'typescript-rational';
  proofSteps: number;
  attempt: { value: string; outcome: 'correct' | 'same_slip' | 'other' } | null;
  key: {
    answer: string;
    proof: { label: string; expr: string; value: string }[];
  } | null;
};

export function TwinCard({
  twin,
  learnerKey,
  misconception,
  grounding,
  judge,
}: {
  twin: Twin;
  learnerKey: string;
  misconception: MisconceptionId;
  grounding:
    | NonNullable<Doc<'worksheets'>['analysis']>['grounding']
    | undefined;
  judge: boolean;
}) {
  const attempt = useMutation(api.worksheets.attemptTwin);
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState('');
  const outcome = twin.attempt?.outcome;
  const pretty = (expr: string) => expr.replace(/\*/g, '×').replace(/\//g, '÷');
  return (
    <section className="card twin" aria-label="Fresh try">
      <header>
        <h2>Fresh try</h2>
        <span
          className="badge ok"
          title={`Answer key proven in ${twin.proofSteps} steps`}
        >
          <ShieldCheck size={14} /> Key proven
        </span>
      </header>
      <p className="twin-q" data-testid="twin-question">
        {twin.question.join(' ')}
      </p>
      {outcome !== 'correct' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setProblem('');
            attempt({ learnerKey, twinId: twin._id, answer: value }).catch(() =>
              setProblem('Type a number, like 24.'),
            );
          }}
        >
          <label htmlFor="twin-answer">Your answer</label>
          <div className="answer-row">
            <input
              id="twin-answer"
              inputMode="numeric"
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={12}
            />
            {twin.answerUnit && <span className="unit">{twin.answerUnit}</span>}
            <button className="primary" disabled={!value.trim()}>
              Check
            </button>
          </div>
        </form>
      )}
      <div aria-live="polite" data-testid="twin-feedback">
        {problem && <p className="feedback">{problem}</p>}
        {outcome === 'same_slip' && (
          <p className="feedback">
            {twin.attempt!.value} is what you get from the same slip as before.{' '}
            {misconception === 'fraction_of_remainder_vs_whole'
              ? 'How many are left before the second share?'
              : 'Which clue have you not tested yet?'}
          </p>
        )}
        {outcome === 'other' && (
          <p className="feedback">
            {twin.attempt!.value} does not match the proven answer yet. Check
            that each line balances, then try again.
          </p>
        )}
        {outcome === 'correct' && twin.key && (
          <>
            <p className="feedback good">
              {twin.key.answer} {twin.answerUnit} matches the proven answer. Can
              you say which amount each step was a part of?
            </p>
            <ol className="proof">
              {twin.key.proof.map((p) => (
                <li key={p.label}>
                  <span>{p.label}</span>
                  <code>
                    {pretty(p.expr)} = {p.value}
                  </code>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      {(judge || outcome === 'correct') && grounding && (
        <p className="fine">
          Style:{' '}
          <a href={grounding.url} target="_blank" rel="noreferrer noopener">
            {grounding.title}
          </a>{' '}
          (
          {grounding.source === 'firecrawl'
            ? 'found by Firecrawl'
            : 'bundled reference'}
          ).
          {judge &&
            ` Same idea as “${misconceptions[misconception].label}”, new numbers; key proven by ${
              twin.engine === 'daytona-sympy'
                ? 'SymPy in Daytona'
                : 'exact TypeScript rationals'
            } and hidden until solved.`}
        </p>
      )}
    </section>
  );
}
