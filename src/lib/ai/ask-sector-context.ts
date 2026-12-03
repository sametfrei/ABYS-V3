import type { GroundedEvidenceItem } from "@/lib/ai/provider";
import { getConfirmedBusinessProfile } from "@/lib/db/repos/business-context";
import { getSectorFocus } from "@/lib/db/repos/sector-intel";
import { getPack } from "@/lib/industry/packs";
import { getSector } from "@/lib/sectors";
import { dossierSources, resolveDossier } from "@/lib/sector-intel/catalog";

export type AskSectorEvidenceKind = "sector_profile" | "industry_pack" | "sector_reference";

export interface AskSectorEvidence extends GroundedEvidenceItem {
  kind: AskSectorEvidenceKind;
  evidenceLevel?: "verified" | "inference" | "hypothesis";
}

/**
 * Aynı sektör bağlamının yapılandırılmış özeti (yönetici brifingi için).
 * Kanıt metinleriyle aynı kaynaklardan ve aynı kurum filtresiyle üretilir;
 * ikinci bir sektör bağlamı sistemi değildir.
 */
export interface SectorContextSummary {
  profile: {
    industryPackId: string;
    industryPackLabel: string | null;
    profileVersion: number;
    packVersion: number;
    catalogPackVersion: number | null;
    subsector: string | null;
    /** Onaylı profil sürümü katalogdaki paket sürümünden farklıysa true. */
    packVersionMismatch: boolean;
  } | null;
  focus: {
    naceCode: string;
    naceNameTr: string;
    naceNameEn: string;
    scale: "micro" | "small" | "medium" | "large";
    operatingModel: "b2b" | "b2c" | "mixed" | "public";
    scope: "specific" | "shared" | "section";
    /** Yönetimin açıkça seçtiği öncelikler (seçilmediyse boş). */
    prioritiesSelected: boolean;
    priorities: { id: string; text: string; evidence: "verified" | "inference" | "hypothesis"; successKpi: string }[];
  } | null;
  fallbackSector: { id: string; label: string } | null;
}

export interface SectorContext {
  evidence: AskSectorEvidence[];
  summary: SectorContextSummary;
}

function add(
  items: AskSectorEvidence[],
  item: Omit<AskSectorEvidence, "ref">
): void {
  if (items.length >= 6) return;
  items.push({ ...item, ref: "" });
}

/**
 * Builds request-local sector context from explicitly selected/confirmed
 * organization settings. It never reads another tenant and never treats
 * industry benchmarks as measurements of the organization.
 *
 * Priority:
 * 1. Confirmed, versioned industry pack and its KPI definitions.
 * 2. Organization's saved NACE focus, business scale/model and priorities.
 * 3. Only source-backed verified sector facts plus clearly labelled
 *    inference/hypothesis from the selected dossier.
 * 4. Legacy organization sector as a low-detail fallback.
 */
export async function buildAskSectorEvidence(
  orgId: string,
  fallbackSectorId?: string | null
): Promise<AskSectorEvidence[]> {
  return (await loadSectorContext(orgId, fallbackSectorId)).evidence;
}

