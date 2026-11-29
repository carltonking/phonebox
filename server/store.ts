import fs from "node:fs";
import path from "node:path";

export type TokenRecord = { hash: string; name: string; created: number };

/** Paired-phone tokens, stored as hashes in ~/.phonebox-iphone/tokens.json. */
export class Store {
  tokens: TokenRecord[];

  constructor(readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.tokens = readJson<TokenRecord[]>(path.join(dir, "tokens.json"), []);
  }

  save() {
    const target = path.join(this.dir, "tokens.json");
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.tokens, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, target);
  }
}

function readJson<T>(file: string, fallback: T): T {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(fallback) && !Array.isArray(parsed) ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}
