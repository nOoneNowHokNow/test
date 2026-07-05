import { describe, expect, it } from "vitest";
import type {
  NativeStorageStatus,
  ProjectBrainExportResult,
  ProjectBrainSqliteInspection,
  ProjectBrainSqliteSnapshot,
  ProjectBrainState,
  ProjectBrainTableCounts,
} from "../../types";
import {
  compareProjectBrainCounts,
  compareProjectBrainSnapshots,
  countProjectBrainRecords,
  createProjectBrainBackup,
  formatProjectBrainCounts,
  getStorageModeGuard,
  validateProjectBrainBackupText,
} from "./projectBrainStorageHelpers";

const now = "2026-06-13T00:00:00.000Z";

function emptyBrain(): ProjectBrainState {
  return {
    projects: [],
    conversations: [],
    messages: [],
    tasks: [],
    activityEvents: [],
    toolActions: [],
    toolResults: [],
    agentLoopRuns: [],
    agentRuns: [],
    runAuditEvents: [],
    fileChangeProposals: [],
    validationResults: [],
    modelArtifacts: [],
    automationDefinitions: [],
    agentJobs: [],
    roleEvaluations: [],
  };
}

function brainWithProjects(ids: string[]): ProjectBrainState {
  return {
    ...emptyBrain(),
    projects: ids.map((id) => ({
      id,
      name: `Project ${id}`,
      description: "",
      rootPath: `C:\\Users\\ADMIN\\Documents\\${id}`,
      status: "planning",
      createdAt: now,
      updatedAt: now,
    })),
  };
}

function zeroCounts(): ProjectBrainTableCounts {
  return {
    projects: 0,
    conversations: 0,
    messages: 0,
    tasks: 0,
    activityEvents: 0,
    toolActions: 0,
    toolResults: 0,
    agentLoopRuns: 0,
    agentRuns: 0,
    runAuditEvents: 0,
    fileChangeProposals: 0,
    validationResults: 0,
    modelArtifacts: 0,
  };
}

describe("project brain storage helpers", () => {
  it("counts records and reports SQLite ID differences", () => {
    const local = brainWithProjects(["local-only", "shared"]);
    const sqlite = brainWithProjects(["shared", "sqlite-only"]);

    expect(countProjectBrainRecords(local).projects).toBe(2);
    expect(formatProjectBrainCounts(countProjectBrainRecords(local))).toContain("projects 2");

    const comparison = compareProjectBrainSnapshots(local, sqlite);
    const projectComparison = comparison.find((row) => row.tableName === "projects");

    expect(projectComparison?.matchedCount).toBe(1);
    expect(projectComparison?.missingFromSqlite).toEqual(["local-only"]);
    expect(projectComparison?.extraInSqlite).toEqual(["sqlite-only"]);
  });

  it("validates backup JSON without applying restore data", () => {
    const backup = createProjectBrainBackup(brainWithProjects(["cluex"]), "localStorage");

    const valid = validateProjectBrainBackupText(JSON.stringify(backup));
    const invalid = validateProjectBrainBackupText(JSON.stringify({ projects: [] }));

    expect(valid.valid).toBe(true);
    expect(valid.state?.projects[0].id).toBe("cluex");
    expect(invalid.valid).toBe(false);
    expect(invalid.message).toMatch(/missing required arrays/i);
  });

  it("keeps SQLite read mode locked until every prerequisite passes", () => {
    const counts = { ...zeroCounts(), projects: 1 };
    const storageResult: NativeStorageStatus = {
      storageReady: true,
      sqliteReady: true,
      dbPath: "C:\\Users\\ADMIN\\Documents\\cluex\\cluex.sqlite",
      schemaVersion: 1,
      tableCount: 16,
      message: "ready",
    };
    const exportResult: ProjectBrainExportResult = {
      storageReady: true,
      dbPath: storageResult.dbPath,
      schemaVersion: 1,
      exportedCounts: counts,
      sqliteCounts: counts,
      message: "exported",
    };
    const inspectionResult: ProjectBrainSqliteInspection = {
      storageReady: true,
      dbPath: storageResult.dbPath,
      schemaVersion: 1,
      limit: 5,
      counts,
      tables: [],
      message: "inspected",
    };
    const snapshot: ProjectBrainSqliteSnapshot = {
      storageReady: true,
      dbPath: storageResult.dbPath,
      schemaVersion: 1,
      readLimit: 500,
      counts,
      snapshotCounts: counts,
      truncatedTables: [],
      isTruncated: false,
      snapshot: brainWithProjects(["cluex"]),
      message: "loaded",
    };
    const parity = compareProjectBrainCounts(counts, counts);
    const snapshotComparison = compareProjectBrainSnapshots(snapshot.snapshot, snapshot.snapshot);

    const locked = getStorageModeGuard({
      storageResult,
      exportResult,
      inspectionResult,
      parity,
      sqliteSnapshot: snapshot,
      snapshotComparison,
      localBackupExported: false,
      sqliteBackupExported: true,
      backupPreview: { valid: true, message: "valid", warnings: [] },
    });
    const ready = getStorageModeGuard({
      storageResult,
      exportResult,
      inspectionResult,
      parity,
      sqliteSnapshot: snapshot,
      snapshotComparison,
      localBackupExported: true,
      sqliteBackupExported: true,
      backupPreview: { valid: true, message: "valid", warnings: [] },
    });

    expect(locked.ready).toBe(false);
    expect(locked.prerequisites.find((item) => item.label === "localStorage backup exported")?.passed).toBe(
      false,
    );
    expect(ready.ready).toBe(true);
  });
});
