import {
  classifyCommandPermission,
  getDefaultAccessProfileId,
  getPermissionDecision,
} from "./tools/accessPolicy";
import { parseCommandToArgv } from "./projectIntelligence/commandContracts";
import type {
  AccessProfileId,
  ProjectRecord,
  ToolActionProposal,
  ToolActionStatus,
  ToolActionType,
} from "./types";
import type { PermissionRequest } from "./tools/accessPolicy";

type NewToolActionInput = {
  project: ProjectRecord;
  taskId?: string;
  type: ToolActionType;
  title: string;
  path?: string;
  rawPath?: string;
  displayPath?: string;
  cwd?: string;
  command?: string;
  contentPreview?: string;
  reason: string;
  accessProfileId?: AccessProfileId;
  hasDiffPreview?: boolean;
  finalConfirmation?: boolean;
};

export const blockedCommandPatterns = [
  /(^|\s)git\s+reset\s+--hard(\s|$)/i,
  /(^|\s)git\s+clean\s+-/i,
  /(^|\s)git\s+push\s+--force(\s|$)/i,
  /(^|\s)rm\s+-rf(\s|$)/i,
  /(^|\s)del\s+\/s\s+\/q(\s|$)/i,
  /(^|\s)format(\.com|\.exe)?(\s|$)/i,
  /(^|\s)shutdown(\.exe)?(\s|$)/i,
  /(^|\s)reg\s+delete(\s|$)/i,
  /(^|\s)powershell(\.exe)?\s+.*Remove-Item\s+.*-Recurse/i,
];

export function createToolActionProposal(input: NewToolActionInput): ToolActionProposal {
  const normalizedInput = normalizeToolActionInput(input);
  const parsedCommand =
    input.type === "run_command" ? parseCommandToArgv(input.command?.trim() ?? "") : undefined;
  const validationMessage = validateToolAction(input.project, normalizedInput);
  const accessProfileId = input.accessProfileId ?? getDefaultAccessProfileId();
  const permissionRequest = getToolActionPermissionRequest(input.project, normalizedInput, validationMessage);
  const permissionDecision = getPermissionDecision(accessProfileId, permissionRequest);
  const autoApproved = canAutoApproveToolAction(accessProfileId, permissionRequest, permissionDecision);
  const status: ToolActionStatus =
    validationMessage.startsWith("Blocked") || permissionDecision.decision === "block"
      ? "blocked"
      : autoApproved
        ? "approved"
        : "pending";
  const createdAt = new Date().toISOString();
  const proposalId = createId("tool");

  return {
    id: proposalId,
    projectId: input.project.id,
    taskId: input.taskId,
    type: input.type,
    title: input.title.trim() || labelForType(input.type),
    path: normalizedInput.path,
    rawPath: normalizedInput.rawPath,
    displayPath: normalizedInput.displayPath,
    projectRoot: input.project.rootPath,
    cwd: normalizedInput.cwd,
    command: input.command?.trim(),
    executable: parsedCommand && parsedCommand.ok ? parsedCommand.executable : undefined,
    argv: parsedCommand && parsedCommand.ok ? parsedCommand.argv : undefined,
    actionId: input.type === "run_command" ? proposalId : undefined,
    executionStatus:
      input.type === "run_command"
        ? status === "approved"
          ? "approved"
          : status === "pending"
            ? "pending_approval"
            : status === "blocked"
              ? "rejected"
              : undefined
        : undefined,
    contentPreview: input.contentPreview?.trim(),
    reason: input.reason.trim(),
    status,
    validationMessage,
    permissionProfileId: accessProfileId,
    permissionCapability: permissionRequest.capability,
    permissionDecision: permissionDecision.decision,
    permissionRisk: permissionDecision.risk,
    permissionReasons: permissionDecision.reasons,
    requiredApprovalLabel: permissionDecision.requiredApprovalLabel,
    permissionAutoApproved: autoApproved,
    createdAt,
    resolvedAt: autoApproved ? createdAt : undefined,
    approvedAt: input.type === "run_command" && autoApproved ? createdAt : undefined,
  };
}

function normalizeToolActionInput(input: NewToolActionInput): NewToolActionInput {
  if (input.type === "run_command") {
    return { ...input, cwd: input.cwd?.trim() };
  }

  const rawPath = input.path?.trim();
  if (!rawPath) {
    return input;
  }

  const resolvedPath = resolveProjectFileActionPath(input.project.rootPath, rawPath);
  return {
    ...input,
    path: resolvedPath ?? rawPath,
    rawPath: input.rawPath ?? rawPath,
    displayPath: input.displayPath ?? toDisplayPath(input.project.rootPath, resolvedPath ?? rawPath),
  };
}

