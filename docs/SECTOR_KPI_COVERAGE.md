# Sektör KPI kapsam matrisi

Kaynak: `src/lib/industry/packs.ts` (mevcut dört paket) ve `src/lib/industry/packs-sectors.ts` (yeni beş paket).
Bu tablo paket tanımlarından üretilmiştir; değişiklikte yeniden üretilmelidir. Doğrulama: `tests/sector-packs.test.ts`,
`tests/industry-discovery.test.ts`, `tests/kpi-calculators.test.ts`.

## Hesaplama ve yönetişim kuralları

- Her KPI'nın deterministik hesaplayıcısı vardır (`kpi-calculators.ts`); formülsüz KPI yoktur.
- Gerekli alanların tamamı **aynı kayıtta** (aynı dönem ve kapsam) bulunmalıdır. Farklı varlıklardaki alanlar birleştirilmez; keşif bu durumu "dağılmış alan" olarak raporlar.
- Eksik alan, sayısal olmayan değer veya sıfır payda → değer üretilmez. Yeni paketlerde negatif sayım/miktar (`negative_input`) ve bir bütünün parçası olan payın paydayı aşması (`share_out_of_range`, dönem/kapsam uyuşmazlığı) da reddedilir; sebep konnektör uyarısına yazılır.
- Eşik ve benchmark **tanımlanmaz**. "Tanım kaynağı" sütunu yalnızca formül tanımının dayanağıdır; eşik veya sektör ortalaması değildir. Eşikler KPI yönetişiminde insan onayıyla girilir.
- Yön: açık yön verilmeyen KPI'lar (yatak doluluğu, ALOS, bütçe gerçekleşmesi) hedef bant metrikleridir; yön ve eşik kurum tarafından belirlenir.
- Sağlık paketi yalnızca birim/servis düzeyinde toplulaştırılmış, anonim operasyonel sayımlar kullanır; hasta kimliği veya kişisel sağlık verisi gerektiren alan yoktur (testle korunur).
- KPI kimlikleri ve adları sektöre özgüdür; benzer metrikler (ör. üretimdeki "Zamanında teslimat" ile lojistik/gıda varyantları) sessizce birleşmez. Mevcut çakışan kimlikler (`gross_margin`, `inventory_turnover`) hâlâ `packId:kpiId` ister.
- Sürümleme: yeni paketler v1'dir. Mevcut dört paketin KPI tanımları ve sürümleri değiştirilmedi (parmak izi testi). Onaylı profiller `packId@version` kökeniyle saklanır; katalog sürümü değişirse brifing/Ask ABYS sürüm uyumsuzluğu bildirir.

## NACE eşlemesi

`src/lib/industry/nace-mapping.ts` kayıtlı NACE odağını (`sector_focus.nace_code`) en özgül paket koduna eşler: önce kodun kendisi ve odak alanının NACE sınıfları (`naceRefs`), yoksa bölüm harfi. Örnek: `52` → lojistik, `52.23` → havacılık, `firin-unlu-mamuller` → gıda/fırın, `29` → (bölüm C) üretim.

- NACE yalnızca **zayıf keşif ipucudur** (sektör alanıyla aynı ağırlık); keşif parmak izine girmez.
- Veri yokken yalnızca NACE ile birincil paket önerilse bile onay zorunludur ve `confirmBusinessProfile` yapısal veri kanıtı olmadan paketi etkinleştirmez (`NO_DISCOVERY_EVIDENCE`).
- NACE veriden çıkan paketle çelişirse veya eşit özgüllükte birden çok pakete eşlenirse keşif `requiresConfirmation` döner ve eksik bilgi satırı ekler.

## Paketler

