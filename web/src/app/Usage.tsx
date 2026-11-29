import type { Snapshot, UsageProvider, UsageWindow } from "@shared/types";
import { ago, compact, resetLabel, until, usageTone, useNow } from "./format";
import { Sheet } from "./Sheets";

/** Compact meters in the top bar: one chip per provider, one bar per window. */
export function UsageStrip({ usage, onOpen }: { usage: UsageProvider[]; onOpen: () => void }) {
  const reported = usage.filter((provider) => provider.updatedAt != null);
  return (
    <button className="usage-strip" onClick={onOpen} aria-label="Plan usage. Tap for details">
      {reported.length === 0 && <span className="usage-empty">Usage appears after your next agent request</span>}
      {reported.map((provider) => (
        <span className="usage-chip" key={provider.id}>
          <span className="usage-name">{provider.name}</span>
          {provider.windows.slice(0, 2).map((window) => (
            <MiniMeter key={window.label} window={window} />
          ))}
        </span>
      ))}
    </button>
  );
}

function MiniMeter({ window }: { window: UsageWindow }) {
  const pct = window.usedPct == null ? null : Math.round(window.usedPct);
  const tone = usageTone(pct);
  return (
    <span className={`mini-meter ${tone}`}>
      <span className="mini-label">{window.label === "Week" ? "7d" : window.label}</span>
      <span className="mini-track" aria-hidden>
        <span style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
      </span>
      <span className="mini-pct mono">{pct == null ? "—" : `${pct}%`}</span>
    </span>
  );
}

export function UsageSheet({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const now = useNow(15_000);
  return (
    <Sheet title="Plan usage" onClose={onClose}>
      <div className="usage-grid">
        {snap.usage.map((provider) => (
          <section className="usage-card" key={provider.id}>
            <header>
              <h3>{provider.name}</h3>
              {provider.note && <span className="muted small">{provider.note}</span>}
            </header>
            {provider.updatedAt == null ? (
              <p className="muted small">
                {provider.id === "claude"
                  ? snap.claude.statusLineInstalled
                    ? "Shows up after Claude Code makes its next request."
                    : "Run ./install.sh on your computer to turn on usage reporting."
                  : "No reading yet."}
              </p>
            ) : (
              <div className="windows">
                {provider.windows.map((window) => (
                  <Ring key={window.label} window={window} now={now} />
                ))}
              </div>
            )}
            <footer className="muted small">
              {provider.updatedAt ? `Updated ${ago(provider.updatedAt, now)}` : ""} {provider.updatedAt ? "·" : ""} {provider.source}
            </footer>
          </section>
        ))}
        <section className="usage-card">
          <header>
            <h3>Today</h3>
            <span className="muted small">Claude Code on this computer</span>
          </header>
          <div className="today">
            <div>
              <strong className="mono">{compact(snap.claude.todayTokens)}</strong>
              <span>tokens</span>
            </div>
            <div>
              <strong className="mono">{compact(snap.claude.todayMessages)}</strong>
              <span>messages</span>
            </div>
          </div>
          <footer className="muted small">From ~/.claude/stats-cache.json</footer>
        </section>
      </div>
      <p className="fine">
        Other providers can report through <code>~/.phonebox-iphone/quotas.json</code>. See the README for the format.
      </p>
    </Sheet>
  );
}

function Ring({ window, now }: { window: UsageWindow; now: number }) {
  const pct = window.usedPct == null ? 0 : Math.min(100, Math.max(0, window.usedPct));
  const tone = usageTone(window.usedPct);
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className={`ring-stat ${tone}`}>
      <svg viewBox="0 0 72 72" aria-hidden>
        <circle cx="36" cy="36" r={r} className="track" />
        <circle cx="36" cy="36" r={r} className="fill" style={{ strokeDasharray: c, strokeDashoffset: c * (1 - pct / 100) }} />
      </svg>
      <div className="ring-center">
        <strong className="mono">{window.usedPct == null ? "—" : `${Math.round(pct)}%`}</strong>
      </div>
      <div className="ring-text">
        <span className="ring-label">{window.label === "5h" ? "5-hour window" : window.label === "Week" ? "Weekly" : window.label}</span>
        {window.resetsAt && (
          <>
            <span className="muted small">Resets in {until(window.resetsAt, now)}</span>
            <span className="muted small">{resetLabel(window.resetsAt, now)}</span>
          </>
        )}
      </div>
    </div>
  );
}
