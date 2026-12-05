# ABYS LLM Ürün ve Eğitim Yol Haritası

**Güncelleme:** 2026-12-02  
**Sağlayıcı:** Yapılandırılmış OpenAI uyumlu profil üzerinden EVREN (qwen3.8-flash-next), ayrıca Ollama ve Gemini adaptörleri.  
**Önemli ayrım:** Şu an bir temel model kullanıyoruz; ABYS'ye özel fine-tune edilmiş LLM henüz yok.

## 1. Mevcut temel

- EVREN Chat Completions sağlayıcısı ABYS'ye bağlı; model seçimi, reasoning eforu ve token/kredi kullanımı konfigüre ediliyor.
- Yapılandırılmış görevler strict JSON schema ile sınırlandırılıyor.
- model_runs başarılı ve başarısız çağrıları; sağlayıcı/model, görev, gecikme, token ve varsa kredi metaverisiyle kaydediyor. Prompt, yanıt ve gizli anahtar bu kayda yazılmıyor.
- AI politika katmanı LOCAL_ONLY, EVREN_ONLY ve diğer açık sağlayıcı tercihlerini ayırıyor. Sessizce yerel modelden buluta geçiş yapılmıyor.

## 2. Tamamlanan ilk LLM ürün işi — kanıta dayalı Ask ABYS

Ask API önce oturum ve rol izinlerini kontrol eder; sonra yalnızca aynı kurumun kayıtlarından ve kullanıcının erişebildiği belge parçalarından kanıt toplar. LLM bu retrieval adımını yapmaz ve veri tabanına erişmez; yalnızca sunucunun hazırladığı en fazla 20 kanıtı özetler.

Model çıktısı şu sözleşmeye tabidir:
- Üst yönetici özeti için answerSourceRefs.
- Her iddia için fact, inference veya recommendation etiketi.
- Her ifade için yalnızca sunucunun verdiği request-local E1..E20 kaynak kimlikleri.
- Bilinmeyen kaynak kimlikleri, boş/uzun çıktılar, yinelenen kaynaklar ve kaynağı olmayan ifadeler reddedilir.
- Üst özetin kaynak ref değerleri, en az bir statement tarafından ayrıca desteklenmelidir.
- LLM çağrısı başarısız olursa kayıt tabanlı yanıt korunur; arayüz bunun LLM sentezi olmadığını belirtir.
- Ask çağrısı model_runs.task_type=ask_grounded_answer olarak ayrı izlenir; prompt veya müşteri içeriği loglanmaz.

Bu ilk aşamada tenantlar arası retrieval veya eğitim yoktur. İstek içindeki kaynak ref değerleri yalnızca o istek için geçerlidir; başka kurumun verisine erişim anahtarı değildir.

## 3. Sektör bağlamı ve sıradaki ürün aşamaları

### Uygulanan — Ask ABYS sektör bağlamı (2026-12-02)

