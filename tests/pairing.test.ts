import { describe, expect, it } from "vitest";
import { checkCode, claimPairing, hashToken, pairLink, startPairing } from "../shared/pairing";
import { isAllowedAddress, isLoopback, isTailscale } from "../shared/net";

describe("pairing", () => {
  it("accepts a code once and burns it after too many misses", () => {
    const challenge = startPairing(1_000);
    expect(checkCode(challenge.code)).toMatch(/^[0-9A-F]{4} [0-9A-F]{4}$/);
    const wrong = claimPairing(challenge, "ZZZZZZZZ", 1_000);
    expect(wrong.ok).toBe(false);
    const right = claimPairing(wrong.next, challenge.code.toLowerCase(), 1_000);
    expect(right.ok).toBe(true);
    expect(claimPairing(right.next, challenge.code, 1_000).ok).toBe(false);
  });

  it("expires and locks", () => {
    const challenge = startPairing(0);
    const expired = claimPairing(challenge, challenge.code, challenge.expiresAt + 1);
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.reason).toBe("expired");
    let current = startPairing(0);
    for (let i = 0; i < 10; i++) {
      const next = claimPairing(current, "AAAAAAAA", 10);
      if (!next.ok && !next.next) {
        expect(next.reason).toBe("locked");
        return;
      }
      current = next.next!;
    }
    throw new Error("lock did not trip");
  });

  it("keeps the code in the URL fragment", () => {
    const link = pairLink("http://192.168.1.20:8741", "ABCD2345", "Mac");
    expect(link.startsWith("http://192.168.1.20:8741/#")).toBe(true);
    expect(link.includes("ABCD2345")).toBe(true);
    expect(new URL(link).search).toBe("");
  });

  it("hashes tokens", () => {
    expect(hashToken("abc")).toHaveLength(64);
    expect(hashToken("abc")).not.toBe("abc");
  });
});

describe("network guard", () => {
  it("allows LAN, loopback, and Tailscale, and rejects the public internet", () => {
    for (const ip of ["127.0.0.1", "::1", "10.1.2.3", "192.168.0.20", "172.16.4.4", "169.254.1.1", "100.64.1.2", "::ffff:192.168.1.9", "fd00::1", "fe80::1"]) {
      expect(isAllowedAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "192.169.0.1", "::ffff:8.8.8.8", "2001:db8::1"]) {
      expect(isAllowedAddress(ip), ip).toBe(false);
    }
    expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopback("192.168.1.4")).toBe(false);
    expect(isTailscale("100.114.43.92")).toBe(true);
    expect(isTailscale("100.128.0.1")).toBe(false);
    expect(isTailscale("192.168.1.4")).toBe(false);
  });
});
