import { describe, expect, it } from "vitest";
import { isBlockedIp, validateOutboundUrl } from "../src/lib/net/ssrf";

describe("P0.4 — SSRF adres aralıkları", () => {
  it.each([
    "127.0.0.1", "0.0.0.0", "10.1.2.3", "100.64.0.1", "100.127.255.254", "169.254.169.254",
    "172.16.0.1", "172.31.255.255", "192.0.0.8", "192.0.2.1", "192.168.1.1", "198.18.0.1",
    "198.19.255.255", "198.51.100.7", "203.0.113.9", "224.0.0.1", "239.255.255.250", "240.0.0.1",
    "255.255.255.255",
  ])("IPv4 %s engellenir", (ip) => expect(isBlockedIp(ip)).toBe(true));

  it.each([
    "::", "::1", "[::1]", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::ffff:10.0.0.1",
    "0:0:0:0:0:ffff:7f00:0001", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "fc00::1", "fd12:3456::1",
    "fe80::1", "fe80::1%en0", "febf::1", "fec0::1", "ff02::1", "2001:db8::1", "2002:7f00:1::1",
    "2001:0:4136:e378::1", "100::1",
  ])("IPv6 %s engellenir", (ip) => expect(isBlockedIp(ip)).toBe(true));

  it.each(["8.8.8.8", "1.1.1.1", "100.128.0.1", "198.20.0.1", "2606:4700:4700::1111", "2a00:1450:4001::200e"])(
    "public %s izinlidir",
    (ip) => expect(isBlockedIp(ip)).toBe(false)
  );

  it("ayrıştırılamayan adres kapalı kalır", () => {
    expect(isBlockedIp("not-an-ip")).toBe(true);
    expect(isBlockedIp("1:2:3")).toBe(true);
  });

  it("DNS'in iç adrese çözdüğü host reddedilir (AAAA loopback dahil)", async () => {
    await expect(validateOutboundUrl("https://evil.example/", async () => ["::ffff:7f00:1"])).rejects.toThrow();
    await expect(validateOutboundUrl("https://evil.example/", async () => ["93.184.216.34", "100.64.0.5"])).rejects.toThrow();
    await expect(validateOutboundUrl("https://[::]/", async () => ["::"])).rejects.toThrow();
    await expect(validateOutboundUrl("https://ok.example/", async () => ["93.184.216.34"])).resolves.toMatchObject({
      addresses: ["93.184.216.34"],
    });
  });
});
