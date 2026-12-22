import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  hashRecoveryCode,
  matchTotp,
  mfaEncryptionKey,
  openMfaSecret,
  sealMfaSecret,
  totpCode,
  totpStep,
} from "../src/lib/auth/totp";
import { isPublicDeployment, mfaRequiredForRole } from "../src/lib/auth/mfa-policy";
import { strictTransportSecurity } from "../src/lib/security/hsts";

const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const KEY = "ab".repeat(32);

describe("TOTP", () => {
  it("RFC 6238 SHA-1 test vektörleriyle aynı kodu üretir", () => {
    // RFC değerleri 8 hanelidir; 6 haneli kod son 6 hanedir.
    for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) {
      expect(totpCode(RFC_SECRET, totpStep(seconds * 1000))).toBe(code);
    }
  });

  it("±1 adımı kabul eder, daha eskisini ve bozuk biçimi reddeder", () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now)).toBeNull();
    expect(matchTotp(RFC_SECRET, "12345", now)).toBeNull();
    expect(matchTotp(RFC_SECRET, "abcdef", now)).toBeNull();
  });

  it("base32 gidiş-dönüş ve kurtarma kodu biçimi", () => {
    const bytes = Buffer.from([0, 255, 17, 3, 99, 200, 1]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
    expect(hashRecoveryCode(codes[0]!.toLowerCase().replaceAll("-", " "))).toBe(hashRecoveryCode(codes[0]!));
  });

  it("sır şifreli saklanır; başka kullanıcıya taşınamaz, yanlış anahtarla açılmaz", () => {
    const key = mfaEncryptionKey({ ABYS_MFA_ENCRYPTION_KEY: KEY })!;
    const sealed = sealMfaSecret(RFC_SECRET, "u1", key);
    expect(sealed).not.toContain(RFC_SECRET);
    expect(openMfaSecret(sealed, "u1", key)).toBe(RFC_SECRET);
    expect(() => openMfaSecret(sealed, "u2", key)).toThrow();
    expect(() => openMfaSecret(sealed, "u1", mfaEncryptionKey({ ABYS_MFA_ENCRYPTION_KEY: "cd".repeat(32) })!)).toThrow();
    expect(mfaEncryptionKey({})).toBeNull();
  });
});

describe("internete açık kurulum politikası", () => {
  const publicEnv = { ABYS_TRUSTED_ORIGINS: "https://abys.example.com", ABYS_MFA_ENCRYPTION_KEY: KEY };

  it("yönetici için iki adımlı doğrulama yalnız internete açık kurulumda kendiliğinden zorunlu", () => {
    expect(mfaRequiredForRole("owner", publicEnv)).toBe(true);
    expect(mfaRequiredForRole("sys_admin", publicEnv)).toBe(true);
    expect(mfaRequiredForRole("analyst", publicEnv)).toBe(false);
    expect(mfaRequiredForRole("owner", { ABYS_MFA_ENCRYPTION_KEY: KEY })).toBe(false);
    expect(mfaRequiredForRole("owner", { ...publicEnv, ABYS_REQUIRE_ADMIN_MFA: "0" })).toBe(false);
    expect(mfaRequiredForRole("owner", {})).toBe(false);
  });

  it("HSTS yalnız genel https adresinde gönderilir", () => {
    expect(strictTransportSecurity(publicEnv)).toMatch(/max-age=31536000/);
    expect(strictTransportSecurity({})).toBeNull();
    expect(strictTransportSecurity({ ABYS_TRUSTED_ORIGINS: "http://127.0.0.1:3100, https://localhost" })).toBeNull();
    expect(isPublicDeployment({ ABYS_TRUSTED_ORIGINS: "http://127.0.0.1:3100" })).toBe(false);
  });
});
