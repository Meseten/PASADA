// Component tests for the Inactive list's failure handling, which the lint
// pass touched: a refused answer (4xx/5xx) keeps the page quiet, while a
// request that could not be sent surfaces a toast and a console line.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, cleanup } from "@testing-library/react"

const { fetchWithAuthMock } = vi.hoisted(() => ({
  fetchWithAuthMock: vi.fn<(url: string, init: { method?: string; body?: string }) => unknown>(),
}))

vi.mock("@/lib/api", () => ({
  API_URL: "http://test.local",
  fetchWithAuth: fetchWithAuthMock,
}))

vi.mock("@/components/ui/confirm-dialog", () => ({
  confirmDialog: vi.fn(),
}))

import InactivePage from "./page"

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

beforeEach(() => {
  fetchWithAuthMock.mockReset()
  localStorage.clear()
  localStorage.setItem("pasada_role", "Admin")
  localStorage.setItem("pasada_token", "test-token")
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe("Inactive list — failure handling", () => {
  it("stays quiet when the server refuses the list", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    fetchWithAuthMock.mockImplementation(async () => ok({ detail: "server said no" }, 500))

    render(<InactivePage />)
    await waitFor(() => expect(fetchWithAuthMock).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 50))

    expect(screen.queryByText("Failed to fetch inactive records.")).toBeNull()
    expect(errorSpy).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it("toasts and logs when the list cannot be reached at all", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    fetchWithAuthMock.mockImplementation(async () => {
      throw new Error("offline")
    })

    render(<InactivePage />)
    expect(await screen.findByText("Failed to fetch inactive records.")).toBeTruthy()
    expect(errorSpy).toHaveBeenCalledWith("Failed to fetch inactive records", expect.any(Error))
    errorSpy.mockRestore()
  })
})
