/**
 * Dış bağlam tarayıcı kabul testi için sentetik data_admin hesapları.
 *
 * YALNIZCA atılabilir test DB'si (ABYS_DB_DIR) üzerinde, TAIS demo bootstrap'tan
 * sonra çalıştırılır. CEO'nun kurumunu e-postasından bulur ve aynı kuruma iki
 * sentetik data_admin ekler: biri gözlemi içe alır, diğeri inceleme yetkisi
 * olmayan rolün Kabul/Reddet görmediğini kanıtlar. Migration çalıştırmaz,
 * onay bayrağı ayarlamaz, parola veya sır yazdırmaz.
 *
 *   ABYS_DB_DIR=/private/tmp/abys-e2e-external-.../db \
 *   SMOKE_CEO_EMAIL=... SMOKE_DATA_ADMIN_EMAIL=... SMOKE_DATA_ADMIN_PASSWORD=... \
 *   SMOKE_VIEWER_EMAIL=... SMOKE_VIEWER_PASSWORD=... \
 *   npx tsx scripts/seed-external-context-browser-smoke.ts
 */
import { randomUUID } from "node:crypto";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} ortam değişkeni gerekli.`);
    process.exit(2);
  }
  return value;
}

async function main() {
  if (!process.env.ABYS_DB_DIR) {
    console.error("ABYS_DB_DIR gerekli: bu betik yalnızca atılabilir test DB'sinde çalışır.");
    process.exit(2);
  }
  const ceoEmail = required("SMOKE_CEO_EMAIL");
  const accounts = [
    { email: required("SMOKE_DATA_ADMIN_EMAIL"), password: required("SMOKE_DATA_ADMIN_PASSWORD"), name: "Smoke Data Admin" },
  ];
  if (process.env.SMOKE_VIEWER_EMAIL) {
    accounts.push({ email: required("SMOKE_VIEWER_EMAIL"), password: required("SMOKE_VIEWER_PASSWORD"), name: "Smoke Data Admin (inceleme yetkisiz)" });
  }

  const { getDb } = await import("../src/lib/db/client");
  const { hashPassword } = await import("../src/lib/auth/core");
  const db = getDb();
  const ceo = await db.query<{ org_id: string }>("SELECT org_id FROM users WHERE email = $1", [ceoEmail]);
  if (ceo.rows.length !== 1) {
    console.error("CEO hesabı bulunamadı; önce demo bootstrap çalıştırılmalı.");
    process.exit(1);
  }
  const orgId = ceo.rows[0].org_id;
  for (const account of accounts) {
    await db.query(
      `INSERT INTO users (id, org_id, email, display_name, role, password_hash)
       VALUES ($1, $2, $3, $4, 'data_admin', $5)
       ON CONFLICT (email) DO NOTHING`,
      [randomUUID(), orgId, account.email, account.name, hashPassword(account.password)]
    );
  }
  console.log(`Sentetik data_admin hesapları hazır: ${accounts.length} (CEO ile aynı kurum).`);

  // Demo bootstrap vakaları karara bağlanmış gelir; karar paneli yalnızca açık vakada açılır.
  // Mevcut bir demo vakasının yapısı yeni kimlik ve "(smoke)" başlık ekiyle açık vaka olarak kopyalanır.
  const open = await db.query<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM decision_cases WHERE org_id = $1 AND status = 'open'",
    [orgId]
  );
  if (open.rows[0].n === 0) {
    const caseId = `smoke-case-${randomUUID()}`;
    const inserted = await db.query(
      `INSERT INTO decision_cases (id, org_id, sector_id, category_id, severity, status, title, confidence, payload)
       SELECT $1, org_id, sector_id, category_id, severity, 'open', title || ' (smoke)', confidence,
              payload || jsonb_build_object('id', $1::text, 'title', (payload->>'title') || ' (smoke)')
         FROM decision_cases WHERE org_id = $2 ORDER BY created_at ASC LIMIT 1`,
      [caseId, orgId]
    );
    console.log(`Sentetik açık karar vakası: ${inserted.affectedRows ?? 1} (atılabilir DB).`);
  } else {
    console.log(`Açık karar vakası zaten var: ${open.rows[0].n}.`);
  }
  await db.close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
