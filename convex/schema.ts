import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const box = v.array(v.number()); // normalized [x, y, w, h], each 0..1

export const misconceptionId = v.union(
  v.literal('fraction_of_remainder_vs_whole'),
  v.literal('ignored_second_constraint'),
  v.literal('arithmetic_slip'),
  v.literal('none'),
);

export const analysis = v.object({
  question: v.string(),
  lines: v.array(
    v.object({
      text: v.string(),
      box,
      // What the deterministic verifier found for this handwritten line.
      check: v.union(
        v.literal('true'),
        v.literal('false'),
        v.literal('unparsed'),
      ),
    }),
  ),
  callouts: v.array(
    v.object({
      box,
      label: v.string(),
      tone: v.union(v.literal('look'), v.literal('sound')),
    }),
  ),
  firstWrongLine: v.union(v.number(), v.null()),
  misconception: misconceptionId,
  /** True only when the verifier reproduced the pupil's answer from the misconception's own arithmetic. */
  misconceptionProven: v.boolean(),
  hint: v.string(),
  observation: v.string(),
  uncertain: v.boolean(),
  readerModel: v.string(),
  reading: v.union(v.literal('live'), v.literal('recorded')),
  verification: v.object({
    engine: v.union(
      v.literal('daytona-sympy'),
      v.literal('typescript-rational'),
    ),
    checks: v.number(),
    allOk: v.boolean(),
    fallbackReason: v.optional(v.string()),
  }),
  recall: v.object({
    source: v.union(v.literal('supermemory'), v.literal('convex')),
    timesSeenBefore: v.number(),
    note: v.string(),
  }),
  grounding: v.object({
    source: v.union(v.literal('firecrawl'), v.literal('bundled')),
    title: v.string(),
    url: v.string(),
    note: v.string(),
  }),
});

export default defineSchema({
  worksheets: defineTable({
    learnerKey: v.string(),
    storageId: v.id('_storage'),
    sampleId: v.optional(v.string()),
    status: v.union(
      v.literal('queued'),
      v.literal('running'),
      v.literal('done'),
      v.literal('failed'),
    ),
    analysis: v.optional(analysis),
    error: v.optional(v.string()),
  })
    .index('by_learner', ['learnerKey'])
    .index('by_storage', ['storageId']),

  // One row per agent step, written as the Mastra workflow runs, so the
  // pipeline panel updates live through a reactive query.
  traces: defineTable({
    worksheetId: v.id('worksheets'),
    seq: v.number(),
    agent: v.string(),
    title: v.string(),
    status: v.union(
      v.literal('running'),
      v.literal('done'),
      v.literal('fallback'),
      v.literal('skipped'),
      v.literal('failed'),
    ),
    partner: v.string(),
    detail: v.string(),
    ms: v.optional(v.number()),
  }).index('by_worksheet', ['worksheetId', 'seq']),

  twins: defineTable({
    worksheetId: v.id('worksheets'),
    learnerKey: v.string(),
    misconception: misconceptionId,
    question: v.array(v.string()),
    answerUnit: v.string(),
    specJson: v.string(),
    seed: v.number(),
    answer: v.string(),
    trapAnswer: v.optional(v.string()),
    proof: v.array(
      v.object({ label: v.string(), expr: v.string(), value: v.string() }),
    ),
    engine: v.union(
      v.literal('daytona-sympy'),
      v.literal('typescript-rational'),
    ),
    attempt: v.optional(
      v.object({
        value: v.string(),
        outcome: v.union(
          v.literal('correct'),
          v.literal('same_slip'),
          v.literal('other'),
        ),
      }),
    ),
  })
    .index('by_worksheet', ['worksheetId'])
    .index('by_learner', ['learnerKey']),

  radar: defineTable({
    learnerKey: v.string(),
    misconception: misconceptionId,
    seen: v.number(),
    lastSeenAt: v.number(),
    twinsTried: v.number(),
    twinsRight: v.number(),
    memory: v.union(v.literal('supermemory'), v.literal('convex')),
  }).index('by_learner', ['learnerKey', 'misconception']),

  // Spend guard: every model call reserves from this before it runs.
  ledger: defineTable({
    key: v.string(),
    microUsd: v.number(),
    runs: v.number(),
  }).index('by_key', ['key']),

  kv: defineTable({
    key: v.string(),
    value: v.string(),
    at: v.number(),
  }).index('by_key', ['key']),
});
