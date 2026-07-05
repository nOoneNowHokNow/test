import type { ToolExecutionResult } from "../../types";
import type { TaskRunPhase } from "../task-workspace/taskRunState";

export function buildExecutionSummary(
  results: ToolExecutionResult[],
  validationSummary: string,
): string {
  const applied = results.filter((result) => result.status === "success");
  const failed = results.filter((result) => result.status === "error");

  const fileSummary =
    failed.length === 0
      ? applied.length === 1
        ? `Created ${applied[0]?.path?.split(/[\\/]/).pop() ?? "1 file"}.`
        : `Applied ${applied.length} file changes.`
      : applied.length > 0
        ? `Applied ${applied.length} of ${results.length} file changes; ${failed.length} failed.`
        : `No file changes were applied. ${failed.length} action${failed.length === 1 ? "" : "s"} failed.`;

  return `${fileSummary} ${validationSummary}`.trim();
}

export function determineWriteFinalPhase(
  results: ToolExecutionResult[],
  validationStatus: "passed" | "failed" | "skipped",
): TaskRunPhase {
  if (validationStatus === "failed") {
    return "failed";
  }

  return results.some((result) => result.status === "error") ? "failed" : "done";
}
