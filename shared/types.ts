import type { ClaudeAgent, ClaudePrompt } from "./claude";

export type Provider = "claude" | "codex" | string;

export type UsageWindow = {
  /** Short label such as "5h" or "Week". */
  label: string;
  /** 0–100, or null when the provider has not reported yet. */
  usedPct: number | null;
  /** Epoch milliseconds when this window resets, or null. */
  resetsAt: number | null;
};

export type UsageProvider = {
  id: string;
  name: string;
  windows: UsageWindow[];
  /** Extra line such as model name or credit balance. */
  note: string;
  /** Epoch ms of the reading, or null when nothing has been reported. */
  updatedAt: number | null;
  /** Where the number came from, shown in the detail view. */
  source: string;
};

export type Agent = ClaudeAgent & {
  provider: Provider;
  /** True when the phone can approve, answer, or message this agent. */
  controllable: boolean;
};

export type Pending = ClaudePrompt & { expiresAt: number; project: string; agentName: string };

export type Queued = { sessionId: string; text: string; at: number };

export type Recent = {
  id: string;
  sessionId: string;
  project: string;
  tool: string;
  title: string;
  outcome: "allowed" | "always" | "denied" | "answered" | "expired" | "elsewhere" | "sent" | "queued" | "delivered";
  at: number;
};

export type Snapshot = {
  ts: number;
  host: { hostname: string; platform: string; addresses: string[] };
  agents: Agent[];
  pending: Pending[];
  queued: Queued[];
  recent: Recent[];
  usage: UsageProvider[];
  claude: {
    hooksInstalled: boolean;
    statusLineInstalled: boolean;
    todayTokens: number | null;
    todayMessages: number | null;
    waitSeconds: number;
  };
};

export type ActionResult = { ok: boolean; message: string };
