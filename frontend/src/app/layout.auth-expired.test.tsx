// Component test: a 401 anywhere fires `pasada:auth-expired`, and the app
// shell is now the only thing that navigates. This pins that down: the
// event lands on `router.replace("/")` exactly once, and the listener is
// removed when the shell unmounts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, cleanup, act } from "@testing-library/react"

const { replaceMock, fetchWithAuthMock, clearAuthMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  fetchWithAuthMock: vi.fn<(url: string, init: { method?: string; body?: string }) => Promise<unknown>>(),
  clearAuthMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({
    replace: replaceMock,
    push: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
}))

vi.mock("@/lib/api", () => ({
  API_URL: "http://test.local",
  fetchWithAuth: fetchWithAuthMock,
  clearAuthAndRedirect: clearAuthMock,
}))

vi.mock("@/lib/tutorial", () => ({
  startTour: vi.fn(),
  stopTour: vi.fn(),
}))

vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialogHost: () => null,
  confirmDialog: vi.fn(),
}))

vi.mock("next-themes", () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}))

import RootLayout from "./layout"

beforeEach(() => {
  replaceMock.mockReset()
  fetchWithAuthMock.mockReset()
  // Every call answers an empty success: the shell's own loaders are not
  // what this test is about.
  fetchWithAuthMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({}) }))
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

describe("RootLayout — expired session", () => {
  it("sends the window to / when pasada:auth-expired fires", async () => {
    render(
      <RootLayout>
        <div>PAGE CONTENT</div>
      </RootLayout>,
    )

    // Nothing navigates until a 401 asks for it.
    expect(replaceMock).not.toHaveBeenCalled()

    act(() => {
      window.dispatchEvent(new Event("pasada:auth-expired"))
    })

    expect(replaceMock).toHaveBeenCalledTimes(1)
    expect(replaceMock).toHaveBeenCalledWith("/")
  })

  it("removes the listener when the shell unmounts", () => {
    const { unmount } = render(
      <RootLayout>
        <div>PAGE CONTENT</div>
      </RootLayout>,
    )

    unmount()
    act(() => {
      window.dispatchEvent(new Event("pasada:auth-expired"))
    })

    expect(replaceMock).not.toHaveBeenCalled()
  })
})
