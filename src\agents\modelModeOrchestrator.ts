import type { ToolActionPermissionRisk } from "../types";
import type { UserIntent } from "./intentClassifier";
import { getModePipeline, routeTaskToPipelineMode, type AgentModeId } from "./modePipelines";
import type { ModelRole } from "./modelProfiles";

export type AgentRole = ModelRole | "validation" | "human_approval_when_high_risk";

export type AgentModePlan = {
  mode: AgentModeId;
  steps: Array<{
    role: AgentRole;
    modelProfileId?: string;
    inputContract: string;
    outputContract: string;
    required: boolean;
  }>;
};

export function getAgentModePlan(mode: AgentModeId): AgentModePlan {
  const pipeline = getModePipeline(mode);
  return {
    mode,
    steps: pipeline.steps.map((step) => ({
      role: step.role,
      inputContract: "compact task brief, selected repo context, and prior role artifact",
      outputContract:
        step.kind === "model"
          ? "compact role artifact or Cluex tool action JSON"
          : "recorded validation or approval status",
      required: step.required,
    })),
  };
}

export function routeTaskToAgentMode(
  taskText: string,
  risk: ToolActionPermissionRisk | "low" | "medium" | "high" = "medium",
  intent: UserIntent = "unknown",
): AgentModeId {
  return routeTaskToPipelineMode(taskText, intent, risk);
}
