import type {
  AccessProfileId,
  AgentRunRecord,
  LocalModelSettings,
  ProjectBrainState,
  ProjectRecord,
  ToolActionType,
  ToolExecutionResult,
} from "../types";
import {
  createAutonomousRoleProfiles,
  selectRoleModelProfile,
  type AutonomousRoleId,
  type AutonomousRoleModelProfile,
} from "./roleModelProfiles";
import type { H1ModelProfile } from "../hardware/h1ModelProfile";

export type AutonomousRunStatus =
  | "draft"
  | "waiting_approval"
  | "queued"
  | "running"
  | "paused"
  | "interrupted"
  | "completed"
  | "completed_with_limitations"
  | "failed"
  | "blocked"
  | "cancelled";

export type AutonomousTaskNodeStatus =
  | "draft"
  | "waiting_approval"
  | "queued"
  | "ready"
  | "running"
  | "waiting_validation"
  | "waiting_review"
  | "repair_required"
  | "succeeded"
  | "failed"
  | "blocked"
  | "interrupted"
  | "cancelled"
  | "invalidated";

export type AutonomousRequirementStatus = "pending" | "implemented" | "validated" | "failed" | "blocked";

export type AutonomousRequirement = {
  id: string;
  text: string;
  mandatory: boolean;
  source: "user_prompt" | "derived";
  coveredByTaskIds: string[];
  status: AutonomousRequirementStatus;
};

export type AutonomousTaskNode = {
  id: string;
  parentId?: string;
  type: "goal" | "phase" | "task" | "leaf";
  title: string;
  description: string;
  status: AutonomousTaskNodeStatus;
  roleId: AutonomousRoleId;
  requirementIds: string[];
  dependsOn: string[];
  attempt: number;
  maxAttempts: number;
  depth: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  operationEvidence?: AutonomousOperationEvidence[];
  reviewerDecision?: AutonomousReviewerDecision;
  validationResultId?: string;
  reviewResultId?: string;
  repairOfTaskId?: string;
  baselineHash?: string;
  evidenceSummary?: string;
  blocker?: string;
};

export type AutonomousApprovalGrant = {
  id: string;
  projectRoot: string;
  accessProfileId: AccessProfileId;
  permittedOperations: ToolActionType[];
  allowedPaths: string[];
  deniedPaths: string[];
  allowedCommands: string[];
  maxFilesChanged: number;
  maxTaskCount: number;
  maxAttemptsPerLeaf: number;
  approvedAt: string;
  approvedBy: "user";
  evidence: string;
};

export type AutonomousCheckpoint = {
  id: string;
  runId: string;
  taskId?: string;
  type:
    | "scope_approved"
    | "task_claimed"
    | "task_checkpointed"
    | "task_failed"
    | "paused"
    | "resumed"
    | "interrupted"
    | "cancelled"
    | "completed"
    | "blocked";
  graphVersion: number;
  createdAt: string;
  summary: string;
  evidenceIds: string[];
  taskState?: AutonomousTaskNodeStatus;
  requirementStates?: Array<{ id: string; status: AutonomousRequirementStatus }>;
  operationEvidence?: AutonomousOperationEvidence[];
  validationResultIds?: string[];
  reviewerResultId?: string;
  modelRequestIds?: string[];
  nextReadyTaskIds?: string[];
};

export type AutonomousModelCallLedgerEntry = {
  id: string;
  roleId: AutonomousRoleId;
  modelId: string;
  providerId?: string;
  endpointUrl?: string;
  status: "scheduled" | "completed" | "failed" | "blocked";
  taskId?: string;
  startedAt: string;
  completedAt?: string;
  promptTokenEstimate: number;
  outputTokenBudget: number;
  reason?: string;
};

export type AutonomousOperationEvidence = {
  actionId: string;
  actionType: ToolActionType;
  approvedCommandCategory?: string;
  baselineHash?: string;
  command?: string;
  cwd?: string;
  exitCode?: number;
  observedHashes?: Record<string, string>;
  operationId: string;
  projectRoot: string;
  proposalContentHash?: string;
  relativePaths: string[];
  resultId?: string;
  status: "succeeded" | "failed" | "timed_out" | "cancelled" | "interrupted" | "ambiguous";
  summary: string;
  terminal: boolean;
};

