import { useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { RefreshCw, Smartphone, Trash2, X } from "lucide-react";
import type { Snapshot } from "@shared/types";
import type { Chime } from "./chime";
import { ago, useNow } from "./format";
import { outcomeText } from "./Focus";

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function HistorySheet({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const now = useNow(10_000);
  return (
    <Sheet title="History" onClose={onClose}>
      {snap.recent.length === 0 ? (
        <p className="muted">Approvals, answers, and messages from this dashboard show up here. History resets when your computer's Phonebox restarts.</p>
      ) : (
        <ul className="history" role="list">
          {snap.recent.map((item) => (
            <li key={item.id}>
              <span className={`outcome ${item.outcome}`}>{outcomeText[item.outcome]}</span>
              <span className="history-main">
                <span className="clip">{item.title}</span>
                <small className="muted">
                  {item.tool} {item.project ? `· ${item.project}` : ""}
                </small>
              </span>
              <span className="muted small">{ago(item.at, now)}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

export function SettingsSheet({ snap, role, chime, onClose, onUnpaired, onPair }: { snap: Snapshot; role: "host" | "phone"; chime: Chime; onClose: () => void; onUnpaired: () => void; onPair: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const minutes = Math.round(snap.claude.waitSeconds / 60);
  return (
    <Sheet title="Settings" onClose={onClose}>
      <section className="settings-group">
        <label className="toggle-row">
          <span>
            <strong>Chime on new requests</strong>
            <small>Plays a short sound while the dashboard is open.</small>
          </span>
          <input type="checkbox" role="switch" checked={chime.enabled} onChange={(e) => chime.toggle(e.target.checked)} />
        </label>
      </section>

      <section className="settings-group">
        <h3>How answering works</h3>
        <p className="small muted">
          Requests wait here for <strong>{minutes >= 1 ? `${minutes} min` : `${snap.claude.waitSeconds}s`}</strong> while this dashboard is open. After that, or whenever no dashboard is open, your terminal asks instead, so nothing gets stuck.
        </p>
        <p className="small muted">"Allow for session" applies Claude Code's suggested rule until that session ends. It never writes permanent rules.</p>
        <p className="small muted">Messages to an agent are delivered when its current turn ends.</p>
      </section>

      <section className="settings-group">
        <h3>Connection</h3>
        <ul className="setup" role="list">
          <li className={snap.claude.hooksInstalled ? "ok" : ""}>Claude Code hooks {snap.claude.hooksInstalled ? "installed" : "not installed"}</li>
          <li className={snap.claude.statusLineInstalled ? "ok" : ""}>Usage reporting {snap.claude.statusLineInstalled ? "on" : "off"}</li>
        </ul>
        <p className="small muted">
          Connected to <strong>{snap.host.hostname}</strong>
          {snap.host.addresses[0] ? ` at ${snap.host.addresses[0]}` : ""}.
        </p>
        <details className="setup-details">
          <summary>Computer setup</summary>
          <p className="small muted">
            Missing hooks or usage? Run <code>./install.sh</code> in the Phonebox folder on your computer. To change how long requests wait, run it as <code>PHONEBOX_WAIT_SECONDS=120 ./install.sh</code>.
          </p>
        </details>
      </section>

      {role === "host" ? (
        <button className="btn btn-secondary btn-block" onClick={onPair}>
          <Smartphone size={16} /> Pair a phone
        </button>
      ) : confirm ? (
        <div className="confirm-row">
          <span className="small">Unpair this phone? You'll need a new code from your computer.</span>
          <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
          <button
            className="btn btn-danger"
            onClick={async () => {
              await fetch("/api/unpair", { method: "POST", credentials: "same-origin" }).catch(() => {});
              onUnpaired();
            }}
          >
            Unpair
          </button>
        </div>
      ) : (
        <button className="btn btn-danger btn-block" onClick={() => setConfirm(true)}>
          Unpair this phone
        </button>
      )}
    </Sheet>
  );
}

type Route = { kind: "tailscale" | "lan"; origin: string };
type Pairing = { code: string; check: string; url: string; origin: string; host: string; expiresAt: number; via: Route["kind"]; routes: Route[] };
type Device = { id: string; name: string; created: number };

export function PairingSheet({ onClose }: { onClose: () => void }) {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [via, setVia] = useState<Route["kind"] | "">("");
  const [qr, setQr] = useState("");
  const [devices, setDevices] = useState<Device[]>([]);
  const now = useNow(1000);

  async function load(rotate = false, route = via) {
    const res = await fetch(`/api/host/pairing${route ? `?via=${route}` : ""}`, { method: rotate ? "POST" : "GET", credentials: "same-origin" });
    const body = (await res.json()) as Pairing;
    setPairing(body);
    setQr(await QRCode.toDataURL(body.url, { margin: 1, width: 360, color: { dark: "#0b0c0e", light: "#ffffff" } }));
    const list = await fetch("/api/devices", { credentials: "same-origin" }).then((r) => r.json());
    setDevices(list.devices || []);
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (pairing && now > pairing.expiresAt) void load(true);
  }, [now, pairing]);

  const left = pairing ? Math.max(0, Math.round((pairing.expiresAt - now) / 1000)) : 0;

  return (
    <Sheet title="Pair a phone" onClose={onClose} wide>
      {!pairing ? (
        <div className="spinner" />
      ) : (
        <div className="pair-host">
          <div className="qr-wrap">{qr && <img src={qr} alt="Pairing QR code" />}</div>
          <div className="pair-steps">
            {pairing.routes.length > 1 && (
              <div className="segmented" role="radiogroup" aria-label="How your phone connects">
                {pairing.routes.map((route) => (
                  <button
                    key={route.kind}
                    role="radio"
                    aria-checked={pairing.via === route.kind}
                    className={pairing.via === route.kind ? "on" : ""}
                    onClick={() => {
                      setVia(route.kind);
                      void load(false, route.kind);
                    }}
                  >
                    {route.kind === "tailscale" ? "Anywhere · Tailscale" : "Home Wi-Fi only"}
                  </button>
                ))}
              </div>
            )}
            {pairing.via === "tailscale" && <p className="small muted">Your phone needs the Tailscale app, signed in to the same account. Then this works on any network, including cellular.</p>}
            <ol>
              <li>Scan the code with your phone's camera and tap the link.</li>
              <li>Check that <strong className="mono">{pairing.check}</strong> appears on the phone, then tap <strong>Pair</strong>.</li>
              <li>Tap Share, then <strong>Add to Home Screen</strong>. Open it from there and turn the phone sideways.</li>
            </ol>
            <div className="code-box">
              <span className="eyebrow">Or type this code</span>
              <strong className="mono">{pairing.code}</strong>
              <span className="muted small">
                at {pairing.origin} · expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
              </span>
            </div>
            <button className="btn btn-ghost small" onClick={() => void load(true)}>
              <RefreshCw size={14} /> New code
            </button>
            {devices.length > 0 && (
              <div className="devices">
                <span className="eyebrow">Paired phones</span>
                <ul role="list">
                  {devices.map((device) => (
                    <li key={device.id}>
                      <Smartphone size={14} aria-hidden /> {device.name} <span className="muted small">paired {ago(device.created, now)}</span>
                      <button
                        className="icon-btn small"
                        aria-label={`Remove ${device.name}`}
                        onClick={async () => {
                          await fetch("/api/devices/revoke", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: device.id }) });
                          void load();
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
