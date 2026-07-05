import { CircleDot } from "lucide-react";
import type { ProjectBrainState, ProjectRecord } from "../../types";

type WorkspacePageProps = {
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
};

export function WorkspacePage({ brain, activeProject }: WorkspacePageProps) {
  const projectTasks = activeProject
    ? brain.tasks.filter((task) => task.projectId === activeProject.id)
    : [];
  const projectEvents = activeProject
    ? brain.activityEvents.filter((event) => event.projectId === activeProject.id).slice(0, 8)
    : [];
  const projectConversations = activeProject
    ? brain.conversations.filter((conversation) => conversation.projectId === activeProject.id)
    : [];
  const projectAutomations = activeProject
    ? brain.automationDefinitions.filter((definition) => definition.projectId === activeProject.id)
    : [];
  const projectAgentJobs = activeProject
    ? brain.agentJobs.filter((job) => job.projectId === activeProject.id)
    : [];
  const projectRoleEvaluations = activeProject
    ? brain.roleEvaluations.filter((evaluation) => evaluation.projectId === activeProject.id)
    : [];
  const projectToolResults = activeProject
    ? brain.toolResults.filter((result) => result.projectId === activeProject.id)
    : [];
  const latestReadResult = activeProject
    ? brain.toolResults.find(
        (result) => result.projectId === activeProject.id && result.actionType === "read_file",
      )
    : undefined;
  const doneTasks = projectTasks.filter((task) => task.status === "done").length;
  const openTasks = projectTasks.length - doneTasks;
  const latestEvaluation = projectRoleEvaluations[0];

  return (
    <section className="workspace-grid">
      <div className="file-pane">
        <p className="pane-label">Project</p>
        <button type="button">{activeProject?.name ?? "No project selected"}</button>
        <button type="button">{activeProject?.status ?? "unknown"}</button>
        <button type="button">{projectTasks.length} tasks</button>
        <button type="button">{projectConversations.length} conversations</button>
        <button type="button">{projectAutomations.length} automations</button>
        <button type="button">{projectAgentJobs.length} agent jobs</button>
      </div>
      <div className="editor-pane">
        <p className="pane-label">Preview</p>
        <h2>{activeProject?.name ?? "Project Brain"}</h2>
        <p>{activeProject?.description || "Create or select a project to start tracking work."}</p>
        <div className="memory-summary">
          <strong>Project memory summary</strong>
          <span>Root: {activeProject?.rootPath ?? "unassigned"}</span>
          <span>Tasks: {doneTasks} done / {openTasks} open</span>
          <span>Tool results: {projectToolResults.length}</span>
          <span>Automations: {projectAutomations.length}</span>
          <span>Agent queue: {projectAgentJobs.filter((job) => job.status === "queued").length} queued</span>
          <span>
            Latest role score:{" "}
            {latestEvaluation ? `${latestEvaluation.roleId} ${latestEvaluation.score}/100` : "none"}
          </span>
          <span>Last activity: {projectEvents[0]?.summary ?? "No activity yet"}</span>
        </div>
        {latestReadResult && (
          <div className="read-result-preview">
            <strong>Latest read result</strong>
            <span>{latestReadResult.path}</span>
            <pre>
              {latestReadResult.status === "success"
                ? latestReadResult.output
                : latestReadResult.error}
            </pre>
          </div>
        )}
      </div>
      <div className="agent-pane">
        <p className="pane-label">Activity log</p>
        {projectEvents.length === 0 ? (
          <p>No activity recorded.</p>
        ) : (
          projectEvents.map((event) => (
            <div className="role-row" key={event.id}>
              <CircleDot size={17} />
              <div>
                <strong>{event.eventType}</strong>
                <span>{event.summary}</span>
              </div>
            </div>
          ))
        )}
      </div>
      <div className="terminal-pane">
        <p className="pane-label">Terminal / logs</p>
        <code>Project Brain is persisted locally. Native SQLite backend is pending Tauri prerequisites.</code>
      </div>
    </section>
  );
}
