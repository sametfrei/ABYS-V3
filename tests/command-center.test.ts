import { describe, expect, it, vi } from "vitest";
import {
  deriveDataNotices,
  isCommandData,
  loadCommandCenter,
  nextTabIndexForKey,
  selectCriticalIntelligence,
  selectDecisionCenter,
  selectExecutiveOverview,
  selectRiskCenter,
  type CommandData,
  type FetchLike,
} from "@/lib/command-center/model";

const improved = {
  result: "improved",
  note: "Satış toparlandı",
  lesson: "Hızlı aksiyon işe yaradı",
};

const unchanged = {
  result: "unchanged",
  note: "Etki nötr kaldı",
  lesson: null,
};

const worsened = {
  result: "worsened",
  note: "Nakit sıkıştı",
  lesson: "Ödeme planı gecikti",
};

const data: CommandData = {
  brief: {
    caseId: "case-a",
    currentCondition: "Satış düşüşü",
    businessImpact: "Çeyreklik ciro riski",
    nextDevelopment: "Talep daralması (30 gün)",
    recommendedAction: "Fiyat promosyonunu başlat",
    confidence: 78,
    confidenceRationale: "İki bağımsız kaynak aynı yönü gösteriyor.",
    topEvidence: [{ fact: "Sipariş hacmi %12 düştü", reliability: "verified" }],
  },
  calibration: null,
  decisions: [
    { id: "decision-critical", title: "Kritik karar", severity: "critical", confidence: 90 },
    { id: "decision-warning", title: "Uyarı kararı", severity: "warning", confidence: 70 },
    { id: "decision-info", title: "Bilgi kararı", severity: "info", confidence: 55 },
  ],
  decisionsTotal: 3,
  signals: {
    bySeverity: { critical: 2, warning: 1, info: 3 },
    top: [
      { id: "signal-critical", title: "Kritik sinyal", severity: "critical" },
      { id: "signal-warning", title: "Uyarı sinyali", severity: "warning" },
      { id: "signal-info", title: "Bilgi sinyali", severity: "info" },
    ],
    total: 6,
  },
  actions: {
    byStatus: { open: 2, in_progress: 1, done: 4 },
    open: [
      {
        id: "action-overdue",
        title: "Geciken aksiyon",
        owner: "Operasyon",
        status: "open",
        overdue: true,
        overdueDays: 4,
      },
      {
        id: "action-open",
        title: "Yaklaşan aksiyon",
        owner: "Operasyon",
        status: "in_progress",
        overdue: false,
        overdueDays: null,
      },
    ],
    openTotal: 3,
    overdueCount: 1,
  },
  outcomes: [improved, worsened, unchanged],
  outcomesImprovedTotal: 1,
  outcomesWorsened: [worsened],
  outcomesWorsenedTotal: 1,
  outcomesNonWorsened: [improved, unchanged],
  outcomesNonWorsenedTotal: 2,
  lastActivityAt: "2026-11-30T10:00:00Z",
};

const emptyData: CommandData = {
  brief: null,
  calibration: null,
  decisions: [],
  decisionsTotal: 0,
  signals: { bySeverity: {}, top: [], total: 0 },
  actions: { byStatus: {}, open: [], openTotal: 0, overdueCount: 0 },
  outcomes: [],
  outcomesImprovedTotal: 0,
  outcomesWorsened: [],
  outcomesWorsenedTotal: 0,
  outcomesNonWorsened: [],
  outcomesNonWorsenedTotal: 0,
  lastActivityAt: null,
};

describe("Executive Overview modülü", () => {
  it("brifing ve kalibrasyonu döndürür", () => {
    const content = selectExecutiveOverview(data);
    expect(content.brief?.caseId).toBe("case-a");
    expect(content.brief?.recommendedAction).toBe("Fiyat promosyonunu başlat");
    expect(content.calibration).toBeNull();
  });

  it("can güvenliği alanını tanır, bilinmeyen değeri reddeder", () => {
    const withHazards = (safetyHazards: unknown) => ({ ...data, brief: { ...data.brief, safetyHazards } });
    expect(isCommandData(withHazards(["chemical"]))).toBe(true);
    expect(isCommandData(withHazards([]))).toBe(true);
    expect(isCommandData(withHazards(["bilinmeyen"]))).toBe(false);
  });

  it("açık brifing yoksa boş içerik döndürür", () => {
    expect(selectExecutiveOverview(emptyData)).toEqual({ brief: null, calibration: null });
  });

  it("yalnızca kendi sorumluluğundaki alanları taşır", () => {
    const content = selectExecutiveOverview(data);
    expect(content).not.toHaveProperty("decisions");
    expect(content).not.toHaveProperty("signals");
    expect(content).not.toHaveProperty("actions");
    expect(content).not.toHaveProperty("outcomes");
  });
});

