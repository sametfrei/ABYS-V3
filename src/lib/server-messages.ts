import type { Locale } from "@/lib/i18n";

/**
 * Sunucu tarafında üretilen (kütüphane/repo/doğrulayıcı) bilinen mesajların
 * TR/EN kataloğu. Kaynak metin Türkçedir ve fırlatma noktasında değişmez;
 * API sınırında yalnızca bu katalogdaki BİREBİR şablonlar çevrilir.
 *
 * - `{0}`, `{1}` … yer tutucuları kaynak metindeki değişken kısımlardır
 *   (sayı, alan adı, kullanıcı verisi); değerleri çevrilmeden taşınır.
 * - Katalogda olmayan mesaj "bilinmeyen" sayılır: çağıran güvenli yerelleştirilmiş
 *   yedek metin döndürür, ham mesaj istemciye gitmez (bkz. `publicErrorText`).
 */
const CATALOG: ReadonlyArray<readonly [tr: string, en: string]> = [
  // Dosya ayrıştırma / belge
  ["Desteklenmeyen dosya türü: {0}", "Unsupported file type: {0}"],
  ["JSON dosyası ayrıştırılamadı.", "The JSON file could not be parsed."],
  ["JSON kökü bir dizi veya records/data/items dizisi içermeli.", "The JSON root must be an array or contain a records/data/items array."],
  ["Başlık satırında tekrarlanan sütun: '{0}'.", "Duplicate column in the header row: '{0}'."],
  ["Dosya konnektörü yalnızca dosya yüklemesiyle çalışır (POST /api/connectors/[id]/import).", "A file connector runs only through file upload (POST /api/connectors/[id]/import)."],
  ["Dosya {0} satır içeriyor; sınır {1}. Dosyayı bölerek yükleyin.", "The file contains {0} rows; the limit is {1}. Split the file and upload it in parts."],
  ["Belgeden metin çıkarılamadı (içerik boş).", "No text could be extracted from the document (content is empty)."],
  // Optimizasyon
  ["Hesaplama sonucu güvenli sayı aralığının dışına çıktı.", "The calculation result is outside the safe numeric range."],
  ["En az bir tahsis seçeneği gerekir.", "At least one allocation option is required."],
  ["Kaynak kimlikleri boş veya tekrarlı olamaz.", "Resource IDs cannot be empty or duplicated."],
  ["Kaynak adı gerekli.", "Resource name is required."],
  ["Kapasite 0 ile {0} arasında olmalı.", "Capacity must be between 0 and {0}."],
  ["Seçenek kimlikleri boş veya tekrarlı olamaz.", "Option IDs cannot be empty or duplicated."],
  ["Seçenek adı gerekli.", "Option name is required."],
  ["Minimum birim negatif olmayan tam sayı olmalı.", "Minimum units must be a non-negative integer."],
  ["Maksimum birim 0 ile {0} arasında tam sayı olmalı.", "Maximum units must be an integer between 0 and {0}."],
  ["Minimum birim maksimumu aşamaz.", "Minimum units cannot exceed the maximum."],
  ["Birim değeri 0 ile {0} arasında olmalı.", "Unit value must be between 0 and {0}."],
  ["Tanımsız kaynak kullanılıyor.", "An undefined resource is used."],
  ["Birim kaynak tüketimi 0 ile {0} arasında olmalı.", "Resource consumption per unit must be between 0 and {0}."],
  // Dijital ikiz senaryo karşılaştırması
  ["Senaryo sonucu güvenli sayı aralığının dışına çıktı.", "The scenario result is outside the safe numeric range."],
  ["{0} sayısal olmalı.", "{0} must be numeric."],
  ["{0} güvenli sayı aralığı dışında.", "{0} is outside the safe numeric range."],
  ["Geçersiz para birimi: {0}", "Invalid currency: {0}"],
  ["Geçersiz operasyon metriği: {0}", "Invalid operational metric: {0}"],
  ["{0} senaryo sonrası negatif olamaz.", "{0} cannot be negative after the scenario."],
  ["Senaryo KPI'sı \"{0}\" birden fazla veri kaynağında var; kaynak kapsamı (scope) belirtilmeli.", "Scenario KPI \"{0}\" exists in more than one data source; specify the source scope."],
  ["Senaryo KPI'sı mevcut dijital ikizde bulunamadı: {0}", "Scenario KPI not found in the current digital twin: {0}"],
  ["{0} için mevcut sayısal KPI değeri yok.", "There is no current numeric KPI value for {0}."],
  ["Senaryo riski kod, başlık ve kanıt içermeli.", "A scenario risk must include a code, a title and evidence."],
  // Karar–sinyal bağlantısı
  ["Sinyal bağlantı gerekçesi zorunludur.", "A reason for linking the signal is required."],
  ["Vaka veya sinyal bulunamadı.", "Case or signal not found."],
  // Aksiyonlar
  ["Aksiyonun bağlanacağı karar kaydı bulunamadı.", "The decision record to link the action to was not found."],
  ["Sorumlu ve geçerli bitiş tarihi gerekli.", "An owner and a valid due date are required."],
  ["Aksiyon bulunamadı.", "Action not found."],
  ["Yalnızca açık veya yürütülen aksiyonun planı düzenlenebilir.", "Only the plan of an open or in-progress action can be edited."],
  ["Geçersiz aksiyon durumu.", "Invalid action status."],
  ["Güncellenecek durum veya ilerleme notu gerekli.", "A status or progress note to update is required."],
  ["Aksiyonun mevcut durumu geçersiz; otomatik düzeltme yapılmadı.", "The action's current status is invalid; no automatic correction was made."],
  ["Aksiyon '{0}' durumundan '{1}' durumuna geçemez.", "The action cannot move from '{0}' to '{1}'."],
  ["Karar '{0}' durumunda; yürütme için insan onayı gerekli.", "The decision is in '{0}' state; human approval is required for execution."],
  ["Karar durumu yürütme başlatmaya uygun değil.", "The decision state does not allow starting execution."],
  ["Sonuç bağlanacak karar kaydı bulunamadı.", "The decision record to link the outcome to was not found."],
  // Yürütme hazırlığı
  ["Yürütme özeti gerekli.", "An execution summary is required."],
  ["Bu idempotency anahtarı farklı bir aksiyon veya yürütme içeriğiyle daha önce kullanıldı.", "This idempotency key was already used with a different action or execution content."],
  ["Yalnızca açık veya yürütülen bir aksiyon için hazırlık yapılabilir.", "Preparation is only possible for an open or in-progress action."],
  ["Karar onaylanmadan yürütme hazırlığı oluşturulamaz.", "Execution preparation cannot be created before the decision is approved."],
  ["Yürütme hazırlığı için aksiyona sorumlu ve bitiş tarihi atanmalıdır.", "The action needs an owner and a due date before execution preparation."],
  ["Yürütme hazırlığı bulunamadı.", "Execution preparation not found."],
  ["Yalnızca hazırlanmış bir niyet onaylanabilir.", "Only a prepared intent can be approved."],
  ["Dört göz kuralı: yürütme hazırlığını hazırlayan kişi aynı hazırlığı onaylayamaz; başka bir yetkili onaylamalı.", "Four-eyes rule: the person who prepared this execution cannot approve it; another authorized approver must approve."],
  ["Yürütme hazırlığı bu sırada değişti; güncel kaydı yeniden yükleyin.", "The execution preparation changed in the meantime; reload the current record."],
  // KPI sonuç ölçümü
  ["Bu karar için doğrulanmış KPI ölçümü zaten kaydedilmiş.", "A verified KPI measurement has already been recorded for this decision."],
  ["Bu karar için doğrulanmış KPI ölçümü eşzamanlı olarak kaydedilmiş.", "A verified KPI measurement for this decision was recorded concurrently."],
  ["Karar kaydı bu kurumda bulunamadı.", "The decision record was not found in this organization."],
  ["Yalnızca kabul edilmiş veya değiştirilerek onaylanmış kararlar ölçülebilir.", "Only accepted or modified-and-approved decisions can be measured."],
  ["Karar insan onayı provenance'ı taşımıyor; yetkili bir insan onayı olmadan sonuç ölçülemez.", "The decision has no human-approval provenance; the outcome cannot be measured without an authorized human approval."],
  ["Onaylayan kullanıcı, rol, onay zamanı veya audit referansı eksik; onay doğrulanmış sayılmaz.", "The approving user, role, approval time or audit reference is missing; the approval is not considered verified."],
  ["Onay anındaki rol/yetki karar kaydetmeye yetkili değil; onay doğrulanmış sayılmaz.", "The role/permission at approval time was not authorized to record decisions; the approval is not considered verified."],
  ["Karar bir KPI sinyalinden türetilmemiş; eylem öncesi/sonrası ölçülecek KPI etiketi yok.", "The decision was not derived from a KPI signal; there is no KPI label to measure before/after the action."],
  ["\"{0}\" için kayıtlı KPI tanımı yok; yön güvenilir biçimde belirlenemez.", "There is no registered KPI definition for \"{0}\"; the direction cannot be determined reliably."],
  ["\"{0}\" KPI tanımı güncel sürümünde insan onayı taşımıyor; doğrulanmış sonuç ölçümünde kullanılamaz.", "The current version of the \"{0}\" KPI definition has no human approval; it cannot be used for a verified outcome measurement."],
  ["KPI tanımının formül metni yok; gözlemlerin hangi hesaplama sürümüyle üretildiği doğrulanamaz.", "The KPI definition has no formula text; the calculation version behind the observations cannot be verified."],
  ["KPI yönü için en az iki referans (hedef/uyarı/kritik eşik) gerekli; mevcut tanım yönü kanıtlamıyor.", "At least two references (target/warning/critical threshold) are required for the KPI direction; the current definition does not prove the direction."],
  ["Karara bağlı bir aksiyon yok; yürütme tamamlanmadan sonuç ölçülemez.", "No action is linked to the decision; the outcome cannot be measured before execution is complete."],
  ["Aksiyon henüz tamamlanmadı; KPI yeniden ölçümü için yürütme bitmiş olmalı.", "The action is not complete yet; execution must be finished before the KPI is re-measured."],
  ["Ölçüm bitiş zamanı geçersiz.", "The measurement end time is invalid."],
  ["Ölçüm bitişi aksiyonun tamamlanma zamanından önce olamaz.", "The measurement end cannot be before the action's completion time."],
  ["Resmî ölçüm vadesi {0}; bu tarihten önceki veriler yalnızca ara değerlendirmedir ve resmî sonuç/kalibrasyon olarak kaydedilmez.", "The official measurement date is {0}; data before this date is only an interim assessment and is not recorded as an official outcome/calibration."],
  ["\"{0}\" için eylem başlangıcından önceki sayısal KPI gözlemi yok.", "There is no numeric KPI observation for \"{0}\" before the action started."],
  ["\"{0}\" için ölçüm kapsamında ({1}) sonraki gözlem yok; sonraki değer başka bir kaynaktan ({2}) geliyor. Farklı kaynaklar karşılaştırılmaz.", "There is no later observation for \"{0}\" in the measurement scope ({1}); the later value comes from another source ({2}). Different sources are not compared."],
  ["\"{0}\" için resmî ölçüm vadesinden ({1}) sonra yeni KPI gözlemi yok.", "There is no new KPI observation for \"{0}\" after the official measurement date ({1})."],
  ["\"{0}\" için aksiyon tamamlandıktan sonraki sayısal KPI gözlemi yok.", "There is no numeric KPI observation for \"{0}\" after the action was completed."],
  ["Gözlemlerden en az biri KPI tanım/formül sürümü taşımıyor; sürümü bilinmeyen değerler karşılaştırılmaz.", "At least one observation has no KPI definition/formula version; values with an unknown version are not compared."],
  ["Önceki ve sonraki gözlem farklı KPI tanım/formül sürümüyle üretilmiş; değerler doğrudan karşılaştırılamaz.", "The earlier and later observations were produced with different KPI definition/formula versions; the values cannot be compared directly."],
  ["KPI tanımı gözlemden sonra değişmiş; eski gözlem güncel tanımla doğrulanmış sayılmaz.", "The KPI definition changed after the observation; the old observation is not considered verified against the current definition."],
  ["Önceki ve sonraki gözlem farklı veri kaynaklarından; kaynak değişimi KPI değişimiyle karıştırılamaz.", "The earlier and later observations come from different data sources; a source change cannot be confused with a KPI change."],
  ["Önceki/sonraki gözlem veya karar farklı kapsamda (sektör); aynı kapsam olmadan karşılaştırma geçersizdir.", "The earlier/later observation or the decision is in a different scope (sector); the comparison is invalid without the same scope."],
  ["KPI gözlemleri sayısal değil.", "The KPI observations are not numeric."],
  // Sektörel çözüm araçları
  ["Çözüm aracı çalıştırması bulunamadı.", "Solution tool run not found."],
  ["Örnek veriyle yapılan analiz karar vakasına dönüştürülemez; kendi verinizi yükleyin.", "An analysis run on sample data cannot be turned into a decision case; upload your own data."],
  ["Başarısız analiz karar vakasına dönüştürülemez.", "A failed analysis cannot be turned into a decision case."],
  ["Bu analiz bir aksiyon önerisi üretmedi.", "This analysis did not produce an action recommendation."],
  ["Başlangıç veya izleme çalıştırması bulunamadı.", "Baseline or follow-up run not found."],
  ["Başlangıç analizinden karar vakası oluşturulmamış.", "No decision case was created from the baseline analysis."],
  ["İzleme analizi başlangıçla aynı araçla yapılmalı.", "The follow-up analysis must use the same tool as the baseline."],
  ["Örnek veriyle sonuç ölçülemez; gerçek veriyle yeniden çalıştırın.", "An outcome cannot be measured with sample data; re-run with real data."],
  ["Bu izleme analizi zaten başka bir ölçümde ya da vakada kullanıldı.", "This follow-up analysis has already been used in another measurement or case."],
  ["Bu vaka için henüz karar verilmedi; önce Karar Merkezi'nde karar verin.", "No decision has been made for this case yet; decide in the Decision Center first."],
  ["Reddedilen veya onay bekleyen kararın sonucu ölçülmez.", "The outcome of a rejected or pending decision is not measured."],
  ["İzleme analizi karardan sonra yapılmış olmalı.", "The follow-up analysis must have been run after the decision."],
  ["Bu kararın sonucu zaten kaydedildi.", "The outcome of this decision has already been recorded."],
  ["Sonuç ölçülemedi.", "The outcome could not be measured."],
  ["Araç bulunamadı.", "Tool not found."],
  // İş profili keşfi
  ["Taslak için bağlı sistemlerden gözlenmiş alan yok.", "There are no observed fields from connected systems for a draft."],
  ["Keşif güvenilir bir sektör paketi öneriyor; taslak yerine paketi onaylayın.", "Discovery suggests a reliable sector pack; confirm the pack instead of a draft."],
  ["Taslak kısmi kanıta dayanır; açık onay gerekir.", "The draft is based on partial evidence; explicit confirmation is required."],
  ["Bu veri kümesi için onaylanmış iş profili zaten var.", "A confirmed business profile already exists for this dataset."],
  ["Bilinmeyen sektör paketi.", "Unknown sector pack."],
  ["Alt sektör seçilen pakete ait değil.", "The subsector does not belong to the selected pack."],
  ["Seçilen sektör paketini destekleyen yeterli yapısal veri sinyali yok.", "There are not enough structural data signals supporting the selected sector pack."],
  ["Keşif güveni düşük veya alternatifler yakın; düşük güveni açıkça onaylayın.", "Discovery confidence is low or alternatives are close; explicitly acknowledge the low confidence."],
  // Kanonik kayıt / altın kayıt
  ["Kanonik kimlik birden fazla varlık türüyle eşleşiyor.", "The canonical identity matches more than one entity type."],
  ["Aynı kaynak birden fazla kez gönderildi.", "The same source was sent more than once."],
  ["Kaynak öncelikleri benzersiz olmalı.", "Source priorities must be unique."],
  ["Kaynak konfigürasyonlarından biri bu organizasyonda bulunamadı.", "One of the source configurations was not found in this organization."],
  ["Kaynak konfigürasyonu bu varlık türü için değil.", "The source configuration is not for this entity type."],
  // Veri kalitesi
  ["Karantina kaydı bulunamadı.", "Quarantine record not found."],
  ["Bu kayıt kimlik çakışması değil; genel karantina çözümü kullanılmalı.", "This record is not an identity conflict; use the general quarantine resolution."],
  ["Kimlik çakışması daha önce kapatılmış.", "The identity conflict has already been closed."],
  ["Kimlik çakışması kaydı uygulanabilir bir öneri taşımıyor.", "The identity conflict record has no applicable proposal."],
  ["Kaynak bağlantısı çakışma kaydından sonra değişmiş; yeniden inceleme gerekiyor.", "The source link changed after the conflict was recorded; it needs to be reviewed again."],
  // Karar yaşam döngüsü
  ["Vaka bulunamadı.", "Case not found."],
  ["Bu vaka karar almaya uygun değil (durum: {0}).", "This case is not eligible for a decision (status: {0})."],
  ["Bu vaka için karar zaten kaydedilmiş.", "A decision has already been recorded for this case."],
  ["Bu rol karar kaydetmeye yetkili değil.", "This role is not authorized to record decisions."],
  // Konnektörler
  ["Senkron aralığı {0}–{1} dakika arasında bir tam sayı olmalı.", "The sync interval must be an integer between {0} and {1} minutes."],
  ["Konnektör konfigürasyonu bu organizasyona ait değil.", "The connector configuration does not belong to this organization."],
  ["Kaynak kaydın güçlü kimliği önceki bağlantıdan farklı. Otomatik kimlik değişimi durduruldu; inceleme gerekiyor.", "The strong identity of the source record differs from the previous link. Automatic identity change was stopped; review is required."],
  ["Bu konnektör için zaten çalışan bir senkronizasyon var.", "A sync is already running for this connector."],
  ["Konnektör konfigürasyonu bu sırada değişti. Güncel eşlemeyi yeniden yükleyin.", "The connector configuration changed in the meantime. Reload the current mapping."],
  // SSRF (giden istek koruması)
  ["Geçersiz URL.", "Invalid URL."],
  ["Yalnızca http/https şemasına izin verilir.", "Only the http/https schemes are allowed."],
  ["URL içinde kimlik bilgisi kabul edilmez.", "Credentials are not accepted in the URL."],
  ["Ana bilgisayar adı çözümlenemedi.", "The host name could not be resolved."],
  ["İç ağ hedeflerine erişim reddedildi (SSRF koruması).", "Access to internal network targets was denied (SSRF protection)."],
  // Veri yükleme satır doğrulaması
  ["Aynı KPI ve tarih için satır {0} ile çakışıyor.", "Conflicts with row {0} for the same KPI and date."],
  ["Bu KPI ve tarih için kayıtlı farklı bir değer var ({0}); üzerine yazılmaz.", "A different value is already recorded for this KPI and date ({0}); it is not overwritten."],
  // AI kapısı (kota/bütçe/kapasite) — sağlayıcı ham yanıtı değil, sunucu metni
  ["AI kapasitesi dolu (eşzamanlı en fazla {0}). Lütfen birazdan tekrar deneyin.", "AI capacity is full (at most {0} concurrent). Please try again shortly."],
  ["Kurumun 24 saatlik AI çağrı bütçesi doldu ({0}).", "The organization's 24-hour AI call budget is used up ({0})."],
  ["Kurumun 24 saatlik AI kredi bütçesi doldu ({0}).", "The organization's 24-hour AI credit budget is used up ({0})."],
  ["Kurulumun 24 saatlik toplam AI çağrı tavanı doldu ({0}).", "The installation's 24-hour total AI call cap is reached ({0})."],
  ["Ücretli AI çağrıları bu kurulumda kapalı (ABYS_AI_PAID_CALLS=disabled).", "Paid AI calls are disabled on this installation (ABYS_AI_PAID_CALLS=disabled)."],
  ["AI sağlayıcısı kota/kapasite sınırında; {0} sn sonra tekrar denenecek.", "The AI provider is at its quota/capacity limit; it will be retried in {0} s."],
  // Rota şemaları (src/lib/data/route-schemas.ts)
  ["Tanımsız rol. Geçerli roller: {0}", "Undefined role. Valid roles: {0}"],
  ["allowedRoles boş olamaz; kısıt yoksa alanı göndermeyin", "allowedRoles cannot be empty; omit the field if there is no restriction"],
  ["başlık gerekli", "title is required"],
  ["başlık en fazla {0} karakter olmalı", "title must be at most {0} characters"],
  ["geçersiz belge türü", "invalid document type"],
  ["metin en fazla {0} karakter olmalı", "text must be at most {0} characters"],
  ["allowedRoles geçerli bir JSON dizi olmalı.", "allowedRoles must be a valid JSON array."],
  ["Geçersiz allowedRoles: {0}", "Invalid allowedRoles: {0}"],
  ["limit tam sayı olmalı", "limit must be an integer"],
  ["limit 1 ile {0} arasında olmalı", "limit must be between 1 and {0}"],
  ["limit 1 ile {0} arasında tam sayı olmalı", "limit must be an integer between 1 and {0}"],
  ["Geçersiz sektör.", "Invalid sector."],
  // Karar seçenekleri girdi doğrulaması (src/lib/decision-options.ts)
  ["En az iki seçenek gerekir.", "At least two options are required."],
  ["Kriter kimlikleri boş veya tekrarlı olamaz.", "Criterion IDs cannot be empty or duplicated."],
  ["Ağırlık pozitif sayı olmalı.", "Weight must be a positive number."],
  ["Skor sayısal olmalı.", "Score must be numeric."],
  // KPI yükleme satır doğrulaması (src/lib/data/kpi-column-mapping.ts)
  ["KPI etiketi boş.", "The KPI label is empty."],
  ["KPI etiketi {0} karakteri aşıyor.", "The KPI label exceeds {0} characters."],
  ["KPI etiketi formül karakteriyle başlıyor (= + - @).", "The KPI label starts with a formula character (= + - @)."],
  ["KPI sütun başlığı geçersiz (boş, çok uzun veya formül karakteriyle başlıyor).", "The KPI column header is invalid (empty, too long or starts with a formula character)."],
  ["Geçersiz tarih: \"{0}\"", "Invalid date: \"{0}\""],
  ["Geçersiz sayı: \"{0}\"", "Invalid number: \"{0}\""],
  // Bitrix24 senkronu (src/lib/integrations/bitrix24/*) — sağlayıcı ham metni bu kataloğa girmez
  ["Live bağlantı yapılandırılmamış: {0}", "Live connection is not configured: {0}"],
  ["field-mapping dosyasında entityTypeId tanımlı değil.", "entityTypeId is not defined in the field-mapping file."],
  ["Kanonik kayıtlar kalıcılaştırılamadı: {0}", "Canonical records could not be persisted: {0}"],
  ["bilinmeyen hata", "unknown error"],
  ["Bitrix24 API hatası ({0}).", "Bitrix24 API error ({0})."],
  ["Konnektör demo modda; live bağlantı testi geçerli değil.", "The connector is in demo mode; a live connection test does not apply."],
  ["Bağlantı başarılı.", "Connection successful."],
  ["Webhook kimlik bilgisi eksik.", "Webhook credential is missing."],
  ["OAuth kimlik bilgisi eksik (client id/secret/refresh token).", "OAuth credential is missing (client id/secret/refresh token)."],
  ["OAuth jeton yenileme isteği başarısız oldu.", "The OAuth token refresh request failed."],
  ["OAuth jeton yenileme reddedildi (HTTP {0}).", "The OAuth token refresh was rejected (HTTP {0})."],
  ["OAuth yanıtında access_token yok.", "The OAuth response has no access_token."],
  ["BITRIX24_BASE_URL eksik.", "BITRIX24_BASE_URL is missing."],
  ["Kimlik bilgisi yapılandırılmamış (ne webhook ne oauth).", "No credential is configured (neither webhook nor oauth)."],
  ["Bu istemci yalnızca live modda kullanılır.", "This client is only used in live mode."],
  ["Bitrix24 isteği başarısız (HTTP {0}).", "The Bitrix24 request failed (HTTP {0})."],
  ["Hız sınırı (HTTP {0}).", "Rate limit (HTTP {0})."],
  ["Sunucu hatası (HTTP {0}).", "Server error (HTTP {0})."],
  ["Bitrix24 isteği bilinmeyen nedenle başarısız oldu.", "The Bitrix24 request failed for an unknown reason."],
  // Zod özel doğrulama mesajları (rota şemaları)
  ["Yürütme yükü en fazla 50.000 karakter olabilir.", "The execution payload can be at most 50,000 characters."],
  ["Idempotency anahtarı yalnızca güvenli karakterler içermeli.", "The idempotency key may only contain safe characters."],
  ["Sorumlu ve bitiş tarihi birlikte gerekli.", "Owner and due date are required together."],
  ["Plan ve durum güncellemesi ayrı istekler olmalı.", "Plan and status updates must be separate requests."],
  ["Durum, ilerleme notu veya plan güncellemesi gerekli.", "A status, progress note or plan update is required."],
  ["Parolalar eşleşmiyor.", "The passwords do not match."],
  ["e-posta en fazla 254 karakter olmalı", "email must be at most 254 characters"],
  ["parola en fazla 200 karakter olmalı", "password must be at most 200 characters"],
  ["mevcut parola en fazla 200 karakter olmalı", "current password must be at most 200 characters"],
  ["id veya allOthers alanlarından tam olarak biri gerekli", "exactly one of id or allOthers is required"],
  ["Bir eşleme en fazla 200 alan içerebilir.", "A mapping can contain at most 200 fields."],
  ["En az bir alan eşlemesi gerekli.", "At least one field mapping is required."],
  ["connectionString veya connectionStringEnvVar alanlarından tam olarak biri verilmeli.", "Exactly one of connectionString or connectionStringEnvVar must be provided."],
  ["Para birimi üç büyük harfli ISO kodu olmalı.", "Currency must be a three-letter uppercase ISO code."],
  ["Para birimi üç harfli ISO kodu olmalı.", "Currency must be a three-letter ISO code."],
  ["Alt sınır beklenen değerden büyük olamaz.", "The lower bound cannot be greater than the expected value."],
  ["Üst sınır beklenen değerden küçük olamaz.", "The upper bound cannot be less than the expected value."],
  ["Geçerli bir tarih olmalı (ISO 8601).", "Must be a valid date (ISO 8601)."],
  ["Bir seçenek en fazla 50 kaynak tüketebilir.", "An option can consume at most 50 resources."],
  ["Ölçüm bitişi başlangıçtan önce olamaz.", "The measurement end cannot be before the start."],
  ["durum active veya disabled olmalı", "status must be active or disabled"],
  ["geçerli bir e-posta girin", "enter a valid email"],
  ["görünen ad gerekli", "display name is required"],
  ["görünen ad en fazla 100 karakter olmalı", "display name must be at most 100 characters"],
  // Zod özel doğrulama mesajları (src/lib/validation.ts — Integration Gateway)
  ["en fazla {0} karakter olmalı", "must be at most {0} characters"],
  ["event_type gerekli", "event_type is required"],
  ["event_type en fazla 100 karakter olmalı", "event_type must be at most 100 characters"],
  ["session_ref en fazla 200 karakter olmalı", "session_ref must be at most 200 characters"],
  ["schema_version en fazla 20 karakter olmalı", "schema_version must be at most 20 characters"],
  ["data en fazla {0} bayt (serileştirilmiş) olmalı", "data must be at most {0} bytes (serialized)"],
  ["source en fazla 60 karakter olmalı", "source must be at most 60 characters"],
];

