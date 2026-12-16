/**
 * Kasa (ERP yazması) ile ABYS okuması aynı SQL Server'da çakışınca ne olur?
 * Gerçek bir SQL Server'a karşı ölçer; CI'da geçici bir konteynerle çalışır.
 *
 *  Senaryo 1 — açık kasa işlemi: kasa bir fişi yazıp işlemi 6 sn açık tutar.
 *    "eski" okuma (READ COMMITTED) ile ABYS'in gerçek bağdaştırıcısı (yeni ayar)
 *    ERP12 stok sorgusunu çalıştırır; okumanın ne kadar beklediği ölçülür.
 *  Senaryo 2 — yoğun kasa: kasa sürekli kısa fiş işlemleri yazar; okuma yokken,
 *    eski okuma ve yeni okuma döngüdeyken fiş yazma gecikmeleri ölçülür.
 *
 * Kullanım: ABYS_QA_MSSQL_URL="Server=127.0.0.1,1433;User Id=sa;Password=...;Encrypt=true;TrustServerCertificate=true"
 *           ABYS_SQL_CONNECTOR_HOST_POLICY=warn npx tsx scripts/qa/mssql-lock-check.ts
 * Yalnızca bu betiğin oluşturduğu `abys_lock_qa` veritabanına yazar.
 */
import * as mssql from "mssql";
import { sqlServerAdapter } from "../../src/lib/connectors/sql-adapter";
import { ERP12_TEMPLATES } from "../../src/lib/connectors/templates/erp12-sqlserver";
import type { SqlConnectorConfig } from "../../src/lib/connectors/types";

const base = process.env.ABYS_QA_MSSQL_URL;
if (!base) throw new Error("ABYS_QA_MSSQL_URL gerekli");
const DB = "abys_lock_qa";
const url = `${base.replace(/;?\s*Database=[^;]*/i, "")};Database=${DB}`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function connect(cs: string): Promise<mssql.ConnectionPool> {
  for (let i = 0; i < 60; i++) {
    try {
      const pool = new mssql.ConnectionPool({ ...mssql.ConnectionPool.parseConnectionString(cs), requestTimeout: 600_000, pool: { max: 4 } });
      return await pool.connect();
    } catch {
      await sleep(2000);
    }
  }
  throw new Error("SQL Server'a bağlanılamadı");
}

