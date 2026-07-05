import type { AgentActionReview } from "../../agentLoop";
import type {
  AccessProfileId,
  CluexTask,
  FileChangeProposal,
  RunAuditEvent,
  TaskIntent,
  ToolActionProposal,
  ToolExecutionResult,
} from "../../types";
import type { VisibleAgentMode } from "../../app/visibleModes";
import type { AgentPlan, AgentRunStatus } from "../../agents/agentStateMachine";
import type { AgentModeId } from "../../agents/modePipelines";
import type { LocalRolePipelineResult, RoleAttempt, RoleTranscriptEvent } from "../../agents/modelOrchestrator";
import type { RepoContextSelection } from "../../agents/repoContextSelector";
import type { TestFailureAnalysis } from "../../agents/testAnalyzer";
import type { ValidationLoopPlan } from "../../agents/validationLoop";

export type TaskRunPhase =
  | "idle"
  | "understanding"
  | "planning"
  | "checking_permissions"
  | "waiting_for_approval"
  | "working"
  | "queued_safely"
  | "validating"
  | "done"
  | "summarizing"
  | "failed";

export type TaskStepStatus = "waiting" | "running" | "done" | "blocked" | "failed";

export type TaskProgressStep = {
  id:
    | "understanding"
    | "planning"
    | "permissions"
    | "safe_changes"
    | "validation"
    | "summary";
  label: string;
  status: TaskStepStatus;
  detail: string;
};

export type ApprovalCardModel = {
  actionLabel: string;
  fileList: string[];
  id: string;
  title: string;
  reason: string;
  risk: string;
  detailLabel: string;
};

export type TaskPanelVisibility = {
  showPlan: boolean;
  showApprovals: boolean;
  showDiff: boolean;
  showTerminal: boolean;
  showOutput: boolean;
};

export type CurrentTaskRun = {
  id: string;
  projectId: string;
  intent: TaskIntent;
  instruction: string;
  mode: VisibleAgentMode;
  accessProfileId: AccessProfileId;
  agentStatus: AgentRunStatus;
  status: TaskRunPhase;
  actionIds: string[];
  auditEvents: RunAuditEvent[];
  fileChanges: FileChangeProposal[];
  resultIds: string[];
  createdTaskIds: string[];
  plan?: AgentPlan;
  pipelineMode?: AgentModeId;
  pipelineAttempts?: RoleAttempt[];
  pipelineArtifacts?: LocalRolePipelineResult["artifacts"];
  pipelineEvents?: RoleTranscriptEvent[];
  pipelineErrors?: string[];
  pipelineFallbacks?: string[];
  repoContext?: RepoContextSelection;
  retryCount: number;
  rawModelOutput?: string;
  summary?: string;
  testAnalysis?: TestFailureAnalysis;
  validationPlan?: ValidationLoopPlan;
  validationSummary?: string;
  startedAt: string;
  lastActivityAt: string;
};

export type ConversationActivityItem = {
  id: string;
  label: string;
  detail: string;
  status: "waiting" | "running" | "done" | "failed";
};

type ProgressInput = {
  phase: TaskRunPhase;
  hasPlan: boolean;
  pendingApprovals: number;
  approvedOrQueuedActions: number;
  commandResults: ToolExecutionResult[];
  hasFinalOutput: boolean;
  hasError: boolean;
};