| Paket | Sürüm | NACE ipuçları | Alt sektörler (TR / EN) | KPI (core / extended) |
|---|---|---|---|---|
| Üretim ve sanayi / Manufacturing and industry (`manufacturing`) | v2 | `C` | Kesikli üretim / Discrete manufacturing; Süreç üretimi / Process manufacturing; Otomotiv tedarikçisi / Automotive supplier | 6 / 2 |
| Perakende ve e-ticaret / Retail and e-commerce (`retail`) | v1 | `G`, `47`, `eticaret` | Market / Grocery; Moda / Fashion; Elektronik / Electronics; Pazar yeri / Marketplace | 6 / 2 |
| Bankacılık ve finansal hizmetler / Banking and financial services (`banking`) | v1 | `K`, `64` | Ticari bankacılık / Commercial banking; Ödemeler / Payments; Varlık yönetimi / Asset management | 5 / 1 |
| Teknoloji ve SaaS / Technology and SaaS (`technology`) | v1 | `J`, `62`, `63` | SaaS / SaaS; Bulut altyapısı / Cloud infrastructure; Pazar yeri / Marketplace | 4 / 2 |
| Gıda üretimi ve fırın/unlu mamuller / Food production and bakery (`food_bakery`) | v1 | `10`, `11`, `firin-unlu-mamuller`, `10.71`, `10.72`, `10.73` | Fırın ve unlu mamuller / Bakery and baked goods; Paketli gıda üretimi / Packaged food production; Pastane ve şekerleme / Pastry and confectionery | 8 / 1 |
| Lojistik ve taşımacılık / Logistics and transportation (`logistics`) | v1 | `H`, `49`, `50`, `52`, `53` | Karayolu yük taşımacılığı / Road freight; Depolama ve antrepo / Warehousing; Kargo ve son kilometre / Courier and last mile | 6 / 1 |
| Sağlık hizmetleri / Healthcare services (`healthcare`) | v1 | `Q`, `86`, `87` | Hastane (yataklı) / Hospital (inpatient); Poliklinik ve ayakta tedavi / Outpatient clinic; Laboratuvar ve görüntüleme / Laboratory and imaging | 4 / 4 |
| Havacılık / Aviation (`aviation`) | v1 | `51`, `52.23` | Yolcu havayolu / Passenger airline; Kargo havayolu / Cargo airline; Yer hizmetleri / Ground handling | 7 / 1 |
| Kamu hizmetleri / Public services (`public_services`) | v1 | `O`, `84`, `yerel-yonetim`, `afet-acil`, `84.11`, `84.13` | Yerel yönetim (belediye) / Local government; Kamu hizmet merkezi / Public service centre; Kamu satın alma / Public procurement | 5 / 0 |

### Gıda üretimi ve fırın/unlu mamuller / Food production and bakery — `food_bakery@1`

Ekmek, unlu mamul ve paketli gıda üretimi; hammadde verimi, fire, parti verimi, enerji ve teslimat.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Üretim verimi (çıktı/hammadde) / Production yield (output/input) (`food_production_yield`) | çıktı ürün ağırlığı (kg) / kullanılan hammadde ağırlığı (kg) × 100 | % | `output_weight_kg`, `raw_material_input_kg` | ↑ yüksek iyi | core | — |
| Hammadde fire oranı / Raw material waste rate (`raw_material_waste_rate`) | fire hammadde (kg) / kullanılan hammadde (kg) × 100 | % | `raw_material_waste_kg`, `raw_material_input_kg` | ↓ düşük iyi | core | — |
| Parti bazında üretim verimi / Batch production yield (`batch_yield`) | partide sağlam üretilen birim / partide planlanan birim × 100 | % | `batch_good_units`, `batch_planned_units` | ↑ yüksek iyi | core | — |
| Birim üretim maliyeti (gıda) / Unit production cost (food) (`food_unit_production_cost`) | toplam üretim maliyeti / üretilen birim | currency/unit | `production_cost`, `output_units` | ↓ düşük iyi | core | — |
| Enerji yoğunluğu (kWh/kg) / Energy intensity (kWh/kg) (`energy_intensity`) | tüketilen enerji (kWh) / üretilen ürün (kg) | kWh/kg | `energy_kwh`, `output_weight_kg` | ↓ düşük iyi | core | — |
| Sipariş karşılama oranı / Order fill rate (`order_fill_rate`) | sevk edilen birim / sipariş edilen birim × 100 | % | `units_shipped`, `units_ordered` | ↑ yüksek iyi | core | — |
| Zamanında teslimat (gıda) / On-time delivery (food) (`food_on_time_delivery`) | zamanında teslim edilen sipariş / teslim edilen toplam sipariş × 100 | % | `orders_delivered_on_time`, `orders_total` | ↑ yüksek iyi | core | — |
| Ürün kalite hata oranı / Product quality defect rate (`product_defect_rate`) | kalite kontrolde hatalı bulunan birim / üretilen birim × 100 | % | `defective_units`, `output_units` | ↓ düşük iyi | core | — |
| Satılmayan/gün sonu ürün oranı / Unsold end-of-day product rate (`unsold_product_rate`) | satılmayan veya iade dönen birim / üretilen birim × 100 | % | `unsold_units`, `output_units` | ↓ düşük iyi | extended | — |

