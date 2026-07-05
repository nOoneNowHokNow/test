import { createRunAuditEvent } from "../../fileChanges";
import {
  createValidationAggregateStatus,
  createValidationPlanCommandRecords,
  persistValidationPlan,
} from "../../commandLifecycle";
import {
  createValidationPlanCommandUpdate,
  executeDurableCommand,
  type DurableCommandExecutionResult,
} from "../../commandExecution";
import {
  assertCanUseNativeCommandAuthority,
  createProjectBrainRepositoryForMode,
} from "../../storage/projectBrainRepository";
import type { ProjectBrainRepository } from "../../storage/projectBrainTypes";
import type { ProjectBrainStorageModeSettings } from "../../projectBrainStorageMode";
import type { ValidationLoopPlan } from "../../agents/validationLoop";
import type {
  ProjectRecord,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
  ValidationPlanRecord,
  ValidationResultRecord,
} from "../../types";
import type { CurrentTaskRun, TaskRunPhase } from "../task-workspace/taskRunState";
import { createSkippedValidationRecord, createValidationRecord } from "./currentRunPersistence";
import { buildExecutionSummary, determineWriteFinalPhase } from "./executionSummary";

type MaybePromise<T> = T | Promise<T>;

export type DurableValidationPlanOrchestrationResult = {
  phase: TaskRunPhase;
  resultIds: string[];
  summary: string;
  validationSummary: string;
  planRecord?: ValidationPlanRecord;
  planCommands: ValidationPlanCommandRecord[];
};

