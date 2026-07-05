import type {
  KnownProjectFile,
  ProjectKind,
  ProjectRootResolution,
  RootEvidence,
  RootEvidenceStrength,
  RootEvidenceScope,
} from "./types";
import {
  ancestorPaths,
  basename,
  dirname,
  isPathInsideOrEqual,
  joinProjectPath,
  normalizeComparablePath,
  normalizeProjectPath,
  relativePathFromRoot,
} from "./path";

export type ProjectRootResolutionInput = {
  projectId: string;
  inputPath: string;
  entries?: KnownProjectFile[];
  manifestTextByPath?: Record<string, string>;
  toolRoot?: string;
  now?: string;
};

const manifestNames = new Set([
  "package.json",
  "Cargo.toml",
  "pyproject.toml",
  "vite.config.ts",
  "vite.config.js",
  "index.html",
]);
const lockfileNames = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
  "Cargo.lock",
  "poetry.lock",
  "requirements.txt",
]);

export function resolveProjectRoot(input: ProjectRootResolutionInput): ProjectRootResolution {
  const resolvedAt = input.now ?? new Date().toISOString();
  const canonicalInputPath = normalizeProjectPath(input.inputPath);
  const toolRoot = input.toolRoot ? normalizeProjectPath(input.toolRoot) : undefined;
  const warnings: string[] = [];
  const evidence: RootEvidence[] = [
    evidenceItem("explicit user-selected directory", canonicalInputPath, "strong", "input", "Resolution started from the selected project path."),
  ];

  if (!canonicalInputPath) {
    return rejected(input, canonicalInputPath, resolvedAt, "project root unresolved");
  }
  if (toolRoot && isPathInsideOrEqual(toolRoot, canonicalInputPath)) {
    return {
      ...rejected(input, canonicalInputPath, resolvedAt, "tool-root-rejected"),
      toolRoot,
      rootEvidence: [
        ...evidence,
        evidenceItem("tool_root", toolRoot, "strong", "tool", "Selected path is the Cluex tool root or a descendant."),
      ],
    };
  }

  const root = commonAncestorRoot(canonicalInputPath, input.entries ?? []);
  const entries = normalizeEntries(root, input.entries ?? []);
  const manifestPaths = entries
    .filter((entry) => !entry.isDir && manifestNames.has(basename(entry.relativePath)))
    .map((entry) => entry.relativePath)
    .sort();
  const lockfilePaths = entries
    .filter((entry) => !entry.isDir && lockfileNames.has(basename(entry.relativePath)))
    .map((entry) => entry.relativePath)
    .sort();
  const gitRoot = detectGitRoot(root, entries);
  const packageRoots = detectPackageRoots(root, entries);
  const workspaceRoot = detectWorkspaceRoot(root, entries, input.manifestTextByPath) ?? root;
  const packageRoot = choosePackageRoot(root, canonicalInputPath, packageRoots, workspaceRoot);

  if (gitRoot) {
    evidence.push(evidenceItem(".git", gitRoot, "strong", "repo", "Git marker identifies the repository root."));
  }
  if (workspaceRoot !== root || hasWorkspaceMarker(root, entries, input.manifestTextByPath)) {
    evidence.push(evidenceItem("workspace manifest", workspaceRoot, "strong", "workspace", "Workspace marker identifies the workspace root."));
  }
  for (const manifest of manifestPaths.slice(0, 8)) {
    evidence.push(
      evidenceItem(
        basename(manifest),
        joinProjectPath(root, manifest),
        manifest === "package.json" || manifest === "Cargo.toml" || manifest === "pyproject.toml" ? "strong" : "medium",
        "package",
        "Project manifest contributes to package-kind detection.",
      ),
    );
  }

  const hasRootManifest = entries.some(
    (entry) =>
      entry.relativePath === "package.json" ||
      entry.relativePath === "Cargo.toml" ||
      entry.relativePath === "pyproject.toml" ||
      entry.relativePath === "index.html",
  );
  const childPackageRoots = packageRoots.filter((candidate) => normalizeComparablePath(candidate) !== normalizeComparablePath(root));
  let confidence: ProjectRootResolution["confidence"] = evidence.some((item) => item.strength === "strong")
    ? "high"
    : manifestPaths.length > 0
      ? "medium"
      : "low";
  if (!hasRootManifest && childPackageRoots.length > 1) {
    confidence = "ambiguous";
    warnings.push("root ambiguity: multiple child package roots were detected without a root manifest");
  }

  const projectKind = detectProjectKind(root, entries, input.manifestTextByPath);
  if (entries.length === 0) {
    warnings.push("project file listing unavailable or empty");
  }

  return {
    projectId: input.projectId,
    inputPath: input.inputPath,
    canonicalInputPath,
    repoRoot: gitRoot,
    workspaceRoot,
    packageRoot,
    toolRoot,
    rootEvidence: evidence,
    confidence,
    projectKind,
    manifestPaths,
    lockfilePaths,
    vcsKind: gitRoot ? "git" : undefined,
    resolutionWarnings: warnings,
    rootResolutionRevision: stableRevision([
      input.projectId,
      canonicalInputPath,
      gitRoot ?? "",
      workspaceRoot,
      packageRoot,
      projectKind,
      manifestPaths.join("|"),
      lockfilePaths.join("|"),
    ].join("\n")),
    resolvedAt,
  };
}

