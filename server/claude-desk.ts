import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  assembleAgents,
  DEFAULT_WAIT_SECONDS,
  describePrompt,
  hookOutput,
  HOOK_MARKER,
  projectName,
  promptNeedsAnswer,
  readLocalStats,
  STATUSLINE_MARKER,
  type ClaudeAgent,
  type HookBody,
  type PhoneAnswer,
} from "../shared/claude";
import type { Pending, Queued, Recent } from "../shared/types";

type Waiter = { body: HookBody; resolve: (answer: PhoneAnswer | null, why?: "elsewhere") => void };

export type ClaudeView = {
  agents: ClaudeAgent[];
  pending: Pending[];
  queued: Queued[];
  recent: Recent[];
  hooksInstalled: boolean;
  statusLineInstalled: boolean;
  todayTokens: number | null;
  todayMessages: number | null;
  waitSeconds: number;
};

/** Holds Claude Code hook requests until the phone answers, and reads session state from ~/.claude. */
export class ClaudeDesk {
  private waiters = new Map<string, Waiter>();
  private followUps = new Map<string, Queued>();
  pending: Pending[] = [];
  recent: Recent[] = [];
  view: ClaudeView;
  readonly token: string;
  readonly waitMs: number;
  onChange: () => void = () => {};
  /**
   * Only hold a prompt while a dashboard is open to answer it. Otherwise answer nothing at once,
   * so the terminal is never kept waiting for a phone that isn't looking.
   */
  shouldHold: () => boolean = () => true;

  constructor(
    private home: string,
    private userHome: string,
    waitMs?: number,
    private isAlive: (pid: number) => boolean = pidAlive,
  ) {
    this.token = readToken(path.join(home, "hook.token"));
    const env = Number(process.env.PHONEBOX_WAIT_SECONDS);
    this.waitMs = waitMs ?? (Number.isFinite(env) && env > 0 ? env : DEFAULT_WAIT_SECONDS) * 1000;
    this.view = this.build();
  }

  refresh() {
    this.view = this.build();
  }

  private build(): ClaudeView {
    const root = path.join(this.userHome, ".claude");
    const sessions = readDirJson(path.join(root, "sessions")).filter((row) => {
      const pid = Number((row as Record<string, unknown>).pid);
      return !pid || this.isAlive(pid);
    });
    const jobs = readJobStates(path.join(root, "jobs"));
    const roster = readJson(path.join(root, "daemon", "roster.json"));
    const stats = readLocalStats(readJson(path.join(root, "stats-cache.json")));
    const settings = readText(path.join(root, "settings.json"));
    const live = new Set(sessions.map((row) => String((row as Record<string, unknown>).sessionId || "")));
    const agents = assembleAgents({ sessions, roster, jobs, pending: this.pending }).filter(
      // Job and roster files outlive their process. Keep them only while a live session or prompt backs them, or they were touched in the last 10 minutes.
      (agent) => live.has(agent.sessionId) || agent.kind === "prompt" || Date.now() - agent.updatedAt < 10 * 60_000,
    );
    return {
      agents,
      pending: [...this.pending],
      queued: [...this.followUps.values()],
      recent: [...this.recent],
      hooksInstalled: settings.includes(HOOK_MARKER),
      statusLineInstalled: settings.includes(STATUSLINE_MARKER),
      todayTokens: stats.todayTokens,
      todayMessages: stats.todayMessages,
      waitSeconds: Math.round(this.waitMs / 1000),
    };
  }

  private log(entry: Omit<Recent, "id" | "at">) {
    this.recent = [{ ...entry, id: randomBytes(6).toString("hex"), at: Date.now() }, ...this.recent].slice(0, 30);
  }

  private changed() {
    this.refresh();
    this.onChange();
  }

  /**
   * Called for every hook POST. Resolves to the JSON Claude Code should read, or null to stay silent.
   * `signal` aborts when the hook process goes away (for example, the prompt was answered in the terminal).
   */
  async ingest(body: HookBody, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
    const sessionId = String(body.session_id || "");
    if (body.hook_event_name === "Stop") {
      const queued = this.followUps.get(sessionId);
      if (!queued) {
        this.changed();
        return null;
      }
      this.followUps.delete(sessionId);
      this.log({ sessionId, project: projectName(String(body.cwd || "")), tool: "Message", title: queued.text, outcome: "delivered" });
      this.changed();
      return hookOutput(body, { behavior: "allow", text: queued.text });
    }
    if (body.hook_event_name === "Notification") {
      this.changed();
      return null;
    }
    if (!promptNeedsAnswer(body)) return null;
    if (!this.shouldHold()) return null;
    const base = describePrompt(body);
    const agent = this.view.agents.find((item) => item.sessionId === base.sessionId);
    const prompt: Pending = {
      ...base,
      id: randomBytes(8).toString("hex"),
      expiresAt: base.createdAt + this.waitMs,
      project: projectName(base.cwd),
      agentName: agent?.name || projectName(base.cwd),
    };
    this.pending = [...this.pending, prompt].slice(-20);
    this.changed();
    let why: "elsewhere" | "expired" | undefined;
    const answer = await new Promise<PhoneAnswer | null>((resolve) => {
      const timer = setTimeout(() => {
        why = "expired";
        resolve(null);
      }, this.waitMs);
      const done = (value: PhoneAnswer | null, reason?: "elsewhere") => {
        clearTimeout(timer);
        if (reason) why = reason;
        resolve(value);
      };
      signal?.addEventListener("abort", () => done(null, "elsewhere"), { once: true });
      this.waiters.set(prompt.id, { body, resolve: done });
    });
    this.waiters.delete(prompt.id);
    this.pending = this.pending.filter((item) => item.id !== prompt.id);
    const outcome: Recent["outcome"] = !answer
      ? why === "elsewhere"
        ? "elsewhere"
        : "expired"
      : answer.behavior === "deny"
        ? "denied"
        : prompt.toolName === "AskUserQuestion"
          ? "answered"
          : answer.always
            ? "always"
            : "allowed";
    this.log({ sessionId: prompt.sessionId, project: prompt.project, tool: prompt.toolName, title: prompt.title, outcome });
    this.changed();
    return answer ? hookOutput(body, answer) : null;
  }

  answer(id: string, answer: PhoneAnswer): boolean {
    const waiter = this.waiters.get(id);
    if (!waiter) return false;
    waiter.resolve(answer);
    return true;
  }

  queue(sessionId: string, text: string): boolean {
    const clean = text.trim().slice(0, 4000);
    if (!sessionId || !clean) return false;
    this.followUps.set(sessionId, { sessionId, text: clean, at: Date.now() });
    const agent = this.view.agents.find((item) => item.sessionId === sessionId);
    this.log({ sessionId, project: agent?.project || "", tool: "Message", title: clean, outcome: "queued" });
    this.changed();
    return true;
  }

  unqueue(sessionId: string): boolean {
    const had = this.followUps.delete(sessionId);
    if (had) this.changed();
    return had;
  }
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readToken(file: string): string {
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) return existing;
  } catch {
    /* create one below */
  }
  const token = randomBytes(24).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function readDirJson(dir: string): unknown[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith(".json")).slice(0, 60);
  } catch {
    return [];
  }
  return names.map((name) => readJson(path.join(dir, name))).filter(Boolean);
}

function readJobStates(dir: string): unknown[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).slice(0, 60);
  } catch {
    return [];
  }
  return names.map((name) => readJson(path.join(dir, name, "state.json"))).filter(Boolean);
}
