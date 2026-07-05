import type {
  FileIndexEntry,
  FileKind,
  KnownProjectFile,
  ProjectKind,
  ProjectRootResolution,
  RepoMap,
  RepoPackage,
} from "./types";
import {
  basename,
  dirname,
  isPathInsideOrEqual,
  joinProjectPath,
  normalizeComparablePath,
  normalizeProjectPath,
  pathDepth,
  relativePathFromRoot,
} from "./path";

export type RepoIndexLimits = {
  maxFiles: number;
  maxTextFileBytes: number;
  maxTotalIndexedBytes: number;
  maxDepth: number;
  maxSymbolsPerFile: number;
  maxRepoMapPayloadBytes: number;
};

export const defaultRepoIndexLimits: RepoIndexLimits = {
  maxFiles: 2_000,
  maxTextFileBytes: 256_000,
  maxTotalIndexedBytes: 4_000_000,
  maxDepth: 16,
  maxSymbolsPerFile: 40,
  maxRepoMapPayloadBytes: 1_000_000,
};

const builtInIgnoredDirectories = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  "target",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".next",
  ".nuxt",
  ".cache",
  "tmp",
  "temp",
  "logs",
]);

const forbiddenBinaryExtensions = new Set([
  ".exe",
  ".dll",
  ".msi",
  ".zip",
  ".7z",
  ".rar",
  ".tar",
  ".gz",
  ".sqlite",
  ".sqlite3",
  ".db",
  ".gguf",
  ".safetensors",
  ".bin",
  ".onnx",
  ".mp4",
  ".mov",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".pdf",
  ".map",
]);

export type BuildRepoMapInput = {
  rootResolution: ProjectRootResolution;
  entries: KnownProjectFile[];
  fileTextByPath?: Record<string, string>;
  limits?: Partial<RepoIndexLimits>;
  previousMap?: RepoMap;
  now?: string;
};

type IgnoreRule = {
  base: string;
  pattern: string;
  source: string;
  negated: boolean;
};

