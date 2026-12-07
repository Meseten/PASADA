import "@testing-library/jest-dom/vitest"

// Radix dialogs (and recharts) read ResizeObserver; jsdom has none.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
type GlobalsWithResizeObserver = typeof globalThis & { ResizeObserver?: unknown };
const globals = globalThis as GlobalsWithResizeObserver;
if (typeof globals.ResizeObserver === "undefined") {
  globals.ResizeObserver = ResizeObserverStub;
}
