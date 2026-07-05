import type { ReactNode } from "react";
import { ClipboardList, ShieldCheck, TerminalSquare, Zap } from "lucide-react";
import { getPolicyAuditEvents } from "../../policyAudit";
import type { ProjectBrainState, ProjectRecord } from "../../types";

type HistoryPageProps = {
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
  emptyState: ReactNode;
};

export function HistoryPage({ brain, activeProject, emptyState }: HistoryPageProps) {
  if (!activeProject) {
    return <>{emptyState}</>;
  }

  const activity = brain.activityEvents
    .filter((event) => event.projectId === activeProject.id)
    .slice(0, 8);
  const toolResults = brain.toolResults
    .filter((result) => result.projectId === activeProject.id)
    .slice(0, 6);
  const loopRuns = brain.agentLoopRuns
    .filter((run) => run.projectId === activeProject.id)
    .slice(0, 4);
  const durableRuns = brain.agentRuns
    .filter((run) => run.projectId === activeProject.id)
    .slice()
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .slice(0, 6);
  const policyAudit = getPolicyAuditEvents(brain, activeProject.id, 6);

  return (
    <section className="history-layout">
      <div className="settings-panel">
        <div className="panel-title">
          <ClipboardList size={17} />
          Recent activity
        </div>
        <div className="tool-action-list">
          {activity.length === 0 ? (
            <p>No activity recorded for this project yet.</p>
          ) : (
            activity.map((event) => (
              <article className="tool-action" key={event.id}>
                <div className="project-card-header">
                  <span>{event.eventType}</span>
                  <strong>{new Date(event.createdAt).toLocaleString()}</strong>
                </div>
                <p>{event.summary}</p>
              </article>
            ))
          )}
        </div>
      </div>

      <div className="settings-panel">
        <div className="panel-title">
          <TerminalSquare size={17} />
          Tool results
        </div>
        <div className="tool-action-list">
          {toolResults.length === 0 ? (
            <p>No tool results recorded yet.</p>
          ) : (
            toolResults.map((result) => (
              <article className={`tool-action ${result.status}`} key={result.id}>
                <div className="project-card-header">
                  <span>{result.actionType}</span>
                  <strong>{result.status}</strong>
                </div>
                <p>{result.summary}</p>
                {result.path && <code>{result.path}</code>}
                {result.error && <div className="warning-box">{result.error}</div>}
              </article>
            ))
          )}
        </div>
      </div>

      <div className="settings-panel">
        <div className="panel-title">
          <ShieldCheck size={17} />
          Policy audit
        </div>
        <div className="tool-action-list">
          {policyAudit.length === 0 ? (
            <p>No policy decisions recorded yet.</p>
          ) : (
            policyAudit.map((event) => (
              <article className={`tool-action ${event.permissionDecision}`} key={event.id}>
                <div className="project-card-header">
                  <span>{event.permissionDecision}</span>
                  <strong>{new Date(event.createdAt).toLocaleString()}</strong>
                </div>
                <p>{event.summary}</p>
                <div className="policy-summary">
                  <span>{event.permissionProfileId}</span>
                  <strong>
                    {event.permissionAutoApproved ? "auto-approved" : event.eventType}
                  </strong>
                </div>
              </article>
            ))
          )}
        </div>
      </div>

      <div className="settings-panel setup-panel">
        <div className="panel-title">
          <Zap size={17} />
          Current-run history
        </div>
        <div className="tool-action-list">
          {durableRuns.length === 0 ? (
            <p>No current-run records recorded yet.</p>
          ) : (
            durableRuns.map((run) => {
              const fileChanges = brain.fileChangeProposals.filter((change) => change.runId === run.id);
              const validations = brain.validationResults.filter((result) => result.runId === run.id);
              return (
              <article className={`tool-action ${run.status}`} key={run.id}>
                <div className="project-card-header">
                  <span>{new Date(run.updatedAt).toLocaleString()}</span>
                  <strong>{run.status}</strong>
                </div>
                <p>{run.summary || run.instruction}</p>
                {run.status === "interrupted" && (
                  <div className="warning-box">
                    This run was interrupted before completion. Review it and start a new run if needed.
                  </div>
                )}
                {fileChanges.length > 0 && (
                  <div className="policy-summary">
                    <span>File changes</span>
                    <strong>{fileChanges.length}</strong>
                  </div>
                )}
                {validations.length > 0 && (
                  <div className="policy-summary">
                    <span>Validation</span>
                    <strong>{validations[0].status}: {validations[0].summary}</strong>
                  </div>
                )}
              </article>
              );
            })
          )}
        </div>
      </div>

      <div className="settings-panel setup-panel">
        <div className="panel-title">
          <Zap size={17} />
          Bounded agent reviews
        </div>
        <div className="tool-action-list">
          {loopRuns.length === 0 ? (
            <p>No bounded agent runs recorded yet.</p>
          ) : (
            loopRuns.map((run) => (
              <article className="tool-action" key={run.id}>
                <div className="project-card-header">
                  <span>{new Date(run.createdAt).toLocaleString()}</span>
                  <strong>
                    {run.validActionCount} valid / {run.invalidActionCount} invalid
                  </strong>
                </div>
                <p>{run.goal}</p>
                {run.invalidReasons.length > 0 && (
                  <div className="warning-box">{run.invalidReasons.join("; ")}</div>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
