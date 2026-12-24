'use node';
// The TutorPen Brain: a Mastra workflow of small agents, run inside a Convex
// action. Each step writes a trace row as it starts and ends, so the Studio's
// pipeline panel is a live reactive query, not a replay.
import { Agent } from '@mastra/core/agent';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { v } from 'convex/values';
import { z } from 'zod';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalAction, type ActionCtx } from './_generated/server';
import { generateTwin, misconceptions } from './lib/concepts';
import {
  diagnose,
  ReadingSchema,
  type Diagnosis,
  type Reading,
} from './lib/diagnose';
import {
  costMicroUsd,
  MODELS,
  routeReader,
  shouldEscalate,
  type Tier,
  type Triage,
} from './lib/models';
import {
  bundledGrounding,
  daytonaRunner,
  firecrawlGrounding,
  forgetLearner,
  recallMisconceptions,
  rememberMisconception,
  type Grounding,
} from './lib/partners';
import { PRIOR_NOTE, READER_SYSTEM, TRIAGE_SYSTEM } from './lib/prompts';
import { sampleById } from './lib/samples';
import { verify, type Verification } from './lib/verifier';

const TriageSchema = z.object({
  legible: z.boolean(),
  isMathsWork: z.boolean(),
  handwriting: z.enum(['clear', 'messy']),
  liveAssessment: z.boolean(),
});

type TraceStatus = 'done' | 'fallback' | 'skipped';
type StepResult = { status: TraceStatus; partner?: string; detail: string };

/** A pupil-safe stop: the page cannot be tutored, and the message says why. */
class Stop extends Error {}

const ok = z.object({ ok: z.boolean() });

