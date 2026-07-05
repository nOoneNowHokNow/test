export type VisibleAgentMode = "fast" | "default" | "quality" | "autonomous";

export type InternalAgentRoutingMode = "auto" | VisibleAgentMode;

export type InternalTaskIntent =
  | "plan"
  | "build"
  | "fix"
  | "research"
  | "document"
  | "automation"
  | "review"
  | "deploy";

export type VisibleModeDefinition = {
  id: VisibleAgentMode;
  label: string;
  description: string;
  riskHint: "low" | "medium" | "high";
};

export const visibleAgentModes: VisibleModeDefinition[] = [
  {
    id: "fast",
    label: "Fast",
    description: "For small, low-risk edits and quick prototypes.",
    riskHint: "low",
  },
  {
    id: "default",
    label: "Default",
    description: "For normal coding tasks: features, bugs, refactors, tests.",
    riskHint: "medium",
  },
  {
    id: "quality",
    label: "Quality",
    description:
      "For risky or important work: auth, permissions, database, security, production-impacting changes.",
    riskHint: "high",
  },
  {
    id: "autonomous",
    label: "Autonomous Task",
    description: "For approved multi-step work with durable checkpoints, role models, validation, and review.",
    riskHint: "high",
  },
];

export const visibleModeDefinitions = visibleAgentModes;

export function mapVisibleModeToDefaultIntent(mode: InternalAgentRoutingMode): InternalTaskIntent {
  if (mode === "fast") {
    return "build";
  }

  if (mode === "quality") {
    return "review";
  }

  if (mode === "autonomous") {
    return "build";
  }

  return "plan";
}

export function isDeployVisibleAsPrimaryMode(): boolean {
  return false;
}
