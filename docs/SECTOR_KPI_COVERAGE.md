# Sektör KPI kapsam matrisi

Kaynak: `src/lib/industry/packs.ts` (mevcut dört paket), `src/lib/industry/packs-sectors.ts` (beş paket) ve `src/lib/industry/packs-sectors-extended.ts` (tarım, müşteri operasyonları, enerji). Toplam 12 paket, 83 KPI.
Bu tablo paket tanımlarından üretilmiştir; değişiklikte yeniden üretilmelidir. Doğrulama: `tests/sector-packs.test.ts`,
`tests/industry-discovery.test.ts`, `tests/kpi-calculators.test.ts`, `tests/sector-extended-packs.test.ts`.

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
| Tarım ve hayvancılık / Agriculture and livestock (`agriculture`) | v1 | `A`, `01`, `02`, `03` | Tarla bitkileri / Field crops; Seracılık ve bahçe bitkileri / Greenhouse and horticulture; Hayvancılık ve süt üretimi / Livestock and dairy | 5 / 1 |
| Müşteri operasyonları ve iletişim merkezi / Customer operations and contact centre (`customer_operations`) | v1 | `82.20`, `musteri-hizmetleri` | Çağrı / iletişim merkezi / Contact centre; Destek masası (ticket) / Help desk (tickets); Saha servisi / Field service | 6 / 1 |
| Enerji üretimi ve dağıtımı / Energy generation and distribution (`energy`) | v1 | `D`, `35` | Elektrik üretimi (santral) / Power generation (plant); Yenilenebilir enerji (GES/RES) / Renewables (solar/wind); Elektrik dağıtımı ve şebeke / Distribution and grid | 5 / 0 |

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


### Tarım ve hayvancılık / Agriculture and livestock — `agriculture@1`

Bitkisel üretim, seracılık ve hayvancılık; alan verimi, su kullanımı, girdi maliyeti, hasat sonrası kayıp.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Birim alan verimi (kg/dekar) / Yield per area (kg/decare) (`agri_yield_per_area`) | hasat edilen ürün (kg) / hasat edilen alan (dekar) | kg/decare | `harvested_kg`, `harvested_area_decare` | ↑ yüksek iyi | core | — |
| Hasat edilen alan oranı / Harvested area rate (`agri_harvested_area_rate`) | hasat edilen alan (dekar) / ekilen alan (dekar) × 100 | % | `harvested_area_decare`, `planted_area_decare` | ↑ yüksek iyi | core | — |
| Sulama suyu yoğunluğu (m³/ton) / Irrigation water intensity (m³/tonne) (`agri_water_intensity`) | sulama suyu (m³) / hasat edilen ürün (kg) × 1000 | m3/tonne | `irrigation_water_m3`, `harvested_kg` | ↓ düşük iyi | core | — |
| Dekar başına girdi maliyeti / Input cost per decare (`agri_input_cost_per_area`) | girdi maliyeti / ekilen alan (dekar) | currency/decare | `agri_input_cost`, `planted_area_decare` | ↓ düşük iyi | core | — |
| Hasat sonrası kayıp ve bozulma oranı / Post-harvest loss and spoilage rate (`agri_post_harvest_loss_rate`) | hasat sonrası kayıp veya bozulan ürün (kg) / hasat edilen ürün (kg) × 100 | % | `post_harvest_loss_kg`, `harvested_kg` | ↓ düşük iyi | core | — |
| Sağmal hayvan başı süt verimi / Milk yield per lactating animal (`agri_milk_yield_per_animal`) | üretilen süt (litre) / sağmal hayvan sayısı | liters/animal | `milk_liters`, `lactating_animals` | ↑ yüksek iyi | extended | — |

### Müşteri operasyonları ve iletişim merkezi / Customer operations and contact centre — `customer_operations@1`

