import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { PostgresDatabaseAdapter } from "./postgres-adapter";
import { MIGRATIONS } from "./migrations";
import { currentOrgScope, runAsSystem } from "./org-scope";
import { applyRowSecurity, assertRoleObeysRowSecurity } from "./row-security";

/**
 * ABYS kalıcılık katmanı — gömülü PostgreSQL (PGlite).
 *
 * Karar (DECISION_LOG 2026-07-17): sistem servisi kurmadan gerçek Postgres
 * SQL'i ile başla. PGlite dosya tabanlı kalıcıdır (.data/abys-db); sunucu
 * PostgreSQL'e geçiş yalnızca bu istemcinin değişmesini gerektirir — şema,
 * migration'lar ve repository SQL'i aynen taşınır.
 *
 * Tüm iş varlıkları org_id taşır; sorgular repository katmanında org-farkındalıklı
 * yazılır (tenant kimliği asla yalnızca frontend'den gelmez).
 */

type EnvLike = Record<string, string | undefined>;

/** Ana (kalıcı) PGlite dizini. Test/ajan modunda bu yol asla açılmaz. */
export const PRIMARY_DB_DIR = ".data/abys-db";

/**
 * Yolu karşılaştırılabilir biçime getirir: var olan en yakın üst dizin gerçek yoluna
 * (symlink ve büyük/küçük harf dahil, realpath.native) çözülür, kalan kısım eklenir.
 */
function canonicalDir(dir: string): string {
  let current = path.resolve(/*turbopackIgnore: true*/ dir);
  const rest: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  let base = current;
  try {
    base = realpathSync.native(/*turbopackIgnore: true*/ current);
  } catch {
    // erişilemeyen yol: çözümlenmemiş haliyle karşılaştırılır
  }
  const joined = path.join(base, ...rest);
  // macOS/Windows varsayılan dosya sistemleri büyük/küçük harf duyarsızdır.
  return process.platform === "darwin" || process.platform === "win32" ? joined.toLowerCase() : joined;
}

function sameDirectory(a: string, b: string): boolean {
  try {
    if (existsSync(a) && existsSync(b)) {
      const sa = statSync(a);
      const sb = statSync(b);
      if (sa.dev === sb.dev && sa.ino === sb.ino) return true;
    }
  } catch {
    // stat başarısızsa yol karşılaştırmasına düşülür
  }
  return canonicalDir(a) === canonicalDir(b);
}

/** Test koşucusu veya otomasyon ajanı altında mı çalışıyoruz? */
export function isIsolatedRuntime(env: EnvLike = process.env): boolean {
  return Boolean(env.VITEST) || env.NODE_ENV === "test" || env.ABYS_AGENT_MODE === "1";
}

/**
 * PGlite dizinini çözer. Test/ajan modunda ana veritabanına (.data/abys-db)
 * işaret eden her yol — açık ayar, göreli yol veya symlink — reddedilir; böylece
 * testler ve ajanlar ana kurumsal veriye asla yazamaz.
 */
export function resolveDbDir(env: EnvLike = process.env, cwd: string = process.cwd()): string {
  const configured = env.ABYS_DB_DIR?.trim() || PRIMARY_DB_DIR;
  if (isIsolatedRuntime(env)) {
    if (sameDirectory(path.resolve(cwd, configured), path.resolve(cwd, PRIMARY_DB_DIR))) {
      throw new Error(
        "Ana veritabanı (.data/abys-db) test/ajan modunda açılamaz. " +
          "ABYS_DB_DIR ile geçici, ayrı bir dizin verin."
      );
    }
  }
  return configured;
}

export type MigrationMode = "auto" | "startup" | "manual";

/**
 * auto    — (varsayılan, geriye uyumlu) ilk istek migration'ları uygular.
 * startup — migration'lar yalnızca sunucu açılışında (instrumentation) uygulanır;
 *           istek yolu şemayı salt okunur doğrular.
 * manual  — migration'lar yalnızca açık `npm run db:migrate` ile uygulanır.
 * Çalışan bir süreç yeni kod yükleyip istek sırasında migration koşturamaz
 * (startup/manual), sağlık ucu ise hiçbir modda migration çalıştırmaz.
 */
export function migrationMode(env: EnvLike = process.env): MigrationMode {
  const raw = env.ABYS_MIGRATION_MODE?.trim().toLowerCase();
  return raw === "startup" || raw === "manual" ? raw : "auto";
}

export class SchemaNotReadyError extends Error {
  constructor(public readonly missingMigrationIds: number[]) {
    super(
      `Veritabanı şeması hazır değil; uygulanmamış migration: ${missingMigrationIds.join(", ")}. ` +
        "Migration'lar istek sırasında uygulanmaz (ABYS_MIGRATION_MODE); `npm run db:migrate` çalıştırılmalı."
    );
    this.name = "SchemaNotReadyError";
  }
}

