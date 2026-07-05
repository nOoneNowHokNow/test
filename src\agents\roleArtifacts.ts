import type { AgentModeId } from "./modePipelines";
import type { RepoContextSelection } from "./repoContextSelector";
import type { UserIntent } from "./intentClassifier";

export type ArtifactRisk = "low" | "medium" | "high" | "critical";

export type TaskBrief = {
  runId: string;
  projectId: string;
  userMessage: string;
  intent: string;
  risk: ArtifactRisk;
  mode: AgentModeId;
  constraints: string[];
};

export type RepoContextBrief = {
  selectedFiles: Array<{
    path: string;
    reason: string;
    priority: "high" | "medium" | "low";
  }>;
  summary: string;
};

export type PromptContextExcerpt = {
  projectId: string;
  rootResolutionRevision: string;
  indexRevision: string;
  relativePath: string;
  canonicalPathValid: boolean;
  contentHash?: string;
  startLine: number;
  endLine: number;
  truncated: boolean;
  selectionReasons: string[];
  untrustedData: true;
  text: string;
};

export type PlanArtifact = {
  summary: string;
  steps: string[];
  risk: ArtifactRisk;
  needsApproval: boolean;
};

export type PatchRequestArtifact = {
  task: string;
  planSummary: string;
  selectedFiles: string[];
  constraints: string[];
};

export type ValidationArtifact = {
  command: string;
  passed: boolean;
  exitCode?: number;
  summary: string;
  importantLines: string[];
};

export type ReviewArtifact = {
  approved: boolean;
  concerns: string[];
  suggestedFixes: string[];
};

export type FinalReportArtifact = {
  summary: string;
  changedFiles: string[];
  validationSummary: string;
  risks: string[];
  nextSteps: string[];
};

export type RoleArtifactBundle = {
  taskBrief: TaskBrief;
  repoContext: RepoContextBrief;
  contextExcerpts?: PromptContextExcerpt[];
  plan?: PlanArtifact;
  patchRequest?: PatchRequestArtifact;
  validation?: ValidationArtifact;
  review?: ReviewArtifact;
  finalReport?: FinalReportArtifact;
};

export function createTaskBrief(input: {
  runId: string;
  projectId: string;
  userMessage: string;
  intent: UserIntent;
  risk: ArtifactRisk | "medium" | "high" | "low";
  mode: AgentModeId;
}): TaskBrief {
  return {
    runId: input.runId,
    projectId: input.projectId,
    userMessage: input.userMessage.trim(),
    intent: input.intent,
    risk: normalizeRisk(input.risk),
    mode: input.mode,
    constraints: [
      "Local-only model endpoint; no cloud provider.",
      "One active local model role at a time.",
      "Use file-change proposals and approval policy before writes.",
      "Use allowlisted validation commands only.",
      "Do not claim hidden execution.",
    ],
  };
}

export function createRepoContextBrief(selection: RepoContextSelection): RepoContextBrief {
  return {
    selectedFiles: selection.selectedFiles.slice(0, 8),
    summary: selection.summary,
  };
}

export function createDeterministicPlanArtifact(input: {
  taskBrief: TaskBrief;
  repoContext: RepoContextBrief;
}): PlanArtifact {
  return {
    summary: `Work on ${input.taskBrief.intent} with ${input.repoContext.selectedFiles.length} selected context file${input.repoContext.selectedFiles.length === 1 ? "" : "s"}.`,
    steps: [
      "Read the selected context.",
      "Prepare the smallest safe file-change proposal.",
      "Queue allowlisted validation if available.",
    ],
    risk: input.taskBrief.risk,
    needsApproval: input.taskBrief.risk !== "low",
  };
}

export function createPatchRequestArtifact(input: {
  taskBrief: TaskBrief;
  repoContext: RepoContextBrief;
  plan: PlanArtifact;
}): PatchRequestArtifact {
  return {
    task: input.taskBrief.userMessage,
    planSummary: input.plan.summary,
    selectedFiles: input.repoContext.selectedFiles.map((file) => file.path),
    constraints: input.taskBrief.constraints,
  };
}

export function compactArtifactForPrompt(artifact: unknown): string {
  return JSON.stringify(artifact, null, 2).slice(0, 6000);
}

function normalizeRisk(risk: string): ArtifactRisk {
  if (risk === "critical" || risk === "high" || risk === "medium" || risk === "low") {
    return risk;
  }
  return "medium";
}
