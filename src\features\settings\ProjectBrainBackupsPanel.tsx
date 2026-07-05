import { Database, FileText, Search } from "lucide-react";
import type { ProjectBrainState } from "../../types";

type BackupPreview = {
  valid: boolean;
  message: string;
  state?: ProjectBrainState;
  warnings: string[];
};

type ProjectBrainBackupsPanelProps = {
  backupText: string;
  backupPreview: BackupPreview | null;
  sqliteSnapshotLoaded: boolean;
  onBackupTextChange: (value: string) => void;
  onExportLocalStorageBackup: () => void;
  onExportSqliteSnapshotBackup: () => void;
  onPreviewBackupJson: () => void;
  formatBackupCounts: (state: ProjectBrainState) => string;
};

export function ProjectBrainBackupsPanel({
  backupText,
  backupPreview,
  sqliteSnapshotLoaded,
  onBackupTextChange,
  onExportLocalStorageBackup,
  onExportSqliteSnapshotBackup,
  onPreviewBackupJson,
  formatBackupCounts,
}: ProjectBrainBackupsPanelProps) {
  return (
    <div className="diagnostic-panel">
      <strong>Project Brain backups</strong>
      <p>
        Export JSON backups before any future source switch. Restore preview validates backup shape
        only; it does not apply data.
      </p>
      <div className="button-row">
        <button className="compact-button" type="button" onClick={onExportLocalStorageBackup}>
          <FileText size={16} />
          Export localStorage JSON
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={!sqliteSnapshotLoaded}
          onClick={onExportSqliteSnapshotBackup}
        >
          <Database size={16} />
          Export SQLite snapshot JSON
        </button>
      </div>
      <label>
        Restore preview JSON
        <textarea
          value={backupText}
          placeholder="Paste a Cluex backup JSON here. Preview only, no restore is applied."
          rows={6}
          onChange={(event) => onBackupTextChange(event.target.value)}
        />
      </label>
      <button className="compact-button" type="button" onClick={onPreviewBackupJson}>
        <Search size={16} />
        Preview restore JSON
      </button>
      {backupPreview && (
        <div className={backupPreview.valid ? "health-result ready" : "health-result error"}>
          {backupPreview.message}
        </div>
      )}
      {backupPreview?.state && (
        <div className="diagnostic-panel">
          <strong>Backup counts</strong>
          <p>{formatBackupCounts(backupPreview.state)}</p>
          {backupPreview.warnings.length > 0 && (
            <div className="warning-box">{backupPreview.warnings.join(" ")}</div>
          )}
        </div>
      )}
    </div>
  );
}
