import { describe, expect, it } from "vitest";
import type { FileChangeProposal, ToolActionProposal, ToolExecutionResult } from "../../types";
import {
  applyDecisionToTrackedActions,
  buildTerminalApprovalSummary,
  buildWaitingApprovalSummary,
  deriveApprovalStatus,
  getEffectiveActionIds,
  selectTrackedExecutionResults,
  selectValidationFileChanges,
  summarizeApprovalProgress,
} from "./approvalLifecycle";

function action(input: Partial<ToolActionProposal>): ToolActionProposal {
  return {
    id: input.id ?? "action_1",
    projectId: input.projectId ?? "project_1",
    type: input.type ?? "write_file",
    title: input.title ?? "Write file",
    path: input.path ?? "C:\\repo\\index.html",
    contentPreview: input.contentPreview ?? "<!doctype html><html></html>",
    reason: input.reason ?? "reason",
    status: input.status ?? "pending",
    validationMessage: input.validationMessage ?? "Ready",
    createdAt: input.createdAt ?? "2026-06-24T00:00:00.000Z",
    ...input,
  };
}

function result(input: Partial<ToolExecutionResult>): ToolExecutionResult {
  return {
    id: input.id ?? "result_1",
    projectId: input.projectId ?? "project_1",
    actionId: input.actionId ?? "action_1",
    actionType: input.actionType ?? "write_file",
    status: input.status ?? "success",
    summary: input.summary ?? "summary",
    createdAt: input.createdAt ?? "2026-06-24T00:00:00.000Z",
    ...input,
  };
}

function fileChange(input: Partial<FileChangeProposal>): FileChangeProposal {
  return {
    id: input.id ?? "file_change_action_1",
    runId: input.runId ?? "run_1",
    projectId: input.projectId ?? "project_1",
    kind: input.kind ?? "create",
    relativePath: input.relativePath ?? "index.html",
    absolutePath: input.absolutePath ?? "C:\\repo\\index.html",
    reason: input.reason ?? "reason",
    risk: input.risk ?? "medium",
    status: input.status ?? "proposed",
    createdAt: input.createdAt ?? "2026-06-24T00:00:00.000Z",
    ...input,
  };
}

describe("approvalLifecycle", () => {
  it("keeps a multi-action run waiting after one approval", () => {
    const tracked = applyDecisionToTrackedActions([action({ id: "first" }), action({ id: "second" })], "first", "approved");
    const progress = summarizeApprovalProgress(tracked, [result({ actionId: "first", id: "result_first" })]);

    expect(progress.executedCount).toBe(1);
    expect(progress.pendingCount).toBe(1);
    expect(buildWaitingApprovalSummary(progress)).toContain("1 still waiting for approval");
  });

  it("keeps a multi-action run waiting after one rejection", () => {
    const tracked = applyDecisionToTrackedActions([action({ id: "first" }), action({ id: "second" })], "first", "rejected");
    const progress = summarizeApprovalProgress(tracked, []);

    expect(progress.rejectedCount).toBe(1);
    expect(progress.pendingCount).toBe(1);
    expect(buildWaitingApprovalSummary(progress)).toContain("1 still waiting for approval");
  });

  it("produces a truthful mixed terminal summary", () => {
    const tracked = [
      action({ id: "first", status: "approved" }),
      action({ id: "second", status: "rejected" }),
    ];
    const progress = summarizeApprovalProgress(tracked, [result({ actionId: "first", id: "result_first" })]);

    expect(buildTerminalApprovalSummary(progress, "Validation passed: npm test")).toBe(
      "Applied 1 file change. 1 action was rejected. Validation passed: npm test",
    );
  });

  it("marks a partial write failure as failed instead of full success", () => {
    const tracked = [
      action({ id: "first", status: "approved" }),
      action({ id: "second", status: "approved" }),
    ];
    const progress = summarizeApprovalProgress(tracked, [
      result({ actionId: "first", id: "result_first", status: "success" }),
      result({ actionId: "second", id: "result_second", status: "error", error: "blocked" }),
    ]);

    expect(progress.executedCount).toBe(1);
    expect(progress.failedCount).toBe(1);
    expect(buildTerminalApprovalSummary(progress, "Validation failed: npm test")).toContain("1 action failed");
  });

  it("deduplicates repeated render results and preserves tracked ids", () => {
    const trackedIds = getEffectiveActionIds([action({ id: "write_1" })]);
    const selected = selectTrackedExecutionResults(
      trackedIds,
      [result({ id: "result_1", actionId: "write_1" })],
      result({ id: "result_1", actionId: "write_1" }),
    );

    expect(selected).toHaveLength(1);
    expect(selected[0]?.id).toBe("result_1");
  });

  it("uses only persisted proposal ids after filtered read actions are removed", () => {
    const trackedIds = getEffectiveActionIds([action({ id: "write_1" })]);
    expect(trackedIds).toEqual(["write_1"]);
  });

  it("derives proposal terminal states from persisted results", () => {
    expect(
      deriveApprovalStatus(action({ id: "write_1", status: "approved" }), [result({ actionId: "write_1", status: "success" })]),
    ).toBe("executed");
    expect(
      deriveApprovalStatus(action({ id: "write_2", status: "approved" }), [result({ actionId: "write_2", status: "error" })]),
    ).toBe("failed");
  });

  it("validates only applied file changes in the final batch", () => {
    const selected = selectValidationFileChanges([
      fileChange({ id: "file_change_1", status: "applied" }),
      fileChange({ id: "file_change_2", status: "denied" }),
      fileChange({ id: "file_change_3", status: "failed" }),
    ]);

    expect(selected.map((change) => change.id)).toEqual(["file_change_1"]);
  });
});
