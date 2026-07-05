import type {
  NativeStorageStatus,
  ProjectBrainExportResult,
  ProjectBrainSqliteInspection,
  ProjectBrainSqliteSnapshot,
  ProjectBrainState,
  ProjectBrainTableCounts,
} from "../../types";

export type SnapshotComparisonRow = {
  tableName: string;
  localCount: number;
  sqliteCount: number;
  matchedCount: number;
  missingFromSqlite: string[];
  extraInSqlite: string[];
};

export type ProjectBrainCountComparison = {
  matched: Array<keyof ProjectBrainTableCounts>;
  mismatched: Array<keyof ProjectBrainTableCounts>;
  total: number;
};

export type BackupPreviewResult = {
  valid: boolean;
  message: string;
  state?: ProjectBrainState;
  warnings: string[];
};

export type ProjectBrainBackupFile = {
  format: "cluex.projectBrain.backup";
  version: 1;
  source: "localStorage" | "sqliteSnapshot";
  exportedAt: string;
  projectBrain: ProjectBrainState;
};

export function compareProjectBrainSnapshots(
  local: ProjectBrainState,
  sqlite: ProjectBrainState,
): SnapshotComparisonRow[] {
  return [
    compareRecordIds("projects", local.projects, sqlite.projects),
    compareRecordIds("conversations", local.conversations, sqlite.conversations),
    compareRecordIds("messages", local.messages, sqlite.messages),
    compareRecordIds("tasks", local.tasks, sqlite.tasks),
    compareRecordIds("activityEvents", local.activityEvents, sqlite.activityEvents),
    compareRecordIds("toolActions", local.toolActions, sqlite.toolActions),
    compareRecordIds("toolResults", local.toolResults, sqlite.toolResults),
    compareRecordIds("agentLoopRuns", local.agentLoopRuns, sqlite.agentLoopRuns),
    compareRecordIds("agentRuns", local.agentRuns, sqlite.agentRuns),
    compareRecordIds("runAuditEvents", local.runAuditEvents, sqlite.runAuditEvents),
    compareRecordIds("fileChangeProposals", local.fileChangeProposals, sqlite.fileChangeProposals),
    compareRecordIds("validationResults", local.validationResults, sqlite.validationResults),
    compareRecordIds("modelArtifacts", local.modelArtifacts, sqlite.modelArtifacts),
  ];
}

export function createProjectBrainBackup(
  state: ProjectBrainState,
  source: ProjectBrainBackupFile["source"],
): ProjectBrainBackupFile {
  return {
    format: "cluex.projectBrain.backup",
    version: 1,
    source,
    exportedAt: new Date().toISOString(),
    projectBrain: state,
  };
}

export function validateProjectBrainBackupText(text: string): BackupPreviewResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      valid: false,
      message: "Paste backup JSON before previewing restore data.",
      warnings: [],
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const candidate = extractProjectBrainCandidate(parsed);
    if (!candidate) {
      return {
        valid: false,
        message: "Backup JSON must contain Project Brain arrays or a projectBrain object.",
        warnings: [],
      };
    }

    const validation = validateProjectBrainStateShape(candidate);
    if (!validation.valid) {
      return validation;
    }

    return {
      valid: true,
      message: "Backup JSON is valid for preview. Restore was not applied.",
      state: candidate,
      warnings: validation.warnings,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON.";
    return {
      valid: false,
      message: `Backup JSON parse failed: ${message}`,
      warnings: [],
    };
  }
}

export function generateProjectBrainComparisonReport({
  localCounts,
  sqliteSnapshot,
  comparison,
}: {
  localCounts: ProjectBrainTableCounts;
  sqliteSnapshot: ProjectBrainSqliteSnapshot;
  comparison: SnapshotComparisonRow[];
}): string {
  return [
    "# Project Brain SQLite Comparison",
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    "## Scope",
    "",
    "- Active source remains localStorage.",
    "- SQLite snapshot was loaded read-only.",
    `- SQLite read limit: ${sqliteSnapshot.readLimit} rows per table.`,
    `- SQLite DB: ${sqliteSnapshot.dbPath}`,
    "",
    "## Counts",
    "",
    `- localStorage: ${formatProjectBrainCounts(localCounts)}`,
    `- SQLite snapshot: ${formatProjectBrainCounts(sqliteSnapshot.snapshotCounts)}`,
    "",
    "## ID Comparison",
    "",
    ...comparison.flatMap(formatComparisonRowForMarkdown),
    "",
    "## Truncation",
    "",
    sqliteSnapshot.truncatedTables.length > 0
      ? `- Truncated tables: ${sqliteSnapshot.truncatedTables.join(", ")}`
      : "- No loaded table was truncated.",
    "",
    "## Result",
    "",
    comparison.every((row) => row.missingFromSqlite.length === 0 && row.extraInSqlite.length === 0)
      ? "- Loaded SQLite snapshot matches localStorage by IDs."
      : "- Loaded SQLite snapshot differs from localStorage by IDs. Keep localStorage active.",
  ].join("\n");
}