export type AutonomousReviewerDecision = {
  id: string;
  decision: "pass" | "repair_required" | "blocked";
  summary: string;
  evidenceIds: string[];
  modelRequestId?: string;
};

export type AutonomousRunPayload = {
  kind: "cluex.autonomousRun";
  version: 1;
  runId: string;
  projectId: string;
  goal: string;
  status: AutonomousRunStatus;
  roleProfiles: AutonomousRoleModelProfile[];
  requirements: AutonomousRequirement[];
  taskGraph: AutonomousTaskNode[];
  approvalGrant?: AutonomousApprovalGrant;
  checkpoints: AutonomousCheckpoint[];
  modelCallLedger: AutonomousModelCallLedgerEntry[];
  readyQueue: string[];
  graphVersion: number;
  activeModelJobCount: number;
  maxGraphDepth: number;
  maxLeafTasks: number;
  maxPlanRevisions: number;
  planRevisionCount: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  blocker?: string;
  finalEvidenceSummary?: string;
};

export type CreateAutonomousRunInput = {
  runId: string;
  project: ProjectRecord;
  instruction: string;
  settings: LocalModelSettings;
  nowIso: string;
  h1ProfilesByModelId?: Record<string, H1ModelProfile>;
  maxLeafTasks?: number;
};

export type SchedulerInput = {
  availableMemoryMb: number;
  promptTokenEstimate?: number;
  outputTokenBudget?: number;
};

export type LeafCompletionEvidence = {
  taskId: string;
  validationPassed: boolean;
  reviewerPassed: boolean;
  validationResultId: string;
  reviewResultId: string;
  evidenceSummary: string;
  changedFileHashes: Record<string, string>;
  modelRequestIds?: string[];
  operationEvidence?: AutonomousOperationEvidence[];
  reviewerDecision?: AutonomousReviewerDecision;
  nowIso: string;
};

export function createAutonomousRunPayload(input: CreateAutonomousRunInput): AutonomousRunPayload {
  const requirements = createRequirements(input.instruction);
  const maxLeafTasks = clamp(input.maxLeafTasks ?? estimateLeafBudget(input.instruction), 20, 100);
  const taskGraph = createInitialTaskGraph({
    runId: input.runId,
    instruction: input.instruction,
    requirements,
    nowIso: input.nowIso,
    maxLeafTasks,
  });

  return {
    kind: "cluex.autonomousRun",
    version: 1,
    runId: input.runId,
    projectId: input.project.id,
    goal: input.instruction.trim(),
    status: "waiting_approval",
    roleProfiles: createAutonomousRoleProfiles(input.settings, input.nowIso, input.h1ProfilesByModelId),
    requirements,
    taskGraph,
    approvalGrant: undefined,
    checkpoints: [],
    modelCallLedger: [],
    readyQueue: [],
    graphVersion: 1,
    activeModelJobCount: 0,
    maxGraphDepth: 4,
    maxLeafTasks,
    maxPlanRevisions: 2,
    planRevisionCount: 0,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };
}

export function createAutonomousAgentRunRecord(input: CreateAutonomousRunInput): AgentRunRecord {
  const payload = createAutonomousRunPayload(input);
  return {
    id: input.runId,
    projectId: input.project.id,
    instruction: input.instruction,
    intent: "code",
    mode: "autonomous",
    accessProfileId: input.settings.accessProfileId,
    status: "waiting_for_approval",
    summary: "Autonomous task graph is waiting for explicit scope approval.",
    pipelineMode: "autonomous",
    pipelineSummary: "Durable role-model task graph",
    payload: payload as unknown as Record<string, unknown>,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };
}

export function isAutonomousRunPayload(value: unknown): value is AutonomousRunPayload {
  return Boolean(value && typeof value === "object" && (value as { kind?: string }).kind === "cluex.autonomousRun");
}