### Lojistik ve taşımacılık / Logistics and transportation — `logistics@1`

Karayolu taşımacılığı, depolama ve kargo; teslimat performansı, kapasite, maliyet ve hasar.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Zamanında teslimat (lojistik) / On-time delivery (logistics) (`logistics_on_time_delivery`) | zamanında tamamlanan teslimat / toplam teslimat × 100 | % | `deliveries_on_time`, `deliveries_total` | ↑ yüksek iyi | core | — |
| Eksiksiz ve zamanında teslimat (OTIF) / On-time in-full (OTIF) (`otif`) | zamanında ve eksiksiz teslimat / toplam teslimat × 100 | % | `deliveries_on_time_in_full`, `deliveries_total` | ↑ yüksek iyi | core | — |
| Araç kapasite kullanımı / Vehicle capacity utilization (`vehicle_capacity_utilization`) | taşınan yük (kg) / araç kapasitesi (kg) × 100 | % | `load_carried_kg`, `vehicle_capacity_kg` | ↑ yüksek iyi | core | — |
| Boş kilometre oranı / Empty kilometre ratio (`empty_km_ratio`) | yüksüz kat edilen km / toplam km × 100 | % | `empty_km`, `total_km` | ↓ düşük iyi | core | — |
| Sevkiyat başına maliyet / Cost per shipment (`cost_per_shipment`) | toplam taşıma maliyeti / sevkiyat sayısı | currency/shipment | `transport_cost`, `shipments` | ↓ düşük iyi | core | — |
| Hasarlı teslimat oranı / Damaged delivery rate (`damaged_delivery_rate`) | hasarlı teslimat / toplam teslimat × 100 | % | `damaged_deliveries`, `deliveries_total` | ↓ düşük iyi | core | — |
| Kilometre başına taşıma maliyeti / Transport cost per kilometre (`cost_per_km`) | toplam taşıma maliyeti / toplam km | currency/km | `transport_cost`, `total_km` | ↓ düşük iyi | extended | — |

### Sağlık hizmetleri / Healthcare services — `healthcare@1`

