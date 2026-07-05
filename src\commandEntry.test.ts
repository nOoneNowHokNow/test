import { beforeEach, describe, expect, it, vi } from "vitest";

import { runApprovedModelCommandEntry, runManualCommandEntry } from "./commandEntry";
import { runProjectCommand } from "./tauriBackend";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import type { AgentRunRecord, ProjectBrainState, RunAuditEvent, ToolActionProposal, ToolExecutionResult } from "./types";

vi.mock("./tauriBackend", async () => {
  const actual = await vi.importActual<typeof import("./tauriBackend")>("./tauriBackend");
  return {
    ...actual,
    runProjectCommand: vi.fn(),
  };
});

const now = "2026-06-29T00:00:00.000Z";

function commandAction(overrides?: Partial<ToolActionProposal>): ToolActionProposal {
  return {
    id: "action_1",
    projectId: "project_1",
    runId: "run_1",
    type: "run_command",
    title: "Run tests",
    command: "npm test",
    executable: "npm",
    argv: ["test"],
    cwd: "C:\\workspace",
    actionId: "action_1",
    reason: "validate",
    status: "approved",
    validationMessage: "Ready",
    executionStatus: "approved",
    createdAt: now,
    ...overrides,
  };
}

describe("command entry adapters", () => {
  beforeEach(() => {
    vi.mocked(runProjectCommand).mockReset();
  });

  it("blocks manual command entry outside SQLite authority before creating a repository", async () => {
    const createRepository = vi.fn();
    const executeCommand = vi.fn();

    await expect(
      runManualCommandEntry({
        action: commandAction(),
        createRepository,
        executeCommand,
        projectRoot: "C:\\workspace",
        storageMode: { mode: "localStorage", updatedAt: now },
      }),
    ).rejects.toThrow(/requires SQLite Project Brain authority/i);

    expect(createRepository).not.toHaveBeenCalled();
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it("does not persist or execute a pending manual command proposal", async () => {
    const writes: string[] = [];
    const repository = {
      updateToolActionProposal: vi.fn(async () => {
        writes.push("proposal");
      }),
      saveRunAuditEvent: vi.fn(async () => {
        writes.push("audit");
      }),
    } as unknown as ProjectBrainRepository;

    const result = await runManualCommandEntry({
      action: commandAction({ executionStatus: "pending_approval", status: "pending" }),
      createRepository: () => repository,
      projectRoot: "C:\\workspace",
      storageMode: { mode: "sqlite", updatedAt: now },
    });

    expect(result.runOutcome).toBe("rejected");
    expect(result.rejection?.code).toBe("proposal_not_approved");
    expect(writes).toEqual([]);
    expect(runProjectCommand).not.toHaveBeenCalled();
  });

  it("manual command entry persists one proposal and one proposal-created audit through the shared lifecycle", async () => {
    const { repository, state } = createDurableCommandRepository();
    installSuccessfulNativeCommandMock(state);

    const result = await runManualCommandEntry({
      action: commandAction({ runId: undefined }),
      createRepository: () => repository,
      projectRoot: "C:\\workspace",
      storageMode: { mode: "sqlite", updatedAt: now },
    });

    expect(result.runOutcome).toBe("succeeded");
    expect(repository.updateToolActionProposal).toHaveBeenCalledTimes(1);
    expect(state.toolActions).toHaveLength(1);
    expect(state.runAuditEvents.filter((event) => event.type === "status_transition")).toHaveLength(1);
    expect(runProjectCommand).toHaveBeenCalledTimes(1);
    expect(state.toolResults).toHaveLength(1);
  });

  it("model-proposed command entry preserves metadata and uses the shared durable lifecycle once", async () => {
    const { repository, state } = createDurableCommandRepository();
    installSuccessfulNativeCommandMock(state);
    const createRepository = vi.fn(() => repository);

    const result = await runApprovedModelCommandEntry({
      action: commandAction({ grounding: ["model-plan"], runId: "agent_run_1" }),
      createRepository,
      projectRoot: "C:\\workspace",
      storageMode: { mode: "sqlite", updatedAt: now },
    });

    expect(createRepository).toHaveBeenCalledWith("sqlite");
    expect(result.runOutcome).toBe("succeeded");
    expect(result.action).toMatchObject({ grounding: ["model-plan"], runId: "agent_run_1" });
    expect(repository.updateToolActionProposal).toHaveBeenCalledTimes(1);
    expect(state.runAuditEvents.filter((event) => event.type === "status_transition")).toHaveLength(1);
    expect(runProjectCommand).toHaveBeenCalledTimes(1);
  });

  it("approved command entries do not fabricate terminal results when durable state is missing", async () => {
    const { repository, state } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockResolvedValue({
      proposalId: "action_1",
      executionResultId: "missing_result",
      cwd: "C:\\workspace",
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
      observedCwd: "C:\\workspace",
      terminationReason: "process_exit",
    });

    const result = await runManualCommandEntry({
      action: commandAction({ runId: undefined }),
      createRepository: () => repository,
      projectRoot: "C:\\workspace",
      storageMode: { mode: "sqlite", updatedAt: now },
    });

    expect(result.rejection?.code).toBe("durable_state_inconsistent");
    expect(state.toolResults).toHaveLength(0);
  });
});

function installSuccessfulNativeCommandMock(state: ProjectBrainState) {
  vi.mocked(runProjectCommand).mockImplementation(async (request) => {
    const result: ToolExecutionResult = {
      id: `result_${request.proposalId}`,
      projectId: request.projectId,
      runId: request.runId,
      proposalId: request.proposalId,
      actionId: request.proposalId,
      actionType: "run_command",
      status: "success",
      summary: "Command succeeded: npm test",
      exitCode: 0,
      stdout: "ok",
      stderr: "",
      terminationReason: "process_exit",
      createdAt: now,
    };
    state.toolActions = state.toolActions.map((action) =>
      action.id === request.proposalId
        ? {
            ...action,
            executionStatus: "succeeded",
            lastExecutionResultId: result.id,
            finishedAt: now,
            updatedAt: now,
          }
        : action,
    );
    state.toolResults = [result, ...state.toolResults];
    return {
      proposalId: request.proposalId,
      executionResultId: result.id,
      cwd: request.cwd,
      command: "npm test",
      executable: request.executable,
      argv: request.argv,
      exitCode: 0,
      durationMs: 3,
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

function createDurableCommandRepository(): {
  repository: ProjectBrainRepository;
  state: ProjectBrainState;
} {
  const state: ProjectBrainState = {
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
  const repository = {
    updateToolActionProposal: vi.fn(async (proposal: ToolActionProposal) => {
      state.toolActions = state.toolActions.some((candidate) => candidate.id === proposal.id)
        ? state.toolActions.map((candidate) => (candidate.id === proposal.id ? proposal : candidate))
        : [proposal, ...state.toolActions];
    }),
    getAgentRun: vi.fn(async (runId: string) => state.agentRuns.find((run) => run.id === runId) ?? null),
    saveAgentRun: vi.fn(async (run: AgentRunRecord) => {
      state.agentRuns = state.agentRuns.some((candidate) => candidate.id === run.id)
        ? state.agentRuns.map((candidate) => (candidate.id === run.id ? run : candidate))
        : [run, ...state.agentRuns];
    }),
    updateAgentRunStatus: vi.fn(async (runId: string, patch: Partial<AgentRunRecord>) => {
      state.agentRuns = state.agentRuns.map((run) =>
        run.id === runId
          ? {
              ...run,
              ...patch,
              updatedAt: patch.updatedAt ?? run.updatedAt,
            }
          : run,
      );
    }),
    saveRunAuditEvent: vi.fn(async (event: RunAuditEvent) => {
      state.runAuditEvents = [event, ...state.runAuditEvents];
    }),
    loadWorkspace: vi.fn(async () => state),
  } as unknown as ProjectBrainRepository;
  return { repository, state };
}
