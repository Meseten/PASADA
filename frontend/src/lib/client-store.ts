"use client";

// HYDRATION GUARD + LOCALSTORAGE STORE.
//
// The pages used `useState` + `useEffect(() => setX(...), [])` to read
// localStorage after mount or to flip a "mounted" flag. The React Compiler
// lint (react-hooks/set-state-in-effect) flags exactly that: a synchronous
// setState in an effect body renders twice on every open. React's own
// recommendation for a browser API is useSyncExternalStore, which renders
// the server snapshot during the prerender and the live snapshot in the
// window without a second render pass.

import { useCallback, useMemo, useSyncExternalStore } from "react";

const STORAGE_EVENT = "pasada-storage";

const noopSubscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

/** False in the prerendered HTML, true once running in the window. */
export function useMounted(): boolean {
  return useSyncExternalStore(noopSubscribe, clientSnapshot, serverSnapshot);
}

function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STORAGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STORAGE_EVENT, onChange);
  };
}

/** Announce a localStorage write to every hook on the page. */
export function announceStorageWrite() {
  window.dispatchEvent(new Event(STORAGE_EVENT));
}

function readStored(keys: string[], fallback: string): string {
  for (const key of keys) {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) return value;
    } catch {
      /* storage blocked: use the fallback */
    }
  }
  return fallback;
}

/**
 * One stored string, live. `keys` are checked in order, so an install
 * that moved from `token` to `pasada_token` still reads its old value.
 */
export function useStoredString(
  keys: string[],
  fallback: string,
): [string, (value: string) => void] {
  // The joined string carries every key: the array itself is a new object on
  // every render, the string is not, so both callbacks stay stable.
  const keyList = keys.join("\u0000");
  const get = useCallback(
    () => readStored(keyList.split("\u0000"), fallback),
    [keyList, fallback],
  );
  const value = useSyncExternalStore(subscribeToStorage, get, () => fallback);
  const set = useCallback(
    (next: string) => {
      try {
        localStorage.setItem(keyList.split("\u0000")[0], next);
      } catch {
        /* private mode: the session still works in memory */
      }
      announceStorageWrite();
    },
    [keyList],
  );
  return [value, set];
}

/** One stored boolean flag ("true" / absent). */
export function useStoredFlag(key: string): [boolean, (value: boolean) => void] {
  const [raw, setRaw] = useStoredString([key], "");
  return [raw === "true", (value: boolean) => setRaw(value ? "true" : "false")];
}

/** One stored JSON value, parsed once per stored string. */
export function useStoredJson<T>(
  key: string,
  fallback: T,
  parse: (raw: string) => T,
): [T, (value: T) => void] {
  const [raw, setRaw] = useStoredString([key], "");
  const parsed = useMemo(() => {
    if (!raw) return fallback;
    try {
      return parse(raw);
    } catch {
      return fallback;
    }
  }, [raw, fallback, parse]);
  const set = useCallback(
    (value: T) => setRaw(JSON.stringify(value)),
    [setRaw],
  );
  return [parsed, set];
}

const SESSION_EVENT = "pasada-session-storage";

function subscribeToSession(onChange: () => void) {
  window.addEventListener(SESSION_EVENT, onChange);
  return () => window.removeEventListener(SESSION_EVENT, onChange);
}

/** One sessionStorage flag (cleared when the window closes). */
export function useSessionFlag(key: string): [boolean, (value: boolean) => void] {
  const get = useCallback(() => {
    try {
      return sessionStorage.getItem(key) === "true";
    } catch {
      return false;
    }
  }, [key]);
  const value = useSyncExternalStore(subscribeToSession, get, () => false);
  const set = useCallback(
    (next: boolean) => {
      try {
        if (next) sessionStorage.setItem(key, "true");
        else sessionStorage.removeItem(key);
      } catch {
        /* private mode: the session still works in memory */
      }
      window.dispatchEvent(new Event(SESSION_EVENT));
    },
    [key],
  );
  return [value, set];
}

const noopOnlineSubscribe = () => () => {};
const onlineSnapshot = () => navigator.onLine;
const onlineServerSnapshot = () => true;

/** Whether the computer currently has a network connection. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(noopOnlineSubscribe, onlineSnapshot, onlineServerSnapshot);
}
