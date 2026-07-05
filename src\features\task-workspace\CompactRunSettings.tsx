import { ShieldAlert } from "lucide-react";
import type { VisibleAgentMode } from "../../app/visibleModes";
import { visibleAgentModes } from "../../app/visibleModes";
import type { AccessProfileId } from "../../types";

type CompactRunSettingsProps = {
  accessProfileId: AccessProfileId;
  mode: VisibleAgentMode;
  onAccessProfileChange: (profileId: AccessProfileId) => void;
  onModeChange: (mode: VisibleAgentMode) => void;
};

const accessOptions: Array<{ id: AccessProfileId; label: string; title: string }> = [
  {
    id: "ask_for_approval",
    label: "Ask",
    title: "Ask before edits, commands, network, and risky actions.",
  },
  {
    id: "approve_for_me",
    label: "Approve",
    title: "Auto-approve low-risk local actions, ask for risky actions.",
  },
  {
    id: "full_access",
    label: "Full",
    title: "Developer mode. Broad access is still logged and risky actions still warn.",
  },
];

export function CompactRunSettings({
  accessProfileId,
  mode,
  onAccessProfileChange,
  onModeChange,
}: CompactRunSettingsProps) {
  return (
    <div className={accessProfileId === "full_access" ? "compact-run-settings warning" : "compact-run-settings"}>
      <label>
        Run mode
        <select
          aria-label="Run mode"
          value={mode}
          onChange={(event) => onModeChange(event.target.value as VisibleAgentMode)}
        >
          {visibleAgentModes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Permissions
        <select
          aria-label="Permissions"
          value={accessProfileId}
          onChange={(event) => onAccessProfileChange(event.target.value as AccessProfileId)}
        >
          {accessOptions.map((item) => (
            <option key={item.id} title={item.title} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {accessProfileId === "full_access" ? (
        <strong>
          <ShieldAlert size={14} />
          Full access is developer mode and remains logged.
        </strong>
      ) : null}
    </div>
  );
}
