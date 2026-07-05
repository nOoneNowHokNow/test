import { ArrowRight, ClipboardList, Database, FileText, HardDrive, Search } from "lucide-react";
import type { ProjectBrainStorageModeSettings } from "../../projectBrainStorageMode";
import type {
  NativeStorageStatus,
  ProjectBrainExportResult,
  ProjectBrainPreviewTable,
  ProjectBrainSqliteInspection,
  ProjectBrainSqliteSnapshot,
  ProjectBrainState,
  ProjectBrainStorageSummary,
  ProjectBrainTableCounts,
  RuntimeStatus,
} from "../../types";
import { ProjectBrainBackupsPanel } from "./ProjectBrainBackupsPanel";
import { StorageModeGuardPanel } from "./StorageModeGuardPanel";
import type {
  BackupPreviewResult,
  ProjectBrainCountComparison,
  SnapshotComparisonRow,
} from "./projectBrainStorageHelpers";
import { formatIdPreview, formatProjectBrainCounts } from "./projectBrainStorageHelpers";

type StorageModeGuard = {
  prerequisites: Array<{ label: string; passed: boolean }>;
  ready: boolean;
  message: string;
};

type ProjectBrainStoragePanelProps = {
  localBrainCounts: ProjectBrainTableCounts;
  lastProjectBrainWriteAt: string;
  storageResult: NativeStorageStatus | null;
  storageSummary: ProjectBrainStorageSummary | null;
  storageMessage: string;
  storageMode: ProjectBrainStorageModeSettings;
  storageModeStatus: RuntimeStatus;
  storageModeGuard: StorageModeGuard;
  isStorageChecking: boolean;
  parity: ProjectBrainCountComparison | null;
  inspectionResult: ProjectBrainSqliteInspection | null;
  sqliteSnapshot: ProjectBrainSqliteSnapshot | null;
  snapshotParity: ProjectBrainCountComparison | null;
  snapshotComparison: SnapshotComparisonRow[] | null;
  exportResult: ProjectBrainExportResult | null;
  backupText: string;
  backupPreview: BackupPreviewResult | null;
  onRunStorageStatusCheck: () => void;
  onInspectSqliteStorage: () => void;
  onLoadSqliteSnapshotPreview: () => void;
  onInitializeStorage: () => void;
  onExportLocalBrainSnapshot: () => void;
  onDownloadSqliteComparisonReport: () => void;
  onUseLocalStorageMode: () => void;
  onEnableSqliteReadMode: () => void;
  onEnableSqliteSourceOfTruth: () => void;
  onBackupTextChange: (value: string) => void;
  onExportLocalStorageBackup: () => void;
  onExportSqliteSnapshotBackup: () => void;
  onPreviewBackupJson: () => void;
  formatBackupCounts: (state: ProjectBrainState) => string;
};

