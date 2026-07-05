import {
  getCluexToolRoot,
  isTauriRuntime,
  listProjectFiles,
  loadProjectIndexSnapshot,
  readTextFile,
  saveProjectIndexSnapshot,
} from "../tauriBackend";
import { shouldIgnoreRepoPath } from "../repo/ignoreRules";
import type { ProjectFileEntry, ProjectRecord } from "../types";
import {
  buildRepoMap,
  hydrateRepoMapWithFileTexts,
  resolveProjectRoot,
  selectContext,
  type ContextSelection,
  type KnownProjectFile,
  type ProjectRootResolution,
  type RepoMap,
} from "../projectIntelligence";

export type ProjectContextFilesResult = {
  projectFiles: string[];
  packageJsonText?: string;
  manifestTextByPath?: Record<string, string>;
  rootResolution?: ProjectRootResolution;
  repoMap?: RepoMap;
  contextSelection?: ContextSelection;
  contextExcerpts?: ContextExcerpt[];
  blocked?: boolean;
  warning?: string;
};

export type ContextExcerpt = {
  projectId: string;
  rootResolutionRevision: string;
  indexRevision: string;
  relativePath: string;
  canonicalPath: string;
  canonicalPathValid: boolean;
  contentHash?: string;
  startLine: number;
  endLine: number;
  truncated: boolean;
  selectionReasons: string[];
  untrustedData: true;
  text: string;
};

const MAX_CONTEXT_EXCERPT_BYTES_PER_FILE = 48_000;
const MAX_CONTEXT_EXCERPT_AGGREGATE_BYTES = 128_000;

export async function resolveProjectContextFiles(
  project: ProjectRecord,
  options?: { query?: string; runId?: string; toolRoot?: string },
): Promise<ProjectContextFilesResult> {
  if (!isTauriRuntime()) {
    return {
      projectFiles: [],
      warning: "Project file scanning is only available in the desktop runtime.",
    };
  }

  try {
    const toolRoot = options?.toolRoot ?? await getCluexToolRoot();
    const fileList = await listProjectFiles(project.rootPath, toolRoot);
    const entries = fileList.entries;
    const knownEntries = entries.map((entry) => toKnownProjectFile(entry));
    const projectFiles = entries
      .filter((entry) => !entry.isDir)
      .map((entry) => toProjectRelativePath(project.rootPath, entry))
      .filter((path): path is string => Boolean(path))
      .filter((path) => !shouldIgnoreRepoPath(path));
    const manifestTextByPath = await readBoundedManifestTexts(project, entries);
    const packageJsonText =
      manifestTextByPath["package.json"] ??
      (entries.some((entry) => !entry.isDir && toProjectRelativePath(project.rootPath, entry) === "package.json")
        ? undefined
        : await readProjectPackageJsonText(project.rootPath));
    const effectiveProjectFiles = packageJsonText && !projectFiles.includes("package.json")
      ? ["package.json", ...projectFiles]
      : projectFiles;
    if (packageJsonText && !manifestTextByPath["package.json"]) {
      manifestTextByPath["package.json"] = packageJsonText;
    }
    const rootResolution = resolveProjectRoot({
      projectId: project.id,
      inputPath: project.rootPath,
      entries: knownEntries,
      manifestTextByPath,
      toolRoot,
    });
    if (rootResolution.confidence === "rejected" || rootResolution.confidence === "ambiguous") {
      return {
        projectFiles: [],
        manifestTextByPath,
        rootResolution,
        blocked: true,
        warning: `Project root resolution blocked: ${rootResolution.confidence}. ${rootResolution.resolutionWarnings.join(" ")}`.trim(),
      };
    }
    const previousRepoMap = await loadProjectIndexSnapshot({
      projectId: project.id,
      rootResolutionRevision: rootResolution.rootResolutionRevision,
    }).catch(() => null);
    const fileTextByPath = { ...manifestTextByPath };
    const repoMap = buildRepoMap({
      rootResolution,
      entries: knownEntries,
      fileTextByPath,
      previousMap: previousRepoMap ?? undefined,
    });
    if (fileList.truncated && !repoMap.truncated) {
      repoMap.truncated = true;
      repoMap.truncationReason = fileList.truncationReason ?? "native scan truncated";
      repoMap.warnings.push(repoMap.truncationReason);
    }
    const contextSelection = options?.query && options.runId
      ? selectContext({ repoMap, query: options.query, runId: options.runId })
      : undefined;
    const excerptResult = contextSelection
      ? await readSelectedContextExcerpts(project, rootResolution, repoMap, contextSelection)
      : undefined;
    const indexedRepoMap = excerptResult?.repoMap ?? repoMap;
    await saveProjectIndexSnapshot(indexedRepoMap).catch(() => undefined);

    return {
      projectFiles: effectiveProjectFiles,
      packageJsonText,
      manifestTextByPath: fileTextByPath,
      rootResolution,
      repoMap: indexedRepoMap,
      contextSelection,
      contextExcerpts: excerptResult?.excerpts,
      warning: effectiveProjectFiles.length === 0 ? "Project folder is empty." : undefined,
    };
  } catch (caught) {
    return {
      projectFiles: [],
      blocked: true,
      warning:
        caught instanceof Error
          ? `Project file scan failed: ${caught.message}`
          : "Project file scan failed.",
    };
  }
}