async function setup() {
  const master = await connect(base!);
  await master.request().query(`IF DB_ID('${DB}') IS NOT NULL BEGIN ALTER DATABASE ${DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${DB}; END; CREATE DATABASE ${DB};`);
  // Şirket içi SQL Server varsayılanı (ERP'lerde tipik): satır sürümleme kapalı.
  await master.request().query(`ALTER DATABASE ${DB} SET READ_COMMITTED_SNAPSHOT OFF; ALTER DATABASE ${DB} SET ALLOW_SNAPSHOT_ISOLATION OFF;`);
  await master.close();
  const db = await connect(url);
  await db.request().batch(`
    CREATE TABLE dbo.STOK_GRUP (ID int PRIMARY KEY, AD nvarchar(60));
    CREATE TABLE dbo.STOK (ID int PRIMARY KEY, AD nvarchar(80), KOD nvarchar(30), STOK_GRUP int, SON_ALIS_FIYAT decimal(18,4));
    CREATE TABLE dbo.FIS_TURU (ID int PRIMARY KEY, IADE bit);
    CREATE TABLE dbo.FIS (ID int IDENTITY PRIMARY KEY, FIS_TARIHI datetime, AKTIF bit, FIS_TURU int, FIS_STOK_HAREKETLERINI_ETKILER bit);
    CREATE TABLE dbo.FIS_DETAY (ID int IDENTITY PRIMARY KEY, FIS int, STOK int, MIKTAR_GIRIS decimal(18,4), MIKTAR_CIKIS decimal(18,4),
      TOPLAM_KDV_MATRAHI decimal(18,4), BELGE_TARIHINDEKI_SON_ALIS_FIYATI decimal(18,4));
    CREATE INDEX IX_FIS_DETAY_FIS ON dbo.FIS_DETAY(FIS);
    INSERT dbo.STOK_GRUP VALUES (1, N'Gıda'), (2, N'Temizlik');
    INSERT dbo.FIS_TURU VALUES (2,0),(4,1),(11,0),(12,0),(20,0),(22,0),(35,0);
    ;WITH n AS (SELECT TOP (3000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) k FROM sys.all_objects a CROSS JOIN sys.all_objects b)
      INSERT dbo.STOK SELECT k, CONCAT(N'Ürün ', k), CONCAT('K', k), 1 + k % 2, 10 + k % 90 FROM n;
    ;WITH n AS (SELECT TOP (400000) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) k FROM sys.all_objects a CROSS JOIN sys.all_objects b CROSS JOIN sys.all_objects c)
      INSERT dbo.FIS (FIS_TARIHI, AKTIF, FIS_TURU, FIS_STOK_HAREKETLERINI_ETKILER)
      SELECT DATEADD(minute, -k * 3, GETDATE()), 1, CASE WHEN k % 20 = 0 THEN 4 ELSE 2 END, 1 FROM n;
    ;WITH n AS (SELECT TOP (4) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) j FROM sys.all_objects)
      INSERT dbo.FIS_DETAY (FIS, STOK, MIKTAR_GIRIS, MIKTAR_CIKIS, TOPLAM_KDV_MATRAHI, BELGE_TARIHINDEKI_SON_ALIS_FIYATI)
      SELECT f.ID, 1 + (f.ID * 7 + n.j * 13) % 3000, CASE WHEN f.FIS_TURU = 4 THEN 1 ELSE 0 END, CASE WHEN f.FIS_TURU = 4 THEN 0 ELSE 1 END, 25, 12
      FROM dbo.FIS f CROSS JOIN n;
  `);
  const c = await db.request().query("SELECT (SELECT COUNT(*) FROM dbo.FIS) fis, (SELECT COUNT(*) FROM dbo.FIS_DETAY) detay");
  console.log(`veri: ${c.recordset[0].fis} fiş, ${c.recordset[0].detay} fiş satırı`);
  return db;
}

const inventory = ERP12_TEMPLATES.find((t) => t.key === "inventory")!.config as SqlConnectorConfig;
const ctx = {
  orgId: "qa",
  configId: "qa",
  checkpoint: null,
  fetchImpl: fetch,
  resolveHost: async () => ["127.0.0.1"],
  resolveSecret: () => url,
  now: () => new Date(),
  sleep,
};

/** ABYS'in gerçek bağdaştırıcısı (yeni ayar). */
async function readNew(): Promise<number> {
  const t = performance.now();
  const out = await sqlServerAdapter.sync({ ...inventory, maxRows: 5000 }, ctx);
  if (out.records.length === 0) throw new Error("yeni okuma kayıt döndürmedi");
  return performance.now() - t;
}

/** Önceki davranış: aynı sorgu, READ COMMITTED işlemde. */
async function readOld(pool: mssql.ConnectionPool): Promise<number> {
  const t = performance.now();
  const tx = new mssql.Transaction(pool);
  await tx.begin(mssql.ISOLATION_LEVEL.READ_COMMITTED);
  try {
    await new mssql.Request(tx).query(`SELECT TOP (5000) * FROM (${inventory.query}) AS abys_source`);
  } finally {
    await tx.rollback();
  }
  return performance.now() - t;
}

