import { describe, expect, it, vi } from "vitest";
import type { ProjectBrainRepository } from "../storage/projectBrainTypes";
import type {
  AgentRunRecord,
  ProjectBrainState,
  ProjectRecord,
  ToolActionProposal,
  ToolExecutionResult,
} from "../types";
import {
  approveAutonomousRun,
  createApprovalGrant,
  createAutonomousAgentRunRecord,
  type AutonomousRunPayload,
} from "./autonomousTaskController";
import { runNextAutonomousProductionLeaf } from "./autonomousProductionController";
import type { AutonomousRoleExecutionResult } from "./autonomousProductionController";

const now = "2026-07-04T00:00:00.000Z";

const project: ProjectRecord = {
  id: "project_1",
  name: "Bench",
  description: "",
  rootPath: "C:/bench/project",
  status: "coding",
  createdAt: now,
  updatedAt: now,
};

function createApprovedRun(): AgentRunRecord {
  const run = createAutonomousAgentRunRecord({
    runId: "run_autonomous_1",
    project,
    instruction: "Create a small app, write index.html, and run npm test",
    settings: {
      runtime: "ollama",
      endpointUrl: "http://127.0.0.1:11434",
      modelName: "qwen2.5-coder:3b",
      roleModelNames: {
        coder: "qwen2.5-coder:3b",
        planner: "qwen2.5:3b",
        reviewer: "qwen2.5:3b",
        summary: "qwen2.5:1.5b",
      },
      accessProfileId: "ask_for_approval",
      allowExternalEndpoint: false,
      contextSize: 8192,
      maxOutputTokens: 2048,
      temperature: 0.2,
    },
    nowIso: now,
  });
  const payload = approveAutonomousRun(
    run.payload as unknown as AutonomousRunPayload,
    createApprovalGrant({
      id: "grant_1",
      accessProfileId: "ask_for_approval",
      allowedCommands: ["npm test"],
      allowedPaths: ["index.html", "src"],
      approvedAt: now,
      evidence: "test approval",
      permittedOperations: ["write_file", "run_command"],
      projectRoot: project.rootPath,
    }),
    "2026-07-04T00:01:00.000Z",
  );
  return {
    ...run,
    status: "queued",
    payload: payload as unknown as Record<string, unknown>,
    updatedAt: payload.updatedAt,
  };
}

function createRepository(run: AgentRunRecord): ProjectBrainRepository {
  const state: ProjectBrainState = {
    projects: [project],
    conversations: [],
    messages: [],
    tasks: [],
    activityEvents: [],
    toolActions: [],
    toolResults: [],
    agentLoopRuns: [],
    agentRuns: [run],
    runAuditEvents: [],
    fileChangeProposals: [],
    validationResults: [],
    modelArtifacts: [],
    automationDefinitions: [],
    agentJobs: [],
    roleEvaluations: [],
  };
  return {
    loadWorkspace: vi.fn(async () => state),
    recoverWorkspaceOnStartup: vi.fn(async () => state),
    saveWorkspace: vi.fn(async (next: ProjectBrainState) => {
      state.agentRuns = next.agentRuns;
    }),
    saveProject: vi.fn(),
    saveToolActionProposal: vi.fn(async (action: ToolActionProposal) => {
      state.toolActions = [action, ...state.toolActions.filter((item) => item.id !== action.id)];
    }),
    updateToolActionProposal: vi.fn(async (action: ToolActionProposal) => {
      state.toolActions = [action, ...state.toolActions.filter((item) => item.id !== action.id)];
    }),
    saveToolExecutionResult: vi.fn(async (result: ToolExecutionResult) => {
      state.toolResults = [result, ...state.toolResults.filter((item) => item.id !== result.id)];
    }),
    saveAgentRun: vi.fn(async (next: AgentRunRecord) => {
      state.agentRuns = [next, ...state.agentRuns.filter((item) => item.id !== next.id)];
    }),
    updateAgentRunStatus: vi.fn(),
    saveRunAuditEvent: vi.fn(),
    markRunInterrupted: vi.fn(),
    finalizeRun: vi.fn(),
    saveFileChangeProposal: vi.fn(),
    saveValidationResult: vi.fn(),
    saveValidationPlan: vi.fn(),
    saveValidationPlanCommand: vi.fn(),
    loadValidationPlan: vi.fn(async () => null),
    loadActiveValidationPlanByRun: vi.fn(async () => null),
    loadValidationPlanCommands: vi.fn(async () => []),
    saveModelArtifact: vi.fn(),
    saveConversationEntry: vi.fn(),
    listProjects: vi.fn(async () => state.projects),
    listProjectRuns: vi.fn(async () => state.agentRuns),
    getAgentRun: vi.fn(async (runId: string) => state.agentRuns.find((item) => item.id === runId) ?? null),
    exportProjectBrainBackup: vi.fn(),
    saveRun: vi.fn(async (next: AgentRunRecord) => {
      state.agentRuns = [next, ...state.agentRuns.filter((item) => item.id !== next.id)];
    }),
    saveRunEvent: vi.fn(),
    saveFileChange: vi.fn(),
    listRuns: vi.fn(async () => state.agentRuns),
    getRun: vi.fn(async (runId: string) => state.agentRuns.find((item) => item.id === runId) ?? null),
    exportBackup: vi.fn(),
  } as unknown as ProjectBrainRepository;
}

