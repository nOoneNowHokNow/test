import { beforeEach, describe, expect, it, vi } from "vitest";

import { executeDurableCommand } from "./commandExecution";
import { executeCommandFromUi } from "./commandUiController";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import { runProjectCommand } from "./tauriBackend";
import type { AgentRunRecord, ProjectBrainState, RunAuditEvent, ToolActionProposal, ToolExecutionResult } from "./types";

vi.mock("./tauriBackend", async () => {
  const actual = await vi.importActual<typeof import("./tauriBackend")>("./tauriBackend");
  return {
    ...actual,
    runProjectCommand: vi.fn(),
  };
});

const project = {
  id: "project_1",
  name: "Project",
  description: "",
  rootPath: "C:\\workspace",
  status: "planning" as const,
  createdAt: "2026-06-30T00:00:00.000Z",
  updatedAt: "2026-06-30T00:00:00.000Z",
};

const baseAction: ToolActionProposal = {
  id: "tool_1",
  projectId: project.id,
  type: "run_command",
  title: "Run tests",
  command: "npm test",
  executable: "npm",
  argv: ["test"],
  cwd: project.rootPath,
  status: "approved",
  executionStatus: "approved",
  reason: "Validate",
  validationMessage: "Approved",
  createdAt: "2026-06-30T00:00:00.000Z",
};

