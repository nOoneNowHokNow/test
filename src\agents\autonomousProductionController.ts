import { reviewAgentActionOutput } from "../agentLoop";
import { stableContentHash } from "../contentIdentity";
import type { ProjectBrainRepository } from "../storage/projectBrainTypes";
import type {
  AgentRunRecord,
  ProjectRecord,
  ToolActionProposal,
  ToolExecutionResult,
} from "../types";
import {
  assertGrantAllowsAction,
  blockAutonomousRun,
  claimNextReadyLeaf,
  completeLeafWithEvidence,
  isAutonomousRunPayload,
  recomputeReadyQueue,
  validateFinalCompletion,
  type AutonomousOperationEvidence,
  type AutonomousReviewerDecision,
  type AutonomousRunPayload,
  type SchedulerInput,
} from "./autonomousTaskController";
import { selectRoleModelProfile, type AutonomousRoleId, type AutonomousRoleModelProfile } from "./roleModelProfiles";

export type AutonomousRoleExecutionRequest = {
  boundedContext: string;
  leafId: string;
  profile: AutonomousRoleModelProfile;
  roleId: AutonomousRoleId;
  runId: string;
};

export type AutonomousRoleExecutionResult = {
  durationMs: number;
  output: string;
  requestId: string;
  terminalState: "completed" | "failed" | "cancelled";
};

export type AutonomousReviewerRequest = {
  approvedScope: string;
  changedFiles: string[];
  leafObjective: string;
  operationEvidence: AutonomousOperationEvidence[];
  requirementIds: string[];
  validationEvidence: ToolExecutionResult[];
};

export type AutonomousProductionControllerResult = {
  payload: AutonomousRunPayload;
  run: AgentRunRecord;
  status: "blocked" | "completed" | "executed" | "idle" | "repair_required";
  summary: string;
};

export type AutonomousFileAuthority = (action: ToolActionProposal) => Promise<ToolExecutionResult>;
export type AutonomousCommandAuthority = (action: ToolActionProposal) => Promise<{
  action: ToolActionProposal;
  toolResult?: ToolExecutionResult;
  runOutcome: "succeeded" | "failed" | "timed_out" | "unavailable" | "cancelled" | "interrupted" | "rejected" | "error";
}>;

const SCHEDULABLE_RUN_STATUSES: ReadonlySet<AutonomousRunPayload["status"]> = new Set([
  "queued",
  "running",
  "completed_with_limitations",
]);
const MAX_AUTONOMOUS_ROLE_CALL_TIMEOUT_MS = 180_000;

