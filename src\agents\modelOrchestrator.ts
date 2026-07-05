import { streamChatCompletion } from "../localAi";
import type { LocalModelSettings, ToolActionPermissionRisk } from "../types";
import { classifyUserIntent } from "./intentClassifier";
import { getModePipeline, type AgentModeId, type PipelineStep } from "./modePipelines";
import { getDefaultProfileForRole, type ModelRole } from "./modelProfiles";
import {
  compactArtifactForPrompt,
  createDeterministicPlanArtifact,
  createPatchRequestArtifact,
  type FinalReportArtifact,
  type PlanArtifact,
  type RepoContextBrief,
  type ReviewArtifact,
  type RoleArtifactBundle,
  type TaskBrief,
  type ValidationArtifact,
} from "./roleArtifacts";
import type { ContextExcerpt } from "./projectContextFiles";
import { buildRolePrompt } from "./rolePrompts";

export type RoleTranscriptEvent = {
  message: string;
  level: "info" | "warning" | "error";
};

export type RoleAttempt = {
  stepId: string;
  role: PipelineStep["role"];
  modelName?: string;
  status: "completed" | "fallback" | "skipped" | "failed";
  message: string;
};

export type LocalRolePipelineResult = {
  artifacts: Record<string, unknown>;
  transcriptEvents: RoleTranscriptEvent[];
  usedFallbacks: string[];
  errors: string[];
  attempts: RoleAttempt[];
  finalOutput: string;
};

export type RoleCaller = (input: {
  role: ModelRole;
  modelName: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  settings: LocalModelSettings;
  signal?: AbortSignal;
}) => Promise<string>;

export async function runLocalRolePipeline(input: {
  mode: AgentModeId;
  taskBrief: TaskBrief;
  repoContext: RepoContextBrief;
  contextExcerpts?: ContextExcerpt[];
  settings: LocalModelSettings;
  signal?: AbortSignal;
  roleCaller?: RoleCaller;
}): Promise<LocalRolePipelineResult> {
  const pipeline = getModePipeline(input.mode);
  const artifacts: Record<string, unknown> = {
    taskBrief: input.taskBrief,
    repoContext: input.repoContext,
    contextExcerpts: compactContextExcerpts(input.contextExcerpts),
    pipeline: {
      id: pipeline.id,
      label: pipeline.label,
      steps: pipeline.steps.map((step) => ({ id: step.id, kind: step.kind, role: step.role })),
    },
  };
  const bundle: RoleArtifactBundle = {
    taskBrief: input.taskBrief,
    repoContext: input.repoContext,
    contextExcerpts: compactContextExcerpts(input.contextExcerpts),
  };
  const transcriptEvents: RoleTranscriptEvent[] = [
    { level: "info", message: `Selected ${pipeline.label} local role pipeline.` },
  ];
  const usedFallbacks: string[] = [];
  const errors: string[] = [];
  const attempts: RoleAttempt[] = [];
  let finalOutput = "";

  for (const step of pipeline.steps) {
    if (step.kind === "tool") {
      const validation = createPendingValidationArtifact();
      bundle.validation = validation;
      artifacts.validation = validation;
      attempts.push({
        stepId: step.id,
        role: step.role,
        status: "skipped",
        message: "Validation is a tool step and runs only through the approved command flow.",
      });
      transcriptEvents.push({ level: "info", message: "Prepared allowlisted validation step." });
      continue;
    }

    if (step.kind === "approval") {
      const required = input.taskBrief.risk === "high" || input.taskBrief.risk === "critical";
      attempts.push({
        stepId: step.id,
        role: step.role,
        status: required ? "fallback" : "skipped",
        message: required ? "High-risk work requires human approval." : "Human approval marker skipped for lower risk.",
      });
      if (required) {
        transcriptEvents.push({ level: "warning", message: "High-risk work will require human approval." });
      }
      continue;
    }

    const role = step.role;
    const modelName = resolveModelName(input.settings, role);
    transcriptEvents.push({ level: "info", message: progressMessageForRole(role) });

    try {
      const output = await callRole({
        role,
        modelName,
        settings: input.settings,
        signal: input.signal,
        roleCaller: input.roleCaller,
        bundle,
      });
      attempts.push({
        stepId: step.id,
        role,
        modelName,
        status: "completed",
        message: `${role} completed with ${modelName}.`,
      });
      artifacts[`${role}Output`] = output;
      finalOutput = output || finalOutput;
      applyRoleOutputToArtifacts(role, output, bundle, artifacts);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown local role error.";
      const fallback = applyRoleFallback(role, {
        message,
        bundle,
        artifacts,
        taskRisk: input.taskBrief.risk,
      });
      attempts.push({
        stepId: step.id,
        role,
        modelName,
        status: fallback.stop ? "failed" : "fallback",
        message: fallback.message,
      });
      transcriptEvents.push({
        level: fallback.stop ? "error" : "warning",
        message: fallback.message,
      });
      usedFallbacks.push(`${role}: ${fallback.message}`);
      if (fallback.stop) {
        errors.push(fallback.message);
        break;
      }
      finalOutput = fallback.output || finalOutput;
    }
  }

  if (!finalOutput) {
    const report = createDeterministicFinalReport(bundle);
    artifacts.finalReport = report;
    finalOutput = report.summary;
    usedFallbacks.push("summary: deterministic final report");
  }

  return {
    artifacts,
    transcriptEvents,
    usedFallbacks,
    errors,
    attempts,
    finalOutput,
  };
}

