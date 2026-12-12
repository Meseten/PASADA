// Packaged-build smoke: the four surfaces that only exist once the app is
// assembled (Settings, a TODA line, the Dashboard summary preview, the update card).
//
// Two ways to run it:
//   npx playwright test --project=chromium e2e/packaged-smoke.spec.ts
//     -> production static export + uvicorn backend, like the core flows.
//   PASADA_E2E_BACKEND_BIN=src-tauri/backend/pasada-backend \
//     npx playwright test --project=chromium e2e/packaged-smoke.spec.ts
//     -> the same export, but talking to the PyInstaller sidecar bundled in the
//        AppImage, so a missing hidden import or bundled template fails here
//        instead of on the office computer.
//
// The update card is expected to say updates only work inside the desktop app:
// this harness is a browser, not the Tauri shell, so that line is the correct
// output here and is what the test pins.
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

const API = "http://127.0.0.1:43888";
// Same office identity as the other specs: one shared data dir is seeded by
// whichever spec file Playwright runs first, so every spec must agree on who
// the Admin is.
const ADMIN = { first: "E2E", last: "ADMIN", user: "E2E ADMIN", pass: "password123" };
const ROUTE = "BATODA";
const OPERATOR = "PACKAGED SMOKE OPERATOR";

// Idempotent: each Playwright project runs beforeAll once against the same
// data dir, so the second project (webkit) finds the office already seeded and
// only needs to log in.
async function seedOffice(request: APIRequestContext): Promise<void> {
  const signup = await request.post(`${API}/signup`, {
    data: {
      first_name: ADMIN.first, last_name: ADMIN.last, username: ADMIN.user,
      password: ADMIN.pass, password_confirm: ADMIN.pass, role: "Clerk",
    },
  });
  // 200 creates the office. 403 means another spec file already created it,
  // because registration closes after the first account. Anything else is a
  // real failure and must not be skipped.
  expect([200, 403], `signup should create the office or report it closed (got ${signup.status()})`).toContain(signup.status());

  const login = await request.post(`${API}/token`, { data: { username: ADMIN.user, password: ADMIN.pass } });
  expect(login.ok(), "the seeded Admin should be able to log in").toBeTruthy();
  const token = (await login.json()).access_token as string;
  const auth = { Authorization: `Bearer ${token}` };

  if (signup.ok()) {
    const bootstrap = await request.post(`${API}/admin/bootstrap`, { data: { password: ADMIN.pass }, headers: auth });
    expect(bootstrap.ok(), "bootstrap should promote the first account to Admin").toBeTruthy();
  }

  // Every spec file shares one data dir, and whichever file runs first owns
  // the signup. The operator is therefore seeded on every run, not only on
  // the run that created the office; an existing SBN answers 400.
  const operator = await request.post(`${API}/api/operators`, {
    data: {
      operator_name: OPERATOR, route: ROUTE, address: "SMOKE TEST ROAD",
      make: "HONDA", plate_no: "2026-8888", motor_no: "SMOKE-MOTOR", chassis_no: "SMOKE-CHASSIS",
    },
    headers: auth,
  });
  expect([200, 400], `seeding the smoke operator should succeed or already exist (got ${operator.status()})`).toContain(operator.status());
}

async function loginViaUi(page: Page): Promise<void> {
  await page.goto("/");
  await page.waitForSelector('button:has-text("Log In")', { timeout: 30000 });
  await page.fill('input[placeholder="E.g. JUAN DELA CRUZ"]', ADMIN.user);
  await page.fill('input[type="password"]', ADMIN.pass);
  await page.click('button:has-text("Log In")');
  await page.waitForURL(/\/dashboard\/?$/, { timeout: 30000 });
}

test.describe.configure({ mode: "serial" });

test.describe("packaged build smoke", () => {
  test.beforeAll(async ({ request }) => {
    await seedOffice(request);
  });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pasada_tour_done", "1"));
  });

  test("Settings writes the preferences the record pages read", async ({ page }) => {
    await loginViaUi(page);
    await page.goto("/settings");
    const previewToggle = page.getByText("Show certificate preview automatically after saving");
    await expect(previewToggle).toBeVisible({ timeout: 30000 });

    // Off, then on: the key TodaClient and Global Search read through
    // lib/record-prefs is the same one this switch writes.
    await previewToggle.click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("pasada_show_save_preview"))).toBe("false");
    await previewToggle.click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("pasada_show_save_preview"))).toBe("true");

    const autoDateToggle = page.getByText("Auto-set Date Issued on Change Motor");
    await autoDateToggle.click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("pasada_auto_change_motor_date"))).toBe("true");
  });

  test("a TODA line lists its seeded operator", async ({ page }) => {
    await loginViaUi(page);
    await page.goto(`/toda/${ROUTE}`);
    await expect(page.getByText(OPERATOR).first()).toBeVisible({ timeout: 30000 });
  });

  test("the Dashboard opens the renewal summary preview", async ({ page }) => {
    await loginViaUi(page);
    await page.goto("/dashboard");
    await page.getByRole("button", { name: /TODA Renewal Summary/ }).click();
    await expect(page.getByText("TODA Renewal Summary Preview")).toBeVisible({ timeout: 30000 });
    await expect(page.getByText("Verify route counts before printing or downloading the official summary document.")).toBeVisible();
  });

  test("the update card renders with its check button", async ({ page }) => {
    await loginViaUi(page);
    await page.goto("/settings");
    await expect(page.getByRole("button", { name: /Check for Updates/ })).toBeVisible({ timeout: 30000 });
    await page.getByRole("button", { name: /Check for Updates/ }).click();
    await expect(page.getByText("Updates only work inside the PASADA desktop app.")).toBeVisible({ timeout: 30000 });
  });
});