export async function readProjectPackageJsonText(projectRoot: string): Promise<string | undefined> {
  const packageJsonPath = `${normalizePath(projectRoot)}/package.json`;
  try {
    return (
      await readTextFile({
        projectRoot,
        path: packageJsonPath,
        maxBytes: 128_000,
      })
    ).content;
  } catch {
    return undefined;
  }
}

export function toProjectRelativePath(projectRoot: string, entry: ProjectFileEntry): string | null {
  const root = normalizePath(projectRoot);
  const file = normalizePath(entry.path);
  if (file === root) return "";
  if (!file.startsWith(`${root}/`)) return null;
  return file.slice(root.length + 1);
}

async function readBoundedManifestTexts(
  project: ProjectRecord,
  entries: ProjectFileEntry[],
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const manifestEntries = entries
    .filter((entry) => !entry.isDir)
    .map((entry) => ({ entry, relativePath: toProjectRelativePath(project.rootPath, entry) }))
    .filter((item): item is { entry: ProjectFileEntry; relativePath: string } => Boolean(item.relativePath))
    .filter((item) => shouldReadForProjectIntelligence(item.relativePath))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));

  for (const item of manifestEntries) {
    try {
      const read = await readTextFile({
        projectRoot: project.rootPath,
        path: item.entry.path,
        maxBytes: 128_000,
      });
      result[item.relativePath] = read.content;
    } catch {
      // Manifest and ignore files improve intelligence, but failure must not fall back to the Cluex source tree.
    }
  }
  return result;
}

async function readSelectedContextExcerpts(
  project: ProjectRecord,
  rootResolution: ProjectRootResolution,
  repoMap: RepoMap,
  selection: ContextSelection,
): Promise<{ excerpts: ContextExcerpt[]; repoMap: RepoMap }> {
  const excerpts: ContextExcerpt[] = [];
  const excerptTexts: Record<string, string> = {};
  let aggregateExcerptBytes = 0;
  for (const candidate of selection.selectedCandidates.slice(0, selection.budget.maxFiles)) {
    const entry = repoMap.fileEntries.find((item) => item.relativePath === candidate.path);
    if (!entry || entry.ignored || !entry.safeToRead) continue;
    if (aggregateExcerptBytes >= MAX_CONTEXT_EXCERPT_AGGREGATE_BYTES) continue;
    try {
      const read = await readTextFile({
        projectRoot: project.rootPath,
        path: entry.canonicalPath,
        maxBytes: MAX_CONTEXT_EXCERPT_BYTES_PER_FILE,
      });
      const lines = read.content.split(/\r?\n/);
      const firstRange = candidate.selectedRanges[0];
      const startLine = Math.max(1, firstRange?.startLine ?? 1);
      const endLine = Math.min(lines.length, firstRange?.endLine ?? Math.min(lines.length, 160));
      const rawText = lines.slice(startLine - 1, endLine).join("\n");
      const remainingBytes = Math.max(0, MAX_CONTEXT_EXCERPT_AGGREGATE_BYTES - aggregateExcerptBytes);
      const text = rawText.slice(0, Math.min(rawText.length, remainingBytes));
      aggregateExcerptBytes += text.length;
      excerpts.push({
        projectId: project.id,
        rootResolutionRevision: rootResolution.rootResolutionRevision,
        indexRevision: repoMap.indexRevision,
        relativePath: candidate.path,
        canonicalPath: read.path,
        canonicalPathValid: normalizePath(read.path).startsWith(`${normalizePath(project.rootPath)}/`),
        contentHash: read.contentHash ?? stableContentHash(read.content),
        startLine,
        endLine,
        truncated:
          endLine < lines.length ||
          read.content.length > rawText.length ||
          rawText.length > text.length ||
          aggregateExcerptBytes >= MAX_CONTEXT_EXCERPT_AGGREGATE_BYTES,
        selectionReasons: candidate.reason,
        untrustedData: true,
        text,
      });
      excerptTexts[candidate.path] = read.content;
    } catch {
      // Unreadable selected files are intentionally omitted from prompt excerpts.
    }
  }
  return {
    excerpts,
    repoMap: hydrateRepoMapWithFileTexts(repoMap, excerptTexts),
  };
}

function shouldReadForProjectIntelligence(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/");
  const basename = normalized.split("/").pop()?.toLowerCase() ?? normalized.toLowerCase();
  return (
    basename === "package.json" ||
    basename === "cargo.toml" ||
    basename === "pyproject.toml" ||
    basename === "pytest.ini" ||
    basename === ".gitignore" ||
    basename === "pnpm-workspace.yaml" ||
    basename === "requirements.txt"
  );
}

function toKnownProjectFile(entry: ProjectFileEntry): KnownProjectFile {
  return {
    path: entry.path,
    isDir: entry.isDir,
    sizeBytes: entry.sizeBytes,
    modifiedAt: entry.modifiedAt,
    symlink: entry.symlink,
  };
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

function stableContentHash(value: string): string {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `fnv1a_${hash.toString(16).padStart(8, "0")}`;
}
