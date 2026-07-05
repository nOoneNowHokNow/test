import {
  CheckCircle2,
  PauseCircle,
  Play,
  Shield,
  TerminalSquare,
  Zap,
} from "lucide-react";
import type {
  CommandCancellationReadiness,
  ValidationCommandPreset,
} from "../../commandGuards";
import { getCommandTimeoutMessage } from "../../commandGuards";
import type {
  AgentLoopRunRecord,
  CluexTask,
  ProjectRecord,
  ToolActionType,
  ToolExecutionResult,
} from "../../types";

type ActiveCommandRun = {
  projectId: string;
  actionId: string;
  command: string;
  startedAt: string;
  timeoutMs: number;
} | null;

type ToolActionProposalPanelProps = {
  actionType: ToolActionType;
  title: string;
  path: string;
  cwd: string;
  command: string;
  commandTimeoutMs: number;
  normalizedCommandTimeoutMs: number;
  contentPreview: string;
  reason: string;
  formMessage: string;
  validationCommandPresets: ValidationCommandPreset[];
  tasks: CluexTask[];
  attachedTaskId: string;
  activeProject?: ProjectRecord;
  activeCommandRun: ActiveCommandRun;
  commandCancellationReadiness: CommandCancellationReadiness;
  loopGoal: string;
  latestReadResult?: ToolExecutionResult;
  latestValidationResult?: ToolExecutionResult;
  isLoopRunning: boolean;
  loopMessage: string;
  loopRuns: AgentLoopRunRecord[];
  onActionTypeChange: (value: ToolActionType) => void;
  onTitleChange: (value: string) => void;
  onPathChange: (value: string) => void;
  onCwdChange: (value: string) => void;
  onCommandChange: (value: string) => void;
  onCommandTimeoutMsChange: (value: number) => void;
  onContentPreviewChange: (value: string) => void;
  onReasonChange: (value: string) => void;
  onAttachedTaskChange: (value: string) => void;
  onApplyCommandPreset: (preset: ValidationCommandPreset) => void;
  onSubmitProposal: () => void;
  onLoopGoalChange: (value: string) => void;
  onRunBoundedAgentLoop: () => void;
};

