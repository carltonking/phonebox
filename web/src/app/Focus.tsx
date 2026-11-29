import { useEffect, useRef, useState } from "react";
import { Check, CheckCheck, CircleCheckBig, Clock3, FolderGit2, MessageSquareText, Send, Terminal, Undo2, X } from "lucide-react";
import type { Agent, Pending, Snapshot } from "@shared/types";
import type { Selected, Selection } from "./Dashboard";
import { kindLabel, toolIcon } from "./AgentList";
import { ago, clock, compact, shortPath, statusText, statusTone, useNow } from "./format";
import { serverNow, useStore } from "./store";
import { Markdown } from "./Markdown";

type Run = (action: string, body: Record<string, unknown>, success?: string) => Promise<boolean>;

export function Focus({ snap, selected, run, onSelect }: { snap: Snapshot; selected: Selected; run: Run; onSelect: (s: Selection) => void }) {
  if (!selected) return <AllClear snap={snap} onSelect={onSelect} />;
  if (selected.kind === "agent") return <AgentView snap={snap} agent={selected.item} run={run} />;
  const item = selected.item;
  if (item.toolName === "AskUserQuestion" && item.questions.length) return <QuestionView item={item} run={run} total={snap.pending.length} />;
  if (item.toolName === "ExitPlanMode") return <PlanView item={item} run={run} total={snap.pending.length} />;
  return <PermissionView item={item} run={run} total={snap.pending.length} />;
}

/* ───────────────────────── Shared pieces ───────────────────────── */

function RequestHeader({ item, total }: { item: Pending; total: number }) {
  useNow(1000);
  const now = serverNow();
  const left = Math.max(0, (item.expiresAt - now) / 1000);
  const span = Math.max(1, (item.expiresAt - item.createdAt) / 1000);
  return (
    <header className="req-head">
      <div className="req-progress" aria-hidden>
        <span style={{ transform: `scaleX(${left / span})` }} className={left < 30 ? "urgent" : ""} />
      </div>
      <div className="req-title-row">
        <span className="req-kind">
          {toolIcon(item.toolName, 15)}
          {kindLabel(item)}
        </span>
        <span className="req-agent">
          <strong>{item.agentName}</strong>
          {item.project && item.project !== item.agentName && <span> · {item.project}</span>}
        </span>
        <span className="grow" />
        {total > 1 && <span className="req-count">{total} waiting</span>}
        <span className={`req-timer mono ${left < 30 ? "urgent" : ""}`} title="After this, your terminal asks instead">
          <Clock3 size={13} aria-hidden /> {clock(left)}
        </span>
      </div>
    </header>
  );
}

/**
 * Buttons start "arming" for a moment after a request appears, so a double-tap meant for the
 * previous request can't approve this one unseen. They also stay disabled while offline.
 */
/** The countdown, repeated beside the actions so it stays visible when the keyboard hides the header. */
function KbTimer({ item }: { item: Pending }) {
  useNow(1000);
  const left = Math.max(0, (item.expiresAt - serverNow()) / 1000);
  return <span className={`kb-timer mono ${left < 30 ? "urgent" : ""}`}>{clock(left)}</span>;
}

function useBusy() {
  const [busy, setBusy] = useState<string | null>("arming");
  const { link } = useStore();
  useEffect(() => {
    const id = setTimeout(() => setBusy((current) => (current === "arming" ? null : current)), 700);
    return () => clearTimeout(id);
  }, []);
  const wrap = (key: string, fn: () => Promise<unknown>) => async () => {
    if (busy || link !== "live") return;
    setBusy(key);
    await fn();
    setBusy(null);
  };
  return { busy: busy || (link !== "live" ? "offline" : null), wrap };
}

/* ───────────────────────── Permission ───────────────────────── */

