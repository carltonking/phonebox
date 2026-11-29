// Claude Code runs this for PermissionRequest, PreToolUse (questions and plans), Notification, and Stop.
// It forwards the hook payload to the local Phonebox host and prints the host's answer, if any.
// When the host is not running, or nobody answers on the phone, it prints nothing and exits 0,
// so Claude Code (and any other hook) decides as usual.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const dir = process.env.PHONEBOX_HOME || path.join(os.homedir(), ".phonebox-iphone");
let port = 8741;
let token = "";
try {
  port = Number(fs.readFileSync(path.join(dir, "port"), "utf8").trim()) || 8741;
  token = fs.readFileSync(path.join(dir, "hook.token"), "utf8").trim();
} catch {
  process.exit(0);
}
const stdin = fs.readFileSync(0, "utf8");
if (!stdin.trim() || !token) process.exit(0);

// node:http has no default response timeout, unlike fetch, so long waits for the phone are safe.
// The host decides how long to wait and answers with null when it gives up.
const req = http.request(
  {
    host: "127.0.0.1",
    port,
    path: "/api/claude/hook",
    method: "POST",
    headers: { "content-type": "application/json", "content-length": Buffer.byteLength(stdin), "x-phonebox-hook": token },
  },
  (res) => {
    let body = "";
    res.setEncoding("utf8");
    res.on("data", (chunk) => (body += chunk));
    res.on("end", () => {
      try {
        const payload = JSON.parse(body);
        if (res.statusCode === 200 && payload.output) process.stdout.write(JSON.stringify(payload.output));
      } catch {
        /* stay silent */
      }
      process.exit(0);
    });
  },
);
req.on("error", () => process.exit(0));
req.end(stdin);
