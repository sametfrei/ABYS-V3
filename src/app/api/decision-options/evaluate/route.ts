import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { parseBody } from "@/lib/validation";
import { evaluateOptions, validateInputs } from "@/lib/decision-options";
import { localizedError, permissionDenied, apiErrorText, localizedServerText } from "@/lib/api-i18n";

const criterionSchema = z.object({
  id: z.string().trim().min(1).max(50),
  label: z.string().trim().min(1).max(100),
  direction: z.enum(["maximize", "minimize"]),
  weight: z.number().positive().max(1_000_000),
});

const optionSchema = z.object({
  id: z.string().trim().min(1).max(50),
  label: z.string().trim().min(1).max(100),
  scores: z.record(z.string(), z.number().finite()),
});

const bodySchema = z.object({
  criteria: z.array(criterionSchema).min(1).max(8),
  options: z.array(optionSchema).min(2).max(50),
});

/**
 * POST /api/decision-options/evaluate — çok kriterli seçenek değerlendirmesi.
 * Girdi şeması doğrulanır; eksik/tekrarlı kriter-skora izin verilmez.
 * Sayısal sonuç tamamen deterministiktir; oturum org'una yazma yapmaz.
 */
export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) {
    return localizedError(req, "api.auth.sessionRequired", 401);
  }
  if (!hasPermission(session.role, "run_analysis")) {
    return await permissionDenied("run_analysis");
  }

  const parsed = await parseBody(req, bodySchema);
  if (!parsed.ok) return parsed.response;

  const issues = validateInputs(parsed.data.criteria, parsed.data.options);
  if (issues.length > 0) {
    return NextResponse.json(
      { error: await apiErrorText("api.err.invalidInput", { value: (await Promise.all(issues.map(async (i) => `${i.path}: ${await localizedServerText(i.message)}`))).join("; ") }) },
      { status: 400 }
    );
  }

  const result = evaluateOptions(parsed.data.criteria, parsed.data.options);
  return NextResponse.json({
    ...result,
    provenance: {
      engine: "decision-options.ts (min-max normalizasyon + Pareto baskınlığı)",
      criteria: parsed.data.criteria.length,
      options: parsed.data.options.length,
      calculatedAt: new Date().toISOString(),
    },
  });
}
