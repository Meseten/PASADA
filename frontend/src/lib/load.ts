import { fetchWithAuth } from "@/lib/api";

// ONE convention for every page that loads JSON from the backend:
//
//   ok          the server answered with a body
//   refused     the server answered with a non-2xx status (a 403/404/500)
//   unreachable the request never got an answer (offline, backend down)
//
// Callers decide what each case means for their screen, which is why the
// distinction is kept instead of collapsing every failure into null: a page
// that says "retry" on a 500 is as wrong as one that treats an outage as a
// refusal. Nothing here throws, so an effect can branch without a catch.
export type Loaded<T> =
  | { kind: "ok"; data: T }
  | { kind: "refused"; status: number; detail: string }
  | { kind: "unreachable"; error: unknown };

export async function loadJson<T>(endpoint: string, init?: RequestInit): Promise<Loaded<T>> {
  try {
    const response = await fetchWithAuth(endpoint, init);
    if (response.ok) {
      return { kind: "ok", data: (await response.json()) as T };
    }
    // Refusals carry a plain-words reason when they have one.
    let detail = "";
    try {
      const body = (await response.json()) as { detail?: unknown } | null;
      detail = body && typeof body.detail === "string" ? body.detail : "";
    } catch {
      /* a refusal with no JSON body */
    }
    return { kind: "refused", status: response.status, detail };
  } catch (error) {
    return { kind: "unreachable", error };
  }
}
