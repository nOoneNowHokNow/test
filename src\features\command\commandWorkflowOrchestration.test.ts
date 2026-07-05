import { describe, expect, it, vi } from "vitest";

import {
  buildAskChatMessages,
  createAutonomousH1ProfilesFromRuntime,
  createAutonomousSchedulerInputFromH1Resources,
  executeApprovedActionAndFinalize,
  persistValidationOutcomeAndRunStatus,
  rejectActionAndFinalize,
  runTerminalFinalizationOnce,
} from "./CommandCenter";
import type { LocalModelSettings, RunAuditEvent, ToolExecutionResult, ValidationResultRecord } from "../../types";

const validationRecord: ValidationResultRecord = {
  id: "validation_1",
  projectId: "project_1",
  runId: "run_1",
  command: "npm test",
  status: "passed",
  summary: "Validation passed",
  importantLines: [],
  createdAt: "2026-07-02T00:00:00.000Z",
};

const auditEvent: RunAuditEvent = {
  id: "audit_1",
  runId: "run_1",
  projectId: "project_1",
  type: "validation_completed",
  message: "Validation passed",
  createdAt: "2026-07-02T00:00:00.000Z",
};

const toolResult: ToolExecutionResult = {
  id: "result_1",
  projectId: "project_1",
  runId: "run_1",
  actionId: "action_1",
  actionType: "write_file",
  status: "success",
  summary: "File written",
  createdAt: "2026-07-02T00:00:01.000Z",
};

