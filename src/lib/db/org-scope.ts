import { AsyncLocalStorage } from "node:async_hooks";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";

/**
 * İstek → kurum bağı (PostgreSQL satır düzeyi güvenliği için).
 *
 * Oturum, API anahtarı veya webhook imzası doğrulandığında istek o kuruma
 * bağlanır; PostgreSQL adaptörü bundan sonraki her sorguyu `abys.org_scope`
 * ayarıyla çalıştırır ve veritabanı başka kurumun satırlarını döndürmez/yazmaz.
 * Kimlik doğrulanmadan önceki (giriş araması) ve istek dışı (zamanlayıcı,
 * migration) sorgular SYSTEM_SCOPE ile çalışır.
 *
 * Anahtar, Next.js'in istek başına tek olan "work store" nesnesidir: rota
 * içindeki await/akış zincirinin tamamında aynıdır, istekler arasında paylaşılmaz.
 */
export const SYSTEM_SCOPE = "*";

const requestOrg = new WeakMap<object, string>();
const systemScope = new AsyncLocalStorage<true>();

/** Doğrulanmış kimlikten sonra çağrılır. Aynı istek ikinci bir kuruma geçemez. */
export function bindRequestOrg(orgId: string): void {
  const store = workAsyncStorage.getStore();
  if (!store) return;
  const current = requestOrg.get(store);
  if (current !== undefined && current !== orgId) {
    throw new Error("İstek zaten başka bir kuruma bağlı; kurum kapsamı değiştirilemez.");
  }
  requestOrg.set(store, orgId);
}

/**
 * Bilinçli olarak birden çok kurumu okuyan az sayıdaki sorgu içindir (kurum
 * ağacı konsolidasyonu, kurulum geneli AI tavanı). Çağıran, hangi kurumların
 * okunabileceğini kendisi sınırlamalıdır.
 */
export function runAsSystem<T>(callback: () => Promise<T>): Promise<T> {
  return systemScope.run(true, callback);
}

export function currentOrgScope(): string {
  if (systemScope.getStore()) return SYSTEM_SCOPE;
  const store = workAsyncStorage.getStore();
  return (store && requestOrg.get(store)) ?? SYSTEM_SCOPE;
}
