import { describe, expect, it } from "vitest";
import { selectInitialProjectBrainState, selectInitialProjectId } from "./initialProjectBrain";
import type { ProjectBrainState } from "../types";

const localBrain: ProjectBrainState = {
  projects: [
    {
      id: "stale_project",
      name: "Stale localStorage",
      description: "Should not win over SQLite",
      rootPath: "C:/stale",
      status: "planning",
      createdAt: "2026-06-27T00:00:00.000Z",
      updatedAt: "2026-06-27T00:00:00.000Z",
    },
  ],
  conversations: [],
  messages: [],
  tasks: [],
  activityEvents: [],
  toolActions: [],
  toolResults: [],
  agentLoopRuns: [],
  agentRuns: [
    {
      id: "stale_run",
      projectId: "stale_project",
      instruction: "stale",
      intent: "code",
      mode: "default",
      status: "waiting_for_approval",
      summary: "stale localStorage",
      accessProfileId: "ask_for_approval",
      createdAt: "2026-06-27T00:00:00.000Z",
      updatedAt: "2026-06-27T00:00:00.000Z",
    },
  ],
  runAuditEvents: [],
  fileChangeProposals: [],
  validationResults: [],
  modelArtifacts: [],
  automationDefinitions: [],
  agentJobs: [],
  roleEvaluations: [],
};

describe("initialProjectBrain", () => {
  it("does not hydrate native SQLite startup UI from stale localStorage", () => {
    const initial = selectInitialProjectBrainState({
      isNativeRuntime: true,
      localBrain,
      storageMode: { mode: "sqlite", updatedAt: "2026-06-27T00:00:00.000Z" },
    });

    expect(initial.projects).toEqual([]);
    expect(initial.agentRuns).toEqual([]);
    expect(selectInitialProjectId(initial)).toBe("");
  });

  it("keeps localStorage startup data for browser fallback mode", () => {
    const initial = selectInitialProjectBrainState({
      isNativeRuntime: false,
      localBrain,
      storageMode: { mode: "localStorage", updatedAt: "2026-06-27T00:00:00.000Z" },
    });

    expect(initial.projects[0]?.id).toBe("stale_project");
    expect(selectInitialProjectId(initial)).toBe("stale_project");
  });
});
