import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Dosya konnektörü uçtan uca: yükleme → eşleme/doğrulama → karantina →
 * idempotent kanonik yazım → KPI promosyonu → zekâ hattı → Komuta Merkezi.
 * Ağ çağrısı yoktur.
 */
process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-file-connector-test-${process.pid}-${randomUUID()}`);

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => {
        const value = store.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => store.set(name, value),
      delete: (name: string) => store.delete(name),
    }),
    __setTestCookie: (name: string, value: string | undefined) => {
      if (value === undefined) store.delete(name);
      else store.set(name, value);
    },
  };
});

const nextHeaders = (await import("next/headers")) as unknown as {
  __setTestCookie: (name: string, value: string | undefined) => void;
};
const { migrate, getDb } = await import("../src/lib/db/client");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/lib/auth/core");
const connectorsRoute = await import("../src/app/api/connectors/route");
const connectorRoute = await import("../src/app/api/connectors/[id]/route");
const syncRoute = await import("../src/app/api/connectors/[id]/sync/route");
const importRoute = await import("../src/app/api/connectors/[id]/import/route");
const { GET: commandCenterGET } = await import("../src/app/api/command-center/route");
const { parseUploadedRows, validateFileConfig } = await import("../src/lib/connectors/file-adapter");
const { listSyncRuns } = await import("../src/lib/db/repos/connectors");

const ORG_A = "org-file-a";
const ORG_B = "org-file-b";

function jsonReq(body: unknown, method = "POST") {
  return new NextRequest("http://localhost/api/connectors", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function uploadReq(content: string | Uint8Array, fileName: string, type: string) {
  const form = new FormData();
  form.append("file", new File([content as BlobPart], fileName, { type }));
  return new Request("http://localhost/api/connectors/x/import", { method: "POST", body: form });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

// Zaman serisi, ölçülen varlığın kimliğiyle kurulur (mevcut tasarım kararı):
// aynı hesabın (K-1) günlük bakiyesi → her gün ayrı KPI gözlemi, tek seri.
const FILE_CONFIG = {
  kind: "file",
  entity: "account",
  idField: "account",
  updatedAtField: "date",
  fieldMap: { balance: "balance", name: "name", observedAt: "date" },
  kpiFieldMap: { balance: "Kasa bakiyesi" },
  kpiObservedAtField: "observedAt",
};

function csvFor(values: number[], extra = ""): string {
  const lines = ["account,name,balance,date"];
  values.forEach((value, index) => {
    const day = String(index + 1).padStart(2, "0");
    lines.push(`K-1,Merkez kasa,${value},2026-10-${day}T00:00:00Z`);
  });
  return lines.join("\n") + extra;
}

describe("Dosya içe aktarma konnektörü", () => {
  let adminA: string;
  let adminB: string;
  let ceoA: string;
  let configId: string;

  beforeAll(async () => {
    await migrate();
    const db = getDb();
    for (const [id, name] of [
      [ORG_A, "Dosya A"],
      [ORG_B, "Dosya B"],
    ]) {
      await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'retail')", [id, name]);
    }
    const pw = hashPassword("mevcut-parola-123");
    for (const [id, org, role] of [
      ["file-admin-a", ORG_A, "data_admin"],
      ["file-admin-b", ORG_B, "data_admin"],
      ["file-ceo-a", ORG_A, "ceo"],
    ] as const) {
      await db.query(
        "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, org, `${id}@file.test`, id, role, pw]
      );
    }
    adminA = await createSession("file-admin-a", ORG_A);
    adminB = await createSession("file-admin-b", ORG_B);
    ceoA = await createSession("file-ceo-a", ORG_A);
  });

  it("ayrıştırma: CSV, Excel ve JSON aynı satır biçimine dönüşür", () => {
    const csv = parseUploadedRows(Buffer.from("a,b\n1,x\n\n2,\n"), "text/csv", "f.csv");
    expect(csv).toEqual({ format: "csv", rows: [{ a: "1", b: "x" }, { a: "2", b: null }] });

    const sheet = XLSX.utils.aoa_to_sheet([["a", "b"], [1, "x"]]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "S");
    const xlsx = Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
    const excel = parseUploadedRows(xlsx, "", "f.xlsx");
    expect(excel.format).toBe("excel");
    expect(excel.rows).toHaveLength(1);

    const json = parseUploadedRows(Buffer.from(JSON.stringify({ records: [{ a: 1 }, 5, { a: 2 }] })), "application/json", "f.json");
    expect(json).toEqual({ format: "json", rows: [{ a: 1 }, { a: 2 }] });
    expect(() => parseUploadedRows(Buffer.from("{\"x\":1}"), "application/json", "f.json")).toThrow(/dizi/);
    expect(() => parseUploadedRows(Buffer.from("a,a\n1,2"), "text/csv", "f.csv")).toThrow(/tekrarlanan sütun/);
  });

  it("konfigürasyon doğrulaması zorunlu alanları ister", () => {
    expect(validateFileConfig(FILE_CONFIG)).toEqual([]);
    expect(validateFileConfig({ kind: "file", entity: "order", fieldMap: {} }).length).toBeGreaterThanOrEqual(2);
  });

  it("dosya konnektörü oluşturulur; zamanlama ve ağ senkronu reddedilir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const scheduled = await connectorsRoute.POST(
      jsonReq({ connectorId: "file-import", name: "Kasa dosyası", config: FILE_CONFIG, scheduleIntervalMinutes: 60 })
    );
    expect(scheduled.status).toBe(400);

    const created = await connectorsRoute.POST(
      jsonReq({ connectorId: "file-import", name: "Kasa dosyası", config: FILE_CONFIG })
    );
    const createdText = await created.text();
    expect(created.status, createdText).toBe(200);
    configId = (JSON.parse(createdText) as { id: string }).id;

    const patch = await connectorRoute.PATCH(
      new NextRequest("http://localhost", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scheduleIntervalMinutes: 60 }),
      }),
      params(configId)
    );
    expect(patch.status).toBe(400);

    const sync = await syncRoute.POST(new Request("http://localhost", { method: "POST" }), params(configId));
    expect(sync.status).toBe(400);
  });

  it("geçerli satırlar yazılır, geçersizler karantinaya alınır, KPI ve zekâ hattı çalışır", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const values = [100, 102, 98, 101, 99, 100, 103, 97, 100, 101, 300];
    // Kimliksiz satır ve geçersiz tarihli satır: karantina.
    const csv = csvFor(values, "\n,Kimliksiz,55,2026-10-20T00:00:00Z\nK-BAD,Bozuk,10,tarih-değil");
    const res = await importRoute.POST(uploadReq(csv, "kasa.csv", "text/csv"), params(configId));
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const body = JSON.parse(text) as {
      status: string;
      readCount: number;
      writtenCount: number;
      quarantinedCount: number;
      kpiObservationCount: number;
      intelligence: { status: string; signals?: { generated: number } };
      source: { fileName: string; format: string; rows: number };
    };
    expect(body.status).toBe("success");
    expect(body.source).toEqual({ fileName: "kasa.csv", format: "csv", rows: 13 });
    expect(body.readCount).toBe(13);
    expect(body.writtenCount).toBe(11);
    expect(body.quarantinedCount).toBe(2);
    expect(body.kpiObservationCount).toBe(11);
    expect(body.intelligence.status).toBe("success");
    expect(body.intelligence.signals?.generated).toBeGreaterThanOrEqual(1);

    const dq = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM data_quality_issues WHERE org_id = $1 AND status = 'pending'",
      [ORG_A]
    );
    expect(dq.rows[0]?.n).toBe(2);

    const runs = await listSyncRuns(ORG_A, configId, 5);
    expect(runs[0]).toMatchObject({ status: "success", intelligenceStatus: "success", rejectedCount: 2 });

    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const cc = (await (await commandCenterGET()).json()) as {
      signals: { total: number };
      dataStatus: { pendingQualityIssues: number; lastObservationAt: string | null };
    };
    expect(cc.signals.total).toBeGreaterThanOrEqual(1);
    expect(cc.dataStatus.pendingQualityIssues).toBe(2);
    expect(cc.dataStatus.lastObservationAt).not.toBeNull();
  });

  it("aynı dosyanın tekrar yüklenmesi kayıt ve KPI çoğaltmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const values = [100, 102, 98, 101, 99, 100, 103, 97, 100, 101, 300];
    const res = await importRoute.POST(uploadReq(csvFor(values), "kasa.csv", "text/csv"), params(configId));
    const body = (await res.json()) as {
      intelligence: { signals?: { generated: number; existing: number } };
    };
    // KPI gözlemleri sabit kimlikle upsert edilir: satır sayısı değişmez,
    // aynı aykırılık için ikinci sinyal üretilmez.
    const kpis = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1 AND label = 'Kasa bakiyesi'",
      [ORG_A]
    );
    expect(kpis.rows[0]?.n).toBe(11);
    expect(body.intelligence.signals?.generated ?? 0).toBe(0);
    expect(body.intelligence.signals?.existing ?? 0).toBeGreaterThanOrEqual(1);
    const records = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM connector_records WHERE org_id = $1 AND config_id = $2",
      [ORG_A, configId]
    );
    // Kanonik kayıt varlık başına tektir (K-1); gözlem geçmişi KPI serisinde.
    expect(records.rows[0]?.n).toBe(1);
  });

  it("JSON yüklemesi aynı hattan geçer", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    const payload = JSON.stringify({
      records: [{ account: "K-2", name: "Şube kasa", balance: 42, date: "2026-11-01T00:00:00Z" }],
    });
    const res = await importRoute.POST(uploadReq(payload, "kasa.json", "application/json"), params(configId));
    const body = (await res.json()) as { writtenCount: number; source: { format: string } };
    expect(res.status).toBe(200);
    expect(body.writtenCount).toBe(1);
    expect(body.source.format).toBe("json");
  });

  it("boş/bozuk dosya ve satır sınırı aşımı net hata verir; kısmi yazım yapılmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminA);
    expect((await importRoute.POST(uploadReq("order_id,amount\n", "bos.csv", "text/csv"), params(configId))).status).toBe(400);
    expect((await importRoute.POST(uploadReq("{bozuk", "x.json", "application/json"), params(configId))).status).toBe(400);

    const small = await connectorsRoute.POST(
      jsonReq({ connectorId: "file-import", name: "Küçük", config: { ...FILE_CONFIG, maxRows: 2 } })
    );
    const smallId = ((await small.json()) as { id: string }).id;
    const over = await importRoute.POST(uploadReq(csvFor([1, 2, 3]), "f.csv", "text/csv"), params(smallId));
    expect(over.status).toBe(422);
    expect(((await over.json()) as { error: string }).error).toMatch(/sınır 2/);
    const written = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM connector_records WHERE config_id = $1",
      [smallId]
    );
    expect(written.rows[0]?.n).toBe(0);
    expect((await listSyncRuns(ORG_A, smallId, 1))[0]?.status).toBe("failed");
  });

  it("başka kurumun konnektörüne yükleme yapılamaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, adminB);
    const res = await importRoute.POST(uploadReq(csvFor([1]), "f.csv", "text/csv"), params(configId));
    expect(res.status).toBe(404);
    const leaked = await getDb().query<{ n: number }>(
      "SELECT count(*)::int AS n FROM connector_records WHERE org_id = $1",
      [ORG_B]
    );
    expect(leaked.rows[0]?.n).toBe(0);
  });

  it("oturum ve ingest izni ister", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await importRoute.POST(uploadReq("a", "f.csv", "text/csv"), params(configId))).status).toBe(401);
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    expect((await importRoute.POST(uploadReq("a", "f.csv", "text/csv"), params(configId))).status).toBe(403);
  });
});
