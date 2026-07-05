import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  Lock,
  Play,
  ShieldCheck,
} from "lucide-react";
import type { AgentActionReview } from "../../agentLoop";
import type { DiffPreview } from "../../tools/diffPreview";
import {
  canExecuteCommand,
  canExecuteTemplateBatch,
  getCommandGuardMessage,
} from "../../commandGuards";
import {
  canExecuteWrite,
  canFinalConfirmWrite,
  canPreviewWrite,
  getWriteGuardMessage,
} from "../../writeGuards";
import { canExecuteReadAction } from "../../tauriBackend";
import type {
  CluexTask,
  RuntimeStatus,
  ToolActionProposal,
  ToolExecutionResult,
} from "../../types";

export type CommandHistoryFilter = "all" | "success" | "error";

type ActiveCommandRun = {
  projectId: string;
  actionId: string;
  command: string;
  startedAt: string;
  timeoutMs: number;
} | null;

type CodeRunnerActivityPanelProps = {
  actions: ToolActionProposal[];
  tasks: CluexTask[];
  backendAvailable: boolean;
  activeCommandRun: ActiveCommandRun;
  commandRunStatus: RuntimeStatus;
  executionMessage: string;
  diffMessage: string;
  diffPreview: DiffPreview | null;
  diffPath: string;
  loopResponse: string;
  loopReview: AgentActionReview | null;
  latestReadResult?: ToolExecutionResult;
  latestCommandResult?: ToolExecutionResult;
  commandResults: ToolExecutionResult[];
  filteredCommandResults: ToolExecutionResult[];
  commandHistoryFilter: CommandHistoryFilter;
  onResolveAction: (action: ToolActionProposal, status: "approved" | "rejected") => void;
  onExecuteReadAction: (action: ToolActionProposal) => void;
  onExecuteCommandAction: (action: ToolActionProposal) => void;
  onExecuteTemplateBatchAction: (action: ToolActionProposal) => void;
  onPreviewWriteDiff: (action: ToolActionProposal) => void;
  onFinalConfirmWrite: (action: ToolActionProposal) => void;
  onExecuteWriteAction: (action: ToolActionProposal) => void;
  onQueueLoopProposals: () => void;
  onPrepareCorrectionPrompt: () => void;
  onCommandHistoryFilterChange: (filter: CommandHistoryFilter) => void;
};

