import { GitBranch, Pause, Play, Square } from "lucide-react";
import { useState } from "react";
import type { AgentRunRecord } from "../../types";
import { isAutonomousRunPayload, type AutonomousRunPayload } from "../../agents/autonomousTaskController";

type AutonomousTaskProgressPanelProps = {
  runs: AgentRunRecord[];
  onApproveRun: (run: AgentRunRecord, payload: AutonomousRunPayload) => void | Promise<void>;
  onRunNextLeaf: (run: AgentRunRecord, payload: AutonomousRunPayload) => void | Promise<void>;
  onPauseRun: (run: AgentRunRecord, payload: AutonomousRunPayload) => void | Promise<void>;
  onResumeRun: (run: AgentRunRecord, payload: AutonomousRunPayload) => void | Promise<void>;
  onCancelRun: (run: AgentRunRecord, payload: AutonomousRunPayload) => void | Promise<void>;
};

export function AutonomousTaskProgressPanel({
  runs,
  onApproveRun,
  onCancelRun,
  onPauseRun,
  onResumeRun,
  onRunNextLeaf,
}: AutonomousTaskProgressPanelProps) {
  const [actionError, setActionError] = useState("");
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const autonomousRuns = runs
    .map((run) => ({ run, payload: run.payload }))
    .filter((item): item is { run: AgentRunRecord; payload: AutonomousRunPayload } =>
      isAutonomousRunPayload(item.payload),
    );

  if (autonomousRuns.length === 0) {
    return null;
  }

  const { run, payload } = autonomousRuns[0];
  const leaves = payload.taskGraph.filter((task) => task.type === "leaf");
  const completedLeaves = leaves.filter((task) => task.status === "succeeded").length;
  const activeLeaf = leaves.find((task) => ["running", "ready", "repair_required", "blocked", "interrupted"].includes(task.status));
  const latestCheckpoint = payload.checkpoints[payload.checkpoints.length - 1];
  const activeParentTask = payload.taskGraph.find((task) => task.id === activeLeaf?.parentId);
  const currentPhase = payload.taskGraph.find((task) => task.type === "phase" && task.id === activeParentTask?.parentId);
  const latestReviewerStatus = activeLeaf?.reviewerDecision?.decision ?? latestCheckpoint?.reviewerResultId ?? "pending";
  const latestValidationStatus = activeLeaf?.validationResultId ?? latestCheckpoint?.validationResultIds?.[0] ?? "pending";

  function runPanelAction(action: () => void | Promise<void>) {
    setActionError("");
    Promise.resolve(action()).catch((caught: unknown) => {
      setActionError(caught instanceof Error ? caught.message : "Autonomous action failed.");
    });
  }

  return (
    <section className="autonomous-progress-panel" aria-label="Autonomous task progress">
      <div className="autonomous-progress-header">
        <div>
          <p className="eyebrow">AUTONOMOUS TASK</p>
          <h3>{payload.goal || run.instruction}</h3>
        </div>
        <span className={`status-pill ${payload.status === "blocked" ? "error" : "ready"}`}>{payload.status}</span>
      </div>

      <div className="autonomous-role-grid">
        {payload.roleProfiles.map((profile) => (
          <div key={profile.roleId} className="autonomous-role-card">
            <span>{profile.roleId}</span>
            <strong>{profile.modelId}</strong>
            <small>{profile.providerId} / {profile.capabilities.source}</small>
            <small>{profile.resourceState}</small>
          </div>
        ))}
      </div>

      <div className="autonomous-progress-stats">
        <span>
          <GitBranch size={14} aria-hidden="true" /> {completedLeaves}/{leaves.length} leaves
        </span>
        <span>graph v{payload.graphVersion}</span>
        <span>{payload.readyQueue.length} ready</span>
        <span>{payload.checkpoints.length} checkpoints</span>
        <span>phase: {currentPhase?.title ?? "pending"}</span>
      </div>

      {activeLeaf && (
        <div className="autonomous-active-leaf">
          <small>Current leaf</small>
          <strong>{activeLeaf.title}</strong>
          <span>{activeLeaf.status}</span>
          <span>validation: {latestValidationStatus}</span>
          <span>reviewer: {latestReviewerStatus}</span>
          {activeLeaf.blocker && <p>{activeLeaf.blocker}</p>}
        </div>
      )}

      {latestCheckpoint && (
        <p className="autonomous-checkpoint">
          Last checkpoint: <strong>{latestCheckpoint.type}</strong> - {latestCheckpoint.summary}
        </p>
      )}

      {payload.blocker && <p className="autonomous-blocker">{payload.blocker}</p>}
      {actionError && <p className="autonomous-blocker">{actionError}</p>}

      <details className="autonomous-task-graph" open={isReviewOpen} onToggle={(event) => setIsReviewOpen(event.currentTarget.open)}>
        <summary>Task graph and final evidence</summary>
        <div className="autonomous-task-graph-list">
          {payload.taskGraph.map((task) => (
            <div key={task.id} className="autonomous-task-graph-row">
              <span>{task.type}</span>
              <strong>{task.title}</strong>
              <small>{task.status}</small>
            </div>
          ))}
        </div>
        <p>{payload.finalEvidenceSummary ?? latestCheckpoint?.summary ?? "Final evidence is pending."}</p>
      </details>

      <div className="autonomous-progress-actions">
        <button type="button" onClick={() => runPanelAction(() => onApproveRun(run, payload))} disabled={Boolean(payload.approvalGrant)}>
          Approve scope
        </button>
        {(payload.status === "interrupted" || payload.status === "paused" || payload.status === "blocked") && (
          <button type="button" onClick={() => setIsReviewOpen((current) => !current)}>
            Review
          </button>
        )}
        <button
          type="button"
          onClick={() => runPanelAction(() => onRunNextLeaf(run, payload))}
          disabled={
            !payload.approvalGrant ||
            payload.status === "paused" ||
            payload.status === "interrupted" ||
            payload.status === "cancelled"
          }
        >
          Run next leaf
        </button>
        <button
          type="button"
          onClick={() => runPanelAction(() => onPauseRun(run, payload))}
          disabled={payload.status === "paused" || payload.status === "interrupted" || payload.status === "cancelled"}
        >
          <Pause size={16} aria-hidden="true" /> Pause
        </button>
        <button
          type="button"
          onClick={() => runPanelAction(() => onResumeRun(run, payload))}
          disabled={payload.status !== "paused" && payload.status !== "interrupted"}
        >
          <Play size={16} aria-hidden="true" /> Resume
        </button>
        <button type="button" onClick={() => runPanelAction(() => onCancelRun(run, payload))} disabled={payload.status === "cancelled"}>
          <Square size={16} aria-hidden="true" /> {payload.status === "interrupted" ? "Abandon" : "Stop"}
        </button>
      </div>
    </section>
  );
}
