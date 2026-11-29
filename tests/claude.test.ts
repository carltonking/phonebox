import { describe, expect, it } from "vitest";
import {
  assembleAgents,
  hookOutput,
  mergeClaudeSettings,
  pickRateLimits,
  promptNeedsAnswer,
  removePhoneboxHooks,
  HOOK_MARKER,
} from "../shared/claude";
import { ClaudeDesk } from "../server/claude-desk";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const notch = {
  hooks: {
    PermissionRequest: [{ hooks: [{ type: "command", command: "/Users/me/.local/bin/notchpilot-claude-hook", timeout: 1800 }] }],
    Notification: [{ matcher: "idle_prompt|permission_prompt", hooks: [{ type: "command", command: "/Users/me/.local/bin/notchpilot-claude-hook" }] }],
    Stop: [{ hooks: [{ type: "command", command: "/Users/me/.local/bin/notchpilot-claude-hook" }] }],
  },
};

describe("claude hook merge", () => {
  const command = `'/usr/local/bin/node' '/Users/me/02 - REPOS/phonebox-iphone/scripts/claude-hook.mjs'`;
  const status = `'/usr/local/bin/node' '/Users/me/02 - REPOS/phonebox-iphone/scripts/claude-statusline.mjs'`;

  it("adds Phonebox beside existing hooks and does not duplicate them", () => {
    const once = mergeClaudeSettings(notch, command, status);
    const permission = once.hooks?.PermissionRequest || [];
    expect(permission).toHaveLength(2);
    expect(permission[0].hooks?.[0].command).toBe("/Users/me/.local/bin/notchpilot-claude-hook");
    expect(permission[0].hooks?.[0].timeout).toBe(1800);
    expect(permission[1].hooks?.[0].command).toContain(HOOK_MARKER);
    expect(permission[1].hooks?.[0].command).toContain("02 - REPOS");
    expect(permission[1].hooks?.[0].command).not.toContain("%20");
    const twice = mergeClaudeSettings(once, command, status);
    expect(twice.hooks?.PermissionRequest).toHaveLength(2);
    expect(twice.hooks?.Stop).toHaveLength(2);
  });

  it("refreshes the timeout on an older Phonebox entry instead of adding another", () => {
    const old = { hooks: { PermissionRequest: [{ hooks: [{ type: "command", command, timeout: 25 }] }] } };
    const next = mergeClaudeSettings(old, command, status, 300);
    expect(next.hooks?.PermissionRequest).toHaveLength(1);
    expect(next.hooks?.PermissionRequest?.[0].hooks?.[0].timeout).toBe(330);
  });

  it("repoints hooks and the status line when the project folder moved", () => {
    const oldHook = `'/usr/local/bin/node' '/Users/me/old/scripts/claude-hook.mjs'`;
    const oldStatus = `'/usr/local/bin/node' '/Users/me/old/scripts/claude-statusline.mjs'`;
    const moved = mergeClaudeSettings({ hooks: { Stop: [{ hooks: [{ type: "command", command: oldHook }] }] }, statusLine: { type: "command", command: oldStatus } }, command, status);
    expect(moved.hooks?.Stop?.[0].hooks?.[0].command).toBe(command);
    expect(moved.statusLine?.command).toBe(status);
  });

  it("removes only Phonebox hooks", () => {
    const merged = mergeClaudeSettings(notch, command, status);
    const removed = removePhoneboxHooks(merged, null);
    expect(JSON.stringify(removed.hooks)).not.toContain(HOOK_MARKER);
    expect(removed.hooks?.PermissionRequest?.[0].hooks?.[0].command).toContain("notchpilot");
    expect(removed.hooks?.Notification?.[0].hooks?.[0].command).toContain("notchpilot");
    expect(removed.statusLine).toBeUndefined();
  });
});

