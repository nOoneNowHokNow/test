import { describe, expect, it } from "vitest";
import { buildExecutionSummary, determineWriteFinalPhase } from "./executionSummary";
import type { ToolExecutionResult } from "../../types";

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

describe("execution summary", () => {
  it("reports partial file-apply failure truthfully", () => {
    const summary = buildExecutionSummary(
      [
        result({ id: "ok", path: "C:\\repo\\index.html", status: "success" }),
        result({ id: "fail", path: "C:\\repo\\.cluex\\allowlist.txt", status: "error", error: "Blocked" }),
      ],
      "Validation skipped: no safe project validation command detected",
    );
    expect(summary).toContain("Applied 1 of 2 file changes; 1 failed.");
    expect(determineWriteFinalPhase(
      [
        result({ status: "success" }),
        result({ status: "error", error: "Blocked" }),
      ],
      "skipped",
    )).toBe("failed");
  });

  it("keeps successful runs done when validation is skipped", () => {
    expect(
      determineWriteFinalPhase([result({ status: "success" })], "skipped"),
    ).toBe("done");
  });
});
