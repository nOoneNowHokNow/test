import { persistCommandProposal } from "./commandLifecycle";
import { createToolExecutionResult } from "./projectBrain";
import { runProjectCommand } from "./tauriBackend";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import type {
  AgentRunRecord,
  CommandRejection,
  ProjectBrainState,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
} from "./types";

export type DurableCommandExecutionResult = {
  action: ToolActionProposal;
  alreadyTerminal?: boolean;
  toolResult?: ToolExecutionResult;
  rejection?: CommandRejection;
  loadedState?: ProjectBrainState;
  runOutcome:
    | "succeeded"
    | "failed"
    | "timed_out"
    | "unavailable"
    | "cancelled"
    | "interrupted"
    | "rejected"
    | "error";
};

export async function executeDurableCommand(input: {
  action: ToolActionProposal;
  projectRoot: string;
  repository: ProjectBrainRepository;
  onProposalPersisted?: (action: ToolActionProposal) => Promise<void> | void;
}): Promise<DurableCommandExecutionResult> {
  if (input.action.status !== "approved" || input.action.executionStatus !== "approved") {
    return {
      action: input.action,
      rejection: {
        code: "proposal_not_approved",
        message: "Command proposal must be durably approved before execution.",
        proposalId: input.action.id,
        retryable: false,
      },
      runOutcome: "rejected",
    };
  }

  const structuredAction = await persistCommandProposal(input.repository, {
    ...input.action,
    actionId: input.action.actionId ?? input.action.id,
    runId: input.action.runId ?? `command_run_${input.action.id}`,
    executionStatus: input.action.executionStatus ?? "approved",
    status: input.action.status,
  });
  await ensureAgentRunForCommand(input.repository, structuredAction);

  await input.onProposalPersisted?.(structuredAction);
  const proposalCreatedAudit: RunAuditEvent = {
    id: `audit_${structuredAction.id}_proposal_created`,
    runId: structuredAction.runId ?? structuredAction.id,
    projectId: structuredAction.projectId,
    type: "status_transition",
    message: `Durable command proposal created: ${structuredAction.command ?? structuredAction.title}`,
    metadata: {
      actionId: structuredAction.id,
      executable: structuredAction.executable,
      argv: structuredAction.argv,
      cwd: structuredAction.cwd,
      validationPlanId: structuredAction.validationPlanId,
      to: "approved",
    },
    createdAt: structuredAction.updatedAt ?? structuredAction.createdAt,
  };
  await input.repository.saveRunAuditEvent(proposalCreatedAudit);

  try {
    const response = await runProjectCommand({
      proposalId: structuredAction.id,
      projectId: structuredAction.projectId,
      runId: structuredAction.runId ?? `command_run_${structuredAction.id}`,
      actionId: structuredAction.actionId,
      validationPlanId: structuredAction.validationPlanId,
      rootResolutionRevision: structuredAction.rootResolutionRevision,
      indexRevision: structuredAction.indexRevision,
      projectRoot: input.projectRoot,
      cwd: structuredAction.cwd ?? input.projectRoot,
      executable: structuredAction.executable ?? "",
      argv: structuredAction.argv ?? [],
      environmentPolicyId: structuredAction.environmentPolicyId,
      explicitApproval: structuredAction.status === "approved",
      timeoutMs: structuredAction.timeoutMs,
      maxOutputBytes: structuredAction.maxOutputBytes,
    });

    const loadedState = await input.repository.loadWorkspace();
    const loadedAction =
      loadedState.toolActions.find((candidate) => candidate.id === structuredAction.id) ?? structuredAction;
    const loadedResult = findDurableCommandResult({
      action: loadedAction,
      expectedResultId: response.executionResultId,
      state: loadedState,
    });
    if (!loadedResult) {
      await terminalizeCommandOwnedRun(input.repository, loadedAction, "error");
      const finalState = await input.repository.loadWorkspace().catch(() => loadedState);
      return {
        action: loadedAction,
        loadedState: finalState,
        rejection: createDurableStateConsistencyRejection(
          structuredAction.id,
          `Native command ${structuredAction.id} completed without a matching durable Project Brain result.`,
        ),
        runOutcome: "error",
      };
    }

    const runOutcome = mapDurableCommandStateToOutcome(loadedAction, loadedResult);
    await terminalizeCommandOwnedRun(input.repository, loadedAction, runOutcome, loadedResult);
    const finalState = await input.repository.loadWorkspace().catch(() => loadedState);

    return {
      action: loadedAction,
      toolResult: loadedResult,
      loadedState: finalState,
      runOutcome,
    };
  } catch (caught) {
    const rejection = isCommandRejection(caught) ? caught : undefined;
    const message = rejection?.message ?? (caught instanceof Error ? caught.message : "Unknown backend command error.");
    const loadedState = await input.repository.loadWorkspace().catch(() => undefined);
    const loadedAction =
      loadedState?.toolActions.find((candidate) => candidate.id === structuredAction.id) ?? structuredAction;
    const loadedResult =
      (loadedAction.lastExecutionResultId
        ? loadedState?.toolResults.find((candidate) => candidate.id === loadedAction.lastExecutionResultId)
        : undefined);
    const runOutcome = rejection
      ? mapRejectionToOutcome(rejection, loadedAction, loadedResult)
      : inferFailureOutcome(loadedAction, loadedResult, message);
    if (shouldTerminalizeCommandRunAfterRejection(rejection, runOutcome, loadedResult)) {
      try {
        await terminalizeCommandOwnedRun(input.repository, loadedAction, runOutcome, loadedResult, rejection);
      } catch (error) {
        throw createDurableFinalizationRejection(
          structuredAction.id,
          error instanceof Error ? error.message : "Command run terminalization failed.",
        );
      }
    }

    return {
      action: loadedAction,
      toolResult: loadedResult,
      rejection,
      loadedState,
      alreadyTerminal: rejection?.code === "proposal_terminal",
      runOutcome,
    };
  }
}