describe("autonomous production controller", () => {
  it("claims one leaf, calls exact role model, uses file and command authorities, reviews evidence, and checkpoints", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    const fileAuthority = vi.fn(async (action: ToolActionProposal): Promise<ToolExecutionResult> => ({
      actionId: action.id,
      actionType: "write_file",
      contentIdentityMatched: true,
      createdAt: "2026-07-04T00:02:00.000Z",
      id: `result_${action.id}`,
      path: action.path,
      projectId: project.id,
      proposalContentHash: "fnv1a_input",
      proposalId: action.id,
      runId: action.runId,
      status: "success",
      summary: "file written",
      writtenContentHash: "fnv1a_written",
    }));
    const commandAuthority = vi.fn(async (action: ToolActionProposal) => ({
      action,
      runOutcome: "succeeded" as const,
      toolResult: {
        actionId: action.id,
        actionType: "run_command" as const,
        createdAt: "2026-07-04T00:03:00.000Z",
        cwd: action.cwd,
        exitCode: 0,
        id: `result_${action.id}`,
        projectId: project.id,
        proposalId: action.id,
        runId: action.runId,
        status: "success" as const,
        stdout: "ok",
        summary: "npm test passed",
      },
    }));
    const reviewer = vi.fn(async () => ({
      decision: "pass" as const,
      evidenceIds: ["result_validation"],
      id: "review_pass",
      modelRequestId: "review_request_1",
      summary: "reviewer passed actual evidence",
    }));

    const result = await runNextAutonomousProductionLeaf({
      commandAuthority,
      fileAuthority,
      project,
      repository,
      reviewer,
      roleCaller: vi.fn(async (request) => ({
        durationMs: 25,
        output: JSON.stringify({
          summary: "write and validate",
          requires_approval: true,
          actions: [
            {
              action: "write_file",
              path: "index.html",
              contentPreview: "<!doctype html><html><body>ok</body></html>",
              reason: "create file",
            },
            {
              action: "run_command",
              cwd: project.rootPath,
              command: "npm test",
              reason: "validate",
            },
          ],
        }),
        requestId: `request_${request.profile.modelId}`,
        terminalState: "completed" as const,
      })),
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });

    expect(fileAuthority).toHaveBeenCalledTimes(1);
    expect(commandAuthority).toHaveBeenCalledTimes(1);
    expect(reviewer).toHaveBeenCalledTimes(1);
    expect(result.payload.taskGraph.some((task) => task.status === "succeeded")).toBe(true);
    const checkpoint = result.payload.checkpoints[result.payload.checkpoints.length - 1];
    expect(checkpoint.operationEvidence?.map((item) => item.actionType)).toEqual(["write_file", "run_command"]);
    expect(checkpoint.reviewerResultId).toBe("review_pass");
  });

  it("does not let reviewer pass when mandatory validation evidence is missing", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    const result = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(),
      fileAuthority: vi.fn(async (action: ToolActionProposal): Promise<ToolExecutionResult> => ({
        actionId: action.id,
        actionType: "write_file",
        createdAt: "2026-07-04T00:02:00.000Z",
        id: `result_${action.id}`,
        projectId: project.id,
        proposalId: action.id,
        runId: action.runId,
        status: "success",
        summary: "file written",
        writtenContentHash: "fnv1a_written",
      })),
      project,
      repository,
      reviewer: vi.fn(async () => ({
        decision: "pass" as const,
        evidenceIds: [],
        id: "review_should_not_matter",
        summary: "would pass",
      })),
      roleCaller: vi.fn(async () => ({
        durationMs: 25,
        output: JSON.stringify({
          summary: "write only",
          requires_approval: true,
          actions: [
            {
              action: "write_file",
              path: "index.html",
              contentPreview: "<!doctype html><html><body>ok</body></html>",
              reason: "create file",
            },
          ],
        }),
        requestId: "request_1",
        terminalState: "completed" as const,
      })),
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });

    expect(result.status).toBe("repair_required");
    expect(result.payload.taskGraph.some((task) => task.status === "ready" && task.evidenceSummary)).toBe(true);
    expect(result.payload.checkpoints[result.payload.checkpoints.length - 1]?.summary).toMatch(/validation evidence/i);
  });

  it("blocks and releases the model job when a role caller never settles", async () => {
    vi.useFakeTimers();
    try {
      const run = createApprovedRun();
      const payload = run.payload as unknown as AutonomousRunPayload;
      run.payload = {
        ...payload,
        roleProfiles: payload.roleProfiles.map((profile) =>
          profile.roleId === "planner" ? { ...profile, totalTimeoutMs: 600_000 } : profile,
        ),
      } as unknown as Record<string, unknown>;
      const repository = createRepository(run);
      const resultPromise = runNextAutonomousProductionLeaf({
        commandAuthority: vi.fn(),
        fileAuthority: vi.fn(),
        project,
        repository,
        roleCaller: vi.fn(async (): Promise<AutonomousRoleExecutionResult> => new Promise(() => undefined)),
        runId: run.id,
        scheduler: {
          availableMemoryMb: 12_000,
          nowIso: "2026-07-04T00:04:00.000Z",
        },
      });

      await vi.advanceTimersByTimeAsync(181_000);
      const result = await resultPromise;

      expect(result.status).toBe("blocked");
      expect(result.payload.status).toBe("blocked");
      expect(result.payload.activeModelJobCount).toBe(0);
      expect(result.payload.taskGraph.some((task) => task.status === "running")).toBe(false);
      expect(result.payload.modelCallLedger.map((entry) => entry.status)).not.toContain("scheduled");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not schedule a new leaf while the durable run is paused", async () => {
    const run = createApprovedRun();
    const payload = run.payload as unknown as AutonomousRunPayload;
    const repository = createRepository({
      ...run,
      payload: { ...payload, status: "paused" } as unknown as Record<string, unknown>,
      status: "paused",
    });
    const roleCaller = vi.fn();

    const result = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(),
      fileAuthority: vi.fn(),
      project,
      repository,
      roleCaller,
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });

    expect(result.status).toBe("idle");
    expect(roleCaller).not.toHaveBeenCalled();
    expect(result.payload.readyQueue).toEqual([]);
  });

  it("persists a blocked checkpoint when H1 memory policy prevents scheduling", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    const roleCaller = vi.fn();

    const result = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(),
      fileAuthority: vi.fn(),
      project,
      repository,
      roleCaller,
      runId: run.id,
      scheduler: {
        availableMemoryMb: 1,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });

    expect(result.status).toBe("blocked");
    expect(result.payload.status).toBe("blocked");
    expect(result.payload.blocker).toMatch(/needs about|memory/i);
    expect(roleCaller).not.toHaveBeenCalled();
    expect(result.payload.activeModelJobCount).toBe(0);
    expect(result.payload.checkpoints[result.payload.checkpoints.length - 1]).toMatchObject({
      type: "blocked",
      summary: result.payload.blocker,
    });

    const durableRun = await repository.getAgentRun(run.id);
    const durablePayload = durableRun?.payload as unknown as AutonomousRunPayload;
    expect(durableRun?.status).toBe("blocked");
    expect(durablePayload.checkpoints[durablePayload.checkpoints.length - 1]?.type).toBe("blocked");
  });

  it("blocks dependent leaves when a dependency failed", async () => {
    const run = createApprovedRun();
    const payload = run.payload as unknown as AutonomousRunPayload;
    const leaves = payload.taskGraph.filter((task) => task.type === "leaf");
    const failedParentId = leaves[0]?.id ?? "";
    const dependentId = leaves[1]?.id ?? "";
    const repository = createRepository({
      ...run,
      payload: {
        ...payload,
        taskGraph: payload.taskGraph.map((task) =>
          task.id === failedParentId
            ? { ...task, status: "failed" as const }
            : task.id === dependentId
              ? { ...task, dependsOn: [failedParentId], status: "queued" as const }
              : task,
        ),
      } as unknown as Record<string, unknown>,
    });

    const result = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(),
      fileAuthority: vi.fn(),
      project,
      repository,
      roleCaller: vi.fn(),
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });

    expect(result.payload.taskGraph.find((task) => task.id === dependentId)?.status).toBe("blocked");
  });

  it("does not succeed when a file operation lacks observed output hash", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    const result = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(async (action: ToolActionProposal) => ({
        action,
        runOutcome: "succeeded" as const,
        toolResult: {
          actionId: action.id,
          actionType: "run_command" as const,
          createdAt: "2026-07-04T00:03:00.000Z",
          exitCode: 0,
          id: `result_${action.id}`,
          projectId: project.id,
          proposalId: action.id,
          runId: action.runId,
          status: "success" as const,
          summary: "npm test passed",
        },
      })),
      fileAuthority: vi.fn(async (action: ToolActionProposal): Promise<ToolExecutionResult> => ({
        actionId: action.id,
        actionType: "write_file",
        createdAt: "2026-07-04T00:02:00.000Z",
        id: `result_${action.id}`,
        projectId: project.id,
        proposalId: action.id,
        runId: action.runId,
        status: "success",
        summary: "file write claimed success without observed hash",
      })),
      project,
      repository,
      reviewer: vi.fn(async () => ({
        decision: "pass" as const,
        evidenceIds: ["result_validation"],
        id: "review_pass",
        summary: "would pass",
      })),
      roleCaller: vi.fn(async () => ({
        durationMs: 25,
        output: JSON.stringify({
          summary: "write and validate",
          requires_approval: true,
          actions: [
            {
              action: "write_file",
              path: "index.html",
              contentPreview: "<!doctype html><html><body>ok</body></html>",
              reason: "create file",
            },
            {
              action: "run_command",
              cwd: project.rootPath,
              command: "npm test",
              reason: "validate",
            },
          ],
        }),
        requestId: "request_1",
        terminalState: "completed" as const,
      })),
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });

    expect(result.status).toBe("repair_required");
    expect(result.payload.taskGraph.some((task) => task.status === "succeeded")).toBe(false);
  });

  it("does not durably succeed a leaf when checkpoint persistence fails", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    let saveCount = 0;
    const originalSave = repository.saveAgentRun.bind(repository);
    repository.saveAgentRun = vi.fn(async (next: AgentRunRecord) => {
      saveCount += 1;
      if (saveCount > 1) {
        throw new Error("checkpoint persistence failed");
      }
      await originalSave(next);
    });

    await expect(
      runNextAutonomousProductionLeaf({
        commandAuthority: vi.fn(async (action: ToolActionProposal) => ({
          action,
          runOutcome: "succeeded" as const,
          toolResult: {
            actionId: action.id,
            actionType: "run_command" as const,
            createdAt: "2026-07-04T00:03:00.000Z",
            exitCode: 0,
            id: `result_${action.id}`,
            projectId: project.id,
            proposalId: action.id,
            runId: action.runId,
            status: "success" as const,
            summary: "npm test passed",
          },
        })),
        fileAuthority: vi.fn(async (action: ToolActionProposal): Promise<ToolExecutionResult> => ({
          actionId: action.id,
          actionType: "write_file",
          contentIdentityMatched: true,
          createdAt: "2026-07-04T00:02:00.000Z",
          id: `result_${action.id}`,
          projectId: project.id,
          proposalContentHash: "fnv1a_input",
          proposalId: action.id,
          runId: action.runId,
          status: "success",
          summary: "file written",
          writtenContentHash: "fnv1a_written",
        })),
        project,
        repository,
        reviewer: vi.fn(async () => ({
          decision: "pass" as const,
          evidenceIds: ["result_validation"],
          id: "review_pass",
          summary: "pass",
        })),
        roleCaller: vi.fn(async () => ({
          durationMs: 25,
          output: JSON.stringify({
            summary: "write and validate",
            requires_approval: true,
            actions: [
              {
                action: "write_file",
                path: "index.html",
                contentPreview: "<!doctype html><html><body>ok</body></html>",
                reason: "create file",
              },
              {
                action: "run_command",
                cwd: project.rootPath,
                command: "npm test",
                reason: "validate",
              },
            ],
          }),
          requestId: "request_1",
          terminalState: "completed" as const,
        })),
        runId: run.id,
        scheduler: {
          availableMemoryMb: 12_000,
          nowIso: "2026-07-04T00:04:00.000Z",
        },
      }),
    ).rejects.toThrow("checkpoint persistence failed");

    const durableRun = await repository.getAgentRun(run.id);
    expect((durableRun?.payload as unknown as AutonomousRunPayload).taskGraph.some((task) => task.status === "succeeded")).toBe(false);
  });

  it("queues one repair attempt and then fails closed when repair still fails", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    const roleCaller = vi.fn(async () => ({
      durationMs: 25,
      output: JSON.stringify({
        summary: "write only",
        requires_approval: true,
        actions: [
          {
            action: "write_file",
            path: "index.html",
            contentPreview: "<!doctype html><html><body>ok</body></html>",
            reason: "create file",
          },
        ],
      }),
      requestId: "request_1",
      terminalState: "completed" as const,
    }));

    const first = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(),
      fileAuthority: vi.fn(async (action: ToolActionProposal): Promise<ToolExecutionResult> => ({
        actionId: action.id,
        actionType: "write_file",
        createdAt: "2026-07-04T00:02:00.000Z",
        id: `result_${action.id}`,
        projectId: project.id,
        proposalId: action.id,
        runId: action.runId,
        status: "success",
        summary: "file written",
        writtenContentHash: "fnv1a_written",
      })),
      project,
      repository,
      roleCaller,
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:04:00.000Z",
      },
    });
    expect(first.payload.taskGraph.some((task) => task.status === "ready" && task.attempt === 1)).toBe(true);

    const second = await runNextAutonomousProductionLeaf({
      commandAuthority: vi.fn(),
      fileAuthority: vi.fn(async (action: ToolActionProposal): Promise<ToolExecutionResult> => ({
        actionId: action.id,
        actionType: "write_file",
        createdAt: "2026-07-04T00:05:00.000Z",
        id: `result_repair_${action.id}`,
        projectId: project.id,
        proposalId: action.id,
        runId: action.runId,
        status: "success",
        summary: "file written",
        writtenContentHash: "fnv1a_written_repair",
      })),
      project,
      repository,
      roleCaller,
      runId: run.id,
      scheduler: {
        availableMemoryMb: 12_000,
        nowIso: "2026-07-04T00:06:00.000Z",
      },
    });

    expect(second.status).toBe("repair_required");
    expect(second.payload.status).toBe("blocked");
    expect(second.payload.taskGraph.some((task) => task.status === "failed" && task.attempt === 2)).toBe(true);
  });

  it("rejects scope expansion before calling file authority", async () => {
    const run = createApprovedRun();
    const repository = createRepository(run);
    const fileAuthority = vi.fn();

    await expect(
      runNextAutonomousProductionLeaf({
        commandAuthority: vi.fn(),
        fileAuthority,
        project,
        repository,
        roleCaller: vi.fn(async () => ({
          durationMs: 25,
          output: JSON.stringify({
            summary: "write outside scope",
            requires_approval: true,
            actions: [
              {
                action: "write_file",
                path: "secret.txt",
                contentPreview: "no",
                reason: "outside approved path",
              },
            ],
          }),
          requestId: "request_1",
          terminalState: "completed" as const,
        })),
        runId: run.id,
        scheduler: {
          availableMemoryMb: 12_000,
          nowIso: "2026-07-04T00:04:00.000Z",
        },
      }),
    ).rejects.toThrow(/outside the approved project paths/i);

    expect(fileAuthority).not.toHaveBeenCalled();
  });
});
