import { describe, expect, it } from "vitest";
import { deterministicProvider } from "../src/lib/ai/providers/deterministic";

describe("deterministic briefing locale", () => {
  it("uses English for generated fallback fields when the UI locale is English", async () => {
    const briefing = await deterministicProvider.generateBriefing({
      roleLabel: "CEO",
      roleFocus: "Strategy",
      scenario: "",
      locale: "en",
    });

    expect(briefing).toEqual({
      status: "The situation was read from the input.",
      problem: "Signals indicate an operational deviation (demo mode).",
      action: "Prioritize and monitor the highest-impact bottleneck.",
    });
  });

  it("keeps Turkish as the backward-compatible default", async () => {
    const briefing = await deterministicProvider.generateBriefing({
      roleLabel: "CEO",
      roleFocus: "Strateji",
      scenario: "",
    });

    expect(briefing.problem).toContain("Sinyaller");
    expect(briefing.action).toContain("önceliklendirin");
  });
});
