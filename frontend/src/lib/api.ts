// 25010 Characteristic: Maintainability
// The address is written here on purpose. A stale .env.local used to poison the
// static build, so the value must never come from an unchecked override.
const DEFAULT_API_URL = "http://127.0.0.1:43888";
// A build may still point the app at another port for testing. Only a local
// http address is accepted, so a bad env value falls back instead of shipping.
const LOOPBACK_HTTP = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;
const ENV_API_URL = (process.env.NEXT_PUBLIC_PASADA_API_URL || "").trim();

export const API_URL = LOOPBACK_HTTP.test(ENV_API_URL) ? ENV_API_URL : DEFAULT_API_URL;

export const getToken = () => {
  if (typeof window !== "undefined") {
    return localStorage.getItem("token") || localStorage.getItem("pasada_token");
  }
  return null;
}

// Session-end diagnostic: when a saved session is rejected, keep just enough
// to explain it on the login screen. No token, no query string, no response
// body is stored.
export const SESSION_END_KEY = "pasada_session_end";

export type SessionEnd = { path: string; method: string; at: string };

function requestPath(endpoint: string): string {
  try {
    return new URL(endpoint, API_URL).pathname;
  } catch {
    return endpoint.split("?")[0];
  }
}

export const clearAuthAndRedirect = (sessionEnd?: { endpoint: string; method: string }) => {
  if (typeof window !== "undefined") {
    if (sessionEnd) {
      try {
        const record: SessionEnd = {
          path: requestPath(sessionEnd.endpoint),
          method: sessionEnd.method.toUpperCase(),
          at: new Date().toISOString(),
        };
        localStorage.setItem(SESSION_END_KEY, JSON.stringify(record));
      } catch {
        /* storage blocked: the sign-out still works, it just has no note */
      }
    }
    // Storage can be blocked by the browser or a locked-down profile. A
    // failed removal must not stop the redirect to the login screen.
    for (const key of [
      "token",
      "pasada_token",
      "full_name",
      "pasada_full_name",
      "pasada_username",
      "role",
      "pasada_role",
    ]) {
      try { localStorage.removeItem(key); } catch { /* storage blocked */ }
    }
    try { sessionStorage.removeItem("pasada_pin_unlocked"); } catch { /* storage blocked */ }
    // The app shell owns navigation (router.replace) and listens for this
    // event, so a page beaten by a 401 is sent to the login screen without
    // a full reload.
    window.dispatchEvent(new Event("pasada:auth-expired"));
  }
}

// Global interceptor for 401 Unauthorized (Expired Tokens)
export const fetchWithAuth = async (endpoint: string, options: RequestInit = {}) => {
  const token = getToken();
  // NO TOKEN, NO HEADER: a page that loads before sign-in (or after the token
  // was cleared) used to send the literal string "Bearer null", which reads as
  // a malformed credential. Omitting the header lets the API answer 401 the
  // way it does for any signed-out request.
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
    "Pragma": "no-cache",
    "Cache-Control": "no-cache, no-store, must-revalidate"
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const isAbsolute = endpoint.startsWith('http');
  const baseUrl = isAbsolute ? endpoint : `${API_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

  // DEFINITIVE FIX: Append a cache-busting timestamp to absolutely destroy Next.js aggressive caching.
  const urlObj = new URL(baseUrl);
  urlObj.searchParams.append('_t', Date.now().toString());

  const response = await fetch(urlObj.toString(), {
       ...options,
       headers,
      cache: "no-store"
   });

  if (response.status === 401) {
    // Only an authenticated request can explain an unexpected sign-out.
    if (token) {
      clearAuthAndRedirect({ endpoint: baseUrl, method: options.method || "GET" });
    } else {
      clearAuthAndRedirect();
    }
    throw new Error("Session expired. Please log in again.");
  }

  return response;
}

// PASADA runs on Philippine time (PHT, UTC+8, no daylight saving). The
// browser clock can be wrong or in another timezone, so date logic uses this
// instead of the computer's local year/date.
const PHT_OFFSET_MS = 8 * 60 * 60 * 1000;
export const getPhtYear = () => new Date(Date.now() + PHT_OFFSET_MS).getUTCFullYear();
export const getPhtToday = () => new Date(Date.now() + PHT_OFFSET_MS).toISOString().slice(0, 10);

interface RecordStatusInput {
  status?: string;
  operator_name?: string | null;
  issue_date?: string | null;
  is_active?: boolean;
}

// Unified Status Computer (Ensures Dashboard, Table, and Exports match perfectly)
export const computeRecordStatus = (member: RecordStatusInput, currentYear: number) => {
  if (member.status) return member.status; // B2: Defers to backend as authoritative
  if (!member.operator_name || member.operator_name.trim() === "") return "VACANT";
  const issueStr = member.issue_date ? String(member.issue_date).slice(0, 10) : "";
  if (issueStr && issueStr > getPhtToday()) return "FLAGGED";
  const issueYear = member.issue_date ? Number(issueStr.slice(0, 4)) || 0 : 0;
  if (member.is_active === false || issueYear <= currentYear - 2) return "REVOKED";
  if (issueYear <= currentYear - 1) return "FLAGGED";

  return "ACTIVE";
};

// Auto-date toggle (Change Motor): default OFF. A stored value is an explicit
// user choice made in Settings; only the no-value case (fresh install, or an
// install that never touched the toggle) resolves to OFF.
export const resolveAutoChangeMotorDate = (stored: string | null): boolean =>
  stored === "true";

// Friendly text for a failed login/register call. The backend detail line is
// shown when it exists (lockouts, closed registration), and a network failure
// gets a hint that names the two real causes seen in the office: the backend
// on this PC is not running, or the clock is wrong.
export const describeAuthError = (err: unknown, fallback: string): string => {
  if (err instanceof TypeError) {
    return "Cannot reach the PASADA server on this computer. Make sure PASADA is open here, and check that this PC's date and time are correct.";
  }
  return fallback;
};
