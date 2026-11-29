import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const PAIR_TTL_MS = 5 * 60 * 1000;
export const PAIR_MAX_FAILURES = 10;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type PairingChallenge = {
  code: string;
  check: string;
  expiresAt: number;
  failures: number;
};

export function mintCode(bytes = randomBytes(8)): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function checkCode(code: string): string {
  const hex = createHash("sha256").update(code).digest("hex").slice(0, 8).toUpperCase();
  return `${hex.slice(0, 4)} ${hex.slice(4)}`;
}

export function startPairing(now: number): PairingChallenge {
  const code = mintCode();
  return { code, check: checkCode(code), expiresAt: now + PAIR_TTL_MS, failures: 0 };
}

export function claimPairing(
  current: PairingChallenge | null,
  offered: string,
  now: number,
): { ok: true; next: null } | { ok: false; next: PairingChallenge | null; reason: "none" | "expired" | "mismatch" | "locked" } {
  if (!current) return { ok: false, next: null, reason: "none" };
  if (now > current.expiresAt) return { ok: false, next: null, reason: "expired" };
  const a = Buffer.from(offered.trim().toUpperCase());
  const b = Buffer.from(current.code);
  const same = a.length === b.length && timingSafeEqual(a, b);
  if (!same) {
    const failures = current.failures + 1;
    if (failures >= PAIR_MAX_FAILURES) return { ok: false, next: null, reason: "locked" };
    return { ok: false, next: { ...current, failures }, reason: "mismatch" };
  }
  return { ok: true, next: null };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function pairLink(origin: string, code: string, host: string): string {
  const hash = new URLSearchParams({ c: code, n: host, k: checkCode(code) });
  return `${origin.replace(/\/$/, "")}/#${hash.toString()}`;
}
