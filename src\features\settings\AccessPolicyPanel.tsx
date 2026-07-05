import { ShieldCheck } from "lucide-react";
import {
  accessProfiles,
  getPermissionDecision,
  type AccessProfileId,
} from "../../tools/accessPolicy";

type AccessPolicyPanelProps = {
  accessProfileId: AccessProfileId;
  onAccessProfileChange: (profileId: AccessProfileId) => void;
};

export function AccessPolicyPanel({
  accessProfileId,
  onAccessProfileChange,
}: AccessPolicyPanelProps) {
  const readDecision = getPermissionDecision(accessProfileId, {
    capability: "read_project_file",
  });
  const validationDecision = getPermissionDecision(accessProfileId, {
    capability: "run_validation_command",
  });
  const deployDecision = getPermissionDecision(accessProfileId, {
    capability: "deploy",
  });

  return (
    <div className="settings-panel">
      <div className="panel-title">
        <ShieldCheck size={17} />
        Access profile
      </div>
      <div className="tool-action-list">
        {accessProfiles.map((profile) => (
          <button
            className={profile.id === accessProfileId ? "tool-action active" : "tool-action"}
            key={profile.id}
            type="button"
            onClick={() => onAccessProfileChange(profile.id)}
          >
            <div className="project-card-header">
              <span>{profile.label}</span>
              <strong>{profile.id === accessProfileId ? "selected" : "available"}</strong>
            </div>
            <p>{profile.description}</p>
          </button>
        ))}
      </div>
      <div className="health-result warning">
        Approve for me can auto-approve low-risk local reads and validation commands, but no action
        executes without an explicit execute step.
      </div>
      <div className="storage-count-grid">
        <PolicyDecisionPreview title="Project read" decision={readDecision.decision} />
        <PolicyDecisionPreview title="Validation command" decision={validationDecision.decision} />
        <PolicyDecisionPreview title="Deploy" decision={deployDecision.decision} />
      </div>
    </div>
  );
}

function PolicyDecisionPreview({ title, decision }: { title: string; decision: string }) {
  return (
    <div className="storage-count-card">
      <span>{title}</span>
      <strong>{decision}</strong>
    </div>
  );
}
