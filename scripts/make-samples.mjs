// Draws the fictional Judge Demo worksheet photos from convex/lib/samples.ts
// and records their hashes, so the recorded reading is only ever used for the
// exact bundled image. Run: pnpm samples
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});
const { samples, PAGE } = await vite.ssrLoadModule('/convex/lib/samples.ts');
const font = readFileSync('public/fonts/Caveat.ttf').toString('base64');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: PAGE, deviceScaleFactor: 1 });
const hashes = {};
for (const sample of samples) {
  const rules = Array.from({ length: 9 }, (_, i) => {
    const y = 660 + i * 118;
    return `<line x1="90" x2="1110" y1="${y}" y2="${y}" stroke="#b9c7d6" stroke-width="2"/>`;
  }).join('');
  const question = sample.question
    .map(
      (line, i) =>
        `<text x="130" y="${330 + i * 54}" class="print">${esc(line)}</text>`,
    )
    .join('');
  const ink = sample.layout
    .map(
      (l, i) =>
        `<text x="${l.x}" y="${l.y}" class="ink" font-size="${l.size}" transform="rotate(${[-0.6, 0.4, -0.3, 0.5, -0.4][i % 5]} ${l.x} ${l.y})">${esc(l.text)}</text>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE.width}" height="${PAGE.height}" viewBox="0 0 ${PAGE.width} ${PAGE.height}">
  <defs>
    <style>
      @font-face { font-family: Hand; src: url(data:font/ttf;base64,${font}); }
      .print { font: 500 36px 'DM Sans', 'Helvetica Neue', Arial, sans-serif; fill: #26302a; }
      .small { font: 600 24px 'DM Sans', 'Helvetica Neue', Arial, sans-serif; fill: #6b756e; letter-spacing: 2px; }
      .ink { font-family: Hand; font-weight: 600; fill: #27408b; }
    </style>
    <radialGradient id="light" cx="42%" cy="35%" r="85%">
      <stop offset="0" stop-color="#fffdf6"/><stop offset="0.7" stop-color="#f6f1e3"/><stop offset="1" stop-color="#e2dac6"/>
    </radialGradient>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0.4  0 0 0 0 0.36  0 0 0 0 0.3  0 0 0 0.07 0"/></filter>
  </defs>
  <rect width="100%" height="100%" fill="url(#light)"/>
  <rect width="100%" height="100%" filter="url(#grain)"/>
  <text x="90" y="130" class="small">PRACTICE PAGE · FICTIONAL EXAMPLE</text>
  <text x="90" y="190" class="print" font-weight="700">${esc(sample.title)}</text>
  <rect x="90" y="260" width="1020" height="${sample.question.length * 54 + 60}" rx="14" fill="none" stroke="#26302a" stroke-width="3"/>
  ${question}
  <text x="90" y="560" class="small">SHOW YOUR WORKING</text>
  ${rules}
  ${ink}
</svg>`;
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.evaluate(() => document.fonts.ready);
  const jpeg = await page.screenshot({ type: 'jpeg', quality: 82 });
  writeFileSync(`public/samples/${sample.id}.jpg`, jpeg);
  hashes[sample.id] = createHash('sha256').update(jpeg).digest('base64');
  // Report how well the estimated boxes hug the real glyphs.
  const real = await page.$$eval('text.ink', (els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    }),
  );
  sample.recorded.lines.forEach((l, i) => {
    const [x, y, w, h] = l.box;
    const r = real[i];
    console.log(
      sample.id,
      i,
      'est',
      [x * PAGE.width, y * PAGE.height, w * PAGE.width, h * PAGE.height]
        .map(Math.round)
        .join(','),
      'real',
      r.map(Math.round).join(','),
    );
  });
}
writeFileSync(
  'convex/lib/sampleHashes.json',
  JSON.stringify(hashes, null, 2) + '\n',
);
await browser.close();
await vite.close();
