import { DEFAULT_COMMAND_TIMEOUT_MS } from "./commandGuards";
import type {
  CommandExecutionStatus,
  ToolActionProposal,
  ValidationAggregateStatus,
  ValidationPlanCommandRecord,
  ValidationPlanRecord,
} from "./types";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";

const terminalCommandStates = new Set<CommandExecutionStatus>([
  "succeeded",
  "failed",
  "timed_out",
  "unavailable",
  "cancelled",
  "interrupted",
  "rejected",
]);

const validTransitions: Record<CommandExecutionStatus, CommandExecutionStatus[]> = {
  draft: ["pending_approval", "approved", "rejected"],
  pending_approval: ["approved", "rejected"],
  approved: ["executing", "interrupted"],
  executing: ["succeeded", "failed", "timed_out", "unavailable", "cancelled", "interrupted"],
  succeeded: [],
  failed: [],
  timed_out: [],
  unavailable: [],
  cancelled: [],
  interrupted: [],
  rejected: [],
};

export function assertCommandTransition(
  from: CommandExecutionStatus | undefined,
  to: CommandExecutionStatus,
): void {
  const current = from ?? "draft";
  if (!validTransitions[current].includes(to)) {
    throw new Error(`Invalid command state transition: ${current} -> ${to}`);
  }
}

export function isTerminalCommandState(state: CommandExecutionStatus | undefined): boolean {
  return state ? terminalCommandStates.has(state) : false;
}

export function materializeApprovedCommandProposal(
  action: ToolActionProposal,
  patch?: Partial<ToolActionProposal>,
): ToolActionProposal {
  const now = new Date().toISOString();
  const nextExecutionStatus =
    action.executionStatus === "approved" ? action.executionStatus : action.status === "approved" ? "approved" : "pending_approval";
  if (action.executionStatus !== nextExecutionStatus) {
    assertCommandTransition(action.executionStatus, nextExecutionStatus);
  }
  return {
    ...action,
    ...patch,
    executable: patch?.executable ?? action.executable ?? "",
    argv: patch?.argv ?? action.argv ?? [],
    timeoutMs: patch?.timeoutMs ?? action.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
    maxOutputBytes: patch?.maxOutputBytes ?? action.maxOutputBytes ?? 64_000,
    executionAttempt: patch?.executionAttempt ?? action.executionAttempt ?? 0,
    executionStatus: nextExecutionStatus,
    approvedAt:
      nextExecutionStatus === "approved"
        ? patch?.approvedAt ?? action.approvedAt ?? now
        : patch?.approvedAt ?? action.approvedAt,
    updatedAt: now,
  };
}

export async function persistCommandProposal(
  repository: ProjectBrainRepository,
  action: ToolActionProposal,
): Promise<ToolActionProposal> {
  const nextAction = materializeApprovedCommandProposal(action);
  await repository.updateToolActionProposal(nextAction);
  return nextAction;
}

export async function persistValidationPlan(
  repository: ProjectBrainRepository,
  plan: ValidationPlanRecord,
  commands: ValidationPlanCommandRecord[],
): Promise<void> {
  await repository.saveValidationPlan(plan);
  for (const command of commands) {
    await repository.saveValidationPlanCommand(command);
  }
}

export type ValidationCommandCandidate = {
  id: string;
  command: string;
  executable?: string;
  argv?: string[];
  cwd?: string;
  groundedFrom?: string[];
  reason: string;
};

export function createValidationPlanCommandRecords(input: {
  candidates: ValidationCommandCandidate[];
  fallbackCwd: string;
  runId: string;
  timestamp: string;
  validationPlanId: string;
}): {
  commands: ValidationPlanCommandRecord[];
  excluded: Array<{ command: string; reason: string }>;
  selectedCommandIds: string[];
} {
  const commands = input.candidates.map((candidate, index): ValidationPlanCommandRecord => {
    const selected = index < 3;
    return {
      id: `validation_plan_command_${input.runId}_${candidate.id}`,
      validationPlanId: input.validationPlanId,
      command: candidate.command,
      executable: candidate.executable ?? "",
      argv: candidate.argv ?? [],
      cwd: candidate.cwd ?? input.fallbackCwd,
      grounding: candidate.groundedFrom ?? [],
      selectionReason: candidate.reason,
      exclusionReason: selected ? undefined : "command_limit_reached",
      riskClass: "low",
      status: selected ? "pending" : "excluded",
      kind: "other",
      selected,
      ordinal: index,
      createdAt: input.timestamp,
      updatedAt: input.timestamp,
    };
  });
  return {
    commands,
    excluded: commands
      .filter((command) => !command.selected)
      .map((command) => ({
        command: command.command,
        reason: command.exclusionReason ?? "command_limit_reached",
      })),
    selectedCommandIds: input.candidates.slice(0, 3).map((candidate) => candidate.id),
  };
}

export function createValidationAggregateStatus(input: {
  selectedCommands: ValidationPlanCommandRecord[];
}): ValidationAggregateStatus {
  const selected = input.selectedCommands.filter((command) => command.selected);
  if (selected.length === 0) {
    return "skipped";
  }
  if (selected.some((command) => command.status === "skipped_after_error")) {
    return "error";
  }
  if (selected.some((command) => command.status === "timed_out")) {
    return "timed_out";
  }
  if (selected.some((command) => command.status === "cancelled")) {
    return "cancelled";
  }
  if (selected.some((command) => command.status === "interrupted")) {
    return "interrupted";
  }
  if (
    selected.some(
      (command) =>
        command.status === "failed" ||
        command.status === "skipped_after_failure" ||
        command.status === "skipped_after_timeout" ||
        command.status === "skipped_after_cancellation",
    )
  ) {
    return "failed";
  }
  if (
    selected.every(
      (command) =>
        command.status === "unavailable" ||
        command.status === "excluded",
    )
  ) {
    return "unavailable";
  }
  if (selected.every((command) => command.status === "passed")) {
    return "passed";
  }
  if (
    selected.some((command) =>
      command.status === "not_started" ||
      command.status === "pending" ||
      command.status === "executing" ||
      command.status === "selected",
    )
  ) {
    return "running";
  }
  return "error";
}
