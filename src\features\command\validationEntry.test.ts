import { beforeEach, describe, expect, it, vi } from "vitest";

import { runProjectCommand } from "../../tauriBackend";
import type {
  AgentRunRecord,
  ProjectBrainState,
  ProjectRecord,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
  ValidationPlanRecord,
  ValidationResultRecord,
} from "../../types";
import type { ValidationLoopPlan } from "../../agents/validationLoop";
import type { ProjectBrainRepository } from "../../storage/projectBrainTypes";
import type { CurrentTaskRun } from "../task-workspace/taskRunState";
import { runAutomaticValidationEntry } from "./validationEntry";

vi.mock("../../tauriBackend", async () => {
  const actual = await vi.importActual<typeof import("../../tauriBackend")>("../../tauriBackend");
  return {
    ...actual,
    runProjectCommand: vi.fn(),
  };
});

const now = "2026-06-29T00:00:00.000Z";
const project: ProjectRecord = {
  id: "project_1",
  name: "Project",
  description: "",
  rootPath: "C:\\workspace",
  status: "planning",
  createdAt: now,
  updatedAt: now,
};
const run: CurrentTaskRun = {
  id: "run_1",
  projectId: project.id,
  intent: "code",
  instruction: "validate",
  mode: "default",
  accessProfileId: "ask_for_approval",
  agentStatus: "validating",
  status: "validating",
  actionIds: [],
  auditEvents: [],
  fileChanges: [],
  resultIds: [],
  createdTaskIds: [],
  retryCount: 0,
  startedAt: now,
  lastActivityAt: now,
};
const validationPlan: ValidationLoopPlan = {
  id: "plan_1",
  commands: [
    {
      id: "cmd_1",
      command: "npm test",
      executable: "npm",
      argv: ["test"],
      cwd: project.rootPath,
      groundedFrom: ["package.json"],
      reason: "test script",
    },
  ],
  maxRetries: 0,
  safe: true,
  summary: "Detected npm test.",
  grounded: true,
  rootResolutionRevision: "root_rev_1",
  indexRevision: "index_rev_1",
};

describe("runAutomaticValidationEntry", () => {
  beforeEach(() => {
    vi.mocked(runProjectCommand).mockReset();
  });

  it("uses the production durable command executor and reloads the terminal SQLite state", async () => {
    const { repository, state } = createRepository();
    vi.mocked(runProjectCommand).mockImplementation(async (request) => {
      const result: ToolExecutionResult = {
        id: "result_validation_1",
        projectId: request.projectId,
        runId: request.runId,
        proposalId: request.proposalId,
        actionId: request.proposalId,
        actionType: "run_command",
        status: "success",
        summary: "Command succeeded: npm test",
        exitCode: 0,
        stdout: "passed",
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
        durationMs: 5,
        timedOut: false,
        stdout: "passed",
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

    const result = await runAutomaticValidationEntry({
      changedPaths: ["src/App.tsx"],
      createRepository: () => repository,
      executionResults: [],
      packageRoot: project.rootPath,
      project,
      run,
      runId: run.id,
      storageMode: { mode: "sqlite", updatedAt: now },
      validationPlan,
      onPersistRunAuditEvent: vi.fn(),
      onPersistValidationResult: vi.fn(),
      onQueueToolActions: vi.fn(async () => 1),
      now: () => now,
    });

    expect(runProjectCommand).toHaveBeenCalledTimes(1);
    expect(result.planCommands.map((command) => command.status)).toEqual(["passed"]);
    expect(result.planCommands[0]).toMatchObject({
      proposalId: "validation_action_run_1_cmd_1",
      resultId: "result_validation_1",
    });
    expect(result.planRecord).toMatchObject({ aggregateStatus: "passed", status: "completed" });
    expect(state.toolActions).toHaveLength(1);
    expect(state.runAuditEvents.filter((event) => event.type === "status_transition")).toHaveLength(1);
    expect(state.toolActions[0]).toMatchObject({
      executionStatus: "succeeded",
      lastExecutionResultId: "result_validation_1",
    });
  });
});

function createRepository(): {
  repository: ProjectBrainRepository;
  state: ProjectBrainState;
} {
  const state: ProjectBrainState = {
    projects: [project],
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
    saveValidationPlan: vi.fn(async (plan: ValidationPlanRecord) => {
      state.validationResults = state.validationResults;
      state.runAuditEvents = state.runAuditEvents;
      state.modelArtifacts = state.modelArtifacts;
      void plan;
    }),
    saveValidationPlanCommand: vi.fn(async (command: ValidationPlanCommandRecord) => {
      void command;
    }),
    updateToolActionProposal: vi.fn(async (action: ToolActionProposal) => {
      state.toolActions = state.toolActions.some((candidate) => candidate.id === action.id)
        ? state.toolActions.map((candidate) => (candidate.id === action.id ? action : candidate))
        : [action, ...state.toolActions];
    }),
    getAgentRun: vi.fn(async (runId: string) => state.agentRuns.find((item) => item.id === runId) ?? null),
    saveAgentRun: vi.fn(async (agentRun: AgentRunRecord) => {
      state.agentRuns = state.agentRuns.some((candidate) => candidate.id === agentRun.id)
        ? state.agentRuns.map((candidate) => (candidate.id === agentRun.id ? agentRun : candidate))
        : [agentRun, ...state.agentRuns];
    }),
    updateAgentRunStatus: vi.fn(async (runId: string, patch: Partial<AgentRunRecord>) => {
      state.agentRuns = state.agentRuns.map((agentRun) =>
        agentRun.id === runId
          ? {
              ...agentRun,
              ...patch,
              updatedAt: patch.updatedAt ?? agentRun.updatedAt,
            }
          : agentRun,
      );
    }),
    saveRunAuditEvent: vi.fn(async (event: RunAuditEvent) => {
      state.runAuditEvents = [event, ...state.runAuditEvents];
    }),
    saveValidationResult: vi.fn(async (result: ValidationResultRecord) => {
      state.validationResults = [result, ...state.validationResults];
    }),
    loadWorkspace: vi.fn(async () => state),
  } as unknown as ProjectBrainRepository;
  return { repository, state };
}