export async function runNextAutonomousProductionLeaf(input: {
  commandAuthority: AutonomousCommandAuthority;
  fileAuthority: AutonomousFileAuthority;
  project: ProjectRecord;
  repository: ProjectBrainRepository;
  roleCaller: (request: AutonomousRoleExecutionRequest) => Promise<AutonomousRoleExecutionResult>;
  runId: string;
  scheduler: SchedulerInput & { nowIso: string };
  reviewer?: (request: AutonomousReviewerRequest) => Promise<AutonomousReviewerDecision>;
}): Promise<AutonomousProductionControllerResult> {
  const currentRun = await input.repository.getAgentRun(input.runId);
  if (!currentRun || !isAutonomousRunPayload(currentRun.payload)) {
    throw new Error(`Autonomous run ${input.runId} was not found in Project Brain.`);
  }

  if (!SCHEDULABLE_RUN_STATUSES.has(currentRun.payload.status)) {
    const payload = recomputeReadyQueue(currentRun.payload, input.scheduler);
    const run = await persistAutonomousRun(input.repository, currentRun, payload);
    return {
      payload,
      run,
      status: "idle",
      summary: `Autonomous run is ${currentRun.payload.status}; no new leaf was scheduled.`,
    };
  }

  let payload = recomputeReadyQueue(currentRun.payload, input.scheduler);
  if (!payload.approvalGrant) {
    payload = blockAutonomousPayload(payload, "Autonomous execution requires an approved scope grant.", input.scheduler.nowIso);
    const run = await persistAutonomousRun(input.repository, currentRun, payload);
    return { payload, run, status: "blocked", summary: payload.blocker ?? run.summary };
  }

  const claimed = claimNextReadyLeaf(payload, input.scheduler);
  const runningLeaf = claimed.taskGraph.find((task) => task.status === "running");
  if (!runningLeaf) {
    const blockedLeaf = claimed.taskGraph.find((task) => task.type === "leaf" && task.status === "blocked");
    const finalPayload =
      blockedLeaf && claimed.status !== "blocked"
        ? blockAutonomousRun(
            claimed,
            blockedLeaf.blocker ?? `Autonomous leaf ${blockedLeaf.title} is blocked.`,
            input.scheduler.nowIso,
          )
        : validateFinalCompletion(claimed, input.scheduler.nowIso);
    const run = await persistAutonomousRun(input.repository, currentRun, finalPayload);
    return {
      payload: finalPayload,
      run,
      status: finalPayload.status === "completed" ? "completed" : finalPayload.status === "blocked" ? "blocked" : "idle",
      summary: finalPayload.blocker ?? finalPayload.finalEvidenceSummary ?? "No dependency-ready autonomous leaf is available.",
    };
  }

  await persistAutonomousRun(input.repository, currentRun, claimed);
  const profileSelection = selectRoleModelProfile(claimed.roleProfiles, {
    roleId: runningLeaf.roleId,
    activeModelJobCount: 0,
    availableMemoryMb: input.scheduler.availableMemoryMb,
    outputTokenBudget: input.scheduler.outputTokenBudget ?? 1_000,
    promptTokenEstimate: input.scheduler.promptTokenEstimate ?? 1_000,
  });
  if (profileSelection.status === "blocked") {
    const blocked = blockAutonomousPayload(claimed, profileSelection.reason, input.scheduler.nowIso);
    const run = await persistAutonomousRun(input.repository, currentRun, blocked);
    return { payload: blocked, run, status: "blocked", summary: profileSelection.reason };
  }

  const boundedContext = buildBoundedLeafContext({
    payload: claimed,
    project: input.project,
    leafId: runningLeaf.id,
  });
  const roleStartedAt = Date.now();
  const roleResult = await withRoleCallerTimeout(
    input.roleCaller({
      boundedContext,
      leafId: runningLeaf.id,
      profile: profileSelection.profile,
      roleId: runningLeaf.roleId,
      runId: claimed.runId,
    }),
    {
      durationStartedAt: roleStartedAt,
      leafId: runningLeaf.id,
      profile: profileSelection.profile,
      roleId: runningLeaf.roleId,
      runId: claimed.runId,
    },
  );
  if (roleResult.terminalState !== "completed") {
    const blocked = blockAutonomousPayload(claimed, `${runningLeaf.roleId} model request did not complete.`, input.scheduler.nowIso);
    const run = await persistAutonomousRun(input.repository, currentRun, blocked);
    return { payload: blocked, run, status: "blocked", summary: blocked.blocker ?? "Role model failed." };
  }

  const actionReview = reviewAgentActionOutput(input.project, roleResult.output, currentRun.accessProfileId ?? "ask_for_approval");
  const executableActions = actionReview.proposals
    .filter((proposal) => proposal.type === "write_file" || proposal.type === "run_command")
    .map((proposal) => approveFromAutonomousGrant(proposal, claimed.runId, runningLeaf.id, input.scheduler.nowIso));
  if (executableActions.length === 0) {
    const blocked = blockAutonomousPayload(claimed, "Role model did not return a safe file or command proposal.", input.scheduler.nowIso);
    const run = await persistAutonomousRun(input.repository, currentRun, blocked);
    return { payload: blocked, run, status: "blocked", summary: blocked.blocker ?? "No safe proposal." };
  }

  const operationEvidence: AutonomousOperationEvidence[] = [];
  const validationResults: ToolExecutionResult[] = [];
  const changedFileHashes: Record<string, string> = {};

  for (const action of executableActions) {
    assertGrantAllowsAction(claimed.approvalGrant, {
      command: action.command,
      relativePath: action.displayPath ?? action.rawPath ?? action.path,
      type: action.type,
    });

    if (action.type === "write_file") {
      const result = await input.fileAuthority(action);
      const relativePath = action.displayPath ?? action.rawPath ?? action.path ?? "unknown";
      const observedHash = result.writtenContentHash;
      if (observedHash) {
        changedFileHashes[relativePath] = observedHash;
      }
      operationEvidence.push(createFileOperationEvidence(input.project, action, result, relativePath, observedHash));
      continue;
    }

    const commandResult = await input.commandAuthority(action);
    const result = commandResult.toolResult;
    operationEvidence.push(createCommandOperationEvidence(input.project, commandResult.action, result, commandResult.runOutcome));
    if (result) {
      validationResults.push(result);
    }
  }

  const validationPassed = validationResults.length > 0 && validationResults.every((result) => result.status === "success");
  const reviewerDecision = await decideReview({
    changedFileHashes,
    input,
    operationEvidence,
    runningLeaf,
    validationPassed,
    validationResults,
  });
  const completed = completeLeafWithEvidence(claimed, {
    changedFileHashes,
    evidenceSummary: reviewerDecision.summary,
    modelRequestIds: [roleResult.requestId, reviewerDecision.modelRequestId].filter(Boolean) as string[],
    nowIso: input.scheduler.nowIso,
    operationEvidence,
    reviewerDecision,
    reviewerPassed: reviewerDecision.decision === "pass",
    reviewResultId: reviewerDecision.id,
    taskId: runningLeaf.id,
    validationPassed,
    validationResultId: validationResults[0]?.id ?? `validation_missing_${runningLeaf.id}`,
  });
  const run = await persistAutonomousRun(input.repository, currentRun, completed);
  const completedLeaf = completed.taskGraph.find((task) => task.id === runningLeaf.id);
  const leafSucceeded = completedLeaf?.status === "succeeded";
  return {
    payload: completed,
    run,
    status: leafSucceeded ? "executed" : "repair_required",
    summary: reviewerDecision.summary,
  };
}