export function ProjectBrainStoragePanel({
  localBrainCounts,
  lastProjectBrainWriteAt,
  storageResult,
  storageSummary,
  storageMessage,
  storageMode,
  storageModeStatus,
  storageModeGuard,
  isStorageChecking,
  parity,
  inspectionResult,
  sqliteSnapshot,
  snapshotParity,
  snapshotComparison,
  exportResult,
  backupText,
  backupPreview,
  onRunStorageStatusCheck,
  onInspectSqliteStorage,
  onLoadSqliteSnapshotPreview,
  onInitializeStorage,
  onExportLocalBrainSnapshot,
  onDownloadSqliteComparisonReport,
  onUseLocalStorageMode,
  onEnableSqliteReadMode,
  onEnableSqliteSourceOfTruth,
  onBackupTextChange,
  onExportLocalStorageBackup,
  onExportSqliteSnapshotBackup,
  onPreviewBackupJson,
  formatBackupCounts,
}: ProjectBrainStoragePanelProps) {
  return (
    <div className="settings-panel">
      <div className="panel-title">
        <Database size={17} />
        Native Project Brain storage
      </div>
      <p>
        SQLite is the durable Project Brain source for the desktop MVP. Migration is local,
        idempotent, and leaves localStorage untouched as an emergency fallback.
      </p>
      <div className="diagnostic-panel">
        <strong>localStorage snapshot</strong>
        <p>{formatProjectBrainCounts(localBrainCounts)}</p>
        <p>
          Storage source: {storageMode.mode === "sqlite" ? "SQLite source of truth" : storageMode.mode}.
        </p>
        <p>Last frontend write: {lastProjectBrainWriteAt || "No write in this session"}</p>
        <div className="warning-box">
          Manual export copies this snapshot into SQLite. It does not delete or disable
          localStorage.
        </div>
      </div>
      <div className="button-row">
        <button
          className="compact-button"
          type="button"
          disabled={isStorageChecking}
          onClick={onRunStorageStatusCheck}
        >
          <HardDrive size={16} />
          Storage status
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={isStorageChecking}
          onClick={onRunStorageStatusCheck}
        >
          <ClipboardList size={16} />
          SQLite summary
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={isStorageChecking}
          onClick={onInspectSqliteStorage}
        >
          <Search size={16} />
          Inspect SQLite
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={isStorageChecking}
          onClick={onLoadSqliteSnapshotPreview}
        >
          <FileText size={16} />
          Load SQLite snapshot
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={isStorageChecking}
          onClick={onInitializeStorage}
        >
          <Database size={16} />
          Initialize SQLite
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={isStorageChecking}
          onClick={onExportLocalBrainSnapshot}
        >
          <ArrowRight size={16} />
          Export snapshot
        </button>
      </div>
      {storageMessage && (
        <div
          className={`health-result ${
            storageResult?.storageReady ? "ready" : storageResult?.sqliteReady ? "warning" : "idle"
          }`}
        >
          {storageMessage}
        </div>
      )}
      {storageResult && (
        <div className="diagnostic-panel">
          <strong>
            Schema v{storageResult.schemaVersion} / {storageResult.tableCount} tables
          </strong>
          <p>{storageResult.storageReady ? "Ready for migration work." : "Migration is not active yet."}</p>
          <code>{formatDbPathForDisplay(storageResult.dbPath)}</code>
        </div>
      )}
      {storageSummary && (
        <div className="diagnostic-panel">
          <strong>SQLite counts</strong>
          <p>{formatProjectBrainCounts(storageSummary.counts)}</p>
        </div>
      )}
      {parity && (
        <div className="diagnostic-panel">
          <strong>Parity check</strong>
          <p>
            Matched {parity.matched.length} / {parity.total} tables.
            {parity.mismatched.length > 0
              ? ` Mismatch: ${parity.mismatched.join(", ")}.`
              : " localStorage and SQLite counts match."}
          </p>
        </div>
      )}
      {inspectionResult && (
        <div className="diagnostic-panel">
          <strong>Recent SQLite records</strong>
          <p>
            Read-only preview, limited to {inspectionResult.limit} rows per table. SQLite is still
            inactive as the frontend source.
          </p>
          <SqlitePreviewTables tables={inspectionResult.tables} />
        </div>
      )}
      {sqliteSnapshot && (
        <div className="diagnostic-panel">
          <strong>SQLite snapshot preview</strong>
          <p>
            Loaded {formatProjectBrainCounts(sqliteSnapshot.snapshotCounts)} with read limit{" "}
            {sqliteSnapshot.readLimit} per table. Active source remains localStorage.
          </p>
          {snapshotParity && (
            <p>
              Snapshot match: {snapshotParity.matched.length} / {snapshotParity.total} tables.
              {snapshotParity.mismatched.length > 0
                ? ` Mismatch: ${snapshotParity.mismatched.join(", ")}.`
                : " Snapshot counts match localStorage."}
            </p>
          )}
          {sqliteSnapshot.truncatedTables.length > 0 && (
            <div className="warning-box">
              Snapshot was truncated for: {sqliteSnapshot.truncatedTables.join(", ")}.
            </div>
          )}
          <ProjectBrainSnapshotPreview snapshot={sqliteSnapshot.snapshot} />
        </div>
      )}
      {snapshotComparison && (
        <div className="diagnostic-panel">
          <strong>Snapshot ID comparison</strong>
          <p>
            Compared localStorage with loaded SQLite snapshot by record IDs. Preview is bounded to
            5 IDs per mismatch category.
          </p>
          <SnapshotComparisonTable comparison={snapshotComparison} />
          <button className="compact-button" type="button" onClick={onDownloadSqliteComparisonReport}>
            <FileText size={16} />
            Download comparison report
          </button>
        </div>
      )}
      {exportResult && (
        <div className="diagnostic-panel">
          <strong>Last export</strong>
          <p>Exported: {formatProjectBrainCounts(exportResult.exportedCounts)}</p>
          <p>SQLite now: {formatProjectBrainCounts(exportResult.sqliteCounts)}</p>
        </div>
      )}
      <StorageModeGuardPanel
        onEnableSqliteReadMode={onEnableSqliteReadMode}
        onEnableSqliteSourceOfTruth={onEnableSqliteSourceOfTruth}
        onUseLocalStorage={onUseLocalStorageMode}
        storageMode={storageMode}
        storageModeGuard={storageModeGuard}
        storageModeStatus={storageModeStatus}
      />
      <ProjectBrainBackupsPanel
        backupPreview={backupPreview}
        backupText={backupText}
        formatBackupCounts={formatBackupCounts}
        onBackupTextChange={onBackupTextChange}
        onExportLocalStorageBackup={onExportLocalStorageBackup}
        onExportSqliteSnapshotBackup={onExportSqliteSnapshotBackup}
        onPreviewBackupJson={onPreviewBackupJson}
        sqliteSnapshotLoaded={Boolean(sqliteSnapshot)}
      />
    </div>
  );
}

