import { ArrowRight, ClipboardList, FileText, TerminalSquare } from "lucide-react";
import type { CluexTask, ToolActionProposal, ToolExecutionResult } from "../../types";

type TaskWorkspacePanelsProps = {
  tasks: CluexTask[];
  actions: ToolActionProposal[];
  commandResults: ToolExecutionResult[];
  latestOutput?: ToolExecutionResult;
};

export function TaskWorkspacePanels({
  tasks,
  actions,
  commandResults,
  latestOutput,
}: TaskWorkspacePanelsProps) {
  return (
    <div className="task-workspace-grid">
      <section className="workspace-panel">
        <div className="panel-title">
          <ClipboardList size={17} />
          Plan
        </div>
        {tasks.length === 0 ? (
          <p>No saved plan tasks yet.</p>
        ) : (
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
        )}
      </section>

      <section className="workspace-panel">
        <div className="panel-title">
          <FileText size={17} />
          Files / Diff
        </div>
        {actions.length === 0 ? (
          <p>No approved or pending tool actions yet.</p>
        ) : (
          <div className="workspace-item-list">
            {actions.map((action) => (
              <article className={`workspace-item ${action.status}`} key={action.id}>
                <div className="project-card-header">
                  <span>{action.type}</span>
                  <strong>{action.status}</strong>
                </div>
                <h3>{action.title}</h3>
                {action.path && <code>{action.path}</code>}
                {action.command && (
                  <code>
                    {action.cwd} &gt; {action.command}
                  </code>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="workspace-panel">
        <div className="panel-title">
          <TerminalSquare size={17} />
          Terminal / Tests
        </div>
        {commandResults.length === 0 ? (
          <p>No command validation results yet.</p>
        ) : (
          <div className="workspace-item-list">
            {commandResults.map((result) => (
              <article className={`workspace-item ${result.status}`} key={result.id}>
                <div className="project-card-header">
                  <span>{result.actionType}</span>
                  <strong>{result.status}</strong>
                </div>
                <p>{result.summary}</p>
                {result.output && <pre>{result.output.slice(0, 600)}</pre>}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="workspace-panel">
        <div className="panel-title">
          <ArrowRight size={17} />
          Output
        </div>
        {latestOutput ? (
          <article className={`workspace-item ${latestOutput.status}`}>
            <div className="project-card-header">
              <span>{latestOutput.actionType}</span>
              <strong>{latestOutput.status}</strong>
            </div>
            <p>{latestOutput.summary}</p>
            {latestOutput.path && <code>{latestOutput.path}</code>}
          </article>
        ) : (
          <p>Final reports and tool outputs will appear here as the task progresses.</p>
        )}
      </section>
    </div>
  );
}