function approveFromAutonomousGrant(
  action: ToolActionProposal,
  runId: string,
  taskId: string,
  timestamp: string,
): ToolActionProposal {
  return {
    ...action,
    approvedAt: timestamp,
    executionStatus: action.type === "run_command" ? "approved" : action.executionStatus,
    runId,
    resolvedAt: timestamp,
    status: "approved",
    taskId,
    updatedAt: timestamp,
  };
}

async function persistAutonomousRun(
  repository: ProjectBrainRepository,
  currentRun: AgentRunRecord,
  payload: AutonomousRunPayload,
): Promise<AgentRunRecord> {
  const run: AgentRunRecord = {
    ...currentRun,
    completedAt: payload.completedAt,
    payload: payload as unknown as Record<string, unknown>,
    pipelineMode: "autonomous",
    pipelineSummary: "Production autonomous controller",
    status: autonomousStatusToDurableStatus(payload.status),
    summary: payload.blocker ?? payload.finalEvidenceSummary ?? `Autonomous run ${payload.status}.`,
    updatedAt: payload.updatedAt,
  };
  await repository.saveAgentRun(run);
  return run;
}

function autonomousStatusToDurableStatus(status: AutonomousRunPayload["status"]): AgentRunRecord["status"] {
  if (status === "waiting_approval") return "waiting_for_approval";
  if (status === "queued") return "queued";
  if (status === "running") return "running";
  if (status === "paused") return "paused";
  if (status === "interrupted") return "interrupted";
  if (status === "completed" || status === "completed_with_limitations") return "done";
  if (status === "blocked") return "blocked";
  if (status === "cancelled") return "cancelled";
  if (status === "failed") return "failed";
  return "created";
}

function withRoleCallerTimeout(
  result: Promise<AutonomousRoleExecutionResult>,
  input: {
    durationStartedAt: number;
    leafId: string;
    profile: AutonomousRoleModelProfile;
    roleId: AutonomousRoleId;
    runId: string;
  },
): Promise<AutonomousRoleExecutionResult> {
  return new Promise((resolve) => {
    let settled = false;
    const boundedProfileTimeoutMs = Math.min(input.profile.totalTimeoutMs, MAX_AUTONOMOUS_ROLE_CALL_TIMEOUT_MS);
    const timeoutMs = Math.max(5_000, boundedProfileTimeoutMs + 1_000);
    const timeoutId = globalThis.setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      resolve({
        durationMs: Date.now() - input.durationStartedAt,
        output: "",
        requestId: `role_timeout_${input.roleId}_${input.runId}_${input.leafId}`,
        terminalState: "failed",
      });
    }, timeoutMs);

    result.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        globalThis.clearTimeout(timeoutId);
        resolve(value);
      },
      () => {
        if (settled) {
          return;
        }
        settled = true;
        globalThis.clearTimeout(timeoutId);
        resolve({
          durationMs: Date.now() - input.durationStartedAt,
          output: "",
          requestId: `role_failed_${input.roleId}_${input.runId}_${input.leafId}`,
          terminalState: "failed",
        });
      },
    );
  });
}

