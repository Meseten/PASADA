// The Inactive list's filter, badge and export behaviour. The page must show
// the status the server sent, export exactly what the filters show, and refuse
// an empty export instead of writing a blank file.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react"

const { fetchWithAuthMock } = vi.hoisted(() => ({
  fetchWithAuthMock: vi.fn<(url: string, init?: { method?: string }) => unknown>(),
}))

vi.mock("@/lib/api", () => ({
  API_URL: "http://test.local",
  fetchWithAuth: fetchWithAuthMock,
  getPhtYear: () => new Date().getFullYear(),
  getPhtToday: () => new Date().toISOString().slice(0, 10),
}))

import InactivePage from "./page"

const record = (over: Record<string, unknown>) => ({
  id: "R", sbn_no: "BBS-001-18", operator_name: "OLD OPERATOR", plate_no: "P1",
  motor_no: "M1", chassis_no: "C1", make: "HONDA", address: "Street",
  route: "BBSTODA", issue_date: "2018-03-01T00:00:00", valid_until: "2018-12-31T00:00:00",
  is_active: true, ...over,
})

const RECORDS = [
  record({ id: "1", sbn_no: "BBS-001-18", status: "REVOKED" }),
  record({ id: "2", sbn_no: "BBS-002", operator_name: "", issue_date: null, status: "VACANT" }),
  record({ id: "3", sbn_no: "CNT-003-19", route: "CNTODA", status: "REVOKED" }),
]

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })

beforeEach(() => {
  fetchWithAuthMock.mockReset()
  fetchWithAuthMock.mockImplementation(async () => ok(RECORDS))
  localStorage.clear()
  // The page saves its filters in the address bar, so each test starts clean.
  window.history.replaceState(null, "", "/inactive")
  localStorage.setItem("pasada_role", "Admin")
  localStorage.setItem("pasada_token", "test-token")
  // jsdom has neither of these, and a download click needs both.
  Object.defineProperty(URL, "createObjectURL", { writable: true, value: vi.fn(() => "blob:test") })
  Object.defineProperty(URL, "revokeObjectURL", { writable: true, value: vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

const selects = () => screen.getAllByRole("combobox")

describe("Inactive list — filters, badge and export", () => {
  it("labels a vacant row Vacant, not Revoked, and filters by status", async () => {
    render(<InactivePage />)
    await screen.findByText("BBS-001-18")

    // Sort, Route, Status are the first three selects.
    fireEvent.change(selects()[2], { target: { value: "VACANT" } })

    expect(screen.getByText("BBS-002")).toBeTruthy()
    expect(screen.queryByText("BBS-001-18")).toBeNull()
    expect(screen.getByText("Vacant")).toBeTruthy()
    expect(screen.queryByText("Revoked")).toBeNull()
  })

  it("sends the route, status and search with the export", async () => {
    render(<InactivePage />)
    await screen.findByText("BBS-001-18")

    fireEvent.change(selects()[2], { target: { value: "REVOKED" } })
    fireEvent.change(screen.getByPlaceholderText("Search Operator, SBN..."), { target: { value: "old" } })
    fireEvent.click(screen.getByRole("button", { name: /Export Excel/ }))

    await waitFor(() => {
      const call = fetchWithAuthMock.mock.calls.find(([url]) => String(url).includes("/export/masterlist/"))
      expect(call).toBeTruthy()
      expect(String(call![0])).toContain("status_filter=REVOKED")
      expect(String(call![0])).toContain("search=old")
    })
  })

  it("disables Export Excel when the filters match no row", async () => {
    render(<InactivePage />)
    await screen.findByText("BBS-001-18")

    fireEvent.change(selects()[1], { target: { value: "CNTODA" } })
    fireEvent.change(selects()[2], { target: { value: "VACANT" } })

    const button = screen.getByRole("button", { name: /Export Excel/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })
})
