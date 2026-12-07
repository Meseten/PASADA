// WINDOW E2E: nothing may sit out of frame at any window size the app
// allows. PASADA is a desktop app (Windows build, packaged on Linux): the
// window opens at 1280x720 maximized and refuses to shrink below 1024x640
// (src-tauri/tauri.conf.json), so these are real window sizes, not phones.
//
// Runs against the REAL stack like pasada_core.spec.ts: production static
// export + real FastAPI + real SQLite on an isolated data dir.
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const ADMIN = { first: 'E2E', last: 'ADMIN', user: 'E2E ADMIN', pass: 'password123' };
const ROUTE = 'BATODA';
const API = 'http://127.0.0.1:43888';

const VIEWPORTS = [
  { name: 'smallest-window', width: 1024, height: 640 },
  { name: 'default-window', width: 1280, height: 720 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'desktop', width: 1920, height: 1080 },
  { name: 'ultrawide', width: 2560, height: 1440 },
];

const PAGES = [
  { path: '/dashboard', label: 'dashboard' },
  { path: '/search', label: 'global search' },
  { path: `/toda/${ROUTE}`, label: 'TODA line' },
  { path: '/settings', label: 'settings' },
  { path: '/logs', label: 'activity history' },
];

async function loginViaApi(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${API}/token`, {
    data: { username: ADMIN.user, password: ADMIN.pass },
  });
  expect(res.ok(), 'seeded Admin should be able to sign in').toBeTruthy();
  const body = await res.json();
  return body.access_token as string;
}

// Seed the same office the core spec uses. A second run against an office
// that already has accounts skips the signup instead of failing on it.
async function ensureOffice(request: APIRequestContext) {
  const signup = await request.post(`${API}/signup`, {
    data: {
      first_name: ADMIN.first, last_name: ADMIN.last, username: ADMIN.user,
      password: ADMIN.pass, password_confirm: ADMIN.pass, role: 'Clerk',
    },
  });
  if (signup.ok()) {
    const token = await loginViaApi(request);
    await request.post(`${API}/admin/bootstrap`, {
      data: { password: ADMIN.pass },
      headers: { Authorization: `Bearer ${token}` },
    });
  } else {
    expect([400, 403], `signup should either work or report that accounts exist (got ${signup.status()})`).toContain(signup.status());
  }

  // Always seed the row, on a fresh office too: returning after the
  // bootstrap above left a fresh data folder with no operator at all, so the
  // TODA line never appeared and the recovery test waited out its budget.
  const token = await loginViaApi(request);
  // One operator so the TODA page renders a row; a duplicate is harmless.
  await request.post(`${API}/api/operators`, {
    data: {
      operator_name: 'RESPONSIVE SUBJECT', route: ROUTE,
      address: 'RESPONSIVE ROAD', make: 'HONDA', plate_no: '2026-8888',
    },
    headers: { Authorization: `Bearer ${token}` },
  });
}

async function loginViaUi(page: Page) {
  await page.goto('/');
  await page.waitForSelector('button:has-text("Log In")', { timeout: 30000 });
  await page.fill('input[placeholder="E.g. JUAN DELA CRUZ"]', ADMIN.user);
  await page.fill('input[type="password"]', ADMIN.pass);
  await page.click('button:has-text("Log In")');
  await page.waitForURL(/\/dashboard\/?$/, { timeout: 30000 });
}

// Horizontal overflow of the PAGE itself (a data table scrolling inside its
// own wrapper is fine, and is skipped by walking up the parents below).
//
// The fast path only reads the page width: walking every element and calling
// getComputedStyle on each ancestor is thousands of style reads on a records
// page and blew through the test budget on its own. The element walk runs
// ONLY when the page really does scroll sideways, so a failure still names the
// element to fix instead of just a number.
async function pageOverflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const windowWidth = window.innerWidth;
    const documentWidth = Math.max(doc.scrollWidth, document.body.scrollWidth);
    if (documentWidth <= windowWidth + 1) return { documentWidth, windowWidth, offenders: [] as string[] };

    const offenders: string[] = [];
    const scrolls = ['auto', 'scroll', 'hidden', 'clip'];

    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right <= windowWidth + 1 && rect.left >= -1) continue;
      const style = getComputedStyle(el);
      if (style.position === 'fixed') continue;
      // An element inside a container that scrolls (or clips) sideways is
      // deliberately reachable/clipped there: not a page overflow.
      let p: HTMLElement | null = el.parentElement;
      let insideScroller = false;
      while (p) {
        if (scrolls.includes(getComputedStyle(p).overflowX)) { insideScroller = true; break; }
        p = p.parentElement;
      }
      if (insideScroller) continue;
      offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)}`);
      if (offenders.length >= 6) break;
    }

    return { documentWidth, windowWidth, offenders };
  });
}