describe("Critical Intelligence modülü", () => {
  it("yalnızca kritik ve uyarı sinyallerini seçer", () => {
    const content = selectCriticalIntelligence(data);
    expect(content.signals.map((signal) => signal.id)).toEqual([
      "signal-critical",
      "signal-warning",
    ]);
    expect(content.signals.some((signal) => signal.severity === "info")).toBe(false);
  });

  it("karar, aksiyon veya sonuç listesi taşımaz", () => {
    const content = selectCriticalIntelligence(data);
    expect(content).not.toHaveProperty("decisions");
    expect(content).not.toHaveProperty("actions");
    expect(content).not.toHaveProperty("outcomes");
  });

  it("başka kurumdan sinyal sızdırmaz", () => {
    expect(selectCriticalIntelligence(emptyData).signals).toEqual([]);
  });
});

describe("Decision Center modülü", () => {
  it("açık kararları ve kötüleşmeyen sonuçları seçer", () => {
    const content = selectDecisionCenter(data);
    expect(content.decisions.map((decision) => decision.id)).toEqual([
      "decision-critical",
      "decision-warning",
      "decision-info",
    ]);
    expect(content.decisionsTotal).toBe(3);
    expect(content.outcomes.map((outcome) => outcome.result)).toEqual([
      "improved",
      "unchanged",
    ]);
    expect(content.outcomesTotal).toBe(2);
    expect(content.outcomes.some((outcome) => outcome.result === "worsened")).toBe(false);
  });

  it("sunucu alt listeleri yoksa sonuçlardan güvenli türetir", () => {
    const legacy = { ...data, outcomesNonWorsened: undefined, outcomesNonWorsenedTotal: undefined };
    const content = selectDecisionCenter(legacy);
    expect(content.outcomes.map((outcome) => outcome.result)).toEqual([
      "improved",
      "unchanged",
    ]);
    expect(content.outcomesTotal).toBe(2);
  });

  it("başka kurumdan karar veya sonuç sızdırmaz", () => {
    expect(selectDecisionCenter(emptyData)).toMatchObject({
      decisions: [],
      decisionsTotal: 0,
      outcomes: [],
      outcomesTotal: 0,
    });
  });
});

describe("Risk Center modülü", () => {
  it("risk dağılımını, geciken aksiyonları ve kötüleşen sonuçları seçer", () => {
    const content = selectRiskCenter(data);
    expect(content.bySeverity).toEqual({ critical: 2, warning: 1, info: 3 });
    expect(content.signalsTotal).toBe(6);
    expect(content.overdueActions.map((action) => action.id)).toEqual(["action-overdue"]);
    expect(content.overdueTotal).toBe(1);
    expect(content.worsenedOutcomes).toEqual([worsened]);
    expect(content.worsenedTotal).toBe(1);
  });

  it("karar ve sinyal satır listesi taşımaz", () => {
    const content = selectRiskCenter(data);
    expect(content).not.toHaveProperty("decisions");
    expect(content).not.toHaveProperty("signals");
    expect(content).not.toHaveProperty("outcomes");
  });

  it("başka kurumdan risk verisi sızdırmaz", () => {
    expect(selectRiskCenter(emptyData)).toMatchObject({
      bySeverity: {},
      signalsTotal: 0,
      overdueActions: [],
      overdueTotal: 0,
      worsenedOutcomes: [],
      worsenedTotal: 0,
    });
  });
});

describe("Komuta merkezi sekme klavyesi", () => {
  it("ArrowRight ve ArrowLeft başa/sona sarar", () => {
    expect(nextTabIndexForKey("ArrowRight", 0, 4)).toBe(1);
    expect(nextTabIndexForKey("ArrowRight", 3, 4)).toBe(0);
    expect(nextTabIndexForKey("ArrowLeft", 0, 4)).toBe(3);
    expect(nextTabIndexForKey("ArrowLeft", 2, 4)).toBe(1);
  });

  it("Home ve End ilk/son sekmeye gider", () => {
    expect(nextTabIndexForKey("Home", 2, 4)).toBe(0);
    expect(nextTabIndexForKey("End", 1, 4)).toBe(3);
  });

  it("ilgisiz tuşları ve boş sekmeyi yok sayar", () => {
    expect(nextTabIndexForKey("Enter", 1, 4)).toBeNull();
    expect(nextTabIndexForKey("Tab", 1, 4)).toBeNull();
    expect(nextTabIndexForKey("ArrowRight", 0, 0)).toBeNull();
  });

  it("geçersiz aktif indekste ilk sekmeden başlar", () => {
    expect(nextTabIndexForKey("ArrowRight", -1, 4)).toBe(1);
    expect(nextTabIndexForKey("ArrowLeft", 9, 4)).toBe(3);
  });
});