export interface SchemaStatus {
  /** Uygulanmış en yüksek migration id'si (0: hiç yok). */
  version: number;
  /** Koddaki en yüksek migration id'si. */
  expectedVersion: number;
  appliedIds: number[];
  /** Onay gerektirmeyen ama uygulanmamış migration'lar. */
  missingMigrationIds: number[];
  /** Açık onay bekleyen migration'lar (ör. 18). */
  pendingApprovals: PendingMigrationApproval[];
}

/** Şema durumunu YALNIZCA okuyarak çıkarır; tablo oluşturmaz, yazmaz. */
export async function inspectSchema(): Promise<SchemaStatus> {
  const db = getDb();
  const exists = await db.query<{ present: string | null }>(
    "SELECT to_regclass('public._migrations')::text AS present"
  );
  const appliedIds = exists.rows[0]?.present
    ? (await db.query<{ id: number }>("SELECT id FROM _migrations ORDER BY id")).rows.map((r) => Number(r.id))
    : [];
  const applied = new Set(appliedIds);
  return {
    version: appliedIds.length ? Math.max(...appliedIds) : 0,
    expectedVersion: Math.max(...MIGRATIONS.map((m) => m.id)),
    appliedIds,
    missingMigrationIds: MIGRATIONS.filter((m) => !m.approvalEnv && !applied.has(m.id)).map((m) => m.id),
    pendingApprovals: MIGRATIONS.filter((m) => m.approvalEnv && !applied.has(m.id)).map(
      ({ id, name, approvalEnv }) => ({ id, name, approvalEnv: approvalEnv as string })
    ),
  };
}

declare global {
  // Next.js dev'de modül yeniden yüklenir; bağlantı global'de saklanır.
  var __abysDb: PGlite | undefined;
  var __abysDbReady: Promise<void> | undefined;
  // Dev'de HMR yeni migration ekleyebilir; uygulanan sayı takip edilir ki
  // önbelleklenmiş "hazır" sözü yeni migration'ları atlamasın.
  var __abysDbMigratedCount: number | undefined;
  var __abysDbPendingMigrations: PendingMigrationApproval[] | undefined;
}

export interface PendingMigrationApproval {
  id: number;
  name: string;
  approvalEnv: string;
}

function positiveInteger(value: string | undefined, fallback: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

/**
 * PGlite önbellek boyutu (ör. "32MB"). Varsayılan ~160 MB'tır; masaüstünde 32 MB
 * aynı sorgu hızında ~150 MB daha az bellek kullanır (4 GB'lık ERP bilgisayarları).
 * Geçersiz değer yok sayılır.
 */
export function pgliteSharedBuffers(env: EnvLike = process.env): string | null {
  const raw = env.ABYS_DB_SHARED_BUFFERS?.trim();
  if (!raw || !/^\d{1,4}MB$/.test(raw)) return null;
  const mb = Number(raw.slice(0, -2));
  return mb >= 8 && mb <= 1024 ? raw : null;
}

export function getDb(): PGlite {
  if (!globalThis.__abysDb) {
    const backend = process.env.ABYS_DB_BACKEND?.trim().toLowerCase();
    const connectionString = process.env.ABYS_DATABASE_URL || process.env.DATABASE_URL;
    if (backend === "postgres" || (!backend && connectionString)) {
      if (!connectionString) throw new Error("ABYS_DB_BACKEND=postgres requires ABYS_DATABASE_URL or DATABASE_URL.");
      // P0.2: test/ajan modunda ortamdan sızan bir DATABASE_URL canlı Postgres'e bağlanamaz.
      if (isIsolatedRuntime() && process.env.ABYS_ALLOW_TEST_POSTGRES !== "1") {
        throw new Error("Test/ajan modunda Postgres bağlantısı reddedildi; bilinçli test için ABYS_ALLOW_TEST_POSTGRES=1.");
      }
      const ssl = process.env.PGSSLMODE === "require"
        ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== "false" }
        : undefined;
      const pool = new Pool({
        connectionString,
        max: Math.max(2, positiveInteger(process.env.ABYS_DB_POOL_MAX, 10, 50)),
        connectionTimeoutMillis: positiveInteger(process.env.ABYS_DB_CONNECT_TIMEOUT_MS, 5_000, 60_000),
        idleTimeoutMillis: positiveInteger(process.env.ABYS_DB_IDLE_TIMEOUT_MS, 30_000, 300_000),
        ...(ssl ? { ssl } : {}),
        application_name: "abys-app",
      });
      globalThis.__abysDb = new PostgresDatabaseAdapter(pool, currentOrgScope) as unknown as PGlite;
    } else {
      const sharedBuffers = pgliteSharedBuffers();
      globalThis.__abysDb = sharedBuffers
        ? new PGlite({
            dataDir: resolveDbDir(),
            startParams: [...PGlite.defaultStartParams, "-c", `shared_buffers=${sharedBuffers}`],
          })
        : new PGlite(resolveDbDir());
    }
  }
  return globalThis.__abysDb;
}

