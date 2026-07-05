import { shouldIgnoreRepoPath } from "../repo/ignoreRules";
import type { RunAuditEvent } from "../types";
import type { UserIntent } from "./intentClassifier";

export type RepoContextSelectionInput = {
  task: string;
  intent: UserIntent;
  projectRoot: string;
  projectFiles?: string[];
  recentAudit?: RunAuditEvent[];
};

export type RepoContextSelection = {
  selectedFiles: Array<{
    path: string;
    reason: string;
    priority: "high" | "medium" | "low";
  }>;
  ignoredPatterns: string[];
  summary: string;
  warning?: string;
};

const ignoredPatterns = ["node_modules", "dist", "build", "coverage", "src-tauri/target", "target", ".git", ".env"];

export function selectRepoContext(input: RepoContextSelectionInput): RepoContextSelection {
  const task = input.task.toLowerCase();
  const available = normalizeAvailableFiles(input.projectFiles);
  const availableSet = new Set(available);
  const scored = new Map<string, { reason: string; score: number }>();

  if (available.length === 0) {
    const hasProjectFilesList = Array.isArray(input.projectFiles);
    return {
      selectedFiles: [],
      ignoredPatterns,
      summary: hasProjectFilesList
        ? "Project folder is empty. Cluex can still create files or answer questions."
        : "No project files were available for context. Cluex did not use its own source tree as fallback.",
      warning: hasProjectFilesList
        ? "Project folder is empty."
        : "Project file scanning is only available in the desktop runtime or returned no files.",
    };
  }

  for (const file of available) {
    const score = scoreFile(file, task, input.intent);
    if (score.score > 0) {
      scored.set(file, score);
    }
  }

  for (const audit of input.recentAudit ?? []) {
    const path = String(audit.metadata?.relativePath ?? audit.metadata?.path ?? "").replace(/\\/g, "/");
    if (path && availableSet.has(path) && !shouldIgnoreRepoPath(path)) {
      scored.set(path, {
        score: Math.max(scored.get(path)?.score ?? 0, 7),
        reason: "Recent run audit mentioned this active-project file.",
      });
    }
  }

  const selectedFiles = [...scored.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([path, item]) => ({
      path,
      reason: item.reason,
      priority: priorityForScore(item.score),
    }));

  return {
    selectedFiles,
    ignoredPatterns,
    summary:
      selectedFiles.length === 0
        ? "No specific active-project context files matched this task."
        : `Selected ${selectedFiles.length} active-project file${selectedFiles.length === 1 ? "" : "s"} for this run.`,
  };
}

function normalizeAvailableFiles(files?: string[]): string[] {
  return (files ?? [])
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => file.trim().length > 0)
    .filter((file) => !shouldIgnoreRepoPath(file));
}

function scoreFile(path: string, task: string, intent: UserIntent): { reason: string; score: number } {
  if (/^(package\.json|cargo\.toml|pyproject\.toml|requirements\.txt)$/i.test(path)) {
    return { score: 7, reason: "Project manifest may define dependencies or validation commands." };
  }

  if (/(ui|screen|layout|button|form|modal|หน้า|ปุ่ม)/i.test(task) && isUiFile(path)) {
    return { score: 9, reason: "UI task likely touches this project UI file." };
  }

  if (/(api|server|backend|route|endpoint)/i.test(task) && isBackendFile(path)) {
    return { score: 8, reason: "Backend task likely touches this project server or route file." };
  }

  if (/(command|terminal|runner|shell|validation|allowlist|sandbox|permission|policy)/i.test(task) && /command|runner|policy|permission|guard|security|process/i.test(path)) {
    return { score: 9, reason: "Command, permission, or process safety task likely touches this project file." };
  }

  if (/(test|bug|fix|error|fail)/i.test(task) && /\.(test|spec)\.(ts|tsx|js|jsx|py|rs)$/i.test(path)) {
    return { score: 7, reason: "Test file may reproduce or validate the requested fix." };
  }

  if (/(database|sqlite|storage|schema|migration|save)/i.test(task) && /db|sqlite|schema|migration|storage/i.test(path)) {
    return { score: 8, reason: "Storage or database task likely touches this project file." };
  }

  if ((intent === "fix_bug" || intent === "create_feature") && isSourceFile(path)) {
    return { score: 5, reason: "Source file may be relevant to the requested implementation." };
  }

  if (/\.(test|spec)\.(ts|tsx|js|jsx|py|rs)$/i.test(path)) {
    return { score: 3, reason: "Test file may validate the change." };
  }

  if (/^(index|main|app)\.(html|tsx|ts|jsx|js|py|rs)$/i.test(path) || /\/(index|main|app)\.(html|tsx|ts|jsx|js|py|rs)$/i.test(path)) {
    return { score: 4, reason: "Common project entry file." };
  }

  return { score: 0, reason: "" };
}

function isUiFile(path: string): boolean {
  return /\.(tsx|jsx|css|scss|html)$/i.test(path) || /components|pages|views|ui/i.test(path);
}

function isBackendFile(path: string): boolean {
  return /\.(rs|py|ts|js)$/i.test(path) && /server|route|api|handler|controller|main|app/i.test(path);
}

function isSourceFile(path: string): boolean {
  return /\.(ts|tsx|js|jsx|py|rs|html|css)$/i.test(path) && !shouldIgnoreRepoPath(path);
}

function priorityForScore(score: number): "high" | "medium" | "low" {
  if (score >= 8) return "high";
  if (score >= 5) return "medium";
  return "low";
}
