# ABYS AI ve Model Geliştirme Planı

**Başlangıç:** 2026-12-02
**Ürün kapsamı:** Tek ABYS ürünü içinde çok sektörlü LLM ve özel amaçlı model ailesi.
**Durum:** EVREN LLM çıkarımı uygulamaya entegre ve gerçek sentetik testlerle doğrulanmış; sayısal ML eğitim hattı deneysel aşamada. Üretime alınmış, gerçek iş verisiyle doğrulanmış yeni bir ML modeli yok.

## 1. Model mimarisi: iki ayrı sorumluluk

ABYS tek bir modelden ibaret değildir. LLM, analitik motorların yerine geçirilmez.

### A. LLM akıl yürütme ve açıklama

EVREN, ABYS'nin metin ve yapılandırılmış akıl yürütme sağlayıcısıdır. Uygulamada OpenAI uyumlu Chat Completions çekirdeği ve EVREN profili vardır. Model seçimi yapılandırılabilir; fallback davranışı AI_POLICY ile açıkça belirlenir.

Doğrulanmış EVREN yapılandırması:
- API temel adresi: https://evren-llmapi.ssyz.org.tr/v1
- Canlı testte seçilen model: qwen3.8-flash-next
- reasoning_effort: low
- Varsayılan max token sınırı: 8192; sağlayıcı katmanı görev için daha düşük bir tavan uygulayabilir.
- Canlı bağlantı, strict JSON, sentetik KPI brifingi, ABYS assess-risk hattı ve başarısız model/anahtar yolları 1 Aralık 2026 test kaydında incelendi.
- Gerçek testler yalnızca sentetik veri kullandı. API anahtarı log, kaynak kod veya commit'e yazılmadı.

EVREN LLM, iş bağlamını/kanıtı açıklar, yönetici brifingi ve yapılandırılmış analiz üretir, risk bulgularını ve karar seçeneklerini sınıflandırıp açıklar, eksik veri ve varsayımları belirtir.

LLM; kaynakta bulunmayan kayıt, KPI, finansal tutar veya nedensellik uyduramaz; deterministik hesaplamanın yerine serbest metinden sayı üretemez; insan onayı gerektiren eylemi kendiliğinden çalıştıramaz; bir tenant'ın verisini başka tenant'ın prompt'una veya modeline taşıyamaz.

EVREN kullanımının üretime açılması için güncel model listesi, fiyat/kredi, eşzamanlılık, token limiti, veri saklama/işleme şartları ve üretim secret yönetimi yeniden doğrulanmalıdır. 1 Aralık testinde ücretsiz dönem bitişi 2026-12-01 olarak raporlanmış; sonrasındaki fiyat API yanıtında bulunmamıştır. Bu nedenle eski sıfır-kredi testi güncel ticari fiyat kanıtı değildir.

### B. Sayısal ve özel amaçlı modeller

KPI, talep, stok, kapasite, risk, müşteri kaybı ve benzeri sayısal işler tekrarlanabilir yöntemlerle yürütülür. Her görev için uygun deterministik istatistiksel baseline, ölçülebilir ML adayı ve veri yeterlilik kapısı bulunur.

İlk deneysel aday **ABYS-KPI-Forecaster v1**:
- Girdi: onaylı KPI gözlemleri ve tahmin anında bilinen özellikler.
- Hedef: aynı KPI'ın sonraki dönemde doğrulanmış gerçekleşen değeri.
- İlk ufuk: bir dönem. Üç dönem ancak bir dönemli model ölçümleri yeterli olduğunda.
- Çıktı: tahmin, aralık, model/sürüm, veri snapshot'ı, backtest metriği, güncellik ve sınırlamalar.
- Kullanım: karar için kanıt; otomatik karar onayı veya dış eylem değil.

## 2. Sektörler arasında genelleme

ABYS bütün sektörlere hizmet eder; bu, farklı iş metriklerini tek bir veri kümesinde gelişigüzel birleştirmek anlamına gelmez.
- Ortak model altyapısı ve feature sözleşmesi kullanılabilir.
- Eğitim hedefleri sektör, KPI kimliği, birim, para birimi, dönem sıklığı ve iş semantiğine göre ayrılır.
- Birbirine benzemeyen KPI'lar tek hedefe veya tek performans skoruna karıştırılmaz.
- Genel sektör modeli yalnızca ticari kullanıma uygun lisanslı dış veri veya açıkça izin verilmiş kurumsal veriden eğitilir.
- Kurum/tenant'a özel model veya kalibrasyon varsayılan olarak yalnızca o tenant içinde tutulur.
- Tenantlar arası ağırlık paylaşımı, pooled training, federated learning veya tenant verisinden türetilen artifact paylaşımı yazılı opt-in ve belgelenmiş veri kullanım hakkı olmadan kapalıdır.

