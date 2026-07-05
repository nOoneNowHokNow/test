import type {
  FileChangeKind,
  FileChangeProposal,
  ProjectRecord,
  RunAuditEvent,
  ToolActionPermissionRisk,
  ToolActionProposal,
} from "./types";
import { stableContentHash } from "./contentIdentity";

export function createFileChangeProposalFromAction(input: {
  action: ToolActionProposal;
  beforeContent?: string;
  project: ProjectRecord;
  runId: string;
}): FileChangeProposal {
  if (input.action.type !== "write_file" || !input.action.path) {
    throw new Error("File change proposals require a write_file action with a path.");
  }

  const relativePath = toRelativePath(input.project.rootPath, input.action.path);
  const kind: FileChangeKind = input.beforeContent ? "modify" : "create";
  const risk = classifyFileChangeRisk({
    kind,
    relativePath,
    fileCount: 1,
  });

  return {
    id: `file_change_${input.action.id}`,
    runId: input.runId,
    projectId: input.project.id,
    actionId: input.action.id,
    kind,
    relativePath,
    absolutePath: input.action.path,
    beforeContent: input.beforeContent,
    afterContent: input.action.contentPreview ?? "",
    proposalContentHash: stableContentHash(input.action.contentPreview ?? ""),
    reason: input.action.reason,
    risk,
    status: input.action.status === "approved" ? "approved" : "proposed",
    createdAt: input.action.createdAt,
  };
}

export function createRunAuditEvent(input: {
  runId: string;
  projectId: string;
  type: RunAuditEvent["type"];
  message: string;
  metadata?: Record<string, unknown>;
}): RunAuditEvent {
  return {
    id: `audit_${Date.now().toString(36)}_${Math.random().toString(16).slice(2)}`,
    runId: input.runId,
    projectId: input.projectId,
    type: input.type,
    message: input.message,
    metadata: input.metadata,
    createdAt: new Date().toISOString(),
  };
}

export function classifyFileChangeRisk(input: {
  fileCount: number;
  kind: FileChangeKind;
  relativePath: string;
}): ToolActionPermissionRisk {
  const path = input.relativePath.replace(/\\/g, "/").toLowerCase();

  if (input.kind === "delete" || path.includes("..")) {
    return "critical";
  }

  if (input.fileCount > 5) {
    return "high";
  }

  if (
    path === "package.json" ||
    path.endsWith("/package.json") ||
    path.endsWith(".config.js") ||
    path.endsWith(".config.ts") ||
    path.endsWith(".config.mjs") ||
    path.includes("auth") ||
    path.includes("security") ||
    path.includes("payment") ||
    path.includes("database") ||
    path.includes("migration")
  ) {
    return "high";
  }

  if (path.endsWith(".json") || path.endsWith(".toml") || path.endsWith(".yml") || path.endsWith(".yaml")) {
    return "medium";
  }

  return "low";
}

export function shouldAutoApplyFileChange(input: {
  accessProfileId: "ask_for_approval" | "approve_for_me" | "full_access";
  fileCount: number;
  kind: FileChangeKind;
  relativePath: string;
  risk: ToolActionPermissionRisk;
}): boolean {
  if (input.accessProfileId === "ask_for_approval") {
    return false;
  }

  if (input.kind === "delete" || input.risk === "critical") {
    return false;
  }

  if (input.accessProfileId === "approve_for_me") {
    return input.fileCount <= 3 && input.risk === "low";
  }

  return input.risk === "low" || input.risk === "medium";
}

function toRelativePath(projectRoot: string, absolutePath: string): string {
  const normalizedRoot = projectRoot.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  const normalizedPath = absolutePath.replace(/\//g, "\\");
  const comparablePath = normalizedPath.toLowerCase();

  if (comparablePath === normalizedRoot) {
    return ".";
  }

  if (comparablePath.startsWith(`${normalizedRoot}\\`)) {
    return normalizedPath.slice(projectRoot.replace(/\//g, "\\").replace(/\\+$/, "").length + 1);
  }

  return normalizedPath;
}