function PermissionView({ item, run, total }: { item: Pending; run: Run; total: number }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const { busy, wrap } = useBusy();
  const canAlways = item.suggestions.length > 0;
  const answer = (behavior: "allow" | "deny", always = false) =>
    run("claude.answer", { id: item.id, behavior, always, text: behavior === "deny" ? note : "" }, behavior === "deny" ? "Denied" : always ? "Allowed for this session" : "Approved");

  return (
    <article className="req">
      <RequestHeader item={item} total={total} />
      <div className="req-body">
        <ToolPreview item={item} />
        {item.cwd && (
          <p className="req-meta">
            <FolderGit2 size={13} aria-hidden /> {shortPath(item.cwd)}
          </p>
        )}
      </div>
      {noteOpen && (
        <div className="note-row">
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Tell Claude why, or what to do instead"
            aria-label="Reason for denying"
            enterKeyHint="send"
            onKeyDown={(e) => {
              if (e.key === "Enter") void wrap("deny", () => answer("deny"))();
            }}
          />
        </div>
      )}
      <footer className={`req-actions ${busy === "arming" ? "arming" : ""}`}>
        <KbTimer item={item} />
        <button className="btn btn-danger" disabled={!!busy && busy !== "arming"} onClick={wrap("deny", () => answer("deny"))}>
          <X size={17} /> Deny
        </button>
        <button className={`btn btn-ghost icon-only ${noteOpen ? "on" : ""}`} aria-pressed={noteOpen} aria-label="Add a reason" title="Add a reason" onClick={() => setNoteOpen((v) => !v)}>
          <MessageSquareText size={17} />
        </button>
        <span className="grow" />
        {canAlways && (
          <button className="btn btn-secondary session-btn" aria-label="Allow for this session" disabled={!!busy && busy !== "arming"} onClick={wrap("always", () => answer("allow", true))} title="Allow this and matching requests until this session ends">
            <CheckCheck size={17} aria-hidden /> <span className="wide-only">Allow for session</span><span className="narrow-only">Session</span>
          </button>
        )}
        <button className="btn btn-approve" disabled={!!busy && busy !== "arming"} onClick={wrap("allow", () => answer("allow"))}>
          <Check size={18} /> {busy === "offline" ? "Reconnecting…" : "Approve"}
        </button>
      </footer>
    </article>
  );
}

function ToolPreview({ item }: { item: Pending }) {
  const input = item.toolInput as Record<string, unknown>;
  const str = (key: string) => (typeof input[key] === "string" ? (input[key] as string) : "");
  if (item.toolName === "Bash" || str("command")) {
    return (
      <>
        {str("description") && <p className="req-lead">{str("description")}</p>}
        <pre className="code-block" aria-label="Command">
          <span className="prompt-sign" aria-hidden>$ </span>
          {str("command")}
        </pre>
      </>
    );
  }
  if (item.toolName === "Edit" || item.toolName === "MultiEdit") {
    const edits = Array.isArray(input.edits) ? (input.edits as Record<string, string>[]) : [{ old_string: str("old_string"), new_string: str("new_string") }];
    return (
      <>
        <p className="req-lead mono-path">{shortPath(str("file_path"))}</p>
        <div className="diff" aria-label="Proposed change">
          {edits.slice(0, 6).map((edit, i) => (
            <div key={i} className="diff-hunk">
              {String(edit.old_string || "").split("\n").slice(0, 40).map((line, j) => <div key={`o${j}`} className="del">{line || " "}</div>)}
              {String(edit.new_string || "").split("\n").slice(0, 40).map((line, j) => <div key={`n${j}`} className="add">{line || " "}</div>)}
            </div>
          ))}
        </div>
      </>
    );
  }
  if (item.toolName === "Write") {
    return (
      <>
        <p className="req-lead mono-path">New file · {shortPath(str("file_path"))}</p>
        <pre className="code-block small">{str("content").split("\n").slice(0, 80).join("\n")}</pre>
      </>
    );
  }
  if (str("url")) {
    return (
      <>
        <p className="req-lead">{str("prompt") || "Fetch this page"}</p>
        <pre className="code-block">{str("url")}</pre>
      </>
    );
  }
  const keys = Object.keys(input);
  return (
    <>
      <p className="req-lead">{item.title !== item.toolName ? item.title : `Claude wants to use ${item.toolName}`}</p>
      {keys.length > 0 && <pre className="code-block small">{JSON.stringify(input, null, 2).slice(0, 4000)}</pre>}
    </>
  );
}

/* ───────────────────────── Questions ───────────────────────── */

