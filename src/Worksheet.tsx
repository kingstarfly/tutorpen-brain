import { ShieldCheck } from 'lucide-react';
import type { Doc } from '../convex/_generated/dataModel';
import { misconceptions } from '../convex/lib/concepts';

type Analysis = NonNullable<Doc<'worksheets'>['analysis']>;

export function Worksheet({
  image,
  working,
  analysis,
  failure,
  judge,
}: {
  image: string;
  working: boolean;
  analysis: Analysis | undefined;
  failure: string | undefined;
  judge: boolean;
}) {
  const pct = (n: number) => `${n * 100}%`;
  return (
    <section className="page-wrap" aria-label="Your page">
      <figure className={`page${working ? ' reading' : ''}`}>
        <img src={image} alt="Photo of the maths working" />
        {analysis?.callouts.map((c, i) => (
          <div
            key={i}
            className={`callout ${c.tone}`}
            data-testid={`callout-${c.tone}`}
            style={{
              left: pct(c.box[0]),
              top: pct(c.box[1]),
              width: pct(c.box[2]),
              height: pct(c.box[3]),
              animationDelay: `${i * 90}ms`,
            }}
          >
            <span className="handwriting">
              {c.tone === 'look' ? c.label : '✓'}
            </span>
          </div>
        ))}
        {judge &&
          analysis?.lines.map((l, i) => (
            <div
              key={`l${i}`}
              className="linebox"
              style={{
                left: pct(l.box[0]),
                top: pct(l.box[1]),
                width: pct(l.box[2]),
                height: pct(l.box[3]),
              }}
            >
              <code>
                [{l.box.map((n) => n.toFixed(2)).join(', ')}] {l.check}
              </code>
            </div>
          ))}
        {working && <div className="scan" aria-hidden="true" />}
      </figure>

      <div className="tutor" aria-live="polite">
        {working && (
          <p className="tutor-say handwriting muted">Reading your working…</p>
        )}
        {failure && <p className="tutor-say handwriting">{failure}</p>}
        {analysis && (
          <>
            <p className="tutor-say handwriting" data-testid="hint">
              {analysis.hint}
            </p>
            <div className="badges">
              {analysis.verification.checks > 0 && (
                <span
                  className="badge ok"
                  data-testid="verified"
                  title={`${analysis.verification.checks} calculations reproduced by ${
                    analysis.verification.engine === 'daytona-sympy'
                      ? 'SymPy in a Daytona sandbox'
                      : 'exact TypeScript rationals'
                  }`}
                >
                  <ShieldCheck size={15} />
                  Every number checked
                </span>
              )}
              {analysis.misconception !== 'none' && (
                <span className="badge">
                  {analysis.misconceptionProven ? '' : 'Possibly: '}
                  {misconceptions[analysis.misconception].label}
                </span>
              )}
              {analysis.recall.note && (
                <span className="badge memory">{analysis.recall.note}</span>
              )}
            </div>
            {judge && (
              <p className="fine">
                {analysis.observation} Read by {analysis.readerModel}
                {analysis.reading === 'recorded'
                  ? ' (bundled sample, no live model call)'
                  : ''}
                . Boxes are normalized [x, y, w, h].
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
