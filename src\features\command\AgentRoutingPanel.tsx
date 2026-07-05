import { ListPlus, Shield, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { selectAgentRoleForMode } from "../../agentRoles";
import type { AgentJobRecord, ModeId, ProjectRecord, RoleEvaluationRecord } from "../../types";

type AgentRoutingPanelProps = {
  activeMode: ModeId;
  activeProject?: ProjectRecord;
  jobs: AgentJobRecord[];
  evaluations: RoleEvaluationRecord[];
  onQueueJob: (input: { title: string; goal: string }) => void;
  onCancelJob: (jobId: string) => void;
  onRecordEvaluation: (input: { score: number; summary: string; evidence: string[] }) => void;
};

export function AgentRoutingPanel({
  activeMode,
  activeProject,
  jobs,
  evaluations,
  onQueueJob,
  onCancelJob,
  onRecordEvaluation,
}: AgentRoutingPanelProps) {
  const role = selectAgentRoleForMode(activeMode);
  const queuedJobs = jobs.filter((job) => job.status === "queued" && job.roleId === role.id);
  const latestEvaluation = evaluations.find((evaluation) => evaluation.roleId === role.id);
  const [jobTitle, setJobTitle] = useState(`${role.label} next step`);
  const [jobGoal, setJobGoal] = useState(role.focus);
  const [score, setScore] = useState(80);
  const [summary, setSummary] = useState(`${role.label} output matched the current mode.`);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setJobTitle(`${role.label} next step`);
    setJobGoal(role.focus);
    setSummary(`${role.label} output matched the current mode.`);
    setMessage("");
  }, [role.focus, role.id, role.label]);

  function queueJob() {
    onQueueJob({ title: jobTitle, goal: jobGoal });
    setMessage(`Queued ${role.label} job for ${activeProject?.name ?? "project"}.`);
  }

  function cancelLatestJob() {
    const job = queuedJobs[0];
    if (!job) {
      setMessage("No queued job for this role.");
      return;
    }

    onCancelJob(job.id);
    setMessage(`Cancelled ${job.title}.`);
  }

  function saveEvaluation() {
    onRecordEvaluation({
      score,
      summary,
      evidence: [`Mode: ${activeMode}`, `Role: ${role.label}`, `Queued jobs: ${queuedJobs.length}`],
    });
    setMessage(`Recorded ${role.label} evaluation.`);
  }

  return (
    <div className="agent-routing-panel settings-panel">
      <div className="section-header">
        <div>
          <p className="eyebrow">Agent routing</p>
          <h2>{role.label}</h2>
        </div>
        <div className="mode-chip muted-chip">
          <Shield size={15} />
          queued only
        </div>
      </div>

      <div className="agent-routing-grid">
        <label>
          Job title
          <input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} />
        </label>
        <label>
          Evaluation score
          <input
            max={100}
            min={0}
            type="number"
            value={score}
            onChange={(event) => setScore(Number(event.target.value))}
          />
        </label>
      </div>

      <label>
        Job goal
        <textarea
          className="agent-routing-textarea"
          value={jobGoal}
          onChange={(event) => setJobGoal(event.target.value)}
        />
      </label>

      <label>
        Evaluation summary
        <textarea
          className="agent-routing-textarea compact"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
        />
      </label>

      <div className="automation-summary-grid">
        <div>
          <ListPlus size={17} />
          <span>{queuedJobs.length} queued for this role</span>
        </div>
        <div>
          <Shield size={17} />
          <span>
            {latestEvaluation
              ? `Latest score ${latestEvaluation.score}/100`
              : "No role evaluation yet"}
          </span>
        </div>
      </div>

      <div className="button-row">
        <button className="compact-button" type="button" onClick={queueJob}>
          <ListPlus size={16} />
          Queue role job
        </button>
        <button className="compact-button ghost-button" type="button" onClick={cancelLatestJob}>
          <XCircle size={16} />
          Cancel queued job
        </button>
        <button className="compact-button" type="button" onClick={saveEvaluation}>
          <Shield size={16} />
          Record evaluation
        </button>
        {message && <span className="inline-note">{message}</span>}
      </div>
    </div>
  );
}