export function createToolExecutionResultFromResponse(
  action: ToolActionProposal,
  response: Awaited<ReturnType<typeof runProjectCommand>>,
): ToolExecutionResult {
  const succeeded = !response.timedOut && response.exitCode === 0;
  const output = [response.stdout, response.stderr].filter(Boolean).join("\n\n");
  return createToolExecutionResult({
    id: response.executionResultId,
    projectId: action.projectId,
    runId: action.runId,
    proposalId: action.id,
    actionId: action.id,
    taskId: action.taskId,
    actionType: action.type,
    status: succeeded ? "success" : "error",
    summary: succeeded
      ? `Command succeeded: ${response.command}`
      : `Command failed: ${response.command}`,
    output,
    stdout: response.stdout,
    stderr: response.stderr,
    stdoutTruncated: response.outputTruncated && Boolean(response.stdout),
    stderrTruncated: response.outputTruncated && Boolean(response.stderr),
    exitCode: response.exitCode,
    durationMs: Number(response.durationMs),
    terminationReason: response.terminationReason,
    startedAt: action.startedAt,
    finishedAt: new Date().toISOString(),
    error: succeeded ? undefined : output || response.terminationReason,
    path: response.cwd,
    createdAt: new Date().toISOString(),
  });
}

export function createValidationPlanCommandUpdate(input: {
  command: ValidationPlanCommandRecord;
  result: DurableCommandExecutionResult;
}): ValidationPlanCommandRecord {
  return {
    ...input.command,
    proposalId: input.result.action.id,
    resultId: input.result.toolResult?.id ?? input.command.resultId,
    status: mapOutcomeToValidationCommandStatus(input.result.runOutcome, input.result.toolResult),
  };
}

