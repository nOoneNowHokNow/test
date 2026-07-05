import type { AgentModeId } from "../../agents/modePipelines";
import type { LocalRolePipelineResult } from "../../agents/modelOrchestrator";
import type {
  AgentRunDurableStatus,
  AgentRunRecord,
  FileChangeProposal,
  ModelArtifactRecord,
  ProjectRecord,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationResultRecord,
} from "../../types";
import type { CurrentTaskRun, TaskRunPhase } from "../task-workspace/taskRunState";
import { createRunAuditEvent } from "../../fileChanges";
import { summarizeToolValidationResult } from "../../agents/validationLoop";
import { analyzeToolExecutionFailure } from "../../agents/testAnalyzer";
import { stableContentHash } from "../../contentIdentity";

const FILE_CONTENT_LIMIT = 16_000;
const FILE_PREVIEW_LIMIT = 8_000;
const MODEL_ARTIFACT_LIMIT = 8_000;
const VALIDATION_PREVIEW_LIMIT = 12_000;

export function createAgentRunRecord(run: CurrentTaskRun): AgentRunRecord {
  const now = new Date().toISOString();
  return {
    id: run.id,
    projectId: run.projectId,
    instruction: run.instruction,
    intent: run.intent,
    mode: coerceAgentMode(run.pipelineMode ?? run.mode),
    accessProfileId: run.accessProfileId,
    status: taskPhaseToDurableStatus(run.status),
    summary: run.summary ?? "Run created.",
    pipelineMode: coerceAgentMode(run.pipelineMode ?? run.mode),
    pipelineSummary: run.pipelineMode ? `${run.pipelineMode} local role pipeline` : undefined,
    createdAt: now,
    updatedAt: now,
    completedAt: isTerminalPhase(run.status) ? now : undefined,
  };
}

export function createStatusTransitionEvent(input: {
  run: CurrentTaskRun;
  from?: string;
  to: string;
  message?: string;
}): RunAuditEvent {
  return createRunAuditEvent({
    runId: input.run.id,
    projectId: input.run.projectId,
    type: "status_transition",
    message: input.message ?? `Run moved to ${input.to}.`,
    metadata: {
      from: input.from,
      to: input.to,
    },
  });
}

export function sanitizeFileChangeProposal(change: FileChangeProposal): FileChangeProposal {
  const beforeContent = capText(change.beforeContent);
  const afterContent = capText(change.afterContent);
  const contentTruncated =
    Boolean(change.beforeContent && change.beforeContent.length > FILE_CONTENT_LIMIT) ||
    Boolean(change.afterContent && change.afterContent.length > FILE_CONTENT_LIMIT);

  return {
    ...change,
    beforeContent,
    afterContent,
    beforePreview: capText(change.beforeContent, FILE_PREVIEW_LIMIT),
    afterPreview: capText(change.afterContent, FILE_PREVIEW_LIMIT),
    contentHash: stableTextHash(`${change.relativePath}\n${change.afterContent ?? ""}`),
    contentTruncated,
  };
}

export function createValidationRecord(input: {
  action?: ToolActionProposal;
  project: ProjectRecord;
  result: ToolExecutionResult;
  run: CurrentTaskRun;
}): ValidationResultRecord {
  const now = new Date().toISOString();
  const analyzer =
    input.result.status === "error" ? analyzeToolExecutionFailure(input.result, input.action) : undefined;
  const analyzerSummary = analyzer
    ? `${analyzer.likelyCause} ${analyzer.suggestedNextAction}`.trim()
    : undefined;
  const outputPreview = buildValidationPreview({
    action: input.action,
    analyzerSummary,
    projectRoot: input.project.rootPath,
    result: input.result,
  });

  return {
    id: `validation_${input.result.id}`,
    projectId: input.project.id,
    runId: input.run.id,
    command: input.action?.command ?? input.result.summary,
    cwd: input.action?.cwd,
    projectRoot: input.project.rootPath,
    status: input.result.status === "success" ? "passed" : "failed",
    exitCode: input.result.exitCode ?? (input.result.status === "success" ? 0 : 1),
    startedAt: input.result.createdAt,
    completedAt: now,
    stdoutPreview: capText(input.result.output, VALIDATION_PREVIEW_LIMIT),
    stderrPreview: capText(input.result.error, VALIDATION_PREVIEW_LIMIT),
    outputTruncated:
      Boolean(input.result.output && input.result.output.length > VALIDATION_PREVIEW_LIMIT) ||
      Boolean(input.result.error && input.result.error.length > VALIDATION_PREVIEW_LIMIT),
    analyzerSummary,
    summary: summarizeToolValidationResult(input.result, input.action),
    importantLines: analyzer?.importantLines ?? [],
    outputPreview,
    createdAt: input.result.createdAt,
  };
}

