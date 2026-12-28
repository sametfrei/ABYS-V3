# ABYS güvenlik ilkeleri ve tehdit modeli

Neyi, kime karşı koruduğumuzu ve nerede fazla temkinli olmaya gerek olmadığını anlatır.
Ayrıntı: `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`. Kod ile çelişirse kod esastır; bu dosyayı düzelt.

## Koruduklarımız

1. Müşterinin finans ve operasyon verisi
2. Kaynak sistemlerin bağlantı bilgileri
3. Kurumlar arası ayrım
4. Karar ve denetim kaydının doğruluğu

## Kurulum türleri

| Tür | Güven sınırı |
|---|---|
| Windows masaüstü | Tek bilgisayar, sunucu yalnızca `127.0.0.1`. Bilgisayarın yöneticisi güvenilirdir. |
| Sunucu | Ağa açık, birden çok kurum. İstemciden gelen hiçbir şeye güvenilmez. |

## Kime karşı, neyle

| Tehdit | Savunma | Yer |
|---|---|---|
| Başka kurumun verisini okuma | `org_id` yalnızca oturumdan gelir; sorgu filtresi ve veritabanı satır güvenliği | `src/lib/db/repos`, `src/lib/db/row-security.ts` |
| Yetkisini aşan kullanıcı | İzin sunucuda denetlenir; düğmeyi gizlemek yetmez | `src/lib/auth/permissions.ts` |
| Bağlantı ekranından iç ağa sızma | Hedef adres denetimi, çözülen IP'ye sabitleme | `src/lib/net`, `src/lib/connectors/sql-target-policy.ts` |
| Bağlantı üzerinden sunucu sırrını çalma | Yapılandırma sırrın değerini değil adını taşır; adlar kuruma bağlıdır | `src/lib/connectors/secret-policy.ts` |
| Kaynak sistemi bozma | Yalnızca okuma | `src/lib/connectors` |
| Belge veya ERP kaydına gizlenmiş AI talimatı | İçe alınan metin veri sayılır ve çitlenir | `src/lib/ai/untrusted.ts` |
| Modelin can güvenliğini atlaması | Modelden bağımsız sabit not her AI önerisinde durur; metinde tehlike kuralla tanınırsa 112 uyarısı cevaptan önce çıkar, kartı ve analiz sonucunu model yazmaz: kullanıcının kendi cümlesi ve sabit metinler gösterilir, vaka kritik sayılır. Kuralın tanımadığı metinde yerel modele yalnızca "insan tehlikede mi?" diye sorulur; model tanır, ne yapılacağını söylemez. Kural her tehlikeyi tanımaz: uyarının çıkmaması "güvenli" demek değildir | `src/lib/safety-hazards.ts`, `src/lib/safety-steps.ts`, `src/lib/ai/assess-safety.ts`, `src/components/AiSafety.tsx` |
| Modelin yanlış hesap kurması | Model yalnızca işlemi yazar, sonucu kod bulur (`eval` yoktur). Metinde olmayan sayı, tanımsız ad, farklı birim ve bunlara dayanan işlemler elenir; ekranda sonuç her zaman işlemiyle durur, hesaba girmeyen TL tutarı ayrıca yazılır. Kod işlemin anlamını denetleyemez: bu adım yalnızca kör ölçümden geçen modelde açıktır | `src/lib/model-calculations.ts`, `src/lib/ai/assess-calculations.ts`, `src/lib/ai/providers/ollama.ts` |
| Başka siteden istek ve betik ekleme | Origin denetimi, nonce'lu CSP | `src/proxy.ts`, `src/lib/security` |
| Kaydı sonradan değiştirme | Denetim kaydı hash zinciridir; tek yazma yolu vardır | `src/lib/db/repos/audit.ts` |

## Her değişiklikte

- Yeni uç: oturum, izin, zod doğrulaması ve başka kurumla yapılan olumsuz test.
- Yeni dış istek: `src/lib/net` üzerinden.
- Sır; koda, günlüğe, yanıta veya teste yazılmaz.
- Güvenlik denetimi, testi geçirmek için gevşetilmez.

## Açık insan onayı isteyenler

Üretim dağıtımı, migration 18, yıkıcı veritabanı işlemi, canlı müşteri verisi, ücretli AI'ı açma,
sırları değiştirme, güvenlik denetimini gevşetme.

## Fazla temkinli olmaya gerek olmayanlar

- TAIS demo verisi sentetiktir; geçici veritabanında kurulabilir, silinebilir.
- `npm run verify:app` güvenle çalıştırılabilir: geçici veritabanı, rastgele parola, yalnızca yerel adres.
- Masaüstünde bilgisayarın yöneticisine karşı koruma hedeflenmez.
- Yerel HTTP'de `AUTH_COOKIE_SECURE=false` bilinçlidir; yalnızca yerelde kullanılır.
