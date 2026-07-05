import { describe, expect, it } from "vitest";

import { presentDurableCommandResult } from "./commandPresentation";
import type { DurableCommandExecutionResult } from "./commandExecution";
import type { ToolActionProposal } from "./types";

const action: ToolActionProposal = {
  id: "action_1",
  projectId: "project_1",
  type: "run_command",
  title: "Run tests",
  command: "npm test",
  executable: "npm",
  argv: ["test"],
  cwd: "C:\\workspace",
  reason: "validate",
  status: "approved",
  validationMessage: "ready",
  executionStatus: "approved",
  createdAt: "2026-06-30T00:00:00.000Z",
};

function result(runOutcome: DurableCommandExecutionResult["runOutcome"]): DurableCommandExecutionResult {
  return {
    action,
    runOutcome,
    toolResult: {
      id: `result_${runOutcome}`,
      projectId: action.projectId,
      actionId: action.id,
      actionType: "run_command",
      status: runOutcome === "succeeded" ? "success" : "error",
      summary: String(runOutcome),
      durationMs: 12,
      terminationReason: runOutcome === "unavailable" ? "spawn_error" : runOutcome === "timed_out" ? "timeout" : undefined,
      createdAt: "2026-06-30T00:00:01.000Z",
    },
  };
}

describe("presentDurableCommandResult", () => {
  it("presents succeeded distinctly", () => {
    expect(presentDurableCommandResult(result("succeeded")).message).toContain("Command succeeded");
  });

  it("presents failed distinctly", () => {
    expect(presentDurableCommandResult(result("failed")).message).toContain("Command failed");
  });

  it("presents unavailable without ordinary failed wording", () => {
    const message = presentDurableCommandResult(result("unavailable")).message;
    expect(message).toContain("Command unavailable");
    expect(message).not.toContain("Command failed");
  });

  it("presents timeout distinctly", () => {
    expect(presentDurableCommandResult(result("timed_out")).message).toContain("timed out");
  });

  it("presents interrupted distinctly", () => {
    expect(presentDurableCommandResult(result("interrupted")).message).toContain("interrupted");
  });
});