export function mapOutcomeToValidationCommandStatus(
  outcome: DurableCommandExecutionResult["runOutcome"],
  result?: ToolExecutionResult,
): ValidationPlanCommandRecord["status"] {
  if (outcome === "timed_out") return "timed_out";
  if (outcome === "cancelled") return "cancelled";
  if (outcome === "interrupted") return "interrupted";
  if (outcome === "unavailable") return "unavailable";
  if (outcome === "error") return "failed";
  if (!result) return "failed";
  return result.status === "success" ? "passed" : "failed";
}

function inferFailureOutcome(
  action: ToolActionProposal,
  result: ToolExecutionResult | undefined,
  message: string,
): DurableCommandExecutionResult["runOutcome"] {
  const durableOutcome = mapCommandExecutionStatusToOutcome(action.executionStatus);
  if (durableOutcome) return durableOutcome;
  if (action.executionStatus === "unavailable") return "unavailable";
  if (action.executionStatus === "cancelled") return "cancelled";
  if (action.executionStatus === "timed_out") return "timed_out";
  if (result?.terminationReason === "spawn_error") return "unavailable";
  if (result?.terminationReason === "timeout") return "timed_out";
  if (result?.status === "success") return "succeeded";
  if (result?.status === "error") return "failed";
  if (/not executable|not found|unavailable|spawn/i.test(message)) return "unavailable";
  return "error";
}

export function isCommandRejection(value: unknown): value is CommandRejection {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CommandRejection>;
  return typeof candidate.code === "string" && typeof candidate.message === "string";
}

function mapRejectionToOutcome(
  rejection: CommandRejection,
  action?: ToolActionProposal,
  result?: ToolExecutionResult,
): DurableCommandExecutionResult["runOutcome"] {
  switch (rejection.code) {
    case "run_interrupted":
      return "interrupted";
    case "proposal_terminal":
      if (action && result) return mapDurableCommandStateToOutcome(action, result);
      if (action) return mapCommandExecutionStatusToOutcome(action.executionStatus) ?? "error";
      return "error";
    case "proposal_not_approved":
      return "rejected";
    case "unsupported_command":
      return "unavailable";
    case "risk_not_approved":
      return "rejected";
    case "proposal_already_running":
      return "error";
    case "durable_finalization_failed":
      return "error";
    default:
      return "error";
  }
}

function shouldTerminalizeCommandRunAfterRejection(
  rejection: CommandRejection | undefined,
  outcome: DurableCommandExecutionResult["runOutcome"],
  result?: ToolExecutionResult,
): boolean {
  if (result || outcome === "error") return true;
  if (!rejection) return false;
  if (rejection.code === "proposal_terminal") return false;
  return isTerminalNoResultOutcome(outcome);
}

function isTerminalNoResultOutcome(outcome: DurableCommandExecutionResult["runOutcome"]): boolean {
  return outcome === "unavailable" || outcome === "rejected" || outcome === "cancelled" || outcome === "interrupted";
}

async function terminalizeCommandOwnedRun(
  repository: ProjectBrainRepository,
  action: ToolActionProposal,
  outcome: DurableCommandExecutionResult["runOutcome"],
  result?: ToolExecutionResult,
  rejection?: CommandRejection,
): Promise<void> {
  if (!action.runId) return;
  const run = await repository.getAgentRun(action.runId).catch(() => null);
  if (!run) return;
  if (run.status === "done" || run.status === "failed" || run.status === "interrupted") return;
  const completedAt = result?.finishedAt ?? result?.createdAt ?? action.finishedAt ?? new Date().toISOString();
  const terminalStatus: AgentRunRecord["status"] =
    outcome === "succeeded" ? "done" : outcome === "interrupted" ? "interrupted" : "failed";
  const summary = createCommandRunTerminalSummary(action, outcome, result);
  await repository.updateAgentRunStatus(action.runId, {
    status: terminalStatus,
    summary: rejection ? `${summary} Reason: ${rejection.code}.` : summary,
    pipelineSummary: rejection ? `terminal_rejection:${rejection.code}` : run.pipelineSummary,
    completedAt,
    updatedAt: completedAt,
  });
}