describe("executeCommandFromUi", () => {
  beforeEach(() => {
    vi.mocked(runProjectCommand).mockReset();
  });

  it("manual UI command entry uses the shared lifecycle once without independent persistence", async () => {
    const { repository, state, counts } = createUiRepository();
    installNativeSuccess(state);
    const executeCommand = vi.fn(executeDurableCommand);
    const committedStates: ProjectBrainState[] = [];

    const result = await executeCommandFromUi({
      action: baseAction,
      brain: { ...emptyBrain(), projects: [project] },
      createRepository: () => repository,
      executeCommand,
      onAuthoritativeStateLoaded: (loaded) => committedStates.push(loaded),
      storageMode: { mode: "sqlite", updatedAt: "2026-06-30T00:00:00.000Z" },
      timeoutMs: 60_000,
    });

    expect(result.status).toBe("completed");
    expect(result.source).toBe("manual");
    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(runProjectCommand).toHaveBeenCalledTimes(1);
    expect(counts.proposalWrites).toBe(1);
    expect(state.runAuditEvents.filter((event) => event.id.endsWith("_proposal_created"))).toHaveLength(1);
    expect(counts.resultWrites).toBe(0);
    expect(committedStates).toHaveLength(1);
    expect(committedStates[0].toolResults).toHaveLength(1);
  });

  it("approved model UI command entry preserves provenance and uses the shared lifecycle once", async () => {
    const { repository, state, counts } = createUiRepository();
    installNativeSuccess(state);
    const executeCommand = vi.fn(executeDurableCommand);
    const modelAction: ToolActionProposal = {
      ...baseAction,
      id: "tool_model",
      runId: "model_run_1",
      grounding: ["src/App.tsx"],
      riskReasons: ["model-proposed"],
    };

    const result = await executeCommandFromUi({
      action: modelAction,
      brain: { ...emptyBrain(), projects: [project] },
      createRepository: () => repository,
      executeCommand,
      storageMode: { mode: "sqlite", updatedAt: "2026-06-30T00:00:00.000Z" },
      timeoutMs: 60_000,
    });

    expect(result.status).toBe("completed");
    expect(result.source).toBe("model");
    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(runProjectCommand).toHaveBeenCalledTimes(1);
    expect(counts.proposalWrites).toBe(1);
    expect(state.runAuditEvents.filter((event) => event.id.endsWith("_proposal_created"))).toHaveLength(1);
    expect(state.toolActions[0]).toMatchObject({
      grounding: ["src/App.tsx"],
      riskReasons: ["model-proposed"],
      runId: "model_run_1",
    });
  });

  it("pending or rejected model UI command entries do not execute", async () => {
    for (const status of ["pending", "rejected"] as const) {
      const { repository, counts } = createUiRepository();
      const executeCommand = vi.fn(executeDurableCommand);
      const result = await executeCommandFromUi({
        action: {
          ...baseAction,
          id: `tool_${status}`,
          runId: `model_run_${status}`,
          status,
          executionStatus: status === "pending" ? "pending_approval" : "rejected",
        },
        brain: { ...emptyBrain(), projects: [project] },
        createRepository: () => repository,
        executeCommand,
        storageMode: { mode: "sqlite", updatedAt: "2026-06-30T00:00:00.000Z" },
        timeoutMs: 60_000,
      });

      expect(result.execution?.runOutcome).toBe("rejected");
      expect(runProjectCommand).not.toHaveBeenCalled();
      expect(counts.proposalWrites).toBe(0);
      expect(counts.resultWrites).toBe(0);
      vi.mocked(runProjectCommand).mockClear();
    }
  });

  it("UI controller surfaces pre-claim persistence errors without fabricating terminal results", async () => {
    const { repository, counts } = createUiRepository({ failProposalWrite: true });

    await expect(
      executeCommandFromUi({
        action: baseAction,
        brain: { ...emptyBrain(), projects: [project] },
        createRepository: () => repository,
        storageMode: { mode: "sqlite", updatedAt: "2026-06-30T00:00:00.000Z" },
        timeoutMs: 60_000,
      }),
    ).rejects.toThrow("proposal write failed");

    expect(runProjectCommand).not.toHaveBeenCalled();
    expect(counts.resultWrites).toBe(0);
  });

  it("UI controller reloads durable terminal state after native lifecycle errors", async () => {
    const { repository, state, counts } = createUiRepository();
    vi.mocked(runProjectCommand).mockImplementation(async (request) => {
      const result: ToolExecutionResult = {
        id: "result_after_claim",
        projectId: request.projectId,
        runId: request.runId,
        proposalId: request.proposalId,
        actionId: request.proposalId,
        actionType: "run_command",
        status: "error",
        summary: "Command failed after claim",
        terminationReason: "process_exit",
        createdAt: "2026-06-30T00:00:01.000Z",
      };
      state.toolActions = state.toolActions.map((candidate) =>
        candidate.id === request.proposalId
          ? { ...candidate, executionStatus: "failed", lastExecutionResultId: result.id }
          : candidate,
      );
      state.toolResults = [result];
      throw {
        code: "proposal_terminal",
        message: "Proposal is already terminal.",
        proposalId: request.proposalId,
        retryable: false,
      };
    });

    const result = await executeCommandFromUi({
      action: baseAction,
      brain: { ...emptyBrain(), projects: [project] },
      createRepository: () => repository,
      storageMode: { mode: "sqlite", updatedAt: "2026-06-30T00:00:00.000Z" },
      timeoutMs: 60_000,
    });

    expect(result.execution?.alreadyTerminal).toBe(true);
    expect(result.execution?.toolResult?.id).toBe("result_after_claim");
    expect(result.execution?.runOutcome).toBe("failed");
    expect(counts.resultWrites).toBe(0);
    expect(state.toolResults).toHaveLength(1);
  });

  it("UI controller reports durable-state consistency errors without replacement results", async () => {
    const { repository, state, counts } = createUiRepository();
    vi.mocked(runProjectCommand).mockResolvedValue({
      proposalId: baseAction.id,
      executionResultId: "missing_result",
      cwd: project.rootPath,
      command: "npm test",
      executable: "npm",
      argv: ["test"],
      exitCode: 0,
      durationMs: 1,
      timedOut: false,
      stdout: "ok",
      stderr: "",
      commandPolicy: {
        kind: "validation",
        risk: "low",
        allowedInApproveForMe: true,
        requiresExplicitApproval: false,
        blockedByDefault: false,
        reasons: [],
      },
      outputTruncated: false,
      maxOutputBytes: 64_000,
      observedCwd: project.rootPath,
      terminationReason: "process_exit",
    });

    const result = await executeCommandFromUi({
      action: baseAction,
      brain: { ...emptyBrain(), projects: [project] },
      createRepository: () => repository,
      storageMode: { mode: "sqlite", updatedAt: "2026-06-30T00:00:00.000Z" },
      timeoutMs: 60_000,
    });

    expect(result.execution?.runOutcome).toBe("error");
    expect(result.execution?.toolResult).toBeUndefined();
    expect(result.presentation?.state).toBe("error");
    expect(counts.resultWrites).toBe(0);
    expect(state.toolResults).toHaveLength(0);
  });
});

