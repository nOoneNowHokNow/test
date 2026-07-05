import type { FileChangeProposal, ToolActionProposal, ToolExecutionResult } from "../../types";

export type ApprovalDerivedStatus = "pending" | "executed" | "failed" | "rejected" | "blocked";

export type ApprovalProgress = {
  blockedCount: number;
  executedCount: number;
  failedCount: number;
  pendingCount: number;
  rejectedCount: number;
  trackedCount: number;
};

export function getEffectiveActionIds(actions: Pick<ToolActionProposal, "id">[]): string[] {
  return actions.map((action) => action.id);
}

export function applyDecisionToTrackedActions(
  actions: ToolActionProposal[],
  actionId: string,
  status: "approved" | "rejected",
): ToolActionProposal[] {
  return actions.map((action) => (action.id === actionId ? { ...action, status } : action));
}

export function deriveApprovalStatus(
  action: Pick<ToolActionProposal, "id" | "status">,
  results: Pick<ToolExecutionResult, "actionId" | "status">[],
): ApprovalDerivedStatus {
  const latestResult = results.find((result) => result.actionId === action.id);
  if (latestResult) {
    return latestResult.status === "success" ? "executed" : "failed";
  }
  if (action.status === "rejected") {
    return "rejected";
  }
  if (action.status === "blocked") {
    return "blocked";
  }
  if (action.status === "failed" || action.status === "executed") {
    return action.status;
  }
  return "pending";
}

export function summarizeApprovalProgress(
  actions: ToolActionProposal[],
  results: Pick<ToolExecutionResult, "actionId" | "status">[],
): ApprovalProgress {
  return actions.reduce<ApprovalProgress>(
    (summary, action) => {
      const status = deriveApprovalStatus(action, results);
      if (status === "executed") summary.executedCount += 1;
      if (status === "failed") summary.failedCount += 1;
      if (status === "rejected") summary.rejectedCount += 1;
      if (status === "blocked") summary.blockedCount += 1;
      if (status === "pending") summary.pendingCount += 1;
      summary.trackedCount += 1;
      return summary;
    },
    {
      blockedCount: 0,
      executedCount: 0,
      failedCount: 0,
      pendingCount: 0,
      rejectedCount: 0,
      trackedCount: 0,
    },
  );
}

export function buildWaitingApprovalSummary(progress: ApprovalProgress): string {
  const completed = progress.executedCount + progress.rejectedCount + progress.failedCount + progress.blockedCount;
  if (progress.pendingCount <= 0) {
    return "All approval decisions are resolved.";
  }
  if (completed <= 0) {
    return `${progress.pendingCount} action${progress.pendingCount === 1 ? "" : "s"} still waiting for approval.`;
  }
  return `${completed} of ${progress.trackedCount} action${progress.trackedCount === 1 ? "" : "s"} resolved. ${progress.pendingCount} still waiting for approval.`;
}

export function buildTerminalApprovalSummary(
  progress: ApprovalProgress,
  validationSummary: string,
): string {
  const segments: string[] = [];
  if (progress.executedCount > 0 && progress.failedCount === 0 && progress.rejectedCount === 0 && progress.blockedCount === 0) {
    segments.push(
      progress.executedCount === 1 ? "Applied 1 file change." : `Applied ${progress.executedCount} file changes.`,
    );
  } else if (progress.executedCount > 0) {
    segments.push(`Applied ${progress.executedCount} file change${progress.executedCount === 1 ? "" : "s"}.`);
  } else {
    segments.push("No file changes were applied.");
  }

  if (progress.rejectedCount > 0) {
    segments.push(
      `${progress.rejectedCount} action${progress.rejectedCount === 1 ? "" : "s"} ${progress.rejectedCount === 1 ? "was" : "were"} rejected.`,
    );
  }
  if (progress.failedCount > 0) {
    segments.push(`${progress.failedCount} action${progress.failedCount === 1 ? "" : "s"} failed.`);
  }
  if (progress.blockedCount > 0) {
    segments.push(`${progress.blockedCount} action${progress.blockedCount === 1 ? "" : "s"} remained blocked.`);
  }
  if (validationSummary.trim()) {
    segments.push(validationSummary.trim());
  }
  return segments.join(" ").trim();
}

export function selectTrackedExecutionResults(
  actionIds: string[],
  results: ToolExecutionResult[],
  latestResult?: ToolExecutionResult,
): ToolExecutionResult[] {
  const ids = new Set(actionIds);
  const merged = latestResult ? [latestResult, ...results] : results;
  const byResultId = new Set<string>();
  return merged.filter((result) => {
    if (!ids.has(result.actionId) || byResultId.has(result.id)) {
      return false;
    }
    byResultId.add(result.id);
    return true;
  });
}

export function selectValidationFileChanges(fileChanges: FileChangeProposal[]): FileChangeProposal[] {
  return fileChanges.filter((change) => change.status === "applied");
}