function rejected(
  input: ProjectRootResolutionInput,
  canonicalInputPath: string,
  resolvedAt: string,
  reason: string,
): ProjectRootResolution {
  return {
    projectId: input.projectId,
    inputPath: input.inputPath,
    canonicalInputPath,
    repoRoot: undefined,
    workspaceRoot: canonicalInputPath,
    packageRoot: canonicalInputPath,
    toolRoot: input.toolRoot ? normalizeProjectPath(input.toolRoot) : undefined,
    rootEvidence: [],
    confidence: "rejected",
    projectKind: "rejected",
    manifestPaths: [],
    lockfilePaths: [],
    resolutionWarnings: [reason],
    rootResolutionRevision: stableRevision(`${input.projectId}\n${canonicalInputPath}\n${reason}`),
    resolvedAt,
  };
}

function normalizeEntries(root: string, entries: KnownProjectFile[]): Array<KnownProjectFile & { relativePath: string }> {
  return entries
    .map((entry) => {
      const absolute = normalizeProjectPath(entry.path);
      const relativePath = relativePathFromRoot(root, absolute) ?? normalizeProjectPath(entry.path);
      return {
        ...entry,
        path: absolute,
        relativePath,
      };
    })
    .filter((entry) => entry.relativePath !== "")
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

function commonAncestorRoot(inputPath: string, entries: KnownProjectFile[]): string {
  const paths = [inputPath, ...entries.map((entry) => normalizeProjectPath(entry.path)).filter(Boolean)];
  if (paths.length === 1) return inputPath;
  const splitPaths = paths.map((path) => normalizeProjectPath(path).split("/").filter(Boolean));
  const common: string[] = [];
  const minLength = Math.min(...splitPaths.map((parts) => parts.length));
  for (let index = 0; index < minLength; index += 1) {
    const value = splitPaths[0][index];
    if (!value || !splitPaths.every((parts) => parts[index]?.toLowerCase() === value.toLowerCase())) {
      break;
    }
    common.push(value);
  }
  if (common.length === 0) return inputPath;
  const joined = common.join("/");
  return /^[A-Za-z]:$/.test(common[0] ?? "") ? `${joined}` : normalizeProjectPath(joined);
}

function detectGitRoot(root: string, entries: Array<KnownProjectFile & { relativePath: string }>): string | undefined {
  return entries.some((entry) => entry.relativePath === ".git" || entry.relativePath.startsWith(".git/"))
    ? root
    : undefined;
}

function detectPackageRoots(root: string, entries: Array<KnownProjectFile & { relativePath: string }>): string[] {
  const roots = new Set<string>();
  for (const entry of entries) {
    if (entry.isDir) continue;
    const name = basename(entry.relativePath);
    if (name === "package.json" || name === "Cargo.toml" || name === "pyproject.toml" || name === "index.html") {
      roots.add(joinProjectPath(root, dirname(entry.relativePath)));
    }
  }
  roots.add(root);
  return [...roots].sort((a, b) => a.length - b.length || a.localeCompare(b));
}

function detectWorkspaceRoot(
  root: string,
  entries: Array<KnownProjectFile & { relativePath: string }>,
  manifestTextByPath?: Record<string, string>,
): string | undefined {
  if (entries.some((entry) => entry.relativePath === "pnpm-workspace.yaml")) {
    return root;
  }
  const packageText = getManifestText("package.json", manifestTextByPath);
  if (packageText && packageJsonHasWorkspaces(packageText)) {
    return root;
  }
  if (entries.some((entry) => entry.relativePath === "Cargo.toml") && cargoTomlHasWorkspace(getManifestText("Cargo.toml", manifestTextByPath))) {
    return root;
  }
  return undefined;
}

function hasWorkspaceMarker(
  root: string,
  entries: Array<KnownProjectFile & { relativePath: string }>,
  manifestTextByPath?: Record<string, string>,
): boolean {
  return Boolean(detectWorkspaceRoot(root, entries, manifestTextByPath));
}

function choosePackageRoot(
  root: string,
  inputPath: string,
  packageRoots: string[],
  workspaceRoot: string,
): string {
  const candidates = packageRoots
    .filter((candidate) => isPathInsideOrEqual(root, candidate) && isPathInsideOrEqual(candidate, inputPath))
    .sort((left, right) => right.length - left.length || left.localeCompare(right));
  return candidates[0] ?? workspaceRoot ?? root;
}

function detectProjectKind(
  root: string,
  entries: Array<KnownProjectFile & { relativePath: string }>,
  manifestTextByPath?: Record<string, string>,
): ProjectKind {
  const paths = new Set(entries.map((entry) => entry.relativePath));
  const packageText = getManifestText("package.json", manifestTextByPath);
  const hasTauri = paths.has("src-tauri/Cargo.toml") || paths.has("src-tauri/tauri.conf.json");
  if (hasTauri && paths.has("package.json")) return "tauri-react";
  if (paths.has("pnpm-workspace.yaml")) return "pnpm-workspace";
  if (packageText && packageJsonHasWorkspaces(packageText)) return "npm-workspace";
  if (paths.has("Cargo.toml") && cargoTomlHasWorkspace(getManifestText("Cargo.toml", manifestTextByPath))) return "rust-workspace";
  if (paths.has("Cargo.toml")) return "rust-crate";
  if (paths.has("pyproject.toml")) return "python";
  if (paths.has("package.json")) {
    if (packageText && /"vite"\s*:/.test(packageText) && /"react"\s*:/.test(packageText)) return "react-vite";
    return "node";
  }
  if (paths.has("vite.config.ts") || paths.has("vite.config.js")) return "react-vite";
  if (paths.has("index.html")) return "static";
  if (entries.length === 0) return "unknown";
  return root ? "static" : "unknown";
}

function packageJsonHasWorkspaces(text: string | undefined): boolean {
  if (!text) return false;
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, "").trim()) as { workspaces?: unknown };
    return Array.isArray(parsed.workspaces) || Boolean(parsed.workspaces && typeof parsed.workspaces === "object");
  } catch {
    return false;
  }
}

