import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { parseBody } from "@/lib/validation";
import { getDb, migrate } from "@/lib/db/client";
import { getSession } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { retrieveChunks, retrieveNamedDocumentChunks } from "@/lib/db/repos/documents";
import { listDefinitions } from "@/lib/db/repos/kpi-registry";
import { kpiLabelsForDefinitions } from "@/lib/ai/definition-labels";
import { localizedError, requestLocale, permissionDenied } from "@/lib/api-i18n";
import { enforceGroundedNumbers } from "@/lib/ai/grounded-answer";
import { getLoggedProvider } from "@/lib/ai/instrumented";
import { buildAskSectorEvidence } from "@/lib/ai/ask-sector-context";
import { buildAskKpiEvidence } from "@/lib/ai/ask-kpi-evidence";
import { answerBusinessQuestion } from "@/lib/ai/ask-business";
import { enforceAiRate } from "@/lib/ai/rate";
import { AiGateError } from "@/lib/ai/gate";
import { localizeServerMessage } from "@/lib/server-messages";
import { shownConfidenceSql } from "@/lib/db/repos/decisions";

/**
 * Ask ABYS (master plan md.15): yetki-farkındalıklı yönetici asistanı.
 *
 * İLKE: Uydurma yok. Cevap yalnızca kurumun KENDİ kayıtlarından (vakalar,
 * kararlar, aksiyonlar, sonuçlar, sinyaller) ve erişim izni olan belge
 * parçalarından kurulur; her iddia kaynağıyla döner. Kanıt yoksa "kanıt
 * bulunamadı" denir — tahmin üretilmez.
 *
 * Her ifade etiketlenir: fact (kayıttan doğrudan), inference (kayıtlardan
 * çıkarım), recommendation (öneri). Tahmin (prediction) yalnızca kayıtlı
 * karşı senaryodan alıntılanır.
 */

type Label = "fact" | "inference" | "recommendation";
interface Statement {
  label: Label;
  text: string;
  source: string;
  /** Sunucunun deterministik hesabı; kaynak verisinden ayrı işaretlenir. */
  derived?: true;
  /** Soruda adı geçen belge (veya bulunamadığı): model kanıt sınırında önce bunları görür. */
  priority?: true;
  /** Gösterilen kaynak adı makine ref'inden farklıysa izlenebilirlik için asıl ref. */
  sourceRef?: string;
}

/**
 * Konnektör kaynaklı KPI ref'lerini ("kpi:X@connector:<hash>") kullanıcıya
 * okunabilir kaynak adıyla gösterir; asıl ref `sources[]` ve `sourceRef` içinde kalır.
 */
function sourceHumanizer(sources: readonly { ref: string; title: string }[]) {
  const titles = new Map(
    sources.filter((source) => source.ref.includes("@connector:")).map((source) => [`kpi:${source.ref}`, source.title])
  );
  return (source: string): string => {
    let out = source;
    for (const [ref, title] of titles) out = out.split(ref).join(title);
    return out;
  };
}

