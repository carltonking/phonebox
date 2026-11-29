import fs from "node:fs";
import path from "node:path";
import { projectName } from "../shared/claude";
import { claudeUsage, codexUsage, fileQuotas } from "../shared/usage";
import type { Agent, UsageProvider } from "../shared/types";

type FileInfo = { file: string; mtime: number };

/** Read every usage source on this computer. Nothing here talks to the network. */
export function readUsage(home: string, userHome: string, now = Date.now()): UsageProvider[] {
  const out: UsageProvider[] = [];
  const rateFile = path.join(home, "claude-rate.json");
  out.push(claudeUsage(readJson(rateFile), mtime(rateFile), now));

  // Codex writes rate_limits into its session logs. Check the newest few, since the
  // most recent file may be a fresh session that has not made a request yet.
  for (const item of recentRollouts(userHome, 4)) {
    const codex = codexUsage(readTail(item.file, 256 * 1024), item.mtime, now);
    if (codex) {
      out.push(codex);
      break;
    }
  }

  const quotaFile = path.join(home, "quotas.json");
  for (const provider of fileQuotas(readJson(quotaFile), mtime(quotaFile), now)) {
    const index = out.findIndex((item) => item.id === provider.id);
    if (index >= 0 && out[index].updatedAt == null) out[index] = provider;
    else if (index < 0) out.push(provider);
  }
  return out;
}

/** Codex CLI sessions touched recently. View-only: Codex has no approval hook to answer. */
export function readCodexAgents(userHome: string, now = Date.now()): Agent[] {
  const agents: Agent[] = [];
  for (const item of recentRollouts(userHome, 12)) {
    if (now - item.mtime > 30 * 60_000) continue;
    const head = readHead(item.file, 64 * 1024);
    let cwd = "";
    let id = path.basename(item.file, ".jsonl");
    try {
      const first = JSON.parse(head.split("\n")[0] || "{}");
      cwd = String(first?.payload?.cwd || "");
      id = String(first?.payload?.id || id);
    } catch {
      /* keep defaults */
    }
    const busy = now - item.mtime < 45_000;
    agents.push({
      id: `codex:${id}`,
      sessionId: `codex:${id}`,
      name: projectName(cwd) || "Codex",
      project: projectName(cwd),
      cwd,
      status: busy ? "working" : "idle",
      activity: busy ? "Writing to its session log" : "No new output",
      tokens: null,
      updatedAt: item.mtime,
      kind: "codex",
      provider: "codex",
      controllable: false,
    });
  }
  return agents;
}

function recentRollouts(userHome: string, limit: number): FileInfo[] {
  const root = path.join(userHome, ".codex", "sessions");
  const found: FileInfo[] = [];
  // Layout is sessions/YYYY/MM/DD/rollout-*.jsonl. Walk newest directories first and stop early.
  const walk = (dir: string, depth: number) => {
    if (found.length >= limit * 3) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 3) walk(full, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        const time = mtime(full);
        if (time) found.push({ file: full, mtime: time });
      }
    }
  };
  walk(root, 0);
  return found.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

function mtime(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function readHead(file: string, bytes: number): string {
  try {
    const fd = fs.openSync(file, "r");
    const buffer = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buffer, 0, bytes, 0);
    fs.closeSync(fd);
    return buffer.subarray(0, read).toString("utf8");
  } catch {
    return "";
  }
}

function readTail(file: string, bytes: number): string {
  try {
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, "r");
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    fs.closeSync(fd);
    const text = buffer.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return "";
  }
}
