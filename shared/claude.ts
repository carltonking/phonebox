export const HOOK_MARKER = "claude-hook.mjs";
export const STATUSLINE_MARKER = "claude-statusline.mjs";

export type ClaudeStatus = "working" | "waiting_permission" | "waiting_input" | "idle" | "done";

export type ClaudeAgent = {
  id: string;
  sessionId: string;
  name: string;
  project: string;
  cwd: string;
  status: ClaudeStatus;
  activity: string;
  tokens: number | null;
  updatedAt: number;
  kind: string;
};

export type ClaudePrompt = {
  id: string;
  sessionId: string;
  cwd: string;
  toolName: string;
  event: string;
  title: string;
  detail: string;
  questions: { question: string; header?: string; multiSelect?: boolean; options: { label: string; description?: string }[] }[];
  suggestions: unknown[];
  toolInput: Record<string, unknown>;
  createdAt: number;
};

export type ClaudeUsage = {
  fiveHour: { used: number | null; resetsAt: number | null };
  week: { used: number | null; resetsAt: number | null };
  todayTokens: number | null;
  todayMessages: number | null;
  totalMessages: number | null;
  model: string | null;
  reportedAt: number | null;
};

export type ClaudeSnapshot = {
  agents: ClaudeAgent[];
  pending: ClaudePrompt[];
  usage: ClaudeUsage;
  hooksInstalled: boolean;
};

export type HookBody = {
  hook_event_name?: string;
  session_id?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  permission_suggestions?: unknown[];
  notification_type?: string;
  message?: string;
  title?: string;
};

export type PhoneAnswer = {
  behavior: "allow" | "deny";
  always?: boolean;
  text?: string;
  /** AskUserQuestion: question text → chosen label(s). Multi-select labels are joined with ", ". */
  answers?: Record<string, string>;
};

/** Seconds the host holds a prompt for the phone before it lets the terminal decide. */
export const DEFAULT_WAIT_SECONDS = 300;

type HookGroup = {
  matcher?: string;
  hooks?: { type?: string; command?: string; timeout?: number; [key: string]: unknown }[];
};

type SettingsFile = {
  hooks?: Record<string, HookGroup[]>;
  statusLine?: { type?: string; command?: string; padding?: number };
  [key: string]: unknown;
};

const emptyWindow = { used: null as number | null, resetsAt: null as number | null };

export function emptyUsage(): ClaudeUsage {
  return {
    fiveHour: { ...emptyWindow },
    week: { ...emptyWindow },
    todayTokens: null,
    todayMessages: null,
    totalMessages: null,
    model: null,
    reportedAt: null,
  };
}