export function CodeRunnerActivityPanel({
  actions,
  tasks,
  backendAvailable,
  activeCommandRun,
  commandRunStatus,
  executionMessage,
  diffMessage,
  diffPreview,
  diffPath,
  loopResponse,
  loopReview,
  latestReadResult,
  latestCommandResult,
  commandResults,
  filteredCommandResults,
  commandHistoryFilter,
  onResolveAction,
  onExecuteReadAction,
  onExecuteCommandAction,
  onExecuteTemplateBatchAction,
  onPreviewWriteDiff,
  onFinalConfirmWrite,
  onExecuteWriteAction,
  onQueueLoopProposals,
  onPrepareCorrectionPrompt,
  onCommandHistoryFilterChange,
}: CodeRunnerActivityPanelProps) {
  return (
    <div className="settings-panel">
      <div className="panel-title">
        <ClipboardList size={17} />
        Approval queue
      </div>
      {actions.length === 0 ? (
        <p>No tool action proposals yet.</p>
      ) : (
        <div className="tool-action-list">
          {actions.map((action) => (
            <article className={`tool-action ${action.status}`} key={action.id}>
              <div className="project-card-header">
                <span>{action.type}</span>
                <strong>{action.status}</strong>
              </div>
              <h3>{action.title}</h3>
              <p>{action.reason}</p>
              {action.taskId && (
                <div className="memory-summary compact">
                  <strong>Attached task</strong>
                  <span>{getTaskTitle(tasks, action.taskId)}</span>
                </div>
              )}
              {action.path && <code>{action.path}</code>}
              {action.command && (
                <code>
                  {action.cwd} &gt; {action.command}
                </code>
              )}
              {action.contentPreview && <pre>{action.contentPreview}</pre>}
              <PolicyDecisionSummary action={action} />
              <div className="warning-box">{action.validationMessage}</div>
              {action.status === "pending" && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    onClick={() => onResolveAction(action, "approved")}
                  >
                    <CheckCircle2 size={16} />
                    Approve
                  </button>
                  <button
                    className="compact-button"
                    type="button"
                    onClick={() => onResolveAction(action, "rejected")}
                  >
                    <Lock size={16} />
                    Reject
                  </button>
                </div>
              )}
              {canExecuteReadAction(action) && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    disabled={!backendAvailable}
                    title={
                      backendAvailable
                        ? "Read this file through the Tauri backend"
                        : "Run the Tauri desktop app to execute approved reads"
                    }
                    onClick={() => onExecuteReadAction(action)}
                  >
                    <Play size={16} />
                    Execute read
                  </button>
                </div>
              )}
              {action.type === "run_command" && (
                <div className="warning-box">{getCommandGuardMessage(action)}</div>
              )}
              {action.type === "template_batch" && (
                <div className="warning-box">
                  Template batch applies one approved project scaffold as a single staged operation.
                </div>
              )}
              {canExecuteCommand(action) && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    disabled={!backendAvailable || Boolean(activeCommandRun)}
                    title={
                      backendAvailable
                        ? "Run this command through the Tauri backend"
                        : "Run the Tauri desktop app to execute approved commands"
                    }
                    onClick={() => onExecuteCommandAction(action)}
                  >
                    <Play size={16} />
                    {activeCommandRun?.actionId === action.id ? "Running..." : "Execute command"}
                  </button>
                </div>
              )}
              {canExecuteTemplateBatch(action) && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    disabled={!backendAvailable}
                    title={
                      backendAvailable
                        ? "Apply this template batch through the Tauri backend"
                        : "Run the Tauri desktop app to execute approved template batches"
                    }
                    onClick={() => onExecuteTemplateBatchAction(action)}
                  >
                    <Play size={16} />
                    Execute template batch
                  </button>
                </div>
              )}
              {action.type === "write_file" && (
                <div className="warning-box">{getWriteGuardMessage(action)}</div>
              )}
              {canPreviewWrite(action) && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    onClick={() => onPreviewWriteDiff(action)}
                  >
                    <FileText size={16} />
                    Preview diff
                  </button>
                </div>
              )}
              {canFinalConfirmWrite(action) && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    onClick={() => onFinalConfirmWrite(action)}
                  >
                    <CheckCircle2 size={16} />
                    Record final confirmation
                  </button>
                </div>
              )}
              {action.status === "final_confirmed" && action.type === "write_file" && (
                <div className="button-row">
                  <button
                    className="compact-button"
                    type="button"
                    disabled={!backendAvailable || !canExecuteWrite(action)}
                    title={
                      backendAvailable
                        ? "Write this file through the Tauri backend"
                        : "Run the Tauri desktop app to execute approved writes"
                    }
                    onClick={() => onExecuteWriteAction(action)}
                  >
                    <Play size={16} />
                    Execute write
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {!backendAvailable && (
        <div className="health-result warning">
          Tool execution is available only inside the Tauri desktop app. Browser preview can still
          create and approve actions.
        </div>
      )}
      <div className={`health-result ${commandRunStatus.state}`}>
        {commandRunStatus.message}
      </div>
      {executionMessage && <div className="health-result checking">{executionMessage}</div>}
      {diffMessage && <div className="health-result warning">{diffMessage}</div>}
      {diffPreview && <DiffPreviewPanel diffPath={diffPath} diffPreview={diffPreview} />}
      {(loopResponse || loopReview) && (
        <LoopReviewPanel
          loopResponse={loopResponse}
          loopReview={loopReview}
          tasks={tasks}
          onPrepareCorrectionPrompt={onPrepareCorrectionPrompt}
          onQueueLoopProposals={onQueueLoopProposals}
        />
      )}
      {latestReadResult && (
        <ExecutionResultPreview result={latestReadResult} title="Latest read result" />
      )}
      {latestCommandResult && (
        <ExecutionResultPreview result={latestCommandResult} title="Latest command result" />
      )}
      {commandResults.length > 0 && (
        <CommandHistoryPanel
          commandHistoryFilter={commandHistoryFilter}
          filteredCommandResults={filteredCommandResults}
          onCommandHistoryFilterChange={onCommandHistoryFilterChange}
        />
      )}
    </div>
  );
}

function getTaskTitle(tasks: CluexTask[], taskId: string): string {
  return tasks.find((task) => task.id === taskId)?.title ?? taskId;
}

function PolicyDecisionSummary({ action }: { action: ToolActionProposal }) {
  if (!action.permissionDecision) {
    return null;
  }

  const reasons = action.permissionReasons ?? [];

  return (
    <div className={`policy-summary ${action.permissionDecision}`}>
      <div className="project-card-header">
        <span>
          <ShieldCheck size={15} />
          Policy
        </span>
        <strong>
          {action.permissionDecision} / {action.permissionRisk ?? "unknown"}
        </strong>
      </div>
      <p>
        {action.permissionCapability ?? "unknown"} via{" "}
        {action.permissionProfileId ?? "unknown profile"}
      </p>
      {action.requiredApprovalLabel && <span>{action.requiredApprovalLabel}</span>}
      {action.permissionAutoApproved && <span>Auto-approved by active access profile</span>}
      {reasons.length > 0 && <small>{reasons.join(" ")}</small>}
    </div>
  );
}

function DiffPreviewPanel({
  diffPath,
  diffPreview,
}: {
  diffPath: string;
  diffPreview: DiffPreview;
}) {
  return (
    <div className="diff-preview">
      <div className="project-card-header">
        <span>Diff preview</span>
        <strong>
          +{diffPreview.added} / -{diffPreview.removed}
        </strong>
      </div>
      {diffPath && <code>{diffPath}</code>}
      <div className="diff-lines">
        {diffPreview.lines.length === 0 ? (
          <div className="diff-line context">
            <span />
            <code>No content</code>
          </div>
        ) : (
          diffPreview.lines.map((line, index) => (
            <div className={`diff-line ${line.kind}`} key={`${line.kind}-${index}`}>
              <span>
                {line.kind === "added"
                  ? "+"
                  : line.kind === "removed"
                    ? "-"
                    : line.kind === "notice"
                      ? "!"
                      : " "}
                {line.lineNumber ? ` ${line.lineNumber}` : ""}
              </span>
              <code>{line.text || " "}</code>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function LoopReviewPanel({
  loopResponse,
  loopReview,
  tasks,
  onQueueLoopProposals,
  onPrepareCorrectionPrompt,
}: {
  loopResponse: string;
  loopReview: AgentActionReview | null;
  tasks: CluexTask[];
  onQueueLoopProposals: () => void;
  onPrepareCorrectionPrompt: () => void;
}) {
  return (
    <div className="action-review-panel">
      <div className="project-card-header">
        <span>Bounded loop review</span>
        <strong>
          {loopReview
            ? `${loopReview.proposals.length} valid / ${loopReview.invalidActions.length} invalid`
            : "waiting"}
        </strong>
      </div>
      {loopResponse && <pre>{loopResponse}</pre>}
      {loopReview && (
        <>
          <div className="tool-action-list">
            {loopReview.proposals.map((proposal) => (
              <article className={`tool-action ${proposal.status}`} key={proposal.id}>
                <div className="project-card-header">
                  <span>{proposal.type}</span>
                  <strong>{proposal.status}</strong>
                </div>
                <h3>{proposal.title}</h3>
                <p>{proposal.reason}</p>
                {proposal.taskId && (
                  <div className="memory-summary compact">
                    <strong>Attached task</strong>
                    <span>{getTaskTitle(tasks, proposal.taskId)}</span>
                  </div>
                )}
                {proposal.path && <code>{proposal.path}</code>}
                {proposal.command && (
                  <code>
                    {proposal.cwd} &gt; {proposal.command}
                  </code>
                )}
                <PolicyDecisionSummary action={proposal} />
                <div className="warning-box">{proposal.validationMessage}</div>
              </article>
            ))}
            {loopReview.invalidActions.map((invalid) => (
              <article
                className="tool-action blocked"
                key={`${invalid.index}-${invalid.reason}`}
              >
                <div className="project-card-header">
                  <span>invalid #{invalid.index + 1}</span>
                  <strong>not queued</strong>
                </div>
                <p>{invalid.reason}</p>
                <pre>{JSON.stringify(invalid.action, null, 2)}</pre>
              </article>
            ))}
          </div>
          <button
            className="compact-button"
            type="button"
            disabled={loopReview.proposals.length === 0}
            onClick={onQueueLoopProposals}
          >
            <CheckCircle2 size={16} />
            Queue loop proposals
          </button>
          <button
            className="compact-button"
            type="button"
            disabled={loopReview.invalidActions.length === 0}
            onClick={onPrepareCorrectionPrompt}
          >
            <ArrowRight size={16} />
            Prepare correction prompt
          </button>
        </>
      )}
    </div>
  );
}

function ExecutionResultPreview({
  result,
  title,
}: {
  result: ToolExecutionResult;
  title: string;
}) {
  return (
    <div className="read-result-preview compact">
      <strong>{title}</strong>
      <span>{result.path}</span>
      <pre>
        {result.status === "success" ? result.output : result.error ?? result.output}
      </pre>
    </div>
  );
}

function CommandHistoryPanel({
  commandHistoryFilter,
  filteredCommandResults,
  onCommandHistoryFilterChange,
}: {
  commandHistoryFilter: CommandHistoryFilter;
  filteredCommandResults: ToolExecutionResult[];
  onCommandHistoryFilterChange: (filter: CommandHistoryFilter) => void;
}) {
  return (
    <div className="action-review-panel">
      <div className="project-card-header">
        <span>Command history</span>
        <strong>{filteredCommandResults.length} shown</strong>
      </div>
      <label>
        Filter
        <select
          value={commandHistoryFilter}
          onChange={(event) =>
            onCommandHistoryFilterChange(event.target.value as CommandHistoryFilter)
          }
        >
          <option value="all">All command results</option>
          <option value="success">Success only</option>
          <option value="error">Errors only</option>
        </select>
      </label>
      <div className="tool-action-list">
        {filteredCommandResults.length === 0 ? (
          <p>No command results match this filter.</p>
        ) : (
          filteredCommandResults.map((result) => (
            <article className={`tool-action ${result.status}`} key={result.id}>
              <div className="project-card-header">
                <span>{new Date(result.createdAt).toLocaleString()}</span>
                <strong>{result.status}</strong>
              </div>
              <p>{result.summary}</p>
              {result.path && <code>{result.path}</code>}
              <pre>{result.output ?? result.error ?? "(empty)"}</pre>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
