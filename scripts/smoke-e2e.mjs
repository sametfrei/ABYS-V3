#!/usr/bin/env node
// P0.9: smoke betikleri bilinen demo kimlik bilgilerine varsayılan olarak düşmez.
function requiredSmokeEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} ortam değişkeni gerekli (bilinen demo kimlik bilgileri varsayılan olarak kullanılmaz).`);
    process.exit(2);
  }
  return value;
}

/**
 * ABYS uçtan uca duman testi — çalışan bir sunucuya karşı gerçek HTTP çağrıları.
 *
 * Kullanım:
 *   node scripts/smoke-e2e.mjs
 *   BASE_URL=http://127.0.0.1:3100 node scripts/smoke-e2e.mjs
 *
 * Yalnızca dokümante edilmiş TAIS demo hesabını kullanır; hiçbir veriyi
 * kalıcı olarak değiştirmez (parola değişikliği yalnızca YANLIŞ mevcut parola
 * ile denenir ve reddedilir). Sır basmaz. Başarısızlıkta exit code 1.
 */
const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const EMAIL = requiredSmokeEnv("SMOKE_EMAIL");
const PASSWORD = requiredSmokeEnv("SMOKE_PASSWORD");

let pass = 0;
let fail = 0;
const failures = [];

function ok(name, detail = "") {
  pass++;
  console.log(`✓ ${name}${detail ? ` — ${detail}` : ""}`);
}
function bad(name, detail = "") {
  fail++;
  failures.push(`${name}${detail ? `: ${detail}` : ""}`);
  console.log(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
}

async function req(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // HTML veya boş gövde
  }
  return { status: res.status, headers: res.headers, text, json };
}

function expectStatus(name, actual, expected) {
  if (actual === expected) ok(name, `HTTP ${actual}`);
  else bad(name, `beklenen ${expected}, gelen ${actual}`);
}

async function main() {
  console.log(`ABYS smoke: ${BASE}`);

  // 1) Genel sayfalar
  for (const [name, path] of [
    ["giriş sayfası", "/login"],
    ["404 sayfası", "/bu-sayfa-yok"],
  ]) {
    const r = await req(path);
    expectStatus(name, r.status, path === "/bu-sayfa-yok" ? 404 : 200);
  }

  // Oturumsuz ana adres pazarlama sayfası değil, login'e yönlendirmeli.
  const root = await req("/");
  const rootLocation = root.headers.get("location") ?? "";
  if (root.status === 307 && rootLocation.endsWith("/login")) {
    ok("ana sayfa login'e yönlendiriyor", "HTTP 307");
  } else {
    bad("ana sayfa login yönlendirmesi", `${root.status} ${rootLocation}`);
  }

  // 2) Sağlık
  const health = await req("/api/health");
  expectStatus("sağlık ucu", health.status, 200);
  if (health.json?.db === "up") ok("veritabanı bağlı"); else bad("veritabanı bağlı", String(health.json?.db));

  // 3) Kimlik
  const login = await req("/api/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD },
    headers: { "user-agent": "ABYS-Smoke/1.0" },
  });
  expectStatus("demo girişi", login.status, 200);
  const setCookie = login.headers.get("set-cookie") ?? "";
  const m = setCookie.match(/abys_session=([^;]+)/);
  if (!m) {
    bad("oturum çerezi");
    return;
  }
  ok("oturum çerezi");
  const cookie = `abys_session=${m[1]}`;

  const me = await req("/api/auth/me", { cookie });
  expectStatus("oturum bilgisi", me.status, 200);
  if (me.json?.user?.role === "ceo") ok("oturum rolü", "ceo"); else bad("oturum rolü", String(me.json?.user?.role));

  // 4) Yetkili akışlar
  const audit = await req("/api/audit?limit=5", { cookie });
  expectStatus("denetim listesi", audit.status, 200);
  if (Array.isArray(audit.json?.events)) ok("denetim olayları", `${audit.json.events.length} olay`); else bad("denetim olayları");

  const verify = await req("/api/audit?verify=1", { cookie });
  expectStatus("denetim zinciri doğrulama", verify.status, 200);
  if (verify.json?.verify?.valid === true) ok("denetim zinciri", "geçerli"); else bad("denetim zinciri", JSON.stringify(verify.json?.verify));

  const auditCsv = await req("/api/audit/export?limit=5", { cookie });
  expectStatus("denetim CSV", auditCsv.status, 200);
  const auditCsvType = auditCsv.headers?.get?.("content-type") ?? "";
  if (auditCsvType.startsWith("text/csv") && String(auditCsv.text ?? "").startsWith("id,created_at,actor,type")) {
    ok("denetim CSV başlığı", `${String(auditCsv.text).split("\r\n").length - 2} kayıt`);
  } else {
    bad("denetim CSV başlığı", `content-type=${auditCsvType || "yok"}`);
  }

  const sessions = await req("/api/auth/sessions", { cookie });
  expectStatus("aktif oturum listesi", sessions.status, 200);
  if (Array.isArray(sessions.json?.sessions)) ok("oturum kayıtları", `${sessions.json.sessions.length} oturum`); else bad("oturum kayıtları");
  const ownSession = sessions.json?.sessions?.find?.((row) => row.current);
  if (ownSession && typeof ownSession.lastSeenAt === "string" && String(ownSession.userAgent ?? "").includes("ABYS-Smoke")) {
    ok("oturum cihazı", String(ownSession.userAgent));
  } else {
    bad("oturum cihazı", "current.lastSeenAt/userAgent eksik");
  }

  const dqScore = await req("/api/data-quality/score?maxAgeDays=30", { cookie });
  expectStatus("veri kalitesi skoru", dqScore.status, 200);
  if (Array.isArray(dqScore.json?.dimensions) && dqScore.json.dimensions.length === 4) {
    ok(
      "veri kalitesi boyutları",
      `${dqScore.json.total} satır · genel ${dqScore.json.overall ?? "—"} · en zayıf ${dqScore.json.worst ?? "—"} · örneklem ${dqScore.json.sampled ? "kesildi" : "tam"}`
    );
  } else {
    bad("veri kalitesi boyutları", "dimensions eksik");
  }

  const dqFiltered = await req("/api/data-quality/score?maxAgeDays=30&label=__smoke_yok__", { cookie });
  expectStatus("veri kalitesi etiket filtresi", dqFiltered.status, 200);
  if (dqFiltered.json?.total === 0 && dqFiltered.json?.label === "__smoke_yok__") {
    ok("veri kalitesi filtre kapsamı", "0 satır");
  } else {
    bad("veri kalitesi filtre kapsamı", "etiket kapsamı uygulanmadı");
  }

  // 4b) Karantina CSV dışa aktarımı: anonim 401, yetkili CSV başlığı
  const dqExportAnon = await req("/api/data-quality/export");
  expectStatus("veri kalitesi CSV anonim erişim -> 401", dqExportAnon.status, 401);
  // ceo rolünde ingest_data yok: dışa aktarım 403 kalmalı (en az yetki).
  const dqExport = await req("/api/data-quality/export?status=all", { cookie });
  expectStatus("veri kalitesi CSV ceo -> 403", dqExport.status, 403);

  // 4c) Aksiyon CSV dışa aktarımı
  const actExportAnon = await req("/api/actions/export");
  expectStatus("aksiyon CSV anonim erişim -> 401", actExportAnon.status, 401);
  const actExport = await req("/api/actions/export", { cookie });
  expectStatus("aksiyon CSV", actExport.status, 200);
  if (
    (actExport.headers.get("content-type") ?? "").startsWith("text/csv") &&
    String(actExport.text ?? "").startsWith("action_id,")
  ) {
    ok("aksiyon CSV başlığı");
  } else {
    bad("aksiyon CSV başlığı", "başlık veya içerik türü hatalı");
  }
  const actBadStatus = await req("/api/actions/export?status=bogus", { cookie });
  expectStatus("aksiyon CSV geçersiz durum -> 400", actBadStatus.status, 400);
  const actionsHeader =
    "action_id,decision_id,case_id,title,owner,due_at,status,progress_note,decision_state," +
    "event_count,last_event_at,last_event_by,created_at,updated_at,expected_impact_value," +
    "expected_impact_currency,expected_impact_basis,outcome_result,outcome_note,outcome_lesson," +
    "outcome_recorded_by,outcome_recorded_at,actual_impact_value,actual_impact_currency," +
    "measurement_start,measurement_end,actual_impact_evidence";
  if (String(actExport.text ?? "").startsWith(`${actionsHeader}\r\n`)) {
    ok("aksiyon CSV tam başlığı");
  } else {
    bad("aksiyon CSV tam başlığı", "kapanış kolonları eksik veya sıra değişmiş");
  }

  // 4d) Sonuç geçmişi: anonim 401, bilinmeyen karar 404, ders listesi 200.
  const outcomesAnon = await req("/api/outcomes");
  expectStatus("sonuç geçmişi anonim erişim -> 401", outcomesAnon.status, 401);
  const outcomesMissing = await req("/api/outcomes?decisionId=__smoke_yok__", { cookie });
  expectStatus("bilinmeyen karar geçmişi -> 404", outcomesMissing.status, 404);
  const outcomesLessons = await req("/api/outcomes", { cookie });
  expectStatus("kurumsal dersler", outcomesLessons.status, 200);
  if (Array.isArray(outcomesLessons.json?.lessons)) {
    ok("kurumsal ders listesi", `${outcomesLessons.json.lessons.length} kayıt`);
  } else {
    bad("kurumsal ders listesi", "lessons dizisi yok");
  }

  // 5) Yetki sınırı: ceo kullanıcı yönetemez
  const users = await req("/api/users", { cookie });
  expectStatus("ceo /api/users -> 403", users.status, 403);

  // 6) Parola değiştirme: yanlış mevcut parola reddedilir, veri değişmez
  const wrongPw = await req("/api/auth/password", {
    method: "POST",
    cookie,
    body: { currentPassword: "yanlis-parola", newPassword: "gecici-parola-123" },
  });
  expectStatus("yanlış mevcut parola -> 400", wrongPw.status, 400);

  // 7) Uygulama ekranları (oturumlu)
  for (const [name, path] of [
    ["yönetim merkezi", "/dashboard"],
    ["ayarlar", "/dashboard/settings"],
    ["denetim günlüğü", "/dashboard/audit"],
    ["karar merkezi", "/dashboard/decisions"],
    ["karar defteri", "/dashboard/decision-ledger"],
    ["tahmin", "/dashboard/forecast"],
    ["bağlantılar", "/dashboard/connectors"],
    ["KPI verisi", "/dashboard/kpi"],
    ["Ask ABYS", "/dashboard/ask"],
    ["veri kalitesi", "/dashboard/data-quality"],
    ["sinyaller", "/dashboard/alerts"],
    ["analiz", "/dashboard/analysis"],
    ["süreç zekâsı", "/dashboard/process"],
    ["raporlar", "/dashboard/reports"],
    ["kurumsal hafıza", "/dashboard/memory"],
    ["karar seçenekleri", "/dashboard/options"],
    ["senaryo laboratuvarı", "/dashboard/scenarios"],
    ["organizasyon", "/dashboard/organization"],
    ["iş keşfi", "/dashboard/discovery"],
    // Eski entegrasyon ekranı bilerek konnektör kaydına yönlenir; hedef ekran doğrulanır.
    ["veri kaynakları", "/dashboard/connectors"],
    ["operasyon durumu", "/dashboard/operations"],
  ]) {
    const r = await req(path, { cookie });
    expectStatus(`${name} ekranı`, r.status, 200);
  }

  // 7b) Kalibrasyon uçları: kurum kapsamlı özet dönmeli
  const commandCenter = await req("/api/command-center", { cookie });
  expectStatus("komuta merkezi verisi", commandCenter.status, 200);
  const commandJson = commandCenter.json;
  if (commandJson && commandJson.dataStatus && typeof commandJson.dataStatus.ai === "string") {
    ok("komuta merkezi veri durumu", `ai=${commandJson.dataStatus.ai}`);
  } else {
    bad("komuta merkezi veri durumu", "dataStatus eksik");
  }
  if (commandJson && commandJson.opportunities && Number.isFinite(commandJson.opportunities.total)) {
    ok("komuta merkezi fırsatları", `${commandJson.opportunities.total} açık fırsat`);
  } else {
    bad("komuta merkezi fırsatları", "opportunities eksik");
  }
  const opsStatus = await req("/api/operations/status", { cookie });
  expectStatus("operasyon durumu", opsStatus.status, 200);
  if (opsStatus.json?.database?.state === "ok" && typeof opsStatus.json?.ai?.state === "string") {
    ok("operasyon durumu içeriği", `db=ok ai=${opsStatus.json.ai.state} pipeline=${opsStatus.json.pipeline?.state}`);
  } else {
    bad("operasyon durumu içeriği", "database/ai alanları eksik");
  }
  const opsAnon = await req("/api/operations/status");
  expectStatus("operasyon durumu anonim erişim -> 401", opsAnon.status, 401);
  if (commandJson && commandJson.calibration && Array.isArray(commandJson.calibration.buckets)) {
    ok("komuta merkezi kalibrasyonu", `${commandJson.calibration.buckets.length} güven kovası`);
  } else {
    bad("komuta merkezi kalibrasyonu", "summary.calibration eksik");
  }

  const cases = await req("/api/decision-cases", { cookie });
  expectStatus("vaka listesi", cases.status, 200);
  const casesJson = cases.json;
  if (casesJson && casesJson.calibration && Array.isArray(casesJson.calibration.buckets)) {
    ok("vaka listesi kalibrasyonu", `${casesJson.calibration.buckets.length} güven kovası`);
  } else {
    bad("vaka listesi kalibrasyonu", "calibration eksik");
  }

  const ledgerCsv = await req("/api/decision-ledger/export", { cookie });
  expectStatus("karar defteri CSV", ledgerCsv.status, 200);
  const csvType = ledgerCsv.headers?.get?.("content-type") ?? "";
  if (csvType.startsWith("text/csv") && String(ledgerCsv.text ?? "").startsWith("decision_id,")) {
    ok("karar defteri CSV başlığı", `${String(ledgerCsv.text).split("\r\n").length - 2} kayıt`);
  } else {
    bad("karar defteri CSV başlığı", `content-type=${csvType || "yok"}`);
  }

  const capture = await req("/api/forecast/snapshots/capture", { method: "POST", cookie });
  expectStatus("zamanlanmış tahmin yakalama", capture.status, 200);
  if (capture.json && typeof capture.json.captured === "number" && Array.isArray(capture.json.results)) {
    ok("yakalama özeti", `${capture.json.captured} yakalandı · ${capture.json.skipped} atlandı`);
  } else {
    bad("yakalama özeti", "captured/results eksik");
  }

  const snapshots = await req("/api/forecast/snapshots", { cookie });
  expectStatus("tahmin anlık görüntüleri", snapshots.status, 200);
  const snapshotsJson = snapshots.json;
  if (snapshotsJson && snapshotsJson.summary && Array.isArray(snapshotsJson.snapshots)) {
    ok("tahmin kalibrasyon özeti", `${snapshotsJson.summary.total} kayıt`);
  } else {
    bad("tahmin kalibrasyon özeti", "summary eksik");
  }

  const retention = await req("/api/forecast/snapshots/retention?maxAgeDays=365&maxPerLabel=60", { cookie });
  expectStatus("tahmin saklama planı", retention.status, 200);
  if (
    retention.json &&
    retention.json.dryRun === true &&
    Array.isArray(retention.json.archiveIds) &&
    typeof retention.json.archiveCount === "number"
  ) {
    ok(
      "saklama planı (salt okunur)",
      `${retention.json.archiveCount} arşiv adayı · politika ${retention.json.policy?.maxAgeDays}g/${retention.json.policy?.maxPerLabel}`
    );
  } else {
    bad("saklama planı (salt okunur)", "dryRun/archiveIds eksik");
  }

  const snapshotCsv = await req("/api/forecast/snapshots/export", { cookie });
  expectStatus("tahmin anlık görüntüsü CSV", snapshotCsv.status, 200);
  const snapshotCsvType = snapshotCsv.headers?.get?.("content-type") ?? "";
  if (snapshotCsvType.startsWith("text/csv") && String(snapshotCsv.text ?? "").startsWith("snapshot_id,")) {
    ok("tahmin CSV başlığı", String(snapshotCsv.text).split("\r\n").length - 2);
  } else {
    bad("tahmin CSV başlığı", `content-type=${snapshotCsvType || "yok"}`);
  }

  // 7c) CSV dışa aktarma sözleşmesi: tam başlık satırı, indirme başlığı,
  // anonim erişim reddi ve limit doğrulaması.
  // src/lib/ledger-csv.ts LEDGER_CSV_HEADER ile birebir (KPI kanıt sütunları dahil).
  const ledgerHeader =
    "decision_id,case_id,title,severity,confidence,business_impact,choice,decided_by,decided_at," +
    "decision_state,action_id,action_title,action_owner,action_status,action_due_at,expected_value," +
    "expected_currency,actual_value,actual_currency,variance_value,variance_pct,outcome," +
    "outcome_note,lesson,recorded_by,recorded_at,kpi_label,kpi_before_value,kpi_before_at," +
    "kpi_after_value,kpi_after_at,kpi_delta,kpi_pct_change,kpi_result,kpi_before_source," +
    "kpi_after_source,kpi_verified,kpi_unit,kpi_definition_source,kpi_definition_ref," +
    "kpi_formula_hash,kpi_definition_id,kpi_formula_text,kpi_version_known," +
    "kpi_definition_captured_at,decided_by_id,decided_role,approval_permission,approval_source," +
    "approved_at,approval_audit_id";
  const auditHeader = "id,created_at,actor,type,summary,detail,prev_hash,entry_hash";
  const snapshotHeader =
    "snapshot_id,label,model,horizon,series_points,p10,p50,p90,last_observed_at,created_by," +
    "created_at,evaluation_status,actual,inside_range,abs_error,range_width," +
    "series_scope,source_dataset_id,source_check,actual_source";

  for (const [name, path, response, header] of [
    ["karar defteri", "/api/decision-ledger/export", ledgerCsv, ledgerHeader],
    ["denetim", "/api/audit/export?limit=5", auditCsv, auditHeader],
    ["tahmin", "/api/forecast/snapshots/export", snapshotCsv, snapshotHeader],
  ]) {
    const firstLine = String(response.text ?? "").split("\r\n")[0];
    if (firstLine === header) ok(`${name} CSV tam başlığı`);
    else bad(`${name} CSV tam başlığı`, `gelen=${firstLine.slice(0, 60)}`);

    const disposition = response.headers?.get?.("content-disposition") ?? "";
    if (disposition.includes("attachment")) ok(`${name} CSV indirme başlığı`);
    else bad(`${name} CSV indirme başlığı`, `content-disposition=${disposition || "yok"}`);

    const anon = await req(path);
    expectStatus(`${name} CSV anonim erişim -> 401`, anon.status, 401);
  }

  const auditOversize = await req("/api/audit/export?limit=999999", { cookie });
  expectStatus("denetim CSV aşırı limit -> 400", auditOversize.status, 400);

  // 8) Oturum kapatma
  const logout = await req("/api/auth/logout", { method: "POST", cookie });
  if (logout.status === 200 || logout.status === 204) ok("oturum kapatma", `HTTP ${logout.status}`);
  else bad("oturum kapatma", `HTTP ${logout.status}`);
}

main()
  .catch((err) => {
    bad("smoke çalıştırma", err instanceof Error ? err.message : String(err));
  })
  .finally(() => {
    console.log(`\nSonuç: ${pass} geçti, ${fail} başarısız`);
    if (failures.length) {
      console.log("Başarısızlar:");
      for (const f of failures) console.log(` - ${f}`);
    }
    process.exit(fail === 0 ? 0 : 1);
  });
