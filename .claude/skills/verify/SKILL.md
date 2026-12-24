---
name: verify
description: Use when a change to ABYS affects what the app does (pages, API routes, database, auth, connectors, AI, i18n) and before committing, opening a PR or saying it works. Not for changes to docs alone.
---

# ABYS'i çalıştırarak doğrula

Tip denetimi ve birim testler ekranın çalıştığını kanıtlamaz. Değişikliği çalışan uygulamada dene.

1. **Hızlı kapı:** `bash scripts/agent-verify.sh <değişen dosyalar> <ilgili tests/*.test.ts>`
2. **Uygulamanın tamamı:** `npm run verify:app`
   Geçici veritabanı ve demo verisi kurar, üretim derlemesini başlatır, HTTP ve gerçek tarayıcı testlerini
   koşar. Gerçek veriye, `.env.local`'e ve ücretli AI'a dokunmaz. Yaklaşık 1–2 dakika sürer.
   Bu klasörden canlı bir sunucu çalışıyorsa (ör. 3100) derlemeyi geçici kopyada yapar; repo içinde ayrıca `next build` çalıştırma.
3. **Değişen davranışı kendin dene.** `VERIFY_KEEP=1 npm run verify:app` sunucuyu açık bırakır; adres ve giriş
   dosyası çıktının sonundadır. Playwright ile değişen ekranı aç, sonra bozmaya çalış:
   - boş veri, çok uzun metin, bozuk veya negatif sayı, aynı düğmeye iki kez basma
   - TR ve EN; 390 px genişlik
   - yetkisiz rol ve oturumsuz istek; veri okuyan değişiklikte başka kurumun kaydı
4. **Ekran görüntülerine bak:** `.data/verify-app/`. Testin geçmesi ekranın düzgün göründüğü anlamına gelmez.
   Ölçüt `docs/DESIGN.md`.
5. **Tam test paketi**, paylaşılan kod (`src/lib/db`, `auth`, `connectors`, `ai`) değiştiyse: `npm test`
   (yaklaşık 10 dakika, arka planda çalıştır).

`desktop/**` değiştiyse Windows kurulumunu yalnızca `desktop-windows.yml` CI işi doğrular; onun sonucunu bekle.

## Rapor

Neyi çalıştırdığını, ne gördüğünü ve neyi doğrulayamadığını yaz. Derlenmediyse veya açılmadıysa hatayı aynen ver.
Kırılan test eski kalmışsa önce ürünün doğru davrandığını göster, sonra testi düzelt; testi silme veya atlama.

## Bilinen engel

`npm ci` sırasında `cdn.sheetjs.com` 403 veriyorsa bulut ortamının ağ izin listesinde bu alan adı eksiktir.
Kullanıcıdan eklemesini iste; `package.json` içindeki `xlsx` kaynağını değiştirme (npm'deki sürüm eskidir).