/**
 * Kaynağı İngilizce olan sunucu mesajları (eski repo katmanları): [en, tr].
 * Varsayılan dil Türkçe olduğundan bunlar TR'ye çevrilir; EN'de kaynak aynen döner.
 */
const EN_SOURCE_CATALOG: ReadonlyArray<readonly [en: string, tr: string]> = [
  // Sinyal triyajı (src/lib/db/repos/data.ts)
  ["A signal owner and a valid SLA deadline must be selected together.", "Sinyal sorumlusu ve geçerli bir SLA bitiş zamanı birlikte seçilmelidir."],
  ["The selected signal owner is not an active user in this organization.", "Seçilen sinyal sorumlusu bu kurumda aktif bir kullanıcı değil."],
  ["Invalid signal triage status.", "Geçersiz sinyal triyaj durumu."],
  ["Note must be between 1 and 2000 characters.", "Not 1 ile 2000 karakter arasında olmalı."],
  // Dış bağlam (src/lib/db/repos/external-context.ts) — {0} alan adıdır, çevrilmez
  ["{0} is required.", "{0} gerekli."],
  ["{0} must be a valid HTTPS URL.", "{0} geçerli bir HTTPS URL olmalı."],
  ["{0} must be HTTPS and must not contain credentials.", "{0} HTTPS olmalı ve kimlik bilgisi içermemeli."],
  ["{0} is required and must be at most {1} characters.", "{0} gerekli ve en fazla {1} karakter olmalı."],
  ["{0} must be a valid timestamp.", "{0} geçerli bir zaman damgası olmalı."],
  ["Role is not permitted to ingest external context.", "Bu rol dış bağlam verisi yüklemeye yetkili değil."],
  ["validTo must not be earlier than validFrom.", "validTo, validFrom değerinden önce olamaz."],
  ["relevanceScore must be between 0 and 1.", "relevanceScore 0 ile 1 arasında olmalı."],
  ["confidence must be between 0 and 1.", "confidence 0 ile 1 arasında olmalı."],
  ["payload must not exceed 32 KB.", "payload 32 KB'ı aşmamalı."],
  ["External context source could not be registered.", "Dış bağlam kaynağı kaydedilemedi."],
  ["Source metadata conflicts with the existing registered license/source record.", "Kaynak üst verisi kayıtlı lisans/kaynak kaydıyla çelişiyor."],
  ["External observation ID already exists with different content.", "Dış gözlem kimliği farklı içerikle zaten kayıtlı."],
  ["Role is not permitted to review external context.", "Bu rol dış bağlamı incelemeye yetkili değil."],
  ["Role is not permitted to link decision evidence.", "Bu rol karar kanıtı bağlamaya yetkili değil."],
  // KPI tanım kayıt defteri (src/lib/db/repos/kpi-registry.ts)
  ["Role is not permitted to validate KPI definitions.", "Bu rol KPI tanımlarını doğrulamaya yetkili değil."],
  ["Definition must be mapped or calculable before structural validation.", "Yapısal doğrulamadan önce tanım eşlenmiş veya hesaplanabilir olmalı."],
  ["KPI structural validation failed: {0}", "KPI yapısal doğrulaması başarısız: {0}"],
  ["A recorded definition revision is required for validation.", "Doğrulama için kayıtlı bir tanım revizyonu gerekli."],
  ["Current definition does not match the latest immutable revision.", "Güncel tanım son değiştirilemez revizyonla eşleşmiyor."],
  ["Role is not permitted to approve KPI definitions.", "Bu rol KPI tanımlarını onaylamaya yetkili değil."],
  ["Four-eyes rule: the author of this definition revision cannot approve it; another authorized approver must approve.", "Dört göz kuralı: bu tanım revizyonunu yazan kişi onu onaylayamaz; başka bir yetkili onaylamalı."],
  ["Definition must pass structural validation before approval.", "Onaydan önce tanım yapısal doğrulamayı geçmeli."],
  ["A recorded definition revision is required for approval.", "Onay için kayıtlı bir tanım revizyonu gerekli."],
  // Kayıtlı raporlar (src/lib/db/repos/reports.ts)
  ["Report title must be between 1 and 200 characters.", "Rapor başlığı 1 ile 200 karakter arasında olmalı."],
  ["Report content must be between 1 and 20000 characters.", "Rapor içeriği 1 ile 20000 karakter arasında olmalı."],
  ["Report type must be between 1 and 80 characters.", "Rapor türü 1 ile 80 karakter arasında olmalı."],
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface CompiledEntry {
  pattern: RegExp;
  hasPlaceholder: boolean;
  source: Locale;
  tr: string;
  en: string;
}

const PLACEHOLDER = /\{\d+\}/;

function compile(source: string, sourceLocale: Locale, tr: string, en: string): CompiledEntry {
  return {
    pattern: new RegExp(`^${escapeRegExp(source).replace(/\\\{(\d+)\\\}/g, "([\\s\\S]+?)")}$`),
    hasPlaceholder: PLACEHOLDER.test(source),
    source: sourceLocale,
    tr,
    en,
  };
}

// Birebir (yer tutucusuz) şablonlar önce denenir; böylece "Skor sayısal olmalı." gibi
// özel metin genel "{0} sayısal olmalı." şablonuna düşmez.
const COMPILED: CompiledEntry[] = [
  ...CATALOG.map(([tr, en]) => compile(tr, "tr", tr, en)),
  ...EN_SOURCE_CATALOG.map(([en, tr]) => compile(en, "en", tr, en)),
].sort((a, b) => Number(a.hasPlaceholder) - Number(b.hasPlaceholder));

/** Kataloğun Türkçe şablonları (test/envanter için). */
export function serverMessageTemplates(): string[] {
  return CATALOG.map(([tr]) => tr);
}

/** İngilizce kaynaklı şablonlar (test/envanter için). */
export function englishSourceTemplates(): string[] {
  return EN_SOURCE_CATALOG.map(([en]) => en);
}

/**
 * Bilinen sunucu mesajını istenen dile çevirir. Kaynak dilde metin aynen
 * döner. Katalogda yoksa `null` (bilinmeyen; çağıran güvenli yedek kullanır).
 */
export function localizeServerMessage(message: string, locale: Locale, depth = 0): string | null {
  for (const entry of COMPILED) {
    const match = entry.pattern.exec(message);
    if (!match) continue;
    if (locale === entry.source) return message;
    // Yakalanan değer kendisi bilinen bir mesaj (veya "; " ile birleştirilmiş liste) olabilir;
    // yalnızca katalogdaki parçalar çevrilir, diğer değerler (kullanıcı verisi, sayı) aynen kalır.
    const template = locale === "en" ? entry.en : entry.tr;
    return template.replace(/\{(\d+)\}/g, (_m, index: string) => translateValue(match[Number(index) + 1] ?? "", locale, depth));
  }
  return null;
}

function translateValue(value: string, locale: Locale, depth: number): string {
  if (depth >= 2) return value;
  return value
    .split("; ")
    .map((part) => {
      const colon = part.indexOf(": ");
      if (colon > 0) {
        const head = part.slice(0, colon + 2);
        const translatedTail = localizeServerMessage(part.slice(colon + 2), locale, depth + 1);
        if (translatedTail !== null) return head + translatedTail;
      }
      return localizeServerMessage(part, locale, depth + 1) ?? part;
    })
    .join("; ");
}
