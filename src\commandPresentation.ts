import type { DurableCommandExecutionResult } from "./commandExecution";

export type CommandPresentation = {
  message: string;
  statusMessage: string;
  state: "ready" | "error";
};

export function presentDurableCommandResult(execution: DurableCommandExecutionResult): CommandPresentation {
  const durationMs = execution.toolResult?.durationMs ?? 0;
  const exitText =
    execution.toolResult?.exitCode === undefined ? "" : ` with exit code ${execution.toolResult.exitCode}`;
  if (execution.rejection && !execution.alreadyTerminal) {
    return {
      state: "error",
      message: `Command rejected (${execution.rejection.code}): ${execution.rejection.message}`,
      statusMessage: execution.rejection.message,
    };
  }

  switch (execution.runOutcome) {
    case "succeeded":
      return {
        state: "ready",
        message: `Command succeeded in ${durationMs} ms${exitText}.`,
        statusMessage: `Command finished in ${durationMs} ms`,
      };
    case "unavailable":
      return {
        state: "error",
        message: `Command unavailable: ${execution.toolResult?.error ?? execution.toolResult?.terminationReason ?? "Executable or command is unavailable."}`,
        statusMessage: "Command or executable unavailable",
      };
    case "timed_out":
      return {
        state: "error",
        message: `Command timed out after ${durationMs} ms.`,
        statusMessage: `Command timed out after ${durationMs} ms`,
      };
    case "cancelled":
      return {
        state: "error",
        message: "Command cancelled before completion.",
        statusMessage: "Command cancelled",
      };
    case "interrupted":
      return {
        state: "error",
        message: "Command interrupted before completion.",
        statusMessage: "Command interrupted",
      };
    case "rejected":
      return {
        state: "error",
        message: execution.rejection
          ? `Command rejected (${execution.rejection.code}): ${execution.rejection.message}`
          : "Command rejected before execution.",
        statusMessage: execution.rejection?.message ?? "Command rejected",
      };
    case "error":
      return {
        state: "error",
        message: execution.rejection
          ? `Command error (${execution.rejection.code}): ${execution.rejection.message}`
          : "Command ended with a durable-state error.",
        statusMessage: execution.rejection?.message ?? "Command error",
      };
    case "failed":
    default:
      return {
        state: "error",
        message: `Command failed in ${durationMs} ms${exitText}.`,
        statusMessage: `Command failed in ${durationMs} ms`,
      };
  }
}
