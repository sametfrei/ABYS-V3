# Windows kod imzalama

**Durum: kurulum dosyası imzasız.** Windows "bilinmeyen yayıncı" uyarısı gösterir. Sertifika satın alınmadan giderilemez.

## Seçenekler
- **Bulut imzalama** (ör. Azure'un imzalama hizmeti): electron-builder `win.azureSignOptions` ile destekler. Şirketinizin
  bulunduğu ülkede sunulup sunulmadığını başvurudan önce kontrol edin.
- **OV/EV sertifikası:** 2023'ten beri yeni sertifikaların özel anahtarı donanım anahtarında veya bulut kasasında tutulur;
  dışa aktarılabilir PFX genellikle verilmez. Sağlayıcıya "GitHub Actions'tan imzalanabilir mi?" diye sorun.
- **Elinizde PFX varsa:** aşağıdaki hazır yol yeterlidir.

## PFX ile hazır yol
GitHub → Settings → Secrets and variables → Actions:

| Ad | İçerik |
|---|---|
| `WINDOWS_CSC_LINK` | PFX dosyasının base64 metni |
| `WINDOWS_CSC_KEY_PASSWORD` | PFX parolası |

`.github/workflows/desktop-windows.yml` sırlar varsa imzalar. Sır tanımlı olduğu hâlde imza geçerli değilse iş **başarısız**
olur; sır yoksa imzasız üretir ve özete "not signed" yazar. PFX dosyasını ve parolayı repoya veya sohbete koymayın.

## İmzaladıktan sonra
1. İndirilen dosyada: Özellikler → Dijital İmzalar.
2. Temiz bir Windows'ta uyarının kalktığını deneyin; yeni sertifikada uyarı bir süre daha görünebilir.
3. İmzasız sürümden imzalı sürüme güncellemeyi deneyin.

Bugünkü koruma: uygulama içi güncelleme, indirilen dosyayı yayımlanan SHA-256 özetiyle doğrular. Bu bozuk indirmeyi
yakalar; GitHub hesabı ele geçirilirse korumaz. İmza bu açığı da kapatır.