export async function POST(req: NextRequest) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return localizedError(req, "api.auth.sessionRequired", 401);
  if (!hasPermission(session.role, "view_decisions")) {
    return await permissionDenied("view_decisions");
  }
  // P0.5: Ask da diğer AI rotaları gibi kurum başına dakikalık sınıra tabidir;
  // bütçe/eşzamanlılık/geri çekilme ise getLoggedProvider içindeki AI kapısındadır.
  const rateLimited = await enforceAiRate(session.orgId, "ask");
  if (rateLimited) return rateLimited;

  // Yanlış tipli gövde TypeError -> 500 yerine 400 üretir; aşırı uzun soru sınırlanır.
  const askSchema = z.object({
    question: z.string().max(2000, "soru en fazla 2000 karakter olabilir"),
  });
  const parsed = await parseBody(req, askSchema);
  if (!parsed.ok) return parsed.response;
  const question = parsed.data.question.trim();
  if (!question) return localizedError(req, "api.ask.questionRequired", 400);

  // Ciro, en çok satan, biten stok gibi günlük sorular doğrudan ERP kayıtlarından
  // yanıtlanır: sayı SQL toplamıdır, dil modeli çağrılmaz ve veri dışarı çıkmaz.
  // Okuma başarısız olursa mevcut kanıt akışı devam eder.
  const business = await answerBusinessQuestion(session.orgId, question, requestLocale(req)).catch(() => {
    console.warn("[ask] Satış kayıtlarından yanıt üretilemedi; genel akış kullanılıyor.");
    return null;
  });
  if (business) {
    return NextResponse.json({ ...business, evidenceAvailable: true, synthesis: "records", viewer: { role: session.role } });
  }

  await migrate();
  const db = getDb();
  const org = session.orgId;
  const q = question.toLocaleLowerCase("tr-TR");

  const statements: Statement[] = [];
  const sources: { kind: string; ref: string; title: string }[] = [];
  let answer = "";

  const asks = (...words: string[]) => words.some((w) => q.includes(w));

  // --- Aksiyonlar: "hangi aksiyonlar açık/gecikmiş/kimde"
  if (!answer && asks("aksiyon", "görev", "gecik", "kimde", "sorumlu")) {
    const acts = await db.query<{ id: string; title: string; owner: string; status: string }>(
      `SELECT id, title, owner, status FROM actions WHERE org_id = $1 AND status IN ('open','in_progress')
       ORDER BY created_at DESC LIMIT 10`,
      [org]
    );
    if (acts.rows.length > 0) {
      answer = `${acts.rows.length} açık aksiyon var.`;
      for (const a of acts.rows) {
        statements.push({
          label: "fact",
          text: `"${a.title}" — sorumlu: ${a.owner}, durum: ${a.status === "in_progress" ? "yürütülüyor" : "açık"}`,
          source: `aksiyon:${a.id.slice(0, 8)}`,
        });
        sources.push({ kind: "action", ref: a.id, title: a.title });
      }
    }
  }

  // --- Kararlar: "hangi karar bekliyor / onayım"
  if (!answer && asks("karar", "onay", "bekleyen", "vaka")) {
    const cases = await db.query<{ id: string; title: string; severity: string; shown_confidence: number | null }>(
      `SELECT id, title, severity, ${shownConfidenceSql("decision_cases")} AS shown_confidence FROM decision_cases WHERE org_id = $1 AND status = 'open'
       ORDER BY shown_confidence DESC NULLS FIRST LIMIT 5`,
      [org]
    );
    if (cases.rows.length > 0) {
      answer = `Onayınızı bekleyen ${cases.rows.length} karar vakası var.`;
      for (const c of cases.rows) {
        statements.push({
          label: "fact",
          text: `${c.title} (kritiklik: ${c.severity}${c.shown_confidence === null ? "" : `, güven: %${c.shown_confidence}`})`,
          source: `vaka:${c.id.slice(0, 8)}`,
        });
        sources.push({ kind: "case", ref: c.id, title: c.title });
      }
    } else {
      answer = "Onay bekleyen açık karar vakası yok.";
      statements.push({ label: "fact", text: "Açık vaka sayısı: 0", source: "decision_cases" });
    }
  }

  // --- Sonuçlar/öğrenme: "işe yaradı mı / benzer durumda ne yaptık"
  if (!answer && asks("işe yara", "sonuç", "benzer", "geçmiş", "ders", "öğren")) {
    const outs = await db.query<{ result: string; note: string; lesson: string | null; created_at: string }>(
      `SELECT result, note, lesson, created_at FROM outcomes WHERE org_id = $1 ORDER BY created_at DESC LIMIT 5`,
      [org]
    );
    if (outs.rows.length > 0) {
      const improved = outs.rows.filter((o) => o.result === "improved").length;
      answer = `Kayıtlı ${outs.rows.length} sonuçtan ${improved} tanesinde iyileşme sağlandı.`;
      for (const o of outs.rows) {
        statements.push({
          label: "fact",
          text: `${o.result === "improved" ? "İyileşti" : o.result === "worsened" ? "Kötüleşti" : "Değişmedi"}: ${o.note}`,
          source: "sonuç kaydı",
        });
        if (o.lesson) {
          statements.push({ label: "inference", text: `Çıkarılan ders: ${o.lesson}`, source: "kurumsal hafıza" });
        }
      }
    }
  }

  // --- Riskler/sinyaller
  if (!answer && asks("risk", "sinyal", "kritik", "uyarı", "sorun", "sapma", "aykırı")) {
    const sigs = await db.query<{ id: string; title: string; severity: string }>(
      `SELECT id, title, severity FROM signals WHERE org_id = $1 AND status = 'open'
       ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END LIMIT 5`,
      [org]
    );
    if (sigs.rows.length > 0) {
      answer = `${sigs.rows.length} açık sinyal izleniyor.`;
      for (const s of sigs.rows) {
        statements.push({ label: "fact", text: `[${s.severity}] ${s.title}`, source: `sinyal:${s.id.slice(0, 8)}` });
        sources.push({ kind: "signal", ref: s.id, title: s.title });
      }
    }
  }

  // --- KPI değerleri: soruda kurumun KPI etiketi geçiyorsa son değer kaynak
  //     kapsamıyla eklenir. Aynı etiket birden fazla kaynaktan geliyorsa ve
  //     birleştirme sözleşmesi yoksa değerler ayrı listelenir, belirsizlik söylenir.
  const kpiEvidence = await buildAskKpiEvidence(org, question);
  const kpiComparisons = kpiEvidence?.comparisons ?? [];
  if (kpiEvidence) {
    statements.push(...kpiEvidence.statements);
    sources.push(...kpiEvidence.sources);
    if (!answer) answer = kpiEvidence.answer;
  }

  // --- Belge erişimi (RAG): yukarıdakiler cevap vermediyse ya da soru
  //     prosedür/politika sorduysa. Yalnızca izinli belgelerden, atıflı.
  //     Soruda adı açıkça geçen belgeler (aynı kurum + rol yetkisi) önce ve
  //     sıralamadan bağımsız alınır; bulunamayan adlandırma açıkça söylenir.
  const named = await retrieveNamedDocumentChunks({ orgId: org, role: session.role, question });
  const general = await retrieveChunks({ orgId: org, role: session.role, query: question, limit: 3 });
  const namedKeys = new Set(named.chunks.map((ch) => `${ch.documentId}#${ch.chunkIndex}`));
  const rejected = new Set(named.rejected);
  const chunks = [
    ...named.chunks,
    ...general.filter((ch) => !namedKeys.has(`${ch.documentId}#${ch.chunkIndex}`) && !rejected.has(ch.documentId)),
  ];
  for (const ch of chunks) {
    const key = `${ch.documentId}#${ch.chunkIndex}`;
    statements.push({
      label: "fact",
      text: ch.text.length > 400 ? ch.text.slice(0, 400) + "…" : ch.text,
      source: `${ch.documentTitle} · parça ${ch.chunkIndex + 1}`,
      ...(namedKeys.has(key) ? { priority: true as const } : {}),
    });
    sources.push({ kind: "document", ref: key, title: ch.documentTitle });
  }
  for (const mention of named.missing) {
    statements.push({
      label: "fact",
      text: `Soruda adı geçen “${mention}” belgesi, erişiminiz olan kurum belgelerinde bulunamadı.`,
      source: "belge-arama",
      priority: true,
    });
  }
  if (!answer && chunks.length > 0) {
    answer = `Kurumsal belgelerde ${chunks.length} ilgili bölüm bulundu.`;
  }

  // --- Sektör bağlamı: yalnızca aynı kurumun açıkça seçtiği NACE odağı ve
  // yönetici tarafından onaylanmış sektör paketi yüklenir. Sektörel referanslar
  // şirketin gerçekleşmiş KPI/riski gibi değerlendirilmez; prompt'ta ayrı türdür.
  let sectorContext: Awaited<ReturnType<typeof buildAskSectorEvidence>> = [];
  try {
    sectorContext = await buildAskSectorEvidence(org, session.sectorId);
  } catch {
    console.warn("[ask] Sektör bağlamı yüklenemedi; yalnızca kurum kayıtları kullanılacak.");
  }

  // Kurumun KPI verisi var ama soru hiçbiriyle eşleşmediyse: sayı üretilmez,
  // eşleşme olmadığı açıkça söylenir ve kayıtlı KPI etiketleri kanıt olarak
  // listelenir (sektör bağlamı mesajı "hiç şirket kaydı yok" gibi okunmasın).
  if (!answer && statements.length === 0) {
    const known = await db.query<{ label: string }>(
      `SELECT label FROM kpi_values WHERE org_id = $1
        GROUP BY label ORDER BY max(created_at) DESC, label LIMIT 6`,
      [org]
    );
    if (known.rows.length > 0) {
      const labels = known.rows.map((row) => row.label).join(", ");
      answer = `Sorunuzla eşleşen kayıtlı KPI verisi bulunamadı; bu konuda sayısal sonuç üretilmedi. Kayıtlı KPI'lar: ${labels}.`;
      statements.push({ label: "fact", text: `Kayıtlı KPI etiketleri: ${labels}`, source: "kpi_values" });
      sources.push({ kind: "kpi_catalog", ref: "kpi_values", title: "Kayıtlı KPI etiketleri" });
    }
  }

  // Kurumsal kayıt yoksa sektör bağlamı genel sektör sorularını cevaplamak için
  // kullanılabilir; işletmeye özgü performans iddiası için yine şirket verisi gerekir.
  if (!answer && statements.length === 0 && sectorContext.length > 0) {
    answer = "Kurumun kayıtlı sektör bağlamı bulundu; ancak işletmeye özgü performans veya risk sonucu için şirket kayıtları ayrıca gereklidir.";
  }

  // --- LLM sentezi: model yeni kayıt aramaz; yalnızca yukarıda yetki kontrollü
  // şirket kanıtlarını ve ayrı etiketlenmiş sektör bağlamını kullanır. Her çıktı
  // ifadesi sunucu kaynaklı request-local E1..E20 referanslarına bağlanır.
  let synthesis: "llm" | "records" = "records";
  let synthesisProvider: string | undefined;
  let synthesisNote: string | undefined;
  let answerSources: string[] | undefined;
  if (statements.length > 0 || sectorContext.length > 0) {
    try {
      const provider = await getLoggedProvider({ orgId: org, actor: session.displayName });
      if (provider.answerGroundedQuestion) {
        // Sektör bağlamı için en fazla 6 yer ayrılır; en az 14 tenant kanıtı
        // korunur. Toplam sınır grounded-answer sözleşmesindeki 20 kanıttır.
        const contextSlots = Math.min(6, sectorContext.length);
        const ordered = [...statements.filter((s) => s.priority), ...statements.filter((s) => !s.priority)];
        const organizationEvidence = ordered
          .slice(0, Math.max(0, 20 - contextSlots))
          .map((statement, index) => ({
            ref: "E" + (index + 1),
            source: statement.source,
            text: statement.text,
            kind: statement.derived ? ("derived_calculation" as const) : ("organization" as const),
          }));
        const sectorEvidence = sectorContext.slice(0, 20 - organizationEvidence.length).map((item, index) => ({
          ...item,
          ref: "E" + (organizationEvidence.length + index + 1),
        }));
        const evidence = [...organizationEvidence, ...sectorEvidence];
        const evidenceByRef = new Map(evidence.map((item) => [item.ref, item]));
        const grounded = enforceGroundedNumbers(
          await provider.answerGroundedQuestion({ question, evidence, locale: requestLocale(req) }),
          evidence,
          question,
          requestLocale(req),
          kpiLabelsForDefinitions(await listDefinitions(org).catch(() => []))
        );
        if (grounded.droppedForNumbers > 0) {
          synthesisNote = `Kanıtta bulunmayan sayı içeren ${grounded.droppedForNumbers} ifade gösterilmedi.`;
        }
        const synthesizedStatements: Statement[] = grounded.statements.map((statement) => ({
          label: statement.label,
          text: statement.text,
          source: [...new Set(statement.sourceRefs.map((ref) => evidenceByRef.get(ref)?.source).filter(Boolean))].join(" · "),
        }));
        if (synthesizedStatements.length > 0) {
          answer = grounded.answer;
          answerSources = [
            ...new Set(
              grounded.answerSourceRefs
                .map((ref) => evidenceByRef.get(ref)?.source)
                .filter((source): source is string => Boolean(source))
            ),
          ];
          statements.splice(0, statements.length, ...synthesizedStatements);
          const citedRefs = new Set([
            ...grounded.answerSourceRefs,
            ...grounded.statements.flatMap((statement) => statement.sourceRefs),
          ]);
          for (const item of sectorEvidence) {
            if (citedRefs.has(item.ref)) {
              sources.push({ kind: item.kind, ref: item.ref, title: item.source });
            }
          }
          synthesis = "llm";
          synthesisProvider = provider.id;
        } else {
          synthesisNote = "LLM çıktısı kanıtlı ifade üretmedi; kayıt tabanlı özet gösteriliyor.";
        }
      } else {
        synthesisNote = "Seçili deterministik sağlayıcı LLM sentezini desteklemiyor; kayıt tabanlı özet gösteriliyor.";
      }
    } catch (err) {
      // LLM arızası veya AI kapısı reddi, kanıtlı deterministic retrieval cevabını bozmaz.
      // Kapı reddi notu isteğin dilinde; bilinmeyen kapı metni ham gösterilmez (genel yedek).
      const noteLocale = requestLocale(req);
      const gateText = err instanceof AiGateError ? localizeServerMessage(err.message, noteLocale) : null;
      synthesisNote = gateText
        ? `${gateText} ${noteLocale === "en" ? "Showing a records-based answer." : "Kayıt tabanlı cevap gösteriliyor."}`
        : "LLM sentezi kullanılamadı; kayıt tabanlı cevap gösteriliyor.";
      // Sanitize teşhis: yalnızca hata türü ve taşıma sayaçları; prompt/içerik loglanmaz.
      const failure = err as { name?: unknown; kind?: unknown; diagnostic?: Record<string, unknown> } | null;
      const diag = failure && typeof failure === "object" ? failure.diagnostic : undefined;
      console.warn(
        `[ask] LLM sentezi kullanılamadı; kanıtlı kayıt/sektör bağlamı korunuyor. ${JSON.stringify({
          errorName: failure && typeof failure === "object" && typeof failure.name === "string" ? failure.name : typeof err,
          kind: failure && typeof failure === "object" && typeof failure.kind === "string" ? failure.kind : null,
          elapsedMs: diag?.elapsedMs ?? null,
          bytes: diag?.bytes ?? null,
          lastEventKind: diag?.lastEventKind ?? null,
          causeCode: diag?.causeCode ?? null,
        })}`
      );
    }
  }

  // LLM sentezi yapılmadıysa (hata, kapı reddi, desteklenmeyen sağlayıcı veya geçersiz
  // çıktı) ve şirket kaydı yoksa, gösterilen sektör bağlamının kaynakları da listelenir.
  if (synthesis !== "llm" && statements.length === 0 && sectorContext.length > 0) {
    sectorContext.forEach((item, index) => {
      sources.push({ kind: item.kind, ref: `S${index + 1}`, title: item.source });
    });
  }

  // --- Kanıt yoksa dürüst cevap (uydurma YOK)
  if (!answer && statements.length === 0 && sectorContext.length === 0) {
    return NextResponse.json({
      answer: "Bu soruyu yanıtlayacak kayıt ya da belge bulunamadı.",
      evidenceAvailable: false,
      statements: [],
      sources: [],
      note: "ABYS yalnızca kurumun kendi kayıtlarından ve erişim izniniz olan belgelerden cevap verir; tahmin üretmez.",
    });
  }

  const humanize = sourceHumanizer(sources);
  const shownStatements = statements.map(({ priority, ...statement }) => {
    void priority;
    const shown = humanize(statement.source);
    return shown === statement.source ? statement : { ...statement, source: shown, sourceRef: statement.source };
  });
  const shownAnswerSources = answerSources ? [...new Set(answerSources.map(humanize))] : undefined;

  return NextResponse.json({
    answer,
    evidenceAvailable: true,
    statements: shownStatements,
    sources,
    synthesis,
    ...(synthesisProvider ? { synthesisProvider } : {}),
    ...(shownAnswerSources?.length ? { answerSources: shownAnswerSources } : {}),
    ...(kpiComparisons.length ? { kpiComparisons } : {}),
    ...(synthesisNote ? { note: synthesisNote } : {}),
    viewer: { role: session.role },
  });
}
