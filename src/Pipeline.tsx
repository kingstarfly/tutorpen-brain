import { Check, CircleDashed, LifeBuoy, Minus, X } from 'lucide-react';
import type { Doc } from '../convex/_generated/dataModel';

type Trace = Doc<'traces'>;
type Analysis = NonNullable<Doc<'worksheets'>['analysis']>;
type Stack =
  | {
      anthropic: boolean;
      daytona: boolean;
      supermemory: boolean;
      firecrawl: boolean;
      liveReadsLeft: boolean;
    }
  | undefined;

const icon = (status: Trace['status']) =>
  status === 'running' ? (
    <CircleDashed size={15} className="spin" />
  ) : status === 'done' ? (
    <Check size={15} />
  ) : status === 'fallback' ? (
    <LifeBuoy size={15} />
  ) : status === 'skipped' ? (
    <Minus size={15} />
  ) : (
    <X size={15} />
  );

export function Pipeline({
  traces,
  working,
  judge,
  analysis,
  stack,
}: {
  traces: Trace[];
  working: boolean;
  judge: boolean;
  analysis: Analysis | undefined;
  stack: Stack;
}) {
  const current = traces.find((t) => t.status === 'running');
  const summary = working
    ? (current?.title ?? 'Getting ready')
    : analysis
      ? 'Read, checked and remembered'
      : 'Stopped safely';
  return (
    <section className="card pipeline" aria-label="How the Brain worked">
      <header>
        <h2>{judge ? 'Brain pipeline' : 'Thinking'}</h2>
        <span className="dots" aria-hidden="true">
          {traces.map((t) => (
            <i key={t._id} className={t.status} />
          ))}
        </span>
      </header>
      <p className="summary" data-testid="pipeline-summary">
        {summary}
      </p>
      {judge && (
        <>
          <ol className="steps" data-testid="pipeline-steps">
            {traces.map((t) => (
              <li key={t._id} className={t.status}>
                <span className="step-icon">{icon(t.status)}</span>
                <div>
                  <b>{t.title}</b>
                  <span className="partner">{t.partner}</span>
                  {t.ms !== undefined && <span className="ms">{t.ms} ms</span>}
                  {t.detail && <p>{t.detail}</p>}
                </div>
              </li>
            ))}
          </ol>
          {stack && (
            <ul className="stack" aria-label="Partner status">
              {(
                [
                  ['Convex', true],
                  ['Mastra', true],
                  ['Claude', stack.anthropic && stack.liveReadsLeft],
                  ['Daytona', stack.daytona],
                  ['Supermemory', stack.supermemory],
                  ['Firecrawl', stack.firecrawl],
                ] as const
              ).map(([name, live]) => (
                <li key={name} className={live ? 'live' : 'off'}>
                  {name} <small>{live ? 'live' : 'fallback'}</small>
                </li>
              ))}
            </ul>
          )}
          <p className="fine">
            A Mastra workflow inside a Convex action. Each step writes its trace
            to Convex as it runs; this list is a live query.
          </p>
        </>
      )}
    </section>
  );
}
