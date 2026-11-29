/** True for loopback, RFC1918, link-local, Tailscale CGNAT, and local IPv6. */
export function isAllowedAddress(input: string | undefined | null): boolean {
  if (!input) return false;
  let ip = input.trim().toLowerCase();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "::1" || ip === "localhost") return true;
  if (ip.includes(":")) {
    if (ip.startsWith("fe80:")) return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
    return false;
  }
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** Tailscale hands out addresses in the CGNAT range 100.64.0.0/10. */
export function isTailscale(input: string | undefined | null): boolean {
  if (!input) return false;
  const parts = input.trim().replace(/^::ffff:/, "").split(".").map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export function isLoopback(input: string | undefined | null): boolean {
  if (!input) return false;
  const ip = input.trim().toLowerCase().replace(/^::ffff:/, "");
  return ip === "::1" || ip === "localhost" || ip.startsWith("127.");
}

export function filterLan(addresses: string[]): string[] {
  const out: string[] = [];
  for (const addr of addresses) {
    if (!isAllowedAddress(addr) || addr.startsWith("127.")) continue;
    if (!out.includes(addr)) out.push(addr);
  }
  return out;
}