function buildBoundedLeafContext(input: {
  payload: AutonomousRunPayload;
  project: ProjectRecord;
  leafId: string;
}): string {
  const leaf = input.payload.taskGraph.find((task) => task.id === input.leafId);
  const requirements = input.payload.requirements.filter((requirement) =>
    leaf?.requirementIds.includes(requirement.id),
  );
  return [
    `Project: ${input.project.name}`,
    `Root: ${input.project.rootPath}`,
    `Goal: ${input.payload.goal}`,
    `Leaf: ${leaf?.title ?? input.leafId}`,
    "Requirements:",
    ...requirements.map((requirement) => `- ${requirement.id}: ${requirement.text}`),
    "Return exactly one JSON object with safe actions. Do not claim execution.",
  ].join("\n").slice(0, 12_000);
}

async function decideReview(input: {
  changedFileHashes: Record<string, string>;
  input: Parameters<typeof runNextAutonomousProductionLeaf>[0];
  operationEvidence: AutonomousOperationEvidence[];
  runningLeaf: { id: string; title: string; requirementIds: string[] };
  validationPassed: boolean;
  validationResults: ToolExecutionResult[];
}): Promise<AutonomousReviewerDecision> {
  if (!input.validationPassed) {
    return {
      decision: "repair_required",
      evidenceIds: input.validationResults.map((result) => result.id),
      id: `review_${input.runningLeaf.id}_missing_validation`,
      summary: "Reviewer cannot pass because mandatory validation evidence is absent or failed.",
    };
  }

  if (input.input.reviewer) {
    return input.input.reviewer({
      approvedScope: input.input.project.rootPath,
      changedFiles: Object.keys(input.changedFileHashes),
      leafObjective: input.runningLeaf.title,
      operationEvidence: input.operationEvidence,
      requirementIds: input.runningLeaf.requirementIds,
      validationEvidence: input.validationResults,
    });
  }

  return {
    decision: "pass",
    evidenceIds: [
      ...input.operationEvidence.map((item) => item.resultId ?? item.operationId),
      ...input.validationResults.map((result) => result.id),
    ],
    id: `review_${input.runningLeaf.id}_pass`,
    summary: "Deterministic reviewer pass: operation evidence and validation result are present.",
  };
}

function createFileOperationEvidence(
  project: ProjectRecord,
  action: ToolActionProposal,
  result: ToolExecutionResult,
  relativePath: string,
  observedHash: string | undefined,
): AutonomousOperationEvidence {
  return {
    actionId: action.id,
    actionType: "write_file",
    baselineHash: action.plannedContentHashes?.[relativePath],
    observedHashes: observedHash ? { [relativePath]: observedHash } : undefined,
    operationId: result.proposalId ?? action.id,
    projectRoot: project.rootPath,
    proposalContentHash: result.proposalContentHash ?? stableContentHash(action.contentPreview ?? ""),
    relativePaths: [relativePath],
    resultId: result.id,
    status: result.status === "success" && Boolean(observedHash) ? "succeeded" : "failed",
    summary: result.summary,
    terminal: true,
  };
}

function createCommandOperationEvidence(
  project: ProjectRecord,
  action: ToolActionProposal,
  result: ToolExecutionResult | undefined,
  outcome: Awaited<ReturnType<AutonomousCommandAuthority>>["runOutcome"],
): AutonomousOperationEvidence {
  return {
    actionId: action.id,
    actionType: "run_command",
    approvedCommandCategory: action.riskClass,
    command: action.command,
    cwd: action.cwd ?? project.rootPath,
    exitCode: result?.exitCode,
    operationId: action.id,
    projectRoot: project.rootPath,
    relativePaths: [],
    resultId: result?.id,
    status: outcome === "succeeded" ? "succeeded" : outcome === "timed_out" ? "timed_out" : "failed",
    summary: result?.summary ?? `Command ${outcome}.`,
    terminal: Boolean(result) || outcome === "rejected" || outcome === "unavailable" || outcome === "timed_out",
  };
}

function blockAutonomousPayload(
  payload: AutonomousRunPayload,
  reason: string,
  nowIso: string,
): AutonomousRunPayload {
  return blockAutonomousRun(payload, reason, nowIso);
}
