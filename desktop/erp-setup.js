"use strict";
/* global window, document */

(function () {
  const api = window.abysErpSetup;
  const log = document.getElementById("log");
  const buttons = ["auto", "close"].map((id) => document.getElementById(id));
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
  async function handle(promise) {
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
  document.getElementById("manual").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const data = {};
    for (const name of ["host", "instance", "port", "database", "user", "password"]) data[name] = form.elements[name].value;
    handle(api.manual(data));
  });

  api.load().then((view) => {
    if (view.configured) {
      line("info", `Kayıtlı bağlantı: ${view.summary}.`);
      document.getElementById("auto").textContent = "Yeniden bul ve bağla";
    }
    if (view.progress && view.progress.state === "running") {
      busy(true);
      startPolling();
    }
    renderProgress(view.progress);
  });
})();
