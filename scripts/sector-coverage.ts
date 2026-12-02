/**
 * docs/SECTOR_INTEL_COVERAGE.md dosyasını koddan yeniden üretir.
 * Kullanım: npx tsx scripts/sector-coverage.ts "<başlık notu>"
 */
import { writeFileSync } from "node:fs";
import { NACE_NODES } from "../src/lib/sector-intel/nace";
import { SOURCES } from "../src/lib/sector-intel/sources";
import { SOLUTION_TOOLS as TOOLS } from "../src/lib/sector-intel/tools";
import { getSectorView } from "../src/lib/sector-intel/catalog";

const now = new Date("2026-12-02T00:00:00Z");
const note = process.argv[2] ?? "";
const rows: string[] = [];
const sectionOnly: string[] = [];
const outOfScope: string[] = [];
const count = { specific: 0, shared: 0, section: 0, out: 0 };
const ordered = [...NACE_NODES.filter((n) => n.level !== "focus"), ...NACE_NODES.filter((n) => n.level === "focus")];
for (const n of ordered) {
  const v = getSectorView(n.code, now)!;
  const d = v.dossier;
  // Sorun içermeyen dosya = ticari karar zekâsı kapsamı dışı (gerekçeli; içerik uydurulmaz).
  const out = d.problems.length === 0;
  if (n.level !== "section") count[out ? "out" : v.scope]++;
  if (n.level !== "section" && out) outOfScope.push(`- ${n.code} ${n.nameTr}`);
  else if (n.level !== "section" && v.scope === "section") sectionOnly.push(`- ${n.code} ${n.nameTr}`);
  const scope = out
    ? "Kapsam dışı (gerekçeli)"
    : v.scope === "specific" ? "Kendi dosyası" : v.scope === "shared" ? `Benzer alt sektör (${v.scopeFrom?.code})` : `Bölüm düzeyi (${v.scopeFrom?.code})`;
  const code = n.level === "section" ? `**${n.code}**` : n.level === "focus" ? `★ ${n.code}` : n.code;
  rows.push(`| ${code} | ${n.nameTr} | ${scope} | ${d.problems.length} | ${d.questions.length} | ${d.unmetNeeds.length} | ${d.opportunities.length} | ${d.risks.length} | ${d.outlook.length} | ${v.evidence.verified} | ${v.sources.length} | ${v.tools.length} |`);
}
const sections = NACE_NODES.filter((n) => n.level === "section").length;
const divisions = NACE_NODES.filter((n) => n.level === "division").length;
const focus = NACE_NODES.filter((n) => n.level === "focus").length;
const blocked = SOURCES.filter((s) => s.linkCheck?.status === "blocked").map((s) => s.id);
const out = [
  `# Sektörel İstihbarat — kapsam tablosu (2026-12-02${note ? `, ${note}` : ""})`,
  "",
  "Bu tablo koddan üretildi (`npx tsx scripts/sector-coverage.ts`). Sütunlar: S=sorun, Q=cevapsız soru, N=ihtiyaç, O=fırsat, R=risk,",
  "G=gelecek görünümü, V=kaynaklı bulgu, K=atıf yapılan kaynak, T=bağlı çözüm aracı.",
  "",
  `**Özet:** ${sections} bölüm + ${divisions} alt bölüm (NACE Rev. 2 tam) + ${focus} odak alt sektör = ${divisions + focus} alt düğüm.`,
  `Kendi dosyası: ${count.specific} · benzer alt sektör dosyası: ${count.shared} · **yalnızca bölüm düzeyi analiz: ${count.section}** · kapsam dışı (gerekçeli): ${count.out}.`,
  `Kapsam dışı: hanehalkının kendi kullanımı için üretimi (98) ve uluslararası örgütler (99) işletme karar zekâsı konusu değildir; içerik uydurulmaz, arayüzde açıkça belirtilir. 97 (ev içi çalışan istihdamı) ILO verisiyle kendi dosyasına sahiptir. Çözüm aracı: ${TOOLS.length}.`,
  `Kaynak: ${SOURCES.length} kayıt (öncelik 1–6); otomatik bağlantı kontrolünde bot korumasına takılanlar (${blocked.length}): ${blocked.join(", ")}.`,
  "",
  "| Kod | Sektör | Kapsam | S | Q | N | O | R | G | V | K | T |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows,
  "",
  `## Yalnızca bölüm düzeyi analiz alan alt sektörler (${sectionOnly.length})`,
  "",
  ...(sectionOnly.length ? sectionOnly : ["- Yok."]),
  "",
  `## Kapsam dışı alt düğümler (${outOfScope.length})`,
  "",
  ...(outOfScope.length ? outOfScope : ["- Yok."]),
  "",
].join("\n");
writeFileSync("docs/SECTOR_INTEL_COVERAGE.md", out);
console.log(`specific=${count.specific} shared=${count.shared} section=${count.section} sources=${SOURCES.length} tools=${TOOLS.length}`);
