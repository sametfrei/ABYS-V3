import { getDb } from "@/lib/db/client";

/**
 * Kurum + kapsam bazlı serileştirme kilidi (şema değişikliği yok).
 *
 *  1. İşlem içi: (orgId, scope) başına promise zinciri (PGlite tek süreç için yeterli).
 *  2. Gerçek PostgreSQL'de ek olarak, ayrılmış bir bağlantıdaki işlemde
 *     pg_advisory_xact_lock(hashtext(scope:orgId)) tutulur; böylece birden çok
 *     süreç/replica aynı kritik bölgeye girmez. Kilit işlem bitince (COMMIT/ROLLBACK
 *     ya da bağlantı kopması) kendiliğinden düşer.
 * PGlite tek bağlantılı olduğundan orada transaction açmak iç sorguları kilitler;
 * bu yüzden PGlite'ta yalnızca işlem içi mutex kullanılır.
 * Farklı kurumlar/kapsamlar birbirini bloklamaz. fn içinde aynı (org, scope) için
 * yeniden kilit alınmamalıdır (kendi kendini kilitler).
 */

const tails = new Map<string, Promise<void>>();

function isPostgresBackend(db: object): boolean {
  return typeof (db as { withMigrationLock?: unknown }).withMigrationLock === "function";
}

// Kilit tutan bağlantılar havuzu tüketip iç sorguları aç bırakmasın: eşzamanlı tavan.
let pgHolders = 0;
const pgWaiters: Array<() => void> = [];
function pgHolderCap(): number {
  const max = Number(process.env.ABYS_DB_POOL_MAX);
  const pool = Number.isInteger(max) && max > 0 ? Math.min(max, 50) : 10;
  return Math.max(1, Math.floor(Math.max(2, pool) / 2));
}
async function acquirePgSlot(): Promise<void> {
  while (pgHolders >= pgHolderCap()) await new Promise<void>((resolve) => pgWaiters.push(resolve));
  pgHolders += 1;
}
function releasePgSlot(): void {
  pgHolders -= 1;
  pgWaiters.shift()?.();
}

async function withPgAdvisoryLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const db = getDb();
  if (!isPostgresBackend(db)) return fn();
  await acquirePgSlot();
  try {
    return await db.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [key]);
      return fn();
    });
  } finally {
    releasePgSlot();
  }
}

export async function withOrgLock<T>(orgId: string, scope: string, fn: () => Promise<T>): Promise<T> {
  const key = `${scope}:${orgId}`;
  const prev = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => gate);
  tails.set(key, tail);
  await prev;
  try {
    return await withPgAdvisoryLock(key, fn);
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}
