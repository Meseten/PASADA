// INACTIVE PAGE E2E: the archive's filters, its address-bar memory and its
// keyboard shortcuts, driven in the real app shell against the real backend.
//
// The assertions do not depend on how many archived rows the office holds:
// they check the controls, the URL round trip and the empty-search guard, so
// the flow is stable on a fresh scratch database and on seeded data alike.
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const ADMIN = { first: 'E2E', last: 'ADMIN', user: 'E2E ADMIN', pass: 'password123' };
const API = 'http://127.0.0.1:43888';

async function loginViaApi(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${API}/token`, {
    data: { username: ADMIN.user, password: ADMIN.pass },
  });
  expect(res.ok(), 'seeded Admin should be able to sign in').toBeTruthy();
  const body = await res.json();
  return body.access_token as string;
}

async function ensureOffice(request: APIRequestContext) {
  const signup = await request.post(`${API}/signup`, {
    data: {
      first_name: ADMIN.first, last_name: ADMIN.last, username: ADMIN.user,
      password: ADMIN.pass, password_confirm: ADMIN.pass, role: 'Clerk',
    },
  });
  // 403 is the normal answer once another spec file has created the office.
  expect([200, 403], `signup should create the office or report it closed (got ${signup.status()})`).toContain(signup.status());
  if (signup.ok()) {
    const token = await loginViaApi(request);
    await request.post(`${API}/admin/bootstrap`, {
      data: { password: ADMIN.pass },
      headers: { Authorization: `Bearer ${token}` },
    });
  }
}

async function loginViaUi(page: Page) {
  await page.goto('/');
  await page.waitForSelector('button:has-text("Log In")', { timeout: 30000 });
  await page.fill('input[placeholder="E.g. JUAN DELA CRUZ"]', ADMIN.user);
  await page.fill('input[type="password"]', ADMIN.pass);
  await page.click('button:has-text("Log In")');
  await page.waitForURL(/\/dashboard\/?$/, { timeout: 30000 });
}

test.describe('Inactive operators page', () => {
  test.beforeAll(async ({ request }) => {
    await ensureOffice(request);
  });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('pasada_tour_done', '1'));
    await loginViaUi(page);
  });

  test('offers the three filters and keeps them in the address bar', async ({ page }) => {
    await page.goto('/inactive');
    await expect(page.getByRole('heading', { name: 'Inactive Operators' })).toBeVisible({ timeout: 30000 });

    // Sort, TODA Route and Status, in that order. The header is scoped so the
    // pagination's "Rows per page" select is not counted here.
    const selects = page.locator('[data-tour="tour-inactive"] select');
    await expect(selects).toHaveCount(3);

    await selects.nth(2).selectOption('VACANT');
    await expect(page).toHaveURL(/status=VACANT/);

    // A reload must restore the choice, not reset it to All Inactive.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Inactive Operators' })).toBeVisible({ timeout: 30000 });
    await expect(page.locator('[data-tour="tour-inactive"] select').nth(2)).toHaveValue('VACANT');
  });

  test('the slash key focuses search and a hopeless search disables export', async ({ page }) => {
    await page.goto('/inactive');
    await expect(page.getByRole('heading', { name: 'Inactive Operators' })).toBeVisible({ timeout: 30000 });

    const search = page.getByPlaceholder('Search Operator, SBN...');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('/');
    await expect(search).toBeFocused();

    // No archive can hold this term, so Export Excel must switch itself off
    // instead of writing a blank file.
    await search.fill('ZZZ NO SUCH OPERATOR ZZZ');
    await expect(page.getByRole('button', { name: /Export Excel/ })).toBeDisabled();
  });
});
