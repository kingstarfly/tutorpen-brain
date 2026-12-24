# TutorPen Brain: Build Break submission map

TutorPen Brain looks at a photo of a child's handwritten maths working, circles
the first line that goes wrong on the photo itself, asks one pointing question
instead of giving the answer, writes a fresh problem with a proven answer key,
and keeps a live Parent Misconception Radar.

**Judge Demo:** open the site and press **Judge Demo** (or add `?demo=1`). No
login, no keys, no setup.

## Where each partner lives in the code

| Partner         | What it does here                                                                                                                         | Exact source                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Convex**      | Schema, File Storage for worksheet photos, reactive queries for the page, traces, twin and radar, mutations, actions, cron, budget ledger | `convex/schema.ts`, `convex/worksheets.ts`, `convex/store.ts`, `convex/crons.ts`, `convex/brain.ts`; client in `src/main.tsx`, `src/App.tsx`                 |
| **Mastra**      | Six-step workflow (`createWorkflow` / `createStep`) and vision `Agent`s with Zod structured output, run inside a Convex Node action       | `convex/brain.ts`                                                                                                                                            |
| **Claude**      | Haiku 4.5 legibility triage, Sonnet 4.6 line reading with `[x, y, w, h]` boxes, Opus 4.6 for messy or unsure pages                        | `convex/lib/models.ts` (router, pricing, cap), `convex/lib/prompts.ts`, `convex/brain.ts`                                                                    |
| **Daytona**     | Runs the generated Python/SymPy proof script in a sandbox; result must agree with the TypeScript engine                                   | `convex/lib/partners.ts` (`daytonaRunner`), `convex/lib/verifier.ts` (`pythonProgram`, `verify`)                                                             |
| **Supermemory** | Per-learner memory of recurring misconceptions, recalled before the hint is chosen; deleted with the learner's data                       | `convex/lib/partners.ts` (`rememberMisconception`, `recallMisconceptions`, `forgetLearner`), used in `convex/brain.ts` and `convex/worksheets.ts` (`forget`) |
| **Firecrawl**   | Searches official MOE/SEAB pages to ground the style of the fresh-try problem; cached in Convex                                           | `convex/lib/partners.ts` (`firecrawlGrounding`), used in `convex/brain.ts`                                                                                   |

## The pipeline

Each step writes its trace to Convex as it runs, so the judge view is a live
query, not a replay.

1. **Can I read this page?** Haiku checks legibility, that it is maths working,
   and that it is not a live test.
2. **Reading each line.** Sonnet (or Opus) transcribes each handwritten line
   with a normalized `[x, y, w, h]` box. The model is told not to calculate.
3. **Checking every number.** Every line and the full solution are recomputed
   with exact rationals in SymPy on Daytona and again in TypeScript
   (`convex/lib/rational.ts`). A disagreement is never shown as verified.
4. **Have we met this slip before?** Supermemory recall, Convex radar update.
5. **Fresh try.** A deterministic generator (`convex/lib/concepts.ts`) writes
   the same idea with new numbers; the key is proven before it is stored and is
   hidden from the client until the pupil solves it.
6. **One question.** `convex/lib/diagnose.ts` decides what is wrong from the
   verifier's results, not the model's opinion, and lets through only a hint
   that contains no new number, no calculation and no answer.

## Honest fallbacks

Every partner call has a labelled fallback, shown in the judge view as
`live` or `fallback`:

- No Daytona key or sandbox error: exact TypeScript rationals only.
- No Supermemory key: recurrence counted in Convex only.
- No Firecrawl key: bundled MOE syllabus reference.
- The four fictional sample pages use a recorded reading, matched by the
  file's SHA-256, so the Judge Demo costs nothing and cannot fail on a model
  outage. Uploads always go to the live models; if those fail or the spend cap
  is reached, the page stops and says so rather than guessing.

## Proof

- `pnpm test`: maths core, verifier, diagnosis, hint guard, router.
- `pnpm test:e2e`: Playwright at 1440x900 and 320x568 against a real Convex
  backend: Judge Demo, on-photo callout position, pipeline toggle, twin key
  gating, radar recurrence, delete, bad upload.
- CI: `.github/workflows/verify.yml`.

## Privacy

Practice pages only. Photos are re-encoded in the browser without EXIF, stored
in Convex File Storage, and deleted within a day or on request. The learner is
a random browser key; there are no accounts. Supermemory receives only a
misconception label, never the photo or its text. All sample pages are
fictional.