export function emptyClaude(): ClaudeSnapshot {
  return { agents: [], pending: [], usage: emptyUsage(), hooksInstalled: false };
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function hookCommand(nodeBin: string, scriptPath: string): string {
  return `${shellQuote(nodeBin)} ${shellQuote(scriptPath)}`;
}

export function mergeClaudeSettings(settings: SettingsFile, command: string, statusCommand: string, waitSeconds = DEFAULT_WAIT_SECONDS): SettingsFile {
  const next: SettingsFile = { ...settings, hooks: { ...(settings.hooks || {}) } };
  const long = waitSeconds + 30;
  const specs: { event: string; matcher?: string; timeout: number }[] = [
    { event: "PermissionRequest", timeout: long },
    { event: "PreToolUse", matcher: "AskUserQuestion|ExitPlanMode", timeout: long },
    { event: "Notification", matcher: "idle_prompt|permission_prompt", timeout: 5 },
    { event: "Stop", timeout: 5 },
  ];
  for (const spec of specs) {
    let already = false;
    const groups = (next.hooks?.[spec.event] || []).map((group) => ({
      ...group,
      hooks: (group.hooks || []).map((hook) => {
        if (!String(hook.command || "").includes(HOOK_MARKER)) return hook;
        already = true;
        return { ...hook, command, timeout: spec.timeout };
      }),
    }));
    if (!already) {
      groups.push({
        ...(spec.matcher ? { matcher: spec.matcher } : {}),
        hooks: [{ type: "command", command, timeout: spec.timeout }],
      });
    }
    next.hooks = { ...next.hooks, [spec.event]: groups };
  }
  // Install ours, or repoint an older copy of ours (for example after the folder moved).
  const current = settings.statusLine?.command || "";
  if (current !== statusCommand) {
    next.statusLine = { ...(settings.statusLine || {}), type: "command", command: statusCommand };
  }
  return next;
}

export function previousStatusCommand(settings: SettingsFile, statusCommand: string): string | null {
  const current = settings.statusLine?.command || "";
  if (!current || current.includes(STATUSLINE_MARKER) || current === statusCommand) return null;
  return current;
}

export function removePhoneboxHooks(settings: SettingsFile, previousStatus: string | null): SettingsFile {
  const next: SettingsFile = { ...settings, hooks: {} };
  for (const [event, groups] of Object.entries(settings.hooks || {})) {
    const kept = (groups || [])
      .map((group) => ({
        ...group,
        hooks: (group.hooks || []).filter((hook) => !String(hook.command || "").includes(HOOK_MARKER)),
      }))
      .filter((group) => (group.hooks || []).length > 0);
    if (kept.length) next.hooks![event] = kept;
  }
  if (settings.statusLine?.command?.includes(STATUSLINE_MARKER)) {
    next.statusLine = previousStatus ? { type: "command", command: previousStatus } : undefined;
  }
  return next;
}

export function pickRateLimits(payload: unknown, now = Date.now()): ClaudeUsage {
  const data = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const limits = data.rate_limits && typeof data.rate_limits === "object" ? (data.rate_limits as Record<string, unknown>) : {};
  const model = data.model && typeof data.model === "object" ? (data.model as Record<string, unknown>).display_name : null;
  const context = data.context_window && typeof data.context_window === "object" ? (data.context_window as Record<string, unknown>).used_percentage : null;
  return {
    fiveHour: windowOf(limits.five_hour),
    week: windowOf(limits.seven_day),
    todayTokens: null,
    todayMessages: null,
    totalMessages: null,
    model: typeof model === "string" ? model : typeof context === "number" ? null : null,
    reportedAt: limits.five_hour || limits.seven_day ? now : null,
  };
}

function windowOf(value: unknown): { used: number | null; resetsAt: number | null } {
  if (!value || typeof value !== "object") return { ...emptyWindow };
  const row = value as Record<string, unknown>;
  const used = typeof row.used_percentage === "number" ? row.used_percentage : null;
  const resetsAt = typeof row.resets_at === "number" ? row.resets_at : null;
  return { used, resetsAt };
}

export function readLocalStats(stats: unknown, now = new Date()): Pick<ClaudeUsage, "todayTokens" | "todayMessages" | "totalMessages"> {
  const data = stats && typeof stats === "object" ? (stats as Record<string, unknown>) : {};
  const day = now.toISOString().slice(0, 10);
  const tokens = statsForDay(data.dailyModelTokens, day);
  const messages = statsForDay(data.dailyActivity, day);
  const total = typeof data.totalMessages === "number" ? data.totalMessages : null;
  return {
    todayTokens: tokens,
    todayMessages: messages,
    totalMessages: total,
  };
}

function statsForDay(value: unknown, day: string): number | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    const row = value.find((item) => item && typeof item === "object" && String((item as Record<string, unknown>).date || "").startsWith(day));
    return row ? sumNumbers(row) : null;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record[day] != null) return sumNumbers(record[day]);
  }
  return null;
}

function sumNumbers(value: unknown, depth = 0): number | null {
  if (depth > 5 || value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "object") return null;
  let total = 0;
  let seen = false;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === "date" || key === "day") continue;
    const part = sumNumbers(child, depth + 1);
    if (part != null) {
      total += part;
      seen = true;
    }
  }
  return seen ? total : null;
}

export function projectName(cwd: string): string {
  const parts = cwd.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || cwd || "Claude";
}

