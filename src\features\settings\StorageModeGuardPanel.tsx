import { CheckCircle2, Database, HardDrive } from "lucide-react";
import type { ProjectBrainStorageModeSettings } from "../../projectBrainStorageMode";
import type { RuntimeStatus } from "../../types";

type StorageModeGuard = {
  prerequisites: Array<{ label: string; passed: boolean }>;
  ready: boolean;
  message: string;
};

type StorageModeGuardPanelProps = {
  storageMode: ProjectBrainStorageModeSettings;
  storageModeStatus: RuntimeStatus;
  storageModeGuard: StorageModeGuard;
  onUseLocalStorage: () => void;
  onEnableSqliteReadMode: () => void;
  onEnableSqliteSourceOfTruth: () => void;
};

export function StorageModeGuardPanel({
  storageMode,
  storageModeStatus,
  storageModeGuard,
  onUseLocalStorage,
  onEnableSqliteReadMode,
  onEnableSqliteSourceOfTruth,
}: StorageModeGuardPanelProps) {
  return (
    <div className="diagnostic-panel">
      <strong>Storage mode guard</strong>
      <p>
        Active source: {storageMode.mode}. {storageModeStatus.message}
      </p>
      <div className="storage-mode-options" role="group" aria-label="Project Brain storage mode">
        <label className="checkbox-row">
          <input type="radio" checked={storageMode.mode === "localStorage"} readOnly />
          localStorage active
        </label>
        <label className="checkbox-row">
          <input type="radio" disabled checked={storageMode.mode === "sqlite"} readOnly />
          SQLite active {storageMode.mode === "sqlite" ? "active" : "locked"}
        </label>
        <label className="checkbox-row">
          <input type="radio" disabled checked={storageMode.mode === "sqlite-read"} readOnly />
          SQLite read mode {storageMode.mode === "sqlite-read" ? "active" : "locked"}
        </label>
      </div>
      <ul className="check-list">
        {storageModeGuard.prerequisites.map((item) => (
          <li key={item.label}>
            <CheckCircle2 size={16} />
            <span>
              {item.passed ? "Ready" : "Pending"}: {item.label}
            </span>
          </li>
        ))}
      </ul>
      <div className={storageModeGuard.ready ? "health-result ready" : "health-result warning"}>
        {storageModeGuard.message}
      </div>
      <div className="button-row">
        <button className="compact-button" type="button" onClick={onUseLocalStorage}>
          <HardDrive size={16} />
          Use localStorage
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={!storageModeGuard.ready}
          onClick={onEnableSqliteSourceOfTruth}
        >
          <Database size={16} />
          Enable SQLite active
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={!storageModeGuard.ready}
          onClick={onEnableSqliteReadMode}
        >
          <Database size={16} />
          Enable SQLite read mode
        </button>
      </div>
    </div>
  );
}
