import { randomInt } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * The main promise of the product, end to end:
 *   1. an owner signs up and publishes a profile with some details visible to
 *      everyone, some only to approved people, and some hidden;
 *   2. a stranger sees only the public details;
 *   3. a signed-in second person finds the profile by search and asks for access;
 *   4. the owner approves;
 *   5. the second person now sees the approved details, and still never the hidden ones.
 *
 * All visible text comes from the English message file, so wording changes do
 * not break the test. Setting the visibilities goes through the API (using the
 * owner's real session) instead of the 1,500-line editor screen; that is
 * where the visibility rules are enforced, which is what this test proves.
 */

const WEB_URL = process.env.E2E_WEB_URL ?? 'http://localhost:3000';
const API_URL = process.env.E2E_API_URL ?? 'http://localhost:4000';
const API_LOG = path.resolve(__dirname, '../.e2e/api.log');

type Messages = { [key: string]: string | Messages };
const messages = JSON.parse(
  readFileSync(path.resolve(__dirname, '../src/messages/en.json'), 'utf8'),
) as Messages;

/** Looks up UI text such as copy('signin.sendCode') in the English message file. */
function copy(key: string): string {
  let node: string | Messages | undefined = messages;
  for (const part of key.split('.')) {
    node = typeof node === 'object' ? node[part] : undefined;
  }
  if (typeof node !== 'string') throw new Error(`Missing message key: ${key}`);
  return node;
}

function randomLetters(length: number): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz';
  let out = '';
  for (let i = 0; i < length; i += 1) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** A fresh, valid Kenyan mobile number so repeated runs never collide. */
function randomKenyanPhone(): string {
  return `07${String(randomInt(10_000_000, 99_999_999))}`;
}

/** Reads the newest sign-in code the API printed after the given log offset. */
async function readOtpAfter(offset: number): Promise<string> {
  let code = '';
  await expect
    .poll(
      () => {
        const text = readFileSync(API_LOG).subarray(offset).toString('utf8');
        const lines = text.split('\n').filter((line) => line.includes('DEV OTP'));
        const last = lines[lines.length - 1];
        if (!last) return '';
        try {
          const parsed = JSON.parse(last) as { otp?: unknown };
          code = typeof parsed.otp === 'string' ? parsed.otp : '';
        } catch {
          code = '';
        }
        return code;
      },
      { message: 'waiting for the sign-in code in the API log', timeout: 20_000 },
    )
    .toMatch(/^\d{6}$/);
  return code;
}

async function signIn(page: Page, phone: string): Promise<void> {
  await page.goto('/signin');
  await page.getByLabel(copy('signin.phoneLabel'), { exact: true }).fill(phone);
  const offset = statSync(API_LOG).size;
  await page.getByRole('button', { name: copy('signin.sendCode') }).click();
  const code = await readOtpAfter(offset);
  await page.getByLabel(copy('signin.codeLabel'), { exact: true }).fill(code);
  await page.getByRole('button', { name: copy('signin.verify'), exact: true }).click();
}

async function csrfHeaders(context: BrowserContext): Promise<Record<string, string>> {
  const cookies = await context.cookies(API_URL);
  const token = cookies.find((cookie) => cookie.name === 'csrf' || cookie.name === '__Host-csrf')?.value;
  if (!token) throw new Error('The CSRF cookie was not set after sign-in');
  return { Origin: WEB_URL, 'x-csrf-token': token, 'Content-Type': 'application/json' };
}

test('approved details reach only the people the owner approves', async ({ browser }) => {
  const suffix = randomLetters(8);
  const handle = `e2e-${suffix}`;
  const displayName = `Tester ${suffix}`;
  const approvedAbout = `Approved about text ${suffix}`;
  const approvedEmail = `approved-${suffix}@example.com`;
  const hiddenPhone = `+2547${String(randomInt(10_000_000, 99_999_999))}`;

  const ownerContext = await browser.newContext();
  const viewerContext = await browser.newContext();
  const strangerContext = await browser.newContext();

  try {
    /* ---------------------------- 1. Owner ---------------------------- */
    const owner = await ownerContext.newPage();
    await signIn(owner, randomKenyanPhone());
    await expect(owner).toHaveURL(/\/onboarding$/);

    await owner.getByLabel(copy('onboarding.handleLabel'), { exact: true }).fill(handle);
    await expect(owner.getByText(copy('onboarding.handleAvailable'))).toBeVisible();
    await owner.getByLabel(copy('onboarding.displayNameLabel'), { exact: true }).fill(displayName);
    await owner.getByRole('button', { name: copy('onboarding.submit'), exact: true }).click();
    await expect(owner).toHaveURL(/\/me$/);

    // Publish with a mix of PUBLIC, APPROVED and HIDDEN details.
    const update = await ownerContext.request.put(`${API_URL}/api/v1/me/profile`, {
      headers: await csrfHeaders(ownerContext),
      data: {
        about: approvedAbout,
        contacts: [
          { type: 'EMAIL', label: 'Email', value: approvedEmail, visibility: 'APPROVED' },
          { type: 'PHONE', label: 'Call', value: hiddenPhone, visibility: 'HIDDEN' },
        ],
        visibilities: {
          displayName: 'PUBLIC',
          headline: 'APPROVED',
          occupation: 'PUBLIC',
          organisationType: 'PUBLIC',
          organisations: 'HIDDEN',
          services: 'APPROVED',
          about: 'APPROVED',
          location: 'PUBLIC',
          photo: 'PUBLIC',
        },
        status: 'PUBLISHED',
      },
    });
    expect(update.ok(), await update.text()).toBeTruthy();

    /* ---------------------- 2. A stranger (anonymous) ---------------------- */
    const stranger = await strangerContext.newPage();
    await stranger.goto(`/p/${handle}`);
    await expect(stranger.getByRole('heading', { name: displayName })).toBeVisible();
    expect(await stranger.content()).not.toContain(approvedEmail);
    expect(await stranger.content()).not.toContain(approvedAbout);
    expect(await stranger.content()).not.toContain(hiddenPhone);

    /* ----------------- 3. Second person finds it and asks ----------------- */
    const viewer = await viewerContext.newPage();
    await signIn(viewer, randomKenyanPhone());
    await expect(viewer).toHaveURL(/\/onboarding$/);

    await viewer.goto('/search');
    await viewer.getByLabel(copy('search.queryLabel'), { exact: true }).fill(displayName);
    await viewer.getByRole('button', { name: copy('search.submit'), exact: true }).click();
    const resultLink = viewer.locator(`a[href$="/p/${handle}"]`).first();
    await expect(resultLink).toBeVisible();
    await resultLink.click();
    await expect(viewer).toHaveURL(new RegExp(`/p/${handle}$`));

    // Before approval: the approved and hidden details are not on the page.
    await expect(viewer.getByRole('heading', { name: displayName })).toBeVisible();
    expect(await viewer.content()).not.toContain(approvedEmail);

    await viewer.getByLabel(copy('profile.messageLabel')).fill('Hello, I would like to see your contact.');
    await viewer.getByRole('button', { name: copy('profile.requestSubmit'), exact: true }).click();
    await expect(viewer.getByText(copy('profile.requestPending')).first()).toBeVisible();

    /* ------------------------- 4. Owner approves ------------------------- */
    await owner.goto('/me/access');
    await owner.getByRole('button', { name: copy('access.approve'), exact: true }).click();
    await expect(owner.getByText(copy('access.approvedDone')).first()).toBeVisible();

    /* -------------- 5. Second person now sees approved details -------------- */
    await viewer.reload();
    await expect(viewer.getByText(approvedEmail)).toBeVisible();
    await expect(viewer.getByText(approvedAbout)).toBeVisible();
    // The hidden contact never reaches anyone but the owner, approved or not.
    expect(await viewer.content()).not.toContain(hiddenPhone);

    // Search results never carry approved-only details, even for approved people.
    await viewer.goto('/search');
    await viewer.getByLabel(copy('search.queryLabel'), { exact: true }).fill(displayName);
    await viewer.getByRole('button', { name: copy('search.submit'), exact: true }).click();
    await expect(viewer.locator(`a[href$="/p/${handle}"]`).first()).toBeVisible();
    expect(await viewer.content()).not.toContain(approvedEmail);
  } finally {
    await ownerContext.close();
    await viewerContext.close();
    await strangerContext.close();
  }
});