Çağrı merkezi, destek masası ve saha servisi; SLA uyumu, çözüm süresi, ilk temasta çözüm, birikim ve çağrı terki.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| SLA içinde çözülen talep oranı / Tickets resolved within SLA (`cx_sla_compliance_rate`) | SLA süresi içinde çözülen destek talebi / çözülen destek talebi × 100 | % | `tickets_resolved_within_sla`, `tickets_resolved` | ↑ yüksek iyi | core | — |
| Ortalama talep çözüm süresi / Average ticket resolution time (`cx_avg_resolution_time`) | çözülen destek taleplerinin toplam çözüm süresi (saat) / çözülen destek talebi | hours | `total_ticket_resolution_hours`, `tickets_resolved` | ↓ düşük iyi | core | — |
| İlk temasta çözüm oranı / First contact resolution rate (`cx_first_contact_resolution`) | ilk temasta çözülen destek talebi / çözülen destek talebi × 100 | % | `tickets_resolved_first_contact`, `tickets_resolved` | ↑ yüksek iyi | core | — |
| Talep birikimi (yığılma) oranı / Ticket backlog ratio (`cx_backlog_ratio`) | dönem sonunda açık destek talebi / dönemde alınan destek talebi × 100 | % | `tickets_open_end`, `tickets_received` | ↓ düşük iyi | core | — |
| Ortalama çağrı yanıtlama süresi / Average speed of answer (`cx_avg_speed_of_answer`) | yanıtlanan çağrıların toplam bekleme süresi (saniye) / yanıtlanan çağrı | seconds | `total_answer_wait_seconds`, `calls_answered` | ↓ düşük iyi | core | — |
| Çağrı terk oranı / Call abandonment rate (`cx_call_abandonment_rate`) | terk edilen çağrı / gelen çağrı × 100 | % | `calls_abandoned`, `calls_offered` | ↓ düşük iyi | core | — |
| Müşteri memnuniyeti (CSAT) ortalaması / Customer satisfaction (CSAT) average (`cx_csat_average`) | CSAT puanları toplamı / anket yanıtı sayısı | score | `csat_score_sum`, `csat_responses` | ↑ yüksek iyi | extended | — |

### Enerji üretimi ve dağıtımı / Energy generation and distribution — `energy@1`

Elektrik üretimi (konvansiyonel/yenilenebilir) ve dağıtımı; kapasite faktörü, kullanılabilirlik, şebeke kaybı, üretim maliyeti, kesinti.

| KPI (TR / EN) | Formül | Birim | Gerekli alanlar (aynı kayıt) | Yön | Öncelik | Tanım kaynağı |
|---|---|---|---|---|---|---|
| Kapasite faktörü / Capacity factor (`power_capacity_factor`) | üretilen enerji (MWh) / (kurulu güç (MW) × dönem saati) × 100 | % | `generated_mwh`, `installed_capacity_mw`, `period_hours` | ↑ yüksek iyi | core | — |
| Tesis kullanılabilirlik oranı / Plant availability rate (`power_availability_rate`) | kullanılabilir saat / dönem saati × 100 | % | `available_hours`, `period_hours` | ↑ yüksek iyi | core | — |
| Şebeke kayıp oranı / Network loss rate (`power_network_loss_rate`) | (şebekeye giren enerji − faturalanan enerji) / şebekeye giren enerji × 100 | % | `energy_input_mwh`, `energy_billed_mwh` | ↓ düşük iyi | core | — |
| MWh başına üretim maliyeti / Generation cost per MWh (`power_generation_cost_per_mwh`) | toplam elektrik üretim maliyeti / üretilen enerji (MWh) | currency/MWh | `generation_cost`, `generated_mwh` | ↓ düşük iyi | core | — |
| Abone başına ortalama kesinti süresi / Average interruption minutes per customer (`power_interruption_minutes_per_customer`) | abonelerin toplam kesinti dakikası / hizmet verilen abone sayısı | minutes | `customer_interruption_minutes`, `customers_served` | ↓ düşük iyi | core | — |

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