function createCommandRunTerminalSummary(
  action: ToolActionProposal,
  outcome: DurableCommandExecutionResult["runOutcome"],
  result?: ToolExecutionResult,
): string {
  const command = action.command ?? action.title;
  if (outcome === "succeeded") return `Command completed: ${command}`;
  if (outcome === "unavailable") return `Command unavailable: ${command}. ${result?.terminationReason ?? "unavailable"}`;
  if (outcome === "timed_out") return `Command timed out: ${command}.`;
  if (outcome === "cancelled") return `Command cancelled: ${command}.`;
  if (outcome === "interrupted") return `Command interrupted: ${command}.`;
  if (outcome === "rejected") return `Command rejected: ${command}.`;
  if (outcome === "error") return `Command ended with durable-state error: ${command}.`;
  return `Command failed: ${command}.`;
}

function findDurableCommandResult(input: {
  action: ToolActionProposal;
  expectedResultId?: string;
  state: ProjectBrainState;
}): ToolExecutionResult | undefined {
  return (
    (input.expectedResultId
      ? input.state.toolResults.find((candidate) => candidate.id === input.expectedResultId)
      : undefined) ??
    (input.action.lastExecutionResultId
      ? input.state.toolResults.find((candidate) => candidate.id === input.action.lastExecutionResultId)
      : undefined)
  );
}

function mapDurableCommandStateToOutcome(
  action: ToolActionProposal,
  result: ToolExecutionResult,
): DurableCommandExecutionResult["runOutcome"] {
  const actionOutcome = mapCommandExecutionStatusToOutcome(action.executionStatus);
  if (actionOutcome) return actionOutcome;
  if (result.terminationReason === "timeout") return "timed_out";
  if (result.terminationReason === "spawn_error") return "unavailable";
  if (result.terminationReason === "cancelled") return "cancelled";
  if (result.terminationReason === "interrupted") return "interrupted";
  return result.status === "success" ? "succeeded" : "failed";
}

function mapCommandExecutionStatusToOutcome(
  status: ToolActionProposal["executionStatus"],
): DurableCommandExecutionResult["runOutcome"] | undefined {
  switch (status) {
    case "succeeded":
      return "succeeded";
    case "failed":
      return "failed";
    case "timed_out":
      return "timed_out";
    case "unavailable":
      return "unavailable";
    case "cancelled":
      return "cancelled";
    case "interrupted":
      return "interrupted";
    case "rejected":
      return "rejected";
    default:
      return undefined;
  }
}

function createDurableStateConsistencyRejection(proposalId: string, message: string): CommandRejection {
  return {
    code: "durable_state_inconsistent",
    message,
    proposalId,
    retryable: false,
  };
}

function createDurableFinalizationRejection(proposalId: string, reason: string): CommandRejection {
  return {
    code: "durable_finalization_failed",
    message: `Command-owned AgentRun could not be durably finalized: ${reason}`,
    proposalId,
    retryable: true,
  };
}

async function ensureAgentRunForCommand(
  repository: ProjectBrainRepository,
  action: ToolActionProposal,
): Promise<void> {
  if (!action.runId) return;
  const existing = await repository.getAgentRun(action.runId).catch(() => null);
  if (existing) return;
  const timestamp = action.approvedAt ?? action.updatedAt ?? action.createdAt ?? new Date().toISOString();
  const run: AgentRunRecord = {
    id: action.runId,
    projectId: action.projectId,
    instruction: action.command ?? action.title,
    intent: "code",
    mode: "default",
    status: "applying_changes",
    summary: "Command execution run created for durable native authority verification.",
    accessProfileId: "ask_for_approval",
    pipelineMode: "default",
    pipelineSummary: "Durable command execution.",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await repository.saveAgentRun(run);
}
