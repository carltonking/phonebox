import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, History, QrCode, Settings2 } from "lucide-react";
import type { Agent, Pending, Snapshot } from "@shared/types";
import { AgentList } from "./AgentList";
import { Focus, hasDraft } from "./Focus";
import { UsageStrip, UsageSheet } from "./Usage";
import { HistorySheet, PairingSheet, SettingsSheet } from "./Sheets";
import { act, useStore } from "./store";
import { useChime } from "./chime";

export type Selection = { kind: "pending"; id: string } | { kind: "agent"; id: string } | null;
type SheetName = "usage" | "history" | "settings" | "pairing" | null;
export type Toast = { text: string; tone: "ok" | "error" } | null;

export function Dashboard({ role, onUnpaired }: { role: "host" | "phone"; onUnpaired: () => void }) {
  const { snap, link } = useStore();
  const [selection, setSelection] = useState<Selection>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [incoming, setIncoming] = useState<Pending | null>(null);
  const chime = useChime();
  const seen = useRef<Set<string>>(new Set());

  // New requests jump to the front: select the oldest one when nothing urgent is already on screen.
  useEffect(() => {
    if (!snap) return;
    const firstLoad = seen.current.size === 0;
    const fresh = snap.pending.filter((item) => !seen.current.has(item.id));
    for (const item of snap.pending) seen.current.add(item.id);
    if (firstLoad) {
      // Requests that were already waiting when the dashboard opened: just show the oldest.
      if (snap.pending[0] && selection?.kind !== "pending") setSelection({ kind: "pending", id: snap.pending[0].id });
      return;
    }
    if (fresh.length) {
      chime.play();
      const showingPending = selection?.kind === "pending" && snap.pending.some((item) => item.id === selection.id);
      if (showingPending) return;
      // Never yank the screen away while you're typing or reading a sheet. Offer the request instead.
      const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
      if (typing || sheet || hasDraft()) {
        setIncoming(fresh[0]);
        return;
      }
      setSelection({ kind: "pending", id: snap.pending[0].id });
      setDetailOpen(true);
    }
  }, [snap?.pending.map((item) => item.id).join(",")]);

  // Drop the "new request" pill once that request is on screen or gone.
  useEffect(() => {
    if (!incoming || !snap) return;
    const stillThere = snap.pending.some((item) => item.id === incoming.id);
    const onScreen = selection?.kind === "pending" && selection.id === incoming.id;
    if (!stillThere || onScreen) setIncoming(null);
  }, [snap, selection, incoming]);

  // When the selected request closes, move to the next one, or back to its agent.
  const resolved = useResolved(snap, selection);
  useEffect(() => {
    if (resolved) setSelection(resolved);
  }, [resolved]);

  // Badge the tab title so a glance at the switcher shows waiting work.
  useEffect(() => {
    const count = snap?.pending.length || 0;
    document.title = count ? `(${count}) Phonebox` : "Phonebox";
  }, [snap?.pending.length]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(id);
  }, [toast]);

  // On the computer, open the pairing sheet the first time when no phone is paired yet.
  useEffect(() => {
    if (role !== "host") return;
    void fetch("/api/devices", { credentials: "same-origin" })
      .then((res) => res.json())
      .then((body) => {
        if (!body.devices?.length && !sessionStorage.getItem("pb-pair-shown")) {
          sessionStorage.setItem("pb-pair-shown", "1");
          setSheet("pairing");
        }
      })
      .catch(() => {});
  }, [role]);

  const selected = useMemo(() => resolveSelection(snap, selection), [snap, selection]);

  if (!snap) {
    return (
      <main className="center-screen">
        <div className="spinner" aria-label="Connecting" />
        <p className="muted">Connecting to your computer…</p>
      </main>
    );
  }

  const run = async (action: string, body: Record<string, unknown>, success?: string) => {
    const result = await act(action, body);
    setToast({ text: result.ok ? success || result.message : result.message, tone: result.ok ? "ok" : "error" });
    return result.ok;
  };

  const select = (next: Selection) => {
    setSelection(next);
    setDetailOpen(true);
  };

  return (
    <div className={`app ${detailOpen && selected ? "detail-open" : ""}`} data-link={link}>
      <header className="topbar">
        <div className="host">
          <span className={`link-dot ${link}`} aria-hidden />
          <div className="host-text">
            <strong>{snap.host.hostname}</strong>
            <span>{link === "live" ? summary(snap) : link === "offline" ? "Reconnecting…" : "Connecting…"}</span>
          </div>
        </div>
        <UsageStrip usage={snap.usage} onOpen={() => setSheet("usage")} />
        <nav className="top-actions" aria-label="Dashboard">
          {role === "host" && (
            <button className="icon-btn" aria-label="Pair a phone" onClick={() => setSheet("pairing")}>
              <QrCode size={19} />
            </button>
          )}
          <button className="icon-btn" aria-label="History" onClick={() => setSheet("history")}>
            <History size={19} />
          </button>
          <button className="icon-btn" aria-label="Settings" onClick={() => setSheet("settings")}>
            <Settings2 size={19} />
          </button>
        </nav>
      </header>

      <div className="panes">
        <AgentList
          snap={snap}
          selection={selection}
          onSelect={select}
          incoming={incoming}
          onIncoming={() => {
            if (!incoming) return;
            setSheet(null);
            select({ kind: "pending", id: incoming.id });
            setIncoming(null);
          }}
        />
        <section className={`focus-pane ${link !== "live" ? "stale" : ""}`} aria-live="polite">
          <button className="back-btn" onClick={() => setDetailOpen(false)}>
            <ChevronLeft size={18} /> All agents
          </button>
          <Focus
            key={selected?.kind === "pending" ? selected.item.id : selected?.kind === "agent" ? selected.item.id : "empty"}
            snap={snap}
            selected={selected}
            run={run}
            onSelect={select}
          />
        </section>
      </div>

      {sheet === "usage" && <UsageSheet snap={snap} onClose={() => setSheet(null)} />}
      {sheet === "history" && <HistorySheet snap={snap} onClose={() => setSheet(null)} />}
      {sheet === "settings" && <SettingsSheet snap={snap} role={role} chime={chime} onClose={() => setSheet(null)} onUnpaired={onUnpaired} onPair={() => setSheet("pairing")} />}
      {sheet === "pairing" && <PairingSheet onClose={() => setSheet(null)} />}

      {incoming && (
        <button
          className="incoming incoming-kb"
          onClick={() => {
            setSheet(null);
            select({ kind: "pending", id: incoming.id });
            setIncoming(null);
          }}
        >
          <span className="incoming-dot" aria-hidden /> New request from <strong>{incoming.agentName}</strong> <span className="incoming-view">View</span>
        </button>
      )}
      {toast && (
        <div className={`toast ${toast.tone}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}

function summary(snap: Snapshot): string {
  const waiting = snap.pending.length;
  const working = snap.agents.filter((agent) => agent.status === "working").length;
  if (waiting) return `${waiting} waiting on you`;
  if (working) return `${working} working`;
  if (snap.agents.length) return "All quiet";
  return "No agents running";
}

export type Selected = { kind: "pending"; item: Pending; agent: Agent | undefined } | { kind: "agent"; item: Agent } | null;

function resolveSelection(snap: Snapshot | null, selection: Selection): Selected {
  if (!snap) return null;
  if (selection?.kind === "pending") {
    const item = snap.pending.find((row) => row.id === selection.id);
    if (item) return { kind: "pending", item, agent: snap.agents.find((agent) => agent.sessionId === item.sessionId) };
  }
  if (selection?.kind === "agent") {
    const item = snap.agents.find((row) => row.id === selection.id);
    if (item) return { kind: "agent", item };
  }
  if (snap.pending[0]) return { kind: "pending", item: snap.pending[0], agent: snap.agents.find((agent) => agent.sessionId === snap.pending[0].sessionId) };
  return null;
}

/** If the selected request disappeared, pick what to show next. */
function useResolved(snap: Snapshot | null, selection: Selection): Selection | undefined {
  const last = useRef<Pending | null>(null);
  if (!snap || selection?.kind !== "pending") return undefined;
  const current = snap.pending.find((item) => item.id === selection.id);
  if (current) {
    last.current = current;
    return undefined;
  }
  if (snap.pending[0]) return { kind: "pending", id: snap.pending[0].id };
  const agent = last.current ? snap.agents.find((item) => item.sessionId === last.current!.sessionId) : undefined;
  return agent ? { kind: "agent", id: agent.id } : null;
}
