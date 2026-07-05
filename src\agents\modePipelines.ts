import type { VisibleAgentMode } from "../app/visibleModes";
import type { ToolActionPermissionRisk } from "../types";
import type { UserIntent } from "./intentClassifier";
import type { ModelRole } from "./modelProfiles";

export type AgentModeId = VisibleAgentMode;

export type PipelineStep =
  | {
      id: string;
      kind: "model";
      role: ModelRole;
      required: boolean;
      description: string;
    }
  | {
      id: string;
      kind: "tool";
      role: "validation";
      required: boolean;
      description: string;
    }
  | {
      id: string;
      kind: "approval";
      role: "human_approval_when_high_risk";
      required: boolean;
      description: string;
    };

export type ModePipeline = {
  id: AgentModeId;
  label: string;
  description: string;
  maxRetries: number;
  steps: PipelineStep[];
};

export const modePipelines: Record<AgentModeId, ModePipeline> = {
  fast: {
    id: "fast",
    label: "Fast",
    description: "Router, small coder, and summary roles for low-risk work.",
    maxRetries: 1,
    steps: [
      modelStep("router", true, "Classify the task and confirm low-risk scope."),
      modelStep("coder", true, "Prepare a minimal file-change proposal."),
      modelStep("summary", false, "Summarize the proposed result."),
    ],
  },
  default: {
    id: "default",
    label: "Default",
    description: "Router, planner, coder, test analyzer, and summary roles for daily coding work.",
    maxRetries: 2,
    steps: [
      modelStep("router", true, "Classify the task, risk, and workflow depth."),
      modelStep("planner", false, "Create a compact implementation plan."),
      modelStep("coder", true, "Prepare bounded file-change and validation proposals."),
      modelStep("test_analyzer", false, "Analyze validation output if available."),
      modelStep("summary", false, "Summarize the result in plain language."),
    ],
  },
  quality: {
    id: "quality",
    label: "Quality",
    description: "Risk reasoner, planner, coder, validation, reviewer, summary, and human approval markers.",
    maxRetries: 3,
    steps: [
      modelStep("router", true, "Classify the task, risk, and workflow depth."),
      modelStep("requirement_reasoner", false, "Identify edge cases, constraints, and risks."),
      modelStep("planner", true, "Create a careful implementation plan."),
      modelStep("coder", true, "Prepare bounded file-change and validation proposals."),
      {
        id: "validation",
        kind: "tool",
        role: "validation",
        required: false,
        description: "Run allowlisted local validation when approved and available.",
      },
      modelStep("reviewer", false, "Review risks, diff intent, and validation evidence."),
      modelStep("summary", false, "Write the final user-facing report."),
      {
        id: "human_approval_when_high_risk",
        kind: "approval",
        role: "human_approval_when_high_risk",
        required: true,
        description: "Require human approval for high-risk or critical work.",
      },
    ],
  },
  autonomous: {
    id: "autonomous",
    label: "Autonomous Task",
    description: "Durable task graph with planner, coder, validation, reviewer, checkpoints, and explicit grants.",
    maxRetries: 2,
    steps: [
      modelStep("planner", true, "Extract requirements and create a bounded task graph."),
      modelStep("coder", true, "Execute one approved ready leaf at a time."),
      {
        id: "validation",
        kind: "tool",
        role: "validation",
        required: true,
        description: "Run approved local validation before checkpointing a leaf.",
      },
      modelStep("reviewer", true, "Review actual source, diff intent, and validation evidence."),
      {
        id: "human_approval_when_high_risk",
        kind: "approval",
        role: "human_approval_when_high_risk",
        required: true,
        description: "Require scope and side-effect approval before execution.",
      },
    ],
  },
};

export function getModePipeline(mode: AgentModeId): ModePipeline {
  return modePipelines[mode];
}

export function selectPipelineMode(input: {
  userSelectedMode: AgentModeId;
  task: string;
  risk: ToolActionPermissionRisk | "low" | "medium" | "high";
  intent: UserIntent;
  changedFileCount?: number;
  repeatedValidationFailure?: boolean;
  qualityPipelineEnabled?: boolean;
}): AgentModeId {
  const deterministic = routeTaskToPipelineMode(input.task, input.intent, input.risk);
  const requested = input.userSelectedMode;

  if (requested === "autonomous") {
    return "autonomous";
  }

  const taskNeedsQuality =
    deterministic === "quality" ||
    input.repeatedValidationFailure ||
    input.changedFileCount !== undefined && input.changedFileCount >= 6;

  if (taskNeedsQuality) {
    return input.qualityPipelineEnabled === false ? "default" : "quality";
  }

  if (requested === "quality") {
    return "quality";
  }

  if (requested === "fast" && deterministic !== "fast") {
    return "default";
  }

  return requested === "default" ? deterministic === "fast" ? "default" : deterministic : requested;
}

export function routeTaskToPipelineMode(
  task: string,
  intent: UserIntent,
  risk: ToolActionPermissionRisk | "low" | "medium" | "high",
): AgentModeId {
  const text = task.toLowerCase();
  if (
    intent === "create_project" ||
    /(autonomous|continue until complete|until complete|full implementation|end-to-end|large task|many files|multi-step)/i.test(text)
  ) {
    return "autonomous";
  }

  if (
    risk === "high" ||
    risk === "critical" ||
    intent === "security_check" ||
    /(auth|login|permission|security|payment|billing|checkout|database|sqlite|migration|token|password|admin)/i.test(text)
  ) {
    return "quality";
  }

  if (
    risk === "low" &&
    /(copy|label|wording|typo|small|simple|css|color|docs?|readme|text)/i.test(text) &&
    !/(auth|database|security|payment|permission)/i.test(text)
  ) {
    return "fast";
  }

  return "default";
}

function modelStep(role: ModelRole, required: boolean, description: string): PipelineStep {
  return {
    id: role,
    kind: "model",
    role,
    required,
    description,
  };
}
