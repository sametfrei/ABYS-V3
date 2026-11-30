/**
 * Sayfa yanıtları için nonce tabanlı İçerik Güvenlik Politikası.
 *
 * - script-src: yalnızca bu isteğe özgü nonce taşıyan script'ler ve onların
 *   yüklediği script'ler ('strict-dynamic'). Enjekte edilmiş satır içi script
 *   veya başka kökenden script çalışmaz. Next.js nonce'u CSP başlığından okuyup
 *   kendi runtime script'lerine otomatik ekler (sayfalar dinamik render edilir).
 * - style-src 'unsafe-inline': React `style={...}` öznitelikleri ve grafik
 *   kütüphaneleri satır içi stil kullanır; stil enjeksiyonu script yürütmez.
 * - upgrade-insecure-requests bilinçli olarak yok: HTTP/loopback kurulumlarını
 *   bozar; HTTPS zorlaması ters proxy/HSTS katmanının işidir.
 * - Tüm dış çağrılar sunucu tarafındadır; tarayıcı yalnızca kendi kökenine bağlanır.
 */
export function buildContentSecurityPolicy(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function createNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}
