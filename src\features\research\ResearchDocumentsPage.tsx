import { ArrowRight, FileText, Search, Shield } from "lucide-react";
import { useMemo, useState } from "react";
import {
  createLocalDocumentReport,
  summarizeLocalDocument,
  type LocalDocumentKind,
  type LocalDocumentSummary,
} from "../../localDocuments";
import { downloadMarkdown } from "../../outputCenter";

const kindOptions: Array<{ value: LocalDocumentKind; label: string }> = [
  { value: "text", label: "Text" },
  { value: "csv", label: "CSV" },
  { value: "document", label: "Document text" },
];

export function ResearchDocumentsPage() {
  const [documentName, setDocumentName] = useState("local-notes.txt");
  const [documentKind, setDocumentKind] = useState<LocalDocumentKind>("text");
  const [documentContent, setDocumentContent] = useState("");
  const [summaries, setSummaries] = useState<LocalDocumentSummary[]>([]);
  const [message, setMessage] = useState("");
  const report = useMemo(() => createLocalDocumentReport(summaries), [summaries]);
  const latestSummary = summaries[0];

  function summarizeDocument() {
    const nextSummary = summarizeLocalDocument({
      name: documentName,
      kind: documentKind,
      content: documentContent,
    });

    setSummaries((current) => [nextSummary, ...current].slice(0, 6));
    setMessage(`Summarized ${nextSummary.name} locally.`);
  }

  function clearDraft() {
    setDocumentContent("");
    setMessage("Draft cleared.");
  }

  function exportReport() {
    downloadMarkdown("local-research-report.md", report);
    setMessage("Downloaded local-research-report.md locally.");
  }

  return (
    <section className="research-layout">
      <div className="settings-panel research-input-panel">
        <div className="section-header">
          <div>
            <p className="eyebrow">Local documents</p>
            <h2>Research Center</h2>
          </div>
          <div className="mode-chip muted-chip">
            <Shield size={15} />
            local-only
          </div>
        </div>

        <div className="research-form-grid">
          <label>
            Document name
            <input
              value={documentName}
              placeholder="sales.csv"
              onChange={(event) => setDocumentName(event.target.value)}
            />
          </label>
          <label>
            Document type
            <select
              value={documentKind}
              onChange={(event) => setDocumentKind(event.target.value as LocalDocumentKind)}
            >
              {kindOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label>
          Local content
          <textarea
            className="research-content-input"
            value={documentContent}
            placeholder="Paste local text, exported PDF/DOCX text, or CSV rows..."
            onChange={(event) => setDocumentContent(event.target.value)}
          />
        </label>

        <div className="button-row">
          <button className="compact-button" type="button" onClick={summarizeDocument}>
            <Search size={16} />
            Summarize locally
          </button>
          <button className="compact-button ghost-button" type="button" onClick={clearDraft}>
            Clear
          </button>
          <button
            className="compact-button"
            type="button"
            disabled={summaries.length === 0}
            onClick={exportReport}
          >
            <ArrowRight size={16} />
            Export report
          </button>
        </div>

        {message && <div className="health-result ready">{message}</div>}

        <div className="memory-summary research-boundary">
          <strong>Research boundary</strong>
          <span>No web request is made from this workflow.</span>
          <span>External research remains approval-gated.</span>
        </div>
      </div>

      <div className="settings-panel research-output-panel">
        <div className="panel-title">
          <FileText size={17} />
          Local report
        </div>

        {latestSummary ? (
          <div className="research-stat-grid">
            <div>
              <span>Words</span>
              <strong>{latestSummary.words}</strong>
            </div>
            <div>
              <span>Lines</span>
              <strong>{latestSummary.lines}</strong>
            </div>
            <div>
              <span>Warnings</span>
              <strong>{latestSummary.warnings.length}</strong>
            </div>
          </div>
        ) : (
          <div className="empty-list compact-empty">No local summaries yet.</div>
        )}

        <pre className="document-preview research-report-preview">
          {summaries.length > 0 ? report : "Local research report will appear here."}
        </pre>
      </div>
    </section>
  );
}
