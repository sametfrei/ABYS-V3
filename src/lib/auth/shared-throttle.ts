import { createHash } from "node:crypto";
import { getDb, migrate } from "@/lib/db/client";

/**
 * Veritabanında tutulan deneme sayacı: sunucu yeniden başlasa veya birden çok
 * örnek çalışsa da sınır geçerlidir. Hak, doğrulamadan ÖNCE atomik olarak
 * düşülür; eşzamanlı istekler sınırı aşamaz. Anahtarlar (e-posta, IP) hash'lenir.
 */
const WINDOW_MINUTES = 15;

function storageKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export async function reserveAttempt(key: string, max: number): Promise<{ allowed: boolean; retryAfterSec: number }> {
  await migrate();
  const r = await getDb().query<{ count: number; retry: number }>(
    `INSERT INTO auth_throttle (key, count, reset_at)
     VALUES ($1, 1, now() + make_interval(mins => $2::int))
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN auth_throttle.reset_at <= now() THEN 1 ELSE auth_throttle.count + 1 END,
       reset_at = CASE WHEN auth_throttle.reset_at <= now() THEN EXCLUDED.reset_at ELSE auth_throttle.reset_at END
     RETURNING count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (reset_at - now()))))::int AS retry`,
    [storageKey(key), WINDOW_MINUTES]
  );
  const row = r.rows[0]!;
  // Yeni pencere açılırken eskiler silinir; tablo sınırsız büyümez.
  if (row.count === 1) await getDb().query("DELETE FROM auth_throttle WHERE reset_at < now()");
  return { allowed: row.count <= max, retryAfterSec: row.retry };
}

export async function clearAttempts(key: string): Promise<void> {
  await getDb().query("DELETE FROM auth_throttle WHERE key = $1", [storageKey(key)]);
}