export function buildRepoMap(input: BuildRepoMapInput): RepoMap {
  const limits = { ...defaultRepoIndexLimits, ...(input.limits ?? {}) };
  const now = input.now ?? new Date().toISOString();
  const root = input.rootResolution.workspaceRoot;
  const fileTextByPath = normalizeTextMap(input.fileTextByPath);
  const ignoreRules = collectIgnoreRules(root, input.entries, fileTextByPath);
  const warnings = [...input.rootResolution.resolutionWarnings];
  const fileEntries: FileIndexEntry[] = [];
  const previousByPath = new Map(
    (input.previousMap?.fileEntries ?? []).map((entry) => [normalizeComparablePath(entry.relativePath), entry]),
  );
  let totalBytes = 0;
  let truncated = false;
  let truncationReason: string | undefined;

  const normalizedEntries = input.entries
    .map((entry) => normalizeKnownEntry(root, entry))
    .filter((entry): entry is KnownProjectFile & { canonicalPath: string; relativePath: string } => Boolean(entry))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));

  for (const entry of normalizedEntries) {
    if (entry.isDir) continue;
    if (fileEntries.length >= limits.maxFiles) {
      truncated = true;
      truncationReason = `maximum file count ${limits.maxFiles} reached`;
      break;
    }
    if (pathDepth(entry.relativePath) > limits.maxDepth) {
      fileEntries.push(indexEntry(input.rootResolution, entry, {
        ignored: true,
        ignoreReason: `maximum directory depth ${limits.maxDepth} exceeded`,
        safeToRead: false,
        now,
        limits,
        text: undefined,
      }));
      continue;
    }

    const exclusion = classifyExclusion(entry.relativePath, entry, ignoreRules);
    const text = fileTextByPath.get(normalizeComparablePath(entry.relativePath));
    const sizeForLimit = entry.sizeBytes ?? text?.length ?? 0;
    const previousEntry = previousByPath.get(normalizeComparablePath(entry.relativePath));
    const safeToRead = !exclusion.ignored && !exclusion.binary && sizeForLimit <= limits.maxTextFileBytes;
    const reusableEntry =
      previousEntry && canReusePreviousEntry(previousEntry, entry, exclusion.ignored, exclusion.reason)
        ? previousEntry
        : undefined;
    const indexed = indexEntry(input.rootResolution, entry, {
      ignored: exclusion.ignored,
      ignoreReason: exclusion.reason,
      safeToRead,
      now,
      limits,
      text,
      previousEntry: reusableEntry,
    });
    totalBytes += indexed.safeToRead ? indexed.sizeBytes : 0;
    if (totalBytes > limits.maxTotalIndexedBytes) {
      fileEntries.push({
        ...indexed,
        ignored: true,
        ignoreReason: `maximum indexed byte budget ${limits.maxTotalIndexedBytes} exceeded`,
        safeToRead: false,
      });
      truncated = true;
      truncationReason = `maximum indexed byte budget ${limits.maxTotalIndexedBytes} exceeded`;
      continue;
    }
    fileEntries.push(indexed);
  }

  const payloadSize = JSON.stringify(fileEntries).length;
  if (payloadSize > limits.maxRepoMapPayloadBytes) {
    truncated = true;
    truncationReason = `maximum repo-map payload ${limits.maxRepoMapPayloadBytes} bytes exceeded`;
    warnings.push(truncationReason);
  }

  const map: RepoMap = {
    projectId: input.rootResolution.projectId,
    rootResolution: input.rootResolution,
    packages: detectPackages(input.rootResolution, fileEntries),
    manifests: fileEntries.filter((entry) => entry.fileKind === "manifest").map((entry) => entry.relativePath),
    lockfiles: fileEntries.filter((entry) => entry.fileKind === "lockfile").map((entry) => entry.relativePath),
    entrypoints: detectEntrypoints(fileEntries),
    tests: fileEntries.filter((entry) => entry.fileKind === "test").map((entry) => entry.relativePath),
    configs: fileEntries.filter((entry) => entry.fileKind === "configuration").map((entry) => entry.relativePath),
    sourceDirectories: detectSourceDirectories(fileEntries),
    fileEntries,
    dependencyHints: detectDependencyHints(fileEntries, fileTextByPath),
    languageCounts: countBy(fileEntries.filter((entry) => !entry.ignored), (entry) => entry.language ?? "unknown"),
    ignoredCounts: countBy(fileEntries.filter((entry) => entry.ignored), (entry) => entry.ignoreReason ?? "ignored"),
    warnings,
    truncated,
    truncationReason,
    indexRevision: stableRevision(
      fileEntries.map((entry) => `${entry.relativePath}:${entry.contentHash}:${entry.ignored}`).join("\n"),
    ),
    createdAt: input.previousMap?.createdAt ?? now,
    updatedAt: now,
  };

  return map;
}

export function hydrateRepoMapWithFileTexts(
  repoMap: RepoMap,
  fileTextByPath: Record<string, string>,
  now = new Date().toISOString(),
): RepoMap {
  const normalizedTexts = normalizeTextMap(fileTextByPath);
  if (normalizedTexts.size === 0) {
    return repoMap;
  }

  const fileEntries = repoMap.fileEntries.map((entry) => {
    const text = normalizedTexts.get(normalizeComparablePath(entry.relativePath));
    if (typeof text !== "string" || entry.ignored || !entry.safeToRead) {
      return entry;
    }
    return {
      ...entry,
      contentHash: stableRevision(text),
      symbolSummary: extractSymbols(entry.relativePath, text, defaultRepoIndexLimits.maxSymbolsPerFile),
      lastIndexedAt: now,
    };
  });

  return {
    ...repoMap,
    dependencyHints: detectDependencyHints(fileEntries, normalizedTexts),
    fileEntries,
    indexRevision: stableRevision(
      fileEntries.map((entry) => `${entry.relativePath}:${entry.contentHash}:${entry.ignored}`).join("\n"),
    ),
    updatedAt: now,
  };
}

export function getChangedIndexEntries(previous: RepoMap | undefined, next: RepoMap): FileIndexEntry[] {
  if (!previous) return next.fileEntries;
  const previousByPath = new Map(previous.fileEntries.map((entry) => [normalizeComparablePath(entry.relativePath), entry]));
  return next.fileEntries.filter((entry) => {
    const previousEntry = previousByPath.get(normalizeComparablePath(entry.relativePath));
    return (
      !previousEntry ||
      previousEntry.contentHash !== entry.contentHash ||
      previousEntry.sizeBytes !== entry.sizeBytes ||
      previousEntry.ignored !== entry.ignored ||
      previousEntry.safeToRead !== entry.safeToRead
    );
  });
}