export function approveAutonomousRun(
  payload: AutonomousRunPayload,
  grant: AutonomousApprovalGrant,
  nowIso: string,
): AutonomousRunPayload {
  assertTaskCountWithinGrant(payload, grant);
  const approvedGraph = payload.taskGraph.map((task) =>
    task.status === "waiting_approval" || task.status === "draft"
      ? { ...task, status: "queued" as AutonomousTaskNodeStatus, updatedAt: nowIso }
      : task,
  );
  const next = withCheckpoint(
    {
      ...payload,
      status: "queued",
      approvalGrant: grant,
      taskGraph: approvedGraph,
      updatedAt: nowIso,
    },
    {
      type: "scope_approved",
      createdAt: nowIso,
      summary: "User approved autonomous scope and side-effect policy.",
      evidenceIds: [grant.id],
    },
  );
  return recomputeReadyQueue(next, { availableMemoryMb: Number.POSITIVE_INFINITY });
}

export function createApprovalGrant(input: {
  id: string;
  projectRoot: string;
  accessProfileId: AccessProfileId;
  permittedOperations: ToolActionType[];
  allowedPaths: string[];
  deniedPaths?: string[];
  allowedCommands?: string[];
  maxFilesChanged?: number;
  maxTaskCount?: number;
  maxAttemptsPerLeaf?: number;
  approvedAt: string;
  evidence: string;
}): AutonomousApprovalGrant {
  return {
    id: input.id,
    projectRoot: input.projectRoot,
    accessProfileId: input.accessProfileId,
    permittedOperations: [...input.permittedOperations],
    allowedPaths: input.allowedPaths.map(normalizePolicyPath),
    deniedPaths: (input.deniedPaths ?? []).map(normalizePolicyPath),
    allowedCommands: input.allowedCommands ?? [],
    maxFilesChanged: input.maxFilesChanged ?? 10,
    maxTaskCount: input.maxTaskCount ?? 100,
    maxAttemptsPerLeaf: input.maxAttemptsPerLeaf ?? 2,
    approvedAt: input.approvedAt,
    approvedBy: "user",
    evidence: input.evidence,
  };
}

export function recomputeReadyQueue(
  payload: AutonomousRunPayload,
  scheduler: SchedulerInput,
): AutonomousRunPayload {
  if (
    !payload.approvalGrant ||
    payload.status === "paused" ||
    payload.status === "cancelled" ||
    payload.status === "interrupted" ||
    payload.status === "blocked" ||
    payload.status === "failed"
  ) {
    return { ...payload, readyQueue: [] };
  }

  if (payload.taskGraph.some((task) => task.status === "running")) {
    return { ...payload, readyQueue: [] };
  }

  const readyIds: string[] = [];
  const taskById = new Map(payload.taskGraph.map((task) => [task.id, task]));
  const nextGraph = payload.taskGraph.map((task) => {
    if (task.type !== "leaf" || (task.status !== "queued" && task.status !== "ready")) {
      return task;
    }

    const dependencyStates = task.dependsOn.map((id) => taskById.get(id)?.status);
    const dependencyFailed = dependencyStates.some((status) =>
      status === "failed" || status === "blocked" || status === "cancelled" || status === "interrupted",
    );
    if (dependencyFailed) {
      return {
        ...task,
        blocker: "A dependency failed or was interrupted.",
        status: "blocked" as const,
      };
    }

    const dependenciesMet = dependencyStates.every((status) => status === "succeeded");
    if (!dependenciesMet) {
      return { ...task, status: "queued" as const };
    }

    if (task.attempt >= task.maxAttempts) {
      return {
        ...task,
        blocker: "Task exceeded autonomous repair attempts.",
        status: "blocked" as const,
      };
    }

    const selection = selectRoleModelProfile(payload.roleProfiles, {
      roleId: task.roleId,
      activeModelJobCount: payload.activeModelJobCount,
      availableMemoryMb: scheduler.availableMemoryMb,
      promptTokenEstimate: scheduler.promptTokenEstimate ?? 1_000,
      outputTokenBudget: scheduler.outputTokenBudget ?? 1_000,
    });
    if (selection.status === "blocked") {
      return { ...task, status: "blocked" as const, blocker: selection.reason };
    }

    readyIds.push(task.id);
    return { ...task, status: "ready" as const, blocker: undefined };
  });

  return { ...payload, taskGraph: nextGraph, readyQueue: readyIds, updatedAt: payload.updatedAt };
}