export function resolveModelName(settings: LocalModelSettings, role: ModelRole): string {
  return settings.roleModelNames?.[role]?.trim() || getDefaultProfileForRole(role).defaultModel || settings.modelName;
}

async function callRole(input: {
  role: ModelRole;
  modelName: string;
  settings: LocalModelSettings;
  signal?: AbortSignal;
  roleCaller?: RoleCaller;
  bundle: RoleArtifactBundle;
}): Promise<string> {
  const messages = [
    { role: "system" as const, content: buildRolePrompt(input.role) },
    {
      role: "user" as const,
      content: buildRoleUserPrompt(input.role, input.bundle),
    },
  ];

  if (input.roleCaller) {
    return input.roleCaller({
      role: input.role,
      modelName: input.modelName,
      messages,
      settings: input.settings,
      signal: input.signal,
    });
  }

  let output = "";
  const profile = getDefaultProfileForRole(input.role);
  await streamChatCompletion({
    settings: {
      ...input.settings,
      modelName: input.modelName,
      temperature: profile.temperature ?? input.settings.temperature,
      maxOutputTokens: Math.min(input.settings.maxOutputTokens, input.role === "coder" ? 8192 : 2048),
    },
    messages,
    signal: input.signal,
    onToken: (token) => {
      output += token;
    },
  });

  if (!output.trim()) {
    throw new Error(`${input.role} returned an empty response.`);
  }

  return output.trim();
}