export function createTaskProgressSteps(input: ProgressInput): TaskProgressStep[] {
  const hasValidation = input.commandResults.length > 0;
  const validationFailed = input.commandResults.some((result) => result.status === "error");

  return [
    {
      id: "understanding",
      label: "Understanding task",
      status: statusFor(input.phase, "understanding", input.hasError),
      detail:
        input.phase === "idle"
          ? "Waiting for an instruction."
          : input.hasError
            ? "Could not reach the local model."
            : "Instruction captured.",
    },
    {
      id: "planning",
      label: "Planning changes",
      status: input.hasPlan ? "done" : statusFor(input.phase, "planning", input.hasError),
      detail: input.hasPlan ? "Plan created." : "Cluex will turn the task into concrete steps.",
    },
    {
      id: "permissions",
      label: "Checking permissions",
      status:
        input.pendingApprovals > 0
          ? "blocked"
          : input.approvedOrQueuedActions > 0
            ? "done"
            : statusFor(input.phase, "checking_permissions", input.hasError),
      detail:
        input.pendingApprovals > 0
          ? "Needs approval before continuing."
          : input.approvedOrQueuedActions > 0
            ? "Safe proposals were queued according to access settings."
            : "No file or command proposal has been queued yet.",
    },
    {
      id: "safe_changes",
      label: "Applying safe changes / waiting for approval",
      status:
        input.pendingApprovals > 0
          ? "blocked"
          : input.approvedOrQueuedActions > 0
            ? "running"
            : statusFor(input.phase, "queued_safely", input.hasError),
      detail:
        input.pendingApprovals > 0
          ? "Review the approval card below."
          : input.approvedOrQueuedActions > 0
            ? "Queued safely; execution still follows existing guards."
            : "No changes are being applied yet.",
    },
    {
      id: "validation",
      label: "Running validation",
      status: validationFailed ? "failed" : hasValidation ? "done" : statusFor(input.phase, "validating", input.hasError),
      detail: validationFailed
        ? "A validation command reported an error."
        : hasValidation
          ? "Validation result recorded."
          : "Tests have not run yet.",
    },
    {
      id: "summary",
      label: "Summarizing result",
      status: input.hasFinalOutput ? "done" : statusFor(input.phase, "summarizing", input.hasError),
      detail: input.hasFinalOutput ? "Latest result is available." : "Final report is not ready yet.",
    },
  ];
}

export function createApprovalCardModel(action: ToolActionProposal): ApprovalCardModel {
  const isCommand = action.type === "run_command";
  const displayPath = action.displayPath ?? action.rawPath ?? action.path;
  const fileList = displayPath ? [displayPath] : [];
  const writeVerb = action.type === "write_file" ? "edit" : action.type === "read_file" ? "read" : "run";
  return {
    actionLabel:
      action.type === "write_file"
        ? "View diff before write"
        : action.type === "run_command"
          ? "Review command"
          : "Review file read",
    fileList,
    id: action.id,
    title: isCommand
      ? "Cluex wants to run a command"
      : `Cluex wants to ${writeVerb} ${fileList.length || 1} file${fileList.length === 1 ? "" : "s"}`,
    reason: action.reason || "No reason provided.",
    risk: action.permissionRisk ?? "medium",
    detailLabel: isCommand ? action.command ?? "View command" : displayPath ?? "View details",
  };
}

export function getTaskPanelVisibility(input: {
  tasksCount: number;
  actions: ToolActionProposal[];
  commandResults: ToolExecutionResult[];
  latestOutput?: ToolExecutionResult;
}): TaskPanelVisibility {
  return {
    showPlan: input.tasksCount > 0,
    showApprovals: input.actions.some((action) => action.status === "pending"),
    showDiff: input.actions.some((action) => action.type === "write_file"),
    showTerminal: input.commandResults.length > 0,
    showOutput: Boolean(input.latestOutput),
  };
}

export function summarizeAutomaticParseResult(input: {
  planCreated: boolean;
  actionReview: AgentActionReview | null;
  queuedActionCount: number;
}): string {
  const parts: string[] = [];
  if (input.planCreated) {
    parts.push("Plan created automatically.");
  }
  if (input.actionReview) {
    parts.push(
      `${input.queuedActionCount} action${input.queuedActionCount === 1 ? "" : "s"} queued for the approval flow.`,
    );
    if (input.actionReview.invalidActions.length > 0) {
      parts.push(`${input.actionReview.invalidActions.length} proposed action${input.actionReview.invalidActions.length === 1 ? "" : "s"} need debug review.`);
    }
  }
  return parts.join(" ") || "No structured plan or tool action was found; raw output is in Advanced details.";
}