Hastane, poliklinik ve tanı hizmetleri için YALNIZCA toplulaştırılmış, anonim operasyonel sayımlar. Hasta kimliği veya kişisel sağlık verisi kullanılmaz.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Ortalama hasta bekleme süresi / Average patient waiting time (`avg_patient_wait_time`) | toplam bekleme süresi (dk) / hizmet verilen hasta sayısı | min | `total_wait_minutes`, `patients_served` | ↓ düşük iyi | core | — |
| Yatak doluluk oranı / Bed occupancy rate (`bed_occupancy_rate`) | dolu yatak-gün / kullanılabilir yatak-gün × 100 | % | `occupied_bed_days`, `available_bed_days` | bant (kurum belirler) | core | OECD Health Statistics — curative (acute) care bed occupancy rate tanımı |
| Ortalama yatış süresi (ALOS) / Average length of stay (ALOS) (`average_length_of_stay`) | toplam yatış günü / taburcu sayısı | days | `inpatient_bed_days`, `discharges` | bant (kurum belirler) | core | OECD Health Statistics — average length of stay (ALOS) tanımı |
| Randevuya gelmeme (no-show) oranı / Appointment no-show rate (`appointment_no_show_rate`) | gelinmeyen randevu / planlanan randevu × 100 | % | `no_show_appointments`, `scheduled_appointments` | ↓ düşük iyi | core | — |
| Randevu iptal oranı / Appointment cancellation rate (`appointment_cancellation_rate`) | iptal edilen randevu / planlanan randevu × 100 | % | `cancelled_appointments`, `scheduled_appointments` | ↓ düşük iyi | extended | — |
| Bakım süreci tamamlama oranı / Care process completion rate (`care_process_completion_rate`) | tamamlanan bakım/protokol süreci / başlatılan süreç × 100 | % | `completed_care_processes`, `started_care_processes` | ↑ yüksek iyi | extended | — |
| 30 gün içinde yeniden yatış oranı / 30-day readmission rate (`readmission_rate_30d`) | 30 gün içinde yeniden yatış / taburcu sayısı × 100 | % | `readmissions_30d`, `discharges` | ↓ düşük iyi | extended | — |
| Ortalama hasta memnuniyet puanı / Average patient satisfaction score (`patient_satisfaction_score`) | memnuniyet puanları toplamı / anket yanıt sayısı | score | `satisfaction_score_sum`, `survey_responses` | ↑ yüksek iyi | extended | — |

### Havacılık / Aviation — `aviation@1`

Yolcu ve kargo havayolu ile yer hizmetleri; dakiklik, tamamlama, doluluk, turnaround, bagaj ve yakıt.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Zamanında kalkış oranı / On-time departure rate (`on_time_departure_rate`) | zamanında kalkan uçuş / gerçekleşen kalkış × 100 | % | `departures_on_time`, `departures_total` | ↑ yüksek iyi | core | Yaygın sektör tanımı (ör. ABD DOT/BTS): planlanan saatten en fazla 15 dakika sapma |
| Zamanında varış oranı / On-time arrival rate (`on_time_arrival_rate`) | zamanında varan uçuş / gerçekleşen varış × 100 | % | `arrivals_on_time`, `arrivals_total` | ↑ yüksek iyi | core | Yaygın sektör tanımı (ör. ABD DOT/BTS): planlanan saatten en fazla 15 dakika sapma |
| Uçuş tamamlama oranı / Flight completion rate (`flight_completion_rate`) | gerçekleştirilen uçuş / planlanan uçuş × 100 | % | `flights_operated`, `flights_scheduled` | ↑ yüksek iyi | core | — |
| Yolcu doluluk oranı (RPK/ASK) / Passenger load factor (RPK/ASK) (`passenger_load_factor`) | gelir getiren yolcu-km (RPK) / arz edilen koltuk-km (ASK) × 100 | % | `revenue_passenger_km`, `available_seat_km` | ↑ yüksek iyi | core | ICAO/IATA standart trafik ölçüleri: passenger load factor = RPK / ASK |
| Koltuk doluluk oranı (yolcu/koltuk) / Seat occupancy (passengers/seats) (`seat_occupancy_rate`) | biniş yapan yolcu / sunulan koltuk × 100 | % | `passengers_boarded`, `seats_offered` | ↑ yüksek iyi | extended | — |
| Ortalama uçak turnaround süresi / Average aircraft turnaround time (`average_turnaround_time`) | toplam turnaround süresi (dk) / turnaround sayısı | min | `total_turnaround_minutes`, `turnarounds` | ↓ düşük iyi | core | — |
| Bagaj hata oranı (1.000 yolcu başına) / Mishandled baggage rate (per 1,000 passengers) (`mishandled_baggage_rate`) | hatalı işlenen bagaj / taşınan yolcu × 1000 | per_1000_pax | `mishandled_bags`, `passengers_carried` | ↓ düşük iyi | core | SITA Baggage IT Insights — mishandled bags per 1,000 passengers tanımı |
| Uçuş başına yakıt tüketimi / Fuel consumption per flight (`fuel_per_flight`) | tüketilen yakıt (kg) / gerçekleştirilen uçuş | kg/flight | `fuel_consumed_kg`, `flights_operated` | ↓ düşük iyi | core | — |

