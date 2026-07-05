import { visibleAgentModes, type VisibleAgentMode } from "../../app/visibleModes";
import type { ModeId } from "../../types";

type WorkflowModeSelectorProps = {
  activeMode: ModeId;
  onSelectMode: (mode: VisibleAgentMode) => void;
};

export function WorkflowModeSelector({ activeMode, onSelectMode }: WorkflowModeSelectorProps) {
  return (
    <div className="workflow-mode-selector" role="tablist" aria-label="Workflow modes">
      {visibleAgentModes.map((mode) => (
        <button
          aria-selected={mode.id === activeMode}
          className={mode.id === activeMode ? "mode-chip active" : "mode-chip"}
          key={mode.id}
          type="button"
          onClick={() => onSelectMode(mode.id)}
        >
          <span>{mode.label}</span>
          <small>{mode.description}</small>
        </button>
      ))}
    </div>
  );
}

