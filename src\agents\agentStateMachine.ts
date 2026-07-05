import type { AgentRunDurableStatus, RunAuditEvent, ToolActionPermissionRisk } from "../types";
import type { UserIntent } from "./intentClassifier";

export type AgentRunStatus =
  | "idle"
  | "classifying"
  | "resolving_project"
  | "selecting_context"
  | "planning"
  | "proposing_changes"
  | "waiting_for_approval"
  | "applying_changes"
  | "validating"
  | "analyzing_failure"
  | "retrying"
  | "summarizing"
  | "done"
  | "failed";

export const agentRunStatusToDurableStatus = {
  idle: "created",
  classifying: "classifying",
  resolving_project: "classifying",
  selecting_context: "selecting_context",
  planning: "planning",
  proposing_changes: "proposing_changes",
  waiting_for_approval: "waiting_for_approval",
  applying_changes: "applying_changes",
  validating: "validating",
  analyzing_failure: "validating",
  retrying: "proposing_changes",
  summarizing: "summarizing",
  done: "done",
  failed: "failed",
} satisfies Record<AgentRunStatus, AgentRunDurableStatus>;

export function mapAgentRunStatusToDurableStatus(status: AgentRunStatus): AgentRunDurableStatus {
  return agentRunStatusToDurableStatus[status];
}

export function isDurableAgentRunTerminal(status: AgentRunDurableStatus): boolean {
  return status === "done" || status === "failed" || status === "interrupted";
}

export function shouldMarkDurableRunInterrupted(status: AgentRunDurableStatus): boolean {
  return !isDurableAgentRunTerminal(status);
}

export type AgentPlan = {
  id: string;
  runId: string;
  projectId: string;
  intent: UserIntent;
  summary: string;
  steps: Array<{
    label: string;
    status: "pending" | "in_progress" | "done" | "skipped" | "failed";
  }>;
  risk: ToolActionPermissionRisk;
  needsApproval: boolean;
};

export type AgentStateTransition = {
  from: AgentRunStatus;
  to: AgentRunStatus;
  message: string;
  auditEvent?: RunAuditEvent;
};

const statusTransitions: Record<AgentRunStatus, AgentRunStatus[]> = {
  idle: ["classifying", "failed"],
  classifying: ["resolving_project", "failed"],
  resolving_project: ["selecting_context", "planning", "failed"],
  selecting_context: ["planning", "failed"],
  planning: ["proposing_changes", "validating", "summarizing", "failed"],
  proposing_changes: ["waiting_for_approval", "applying_changes", "validating", "summarizing", "failed"],
  waiting_for_approval: ["applying_changes", "failed"],
  applying_changes: ["validating", "summarizing", "failed"],
  validating: ["analyzing_failure", "summarizing", "done", "failed"],
  analyzing_failure: ["retrying", "summarizing", "failed"],
  retrying: ["proposing_changes", "validating", "failed"],
  summarizing: ["done", "failed"],
  done: [],
  failed: [],
};

export function canTransitionAgentRunStatus(from: AgentRunStatus, to: AgentRunStatus): boolean {
  return statusTransitions[from].includes(to);
}

export function transitionAgentRunStatus(input: {
  from: AgentRunStatus;
  projectId: string;
  runId: string;
  to: AgentRunStatus;
}): AgentStateTransition {
  if (!canTransitionAgentRunStatus(input.from, input.to)) {
    throw new Error(`Invalid agent run transition: ${input.from} -> ${input.to}`);
  }

  const message = messageForStatus(input.to);
  const auditEvent: RunAuditEvent | undefined =
    input.to === "validating" || input.to === "summarizing" || input.to === "done" || input.to === "failed"
      ? {
          id: `audit_${Date.now().toString(36)}_${Math.random().toString(16).slice(2)}`,
          runId: input.runId,
          projectId: input.projectId,
          type: input.to === "validating" ? "validation_requested" : "validation_completed",
          message,
          createdAt: new Date().toISOString(),
          metadata: { status: input.to },
        }
      : undefined;

  return {
    from: input.from,
    to: input.to,
    message,
    auditEvent,
  };
}

export function createAgentPlan(input: {
  intent: UserIntent;
  projectId: string;
  risk: ToolActionPermissionRisk;
  runId: string;
  task: string;
}): AgentPlan {
  const isValidation = input.intent === "run_validation";
  const isCreateProject = input.intent === "create_project";
  const steps = isCreateProject
    ? ["Choose template", "Create local files", "Offer safe validation"]
    : isValidation
      ? ["Select safe validation command", "Run validation", "Summarize result"]
      : ["Select relevant files", "Plan the smallest safe change", "Validate after changes"];

  return {
    id: `plan_${input.runId}`,
    runId: input.runId,
    projectId: input.projectId,
    intent: input.intent,
    summary: `I will handle "${input.task.trim().slice(0, 80)}" in ${steps.length} steps.`,
    steps: steps.map((label, index) => ({
      label,
      status: index === 0 ? "in_progress" : "pending",
    })),
    risk: input.risk,
    needsApproval: input.risk !== "low",
  };
}

function messageForStatus(status: AgentRunStatus): string {
  const messages: Record<AgentRunStatus, string> = {
    idle: "Waiting for an instruction.",
    classifying: "Classifying the request.",
    resolving_project: "Resolving the active project.",
    selecting_context: "Selecting relevant project files.",
    planning: "Creating a short plan.",
    proposing_changes: "Preparing file change proposals.",
    waiting_for_approval: "Waiting for approval before continuing.",
    applying_changes: "Applying approved local changes.",
    validating: "Running safe validation.",
    analyzing_failure: "Analyzing validation failure.",
    retrying: "Retrying within the configured limit.",
    summarizing: "Summarizing the result.",
    done: "Run completed.",
    failed: "Run failed.",
  };
  return messages[status];
}

export type AgentRunState =
  | "received_goal"
  | "classified_intent"
  | "loaded_repo_context"
  | "analyzed_requirements"
  | "created_plan"
  | "plan_reviewed_or_auto_allowed"
  | "requested_reads"
  | "files_read"
  | "proposed_patch"
  | "diff_previewed"
  | "patch_approved_or_auto_allowed"
  | "patch_applied"
  | "validation_running"
  | "validation_analyzed"
  | "reviewer_checked"
  | "final_reported"
  | "failed";

const transitions: Record<AgentRunState, AgentRunState[]> = {
  received_goal: ["classified_intent", "failed"],
  classified_intent: ["loaded_repo_context", "failed"],
  loaded_repo_context: ["analyzed_requirements", "failed"],
  analyzed_requirements: ["created_plan", "failed"],
  created_plan: ["plan_reviewed_or_auto_allowed", "failed"],
  plan_reviewed_or_auto_allowed: ["requested_reads", "proposed_patch", "failed"],
  requested_reads: ["files_read", "failed"],
  files_read: ["proposed_patch", "failed"],
  proposed_patch: ["diff_previewed", "failed"],
  diff_previewed: ["patch_approved_or_auto_allowed", "failed"],
  patch_approved_or_auto_allowed: ["patch_applied", "failed"],
  patch_applied: ["validation_running", "failed"],
  validation_running: ["validation_analyzed", "failed"],
  validation_analyzed: ["reviewer_checked", "failed"],
  reviewer_checked: ["final_reported", "failed"],
  final_reported: [],
  failed: [],
};

export function canTransitionAgentRun(from: AgentRunState, to: AgentRunState): boolean {
  return transitions[from].includes(to);
}

export function getNextAgentRunStates(from: AgentRunState): AgentRunState[] {
  return transitions[from];
}
