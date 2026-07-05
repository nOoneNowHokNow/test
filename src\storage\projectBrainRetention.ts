import type { AgentRunRecord, ProjectBrainState, RunAuditEvent, ToolActionProposal } from "../types";
import { normalizeProjectBrainState } from "../projectBrain";

export type ProjectBrainRetentionPolicy = {
  maxMessages: number;
  maxConversations: number;
  maxRunAuditEvents: number;
  maxModelArtifacts: number;
  maxActivityEvents: number;
  maxCompletedRuns: number;
};

export const defaultProjectBrainRetentionPolicy: ProjectBrainRetentionPolicy = {
  maxMessages: 1_000,
  maxConversations: 200,
  maxRunAuditEvents: 2_000,
  maxModelArtifacts: 400,
  maxActivityEvents: 1_000,
  maxCompletedRuns: 500,
};

const activeRunStatuses = new Set<AgentRunRecord["status"]>([
  "created",
  "classifying",
  "selecting_context",
  "planning",
  "proposing_changes",
  "waiting_for_approval",
  "applying_changes",
  "validating",
  "summarizing",
  "interrupted",
]);

const activeActionStatuses = new Set<ToolActionProposal["status"]>([
  "pending",
  "approved",
  "previewed",
  "final_confirmed",
]);

export function applyProjectBrainRetention(
  state: ProjectBrainState,
  policy: ProjectBrainRetentionPolicy = defaultProjectBrainRetentionPolicy,
): ProjectBrainState {
  const normalized = normalizeProjectBrainState(state);
  const activeRunIds = new Set(normalized.agentRuns.filter((run) => activeRunStatuses.has(run.status)).map((run) => run.id));
  const recoveryActionRunIds = new Set(
    normalized.toolActions
      .filter((action) => activeActionStatuses.has(action.status) || isRecoveryCriticalAction(action))
      .map((action) => action.runId)
      .filter((runId): runId is string => Boolean(runId)),
  );
  for (const runId of recoveryActionRunIds) activeRunIds.add(runId);

  const conversationsById = new Set(
    takeNewest(normalized.conversations, policy.maxConversations, (item) => item.updatedAt).map((item) => item.id),
  );
  const activeProjectIds = new Set(normalized.projects.filter((project) => !project.archivedAt).map((project) => project.id));

  return {
    ...normalized,
    conversations: takeNewest(
      normalized.conversations.filter((conversation) => activeProjectIds.has(conversation.projectId)),
      policy.maxConversations,
      (item) => item.updatedAt,
    ),
    messages: takeNewest(
      normalized.messages.filter((message) => conversationsById.has(message.conversationId)),
      policy.maxMessages,
      (item) => item.createdAt,
    ),
    activityEvents: takeNewest(normalized.activityEvents, policy.maxActivityEvents, (item) => item.createdAt),
    agentRuns: retainRuns(normalized.agentRuns, activeRunIds, policy.maxCompletedRuns),
    runAuditEvents: retainAuditEvents(normalized.runAuditEvents, activeRunIds, policy.maxRunAuditEvents),
    modelArtifacts: takeNewest(normalized.modelArtifacts, policy.maxModelArtifacts, (item) => item.createdAt),
  };
}

function retainRuns(
  runs: AgentRunRecord[],
  activeRunIds: Set<string>,
  maxCompletedRuns: number,
): AgentRunRecord[] {
  const active = runs.filter((run) => activeRunIds.has(run.id));
  const historical = takeNewest(
    runs.filter((run) => !activeRunIds.has(run.id)),
    maxCompletedRuns,
    (item) => item.updatedAt,
  );
  return dedupeById([...active, ...historical]).sort(compareNewest((item) => item.updatedAt));
}

function retainAuditEvents(
  events: RunAuditEvent[],
  activeRunIds: Set<string>,
  maxRunAuditEvents: number,
): RunAuditEvent[] {
  const active = events.filter((event) => activeRunIds.has(event.runId) || isRecoveryCriticalAudit(event));
  const historical = takeNewest(
    events.filter((event) => !activeRunIds.has(event.runId) && !isRecoveryCriticalAudit(event)),
    maxRunAuditEvents,
    (item) => item.createdAt,
  );
  return dedupeById([...active, ...historical]).sort(compareNewest((item) => item.createdAt));
}

function takeNewest<T>(items: T[], limit: number, getDate: (item: T) => string | undefined): T[] {
  if (limit <= 0) return [];
  return [...items].sort(compareNewest(getDate)).slice(0, limit);
}

function compareNewest<T>(getDate: (item: T) => string | undefined) {
  return (left: T, right: T) => String(getDate(right) ?? "").localeCompare(String(getDate(left) ?? ""));
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

function isRecoveryCriticalAction(action: ToolActionProposal): boolean {
  return (
    action.recoveryStatus === "waiting_for_approval" ||
    action.recoveryStatus === "interrupted" ||
    action.executionStatus === "executing" ||
    action.batchExecutionStatus === "staging" ||
    action.batchExecutionStatus === "ready_to_publish"
  );
}

function isRecoveryCriticalAudit(event: RunAuditEvent): boolean {
  return event.type === "run_interrupted" || event.type === "file_change_approved";
}