export async function runDurableValidationPlan(input: {
  changedPaths: string[];
  executionResults: ToolExecutionResult[];
  packageRoot: string;
  project: ProjectRecord;
  run: CurrentTaskRun;
  runId: string;
  storageMode: ProjectBrainStorageModeSettings;
  validationPlan: ValidationLoopPlan;
  onPersistRunAuditEvent: (event: RunAuditEvent) => MaybePromise<void>;
  onPersistValidationResult: (result: ValidationResultRecord) => MaybePromise<void>;
  onQueueToolActions: (proposals: ToolActionProposal[]) => MaybePromise<number>;
  createRepository?: (mode: ProjectBrainStorageModeSettings["mode"]) => ProjectBrainRepository;
  executeCommand?: typeof executeDurableCommand;
  now?: () => string;
}): Promise<DurableValidationPlanOrchestrationResult> {
  const now = input.now ?? (() => new Date().toISOString());
  const validationPlan = input.validationPlan;
  const planSummary = validationPlan.summary;

  if (validationPlan.commands.length === 0) {
    const skipped = createSkippedValidationRecord({
      project: input.project,
      reason: "no safe project validation command detected",
      run: input.run,
    });
    await input.onPersistValidationResult(skipped);
    await input.onPersistRunAuditEvent(
      createRunAuditEvent({
        runId: input.runId,
        projectId: input.project.id,
        type: "validation_completed",
        message: skipped.summary,
        metadata: {
          status: "skipped",
          validationId: skipped.id,
        },
      }),
    );

    return {
      phase: determineWriteFinalPhase(input.executionResults, "skipped"),
      resultIds: input.executionResults.map((result) => result.id),
      summary: buildExecutionSummary(input.executionResults, skipped.summary),
      validationSummary: skipped.summary,
      planCommands: [],
    };
  }

  assertCanUseNativeCommandAuthority(input.storageMode.mode);
  const repository = (input.createRepository ?? createProjectBrainRepositoryForMode)(input.storageMode.mode);
  const executeCommand = input.executeCommand ?? executeDurableCommand;
  const selectedCommands = validationPlan.commands.slice(0, 3);
  const validationPlanId = validationPlan.id ?? `validation_plan_${input.runId}`;
  const validationPlanCreatedAt = now();
  const plannedCommands = createValidationPlanCommandRecords({
    candidates: validationPlan.commands,
    fallbackCwd: input.project.rootPath,
    runId: input.runId,
    timestamp: validationPlanCreatedAt,
    validationPlanId,
  });
  const validationPlanRecord: ValidationPlanRecord = {
    id: validationPlanId,
    runId: input.runId,
    projectId: input.project.id,
    packageRoot: input.packageRoot,
    rootResolutionRevision: validationPlan.rootResolutionRevision ?? `root_revision_${input.runId}`,
    indexRevision: validationPlan.indexRevision,
    status: "planned",
    maximumCommands: 3,
    executionPolicy: "run by ordinal; stop after timeout or infrastructure error; never more than 3 commands",
    commandsConsidered: validationPlan.commands.map((command) => command.command),
    commandsSelected: plannedCommands.selectedCommandIds,
    commandsExcluded: plannedCommands.excluded,
    groundingSources: input.changedPaths,
    createdAt: validationPlanCreatedAt,
    updatedAt: validationPlanCreatedAt,
    aggregateStatus: "pending",
  };
  let executedPlanCommands: ValidationPlanCommandRecord[] = plannedCommands.commands;
  await persistValidationPlan(repository, validationPlanRecord, executedPlanCommands);
  await input.onPersistRunAuditEvent(
    createRunAuditEvent({
      runId: input.runId,
      projectId: input.project.id,
      type: "validation_requested",
      message: `Validation requested: ${selectedCommands.map((command) => command.command).join(", ")}`,
      metadata: {
        commands: selectedCommands.map((command) => command.command),
        excludedCommands: validationPlanRecord.commandsExcluded,
        validationPlanId,
      },
    }),
  );

  const validationResults: ToolExecutionResult[] = [];
  const validationSummaries: string[] = [];
  let aggregatePassed = true;

  for (const command of selectedCommands) {
    const commandIndex = executedPlanCommands.findIndex(
      (candidate) => candidate.id === `validation_plan_command_${input.runId}_${command.id}`,
    );
    try {
      const validationAction: ToolActionProposal = {
        id: `validation_action_${input.runId}_${command.id}`,
        projectId: input.project.id,
        runId: input.runId,
        type: "run_command",
        title: command.command,
        command: command.command,
        actionId: `validation_action_${input.runId}_${command.id}`,
        cwd: command.cwd ?? input.project.rootPath,
        executable: command.executable ?? "",
        argv: command.argv ?? [],
        validationPlanId,
        rootResolutionRevision: validationPlan.rootResolutionRevision,
        indexRevision: validationPlan.indexRevision,
        environmentPolicyId: "safe-default",
        timeoutMs: 60_000,
        maxOutputBytes: 64_000,
        grounding: command.groundedFrom,
        riskClass: "low",
        riskReasons: [command.reason],
        executionStatus: "approved",
        reason: command.reason,
        status: "approved",
        validationMessage: command.reason,
        createdAt: now(),
      };
      const execution = await executeCommand({
        action: validationAction,
        projectRoot: input.project.rootPath,
        repository,
      });
      const commandSucceeded = execution.toolResult?.status === "success";
      aggregatePassed = aggregatePassed && commandSucceeded;
      if (commandIndex >= 0) {
        executedPlanCommands = updatePlanCommand(executedPlanCommands, commandIndex, execution);
        await repository.saveValidationPlanCommand(executedPlanCommands[commandIndex]);
      }
      const validationResult: ToolExecutionResult = execution.toolResult
        ? {
            ...execution.toolResult,
            summary: commandSucceeded
              ? `Validation passed: ${command.command}`
              : `Validation failed: ${command.command}`,
          }
        : {
            id: `validation_rejection_${validationAction.id}`,
            projectId: input.project.id,
            runId: input.runId,
            proposalId: validationAction.id,
            actionId: validationAction.id,
            actionType: "run_command",
            status: "error",
            summary: `Validation command rejected: ${command.command}`,
            error: execution.rejection?.message ?? "Command rejected before execution.",
            output: execution.rejection?.message,
            path: validationAction.cwd,
            createdAt: now(),
          };
      const validationRecord = createValidationRecord({
        action: validationAction,
        project: input.project,
        result: validationResult,
        run: input.run,
      });
      await input.onPersistValidationResult(validationRecord);
      await input.onPersistRunAuditEvent(
        createRunAuditEvent({
          runId: input.runId,
          projectId: input.project.id,
          type: commandSucceeded ? "validation_completed" : "validation_failed",
          message: validationRecord.summary,
          metadata: {
            command: command.command,
            executable: validationAction.executable,
            argv: validationAction.argv,
            exitCode: execution.toolResult?.exitCode,
            timedOut: execution.runOutcome === "timed_out",
            rejectionCode: execution.rejection?.code,
            validationId: validationRecord.id,
            validationPlanId,
            groundedFrom: command.groundedFrom,
          },
        }),
      );
      validationResults.push(validationResult);
      validationSummaries.push(validationRecord.summary);
      if (!commandSucceeded) {
        const skippedStatus =
          execution.runOutcome === "timed_out"
            ? "skipped_after_timeout"
            : execution.runOutcome === "unavailable"
              ? "unavailable"
              : "skipped_after_failure";
        executedPlanCommands = await markRemainingSelectedCommands({
          commands: executedPlanCommands,
          repository,
          startIndex: commandIndex + 1,
          status: skippedStatus,
        });
        break;
      }
    } catch (caught) {
      aggregatePassed = false;
      const message = caught instanceof Error ? caught.message : "Validation command failed before execution.";
      const failed = createSkippedValidationRecord({
        project: input.project,
        reason: message,
        run: input.run,
      });
      const validationRecord = {
        ...failed,
        command: command.command,
        status: "failed" as const,
        summary: `Validation failed: ${command.command}. ${message}`,
        importantLines: [message],
      };
      await input.onPersistValidationResult(validationRecord);
      await input.onPersistRunAuditEvent(
        createRunAuditEvent({
          runId: input.runId,
          projectId: input.project.id,
          type: "validation_failed",
          message: validationRecord.summary,
          metadata: {
            command: command.command,
            validationId: validationRecord.id,
            validationPlanId,
            groundedFrom: command.groundedFrom,
          },
        }),
      );
      validationSummaries.push(validationRecord.summary);
      if (commandIndex >= 0) {
        executedPlanCommands = await markPlanCommandFailed({
          commands: executedPlanCommands,
          index: commandIndex,
          repository,
        });
      }
      break;
    }
  }

  const validationSummary = validationSummaries.join(" ");
  const finalPlanRecord: ValidationPlanRecord = {
    ...validationPlanRecord,
    status: aggregatePassed ? "completed" : "failed",
    updatedAt: now(),
    finishedAt: now(),
    aggregateStatus: createValidationAggregateStatus({
      selectedCommands: executedPlanCommands,
    }),
    aggregateReason: validationSummary || planSummary,
  };
  await repository.saveValidationPlan(finalPlanRecord);
  return {
    phase: determineWriteFinalPhase(input.executionResults, aggregatePassed ? "passed" : "failed"),
    resultIds: [...input.executionResults.map((result) => result.id), ...validationResults.map((result) => result.id)],
    summary: buildExecutionSummary(input.executionResults, validationSummary),
    validationSummary,
    planRecord: finalPlanRecord,
    planCommands: executedPlanCommands,
  };
}