export function createCurrentTaskRun(input: {
  accessProfileId: AccessProfileId;
  id?: string;
  instruction: string;
  intent: TaskIntent;
  mode: VisibleAgentMode;
  projectId: string;
}): CurrentTaskRun {
  return {
    id: input.id ?? `run_${Date.now().toString(36)}`,
    projectId: input.projectId,
    intent: input.intent,
    instruction: input.instruction.trim(),
    mode: input.mode,
    accessProfileId: input.accessProfileId,
    agentStatus: "classifying",
    status: "understanding",
    actionIds: [],
    auditEvents: [],
    fileChanges: [],
    resultIds: [],
    createdTaskIds: [],
    retryCount: 0,
    startedAt: new Date().toISOString(),
    lastActivityAt: new Date().toISOString(),
  };
}

export function createConversationActivityItems(input: {
  actions: ToolActionProposal[];
  commandResults: ToolExecutionResult[];
  hasError: boolean;
  run: CurrentTaskRun;
}): ConversationActivityItem[] {
  const pendingApprovals = input.actions.filter((action) => action.status === "pending").length;
  const hasAppliedChanges =
    input.actions.some((action) => action.status === "executed") ||
    input.run.fileChanges.some((change) => change.status === "applied");
  const hasValidation = input.commandResults.length > 0 || Boolean(input.run.validationSummary);
  const validationFailed = input.commandResults.some((result) => result.status === "error");
  const terminalStatus =
    input.run.status === "done"
      ? "done"
      : input.run.status === "failed"
        ? "failed"
        : input.run.status === "waiting_for_approval"
          ? "running"
          : "waiting";

  const items: ConversationActivityItem[] = [
    {
      id: "received",
      label: "Received",
      detail: "Captured your request and created a local run record.",
      status: "done",
    },
    {
      id: "understanding_request",
      label: "Understanding the request",
      detail: "Classifying the task and checking the active project.",
      status: mapActivityStatus({
        error: input.hasError,
        run: input.run,
        statuses: ["classifying", "resolving_project"],
      }),
    },
    {
      id: "reading_project",
      label: "Reading the active project",
      detail: input.run.repoContext?.summary ?? "Selecting the smallest useful project context.",
      status: mapActivityStatus({
        error: input.hasError,
        run: input.run,
        statuses: ["selecting_context"],
        doneWhen: Boolean(input.run.repoContext),
      }),
    },
    {
      id: "planning",
      label: "Planning",
      detail: input.run.plan?.summary ?? "Turning the request into a bounded local plan.",
      status: mapActivityStatus({
        error: input.hasError,
        run: input.run,
        statuses: ["planning"],
        doneWhen: Boolean(input.run.plan),
      }),
    },
    {
      id: "preparing_changes",
      label: "Preparing changes",
      detail:
        input.actions.length > 0
          ? `${input.actions.length} action${input.actions.length === 1 ? "" : "s"} prepared.`
          : "Preparing safe file or command proposals.",
      status: mapActivityStatus({
        error: input.hasError,
        run: input.run,
        statuses: ["proposing_changes", "retrying"],
        doneWhen: input.actions.length > 0 || hasAppliedChanges,
      }),
    },
    {
      id: "waiting_for_approval",
      label: "Waiting for approval",
      detail:
        pendingApprovals > 0
          ? `${pendingApprovals} action${pendingApprovals === 1 ? "" : "s"} need approval before continuing.`
          : "No approval is blocking the run right now.",
      status:
        pendingApprovals > 0
          ? "running"
          : input.run.status === "waiting_for_approval"
            ? terminalStatus
            : input.actions.length > 0
              ? "done"
              : "waiting",
    },
    {
      id: "applying_changes",
      label: "Applying changes",
      detail: hasAppliedChanges ? "Approved changes were applied inside the project boundary." : "No changes applied yet.",
      status: mapActivityStatus({
        error: input.hasError,
        run: input.run,
        statuses: ["applying_changes"],
        doneWhen: hasAppliedChanges,
      }),
    },
    {
      id: "validating",
      label: "Checking the result",
      detail: hasValidation
        ? input.run.validationSummary ?? "Validation output was recorded."
        : "Validation has not run yet.",
      status: validationFailed
        ? "failed"
        : mapActivityStatus({
            error: input.hasError,
            run: input.run,
            statuses: ["validating", "analyzing_failure"],
            doneWhen: hasValidation,
          }),
    },
    {
      id: "summarizing",
      label: "Summarizing",
      detail: input.run.summary ?? "Preparing the user-facing result.",
      status:
        input.run.status === "done"
          ? "done"
          : input.run.status === "failed"
            ? "failed"
            : mapActivityStatus({
                error: input.hasError,
                run: input.run,
                statuses: ["summarizing"],
              }),
    },
  ];

  if (input.run.status === "done") {
    items.push({
      id: "completed",
      label: "Completed",
      detail: input.run.summary ?? "Task completed.",
      status: "done",
    });
  }

  if (input.run.status === "failed") {
    items.push({
      id: "failed",
      label: "Failed",
      detail: input.run.summary ?? "The task stopped before completion.",
      status: "failed",
    });
  }

  return items;
}

