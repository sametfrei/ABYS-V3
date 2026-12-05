import { BlockList, isIPv4, isIPv6 } from "net";

/**
 * SSRF koruması — dışarıya yapılan istekler için ortak doğrulama.
 * Yalnızca http/https kabul edilir; localhost, iç ağlar, link-local ve bulut
 * metadata adresleri reddedilir. DNS çözümü çağıran tarafından enjekte
 * edilebilir (test edilebilirlik); üretimde `dns.lookup` kullanılır.
 */

/**
 * Engellenen adres aralıkları (P0.4). IANA özel amaçlı kayıtları esas alınır:
 * loopback, özel ağlar, CGNAT, link-local/bulut metadata, benchmark, belgeleme,
 * multicast, ayrılmış; IPv6'da unspecified, ULA, link/site-local, multicast,
 * NAT64/6to4/Teredo gibi IPv4 gömen aralıklar. IPv4-mapped (`::ffff:a.b.c.d`,
 * `::ffff:7f00:1`) ve NAT64 adresleri gömülü IPv4 üzerinden de kontrol edilir.
 */
const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  BLOCKED.addSubnet(network, prefix, "ipv6");
}

/** IPv6 adresini 8 adet 16-bit gruba açar (gömülü noktalı IPv4 dahil). */
function ipv6Groups(ip: string): number[] | null {
  let text = ip;
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    if (!isIPv4(dotted[1])) return null;
    const [a, b, c, d] = dotted[1].split(".").map(Number);
    text = text.slice(0, -dotted[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array(Math.max(fill, 0)).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

function embeddedIPv4(groups: number[]): string | null {
  const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
  const zeros = (n: number) => groups.slice(0, n).every((g) => g === 0);
  if (zeros(5) && groups[5] === 0xffff) return v4(groups[6], groups[7]); // ::ffff:a.b.c.d
  if (zeros(6)) return v4(groups[6], groups[7]); // eski IPv4-uyumlu ::a.b.c.d
  if (groups[0] === 0x64 && groups[1] === 0xff9b) return v4(groups[6], groups[7]); // NAT64
  return null;
}

export function isBlockedIp(ip: string): boolean {
  const address = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (isIPv4(address)) return BLOCKED.check(address, "ipv4");
  if (!isIPv6(address)) return true; // ayrıştırılamayan adres: kapalı kal
  const groups = ipv6Groups(address.toLowerCase());
  if (!groups) return true;
  const mapped = embeddedIPv4(groups);
  if (mapped && BLOCKED.check(mapped, "ipv4")) return true;
  return BLOCKED.check(address, "ipv6");
}

export class SsrfError extends Error {
  constructor(message = "İç ağ hedeflerine erişim reddedildi (SSRF koruması).") {
    super(message);
    this.name = "SsrfError";
  }
}

/**
 * URL'yi doğrular ve çözümlenmiş public IP listedesini döner.
 * Çözümleme başarısızsa veya herhangi bir adres iç ağdaysa hata atar.
 */
export async function validateOutboundUrl(
  raw: string,
  resolveHost: (hostname: string) => Promise<string[]>
): Promise<{ url: URL; addresses: string[] }> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new SsrfError("Geçersiz URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SsrfError("Yalnızca http/https şemasına izin verilir.");
  }
  if (url.username || url.password) {
    throw new SsrfError("URL içinde kimlik bilgisi kabul edilmez.");
  }
  if (url.hostname.toLowerCase() === "localhost") {
    throw new SsrfError();
  }
  // IP literal doğrudan verilmişse DNS'e gitmeden kontrol et.
  if (isIPv4(url.hostname) || url.hostname.includes(":")) {
    if (isBlockedIp(url.hostname.replace(/^\[|\]$/g, ""))) throw new SsrfError();
  }

  let addresses: string[];
  try {
    addresses = await resolveHost(url.hostname);
  } catch {
    throw new SsrfError("Ana bilgisayar adı çözümlenemedi.");
  }
  if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a))) {
    throw new SsrfError();
  }
  return { url, addresses };
}
