import { useEffect, useState } from "react";
import { Dashboard } from "./Dashboard";
import { PairScreen } from "./Pair";
import { connect, disconnect, reviveOnFocus } from "./store";

type Session = { ok: boolean; role?: "host" | "phone"; hostname?: string };

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [failed, setFailed] = useState(false);

  async function boot() {
    setFailed(false);
    try {
      const res = await fetch("/api/session", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        setSession({ ok: false });
        return;
      }
      const body = (await res.json()) as Session;
      setSession(body);
      void connect(() => setSession({ ok: false }));
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    void boot();
    reviveOnFocus();
    return () => disconnect();
  }, []);

  useViewportHeight();

  if (failed) {
    return (
      <main className="center-screen">
        <div className="notice-card">
          <div className="brand-mark" aria-hidden />
          <h1>Can't reach your computer</h1>
          <p>Check that Phonebox is running on your computer and that this phone is on the same Wi-Fi network.</p>
          <button className="btn btn-primary" onClick={() => void boot()}>Try again</button>
        </div>
      </main>
    );
  }
  if (!session) return <main className="center-screen"><div className="spinner" aria-label="Loading" /></main>;
  if (!session.ok) return <PairScreen onPaired={() => void boot()} />;
  return <Dashboard role={session.role || "phone"} onUnpaired={() => { disconnect(); setSession({ ok: false }); }} />;
}

/** Track the visible height so the layout shrinks above the keyboard instead of hiding the composer. */
function useViewportHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    const apply = () => {
      const height = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty("--app-h", `${height}px`);
      // Landscape keyboard leaves ~150pt. Give all of it to the thing being typed into.
      document.documentElement.classList.toggle("kb-open", height < 260 && window.innerWidth > window.innerHeight);
      if (vv && vv.offsetTop) window.scrollTo(0, 0);
    };
    apply();
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    window.addEventListener("resize", apply);
    return () => {
      vv?.removeEventListener("resize", apply);
      vv?.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
    };
  }, []);
}
