import { describe, expect, it } from "vitest";
import { dialogKeyAction, focusRestoreTarget } from "@/lib/dialog-focus";

describe("diyalog klavye kararları", () => {
  it("Escape kapatır (odak nerede olursa olsun)", () => {
    expect(dialogKeyAction("Escape", false, 0, 3)).toEqual({ type: "close" });
    expect(dialogKeyAction("Escape", true, -1, 0)).toEqual({ type: "close" });
  });

  it("Tab sondan başa, Shift+Tab baştan sona döner; ortada tarayıcıya bırakılır", () => {
    expect(dialogKeyAction("Tab", false, 2, 3)).toEqual({ type: "focus", index: 0 });
    expect(dialogKeyAction("Tab", true, 0, 3)).toEqual({ type: "focus", index: 2 });
    expect(dialogKeyAction("Tab", false, 1, 3)).toBeNull();
    expect(dialogKeyAction("Tab", true, 1, 3)).toBeNull();
  });

  it("odak dışarıdaysa içeri çekilir (Tab ilk, Shift+Tab son öğe)", () => {
    expect(dialogKeyAction("Tab", false, -1, 3)).toEqual({ type: "focus", index: 0 });
    expect(dialogKeyAction("Tab", true, -1, 3)).toEqual({ type: "focus", index: 2 });
    expect(dialogKeyAction("Tab", false, 7, 3)).toEqual({ type: "focus", index: 0 });
  });

  it("tek öğede odak yerinde kalır; öğe yoksa kap odakta tutulur", () => {
    expect(dialogKeyAction("Tab", false, 0, 1)).toEqual({ type: "focus", index: 0 });
    expect(dialogKeyAction("Tab", true, 0, 1)).toEqual({ type: "focus", index: 0 });
    expect(dialogKeyAction("Tab", false, -1, 0)).toEqual({ type: "focus", index: -1 });
    expect(dialogKeyAction("Tab", true, -1, 0)).toEqual({ type: "focus", index: -1 });
  });

  it("Tab ve Escape dışındaki tuşlar yok sayılır", () => {
    for (const key of ["Enter", " ", "ArrowDown", "a", "Shift"]) expect(dialogKeyAction(key, false, 0, 3)).toBeNull();
  });

  it("kapanışta odak yalnız hâlâ belgede olan açan öğeye döner", () => {
    const connected = { isConnected: true, focus: () => {} };
    expect(focusRestoreTarget(connected)).toBe(connected);
    expect(focusRestoreTarget({ isConnected: false, focus: () => {} })).toBeNull();
    expect(focusRestoreTarget(null)).toBeNull();
    expect(focusRestoreTarget(undefined)).toBeNull();
  });
});
