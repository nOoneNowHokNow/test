import type { ToolActionProposal } from "./types";
import { canPassPolicyDecision, getPolicyGuardMessage } from "./policyGuards";

export const MIN_COMMAND_TIMEOUT_MS = 1_000;
export const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
export const MAX_COMMAND_TIMEOUT_MS = 300_000;

export type ValidationCommandPreset = {
  id: "test" | "frontend-build" | "native-build";
  label: string;
  command: string;
  timeoutMs: number;
  reason: string;
};

export type CommandCancellationReadiness = {
  cancellable: boolean;
  title: string;
  detail: string;
  nextStep: string;
};

export const validationCommandPresets: ValidationCommandPreset[] = [
  {
    id: "test",
    label: "Tests",
    command: "npm test",
    timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
    reason: "Run the project test suite.",
  },
  {
    id: "frontend-build",
    label: "Frontend build",
    command: "npm run build",
    timeoutMs: 180_000,
    reason: "Run TypeScript and Vite production build validation.",
  },
  {
    id: "native-build",
    label: "Native build",
    command: "npm run tauri -- build",
    timeoutMs: MAX_COMMAND_TIMEOUT_MS,
    reason: "Build the Tauri desktop app and installer bundles.",
  },
];

export function canExecuteCommand(action: ToolActionProposal): boolean {
  return (
    action.type === "run_command" &&
    action.status === "approved" &&
    (action.executionStatus === undefined || action.executionStatus === "approved") &&
    Boolean(action.cwd) &&
    Boolean(action.executable || action.command) &&
    canPassPolicyDecision(action)
  );
}

export function canExecuteTemplateBatch(action: ToolActionProposal): boolean {
  return (
    action.type === "template_batch" &&
    action.status === "approved" &&
    action.batchExecutionStatus === "approved" &&
    Boolean(action.projectRoot) &&
    Array.isArray(action.plannedFiles) &&
    action.plannedFiles.length > 0
  );
}

export function getCommandGuardMessage(action: ToolActionProposal): string {
  if (action.type !== "run_command") {
    return "This guard applies only to command actions.";
  }

  if (!canPassPolicyDecision(action)) {
    return getPolicyGuardMessage(action);
  }

  if (action.status === "pending") {
    return "Command requires approval before execution.";
  }

  if (action.status === "approved") {
    return "Approved command can run in the Tauri desktop app with cwd and blocklist validation.";
  }

  if (action.status === "blocked") {
    return "Blocked command cannot run.";
  }

  if (action.status === "rejected") {
    return "Rejected command cannot run.";
  }

  return "Command action is not executable in the current state.";
}

export function clampCommandTimeoutMs(timeoutMs: number): number {
  if (!Number.isFinite(timeoutMs)) {
    return DEFAULT_COMMAND_TIMEOUT_MS;
  }

  return Math.min(MAX_COMMAND_TIMEOUT_MS, Math.max(MIN_COMMAND_TIMEOUT_MS, Math.round(timeoutMs)));
}

export function getCommandTimeoutMessage(timeoutMs: number): string {
  const clamped = clampCommandTimeoutMs(timeoutMs);
  if (timeoutMs !== clamped) {
    return `Timeout will be clamped to ${clamped} ms.`;
  }

  return `Timeout: ${clamped} ms.`;
}

export function getCommandCancellationReadiness(): CommandCancellationReadiness {
  return {
    cancellable: false,
    title: "Cancel command: planned, not enabled",
    detail:
      "Current native command execution waits synchronously and does not expose a run handle to the frontend.",
    nextStep:
      "Add a native command registry with run ids, status polling, and process-tree cleanup before enabling cancel.",
  };
}
