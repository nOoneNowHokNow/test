import { CheckCircle2, CircleDashed, CircleDot, CircleX, ShieldAlert } from "lucide-react";
import type { TaskProgressStep, TaskStepStatus } from "./taskRunState";

type CurrentRunStatusProps = {
  steps: TaskProgressStep[];
};

export function CurrentRunStatus({ steps }: CurrentRunStatusProps) {
  return (
    <div className="current-run-status" aria-label="Current run status">
      <span>Status</span>
      {steps.map((step) => {
        const Icon = iconForStatus(step.status);
        return (
          <div className={`run-status-line ${step.status}`} key={step.id}>
            <Icon size={16} />
            <strong>{step.label}</strong>
            <small>{step.detail}</small>
          </div>
        );
      })}
    </div>
  );
}

function iconForStatus(status: TaskStepStatus) {
  if (status === "done") return CheckCircle2;
  if (status === "running") return CircleDot;
  if (status === "blocked") return ShieldAlert;
  if (status === "failed") return CircleX;
  return CircleDashed;
}