describe("command workflow orchestration", () => {
  it("W2-07 builds read-only ask chat without requiring project source context", () => {
    const messages = buildAskChatMessages({
      activeMode: "plan",
      classificationIntent: "ask",
      projectName: "Cluex MVP",
      projectRoot: "C:/Users/ADMIN/Documents/cluex",
      riskHint: "read_only",
      roleSystemPrompt: "Use local-first behavior.",
      selectedContext: "none",
      taskIntent: "ask",
      userCommand: "Reply with one short sentence.",
    });

    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe("system");
    expect(messages[1].content).toContain("[Selected context: none]");
    expect(messages[1].content).toContain("[Bounded source excerpts: none]");
    expect(messages[1].content).toContain("Reply with one short sentence.");
  });

  it("persists validation outcome before audit and run status update", async () => {
    const order: string[] = [];

    await persistValidationOutcomeAndRunStatus({
      auditEvent,
      validationRecord,
      runId: "run_1",
      runPatch: { status: "summarizing", summary: "Validation passed" },
      onPersistValidationResult: async () => {
        order.push("validation");
      },
      onPersistRunAuditEvent: async () => {
        order.push("audit");
      },
      onUpdateAgentRunStatus: async () => {
        order.push("status");
      },
    });

    expect(order).toEqual(["validation", "audit", "status"]);
  });

  it("does not update run status after validation audit persistence fails", async () => {
    const order: string[] = [];

    await expect(
      persistValidationOutcomeAndRunStatus({
        auditEvent,
        validationRecord,
        runId: "run_1",
        runPatch: { status: "summarizing", summary: "Validation passed" },
        onPersistValidationResult: async () => {
          order.push("validation");
        },
        onPersistRunAuditEvent: async () => {
          order.push("audit");
          throw new Error("audit failed");
        },
        onUpdateAgentRunStatus: async () => {
          order.push("status");
        },
      }),
    ).rejects.toThrow("audit failed");

    expect(order).toEqual(["validation", "audit"]);
  });

  it("awaits approved action execution before finalization", async () => {
    const order: string[] = [];

    const result = await executeApprovedActionAndFinalize({
      persistApproval: async () => {
        order.push("approval");
      },
      persistApprovalAudit: async () => {
        order.push("approval-audit");
      },
      updateRunStatus: async () => {
        order.push("status");
      },
      persistApprovedFileChanges: async () => {
        order.push("file-change");
      },
      executeApprovedAction: async () => {
        order.push("execute");
        return toolResult;
      },
      finalizeRun: async (latestResult) => {
        order.push(`finalize:${latestResult?.id}`);
      },
    });

    expect(result).toBe(toolResult);
    expect(order).toEqual(["approval", "approval-audit", "status", "file-change", "execute", "finalize:result_1"]);
  });

  it("does not falsely finalize approved action when execution fails", async () => {
    const order: string[] = [];

    await expect(
      executeApprovedActionAndFinalize({
        persistApproval: async () => {
          order.push("approval");
        },
        persistApprovalAudit: async () => {
          order.push("approval-audit");
        },
        updateRunStatus: async () => {
          order.push("status");
        },
        persistApprovedFileChanges: async () => {
          order.push("file-change");
        },
        executeApprovedAction: async () => {
          order.push("execute");
          throw new Error("write failed");
        },
        finalizeRun: async () => {
          order.push("finalize");
        },
      }),
    ).rejects.toThrow("write failed");

    expect(order).toEqual(["approval", "approval-audit", "status", "file-change", "execute"]);
  });

  it("awaits rejected action persistence before finalization", async () => {
    const order: string[] = [];

    await rejectActionAndFinalize({
      persistRejection: async () => {
        order.push("rejection");
      },
      persistRejectionAudit: async () => {
        order.push("rejection-audit");
      },
      persistRejectedFileChanges: async () => {
        order.push("file-change");
      },
      finalizeRun: async () => {
        order.push("finalize");
      },
    });

    expect(order).toEqual(["rejection", "rejection-audit", "file-change", "finalize"]);
  });

  it("runs concurrent terminal finalization once for the same run", async () => {
    const finalizedRunIds = new Set<string>();
    const finalizingRunIds = new Map<string, Promise<boolean>>();
    const finalize = vi.fn(async () => undefined);

    const [left, right] = await Promise.all([
      runTerminalFinalizationOnce({ finalizedRunIds, finalizingRunIds, runId: "run_1", finalize }),
      runTerminalFinalizationOnce({ finalizedRunIds, finalizingRunIds, runId: "run_1", finalize }),
    ]);

    expect(left).toBe(true);
    expect(right).toBe(true);
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalizedRunIds.has("run_1")).toBe(true);
  });

  it("builds autonomous scheduler input from the current H1 resource sampler", async () => {
    const sampleResources = vi.fn(async () => ({
      availableMemoryMb: 6144,
      capturedAt: "2026-07-04T00:00:00.000Z",
      source: "tauri-native" as const,
      totalMemoryMb: 16384,
    }));

    const result = await createAutonomousSchedulerInputFromH1Resources({
      nowIso: "2026-07-04T00:01:00.000Z",
      sampleResources,
    });

    expect(sampleResources).toHaveBeenCalledTimes(1);
    expect(result.scheduler).toEqual({
      availableMemoryMb: 6144,
      nowIso: "2026-07-04T00:01:00.000Z",
    });
    expect(result.resources.source).toBe("tauri-native");
  });

  it("hydrates autonomous H1 profiles from installed Ollama metadata instead of fallback memory estimates", async () => {
    const settings: LocalModelSettings = {
      accessProfileId: "approve_for_me",
      allowExternalEndpoint: false,
      contextSize: 4096,
      endpointUrl: "http://127.0.0.1:11434",
      maxOutputTokens: 1024,
      modelName: "qwen2.5:1.5b",
      qualityPipelineEnabled: true,
      roleModelNames: {
        coder: "qwen2.5:1.5b",
        planner: "qwen2.5:1.5b",
        reviewer: "qwen2.5:1.5b",
        router: "qwen2.5:1.5b",
        summary: "qwen2.5:1.5b",
        test_analyzer: "qwen2.5:1.5b",
      },
      runtime: "ollama",
      temperature: 0.1,
    };

    const result = await createAutonomousH1ProfilesFromRuntime({
      settings,
      sampleResources: async () => ({
        availableMemoryMb: 2300,
        capturedAt: "2026-07-05T00:00:00.000Z",
        source: "tauri-native",
        totalMemoryMb: 16384,
      }),
      listModels: async () => [
        {
          details: {
            family: "qwen2",
            format: "gguf",
            parameterSize: "3.1B",
            quantizationLevel: "Q4_K_M",
          },
          digest: "digest_same",
          id: "qwen2.5:1.5b",
          name: "qwen2.5:1.5b",
          sizeBytes: 1_929_912_626,
        },
      ],
    });

    expect(result.h1ProfilesByModelId["qwen2.5:1.5b"]?.capability.chat).toBe("supported");
    expect(result.h1ProfilesByModelId["qwen2.5:1.5b"]?.resourceState).toBe("model_recommended");
    expect(result.h1ProfilesByModelId["qwen2.5:1.5b"]?.sizeBytes).toBe(1_929_912_626);
  });
});