export function claimNextReadyLeaf(
  payload: AutonomousRunPayload,
  scheduler: SchedulerInput & { nowIso: string },
): AutonomousRunPayload {
  const withReadyQueue = recomputeReadyQueue(payload, scheduler);
  const taskId = withReadyQueue.readyQueue[0];
  if (!taskId) {
    return withReadyQueue;
  }

  const task = withReadyQueue.taskGraph.find((item) => item.id === taskId);
  if (!task) {
    return withReadyQueue;
  }

  const selected = selectRoleModelProfile(withReadyQueue.roleProfiles, {
    roleId: task.roleId,
    activeModelJobCount: withReadyQueue.activeModelJobCount,
    availableMemoryMb: scheduler.availableMemoryMb,
    promptTokenEstimate: scheduler.promptTokenEstimate ?? 1_000,
    outputTokenBudget: scheduler.outputTokenBudget ?? 1_000,
  });
  if (selected.status === "blocked") {
    return blockRun(withReadyQueue, selected.reason, scheduler.nowIso);
  }

  const nextGraph = withReadyQueue.taskGraph.map((item) =>
    item.id === taskId
      ? {
          ...item,
          status: "running" as const,
          attempt: item.attempt + 1,
          startedAt: scheduler.nowIso,
          updatedAt: scheduler.nowIso,
        }
      : item,
  );

  const scheduledCall: AutonomousModelCallLedgerEntry = {
    id: stableId("call", withReadyQueue.runId, taskId, `${task.attempt + 1}`),
    roleId: task.roleId,
    modelId: selected.profile.modelId,
    providerId: selected.profile.providerId,
    endpointUrl: selected.profile.endpointUrl,
    status: "scheduled",
    taskId,
    startedAt: scheduler.nowIso,
    promptTokenEstimate: scheduler.promptTokenEstimate ?? 1_000,
    outputTokenBudget: scheduler.outputTokenBudget ?? 1_000,
  };

  return withCheckpoint(
    {
      ...withReadyQueue,
      status: "running",
      taskGraph: nextGraph,
      readyQueue: [],
      activeModelJobCount: 1,
      modelCallLedger: [...withReadyQueue.modelCallLedger, scheduledCall],
      updatedAt: scheduler.nowIso,
    },
    {
      type: "task_claimed",
      taskId,
      createdAt: scheduler.nowIso,
      summary: `Claimed ${task.title} for ${task.roleId}.`,
      evidenceIds: [scheduledCall.id],
    },
  );
}

export function completeLeafWithEvidence(
  payload: AutonomousRunPayload,
  evidence: LeafCompletionEvidence,
): AutonomousRunPayload {
  const task = payload.taskGraph.find((item) => item.id === evidence.taskId);
  if (!task) {
    return blockRun(payload, `Task ${evidence.taskId} does not exist.`, evidence.nowIso);
  }

  const operationEvidence = evidence.operationEvidence ?? [];
  const reviewerDecision = evidence.reviewerDecision ?? {
    decision: evidence.reviewerPassed ? "pass" : "repair_required",
    evidenceIds: [evidence.reviewResultId],
    id: evidence.reviewResultId,
    summary: evidence.evidenceSummary,
  };
  const hasTerminalOperationEvidence =
    operationEvidence.length > 0 &&
    operationEvidence.every((item) => item.terminal && item.status === "succeeded");
  const passed = evidence.validationPassed && evidence.reviewerPassed && hasTerminalOperationEvidence;
  if (!passed) {
    return markLeafForRepair(payload, task, evidence);
  }

  const nextGraph = payload.taskGraph.map((item) =>
    item.id === evidence.taskId
      ? {
          ...item,
          status: "succeeded" as const,
          validationResultId: evidence.validationResultId,
          reviewResultId: evidence.reviewResultId,
          operationEvidence,
          reviewerDecision,
          baselineHash: hashChangedFiles(evidence.changedFileHashes),
          evidenceSummary: evidence.evidenceSummary,
          completedAt: evidence.nowIso,
          updatedAt: evidence.nowIso,
        }
      : item,
  );
  const completedRequirementIds = new Set(task.requirementIds);
  const nextRequirements = payload.requirements.map((requirement) =>
    completedRequirementIds.has(requirement.id)
      ? {
          ...requirement,
          status: "validated" as const,
        }
      : requirement,
  );
  const nextLedger = payload.modelCallLedger.map((entry) =>
    entry.taskId === evidence.taskId && entry.status === "scheduled"
      ? { ...entry, status: "completed" as const, completedAt: evidence.nowIso }
      : entry,
  );
  const next = withCheckpoint(
    {
      ...payload,
      activeModelJobCount: 0,
      taskGraph: nextGraph,
      requirements: nextRequirements,
      modelCallLedger: nextLedger,
      updatedAt: evidence.nowIso,
    },
    {
      type: "task_checkpointed",
      taskId: evidence.taskId,
      createdAt: evidence.nowIso,
      summary: evidence.evidenceSummary,
      evidenceIds: [
        evidence.validationResultId,
        evidence.reviewResultId,
        ...operationEvidence.map((item) => item.resultId ?? item.operationId),
      ],
      modelRequestIds: evidence.modelRequestIds,
      operationEvidence,
      requirementStates: nextRequirements.map((requirement) => ({ id: requirement.id, status: requirement.status })),
      reviewerResultId: evidence.reviewResultId,
      taskState: "succeeded",
      validationResultIds: [evidence.validationResultId],
    },
  );
  return validateFinalCompletion(recomputeReadyQueue(next, { availableMemoryMb: Number.POSITIVE_INFINITY }), evidence.nowIso);
}

