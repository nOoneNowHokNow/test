import { SlidersHorizontal } from "lucide-react";
import type { LocalModelSettings, ProjectRecord, RuntimeStatus } from "../../types";

type AdvancedRunSettingsProps = {
  activeModeDescription: string;
  activeProject?: ProjectRecord;
  roleRoutingSummary: string;
  runtimeStatus: RuntimeStatus;
  settings: LocalModelSettings;
};

export function AdvancedRunSettings({
  activeModeDescription,
  activeProject,
  roleRoutingSummary,
  runtimeStatus,
  settings,
}: AdvancedRunSettingsProps) {
  return (
    <details className="composer-details">
      <summary>
        <SlidersHorizontal size={16} />
        Advanced details
      </summary>
      <div className="composer-details-grid">
        <div>
          <span>Workflow</span>
          <strong>{activeModeDescription}</strong>
          <small>{roleRoutingSummary}</small>
        </div>
        <div>
          <span>Model</span>
          <strong>{settings.modelName}</strong>
          <small>
            {settings.runtime} / temp {settings.temperature}
          </small>
        </div>
        <div>
          <span>Runtime</span>
          <strong>{runtimeStatus.message}</strong>
          <small>{settings.endpointUrl}</small>
        </div>
        <div>
          <span>Project</span>
          <strong>{activeProject?.name ?? "No project selected"}</strong>
          <small>{activeProject?.rootPath ?? "Create or select a project first."}</small>
        </div>
      </div>
    </details>
  );
}

