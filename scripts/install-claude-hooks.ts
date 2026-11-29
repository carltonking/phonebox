import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hookCommand, mergeClaudeSettings, previousStatusCommand, removePhoneboxHooks } from "../shared/claude";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const settingsPath = path.join(os.homedir(), ".claude", "settings.json");
const backupPath = `${settingsPath}.phonebox-backup`;
const prevPath = path.join(os.homedir(), ".phonebox-iphone", "statusline.prev");
const removing = process.argv.includes("--remove");
const nodeBin = process.execPath;
const hook = hookCommand(nodeBin, path.join(root, "scripts", "claude-hook.mjs"));
const status = hookCommand(nodeBin, path.join(root, "scripts", "claude-statusline.mjs"));

fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
fs.mkdirSync(path.dirname(prevPath), { recursive: true });
const current = readSettings(settingsPath);

if (removing) {
  const previous = fs.existsSync(prevPath) ? fs.readFileSync(prevPath, "utf8").trim() : null;
  const next = removePhoneboxHooks(current, previous);
  writeIfChanged(current, next);
  fs.rmSync(prevPath, { force: true });
  console.log("Removed Phonebox hooks from ~/.claude/settings.json. Other hooks were left in place.");
  process.exit(0);
}

const previous = previousStatusCommand(current, status);
if (previous) fs.writeFileSync(prevPath, previous);
const wait = Number(process.env.PHONEBOX_WAIT_SECONDS) || undefined;
const next = mergeClaudeSettings(current, hook, status, wait);
if (JSON.stringify(current) === JSON.stringify(next)) {
  console.log("Claude Code hooks already include Phonebox.");
  process.exit(0);
}
writeIfChanged(current, next);
console.log("Claude Code hooks updated. A backup is at ~/.claude/settings.json.phonebox-backup");
console.log("Phonebox decides a permission only when you answer on your phone. Otherwise it stays silent so your other hooks, including an existing PermissionRequest hook, can decide.");

function readSettings(file: string): Record<string, unknown> {
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch (error) {
    console.error(`Could not read ${file}. It was not changed.`);
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

function writeIfChanged(before: Record<string, unknown>, after: Record<string, unknown>) {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (fs.existsSync(settingsPath) && !fs.existsSync(backupPath)) fs.copyFileSync(settingsPath, backupPath);
  fs.writeFileSync(settingsPath, `${JSON.stringify(after, null, 2)}\n`);
}