function buildRoleUserPrompt(role: ModelRole, bundle: RoleArtifactBundle): string {
  const artifact = {
    taskBrief: bundle.taskBrief,
    repoContext: bundle.repoContext,
    contextExcerpts: bundle.contextExcerpts,
    plan: bundle.plan,
    patchRequest: bundle.patchRequest,
    validation: bundle.validation,
    review: bundle.review,
  };

  if (role !== "coder") {
    return compactArtifactForPrompt(artifact);
  }

  return [
    "DIRECT CODING TASK",
    bundle.taskBrief.userMessage,
    "",
    "OUTPUT CONTRACT",
    "Return exactly one JSON object. Do not wrap it in markdown.",
    "Use this shape:",
    "{\"summary\":\"prepared complete file\",\"requires_approval\":true,\"actions\":[{\"action\":\"write_file\",\"path\":\"index.html\",\"contentPreview\":\"<!doctype html>...complete file...\",\"reason\":\"Create the requested complete artifact.\"}]}",
    "For a single-file HTML request, create exactly one write_file action with path index.html.",
    "contentPreview must contain the full file content, not a snippet, not pseudocode, and not TODO placeholders.",
    "Do not return a starter template. Do not write comments such as game code goes here, initialize properties, or other logic goes here.",
    "Do not leave class constructors, update methods, draw methods, collision handlers, or restart/reset handlers empty.",
    "For a game request, implement real keyboard handlers, mouse handlers, entity update/draw methods, collision logic, score/health updates, game-state transitions, reset/restart, and requestAnimationFrame loop.",
    "If the complete artifact is long, still return it fully inside contentPreview.",
    "Do not claim browser validation or filesystem writes. Cluex validates and writes only after this proposal.",
    "",
    "SELECTED CONTEXT",
    compactArtifactForPrompt({
      repoContext: bundle.repoContext,
      contextExcerpts: bundle.contextExcerpts,
      plan: bundle.plan,
      patchRequest: bundle.patchRequest,
    }),
  ].join("\n");
}

function applyRoleOutputToArtifacts(
  role: ModelRole,
  output: string,
  bundle: RoleArtifactBundle,
  artifacts: Record<string, unknown>,
) {
  if (role === "planner") {
    const plan = parsePlanArtifact(output) ?? createDeterministicPlanArtifact(bundle);
    bundle.plan = plan;
    artifacts.plan = plan;
  }

  if (role === "coder") {
    const plan = bundle.plan ?? createDeterministicPlanArtifact(bundle);
    const patchRequest = createPatchRequestArtifact({
      taskBrief: bundle.taskBrief,
      repoContext: bundle.repoContext,
      plan,
    });
    bundle.patchRequest = patchRequest;
    artifacts.patchRequest = patchRequest;
  }

  if (role === "reviewer") {
    const review = parseReviewArtifact(output) ?? {
      approved: bundle.taskBrief.risk === "low" || bundle.taskBrief.risk === "medium",
      concerns: [],
      suggestedFixes: [],
    };
    bundle.review = review;
    artifacts.review = review;
  }

  if (role === "summary") {
    const report = createDeterministicFinalReport(bundle);
    bundle.finalReport = report;
    artifacts.finalReport = report;
  }
}

function applyRoleFallback(
  role: ModelRole,
  input: {
    message: string;
    bundle: RoleArtifactBundle;
    artifacts: Record<string, unknown>;
    taskRisk: ToolActionPermissionRisk;
  },
): { stop: boolean; message: string; output?: string } {
  if (role === "router") {
    const classification = classifyUserIntent(input.bundle.taskBrief.userMessage);
    input.artifacts.routerFallback = classification;
    return {
      stop: false,
      message: "Router unavailable; used deterministic classifier.",
      output: JSON.stringify(classification),
    };
  }

  if (role === "requirement_reasoner") {
    input.artifacts.requirementFallback = {
      warning: input.message,
      constraints: input.bundle.taskBrief.constraints,
    };
    return {
      stop: false,
      message:
        input.taskRisk === "critical"
          ? "Requirement reasoner unavailable; keep Quality mode and require human review."
          : "Requirement reasoner unavailable; continued with existing constraints.",
    };
  }

  if (role === "planner") {
    const plan = createDeterministicPlanArtifact(input.bundle);
    input.bundle.plan = plan;
    input.artifacts.plan = plan;
    return {
      stop: false,
      message: "Planner unavailable; used deterministic plan summary.",
      output: plan.summary,
    };
  }

  if (role === "coder") {
    return {
      stop: true,
      message: "Coder role is unavailable; stopped before proposing file changes.",
    };
  }

  if (role === "test_analyzer") {
    input.artifacts.testAnalyzerFallback = {
      summary: "No model test analyzer output; deterministic analyzer will be used when validation output exists.",
    };
    return {
      stop: false,
      message: "Test analyzer unavailable; deterministic analyzer fallback is ready.",
    };
  }

  if (role === "reviewer") {
    const highRisk = input.taskRisk === "high" || input.taskRisk === "critical";
    input.artifacts.review = {
      approved: !highRisk,
      concerns: highRisk ? ["Reviewer unavailable for high-risk work."] : [],
      suggestedFixes: [],
    } satisfies ReviewArtifact;
    return {
      stop: false,
      message: highRisk
        ? "Reviewer unavailable; require human review before applying high-risk changes."
        : "Reviewer unavailable; skipped reviewer for lower-risk work.",
    };
  }

  const report = createDeterministicFinalReport(input.bundle);
  input.bundle.finalReport = report;
  input.artifacts.finalReport = report;
  return {
    stop: false,
    message: "Summary role unavailable; used deterministic summary.",
    output: report.summary,
  };
}

