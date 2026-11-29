import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const LABEL = "com.phonebox.iphone";

export function projectRoot(moduleUrl = import.meta.url) {
  return path.resolve(path.dirname(fileURLToPath(moduleUrl)), "..");
}

export function xmlEscape(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function renderLaunchAgent({ root, nodeBin, tsxCli, entry, logFile }) {
  const text = xmlEscape;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>WorkingDirectory</key><string>${text(root)}</string>
  <key>ProgramArguments</key>
  <array><string>${text(nodeBin)}</string><string>${text(tsxCli)}</string><string>${text(entry)}</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${text(logFile)}</string>
  <key>StandardErrorPath</key><string>${text(logFile)}</string>
</dict></plist>
`;
}

export function startLaunchAgent(plistPath, { spawn = spawnSync, uid = process.getuid?.() } = {}) {
  const domain = `gui/${uid}`;
  const target = `${domain}/${LABEL}`;
  spawn("launchctl", ["bootout", target]);
  spawn("launchctl", ["bootstrap", domain, plistPath]);
  return spawn("launchctl", ["kickstart", "-k", target]);
}

function installDarwin(root) {
  const dir = path.join(os.homedir(), "Library", "LaunchAgents");
  const plistPath = path.join(dir, `${LABEL}.plist`);
  const logFile = path.join(os.homedir(), ".phonebox-iphone", "host.log");
  if (process.argv[2] === "remove") {
    spawnSync("launchctl", ["bootout", `gui/${process.getuid()}/${LABEL}`], { stdio: "inherit" });
    fs.rmSync(plistPath, { force: true });
    console.log("Removed the login item.");
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const plist = renderLaunchAgent({
    root,
    nodeBin: process.execPath,
    tsxCli: path.join(root, "node_modules", "tsx", "dist", "cli.mjs"),
    entry: path.join(root, "server", "index.ts"),
    logFile,
  });
  fs.writeFileSync(plistPath, plist);
  const started = startLaunchAgent(plistPath);
  if (started.status !== 0) {
    const detail = `${started.stderr || ""}`.trim();
    console.log(detail || "Could not start the login item.");
    console.log(plistPath);
    process.exit(started.status || 1);
  }
  console.log("Phonebox is running, and it will start again when you log in.");
  console.log("Open http://127.0.0.1:8741 for the QR code.");
}

function installLinux(root) {
  const dir = path.join(os.homedir(), ".config", "systemd", "user");
  const unit = path.join(dir, "phonebox-iphone.service");
  if (process.argv[2] === "remove") {
    spawnSync("systemctl", ["--user", "disable", "--now", "phonebox-iphone.service"], { stdio: "inherit" });
    fs.rmSync(unit, { force: true });
    console.log("Removed the user service.");
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const entry = path.join(root, "server", "index.ts");
  fs.writeFileSync(unit, `[Unit]
Description=Phonebox agent dashboard
[Service]
WorkingDirectory=${root}
ExecStart=${quote(process.execPath)} ${quote(tsxCli)} ${quote(entry)}
Restart=on-failure
[Install]
WantedBy=default.target
`);
  spawnSync("systemctl", ["--user", "daemon-reload"]);
  const started = spawnSync("systemctl", ["--user", "enable", "--now", "phonebox-iphone.service"], { stdio: "inherit" });
  if (started.status !== 0) process.exit(started.status || 1);
  console.log("Phonebox is running, and it will start again when you log in.");
}

function main() {
  const root = projectRoot();
  if (process.platform === "darwin") installDarwin(root);
  else if (process.platform === "linux") installLinux(root);
  else {
    console.log("On Windows, create a shortcut to `npm start` in the Startup folder:");
    console.log(path.join(os.homedir(), "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", "Startup"));
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
