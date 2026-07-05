import { ShieldAlert } from "lucide-react";
import type { AccessProfileId } from "../../types";

type AccessSelectorProps = {
  value: AccessProfileId;
  onChange: (value: AccessProfileId) => void;
};

const options: Array<{ id: AccessProfileId; label: string }> = [
  { id: "ask_for_approval", label: "Ask" },
  { id: "approve_for_me", label: "Approve" },
  { id: "full_access", label: "Full" },
];

export function AccessSelector({ value, onChange }: AccessSelectorProps) {
  return (
    <div className={value === "full_access" ? "access-selector warning" : "access-selector"}>
      <span>Access</span>
      <div className="access-options" role="radiogroup" aria-label="Access profile">
        {options.map((option) => (
          <button
            aria-checked={option.id === value}
            className={option.id === value ? "access-chip active" : "access-chip"}
            key={option.id}
            role="radio"
            type="button"
            onClick={() => onChange(option.id)}
          >
            {option.id === "full_access" && option.id === value ? <ShieldAlert size={14} /> : null}
            {option.label}
          </button>
        ))}
      </div>
      {value === "full_access" ? <strong>Full access still asks for irreversible actions.</strong> : null}
    </div>
  );
}

