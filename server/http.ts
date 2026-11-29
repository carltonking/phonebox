import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAllowedAddress, isLoopback } from "../shared/net";
import { hashToken } from "../shared/pairing";
import type { Hub } from "./hub";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

type Role = "host" | "phone" | null;

export function createHttp(hub: Hub) {
  const clients = new Set<http.ServerResponse>();
  let last = "";
  hub.claude.shouldHold = () => clients.size > 0;

  const server = http.createServer(async (req, res) => {
    try {
      const spoof = process.env.PHONEBOX_TEST === "1" ? req.headers["x-test-remote"] : "";
      const remote = (typeof spoof === "string" && spoof) || req.socket.remoteAddress || "";
      if (!isAllowedAddress(remote)) return send(res, 403, { error: "Phonebox only answers on the local network." });
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const loopback = isLoopback(remote);
      const token = bearer(req) || cookie(req, "pb_token");
      const role: Role = loopback ? "host" : hub.tokenRole(token);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Frame-Options", "DENY");
      if (url.pathname.startsWith("/api/")) return await route(hub, req, res, url, role, loopback, token, clients);
      serveStatic(req, res, url.pathname);
    } catch (error) {
      if (!res.headersSent) send(res, 500, { error: error instanceof Error ? error.message : "Server error" });
    }
  });

  /** Push a snapshot to every open phone, but only when something other than the clock changed. */
  const broadcast = (force = false) => {
    const snap = hub.snapshot();
    const key = JSON.stringify({ ...snap, ts: 0 });
    if (!force && key === last) return;
    last = key;
    const payload = `data: ${JSON.stringify(snap)}\n\n`;
    for (const client of clients) {
      try {
        client.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  };

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      try {
        client.write(`: ping\n\n`);
      } catch {
        clients.delete(client);
      }
    }
  }, 15_000);
  heartbeat.unref();

  return {
    server,
    clients,
    broadcast,
    async listen(port: number, host = "0.0.0.0") {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve());
      });
      const address = server.address();
      return typeof address === "object" && address ? address.port : port;
    },
    close() {
      clearInterval(heartbeat);
      for (const client of clients) client.end();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function route(
  hub: Hub,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  role: Role,
  loopback: boolean,
  token: string,
  clients: Set<http.ServerResponse>,
) {
  const post = req.method === "POST";
  if (url.pathname === "/api/health") return send(res, 200, { ok: true });

  if (url.pathname === "/api/pair/claim" && post) {
    const body = await readBody(req);
    const result = hub.claim(String(body.code || ""), String(body.name || "Phone"));
    if (!result.ok) return send(res, 401, { ok: false, reason: result.reason });
    res.setHeader("Set-Cookie", `pb_token=${result.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
    return send(res, 200, { ok: true, token: result.token });
  }

  if (url.pathname === "/api/host/pairing") {
    if (!loopback) return send(res, 403, { error: "The pairing code is only shown on this computer." });
    if (post) hub.rotatePairing();
    return send(res, 200, hub.pairingView(url.searchParams.get("via") || undefined));
  }

  if (url.pathname === "/api/claude/hook" && post) {
    if (!loopback) return send(res, 403, { error: "Claude hooks must come from this computer." });
    if (req.headers["x-phonebox-hook"] !== hub.claude.token) return send(res, 401, { error: "Hook token refused." });
    const body = await readBody(req);
    // If the hook process exits before we answer (the terminal answered first, or Claude moved on), drop the prompt.
    const gone = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) gone.abort();
    });
    const output = await hub.claude.ingest(body, gone.signal);
    if (!gone.signal.aborted) send(res, 200, { output });
    return;
  }

  if (url.pathname === "/api/session") {
    if (!role) return send(res, 401, { ok: false });
    return send(res, 200, { ok: true, role, hostname: hub.snapshot().host.hostname });
  }

  if (!role) return send(res, 401, { error: "Pair this phone first." });

  if (url.pathname === "/api/snapshot") return send(res, 200, hub.snapshot());

  if (url.pathname === "/api/stream") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" });
    res.write(`retry: 2000\ndata: ${JSON.stringify(hub.snapshot())}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  if (url.pathname === "/api/action" && post) {
    const body = await readBody(req);
    return send(res, 200, hub.act(String(body.action || ""), body));
  }

  if (url.pathname === "/api/devices") {
    if (!loopback) return send(res, 403, { error: "Only this computer lists paired phones." });
    return send(res, 200, { devices: hub.store.tokens.map(({ hash, name, created }) => ({ id: hash.slice(0, 12), name, created })) });
  }

  if (url.pathname === "/api/devices/revoke" && post) {
    if (!loopback) return send(res, 403, { error: "Only this computer can remove phones." });
    const body = await readBody(req);
    const match = hub.store.tokens.find((item) => item.hash.startsWith(String(body.id || "-")));
    if (match) hub.revoke(match.hash);
    return send(res, 200, { ok: Boolean(match) });
  }

  if (url.pathname === "/api/unpair" && post) {
    if (role === "phone" && token) hub.revoke(hashToken(token));
    res.setHeader("Set-Cookie", "pb_token=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: "No such API." });
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, { error: "Bad path" });
  }
  let file = path.join(DIST, path.normalize(decoded === "/" ? "/index.html" : decoded));
  if (!file.startsWith(DIST + path.sep)) return send(res, 403, { error: "No." });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (req.method !== "GET") return send(res, 404, { error: "Not found" });
    file = path.join(DIST, "index.html");
  }
  if (!fs.existsSync(file)) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<p>Phonebox is running, but the dashboard has not been built. From the project folder run <code>npm run build</code>.</p>");
    return;
  }
  const ext = path.extname(file);
  const immutable = file.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" || file.endsWith("sw.js") ? "no-store" : immutable ? "public, max-age=31536000, immutable" : "public, max-age=3600",
  });
  fs.createReadStream(file).pipe(res);
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
}

function cookie(req: http.IncomingMessage, name: string) {
  const header = req.headers.cookie || "";
  const match = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : "";
}

function bearer(req: http.IncomingMessage) {
  const header = req.headers.authorization || "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("Body too large");
    chunks.push(chunk as Buffer);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
