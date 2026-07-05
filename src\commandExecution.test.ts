import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createToolExecutionResultFromResponse,
  createValidationPlanCommandUpdate,
  executeDurableCommand,
  isCommandRejection,
  mapOutcomeToValidationCommandStatus,
} from "./commandExecution";
import { markInterruptedRuns } from "./storage/projectBrainRepository";
import { listActiveWorkflowIds } from "./storage/projectBrainStorageTransition";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import { runProjectCommand } from "./tauriBackend";
import type {
  AgentRunRecord,
  ProjectBrainState,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
} from "./types";

vi.mock("./tauriBackend", async () => {
  const actual = await vi.importActual<typeof import("./tauriBackend")>("./tauriBackend");
  return {
    ...actual,
    runProjectCommand: vi.fn(),
  };
});

const action: ToolActionProposal = {
  id: "tool_1",
  projectId: "project_1",
  runId: "run_1",
  type: "run_command",
  title: "Run tests",
  command: "npm test",
  executable: "npm",
  argv: ["test"],
  actionId: "tool_1",
  cwd: "C:\\workspace",
  status: "approved",
  executionStatus: "approved",
  reason: "Validate project",
  validationMessage: "Ready",
  createdAt: "2026-06-28T00:00:00.000Z",
};

const planCommand: ValidationPlanCommandRecord = {
  id: "plan_command_1",
  validationPlanId: "plan_1",
  command: "npm test",
  executable: "npm",
  argv: ["test"],
  cwd: "C:\\workspace",
  grounding: ["package.json"],
  selectionReason: "package.json test script",
  riskClass: "low",
  status: "pending",
  kind: "test",
  selected: true,
  ordinal: 0,
  createdAt: "2026-06-28T00:00:00.000Z",
  updatedAt: "2026-06-28T00:00:00.000Z",
};