function installNativeSuccess(state: ProjectBrainState): void {
  vi.mocked(runProjectCommand).mockImplementation(async (request) => {
    const result: ToolExecutionResult = {
      id: "result_success",
      projectId: request.projectId,
      runId: request.runId,
      proposalId: request.proposalId,
      actionId: request.proposalId,
      actionType: "run_command",
      status: "success",
      summary: "Command succeeded",
      terminationReason: "process_exit",
      createdAt: "2026-06-30T00:00:01.000Z",
    };
    state.toolActions = state.toolActions.map((candidate) =>
      candidate.id === request.proposalId
        ? {
            ...candidate,
            executionStatus: "succeeded",
            lastExecutionResultId: result.id,
            finishedAt: result.createdAt,
            updatedAt: result.createdAt,
          }
        : candidate,
    );
    state.toolResults = [result];
    return {
      proposalId: request.proposalId,
      executionResultId: result.id,
      cwd: request.cwd,
      command: request.executable,
      executable: request.executable,
      argv: request.argv,
      exitCode: 0,
      durationMs: 1,
      timedOut: false,
      stdout: "ok",
      stderr: "",
      commandPolicy: {
        kind: "validation",
        risk: "low",
        allowedInApproveForMe: true,
        requiresExplicitApproval: false,
        blockedByDefault: false,
        reasons: [],
      },
      outputTruncated: false,
      maxOutputBytes: 64_000,
      observedCwd: request.cwd,
      terminationReason: "process_exit",
    };
  });
}

function emptyBrain(): ProjectBrainState {
  return {
    projects: [],
    conversations: [],
    messages: [],
    tasks: [],
    activityEvents: [],
    toolActions: [],
    toolResults: [],
    agentLoopRuns: [],
    agentRuns: [],
    runAuditEvents: [],
    fileChangeProposals: [],
    validationResults: [],
    modelArtifacts: [],
    automationDefinitions: [],
    agentJobs: [],
    roleEvaluations: [],
  };
}

function createUiRepository(options: { failProposalWrite?: boolean } = {}): {
  counts: { proposalWrites: number; resultWrites: number };
  repository: ProjectBrainRepository;
  state: ProjectBrainState;
} {
  const state: ProjectBrainState = { ...emptyBrain(), projects: [project] };
  const counts = { proposalWrites: 0, resultWrites: 0 };
  const repository = {
    updateToolActionProposal: vi.fn(async (proposal: ToolActionProposal) => {
      if (options.failProposalWrite) throw new Error("proposal write failed");
      counts.proposalWrites += 1;
      state.toolActions = state.toolActions.some((candidate) => candidate.id === proposal.id)
        ? state.toolActions.map((candidate) => (candidate.id === proposal.id ? proposal : candidate))
        : [proposal, ...state.toolActions];
    }),
    saveToolExecutionResult: vi.fn(async (result: ToolExecutionResult) => {
      counts.resultWrites += 1;
      state.toolResults = [result, ...state.toolResults];
    }),
    getAgentRun: vi.fn(async (runId: string) => state.agentRuns.find((run) => run.id === runId) ?? null),
    saveAgentRun: vi.fn(async (run: AgentRunRecord) => {
      state.agentRuns = state.agentRuns.some((candidate) => candidate.id === run.id)
        ? state.agentRuns.map((candidate) => (candidate.id === run.id ? run : candidate))
        : [run, ...state.agentRuns];
    }),
    updateAgentRunStatus: vi.fn(async (runId: string, patch: Partial<AgentRunRecord>) => {
      state.agentRuns = state.agentRuns.map((run) => (run.id === runId ? { ...run, ...patch } : run));
    }),
    saveRunAuditEvent: vi.fn(async (event: RunAuditEvent) => {
      state.runAuditEvents = [event, ...state.runAuditEvents];
    }),
    loadWorkspace: vi.fn(async () => state),
  } as unknown as ProjectBrainRepository;
  return { counts, repository, state };
}
