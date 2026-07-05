import type { AgentActionReview } from "../../agentLoop";
import type { LocalModelSettings, ToolExecutionResult } from "../../types";
import type { CurrentTaskRun } from "./taskRunState";

type AdvancedTaskDetailsProps = {
  actionReview: AgentActionReview | null;
  isOpen?: boolean;
  latestCommandResult?: ToolExecutionResult;
  latestOutput?: ToolExecutionResult;
  manualPlanMessage: string;
  manualToolMessage: string;
  onOpenChange?: (open: boolean) => void;
  rawModelOutput: string;
  run?: CurrentTaskRun | null;
  settings: LocalModelSettings;
  onCreateTasksFromJson: () => void;
  onQueueReviewedActions: () => void;
  onReviewToolActions: () => void;
};

export function AdvancedTaskDetails({
  actionReview,
  isOpen,
  latestCommandResult,
  latestOutput,
  manualPlanMessage,
  manualToolMessage,
  onOpenChange,
  rawModelOutput,
  run,
  settings,
  onCreateTasksFromJson,
  onQueueReviewedActions,
  onReviewToolActions,
}: AdvancedTaskDetailsProps) {
  return (
    <details
      className="debug-details"
      open={isOpen}
      onToggle={(event) => onOpenChange?.((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>Advanced task details</summary>
      <div className="advanced-task-details">
        <details>
          <summary>Raw model output</summary>
          <pre>{rawModelOutput || "No model output yet."}</pre>
        </details>
        <details>
          <summary>Parsed actions</summary>
          {actionReview ? (
            <pre>{JSON.stringify(actionReview, null, 2)}</pre>
          ) : (
            <p>No parsed tool actions yet.</p>
          )}
          <div className="button-row">
            <button className="compact-button" type="button" onClick={onCreateTasksFromJson}>
              Create tasks from JSON plan
            </button>
            <button className="compact-button" type="button" onClick={onReviewToolActions}>
              Review tool actions from JSON
            </button>
            <button
              className="compact-button"
              type="button"
              disabled={!actionReview || actionReview.proposals.length === 0}
              onClick={onQueueReviewedActions}
            >
              Queue reviewed actions
            </button>
          </div>
          {manualPlanMessage && <div className="health-result warning">{manualPlanMessage}</div>}
          {manualToolMessage && <div className="health-result warning">{manualToolMessage}</div>}
        </details>
        <details>
          <summary>Tool results</summary>
          <pre>{latestOutput ? JSON.stringify(latestOutput, null, 2) : "No tool result yet."}</pre>
        </details>
        <details>
          <summary>Project intelligence</summary>
          <pre>
            {run
              ? JSON.stringify(
                  {
                    repoContext: run.repoContext,
                    validationPlan: run.validationPlan,
                  },
                  null,
                  2,
                )
              : "No project intelligence details yet."}
          </pre>
        </details>
        <details>
          <summary>Role pipeline</summary>
          <pre>
            {run?.pipelineAttempts
              ? JSON.stringify(
                  {
                    mode: run.pipelineMode,
                    attempts: run.pipelineAttempts,
                    fallbacks: run.pipelineFallbacks ?? [],
                    errors: run.pipelineErrors ?? [],
                    events: run.pipelineEvents ?? [],
                  },
                  null,
                  2,
                )
              : "No role pipeline details yet."}
          </pre>
        </details>
        <details>
          <summary>Role artifacts</summary>
          <pre>
            {run?.pipelineArtifacts
              ? JSON.stringify(run.pipelineArtifacts, null, 2)
              : "No role artifacts yet."}
          </pre>
        </details>
        <details>
          <summary>Terminal output</summary>
          <pre>{latestCommandResult?.output ?? "No terminal output yet."}</pre>
        </details>
        <details>
          <summary>Model / run settings</summary>
          <pre>{JSON.stringify(settings, null, 2)}</pre>
        </details>
      </div>
    </details>
  );
}