function cargoTomlHasWorkspace(text: string | undefined): boolean {
  return Boolean(text && /^\s*\[workspace\]/m.test(text));
}

function getManifestText(relativePath: string, manifestTextByPath?: Record<string, string>): string | undefined {
  if (!manifestTextByPath) return undefined;
  const comparable = normalizeComparablePath(relativePath);
  return Object.entries(manifestTextByPath).find(
    ([path]) => normalizeComparablePath(path) === comparable || normalizeComparablePath(path).endsWith(`/${comparable}`),
  )?.[1];
}

function evidenceItem(
  marker: string,
  path: string,
  strength: RootEvidenceStrength,
  scope: RootEvidenceScope,
  reason: string,
): RootEvidence {
  return { marker, path: normalizeProjectPath(path), strength, scope, reason };
}

export function assertRunProjectBinding(input: {
  runProjectId: string;
  selectedProjectId?: string;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.selectedProjectId || input.runProjectId === input.selectedProjectId) {
    return { ok: true };
  }
  return {
    ok: false,
    reason: "selected project changed after run start; active run remains bound to original project",
  };
}

function stableRevision(value: string): string {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `rootrev_${hash.toString(16).padStart(8, "0")}`;
}

export function rootEntry(path: string, options?: Partial<KnownProjectFile>): KnownProjectFile {
  return {
    path,
    isDir: false,
    sizeBytes: options?.content?.length ?? options?.sizeBytes ?? 1,
    ...options,
  };
}

export function rootAncestors(path: string): string[] {
  return ancestorPaths(path);
}