export function mapStatus(raw: string, pending: "permission" | "input" | null): ClaudeStatus {
  if (pending === "permission") return "waiting_permission";
  if (pending === "input") return "waiting_input";
  const text = raw.toLowerCase();
  if (/permission/.test(text)) return "waiting_permission";
  if (/question|input|prompt/.test(text)) return "waiting_input";
  if (/done|exited|stopped|complete/.test(text)) return "done";
  if (/idle/.test(text)) return "idle";
  if (/work|run|active|busy/.test(text)) return "working";
  return raw ? "working" : "idle";
}

export function assembleAgents(input: {
  sessions: unknown[];
  roster: unknown;
  jobs: unknown[];
  pending: ClaudePrompt[];
}): ClaudeAgent[] {
  const bySession = new Map<string, ClaudeAgent>();
  const put = (agent: ClaudeAgent) => {
    const prev = bySession.get(agent.sessionId);
    if (!prev || agent.updatedAt >= prev.updatedAt) {
      const name = agent.name && agent.name !== agent.project ? agent.name : prev?.name || agent.name;
      bySession.set(agent.sessionId, { ...prev, ...agent, name, tokens: agent.tokens ?? prev?.tokens ?? null, activity: agent.activity || prev?.activity || "" });
    }
  };
  for (const raw of input.sessions) put(agentFrom(raw, "session"));
  const roster = input.roster && typeof input.roster === "object" ? (input.roster as Record<string, unknown>) : {};
  const workers = Array.isArray(roster.workers) ? roster.workers : Array.isArray(input.roster) ? input.roster : [];
  for (const raw of workers) put(agentFrom(raw, "roster"));
  for (const raw of input.jobs) put(agentFrom(raw, "job"));
  for (const prompt of input.pending) {
    const current = bySession.get(prompt.sessionId);
    const pendingKind = prompt.toolName === "AskUserQuestion" || prompt.toolName === "ExitPlanMode" ? "input" : "permission";
    if (current) current.status = mapStatus(current.status, pendingKind);
    else {
      put({
        id: prompt.sessionId,
        sessionId: prompt.sessionId,
        name: projectName(prompt.cwd),
        project: projectName(prompt.cwd),
        cwd: prompt.cwd,
        status: pendingKind === "input" ? "waiting_input" : "waiting_permission",
        activity: prompt.title,
        tokens: null,
        updatedAt: prompt.createdAt,
        kind: "prompt",
      });
    }
  }
  return [...bySession.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40);
}

function agentFrom(raw: unknown, source: string): ClaudeAgent {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const cwd = String(row.cwd || "");
  const sessionId = String(row.sessionId || row.session_id || row.id || `${source}:${cwd}:${row.pid || row.name || ""}`);
  const tokens = tokenCount(row.tokens);
  return {
    id: sessionId,
    sessionId,
    name: String(row.name || row.intent || projectName(cwd) || "Claude"),
    project: projectName(cwd),
    cwd,
    status: mapStatus(String(row.status || row.state || ""), null),
    activity: String(row.detail || row.activity || ""),
    tokens,
    updatedAt: timeOf(row.updatedAt || row.startedAt),
    kind: String(row.kind || source),
  };
}

function tokenCount(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const parts = [row.total, row.input, row.output, row.input_tokens, row.output_tokens].filter((item) => typeof item === "number") as number[];
  if (parts.length) return parts.reduce((sum, item) => sum + item, 0);
  return sumNumbers(value);
}

