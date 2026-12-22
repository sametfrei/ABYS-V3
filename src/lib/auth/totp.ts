import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** RFC 6238 TOTP (SHA-1, 6 hane, 30 sn) — tüm doğrulama uygulamalarının ortak ayarı. */
const STEP_SECONDS = 30;
const DIGITS = 6;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text.toUpperCase().replace(/[\s=]/g, "")) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Geçersiz base32.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

/** 160 bit (RFC 4226 önerisi). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / STEP_SECONDS);
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  const number = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** Eşleşen zaman adımı veya null. ±1 adım (saat kayması) kabul edilir. */
export function matchTotp(secret: string, code: string, nowMs: number = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(nowMs);
  let matched: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))) matched = step;
  }
  return matched;
}

export function otpauthUri(secret: string, email: string): string {
  return `otpauth://totp/${encodeURIComponent(`ABYS:${email}`)}?secret=${secret}&issuer=ABYS&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

/** Tek kullanımlık kurtarma kodları (80 bit); veritabanında yalnızca hash'i durur. */
export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => base32Encode(randomBytes(10)).match(/.{4}/g)!.join("-"));
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z2-7]/g, "");
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(normalizeRecoveryCode(code)).digest("hex");
}

type Env = Record<string, string | undefined>;
const ENVELOPE = "enc:v1:";

/** Ayrı anahtar yoksa webhook ana anahtarından bu amaca özel bir alt anahtar türetilir. */
export function mfaEncryptionKey(env: Env = process.env): Buffer | null {
  const value = env.ABYS_MFA_ENCRYPTION_KEY?.trim() || env.ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY?.trim() || "";
  if (!/^[a-f0-9]{64}$/i.test(value)) return null;
  return createHmac("sha256", Buffer.from(value, "hex")).update("abys/mfa/v1").digest();
}

/** `userId` AAD'dir: şifreli değer başka kullanıcının satırına kopyalanamaz. */
export function sealMfaSecret(secret: string, userId: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ENVELOPE + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function openMfaSecret(sealed: string, userId: string, key: Buffer): string {
  if (!sealed.startsWith(ENVELOPE)) throw new Error("MFA kaydı biçimi geçersiz.");
  const packed = Buffer.from(sealed.slice(ENVELOPE.length), "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(userId)).setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString("utf8");
}
