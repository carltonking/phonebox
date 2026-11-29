import type { UsageProvider, UsageWindow } from "./types";

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null);

/** Seconds or milliseconds since the epoch → milliseconds. */
export function toMs(value: unknown): number | null {
  const n = num(value);
  if (n == null) {
    if (typeof value === "string") {
      const parsed = Date.parse(value);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  }
  return n > 10_000_000_000 ? n : n * 1000;
}

export function windowLabel(minutes: number | null, fallback: string): string {
  if (minutes == null) return fallback;
  if (minutes >= 60 * 24 * 28) return "Month";
  if (minutes >= 60 * 24 * 6) return "Week";
  if (minutes >= 60 * 24) return `${Math.round(minutes / 1440)}d`;
  if (minutes >= 60) return `${Math.round(minutes / 60)}h`;
  return `${minutes}m`;
}

/**
 * A window whose reset time has passed is no longer accurate: the provider has
 * started a fresh window but nothing has reported since. Show it as 0% so the
 * dashboard does not claim a limit that already lifted.
 */
export function settle(window: UsageWindow, now: number): UsageWindow {
  if (window.resetsAt != null && window.resetsAt <= now && window.usedPct != null) return { ...window, usedPct: 0 };
  return window;
}

/** Claude Code status-line payload, as saved by scripts/claude-statusline.mjs. */
export function claudeUsage(payload: unknown, updatedAt: number | null, now = Date.now()): UsageProvider {
  const data = isRow(payload) ? payload : {};
  const limits = isRow(data.rate_limits) ? data.rate_limits : {};
  const model = isRow(data.model) && typeof data.model.display_name === "string" ? data.model.display_name : "";
  const read = (raw: unknown, label: string): UsageWindow => {
    const row = isRow(raw) ? raw : {};
    return settle({ label, usedPct: num(row.used_percentage), resetsAt: toMs(row.resets_at) }, now);
  };
  const windows = [read(limits.five_hour, "5h"), read(limits.seven_day, "Week")];
  const reported = windows.some((item) => item.usedPct != null);
  return {
    id: "claude",
    name: "Claude",
    windows,
    note: model,
    updatedAt: reported ? updatedAt : null,
    source: "Claude Code status line (rate_limits)",
  };
}

/** Find the newest `rate_limits` object in Codex rollout JSONL text. */
export function codexUsage(jsonl: string, updatedAt: number | null, now = Date.now()): UsageProvider | null {
  const lines = jsonl.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.includes("rate_limits")) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const row = isRow(parsed) ? parsed : {};
    const payload = isRow(row.payload) ? row.payload : row;
    const limits = isRow(payload.rate_limits) ? payload.rate_limits : null;
    if (!limits) continue;
    const stamp = toMs(row.timestamp) ?? updatedAt ?? now;
    const read = (raw: unknown, fallback: string): UsageWindow | null => {
      if (!isRow(raw)) return null;
      const minutes = num(raw.window_minutes);
      const resetsAt = toMs(raw.resets_at) ?? (num(raw.resets_in_seconds) != null ? stamp + num(raw.resets_in_seconds)! * 1000 : null);
      return settle({ label: windowLabel(minutes, fallback), usedPct: num(raw.used_percent), resetsAt }, now);
    };
    const windows = [read(limits.primary, "5h"), read(limits.secondary, "Week")].filter(Boolean) as UsageWindow[];
    if (!windows.length) continue;
    const credits = isRow(limits.credits) ? limits.credits : null;
    let note = "";
    if (credits?.unlimited === true) note = "Unlimited credits";
    else if (credits?.has_credits && num(credits.balance) != null) note = `${Math.round(num(credits.balance)!).toLocaleString("en-US")} credits`;
    const plan = typeof limits.plan_type === "string" ? limits.plan_type : "";
    return {
      id: "codex",
      name: "Codex",
      windows,
      note: [plan, note].filter(Boolean).join(" · "),
      updatedAt: stamp,
      source: "Codex CLI session log (rate_limits)",
    };
  }
  return null;
}

/**
 * ~/.phonebox-iphone/quotas.json, for any provider without a local log.
 * Accepts `{ "cursor": { "name": "Cursor", "windows": [{ "label": "Month", "usedPct": 40, "resetsAt": 1767225600 }] } }`
 * or the short form `{ "cursor": { "usedPct": 40 } }`.
 */
export function fileQuotas(payload: unknown, updatedAt: number | null, now = Date.now()): UsageProvider[] {
  if (!isRow(payload)) return [];
  const out: UsageProvider[] = [];
  for (const [id, raw] of Object.entries(payload)) {
    if (!isRow(raw)) continue;
    const list = Array.isArray(raw.windows) ? raw.windows : [raw];
    const windows = list
      .filter(isRow)
      .map((item) => settle({ label: String(item.label || "Used"), usedPct: num(item.usedPct ?? item.used_percent ?? item.used), resetsAt: toMs(item.resetsAt ?? item.resets_at) }, now))
      .filter((item) => item.usedPct != null);
    if (!windows.length) continue;
    out.push({
      id,
      name: String(raw.name || raw.label || id.charAt(0).toUpperCase() + id.slice(1)),
      windows,
      note: String(raw.note || raw.detail || ""),
      updatedAt: toMs(raw.updatedAt) ?? updatedAt,
      source: "quotas.json",
    });
  }
  return out;
}