function SqlitePreviewTables({ tables }: { tables: ProjectBrainPreviewTable[] }) {
  const nonEmptyTables = tables.filter((table) => table.rows.length > 0);
  if (nonEmptyTables.length === 0) {
    return <p>No SQLite records to preview yet.</p>;
  }

  return (
    <div className="sqlite-preview">
      {nonEmptyTables.map((table) => (
        <div className="sqlite-preview-group" key={table.tableName}>
          <strong>{table.tableName}</strong>
          {table.rows.map((row) => (
            <div className="sqlite-preview-row" key={`${table.tableName}-${row.id}`}>
              <span>{row.title}</span>
              <small>
                {row.status}
                {row.detail ? ` / ${row.detail}` : ""}
              </small>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function formatDbPathForDisplay(path: string): string {
  if (path.length <= 96) {
    return path;
  }
  return `...${path.slice(-93)}`;
}

function ProjectBrainSnapshotPreview({ snapshot }: { snapshot: ProjectBrainState }) {
  return (
    <div className="sqlite-preview">
      <SnapshotPreviewGroup
        title="projects"
        rows={snapshot.projects.slice(0, 3).map((project) => ({
          id: project.id,
          title: project.name,
          meta: `${project.status} / ${project.rootPath}`,
        }))}
      />
      <SnapshotPreviewGroup
        title="tasks"
        rows={snapshot.tasks.slice(0, 3).map((task) => ({
          id: task.id,
          title: task.title,
          meta: `${task.status} / ${task.mode} / ${task.priority}`,
        }))}
      />
      <SnapshotPreviewGroup
        title="activity"
        rows={snapshot.activityEvents.slice(0, 3).map((event) => ({
          id: event.id,
          title: event.summary,
          meta: event.eventType,
        }))}
      />
    </div>
  );
}

function SnapshotComparisonTable({ comparison }: { comparison: SnapshotComparisonRow[] }) {
  return (
    <div className="sqlite-preview">
      {comparison.map((row) => (
        <div className="sqlite-preview-group" key={row.tableName}>
          <strong>{row.tableName}</strong>
          <small>
            matched {row.matchedCount} / local {row.localCount} / sqlite {row.sqliteCount}
          </small>
          {(row.missingFromSqlite.length > 0 || row.extraInSqlite.length > 0) && (
            <small>
              missing: {formatIdPreview(row.missingFromSqlite)} / extra:{" "}
              {formatIdPreview(row.extraInSqlite)}
            </small>
          )}
        </div>
      ))}
    </div>
  );
}

function SnapshotPreviewGroup({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ id: string; title: string; meta: string }>;
}) {
  return (
    <div className="sqlite-preview-group">
      <strong>{title}</strong>
      {rows.length === 0 ? (
        <small>No rows loaded.</small>
      ) : (
        rows.map((row) => (
          <div className="sqlite-preview-row" key={`${title}-${row.id}`}>
            <span>{row.title}</span>
            <small>{row.meta}</small>
          </div>
        ))
      )}
    </div>
  );
}