function QuestionView({ item, run, total }: { item: Pending; run: Run; total: number }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const { busy, wrap } = useBusy();
  const value = (q: string) => (other[q]?.trim() ? [...(picked[q] || []), other[q].trim()] : picked[q] || []);
  const ready = item.questions.every((q) => value(q.question).length > 0);

  const toggle = (q: Pending["questions"][number], label: string) => {
    setPicked((prev) => {
      const current = prev[q.question] || [];
      if (q.multiSelect) return { ...prev, [q.question]: current.includes(label) ? current.filter((x) => x !== label) : [...current, label] };
      return { ...prev, [q.question]: current[0] === label ? [] : [label] };
    });
    if (!q.multiSelect) setOther((prev) => ({ ...prev, [q.question]: "" }));
  };

  const submit = () => {
    const answers = Object.fromEntries(item.questions.map((q) => [q.question, value(q.question).join(", ")]));
    return run("claude.answer", { id: item.id, behavior: "allow", answers }, "Answer sent");
  };

  return (
    <article className="req">
      <RequestHeader item={item} total={total} />
      <div className="req-body">
        {item.questions.map((q, qi) => (
          <fieldset key={qi} className="question">
            <legend>
              {q.header && <span className="q-chip">{q.header}</span>}
              <span className="q-text">{q.question}</span>
              {q.multiSelect && <span className="q-hint">Pick any</span>}
            </legend>
            <div className="options" role={q.multiSelect ? "group" : "radiogroup"}>
              {q.options.map((option) => {
                const on = (picked[q.question] || []).includes(option.label);
                return (
                  <button key={option.label} type="button" role={q.multiSelect ? "checkbox" : "radio"} aria-checked={on} className={`option ${on ? "on" : ""}`} onClick={() => toggle(q, option.label)}>
                    <span className={`tick ${q.multiSelect ? "square" : ""}`} aria-hidden>{on && <Check size={12} strokeWidth={3} />}</span>
                    <span className="option-text">
                      <strong>{option.label}</strong>
                      {option.description && <small>{option.description}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
            <input
              className="other-input"
              placeholder="Something else…"
              value={other[q.question] || ""}
              onChange={(e) => {
                const text = e.target.value;
                setOther((prev) => ({ ...prev, [q.question]: text }));
                if (text && !q.multiSelect) setPicked((prev) => ({ ...prev, [q.question]: [] }));
              }}
              aria-label={`Your own answer to: ${q.question}`}
            />
          </fieldset>
        ))}
      </div>
      <footer className={`req-actions ${busy === "arming" ? "arming" : ""}`}>
        <KbTimer item={item} />
        <button className="btn btn-ghost" disabled={!!busy && busy !== "arming"} onClick={wrap("skip", () => run("claude.answer", { id: item.id, behavior: "deny", text: "The user skipped this question from their phone. Continue with your best judgment, or ask again later." }, "Skipped"))}>
          Skip
        </button>
        <span className="grow" />
        <span className="muted small">{ready ? "" : item.questions.length > 1 ? "Answer every question" : "Pick an answer"}</span>
        <button className="btn btn-approve" disabled={!ready || (!!busy && busy !== "arming")} onClick={wrap("send", submit)}>
          <Send size={16} /> Send answer
        </button>
      </footer>
    </article>
  );
}

/* ───────────────────────── Plan ───────────────────────── */

function PlanView({ item, run, total }: { item: Pending; run: Run; total: number }) {
  const [feedback, setFeedback] = useState("");
  const [revising, setRevising] = useState(false);
  const { busy, wrap } = useBusy();
  const plan = typeof item.toolInput.plan === "string" ? item.toolInput.plan : "";
  return (
    <article className="req">
      <RequestHeader item={item} total={total} />
      <div className="req-body plan-body">{plan ? <Markdown text={plan} /> : <p className="muted">Claude finished planning and wants to start.</p>}</div>
      {revising && (
        <div className="note-row">
          <input autoFocus value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What should change?" aria-label="Plan feedback" enterKeyHint="send" />
        </div>
      )}
      <footer className={`req-actions ${busy === "arming" ? "arming" : ""}`}>
        <KbTimer item={item} />
        {revising ? (
          <>
            <button className="btn btn-ghost" onClick={() => setRevising(false)}>Cancel</button>
            <button className="btn btn-secondary" disabled={!!busy && busy !== "arming"} onClick={wrap("revise", () => run("claude.answer", { id: item.id, behavior: "deny", text: feedback || "Keep planning. The user wants changes to this plan." }, "Sent back for changes"))}>
              <Undo2 size={16} /> Send feedback
            </button>
          </>
        ) : (
          <button className="btn btn-secondary" disabled={!!busy && busy !== "arming"} onClick={() => setRevising(true)}>
            <Undo2 size={16} /> Keep planning
          </button>
        )}
        <span className="grow" />
        <button className="btn btn-approve" disabled={!!busy && busy !== "arming"} onClick={wrap("approve", () => run("claude.answer", { id: item.id, behavior: "allow" }, "Plan approved"))}>
          <Check size={18} /> Approve plan
        </button>
      </footer>
    </article>
  );
}

/* ───────────────────────── Agent ───────────────────────── */

function AgentView({ snap, agent, run }: { snap: Snapshot; agent: Agent; run: Run }) {
  const now = useNow();
  const [text, setTextState] = useState(() => drafts.get(agent.sessionId) || "");
  const setText = (value: string) => {
    setTextState(value);
    if (value) drafts.set(agent.sessionId, value);
    else drafts.delete(agent.sessionId);
  };
  const input = useRef<HTMLTextAreaElement>(null);
  const queued = snap.queued.find((item) => item.sessionId === agent.sessionId);
  const recent = snap.recent.filter((item) => item.sessionId === agent.sessionId).slice(0, 6);
  const tone = statusTone(agent.status);
  const working = agent.status === "working";

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  const send = async () => {
    if (!text.trim()) return;
    if (await run("claude.reply", { sessionId: agent.sessionId, text }, working ? "Queued for the end of this turn" : "Queued for its next turn")) setText("");
  };

  return (
    <article className="agent-view">
      <header className="agent-head">
        <span className={`status-dot big ${tone}`} aria-hidden />
        <div className="agent-title">
          <h2>{agent.name}</h2>
          <p>
            <span className={`status-label ${tone}`}>{statusText[agent.status]}</span>
            {agent.provider !== "claude" && <span className="provider-tag">{agent.provider}</span>}
            <span className="muted"> · updated {ago(agent.updatedAt, now)}</span>
          </p>
        </div>
      </header>

      <div className="agent-body">
        <dl className="facts">
          {agent.cwd && (
            <div>
              <dt>Folder</dt>
              <dd className="mono-path">{shortPath(agent.cwd)}</dd>
            </div>
          )}
          {agent.activity && (
            <div>
              <dt>Doing</dt>
              <dd>{agent.activity}</dd>
            </div>
          )}
          {agent.tokens != null && (
            <div>
              <dt>Tokens</dt>
              <dd className="mono">{compact(agent.tokens)}</dd>
            </div>
          )}
        </dl>

        {queued && (
          <div className="queued-card">
            <div>
              <span className="eyebrow">Queued message</span>
              <p>{queued.text}</p>
              <small>{working ? "Delivered when this turn ends." : "Delivered when its next turn ends. Claude Code can't be woken from outside, so give it a nudge in the terminal if it's idle."}</small>
            </div>
            <button className="btn btn-secondary small" onClick={() => void run("claude.unqueue", { sessionId: agent.sessionId }, "Message withdrawn")}>
              Withdraw
            </button>
          </div>
        )}

        {recent.length > 0 && (
          <section className="mini-history">
            <span className="eyebrow">From this phone</span>
            <ul role="list">
              {recent.map((item) => (
                <li key={item.id}>
                  <span className={`outcome ${item.outcome}`}>{outcomeText[item.outcome]}</span>
                  <span className="clip">{item.title}</span>
                  <span className="muted">{ago(item.at, now)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {agent.controllable ? (
        <footer className="composer">
          <textarea
            ref={input}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={queued ? "Replace the queued message…" : working ? `Message ${agent.name} after this turn…` : `Message ${agent.name}…`}
            aria-label={`Message ${agent.name}`}
            enterKeyHint="send"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button className="btn btn-primary icon-only round" aria-label="Send" disabled={!text.trim()} onClick={() => void send()}>
            <Send size={17} />
          </button>
        </footer>
      ) : (
        <footer className="composer readonly">
          <Terminal size={15} aria-hidden /> {agent.provider === "codex" ? "Codex sessions are view-only. Codex has no hook for answering from your phone yet." : "This agent is view-only."}
        </footer>
      )}
    </article>
  );
}

/** Unsent messages, kept per agent so switching views never loses what you typed. */
const drafts = new Map<string, string>();

export function hasDraft() {
  return drafts.size > 0;
}

export const outcomeText: Record<string, string> = {
  allowed: "Approved",
  always: "Allowed",
  denied: "Denied",
  answered: "Answered",
  expired: "Timed out",
  elsewhere: "Terminal",
  sent: "Sent",
  queued: "Queued",
  delivered: "Delivered",
};

/* ───────────────────────── Empty ───────────────────────── */

function AllClear({ snap, onSelect }: { snap: Snapshot; onSelect: (s: Selection) => void }) {
  const setupDone = snap.claude.hooksInstalled && snap.claude.statusLineInstalled;
  const working = snap.agents.filter((agent) => agent.status === "working");
  return (
    <div className="all-clear">
      <CircleCheckBig size={34} strokeWidth={1.6} aria-hidden />
      <h2>{snap.agents.length ? "Nothing needs you" : "Ready when your agents are"}</h2>
      <p className="muted">
        {snap.agents.length
          ? working.length
            ? `${working.length} ${working.length === 1 ? "agent is" : "agents are"} working. Approvals and questions appear here the moment they ask.`
            : "Your agents are idle. Pick one to send it a message."
          : "Start a Claude Code session on your computer. When it asks for permission or has a question, it shows up here."}
      </p>
      {!setupDone && (
        <ul className="setup" role="list">
          <li className={snap.claude.hooksInstalled ? "ok" : ""}>
            <Check size={14} aria-hidden /> Claude Code hooks {snap.claude.hooksInstalled ? "installed" : "missing. Run ./install.sh on your computer"}
          </li>
          <li className={snap.claude.statusLineInstalled ? "ok" : ""}>
            <Check size={14} aria-hidden /> Usage reporting {snap.claude.statusLineInstalled ? "on" : "off. Run ./install.sh to turn it on"}
          </li>
        </ul>
      )}
      {working[0] && (
        <button className="btn btn-secondary" onClick={() => onSelect({ kind: "agent", id: working[0].id })}>
          Open {working[0].name}
        </button>
      )}
    </div>
  );
}