export function countProjectBrainRecords(brain: ProjectBrainState): ProjectBrainTableCounts {
  return {
    projects: brain.projects.length,
    conversations: brain.conversations.length,
    messages: brain.messages.length,
    tasks: brain.tasks.length,
    activityEvents: brain.activityEvents.length,
    toolActions: brain.toolActions.length,
    toolResults: brain.toolResults.length,
    agentLoopRuns: brain.agentLoopRuns.length,
    agentRuns: brain.agentRuns.length,
    runAuditEvents: brain.runAuditEvents.length,
    fileChangeProposals: brain.fileChangeProposals.length,
    validationResults: brain.validationResults.length,
    modelArtifacts: brain.modelArtifacts.length,
  };
}

export function compareProjectBrainCounts(
  local: ProjectBrainTableCounts,
  sqlite: ProjectBrainTableCounts,
): ProjectBrainCountComparison {
  const keys: Array<keyof ProjectBrainTableCounts> = [
    "projects",
    "conversations",
    "messages",
    "tasks",
    "activityEvents",
    "toolActions",
    "toolResults",
    "agentLoopRuns",
    "agentRuns",
    "runAuditEvents",
    "fileChangeProposals",
    "validationResults",
    "modelArtifacts",
  ];
  const matched = keys.filter((key) => local[key] === sqlite[key]);
  const mismatched = keys.filter((key) => local[key] !== sqlite[key]);
  return {
    matched,
    mismatched,
    total: keys.length,
  };
}

export function getStorageModeGuard({
  storageResult,
  exportResult,
  inspectionResult,
  parity,
  sqliteSnapshot,
  snapshotComparison,
  localBackupExported,
  sqliteBackupExported,
  backupPreview,
}: {
  storageResult: NativeStorageStatus | null;
  exportResult: ProjectBrainExportResult | null;
  inspectionResult: ProjectBrainSqliteInspection | null;
  parity: ProjectBrainCountComparison | null;
  sqliteSnapshot: ProjectBrainSqliteSnapshot | null;
  snapshotComparison: SnapshotComparisonRow[] | null;
  localBackupExported: boolean;
  sqliteBackupExported: boolean;
  backupPreview: BackupPreviewResult | null;
}) {
  const idComparisonClean = Boolean(
    snapshotComparison?.every(
      (row) => row.missingFromSqlite.length === 0 && row.extraInSqlite.length === 0,
    ),
  );
  const prerequisites = [
    {
      label: "SQLite initialized",
      passed: Boolean(storageResult?.storageReady),
    },
    {
      label: "manual export completed in this session",
      passed: Boolean(exportResult?.storageReady),
    },
    {
      label: "localStorage and SQLite counts match",
      passed: Boolean(parity && parity.mismatched.length === 0),
    },
    {
      label: "SQLite snapshot loaded",
      passed: Boolean(sqliteSnapshot?.storageReady),
    },
    {
      label: "SQLite snapshot ID comparison has no mismatches",
      passed: idComparisonClean,
    },
    {
      label: "read-only SQLite inspection succeeded",
      passed: Boolean(inspectionResult?.storageReady),
    },
    {
      label: "localStorage backup exported",
      passed: localBackupExported,
    },
    {
      label: "SQLite snapshot backup exported",
      passed: sqliteBackupExported,
    },
    {
      label: "restore preview validated",
      passed: Boolean(backupPreview?.valid),
    },
    {
      label: "rollback plan documented",
      passed: true,
    },
  ];
  const ready = prerequisites.every((item) => item.passed);

  return {
    prerequisites,
    ready,
    message: ready
      ? "SQLite read mode can be enabled. Project Brain writes will be blocked until you switch back to localStorage."
      : "SQLite source is locked. Complete the pending prerequisites before any future source switch.",
  };
}

