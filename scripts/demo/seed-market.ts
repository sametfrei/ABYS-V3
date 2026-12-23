/**
 * Sunum için örnek market: yaklaşık 130 ürün, 150 gün satış, stok ve ERP günlük toplamı.
 * Veri SENTETİKTİR; hiçbir gerçek işletmeye ait değildir. Kurum adı "(örnek veri)" taşır.
 *
 * Kullanım (boş bir klasör gerekir; var olan veritabanına yazmaz):
 *   ABYS_DB_DIR=/yol/bos-klasor ABYS_DEMO_EMAIL=... ABYS_DEMO_PASSWORD=... npx tsx scripts/demo/seed-market.ts
 */
import { existsSync, readdirSync } from "node:fs";

const dir = process.env.ABYS_DB_DIR;
const email = process.env.ABYS_DEMO_EMAIL?.trim().toLowerCase();
const password = process.env.ABYS_DEMO_PASSWORD;
if (!dir || !email || !password || password.length < 12) throw new Error("ABYS_DB_DIR, ABYS_DEMO_EMAIL ve en az 12 karakterlik ABYS_DEMO_PASSWORD gerekli.");
if (process.env.DATABASE_URL) throw new Error("Örnek veri yalnızca yerel bir klasöre yazılır; DATABASE_URL tanımlı olmamalı.");
if (existsSync(dir) && readdirSync(dir).length > 0) throw new Error("ABYS_DB_DIR boş olmalı.");