describe("claude approval round-trip", () => {
  it("returns a PermissionRequest allow only after the phone answers", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-claude-"));
    const desk = new ClaudeDesk(dir, dir, 1500);
    const pending = desk.ingest({
      hook_event_name: "PermissionRequest",
      session_id: "sess-1",
      cwd: "/Users/me/02 - REPOS/app",
      tool_name: "Bash",
      tool_input: { command: "rm -rf build" },
      permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "rm -rf build" }], behavior: "allow", destination: "localSettings" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(desk.pending).toHaveLength(1);
    expect(desk.answer(desk.pending[0].id, { behavior: "allow", always: true })).toBe(true);
    const output = await pending;
    const decision = (output as { hookSpecificOutput: { decision: { behavior: string; updatedPermissions: { destination: string }[] } } }).hookSpecificOutput.decision;
    expect(decision.behavior).toBe("allow");
    expect(decision.updatedPermissions[0].destination).toBe("session");
  });

  it("stays silent when the phone does not answer", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-claude-"));
    const desk = new ClaudeDesk(dir, dir, 30);
    const output = await desk.ingest({ hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "ls" } });
    expect(output).toBeNull();
  });

  it("answers AskUserQuestion with the documented updatedInput", () => {
    const output = hookOutput(
      {
        hook_event_name: "PreToolUse",
        tool_name: "AskUserQuestion",
        tool_input: { questions: [{ question: "Which framework?", header: "Framework", options: [{ label: "React" }] }] },
      },
      { behavior: "allow", text: "React" },
    );
    const specific = (output as { hookSpecificOutput: { permissionDecision: string; updatedInput: { answers: Record<string, string> } } }).hookSpecificOutput;
    expect(specific.permissionDecision).toBe("allow");
    expect(specific.updatedInput.answers["Which framework?"]).toBe("React");
  });

  it("answers several questions separately, joining multi-select labels", () => {
    const output = hookOutput(
      {
        hook_event_name: "PreToolUse",
        tool_name: "AskUserQuestion",
        tool_input: { questions: [{ question: "Framework?", options: [{ label: "React" }] }, { question: "Extras?", multiSelect: true, options: [{ label: "Tests" }, { label: "Docs" }] }] },
      },
      { behavior: "allow", answers: { "Framework?": "React", "Extras?": "Tests, Docs" } },
    );
    const answers = (output as any).hookSpecificOutput.updatedInput.answers;
    expect(answers).toEqual({ "Framework?": "React", "Extras?": "Tests, Docs" });
    const partial = hookOutput(
      { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "A?" }, { question: "B?" }] } },
      { behavior: "allow", answers: { "A?": "x" } },
    );
    expect(partial).toBeNull();
  });

  it("hands a queued phone message to Claude when the turn stops", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-claude-"));
    const desk = new ClaudeDesk(dir, dir, 1000);
    expect(await desk.ingest({ hook_event_name: "Stop", session_id: "s" })).toBeNull();
    desk.queue("s", "Also update the README");
    const output = (await desk.ingest({ hook_event_name: "Stop", session_id: "s" })) as { decision: string; reason: string };
    expect(output.decision).toBe("block");
    expect(output.reason).toContain("Also update the README");
    expect(await desk.ingest({ hook_event_name: "Stop", session_id: "s" })).toBeNull();
  });

  it("drops a prompt when the hook process goes away", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-claude-"));
    const desk = new ClaudeDesk(dir, dir, 5000);
    const gone = new AbortController();
    const pending = desk.ingest({ hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "ls" } }, gone.signal);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(desk.pending).toHaveLength(1);
    gone.abort();
    expect(await pending).toBeNull();
    expect(desk.pending).toHaveLength(0);
    expect(desk.recent[0].outcome).toBe("elsewhere");
  });

  it("leaves questions and plans to PreToolUse so they are not asked twice", () => {
    expect(promptNeedsAnswer({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion" })).toBe(false);
    expect(promptNeedsAnswer({ hook_event_name: "PermissionRequest", tool_name: "Bash" })).toBe(true);
    expect(promptNeedsAnswer({ hook_event_name: "PreToolUse", tool_name: "ExitPlanMode" })).toBe(true);
  });

  it("reads sessions, jobs, and official rate-limit fields without keeping other payload keys", () => {
    const agents = assembleAgents({
      sessions: [{ pid: 9, sessionId: "abc", cwd: "/Users/me/app", startedAt: "2026-11-29T06:00:00Z", name: "Review", status: "working", updatedAt: "2026-11-29T06:10:00Z" }],
      roster: { workers: [] },
      jobs: [{ sessionId: "abc", cwd: "/Users/me/app", state: "working", detail: "Editing panel", tokens: { input: 10, output: 4 }, updatedAt: "2026-11-29T06:12:00Z" }],
      pending: [],
    });
    expect(agents[0]).toMatchObject({ name: "Review", project: "app", status: "working", activity: "Editing panel", tokens: 14 });
    const usage = pickRateLimits({
      rate_limits: { five_hour: { used_percentage: 22, resets_at: 100 }, seven_day: { used_percentage: 40, resets_at: 200 } },
      model: { display_name: "Sonnet" },
      oauth: { accessToken: "secret" },
    });
    expect(usage.fiveHour.used).toBe(22);
    expect(usage.week.used).toBe(40);
    expect(JSON.stringify(usage)).not.toContain("secret");
  });
});
