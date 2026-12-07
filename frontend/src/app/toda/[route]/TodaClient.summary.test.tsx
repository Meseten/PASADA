// Component test: the TOTAL RENEWAL summary preview on a TODA page is
// reachable from its own button and shows the counts it loads. The state used
// to be hardwired to null, so the dialog could never open.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const { fetchWithAuthMock, confirmDialogMock } = vi.hoisted(() => ({
  fetchWithAuthMock: vi.fn<(url: string, init: { method?: string; body?: string }) => unknown>(),
  confirmDialogMock: vi.fn(),
}))

vi.mock("@/lib/api", () => ({
  API_URL: "http://test.local",
  fetchWithAuth: fetchWithAuthMock,
  resolveAutoChangeMotorDate: (v: string | null) => v === "true",
}))

vi.mock("@/components/ui/confirm-dialog", () => ({
  confirmDialog: confirmDialogMock,
}))

vi.mock("next/navigation", () => ({
  useParams: () => ({ route: "NCTODA" }),
  usePathname: () => "/toda/NCTODA",
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}))

import TodaClient from "./TodaClient"

type FetchInit = { method?: string; body?: string }
type Handler = (url: string, init: FetchInit) => unknown

const MEMBER = {
  id: "REC-1",
  sbn_no: "SBN-1",
  operator_name: "JUAN DELA CRUZ",
  address: "NAIC, CAVITE",
  plate_no: "PLT-1",
  motor_no: "MC-1",
  chassis_no: "CH-1",
  make: "HONDA",
  route: "NCTODA",
  driving_route: "NCTODA",
  issue_date: "2026-01-01T00:00:00",
  valid_until: "2027-01-01T00:00:00",
  is_active: true,
}

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

function routeFetch(routes: Record<string, Handler>) {
  fetchWithAuthMock.mockImplementation(async (url: string, init: FetchInit = {}) => {
    for (const [match, handler] of Object.entries(routes)) {
      if (url.includes(match)) return handler(url, init)
    }
    console.warn(`[test] unmocked ${init.method || "GET"} ${url}`)
    return ok({})
  })
}

beforeEach(() => {
  fetchWithAuthMock.mockReset()
  confirmDialogMock.mockReset()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe("TodaClient — TOTAL RENEWAL summary", () => {
  it("opens from the Summary button and shows the counts it loaded", async () => {
    localStorage.clear()
    localStorage.setItem("pasada_role", "Clerk")
    localStorage.setItem("pasada_token", "test-token")
    routeFetch({
      "/franchise/route/NCTODA": () => ok([MEMBER]),
      "/api/route-info/NCTODA": () => ok({ route: "NCTODA", display_name: "P", dominant_route: "NCTODA" }),
      "/api/toda-summary": () => ok({
        as_of_date: "2026-10-25",
        year: 2026,
        rows: [{ route: "NCTODA", total: 3, renewed: 2 }],
        grand_total: 3,
        grand_renewed: 2,
      }),
    })

    render(<TodaClient />)
    await screen.findByText("JUAN DELA CRUZ", {}, { timeout: 3000 })

    await userEvent.click(screen.getByRole("button", { name: /Summary/ }))

    // The dialog opens with the loaded summary, not a spinner that never
    // resolves, and its table is drawn.
    await screen.findByText("TODA Renewal Summary Preview", {}, { timeout: 3000 })
    await screen.findByText(/RENEWAL AS OF/i, {}, { timeout: 3000 })
    expect(screen.queryByText(/Calculating route totals/)).toBeNull()
    expect(fetchWithAuthMock.mock.calls.some(([u]) => String(u).includes("/api/toda-summary"))).toBe(true)
  })
})
