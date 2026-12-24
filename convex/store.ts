// Internal reads and writes the brain action uses. Actions cannot touch the
// database directly, so every trace row, twin and radar update goes through here.
import { v } from 'convex/values';
import { internalMutation, internalQuery } from './_generated/server';
import { analysis, misconceptionId } from './schema';
import { budgetMicroUsd } from './lib/models';

export const begin = internalMutation({
  args: { worksheetId: v.id('worksheets') },
  handler: async (ctx, args) => {
    const worksheet = await ctx.db.get('worksheets', args.worksheetId);
    if (!worksheet || worksheet.status !== 'queued') return null;
    await ctx.db.patch('worksheets', args.worksheetId, { status: 'running' });
    const file = await ctx.db.system.get('_storage', worksheet.storageId);
    return {
      learnerKey: worksheet.learnerKey,
      storageId: worksheet.storageId,
      sampleId: worksheet.sampleId,
      sha256: file?.sha256 ?? null,
      contentType: file?.contentType ?? 'image/jpeg',
    };
  },
});

export const trace = internalMutation({
  args: {
    id: v.optional(v.id('traces')),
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
  },
  handler: async (ctx, { id, ...row }) => {
    if (id) {
      await ctx.db.patch('traces', id, row);
      return id;
    }
    return await ctx.db.insert('traces', row);
  },
});

export const finish = internalMutation({
  args: {
    worksheetId: v.id('worksheets'),
    analysis: v.optional(analysis),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch('worksheets', args.worksheetId, {
      status: args.analysis ? 'done' : 'failed',
      ...(args.analysis ? { analysis: args.analysis } : {}),
      ...(args.error ? { error: args.error } : {}),
    });
  },
});

/** Reserve model spend before a call. Samples stop at half the budget so uploads still work. */
export const reserve = internalMutation({
  args: { microUsd: v.number(), sample: v.boolean() },
  handler: async (ctx, args) => {
    const budget = budgetMicroUsd(process.env.BUDGET_MICRO_USD);
    const limit = args.sample ? budget / 2 : budget;
    const row = await ctx.db
      .query('ledger')
      .withIndex('by_key', (q) => q.eq('key', 'models'))
      .unique();
    const spent = row?.microUsd ?? 0;
    if (spent + args.microUsd > limit) return false;
    if (row)
      await ctx.db.patch('ledger', row._id, {
        microUsd: spent + args.microUsd,
        runs: row.runs + 1,
      });
    else
      await ctx.db.insert('ledger', {
        key: 'models',
        microUsd: args.microUsd,
        runs: 1,
      });
    return true;
  },
});

export const settle = internalMutation({
  args: { reserved: v.number(), actual: v.number() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('ledger')
      .withIndex('by_key', (q) => q.eq('key', 'models'))
      .unique();
    if (row)
      await ctx.db.patch('ledger', row._id, {
        microUsd: Math.max(0, row.microUsd - args.reserved + args.actual),
      });
  },
});

export const kvGet = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) =>
    await ctx.db
      .query('kv')
      .withIndex('by_key', (q) => q.eq('key', args.key))
      .unique(),
});

export const kvSet = internalMutation({
  args: { key: v.string(), value: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('kv')
      .withIndex('by_key', (q) => q.eq('key', args.key))
      .unique();
    const next = { key: args.key, value: args.value, at: Date.now() };
    if (row) await ctx.db.patch('kv', row._id, next);
    else await ctx.db.insert('kv', next);
  },
});

/** Count the sighting on the radar and return how often it was seen before. */
export const sight = internalMutation({
  args: {
    learnerKey: v.string(),
    misconception: misconceptionId,
    memory: v.union(v.literal('supermemory'), v.literal('convex')),
    record: v.boolean(),
    /** Recording is skipped if this page was deleted meanwhile, so "forget" stays forgotten. */
    worksheetId: v.optional(v.id('worksheets')),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('radar')
      .withIndex('by_learner', (q) =>
        q
          .eq('learnerKey', args.learnerKey)
          .eq('misconception', args.misconception),
      )
      .unique();
    const before = row?.seen ?? 0;
    if (!args.record) return before;
    if (args.worksheetId && !(await ctx.db.get('worksheets', args.worksheetId)))
      return before;
    if (row)
      await ctx.db.patch('radar', row._id, {
        seen: before + 1,
        lastSeenAt: Date.now(),
        memory: args.memory,
      });
    else
      await ctx.db.insert('radar', {
        learnerKey: args.learnerKey,
        misconception: args.misconception,
        seen: 1,
        lastSeenAt: Date.now(),
        twinsTried: 0,
        twinsRight: 0,
        memory: args.memory,
      });
    return before;
  },
});

export const saveTwin = internalMutation({
  args: {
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
  },
  handler: async (ctx, args) => {
    await ctx.db.insert('twins', args);
  },
});

/** Photos are practice scraps, not records: drop uploads after a day. */
export const purge = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query('worksheets')
      .withIndex('by_creation_time', (q) =>
        q.lt('_creationTime', Date.now() - 24 * 60 * 60 * 1000),
      )
      .take(50);
    for (const w of old) {
      const traces = await ctx.db
        .query('traces')
        .withIndex('by_worksheet', (q) => q.eq('worksheetId', w._id))
        .take(30);
      for (const t of traces) await ctx.db.delete('traces', t._id);
      const twins = await ctx.db
        .query('twins')
        .withIndex('by_worksheet', (q) => q.eq('worksheetId', w._id))
        .take(5);
      for (const t of twins) await ctx.db.delete('twins', t._id);
      await ctx.storage.delete(w.storageId);
      await ctx.db.delete('worksheets', w._id);
    }
    // Uploads that never became a worksheet (rejected or abandoned).
    const stale = ctx.db.system
      .query('_storage')
      .withIndex('by_creation_time', (q) =>
        q.lt('_creationTime', Date.now() - 60 * 60 * 1000),
      );
    let scanned = 0;
    for await (const file of stale) {
      if (++scanned > 1000) break;
      const used = await ctx.db
        .query('worksheets')
        .withIndex('by_storage', (q) => q.eq('storageId', file._id))
        .first();
      if (!used) await ctx.storage.delete(file._id);
    }
  },
});
