import type { CommandKind, CommandRisk, ProjectTemplateFile } from "../types";

export type RootEvidenceStrength = "strong" | "medium" | "weak";
export type RootEvidenceScope = "repo" | "workspace" | "package" | "tool" | "input";
export type RootResolutionConfidence = "high" | "medium" | "low" | "ambiguous" | "rejected";
export type ProjectKind =
  | "react-vite"
  | "node"
  | "npm-workspace"
  | "pnpm-workspace"
  | "rust-crate"
  | "rust-workspace"
  | "python"
  | "tauri-react"
  | "static"
  | "unknown"
  | "rejected";

export type RootEvidence = {
  marker: string;
  path: string;
  strength: RootEvidenceStrength;
  scope: RootEvidenceScope;
  reason: string;
};

export type ProjectRootResolution = {
  projectId: string;
  inputPath: string;
  canonicalInputPath: string;
  repoRoot?: string;
  workspaceRoot: string;
  packageRoot: string;
  toolRoot?: string;
  rootEvidence: RootEvidence[];
  confidence: RootResolutionConfidence;
  projectKind: ProjectKind;
  manifestPaths: string[];
  lockfilePaths: string[];
  vcsKind?: "git";
  resolutionWarnings: string[];
  rootResolutionRevision: string;
  resolvedAt: string;
};

export type KnownProjectFile = {
  path: string;
  isDir?: boolean;
  sizeBytes?: number;
  modifiedAt?: string;
  content?: string;
  binary?: boolean;
  symlink?: boolean;
};

export type FileKind =
  | "manifest"
  | "lockfile"
  | "source"
  | "test"
  | "configuration"
  | "documentation"
  | "asset"
  | "generated"
  | "model"
  | "binary"
  | "other";

export type FileIndexEntry = {
  projectId: string;
  rootId: string;
  canonicalPath: string;
  relativePath: string;
  packageRoot: string;
  fileKind: FileKind;
  language?: string;
  sizeBytes: number;
  modifiedAt?: string;
  contentHash: string;
  binary: boolean;
  generated: boolean;
  ignored: boolean;
  ignoreReason?: string;
  safeToRead: boolean;
  symbolSummary: string[];
  lastIndexedAt: string;
};

export type RepoPackage = {
  packageRoot: string;
  kind: ProjectKind;
  manifestPaths: string[];
};

export type RepoMap = {
  projectId: string;
  rootResolution: ProjectRootResolution;
  packages: RepoPackage[];
  manifests: string[];
  lockfiles: string[];
  entrypoints: string[];
  tests: string[];
  configs: string[];
  sourceDirectories: string[];
  fileEntries: FileIndexEntry[];
  dependencyHints: string[];
  languageCounts: Record<string, number>;
  ignoredCounts: Record<string, number>;
  warnings: string[];
  truncated: boolean;
  truncationReason?: string;
  indexRevision: string;
  createdAt: string;
  updatedAt: string;
};

export type ContextCandidate = {
  path: string;
  reason: string[];
  score: number;
  estimatedTokens: number;
  selectedRanges: Array<{ startLine: number; endLine: number; reason: string }>;
  packageAffinity: "same-package" | "workspace" | "repo" | "unknown";
  symbolMatches: string[];
  riskFlags: string[];
};

export type ContextSelection = {
  projectId: string;
  runId: string;
  query: string;
  budget: {
    maxTokens: number;
    maxFiles: number;
  };
  candidatesConsidered: number;
  selectedCandidates: ContextCandidate[];
  excludedCandidates: Array<{ path: string; reason: string }>;
  totalEstimatedTokens: number;
  selectionReasons: string[];
  indexRevision: string;
  truncated: boolean;
};

export type EnvironmentPolicy = {
  inheritSafeEnvironment: boolean;
  exposedVariables: string[];
  blockedVariables: string[];
};

export type CommandProposal = {
  id: string;
  runId: string;
  projectId: string;
  source: "model" | "validation_discovery" | "user" | "template";
  executable: string;
  argv: string[];
  command: string;
  cwd: string;
  environmentPolicy: EnvironmentPolicy;
  timeoutMs: number;
  maxOutputBytes: number;
  riskClass: CommandRisk;
  riskReasons: string[];
  kind: CommandKind;
  grounding: string[];
  requiresApproval: boolean;
  blocked: boolean;
  createdAt: string;
};

export type CommandExecutionResult = {
  id: string;
  commandProposalId: string;
  runId: string;
  projectId: string;
  status: "running" | "success" | "failed" | "blocked" | "timed_out" | "unavailable";
  exitCode?: number;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  processId?: number;
  terminationReason?: string;
  observedCwd: string;
};

export type ValidationPlanCommand = {
  id: string;
  command: string;
  executable: string;
  argv: string[];
  cwd: string;
  reason: string;
  kind: "test" | "build" | "typecheck" | "lint" | "security" | "check" | "other";
  groundedFrom: string[];
};

export type ValidationPlan = {
  id: string;
  projectId: string;
  packageRoot: string;
  rootResolutionRevision: string;
  indexRevision?: string;
  discoveredFrom: string[];
  commands: ValidationPlanCommand[];
  selectionReason: string;
  grounded: boolean;
  warnings: string[];
  createdAt: string;
};

export type TemplateVariable = {
  name: string;
  label: string;
  required: boolean;
  defaultValue?: string;
};

export type TemplateDescriptor = {
  id: string;
  version: string;
  displayName: string;
  projectKind: ProjectKind;
  files: ProjectTemplateFile[];
  directories: string[];
  variables: TemplateVariable[];
  defaultValidation: string[];
  networkRequired: boolean;
  packageInstallRequired: boolean;
  licenseNotice: string;
};