function createPendingValidationArtifact(): ValidationArtifact {
  return {
    command: "allowlisted validation command",
    passed: false,
    summary: "Validation is pending approval and execution.",
    importantLines: [],
  };
}

function createDeterministicFinalReport(bundle: RoleArtifactBundle): FinalReportArtifact {
  return {
    summary: `Prepared ${bundle.taskBrief.mode} local role pipeline artifacts for ${bundle.taskBrief.intent}.`,
    changedFiles: [],
    validationSummary: bundle.validation?.summary ?? "Validation has not run yet.",
    risks: bundle.review?.concerns ?? [],
    nextSteps: ["Review proposed actions, approve safe changes, then run validation."],
  };
}

function parsePlanArtifact(output: string): PlanArtifact | null {
  const parsed = parseJsonObject(output) as Partial<PlanArtifact> | null;
  if (!parsed?.summary || !Array.isArray(parsed.steps)) return null;
  return {
    summary: String(parsed.summary),
    steps: parsed.steps.map(String).slice(0, 6),
    risk: parsed.risk === "low" || parsed.risk === "medium" || parsed.risk === "high" || parsed.risk === "critical"
      ? parsed.risk
      : "medium",
    needsApproval: parsed.needsApproval !== false,
  };
}

function parseReviewArtifact(output: string): ReviewArtifact | null {
  const parsed = parseJsonObject(output) as Partial<ReviewArtifact> | null;
  if (typeof parsed?.approved !== "boolean") return null;
  return {
    approved: parsed.approved,
    concerns: Array.isArray(parsed.concerns) ? parsed.concerns.map(String).slice(0, 8) : [],
    suggestedFixes: Array.isArray(parsed.suggestedFixes)
      ? parsed.suggestedFixes.map(String).slice(0, 8)
      : [],
  };
}

function parseJsonObject(output: string): unknown | null {
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(output.slice(start, end + 1));
  } catch {
    return null;
  }
}

function progressMessageForRole(role: ModelRole): string {
  if (role === "router") return "Cluex is routing the task locally.";
  if (role === "requirement_reasoner") return "Cluex is checking requirements and risks.";
  if (role === "planner") return "Cluex is planning.";
  if (role === "coder") return "Cluex is preparing file changes.";
  if (role === "test_analyzer") return "Cluex is preparing validation analysis.";
  if (role === "reviewer") return "Cluex is reviewing the result.";
  return "Cluex is preparing the summary.";
}

function compactContextExcerpts(excerpts?: ContextExcerpt[]) {
  return (excerpts ?? []).slice(0, 6).map((excerpt) => ({
    projectId: excerpt.projectId,
    rootResolutionRevision: excerpt.rootResolutionRevision,
    indexRevision: excerpt.indexRevision,
    relativePath: excerpt.relativePath,
    canonicalPathValid: excerpt.canonicalPathValid,
    contentHash: excerpt.contentHash,
    startLine: excerpt.startLine,
    endLine: excerpt.endLine,
    truncated: excerpt.truncated,
    selectionReasons: excerpt.selectionReasons,
    untrustedData: true as const,
    text: excerpt.text.slice(0, 12_000),
  }));
}
