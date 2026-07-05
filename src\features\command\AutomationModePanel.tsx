import { ArrowRight, CalendarClock, Shield } from "lucide-react";
import { useMemo, useState } from "react";
import {
  createAutomationPlan,
  createAutomationDefinitionDraft,
  type AutomationSchedule,
  type AutomationWorkflow,
} from "../../automation";
import { downloadMarkdown } from "../../outputCenter";
import type { ProjectRecord } from "../../types";

type AutomationModePanelProps = {
  activeProject?: ProjectRecord;
  onSaveDefinition: (draft: ReturnType<typeof createAutomationDefinitionDraft>) => void;
};

const scheduleOptions: Array<{ value: AutomationSchedule; label: string }> = [
  { value: "manual", label: "Manual" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
];

const workflowOptions: Array<{ value: AutomationWorkflow; label: string }> = [
  { value: "local_document_report", label: "Local document report" },
  { value: "validation_report", label: "Validation report" },
];

export function AutomationModePanel({ activeProject, onSaveDefinition }: AutomationModePanelProps) {
  const [title, setTitle] = useState("Weekly local project report");
  const [schedule, setSchedule] = useState<AutomationSchedule>("weekly");
  const [workflow, setWorkflow] = useState<AutomationWorkflow>("local_document_report");
  const [message, setMessage] = useState("");
  const plan = useMemo(
    () =>
      createAutomationPlan({
        title,
        schedule,
        workflow,
        projectName: activeProject?.name,
      }),
    [activeProject?.name, schedule, title, workflow],
  );

  function exportPlan() {
    downloadMarkdown("local-automation-plan.md", plan.report);
    setMessage("Downloaded local-automation-plan.md locally.");
  }

  function saveDefinition() {
    onSaveDefinition(
      createAutomationDefinitionDraft({
        title,
        schedule,
        workflow,
        projectName: activeProject?.name,
      }),
    );
    setMessage(`Saved ${plan.title} to Project Brain.`);
  }

  return (
    <div className="automation-panel settings-panel">
      <div className="section-header">
        <div>
          <p className="eyebrow">Local automation</p>
          <h2>Schedule definition</h2>
        </div>
        <div className="mode-chip muted-chip">
          <Shield size={15} />
          approval-gated
        </div>
      </div>

      <div className="automation-form-grid">
        <label>
          Automation title
          <input value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          Schedule
          <select
            value={schedule}
            onChange={(event) => setSchedule(event.target.value as AutomationSchedule)}
          >
            {scheduleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Workflow
          <select
            value={workflow}
            onChange={(event) => setWorkflow(event.target.value as AutomationWorkflow)}
          >
            {workflowOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="automation-summary-grid">
        <div>
          <CalendarClock size={17} />
          <span>{plan.nextRunLabel}</span>
        </div>
        <div>
          <Shield size={17} />
          <span>Execution disabled in MVP</span>
        </div>
      </div>

      <pre className="document-preview automation-report-preview">{plan.report}</pre>

      <div className="button-row">
        <button className="compact-button" type="button" onClick={saveDefinition}>
          <Shield size={16} />
          Save definition
        </button>
        <button className="compact-button" type="button" onClick={exportPlan}>
          <ArrowRight size={16} />
          Export automation plan
        </button>
        {message && <span className="inline-note">{message}</span>}
      </div>
    </div>
  );
}