describe("commandExecution", () => {
  beforeEach(() => {
    vi.mocked(runProjectCommand).mockReset();
  });

  it("does not auto-approve pending proposals before native execution", async () => {
    const writes: string[] = [];
    const repository = {
      updateToolActionProposal: async () => {
        writes.push("proposal");
      },
      saveRunAuditEvent: async () => {
        writes.push("audit");
      },
    } as unknown as ProjectBrainRepository;

    const result = await executeDurableCommand({
      action: {
        ...action,
        status: "pending",
        executionStatus: "pending_approval",
      },
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.runOutcome).toBe("rejected");
    expect(result.rejection?.code).toBe("proposal_not_approved");
    expect(writes).toEqual([]);
  });

  it("maps native response to a rich tool execution result", () => {
    const result = createToolExecutionResultFromResponse(action, {
      proposalId: "tool_1",
      executionResultId: "result_1",
      cwd: "C:\\workspace",
      command: "npm test",
      executable: "npm",
      argv: ["test"],
      exitCode: 0,
      durationMs: 42,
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
      maxOutputBytes: 64000,
      observedCwd: "C:\\workspace",
      terminationReason: "process_exit",
    });

    expect(result.id).toBe("result_1");
    expect(result.proposalId).toBe("tool_1");
    expect(result.stdout).toBe("ok");
    expect(result.status).toBe("success");
    expect(result.terminationReason).toBe("process_exit");
  });

  it("updates validation plan command from shared durable execution result", () => {
    const updated = createValidationPlanCommandUpdate({
      command: planCommand,
      result: {
        action,
        toolResult: {
          id: "result_2",
          projectId: "project_1",
          proposalId: "tool_1",
          actionId: "tool_1",
          actionType: "run_command",
          status: "error",
          summary: "Command failed",
          createdAt: "2026-06-28T00:00:01.000Z",
        },
        runOutcome: "failed",
      },
    });

    expect(updated.proposalId).toBe("tool_1");
    expect(updated.resultId).toBe("result_2");
    expect(updated.status).toBe("failed");
  });

  it("maps unavailable outcomes distinctly for validation commands", () => {
    expect(
      mapOutcomeToValidationCommandStatus("unavailable", {
        id: "result_3",
        projectId: "project_1",
        actionId: "tool_1",
        actionType: "run_command",
        status: "error",
        summary: "Command unavailable",
        createdAt: "2026-06-28T00:00:02.000Z",
      }),
    ).toBe("unavailable");
  });

  it("recognizes typed native command rejections without message parsing", () => {
    expect(
      isCommandRejection({
        code: "proposal_not_approved",
        message: "Command proposal is not approved for execution.",
        proposalId: "tool_1",
        retryable: false,
      }),
    ).toBe(true);
  });

  it("updates validation plan command from a rejection without a fake process result", () => {
    const updated = createValidationPlanCommandUpdate({
      command: planCommand,
      result: {
        action,
        rejection: {
          code: "proposal_not_approved",
          message: "Command proposal is not approved for execution.",
          proposalId: "tool_1",
          retryable: false,
        },
        runOutcome: "rejected",
      },
    });

    expect(updated.proposalId).toBe("tool_1");
    expect(updated.resultId).toBeUndefined();
    expect(updated.status).toBe("failed");
  });

  it("preserves a durable unavailable terminal state after repository reload", async () => {
    const { repository, state } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockImplementation(async (request) => {
      const result: ToolExecutionResult = {
        id: "result_unavailable",
        projectId: request.projectId,
        runId: request.runId,
        proposalId: request.proposalId,
        actionId: request.proposalId,
        actionType: "run_command",
        status: "error",
        summary: "Command unavailable: npm test",
        error: "spawn ENOENT",
        terminationReason: "spawn_error",
        createdAt: "2026-06-28T00:00:03.000Z",
      };
      state.toolActions = state.toolActions.map((candidate) =>
        candidate.id === request.proposalId
          ? {
              ...candidate,
              executionStatus: "unavailable",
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
        command: "npm test",
        executable: request.executable,
        argv: request.argv,
        durationMs: 12,
        timedOut: false,
        stdout: "",
        stderr: "spawn ENOENT",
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
        terminationReason: "spawn_error",
      };
    });

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.runOutcome).toBe("unavailable");
    expect(result.toolResult?.terminationReason).toBe("spawn_error");
    expect(createValidationPlanCommandUpdate({ command: planCommand, result }).status).toBe("unavailable");
    expect(state.agentRuns.find((run) => run.id === "run_1")).toMatchObject({
      status: "failed",
      completedAt: "2026-06-28T00:00:03.000Z",
      summary: expect.stringContaining("unavailable"),
    });
  });

  it("returns a typed durable consistency rejection when native execution has no durable result", async () => {
    const { repository, state } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockResolvedValue({
      proposalId: action.id,
      executionResultId: "missing_result",
      cwd: "C:\\workspace",
      command: "npm test",
      executable: "npm",
      argv: ["test"],
      exitCode: 0,
      durationMs: 7,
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

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.runOutcome).toBe("error");
    expect(result.rejection?.code).toBe("durable_state_inconsistent");
    expect(result.toolResult).toBeUndefined();
    expect(state.agentRuns.find((run) => run.id === "run_1")).toMatchObject({
      status: "failed",
      summary: expect.stringContaining("durable-state error"),
    });
  });

  it("terminalizes command-owned AgentRun for successful durable outcomes", async () => {
    const { repository, state } = createDurableCommandRepository();
    installTerminalNativeMock(state, "succeeded", "success", "process_exit");

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.runOutcome).toBe("succeeded");
    expect((await repository.loadWorkspace()).agentRuns.find((run) => run.id === "run_1")).toMatchObject({
      status: "done",
      completedAt: "2026-06-28T00:00:04.000Z",
    });
  });

  it("terminalizes command-owned AgentRun for failed durable outcomes", async () => {
    const { repository, state } = createDurableCommandRepository();
    installTerminalNativeMock(state, "failed", "error", "process_exit");

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.runOutcome).toBe("failed");
    expect(state.agentRuns.find((run) => run.id === "run_1")).toMatchObject({ status: "failed" });
  });

  it("terminalizes command-owned AgentRun for timed out durable outcomes", async () => {
    const { repository, state } = createDurableCommandRepository();
    installTerminalNativeMock(state, "timed_out", "error", "timeout");

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.runOutcome).toBe("timed_out");
    expect(state.agentRuns.find((run) => run.id === "run_1")).toMatchObject({
      status: "failed",
      summary: expect.stringContaining("timed out"),
    });
  });

  it("terminalizes command-owned AgentRun for cancelled durable outcomes", async () => {
    const { repository, state } = createDurableCommandRepository();
    installTerminalNativeMock(state, "cancelled", "error", "cancelled");

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });
    const reloaded = await repository.loadWorkspace();
    const run = reloaded.agentRuns.find((candidate) => candidate.id === "run_1");

    expect(result.runOutcome).toBe("cancelled");
    expect(result.toolResult?.proposalId).toBe("tool_1");
    expect(run).toMatchObject({
      status: "failed",
      completedAt: "2026-06-28T00:00:04.000Z",
      summary: expect.stringContaining("cancelled"),
    });
    expect(run?.status).not.toBe("applying_changes");
  });

  it("terminalizes command-owned AgentRun for interrupted durable outcomes", async () => {
    const { repository, state } = createDurableCommandRepository();
    installTerminalNativeMock(state, "interrupted", "error", "interrupted");

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });
    const reloaded = await repository.loadWorkspace();
    const run = reloaded.agentRuns.find((candidate) => candidate.id === "run_1");

    expect(result.runOutcome).toBe("interrupted");
    expect(result.toolResult?.proposalId).toBe("tool_1");
    expect(run).toMatchObject({
      status: "interrupted",
      completedAt: "2026-06-28T00:00:04.000Z",
      summary: expect.stringContaining("interrupted"),
    });
    expect(run?.status).not.toBe("applying_changes");
  });

  it("reports duplicate terminal invocation from actual durable terminal outcome", async () => {
    const { repository, state } = createDurableCommandRepository();
    const terminalResult: ToolExecutionResult = {
      id: "result_terminal",
      projectId: "project_1",
      runId: "run_1",
      proposalId: "tool_1",
      actionId: "tool_1",
      actionType: "run_command",
      status: "error",
      summary: "Command unavailable",
      terminationReason: "spawn_error",
      createdAt: "2026-06-28T00:00:05.000Z",
    };
    state.toolActions = [{ ...action, executionStatus: "unavailable", lastExecutionResultId: terminalResult.id }];
    state.toolResults = [terminalResult];
    vi.mocked(runProjectCommand).mockImplementation(async () => {
      state.toolActions = [{ ...action, executionStatus: "unavailable", lastExecutionResultId: terminalResult.id }];
      throw {
      code: "proposal_terminal",
      message: "Proposal is already terminal.",
      proposalId: "tool_1",
      retryable: false,
      };
    });

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(result.alreadyTerminal).toBe(true);
    expect(result.runOutcome).toBe("unavailable");
    expect(runProjectCommand).toHaveBeenCalledTimes(1);
  });

  it("terminalizes command-owned AgentRun for unsupported_command without a fabricated result", async () => {
    const { repository, state } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockRejectedValue({
      code: "unsupported_command",
      message: "The requested executable is not supported by the command policy.",
      proposalId: "tool_1",
      retryable: false,
    });

    const result = await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });
    const reloaded = await repository.loadWorkspace();
    const run = reloaded.agentRuns.find((candidate) => candidate.id === "run_1");

    expect(result.runOutcome).toBe("unavailable");
    expect(result.toolResult).toBeUndefined();
    expect(state.toolResults).toHaveLength(0);
    expect(run).toMatchObject({
      status: "failed",
      pipelineSummary: "terminal_rejection:unsupported_command",
      summary: expect.stringContaining("unsupported_command"),
    });
    expect(run?.status).not.toBe("applying_changes");
    expect(run?.completedAt).toBeTruthy();
  });

  it("surfaces unsupported_command terminalization persistence failure to the caller", async () => {
    const { repository, state } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockRejectedValue({
      code: "unsupported_command",
      message: "The requested executable is not supported by the command policy.",
      proposalId: "tool_1",
      retryable: false,
    });
    vi.mocked(repository.updateAgentRunStatus).mockRejectedValueOnce(new Error("sqlite write failed"));

    await expect(
      executeDurableCommand({
        action,
        projectRoot: "C:\\workspace",
        repository,
      }),
    ).rejects.toMatchObject({
      code: "durable_finalization_failed",
      proposalId: "tool_1",
      retryable: true,
    });

    expect(state.toolResults).toHaveLength(0);
    expect(state.agentRuns.find((run) => run.id === "run_1")).toMatchObject({
      status: "applying_changes",
    });
    expect(state.agentRuns.find((run) => run.id === "run_1")?.completedAt).toBeUndefined();
  });

  it("keeps completed unsupported_command AgentRun terminal after startup recovery", async () => {
    const { repository } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockRejectedValue({
      code: "unsupported_command",
      message: "The requested executable is not supported by the command policy.",
      proposalId: "tool_1",
      retryable: false,
    });

    await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });
    const recovered = markInterruptedRuns(await repository.loadWorkspace());
    const run = recovered.agentRuns.find((candidate) => candidate.id === "run_1");

    expect(run).toMatchObject({
      status: "failed",
      pipelineSummary: "terminal_rejection:unsupported_command",
    });
    expect(recovered.runAuditEvents.some((event) => event.type === "run_interrupted")).toBe(false);
  });

  it("does not let completed unsupported_command AgentRun block storage transition", async () => {
    const { repository } = createDurableCommandRepository();
    vi.mocked(runProjectCommand).mockRejectedValue({
      code: "unsupported_command",
      message: "The requested executable is not supported by the command policy.",
      proposalId: "tool_1",
      retryable: false,
    });

    await executeDurableCommand({
      action,
      projectRoot: "C:\\workspace",
      repository,
    });

    expect(listActiveWorkflowIds(await repository.loadWorkspace())).toEqual([]);
  });
});

function installTerminalNativeMock(
  state: ProjectBrainState,
  terminalStatus: NonNullable<ToolActionProposal["executionStatus"]>,
  resultStatus: ToolExecutionResult["status"],
  terminationReason: string,
) {
  vi.mocked(runProjectCommand).mockImplementation(async (request) => {
    const result: ToolExecutionResult = {
      id: `result_${terminalStatus}`,
      projectId: request.projectId,
      runId: request.runId,
      proposalId: request.proposalId,
      actionId: request.proposalId,
      actionType: "run_command",
      status: resultStatus,
      summary: `Command ${terminalStatus}`,
      terminationReason,
      createdAt: "2026-06-28T00:00:04.000Z",
    };
    state.toolActions = state.toolActions.map((candidate) =>
      candidate.id === request.proposalId
        ? {
            ...candidate,
            executionStatus: terminalStatus,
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
      command: "npm test",
      executable: request.executable,
      argv: request.argv,
      exitCode: resultStatus === "success" ? 0 : 7,
      durationMs: 9,
      timedOut: terminalStatus === "timed_out",
      stdout: "",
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
      terminationReason,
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