describe("loadCommandCenter hata güvenliği", () => {
  it("geçerli JSON yanıtını doğrular ve döndürür", async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const fetchImpl: FetchLike = async (input, init) => {
      calls.push({ input, init });
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const result = await loadCommandCenter({ fetchImpl });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.brief?.caseId).toBe("case-a");
    expect(calls[0]?.input).toBe("/api/command-center");
    expect(calls[0]?.init?.cache).toBe("no-store");
  });

  it("HTTP hata durumunu güvenli sonuç olarak döndürür", async () => {
    const fetchImpl: FetchLike = async () => new Response("unavailable", { status: 503 });
    await expect(loadCommandCenter({ fetchImpl })).resolves.toEqual({
      ok: false,
      reason: "http",
      status: 503,
    });
  });

  it("ağ hatasını yakalar", async () => {
    const fetchImpl: FetchLike = async () => {
      throw new Error("offline");
    };
    await expect(loadCommandCenter({ fetchImpl })).resolves.toEqual({
      ok: false,
      reason: "network",
    });
  });

  it("geçersiz JSON yanıtını reddeder", async () => {
    const fetchImpl: FetchLike = async () => new Response("{bozuk-json", { status: 200 });
    await expect(loadCommandCenter({ fetchImpl })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("UI sözleşmesine uymayan JSON yanıtını reddeder", async () => {
    const fetchImpl: FetchLike = async () =>
      new Response(JSON.stringify({ decisions: "karar-değil" }), { status: 200 });
    await expect(loadCommandCenter({ fetchImpl })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("zaman aşımında yükleme sonsuza kadar askıda kalmaz", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl: FetchLike = (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });

      const pending = loadCommandCenter({ fetchImpl, timeoutMs: 25 });
      await vi.advanceTimersByTimeAsync(25);
      await expect(pending).resolves.toEqual({ ok: false, reason: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("yanıt sözleşmesi eksik alanları reddeder", () => {
    expect(isCommandData(data)).toBe(true);
    expect(isCommandData(null)).toBe(false);
    expect(isCommandData({ brief: null })).toBe(false);
    expect(isCommandData({ ...data, actions: undefined })).toBe(false);
  });
});

describe("Veri durumu bildirimleri", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  const healthy = {
    lastObservationAt: "2026-11-29T12:00:00Z",
    lastSuccessfulSyncAt: "2026-11-29T12:00:00Z",
    failingConnectors: 0,
    pipelineFailures: 0,
    pendingQualityIssues: 0,
    ai: "configured" as const,
  };

  it("sağlıklı durumda bildirim üretmez", () => {
    expect(deriveDataNotices(healthy, now)).toEqual([]);
    expect(deriveDataNotices(undefined, now)).toEqual([]);
  });

  it("boş veri, bayat veri, başarısız senkron, hat hatası, karantina ve AI yokluğunu ayrı söyler", () => {
    expect(deriveDataNotices({ ...healthy, lastObservationAt: null, lastSuccessfulSyncAt: null }, now).map((n) => n.kind)).toEqual(["no_data"]);
    // Senkron başarılı ama KPI gözlemi yok: veri var, eksik olan KPI eşlemesi ("veri bağlayın" denmez).
    expect(deriveDataNotices({ ...healthy, lastObservationAt: null }, now)).toEqual([
      expect.objectContaining({ kind: "no_kpi_mapping", severity: "info" }),
    ]);
    expect(deriveDataNotices({ ...healthy, lastObservationAt: "2026-11-20T12:00:00Z" }, now)).toEqual([
      expect.objectContaining({ kind: "stale_data", value: 10 }),
    ]);
    const all = deriveDataNotices(
      { ...healthy, failingConnectors: 2, pipelineFailures: 1, pendingQualityIssues: 5, ai: "not_configured" },
      now
    );
    expect(all.map((n) => n.kind)).toEqual(["sync_failed", "pipeline_failed", "quality_pending", "ai_unavailable"]);
    expect(all[0]).toMatchObject({ severity: "critical", value: 2 });
  });

  it("erişilemeyen AI'ı yapılandırılmamış AI'dan ayırır", () => {
    expect(deriveDataNotices({ ...healthy, ai: "unreachable" }, now)).toEqual([
      expect.objectContaining({ kind: "ai_unreachable", severity: "warning" }),
    ]);
    expect(deriveDataNotices({ ...healthy, ai: "deterministic" }, now).map((n) => n.kind)).toEqual(["ai_unavailable"]);
  });

  it("tanımsız KPI aykırılıklarını tanım akışına yönlendirir", () => {
    const notices = deriveDataNotices(
      { ...healthy, undefinedKpis: { total: 3, labels: ["İade oranı / %", "Ciro"] } },
      now
    );
    expect(notices).toEqual([
      {
        kind: "kpi_undefined",
        severity: "info",
        value: 3,
        subject: "İade oranı / %",
        href: "/dashboard/kpi?define=%C4%B0ade%20oran%C4%B1%20%2F%20%25",
      },
    ]);
    expect(deriveDataNotices({ ...healthy, undefinedKpis: { total: 0, labels: [] } }, now)).toEqual([]);
    expect(isCommandData({ ...data, dataStatus: { ...healthy, undefinedKpis: { total: 1, labels: ["x"] } } })).toBe(true);
    expect(isCommandData({ ...data, dataStatus: { ...healthy, undefinedKpis: { total: 1, labels: [1] } } })).toBe(false);
  });

  it("bildirim bağlantısı yalnızca hedef sayfayı kullanabilen role açılır", async () => {
    const { canFollowNotice } = await import("../src/lib/command-center/model");
    const kpi = { href: "/dashboard/kpi?define=Ciro" };
    const connectors = { href: "/dashboard/connectors" };
    const operations = { href: "/dashboard/operations" };
    expect(canFollowNotice(kpi, "ceo")).toBe(true);
    expect(canFollowNotice(kpi, "board")).toBe(false);
    expect(canFollowNotice(kpi, "auditor")).toBe(false);
    expect(canFollowNotice(connectors, "data_admin")).toBe(true);
    expect(canFollowNotice(connectors, "ceo")).toBe(false);
    expect(canFollowNotice(operations, "board")).toBe(true);
    expect(canFollowNotice(operations, null)).toBe(false);
  });

  it("sinyal KPI başlık parçaları şemada doğrulanır", () => {
    const withKpi = (kpi: unknown) => ({
      ...data,
      signals: { ...data.signals, top: [{ id: "s", title: "t", severity: "info", kpi }] },
    });
    expect(isCommandData(withKpi({ classification: "risk", label: "Ciro", direction: "below", score: 4.2 }))).toBe(true);
    expect(isCommandData(withKpi(null))).toBe(true);
    expect(isCommandData(withKpi({ classification: "risk", label: "Ciro", direction: "sideways", score: 4.2 }))).toBe(false);
  });

  it("sektör odağı yoksa ilk kullanım akışına yönlendirir; varsa bildirim yok", () => {
    expect(deriveDataNotices({ ...healthy, sectorFocus: false }, now)).toEqual([
      expect.objectContaining({ kind: "sector_focus_missing", href: "/dashboard/sector-intel" }),
    ]);
    expect(deriveDataNotices({ ...healthy, sectorFocus: true }, now)).toEqual([]);
    expect(isCommandData({ ...data, dataStatus: { ...healthy, sectorFocus: "x" } })).toBe(false);
  });

  it("6 günlük veri bayat sayılmaz (eşik 7 gün)", () => {
    expect(deriveDataNotices({ ...healthy, lastObservationAt: "2026-11-24T13:00:00Z" }, now)).toEqual([]);
  });

  it("şema doğrulaması bozuk veri durumunu reddeder", () => {
    expect(isCommandData({ ...data, dataStatus: healthy })).toBe(true);
    expect(isCommandData({ ...data, dataStatus: { ...healthy, ai: "maybe" } })).toBe(false);
  });
});

describe("Fırsatlar", () => {
  it("Critical Intelligence fırsatları ayrı ve gerçek toplamla taşır", () => {
    const withOpp = {
      ...data,
      opportunities: { total: 7, top: [{ id: "o1", title: "Hedef aşıldı", severity: "info" }] },
    };
    expect(isCommandData(withOpp)).toBe(true);
    const content = selectCriticalIntelligence(withOpp);
    expect(content.opportunities.map((o) => o.id)).toEqual(["o1"]);
    expect(content.opportunitiesTotal).toBe(7);
  });

  it("fırsat alanı yoksa boş döner; bozuk fırsat şeması reddedilir", () => {
    expect(selectCriticalIntelligence(data)).toMatchObject({ opportunities: [], opportunitiesTotal: 0 });
    expect(isCommandData({ ...data, opportunities: { total: "7", top: [] } })).toBe(false);
  });
});
