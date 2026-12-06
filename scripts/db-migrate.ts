/**
 * Açık migration aracı — istek yolu yerine bilinçli bir operatör adımı.
 *
 *   npm run db:migrate -- --status                       # salt okunur durum
 *   npm run db:migrate -- --apply --server-stopped       # migration uygular
 *
 * Kurallar:
 * - ABYS_DB_DIR (PGlite) veya ABYS_DATABASE_URL/DATABASE_URL açıkça verilmelidir;
 *   varsayılan yola sessizce düşülmez.
 * - PGlite tek süreçlidir: --apply ve --status, dizini kullanan sunucu durdurulduktan
 *   sonra çalıştırılmalıdır (--server-stopped bunu operatörün beyan etmesidir).
 * - Onay gerektiren migration'lar (ör. 18) yalnızca ilgili *_APPROVED=true ile uygulanır.
 * - Bağlantı dizesi veya sır değerleri yazdırılmaz.
 */
import { applyMigrations, getDb, inspectSchema } from "../src/lib/db/client";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const status = args.has("--status") || !apply;

function fail(message: string): never {
  console.error(`db:migrate: ${message}`);
  process.exit(2);
}

const hasPostgres = Boolean(process.env.ABYS_DATABASE_URL || process.env.DATABASE_URL);
if (!process.env.ABYS_DB_DIR && !hasPostgres) {
  fail("ABYS_DB_DIR veya ABYS_DATABASE_URL açıkça verilmeli (varsayılan yola düşülmez).");
}
if (!hasPostgres && !args.has("--server-stopped")) {
  fail("PGlite tek süreçlidir. Dizini kullanan sunucuyu durdurduğunuzu --server-stopped ile beyan edin.");
}

async function report(label: string) {
  const s = await inspectSchema();
  console.log(
    JSON.stringify({
      label,
      target: hasPostgres ? "postgres" : "pglite",
      version: s.version,
      expectedVersion: s.expectedVersion,
      missingMigrationIds: s.missingMigrationIds,
      pendingApprovals: s.pendingApprovals.map((m) => ({ id: m.id, approvalEnv: m.approvalEnv })),
    })
  );
}

// CJS çıktısında üst düzey await yoktur (tsx scripts/*.ts CJS derler): async main.
async function main() {
  try {
    await report("before");
    if (apply) {
      await applyMigrations();
      await report("after");
    } else if (status) {
      console.log("db:migrate: yalnızca durum okundu; --apply verilmedi.");
    }
  } finally {
    await getDb().close();
  }
}

main().catch((err: unknown) => {
  // Yalnız hata adı ve mesajı; bağlantı dizesi/sır yazdırılmaz.
  console.error(`db:migrate: başarısız — ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
  process.exit(1);
});
