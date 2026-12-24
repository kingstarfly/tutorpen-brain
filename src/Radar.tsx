import { Radar as RadarIcon, Utensils } from 'lucide-react';

type Row = {
  misconception: string;
  label: string;
  plain: string;
  dinnerPrompt: string;
  seen: number;
  twinsTried: number;
  twinsRight: number;
  memory: 'supermemory' | 'convex';
};

export function Radar({ rows }: { rows: Row[] }) {
  return (
    <section className="card radar" aria-label="Parent Misconception Radar">
      <header>
        <h2>
          <RadarIcon size={17} /> Parent Radar
        </h2>
        <span className="live-dot" title="Live from Convex">
          live
        </span>
      </header>
      {rows.length === 0 ? (
        <p className="muted">
          Recurring slips will appear here as pages are checked, with one thing
          to try at the dinner table.
        </p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.misconception} data-testid="radar-row">
              <div className="radar-head">
                <b>{r.label}</b>
                <span className={`count${r.seen > 1 ? ' hot' : ''}`}>
                  seen {r.seen}×
                </span>
              </div>
              <div className="pips" aria-hidden="true">
                {Array.from({ length: Math.min(r.seen, 8) }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
              <p>{r.plain}</p>
              <p className="evidence">
                {r.twinsTried === 0
                  ? 'No fresh try attempted yet.'
                  : `Fresh tries solved: ${r.twinsRight} of ${r.twinsTried}.`}{' '}
                <small>
                  Remembered in{' '}
                  {r.memory === 'supermemory' ? 'Supermemory' : 'Convex'}
                </small>
              </p>
              <p className="dinner">
                <Utensils size={15} />
                <span>{r.dinnerPrompt}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="fine">
        A pattern across practice pages, not a grade. One page is thin evidence.
      </p>
    </section>
  );
}
