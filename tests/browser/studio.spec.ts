import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const shots = process.env.TUTORPEN_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (page: Page, name: string, fullPage = false) => {
  if (shots)
    await page.screenshot({
      path: `${shots}/${test.info().project.name}-${name}.png`,
      fullPage,
    });
};

const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);

test('Judge Demo runs end to end with one click and no login', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'A little clarity',
  );
  await expect(
    page.locator('input[type=password], input[type=email]'),
  ).toHaveCount(0);
  await noSideScroll(page);
  await shot(page, 'home');

  await page.getByRole('button', { name: 'Run the Judge Demo' }).click();

  // The pupil sees one pointing question and one circled line, not the answer.
  const hint = page.getByTestId('hint');
  await expect(hint).toBeVisible({ timeout: 45_000 });
  await expect(hint).toContainText('?');
  await expect(hint).not.toContainText('32');
  await expect(page.getByTestId('callout-look')).toHaveCount(1);
  await expect(page.getByTestId('callout-sound')).toHaveCount(2);
  await expect(page.getByTestId('verified')).toBeVisible();

  // The callout sits on the third handwritten line of the photo.
  const photo = (await page.locator('.page img').boundingBox())!;
  const look = (await page.getByTestId('callout-look').boundingBox())!;
  const centre = (look.y + look.height / 2 - photo.y) / photo.height;
  expect(centre).toBeGreaterThan(0.53);
  expect(centre).toBeLessThan(0.6);

  // Judge view shows the six-step pipeline, written live to Convex.
  const steps = page.getByTestId('pipeline-steps').locator('li');
  await expect(steps).toHaveCount(6);
  await expect(page.getByTestId('pipeline-steps')).toContainText(
    'Checking every number',
  );
  await expect(page.getByLabel('Partner status')).toContainText('Convex live');

  // Parent Radar updated reactively.
  await expect(page.getByTestId('radar-row')).toContainText(
    'Fraction of remainder vs. whole',
  );
  await expect(page.getByTestId('radar-row')).toContainText('seen 1×');
  await noSideScroll(page);
  await shot(page, 'judge-demo', test.info().project.name.startsWith('mobile'));

  // The pipeline is toggleable: hidden detail for pupils.
  await page.getByRole('button', { name: /Hide judge view/ }).click();
  await expect(page.getByTestId('pipeline-steps')).toHaveCount(0);
  await expect(page.getByTestId('pipeline-summary')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the twin is a new problem whose proven key stays hidden until solved', async ({
  page,
}) => {
  await page.goto('/?demo=1');
  const question = page.getByTestId('twin-question');
  await expect(question).toBeVisible({ timeout: 45_000 });
  const text = (await question.innerText()).replace(/\s+/g, ' ');
  expect(text).not.toContain('Mei');

  // Work the twin independently of the app's key.
  const m =
    /has (\d+) .*? (\d+)\/(\d+) of them .*? (\d+)\/(\d+) of the remaining/.exec(
      text,
    )!;
  const [whole, n1, d1, n2, d2] = m.slice(1).map(Number);
  const left = whole - (whole * n1) / d1;
  const answer = left - (left * n2) / d2;
  const slip = left - (whole * n2) / d2;
  expect(Number.isInteger(answer)).toBe(true);
  expect(slip).not.toBe(answer);

  const feedback = page.getByTestId('twin-feedback');
  await page.getByLabel('Your answer').fill(String(slip));
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(feedback).toContainText('same slip');
  await expect(feedback).not.toContainText(`${answer} `);
  await expect(page.locator('.proof')).toHaveCount(0);

  await page.getByLabel('Your answer').fill(String(answer));
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(feedback).toContainText('matches the proven answer');
  await expect(page.locator('.proof li')).toHaveCount(4);
  await expect(page.getByTestId('radar-row')).toContainText(
    'Fresh tries solved: 1 of 1',
  );
  await shot(
    page,
    'twin-solved',
    test.info().project.name.startsWith('mobile'),
  );
});

test('memory recurs across pages, sound work is left alone, and data can be deleted', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Mei’s star stickers/ }).click();
  await expect(page.getByTestId('radar-row')).toContainText('seen 1×', {
    timeout: 45_000,
  });
  await page.getByRole('button', { name: /Jun’s ribbon/ }).click();
  await expect(page.getByTestId('radar-row')).toContainText('seen 2×', {
    timeout: 45_000,
  });
  await expect(page.locator('.badge.memory')).toContainText(
    'met this once before',
  );

  await page.getByRole('button', { name: /Lina’s beads/ }).click();
  await expect(page.getByTestId('hint')).toContainText('Why did you', {
    timeout: 45_000,
  });
  await expect(page.getByTestId('callout-look')).toHaveCount(0);
  await expect(page.getByTestId('radar-row')).toHaveCount(1);

  await page.getByRole('button', { name: /Delete my pages/ }).click();
  await expect(page.getByTestId('radar-row')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('an upload that is not a readable photo fails honestly', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('file').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a photo'),
  });
  await expect(page.getByRole('alert')).toContainText('photo');
});
