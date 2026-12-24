import { v } from 'convex/values';
import { internal } from './_generated/api';
import { mutation, query } from './_generated/server';
import { misconceptions } from './lib/concepts';
import { eq, parseRational } from './lib/rational';
import { budgetMicroUsd } from './lib/models';

// No login wall: the browser holds a random key that scopes everything it can
// read or write. It is a capability, not an identity.
const learnerKey = v.string();
const KEY = /^[a-f0-9-]{36}$/;
function assertKey(key: string) {
  if (!KEY.test(key)) throw new Error('Invalid learner key');
}
const MAX_BYTES = 4_000_000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DAILY_LIMIT = 40;

export const generateUploadUrl = mutation({
  args: { learnerKey },
  handler: async (ctx, args) => {
    assertKey(args.learnerKey);
    return await ctx.storage.generateUploadUrl();
  },
});

export const submit = mutation({
  args: {
    learnerKey,
    storageId: v.id('_storage'),
    sampleId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertKey(args.learnerKey);
    // One upload backs one worksheet: a photo already in use cannot be
    // attached again, or deleted, by someone who learns its id.
    const taken = await ctx.db
      .query('worksheets')
      .withIndex('by_storage', (q) => q.eq('storageId', args.storageId))
      .first();
    if (taken) throw new Error('That photo has already been submitted.');
    const file = await ctx.db.system.get('_storage', args.storageId);
    if (
      !file ||
      file.size > MAX_BYTES ||
      !IMAGE_TYPES.includes(file.contentType ?? '')
    ) {
      // The hourly purge removes the rejected file; a delete here would roll back with the throw.
      throw new Error('Please upload a JPEG, PNG or WebP photo under 4 MB.');
    }
    const recent = await ctx.db
      .query('worksheets')
      .withIndex('by_learner', (q) =>
        q
          .eq('learnerKey', args.learnerKey)
          .gt('_creationTime', Date.now() - 24 * 60 * 60 * 1000),
      )
      .take(DAILY_LIMIT);
    if (recent.length >= DAILY_LIMIT) {
      throw new Error('That is enough pages for today. Come back tomorrow.');
    }
    const worksheetId = await ctx.db.insert('worksheets', {
      learnerKey: args.learnerKey,
      storageId: args.storageId,
      ...(args.sampleId ? { sampleId: args.sampleId.slice(0, 24) } : {}),
      status: 'queued',
    });
    await ctx.scheduler.runAfter(0, internal.brain.run, { worksheetId });
    return worksheetId;
  },
});

export const get = query({
  args: { learnerKey, worksheetId: v.id('worksheets') },
  handler: async (ctx, args) => {
    const worksheet = await ctx.db.get('worksheets', args.worksheetId);
    if (!worksheet || worksheet.learnerKey !== args.learnerKey) return null;
    const { learnerKey: _key, storageId, ...rest } = worksheet;
    return { ...rest, imageUrl: await ctx.storage.getUrl(storageId) };
  },
});

export const recent = query({
  args: { learnerKey },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query('worksheets')
      .withIndex('by_learner', (q) => q.eq('learnerKey', args.learnerKey))
      .order('desc')
      .take(6);
    return rows.map((w) => ({
      _id: w._id,
      _creationTime: w._creationTime,
      status: w.status,
      sampleId: w.sampleId,
      misconception: w.analysis?.misconception,
    }));
  },
});

export const traces = query({
  args: { learnerKey, worksheetId: v.id('worksheets') },
  handler: async (ctx, args) => {
    const worksheet = await ctx.db.get('worksheets', args.worksheetId);
    if (!worksheet || worksheet.learnerKey !== args.learnerKey) return [];
    return await ctx.db
      .query('traces')
      .withIndex('by_worksheet', (q) => q.eq('worksheetId', args.worksheetId))
      .take(20);
  },
});

export const twin = query({
  args: { learnerKey, worksheetId: v.id('worksheets') },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query('twins')
      .withIndex('by_worksheet', (q) => q.eq('worksheetId', args.worksheetId))
      .first();
    if (!row || row.learnerKey !== args.learnerKey) return null;
    // The proven answer key stays on the server until the child has tried.
    const solved = row.attempt?.outcome === 'correct';
    return {
      _id: row._id,
      question: row.question,
      answerUnit: row.answerUnit,
      engine: row.engine,
      proofSteps: row.proof.length,
      attempt: row.attempt ?? null,
      key: solved ? { answer: row.answer, proof: row.proof } : null,
    };
  },
});