export function createSkippedValidationRecord(input: {
  project: ProjectRecord;
  reason: string;
  run: CurrentTaskRun;
}): ValidationResultRecord {
  const now = new Date().toISOString();
  return {
    id: `validation_${input.run.id}_skipped`,
    projectId: input.project.id,
    runId: input.run.id,
    command: "validation skipped",
    projectRoot: input.project.rootPath,
    status: "skipped",
    summary: `Validation skipped: ${input.reason}`,
    importantLines: [input.reason],
    outputPreview: input.reason,
    createdAt: now,
    completedAt: now,
  };
}

export function createModelArtifactRecords(input: {
  pipelineMode: AgentModeId;
  projectId: string;
  result: LocalRolePipelineResult;
  runId: string;
}): ModelArtifactRecord[] {
  const now = new Date().toISOString();
  return Object.entries(input.result.artifacts)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([artifactType, value], index) => ({
      id: `model_artifact_${input.runId}_${artifactType}_${index}`,
      projectId: input.projectId,
      runId: input.runId,
      role: inferArtifactRole(artifactType),
      artifactType,
      summary: summarizeArtifact(value),
      payloadPreview: capText(safeStringify(value), MODEL_ARTIFACT_LIMIT) ?? "",
      createdAt: now,
    }));
}

export function createProjectIntelligenceArtifactRecords(input: {
  projectId: string;
  runId: string;
  artifacts: Record<string, unknown>;
}): ModelArtifactRecord[] {
  const now = new Date().toISOString();
  return Object.entries(input.artifacts)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([artifactType, value], index) => ({
      id: `model_artifact_${input.runId}_project_intelligence_${artifactType}_${index}`,
      projectId: input.projectId,
      runId: input.runId,
      role: "project_intelligence",
      artifactType,
      summary: summarizeArtifact(value),
      payloadPreview: capText(safeStringify(value), MODEL_ARTIFACT_LIMIT) ?? "",
      createdAt: now,
    }));
}

export function taskPhaseToDurableStatus(phase: TaskRunPhase): AgentRunDurableStatus {
  switch (phase) {
    case "understanding":
      return "classifying";
    case "planning":
      return "planning";
    case "checking_permissions":
      return "proposing_changes";
    case "waiting_for_approval":
      return "waiting_for_approval";
    case "working":
    case "queued_safely":
      return "applying_changes";
    case "validating":
      return "validating";
    case "summarizing":
      return "summarizing";
    case "done":
      return "done";
    case "failed":
      return "failed";
    case "idle":
      return "created";
  }
}

function buildValidationPreview(input: {
  action?: ToolActionProposal;
  analyzerSummary?: string;
  projectRoot: string;
  result: ToolExecutionResult;
}): string {
  return capText(
    [
      `command: ${input.action?.command ?? input.result.summary}`,
      `cwd: ${input.action?.cwd ?? ""}`,
      `projectRoot: ${input.projectRoot}`,
      `status: ${input.result.status}`,
      `createdAt: ${input.result.createdAt}`,
      input.analyzerSummary ? `analyzer: ${input.analyzerSummary}` : "",
      input.result.output ? `stdout:\n${input.result.output}` : "",
      input.result.error ? `stderr:\n${input.result.error}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    VALIDATION_PREVIEW_LIMIT,
  ) ?? "";
}

function coerceAgentMode(mode: string): "fast" | "default" | "quality" | "autonomous" {
  return mode === "fast" || mode === "quality" || mode === "autonomous" ? mode : "default";
}

function isTerminalPhase(phase: TaskRunPhase): boolean {
  return phase === "done" || phase === "failed";
}

function inferArtifactRole(artifactType: string): string {
  if (artifactType.endsWith("Output")) {
    return artifactType.slice(0, -"Output".length);
  }
  return artifactType;
}

function summarizeArtifact(value: unknown): string {
  if (typeof value === "string") {
    return value.slice(0, 240) || "Empty text artifact.";
  }
  if (value && typeof value === "object") {
    return `Compact ${Array.isArray(value) ? "array" : "object"} artifact.`;
  }
  return String(value).slice(0, 240);
}

function safeStringify(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function capText(value: string | undefined, limit = FILE_CONTENT_LIMIT): string | undefined {
  if (!value) {
    return value;
  }
  return value.length > limit ? `${value.slice(0, limit)}\n[truncated]` : value;
}

function stableTextHash(value: string): string {
  return stableContentHash(value);
}