### Kamu hizmetleri / Public services — `public_services@1`

Belediye ve kamu hizmet birimleri; başvuru/talep çözümü, SLA, bütçe gerçekleşmesi ve satın alma süreci.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Ortalama hizmet talebi çözüm süresi / Average service request resolution time (`avg_request_resolution_time`) | çözülen taleplerin toplam çözüm süresi (saat) / çözülen talep sayısı | hours | `total_resolution_hours`, `requests_resolved` | ↓ düşük iyi | core | — |
| SLA içinde tamamlanan başvuru oranı / Applications completed within SLA (`sla_compliance_rate`) | SLA süresi içinde tamamlanan başvuru / tamamlanan başvuru × 100 | % | `applications_completed_within_sla`, `applications_completed` | ↑ yüksek iyi | core | — |
| Bütçe gerçekleşme oranı / Budget execution rate (`budget_execution_rate`) | gerçekleşen harcama / onaylı bütçe ödeneği × 100 | % | `actual_expenditure`, `approved_budget` | bant (kurum belirler) | core | — |
| Ortalama ihale/satın alma süreç süresi / Average procurement cycle time (`procurement_cycle_time`) | tamamlanan satın almaların toplam süreç günü / tamamlanan satın alma sayısı | days | `total_procurement_days`, `procurements_completed` | ↓ düşük iyi | core | — |
| Hizmet talebi çözüm oranı / Service request resolution rate (`request_resolution_rate`) | çözülen talep / alınan talep × 100 | % | `requests_resolved`, `requests_received` | ↑ yüksek iyi | core | — |


## Ürün entegrasyonu

