import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { getDb, migrate } from "@/lib/db/client";
import { getSession } from "@/lib/auth/core";
import { hasPermission, permissionError } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { getSector, type SectorId } from "@/lib/sectors";
import { getTemplates, getTemplate, runComparison, scenarioInputIssues } from "@/lib/scenario-engine";
import { runMonteCarlo } from "@/lib/scenario-simulation";
import { listLatestNumericKpis } from "@/lib/db/repos/kpi-values";
import { bindScenarioVariables } from "@/lib/scenario-bindings";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { localizedError } from "@/lib/api-i18n";

/**
 * Senaryo Laboratuvarı (master plan md.13).
 * GET: sektörün şablonları + kayıtlı senaryolar.
 * POST: deterministik karşılaştırma çalıştırır (taban/iyimser/kötümser),
 *       duyarlılık üretir ve isteğe bağlı kaydeder.
 * Sayılar KODDA hesaplanır; hiçbir dil modeli sayı üretmez.
 */

export async function GET(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return NextResponse.json({ error: permissionError("view_decisions") }, { status: 403 });
  }

  const sectorId = (req.nextUrl.searchParams.get("sectorId") ?? "other") as SectorId;
  const sector = getSector(sectorId);
  if (!sector) return localizedError(req, "api.scenarios.invalidSector", 400);

  await migrate();
  const [saved, latestKpis] = await Promise.all([
    getDb().query(
      `SELECT id, name, sector_id, template_id, inputs, results, formula_text, created_by, created_at
       FROM scenarios WHERE org_id = $1 AND sector_id = $2 ORDER BY created_at DESC LIMIT 20`,
      [session.orgId, sectorId]
    ),
    listLatestNumericKpis(session.orgId),
  ]);

  return NextResponse.json({
    templates: getTemplates(sector.id).map((t) => {
      // Dönem uyumsuz ölçümler birlikte bağlanmaz (fail-closed); nedeni ayrıca döner.
      const bound = bindScenarioVariables(t.variables, latestKpis);
      return {
      id: t.id,
      label: t.label,
      description: t.description,
      variables: t.variables,
      formulaText: t.formulaText,
      limitations: t.limitations,
      en: t.en ?? null,
      // Gerçek KPI ile birebir eşleşen değişkenler; eşleşmeyenler null.
      bindings: bound.bindings,
      // Bağlama null ise nedeni: dönem/kapsam uyumsuzluğu veya belirsiz seri.
      bindingPeriodMismatch: bound.periodMismatch,
      bindingScopeMismatch: bound.scopeMismatch,
      bindingAmbiguous: bound.ambiguous,
      };
    }),
    saved: saved.rows,
  });
}