test.describe('PASADA fits every window size', () => {
  test.beforeAll(async ({ request }) => {
    await ensureOffice(request);
  });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('pasada_tour_done', '1'));
  });

  test('the TODA lines recover by themselves when the engine answers late', async ({ page }) => {
    // THE FIRST-OPEN BUG: the window is up before the engine binds its port,
    // and the sidebar used to fetch once, fail, and stay empty until the
    // clerk clicked another page. The first two calls are failed here on
    // purpose; a fresh context has no cached list, so the row can only come
    // from a later call that was allowed through.
    let refused = 0;
    let attempts = 0;
    await page.route('**/stats/global**', async (route) => {
      attempts += 1;
      if (refused < 2) {
        refused += 1;
        await route.abort('failed');
        return;
      }
      await route.continue();
    });

    await loginViaUi(page);
    await expect(page.getByRole('link', { name: ROUTE, exact: true })).toBeVisible({ timeout: 30000 });
    expect(refused, 'two calls must have failed first').toBe(2);
    expect(attempts, 'a later call must have been let through').toBeGreaterThan(2);
  });

  test('no page leaves the window at any size', async ({ page }) => {
    // 5 window sizes x 5 pages is 25 loads (measured ~59 s). The default
    // 60 s budget leaves no room for a slow machine, and a timeout would
    // read as a layout failure.
    test.setTimeout(150_000);
    await loginViaUi(page);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const target of PAGES) {
        await page.goto(target.path);
        await expect(page.locator('main')).toBeVisible({ timeout: 30000 });
        // Let fonts, charts and the sidebar settle before measuring.
        await page.waitForTimeout(400);

        const result = await pageOverflow(page);
        expect(
          result.documentWidth,
          `${target.label} at ${vp.name} (${vp.width}px) scrolls sideways: ` +
            `${result.documentWidth}px of content in ${result.windowWidth}px`
        ).toBeLessThanOrEqual(result.windowWidth + 1);
        expect(
          result.offenders,
          `${target.label} at ${vp.name} (${vp.width}px) has content out of frame: ` +
            result.offenders.join(' | ')
        ).toEqual([]);
      }
    }
  });

  test('dashboard export buttons stay inside their card on every size', async ({ page }) => {
    await loginViaUi(page);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/dashboard');

      for (const name of ['TODA Renewal Summary', 'Masterlist']) {
        const button = page.getByRole('button', { name });
        await expect(button, `${name} should be reachable at ${vp.name}`).toBeVisible({ timeout: 30000 });
        const box = await button.boundingBox();
        expect(box, `${name} should have a layout box at ${vp.name}`).not.toBeNull();
        expect(
          box!.x + box!.width,
          `${name} pokes past the right edge at ${vp.name} (${vp.width}px)`
        ).toBeLessThanOrEqual(vp.width + 1);
        expect(box!.x, `${name} pokes past the left edge at ${vp.name}`).toBeGreaterThanOrEqual(-1);
      }
    }
  });

  test('the sidebar is always on screen, even at the smallest window (1024 px)', async ({ page }) => {
    // The window's minimum is 1024x640 (src-tauri/tauri.conf.json), so this
    // is the tightest a clerk can make it. The sidebar must still navigate
    // there, and there must be no second, phone-style menu: this app has no
    // phone layout. Wider windows are covered by the test above.
    await page.setViewportSize({ width: 1024, height: 640 });
    await loginViaUi(page);

    await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: ROUTE, exact: true })).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toHaveCount(0);
  });
});