function timeOf(value: unknown): number {
  if (typeof value === "number") return value > 10_000_000_000 ? value : value * 1000;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function describePrompt(body: HookBody): ClaudePrompt {
  const tool = String(body.tool_name || body.hook_event_name || "Claude");
  const input = body.tool_input || {};
  const questions = Array.isArray(input.questions)
    ? (input.questions as Record<string, unknown>[]).map((item) => ({
        question: String(item.question || ""),
        header: item.header ? String(item.header) : undefined,
        multiSelect: Boolean(item.multiSelect),
        options: Array.isArray(item.options)
          ? (item.options as unknown[]).map((option) =>
              option && typeof option === "object"
                ? { label: String((option as Record<string, unknown>).label || ""), description: (option as Record<string, unknown>).description ? String((option as Record<string, unknown>).description) : undefined }
                : { label: String(option) },
            )
          : [],
      }))
    : [];
  const command = typeof input.command === "string" ? input.command : "";
  const file = typeof input.file_path === "string" ? input.file_path : typeof input.path === "string" ? input.path : typeof input.url === "string" ? input.url : "";
  const planTitle = tool === "ExitPlanMode" ? "Review the plan" : "";
  const title = questions[0]?.question || planTitle || command || (file ? `${tool} ${file}` : "") || String(body.message || body.title || tool);
  return {
    id: "",
    sessionId: String(body.session_id || ""),
    cwd: String(body.cwd || ""),
    toolName: tool,
    event: String(body.hook_event_name || ""),
    title: title.slice(0, 280),
    detail: command && command !== title ? command.slice(0, 500) : "",
    questions,
    suggestions: Array.isArray(body.permission_suggestions) ? body.permission_suggestions : [],
    toolInput: input,
    createdAt: Date.now(),
  };
}

export function promptNeedsAnswer(body: HookBody): boolean {
  const event = body.hook_event_name;
  // AskUserQuestion and ExitPlanMode are answered through PreToolUse, which can carry the answer itself.
  if (event === "PermissionRequest") return body.tool_name !== "AskUserQuestion" && body.tool_name !== "ExitPlanMode";
  if (event === "PreToolUse" && (body.tool_name === "AskUserQuestion" || body.tool_name === "ExitPlanMode")) return true;
  return false;
}

export function hookOutput(body: HookBody, answer: PhoneAnswer): Record<string, unknown> | null {
  const event = body.hook_event_name;
  if (event === "Stop") {
    if (!answer.text?.trim()) return null;
    return { decision: "block", reason: `New message from the user (sent from their phone): ${answer.text.trim()}` };
  }
  if (event === "PreToolUse") {
    return preToolOutput(body, answer);
  }
  if (event === "PermissionRequest") {
    const decision: Record<string, unknown> = { behavior: answer.behavior === "deny" ? "deny" : "allow" };
    if (answer.behavior === "deny") decision.message = answer.text?.trim() || "Denied from the phone dashboard";
    const updated = updatedInput(body, answer);
    if (updated && answer.behavior !== "deny") decision.updatedInput = updated;
    if (answer.always && answer.behavior !== "deny") {
      const rules = sessionSuggestions(body.permission_suggestions);
      if (rules.length) decision.updatedPermissions = rules;
    }
    return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision } };
  }
  return null;
}

function preToolOutput(body: HookBody, answer: PhoneAnswer): Record<string, unknown> | null {
  if (answer.behavior === "deny") {
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: answer.text?.trim() || "Denied from the phone dashboard",
      },
    };
  }
  const updated = updatedInput(body, answer);
  if ((body.tool_name === "AskUserQuestion" || body.tool_name === "ExitPlanMode") && !updated) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      ...(updated ? { updatedInput: updated } : {}),
    },
  };
}

function updatedInput(body: HookBody, answer: PhoneAnswer): Record<string, unknown> | null {
  if (body.tool_name !== "AskUserQuestion" && body.tool_name !== "ExitPlanMode") return null;
  const input = { ...(body.tool_input || {}) };
  if (body.tool_name === "AskUserQuestion") {
    const questions = Array.isArray(input.questions) ? (input.questions as { question?: string }[]) : [];
    const text = answer.text?.trim() || "";
    const answers: Record<string, string> = {};
    for (const question of questions) {
      if (!question.question) continue;
      const picked = answer.answers?.[question.question]?.trim() || text;
      if (picked) answers[question.question] = picked;
    }
    if (!questions.length || Object.keys(answers).length < questions.filter((q) => q.question).length) return null;
    input.answers = answers;
  }
  return input;
}

function sessionSuggestions(suggestions: unknown[] | undefined): unknown[] {
  if (!Array.isArray(suggestions)) return [];
  return suggestions.map((item) => (item && typeof item === "object" ? { ...item, destination: "session" } : item));
}