function normalizeKnownEntry(root: string, entry: KnownProjectFile): (KnownProjectFile & { canonicalPath: string; relativePath: string }) | null {
  const canonicalPath = normalizeProjectPath(entry.path);
  if (!isPathInsideOrEqual(root, canonicalPath)) return null;
  const relativePath = relativePathFromRoot(root, canonicalPath);
  if (relativePath === null || relativePath === "") return null;
  return { ...entry, canonicalPath, relativePath };
}

function normalizeTextMap(input?: Record<string, string>): Map<string, string> {
  const result = new Map<string, string>();
  for (const [path, text] of Object.entries(input ?? {})) {
    result.set(normalizeComparablePath(path), text);
    result.set(normalizeComparablePath(path.replace(/\\/g, "/")), text);
  }
  return result;
}

function collectIgnoreRules(
  root: string,
  entries: KnownProjectFile[],
  textByPath: Map<string, string>,
): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const entry of entries) {
    const absolute = normalizeProjectPath(entry.path);
    const relative = relativePathFromRoot(root, absolute) ?? normalizeProjectPath(entry.path);
    if (basename(relative) !== ".gitignore") continue;
    const text = textByPath.get(normalizeComparablePath(relative)) ?? entry.content;
    if (!text) continue;
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const negated = trimmed.startsWith("!");
      rules.push({
        base: dirname(relative),
        pattern: negated ? trimmed.slice(1) : trimmed,
        source: relative,
        negated,
      });
    }
  }
  return rules;
}

function classifyExclusion(
  relativePath: string,
  entry: KnownProjectFile & { relativePath: string },
  ignoreRules: IgnoreRule[],
): { ignored: boolean; binary: boolean; reason?: string } {
  const parts = relativePath.split("/");
  const builtin = parts.find((part) => builtInIgnoredDirectories.has(part.toLowerCase()));
  if (builtin) return { ignored: true, binary: false, reason: `built-in exclusion: ${builtin}` };
  if (entry.symlink) return { ignored: true, binary: false, reason: "symlink entry excluded from automatic indexing" };
  const lower = relativePath.toLowerCase();
  const extension = lower.match(/(\.[a-z0-9]+)$/)?.[1] ?? "";
  const binary = Boolean(entry.binary) || forbiddenBinaryExtensions.has(extension);
  if (binary) return { ignored: true, binary: true, reason: `binary or generated artifact: ${extension || "unknown"}` };
  if (/\.min\.(js|css)$/.test(lower)) return { ignored: true, binary: false, reason: "generated minified bundle" };
  let ignored = false;
  let reason: string | undefined;
  for (const rule of ignoreRules) {
    if (matchesIgnoreRule(relativePath, rule.base, rule.pattern)) {
      ignored = !rule.negated;
      reason = rule.negated
        ? `.gitignore ${rule.source}: !${rule.pattern}`
        : `.gitignore ${rule.source}: ${rule.pattern}`;
    }
  }
  return { ignored, binary: false, reason };
}