- **Sözleşmeler:** `src/lib/aggregation/kpi-contracts.ts`. 12 paketin 83 KPI'sı: 72 sabit toplulaştırma sözleşmesi, 11 `requires_configuration`. Bunlardan 7'si kurum konfigürasyonuyla etkinleşir (kesit/ortalama payda), 4'ünün yapılandırma şeması yoktur. Sayı uydurulmaz.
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
| İmalat | KPI alanlarını taşıyan herhangi bir varlık (gözlem zamanı) | 7/8 + 1 kurum konfigürasyonu gerekli (stok devri: ortalama stok değeri) |
| Perakende | aynı | 6/8 + 2 kurum konfigürasyonu gerekli (stok devri: ortalama stok; mağaza başı satış: aktif mağaza kesiti/ortalaması) |
| Bankacılık | aynı (bakiye oranları dönem sonu kesiti) | 4/6 + 1 kurum konfigürasyonu gerekli (NIM: ortalama faiz getirili varlık; dönem oranı, yıllıklaştırılmaz) + 1 şemasız (ROE: negatif net_profit için imzalı akış desteği gerekli) |
| Teknoloji | aynı | 3/6 |
| Tarım | aynı (akış/akış KPI'lar) | 5/6 + 1 kurum konfigürasyonu gerekli (sağmal hayvan başı süt: hayvan sayısı kesiti) |
| Müşteri operasyonları | aynı (akış/akış KPI'lar) | 6/7 + 1 kurum konfigürasyonu gerekli (birikim oranı: dönem sonu açık talep kesiti) |
| Enerji | aynı; kapasite faktörü saat ağırlıklı kurulu güçle | 4/5 + 1 kurum konfigürasyonu gerekli (abone başı kesinti: abone sayısı kesiti) |

## `requires_configuration` KPI'lar (11) — durum (7 yapılandırılabilir, 4 şemasız)

Hiçbirinde varsayılan, benchmark veya tahmini payda kullanılmaz; konfigürasyon yoksa dönemsel değer üretilmez (`kpi_values` yazılmaz).

**Kurum konfigürasyonu gerekli — kesit/ortalama payda (yapılandırılabilir, 7):**

| KPI | Pay (akış) | Payda (kesit) | Formül birimi | İzinli okuma |
|---|---|---|---|---|
| `agriculture:agri_milk_yield_per_animal` | `milk_liters` | `lactating_animals` (sağmal hayvan sayısı) | adet | kesit, ortalama |
| `customer_operations:cx_backlog_ratio` | `tickets_received` | `tickets_open_end` (açık destek talebi) | adet | kesit, ortalama |
| `energy:power_interruption_minutes_per_customer` | `customer_interruption_minutes` | `customers_served` (hizmet verilen abone) | adet | kesit, ortalama |
| `manufacturing:inventory_turnover` | `cogs` | `inventory_value` (ortalama stok değeri) | currency | yalnız ortalama (formül “ortalama stok”) |
| `retail:inventory_turnover` | `cogs` | `inventory_value` (ortalama stok değeri) | currency | yalnız ortalama |
| `retail:sales_per_store` | `net_sales` (parasal) | `active_stores` (aktif mağaza; mağaza başına kayıtta kapsam `store_id`, toplam sayımda kapsamsız) | adet | kesit, ortalama |
| `banking:net_interest_margin` | `interest_income` − `interest_expense` | `earning_assets` (ortalama faiz getiren varlık) | currency | yalnız ortalama |

- NIM hesaplayıcısı dönem net faiz akışını ortalama faiz getiren varlıklara bölüp yüzde verir; yıllıklaştırma, gün sayısı veya getiri konvansiyonu uygulanmaz. Aylık dönemde sonuç aylık orandır. ROE yapılandırılamaz: net_profit zarar dönemlerinde negatif olabilir; genel motor negatif ölçümleri dışladığından kısmi pozitif ROE üretmek yanıltıcı olur. İmzalı akış desteği eklenene kadar ROE kapalı kalır.

- Formülün izin vermediği okuma biçimi `mode_mismatch` ile reddedilir; form yalnız izinli seçenekleri gösterir. Parasal KPI'larda (pay ve/veya payda parasal) her kayıt `currency` alanı taşımalıdır. Alanı olmayan kayıt dışlanır, para birimi tahmin edilmez; dönemde birden fazla para birimi varsa `incompatible_currency` olur.

- Tek genel şema (`src/lib/aggregation/stock-denominator.ts`, `schemaVersion: 1`): `denominatorMode` = `period_end_snapshot` | `period_average`; `averaging` = `none` (kesit) | `arithmetic` | `weighted` (ağırlık alanı zorunlu, > 0 olmayan ağırlıklı kayıt dışlanır); `snapshotMaxAgeDays` dönem sonu kesitinde zorunlu tam gün (1–31; günlük dönemde en fazla 1), dönem ortalamasında `null`, varsayılanı yok; isteğe bağlı `scopeField` (kapsam başına tekilleştirme, boş kapsam kaydı dışlanır); `stockUnit` formül birimiyle aynı; `granularity` toplulaştırma dönemiyle aynı; `rationale` zorunlu. KPI'ya özgü hesap kodu yoktur.
- Konfigürasyon KPI tanımının kimliği + parmak izine (`formulaHash`) bağlıdır. Tanım değişince `definition_stale` olur, dönemsel değerler geri çekilir, yeniden onay gerekir. Diğer red nedenleri: `mode_mismatch`, `snapshot_max_age_required`, `snapshot_max_age_forbidden`, `missing`, `invalid_schema`, `org_mismatch`, `definition_missing`, `unit_mismatch`, `period_mismatch`, `averaging_mismatch`, `weight_field_required`, `weight_field_forbidden`, `field_conflict`, `profile_mismatch`.
- Saklama migration'sız: onay/geri çekme kurumun hash zincirli `audit_events` kaydına `kpi_denominator_config` tipiyle yazılır. Geçerli olan, KPI başına en son olaydır. Geçmiş silinmez. Onay `approve_kpi_definition` yetkisi ister. `org_id` oturumdan gelir. API: `GET/POST /api/kpi-aggregates/denominator-config`. Ekran: KPI sayfasında “Kesit paydalı KPI yapılandırması” formu (TR/EN, önceden doldurulmuş seçim yok).
- Hesap: akış kayıtları toplanır. Kesit kapsam başına okunur, ardından kapsamlar toplanır.
  - *Dönem sonu kesiti:* kapsamın dönemdeki son kesit gözlemi kullanılır. Bu gözlemin dönem sonuna (`period.end`, saat dilimine ve DST'ye göre hesaplanmış dönem sınırı) uzaklığı `snapshotMaxAgeDays` sınırını aşarsa dönem `stale_snapshot` ile hesaplanmaz. Tek bir kapsam bayatsa bile dönem hesaplanmaz; eksik kesit toplamı gösterilmez. Ayın 15'indeki kayıt ay sonu kesiti sayılmaz.
  - *Dönem ortalaması:* yalnızca dönemde kaynaktan gelen kesit gözlemlerinin aritmetik ortalaması ya da açık ağırlık alanıyla ağırlıklı ortalamasıdır. Eksik günler doldurulmaz, tam dönem örneklemesi garanti edilmez. Köken `coverageNote: observed_points_only` ve gözlem sayısını taşır. Tam kapsama iddia edilmez.
  - *Tekilleştirme:* aynı kapsam + aynı gözlem zamanında tüm değerleri (akış + kesit + ağırlık) aynı satırlar kopyadır, bir kez sayılır. Kesit/ağırlık aynı ama akış farklıysa satırlar ayrı akış kayıtlarıdır: akış hepsinden toplanır, kesit bir kez okunur. Kesit veya ağırlık değeri farklıysa dönem `conflicting_snapshot` ile hesaplanmaz.
  - *Köken:* `kpi_aggregate_observations.detail.stock` mod, ortalama türü, tolerans, en eski kesit yaşı, bayat/çelişen kapsamlar ve gözlem sayısını içerir. `detail.contract.qualityConditions` ve `definitionParams` toleransı gösterir.
- Anında geri çekme: onay (değiştirme dahil) ve geri çekme, denetim kaydıyla aynı transaction'da o kurum + `contractKey` için tüm `config_id`'lerdeki `kpi_aggregate_observations` satırlarını ve bunlara `kpi_value_id` ile bağlı `aggregate:%` değerlerini siler. Yeni senkron beklenmez. Manuel veya kayıt başına değerlere dokunulmaz; başka kurum etkilenmez.
- Okuma koruması (tüm toplulaştırmalar, `src/lib/db/repos/kpi-aggregate-freshness.ts`): gözlemin yazıldığı tanım kimliği/parmak izi (`detail.definition`) kurumun güncel tanımıyla birebir eşleşmezse (`stale`) ya da gözlemde tanım/parmak izi kaydı yoksa (`legacy_unverified`, fail-closed; güncel tanım olmasa da), gözlem ve bağlı değer okuma yollarında gizlenir. Kapsanan okuyucular: tahmin anlık görüntüsü gerçekleşen değeri, `/api/kpi-values` (noktalar), etiket listesi ve seriler (forecast), özetler, `listLatestNumericKpis` (senaryo bağlama), ham gözlemler (veri kalitesi), `/api/kpi-aggregates`, dijital ikiz son değerleri, KPI sinyalleri ve birleşik seri havuzu. Karar/sonuç ölçümü kendi `definition_hash` karşılaştırmasını korur. Sayım veya etiket okuyucuları (brifing sayacı, Ask etiket ipucu) değer göstermez.
- Yönetişim ayrımı: `kpi_definitions.governanceState = calculable`, tanımın formülü ve alanlarıyla hesaplanabilir olduğu anlamına gelir; tanım onayı (`approved`) ayrı bir yönetişim adımıdır. Kesit payda konfigürasyonu bu ikisinden de ayrı, yetkili bir eylemdir. Tanımın `approved` olmasını şart koşmaz, ama tanımın kimliğine ve `formulaHash` değerine birebir bağlıdır. Tanımın formülü, birimi, kaynağı/kaynak referansı veya hedef/uyarı/kritik eşiği değişirse parmak izi değişir ve konfigürasyon `definition_stale` olur; ad değişikliğinde tanım eşleşmesi kaybolur (`definition_missing`).

**Yapılandırma şeması henüz yok (bu şemayla etkinleşmez, 4):**

| KPI | Neden |
|---|---|
| `technology:net_revenue_retention` | Dönem başı MRR kohort tanımı gerekir. |
| `technology:churn_rate` | Dönem başı müşteri kesiti tanımı gerekir. |
| `technology:cac_payback` | ARPU ve brüt marj ortalamalarının ağırlıklandırma tanımı gerekir. |
| `banking:return_on_equity` | net_profit negatif olabilir; imzalı akış desteği olmadan kısmi pozitif ROE zarar dönemlerini yanlış gösterir. |

## Bilinen sınırlar

- Varlıklar arası birleştirme (ör. sevkiyat × sipariş) yok; her KPI tek kanonik varlıktan hesaplanır.
- Depo operasyonu, yer hizmeti olayı ve ayrı kalite denetimi varlık olarak modellenmedi (parti alanlarına katlandı).
- Eski (migration 59 öncesi) anlık görüntülerde kaynak kapsamı yoktur. Bunlar silinmez. Etiket gerçekleşen değere kadar tek kaynaktan geldiyse doğrulanmış sayılır; aksi hâlde `legacy_unverified` olarak kalibrasyon dışında kalır.
- Migration 57 (`kpi_aggregate_observations`) ve 58 (`kpi_series_merge_contracts`) yalnızca eklemelidir.
- Paydası kesit veya ortalama bakiye olan 7 KPI (sağmal hayvan başı süt, talep birikimi, abone başı kesinti, imalat/perakende stok devri, mağaza başı satış ve NIM) kurum konfigürasyonu onaylanmadan ham kayıttan toplanmaz (yukarıdaki `requires_configuration` bölümü). NRR, churn ve CAC geri ödeme kohort/ağırlık tanımı gerektirdiği için; ROE ise negatif net_profit dönemlerini güvenli hesaplamak için imzalı akış desteği gerektiğinden şemasızdır.
- Dönemsel toplulaştırma `kpi_values.period` sütununu boş yazar (seri dönem başına bölünmesin). Senaryo bağlaması için dönem, satırın bağlı `kpi_aggregate_observations.period_key` değerinden (aynı kurum, `complete`) okunur; tahmin edilmez. Birden fazla ölçülmüş KPI senaryoda yalnızca aynı dönem, aynı `entity` ve aynı `external_id` kapsamındaysa birlikte bağlanır; aynı alias birden fazla seride bulunursa bağlama yapılmaz (`src/lib/scenario-bindings.ts`).