## 3. Veri sözleşmesi ve haklar

Her eğitim gözlemi en az şunları korur:
- Tenant kapsamı, entity ID, KPI/metric ID ve observation ID.
- Dönem başlangıç/bitiş, değer, birim, para birimi ve aggregation semantics.
- known_at: gözlemin karar verici tarafından ilk kez bilinebildiği zaman.
- Kaynak/connector ID, kaynak kayıt referansı, veri soyu ve kalite/onay durumu.
- Kaynak lisansı, açık training_use_approved durumu ve dolu onay referansı.
- Sektör/profil sürümü ve varsa dış özelliklerin yayın, gözlem, geçerlilik zamanları ve lisansı.
- Gerçekleşen hedef değeri ve öğrenilebilir hale geldiği zaman.

Yalnızca doğrulanmış KPI tanımlarından gelen, izinli ve kalite onaylı gözlemler hedef olabilir. Taslak, karantinadaki, bayat, sentetik demo veya eğitim izni olmayan kayıtlar dışarıda kalır ya da ayrı etiketlenir.

Ek kurallar:
1. Tenant kapsamı varsayılan olarak tek tenant'tır.
2. Şifre, API anahtarı, doğrudan kişisel tanımlayıcı ve gereksiz serbest metin eğitim verisine girmez.
3. Kamuya açık olmak, ticari eğitim veya yeniden dağıtım lisansı olduğu anlamına gelmez.
4. Dış verinin ticari kullanım, cache, saklama, atıf ve türev model şartları kaynak başına kayıt altına alınır.
5. Her dataset snapshot'ı immutable/sürümlü ve content hash ile tanımlı olur.

## 4. Sayısal model adayları ve baseline

Karşılaştırma sırası:
1. Last-value naive ve seasonal-naive.
2. ABYS mevcut naive, SES ve linear-trend seçicisi.
3. Lag ve takvim özellikli regularized linear regression (Ridge/ElasticNet).
4. Veri sayısı ve dağıtım maliyeti haklı çıkarırsa ağaç tabanlı model (HistGradientBoosting, CatBoost veya LightGBM).

Başlangıçta LSTM/Transformer forecasting kullanma. Daha büyük ağ ancak bağımsız seri ve geçmiş sayısı walk-forward backtest'te ölçülebilir fayda gösterirse değerlendirilir.