export function getCurrentRunRecords(input: {
  actions: ToolActionProposal[];
  results: ToolExecutionResult[];
  run: CurrentTaskRun | null;
  tasks: CluexTask[];
}): {
  actions: ToolActionProposal[];
  commandResults: ToolExecutionResult[];
  latestOutput?: ToolExecutionResult;
  tasks: CluexTask[];
} {
  if (!input.run) {
    return {
      actions: [],
      commandResults: [],
      latestOutput: undefined,
      tasks: [],
    };
  }

  const actionIds = new Set(input.run.actionIds);
  const resultIds = new Set(input.run.resultIds);
  const taskIds = new Set(input.run.createdTaskIds);
  const actions = input.actions.filter((action) => actionIds.has(action.id));
  const results = input.results.filter(
    (result) => resultIds.has(result.id) || actionIds.has(result.actionId),
  );

  return {
    actions,
    commandResults: results.filter((result) => result.actionType === "run_command"),
    latestOutput: results[0],
    tasks: input.tasks.filter((task) => taskIds.has(task.id)),
  };
}

export function getVisibleActionsForIntent(
  _intent: TaskIntent,
  actions: ToolActionProposal[],
): ToolActionProposal[] {
  return actions;
}

function statusFor(
  phase: TaskRunPhase,
  target: Exclude<TaskRunPhase, "idle" | "failed" | "waiting_for_approval">,
  hasError: boolean,
): TaskStepStatus {
  if (hasError || phase === "failed") {
    return "failed";
  }

  if (phase === target) {
    return "running";
  }

  const order: TaskRunPhase[] = [
    "idle",
    "understanding",
    "planning",
    "checking_permissions",
    "working",
    "queued_safely",
    "validating",
    "summarizing",
    "done",
  ];
  return order.indexOf(phase) > order.indexOf(target) ? "done" : "waiting";
}

function mapActivityStatus(input: {
  error: boolean;
  run: CurrentTaskRun;
  statuses: AgentRunStatus[];
  doneWhen?: boolean;
}): "waiting" | "running" | "done" | "failed" {
  if (input.error || input.run.status === "failed" || input.run.agentStatus === "failed") {
    return "failed";
  }
  if (input.doneWhen) {
    return "done";
  }
  if (input.statuses.includes(input.run.agentStatus)) {
    return "running";
  }
  return input.run.status === "done" ? "done" : "waiting";
}
