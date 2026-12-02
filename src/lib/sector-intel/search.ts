export interface SectorSearchItem {
  code: string;
  nameTr: string;
  nameEn: string;
  searchAliases?: string[] | null;
}

/** Normalizes Turkish characters, accents, case and punctuation for sector lookup. */
export function normalizeSectorSearchText(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function searchSectorCatalog<T extends SectorSearchItem>(
  query: string,
  catalog: readonly T[],
  limit = 12,
): T[] {
  const normalizedQuery = normalizeSectorSearchText(query);
  if (!normalizedQuery || limit <= 0) return [];

  return catalog
    .filter((item) => {
      const haystacks = [
        item.code,
        item.nameTr,
        item.nameEn,
        ...(item.searchAliases ?? []),
      ].map(normalizeSectorSearchText);
      return haystacks.some((value) => value.includes(normalizedQuery));
    })
    .slice(0, limit);
}