export function ToolActionProposalPanel({
  actionType,
  title,
  path,
  cwd,
  command,
  commandTimeoutMs,
  normalizedCommandTimeoutMs,
  contentPreview,
  reason,
  formMessage,
  validationCommandPresets,
  tasks,
  attachedTaskId,
  activeProject,
  activeCommandRun,
  commandCancellationReadiness,
  loopGoal,
  latestReadResult,
  latestValidationResult,
  isLoopRunning,
  loopMessage,
  loopRuns,
  onActionTypeChange,
  onTitleChange,
  onPathChange,
  onCwdChange,
  onCommandChange,
  onCommandTimeoutMsChange,
  onContentPreviewChange,
  onReasonChange,
  onAttachedTaskChange,
  onApplyCommandPreset,
  onSubmitProposal,
  onLoopGoalChange,
  onRunBoundedAgentLoop,
}: ToolActionProposalPanelProps) {
  return (
    <div className="settings-panel">
      <div className="panel-title">
        <TerminalSquare size={17} />
        Tool action proposal
      </div>
      <label>
        Action type
        <select
          value={actionType}
          onChange={(event) => onActionTypeChange(event.target.value as ToolActionType)}
        >
          <option value="read_file">Read file</option>
          <option value="write_file">Write file</option>
          <option value="run_command">Run command</option>
        </select>
      </label>
      <label>
        Title
        <input value={title} onChange={(event) => onTitleChange(event.target.value)} />
      </label>
      {actionType === "run_command" ? (
        <>
          <label>
            Working directory
            <input value={cwd} onChange={(event) => onCwdChange(event.target.value)} />
          </label>
          <label>
            Command
            <input value={command} onChange={(event) => onCommandChange(event.target.value)} />
          </label>
          <div className="button-row" aria-label="Validation command presets">
            {validationCommandPresets.map((preset) => (
              <button
                className="compact-button"
                type="button"
                key={preset.id}
                onClick={() => onApplyCommandPreset(preset)}
              >
                <CheckCircle2 size={16} />
                {preset.label}
              </button>
            ))}
          </div>
          <label>
            Timeout ms
            <input
              inputMode="numeric"
              value={commandTimeoutMs}
              onChange={(event) => onCommandTimeoutMsChange(Number(event.target.value))}
            />
          </label>
          <div className="runtime-note" role="status">
            <span
              className={`dot ${
                commandTimeoutMs === normalizedCommandTimeoutMs ? "ready" : "warning"
              }`}
            />
            <span>{getCommandTimeoutMessage(commandTimeoutMs)}</span>
          </div>
          <div className="runtime-note" role="status">
            <span className={`dot ${activeCommandRun ? "checking" : "idle"}`} />
            <span>
              {activeCommandRun
                ? `Running for ${activeProject?.name ?? "project"} since ${new Date(
                    activeCommandRun.startedAt,
                  ).toLocaleTimeString()}`
                : "One command can run per selected project view."}
            </span>
          </div>
          <div className="warning-box">
            <strong>{commandCancellationReadiness.title}</strong>
            <span>{commandCancellationReadiness.detail}</span>
            <span>{commandCancellationReadiness.nextStep}</span>
          </div>
          {activeCommandRun && (
            <button className="compact-button" type="button" disabled>
              <PauseCircle size={16} />
              Cancel not available yet
            </button>
          )}
        </>
      ) : (
        <>
          <label>
            File path
            <input value={path} onChange={(event) => onPathChange(event.target.value)} />
          </label>
          {actionType === "write_file" && (
            <label>
              Content preview
              <textarea
                value={contentPreview}
                onChange={(event) => onContentPreviewChange(event.target.value)}
                rows={5}
              />
            </label>
          )}
        </>
      )}
      <label>
        Reason
        <input value={reason} onChange={(event) => onReasonChange(event.target.value)} />
      </label>
      <label>
        Attach to task
        <select
          value={attachedTaskId}
          onChange={(event) => onAttachedTaskChange(event.target.value)}
        >
          <option value="">No task attachment</option>
          {tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {task.title}
            </option>
          ))}
        </select>
      </label>
      <button className="compact-button" type="button" onClick={onSubmitProposal}>
        <Shield size={16} />
        Request approval
      </button>
      {formMessage && <div className="health-result warning">{formMessage}</div>}

      <div className="agent-loop-panel">
        <div className="panel-title">
          <Zap size={17} />
          Bounded agent loop
        </div>
        <label>
          Agent goal
          <textarea
            value={loopGoal}
            onChange={(event) => onLoopGoalChange(event.target.value)}
            rows={4}
          />
        </label>
        <div className="memory-summary">
          <strong>Context source</strong>
          <span>{latestReadResult?.path ?? "No read result yet"}</span>
          <span>
            {latestReadResult?.status === "success"
              ? `${latestReadResult.output?.length ?? 0} chars`
              : "Run an approved read first for stronger context"}
          </span>
          <span>
            {latestValidationResult
              ? `Validation: ${latestValidationResult.status} / ${latestValidationResult.summary}`
              : "No validation result attached yet"}
          </span>
        </div>
        <button
          className="compact-button"
          type="button"
          disabled={isLoopRunning}
          onClick={onRunBoundedAgentLoop}
        >
          <Play size={16} />
          {isLoopRunning ? "Running..." : "Run bounded loop"}
        </button>
        {loopMessage && <div className="health-result warning">{loopMessage}</div>}
        <div className="tool-action-list">
          {loopRuns.length === 0 ? (
            <p>No bounded loop history yet.</p>
          ) : (
            loopRuns.map((run) => (
              <article className="tool-action" key={run.id}>
                <div className="project-card-header">
                  <span>{new Date(run.createdAt).toLocaleString()}</span>
                  <strong>
                    {run.validActionCount} / {run.invalidActionCount}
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
    </div>
  );
}
