import type { ToolActionProposal } from "./types";
import { canPassPolicyDecision, getPolicyGuardMessage } from "./policyGuards";

export function canPreviewWrite(action: ToolActionProposal): boolean {
  return (
    action.type === "write_file" &&
    action.status === "approved" &&
    Boolean(action.path) &&
    Boolean(action.contentPreview) &&
    canPassPolicyDecision(action)
  );
}

export function canFinalConfirmWrite(action: ToolActionProposal): boolean {
  return (
    action.type === "write_file" &&
    action.status === "previewed" &&
    canPassPolicyDecision(action)
  );
}

export function canExecuteWrite(action: ToolActionProposal): boolean {
  return (
    action.type === "write_file" &&
    action.status === "final_confirmed" &&
    Boolean(action.path) &&
    Boolean(action.contentPreview) &&
    canPassPolicyDecision(action)
  );
}

export function getWriteGuardMessage(action: ToolActionProposal): string {
  if (action.type !== "write_file") {
    return "This guard applies only to write-file actions.";
  }

  if (!canPassPolicyDecision(action)) {
    return getPolicyGuardMessage(action);
  }

  if (action.status === "pending") {
    return "Write requires approval before diff preview.";
  }

  if (action.status === "approved") {
    return "Approved. Generate a diff preview before final confirmation.";
  }

  if (action.status === "previewed") {
    return "Diff preview recorded. Final confirmation is required before writing.";
  }

  if (action.status === "final_confirmed") {
    return "Final confirmation recorded. Write execution is available in the Tauri desktop app.";
  }

  if (action.status === "blocked") {
    return "Blocked write action cannot continue.";
  }

  if (action.status === "rejected") {
    return "Rejected write action cannot continue.";
  }

  return "Write action is not executable in the current phase.";
}
