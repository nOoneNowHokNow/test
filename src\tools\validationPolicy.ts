import { classifyCommand } from "./commandPolicy";

export type ValidationMode = "fast" | "default" | "quality";

export function getMaxValidationFixAttempts(mode: ValidationMode): number {
  if (mode === "fast") return 1;
  if (mode === "quality") return 3;
  return 2;
}

export function canAutoRunValidationCommand(command: string): boolean {
  const policy = classifyCommand(command);
  return (
    (policy.kind === "validation" || policy.kind === "read_only_git") &&
    policy.risk === "low" &&
    policy.allowedInApproveForMe &&
    !policy.blockedByDefault
  );
}

export function getValidationPolicyReason(command: string): string {
  const policy = classifyCommand(command);
  if (canAutoRunValidationCommand(command)) {
    return "Known low-risk local validation command.";
  }
  return `Not auto-runnable validation: ${policy.kind}, ${policy.risk}. ${policy.reasons.join(" ")}`;
}

