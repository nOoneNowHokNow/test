import { FileText, Folder, HardDrive, Shield } from "lucide-react";
import type { DisplayFileEntry, ProjectRecord, ToolActionProposal, ToolExecutionResult } from "../../types";
import { formatFileSize } from "../../fileCenter";

type FileCenterViewProps = {
  activeProject: ProjectRecord;
  entries: DisplayFileEntry[];
  filteredEntries: DisplayFileEntry[];
  selectedPath: string;
  query: string;
  message: string;
  isLoading: boolean;
  backendAvailable: boolean;
  readActions: ToolActionProposal[];
  latestReadResult?: ToolExecutionResult;
  onLoadFiles: () => void;
  onQueryChange: (value: string) => void;
  onSelectedPathChange: (value: string) => void;
  onCreateReadProposal: () => void;
};

export function FileCenterView({
  activeProject,
  entries,
  filteredEntries,
  selectedPath,
  query,
  message,
  isLoading,
  backendAvailable,
  readActions,
  latestReadResult,
  onLoadFiles,
  onQueryChange,
  onSelectedPathChange,
  onCreateReadProposal,
}: FileCenterViewProps) {
  return (
    <section className="file-center-layout">
      <div className="settings-panel file-browser-panel">
        <div className="section-header">
          <div>
            <p className="eyebrow">Local project files</p>
            <h2>File Center</h2>
          </div>
          <button
            className="compact-button"
            type="button"
            disabled={isLoading || !backendAvailable}
            onClick={onLoadFiles}
          >
            <HardDrive size={16} />
            {isLoading ? "Loading..." : "Load files"}
          </button>
        </div>

        {!backendAvailable && (
          <div className="health-result warning">
            File listing requires the Tauri desktop app. Browser preview can still create manual
            read-file proposals.
          </div>
        )}

        <div className="file-filter-row">
          <label>
            Search files
            <input
              value={query}
              placeholder="README, src, .ts"
              onChange={(event) => onQueryChange(event.target.value)}
            />
          </label>
          <label>
            Selected file path
            <input
              value={selectedPath}
              placeholder={`${activeProject.rootPath}\\README.md`}
              onChange={(event) => onSelectedPathChange(event.target.value)}
            />
          </label>
        </div>

        <div className="file-list" aria-label="Project file list">
          {filteredEntries.length === 0 ? (
            <div className="empty-list">
              {entries.length === 0 ? "No files loaded yet." : "No files match the current search."}
            </div>
          ) : (
            filteredEntries.map((entry) => (
              <button
                className={selectedPath === entry.path ? "file-entry active" : "file-entry"}
                key={entry.path}
                type="button"
                disabled={entry.isDir}
                onClick={() => onSelectedPathChange(entry.path)}
              >
                {entry.isDir ? <Folder size={16} /> : <FileText size={16} />}
                <span style={{ paddingLeft: `${Math.min(entry.depth, 5) * 12}px` }}>
                  {entry.relativePath}
                </span>
                <small>{formatFileSize(entry.sizeBytes, entry.isDir)}</small>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="settings-panel file-detail-panel">
        <div className="panel-title">
          <Shield size={17} />
          Read proposal
        </div>
        <p>
          File Center only creates read requests. Content is read after approval in Code Runner or
          from the approved action flow.
        </p>
        <div className="memory-summary">
          <strong>{activeProject.name}</strong>
          <span>Root: {activeProject.rootPath}</span>
          <span>Read proposals: {readActions.length}</span>
          <span>Loaded entries: {entries.length}</span>
        </div>
        <button
          className="compact-button"
          type="button"
          disabled={!selectedPath.trim()}
          onClick={onCreateReadProposal}
        >
          <Shield size={16} />
          Request read approval
        </button>
        {message && (
          <div
            className={
              message.toLowerCase().includes("blocked")
                ? "health-result error"
                : "health-result ready"
            }
          >
            {message}
          </div>
        )}
        {latestReadResult && (
          <div className="read-result-preview compact">
            <strong>Latest read result</strong>
            <span>{latestReadResult.path}</span>
            <pre>
              {latestReadResult.status === "success"
                ? latestReadResult.output
                : latestReadResult.error}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}
