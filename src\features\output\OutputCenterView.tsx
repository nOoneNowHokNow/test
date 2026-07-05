import { ArrowRight, FileText, Shield } from "lucide-react";
import type { createDefaultArtifacts } from "../../outputCenter";

type OutputDocumentId = "report" | "readme" | "changelog";
type OutputArtifact = ReturnType<typeof createDefaultArtifacts>[number];

type OutputCenterViewProps = {
  activeDocument: OutputDocumentId;
  documentMap: Record<OutputDocumentId, string>;
  artifacts: OutputArtifact[];
  extraArtifact: string;
  extraWarning?: string;
  exportMessage: string;
  onActiveDocumentChange: (documentId: OutputDocumentId) => void;
  onExportMarkdown: () => void;
  onExtraArtifactChange: (value: string) => void;
};

export function OutputCenterView({
  activeDocument,
  documentMap,
  artifacts,
  extraArtifact,
  extraWarning,
  exportMessage,
  onActiveDocumentChange,
  onExportMarkdown,
  onExtraArtifactChange,
}: OutputCenterViewProps) {
  return (
    <section className="output-layout">
      <div className="settings-panel">
        <div className="panel-title">
          <FileText size={17} />
          Generated documents
        </div>
        <div className="mode-row output-tabs">
          <button
            className={activeDocument === "report" ? "mode-chip active" : "mode-chip"}
            type="button"
            onClick={() => onActiveDocumentChange("report")}
          >
            Final report
          </button>
          <button
            className={activeDocument === "readme" ? "mode-chip active" : "mode-chip"}
            type="button"
            onClick={() => onActiveDocumentChange("readme")}
          >
            README
          </button>
          <button
            className={activeDocument === "changelog" ? "mode-chip active" : "mode-chip"}
            type="button"
            onClick={() => onActiveDocumentChange("changelog")}
          >
            Changelog
          </button>
        </div>
        <pre className="document-preview">{documentMap[activeDocument]}</pre>
        <div className="button-row">
          <button className="compact-button" type="button" onClick={onExportMarkdown}>
            <ArrowRight size={16} />
            Export markdown
          </button>
          {exportMessage && <span className="inline-note">{exportMessage}</span>}
        </div>
      </div>

      <div className="settings-panel">
        <div className="panel-title">
          <Shield size={17} />
          Artifact selection
        </div>
        <div className="tool-action-list">
          {artifacts.map((artifact) => (
            <article className="tool-action" key={artifact.id}>
              <div className="project-card-header">
                <span>{artifact.kind}</span>
                <strong>{artifact.selected ? "selected" : "manual"}</strong>
              </div>
              <h3>{artifact.name}</h3>
              {artifact.path && <code>{artifact.path}</code>}
              {artifact.warning ? (
                <div className="warning-box">{artifact.warning}</div>
              ) : (
                <p>No export warning.</p>
              )}
            </article>
          ))}
        </div>

        <label>
          Check another file or artifact name
          <input
            value={extraArtifact}
            placeholder=".env, data.sqlite, report.md"
            onChange={(event) => onExtraArtifactChange(event.target.value)}
          />
        </label>
        {extraArtifact && (
          <div className={extraWarning ? "health-result warning" : "health-result ready"}>
            {extraWarning ?? "No obvious secret/export warning detected."}
          </div>
        )}
      </div>
    </section>
  );
}

export type { OutputDocumentId };