export function formatProjectBrainCounts(counts: ProjectBrainTableCounts): string {
  return [
    `projects ${counts.projects}`,
    `conversations ${counts.conversations}`,
    `messages ${counts.messages}`,
    `tasks ${counts.tasks}`,
    `events ${counts.activityEvents}`,
    `actions ${counts.toolActions}`,
    `results ${counts.toolResults}`,
    `loops ${counts.agentLoopRuns}`,
    `runs ${counts.agentRuns}`,
    `audit ${counts.runAuditEvents}`,
    `changes ${counts.fileChangeProposals}`,
    `validation ${counts.validationResults}`,
    `artifacts ${counts.modelArtifacts}`,
  ].join(" / ");
}

function extractProjectBrainCandidate(value: unknown): ProjectBrainState | null {
  if (!isObjectRecord(value)) {
    return null;
  }

  if (isObjectRecord(value.projectBrain)) {
    return value.projectBrain as ProjectBrainState;
  }

  return value as ProjectBrainState;
}

function validateProjectBrainStateShape(candidate: ProjectBrainState): BackupPreviewResult {
  const requiredArrays: Array<keyof ProjectBrainState> = [
    "projects",
    "conversations",
    "messages",
    "tasks",
    "activityEvents",
    "toolActions",
    "toolResults",
    "agentLoopRuns",
    "agentRuns",
    "runAuditEvents",
    "fileChangeProposals",
    "validationResults",
    "modelArtifacts",
  ];
  const missing = requiredArrays.filter((key) => !Array.isArray(candidate[key]));
  if (missing.length > 0) {
    return {
      valid: false,
      message: `Backup is missing required arrays: ${missing.join(", ")}.`,
      warnings: [],
    };
  }

  const warnings: string[] = [];
  if (candidate.projects.some((project) => !project.id || !project.name)) {
    warnings.push("Some projects are missing id or name.");
  }
  if (candidate.tasks.some((task) => !task.id || !task.projectId || !task.title)) {
    warnings.push("Some tasks are missing id, projectId, or title.");
  }
  if (candidate.toolActions.some((action) => !action.id || !action.projectId || !action.type)) {
    warnings.push("Some tool actions are missing id, projectId, or type.");
  }

  return {
    valid: true,
    message: "Project Brain shape is valid.",
    state: candidate,
    warnings,
  };
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function compareRecordIds(
  tableName: string,
  localRows: Array<{ id: string }>,
  sqliteRows: Array<{ id: string }>,
): SnapshotComparisonRow {
  const localIds = new Set(localRows.map((row) => row.id));
  const sqliteIds = new Set(sqliteRows.map((row) => row.id));
  const missingFromSqlite = [...localIds].filter((id) => !sqliteIds.has(id)).sort();
  const extraInSqlite = [...sqliteIds].filter((id) => !localIds.has(id)).sort();

  return {
    tableName,
    localCount: localRows.length,
    sqliteCount: sqliteRows.length,
    matchedCount: [...localIds].filter((id) => sqliteIds.has(id)).length,
    missingFromSqlite,
    extraInSqlite,
  };
}

function formatComparisonRowForMarkdown(row: SnapshotComparisonRow): string[] {
  return [
    `### ${row.tableName}`,
    "",
    `- localStorage: ${row.localCount}`,
    `- SQLite snapshot: ${row.sqliteCount}`,
    `- matched IDs: ${row.matchedCount}`,
    `- missing from SQLite: ${row.missingFromSqlite.length}`,
    `- extra in SQLite: ${row.extraInSqlite.length}`,
    `- missing sample: ${formatIdPreview(row.missingFromSqlite)}`,
    `- extra sample: ${formatIdPreview(row.extraInSqlite)}`,
    "",
  ];
}

export function formatIdPreview(ids: string[]): string {
  if (ids.length === 0) {
    return "none";
  }

  const preview = ids.slice(0, 5).join(", ");
  return ids.length > 5 ? `${preview}, +${ids.length - 5} more` : preview;
}
