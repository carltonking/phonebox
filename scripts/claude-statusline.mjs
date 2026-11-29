import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const dir = path.join(os.homedir(), ".phonebox-iphone");
const stdin = fs.readFileSync(0, "utf8");
try {
  const data = JSON.parse(stdin);
  const slim = {
    rate_limits: data.rate_limits,
    model: data.model?.display_name ? { display_name: data.model.display_name } : undefined,
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "claude-rate.json"), JSON.stringify(slim));
} catch {
  /* keep the previous reading */
}
let previous = "";
try {
  previous = fs.readFileSync(path.join(dir, "statusline.prev"), "utf8").trim();
} catch {
  previous = "";
}
if (previous) {
  const child = spawnSync("bash", ["-lc", previous], { input: stdin, encoding: "utf8" });
  process.stdout.write(child.stdout || "");
}
