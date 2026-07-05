import type { RunCommandResponse, ToolActionProposal, ToolExecutionResult } from "../types";

export type TestFailureAnalysis = {
  command: string;
  exitCode?: number;
  importantLines: string[];
  likelyFiles: string[];
  likelyCause: string;
  suggestedNextAction: string;
  failureSignature: string;
};

export function analyzeValidationFailure(result: Pick<RunCommandResponse, "command" | "exitCode" | "stderr" | "stdout" | "timedOut">): TestFailureAnalysis {
  const combined = `${result.stderr}\n${result.stdout}`;
  const importantLines = combined
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /error|failed|fail|exception|panic|cannot|expected|received|ts\d+|src[\\/]/i.test(line))
    .slice(0, 8);
  const likelyFiles = extractLikelyFiles(combined);
  const likelyCause = inferCause(result, importantLines);

  return {
    command: result.command,
    exitCode: result.exitCode,
    importantLines,
    likelyFiles,
    likelyCause,
    suggestedNextAction: suggestNextAction(likelyCause, likelyFiles),
    failureSignature: createFailureSignature(result.command, result.exitCode, importantLines),
  };
}

export function analyzeToolExecutionFailure(
  result: ToolExecutionResult,
  action?: Pick<ToolActionProposal, "command">,
): TestFailureAnalysis {
  return analyzeValidationFailure({
    command: action?.command ?? "validation command",
    exitCode: result.status === "success" ? 0 : 1,
    stderr: result.error ?? "",
    stdout: `${result.summary}\n${result.output ?? ""}`,
    timedOut: false,
  });
}

function extractLikelyFiles(text: string): string[] {
  const matches = text.match(/[A-Za-z0-9_.-]+(?:[\\/][A-Za-z0-9_.-]+)+\.(?:tsx|ts|jsx|js|rs|json|css|html)/g) ?? [];
  return [...new Set(matches.map((match) => match.replace(/\\/g, "/")))].slice(0, 6);
}

function inferCause(
  result: Pick<RunCommandResponse, "exitCode" | "timedOut">,
  importantLines: string[],
): string {
  const text = importantLines.join("\n").toLowerCase();
  if (result.timedOut) return "Validation timed out.";
  if (/ts\d+|typescript|type/.test(text)) return "Likely TypeScript or type-check failure.";
  if (/assert|expected|received|failed/.test(text)) return "Likely failing test assertion.";
  if (/panic|thread .* panicked|cargo/.test(text)) return "Likely Rust test or compile failure.";
  if (/cannot find|module not found|enoent/.test(text)) return "Likely missing file, import, or dependency.";
  return result.exitCode === 0 ? "Validation passed." : "Validation command exited with an error.";
}

function suggestNextAction(cause: string, likelyFiles: string[]): string {
  if (likelyFiles.length > 0) {
    return `Inspect ${likelyFiles.slice(0, 3).join(", ")} and propose the smallest targeted fix.`;
  }
  if (cause.includes("timed out")) return "Reduce the command scope or inspect long-running tests.";
  return "Inspect the first error lines and propose one bounded correction.";
}

function createFailureSignature(command: string, exitCode: number | undefined, lines: string[]): string {
  return [command, exitCode ?? "none", ...lines.slice(0, 3)].join("|").toLowerCase();
}
