import { describe, expect, it } from "vitest";
import {
  combineStoreMetrics,
  filterStoreLocations,
  selectStoreLocations,
  sortStoreLocations,
  type StoreOrg,
} from "@/lib/organizations/store-overview";

const group: StoreOrg = { id: "g", name: "Group", code: null, kind: "group", parentId: null, country: "TR", currency: "TRY" };
const companyA: StoreOrg = { id: "a", name: "Company A", code: "A", kind: "company", parentId: "g", country: "TR", currency: "TRY" };
const companyB: StoreOrg = { id: "b", name: "Company B", code: "B", kind: "company", parentId: "g", country: "DE", currency: "EUR" };
const branchA: StoreOrg = { id: "a1", name: "Store A1", code: "A1", kind: "branch", parentId: "a", country: "TR", currency: "TRY" };

describe("store overview", () => {
  it("selects all branches, including branches under multiple companies", () => {
    const branchB = { ...branchA, id: "b1", name: "Store B1", parentId: "b" };
    expect(selectStoreLocations([group, companyA, companyB, branchA, branchB]).map((row) => row.id)).toEqual(["a1", "b1"]);
  });

  it("falls back to leaf companies when no branches exist", () => {
    const subCompany = { ...companyA, id: "a-child", parentId: "a" };
    expect(selectStoreLocations([group, companyA, subCompany, companyB]).map((row) => row.id)).toEqual(["a-child", "b"]);
  });

  it("uses a non-group root only when no company exists", () => {
    const standalone = { ...companyA, parentId: null };
    expect(selectStoreLocations([standalone]).map((row) => row.id)).toEqual(["a"]);
    expect(selectStoreLocations([group])).toEqual([]);
  });

  it("derives parent path from subtree and maps missing or invalid metrics safely", () => {
    const rows = combineStoreMetrics([group, companyA, branchA], [{ id: "a1", openSignals: 2, openDecisions: 1, openActions: 3, overdueActions: 1 }]);
    expect(rows[0]?.parentLabel).toBe("Company A");
    expect(rows[0]?.metrics).toEqual({ openSignals: 2, openDecisions: 1, openActions: 3, overdueActions: 1 });
    expect(combineStoreMetrics([group, companyA, branchA], [])[0]?.metrics).toEqual({ openSignals: 0, openDecisions: 0, openActions: 0, overdueActions: 0 });
  });

  it("filters stores by code, company, country or currency", () => {
    const branchB = {
      ...branchA,
      id: "b1",
      name: "Store B1",
      code: "B1",
      parentId: "b",
      country: "DE",
      currency: "EUR",
    };
    const rows = combineStoreMetrics([group, companyA, companyB, branchA, branchB], []);
    expect(filterStoreLocations(rows, "a1").map((row) => row.id)).toEqual(["a1"]);
    expect(filterStoreLocations(rows, "Company B").map((row) => row.id)).toEqual(["b1"]);
    expect(filterStoreLocations(rows, "DE").map((row) => row.id)).toEqual(["b1"]);
    expect(filterStoreLocations(rows, "EUR").map((row) => row.id)).toEqual(["b1"]);
    expect(filterStoreLocations(rows, "   ").map((row) => row.id)).toEqual(["a1", "b1"]);
  });

  it("sorts by name, open signals or overdue actions without inventing metrics", () => {
    const branchB = { ...branchA, id: "b1", name: "Store B1", code: "B1", parentId: "b" };
    const rows = combineStoreMetrics(
      [group, companyA, companyB, branchA, branchB],
      [
        { id: "a1", openSignals: 2, openDecisions: 1, openActions: 3, overdueActions: 1 },
        { id: "b1", openSignals: 5, openDecisions: 0, openActions: 1, overdueActions: 4 },
      ]
    );
    expect(sortStoreLocations(rows, "name").map((row) => row.id)).toEqual(["a1", "b1"]);
    expect(sortStoreLocations(rows, "signals").map((row) => row.id)).toEqual(["b1", "a1"]);
    expect(sortStoreLocations(rows, "overdue").map((row) => row.id)).toEqual(["b1", "a1"]);
  });
});