/** kategori: [ad, KDV hariç alış, günlük ortalama adet][] ve brüt kâr çarpanı */
const CATALOG: [string, number, [string, number, number][]][] = [
  ["Süt ve kahvaltılık", 1.24, [["Günlük süt 1 L", 31, 58], ["Yarım yağlı süt 1 L", 29.5, 34], ["Laktozsuz süt 1 L", 39, 14], ["Tam yağlı yoğurt 1,5 kg", 74, 26], ["Süzme yoğurt 900 g", 96, 12], ["Beyaz peynir 600 g", 148, 17], ["Taze kaşar 400 g", 139, 19], ["Tulum peyniri 250 g", 118, 6], ["Tereyağı 500 g", 214, 9], ["Labne 400 g", 58, 15], ["Yumurta 30'lu", 112, 24], ["Siyah zeytin 800 g", 121, 8], ["Yeşil zeytin 700 g", 104, 6], ["Süzme çiçek balı 850 g", 236, 4], ["Tahin pekmez 600 g", 98, 5], ["Çilek reçeli 380 g", 62, 7], ["Kakaolu fındık kreması 700 g", 129, 9]]],
  ["Ekmek ve unlu mamul", 1.32, [["Somun ekmek 250 g", 9.2, 190], ["Tam buğday ekmeği 500 g", 27, 32], ["Tost ekmeği 670 g", 34, 21], ["Lavaş 5'li", 26, 18], ["Simit", 8.1, 74], ["Kruvasan 60 g", 14, 27], ["Kek dilim 220 g", 33, 12], ["Galeta 200 g", 19, 9]]],
  ["Temel gıda", 1.17, [["Ayçiçek yağı 5 L", 318, 13], ["Ayçiçek yağı 1 L", 71, 18], ["Sızma zeytinyağı 1 L", 268, 7], ["Riviera zeytinyağı 2 L", 452, 4], ["Toz şeker 5 kg", 168, 11], ["Küp şeker 1 kg", 44, 10], ["Un 5 kg", 92, 8], ["Osmancık pirinç 2,5 kg", 143, 12], ["Baldo pirinç 1 kg", 72, 11], ["Pilavlık bulgur 1 kg", 31, 13], ["Kırmızı mercimek 1 kg", 52, 14], ["Nohut 1 kg", 58, 9], ["Kuru fasulye 1 kg", 66, 9], ["Spagetti 500 g", 15.4, 41], ["Burgu makarna 500 g", 15.4, 36], ["Domates salçası 830 g", 63, 15], ["Biber salçası 700 g", 71, 7], ["İyotlu tuz 1,5 kg", 13, 9], ["Karabiber 50 g", 34, 4], ["Pul biber 100 g", 39, 5]]],
  ["Çay ve kahve", 1.27, [["Siyah çay 1 kg", 196, 15], ["Siyah çay 500 g", 104, 12], ["Demlik poşet çay 100'lü", 118, 7], ["Bardak poşet çay 100'lü", 86, 8], ["Türk kahvesi 100 g", 47, 24], ["Türk kahvesi 250 g", 113, 9], ["Filtre kahve 250 g", 142, 7], ["Çözünebilir kahve 200 g", 187, 6], ["3'ü 1 arada kahve 48'li", 171, 6], ["Yeşil çay 20'li", 39, 4], ["Ihlamur 40 g", 42, 3], ["Bitki çayı karışık 20'li", 44, 3]]],
  ["Atıştırmalık", 1.36, [["Sade patates cipsi 150 g", 36, 29], ["Baharatlı mısır cipsi 140 g", 34, 22], ["Sütlü çikolata 80 g", 31, 33], ["Bitter çikolata 80 g", 33, 15], ["Fındıklı gofret 40 g", 9.8, 62], ["Kakaolu bisküvi 3'lü", 27, 24], ["Yulaflı bisküvi 180 g", 25, 13], ["Tuzlu kraker 4'lü", 21, 20], ["Kavrulmuş fındık 150 g", 88, 7], ["Karışık kuruyemiş 300 g", 134, 8], ["Ay çekirdeği 200 g", 29, 21], ["Lokum 500 g", 97, 3], ["Şekersiz sakız 14'lü", 12, 26], ["Yer fıstığı 200 g", 38, 9]]],
  ["İçecek", 1.31, [["İçme suyu 5 L", 17, 46], ["İçme suyu 0,5 L 12'li", 41, 23], ["Sade maden suyu 6'lı", 33, 27], ["Limonlu maden suyu 6'lı", 41, 15], ["Kola 2,5 L", 49, 31], ["Kola 330 ml", 21, 38], ["Portakallı gazoz 1 L", 27, 14], ["Ayran 1 L", 34, 25], ["Ayran 300 ml", 12, 43], ["Şeftali suyu 1 L", 36, 16], ["Karışık meyve suyu 1 L", 36, 17], ["Vişne suyu 1 L", 37, 9], ["Soğuk çay limon 1,5 L", 39, 13], ["Şalgam suyu 1 L", 31, 6]]],
  ["Et ve şarküteri", 1.19, [["Dana kıyma 500 g", 262, 11], ["Dana kuşbaşı 500 g", 318, 6], ["Piliç göğüs 1 kg", 169, 14], ["Piliç but 1 kg", 104, 12], ["Dana sucuk 250 g", 171, 9], ["Dana salam 200 g", 82, 7], ["Hindi füme 150 g", 71, 6], ["Sosis 10'lu 400 g", 89, 7]]],
  ["Meyve ve sebze", 1.42, [["Domates 1 kg", 31, 48], ["Salatalık 1 kg", 27, 31], ["Patates 1 kg", 16, 44], ["Kuru soğan 1 kg", 12, 39], ["Limon 1 kg", 34, 18], ["Muz 1 kg", 58, 27], ["Elma 1 kg", 26, 24], ["Portakal 1 kg", 24, 33], ["Mandalina 1 kg", 23, 29], ["Havuç 1 kg", 17, 14], ["Maydanoz demet", 7, 28], ["Kıvırcık adet", 19, 17]]],
  ["Temizlik", 1.29, [["Sıvı çamaşır deterjanı 3 L", 214, 6], ["Toz çamaşır deterjanı 6 kg", 246, 4], ["Yumuşatıcı 1,44 L", 98, 6], ["Bulaşık deterjanı 1,5 L", 64, 9], ["Bulaşık makinesi tableti 60'lı", 263, 4], ["Yüzey temizleyici 2,5 L", 87, 5], ["Çamaşır suyu 4 L", 61, 6], ["Tuvalet kâğıdı 32'li", 248, 7], ["Kâğıt havlu 12'li", 187, 6], ["Çöp torbası 50 L 20'li", 29, 9], ["Bulaşık süngeri 5'li", 22, 7], ["Cam temizleyici 750 ml", 49, 3]]],
  ["Kişisel bakım", 1.34, [["Şampuan 600 ml", 104, 5], ["Sıvı sabun 1,5 L", 72, 6], ["Kalıp sabun 4'lü", 46, 5], ["Diş macunu 100 ml", 58, 7], ["Diş fırçası", 34, 4], ["Tıraş köpüğü 200 ml", 79, 2], ["Islak havlu 72'li", 24, 12], ["Hijyenik ped 20'li", 68, 5], ["Bebek bezi 4 numara 60'lı", 389, 3], ["Kolonya 400 ml", 86, 3]]],
];

