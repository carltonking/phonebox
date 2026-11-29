import { describe, expect, it } from "vitest";
import { claudeUsage, codexUsage, fileQuotas, windowLabel } from "../shared/usage";

const NOW = 1_795_900_000_000;

describe("usage readers", () => {
  it("reads Claude's status-line rate limits and drops windows that already reset", () => {
    const usage = claudeUsage(
      { rate_limits: { five_hour: { used_percentage: 46, resets_at: NOW / 1000 + 3600 }, seven_day: { used_percentage: 76, resets_at: NOW / 1000 - 10 } }, model: { display_name: "Opus" } },
      NOW - 1000,
      NOW,
    );
    expect(usage.windows[0]).toMatchObject({ label: "5h", usedPct: 46, resetsAt: NOW + 3_600_000 });
    expect(usage.windows[1].usedPct).toBe(0);
    expect(usage.note).toBe("Opus");
    expect(usage.updatedAt).toBe(NOW - 1000);
  });

  it("marks Claude as unreported when the payload has no limits", () => {
    expect(claudeUsage(null, NOW, NOW).updatedAt).toBeNull();
  });

  it("finds the newest Codex rate_limits line and its credits", () => {
    const lines = [
      JSON.stringify({ timestamp: "2026-11-25T01:00:00Z", type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: 10, window_minutes: 300, resets_at: NOW / 1000 + 100 } } } }),
      "not json",
      JSON.stringify({
        timestamp: "2026-11-25T02:00:00Z",
        type: "event_msg",
        payload: { type: "token_count", rate_limits: { primary: { used_percent: 91, window_minutes: 300, resets_at: NOW / 1000 + 200 }, secondary: { used_percent: 51, window_minutes: 10080, resets_in_seconds: 864000 }, credits: { has_credits: true, unlimited: false, balance: "409.78" } } },
      }),
    ].join("\n");
    const usage = codexUsage(lines, NOW, NOW)!;
    expect(usage.windows.map((w) => [w.label, w.usedPct])).toEqual([
      ["5h", 91],
      ["Week", 51],
    ]);
    expect(usage.windows[1].resetsAt).toBe(Date.parse("2026-11-25T02:00:00Z") + 864_000_000);
    expect(usage.note).toContain("410 credits");
  });

  it("returns null when Codex has not reported", () => {
    expect(codexUsage('{"type":"session_meta"}', NOW, NOW)).toBeNull();
  });

  it("accepts long and short quotas.json forms", () => {
    const out = fileQuotas({ cursor: { name: "Cursor", windows: [{ label: "Month", usedPct: 40 }] }, gemini: { usedPct: 12, detail: "Pro" }, bad: "x", empty: {} }, NOW, NOW);
    expect(out.map((p) => p.id)).toEqual(["cursor", "gemini"]);
    expect(out[1].name).toBe("Gemini");
    expect(out[1].note).toBe("Pro");
  });

  it("names windows by length", () => {
    expect(windowLabel(300, "x")).toBe("5h");
    expect(windowLabel(10080, "x")).toBe("Week");
    expect(windowLabel(43200, "x")).toBe("Month");
    expect(windowLabel(null, "x")).toBe("x");
  });
});
