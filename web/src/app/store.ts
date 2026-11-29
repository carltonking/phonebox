import { useSyncExternalStore } from "react";
import type { ActionResult, Snapshot } from "@shared/types";

export type Link = "connecting" | "live" | "offline";

type State = { snap: Snapshot | null; link: Link; offset: number };

let state: State = { snap: null, link: "connecting", offset: 0 };
const listeners = new Set<() => void>();
let source: EventSource | null = null;
let onUnauthorized: () => void = () => {};

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useStore(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

function accept(snap: Snapshot) {
  // Keep a clock offset so countdowns stay correct even when the phone clock drifts.
  set({ snap, link: "live", offset: snap.ts - Date.now() });
}

export async function connect(unauthorized: () => void) {
  onUnauthorized = unauthorized;
  source?.close();
  source = new EventSource("/api/stream", { withCredentials: true });
  source.onmessage = (event) => accept(JSON.parse(event.data));
  source.onopen = () => set({ link: "live" });
  source.onerror = async () => {
    set({ link: "offline" });
    // EventSource retries by itself. Check whether the problem is the pairing rather than the network.
    try {
      const res = await fetch("/api/session", { credentials: "same-origin", cache: "no-store" });
      if (res.status === 401) {
        source?.close();
        onUnauthorized();
      }
    } catch {
      /* still offline */
    }
  };
}

export function disconnect() {
  source?.close();
  source = null;
}

/** Reconnect right away when the app comes back to the foreground. iOS suspends streams in the background. */
export function reviveOnFocus() {
  const revive = () => {
    if (document.visibilityState === "visible" && (!source || source.readyState === EventSource.CLOSED || state.link !== "live")) void connect(onUnauthorized);
  };
  document.addEventListener("visibilitychange", revive);
  window.addEventListener("pageshow", revive);
  window.addEventListener("online", revive);
}

export async function act(action: string, body: Record<string, unknown> = {}): Promise<ActionResult> {
  try {
    const res = await fetch("/api/action", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...body }),
    });
    if (res.status === 401) {
      onUnauthorized();
      return { ok: false, message: "This phone is no longer paired" };
    }
    return (await res.json()) as ActionResult;
  } catch {
    return { ok: false, message: "Can't reach your computer" };
  }
}

export function serverNow() {
  return Date.now() + state.offset;
}