/** Kanıt listesi + yapılandırılmış özet; Ask ABYS ve günlük brifing ortak kullanır. */
export async function loadSectorContext(
  orgId: string,
  fallbackSectorId?: string | null
): Promise<SectorContext> {
  const [profile, focus] = await Promise.all([
    getConfirmedBusinessProfile(orgId),
    getSectorFocus(orgId),
  ]);

  const items: AskSectorEvidence[] = [];
  const summary: SectorContextSummary = { profile: null, focus: null, fallbackSector: null };

  if (profile) {
    const pack = getPack(profile.industryPackId);
    const subsector = pack?.subsectors.find((item) => item.id === profile.subsectorId);
    summary.profile = {
      industryPackId: profile.industryPackId,
      industryPackLabel: pack?.label ?? null,
      profileVersion: profile.version,
      packVersion: profile.industryPackVersion,
      catalogPackVersion: pack?.version ?? null,
      subsector: subsector?.label ?? profile.subsectorId ?? null,
      packVersionMismatch: Boolean(pack && pack.version !== profile.industryPackVersion),
    };
    add(items, {
      source: `Onaylı işletme profili · ${profile.industryPackId} · profil v${profile.version}`,
      kind: "sector_profile",
      evidenceLevel: "verified",
      text: [
        "Bu kurumun yönetici tarafından onaylanmış sektör profili:",
        `Sektör paketi: ${profile.industryPackId} (sürüm ${profile.industryPackVersion}).`,
        `Alt sektör: ${subsector?.label ?? profile.subsectorId ?? "seçilmemiş"}.`,
        `Sınıflandırma güveni: %${profile.confidence}.`,
        "Bu kayıt sektör yapılandırmasını doğrular; kurumun mevcut KPI performansını, riskini veya finansal sonucunu kanıtlamaz.",
      ].join("\n"),
    });

    if (pack && pack.version === profile.industryPackVersion) {
      const coreKpis = pack.kpis.filter((item) => item.priority === "core").slice(0, 7);
      if (coreKpis.length > 0) {
        add(items, {
          source: `Onaylı sektör KPI sözlüğü · ${pack.label} v${pack.version}`,
          kind: "industry_pack",
          evidenceLevel: "verified",
          text: [
            `Paket: ${pack.label} — ${pack.note}`,
            "Aşağıdakiler sektör KPI tanımı ve formülleridir; şirketin hesaplanmış değerleri değildir:",
            ...coreKpis.map((item) =>
              `- ${item.name} [${item.category}]: ${item.formula}; birim: ${item.unit}; gerekli alanlar: ${item.requiredFields.join(", ")}.` +
              (item.dataConditions ? ` Veri koşulu: ${item.dataConditions}` : "") +
              (item.definitionSource ? ` Tanım kaynağı: ${item.definitionSource}.` : "")
            ),
            ...(coreKpis.some((item) => item.definitionSource)
              ? ["Tanım kaynakları yalnızca formül tanımıdır; eşik veya sektör ortalaması değildir."]
              : []),
          ].join("\n"),
        });
      }
    } else if (pack) {
      add(items, {
        source: `Sektör paketi sürüm uyarısı · ${profile.industryPackId}`,
        kind: "industry_pack",
        evidenceLevel: "inference",
        text: `Onaylı profil ${profile.industryPackVersion} sürümünü kullanıyor; katalogda mevcut sürüm ${pack.version}. Sürüm eşleşmediğinden yeni KPI tanımları bu isteğe aktarılmadı.`,
      });
    }
  }

  if (focus) {
    const resolved = resolveDossier(focus.naceCode);
    if (resolved) {
      const { node, dossier, scope, scopeFrom } = resolved;
      const scaleLabels = { micro: "Mikro", small: "Küçük", medium: "Orta", large: "Büyük" } as const;
      const modelLabels = { b2b: "B2B", b2c: "B2C", mixed: "Karma", public: "Kamu" } as const;
      add(items, {
        source: `Kurum sektör odağı · NACE ${node.code}`,
        kind: "sector_profile",
        evidenceLevel: "verified",
        text: [
          `Seçilen faaliyet alanı: ${node.nameTr} (NACE ${node.code}).`,
          `İşletme ölçeği: ${scaleLabels[focus.scale]}.`,
          `İş modeli: ${modelLabels[focus.operatingModel]}.`,
          `Sektör dosyası kapsamı: ${scope === "specific" ? "sektöre/alt sektöre özel" : scope === "shared" ? "benzer alt sektör dosyasından paylaşılan" : "bölüm düzeyi"}${scopeFrom ? ` (${scopeFrom.nameTr})` : ""}.`,
          `Yönetimin seçtiği sektör öncelikleri: ${focus.priorities.length ? focus.priorities.join(", ") : "henüz seçilmemiş"}.`,
          "Bu ayarlar kurumun sektör odağını gösterir; aşağıdaki sektörel sorunlar otomatik olarak bu kurumda mevcut kabul edilmemelidir.",
        ].join("\n"),
      });

      const selected = focus.priorities.length
        ? dossier.problems.filter((problem) => focus.priorities.includes(problem.id))
        : dossier.problems.slice(0, 3);
      summary.focus = {
        naceCode: node.code,
        naceNameTr: node.nameTr,
        naceNameEn: node.nameEn,
        scale: focus.scale,
        operatingModel: focus.operatingModel,
        scope,
        // Kayıtlı öncelik kimliği dosyada artık yoksa "seçili" sayılmaz.
        prioritiesSelected: focus.priorities.length > 0 && selected.length > 0,
        priorities: selected.map((problem) => ({
          id: problem.id,
          text: problem.text,
          evidence: problem.evidence,
          successKpi: problem.successKpi,
        })),
      };
      if (selected.length > 0) {
        add(items, {
          source: `Sektörel sorun ve KPI bağlamı · NACE ${node.code}`,
          kind: "sector_reference",
          evidenceLevel: selected.some((problem) => problem.evidence === "hypothesis")
            ? "hypothesis"
            : selected.every((problem) => problem.evidence === "verified")
              ? "verified"
              : "inference",
          text: selected.map((problem) => [
            `[DOSYA KANIT DÜZEYİ: ${problem.evidence.toUpperCase()}] ${problem.text}`,
            `İş etkisi: ${problem.impact}`,
            `Olası neden: ${problem.cause}`,
            `Sektörel analiz/aksiyon: ${problem.action}`,
            `Başarı göstergesi: ${problem.successKpi}`,
          ].join("\n")).join("\n\n"),
        });
      }

      const verifiedSourceIds = new Set(
        selected
          .filter((problem) => problem.evidence === "verified")
          .flatMap((problem) => problem.sourceIds ?? [])
      );
      const refs = dossierSources(dossier)
        .filter((source) => verifiedSourceIds.has(source.id))
        .slice(0, 2);
      for (const source of refs) {
        add(items, {
          source: `Sektör kaynağı · ${source.publisher} · ${source.publishedAt}`,
          kind: "sector_reference",
          evidenceLevel: "verified",
          text: [
            source.name,
            `Yayın: ${source.publishedAt}; veri dönemi: ${source.dataPeriod}; coğrafya: ${source.geography}.`,
            `Kaynağın desteklediği bilgi: ${source.proves}`,
            source.note ? `Sınır/not: ${source.note}` : "",
            `Kaynak URL: ${source.url}`,
          ].filter(Boolean).join("\n"),
        });
      }

      if (items.length < 5 && dossier.kpis.length > 0) {
        add(items, {
          source: `Sektör KPI sözlüğü · NACE ${node.code}`,
          kind: "sector_reference",
          evidenceLevel: "inference",
          text: [
            "Aşağıdaki formüller sektör KPI sözlüğüdür; gerçek işletme değerleri değildir:",
            ...dossier.kpis.slice(0, 8).map((kpi) => `- ${kpi.name}: ${kpi.formula} (önem: ${kpi.why}).`),
            dossier.costDrivers.length ? `Maliyet sürücüleri: ${dossier.costDrivers.join(", ")}.` : "",
            dossier.decisions.length ? `Tipik yönetim kararları: ${dossier.decisions.join(", ")}.` : "",
            dossier.processes?.length ? `Değer zinciri/süreçler: ${dossier.processes.join(" → ")}.` : "",
          ].filter(Boolean).join("\n"),
        });
      }
    }
  }

  if (items.length === 0 && fallbackSectorId) {
    const sector = getSector(fallbackSectorId);
    if (sector) {
      summary.fallbackSector = { id: sector.id, label: sector.label };
      add(items, {
        source: `Organizasyon sektör seçimi · ${sector.label}`,
        kind: "sector_profile",
        evidenceLevel: "verified",
        text: [
          `Organizasyon ayarlarında seçili sektör: ${sector.label}.`,
          `Kapsam: ${sector.description}.`,
          `Sektör risk başlıkları: ${sector.riskCategories.map((risk) => risk.label).join(", ")}.`,
          `Olası veri kaynakları: ${sector.dataSources.join(", ")}.`,
          "Bu, organizasyonun sektör seçimidir; bu risklerin kurumda gerçekleştiğine dair kanıt değildir.",
        ].join("\n"),
      });
    }
  }

  return { evidence: items.slice(0, 6), summary };
}