/** Onay gerektiren migration'ların çalışma anında sessizce uygulanmasını engeller. */
export function migrationApprovalError(
  migration: { id: number; name: string; approvalEnv?: string },
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (!migration.approvalEnv) return null;
  if (env[migration.approvalEnv] === "true") return null;
  return (
    `Migration ${migration.id} (${migration.name}) açık onay gerektiriyor. ` +
    `Uygulamak için ${migration.approvalEnv}=true ayarlanmalı; açık onay olmadan uygulanmadı.`
  );
}

export function getPendingMigrationApprovals(): PendingMigrationApproval[] {
  return [...(globalThis.__abysDbPendingMigrations ?? [])];
}

/**
 * Her API route'u await migrate() ile başlar. "auto" modda migration'ları bir kez
 * uygular (geriye uyumlu). "startup"/"manual" modda istek yolunda hiçbir şey
 * yazmaz: şemayı salt okunur doğrular, eksik migration varsa SchemaNotReadyError.
 */
export async function migrate(): Promise<void> {
  if (migrationMode() !== "auto") return ensureSchemaReady();
  return applyMigrations();
}

/** Salt okunur şema doğrulaması; başarılı sonuç süreç boyunca önbelleklenir. */
export async function ensureSchemaReady(): Promise<void> {
  if (globalThis.__abysDbReady && globalThis.__abysDbMigratedCount === MIGRATIONS.length) {
    return globalThis.__abysDbReady;
  }
  const status = await inspectSchema();
  if (status.missingMigrationIds.length > 0) throw new SchemaNotReadyError(status.missingMigrationIds);
  const db = getDb();
  if (db instanceof PostgresDatabaseAdapter) await assertRoleObeysRowSecurity(db);
  globalThis.__abysDbPendingMigrations = status.pendingApprovals;
  globalThis.__abysDbReady = Promise.resolve();
  globalThis.__abysDbMigratedCount = MIGRATIONS.length;
}

/** Migration'ları açıkça uygular (auto mod, sunucu açılışı veya db:migrate). */
export async function applyMigrations(): Promise<void> {
  // Statik import: dinamik import her istekte yeni bir modül çözümleme
  // promise'i üretiyordu; sıcak geliştirmede bu zincir birikim yapabiliyor.
  if (!globalThis.__abysDbReady || globalThis.__abysDbMigratedCount !== MIGRATIONS.length) {
    const ready = runAsSystem(runMigrations);
    globalThis.__abysDbReady = ready;
    globalThis.__abysDbMigratedCount = MIGRATIONS.length;
    try {
      await ready;
    } catch (err) {
      // Başarısız promise global'de kalırsa sistem bir daha denenemez.
      // Yalnızca bu denemeye ait promise'i temizle (eşzamanlı yeni denemeyi ezme).
      if (globalThis.__abysDbReady === ready) {
        globalThis.__abysDbReady = undefined;
        globalThis.__abysDbMigratedCount = -1;
      }
      throw err;
    }
  }
  return globalThis.__abysDbReady;
}

async function runMigrations(): Promise<void> {
  const db = getDb();
  const run = async () => {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id      INTEGER PRIMARY KEY,
      name    TEXT NOT NULL,
      applied TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  const done = await db.query<{ id: number }>("SELECT id FROM _migrations");
  const doneIds = new Set(done.rows.map((r) => r.id));
  const pending: PendingMigrationApproval[] = [];
  for (const m of MIGRATIONS) {
    if (doneIds.has(m.id)) continue;
    const approvalError = migrationApprovalError(m);
    if (approvalError && m.approvalEnv) {
      pending.push({ id: m.id, name: m.name, approvalEnv: m.approvalEnv });
      console.warn(approvalError);
      continue;
    }
    try {
      await db.transaction(async (tx) => {
        await tx.exec(m.sql);
        await tx.query("INSERT INTO _migrations (id, name) VALUES ($1, $2)", [m.id, m.name]);
      });
    } catch (err) {
      throw new Error(`Migration ${m.id} (${m.name}) başarısız: ${err instanceof Error ? err.message : err}`);
    }
  }
  globalThis.__abysDbPendingMigrations = pending;
  // Yalnızca sunucu PostgreSQL'i: gömülü PGlite tek kurumlu ve superuser'dır, politika uygulanmaz.
  if (db instanceof PostgresDatabaseAdapter) {
    await assertRoleObeysRowSecurity(db);
    await applyRowSecurity(db);
  }
  };
  const lockableDb = db as PGlite & { withMigrationLock?: <T>(callback: () => Promise<T>) => Promise<T> };
  if (lockableDb.withMigrationLock) await lockableDb.withMigrationLock(run);
  else await run();
}
