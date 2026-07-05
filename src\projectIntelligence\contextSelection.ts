import type { ContextCandidate, ContextSelection, FileIndexEntry, RepoMap } from "./types";
import { basename, dirname, isPathInsideOrEqual, normalizeComparablePath } from "./path";

export type SelectContextInput = {
  repoMap: RepoMap;
  runId: string;
  query: string;
  budget?: Partial<ContextSelection["budget"]>;
  recentPaths?: string[];
};

const defaultBudget = {
  maxTokens: 8_000,
  maxFiles: 8,
};

export function selectContext(input: SelectContextInput): ContextSelection {
  const budget = { ...defaultBudget, ...(input.budget ?? {}) };
  const query = input.query.trim();
  const candidates: ContextCandidate[] = [];
  const excludedCandidates: Array<{ path: string; reason: string }> = [];

  for (const entry of input.repoMap.fileEntries) {
    if (entry.ignored || !entry.safeToRead) {
      excludedCandidates.push({ path: entry.relativePath, reason: entry.ignoreReason ?? "not safe to read automatically" });
      continue;
    }
    if (!isPathInsideOrEqual(input.repoMap.rootResolution.workspaceRoot, entry.canonicalPath)) {
      excludedCandidates.push({ path: entry.relativePath, reason: "cross-root candidate rejected" });
      continue;
    }
    const candidate = scoreEntry(entry, input);
    if (candidate.score > 0) {
      candidates.push(candidate);
    }
  }

  addRelatedTests(candidates, input.repoMap.fileEntries);

  const sorted = dedupeCandidates(candidates).sort(
    (left, right) => right.score - left.score || left.estimatedTokens - right.estimatedTokens || left.path.localeCompare(right.path),
  );
  const selectedCandidates: ContextCandidate[] = [];
  let totalEstimatedTokens = 0;
  for (const candidate of sorted) {
    if (selectedCandidates.length >= budget.maxFiles) {
      excludedCandidates.push({ path: candidate.path, reason: `max context file count ${budget.maxFiles} reached` });
      continue;
    }
    if (totalEstimatedTokens + candidate.estimatedTokens > budget.maxTokens) {
      excludedCandidates.push({ path: candidate.path, reason: `token budget ${budget.maxTokens} exceeded` });
      continue;
    }
    selectedCandidates.push(candidate);
    totalEstimatedTokens += candidate.estimatedTokens;
  }

  return {
    projectId: input.repoMap.projectId,
    runId: input.runId,
    query,
    budget,
    candidatesConsidered: candidates.length,
    selectedCandidates,
    excludedCandidates,
    totalEstimatedTokens,
    selectionReasons: [...new Set(selectedCandidates.flatMap((candidate) => candidate.reason))],
    indexRevision: input.repoMap.indexRevision,
    truncated: selectedCandidates.length < sorted.length,
  };
}

function scoreEntry(entry: FileIndexEntry, input: SelectContextInput): ContextCandidate {
  const query = input.query.toLowerCase();
  const path = entry.relativePath;
  const lowerPath = path.toLowerCase();
  const reasons: string[] = [];
  let score = 0;
  const symbolMatches: string[] = [];
  const riskFlags: string[] = [];

  if (query.includes(lowerPath) || query.includes(basename(lowerPath))) {
    score += 100;
    reasons.push("explicit file mention");
  }

  for (const stackPath of extractStackTracePaths(input.query)) {
    if (normalizeComparablePath(stackPath).endsWith(normalizeComparablePath(path))) {
      score += 95;
      reasons.push("stack trace path match");
    }
  }

  for (const symbol of entry.symbolSummary) {
    const comparableSymbol = symbol.replace(/^import:/, "").toLowerCase();
    if (comparableSymbol.length >= 3 && query.includes(comparableSymbol)) {
      score += symbol.startsWith("import:") ? 20 : 70;
      reasons.push(symbol.startsWith("import:") ? "import proximity" : "symbol match");
      symbolMatches.push(symbol);
    }
  }

  if (input.recentPaths?.some((recent) => normalizeComparablePath(recent) === normalizeComparablePath(path))) {
    score += 50;
    reasons.push("recent relevant file change");
  }

  if (entry.fileKind === "manifest") {
    score += /\b(dependency|script|build|test|package|workspace|install)\b/i.test(input.query) ? 55 : 18;
    reasons.push("manifest affinity");
  }
  if (entry.fileKind === "test" && /\b(test|fail|bug|error|spec)\b/i.test(input.query)) {
    score += 45;
    reasons.push("test relevance");
  }
  if (entry.fileKind === "source" && /\b(fix|build|code|function|component|api|ui|logic)\b/i.test(input.query)) {
    score += 25;
    reasons.push("source relevance");
  }
  if (input.repoMap.entrypoints.includes(path)) {
    score += 16;
    reasons.push("entrypoint proximity");
  }
  if (entry.generated) {
    riskFlags.push("generated");
  }

  return {
    path,
    reason: reasons,
    score,
    estimatedTokens: estimateTokens(entry),
    selectedRanges: entry.sizeBytes > 12_000 ? [{ startLine: 1, endLine: 160, reason: "large file bounded range" }] : [],
    packageAffinity: entry.packageRoot === input.repoMap.rootResolution.packageRoot ? "same-package" : "workspace",
    symbolMatches,
    riskFlags,
  };
}

