import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { rmSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Masaüstü ERP12 kurulum ucu: anahtar denetimi ve şablon bağlantılarının tekil oluşturulması. İzole PGlite. */
const dir = path.join(os.tmpdir(), `abys-erp12-install-${process.pid}-${randomUUID()}`);
process.env.ABYS_DB_DIR = dir;
const TOKEN = "t".repeat(64);
const saved = { ...process.env };
process.env.ABYS_CONN_ERP12 = "Server=127.0.0.1,1;Database=x;User Id=u;Password=p;Encrypt=false";
process.env.ABYS_CONNECTOR_SECRET_STRICT_SCOPE = "0";

const { migrate, getDb } = await import("../src/lib/db/client");
const { listConnectorConfigs } = await import("../src/lib/db/repos/connectors");
const { ensureErp12Connectors, resolveDesktopOrgId } = await import("../src/lib/connectors/erp12-install");
const { ERP12_TEMPLATES } = await import("../src/lib/connectors/templates/erp12-sqlserver");
const { GET, POST } = await import("../src/app/api/desktop/erp12/route");

const req = (method: string, token?: string) =>
  new NextRequest("http://127.0.0.1/api/desktop/erp12", { method, headers: token ? { "x-abys-desktop-token": token } : {} });

beforeAll(async () => {
  await migrate();
});
afterAll(async () => {
  process.env = saved;
  await getDb().close();
  rmSync(dir, { recursive: true, force: true });
});

describe("/api/desktop/erp12", () => {
  it("masaüstü anahtarı tanımlı değilse uç yoktur; yanlış anahtar reddedilir", async () => {
    delete process.env.ABYS_DESKTOP_TOKEN;
    expect((await GET(req("GET", TOKEN))).status).toBe(404);
    process.env.ABYS_DESKTOP_TOKEN = TOKEN;
    expect((await GET(req("GET"))).status).toBe(403);
    expect((await POST(req("POST", "x".repeat(64)))).status).toBe(403);
    expect((await GET(req("GET", TOKEN))).status).toBe(200);
  });

  it("kurum yoksa açık hata; tek kök kurumda üç bağlantıyı bir kez oluşturur", async () => {
    process.env.ABYS_DESKTOP_TOKEN = TOKEN;
    const none = await POST(req("POST", TOKEN));
    expect(none.status).toBe(400);
    expect(await none.json()).toEqual({ error: "no_org" });
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ('org-dukkan','Dükkan','retail')");
    expect(await resolveDesktopOrgId()).toBe("org-dukkan");
    const first = await ensureErp12Connectors("org-dukkan");
    const second = await ensureErp12Connectors("org-dukkan");
    expect(second).toEqual(first);
    const configs = await listConnectorConfigs("org-dukkan");
    expect(configs.map((c) => c.name).sort()).toEqual(ERP12_TEMPLATES.map((t) => t.name).sort());
    expect(configs.every((c) => c.connectorId === "sqlserver" && c.scheduleIntervalMinutes !== null)).toBe(true);
  });

  it("betikle (ASCII adla) kurulmuş bağlantılar yeniden kullanılır, kopya açılmaz", async () => {
    const { createConnectorConfig } = await import("../src/lib/db/repos/connectors");
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ('org-betik','Betik','retail')");
    const template = ERP12_TEMPLATES.find((t) => t.key === "sales")!;
    const legacy = await createConnectorConfig({
      orgId: "org-betik", connectorId: "sqlserver", name: "ERP12 gunluk urun satislari",
      config: template.config, createdBy: "betik", scheduleIntervalMinutes: 30,
    });
    const legacyConfig = { ...template.config, query: "SELECT TOP (4000) eski_sorgu FROM dbo.FIS WHERE x >= ISNULL(@p1, GETDATE())" };
    const { approveConnectorMapping, getConnectorConfig } = await import("../src/lib/db/repos/connectors");
    await approveConnectorMapping({
      orgId: "org-betik", configId: legacy, expectedVersion: 1, config: legacyConfig as never,
      changeSummary: "eski sürüm", actor: "betik", audit: { type: "t", summary: "t", detail: "t" },
    });
    const ids = await ensureErp12Connectors("org-betik");
    expect(ids.sales).toBe(legacy);
    expect((await listConnectorConfigs("org-betik")).length).toBe(ERP12_TEMPLATES.length);
    // Eski şablonla kurulmuş bağlantı güncel şablona yükseltilir (sürüm geçmişiyle).
    const upgraded = (await getConnectorConfig("org-betik", legacy))!;
    expect(upgraded.configVersion).toBe(3);
    expect(upgraded.config).toEqual(template.config);
    await ensureErp12Connectors("org-betik");
    expect((await getConnectorConfig("org-betik", legacy))!.configVersion).toBe(3);
  });

  it("birden fazla kök kurumda kurulum yapılmaz", async () => {
    await getDb().query("INSERT INTO organizations (id, name, sector_id) VALUES ('org-ikinci','İkinci','retail')");
    await expect(resolveDesktopOrgId()).rejects.toThrow(/multiple_orgs/);
  });
});
