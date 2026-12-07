// Component tests for the "How Full Is The Route?" estimate's failure paths.
// The estimator answers a one-item list. A refusal (4xx/5xx) must leave the
// estimate already on screen alone; only a server that cannot be reached
// clears it, which is the behaviour the page had before the lint refactor.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const { fetchWithAuthMock } = vi.hoisted(() => ({
  fetchWithAuthMock: vi.fn<(url: string, init?: { method?: string; body?: string }) => unknown>(),
}))

vi.mock("@/lib/api", () => ({
  API_URL: "http://test.local",
  fetchWithAuth: fetchWithAuthMock,
}))

import Dashboard from "./page"

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

const STATS = {
  total_system_capacity: 5,
  vacant_slots: 0,
  daily_apps: 0,
  weekly_apps: 0,
  monthly_apps: 0,
  yearly_apps: 0,
  flagged_pending: 0,
  route_breakdown: [
    { route: "AAATODA", total: 2, active: 2, count: 2 },
    { route: "BBBTODA", total: 3, active: 1, count: 3 },
  ],
  daily_trend: [],
  weekly_trend: [],
  monthly_trend: [],
}

const ESTIMATE = {
  forecast_period: "ESTIMATE-FOR-AAATODA",
  expected_renewals: 42,
  model_confidence: "Fullness Score: 0.71",
  plausibility: "NORMAL",
  plausibility_note: "within the expected range",
  feature_importances: [],
  clustered: true,
  silhouette: 0.6,
  davies_bouldin: 0.8,
  calinski_harabasz: 120,
}

beforeEach(() => {
  fetchWithAuthMock.mockReset()
  localStorage.clear()
  localStorage.setItem("pasada_role", "Clerk")
  localStorage.setItem("pasada_token", "test-token")
  fetchWithAuthMock.mockImplementation(async (url: string) => {
    if (url.includes("/stats/global")) return ok(STATS)
    if (url.includes("/predict/AAATODA")) return ok([ESTIMATE])
    if (url.includes("/predict/BBBTODA")) return ok({ detail: "estimator refused" }, 500)
    return ok({})
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe("Dashboard estimate — failure handling", () => {
  it("keeps the shown estimate when the next route's estimate is refused", async () => {
    render(<Dashboard />)

    // The first route is selected automatically once stats arrive, so the
    // estimate appears without any click.
    expect(await screen.findByText("ESTIMATE-FOR-AAATODA", {}, { timeout: 5000 })).toBeTruthy()

    await userEvent.click(await screen.findByRole("button", { name: "BBBTODA" }))
    await waitFor(() =>
      expect(fetchWithAuthMock.mock.calls.some(([url]) => String(url).includes("/predict/BBBTODA"))).toBe(true),
    )
    await new Promise(resolve => setTimeout(resolve, 50))

    // A 500 is not an outage: the previous estimate stays on screen.
    expect(screen.getByText("ESTIMATE-FOR-AAATODA")).toBeTruthy()
    expect(screen.queryByText("AWAITING DATA")).toBeNull()
  })

  it("clears the estimate when the estimator cannot be reached at all", async () => {
    fetchWithAuthMock.mockImplementation(async (url: string) => {
      if (url.includes("/stats/global")) return ok(STATS)
      if (url.includes("/predict/AAATODA")) return ok([ESTIMATE])
      if (url.includes("/predict/BBBTODA")) throw new Error("offline")
      return ok({})
    })

    render(<Dashboard />)
    expect(await screen.findByText("ESTIMATE-FOR-AAATODA", {}, { timeout: 5000 })).toBeTruthy()

    await userEvent.click(await screen.findByRole("button", { name: "BBBTODA" }))
    await waitFor(() => expect(screen.queryByText("ESTIMATE-FOR-AAATODA")).toBeNull(), { timeout: 5000 })
    expect(screen.getByText("AWAITING DATA")).toBeTruthy()
  })
})
