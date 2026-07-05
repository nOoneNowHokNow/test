import type { ToolActionProposal } from "./types";

export function canPassPolicyDecision(action: ToolActionProposal): boolean {
  return action.permissionDecision !== "block";
}

export function getPolicyGuardMessage(action: ToolActionProposal): string {
  if (!action.permissionDecision) {
    return "Policy metadata is unavailable; legacy approval guards still apply.";
  }

  if (action.permissionDecision === "block") {
    return `Policy blocked this action: ${(action.permissionReasons ?? []).join(" ")}`;
  }

  if (action.permissionDecision === "ask") {
    return `${action.requiredApprovalLabel ?? "Approval required"} before execution.`;
  }

  return "Policy allows this action, but existing approval and execution guards still apply.";
}