function updatePlanCommand(
  commands: ValidationPlanCommandRecord[],
  index: number,
  execution: DurableCommandExecutionResult,
): ValidationPlanCommandRecord[] {
  return commands.map((command, commandIndex) =>
    commandIndex === index
      ? createValidationPlanCommandUpdate({
          command,
          result: execution,
        })
      : command,
  );
}

async function markRemainingSelectedCommands(input: {
  commands: ValidationPlanCommandRecord[];
  repository: ProjectBrainRepository;
  startIndex: number;
  status: Extract<
    ValidationPlanCommandRecord["status"],
    "skipped_after_failure" | "skipped_after_timeout" | "unavailable"
  >;
}): Promise<ValidationPlanCommandRecord[]> {
  const next = [...input.commands];
  for (let index = input.startIndex; index < next.length; index += 1) {
    if (next[index]?.selected) {
      next[index] = { ...next[index], status: input.status };
      await input.repository.saveValidationPlanCommand(next[index]);
    }
  }
  return next;
}

async function markPlanCommandFailed(input: {
  commands: ValidationPlanCommandRecord[];
  index: number;
  repository: ProjectBrainRepository;
}): Promise<ValidationPlanCommandRecord[]> {
  const next = [...input.commands];
  next[input.index] = {
    ...next[input.index],
    status: "failed",
  };
  await input.repository.saveValidationPlanCommand(next[input.index]);
  return next;
}
