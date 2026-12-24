// Submits pages to a deployed backend and prints what the Brain concluded.
// Usage: CONVEX_URL=https://... node scripts/live-check.mjs public/samples/stars.jpg [...]
import { ConvexHttpClient } from 'convex/browser';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { anyApi as api } from 'convex/server';

const client = new ConvexHttpClient(process.env.CONVEX_URL);
const learnerKey = process.env.LEARNER_KEY ?? randomUUID();
for (const path of process.argv.slice(2)) {
  const uploadUrl = await client.mutation(api.worksheets.generateUploadUrl, {
    learnerKey,
  });
  const type = path.endsWith('.png') ? 'image/png' : 'image/jpeg';
  const { storageId } = await (
    await fetch(uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body: await readFile(path),
    })
  ).json();
  const worksheetId = await client.mutation(api.worksheets.submit, {
    learnerKey,
    storageId,
  });
  let page;
  for (let i = 0; i < 90; i++) {
    page = await client.query(api.worksheets.get, { learnerKey, worksheetId });
    if (page?.status === 'done' || page?.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  const traces = await client.query(api.worksheets.traces, {
    learnerKey,
    worksheetId,
  });
  const a = page.analysis;
  console.log(`\n== ${path}: ${page.status} ${page.error ?? ''}`);
  for (const t of traces)
    console.log(
      `  [${t.status}] ${t.title} · ${t.partner} · ${t.ms}ms · ${t.detail ?? ''}`,
    );
  if (a) {
    for (const l of a.lines)
      console.log(`  ${l.check.padEnd(8)} [${l.box.join(', ')}] ${l.text}`);
    console.log(
      `  misconception=${a.misconception} proven=${a.misconceptionProven} firstWrong=${a.firstWrongLine} reader=${a.readerModel} (${a.reading})`,
    );
    console.log(
      `  verification=${a.verification.engine} checks=${a.verification.checks}`,
    );
    console.log(
      `  recall=${JSON.stringify(a.recall)} grounding=${a.grounding?.source} ${a.grounding?.url ?? ''}`,
    );
    console.log(`  hint: ${a.hint}`);
  }
}
if (process.env.FORGET)
  await client.mutation(api.worksheets.forget, { learnerKey });
