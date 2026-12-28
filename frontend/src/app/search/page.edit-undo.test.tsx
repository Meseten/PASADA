// Component tests: the Global Search page edits records with the SAME
// behaviour as a TODA page — the success toast offers "Undo Changes" right
// after a save, every History entry that saved before-values can be undone
// on its own, and the save sends the same uppercase payload with the
// auto-date preference. The network is mocked at fetchWithAuth; the
// backend snapshot/revert behaviour itself is covered by
// backend/tests/test_edit_undo.py.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const { fetchWithAuthMock, confirmDialogMock } = vi.hoisted(() => ({
  fetchWithAuthMock: vi.fn<(url: string, init: { method?: string; body?: string }) => unknown>(),
  confirmDialogMock: vi.fn(),
}))

vi.mock("@/lib/api", () => ({
  API_URL: "http://test.local",
  fetchWithAuth: fetchWithAuthMock,
  resolveAutoChangeMotorDate: (v: string | null) => v === "true",
  getPhtYear: () => new Date().getFullYear(),
  getPhtToday: () => new Date().toISOString().slice(0, 10),
}))

vi.mock("@/components/ui/confirm-dialog", () => ({
  confirmDialog: confirmDialogMock,
}))

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  usePathname: () => "/search",
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

import SearchPage from "./page"

type FetchInit = { method?: string; body?: string }
type Handler = (url: string, init: FetchInit) => unknown

const MEMBER = {
  id: "REC-1",
  sbn_no: "SBN-1",
  operator_name: "JUAN DELA CRUZ",
  address: "BANCAAN",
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

function mountSearch(role: string) {
  localStorage.clear()
  localStorage.setItem("pasada_role", role)
  localStorage.setItem("pasada_token", "test-token")
  // Keep the certificate preview closed after a save so the list stays usable.
  localStorage.setItem("pasada_show_save_preview", "false")
}

const PUTS = () =>
  fetchWithAuthMock.mock.calls.filter(([, i]) => i?.method === "PUT")

beforeEach(() => {
  fetchWithAuthMock.mockReset()
  confirmDialogMock.mockReset()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe("Global Search — edits behave like a TODA page", () => {
  it("undoes an edit from its own History entry", async () => {
    mountSearch("Clerk")
    const HISTORY = [
      { id: "LOG-2", timestamp: "2026-10-25T10:00:00", clerk_name: "CLERK A", action: "DELETE_RECORD", details: "Deleted record.", before_values: null },
      {
        id: "LOG-1",
        timestamp: "2026-10-24T09:00:00",
        clerk_name: "CLERK B",
        action: "RENEWAL",
        details: "Renewed SBN to SBN-2.",
        before_values: JSON.stringify({ sbn_no: "SBN-1", operator_name: "JUAN DELA CRUZ" }),
      },
    ]
    routeFetch({
      "/franchise/route/ALL": () => ok([MEMBER]),
      "/logs/record/REC-1": () => ok(HISTORY),
      "/tickets/for-record/REC-1": () => ok({ is_deleted: false, restore_requested: false, current_role: "Clerk" }),
      "/api/operators/REC-1/revert": () => ok({ message: "Edit undone. GLOBAL-SEARCH-SENTINEL." }),
    })

    render(<SearchPage />)
    // The global list answers only once a query is typed (the whole registry
    // is the dashboard masterlist's job), so search for the record first.
    await userEvent.type(screen.getByPlaceholderText(/Search across all TODAs/), "JUAN")
    await screen.findByText("JUAN DELA CRUZ", {}, { timeout: 3000 })
    await userEvent.click(screen.getByLabelText("Record History"))

    // Only the entry WITH a snapshot gets the button.
    const btn = await screen.findByRole("button", { name: /Undo this edit/ })
    expect(btn).toBeEnabled()

    await userEvent.click(btn)
    await waitFor(() => {
      const put = PUTS().find(([u]) => String(u).includes("/api/operators/REC-1/revert/LOG-1"))
      expect(put).toBeTruthy()
    })
    await waitFor(() => {
      expect(screen.getByText(/GLOBAL-SEARCH-SENTINEL/)).toBeTruthy()
    })
  })

  it("offers 'Undo Changes' on the success toast after a save, with the TODA payload", async () => {
    mountSearch("Admin")
    routeFetch({
      // The save itself must be matched before the list route.
      "/franchise/REC-1": () => ok({
        issue_date: "2026-01-01T00:00:00",
        valid_until: "2027-01-01T00:00:00",
        sbn_no: "SBN-1",
        status: "success",
      }),
      "/franchise/route/ALL": () => ok([MEMBER]),
      "/logs/record/REC-1": () => ok([{
        id: "LOG-SAVE-1",
        timestamp: "2026-10-25T11:00:00",
        clerk_name: "TEST ADMIN",
        action: "EDIT_RECORD",
        details: "Updated record.",
        before_values: JSON.stringify({ sbn_no: "SBN-1", operator_name: "JUAN DELA CRUZ" }),
      }]),
      "/tickets/for-record/REC-1": () => ok({ is_deleted: false, restore_requested: false, current_role: "Admin" }),
      "/api/operators/REC-1/revert": () => ok({ message: "Edit undone after save." }),
    })

    render(<SearchPage />)
    await userEvent.type(screen.getByPlaceholderText(/Search across all TODAs/), "JUAN")
    await screen.findByText("JUAN DELA CRUZ", {}, { timeout: 3000 })
    await userEvent.click(screen.getByLabelText("Edit Operator"))

    const save = await screen.findByRole("button", { name: /Save Changes/ })
    await userEvent.click(save)

    // Same payload as the TODA page: uppercase fields, the SBN the list
    // showed as the original, and the auto-date preference on the query.
    await waitFor(() => {
      const put = PUTS().find(([u]) => String(u).includes("/franchise/REC-1?auto_change_motor_date="))
      expect(put).toBeTruthy()
      const body = JSON.parse(put?.[1]?.body || "{}")
      expect(body.sbn_no).toBe("SBN-1")
      expect(body.operator_name).toBe("JUAN DELA CRUZ")
      expect(body.original_sbn_no).toBe("SBN-1")
      expect(body.make).toBe("HONDA")
      // The same suffix rule as the TODA page: Naic, Cavite is added once.
      expect(body.address).toBe("BANCAAN, NAIC, CAVITE")
    })

    // The toast carries the undo action, and it reverts that edit.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy()
    })
    await userEvent.click(screen.getByRole("button", { name: "Undo" }))
    await waitFor(() => {
      expect(PUTS().some(([u]) => String(u).includes("/api/operators/REC-1/revert/LOG-SAVE-1"))).toBe(true)
    })
  })

  it("logs an unreachable registry instead of failing silently", async () => {
    mountSearch("Clerk")
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    routeFetch({ "/franchise/route/ALL": () => { throw new Error("offline") } })

    render(<SearchPage />)
    await waitFor(() => expect(errorSpy).toHaveBeenCalledWith("Global fetch error", expect.any(Error)))
    errorSpy.mockRestore()
  })

  it("keeps a refused registry answer quiet, as before", async () => {
    mountSearch("Clerk")
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    routeFetch({ "/franchise/route/ALL": () => ok({ detail: "server said no" }, 500) })

    render(<SearchPage />)
    await waitFor(() => expect(fetchWithAuthMock).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(errorSpy).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})
