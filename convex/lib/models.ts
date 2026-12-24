// Two-tier frontier vision router. Haiku triages; Sonnet reads most pages;
// Opus takes the hard handwriting and any reading Sonnet was unsure of.
export const MODELS = {
  triage: {
    id: 'anthropic/claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    inPerM: 1,
    outPerM: 5,
    reserveMicroUsd: 6_000,
  },
  reader: {
    id: 'anthropic/claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    inPerM: 3,
    outPerM: 15,
    reserveMicroUsd: 40_000,
  },
  deepReader: {
    id: 'anthropic/claude-opus-4-6',
    name: 'Claude Opus 4.6',
    inPerM: 5,
    outPerM: 25,
    reserveMicroUsd: 70_000,
  },
} as const;
export type Tier = keyof typeof MODELS;

export type Triage = {
  legible: boolean;
  isMathsWork: boolean;
  handwriting: 'clear' | 'messy';
  liveAssessment: boolean;
};

export function routeReader(triage: Triage): Exclude<Tier, 'triage'> {
  return triage.handwriting === 'messy' ? 'deepReader' : 'reader';
}

/** Escalate once to Opus when Sonnet could not commit to a reading. */
export function shouldEscalate(
  tier: Tier,
  reading: { uncertain: boolean; lines: unknown[] },
): boolean {
  return tier === 'reader' && (reading.uncertain || reading.lines.length === 0);
}

export function costMicroUsd(
  tier: Tier,
  usage: { inputTokens?: number; outputTokens?: number },
): number {
  const m = MODELS[tier];
  return Math.ceil(
    (usage.inputTokens ?? 0) * m.inPerM + (usage.outputTokens ?? 0) * m.outPerM,
  );
}

export const DEFAULT_BUDGET_MICRO_USD = 3_000_000;

/** An explicit 0 (or less) means "no paid calls"; only a missing or unreadable value falls back to the default. */
export function budgetMicroUsd(raw: string | undefined): number {
  const value = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_BUDGET_MICRO_USD;
  return Math.max(0, value);
}
