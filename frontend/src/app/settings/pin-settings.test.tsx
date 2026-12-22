// PIN settings tests: setting a PIN needs a matching confirmation, changing
// it needs the current PIN, and removing it needs the current PIN typed again.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, cleanup, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const { fetchWithAuthMock } = vi.hoisted(() => ({ fetchWithAuthMock: vi.fn() }))

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return {
    ...actual,
    API_URL: "http://test.local",
    fetchWithAuth: (url: string, init?: RequestInit) => fetchWithAuthMock(url, init),
  }
})
vi.mock("./UpdateCard", () => ({ default: () => null }))
vi.mock("@/components/sync/PairingPanel", () => ({ default: () => null }))

import Settings from "./page"
import { hashPin, savePin } from "@/lib/pin-lock"

const ok = (body: unknown = {}) => ({ ok: true, status: 200, json: async () => body })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  fetchWithAuthMock.mockReset()
  fetchWithAuthMock.mockImplementation((url: string) => {
    if (url.endsWith("/recovery/status")) return Promise.resolve(ok({ configured: false, q1: "", q2: "", q3: "" }))
    if (url.endsWith("/stats/global")) return Promise.resolve(ok({ route_breakdown: [] }))
    return Promise.resolve(ok())
  })
})
afterEach(cleanup)

async function openSecurityTab() {
  const user = userEvent.setup()
  render(<Settings />)
  await user.click(screen.getByRole("button", { name: /Security/i }))
  return user
}

describe("Quick PIN settings", () => {
  it("needs a matching confirmation before a PIN is saved", async () => {
    const user = await openSecurityTab()
    const newField = await screen.findByLabelText("Create Security PIN (4+ Digits)")
    const confirmField = screen.getByLabelText("Confirm New PIN")

    await user.type(newField, "1234")
    await user.type(confirmField, "9999")
    await user.click(screen.getByRole("button", { name: /Enable PIN Protection/i }))
    expect(localStorage.getItem("pasada_pin")).toBeNull()
    expect(await screen.findByText(/two PIN entries do not match/i)).toBeTruthy()

    await user.clear(confirmField)
    await user.type(confirmField, "1234")
    await user.click(screen.getByRole("button", { name: /Enable PIN Protection/i }))
    const expected = await hashPin("1234")
    await waitFor(() => expect(localStorage.getItem("pasada_pin")).toBe(expected))
    expect(await screen.findByText("PIN Protection Active")).toBeTruthy()
  })

  it("needs the current PIN before an update overwrites it", async () => {
    await savePin("1234")
    const user = await openSecurityTab()
    const oldHash = localStorage.getItem("pasada_pin")

    const currentField = await screen.findByLabelText("Current PIN")
    const newField = screen.getByLabelText("Enter New PIN")
    const confirmField = screen.getByLabelText("Confirm New PIN")
    await user.type(currentField, "0000")
    await user.type(newField, "5678")
    await user.type(confirmField, "5678")
    await user.click(screen.getByRole("button", { name: /Update PIN/i }))
    expect(await screen.findByText(/Current PIN is incorrect/i)).toBeTruthy()
    expect(localStorage.getItem("pasada_pin")).toBe(oldHash)

    await user.clear(currentField)
    await user.type(currentField, "1234")
    await user.click(screen.getByRole("button", { name: /Update PIN/i }))
    const expected = await hashPin("5678")
    await waitFor(() => expect(localStorage.getItem("pasada_pin")).toBe(expected))
  })

  it("needs the current PIN typed again before removal", async () => {
    await savePin("1234")
    const user = await openSecurityTab()

    await user.click(await screen.findByRole("button", { name: /Remove Configured PIN/i }))
    const field = await screen.findByLabelText("Current PIN for removal")
    await user.type(field, "0000")
    await user.click(screen.getByRole("button", { name: "Remove PIN" }))
    expect(await screen.findByText(/Incorrect PIN\. The PIN was not removed/i)).toBeTruthy()
    expect(localStorage.getItem("pasada_pin")).not.toBeNull()

    await user.type(field, "1234")
    await user.click(screen.getByRole("button", { name: "Remove PIN" }))
    await waitFor(() => expect(localStorage.getItem("pasada_pin")).toBeNull())
    expect(await screen.findByText("No PIN Configured")).toBeTruthy()
  })
})
