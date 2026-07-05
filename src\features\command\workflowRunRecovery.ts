import type {
  AgentRunDurableStatus,
  AgentRunRecord,
  ProjectBrainState,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
} from "../../types";
import type { CurrentTaskRun, TaskRunPhase } from "../task-workspace/taskRunState";
import type { AgentRunStatus } from "../../agents/agentStateMachine";

function toTaskRunPhase(status: AgentRunDurableStatus): TaskRunPhase {
  switch (status) {
    case "created":
    case "classifying":
      return "understanding";
    case "selecting_context":
    case "planning":
    case "proposing_changes":
      return "planning";
    case "waiting_for_approval":
    case "paused":
      return "waiting_for_approval";
    case "queued":
      return "queued_safely";
    case "applying_changes":
    case "running":
      return "working";
    case "validating":
      return "validating";
    case "summarizing":
      return "summarizing";
    case "done":
      return "done";
    case "failed":
    case "interrupted":
    case "blocked":
    case "cancelled":
      return "failed";
  }
}

function toAgentRunStatus(status: AgentRunDurableStatus): AgentRunStatus {
  switch (status) {
    case "created":
    case "classifying":
      return "classifying";
    case "selecting_context":
      return "selecting_context";
    case "planning":
      return "planning";
    case "proposing_changes":
      return "proposing_changes";
    case "waiting_for_approval":
    case "paused":
    case "queued":
      return "waiting_for_approval";
    case "applying_changes":
    case "running":
      return "applying_changes";
    case "validating":
      return "validating";
    case "summarizing":
      return "summarizing";
    case "done":
      return "done";
    case "failed":
    case "interrupted":
    case "blocked":
    case "cancelled":
      return "failed";
  }
}

function extractActionIdsFromAuditEvents(events: RunAuditEvent[]): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    const actionId = typeof event.metadata?.actionId === "string" ? event.metadata.actionId : undefined;
    if (actionId) {
      ids.add(actionId);
    }
    const actionIds = Array.isArray(event.metadata?.actionIds) ? event.metadata.actionIds : [];
    for (const value of actionIds) {
      if (typeof value === "string") {
        ids.add(value);
      }
    }
  }
  return Array.from(ids);
}

export function getLatestProjectRun(brain: ProjectBrainState, projectId: string): AgentRunRecord | null {
  const runs = brain.agentRuns
    .filter((run) => run.projectId === projectId)
    .slice()
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  return runs[0] ?? null;
}

export function isRunActivelyExecuting(status: AgentRunRecord["status"]): boolean {
  return (
    status === "created" ||
    status === "classifying" ||
    status === "selecting_context" ||
    status === "planning" ||
    status === "proposing_changes" ||
    status === "waiting_for_approval" ||
    status === "queued" ||
    status === "running" ||
    status === "applying_changes" ||
    status === "validating" ||
    status === "summarizing"
  );
}

export function getLatestActiveProjectRun(brain: ProjectBrainState, projectId: string): AgentRunRecord | null {
  const runs = brain.agentRuns
    .filter((run) => run.projectId === projectId && isRunActivelyExecuting(run.status))
    .slice()
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  return runs[0] ?? null;
}

export function reconstructCurrentTaskRunFromBrain(input: {
  brain: ProjectBrainState;
  projectId: string;
}): CurrentTaskRun | null {
  const run = getLatestActiveProjectRun(input.brain, input.projectId);
  if (!run) {
    return null;
  }

  const auditEvents = input.brain.runAuditEvents
    .filter((event) => event.projectId === input.projectId && event.runId === run.id)
    .slice()
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const fileChanges = input.brain.fileChangeProposals.filter((change) => change.projectId === input.projectId && change.runId === run.id);
  const validationResults = input.brain.validationResults
    .filter((result) => result.projectId === input.projectId && result.runId === run.id)
    .slice()
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const actionIds = Array.from(
    new Set([
      ...extractActionIdsFromAuditEvents(auditEvents),
      ...fileChanges.map((change) => change.actionId ?? inferLegacyActionId(change.id)),
    ]),
  );
  const resultIds = input.brain.toolResults
    .filter((result) => result.projectId === input.projectId && actionIds.includes(result.actionId))
    .map((result) => result.id);

  return {
    id: run.id,
    projectId: run.projectId,
    intent: run.intent,
    instruction: run.instruction,
    mode: run.mode,
    accessProfileId: run.accessProfileId ?? "ask_for_approval",
    agentStatus: toAgentRunStatus(run.status),
    status: toTaskRunPhase(run.status),
    actionIds,
    auditEvents,
    fileChanges,
    resultIds,
    createdTaskIds: [],
    pipelineMode: run.pipelineMode,
    retryCount: 0,
    summary: run.summary,
    validationSummary: validationResults[0]?.summary,
    startedAt: run.createdAt,
    lastActivityAt: run.updatedAt,
  };
}

export function inferLegacyActionId(fileChangeId: string): string {
  return fileChangeId.replace(/^file_change_/, "");
}

export function hasTerminalAuditEvent(events: RunAuditEvent[], runId: string): boolean {
  return events.some(
    (event) =>
      event.runId === runId &&
      (event.type === "run_completed" || event.type === "run_failed"),
  );
}

export function hasFinalSummaryAuditEvent(events: RunAuditEvent[], runId: string): boolean {
  return events.some((event) => event.runId === runId && event.type === "final_summary_created");
}

export function hasProjectSelectionDrift(input: {
  currentRun: CurrentTaskRun | null;
  selectedProjectId?: string;
}): boolean {
  return Boolean(
    input.currentRun &&
      input.selectedProjectId &&
      input.currentRun.projectId !== input.selectedProjectId,
  );
}

export function findUnresolvedWorkflowReferences(input: {
  actions: ToolActionProposal[];
  currentActionIds: string[];
  fileChanges: Array<{ actionId?: string; id: string }>;
  results: ToolExecutionResult[];
}): string[] {
  const actionIds = new Set(input.actions.map((action) => action.id));
  const problems: string[] = [];

  for (const actionId of input.currentActionIds) {
    if (!actionIds.has(actionId)) {
      problems.push(`currentRun.actionId missing: ${actionId}`);
    }
  }

  for (const change of input.fileChanges) {
    const actionId = change.actionId ?? inferLegacyActionId(change.id);
    if (!actionIds.has(actionId)) {
      problems.push(`fileChange.actionId missing: ${actionId}`);
    }
  }

  for (const result of input.results) {
    if (!actionIds.has(result.actionId)) {
      problems.push(`toolResult.actionId missing: ${result.actionId}`);
    }
  }

  return problems;
}