Kullanılabilecek özellikler (yalnızca forecast origin'de biliniyorsa): 1, 2, 3, 6 ve 12 dönem lag; rolling mean/median/dispersion ve dönemsel değişim; ay/çeyrek ve önceden bilinen takvim etkileri; onaylı sektör bağlamı ve zaman-kesiti doğru dış göstergeler; kanonik modelde gerçekten bulunan sipariş, sevkiyat, stok, kapasite ve iş gücü sürücüleri. Eksik girdiler uydurulmaz.

## 5. Ölçüm ve modele alma kapıları

- Chronological rolling-origin / expanding-window backtest kullan. Zaman serisi satırlarını random-shuffle etme.
- Tahmin anında bilinmeyen gözlemi feature olarak kullanma. Backfilled/restated geçmiş için revision-time snapshot yoksa geçmişte biliniyormuş gibi varsayma.
- Her adayı aynı seri, ufuk ve tahmin başlangıçları üzerinde en iyi mevcut baseline ile kıyasla.
- MAE/RMSE; uygun olduğunda WAPE/MASE raporla. MAPE sıfıra yakın veya tanımsız serilerde tek metrik olamaz.
- Metrikleri KPI, entity, sektör ve ufuk bazında ayrı göster.
- Prediction interval coverage ve width, point error'dan ayrı raporlanır.
- Eksik seri, dışlanan satır, kaynak tazeliği, leakage kontrolü ve başarısız koşu kaydedilir.
- Aday; önceden belirlenmiş holdout'ta baseline'ı geçmeden ve önemli segmentlerde kabul edilemez regresyon yaratmadan terfi etmez.
- Veri yetersizse mevcut baseline veya insufficient_data döner; model güveni yapay olarak artırılmaz.

İlk veri yeterlilik eşiği: yıllık mevsimsellik olan hedef seriler için en az 24 ardışık dönem, yeterli bağımsız entity serisi ve en az üç kronolojik backtest başlangıcı hedeflenir. Mevcut prototip trainer daha sıkı biçimde en az 30 aylık veya 18 çeyreklik gözlem, en az 8 eğitim penceresi ve en az 3 holdout noktası ister. Bu teknik minimumlar üretim kalitesinin istatistiksel garantisi değildir.

## 6. Deney/artifact kaydı

Her deney model adı/sürümü, feature-schema sürümü, dataset snapshot/hash, kaynak lisansları ve dışlamalar, eğitim kodu commit'i, ortam/bağımlılık kilidi, seed, eğitim/doğrulama/test aralıkları, parametreler, KPI/ufuk hata ölçümleri, aralık kapsaması, süre/kaynak tüketimi, inceleyen, terfi kararı, sınırlamalar ve rollback sürümünü kaydeder.

Eğitim koşuları inference model_runs kayıtlarından ayrıdır. Bir inference log'u eğitim yapıldığını kanıtlamaz.

## 7. EVREN GPU / LLM eğitim sınırı

EVREN portal ekranlarında LLM sohbet/çıkarım ve ayrıca görüntü eğitimi iş akışı görülmüştür. Görüntü eğitimi sayfası YOLO ve benzeri computer-vision görevlerini gösterir; bu ekran LLM fine-tuning kanıtı değildir.

LLM fine-tuning veya LLM model eğitimi için authenticated portalda desteklenen görev türü, dataset formatı, adapter/LoRA desteği, model listesi, çıktı/deploy yöntemi, lisans, maliyet ve saklama şartı teyit edilmelidir. Bu bilgiler doğrulanmadan GPU rezervasyonu veya ücretli eğitim işi başlatılmaz.

ABYS-KPI-Forecaster gibi structured-data modelleri H200 ölçeğinde GPU gerektirmez. CPU üzerinde baseline/ML kıyasıyla başlamak yeterlidir. EVREN GPU yalnızca desteklenen bir görev, veri hakkı ve maliyet bütçesi onaylandığında kullanılabilir.

## 8. Mevcut eğitim hattı durumu (2026-12-02)

scripts/ml/train_kpi_forecaster.py deneysel trainer'ı vardır. NumPy kullanır; CSV ile tek tenant/entity/KPI serisi alır; kaynak/lisans metadatası, açık eğitim izni ve onay referansı, known_at, onaylı kalite durumu ister. Dönem sonundan önceki veya monotonik olmayan knowledge-time verisini, karışık birim/para birimini, yinelenen/boş dönemleri ve yetersiz geçmişi reddeder. Sentetik fixture için açık flag gerekir.

Aylık sentetik fixture: 36 gözlem, 11 walk-forward holdout; Ridge MAE 2.064, naive MAE 20.788. Bu sonuç yalnızca yazılım hattının sentetik veriyle çalıştığını gösterir; gerçek iş tahmin kalitesi kanıtı değildir. Artifact experiment_only_not_promoted durumundadır; ham gözlemleri içermez. Gerçek izinli veriyle model eğitimi ve terfi henüz yapılmadı.

## 9. Sıradaki teknik işler

1. EVREN preview başlatma betiği ile provider profilinin aynı model varsayılanını kullanmasını sağla.
2. LLM ve sayısal model kullanımını ayrı telemetry, bütçe ve governance ile izle.
3. Sektör/KPI bazlı veri yeterlilik kontrolü ve veri snapshot raporunu tamamla.
4. Lisans/izin metadatası tam olan veri setleri için dataset registry oluştur.
5. KPI Forecaster adayını aynı veri üzerinde baseline/SES/trend ile karşılaştıran deney raporu üret.
6. Yalnızca veri ve backtest kapıları geçen modeli sürümlü inference yoluna al.
7. EVREN LLM fine-tuning desteğini portal/servis sözleşmesiyle doğrula; inference desteğini training desteği gibi sunma.

**Gerçek durum:** EVREN LLM çıkarımı ABYS'ye bağlı ve gerçek sentetik çağrılarla test edilmiştir. NumPy tabanlı KPI tahmin eğitim hattı yalnızca sentetik fixture ile sınanmıştır. Gerçek iş verisinde doğrulanmış özel amaçlı model yoktur; EVREN üzerinde fine-tune edilmiş ABYS LLM'i de yoktur.
