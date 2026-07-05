import { CheckCircle2, Lock } from "lucide-react";

export function DefaultGuardrailsPanel() {
  return (
    <div className="settings-panel">
      <div className="panel-title">
        <Lock size={17} />
        Default guardrails
      </div>
      <ul className="check-list">
        <li>
          <CheckCircle2 size={16} />
          Cloud LLM calls disabled by default
        </li>
        <li>
          <CheckCircle2 size={16} />
          File writes require diff approval
        </li>
        <li>
          <CheckCircle2 size={16} />
          Terminal commands require approval
        </li>
        <li>
          <CheckCircle2 size={16} />
          One active model job in balanced profile
        </li>
      </ul>
    </div>
  );
}