export function pauseAutonomousRun(payload: AutonomousRunPayload, nowIso: string): AutonomousRunPayload {
  return withCheckpoint(
    {
      ...payload,
      status: "paused",
      readyQueue: [],
      updatedAt: nowIso,
    },
    {
      type: "paused",
      createdAt: nowIso,
      summary: "User paused autonomous execution.",
      evidenceIds: [],
    },
  );
}

export function resumeAutonomousRun(
  payload: AutonomousRunPayload,
  scheduler: SchedulerInput & { nowIso: string },
): AutonomousRunPayload {
  if (!payload.approvalGrant) {
    return payload;
  }
  const graphForResume = payload.taskGraph.map((task) =>
    task.status === "interrupted"
      ? {
          ...task,
          blocker: undefined,
          status: "queued" as const,
          updatedAt: scheduler.nowIso,
        }
      : task,
  );
  return withCheckpoint(
    recomputeReadyQueue(
      {
        ...payload,
        activeModelJobCount: 0,
        blocker: undefined,
        taskGraph: graphForResume,
        status: "queued",
        updatedAt: scheduler.nowIso,
      },
      scheduler,
    ),
    {
      type: "resumed",
      createdAt: scheduler.nowIso,
      summary: "User resumed autonomous execution from durable checkpoint.",
      evidenceIds: [],
    },
  );
}

export function cancelAutonomousRun(payload: AutonomousRunPayload, nowIso: string): AutonomousRunPayload {
  return withCheckpoint(
    {
      ...payload,
      status: "cancelled",
      readyQueue: [],
      activeModelJobCount: 0,
      taskGraph: payload.taskGraph.map((task) =>
        task.status === "running" || task.status === "ready" || task.status === "queued"
          ? { ...task, status: "cancelled", updatedAt: nowIso }
          : task,
      ),
      updatedAt: nowIso,
    },
    {
      type: "cancelled",
      createdAt: nowIso,
      summary: "User cancelled autonomous execution.",
      evidenceIds: [],
    },
  );
}

export function recoverAutonomousRunsOnStartup(
  state: ProjectBrainState,
  nowIso: string,
): ProjectBrainState {
  return {
    ...state,
    agentRuns: state.agentRuns.map((run) => {
      if (!isAutonomousRunPayload(run.payload) || !["running", "queued"].includes(run.payload.status)) {
        return run;
      }
      const recoveredPayload = withCheckpoint(
        {
          ...run.payload,
          status: "interrupted",
          activeModelJobCount: 0,
          readyQueue: [],
          modelCallLedger: run.payload.modelCallLedger.map((entry) =>
            entry.status === "scheduled"
              ? {
                  ...entry,
                  completedAt: nowIso,
                  reason: "Interrupted during startup recovery.",
                  status: "failed" as const,
                }
              : entry,
          ),
          taskGraph: run.payload.taskGraph.map((task) =>
            task.status === "running"
              ? { ...task, status: "interrupted" as const, updatedAt: nowIso, blocker: "Interrupted before checkpoint." }
              : task,
          ),
          blocker: "Recovered from startup with no replay.",
          updatedAt: nowIso,
        },
        {
          type: "interrupted",
          createdAt: nowIso,
          summary: "Startup recovery marked in-flight autonomous work interrupted with no replay.",
          evidenceIds: [],
          taskState: "interrupted",
        },
      );
      return {
        ...run,
        status: "interrupted",
        summary: "Autonomous run recovered as interrupted; no side effects were replayed.",
        payload: recoveredPayload as unknown as Record<string, unknown>,
        updatedAt: nowIso,
      };
    }),
  };
}