export function resolveProjectFileActionPath(projectRoot: string, path: string): string | null {
  const trimmed = path.trim().replace(/\//g, "\\");
  if (!trimmed || trimmed.split("\\").includes("..")) {
    return null;
  }

  const normalizedRoot = projectRoot.replace(/\//g, "\\").replace(/\\+$/, "");
  const lowerRoot = normalizedRoot.toLowerCase();
  const absolutePath = isAbsolutePath(trimmed)
    ? trimmed.replace(/\\+$/, "")
    : `${normalizedRoot}\\${trimmed}`.replace(/\\+$/, "");
  const lowerAbsolutePath = absolutePath.toLowerCase();

  if (lowerAbsolutePath === lowerRoot || lowerAbsolutePath.startsWith(`${lowerRoot}\\`)) {
    return absolutePath;
  }

  return null;
}

function toDisplayPath(projectRoot: string, path: string): string {
  const normalizedRoot = projectRoot.replace(/\//g, "\\").replace(/\\+$/, "");
  const normalizedPath = path.replace(/\//g, "\\").replace(/\\+$/, "");
  const lowerRoot = normalizedRoot.toLowerCase();
  const lowerPath = normalizedPath.toLowerCase();
  if (lowerPath.startsWith(`${lowerRoot}\\`)) {
    return normalizedPath.slice(normalizedRoot.length + 1);
  }
  return normalizedPath;
}

export function getToolActionPermissionRequest(
  project: ProjectRecord,
  action: Pick<
    NewToolActionInput,
    "type" | "path" | "cwd" | "command" | "hasDiffPreview" | "finalConfirmation"
  >,
  validationMessage = validateToolAction(project, action),
): PermissionRequest {
  if (action.type === "run_command") {
    return classifyCommandPermission(action.command ?? "");
  }

  if (validationMessage.includes("outside the active project root")) {
    return {
      capability: "write_outside_project",
      path: action.path,
      risk: "critical",
      reason: "File action targets a path outside the active project root.",
    };
  }

  if (action.type === "read_file") {
    return {
      capability: "read_project_file",
      path: action.path,
      risk: "low",
      reason: "Read project file content into the local workspace context.",
    };
  }

  return {
    capability: "write_project_file",
    path: action.path,
    risk: "medium",
    hasDiffPreview: action.hasDiffPreview,
    finalConfirmation: action.finalConfirmation,
    reason: "Write project file content after diff review and final confirmation.",
  };
}

export function resolveToolAction(
  action: ToolActionProposal,
  status: Extract<ToolActionStatus, "approved" | "rejected" | "blocked">,
): ToolActionProposal {
  return {
    ...action,
    status,
    resolvedAt: new Date().toISOString(),
  };
}

export function validateToolAction(
  project: ProjectRecord,
  action: Pick<ToolActionProposal, "type" | "path" | "cwd" | "command">,
): string {
  if (action.type === "run_command") {
    return validateCommandAction(project, action.cwd, action.command);
  }

  return validateFileAction(project, action.path);
}

function canAutoApproveToolAction(
  profileId: AccessProfileId,
  request: PermissionRequest,
  decision: ReturnType<typeof getPermissionDecision>,
): boolean {
  if (decision.decision !== "allow") {
    return false;
  }

  if (profileId === "full_access" && request.capability === "write_project_file") {
    return decision.risk === "low" || decision.risk === "medium";
  }

  if (profileId !== "approve_for_me" || decision.risk !== "low") {
    return false;
  }

  return (
    request.capability === "read_project_file" ||
    request.capability === "run_validation_command" ||
    request.capability === "git_read"
  );
}

export function validateFileAction(project: ProjectRecord, path?: string): string {
  if (project.archivedAt) {
    return "Blocked: This project is archived. Restore it before making changes.";
  }

  if (!path?.trim()) {
    return "Blocked: file path is required.";
  }

  if (!isAbsolutePath(path.trim())) {
    return "Blocked: Unresolved relative file action path.";
  }

  const normalizedRoot = normalizePath(project.rootPath);
  const normalizedPath = normalizePath(path);

  if (hasTraversal(normalizedPath)) {
    return "Blocked: file path contains parent directory traversal.";
  }

  if (!isWithinRoot(normalizedRoot, normalizedPath)) {
    return "Blocked: file action is outside the active project root.";
  }

  return "Ready: file action is inside the active project root and requires approval.";
}

export function validateCommandAction(
  project: ProjectRecord,
  cwd?: string,
  command?: string,
): string {
  if (!command?.trim()) {
    return "Blocked: command is required.";
  }

  if (blockedCommandPatterns.some((pattern) => pattern.test(command))) {
    return "Blocked: command matches the dangerous command blocklist.";
  }

  const normalizedRoot = normalizePath(project.rootPath);
  if (!cwd?.trim()) {
    return "Blocked: command cwd is required.";
  }

  const normalizedCwd = normalizePath(cwd);

  if (hasTraversal(normalizedCwd)) {
    return "Blocked: command cwd contains parent directory traversal.";
  }

  if (!isWithinRoot(normalizedRoot, normalizedCwd)) {
    return "Blocked: command cwd is outside the active project root.";
  }

  if (hasProtectedComponent(normalizedRoot, normalizedCwd)) {
    return "Blocked: command cwd is inside a protected project directory.";
  }

  return "Ready: command is inside the active project root and requires approval.";
}

function normalizePath(path: string): string {
  return path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

function isAbsolutePath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\");
}

function hasTraversal(path: string): boolean {
  return path.split("\\").includes("..");
}

function isWithinRoot(root: string, path: string): boolean {
  if (!root || root === "unassigned") {
    return false;
  }

  return path === root || path.startsWith(`${root}\\`);
}

function hasProtectedComponent(root: string, path: string): boolean {
  if (path === root) {
    return false;
  }

  const relative = path.startsWith(`${root}\\`) ? path.slice(root.length + 1) : path;
  return relative
    .split("\\")
    .some((part) => [".git", "node_modules", "target", "dist", "build"].includes(part));
}

function labelForType(type: ToolActionType): string {
  if (type === "read_file") {
    return "Read file";
  }

  if (type === "write_file") {
    return "Write file";
  }

  return "Run command";
}

function createId(prefix: string): string {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}
