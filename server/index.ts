import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import { Hub } from "./hub";
import { createHttp } from "./http";

const port = Number(process.env.PHONEBOX_PORT || 8741);
const dir = process.env.PHONEBOX_HOME || path.join(os.homedir(), ".phonebox-iphone");
const hub = new Hub({ dir, port });
const httpd = createHttp(hub);
hub.onChange = () => httpd.broadcast();

let actual = port;
try {
  actual = await httpd.listen(port, "0.0.0.0");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
    console.error(`\n  Port ${port} is already in use. Phonebox may already be running.`);
    console.error(`  Open http://127.0.0.1:${port} to check, or start on another port: PHONEBOX_PORT=8742 npm start\n`);
    process.exit(1);
  }
  throw error;
}
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "port"), String(actual));
hub.rotatePairing();
const pairing = hub.pairingView();
const qr = await QRCode.toString(pairing.url, { type: "terminal", small: true });

console.log("");
console.log("  Phonebox · agent dashboard");
console.log("  --------------------------");
const line = (label: string, value: string) => console.log(`  ${label.padEnd(22)}${value}`);
line("On this computer:", `http://127.0.0.1:${actual}`);
for (const route of pairing.routes) line(route.kind === "tailscale" ? "Anywhere (Tailscale):" : "Home Wi-Fi:", route.origin);
line("Pairing code:", pairing.code);
line("Check code:", pairing.check);
console.log("");
console.log(qr);
console.log("  Scan with your phone's camera, tap Pair, then Share → Add to Home Screen.");
console.log("  The code expires in 5 minutes. Open the computer page for a new one.");
console.log(`  Press Ctrl+C to stop. Data stays in ${dir}`);
console.log("");

setInterval(() => {
  hub.tick();
  httpd.broadcast();
}, 1000);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void httpd.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
