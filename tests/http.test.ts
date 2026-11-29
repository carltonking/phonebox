import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hub } from "../server/hub";
import { createHttp } from "../server/http";

let port = 0;
let close = async () => {};
let code = "";
let hub: Hub;

beforeAll(async () => {
  process.env.PHONEBOX_TEST = "1";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "phonebox-"));
  hub = new Hub({ dir, port: 9, userHome: dir, hookWaitMs: 2000 });
  const httpd = createHttp(hub);
  hub.claude.shouldHold = () => true;
  port = await httpd.listen(0, "127.0.0.1");
  close = () => httpd.close();
  code = hub.pairingView().code;
});

afterAll(async () => {
  await close();
});

async function call(pathname: string, init: RequestInit = {}, remote = "192.168.1.20") {
  const headers = new Headers(init.headers);
  headers.set("x-test-remote", remote);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, { ...init, headers });
  const text = await response.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json, headers: response.headers };
}

describe("http", () => {
  it("refuses the public internet and unpaired phones", async () => {
    expect((await call("/api/health", {}, "8.8.8.8")).status).toBe(403);
    expect((await call("/api/snapshot")).status).toBe(401);
    expect((await call("/api/host/pairing")).status).toBe(403);
    expect((await call("/api/claude/hook", { method: "POST", body: "{}" })).status).toBe(403);
  });

  it("pairs once, then serves the dashboard and answers a held hook", async () => {
    const first = await call("/api/pair/claim", { method: "POST", body: JSON.stringify({ code, name: "iPhone" }) });
    expect(first.status).toBe(200);
    const auth = { authorization: `Bearer ${first.json.token}` };
    expect((await call("/api/pair/claim", { method: "POST", body: JSON.stringify({ code, name: "Other" }) })).status).toBe(401);

    const snap = await call("/api/snapshot", { headers: auth });
    expect(snap.status).toBe(200);
    expect(Array.isArray(snap.json.agents)).toBe(true);
    expect(snap.json.usage[0].id).toBe("claude");

    const hook = call(
      "/api/claude/hook",
      {
        method: "POST",
        headers: { "x-phonebox-hook": hub.claude.token },
        body: JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s1", cwd: "/tmp/app", tool_name: "Bash", tool_input: { command: "npm test" } }),
      },
      "127.0.0.1",
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    const waiting = await call("/api/snapshot", { headers: auth });
    expect(waiting.json.pending).toHaveLength(1);
    expect(waiting.json.pending[0].expiresAt).toBeGreaterThan(Date.now());
    const answer = await call("/api/action", { method: "POST", headers: auth, body: JSON.stringify({ action: "claude.answer", id: waiting.json.pending[0].id, behavior: "allow" }) });
    expect(answer.json.ok).toBe(true);
    const output = await hook;
    expect(output.json.output.hookSpecificOutput.decision.behavior).toBe("allow");
    const after = await call("/api/snapshot", { headers: auth });
    expect(after.json.pending).toHaveLength(0);
    expect(after.json.recent[0].outcome).toBe("allowed");
  });

  it("does not hold the terminal when no dashboard is open", async () => {
    hub.claude.shouldHold = () => false;
    const started = Date.now();
    const res = await call(
      "/api/claude/hook",
      { method: "POST", headers: { "x-phonebox-hook": hub.claude.token }, body: JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s2", tool_name: "Bash", tool_input: { command: "ls" } }) },
      "127.0.0.1",
    );
    expect(res.json.output).toBeNull();
    expect(Date.now() - started).toBeLessThan(500);
    hub.claude.shouldHold = () => true;
  });

  it("refuses a hook without the shared token", async () => {
    const res = await call("/api/claude/hook", { method: "POST", body: JSON.stringify({ hook_event_name: "Stop" }) }, "127.0.0.1");
    expect(res.status).toBe(401);
  });

  it("does not serve files outside the build folder", async () => {
    const res = await call("/..%2F..%2Fpackage.json", {}, "127.0.0.1");
    expect(res.status === 403 || (typeof res.json === "string" && !res.json.includes('"name"'))).toBe(true);
  });
});
