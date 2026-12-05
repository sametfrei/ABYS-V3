import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.ABYS_DB_DIR = path.join(os.tmpdir(), `abys-kpi-upload-${process.pid}-${randomUUID()}`);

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
const { POST } = await import("../src/app/api/datasets/upload/route");

const ORG_A = "org-upl-a";
const ORG_B = "org-upl-b";
const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", "kpi", name));

function upload(name: string, mode: "preview" | "commit", extra: Record<string, string> = {}, buf?: Buffer) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(buf ?? fixture(name))], name, { type: "text/csv" }));
  form.set("mode", mode);
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  return POST(new NextRequest("http://localhost/api/datasets/upload", { method: "POST", body: form }));
}

async function count(orgId: string, label?: string): Promise<number> {
  const r = await getDb().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM kpi_values WHERE org_id = $1 ${label ? "AND label = $2" : ""}`,
    label ? [orgId, label] : [orgId]
  );
  return r.rows[0].n;
}

let ceoA: string;
let auditorA: string;
let ceoB: string;

beforeAll(async () => {
  await migrate();
  const db = getDb();
  for (const [id, name] of [[ORG_A, "Upload A"], [ORG_B, "Upload B"]]) {
    await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, $2, 'other')", [id, name]);
  }
  const pw = hashPassword("mevcut-parola-123");
  for (const [id, org, role] of [
    ["upl-ceo-a", ORG_A, "ceo"],
    ["upl-aud-a", ORG_A, "auditor"],
    ["upl-ceo-b", ORG_B, "ceo"],
  ] as const) {
    await db.query(
      "INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ($1, $2, $3, $4, $5, $6)",
      [id, org, `${id}@upl.test`, id, role, pw]
    );
  }
  ceoA = await createSession("upl-ceo-a", ORG_A);
  auditorA = await createSession("upl-aud-a", ORG_A);
  ceoB = await createSession("upl-ceo-b", ORG_B);
});

afterAll(async () => {
  nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
  await getDb().close();
});

describe("KPI dosya yükleme", () => {
  it("oturum yoksa 401, denetçi 403 ve hiçbir şey yazılmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, undefined);
    expect((await upload("verim-long-tr.csv", "commit")).status).toBe(401);
    nextHeaders.__setTestCookie(SESSION_COOKIE, auditorA);
    expect((await upload("verim-long-tr.csv", "commit")).status).toBe(403);
    expect(await count(ORG_A)).toBe(0);
  });

  it("önizleme eşlemeyi önerir ve yazmaz", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await upload("verim-long-tr.csv", "preview");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.mapping).toMatchObject({ format: "long", dateColumn: "Tarih" });
    expect(body.summary).toMatchObject({ entries: 12, errorCount: 0 });
    expect(await count(ORG_A)).toBe(0);
  });

  it("hatalı satırlar 400 + satır numaraları; kısmi yazım yok", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await upload("bad-rows.csv", "commit");
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errors.map((e: { row: number }) => e.row)).toEqual([3, 4, 5]);
    expect(await count(ORG_A)).toBe(0);
  });

  it("commit satırları yazar, sinyal üretir, audit kaydeder; org B etkilenmez", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await upload("verim-long-tr.csv", "commit");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.written).toBe(12);
    expect(body.intelligence.status).toBe("success");
    expect(body.postIngest.errors).toEqual([]);
    expect(await count(ORG_A)).toBe(12);
    expect(await count(ORG_B)).toBe(0);
    const sig = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM signals WHERE org_id = $1", [ORG_A]);
    expect(sig.rows[0].n).toBeGreaterThanOrEqual(1);
    const sigB = await getDb().query<{ n: number }>("SELECT count(*)::int AS n FROM signals WHERE org_id = $1", [ORG_B]);
    expect(sigB.rows[0].n).toBe(0);
    const audit = await getDb().query<{ detail: string }>(
      "SELECT detail FROM audit_events WHERE org_id = $1 AND type = 'kpi_values_recorded'",
      [ORG_A]
    );
    expect(audit.rows[0].detail).toContain("file_upload");
    const v = await getDb().query<{ value: string }>(
      "SELECT value FROM kpi_values WHERE org_id = $1 AND label = 'Gelir'",
      [ORG_A]
    );
    expect(Number(v.rows[0].value)).toBeCloseTo(1234567.89, 2);
    // Veri soyu: dosya noktaları "Manuel KPI girişi"ne değil, dosya yükleme veri setine bağlanır.
    const ds = await getDb().query<{ source_label: string; n: number }>(
      `SELECT d.source_label, count(*)::int AS n FROM kpi_values v JOIN datasets d ON d.id = v.dataset_id
        WHERE v.org_id = $1 GROUP BY d.source_label`,
      [ORG_A]
    );
    expect(ds.rows).toEqual([{ source_label: "KPI dosya yüklemesi", n: 12 }]);
  });

  it("aynı dosyayı tekrar yüklemek çoğaltmaz (idempotent)", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const res = await upload("verim-long-tr.csv", "commit");
    expect(res.status).toBe(200);
    expect((await res.json()).written).toBe(0);
    expect(await count(ORG_A)).toBe(12);
  });

  it("mevcut noktayla çelişen değer reddedilir", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const csv = Buffer.from("Tarih;KPI;Değer\n01.01.2026;İlk geçiş verimi;77\n", "utf8");
    const res = await upload("c.csv", "commit", {}, csv);
    expect(res.status).toBe(400);
    expect((await res.json()).errors[0].row).toBe(2);
  });

  it("geniş format + açık eşleme (en) çalışır; org B ayrı", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoB);
    const mapping = JSON.stringify({ format: "wide", dateColumn: "date", valueColumns: ["Revenue", "Cost"], numberFormat: "en" });
    const res = await upload("wide-en.csv", "commit", { mapping });
    expect(res.status).toBe(200);
    expect((await res.json()).written).toBe(5);
    expect(await count(ORG_B, "Revenue")).toBe(2);
    expect(await count(ORG_A, "Revenue")).toBe(0);
  });

  it("dosya içi mükerrer, desteklenmeyen tür ve büyük dosya", async () => {
    nextHeaders.__setTestCookie(SESSION_COOKIE, ceoA);
    const dup = Buffer.from("Tarih,KPI,Değer\n2026-05-01,X,1\n2026-05-01,X,2\n", "utf8");
    expect((await upload("d.csv", "commit", {}, dup)).status).toBe(400);
    const form = new FormData();
    form.set("file", new File(["x"], "a.exe", { type: "application/octet-stream" }));
    expect((await POST(new NextRequest("http://localhost/api/datasets/upload", { method: "POST", body: form }))).status).toBe(400);
    const big = Buffer.alloc(2 * 1024 * 1024 + 10, "a");
    expect((await upload("big.csv", "commit", {}, big)).status).toBe(413);
  });
});
