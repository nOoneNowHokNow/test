import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_SETTINGS } from "../localAi";
import { createCodingModelSettings } from "./codingCapabilityGate";
import { runLocalRolePipeline } from "./modelOrchestrator";
import { createRepoContextBrief } from "./roleArtifacts";
import { selectRepoContext } from "./repoContextSelector";
import { createTaskBrief, compactArtifactForPrompt } from "./roleArtifacts";

const repoContext = createRepoContextBrief(
  selectRepoContext({
    task: "fix login bug",
    intent: "fix_bug",
    projectRoot: "C:/repo",
    projectFiles: ["src/App.tsx", "src/features/auth/Login.tsx", "node_modules/x/index.js"],
  }),
);

describe("local role orchestrator", () => {
  it("falls back to deterministic classifier when router fails", async () => {
    const taskBrief = createTaskBrief({
      runId: "run_1",
      projectId: "project_1",
      userMessage: "fix small button copy",
      intent: "fix_bug",
      risk: "low",
      mode: "fast",
    });

    const result = await runLocalRolePipeline({
      mode: "fast",
      taskBrief,
      repoContext,
      settings: DEFAULT_MODEL_SETTINGS,
      roleCaller: async ({ role }) => {
        if (role === "router") throw new Error("router missing");
        if (role === "coder") {
          return JSON.stringify({ summary: "ok", requires_approval: true, actions: [] });
        }
        return "done";
      },
    });

    expect(result.usedFallbacks.some((item) => item.includes("Router unavailable"))).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.artifacts.routerFallback).toBeTruthy();
  });

  it("stops when coder role is unavailable", async () => {
    const taskBrief = createTaskBrief({
      runId: "run_1",
      projectId: "project_1",
      userMessage: "fix save bug",
      intent: "fix_bug",
      risk: "medium",
      mode: "default",
    });

    const result = await runLocalRolePipeline({
      mode: "default",
      taskBrief,
      repoContext,
      settings: DEFAULT_MODEL_SETTINGS,
      roleCaller: async ({ role }) => {
        if (role === "coder") throw new Error("coder offline");
        return role === "planner"
          ? JSON.stringify({ summary: "Plan", steps: ["read", "patch"], risk: "medium", needsApproval: true })
          : "ok";
      },
    });

    expect(result.errors[0]).toContain("Coder role is unavailable");
    expect(result.attempts.find((attempt) => attempt.role === "coder")?.status).toBe("failed");
  });

  it("uses deterministic test analyzer fallback", async () => {
    const taskBrief = createTaskBrief({
      runId: "run_1",
      projectId: "project_1",
      userMessage: "add tests",
      intent: "write_test",
      risk: "medium",
      mode: "default",
    });

    const result = await runLocalRolePipeline({
      mode: "default",
      taskBrief,
      repoContext,
      settings: DEFAULT_MODEL_SETTINGS,
      roleCaller: async ({ role }) => {
        if (role === "test_analyzer") throw new Error("test analyzer offline");
        if (role === "coder") {
          return JSON.stringify({ summary: "ok", requires_approval: true, actions: [] });
        }
        return "ok";
      },
    });

    expect(result.usedFallbacks.some((item) => item.includes("Test analyzer unavailable"))).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("keeps role artifacts compact without raw chat history", () => {
    const taskBrief = createTaskBrief({
      runId: "run_1",
      projectId: "project_1",
      userMessage: "fix bug",
      intent: "fix_bug",
      risk: "medium",
      mode: "default",
    });

    const compact = compactArtifactForPrompt({ taskBrief, repoContext });
    expect(compact.length).toBeLessThanOrEqual(6000);
    expect(compact).not.toContain("messages");
  });

  it("uses selected coding model for every role when coding capability settings are enforced", async () => {
    const taskBrief = createTaskBrief({
      runId: "run_1",
      projectId: "project_1",
      userMessage: "Create a complete single-file HTML5 Canvas game in index.html",
      intent: "create_feature",
      risk: "medium",
      mode: "quality",
    });
    const seenModels: string[] = [];
    const settings = createCodingModelSettings({
      ...DEFAULT_MODEL_SETTINGS,
      modelName: "qwen2.5-coder:3b",
      roleModelNames: {
        planner: "stale-planner",
        coder: "stale-coder",
        reviewer: "stale-reviewer",
      },
    });

    await runLocalRolePipeline({
      mode: "quality",
      taskBrief,
      repoContext,
      settings,
      roleCaller: async ({ role, modelName }) => {
        seenModels.push(`${role}:${modelName}`);
        if (role === "planner") {
          return JSON.stringify({ summary: "Plan", steps: ["write index.html"], risk: "medium" });
        }
        if (role === "coder") {
          return JSON.stringify({ summary: "ok", requires_approval: true, actions: [] });
        }
        return "ok";
      },
    });

    expect(seenModels.length).toBeGreaterThan(0);
    expect(seenModels.every((entry) => entry.endsWith(":qwen2.5-coder:3b"))).toBe(true);
  });

  it("sends coder role a direct write_file contract for complete coding tasks", async () => {
    const taskBrief = createTaskBrief({
      runId: "run_1",
      projectId: "project_1",
      userMessage: "Create a complete single-file HTML5 Canvas game in index.html",
      intent: "create_feature",
      risk: "medium",
      mode: "default",
    });
    let coderUserPrompt = "";

    await runLocalRolePipeline({
      mode: "default",
      taskBrief,
      repoContext,
      settings: createCodingModelSettings(DEFAULT_MODEL_SETTINGS),
      roleCaller: async ({ role, messages }) => {
        if (role === "planner") {
          return JSON.stringify({ summary: "Plan", steps: ["write index.html"], risk: "medium" });
        }
        if (role === "coder") {
          coderUserPrompt = messages.find((message) => message.role === "user")?.content ?? "";
          return JSON.stringify({ summary: "ok", requires_approval: true, actions: [] });
        }
        return "ok";
      },
    });

    expect(coderUserPrompt).toContain("DIRECT CODING TASK");
    expect(coderUserPrompt).toContain("write_file");
    expect(coderUserPrompt).toContain("contentPreview must contain the full file content");
    expect(coderUserPrompt).toContain("Do not return a starter template");
    expect(coderUserPrompt).toContain("implement real keyboard handlers");
  });
});
