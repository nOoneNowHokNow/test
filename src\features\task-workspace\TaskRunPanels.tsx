import { ArrowRight, ClipboardList, FileText, TerminalSquare } from "lucide-react";
import type { CluexTask, ToolActionProposal, ToolExecutionResult } from "../../types";
import { getTaskPanelVisibility } from "./taskRunState";
import { TaskApprovalCard } from "./TaskApprovalCard";

type TaskRunPanelsProps = {
  actions: ToolActionProposal[];
  commandResults: ToolExecutionResult[];
  latestOutput?: ToolExecutionResult;
  tasks: CluexTask[];
  onApproveAction: (action: ToolActionProposal) => void;
  onDenyAction: (action: ToolActionProposal) => void;
};

export function TaskRunPanels({
  actions,
  commandResults,
  latestOutput,
  tasks,
  onApproveAction,
  onDenyAction,
}: TaskRunPanelsProps) {
  const visible = getTaskPanelVisibility({
    tasksCount: tasks.length,
    actions,
    commandResults,
    latestOutput,
  });
  const pendingActions = actions.filter((action) => action.status === "pending");
  const writeActions = actions.filter((action) => action.type === "write_file");

  if (
    !visible.showPlan &&
    !visible.showApprovals &&
    !visible.showDiff &&
    !visible.showTerminal &&
    !visible.showOutput
  ) {
    return null;
  }

  return (
    <div className="task-run-panels">
      {visible.showPlan && (
        <section className="workspace-panel">
          <div className="panel-title">
            <ClipboardList size={17} />
            Plan
          </div>
          <div className="workspace-item-list">
            {tasks.map((task) => (
              <article className="workspace-item" key={task.id}>
                <div className="project-card-header">
                  <span>{task.mode}</span>
                  <strong>{task.status}</strong>
                </div>
                <h3>{task.title}</h3>
                <p>{task.description || "No description recorded."}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      {visible.showApprovals && (
        <section className="workspace-panel approval-panel">
          <div className="panel-title">
            <FileText size={17} />
            Approvals
          </div>
          <div className="workspace-item-list">
            {pendingActions.map((action) => (
              <TaskApprovalCard
                action={action}
                key={action.id}
                onApprove={onApproveAction}
                onDeny={onDenyAction}
              />
            ))}
          </div>
        </section>
      )}

      {visible.showDiff && (
        <section className="workspace-panel">
          <div className="panel-title">
            <FileText size={17} />
            File changes
          </div>
          <div className="workspace-item-list">
            {writeActions.map((action) => (
              <article className={`workspace-item ${action.status}`} key={action.id}>
                <div className="project-card-header">
                  <span>{action.status}</span>
                  <strong>{action.permissionRisk ?? "medium"}</strong>
                </div>
                <h3>{action.title}</h3>
                {action.path && <code>{action.path}</code>}
              </article>
            ))}
          </div>
        </section>
      )}

      {visible.showTerminal && (
        <section className="workspace-panel">
          <div className="panel-title">
            <TerminalSquare size={17} />
            Validation
          </div>
          <div className="workspace-item-list">
            {commandResults.map((result) => (
              <article className={`workspace-item ${result.status}`} key={result.id}>
                <div className="project-card-header">
                  <span>{result.actionType}</span>
                  <strong>{result.status}</strong>
                </div>
                <p>{result.summary}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      {visible.showOutput && latestOutput && (
        <section className="workspace-panel">
          <div className="panel-title">
            <ArrowRight size={17} />
            Result
          </div>
          <article className={`workspace-item ${latestOutput.status}`}>
            <div className="project-card-header">
              <span>{latestOutput.actionType}</span>
              <strong>{latestOutput.status}</strong>
            </div>
            <p>{latestOutput.summary}</p>
            {latestOutput.path && <code>{latestOutput.path}</code>}
          </article>
        </section>
      )}
    </div>
  );
}

