import { CheckCircle2, CircleDashed, CircleDot, CircleX, ShieldAlert } from "lucide-react";
import type { TaskProgressStep, TaskStepStatus } from "./taskRunState";

type TaskProgressTimelineProps = {
  steps: TaskProgressStep[];
};

export function TaskProgressTimeline({ steps }: TaskProgressTimelineProps) {
  return (
    <section className="task-progress-timeline" aria-label="Task progress">
      {steps.map((step) => {
        const Icon = iconForStatus(step.status);
        return (
          <article className={`progress-step ${step.status}`} key={step.id}>
            <Icon size={18} />
            <div>
              <strong>{step.label}</strong>
              <span>{step.detail}</span>
            </div>
          </article>
        );
      })}
    </section>
  );
}

function iconForStatus(status: TaskStepStatus) {
  if (status === "done") return CheckCircle2;
  if (status === "running") return CircleDot;
  if (status === "blocked") return ShieldAlert;
  if (status === "failed") return CircleX;
  return CircleDashed;
}

