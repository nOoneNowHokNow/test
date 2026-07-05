import { describe, expect, it, vi } from "vitest";

import type { DurableCommandExecutionResult } from "../../commandExecution";
import type { ValidationLoopPlan } from "../../agents/validationLoop";
import type { ProjectBrainRepository } from "../../storage/projectBrainTypes";
import type {
  ProjectRecord,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
  ValidationPlanRecord,
  ValidationResultRecord,
} from "../../types";
import type { CurrentTaskRun } from "../task-workspace/taskRunState";
import { runDurableValidationPlan } from "./validationPlanOrchestrator";

const project: ProjectRecord = {
  id: "project_1",
  name: "Project",
  description: "",
  rootPath: "C:\\workspace",
  status: "planning",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const run: CurrentTaskRun = {
  id: "run_1",
  projectId: project.id,
  intent: "code",
  instruction: "write file",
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
  startedAt: "2026-01-01T00:00:00.000Z",
  lastActivityAt: "2026-01-01T00:00:00.000Z",
};

function validationPlan(commandCount: number): ValidationLoopPlan {
  return {
    id: "plan_1",
    commands: Array.from({ length: commandCount }, (_, index) => ({
      id: `cmd_${index + 1}`,
      command: `npm run check:${index + 1}`,
      executable: "npm",
      argv: ["run", `check:${index + 1}`],
      cwd: project.rootPath,
      groundedFrom: ["package.json"],
      reason: `script ${index + 1}`,
    })),
    maxRetries: 0,
    safe: true,
    summary: "Detected validation commands.",
    grounded: true,
    rootResolutionRevision: "root_rev_1",
    indexRevision: "index_rev_1",
  };
}

function executionResult(action: ToolActionProposal, status: ToolExecutionResult["status"]): ToolExecutionResult {
  return {
    id: `result_${action.id}`,
    projectId: action.projectId,
    runId: action.runId,
    proposalId: action.id,
    actionId: action.id,
    actionType: "run_command",
    status,
    summary: `${status}: ${action.command}`,
    output: "",
    exitCode: status === "success" ? 0 : 7,
    path: action.cwd,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function createRepository() {
  const plans: ValidationPlanRecord[] = [];
  const commands: ValidationPlanCommandRecord[] = [];
  const repository = {
    saveValidationPlan: vi.fn(async (plan: ValidationPlanRecord) => {
      plans.push(plan);
    }),
    saveValidationPlanCommand: vi.fn(async (command: ValidationPlanCommandRecord) => {
      commands.push(command);
    }),
    updateToolActionProposal: vi.fn(async (action: ToolActionProposal) => action),
    getAgentRun: vi.fn(async () => ({
      id: run.id,
      projectId: project.id,
      instruction: run.instruction,
      intent: "code",
      mode: "default",
      status: "validating",
      summary: "",
      createdAt: run.startedAt,
      updatedAt: run.lastActivityAt,
    })),
    saveAgentRun: vi.fn(async () => undefined),
    saveRunAuditEvent: vi.fn(async () => undefined),
  } as unknown as ProjectBrainRepository;

  return { commands, plans, repository };
}

function commonInput(overrides?: Partial<Parameters<typeof runDurableValidationPlan>[0]>) {
  const validationResults: ValidationResultRecord[] = [];
  const auditEvents: RunAuditEvent[] = [];
  const queuedActions: ToolActionProposal[] = [];
  return {
    input: {
      changedPaths: ["src/App.tsx"],
      executionResults: [],
      packageRoot: project.rootPath,
      project,
      run,
      runId: run.id,
      storageMode: { mode: "sqlite" as const, updatedAt: "2026-01-01T00:00:00.000Z" },
      validationPlan: validationPlan(4),
      onPersistRunAuditEvent: vi.fn(async (event: RunAuditEvent) => {
        auditEvents.push(event);
      }),
      onPersistValidationResult: vi.fn(async (result: ValidationResultRecord) => {
        validationResults.push(result);
      }),
      onQueueToolActions: vi.fn(async (actions: ToolActionProposal[]) => {
        queuedActions.push(...actions);
        return actions.length;
      }),
      now: () => "2026-01-01T00:00:00.000Z",
      ...overrides,
    },
    auditEvents,
    queuedActions,
    validationResults,
  };
}

describe("runDurableValidationPlan", () => {
  it("blocks validation command execution outside active SQLite authority", async () => {
    const createRepository = vi.fn();
    const executeCommand = vi.fn();
    const { input } = commonInput({
      createRepository,
      executeCommand,
      storageMode: { mode: "localStorage", updatedAt: "2026-01-01T00:00:00.000Z" },
    });

    await expect(runDurableValidationPlan(input)).rejects.toThrow(/requires SQLite Project Brain authority/i);

    expect(createRepository).not.toHaveBeenCalled();
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it("persists a durable plan and executes at most three selected commands", async () => {
    const { commands, plans, repository } = createRepository();
    const executed: ToolActionProposal[] = [];
    const executeCommand = vi.fn(async ({ action }: { action: ToolActionProposal }): Promise<DurableCommandExecutionResult> => {
      executed.push(action);
      return {
        action,
        toolResult: executionResult(action, "success"),
        runOutcome: "succeeded",
      };
    });
    const { input, validationResults } = commonInput({
      createRepository: () => repository,
      executeCommand,
    });

    const result = await runDurableValidationPlan(input);

    expect(executeCommand).toHaveBeenCalledTimes(3);
    expect(executed.map((action) => action.command)).toEqual([
      "npm run check:1",
      "npm run check:2",
      "npm run check:3",
    ]);
    expect(validationResults).toHaveLength(3);
    expect(plans[plans.length - 1]).toMatchObject({ status: "completed", aggregateStatus: "passed" });
    expect(commands.filter((command) => command.status === "passed")).toHaveLength(3);
    expect(result.phase).toBe("done");
    expect(result.resultIds).toHaveLength(3);
    expect(executed.map((action) => action.validationPlanId)).toEqual(["plan_1", "plan_1", "plan_1"]);
  });

  it("stops after the first failed validation command and marks remaining selected commands skipped", async () => {
    const { commands, plans, repository } = createRepository();
    const executeCommand = vi.fn(async ({ action }: { action: ToolActionProposal }): Promise<DurableCommandExecutionResult> => ({
      action,
      toolResult: executionResult(action, action.command === "npm run check:2" ? "error" : "success"),
      runOutcome: action.command === "npm run check:2" ? "failed" : "succeeded",
    }));
    const { input } = commonInput({
      createRepository: () => repository,
      executeCommand,
    });

    const result = await runDurableValidationPlan(input);

    expect(executeCommand).toHaveBeenCalledTimes(2);
    expect(commands.some((command) => command.command === "npm run check:3" && command.status === "skipped_after_failure")).toBe(
      true,
    );
    expect(plans[plans.length - 1]).toMatchObject({ status: "failed", aggregateStatus: "failed" });
    expect(result.phase).toBe("failed");
  });

  it("records timeout as a real validation plan terminal outcome", async () => {
    const { commands, plans, repository } = createRepository();
    const executeCommand = vi.fn(async ({ action }: { action: ToolActionProposal }): Promise<DurableCommandExecutionResult> => ({
      action,
      toolResult: executionResult(action, "error"),
      runOutcome: "timed_out",
    }));
    const { input } = commonInput({
      createRepository: () => repository,
      executeCommand,
      validationPlan: validationPlan(2),
    });

    const result = await runDurableValidationPlan(input);

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(commands.some((command) => command.status === "timed_out")).toBe(true);
    expect(commands.some((command) => command.status === "skipped_after_timeout")).toBe(true);
    expect(plans[plans.length - 1]).toMatchObject({ status: "failed", aggregateStatus: "timed_out" });
    expect(result.phase).toBe("failed");
  });

  it("keeps all-unavailable validation plans distinct from failed validation", async () => {
    const { commands, plans, repository } = createRepository();
    const executeCommand = vi.fn(async ({ action }: { action: ToolActionProposal }): Promise<DurableCommandExecutionResult> => ({
      action,
      toolResult: {
        ...executionResult(action, "error"),
        exitCode: undefined,
        summary: `unavailable: ${action.command}`,
        terminationReason: "spawn_error",
      },
      runOutcome: "unavailable",
    }));
    const { input } = commonInput({
      createRepository: () => repository,
      executeCommand,
      validationPlan: validationPlan(3),
    });

    const result = await runDurableValidationPlan(input);

    expect(executeCommand).toHaveBeenCalledTimes(1);
    expect(result.planCommands.filter((command) => command.selected).map((command) => command.status)).toEqual([
      "unavailable",
      "unavailable",
      "unavailable",
    ]);
    expect(plans[plans.length - 1]).toMatchObject({ status: "failed", aggregateStatus: "unavailable" });
    expect(result.phase).toBe("failed");
  });
});