export const attemptTwin = mutation({
  args: { learnerKey, twinId: v.id('twins'), answer: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get('twins', args.twinId);
    if (!row || row.learnerKey !== args.learnerKey)
      throw new Error('Not found');
    const given = parseRational(args.answer.trim().slice(0, 20));
    const expected = parseRational(row.answer);
    if (!given || !expected) throw new Error('Type a number, like 24.');
    const trap = row.trapAnswer ? parseRational(row.trapAnswer) : null;
    const outcome = eq(given, expected)
      ? ('correct' as const)
      : trap && eq(given, trap)
        ? ('same_slip' as const)
        : ('other' as const);
    const first = !row.attempt;
    await ctx.db.patch('twins', args.twinId, {
      attempt: { value: args.answer.trim().slice(0, 20), outcome },
    });
    if (row.misconception !== 'none') {
      const radar = await ctx.db
        .query('radar')
        .withIndex('by_learner', (q) =>
          q
            .eq('learnerKey', args.learnerKey)
            .eq('misconception', row.misconception),
        )
        .unique();
      if (radar)
        await ctx.db.patch('radar', radar._id, {
          twinsTried: radar.twinsTried + (first ? 1 : 0),
          twinsRight:
            radar.twinsRight +
            (outcome === 'correct' && row.attempt?.outcome !== 'correct'
              ? 1
              : 0),
        });
    }
    return outcome;
  },
});

export const radar = query({
  args: { learnerKey },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query('radar')
      .withIndex('by_learner', (q) => q.eq('learnerKey', args.learnerKey))
      .take(10);
    return rows
      .sort((a, b) => b.seen - a.seen || b.lastSeenAt - a.lastSeenAt)
      .map((r) => ({
        misconception: r.misconception,
        ...misconceptions[r.misconception],
        seen: r.seen,
        lastSeenAt: r.lastSeenAt,
        twinsTried: r.twinsTried,
        twinsRight: r.twinsRight,
        memory: r.memory,
      }));
  },
});

/** Which partners are live on this deployment. Booleans only; no key ever leaves the server. */
export const stack = query({
  args: {},
  handler: async (ctx) => {
    const ledger = await ctx.db
      .query('ledger')
      .withIndex('by_key', (q) => q.eq('key', 'models'))
      .unique();
    const budget = budgetMicroUsd(process.env.BUDGET_MICRO_USD);
    return {
      anthropic: !!process.env.ANTHROPIC_API_KEY,
      daytona: !!process.env.DAYTONA_API_KEY,
      supermemory: !!process.env.SUPERMEMORY_API_KEY,
      firecrawl: !!process.env.FIRECRAWL_API_KEY,
      liveReadsLeft: (ledger?.microUsd ?? 0) < budget,
    };
  },
});

/** Delete everything this browser's key can see, photos included. */
export const forget = mutation({
  args: { learnerKey },
  handler: async (ctx, args) => {
    assertKey(args.learnerKey);
    const worksheets = await ctx.db
      .query('worksheets')
      .withIndex('by_learner', (q) => q.eq('learnerKey', args.learnerKey))
      .take(60);
    for (const w of worksheets) {
      const traces = await ctx.db
        .query('traces')
        .withIndex('by_worksheet', (q) => q.eq('worksheetId', w._id))
        .take(30);
      for (const t of traces) await ctx.db.delete('traces', t._id);
      await ctx.storage.delete(w.storageId);
      await ctx.db.delete('worksheets', w._id);
    }
    for (const table of ['twins', 'radar'] as const) {
      const rows = await ctx.db
        .query(table)
        .withIndex('by_learner', (q) => q.eq('learnerKey', args.learnerKey))
        .take(100);
      for (const r of rows) await ctx.db.delete(table, r._id);
    }
    await ctx.scheduler.runAfter(0, internal.brain.forgetMemory, {
      learnerKey: args.learnerKey,
    });
    return worksheets.length;
  },
});
