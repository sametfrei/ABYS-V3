import type { SectorId } from "@/lib/sectors";

/**
 * Onaylı endüstri paketi → organizasyonun çalışma sektörü (organizations.sector_id).
 *
 * Risk kategorileri, karar vakaları, senaryolar ve hesaplayıcılar hâlâ
 * organizasyon sektörünü okur. Yönetici bir paketi onayladığında bu ekranlar
 * aynı sektörü göstermelidir; aksi halde örneğin bir fırın işletmesi genel
 * "Diğer" kategorilerini görür. Eşleme kapalı ve kesindir: karşılığı olmayan
 * paket (teknoloji, kamu hizmetleri) mevcut sektörü değiştirmez (null); böylece
 * örneğin "Müşteri Operasyonları" seçili bir kurum "Diğer"e düşürülmez.
 */
const PACK_TO_SECTOR: Readonly<Record<string, SectorId>> = {
  manufacturing: "manufacturing",
  retail: "retail",
  banking: "finance",
  food_bakery: "food",
  logistics: "logistics",
  healthcare: "health",
  aviation: "aviation",
  agriculture: "agri",
  customer_operations: "customerops",
  energy: "energy",
};

export function sectorIdForPack(packId: string): SectorId | null {
  return Object.prototype.hasOwnProperty.call(PACK_TO_SECTOR, packId) ? PACK_TO_SECTOR[packId] : null;
}
