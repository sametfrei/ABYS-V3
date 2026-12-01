/**
 * docs/SECTOR_INTEL_COVERAGE.md dosyasını koddan yeniden üretir.
 * Kullanım: npx tsx scripts/sector-coverage.ts "<başlık notu>"
 */
import { writeFileSync } from "node:fs";
import { NACE_NODES } from "../src/lib/sector-intel/nace";
import { SOURCES } from "../src/lib/sector-intel/sources";
import { SOLUTION_TOOLS as TOOLS } from "../src/lib/sector-intel/tools";
import { getSectorView } from "../src/lib/sector-intel/catalog";

const now = new Date("2026-12-01T00:00:00Z");
const note = process.argv[2] ?? "";
const rows: string[] = [];
const sectionOnly: string[] = [];
const count = { specific: 0, shared: 0, section: 0 };
const ordered = [...NACE_NODES.filter((n) => n.level !== "focus"), ...NACE_NODES.filter((n) => n.level === "focus")];
for (const n of ordered) {
  const v = getSectorView(n.code, now)!;
  const d = v.dossier;
  if (n.level !== "section") count[v.scope]++;
  if (n.level !== "section" && v.scope === "section") sectionOnly.push(`- ${n.code} ${n.nameTr}`);
  const scope = v.scope === "specific" ? "Kendi dosyası" : v.scope === "shared" ? `Benzer alt sektör (${v.scopeFrom?.code})` : `Bölüm düzeyi (${v.scopeFrom?.code})`;
  const code = n.level === "section" ? `**${n.code}**` : n.level === "focus" ? `★ ${n.code}` : n.code;
  rows.push(`| ${code} | ${n.nameTr} | ${scope} | ${d.problems.length} | ${d.questions.length} | ${d.unmetNeeds.length} | ${d.opportunities.length} | ${d.risks.length} | ${d.outlook.length} | ${v.evidence.verified} | ${v.sources.length} | ${v.tools.length} |`);
}
const sections = NACE_NODES.filter((n) => n.level === "section").length;
const divisions = NACE_NODES.filter((n) => n.level === "division").length;
const focus = NACE_NODES.filter((n) => n.level === "focus").length;
const blocked = SOURCES.filter((s) => s.linkCheck?.status === "blocked").map((s) => s.id);
const out = [
  `# Sektörel İstihbarat — kapsam tablosu (2026-12-01${note ? `, ${note}` : ""})`,
  "",
  "Bu tablo koddan üretildi (`npx tsx scripts/sector-coverage.ts`). Sütunlar: S=sorun, Q=cevapsız soru, N=ihtiyaç, O=fırsat, R=risk,",
  "G=gelecek görünümü, V=kaynaklı bulgu, K=atıf yapılan kaynak, T=bağlı çözüm aracı.",
  "",
  `**Özet:** ${sections} bölüm + ${divisions} alt bölüm (NACE Rev. 2 tam) + ${focus} odak alt sektör = ${divisions + focus} alt düğüm.`,
  `Kendi dosyası: ${count.specific} · benzer alt sektör dosyası: ${count.shared} · **yalnızca bölüm düzeyi analiz: ${count.section}** (arayüzde etiketli).`,
  `T ve U bölümleri ticari karar zekâsı kapsamı dışındadır (içerik yok, açıkça belirtilir). Çözüm aracı: ${TOOLS.length}.`,
  `Kaynak: ${SOURCES.length} kayıt (öncelik 1–6); otomatik bağlantı kontrolünde bot korumasına takılanlar (${blocked.length}): ${blocked.join(", ")}.`,
  "",
  "| Kod | Sektör | Kapsam | S | Q | N | O | R | G | V | K | T |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows,
  "",
  `## Yalnızca bölüm düzeyi analiz alan alt sektörler (${sectionOnly.length})`,
  "",
  ...sectionOnly,
  "",
].join("\n");
writeFileSync("docs/SECTOR_INTEL_COVERAGE.md", out);
console.log(`specific=${count.specific} shared=${count.shared} section=${count.section} sources=${SOURCES.length} tools=${TOOLS.length}`);