- Ask API, yalnızca aynı kurumun yönetici tarafından onaylanmış \`business_profiles\` kaydını ve kurumun kaydettiği \`sector_focus\` NACE odağını okur.
- NACE odağından işletme ölçeği, B2B/B2C/kamu modeli, yönetimin seçtiği sektör öncelikleri, ilgili sektör dosyası sorunları ve dosyada bunlara bağlı doğrulanmış kaynaklar hazırlanır.
- Onaylı \`industry_pack\` sürümü eşleşiyorsa KPI adları, formüller ve gerekli kanonik alanlar LLM'e sözlük olarak verilir. Sürüm uyuşmazlığında güncel KPI tanımları eski onaylı profilin üzerine sessizce uygulanmaz.
- Şirket kayıtları \`organization\`; seçilmiş profil \`sector_profile\`; KPI tanımı \`industry_pack\`; sektör dosyası ve yayın kaynakları \`sector_reference\` olarak ayrı türlerde aktarılır. LLM bu bağlamları şirket performans verisi gibi gösteremez.
- Toplam kanıt sınırı 20'dir; sektör bağlamı için en fazla 6 yer ayrılır. Ask çıktısı yalnızca kullandığı sektör kaynaklarını yanıt referanslarına ekler.
- Gerçek şirket verisi bulunmadığında sektör bağlamı genel sektör sorularını yanıtlamaya yardımcı olabilir; şirketin gerçek KPI/riski hakkında veri yoksa bunu açıkça belirtir.
- Entegrasyon, sentetik fırın/unlu mamuller NACE odağıyla API testinde doğrulandı. Yeni migration veya canlı EVREN isteği kullanılmadı.

**Kapsam sınırı:** NACE sektör istihbarat kataloğu, bölüm/alt sektör/odak dosyaları bakımından dört IndustryPack'ten daha geniştir. Ancak sürümlü ve hesaplayıcı bağlanmış \`IndustryPack\` KPI paketleri şu anda manufacturing, retail, banking ve technology ile sınırlıdır. Örneğin fırın/unlu mamuller NACE dosyası Ask ve sektör istihbarat bağlamına alınır; fakat bu tek başına o sektöre ait bütün KPI'ların hesaplayıcılarının hazır olduğu anlamına gelmez. Çok sektörlü ürün kapsamı için eksik sektör KPI paketleri ve hesaplayıcıları ayrıca tamamlanmalıdır.

### A. Sektör iş semantiğinin genişletilmesi
1. Organizasyonun onaylı sektör/alt sektör profili, NACE eşlemesi ve işletme ölçeğini bağlama ekle.
2. Sektöre ait KPI sözlüğü, süreçler, maliyet sürücüleri ve risk kategorilerini kaynak/kanıt seviyesiyle LLM'e ver.
3. Gerçek işletme KPI değerlerini yalnızca kanonik veri katmanından getir; sektörel dosyadaki benchmark veya hipotezi işletme gerçeği gibi sunma.
4. Sektör bağlamı ve müşteri kayıtlarını ayrı bölümlerde tut; her iddianın hangi bağlamdan geldiğini ayırt et.

### B. Yönetici iş akışları
1. 30 Seconds to Clarity: 3–5 kritik bulguyu önem ve kanıt kalitesine göre özetle.
2. Risk açıklaması: sinyal → veri → olası etki → belirsizlik → takip sorusu.
3. Karar hazırlığı: deterministik motorların hesapladığı ölçümler ve canlı operasyonel kısıtlar üzerine seçenek açıklaması.
4. Kurumsal hafıza: önceki karar/sonuç kayıtlarından benzer örnekleri kaynaklı getir.
5. Eksik veri farkındalığı: cevap üretmeden önce hangi alanın, dönemin veya connector'ın eksik olduğunu söyle.

LLM, KPI hesaplamaz, tahmin modelinin yerine geçmez, veri tabanına doğrudan yazmaz ve onay gerektiren eylem çalıştırmaz. Sayısal hesap ve karar yürütme mevcut deterministik/izin kontrollü hatlarda kalır.

### C. Kalite ve güvenlik değerlendirmesi
- Sektör çeşitliliği: imalat, gıda, fırın/unlu mamuller, perakende, lojistik, finans, sağlık, havacılık, yazılım ve kamu.
- Dil: Türkçe yazım varyantları, İngilizce terimler, kısa/eksik sorular.
- Kanıt durumları: tek kaynak, çelişkili kaynak, bayat kaynak, eksik veri, hiç kanıt yok.
- Güvenlik: prompt injection içeren ERP metni/belge, başka tenant kimliği/ref'i, kaynaksız sayı, yetkisiz rol.
- Ölçümler: kaynak ref doğruluğu, desteklenmeyen iddia oranı, görev tamamlama, JSON/schema geçerliliği, gecikme ve token maliyeti.
- Gerçek müşteri verisi içermeyen sentetik fixture'larla CI regresyonu; canlı model değerlendirmesi yalnızca maliyet ve veri izni onayından sonra.

## 4. Fine-tuning / özel ABYS modeli

Fine-tuning henüz başlamadı. Bir LLM inference API'si veya görüntü eğitimi GPU ekranı, LLM fine-tuning desteği anlamına gelmez.

Fine-tuning başlamadan önce EVREN'in güncel authenticated servis sözleşmesinde şu maddeler doğrulanmalıdır:
1. LLM görev türü ve desteklenen temel model.
2. Fine-tuning veya LoRA/adapter desteği, veri şeması ve dosya boyutları.
3. Eğitilmiş modelin saklama, sürümleme, deploy ve inference yöntemi.
4. Veri saklama/işleme, bölge, silme ve yeniden eğitim şartları.
5. Ticari eğitim ve türev model lisansı.
6. Token/GPU/eğitim/depolama maliyeti, kota ve eşzamanlılık.
7. Model çıktısı, weights veya adapter dışa aktarılabiliyor mu; vendor lock-in koşulları.

Bu bilgiler teyit edilmeden GPU işi veya ücretli eğitim başlatılmaz. Önce prompt engineering + RAG + strict output + evaluation ile temel modelden gerçek ürün değeri alacağız. Fine-tuning ancak ölçülebilir kalite açığı ortaya çıktığında ve izinli/temsilî veri bulunduğunda yapılacak.

## 5. Veri kullanım ve tenant sınırı

- Müşteri belgeleri ve ERP/CRM kayıtları çıkarım anında yalnızca o kurumun yetki kapsamıyla kullanılabilir.
- Müşteri verileri genel modele eğitim girdisi yapılmaz.
- Tenantlar arası fine-tuning, pooled training, ağırlık paylaşımı veya adapter paylaşımı kapalıdır; yazılı opt-in ve veri kullanım hakkı olmadan açılmaz.
- Sırlar, kişisel tanımlayıcılar ve gereksiz serbest metin eğitim veri kümesine alınmaz.
- Gerçek eğitim dataseti için kaynak lisansı, veri sahibi izni, kalite onayı, snapshot hash ve veri soyu zorunludur.
- Her model sürümünün evaluation raporu, kullanım amacı, sınırlamaları ve rollback yolu bulunur.

## 6. Yakın sıradaki teknik iş

Bir sonraki uygulama adımı, sektör/alt sektör bilgisini Ask ABYS ve günlük yönetici brifingine güvenilir, versiyonlu bağlam olarak eklemektir. Ardından çok sektörlü LLM evaluation seti genişletilecek. EVREN fine-tuning desteği ve güncel fiyatı doğrulanmadan özel model eğitimi veya canlı API denemesi yapılmayacak.