/** Gerçek bir dükkânda görülen durumlar; ekrandaki bulguları bunlar üretir. */
const COST_UP: Record<string, number> = { "Türk kahvesi 100 g": 1.17, "Siyah çay 1 kg": 1.12, "Tereyağı 500 g": 1.14, "Sızma zeytinyağı 1 L": 1.11, "Dana sucuk 250 g": 1.1, "Sütlü çikolata 80 g": 1.19, "Yumurta 30'lu": 1.13, "Ayçiçek yağı 5 L": 1.09 };
const BELOW_COST: Record<string, number> = { "Günlük süt 1 L": 0.96, "Toz şeker 5 kg": 0.97, "Dana kıyma 500 g": 0.98 };
const LOW_STOCK: Record<string, number> = { "Ayran 300 ml": 3, "Tuvalet kâğıdı 32'li": 5, "Osmancık pirinç 2,5 kg": 4, "Piliç göğüs 1 kg": 2, "Sade maden suyu 6'lı": 5 };
const FADING: Record<string, number> = { "Soğuk çay limon 1,5 L": 0.42, "Baharatlı mısır cipsi 140 g": 0.55, "Filtre kahve 250 g": 0.5 };
/** Son satışın üstünden geçen gün ve raftaki adet. */
const STOPPED: Record<string, [number, number]> = { "Lokum 500 g": [101, 64], "Riviera zeytinyağı 2 L": [94, 31], "Tıraş köpüğü 200 ml": [118, 48], "Ihlamur 40 g": [97, 90], "Bebek bezi 4 numara 60'lı": [92, 27] };
const DAYS = 150;
/** Pazartesi–Pazar. */
const WEEKDAY = [0.88, 0.86, 0.92, 0.97, 1.12, 1.3, 1.16];

let seed = 20261222;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

