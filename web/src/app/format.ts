import { useEffect, useState } from "react";
import type { ClaudeStatus } from "@shared/claude";

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function ago(ms: number | null | undefined, now: number): string {
  if (!ms) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** "2h 14m", "38m", "4d 3h" until a time. */
export function until(ms: number | null | undefined, now: number): string {
  if (!ms) return "";
  const s = Math.max(0, Math.round((ms - now) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return "<1m";
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function resetLabel(ms: number | null, now: number): string {
  if (!ms) return "";
  const date = new Date(ms);
  const sameDay = new Date(now).toDateString() === date.toDateString();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return sameDay ? time : `${date.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

export function compact(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export const statusText: Record<ClaudeStatus, string> = {
  waiting_permission: "Needs approval",
  waiting_input: "Has a question",
  working: "Working",
  idle: "Idle",
  done: "Finished",
};

export type Tone = "attention" | "live" | "quiet" | "danger";

export function statusTone(status: ClaudeStatus): Tone {
  if (status === "waiting_permission" || status === "waiting_input") return "attention";
  if (status === "working") return "live";
  return "quiet";
}

/** Usage colour bands: calm until 70%, warning to 90%, then critical. */
export function usageTone(pct: number | null): "ok" | "warn" | "crit" | "none" {
  if (pct == null) return "none";
  if (pct >= 90) return "crit";
  if (pct >= 70) return "warn";
  return "ok";
}

export function shortPath(cwd: string): string {
  return cwd.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
}
