import { getKpiSeries, loadKpiSources } from "@/lib/db/repos/forecast";
import { mergeContractsByLabel } from "@/lib/db/repos/kpi-series-merge";
import { classifyLabelScope } from "@/lib/db/repos/kpi-series-scope";
import { matchKpiLabels } from "./kpi-label-match";

/**
 * Ask ABYS KPI kanıtı. Soruda kurumun bir KPI etiketi geçiyorsa son değer
 * kaynak kapsamıyla birlikte döner:
 * - tek kaynak: tek değer + kaynak adı
 * - açık birleştirme sözleşmesi: birleşik seri olduğu belirtilir
 * - sözleşmesiz birden fazla konnektör: her kaynak ayrı listelenir ve tek
 *   kurumsal değer olmadığı açıkça söylenir (değerler birleştirilmez)
 * Tüm sorgular oturumdan gelen `orgId` ile sınırlıdır.
 */

export interface AskKpiStatement {
  label: "fact" | "inference";
  text: string;
  source: string;
}

export interface AskKpiEvidence {
  answer: string;
  statements: AskKpiStatement[];
  sources: { kind: "kpi_series"; ref: string; title: string }[];
}

const ORG_SOURCE_LABEL = "Kurum (elle giriş / dosya)";
const MAX_LABELS = 3;

function latest(values: number[], timestamps: string[]): { value: number; at: string } | null {
  if (values.length === 0) return null;
  return { value: values[values.length - 1], at: timestamps[timestamps.length - 1] };
}

export async function buildAskKpiEvidence(orgId: string, question: string): Promise<AskKpiEvidence | null> {
  const allSources = await loadKpiSources(orgId);
  // TR–EN eşleştirme: birebir etiket, paket TR↔EN adı veya kavram sözlüğü.
  // Yalnızca kurumun kayıtlı etiketleri döner; eşleşme yoksa sayı üretilmez.
  const matches = matchKpiLabels(question, [...allSources.keys()], MAX_LABELS);
  const labels = matches.map((m) => m.label);
  if (labels.length === 0) return null;

  const contracts = await mergeContractsByLabel(orgId);
  const statements: AskKpiStatement[] = [];
  for (const m of matches) {
    if (m.via === "label") continue;
    statements.push({
      label: "inference",
      text: `Soru, kayıtlı "${m.label}" KPI'sıyla eşleştirildi (${m.via === "pack_alias" ? "sektör paketindeki TR–EN KPI adı" : "TR–EN KPI sözlüğü"}).`,
      source: `kpi-eşleme:${m.label}`,
    });
  }
  const sources: AskKpiEvidence["sources"] = [];
  const summaries: string[] = [];

  for (const label of labels) {
    const scope = classifyLabelScope(label, allSources.get(label) ?? [], contracts.get(label) ?? null);
    if (scope.resolution === "ambiguous") {
      const parts: string[] = [];
      for (const source of scope.sources) {
        const series = await getKpiSeries(orgId, label, 120, { scope: source.scope });
        const point = latest(series.values, series.timestamps);
        if (!point) continue;
        const name = source.kind === "org" ? ORG_SOURCE_LABEL : source.sourceLabel;
        statements.push({
          label: "fact",
          text: `${label} — ${name}: son değer ${point.value} (${point.at.slice(0, 10)}).`,
          source: `kpi:${label}@${source.scope}`,
        });
        sources.push({ kind: "kpi_series", ref: `${label}@${source.scope}`, title: `${label} · ${name}` });
        parts.push(`${name}: ${point.value}`);
      }
      statements.push({
        label: "inference",
        text:
          `"${label}" ${scope.sources.length} ayrı veri kaynağından geliyor ve birleştirme sözleşmesi yok; ` +
          "bu değerler tek bir kurumsal değer olarak birleştirilmedi. Kaynakları ayrı değerlendirin veya birleştirme sözleşmesi tanımlayın.",
        source: `kpi-kapsam:${label}`,
      });
      summaries.push(`${label} için tek kurumsal değer yok (kaynaklar ayrı: ${parts.join("; ")})`);
      continue;
    }

    const series = await getKpiSeries(orgId, label);
    const point = latest(series.values, series.timestamps);
    if (!point) continue;
    const sourceText =
      scope.resolution === "merged"
        ? `birleştirme sözleşmesi (${scope.mergeContract!.method}) ile ${scope.sources.length} kaynaktan`
        : scope.sources.map((source) => (source.kind === "org" ? ORG_SOURCE_LABEL : source.sourceLabel)).join(" + ");
    statements.push({
      label: "fact",
      text: `${label}: son değer ${point.value} (${point.at.slice(0, 10)}); kaynak: ${sourceText}.`,
      source: `kpi:${label}@${series.scope ?? scope.resolution}`,
    });
    sources.push({
      kind: "kpi_series",
      ref: `${label}@${series.scope ?? scope.resolution}`,
      title: `${label} · ${sourceText}`,
    });
    summaries.push(`${label} son değeri ${point.value}`);
  }

  if (statements.length === 0) return null;
  return { answer: `${summaries.join(". ")}.`, statements, sources };
}