async function main() {
  const { getDb, migrate } = await import("../../src/lib/db/client");
  const { hashPassword } = await import("../../src/lib/auth/core");
  const { createConnectorConfig, upsertCanonicalRecords } = await import("../../src/lib/db/repos/connectors");
  const { ERP12_TEMPLATES } = await import("../../src/lib/connectors/templates/erp12-sqlserver");
  type Rec = Parameters<typeof upsertCanonicalRecords>[2][number];
  const ORG = "demo-market";
  await migrate();
  const db = getDb();
  await db.query("INSERT INTO organizations (id, name, sector_id) VALUES ($1, 'Çınar Market (örnek veri)', 'retail')", [ORG]);
  await db.query("INSERT INTO users (id, org_id, email, display_name, role, password_hash) VALUES ('demo-owner', $1, $2, 'Demo Kullanıcı', 'owner', $3)", [ORG, email, hashPassword(password!)]);
  const ids: Record<string, string> = {};
  for (const t of ERP12_TEMPLATES) ids[t.key] = await createConnectorConfig({ orgId: ORG, connectorId: "sqlserver", name: t.name, config: t.config, createdBy: "demo" });

  const now = Date.now();
  const today = new Date(new Date(now).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }));
  const day = (ago: number) => new Date(today.getTime() - ago * 86_400_000);
  const products: Rec[] = [], stock: Rec[] = [], sales: Rec[] = [];
  const totals = new Map<string, { net: number; cost: number; units: number }>();
  let id = 1000;
  for (const [category, markup, items] of CATALOG) {
    for (const [name, cost, perDay] of items) {
      const pid = String(++id);
      const price = BELOW_COST[name] ? cost * BELOW_COST[name] : cost * markup * (0.96 + random() * 0.09);
      const stopped = STOPPED[name]?.[0] ?? 0;
      for (let ago = 0; ago < DAYS; ago++) {
        if (ago < stopped) continue;
        const date = day(ago);
        const weekday = WEEKDAY[(date.getUTCDay() + 6) % 7];
        const growth = 1.05 - (ago / DAYS) * 0.09;
        const fade = ago < 30 ? (FADING[name] ?? 1) : 1;
        // Gün henüz bitmedi: bugünün satışı kısmi.
        const expected = perDay * weekday * growth * fade * (ago === 0 ? 0.45 : 1);
        const qty = Math.max(0, Math.round(expected + (random() + random() - 1) * Math.sqrt(expected) * 1.6));
        if (qty === 0) continue;
        // Alışlar yıl içinde kademeli artar; satış fiyatı da ayda bir güncellenir.
        const era = 1 - Math.floor(ago / 30) * 0.012;
        const amount = r2(qty * price * era), unitCost = r2(cost * era), iso = date.toISOString().slice(0, 10);
        sales.push({ entity: "order_line", externalId: `${pid}-${iso}`, sourceUpdatedAt: null, fields: { productId: pid, order_date: `${iso}T00:00:00.000Z`, quantity: qty, line_amount: amount, unit_cost: unitCost, currency: "TRY" } });
        const t = totals.get(iso) ?? { net: 0, cost: 0, units: 0 };
        t.net += amount; t.cost += qty * unitCost; t.units += qty;
        totals.set(iso, t);
      }
      products.push({ entity: "product", externalId: pid, sourceUpdatedAt: null, fields: { name, sku: `CM${pid}`, category, unit_cost: r2(cost * (COST_UP[name] ?? 1)), currency: "TRY" } });
      const quantity = STOPPED[name]?.[1] ?? Math.round(perDay * (LOW_STOCK[name] ?? 16 + random() * 16));
      stock.push({ entity: "inventory", externalId: pid, sourceUpdatedAt: null, fields: { productId: pid, quantity, unit_cost: r2(cost), currency: "TRY" } });
    }
  }
  const summary: Rec[] = [...totals].map(([iso, t]) => ({
    entity: "measurement", externalId: `gun-${iso}`, sourceUpdatedAt: null,
    fields: { metric: "Günlük net satış", observed_at: `${iso}T00:00:00.000Z`, value: r2(t.net), net_sales: r2(t.net), gross_sales: r2(t.net), returns_total: 0, cogs: r2(t.cost), units_sold: t.units, returned_units: 0, transactions: Math.round(t.net / 214) },
  }));
  for (const [key, records] of Object.entries({ products, inventory: stock, sales, summary })) {
    await upsertCanonicalRecords(ORG, ids[key], records);
    await db.query("INSERT INTO connector_sync_runs (id, org_id, config_id, status, started_at, finished_at, read_count, written_count) VALUES ($1, $2, $3, 'success', now(), now(), $4, $4)", [`demo-${key}`, ORG, ids[key], records.length]);
  }
  // Gerçek aktarımdaki adımın aynısı: günlük satış özeti KPI serisine yazılır, Tahmin ekranı dolar.
  const daily = ERP12_TEMPLATES.find((t) => t.key === "summary")!;
  const { promoteConnectorRecords } = await import("../../src/lib/db/repos/connector-promotion");
  await promoteConnectorRecords({ orgId: ORG, configId: ids.summary, configName: daily.name, config: daily.config, records: summary as Parameters<typeof promoteConnectorRecords>[0]["records"], runId: "demo-summary" });
  await (await import("../../src/lib/db/repos/connector-sync")).refreshLookupStatistics(db);
  await db.close();
  console.log(`Hazır: ${products.length} ürün, ${sales.length} satış satırı, ${totals.size} gün. Giriş: ${email}`);
}

main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
