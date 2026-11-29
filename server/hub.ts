import os from "node:os";
import { claimPairing, hashToken, newToken, pairLink, startPairing, type PairingChallenge } from "../shared/pairing";
import { filterLan, isTailscale } from "../shared/net";
import type { ActionResult, Agent, Snapshot, UsageProvider } from "../shared/types";
import { ClaudeDesk } from "./claude-desk";
import { Store } from "./store";
import { readCodexAgents, readUsage } from "./usage";

export type HubOptions = {
  dir: string;
  port: number;
  userHome?: string;
  hookWaitMs?: number;
  now?: () => number;
  isAlive?: (pid: number) => boolean;
};

/** Everything the phone sees: agents, prompts waiting for an answer, and plan usage. */
export class Hub {
  readonly store: Store;
  readonly claude: ClaudeDesk;
  pairing: PairingChallenge | null = null;
  private usage: UsageProvider[] = [];
  private codexAgents: Agent[] = [];
  private ticks = 0;
  private userHome: string;
  onChange: () => void = () => {};

  constructor(private opts: HubOptions) {
    this.userHome = opts.userHome || os.homedir();
    this.store = new Store(opts.dir);
    this.claude = new ClaudeDesk(opts.dir, this.userHome, opts.hookWaitMs, opts.isAlive);
    this.claude.onChange = () => this.onChange();
    this.readSlow();
  }

  get port() {
    return this.opts.port;
  }

  now() {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  private readSlow() {
    this.usage = readUsage(this.opts.dir, this.userHome, this.now());
    this.codexAgents = readCodexAgents(this.userHome, this.now());
  }

  /** Called once a second. Session files are cheap; usage logs are read every 5 seconds. */
  tick() {
    this.ticks += 1;
    this.claude.refresh();
    if (this.ticks % 5 === 0) this.readSlow();
  }

  addresses() {
    const found: string[] = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const item of list || []) {
        const family = item.family as string | number;
        if ((family === "IPv4" || family === 4) && !item.internal) found.push(item.address);
      }
    }
    return filterLan(found);
  }

  rotatePairing() {
    this.pairing = startPairing(this.now());
    return this.pairing;
  }

  /** Ways a phone can reach this computer. Tailscale first: it works at home and away. */
  routes(): { kind: "tailscale" | "lan"; origin: string }[] {
    const list = this.addresses();
    const pick = (kind: "tailscale" | "lan") => list.filter((ip) => (kind === "tailscale") === isTailscale(ip)).map((ip) => ({ kind, origin: `http://${ip}:${this.port}` }));
    const routes = [...pick("tailscale").slice(0, 1), ...pick("lan").slice(0, 1)];
    return routes.length ? routes : [{ kind: "lan", origin: `http://127.0.0.1:${this.port}` }];
  }

  pairingView(via?: string) {
    if (!this.pairing || this.now() > this.pairing.expiresAt) this.rotatePairing();
    const current = this.pairing!;
    const host = os.hostname().split(".")[0];
    const routes = this.routes();
    const route = routes.find((item) => item.kind === via) || routes[0];
    return {
      code: current.code,
      check: current.check,
      expiresAt: current.expiresAt,
      url: pairLink(route.origin, current.code, host),
      host,
      origin: route.origin,
      via: route.kind,
      routes,
    };
  }

  claim(code: string, name: string) {
    const result = claimPairing(this.pairing, code, this.now());
    this.pairing = result.next;
    if (!result.ok) return { ok: false as const, reason: result.reason };
    const token = newToken();
    this.store.tokens.push({ hash: hashToken(token), name: name.slice(0, 40) || "Phone", created: this.now() });
    this.store.save();
    this.rotatePairing();
    return { ok: true as const, token };
  }

  tokenRole(token: string | undefined): "phone" | null {
    if (!token) return null;
    const hash = hashToken(token);
    return this.store.tokens.some((item) => item.hash === hash) ? "phone" : null;
  }

  revoke(hash: string) {
    this.store.tokens = this.store.tokens.filter((item) => item.hash !== hash);
    this.store.save();
  }

  snapshot(): Snapshot {
    const view = this.claude.view;
    const claudeAgents: Agent[] = view.agents.map((agent) => ({ ...agent, provider: "claude", controllable: true }));
    const order = { waiting_permission: 0, waiting_input: 0, working: 1, idle: 2, done: 3 } as const;
    const agents = [...claudeAgents, ...this.codexAgents].sort(
      (a, b) => (order[a.status] ?? 4) - (order[b.status] ?? 4) || b.updatedAt - a.updatedAt,
    );
    return {
      ts: this.now(),
      host: { hostname: os.hostname().split(".")[0], platform: process.platform, addresses: this.addresses() },
      agents,
      pending: view.pending,
      queued: view.queued,
      recent: view.recent,
      usage: this.usage,
      claude: {
        hooksInstalled: view.hooksInstalled,
        statusLineInstalled: view.statusLineInstalled,
        todayTokens: view.todayTokens,
        todayMessages: view.todayMessages,
        waitSeconds: view.waitSeconds,
      },
    };
  }

  act(name: string, body: Record<string, unknown>): ActionResult {
    if (name === "claude.answer") {
      const answers = body.answers && typeof body.answers === "object" ? Object.fromEntries(Object.entries(body.answers as Record<string, unknown>).map(([k, v]) => [k, String(v)])) : undefined;
      const ok = this.claude.answer(String(body.id || ""), {
        behavior: body.behavior === "deny" ? "deny" : "allow",
        always: Boolean(body.always),
        text: typeof body.text === "string" ? body.text : "",
        answers,
      });
      return { ok, message: ok ? "Sent" : "That request already closed" };
    }
    if (name === "claude.reply") {
      const ok = this.claude.queue(String(body.sessionId || ""), String(body.text || ""));
      return { ok, message: ok ? "Queued for the end of this turn" : "Write a message first" };
    }
    if (name === "claude.unqueue") {
      const ok = this.claude.unqueue(String(body.sessionId || ""));
      return { ok, message: ok ? "Message withdrawn" : "Nothing was queued" };
    }
    return { ok: false, message: "Unknown action" };
  }
}
