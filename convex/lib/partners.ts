// Thin adapters for Daytona, Supermemory and Firecrawl. Each returns null (or
// throws) when unconfigured or failing, so the caller records an honest
// fallback instead of pretending the partner ran.
import { misconceptions, type MisconceptionId } from './concepts';

const withTimeout = (ms: number) => AbortSignal.timeout(ms);

// --- Daytona ----------------------------------------------------------------

/**
 * Returns a function that runs Python in a Daytona sandbox, reusing one warm
 * sandbox between runs. `remember` persists the sandbox id.
 */
export async function daytonaRunner(
  apiKey: string,
  knownSandboxId: string | null,
  remember: (id: string) => Promise<void>,
): Promise<(source: string) => Promise<string>> {
  const { Daytona } = await import('@daytonaio/sdk');
  const daytona = new Daytona({ apiKey });
  return async (source) => {
    let sandbox = null;
    if (knownSandboxId) {
      try {
        sandbox = await daytona.get(knownSandboxId);
        if (sandbox.state !== 'started') await daytona.start(sandbox, 45);
      } catch {
        sandbox = null;
      }
    }
    if (!sandbox) {
      sandbox = await daytona.create(
        {
          language: 'python',
          labels: { app: 'tutorpen-brain', role: 'math-verifier' },
          autoStopInterval: 15,
          autoDeleteInterval: 24 * 60,
        },
        { timeout: 60 },
      );
      await remember(sandbox.id);
    }
    let run = await sandbox.process.codeRun(source, undefined, 40);
    if (/No module named 'sympy'/.test(run.result)) {
      await sandbox.process.executeCommand(
        'pip install -q sympy',
        undefined,
        undefined,
        90,
      );
      run = await sandbox.process.codeRun(source, undefined, 40);
    }
    if (run.exitCode !== 0)
      throw new Error(
        `python exited ${run.exitCode}: ${run.result.slice(-120)}`,
      );
    return run.result;
  };
}

// --- Supermemory --------------------------------------------------------------

