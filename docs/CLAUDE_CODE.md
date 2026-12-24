# Claude Code ile çalışma düzeni

## İş verme

Sonucu ve ölçütü söyle, adımları Claude'a bırak.

- Zayıf: "Şu dosyayı aç, 5 kez çalıştır, listeyi bana ver, hangisini düzelteceğini söyleyeyim."
- İyi: "Kararsız testlerin kök nedenini düzelt. CI verisini kullan. Hepsini bul."
- İyi: "Yönetim Merkezi 500 ms altında açılsın. Ölç, düzelt, hedefe ulaşana kadar sürdür."

Sonuç yanlışsa önce şunu sor: Claude'un bunu doğru yapması için hangi bilgi eksikti? O bilgiyi ilgili dokümana ekle.

## Bulut ortamı

- Ağ izin listesine `cdn.sheetjs.com` eklenir; yoksa `npm ci` başarısız olur.
- Kurulum komutu: `npm ci`
- Müşteri verisi, ERP bağlantısı ve gerçek anahtarlar bulut ortamına konmaz.
- Yalnızca yerelde yapılabilenler: Windows kurulum denemesi, müşteri ağındaki ERP, yerel Ollama.

## Kod incelemesi

- Oturumda: `/code-review medium`. Kimlik, kurum ayrımı veya bağlantı kodu değiştiyse ayrıca
  `security-qa-reviewer` agent'ı.
- Her PR'da otomatik: repo sahibi Claude Code'da bir kez `/install-github-app` çalıştırır ve inceleme iş akışını seçer.

## Rutinler

Kopyalanıp zamanlanmış görev olarak verilebilir. Her biri ayrı dalda çalışır ve PR açar; `main`'e doğrudan yazmaz.
Yapacak iş yoksa PR açmaz.

| Sıklık | İstek |
|---|---|
| Haftalık | ABYS'i `verify` skill'iyle baştan sona dene, kırmaya çalış. Bulduğun hataların kök nedenini testiyle birlikte düzelt. |
| Haftalık | CI geçmişindeki kararsız ve yavaş testlerin kök nedenini düzelt. Test silme, atlama. |
| Haftalık | Kullanılmayan kodu ve bağımlılıkları kaldır. Kullanılmadığını kanıtla. |
| Aylık | `docs/` ve `CLAUDE.md` içeriğini kodla karşılaştır; eskiyen bilgiyi düzelt. |
