"use strict";
/* global window, document */

/**
 * AI sağlayıcı kurulum penceresi (renderer). Yalnızca preload'ın açtığı
 * window.abysAiSetup köprüsünü kullanır. Anahtar alanı hiçbir zaman
 * önceden doldurulmaz; kayıtlı anahtar varsa boş bırakmak onu korur.
 */
(function () {
  const api = window.abysAiSetup;
  const form = document.getElementById("form");
  const status = document.getElementById("status");
  const buttons = ["test", "save", "cancel"].map((id) => document.getElementById(id));
  const ERRORS = {
    providerInvalid: "Bir sağlayıcı seçin.",
    urlRequired: "Adres gerekli.",
    urlInvalid: "Geçerli bir http(s) adresi girin.",
    urlCredentials: "Adrese kullanıcı adı veya parola yazmayın.",
    urlHttpsRequired: "EVREN adresi https olmalıdır.",
    modelRequired: "Model adı gerekli.",
    modelInvalid: "Model adı geçersiz karakter içeriyor.",
    apiKeyRequired: "API anahtarı gerekli.",
    apiKeyInvalid: "API anahtarı geçersiz görünüyor (boşluk içermemeli, 8–512 karakter).",
  };
  const RESULTS = {
    ok: "Bağlantı başarılı; model erişilebilir.",
    unauthorized: "Anahtar reddedildi (yetkisiz). Anahtarı kontrol edin.",
    http: "Sunucu hata döndürdü (HTTP {status}).",
    invalidResponse: "Sunucudan beklenmeyen yanıt geldi; adresi kontrol edin.",
    modelMissing: "Bağlantı kuruldu ancak model bulunamadı. Erişilebilir modeller: {available}",
    network: "Sunucuya ulaşılamadı: adres, ağ veya güvenlik duvarını kontrol edin.",
    timeout: "Bağlantı zaman aşımına uğradı.",
    encryptionUnavailable: "Bu sistemde güvenli anahtar depolama kullanılamıyor; anahtar kaydedilmedi.",
    noKey: "Denemek için API anahtarı girin.",
  };

  function fill(template, values) {
    return template.replace(/\{(\w+)\}/g, (_, k) => (values && values[k] != null ? String(values[k]) : ""));
  }
  function show(kind, text) {
    status.className = kind;
    status.textContent = text;
  }
  function busy(on) {
    for (const b of buttons) b.disabled = on;
  }
  function provider() {
    const checked = form.querySelector('input[name="provider"]:checked');
    return checked ? checked.value : "";
  }
  function sync() {
    document.getElementById("evren").hidden = provider() !== "evren";
    document.getElementById("ollama").hidden = provider() !== "ollama";
  }
  function values() {
    const data = { provider: provider() };
    for (const name of ["evrenBaseUrl", "evrenModel", "apiKey", "ollamaUrl", "ollamaModel"]) {
      data[name] = form.elements[name].value;
    }
    return data;
  }
  function showErrors(errors) {
    for (const el of form.querySelectorAll("[data-err]")) el.textContent = "";
    for (const [field, code] of Object.entries(errors || {})) {
      const el = form.querySelector(`[data-err="${field}"]`);
      if (el) el.textContent = ERRORS[code] || code;
      else show("err", ERRORS[code] || code);
    }
  }
  function resultText(result) {
    return fill(RESULTS[result.code] || RESULTS.network, {
      status: result.status,
      available: (result.available || []).join(", ") || "—",
    });
  }

  async function init() {
    const view = await api.load();
    for (const name of ["evrenBaseUrl", "evrenModel", "ollamaUrl", "ollamaModel"]) form.elements[name].value = view[name];
    const radio = form.querySelector(`input[name="provider"][value="${view.provider}"]`);
    if (radio) radio.checked = true;
    if (view.hasStoredKey) {
      form.elements.apiKey.placeholder = "Kayıtlı anahtar korunuyor — değiştirmek için yeni anahtar girin";
    }
    if (!view.encryptionAvailable) {
      document.getElementById("keyHint").textContent = RESULTS.encryptionUnavailable;
    }
    document.getElementById("cancel").textContent = view.firstRun
      ? "Şimdilik demo ile devam et"
      : "Vazgeç";
    sync();
  }

  form.addEventListener("change", sync);
  document.getElementById("test").addEventListener("click", async () => {
    busy(true);
    show("info", "Bağlantı deneniyor…");
    try {
      const result = await api.test(values());
      if (result.errors) {
        showErrors(result.errors);
        show("err", "Formdaki hataları düzeltin.");
      } else {
        showErrors({});
        show(result.ok ? "ok" : "err", resultText(result));
      }
    } finally {
      busy(false);
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    busy(true);
    show("info", "Kaydediliyor…");
    try {
      const result = await api.save(values());
      if (result.errors) {
        showErrors(result.errors);
        show("err", "Formdaki hataları düzeltin.");
      } else if (!result.ok) {
        show("err", resultText(result));
      }
      // Başarılı kayıtta ana süreç pencereyi kapatır.
    } finally {
      busy(false);
    }
  });
  document.getElementById("cancel").addEventListener("click", () => api.cancel());
  init().catch(() => show("err", "Ayarlar okunamadı."));
})();