const SUPERMEMORY = 'https://api.supermemory.ai';
/** One isolated namespace per learner; the key never leaves the server. */
export const memoryNamespace = (learnerKey: string) =>
  `tutorpen_${learnerKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;

export async function rememberMisconception(
  apiKey: string,
  learnerKey: string,
  misconception: MisconceptionId,
  worksheetId: string,
): Promise<void> {
  const m = misconceptions[misconception];
  const response = await fetch(
    `${SUPERMEMORY}/ns/${memoryNamespace(learnerKey)}/document`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      // Only the misconception label is stored: no photo, no worksheet text, no name.
      body: JSON.stringify({
        id: `ws_${worksheetId}`,
        content: `Primary maths practice. Misconception observed: ${m.label} [${misconception}]. ${m.plain}`,
        metadata: { misconception, kind: 'misconception' },
      }),
      signal: withTimeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`Supermemory add ${response.status}`);
}

/** How many earlier sessions recorded each misconception, as recalled by Supermemory. */
export async function recallMisconceptions(
  apiKey: string,
  learnerKey: string,
): Promise<Partial<Record<MisconceptionId, number>>> {
  const response = await fetch(
    `${SUPERMEMORY}/ns/${memoryNamespace(learnerKey)}/search`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: 'recurring primary maths misconception observed',
        searchMode: 'chunks',
        limit: 20,
      }),
      signal: withTimeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`Supermemory search ${response.status}`);
  const body = (await response.json()) as { results?: unknown[] };
  const counts: Partial<Record<MisconceptionId, number>> = {};
  const documents = new Set<string>();
  for (const result of body.results ?? []) {
    const text = JSON.stringify(result);
    const id =
      /\[(fraction_of_remainder_vs_whole|ignored_second_constraint|arithmetic_slip)\]/.exec(
        text,
      )?.[1] as MisconceptionId | undefined;
    const doc = /ws_[a-z0-9]+/.exec(text)?.[0] ?? text.slice(0, 80);
    if (!id || documents.has(doc)) continue;
    documents.add(doc);
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

// --- Firecrawl ----------------------------------------------------------------

export type Grounding = {
  source: 'firecrawl' | 'bundled';
  title: string;
  url: string;
  note: string;
};

const MOE_SYLLABUS = 'https://www.moe.gov.sg/primary/curriculum/syllabus';

/** Used when Firecrawl is not configured or fails. Says so in the UI. */
export const bundledGrounding: Record<MisconceptionId, Grounding> = {
  fraction_of_remainder_vs_whole: {
    source: 'bundled',
    title: 'MOE Primary Mathematics syllabus: Fractions (P4 to P6)',
    url: MOE_SYLLABUS,
    note: 'Fraction of a set and fraction of a remainder word problems, the style used in upper-primary problem sums.',
  },
  ignored_second_constraint: {
    source: 'bundled',
    title: 'MOE Primary Mathematics syllabus: Whole numbers, heuristics',
    url: MOE_SYLLABUS,
    note: 'Guess-and-check and supposition problems with two conditions, a common upper-primary problem-sum style.',
  },
  arithmetic_slip: {
    source: 'bundled',
    title: 'MOE Primary Mathematics syllabus: Four operations',
    url: MOE_SYLLABUS,
    note: 'Checking reasonableness of answers by estimation is part of the primary syllabus.',
  },
  none: {
    source: 'bundled',
    title: 'MOE Primary Mathematics syllabus',
    url: MOE_SYLLABUS,
    note: 'Explaining reasoning is one of the mathematical processes in the primary syllabus.',
  },
};

const groundingQueries: Record<MisconceptionId, string> = {
  fraction_of_remainder_vs_whole:
    'Singapore PSLE primary 5 maths fraction of remainder problem sum site:moe.gov.sg OR site:seab.gov.sg',
  ignored_second_constraint:
    'Singapore primary maths guess and check supposition method problem sum heuristics MOE',
  arithmetic_slip:
    'Singapore MOE primary mathematics syllabus four operations estimation check reasonableness',
  none: 'Singapore MOE primary mathematics syllabus mathematical reasoning',
};

/** `apiKey` "keyless" uses Firecrawl's rate-limited free tier, which takes no Authorization header. */
export async function firecrawlGrounding(
  apiKey: string,
  misconception: MisconceptionId,
): Promise<Grounding | null> {
  const response = await fetch('https://api.firecrawl.dev/v2/search', {
    method: 'POST',
    headers: {
      ...(apiKey === 'keyless' ? {} : { Authorization: `Bearer ${apiKey}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: groundingQueries[misconception], limit: 5 }),
    signal: withTimeout(20_000),
  });
  if (!response.ok) throw new Error(`Firecrawl search ${response.status}`);
  const body = (await response.json()) as {
    data?: { web?: unknown[] } | unknown[];
  };
  const rows = (
    Array.isArray(body.data) ? body.data : (body.data?.web ?? [])
  ) as { url?: string; title?: string; description?: string }[];
  // Prefer official Singapore sources; web text is shown as a citation only and never reaches a model.
  const official = rows.find((r) => /(moe|seab)\.gov\.sg/.test(r.url ?? ''));
  const hit = official ?? rows.find((r) => r.url?.startsWith('https://'));
  if (!hit?.url) return null;
  const clean = (s: string | undefined, max: number) =>
    (s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return {
    source: 'firecrawl',
    title: clean(hit.title, 110) || 'Public Singapore primary maths reference',
    url: hit.url,
    note: clean(hit.description, 200) || bundledGrounding[misconception].note,
  };
}

export async function forgetLearner(
  apiKey: string,
  learnerKey: string,
): Promise<void> {
  const response = await fetch(
    `${SUPERMEMORY}/ns/${memoryNamespace(learnerKey)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: withTimeout(15_000),
    },
  );
  if (!response.ok && response.status !== 404)
    throw new Error(`Supermemory delete ${response.status}`);
}