export function assertGrantAllowsAction(
  grant: AutonomousApprovalGrant | undefined,
  action: { type: ToolActionType; relativePath?: string; command?: string },
) {
  if (!grant) {
    throw new Error("Autonomous side effect requires an approval grant.");
  }
  if (!grant.permittedOperations.includes(action.type)) {
    throw new Error(`${action.type} is outside the approved autonomous policy.`);
  }
  if (action.relativePath) {
    const normalized = normalizePolicyPath(action.relativePath);
    if (grant.deniedPaths.some((path) => normalized.startsWith(path))) {
      throw new Error(`${action.relativePath} is explicitly denied by the approval grant.`);
    }
    if (!grant.allowedPaths.some((path) => normalized === path || normalized.startsWith(`${path}/`))) {
      throw new Error(`${action.relativePath} is outside the approved project paths.`);
    }
  }
  if (action.command && grant.allowedCommands.length > 0) {
    const command = action.command.trim().toLowerCase();
    if (!grant.allowedCommands.some((allowed) => command.startsWith(allowed.toLowerCase()))) {
      throw new Error(`${action.command} is outside approved commands.`);
    }
  }
}

export function validateFinalCompletion(payload: AutonomousRunPayload, nowIso: string): AutonomousRunPayload {
  const mandatoryRequirementsValidated = payload.requirements
    .filter((requirement) => requirement.mandatory)
    .every((requirement) => requirement.status === "validated");
  const leafTasks = payload.taskGraph.filter((task) => task.type === "leaf");
  const leavesComplete =
    leafTasks.length > 0 &&
    leafTasks.every(
      (task) =>
        task.status === "succeeded" &&
        Boolean(task.validationResultId) &&
        Boolean(task.reviewResultId) &&
        task.operationEvidence?.some((item) => item.terminal && item.status === "succeeded"),
    );

  if (!mandatoryRequirementsValidated || !leavesComplete) {
    return payload;
  }

  return withCheckpoint(
    {
      ...payload,
      status: "completed",
      readyQueue: [],
      activeModelJobCount: 0,
      completedAt: nowIso,
      updatedAt: nowIso,
      finalEvidenceSummary: `${leafTasks.length} leaf task(s) completed with validation and reviewer evidence.`,
    },
    {
      type: "completed",
      createdAt: nowIso,
      summary: "All mandatory autonomous requirements passed validation and review.",
      evidenceIds: leafTasks.flatMap((task) => [task.validationResultId, task.reviewResultId].filter(Boolean) as string[]),
    },
  );
}

export function blockAutonomousRun(
  payload: AutonomousRunPayload,
  reason: string,
  nowIso: string,
): AutonomousRunPayload {
  return blockRun(payload, reason, nowIso);
}

function createRequirements(instruction: string): AutonomousRequirement[] {
  const chunks = instruction
    .split(/(?:\r?\n|,|;|\band\b|\. |\d+[\).\s]+|- |\* )/i)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 97);
  const normalized = chunks.length ? chunks : [instruction.trim() || "Complete the requested work."];
  return normalized.map((text, index) => ({
    id: stableId("req", text, `${index}`),
    text,
    mandatory: true,
    source: index === 0 ? "user_prompt" : "derived",
    coveredByTaskIds: [],
    status: "pending",
  }));
}