export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "run_analysis")) {
    return NextResponse.json({ error: permissionError("run_analysis") }, { status: 403 });
  }

  let body: {
    sectorId?: string;
    templateId?: string;
    inputs?: Record<string, number>;
    save?: boolean;
    name?: string;
    caseId?: string;
    simulate?: boolean;
    samples?: number;
    seed?: number;
    /** Açıkça true ise, birebir alias eşleşen değişkenler gerçek KPI'dan gelir. */
    useMeasuredValues?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return localizedError(req, "api.scenarios.invalidBody", 400);
  }

  const sector = getSector(body.sectorId);
  if (!sector) return localizedError(req, "api.scenarios.invalidSector", 400);
  const template = getTemplate(sector.id, body.templateId ?? "");
  if (!template) return localizedError(req, "api.scenarios.templateNotFound", 400);

  // Girdiler sayısal ve şablon sınırları içinde olmalı (deterministik güvenlik).
  // `useMeasuredValues` yalnızca açıkça istendiğinde devreye girer ve yalnızca
  // birebir alias eşleşen KPI'ları kullanır; aksi halde kullanıcı/varsayılan.
  const useMeasuredValues = body.useMeasuredValues === true;
  const latestKpis = useMeasuredValues ? await listLatestNumericKpis(session.orgId) : [];
  const bound = useMeasuredValues ? bindScenarioVariables(template.variables, latestKpis) : null;
  const bindings = bound?.bindings ?? {};
  // Veri gerektiren değişkenler şablon varsayılanına düşmez: ölçülen KPI veya
  // açık kullanıcı girdisi yoksa sonuç üretilmez (sahte sonuç yok).
  const missing = template.variables.filter(
    (v) => v.requiresData && !bindings[v.id] && body.inputs?.[v.id] == null
  );
  if (missing.length > 0) {
    return NextResponse.json(
      {
        error: `Yetersiz veri: ${missing.map((v) => v.label).join(", ")} için ölçülen KPI veya kendi değerinizi girin.`,
        code: "insufficient_data",
        missing: missing.map((v) => ({ id: v.id, label: v.label, unit: v.unit, kpiAliases: v.kpiAliases ?? [] })),
        // Ölçümler eşleşti ama dönem/kapsam uyumsuz ya da seri belirsizdi: kullanılmadı.
        periodMismatch: bound?.periodMismatch ?? null,
        scopeMismatch: bound?.scopeMismatch ?? null,
        ambiguous: bound?.ambiguous ?? [],
      },
      { status: 422 }
    );
  }
  const inputs: Record<string, number> = {};
  const inputOrigins: Record<
    string,
    | {
        kind: "measured_kpi";
        kpiLabel: string;
        observedAt: string;
        numericPoints: number;
        sourceLabels: string[];
        period: string | null;
        datasetId: string | null;
        entity: string | null;
        externalId: string | null;
        clamped: boolean;
      }
    | { kind: "user_input" | "template_default"; clamped: boolean }
  > = {};
  // Payda (positive) alanları HAM değer üzerinden, kırpmadan önce denetlenir:
  // 0/negatif değer min sınırına kırpılarak sessizce "kurtarılmaz".
  const rawInvalid: { id: string; reason: "zero_denominator" }[] = [];
  for (const v of template.variables) {
    const binding = bindings[v.id];
    const raw = Number(binding ? binding.value : body.inputs?.[v.id] ?? v.value);
    if (!Number.isFinite(raw)) {
      return NextResponse.json({ error: `${v.label} sayısal olmalı.` }, { status: 400 });
    }
    if (v.positive && !(raw > 0)) rawInvalid.push({ id: v.id, reason: "zero_denominator" });
    const clampedValue = Math.max(v.min, Math.min(v.max, raw));
    inputs[v.id] = clampedValue;
    inputOrigins[v.id] = binding
      ? {
          kind: "measured_kpi",
          kpiLabel: binding.kpiLabel,
          observedAt: binding.observedAt,
          numericPoints: binding.numericPoints,
          sourceLabels: binding.sourceLabels,
          period: binding.period,
          datasetId: binding.datasetId,
          entity: binding.entity,
          externalId: binding.externalId,
          clamped: clampedValue !== raw,
        }
      : {
          kind: body.inputs?.[v.id] !== undefined ? "user_input" : "template_default",
          clamped: clampedValue !== raw,
        };
  }

  // Payda 0 veya tutarsız girdi (ör. dolu > kullanılabilir yatak-gün): sonuç,
  // Monte Carlo veya kayıt üretilmez; sıfıra bölmeden sessiz sayı yok.
  const invalid = rawInvalid.length > 0 ? rawInvalid : scenarioInputIssues(template, inputs);
  if (invalid.length > 0) {
    const labelOf = (id: string) => template.variables.find((v) => v.id === id)?.label ?? id;
    return NextResponse.json(
      {
        error: `Yetersiz veri: ${[...new Set(invalid.map((i) => labelOf(i.id)))].join(", ")} için geçerli değer gerekli (payda 0 olamaz, değerler tutarlı olmalı).`,
        code: "insufficient_data",
        missing: [],
        invalid: invalid.map((i) => ({ id: i.id, label: labelOf(i.id), reason: i.reason, origin: inputOrigins[i.id]?.kind ?? null })),
      },
      { status: 422 }
    );
  }

  const { runs, sensitivity } = runComparison(template, inputs);
  const simulation =
    body.simulate === true
      ? runMonteCarlo(template, inputs, {
          samples: typeof body.samples === "number" ? body.samples : undefined,
          seed: typeof body.seed === "number" ? body.seed : undefined,
        })
      : null;
  const calculatedAt = new Date().toISOString();

  let scenarioId: string | null = null;
  if (body.save) {
    await migrate();
    scenarioId = randomBytes(8).toString("hex");
    await getDb().query(
      `INSERT INTO scenarios (id, org_id, sector_id, template_id, name, inputs, results, formula_text, created_by, case_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        scenarioId,
        session.orgId,
        sector.id,
        template.id,
        (typeof body.name === "string" ? body.name.trim() : "") || template.label,
        JSON.stringify(inputs),
        JSON.stringify(runs),
        template.formulaText,
        session.displayName,
        typeof body.caseId === "string" ? body.caseId : null,
      ]
    );
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.displayName,
      type: "scenario_saved",
      summary: `Senaryo kaydedildi: ${body.name ?? template.label}`,
      detail: scenarioId,
    });
  }

  return NextResponse.json({
    scenarioId,
    runs,
    sensitivity,
    simulation,
    inputOrigins,
    // İzlenebilirlik paketi — her sonuçla birlikte döner (md.13 şartı)
    provenance: {
      templateId: template.id,
      formulaText: template.formulaText,
      limitations: template.limitations,
      engine: "deterministic (scenario-engine.ts)",
      calculatedAt,
      note: "Sayısal sonuçlar kodda hesaplanır; dil modeli sayı üretmez.",
    },
  });
}
