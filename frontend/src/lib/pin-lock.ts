// QUICK PIN LOCK: one place for hashing, verifying, and removing the app PIN.
// The settings page and the lock overlay must use the same hash, or a PIN
// saved in Settings could fail to unlock the window.
//
// New PINs use PBKDF2-HMAC-SHA256 with a random salt. Old installs stored a
// bare SHA-256 hex string; verifyPin still accepts that form once and upgrades
// it in place after a correct entry, so nobody is locked out by the update.

export const PIN_STORAGE_KEY = "pasada_pin";
export const PIN_MIN_LENGTH = 4;
export const PIN_PATTERN = /^\d{4,}$/;
const PBKDF2_ITERATIONS = 120000;
const PBKDF2_PREFIX = "pbkdf2-sha256";
const SALT_BYTES = 16;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function legacySha256(pin: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(pin);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  return toHex(new Uint8Array(hashBuffer));
}

async function derivePbkdf2(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return toHex(new Uint8Array(bits));
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derivePbkdf2(pin, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toHex(salt)}$${hash}`;
}

export async function savePin(pin: string): Promise<void> {
  localStorage.setItem(PIN_STORAGE_KEY, await hashPin(pin));
}

export async function verifyPin(pin: string): Promise<boolean> {
  const stored = localStorage.getItem(PIN_STORAGE_KEY);
  if (!stored) return false;
  if (!stored.startsWith(`${PBKDF2_PREFIX}$`)) {
    const ok = equalHex(await legacySha256(pin), stored.toLowerCase());
    if (ok) await savePin(pin);
    return ok;
  }
  const parts = stored.split("$");
  if (parts.length !== 4) return false;
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 2000000 || !salt) return false;
  const candidate = await derivePbkdf2(pin, salt, iterations);
  return equalHex(candidate, parts[3].toLowerCase());
}

export function removePin(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
  sessionStorage.removeItem("pasada_pin_unlocked");
}
