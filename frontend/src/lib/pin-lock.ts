// QUICK PIN LOCK: one place for hashing, verifying, and removing the app PIN.
// The settings page and the lock overlay must use the same hash, or a PIN
// saved in Settings could fail to unlock the window.

export const PIN_STORAGE_KEY = "pasada_pin";

export async function hashPin(pin: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(pin);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function savePin(pin: string): Promise<void> {
  localStorage.setItem(PIN_STORAGE_KEY, await hashPin(pin));
}

export async function verifyPin(pin: string): Promise<boolean> {
  const stored = localStorage.getItem(PIN_STORAGE_KEY);
  if (!stored) return false;
  return stored === await hashPin(pin);
}

export function removePin(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
  sessionStorage.removeItem("pasada_pin_unlocked");
}