export const run = internalAction({
  args: { worksheetId: v.id('worksheets') },
  handler: async (ctx, { worksheetId }) => {
    const job = await ctx.runMutation(internal.store.begin, { worksheetId });
    if (!job) return;
    const sample = sampleById(job.sampleId);
    // The recorded reading is only ever used for the exact bundled image.
    const isSample =
      !!sample && !!sample.sha256 && sample.sha256 === job.sha256;
    const env = process.env;

    let seq = 0;
    const traced = async (
      agent: string,
      title: string,
      partner: string,
      work: () => Promise<StepResult>,
    ) => {
      const row = { worksheetId, seq: seq++, agent, title };
      const started = Date.now();
      const id: Id<'traces'> = await ctx.runMutation(internal.store.trace, {
        ...row,
        status: 'running',
        partner,
        detail: '',
      });
      try {
        const result = await work();
        await ctx.runMutation(internal.store.trace, {
          ...row,
          id,
          status: result.status,
          partner: result.partner ?? partner,
          detail: result.detail,
          ms: Date.now() - started,
        });
      } catch (error) {
        await ctx.runMutation(internal.store.trace, {
          ...row,
          id,
          status: 'failed',
          partner,
          detail:
            error instanceof Stop ? error.message : 'This step did not finish.',
          ms: Date.now() - started,
        });
        throw error;
      }
    };

    // Shared state for the run. Steps are sequential, so this is not contended.
    const state: {
      image?: string;
      triage?: Triage;
      reading?: Reading;
      readerModel: string;
      live: boolean;
      diagnosis?: Diagnosis;
      verification?: Verification;
      runPython?: (source: string) => Promise<string>;
      seenBefore: number;
      recallSource: 'supermemory' | 'convex';
      grounding?: Grounding;
    } = {
      readerModel: 'Recorded sample reading',
      live: false,
      seenBefore: 0,
      recallSource: 'convex',
    };

    const callModel = async <T>(
      tier: Tier,
      system: string,
      schema: z.ZodType<T>,
      prompt: string,
      maxOutputTokens: number,
    ): Promise<T | null> => {
      const model = MODELS[tier];
      if (!env.ANTHROPIC_API_KEY) return null;
      const reserved = await ctx.runMutation(internal.store.reserve, {
        microUsd: model.reserveMicroUsd,
        sample: isSample,
      });
      if (!reserved) return null;
      let actual: number = model.reserveMicroUsd;
      try {
        const agent = new Agent({
          id: `tutorpen-${tier}`,
          name: `TutorPen ${tier}`,
          instructions: system,
          model: model.id,
        });
        const result = await agent.generate(
          [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  image: state.image!,
                  mimeType: job.contentType,
                },
                { type: 'text', text: prompt },
              ],
            },
          ],
          {
            structuredOutput: { schema },
            maxSteps: 1,
            modelSettings: { maxOutputTokens, temperature: 0 },
          },
        );
        actual = costMicroUsd(tier, result.usage ?? {}) || actual;
        return schema.parse(result.object);
      } finally {
        await ctx.runMutation(internal.store.settle, {
          reserved: model.reserveMicroUsd,
          actual,
        });
      }
    };

    const triageStep = createStep({
      id: 'legibility',
      inputSchema: ok,
      outputSchema: ok,
      execute: async () => {
        await traced(
          'legibility',
          'Can I read this page?',
          MODELS.triage.name,
          async () => {
            const blob = await ctx.storage.get(job.storageId);
            if (!blob) throw new Stop('The photo is no longer available.');
            state.image = Buffer.from(await blob.arrayBuffer()).toString(
              'base64',
            );
            const triage = await callModel(
              'triage',
              TRIAGE_SYSTEM,
              TriageSchema,
              'Check this page.',
              200,
            ).catch(() => null);
            if (!triage) {
              if (!isSample)
                throw new Stop(
                  'The tutor is resting right now. Try one of the sample pages, or come back later.',
                );
              return {
                status: 'fallback',
                partner: 'Recorded',
                detail: 'Bundled sample: legibility known, no live model call.',
              };
            }
            state.triage = triage;
            state.live = true;
            if (!triage.legible || !triage.isMathsWork)
              throw new Stop(
                'I could not find readable maths working on this page. Try a closer, brighter photo of one question.',
              );
            if (triage.liveAssessment)
              throw new Stop(
                'This looks like a test in progress, so I will not give hints on it. Bring it back after it has been marked.',
              );
            return {
              status: 'done',
              detail: `Readable, ${triage.handwriting} handwriting. Routed to ${MODELS[routeReader(triage)].name}.`,
            };
          },
        );
        return { ok: true };
      },
    });

    const readStep = createStep({
      id: 'read',
      inputSchema: ok,
      outputSchema: ok,
      execute: async () => {
        const tier = state.triage ? routeReader(state.triage) : 'reader';
        await traced(
          'reader',
          'Reading each line of working',
          MODELS[tier].name,
          async () => {
            const prior = await ctx.runMutation(internal.store.sight, {
              learnerKey: job.learnerKey,
              misconception: 'fraction_of_remainder_vs_whole',
              memory: 'convex',
              record: false,
            });
            const prompt =
              'Read this page of working.' +
              (prior > 0
                ? `\n${PRIOR_NOTE(misconceptions.fraction_of_remainder_vs_whole.label, prior)}`
                : '');
            let reading: Reading | null = null;
            let used: Tier = tier;
            if (state.live) {
              reading = await callModel(
                tier,
                READER_SYSTEM,
                ReadingSchema,
                prompt,
                1800,
              ).catch(() => null);
              if (reading && shouldEscalate(tier, reading)) {
                const deeper = await callModel(
                  'deepReader',
                  READER_SYSTEM,
                  ReadingSchema,
                  prompt,
                  1800,
                ).catch(() => null);
                if (deeper) {
                  reading = deeper;
                  used = 'deepReader';
                }
              }
            }
            if (reading) {
              state.reading = reading;
              state.readerModel = MODELS[used].name;
              return {
                status: 'done',
                partner: MODELS[used].name,
                detail: `${reading.lines.length} handwritten lines boxed${used !== tier ? ' after escalating for a second read' : ''}.`,
              };
            }
            if (!isSample)
              throw new Stop(
                'The tutor could not read this page just now. Please try again in a moment.',
              );
            state.live = false;
            state.reading = sample!.recorded;
            return {
              status: 'fallback',
              partner: 'Recorded',
              detail: `Bundled sample: recorded reading with ${sample!.recorded.lines.length} boxed lines, no live model call.`,
            };
          },
        );
        return { ok: true };
      },
    });

    const verifyStep = createStep({
      id: 'verify',
      inputSchema: ok,
      outputSchema: ok,
      execute: async () => {
        await traced(
          'verifier',
          'Checking every number',
          'Daytona · SymPy',
          async () => {
            const diagnosis = diagnose(state.reading!);
            state.diagnosis = diagnosis;
            if (env.DAYTONA_API_KEY) {
              const known = await ctx.runQuery(internal.store.kvGet, {
                key: 'daytona.sandbox',
              });
              state.runPython = await daytonaRunner(
                env.DAYTONA_API_KEY,
                known?.value ?? null,
                async (id) => {
                  await ctx.runMutation(internal.store.kvSet, {
                    key: 'daytona.sandbox',
                    value: id,
                  });
                },
              ).catch(() => undefined);
            }
            const verification = await verify(
              diagnosis.checks,
              state.runPython,
            );
            state.verification = verification;
            const count = `${diagnosis.checks.length} calculation${diagnosis.checks.length === 1 ? '' : 's'}`;
            if (!verification.allOk)
              throw new Stop(
                'The maths engines did not agree on this page, so I will not guess. Please try another photo.',
              );
            return verification.engine === 'daytona-sympy'
              ? {
                  status: 'done',
                  detail: `${count} reproduced by SymPy in a Daytona sandbox and by exact TypeScript rationals.`,
                }
              : {
                  status: 'fallback',
                  partner: 'TypeScript rationals',
                  detail:
                    `${count} reproduced with exact TypeScript rationals. ${verification.fallbackReason ?? ''}`.trim(),
                };
          },
        );
        return { ok: true };
      },
    });

    const memoryStep = createStep({
      id: 'memory',
      inputSchema: ok,
      outputSchema: ok,
      execute: async () => {
        await traced(
          'memory',
          'Have we met this slip before?',
          'Supermemory',
          async () => {
            const d = state.diagnosis!;
            const record = d.misconception !== 'none' && d.misconceptionProven;
            let source: 'supermemory' | 'convex' = 'convex';
            let recalled = 0;
            let why = 'Supermemory is not configured';
            if (env.SUPERMEMORY_API_KEY) {
              try {
                const counts = await recallMisconceptions(
                  env.SUPERMEMORY_API_KEY,
                  job.learnerKey,
                );
                recalled = counts[d.misconception] ?? 0;
                if (record)
                  await rememberMisconception(
                    env.SUPERMEMORY_API_KEY,
                    job.learnerKey,
                    d.misconception,
                    worksheetId,
                  );
                source = 'supermemory';
              } catch (error) {
                why =
                  error instanceof Error
                    ? error.message.slice(0, 80)
                    : 'Supermemory failed';
              }
            }
            const counted = await ctx.runMutation(internal.store.sight, {
              learnerKey: job.learnerKey,
              misconception: d.misconception,
              memory: source,
              record,
              worksheetId,
            });
            state.seenBefore = Math.max(counted, recalled);
            state.recallSource = source;
            const label = misconceptions[d.misconception].label;
            const detail = !record
              ? 'Nothing proven to remember from this page.'
              : state.seenBefore > 0
                ? `"${label}" seen ${state.seenBefore} time${state.seenBefore === 1 ? '' : 's'} before. Radar updated.`
                : `First sighting of "${label}". Radar updated.`;
            return source === 'supermemory'
              ? { status: 'done', detail }
              : {
                  status: 'fallback',
                  partner: 'Convex',
                  detail: `${detail} ${why}; memory kept in Convex only.`,
                };
          },
        );
        return { ok: true };
      },
    });

    const twinStep = createStep({
      id: 'twin',
      inputSchema: ok,
      outputSchema: ok,
      execute: async () => {
        await traced(
          'twin',
          'Writing a fresh try with a proven key',
          'Firecrawl · Daytona',
          async () => {
            const d = state.diagnosis!;
            let groundedBy =
              'bundled MOE reference (Firecrawl is not configured)';
            state.grounding = bundledGrounding[d.misconception];
            if (env.FIRECRAWL_API_KEY) {
              try {
                const key = `grounding.${d.misconception}`;
                const cached = await ctx.runQuery(internal.store.kvGet, {
                  key,
                });
                let grounding: Grounding | null =
                  cached && Date.now() - cached.at < 7 * 24 * 60 * 60 * 1000
                    ? (JSON.parse(cached.value) as Grounding)
                    : null;
                if (!grounding) {
                  grounding = await firecrawlGrounding(
                    env.FIRECRAWL_API_KEY,
                    d.misconception,
                  );
                  if (grounding)
                    await ctx.runMutation(internal.store.kvSet, {
                      key,
                      value: JSON.stringify(grounding),
                    });
                }
                if (grounding) {
                  state.grounding = grounding;
                  groundedBy = 'a public Singapore source found by Firecrawl';
                } else
                  groundedBy =
                    'bundled MOE reference (Firecrawl found no usable source)';
              } catch {
                groundedBy =
                  'bundled MOE reference (Firecrawl did not respond)';
              }
            }
            if (!d.spec || d.uncertain)
              return {
                status: 'skipped',
                detail:
                  'No twin: the question was not one I can prove an answer key for yet.',
              };
            const seed = (Date.now() ^ (state.seenBefore * 7919)) >>> 0;
            const twin = generateTwin(d.spec, seed);
            if (!twin)
              return {
                status: 'skipped',
                detail: 'No twin could be generated for this question.',
              };
            const checks = twin.solution.checks.map((c) => ({
              id: c.id,
              expr: c.expr,
              expected: c.expected,
            }));
            if (twin.solution.trap)
              checks.push({
                id: 'trap',
                expr: twin.solution.trap.expr,
                expected: twin.solution.trap.value,
              });
            const proof = await verify(checks, state.runPython);
            if (!proof.allOk)
              return {
                status: 'skipped',
                detail: 'The twin failed its proof, so it was discarded.',
              };
            await ctx.runMutation(internal.store.saveTwin, {
              worksheetId,
              learnerKey: job.learnerKey,
              misconception: d.misconception,
              question: twin.question,
              answerUnit: twin.answerUnit,
              specJson: JSON.stringify(twin.spec),
              seed,
              answer: twin.answer,
              ...(twin.solution.trap
                ? { trapAnswer: twin.solution.trap.value }
                : {}),
              proof: twin.solution.checks.map((c) => ({
                label: c.label,
                expr: c.expr,
                value: c.expected,
              })),
              engine: proof.engine,
            });
            return {
              status:
                proof.engine === 'daytona-sympy' &&
                state.grounding!.source === 'firecrawl'
                  ? 'done'
                  : 'fallback',
              partner: `${state.grounding!.source === 'firecrawl' ? 'Firecrawl' : 'Bundled reference'} · ${proof.engine === 'daytona-sympy' ? 'Daytona' : 'TypeScript rationals'}`,
              detail: `Same idea, new numbers. Answer key proven in ${checks.length} steps; style grounded in ${groundedBy}.`,
            };
          },
        );
        return { ok: true };
      },
    });

    const coachStep = createStep({
      id: 'coach',
      inputSchema: ok,
      outputSchema: ok,
      execute: async () => {
        await traced(
          'coach',
          'Choosing one question to ask',
          'Mastra workflow',
          async () => {
            const d = state.diagnosis!;
            const verification = state.verification!;
            await ctx.runMutation(internal.store.finish, {
              worksheetId,
              analysis: {
                question: state.reading!.question.slice(0, 600),
                lines: d.lines,
                callouts: d.callouts,
                firstWrongLine: d.firstWrongLine,
                misconception: d.misconception,
                misconceptionProven: d.misconceptionProven,
                hint: d.hint,
                observation: d.observation,
                uncertain: d.uncertain,
                readerModel: state.readerModel,
                reading: state.live ? 'live' : 'recorded',
                verification: {
                  engine: verification.engine,
                  checks: d.checks.length,
                  allOk: verification.allOk,
                  ...(verification.fallbackReason
                    ? { fallbackReason: verification.fallbackReason }
                    : {}),
                },
                recall: {
                  source: state.recallSource,
                  timesSeenBefore: state.seenBefore,
                  note:
                    state.seenBefore > 0 && d.misconception !== 'none'
                      ? `We have met this ${state.seenBefore === 1 ? 'once' : `${state.seenBefore} times`} before.`
                      : '',
                },
                grounding: state.grounding ?? bundledGrounding[d.misconception],
              },
            });
            return {
              status: 'done',
              detail: d.uncertain
                ? 'Not sure enough to point, so the tutor asks instead of guessing.'
                : d.firstWrongLine === null
                  ? 'Working is sound: no correction, one reasoning question.'
                  : `One pointing question on line ${d.firstWrongLine + 1}. No answer revealed.`,
            };
          },
        );
        return { ok: true };
      },
    });

    const workflow = createWorkflow({
      id: 'tutorpen-brain',
      inputSchema: ok,
      outputSchema: ok,
    })
      .then(triageStep)
      .then(readStep)
      .then(verifyStep)
      .then(memoryStep)
      .then(twinStep)
      .then(coachStep)
      .commit();

    const workflowRun = await workflow.createRun();
    const outcome = await workflowRun.start({ inputData: { ok: true } });
    if (outcome.status !== 'success') {
      const failed = Object.values(outcome.steps ?? {}).find(
        (s) => (s as { status?: string }).status === 'failed',
      ) as { error?: unknown } | undefined;
      const message =
        failed?.error instanceof Stop
          ? failed.error.message
          : typeof (failed?.error as { message?: unknown })?.message ===
                'string' && (failed!.error as { name?: string }).name === 'Stop'
            ? (failed!.error as { message: string }).message
            : stopMessage(failed?.error);
      await ctx.runMutation(internal.store.finish, {
        worksheetId,
        error: message,
      });
    }
  },
});

const GENERIC =
  'Something went wrong while reading this page. Please try again.';
function stopMessage(error: unknown): string {
  // Mastra may serialise step errors; only messages we wrote ourselves are shown.
  const text =
    typeof error === 'string'
      ? error
      : ((error as { message?: string })?.message ?? '');
  return STOP_MESSAGES.find((m) => text.includes(m)) ?? GENERIC;
}
const STOP_MESSAGES = [
  'The photo is no longer available.',
  'The tutor is resting right now. Try one of the sample pages, or come back later.',
  'I could not find readable maths working on this page. Try a closer, brighter photo of one question.',
  'This looks like a test in progress, so I will not give hints on it. Bring it back after it has been marked.',
  'The tutor could not read this page just now. Please try again in a moment.',
  'The maths engines did not agree on this page, so I will not guess. Please try another photo.',
];

export const forgetMemory = internalAction({
  args: { learnerKey: v.string() },
  handler: async (_ctx: ActionCtx, args) => {
    if (process.env.SUPERMEMORY_API_KEY)
      await forgetLearner(process.env.SUPERMEMORY_API_KEY, args.learnerKey);
  },
});