function addRelatedTests(candidates: ContextCandidate[], entries: FileIndexEntry[]) {
  const candidatePaths = new Set(candidates.map((candidate) => normalizeComparablePath(candidate.path)));
  const byBasename = new Map(entries.map((entry) => [stripTestSuffix(basename(entry.relativePath).toLowerCase()), entry]));
  for (const candidate of [...candidates]) {
    const key = stripTestSuffix(basename(candidate.path).toLowerCase());
    for (const entry of entries) {
      if (candidatePaths.has(normalizeComparablePath(entry.relativePath))) continue;
      if (entry.ignored || !entry.safeToRead || entry.fileKind !== "test") continue;
      const testKey = stripTestSuffix(basename(entry.relativePath).toLowerCase());
      if (testKey === key || byBasename.get(key)?.relativePath === entry.relativePath) {
        candidates.push({
          path: entry.relativePath,
          reason: ["test/source filename relationship"],
          score: Math.max(30, candidate.score - 12),
          estimatedTokens: estimateTokens(entry),
          selectedRanges: [],
          packageAffinity: "same-package",
          symbolMatches: [],
          riskFlags: [],
        });
        candidatePaths.add(normalizeComparablePath(entry.relativePath));
      }
    }
  }
}

function dedupeCandidates(candidates: ContextCandidate[]): ContextCandidate[] {
  const byPath = new Map<string, ContextCandidate>();
  for (const candidate of candidates) {
    const key = normalizeComparablePath(candidate.path);
    const existing = byPath.get(key);
    if (!existing || candidate.score > existing.score) {
      byPath.set(key, existing ? mergeCandidate(existing, candidate) : candidate);
    } else {
      byPath.set(key, mergeCandidate(candidate, existing));
    }
  }
  return [...byPath.values()];
}

function mergeCandidate(left: ContextCandidate, right: ContextCandidate): ContextCandidate {
  return {
    ...right,
    reason: [...new Set([...left.reason, ...right.reason])],
    score: Math.max(left.score, right.score),
    symbolMatches: [...new Set([...left.symbolMatches, ...right.symbolMatches])],
    riskFlags: [...new Set([...left.riskFlags, ...right.riskFlags])],
  };
}

function estimateTokens(entry: FileIndexEntry): number {
  return Math.max(64, Math.ceil(entry.sizeBytes / 4));
}

function stripTestSuffix(name: string): string {
  return name
    .replace(/\.(test|spec)\.(ts|tsx|js|jsx)$/, "")
    .replace(/_test\.rs$/, "")
    .replace(/\.(ts|tsx|js|jsx|rs|py|css|html)$/, "");
}

function extractStackTracePaths(text: string): string[] {
  const paths = new Set<string>();
  for (const match of text.matchAll(/([A-Za-z]:[\\/][^\s):]+|(?:\.{0,2}\/)?[\w./-]+\.(?:ts|tsx|js|jsx|rs|py))(?::\d+)?/g)) {
    if (match[1]) paths.add(match[1]);
  }
  return [...paths];
}

export function contextSelectionToLegacyRepoContext(selection: ContextSelection): {
  selectedFiles: Array<{ path: string; reason: string; priority: "high" | "medium" | "low" }>;
  ignoredPatterns: string[];
  summary: string;
  warning?: string;
} {
  return {
    selectedFiles: selection.selectedCandidates.map((candidate) => ({
      path: candidate.path,
      reason: candidate.reason.join("; "),
      priority: candidate.score >= 70 ? "high" : candidate.score >= 35 ? "medium" : "low",
    })),
    ignoredPatterns: selection.excludedCandidates.slice(0, 12).map((candidate) => candidate.reason),
    summary:
      selection.selectedCandidates.length === 0
        ? "No specific active-project context files matched this task."
        : `Selected ${selection.selectedCandidates.length} bounded context file${selection.selectedCandidates.length === 1 ? "" : "s"} for this run.`,
    warning: selection.truncated ? "Context selection was truncated by file or token budget." : undefined,
  };
}

export function sameDirectoryAffinity(path: string): string {
  return dirname(path);
}
