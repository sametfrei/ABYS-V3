import type { PGlite } from "@electric-sql/pglite";

/**
 * PostgreSQL satır düzeyi güvenliği: org_id taşıyan HER tabloya aynı kurum
 * politikası uygulanır. Uygulama sorgularındaki org_id filtresine ek ikinci
 * kattır. Idempotent'tir ve her migration turundan sonra çalışır; böylece
 * sonradan eklenen tablolar da kendiliğinden kapsanır.
 *
 * Ayar hiç yapılmamış bağlantı (current_setting NULL) hiçbir satır görmez.
 * FORCE, tablo sahibi olan uygulama kullanıcısını da politikaya tabi tutar.
 */
const APPLY_SQL = `
DO $abys$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.oid, n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
     WHERE c.relkind IN ('r', 'p') AND n.nspname = current_schema()
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = t.oid AND p.polname = 'abys_org_isolation') THEN
      EXECUTE format(
        'CREATE POLICY abys_org_isolation ON %I.%I USING (current_setting(''abys.org_scope'', true) = ''*'' OR org_id = current_setting(''abys.org_scope'', true)) WITH CHECK (current_setting(''abys.org_scope'', true) = ''*'' OR org_id = current_setting(''abys.org_scope'', true))',
        t.nspname, t.relname);
    END IF;
    IF NOT t.relrowsecurity THEN
      EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.nspname, t.relname);
    END IF;
    IF NOT t.relforcerowsecurity THEN
      EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', t.nspname, t.relname);
    END IF;
  END LOOP;
END
$abys$;
`;

export class RowSecurityBypassError extends Error {
  constructor() {
    super(
      "PostgreSQL kullanıcısı satır güvenliğini atlıyor (SUPERUSER veya BYPASSRLS); kurum ayrımı veritabanında uygulanamaz. " +
        "ABYS için bu yetkileri olmayan ayrı bir veritabanı kullanıcısı oluşturun (docs/DEPLOYMENT.md §2)."
    );
    this.name = "RowSecurityBypassError";
  }
}

/** Bağlanan rol RLS'yi atlayabiliyorsa üretimde durur, geliştirmede uyarır. */
export async function assertRoleObeysRowSecurity(
  db: Pick<PGlite, "query">,
  env: Record<string, string | undefined> = process.env
): Promise<void> {
  const role = await db.query<{ bypass: boolean }>(
    "SELECT (rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname = current_user"
  );
  if (!role.rows[0]?.bypass) return;
  const error = new RowSecurityBypassError();
  if (env.NODE_ENV === "production") throw error;
  console.warn(`[db] ${error.name}: veritabanı kullanıcısı satır güvenliğini atlıyor (bkz. docs/DEPLOYMENT.md §2).`);
}

export async function applyRowSecurity(db: Pick<PGlite, "exec">): Promise<void> {
  await db.exec(APPLY_SQL);
}