async function cashierSale(pool: mssql.ConnectionPool, holdMs = 0): Promise<number> {
  const t = performance.now();
  const tx = new mssql.Transaction(pool);
  await tx.begin(mssql.ISOLATION_LEVEL.READ_COMMITTED);
  const r = await new mssql.Request(tx).query(
    "INSERT dbo.FIS (FIS_TARIHI, AKTIF, FIS_TURU, FIS_STOK_HAREKETLERINI_ETKILER) OUTPUT inserted.ID VALUES (GETDATE(), 1, 2, 1)"
  );
  const id = r.recordset[0].ID;
  // Mevcut ürünlerin satırları güncellenir: tarama yolundaki satırlara kilit düşer.
  await new mssql.Request(tx).query(
    `INSERT dbo.FIS_DETAY (FIS, STOK, MIKTAR_GIRIS, MIKTAR_CIKIS, TOPLAM_KDV_MATRAHI, BELGE_TARIHINDEKI_SON_ALIS_FIYATI)
     VALUES (${id}, 17, 0, 1, 25, 12), (${id}, 1234, 0, 2, 50, 12);
     UPDATE dbo.STOK SET SON_ALIS_FIYAT = SON_ALIS_FIYAT WHERE ID IN (17, 1234);
     UPDATE dbo.FIS_DETAY SET TOPLAM_KDV_MATRAHI = TOPLAM_KDV_MATRAHI WHERE ID = ${1 + (id % 1000) * 7};`
  );
  if (holdMs) await sleep(holdMs);
  await tx.commit();
  return performance.now() - t;
}

function stats(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
  return { n: s.length, p50: Math.round(q(0.5)), p99: Math.round(q(0.99)), max: Math.round(s.at(-1) ?? NaN) };
}

async function busyCashier(pool: mssql.ConnectionPool, ms: number, reader: (() => Promise<number>) | null) {
  const end = Date.now() + ms;
  const lat: number[] = [];
  const reads: number[] = [];
  let readErrors = 0;
  const readLoop = (async () => {
    while (reader && Date.now() < end) {
      try {
        reads.push(await reader());
      } catch {
        readErrors++;
      }
    }
  })();
  while (Date.now() < end) {
    lat.push(await cashierSale(pool));
    await sleep(20);
  }
  await readLoop;
  return { cashier: stats(lat), reads: reads.length, readMsP50: stats(reads).p50, readErrors };
}

async function main() {
  const db = await setup();
  const cashier = await connect(url);
  const oldReader = await connect(url);
  await readOld(oldReader); // ısınma
  await readNew();

  // Senaryo 1
  const held = cashierSale(cashier, 6000);
  await sleep(300);
  const oldWait = await readOld(oldReader);
  await held;
  const held2 = cashierSale(cashier, 6000);
  await sleep(300);
  const newWait = await readNew();
  await held2;

  // Senaryo 2
  const baseline = await busyCashier(cashier, 15_000, null);
  const withOld = await busyCashier(cashier, 15_000, () => readOld(oldReader));
  const withNew = await busyCashier(cashier, 15_000, readNew);

  const result = { scenario1: { oldReadMs: Math.round(oldWait), newReadMs: Math.round(newWait) }, scenario2: { baseline, withOld, withNew } };
  console.log(JSON.stringify(result, null, 2));
  const n = (title: string, msg: string) => console.log(`::notice title=${title}::${msg}`);
  n("Kilit S1 acik kasa islemi", `eski okuma ${result.scenario1.oldReadMs} ms bekledi, yeni okuma ${result.scenario1.newReadMs} ms`);
  for (const [k, v] of Object.entries(result.scenario2)) {
    n(`Kilit S2 ${k}`, `fis yazma p50=${v.cashier.p50} p99=${v.cashier.p99} max=${v.cashier.max} ms (n=${v.cashier.n}); okuma sayisi=${v.reads} okuma p50=${v.readMsP50} ms hata=${v.readErrors}`);
  }
  await Promise.all([db.close(), cashier.close(), oldReader.close()]);
  if (newWait > 3000) {
    console.log("::error title=Kilit testi::yeni okuma açık kasa işlemini bekledi");
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.log(`::error title=Kilit testi::${String(e instanceof Error ? e.message : e).slice(0, 200)}`);
  process.exit(1);
});
