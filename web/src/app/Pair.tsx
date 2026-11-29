import { useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";

export function PairScreen({ onPaired }: { onPaired: () => void }) {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const [code, setCode] = useState((hash.get("c") || "").toUpperCase());
  const check = hash.get("k") || "";
  const computer = hash.get("n") || "";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    if (code.length < 8 || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/pair/claim", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, name: phoneName() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(
          body.reason === "expired" || body.reason === "none"
            ? "That code has expired. Open Phonebox on your computer for a fresh one."
            : body.reason === "locked"
              ? "Too many wrong tries. Open Phonebox on your computer for a fresh code."
              : "That code doesn't match. Check the code on your computer and try again.",
        );
        setBusy(false);
        input.current?.focus();
        return;
      }
      history.replaceState(null, "", location.pathname);
      onPaired();
    } catch {
      setError("Can't reach your computer. Make sure you're on the same Wi-Fi.");
      setBusy(false);
    }
  }

  return (
    <main className="center-screen pair-screen">
      <section className="pair-hero">
        <div className="brand-mark" aria-hidden />
        <h1>Phonebox</h1>
        <p>Your coding agents, in your hand. Approve commands, answer questions, and keep an eye on your plan limits.</p>
      </section>
      <form className="pair-card" onSubmit={submit}>
        <h2>Pair with {computer || "your computer"}</h2>
        {check ? (
          <div className="check-row">
            <ShieldCheck size={18} aria-hidden />
            <span>
              Check code <strong className="mono">{check}</strong>
              <small>Make sure it matches the one on your computer.</small>
            </span>
          </div>
        ) : (
          <p className="muted">Enter the 8-character code shown on your computer, or scan its QR code with your camera.</p>
        )}
        <label className="field">
          <span>Pairing code</span>
          <input
            ref={input}
            className="code-input mono"
            value={code}
            maxLength={8}
            autoCapitalize="characters"
            autoComplete="one-time-code"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            placeholder="ABCD2345"
            aria-invalid={Boolean(error)}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy || code.length < 8}>
          {busy ? "Pairing…" : "Pair this phone"}
        </button>
        <p className="fine">After pairing, tap Share, then <strong>Add to Home Screen</strong>, and open it from there so it runs full screen.</p>
      </form>
    </main>
  );
}

function phoneName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  return "Browser";
}