| Akış | Durum | Not |
|---|---|---|
| İşletme keşfi | Bağlı | `discoverBusiness` tüm paketleri sıralar; NACE ipucu `buildDiscovery` ile eklenir. |
| KPI taslakları / yönetişim | Bağlı | Onay `kpi-drafts` ile `packId:kpiId` kavramı ve `packId@version` kökenli taslak üretir; taslaklar onaysız doğar, eşik önerilmez. |
| KPI hesaplama | Bağlı | Onaylı profil varken `connector-promotion` paket KPI'larını ham kayıtlardan **dönemsel toplulaştırma** ile hesaplar (aşağıya bakın); sözleşmesi olmayan KPI'lar için kayıt başına hesaplama korunur. |
| Risk/anomali sinyalleri | Genel motor | `kpi_values` üzerinde etiket bazında çalışır; yön ve eşikler onaylı tanımdan gelir (uydurma eşik yok). |
| Tahmin altyapısı | Genel motor | Yeni KPI serileri `forecasting` ve tahmin anlık görüntülerine ek kod olmadan girer. |
| Günlük yönetici brifingi | Bağlı | Onaylı paket etiketi (EN'de `labelEn`) ve core KPI sözlüğü sektör kanıtı olarak kullanılır. |
| Ask ABYS sektör bağlamı | Bağlı | Paket KPI kanıtına veri koşulu ve tanım kaynağı eklenir; "eşik değildir" notu ile. |

## Ham kayıt → dönemsel KPI toplulaştırması

Akış: konnektör → kanonik sözleşme doğrulaması → `connector_records` → `aggregateConnectorKpis` (`src/lib/db/repos/kpi-aggregation.ts`) → saf motor (`src/lib/aggregation/engine.ts`) → `kpi_values` (yalnızca **tam** dönemler) + `kpi_aggregate_observations` (her dönem: tam / kısmi / hesaplanamadı, gerekçe ve köken).

- **Sözleşmeler:** `src/lib/aggregation/kpi-contracts.ts`. 9 paketin 65 KPI'sı: 57 toplulaştırma sözleşmesi, 8 `requires_configuration` (formül dönem içi bakiye ortalaması, yıllıklaştırma veya kohort tanımı gerektirir; sayı uydurulmaz).
- **Yöntemler:** Σ pay / Σ payda (oranların ortalaması alınmaz), Σ değer / sayım, ağırlıklı bileşik (OEE), dönem sonu kesiti (bakiye oranları).
- **Dönem:** varsayılan ay, `Europe/Istanbul`. Başlangıç dahil, bitiş hariç (UTC). Saatsiz tarih yerel takvim günü sayılır.
- **Veri kalitesi:** eksik alan, geçersiz/negatif sayı, bilinmeyen birim, tutarsız değer, iki döneme yayılan özet kaydı ve belirsiz iş anahtarı kopyası kaydı dışlar; gözlem `partial` olur ve seriye yazılmaz. Sıfır payda, geçerli kayıt yokluğu ve karışık para birimi `not_calculable` üretir. Açık dönem `partial` sayılır.
- **Tekrar ve geç kayıt:** aynı kayıt (kaynak + varlık + dış kimlik) bir kez sayılır. Kimlikler deterministiktir, yeniden işleme aynı satırları günceller. Tam olmaktan çıkan dönemin `kpi_values` satırı geri çekilir.
- **Kiracı:** her sorgu `org_id` + `config_id` kapsamlıdır.
- **Tahmin serisi kimliği:** org + etiket + kaynak kapsamı. Kapsamlar: `org` (elle giriş/dosya yüklemesi) ve her konnektör için `connector:<datasetId>`. Aynı veri kümesinde `aggregate:%` serisi varsa kayıt başına satırlar o seriye katılmaz. Tek konnektörlü etikette varsayılan seri `org` + o konnektördür (mevcut davranış). İki veya daha fazla konnektör aynı etiketi üretiyorsa açık birleştirme sözleşmesi (`kpi_series_merge_contracts`, migration 58, `/api/kpi-series-merge`) olmadan seri **belirsizdir**: birleştirme yapılmaz, tahmin kaynak seçimi ister. Bu durumda zamanlanmış anlık görüntü `ambiguous_sources` ile atlanır. Sözleşme yöntemleri: `pooled_measures` (dönemsel tam gözlemlerin ham toplamlarından Σpay/Σpayda; eksik/kısmi/uyumsuz dönem dışlanır) ve `union` (bağımsız gözlemler; aynı döneme iki kaynaktan gelen toplulaştırılmış değer dışlanır). Risk/anomali sinyalleri zaten veri kümesi + tanım kapsamlıdır.
- **Uçtan uca kaynak kapsamı (`kpi-series-scope`):** tahminle aynı kural tüm tüketicilere taşındı, migration yok.
  - *Dijital ikiz:* son değer etiket × kapsam başına seçilir. Sözleşmesiz çok konnektörlü etiket her kaynak için ayrı satırdır (`sourceResolution: "ambiguous"`, `KPI_SOURCE_AMBIGUOUS` riski); sözleşmede tek `merged` satırı. Senaryo ayarı belirsiz etikette `scope` ister.
  - *Karar ölçümü:* onayda baz değer vakayı doğuran sinyalin veri kümesinden (yoksa etiketin tek kaynağından) seçilir ve kapsam `measurementPlan.seriesScope` (JSONB) içine yazılır. Sonuç ölçümü aynı kapsamı kullanır; sonraki gözlem yalnız başka kaynaktan geliyorsa `source_scope_changed`, kapsam belirsiz veya birleşikse `source_ambiguous` döner. Kapsamsız eski kayıtlar aynı kuralla çözülür.
  - *Tahmin anlık görüntüsü (migration 59):* Görüntü alınırken `series_scope`, `scope_resolution`, `source_scopes`, `dataset_id` ve birleşik seride `merge_contract` sabitlenir; belirsiz seriden görüntü alınamaz (manuel POST `scope` kabul eder). Gerçekleşen değer yalnızca sabitlenen kapsamlardan seçilir. Sonraki gözlem yalnız başka kaynaktan geldiyse `scope_mismatch` / `actual_from_other_source` olur. Birleşik görüntüde sözleşme kaldırılır veya değişirse `merge_contract_changed` olur. Uyuşmazlıklar kalibrasyona ve aralık ayarına katılmaz; aralık ayarı yalnızca aynı kapsamdaki görüntüleri kullanır. Kalibrasyon ekranı ve CSV uyuşmazlığı gösterir. Toplu capture'ın 20 saatlik tekrar engeli ve veri girişi sonrası kapsama kontrolü KPI etiketi + kanonik kaynak kapsamı (`snapshotScopeKey`) üzerinden çalışır. Belirsiz etikette her kaynak kendi açık kapsamında ayrı görüntü alır. İki yol ortak kurum kilidi altında yazar. Kapsamsız eski kayıt yalnızca tek kaynaklı varsayılan seriyi engeller.
  - *Brifing ve Ask ABYS:* en yüksek riskin kaynak veri kümesi kanıtta yazılır; çok kaynaklı etiket ayrı kanıt olarak belirtilir. Ask'te soruda geçen KPI'nın son değeri kaynağıyla döner; sözleşmesiz çok kaynakta değerler ayrı listelenir ve tek kurumsal değer olmadığı söylenir.
- **Kaynak sürüm politikası (`connector_records`):** eski `source_updated_at` güncel kaydı ezemez (`STALE_SOURCE_VERSION`). Eşit zaman damgasında farklı içerikte jsonb md5 büyük olan kazanır ve sonuç geliş sırasından bağımsızdır (`SOURCE_VERSION_CONFLICT`). Zaman damgasız kayıt sürümlü kaydı ezemez (`UNVERSIONED_SOURCE_UPDATE`); kaynak hiç sürüm vermiyorsa son yazan kazanır. Ayrıştırılamayan zaman damgası yazılmaz (`INVALID_SOURCE_TIMESTAMP`). Karşılaştırma tek `INSERT … ON CONFLICT DO UPDATE … WHERE` içindedir, eşzamanlı senkronlarda yarış oluşmaz. Retler karantinaya izlenebilir yazılır (tekrar işlemede çoğalmaz). Daha önce kabul edilmiş sürümün yeniden gelişi değişiklik yok sayılır. KPI ve bütünlük kontrolü yalnızca kabul edilen sürümleri görür.

| Paket | Kaynak kanonik varlık | Ham kayıttan hesaplanan KPI |
|---|---|---|
| Gıda/fırın | `production_batch`, `shipment` | 9/9 |
| Lojistik | `shipment`, `trip` | 7/7 |
| Sağlık (anonim) | `care_unit_period` (kişisel alan reddedilir) | 8/8 |
| Havacılık | `flight_leg`, `aircraft_turnaround` | 8/8 |
| Kamu | `service_request`, `procurement_process`, `budget_line` | 5/5 |
| İmalat | KPI alanlarını taşıyan herhangi bir varlık (gözlem zamanı) | 6/7 (stok devri yapılandırma ister) |
| Perakende | aynı | 6/8 |
| Bankacılık | aynı (bakiye oranları dönem sonu kesiti) | 4/6 |
| Teknoloji | aynı | 3/7 |

## Bilinen sınırlar

- Varlıklar arası birleştirme (ör. sevkiyat × sipariş) yok; her KPI tek kanonik varlıktan hesaplanır.
- Depo operasyonu, yer hizmeti olayı ve ayrı kalite denetimi varlık olarak modellenmedi (parti alanlarına katlandı).
- Eski (migration 59 öncesi) anlık görüntülerde kaynak kapsamı yoktur. Bunlar silinmez. Etiket gerçekleşen değere kadar tek kaynaktan geldiyse doğrulanmış sayılır; aksi hâlde `legacy_unverified` olarak kalibrasyon dışında kalır.
- Migration 57 (`kpi_aggregate_observations`) ve 58 (`kpi_series_merge_contracts`) yalnızca eklemelidir.
