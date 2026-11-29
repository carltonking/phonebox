// Run the dashboard against made-up agents, so you can try the UI (or take screenshots) without real sessions.
// Usage: npm run demo   → open http://127.0.0.1:8750
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hub } from "../server/hub";
import { createHttp } from "../server/http";
import type { HookBody } from "../shared/claude";

const port = Number(process.env.PHONEBOX_PORT || 8750);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "phonebox-demo-"));
const home = path.join(root, "home");
const dir = path.join(root, "data");
const now = Date.now();
const sec = (ms: number) => Math.round(ms / 1000);

const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
};

write(path.join(home, ".claude", "settings.json"), '{"hooks":{"x":"claude-hook.mjs"},"statusLine":{"command":"claude-statusline.mjs"}}');
const sessions = [
  { id: "a1", name: "api-server", cwd: "~/code/api-server", status: "busy", ago: 4_000 },
  { id: "a2", name: "Checkout redesign", cwd: "~/code/storefront", status: "busy", ago: 12_000 },
  { id: "a3", name: "docs-site", cwd: "~/code/docs-site", status: "busy", ago: 30_000 },
  { id: "a4", name: "infra", cwd: "~/code/infra", status: "idle", ago: 6 * 60_000 },
  { id: "a5", name: "mobile-app", cwd: "~/code/mobile-app", status: "idle", ago: 42 * 60_000 },
];
for (const s of sessions) {
  write(path.join(home, ".claude", "sessions", `${s.id}.json`), {
    pid: process.pid,
    sessionId: s.id,
    cwd: s.cwd.replace("~", "/Users/you"),
    name: s.name,
    status: s.status,
    updatedAt: now - s.ago,
  });
}
write(path.join(home, ".claude", "stats-cache.json"), { dailyModelTokens: [{ date: new Date().toISOString().slice(0, 10), tokens: 1_840_000 }], dailyActivity: [{ date: new Date().toISOString().slice(0, 10), messages: 212 }] });
write(path.join(dir, "claude-rate.json"), {
  rate_limits: { five_hour: { used_percentage: 46, resets_at: sec(now + 2.3 * 3600_000) }, seven_day: { used_percentage: 76, resets_at: sec(now + 3.2 * 86400_000) } },
  model: { display_name: "Opus 5.5" },
});
const day = new Date();
const rollout = path.join(home, ".codex", "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"), "rollout-demo.jsonl");
write(
  rollout,
  [
    JSON.stringify({ type: "session_meta", payload: { id: "demo", cwd: "/Users/you/code/data-pipeline" } }),
    JSON.stringify({
      timestamp: new Date().toISOString(),
      type: "event_msg",
      payload: { type: "token_count", rate_limits: { primary: { used_percent: 91, window_minutes: 300, resets_at: sec(now + 48 * 60_000) }, secondary: { used_percent: 51, window_minutes: 10080, resets_at: sec(now + 4 * 86400_000) }, credits: { has_credits: true, balance: "409.8" } } },
    }),
  ].join("\n"),
);

process.env.HOME = home;
const hub = new Hub({ dir, port, userHome: home, hookWaitMs: 5 * 60_000, isAlive: () => true });
const httpd = createHttp(hub);
hub.onChange = () => httpd.broadcast();
hub.claude.shouldHold = () => true; // the demo has no phone yet; hold its sample requests anyway
await httpd.listen(port, "127.0.0.1");

const prompts: HookBody[] = [
  {
    hook_event_name: "PermissionRequest",
    session_id: "a1",
    cwd: "/Users/you/code/api-server",
    tool_name: "Bash",
    tool_input: { command: "npm run db:migrate -- --env staging && npm test -- --runInBand", description: "Run the staging migration, then the full test suite" },
    permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm run db:migrate:*" }], behavior: "allow", destination: "localSettings" }],
  },
  {
    hook_event_name: "PreToolUse",
    session_id: "a2",
    cwd: "/Users/you/code/storefront",
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [
        {
          question: "Which payment layout should the checkout use?",
          header: "Layout",
          multiSelect: false,
          options: [
            { label: "Single page", description: "Everything on one scrolling page. Fastest for returning buyers." },
            { label: "Three steps", description: "Shipping, payment, review. Clearer for first-time buyers." },
          ],
        },
      ],
    },
  },
  {
    hook_event_name: "PreToolUse",
    session_id: "a3",
    cwd: "/Users/you/code/docs-site",
    tool_name: "ExitPlanMode",
    tool_input: {
      plan: "## Move the docs to the new theme\n\n1. Swap the layout component for `ThemeShell`\n2. Port the sidebar config to **navigation.ts**\n3. Fix the 14 broken internal links\n4. Run the link checker and the build\n\nNo content changes. About 20 files touched.",
    },
  },
];
for (const prompt of process.argv.includes("--quiet") ? [] : prompts) void hub.claude.ingest(prompt);
hub.claude.queue("a4", "When you finish, bump the Terraform provider to 6.x and open a PR.");

setInterval(() => {
  hub.tick();
  httpd.broadcast();
}, 1000);

console.log(`\n  Phonebox demo running at http://127.0.0.1:${port}\n  Fake data lives in ${root}\n  Press Ctrl+C to stop.\n`);