function createInitialTaskGraph(input: {
  runId: string;
  instruction: string;
  requirements: AutonomousRequirement[];
  nowIso: string;
  maxLeafTasks: number;
}): AutonomousTaskNode[] {
  const goalId = stableId("goal", input.runId);
  const phaseId = stableId("phase", input.runId, "implementation");
  const leafCount = clamp(input.requirements.length + 3, 4, input.maxLeafTasks);
  const leafTitles = [
    "Extract requirements",
    "Plan safe implementation",
    ...input.requirements.map((requirement) => `Implement: ${requirement.text}`),
    "Validate and review final state",
  ].slice(0, leafCount);

  const leaves: AutonomousTaskNode[] = leafTitles.map((title, index) => {
    const requirement = input.requirements[Math.max(0, Math.min(input.requirements.length - 1, index - 2))];
    const id = stableId("leaf", input.runId, `${index}`, title);
    const dependsOn = index === 0 ? [] : [stableId("leaf", input.runId, `${index - 1}`, leafTitles[index - 1])];
    return {
      id,
      parentId: phaseId,
      type: "leaf",
      title,
      description: title,
      status: "waiting_approval",
      roleId: index < 2 ? "planner" : index === leafTitles.length - 1 ? "reviewer" : "coder",
      requirementIds: requirement ? [requirement.id] : [],
      dependsOn,
      attempt: 0,
      maxAttempts: 2,
      depth: 2,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  });

  input.requirements.forEach((requirement) => {
    requirement.coveredByTaskIds = leaves.filter((leaf) => leaf.requirementIds.includes(requirement.id)).map((leaf) => leaf.id);
    requirement.status = requirement.coveredByTaskIds.length > 0 ? "implemented" : "pending";
  });

  return [
    {
      id: goalId,
      type: "goal",
      title: input.instruction.slice(0, 80) || "Autonomous task",
      description: input.instruction,
      status: "waiting_approval",
      roleId: "planner",
      requirementIds: input.requirements.map((requirement) => requirement.id),
      dependsOn: [],
      attempt: 0,
      maxAttempts: 1,
      depth: 0,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    },
    {
      id: phaseId,
      parentId: goalId,
      type: "phase",
      title: "Safe implementation phase",
      description: "Execute approved work as sequential, checkpointed leaves.",
      status: "waiting_approval",
      roleId: "planner",
      requirementIds: input.requirements.map((requirement) => requirement.id),
      dependsOn: [],
      attempt: 0,
      maxAttempts: 1,
      depth: 1,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    },
    ...leaves,
  ];
}

function markLeafForRepair(
  payload: AutonomousRunPayload,
  task: AutonomousTaskNode,
  evidence: LeafCompletionEvidence,
): AutonomousRunPayload {
  if (task.attempt >= task.maxAttempts) {
    const failedGraph = payload.taskGraph.map((item) => {
      if (item.id === task.id) {
        return {
          ...item,
          blocker: `${task.title} exceeded repair attempts.`,
          evidenceSummary: evidence.evidenceSummary,
          operationEvidence: evidence.operationEvidence ?? [],
          reviewResultId: evidence.reviewResultId,
          reviewerDecision: evidence.reviewerDecision,
          status: "failed" as const,
          updatedAt: evidence.nowIso,
          validationResultId: evidence.validationResultId,
        };
      }
      if (item.dependsOn.includes(task.id)) {
        return {
          ...item,
          blocker: "A dependency failed.",
          status: "blocked" as const,
          updatedAt: evidence.nowIso,
        };
      }
      return item;
    });
    return withCheckpoint(
      {
        ...payload,
        activeModelJobCount: 0,
        blocker: `${task.title} exceeded repair attempts.`,
        modelCallLedger: payload.modelCallLedger.map((entry) =>
          entry.taskId === task.id && entry.status === "scheduled"
            ? { ...entry, status: "failed" as const, completedAt: evidence.nowIso, reason: evidence.evidenceSummary }
            : entry,
        ),
        readyQueue: [],
        status: "blocked",
        taskGraph: failedGraph,
        updatedAt: evidence.nowIso,
      },
      {
        type: "task_failed",
        taskId: task.id,
        createdAt: evidence.nowIso,
        summary: `${task.title} exceeded repair attempts.`,
        evidenceIds: [evidence.validationResultId, evidence.reviewResultId],
        modelRequestIds: evidence.modelRequestIds,
        operationEvidence: evidence.operationEvidence ?? [],
        requirementStates: payload.requirements.map((requirement) => ({ id: requirement.id, status: requirement.status })),
        reviewerResultId: evidence.reviewResultId,
        taskState: "failed",
        validationResultIds: [evidence.validationResultId],
      },
    );
  }
  const nextGraph = payload.taskGraph.map((item) =>
    item.id === task.id
      ? {
          ...item,
          blocker: "One automatic repair attempt is queued from observed validation/reviewer evidence.",
          operationEvidence: evidence.operationEvidence ?? [],
          reviewerDecision: evidence.reviewerDecision,
          status: "queued" as const,
          validationResultId: evidence.validationResultId,
          reviewResultId: evidence.reviewResultId,
          evidenceSummary: evidence.evidenceSummary,
          updatedAt: evidence.nowIso,
        }
      : item,
  );
  const repairQueued = recomputeReadyQueue(
    {
      ...payload,
      status: "queued",
      activeModelJobCount: 0,
      taskGraph: nextGraph,
      modelCallLedger: payload.modelCallLedger.map((entry) =>
        entry.taskId === task.id && entry.status === "scheduled"
          ? { ...entry, status: "failed" as const, completedAt: evidence.nowIso, reason: evidence.evidenceSummary }
          : entry,
      ),
      updatedAt: evidence.nowIso,
    },
    { availableMemoryMb: Number.POSITIVE_INFINITY },
  );
  return withCheckpoint(
    repairQueued,
    {
      type: "task_failed",
      taskId: task.id,
      createdAt: evidence.nowIso,
      summary: evidence.evidenceSummary,
      evidenceIds: [evidence.validationResultId, evidence.reviewResultId],
      modelRequestIds: evidence.modelRequestIds,
      operationEvidence: evidence.operationEvidence ?? [],
      requirementStates: payload.requirements.map((requirement) => ({ id: requirement.id, status: requirement.status })),
      reviewerResultId: evidence.reviewResultId,
      taskState: "queued",
      validationResultIds: [evidence.validationResultId],
    },
  );
}

function blockRun(payload: AutonomousRunPayload, reason: string, nowIso: string): AutonomousRunPayload {
  return withCheckpoint(
    {
      ...payload,
      status: "blocked",
      readyQueue: [],
      activeModelJobCount: 0,
      blocker: reason,
      modelCallLedger: payload.modelCallLedger.map((entry) =>
        entry.status !== "completed" && entry.status !== "failed" && entry.status !== "blocked"
          ? { ...entry, completedAt: nowIso, reason, status: "failed" as const }
          : entry,
      ),
      taskGraph: payload.taskGraph.map((task) =>
        task.status === "running"
          ? { ...task, blocker: reason, status: "blocked" as const, updatedAt: nowIso }
          : task,
      ),
      updatedAt: nowIso,
    },
    {
      type: "blocked",
      createdAt: nowIso,
      summary: reason,
      evidenceIds: [],
      requirementStates: payload.requirements.map((requirement) => ({ id: requirement.id, status: requirement.status })),
    },
  );
}

function withCheckpoint(
  payload: AutonomousRunPayload,
  checkpoint: Omit<AutonomousCheckpoint, "id" | "runId" | "graphVersion">,
): AutonomousRunPayload {
  const graphVersion = payload.graphVersion + 1;
  return {
    ...payload,
    graphVersion,
    checkpoints: [
      ...payload.checkpoints,
      {
        ...checkpoint,
        id: stableId("checkpoint", payload.runId, `${graphVersion}`, checkpoint.type, checkpoint.taskId ?? ""),
        runId: payload.runId,
        graphVersion,
      },
    ],
  };
}

function assertTaskCountWithinGrant(payload: AutonomousRunPayload, grant: AutonomousApprovalGrant) {
  const taskCount = payload.taskGraph.filter((task) => task.type === "leaf").length;
  if (taskCount > grant.maxTaskCount) {
    throw new Error(`Autonomous plan has ${taskCount} leaf tasks, above approved limit ${grant.maxTaskCount}.`);
  }
}

function estimateLeafBudget(instruction: string): number {
  const words = instruction.trim().split(/\s+/).filter(Boolean).length;
  if (words > 80) return 60;
  if (words > 30) return 30;
  return 20;
}

function normalizePolicyPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

function hashChangedFiles(files: Record<string, string>): string {
  return stableId("baseline", ...Object.entries(files).sort().flat());
}

function stableId(prefix: string, ...parts: string[]): string {
  const input = parts.join("|");
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(16)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
