"use strict";

/**
 * Arka planda çalışma — Electron'dan bağımsız, saf yardımcılar.
 * Pencere kapanınca ABYS görev çubuğundaki simgede kalır ve ERP verisini almayı
 * sürdürür; böylece sabah açıldığında özet hazırdır.
 */

const HIDDEN_ARG = "--hidden";
const NOTIFY_FROM_HOUR = 8;
const NOTIFY_UNTIL_HOUR = 20;
const SYNC_ALERT_MS = 24 * 60 * 60 * 1000;

/**
 * Varsayılan: ERP bağlıysa açık; az bellekli bilgisayarda kullanıcı açıkça isterse.
 * ERP bağlı değilse arka planda yapılacak iş yoktur, pencere kapanınca ABYS kapanır.
 */
function staysInBackground(state, { erpConfigured, lowMemory, qa }) {
  if (qa || !erpConfigured) return false;
  if (typeof state?.runInBackground === "boolean") return state.runInBackground;
  return !lowMemory;
}

const localDay = (now) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** Günde en fazla bir bildirim; gece gösterilmez. */
function notificationDue(state, now) {
  const hour = now.getHours();
  return state?.dailyNotification !== false && hour >= NOTIFY_FROM_HOUR && hour < NOTIFY_UNTIL_HOUR && state?.lastNotificationDay !== localDay(now);
}

/**
 * Bildirim metni. Ciro, kâr ve ürün adı yazılmaz: ekran kasada müşterinin veya
 * çalışanın önünde olabilir. Söylenecek bir şey yoksa null.
 */
function notificationFor(summary, now) {
  if (!summary?.ready) return null;
  const last = Date.parse(summary.sync?.lastSuccessAt ?? "");
  if (Number.isFinite(last) && now.getTime() - last > SYNC_ALERT_MS) {
    return { title: "ERP12'den veri gelmiyor", body: "Son 24 saatte yeni veri alınamadı. ERP12 bilgisayarının açık olduğunu kontrol edin." };
  }
  if (!summary.asOf || !summary.counts) return null;
  const n = (k) => Number(summary.counts[k]) || 0;
  const parts = [
    n("below_cost") && `${n("below_cost")} ürün zararına satılıyor`,
    n("stockout") && `${n("stockout")} ürün bitmek üzere`,
    n("margin_squeeze") && `${n("margin_squeeze")} üründe zam yansımamış`,
  ].filter(Boolean);
  return { title: "Günlük özetiniz hazır", body: parts.length ? `${parts.join(", ")}. Görmek için tıklayın.` : "Dikkat isteyen ürün yok. Görmek için tıklayın." };
}

/** Tanı dosyasına giren metinden parola, anahtar, e-posta ve kullanıcı klasörü adı çıkarılır. */
function redact(text) {
  return String(text)
    .replace(/\b(password|pwd|parola|sifre|şifre|secret|token|api[_-]?key|authorization|cookie|user id|uid)\b(["']?\s*[=:]\s*)(\{[^}]*\}|"[^"]*"|'[^']*'|[^\s;,}]+)/gi, "$1$2[gizlendi]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [gizlendi]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[gizlendi]")
    .replace(/[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}/g, "[e-posta]")
    .replace(/([\\/](?:Users|home)[\\/])[^\\/\s"']+/gi, "$1[kullanıcı]");
}

/** Kullanıcının destek için gönderebileceği düz metin. Satış tutarı veya ürün içermez. */
function buildDiagnostics(sections) {
  const body = Object.entries(sections).map(([title, value]) => `== ${title}\n${typeof value === "string" ? value : JSON.stringify(value, null, 2)}`);
  return `${redact(["ABYS tanı dosyası. Parola, anahtar ve satış tutarı içermez.", ...body].join("\n\n"))}\n`;
}

module.exports = { HIDDEN_ARG, staysInBackground, localDay, notificationDue, notificationFor, redact, buildDiagnostics };
