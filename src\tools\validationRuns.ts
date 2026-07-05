export type ValidationRun = {
  id: string;
  agentRunId?: string;
  projectId: string;
  command: string;
  kind: "test" | "build" | "typecheck" | "lint" | "security" | "other";
  startedAt: string;
  completedAt?: string;
  exitCode?: number;
  stdoutPreview: string;
  stderrPreview: string;
  outputTruncated: boolean;
  status: "running" | "passed" | "failed" | "cancelled" | "timed_out";
};

export function createValidationRun(input: {
  id: string;
  agentRunId?: string;
  projectId: string;
  command: string;
  startedAt?: string;
}): ValidationRun {
  return {
    id: input.id,
    agentRunId: input.agentRunId,
    projectId: input.projectId,
    command: input.command,
    kind: inferValidationKind(input.command),
    startedAt: input.startedAt ?? new Date().toISOString(),
    stdoutPreview: "",
    stderrPreview: "",
    outputTruncated: false,
    status: "running",
  };
}

export function inferValidationKind(command: string): ValidationRun["kind"] {
  const normalized = command.trim().toLowerCase();
  if (normalized.includes("test")) return "test";
  if (normalized.includes("build")) return "build";
  if (normalized.includes("typecheck") || normalized === "tsc") return "typecheck";
  if (normalized.includes("lint")) return "lint";
  if (normalized.includes("audit")) return "security";
  return "other";
}

