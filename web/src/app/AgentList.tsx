import { useEffect, useRef } from "react";
import { Bot, MessageCircleQuestion, ShieldAlert, ClipboardList, TerminalSquare } from "lucide-react";
import type { Agent, Pending, Snapshot } from "@shared/types";
import type { Selection } from "./Dashboard";
import { ago, clock, statusText, statusTone, useNow } from "./format";
import { serverNow } from "./store";

export function AgentList({ snap, selection, onSelect, incoming, onIncoming }: { snap: Snapshot; selection: Selection; onSelect: (s: Selection) => void; incoming?: Pending | null; onIncoming?: () => void }) {
  const now = useNow();
  const pendingSessions = new Set(snap.pending.map((item) => item.sessionId));
  const active = snap.agents.filter((agent) => !pendingSessions.has(agent.sessionId) && agent.status === "working");
  const resting = snap.agents.filter((agent) => !pendingSessions.has(agent.sessionId) && agent.status !== "working");
  const queued = new Set(snap.queued.map((item) => item.sessionId));

  return (
    <aside className="list-pane" aria-label="Agents">
      {snap.pending.length > 0 && (
        <Group
          title="Needs you"
          count={snap.pending.length}
          tone="attention"
          banner={
            incoming && (
              <button className="incoming-strip" onClick={onIncoming}>
                <span className="incoming-dot" aria-hidden /> <span className="clip">New from <strong>{incoming.agentName}</strong></span> <span className="incoming-view">View</span>
              </button>
            )
          }
        >
          {snap.pending.map((item) => (
            <PendingRow key={item.id} item={item} fresh={incoming?.id === item.id} now={serverNow()} active={selection?.kind === "pending" && selection.id === item.id} onSelect={() => onSelect({ kind: "pending", id: item.id })} />
          ))}
        </Group>
      )}
      {active.length > 0 && (
        <Group title="Working" count={active.length}>
          {active.map((agent) => (
            <AgentRow key={agent.id} agent={agent} now={now} queued={queued.has(agent.sessionId)} active={selection?.kind === "agent" && selection.id === agent.id} onSelect={() => onSelect({ kind: "agent", id: agent.id })} />
          ))}
        </Group>
      )}
      {resting.length > 0 && (
        <Group title="Idle" count={resting.length}>
          {resting.map((agent) => (
            <AgentRow key={agent.id} agent={agent} now={now} queued={queued.has(agent.sessionId)} active={selection?.kind === "agent" && selection.id === agent.id} onSelect={() => onSelect({ kind: "agent", id: agent.id })} />
          ))}
        </Group>
      )}
      {snap.agents.length === 0 && snap.pending.length === 0 && (
        <div className="list-empty">
          <Bot size={22} aria-hidden />
          <p>No agents running</p>
          <small>Start Claude Code or Codex on your computer and it shows up here.</small>
        </div>
      )}
    </aside>
  );
}

function Group({ title, count, tone, banner, children }: { title: string; count: number; tone?: "attention"; banner?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={`group ${tone || ""}`}>
      <h3>
        {title} <span className="count">{count}</span>
      </h3>
      {banner}
      <ul role="list">{children}</ul>
    </div>
  );
}

export function toolIcon(tool: string, size = 16) {
  if (tool === "AskUserQuestion") return <MessageCircleQuestion size={size} aria-hidden />;
  if (tool === "ExitPlanMode") return <ClipboardList size={size} aria-hidden />;
  if (tool === "Bash") return <TerminalSquare size={size} aria-hidden />;
  return <ShieldAlert size={size} aria-hidden />;
}

export function kindLabel(item: Pending): string {
  if (item.toolName === "AskUserQuestion") return item.questions.length > 1 ? `${item.questions.length} questions` : "Question";
  if (item.toolName === "ExitPlanMode") return "Plan to review";
  return item.toolName;
}

function PendingRow({ item, now, active, fresh, onSelect }: { item: Pending; now: number; active: boolean; fresh?: boolean; onSelect: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // A request announced by the "New from" strip scrolls into view and pulses, so the strip never points at nothing.
  useEffect(() => {
    if (fresh) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [fresh]);
  const left = (item.expiresAt - now) / 1000;
  const total = (item.expiresAt - item.createdAt) / 1000;
  return (
    <li>
      <button ref={ref} className={`row pending ${active ? "active" : ""} ${fresh ? "fresh" : ""}`} onClick={onSelect} aria-current={active}>
        <span className="row-icon attention">{toolIcon(item.toolName)}</span>
        <span className="row-main">
          <span className="row-title"><span className="clip">{item.agentName}</span></span>
          <span className="row-sub">
            <b>{kindLabel(item)}</b> · {item.title}
          </span>
        </span>
        <span className={`row-time mono ${left < 30 ? "urgent" : ""}`} title="Time before your terminal takes over">
          <svg viewBox="0 0 20 20" className="ring" aria-hidden>
            <circle cx="10" cy="10" r="8" />
            <circle cx="10" cy="10" r="8" style={{ strokeDashoffset: `${50.27 * (1 - Math.max(0, left) / total)}` }} />
          </svg>
          <span className="row-clock">{clock(left)}</span>
        </span>
      </button>
    </li>
  );
}

function AgentRow({ agent, now, active, queued, onSelect }: { agent: Agent; now: number; active: boolean; queued: boolean; onSelect: () => void }) {
  const tone = statusTone(agent.status);
  return (
    <li>
      <button className={`row ${active ? "active" : ""}`} onClick={onSelect} aria-current={active}>
        <span className={`status-dot ${tone}`} aria-hidden />
        <span className="row-main">
          <span className="row-title">
            <span className="clip">{agent.name}</span>
          </span>
          <span className="row-sub">
            {agent.provider !== "claude" && <span className="provider-inline">{agent.provider === "codex" ? "Codex" : agent.provider} · </span>}
            {queued ? <b className="queued-tag">Message queued</b> : statusText[agent.status]}
            {agent.name !== agent.project && agent.project ? ` · ${agent.project}` : ""}
          </span>
        </span>
        <span className="row-time">{ago(agent.updatedAt, now)}</span>
      </button>
    </li>
  );
}
