import { describe, expect, it } from "vitest";
import { getAgentModePlan, routeTaskToAgentMode } from "./modelModeOrchestrator";
import { getModePipeline, selectPipelineMode } from "./modePipelines";
import { defaultLocalModelProfiles } from "./modelProfiles";

describe("Fast/Default/Quality orchestration scaffolding", () => {
  it("uses router, coder, and summary in fast mode", () => {
    expect(getAgentModePlan("fast").steps.map((step) => step.role)).toEqual([
      "router",
      "coder",
      "summary",
    ]);
  });

  it("uses planner, coder, test analyzer, and summary in default mode", () => {
    expect(getAgentModePlan("default").steps.map((step) => step.role)).toEqual([
      "router",
      "planner",
      "coder",
      "test_analyzer",
      "summary",
    ]);
  });

  it("uses requirement, reviewer, and human approval markers in quality mode", () => {
    const roles = getAgentModePlan("quality").steps.map((step) => step.role);
    expect(roles).toEqual(
      expect.arrayContaining(["requirement_reasoner", "reviewer", "human_approval_when_high_risk"]),
    );
    expect(getModePipeline("quality").steps.map((step) => step.role)).toContain("validation");
  });

  it("routes high-risk keywords to quality mode", () => {
    expect(routeTaskToAgentMode("change auth database permission logic")).toBe("quality");
  });

  it("routes small low-risk tasks to fast mode", () => {
    expect(routeTaskToAgentMode("small copy text change", "low")).toBe("fast");
  });

  it("upgrades user-selected fast mode for security tasks", () => {
    expect(
      selectPipelineMode({
        userSelectedMode: "fast",
        task: "fix login permission token bug",
        risk: "high",
        intent: "fix_bug",
      }),
    ).toBe("quality");
  });

  it("keeps low-risk copy work eligible for fast mode", () => {
    expect(
      selectPipelineMode({
        userSelectedMode: "fast",
        task: "small copy text change",
        risk: "low",
        intent: "generate_docs",
      }),
    ).toBe("fast");
  });

  it("defines local-only defaults for every model role", () => {
    expect(defaultLocalModelProfiles.map((profile) => profile.role)).toEqual(
      expect.arrayContaining([
        "router",
        "requirement_reasoner",
        "planner",
        "coder",
        "test_analyzer",
        "reviewer",
        "summary",
      ]),
    );
    expect(defaultLocalModelProfiles.some((profile) => /gpt|claude|gemini/i.test(profile.defaultModel))).toBe(false);
  });
});
