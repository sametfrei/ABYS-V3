"use strict";
/* global window, document */

(function () {
  const api = window.abysErpSetup;
  const log = document.getElementById("log");
  const buttons = ["auto", "schema", "close"].map((id) => document.getElementById(id));
  const FIELD_ERRORS = {
    hostInvalid: "Geçerli bir sunucu adresi girin.",
    instanceInvalid: "Örnek adı yalnızca harf, rakam ve _ içerebilir.",
    portInvalid: "Port 1–65535 arasında olmalı.",
    portOrInstanceRequired: "Örnek adı veya port girin.",
    databaseInvalid: "Veritabanı adı gerekli.",
    userRequired: "Kullanıcı adı gerekli.",
    passwordRequired: "Parola gerekli.",
  };
  const STEP_TEXT = { pending: "bekliyor", running: "aktarılıyor…", done: "tamam", failed: "başarısız" };
  let timer = null;

  function line(kind, text) {
    const div = document.createElement("div");
    div.className = kind;
    div.textContent = text;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }
  function busy(on) {
    for (const b of buttons) b.disabled = on && b.id !== "close";
    document.querySelector("#manual button").disabled = on;
    for (const b of document.querySelectorAll("#review button")) b.disabled = on;
  }
  function renderProgress(p) {
    if (!p || p.state === "idle") return;
    document.getElementById("progress").hidden = false;
    for (const key of ["products", "inventory", "summary", "sales"]) {
      const s = p.steps[key];
      let text = STEP_TEXT[s.status] || s.status;
      if (s.written) text += ` — ${s.written.toLocaleString("tr-TR")} kayıt`;
      if ((key === "sales" || key === "summary") && s.lastDate) text += ` (son gün ${s.lastDate.slice(0, 10)})`;
      document.getElementById(`p-${key}`).textContent = text;
    }
    if (p.state === "done") {
      line("ok", "Aktarım tamamlandı. Bundan sonra ERP12'deki yeni satışlar ve stok değişiklikleri kendiliğinden gelir.");
      if (p.profile === "confirmed" || p.profile === "existing") {
        line("ok", "Ciro, brüt kâr marjı, ortalama sepet ve iade oranı aylık olarak hesaplanıyor; Yönetim Merkezi'nde görebilirsiniz.");
      } else if (p.profile === "skipped") {
        line("info", "KPI'ların hesaplanması için Keşif ekranından sektör paketinizi onaylayın.");
      }
      stopPolling();
      busy(false);
    } else if (p.state === "failed") {
      line("err", `Aktarım durdu: ${p.error || "bilinmeyen hata"}. Pencereyi kapatıp yeniden deneyebilirsiniz; kaldığı yerden devam eder.`);
      stopPolling();
      busy(false);
    }
  }
  function startPolling() {
    stopPolling();
    timer = window.setInterval(async () => renderProgress(await api.status()), 2000);
  }
  function stopPolling() {
    if (timer) window.clearInterval(timer);
    timer = null;
  }
  /** Birden fazla etkin veritabanı: seçim kullanıcınındır. */
  function showChoices(choices) {
    const box = document.getElementById("choices");
    box.textContent = "";
    box.hidden = !choices.length;
    for (const c of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `${c.database} — son fiş ${c.latest.split("-").reverse().join(".")}, son 30 günde ${c.recent.toLocaleString("tr-TR")} fiş`;
      button.addEventListener("click", () => handle(api.auto({ instance: c.instance, database: c.database })));
      box.appendChild(button);
    }
  }
  const number = (n) => Number(n).toLocaleString("tr-TR");
  const date = (iso) => (iso ? iso.split("-").reverse().join(".") : "—");
  /** Kaynak değişmiş: hangi veritabanı olduğu ve kanıt gösterilir, karar kullanıcınındır. */
  function showReview(review) {
    const box = document.getElementById("review");
    box.hidden = !review;
    if (!review) return;
    const { connected: c, previous: p, evidence: e } = review;
    document.getElementById("reviewReason").textContent = `${review.reason} Hiçbir kayıt aktarılmadı.`;
    const rows = document.getElementById("reviewRows");
    rows.textContent = "";
    for (const cells of [
      ["Veritabanı", p.database || "—", c.database],
      ["Sunucu", p.server || "—", c.server],
      ["Örnek ürünler", p.sampleProducts.join(", ") || "—", c.sampleProducts.join(", ") || "—"],
      ["Ürün sayısı", "—", number(c.products)],
      ["Son fiş", "—", date(c.lastReceipt)],
    ]) {
      const tr = document.createElement("tr");
      for (const text of cells) tr.appendChild(document.createElement("td")).textContent = text;
      rows.appendChild(tr);
    }
    document.getElementById("reviewEvidence").textContent =
      `Karşılaştırma: ${number(e.products.known)} üründen ${number(e.products.matched)} tanesinin adı aynı; ` +
      `${number(e.days.compared)} günden ${number(e.days.matched)} gününün satışı aynı. ` +
      (review.canContinue ? "Satış geçmişi uyuşuyor." : "Satış geçmişi uyuşmadığı için mevcut kayıtların üstüne aktarılamaz.");
    document.getElementById("reviewContinue").hidden = !review.canContinue;
  }
  async function decide(decision) {
    busy(true);
    const result = await api.decide(decision).catch((error) => ({ ok: false, error: String(error && error.message ? error.message : error) }));
    if (result.cancelled) return busy(false);
    showReview(null);
    if (!result.ok) line("err", result.error || "Onay tamamlanamadı.");
    else if (result.separated) line("ok", `Önceki veritabanı saklandı (${result.kept}; yedek ${result.backup}). Açılan ekranda yeni işletmenin ilk kurulumunu yapın, sonra bu pencereden yeniden bağlanın.`);
    else {
      line("ok", "Kaynak onaylandı; veriler aktarılıyor.");
      renderProgress(result.progress);
      return startPolling();
    }
    busy(false);
  }
  async function handle(promise) {
    showChoices([]);
    showReview(null);
    busy(true);
    try {
      const result = await promise;
      if (result.errors) {
        for (const el of document.querySelectorAll("[data-err]")) el.textContent = "";
        for (const [field, code] of Object.entries(result.errors)) {
          const el = document.querySelector(`[data-err="${field}"]`);
          if (el) el.textContent = FIELD_ERRORS[code] || code;
        }
        busy(false);
        return;
      }
      if (result.review) {
        line("info", "Önceki bağlantınız korundu.");
        showReview(result.review);
        busy(false);
        return;
      }
      if (result.choices) {
        line("info", result.error);
        showChoices(result.choices);
        busy(false);
        return;
      }
      if (!result.ok) {
        line("err", result.error || "Bağlantı kurulamadı.");
        if (result.suggestManual) document.getElementById("manualBox").open = true;
        busy(false);
        return;
      }
      line("ok", "Bağlantı kaydedildi; veriler aktarılıyor. Bu pencereyi kapatabilirsiniz, aktarım arka planda sürer.");
      renderProgress(result.progress);
      startPolling();
    } catch (error) {
      line("err", String(error && error.message ? error.message : error));
      busy(false);
    }
  }

  api.onProgress((message) => line(message.kind || "info", message.text));
  document.getElementById("auto").addEventListener("click", () => handle(api.auto()));
  document.getElementById("close").addEventListener("click", () => api.close());
  document.getElementById("schema").addEventListener("click", async () => {
    busy(true);
    line("info", "ERP12 tablo listesi okunuyor…");
    const saved = await api.schema();
    line(saved.ok ? "ok" : "err", saved.ok ? `Masaüstüne kaydedildi: ${saved.file} (${saved.tables} tablo). Cari, alış ve tahsilat bağlantısı için bu dosyayı ABYS geliştiricisine iletin.` : saved.error);
    busy(false);
  });
  document.getElementById("manual").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const data = {};
    for (const name of ["host", "instance", "port", "database", "user", "password"]) data[name] = form.elements[name].value;
    handle(api.manual(data));
  });

  document.getElementById("reviewContinue").addEventListener("click", () => void decide("continue"));
  document.getElementById("reviewSeparate").addEventListener("click", () => void decide("separate"));
  document.getElementById("reviewCancel").addEventListener("click", () => showReview(null));

  api.load().then((view) => {
    if (view.configured) {
      line("info", `Kayıtlı bağlantı: ${view.summary}.`);
      document.getElementById("auto").textContent = "Yeniden bul ve bağla";
      document.getElementById("schema").hidden = false;
      // Bağlantı kurulduktan sonra veritabanı değiştirilmişse aktarım durmuştur; nedeni ve seçenekler burada görünür.
      void api.review().then((r) => r.ok && showReview(r.review));
    }
    if (view.progress && view.progress.state === "running") {
      busy(true);
      startPolling();
    }
    renderProgress(view.progress);
  });
})();
