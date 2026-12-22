/**
 * HSTS: tarayıcı siteyi bir yıl boyunca yalnızca HTTPS ile açar. Yalnızca
 * genel adresi https olan kurulumda gönderilir; masaüstü (loopback HTTP) ve
 * yerel çalıştırma etkilenmez. Alt alan adları bilerek kapsanmaz.
 */
export function strictTransportSecurity(env: Record<string, string | undefined> = process.env): string | null {
  const publicHttps = (env.ABYS_TRUSTED_ORIGINS ?? "")
    .split(",")
    .some((origin) => /^https:\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\])/i.test(origin.trim()));
  return publicHttps ? "max-age=31536000" : null;
}