function matchesIgnoreRule(relativePath: string, base: string, pattern: string): boolean {
  const scopedPath = base ? relativePath.slice(base.length + 1) : relativePath;
  if (base && !relativePath.startsWith(`${base}/`)) return false;
  const normalizedPattern = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalizedPattern.endsWith("/")) {
    const directory = normalizedPattern.slice(0, -1);
    return scopedPath === directory || scopedPath.startsWith(`${directory}/`);
  }
  if (normalizedPattern.startsWith("*.")) {
    return basename(scopedPath).endsWith(normalizedPattern.slice(1));
  }
  if (normalizedPattern.includes("*")) {
    const escaped = normalizedPattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`).test(scopedPath);
  }
  return scopedPath === normalizedPattern || scopedPath.startsWith(`${normalizedPattern}/`);
}

function indexEntry(
  rootResolution: ProjectRootResolution,
  entry: KnownProjectFile & { canonicalPath: string; relativePath: string },
  options: {
    ignored: boolean;
    ignoreReason?: string;
    safeToRead: boolean;
    now: string;
    limits: RepoIndexLimits;
    text?: string;
    previousEntry?: FileIndexEntry;
  },
): FileIndexEntry {
  const sizeBytes = entry.sizeBytes ?? options.text?.length ?? 0;
  const fileKind = classifyFileKind(entry.relativePath, options.ignored, entry.binary);
  const language = detectLanguage(entry.relativePath);
  return {
    projectId: rootResolution.projectId,
    rootId: rootResolution.rootResolutionRevision,
    canonicalPath: entry.canonicalPath,
    relativePath: entry.relativePath,
    packageRoot: findPackageRootForPath(rootResolution, entry.canonicalPath),
    fileKind,
    language,
    sizeBytes,
    modifiedAt: entry.modifiedAt,
    contentHash: options.text ? stableRevision(options.text) : options.previousEntry?.contentHash ?? "",
    binary: Boolean(entry.binary) || fileKind === "binary" || fileKind === "model",
    generated: isGeneratedPath(entry.relativePath),
    ignored: options.ignored,
    ignoreReason: options.ignoreReason,
    safeToRead: options.safeToRead,
    symbolSummary: options.text
      ? extractSymbols(entry.relativePath, options.text, options.limits.maxSymbolsPerFile)
      : options.previousEntry?.symbolSummary ?? [],
    lastIndexedAt: options.now,
  };
}

function canReusePreviousEntry(
  previousEntry: FileIndexEntry,
  entry: KnownProjectFile & { canonicalPath: string; relativePath: string },
  ignored: boolean,
  ignoreReason?: string,
): boolean {
  return (
    previousEntry.canonicalPath === entry.canonicalPath &&
    previousEntry.relativePath === entry.relativePath &&
    previousEntry.sizeBytes === (entry.sizeBytes ?? previousEntry.sizeBytes) &&
    previousEntry.modifiedAt === entry.modifiedAt &&
    previousEntry.ignored === ignored &&
    (previousEntry.ignoreReason ?? "") === (ignoreReason ?? "")
  );
}

function classifyFileKind(relativePath: string, ignored: boolean, binary?: boolean): FileKind {
  const lower = relativePath.toLowerCase();
  const name = basename(lower);
  if (binary) return "binary";
  if (name === "package.json" || name === "cargo.toml" || name === "pyproject.toml") return "manifest";
  if (lockfileName(name)) return "lockfile";
  if (/\.(test|spec)\.(ts|tsx|js|jsx)$/.test(lower) || lower.includes("/tests/") || lower.endsWith("_test.rs") || lower.startsWith("tests/")) return "test";
  if (/\.(ts|tsx|js|jsx|rs|py|css|html)$/.test(lower)) return "source";
  if (/(\.config\.|config\.|tsconfig|vite\.config|pytest\.ini|requirements\.txt)/.test(lower)) return "configuration";
  if (/\.(md|mdx|txt|rst)$/.test(lower)) return "documentation";
  if (ignored || isGeneratedPath(relativePath)) return "generated";
  if (forbiddenBinaryExtensions.has(lower.match(/(\.[a-z0-9]+)$/)?.[1] ?? "")) return "binary";
  return "other";
}

function lockfileName(name: string): boolean {
  return ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock", "cargo.lock", "poetry.lock"].includes(name);
}

function detectLanguage(relativePath: string): string | undefined {
  const lower = relativePath.toLowerCase();
  if (/\.(ts|tsx)$/.test(lower)) return "typescript";
  if (/\.(js|jsx)$/.test(lower)) return "javascript";
  if (/\.rs$/.test(lower)) return "rust";
  if (/\.py$/.test(lower)) return "python";
  if (/\.css$/.test(lower)) return "css";
  if (/\.html?$/.test(lower)) return "html";
  if (/\.json$/.test(lower)) return "json";
  if (/\.mdx?$/.test(lower)) return "markdown";
  if (/\.toml$/.test(lower)) return "toml";
  return undefined;
}

function isGeneratedPath(relativePath: string): boolean {
  const lower = relativePath.toLowerCase();
  return lower.includes("/dist/") || lower.includes("/build/") || lower.includes("/target/") || /\.min\.(js|css)$/.test(lower);
}

function extractSymbols(relativePath: string, text: string | undefined, maxSymbols: number): string[] {
  if (!text || text.length > defaultRepoIndexLimits.maxTextFileBytes) return [];
  const symbols = new Set<string>();
  const addMatches = (regex: RegExp, prefix = "") => {
    for (const match of text.matchAll(regex)) {
      const symbol = match[1]?.trim();
      if (symbol) symbols.add(`${prefix}${symbol}`);
      if (symbols.size >= maxSymbols) break;
    }
  };
  if (/\.(ts|tsx|js|jsx)$/.test(relativePath)) {
    addMatches(/\bexport\s+(?:async\s+)?(?:function|class|const|let|var|type|interface)\s+([A-Za-z0-9_$]+)/g);
    addMatches(/\b(?:function|class)\s+([A-Za-z0-9_$]+)/g);
    addMatches(/\bimport\s+.*?\s+from\s+["']([^"']+)["']/g, "import:");
  } else if (/\.rs$/.test(relativePath)) {
    addMatches(/\b(?:pub\s+)?(?:fn|struct|enum|trait|mod)\s+([A-Za-z0-9_]+)/g);
  } else if (/\.py$/.test(relativePath)) {
    addMatches(/^\s*(?:def|class)\s+([A-Za-z0-9_]+)/gm);
    addMatches(/^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/gm, "import:");
  }
  return [...symbols].slice(0, maxSymbols);
}

function findPackageRootForPath(rootResolution: ProjectRootResolution, canonicalPath: string): string {
  if (isPathInsideOrEqual(rootResolution.packageRoot, canonicalPath)) return rootResolution.packageRoot;
  return rootResolution.workspaceRoot;
}

function detectPackages(rootResolution: ProjectRootResolution, entries: FileIndexEntry[]): RepoPackage[] {
  const roots = new Map<string, RepoPackage>();
  for (const entry of entries) {
    if (entry.fileKind !== "manifest") continue;
    const packageRoot = joinProjectPath(rootResolution.workspaceRoot, dirname(entry.relativePath));
    const existing = roots.get(packageRoot);
    const kind = kindFromManifest(entry.relativePath, rootResolution.projectKind);
    roots.set(packageRoot, {
      packageRoot,
      kind: existing?.kind ?? kind,
      manifestPaths: [...(existing?.manifestPaths ?? []), entry.relativePath].sort(),
    });
  }
  if (roots.size === 0) {
    roots.set(rootResolution.packageRoot, {
      packageRoot: rootResolution.packageRoot,
      kind: rootResolution.projectKind,
      manifestPaths: [],
    });
  }
  return [...roots.values()].sort((left, right) => left.packageRoot.localeCompare(right.packageRoot));
}

function kindFromManifest(relativePath: string, fallback: ProjectKind): ProjectKind {
  const name = basename(relativePath).toLowerCase();
  if (name === "cargo.toml") return "rust-crate";
  if (name === "pyproject.toml") return "python";
  if (name === "package.json") return fallback === "tauri-react" ? "tauri-react" : "node";
  if (name === "index.html") return "static";
  return fallback;
}

function detectEntrypoints(entries: FileIndexEntry[]): string[] {
  return entries
    .filter((entry) => /(^|\/)(index|main|app)\.(html|tsx|ts|jsx|js|rs|py)$/.test(entry.relativePath.toLowerCase()))
    .map((entry) => entry.relativePath)
    .sort();
}

function detectSourceDirectories(entries: FileIndexEntry[]): string[] {
  const dirs = new Set<string>();
  for (const entry of entries) {
    if (entry.fileKind !== "source" && entry.fileKind !== "test") continue;
    const dir = dirname(entry.relativePath);
    if (dir) dirs.add(dir.split("/")[0] === "src-tauri" ? "src-tauri/src" : dir.split("/")[0]);
  }
  return [...dirs].sort();
}

function detectDependencyHints(entries: FileIndexEntry[], textByPath: Map<string, string>): string[] {
  const hints = new Set<string>();
  for (const entry of entries) {
    if (basename(entry.relativePath).toLowerCase() !== "package.json") continue;
    const text = textByPath.get(normalizeComparablePath(entry.relativePath));
    if (!text) continue;
    try {
      const parsed = JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      Object.keys({ ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) }).slice(0, 30).forEach((name) => hints.add(name));
    } catch {
      hints.add("package.json parse failed");
    }
  }
  return [...hints].sort();
}

function countBy<T>(items: T[], getKey: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = getKey(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function stableRevision(value: string): string {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `idx_${hash.toString(16).padStart(8, "0")}`;
}
