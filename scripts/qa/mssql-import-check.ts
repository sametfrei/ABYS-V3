/**
 * ERP12 aktarımı eksiksiz mi? Gerçek bir SQL Server'daki ERP12 biçimli veriyi masaüstü
 * kurulumunun kullandığı kodla boş bir ABYS veritabanına aktarır ve gün gün karşılaştırır.
 *
 *  - 6.000 ürün (eski 5.000 satır sınırının üstü), günde 2.000 farklı ürün satışı
 *    (eski 4.000 satırlık turun ilerleyemediği yoğunluk);
 *  - dün ve 10 gün önce kesilmiş fişlerin iptali;
 *  - hiçbir şey değişmediğinde geçmişe satır eklenmemesi;
 *  - aktarım masaüstünün açtığı salt okunur abys_okuma girişiyle yapılır, yazma denemeleri reddedilir;
 *  - bağlantı kesilince eldeki verinin bozulmaması ve dönünce eksiğin tamamlanması;
 *  - 2062 tarihli yanlış fişin sonraki satışları durdurmaması;
 *  - brüt satış/iade ayrımı, tarih aralıklı rapor ve ERP12 ile canlı karşılaştırma;
 *  - başka işletmenin veritabanına bağlanınca hiçbir kaydın yazılmaması;
 *  - aynı adla değiştirilen veya yeniden kurulan veritabanının onaysız aktarılmaması; onaydan sonra sürmesi;
 *  - ABYS yedeğinin SHA-256 ile doğrulanıp geri yüklenmesi;
 *  - tablo haritasının yalnızca yapı içermesi; art arda turlarda belleğin büyümemesi.
 *
 * Kullanım: mssql-lock-check.ts ile aynı değişkenler. Yalnızca `abys_import_qa` veritabanına yazar.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import os from "node:os";
import path from "node:path";
import * as mssql from "mssql";

const base = process.env.ABYS_QA_MSSQL_URL;
if (!base) throw new Error("ABYS_QA_MSSQL_URL gerekli");
const DB = "abys_import_qa";
const PRODUCTS = 6000;
const DAYS = 60;
const url = `${base.replace(/;?\s*Database=[^;]*/i, "")};Database=${DB}`;
const dir = mkdtempSync(path.join(os.tmpdir(), "abys-import-qa-"));
process.env.ABYS_DB_DIR = dir;

const erpConfig = createRequire(import.meta.url)("../../desktop/erp-config.cjs") as {
  CAN_CREATE_LOGIN_SQL: string;
  LISTENING_PORT_SQL: string;
  LIST_DATABASES_SQL: string;
  erp12TableCheckSql: (db: string) => string;
  erpConfigToEnv: (cfg: Record<string, unknown>, password: string) => Record<string, string>;
  extraPrivilegeCountSql: (db: string) => string;
  generatePassword: (r: typeof randomBytes) => string;
  provisionReadOnlyLoginSql: (db: string, password: string) => string;
};

/** Masaüstü "otomatik kur" adımlarının T-SQL'i; dönen değer ABYS'nin kullanacağı bağlantıdır. */
async function provisionLikeDesktop(): Promise<void> {
  const master = await connect(base!);
  const scalar = async (sql: string) => Object.values((await master.request().batch(sql)).recordset[0] ?? {})[0];
  const names = (await master.request().batch(erpConfig.LIST_DATABASES_SQL)).recordset.map((r: { name: string }) => r.name);
  if (!names.includes(DB) || Number(await scalar(erpConfig.erp12TableCheckSql(DB))) !== 4) throw new Error("ERP12 veritabanı tanınmadı");
  if (!(Number(await scalar(erpConfig.CAN_CREATE_LOGIN_SQL)) > 0)) throw new Error("giriş açma yetkisi görülmedi");
  await master.request().batch(erpConfig.provisionReadOnlyLoginSql(DB, erpConfig.generatePassword(randomBytes)));
  // İkinci kurulum parolayı yeniler; yetki artmaz.
  const password = erpConfig.generatePassword(randomBytes);
  await master.request().batch(erpConfig.provisionReadOnlyLoginSql(DB, password));
  const extra = async () => Number(await scalar(erpConfig.extraPrivilegeCountSql(DB)));
  if ((await extra()) !== 0) throw new Error("abys_okuma okuma dışında yetki aldı");
  await master.request().batch(`USE ${DB}; ALTER ROLE db_datawriter ADD MEMBER abys_okuma;`);
  if ((await extra()) === 0) throw new Error("fazladan yetki fark edilmedi");
  await master.request().batch(`USE ${DB}; ALTER ROLE db_datawriter DROP MEMBER abys_okuma;`);
  await master.close();
  const parsed = mssql.ConnectionPool.parseConnectionString(base!);
  Object.assign(process.env, erpConfig.erpConfigToEnv({ host: parsed.server, port: parsed.port ?? 1433, database: DB, user: "abys_okuma" }, password));

  const reader = await connect(process.env.ABYS_CONN_ERP12!);
  for (const sql of [
    "INSERT dbo.STOK_GRUP VALUES (99, N'x')",
    "UPDATE dbo.STOK SET AD = N'x' WHERE ID = 1",
    "DELETE dbo.FIS_DETAY WHERE ID = 1",
    "CREATE TABLE dbo.X (ID int)",
    "DROP TABLE dbo.STOK_GRUP",
  ]) {
    const denied = await reader.request().query(sql).then(() => false, () => true);
    if (!denied) throw new Error(`salt okunur hesap yazabildi: ${sql}`);
  }
  await reader.close();
  console.log("abys_okuma: dört tablo okunur, beş yazma denemesi reddedildi");
}

async function connect(cs: string): Promise<mssql.ConnectionPool> {
  for (let i = 0; i < 60; i++) {
    try {
      return await new mssql.ConnectionPool({ ...mssql.ConnectionPool.parseConnectionString(cs), requestTimeout: 300_000 }).connect();
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error("SQL Server'a bağlanılamadı");
}

async function setup(): Promise<mssql.ConnectionPool> {
  const master = await connect(base!);
  await master.request().query(`IF DB_ID('${DB}') IS NOT NULL BEGIN ALTER DATABASE ${DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${DB}; END; CREATE DATABASE ${DB};`);
  await master.close();
  const db = await connect(url);
  await db.request().batch(`
    CREATE TABLE dbo.STOK_GRUP (ID int PRIMARY KEY, AD nvarchar(60));
    CREATE TABLE dbo.STOK (ID int PRIMARY KEY, AD nvarchar(80), KOD nvarchar(30), STOK_GRUP int, SON_ALIS_FIYAT decimal(18,4));
    CREATE TABLE dbo.FIS_TURU (ID int PRIMARY KEY, IADE bit);
    CREATE TABLE dbo.FIS (ID int IDENTITY PRIMARY KEY, FIS_TARIHI datetime, AKTIF bit, FIS_TURU int, FIS_STOK_HAREKETLERINI_ETKILER bit);
    CREATE TABLE dbo.FIS_DETAY (ID int IDENTITY PRIMARY KEY, FIS int, STOK int, MIKTAR_GIRIS decimal(18,4), MIKTAR_CIKIS decimal(18,4),
      TOPLAM_KDV_MATRAHI decimal(18,4), BELGE_TARIHINDEKI_SON_ALIS_FIYATI decimal(18,4));
    INSERT dbo.STOK_GRUP VALUES (1, N'Gıda'), (2, N'Temizlik');
    INSERT dbo.FIS_TURU VALUES (2,0),(4,1);
    ;WITH n AS (SELECT TOP (${PRODUCTS}) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) k FROM sys.all_objects a CROSS JOIN sys.all_objects b)
      INSERT dbo.STOK SELECT k, CONCAT(N'Ürün ', k), CONCAT('K', k), 1 + k % 2, 10 + k % 90 FROM n;
    ;WITH n AS (SELECT TOP (${DAYS * 50}) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) - 1 k FROM sys.all_objects a CROSS JOIN sys.all_objects b)
      INSERT dbo.FIS (FIS_TARIHI, AKTIF, FIS_TURU, FIS_STOK_HAREKETLERINI_ETKILER)
      SELECT DATEADD(minute, (k % 50) * 10, DATEADD(day, -(k / 50), CAST(CAST(GETDATE() AS date) AS datetime))), 1, CASE WHEN k % 50 = 49 THEN 4 ELSE 2 END, 1 FROM n ORDER BY k;
    ;WITH n AS (SELECT TOP (40) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) j FROM sys.all_objects)
      INSERT dbo.FIS_DETAY (FIS, STOK, MIKTAR_GIRIS, MIKTAR_CIKIS, TOPLAM_KDV_MATRAHI, BELGE_TARIHINDEKI_SON_ALIS_FIYATI)
      SELECT f.ID, 1 + (((f.ID - 1) / 50) * 70 + ((f.ID - 1) % 50) * 40 + n.j) % ${PRODUCTS}, CASE WHEN f.FIS_TURU = 4 THEN 1 ELSE 0 END, CASE WHEN f.FIS_TURU = 4 THEN 0 ELSE 2 END, 25.5 + n.j, 12
      FROM dbo.FIS f CROSS JOIN n;
  `);
  return db;
}

async function main() {
  let erp = await setup();
  await provisionLikeDesktop();
  const { migrate, getDb } = await import("../../src/lib/db/client");
  const install = await import("../../src/lib/connectors/erp12-install");
  const { runDueConnectorSyncs } = await import("../../src/lib/connectors/scheduler");
  const { loadBusinessPulse } = await import("../../src/lib/db/repos/business-pulse");
  const { SALE_LINES } = await import("../../src/lib/db/repos/sales-facts");
  await migrate();
  await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ('qa','QA','retail')");
  const ids = await install.ensureErp12Connectors("qa");
  const one = async (sql: string) => Number((await getDb().query<{ n: number }>(sql)).rows[0].n);

  const compare = async (label: string) => {
    const source = await erp.request().query(
      `SELECT CONVERT(char(10), CAST(f.FIS_TARIHI AS date), 23) AS day, CAST(SUM(CASE WHEN t.IADE = 1 THEN -d.TOPLAM_KDV_MATRAHI ELSE d.TOPLAM_KDV_MATRAHI END) AS float) AS v
         FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.FIS_TURU t ON t.ID = f.FIS_TURU WHERE f.AKTIF = 1 GROUP BY CAST(f.FIS_TARIHI AS date)`
    );
    const abys = new Map((await getDb().query<{ day: string; v: number }>(`SELECT day, sum(amount)::float8 AS v FROM (${SALE_LINES}) l GROUP BY day`, ["qa", ids.sales])).rows.map((r) => [r.day, r.v]));
    const bad = source.recordset.filter((r: { day: string; v: number }) => Math.abs((abys.get(r.day) ?? 0) - r.v) > 0.01);
    if (source.recordset.length !== DAYS || abys.size !== DAYS || bad.length) throw new Error(`${label}: kaynak ${source.recordset.length} gün, ABYS ${abys.size} gün, tutmayan ${bad.length} (${JSON.stringify(bad[0] ?? null)})`);
    const pulse = await loadBusinessPulse("qa");
    if (!pulse?.reconciliation || pulse.reconciliation.mismatches.length) throw new Error(`${label}: mutabakat ${JSON.stringify(pulse?.reconciliation ?? null)}`);
    console.log(`${label}: ${DAYS} günün tamamı aynı`);
  };
  const syncDue = async () => {
    await getDb().query("UPDATE connector_configs SET next_run_at = now() - interval '1 minute'");
    const s = await runDueConnectorSyncs({ limit: 5, now: new Date() });
    if (s.failed || s.succeeded !== 4) throw new Error(`eşitleme: ${JSON.stringify(s.outcomes.map((o) => [o.name, o.status, o.error]))}`);
  };

  const started = Date.now();
  await install.runErp12InitialImport("qa", ids, install.getErp12Progress());
  const importSec = Math.round((Date.now() - started) / 1000);
  const [products, stock] = [await one("SELECT count(*) n FROM connector_records WHERE entity = 'product'"), await one("SELECT count(*) n FROM connector_records WHERE entity = 'inventory'")];
  if (products !== PRODUCTS || stock !== PRODUCTS) throw new Error(`ürün ${products}, stok ${stock}; beklenen ${PRODUCTS}`);
  await compare("ilk aktarım");

  await erp.request().query("UPDATE dbo.FIS SET AKTIF = 0 WHERE (ID - 1) / 50 IN (1, 10) AND (ID - 1) % 50 IN (0, 7)");
  await syncDue();
  await compare("fiş iptalinden sonra");

  const history = "SELECT count(*) n FROM connector_record_history";
  const before = await one(history);
  await syncDue();
  const grown = (await one(history)) - before;
  if (grown !== 0) throw new Error(`değişiklik yokken geçmişe ${grown} satır eklendi`);

  // Bağlantı kopması: giriş kapalıyken eşitleme başarısız olur, eldeki toplamlar değişmez; açılınca eksik satış gelir.
  const total = `SELECT coalesce(sum(amount), 0)::float8 AS n FROM (${SALE_LINES}) l`;
  const sum = async () => Number((await getDb().query<{ n: number }>(total, ["qa", ids.sales])).rows[0].n);
  const kept = await sum();
  await erp.request().batch("ALTER LOGIN abys_okuma DISABLE");
  await erp.request().query(`INSERT dbo.FIS VALUES (GETDATE(), 1, 2, 1); INSERT dbo.FIS_DETAY VALUES (SCOPE_IDENTITY(), 1, 0, 1, 77, 12)`);
  await getDb().query("UPDATE connector_configs SET next_run_at = now() - interval '1 minute'");
  const outage = await runDueConnectorSyncs({ limit: 5, now: new Date() });
  if (outage.failed !== 4 || (await sum()) !== kept) throw new Error(`kesintide beklenmeyen sonuç: ${JSON.stringify(outage.outcomes.map((o) => o.status))}`);
  await erp.request().batch("ALTER LOGIN abys_okuma ENABLE");
  await syncDue();
  if (Math.abs((await sum()) - kept - 77) > 0.01) throw new Error("kesinti sırasında yapılan satış sonradan gelmedi");
  await compare("bağlantı kesintisinden sonra");
  console.log("::notice title=ERP12 baglanti kesintisi::kesintide veri korundu, donunce eksik satis geldi; abys_okuma yazma denemeleri reddedildi");
  console.log(`::notice title=ERP12 aktarim dogrulugu::${PRODUCTS} urun, ${DAYS} gun x 2000 cesit; ilk aktarim ${importSec} sn; toplamlar birebir, iptaller islendi, bos tur 0 satir yazdi`);

  // İleri tarihli fiş: ERP'de durur, ABYS'ye alınmaz ve sonraki satışları engellemez.
  await erp.request().query("INSERT dbo.FIS VALUES ('20620101', 1, 2, 1); INSERT dbo.FIS_DETAY VALUES (SCOPE_IDENTITY(), 1, 0, 1, 999, 12)");
  await syncDue();
  const beforeSale = await sum();
  await erp.request().query("INSERT dbo.FIS VALUES (GETDATE(), 1, 2, 1); INSERT dbo.FIS_DETAY VALUES (SCOPE_IDENTITY(), 2, 0, 1, 55, 12)");
  await syncDue();
  if (Math.abs((await sum()) - beforeSale - 55) > 0.01) throw new Error("ileri tarihli fişten sonraki satış gelmedi");
  await erp.request().query("DELETE d FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS WHERE f.FIS_TARIHI > '20600101'; DELETE dbo.FIS WHERE FIS_TARIHI > '20600101'");
  await compare("ileri tarihli fişten sonra");

  // Tarih aralıklı rapor: ERP12'de bağımsız sorguyla toplanan brüt, iade ve net birebir aynı olmalı.
  const { loadSalesReport } = await import("../../src/lib/db/repos/sales-report");
  const { readErp12RangeTotals, readErp12SchemaMap } = await import("../../src/lib/connectors/erp12-direct");
  const { compareLive } = await import("../../src/lib/reports/sales-report");
  const { getConnectorConfig } = await import("../../src/lib/db/repos/connectors");
  const { addDays, businessDay } = await import("../../src/lib/intelligence/business-pulse");
  const [from, to] = [addDays(businessDay(new Date()), -20), addDays(businessDay(new Date()), -1)];
  const loaded = (await loadSalesReport("qa", from, to, "week"))!;
  const salesRow = (await getConnectorConfig("qa", ids.sales))!;
  const direct = await readErp12RangeTotals(salesRow, from, to);
  const live = compareLive(loaded.daily, direct, from, to);
  const add = (k: "gross" | "returns" | "net" | "cancelledReceipts") => direct.reduce((s, d) => s + d[k], 0);
  const t = loaded.report.total;
  if (live.days !== 20 || live.mismatches.length || t.gross === null || t.returns === null || t.returns <= 0) throw new Error(`rapor: ${JSON.stringify({ live, t })}`);
  if (Math.abs(t.gross - add("gross")) > 0.05 || Math.abs(t.returns - add("returns")) > 0.05 || Math.abs(t.net - add("net")) > 0.05 || Math.abs(t.gross - t.returns - t.net) > 0.05) throw new Error(`brüt/iade/net tutmuyor: ${JSON.stringify(t)}`);
  if (add("cancelledReceipts") !== 4) throw new Error(`iptal edilmiş fiş sayısı ${add("cancelledReceipts")}`);
  console.log(`rapor ${from} – ${to}: brüt ${t.gross}, iade ${t.returns}, net ${t.net} ERP12 ile aynı; 4 iptal fişi dışarıda`);

  // Tablo haritası yalnızca yapı içerir.
  await erp.request().batch("CREATE TABLE dbo.CARI (ID int PRIMARY KEY, UNVAN nvarchar(80)); INSERT dbo.CARI VALUES (1, N'Gizli Müşteri');");
  const map = await readErp12SchemaMap(salesRow);
  const text = JSON.stringify(map);
  if (map.tables.length !== 6 || !text.includes("CARI") || !map.candidates["cari / müşteri / tedarikçi"].includes("CARI") || text.includes("Gizli") || text.includes("Ürün 1")) throw new Error("tablo haritası beklenen gibi değil");

  // Bellek: 25 boş tur sonrası yığın belirgin büyümemeli. Çöp toplanmadan ölçülen değer sızıntı göstermez.
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const heap = () => { gc(); return process.memoryUsage().heapUsed / 1048576; };
  for (let i = 0; i < 5; i++) await syncDue();
  const heapStart = heap();
  for (let i = 0; i < 25; i++) await syncDue();
  const heapGrowth = Math.round(heap() - heapStart);
  if (heapGrowth > 60) throw new Error(`25 turda yığın ${heapGrowth} MB büyüdü`);

  // Başka işletmenin veritabanı: aynı numaralar, farklı ürünler. Hiçbir kayıt yazılmamalı.
  const kept2 = await sum();
  await erp.request().batch(`IF DB_ID('${DB}_2') IS NOT NULL DROP DATABASE ${DB}_2; CREATE DATABASE ${DB}_2;`);
  const other = await connect(url.replace(`Database=${DB}`, `Database=${DB}_2`));
  for (const table of ["STOK_GRUP", "STOK", "FIS_TURU", "FIS", "FIS_DETAY"]) await other.request().batch(`SELECT * INTO dbo.${table} FROM ${DB}.dbo.${table}`);
  await other.request().batch("UPDATE dbo.STOK SET AD = CONCAT(N'Bambaşka ', ID); UPDATE dbo.FIS_DETAY SET TOPLAM_KDV_MATRAHI = 1; CREATE USER abys_okuma FOR LOGIN abys_okuma; ALTER ROLE db_datareader ADD MEMBER abys_okuma;");
  const right = process.env.ABYS_CONN_ERP12!;
  if (right.split(DB).length !== 2) throw new Error("bağlantı metni beklenen biçimde değil");
  process.env.ABYS_CONN_ERP12 = right.replace(DB, `${DB}_2`);
  await getDb().query("UPDATE connector_configs SET next_run_at = now() - interval '1 minute'");
  const wrong = await runDueConnectorSyncs({ limit: 5, now: new Date() });
  if (wrong.failed !== 4 || (await sum()) !== kept2) throw new Error(`başka işletme engellenmedi: ${JSON.stringify(wrong.outcomes.map((o) => [o.status, o.error]))}`);
  const guard = await import("../../src/lib/connectors/erp12-source-guard");
  const foreign = await guard.reviewErp12Source("qa");
  if (!foreign || foreign.canContinue || foreign.connected.database !== `${DB}_2` || foreign.previous.database !== DB) throw new Error(`başka işletme incelemesi: ${JSON.stringify(foreign)}`);
  if ((await guard.approveErp12Source("qa", { key: foreign.key, actor: "qa", backup: "qa" })) !== "not_same_business") throw new Error("başka işletme onayla birleştirilebildi");
  process.env.ABYS_CONN_ERP12 = right;
  await syncDue();
  await compare("başka işletme denemesinden sonra");
  await other.close();

  // Aynı sunucu, aynı ad: önce içerik yerinde değiştirilir (kimlik aynı), sonra veritabanı silinip yedekten kurulur (kimlik yeni).
  const blockedRound = async (label: string) => {
    const before = await sum();
    await getDb().query("UPDATE connector_configs SET next_run_at = now() - interval '1 minute'");
    const s = await runDueConnectorSyncs({ limit: 5, now: new Date() });
    if (s.failed !== 4 || !s.outcomes.every((o) => o.error?.includes("Aktarım durduruldu")) || (await sum()) !== before) throw new Error(`${label} engellenmedi: ${JSON.stringify(s.outcomes.map((o) => [o.status, o.error]))}`);
    return (await guard.reviewErp12Source("qa"))!;
  };
  const bak = `/var/opt/mssql/data/${DB}.bak`;
  await erp.request().query(`BACKUP DATABASE ${DB} TO DISK = '${bak}' WITH INIT`);
  await erp.request().query("UPDATE dbo.FIS SET FIS_TARIHI = DATEADD(minute, -7, FIS_TARIHI)");
  await blockedRound("yerinde değiştirilen veritabanı");
  await erp.close();
  const master = await connect(base!);
  await master.request().batch(`ALTER DATABASE ${DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${DB};`);
  await master.request().batch(`RESTORE DATABASE ${DB} FROM DISK = '${bak}'`);
  await master.close();
  erp = await connect(url);
  const same = await blockedRound("yeniden kurulan veritabanı");
  if (!same.canContinue) throw new Error(`aynı işletme tanınmadı: ${JSON.stringify(same)}`);
  const approved = await guard.approveErp12Source("qa", { key: same.key, actor: "qa", backup: "qa" });
  if (approved !== "approved") throw new Error(`onay: ${approved}`);
  await erp.request().query("INSERT dbo.FIS VALUES (GETDATE(), 1, 2, 1); INSERT dbo.FIS_DETAY VALUES (SCOPE_IDENTITY(), 3, 0, 1, 33, 12)");
  await syncDue();
  await compare("onaydan sonra");

  // 1.0.6'dan yükseltme: kayıtlar var, kimlik kaydı yok. Doğru veritabanı kendiliğinden tanınır; aynı kataloğu kullanan ama satışları farklı olan tanınmaz.
  const forget = () => getDb().query("DELETE FROM audit_events WHERE org_id = 'qa' AND type LIKE 'erp12_source%'");
  await forget();
  await syncDue();
  const adopted = await getDb().query<{ n: number }>("SELECT count(*)::int n FROM audit_events WHERE org_id = 'qa' AND type = 'erp12_source_trusted'");
  if (adopted.rows[0].n !== 1) throw new Error("yükseltmede doğru kaynak tanınmadı");
  await compare("kimlik kaydı olmayan sürümden yükseltmeden sonra");
  await forget();
  await erp.request().query("UPDATE dbo.FIS_DETAY SET TOPLAM_KDV_MATRAHI = TOPLAM_KDV_MATRAHI * 2");
  const twin = await blockedRound("aynı kataloglu başka işletme (yükseltme)");
  if (twin.canContinue || twin.evidence.products.matched !== twin.evidence.products.known) throw new Error(`aynı kataloglu işletme: ${JSON.stringify(twin)}`);
  console.log("::notice title=ERP12 yukseltme::kimlik kaydi olmayan surumden dogru veritabani tanindi; ayni katalogu kullanan baska satisli veritabani reddedildi");
  console.log("::notice title=ERP12 kaynak kimligi::yerinde degistirilen ve ayni adla yeniden kurulan veritabani onaysiz aktarilmadi; ayni isletme onayla surdu; baska isletme onayla da birlestirilemedi");
  console.log(`::notice title=ERP12 rapor ve koruma::20 gunluk brut/iade/net ERP12 ile ayni; 2062 tarihli fis satislari durdurmadi; baska isletmenin veritabani reddedildi; 25 turda yigin ${heapGrowth} MB degisti`);
  await erp.close();
  const finalSum = await sum();
  await getDb().close();
  const backups = createRequire(import.meta.url)("../../desktop/backup.cjs") as {
    createVerifiedBackup: (d: string, r: string) => Promise<{ dir: string }>;
    restoreBackup: (b: string, d: string, r: string) => Promise<unknown>;
  };
  const work = `${dir}-yedek`;
  const saved = await backups.createVerifiedBackup(dir, work);
  await backups.restoreBackup(saved.dir, path.join(work, "geri"), path.join(work, "kenar"));
  const { PGlite } = await import("@electric-sql/pglite");
  const restored = new PGlite(path.join(work, "geri"));
  const back = Number((await restored.query<{ n: number }>(total, ["qa", ids.sales])).rows[0].n);
  await restored.close();
  rmSync(work, { recursive: true, force: true });
  if (back !== finalSum) throw new Error(`geri yüklenen toplam ${back}, beklenen ${finalSum}`);
  console.log("ABYS yedeği SHA-256 ile doğrulandı, geri yüklendi, satış toplamı aynı");
}

main()
  .then(() => 0, (e) => {
    console.log(`::error title=ERP12 aktarim dogrulugu::${String(e instanceof Error ? e.message : e).slice(0, 400)}`);
    return 1;
  })
  .then((code) => {
    rmSync(dir, { recursive: true, force: true });
    process.exit(code);
  });
