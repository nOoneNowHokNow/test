import { canAutoRunValidationCommand, getMaxValidationFixAttempts } from "../tools/validationPolicy";
import type { RunAuditEvent, RunCommandResponse, ToolActionProposal, ToolExecutionResult } from "../types";
import type { VisibleAgentMode } from "../app/visibleModes";
import { discoverValidationPlan, type ProjectRootResolution, type RepoMap } from "../projectIntelligence";

export type ValidationCommandCandidate = {
  id: string;
  command: string;
  reason: string;
  executable?: string;
  argv?: string[];
  cwd?: string;
  groundedFrom?: string[];
};

export type ValidationLoopPlan = {
  id?: string;
  commands: ValidationCommandCandidate[];
  maxRetries: number;
  safe: boolean;
  summary: string;
  grounded?: boolean;
  rootResolutionRevision?: string;
  indexRevision?: string;
  warnings?: string[];
};

export type ValidationLoopResult = {
  command: string;
  passed: boolean;
  summary: string;
  auditEvents: RunAuditEvent[];
};

export function createValidationLoopPlan(input: {
  filePaths?: string[];
  manifestTextByPath?: Record<string, string>;
  mode: VisibleAgentMode;
  packageJsonText?: string;
  projectId: string;
  repoMap?: RepoMap;
  rootResolution?: ProjectRootResolution;
  runId: string;
}): ValidationLoopPlan {
  const manifestTextByPath = {
    ...(input.manifestTextByPath ?? {}),
    ...(input.packageJsonText ? { "package.json": input.packageJsonText } : {}),
  };
  const groundedPlan =
    input.rootResolution
      ? discoverValidationPlan({
          projectId: input.projectId,
          rootResolution: input.rootResolution,
          repoMap: input.repoMap,
          manifestTextByPath,
          changedPaths: input.filePaths,
        })
      : undefined;
  const commands = groundedPlan
    ? groundedPlan.commands.map((candidate) => ({
        id: candidate.id,
        command: candidate.command,
        reason: candidate.reason,
        executable: candidate.executable,
        argv: candidate.argv,
        cwd: candidate.cwd,
        groundedFrom: candidate.groundedFrom,
      }))
    : detectSafeValidationCommands(input);
  const maxRetries = getMaxValidationFixAttempts(toValidationMode(input.mode));
  return {
    id: groundedPlan?.id,
    commands,
    maxRetries,
    safe: commands.every((candidate) => canAutoRunValidationCommand(candidate.command)),
    grounded: groundedPlan?.grounded ?? commands.length > 0,
    rootResolutionRevision: groundedPlan?.rootResolutionRevision,
    indexRevision: groundedPlan?.indexRevision,
    warnings: groundedPlan?.warnings ?? [],
    summary:
      commands.length === 0
        ? "No safe validation command was detected from grounded manifests."
        : groundedPlan
          ? groundedPlan.selectionReason
          : `Detected ${commands.length} safe validation command${commands.length === 1 ? "" : "s"}.`,
  };
}

export function createValidationAuditEvents(input: {
  command: string;
  projectId: string;
  runId: string;
  result?: Pick<RunCommandResponse, "durationMs" | "exitCode" | "stderr" | "stdout" | "timedOut">;
}): RunAuditEvent[] {
  const requested: RunAuditEvent = {
    id: `audit_${Date.now().toString(36)}_validation_requested`,
    runId: input.runId,
    projectId: input.projectId,
    type: "validation_requested",
    message: `Validation requested: ${input.command}`,
    createdAt: new Date().toISOString(),
    metadata: { command: input.command },
  };

  if (!input.result) {
    return [requested];
  }

  const passed = !input.result.timedOut && input.result.exitCode === 0;
  return [
    requested,
    {
      id: `audit_${Date.now().toString(36)}_validation_completed`,
      runId: input.runId,
      projectId: input.projectId,
      type: "validation_completed",
      message: passed ? `Validation passed: ${input.command}` : `Validation failed: ${input.command}`,
      createdAt: new Date().toISOString(),
      metadata: {
        command: input.command,
        durationMs: input.result.durationMs,
        exitCode: input.result.exitCode,
        timedOut: input.result.timedOut,
      },
    },
  ];
}

export function summarizeToolValidationResult(
  result: ToolExecutionResult,
  action?: Pick<ToolActionProposal, "command">,
): string {
  const command = action?.command ?? "validation command";
  if (result.status === "success") {
    return `Validation passed: ${command}.`;
  }

  if (result.summary.trim().toLowerCase() === `validation failed: ${command}`.toLowerCase()) {
    return `Validation failed: ${command}.`;
  }

  return `Validation failed: ${command}. ${result.summary}`;
}

export function shouldStopRetrying(input: {
  attempt: number;
  failureSignature?: string;
  maxRetries: number;
  previousFailureSignature?: string;
  proposedFileChanges: number;
  safeCommand: boolean;
  approvalRequired: boolean;
}): { stop: boolean; reason: string } {
  if (!input.safeCommand) return { stop: true, reason: "Validation command is not allowlisted." };
  if (input.approvalRequired) return { stop: true, reason: "Approval is required before retrying." };
  if (input.proposedFileChanges === 0) return { stop: true, reason: "No file changes were proposed." };
  if (input.attempt >= input.maxRetries) return { stop: true, reason: "Maximum retry count reached." };
  if (input.failureSignature && input.failureSignature === input.previousFailureSignature) {
    return { stop: true, reason: "Same validation failure repeated." };
  }
  return { stop: false, reason: "Retry allowed within bounded policy." };
}

function detectSafeValidationCommands(input: {
  filePaths?: string[];
  packageJsonText?: string;
}): ValidationCommandCandidate[] {
  const candidates: ValidationCommandCandidate[] = [];
  const scripts = parsePackageScripts(input.packageJsonText);
  const add = (command: string, reason: string) => {
    if (canAutoRunValidationCommand(command) && !candidates.some((item) => item.command === command)) {
      candidates.push({ id: `legacy_${candidates.length + 1}`, command, reason });
    }
  };

  const files = (input.filePaths ?? []).map((file) => file.replace(/\\/g, "/").toLowerCase());
  if ("test" in scripts) {
    add(
      "npm test",
      "package.json defines a test script.",
    );
  }
  if ("build" in scripts) {
    add(
      "npm run build",
      "package.json defines a build script.",
    );
  }
  if ("lint" in scripts) add("npm run lint", "package.json defines a lint script.");
  if ("typecheck" in scripts) add("npm run typecheck", "package.json defines a typecheck script.");

  if (files.some((file) => file.endsWith("cargo.toml"))) {
    add("cargo check", "Cargo project detected.");
    add("cargo test", "Cargo project detected.");
  }
  return candidates.slice(0, 4);
}

function parsePackageScripts(packageJsonText?: string): Record<string, string> {
  if (!packageJsonText) return {};
  try {
    const parsed = JSON.parse(packageJsonText.replace(/^\uFEFF/, "").trim()) as {
      scripts?: Record<string, string>;
    };
    return parsed.scripts ?? {};
  } catch {
    return {};
  }
}

function toValidationMode(mode: VisibleAgentMode): "fast" | "default" | "quality" {
  if (mode === "fast") return "fast";
  if (mode === "quality") return "quality";
  if (mode === "autonomous") return "quality";
  return "default";
}
