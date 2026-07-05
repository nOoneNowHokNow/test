import { AlertTriangle, Bot, CircleDot, RotateCcw, UserRound } from "lucide-react";
import type { MessageRecord, ToolActionProposal, ToolExecutionResult } from "../../types";
import { TaskApprovalCard } from "./TaskApprovalCard";
import {
  createConversationActivityItems,
  type ConversationActivityItem,
  type CurrentTaskRun,
} from "./taskRunState";

type TaskConversationViewProps = {
  actions: ToolActionProposal[];
  error: string;
  historyMessages: MessageRecord[];
  isStreaming: boolean;
  latestOutput?: ToolExecutionResult;
  onApproveAction: (action: ToolActionProposal) => void;
  onDenyAction: (action: ToolActionProposal) => void;
  onRetryTask: () => void;
  onStartNewTask: () => void;
  onViewDiagnostics: () => void;
  response: string;
  run: CurrentTaskRun;
  waitingNotice: string;
};

export function TaskConversationView({
  actions,
  error,
  historyMessages,
  isStreaming,
  latestOutput,
  onApproveAction,
  onDenyAction,
  onRetryTask,
  onStartNewTask,
  onViewDiagnostics,
  response,
  run,
  waitingNotice,
}: TaskConversationViewProps) {
  const pendingActions = actions.filter((action) => action.status === "pending");
  const activityItems = createConversationActivityItems({
    actions,
    commandResults: latestOutput && latestOutput.actionType === "run_command" ? [latestOutput] : [],
    hasError: Boolean(error),
    run,
  });
  const history = dedupeHistory(historyMessages, run, response);
  const historyHasCurrentPrompt = history.some(
    (message) => message.role === "user" && message.content.trim() === run.instruction.trim(),
  );
  const showCurrentRunMessages = !historyHasCurrentPrompt || run.status === "waiting_for_approval" || isStreaming || Boolean(error);
  const activeAssistantText = formatAssistantSurfaceText({
    error,
    isStreaming,
    response,
    run,
  });

  return (
    <section className="task-conversation" aria-label="Current task run">
      {history.map((message) => (
        <ChatMessage key={message.id} message={message} />
      ))}

      {showCurrentRunMessages ? (
        <>
          <article className="chat-message user-message current-run-message">
            <div className="chat-avatar">
              <UserRound size={16} />
            </div>
            <div className="chat-copy">
              <span>You</span>
              <p>{run.instruction}</p>
            </div>
          </article>

          <article className="chat-message assistant-message current-run-message">
            <div className="chat-avatar">
              <Bot size={16} />
            </div>
            <div className="chat-copy">
              <span>Cluex</span>
              {error ? (
                <RunErrorCard
                  error={error}
                  onRetryTask={onRetryTask}
                  onViewDiagnostics={onViewDiagnostics}
                />
              ) : (
                <MarkdownMessage content={activeAssistantText} />
              )}
            </div>
          </article>
        </>
      ) : null}

      <section className="activity-card" aria-label="Run activity">
        <div className="activity-card-header">
          <span>Current task activity</span>
          <strong>{formatElapsed(run.startedAt)}</strong>
        </div>
        <div className="activity-list">
          {(run.status === "done" || run.status === "failed" ? compressTerminalActivity(activityItems) : activityItems).map(
            (item) => (
              <article className={`activity-item ${item.status}`} key={item.id}>
                <CircleDot size={14} />
                <div>
                  <strong>{item.label}</strong>
                  <p>{item.detail}</p>
                </div>
              </article>
            ),
          )}
        </div>
        {waitingNotice ? <div className="health-result warning">{waitingNotice}</div> : null}
      </section>

      {pendingActions.length > 0 ? (
        <div className="current-approval-list">
          <span>Approval</span>
          {pendingActions.map((action) => (
            <TaskApprovalCard
              action={action}
              key={action.id}
              onApprove={onApproveAction}
              onDeny={onDenyAction}
            />
          ))}
        </div>
      ) : null}

      {latestOutput ? (
        <div className="run-result-summary">
          <span>Result</span>
          <p>{latestOutput.summary}</p>
        </div>
      ) : null}

      <div className="conversation-actions">
        <button className="compact-button" type="button" onClick={onStartNewTask}>
          <RotateCcw size={16} />
          Start new task
        </button>
      </div>
    </section>
  );
}

function ChatMessage({ message }: { message: MessageRecord }) {
  const isUser = message.role === "user";
  const name = isUser ? "You" : message.role === "assistant" ? "Cluex" : "System";
  const content =
    message.role === "assistant" ? sanitizePersistedAssistantMessage(message.content) : message.content;

  return (
    <article className={`chat-message ${isUser ? "user-message" : "assistant-message"} history-message`}>
      <div className="chat-avatar">
        {isUser ? <UserRound size={16} /> : <Bot size={16} />}
      </div>
      <div className="chat-copy">
        <span>{name}</span>
        {message.role === "assistant" ? <MarkdownMessage content={content} /> : <p>{content}</p>}
      </div>
    </article>
  );
}

function RunErrorCard({
  error,
  onRetryTask,
  onViewDiagnostics,
}: {
  error: string;
  onRetryTask: () => void;
  onViewDiagnostics: () => void;
}) {
  return (
    <div className="run-error-card" role="alert">
      <div className="run-error-header">
        <AlertTriangle size={16} />
        <strong>Could not prepare a safe file change.</strong>
      </div>
      <p>
        Cluex received a response from the model, but it was not structured well enough to apply safely.
        No files were changed.
      </p>
      <p className="run-error-detail">{error}</p>
      <div className="button-row">
        <button className="compact-button" type="button" onClick={onRetryTask}>
          Try again
        </button>
        <button className="compact-button" type="button" onClick={onViewDiagnostics}>
          View diagnostics
        </button>
      </div>
    </div>
  );
}

function MarkdownMessage({ content }: { content: string }) {
  const blocks = parseMarkdownBlocks(content);
  return (
    <div className="markdown-message">
      {blocks.map((block, index) => {
        if (block.type === "code") {
          return (
            <pre key={`code:${index}`}>
              <code>{block.content}</code>
            </pre>
          );
        }

        if (block.type === "heading") {
          if (block.level === 1) return <h3 key={`heading:${index}`}>{block.content}</h3>;
          if (block.level === 2) return <h4 key={`heading:${index}`}>{block.content}</h4>;
          return <h5 key={`heading:${index}`}>{block.content}</h5>;
        }

        if (block.type === "list") {
          return (
            <ul key={`list:${index}`}>
              {block.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          );
        }

        return <p key={`paragraph:${index}`}>{block.content}</p>;
      })}
    </div>
  );
}

type MarkdownBlock =
  | { type: "paragraph"; content: string }
  | { type: "heading"; content: string; level: number }
  | { type: "list"; items: string[] }
  | { type: "code"; content: string };

function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [{ type: "paragraph", content: "" }];
  }

  const parts = normalized.split(/```[\w-]*\n?|```/);
  const blocks: MarkdownBlock[] = [];
  const codeMatches = normalized.match(/```[\w-]*\n?[\s\S]*?```/g) ?? [];

  parts.forEach((part, index) => {
    const text = part.trim();
    if (text) {
      blocks.push(...parseTextBlocks(text));
    }
    const codeBlock = codeMatches[index];
    if (codeBlock) {
      blocks.push({
        type: "code",
        content: codeBlock.replace(/```[\w-]*\n?/, "").replace(/```$/, "").trim(),
      });
    }
  });

  return blocks;
}

function parseTextBlocks(content: string): MarkdownBlock[] {
  return content
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      if (/^#{1,3}\s/.test(block)) {
        const [, hashes, text] = block.match(/^(#{1,3})\s+([\s\S]+)$/) ?? [];
        return {
          type: "heading" as const,
          level: hashes?.length ?? 3,
          content: text ?? block,
        };
      }

      const listItems = block
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => /^[-*]\s+/.test(line))
        .map((line) => line.replace(/^[-*]\s+/, ""));
      if (listItems.length > 0 && listItems.length === block.split("\n").filter(Boolean).length) {
        return { type: "list" as const, items: listItems };
      }

      return {
        type: "paragraph" as const,
        content: block,
      };
    });
}

function sanitizePersistedAssistantMessage(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) {
    return "No assistant text was saved for this run.";
  }
  if (/^\{[\s\S]*"actions"\s*:/m.test(trimmed) || /^\[[\s\S]*\]$/.test(trimmed)) {
    return "Structured task output was saved for this run. Open diagnostics to inspect the raw model response.";
  }
  return trimmed;
}

function formatAssistantSurfaceText(input: {
  error: string;
  isStreaming: boolean;
  response: string;
  run: CurrentTaskRun;
}): string {
  if (input.error) {
    return "";
  }
  if (input.response.trim()) {
    return sanitizePersistedAssistantMessage(input.response);
  }
  if (input.isStreaming) {
    return "Working locally. Cluex will show concise progress here as soon as the model responds.";
  }
  return input.run.summary || "Cluex is preparing the next safe step.";
}

function compressTerminalActivity(items: ConversationActivityItem[]): ConversationActivityItem[] {
  return items.filter((item) => item.status === "running" || item.status === "failed" || item.id === "completed" || item.id === "failed").length > 0
    ? items.filter((item) => item.status === "running" || item.status === "failed" || item.id === "completed" || item.id === "failed")
    : items.slice(-3);
}

function dedupeHistory(messages: MessageRecord[], run: CurrentTaskRun, response: string): MessageRecord[] {
  if (messages.length < 2) {
    return messages;
  }

  const latestUserIndex = [...messages]
    .reverse()
    .findIndex((message) => message.role === "user" && message.content.trim() === run.instruction.trim());
  if (latestUserIndex === -1) {
    return messages;
  }
  const userIndex = messages.length - 1 - latestUserIndex;
  const latestUser = messages[userIndex];
  const latestAssistant = messages[userIndex + 1];
  if (
    latestUser?.role === "user" &&
    latestAssistant?.role === "assistant" &&
    latestUser.content.trim() === run.instruction.trim() &&
    sanitizePersistedAssistantMessage(latestAssistant.content).trim() === sanitizePersistedAssistantMessage(response).trim()
  ) {
    return [...messages.slice(0, userIndex), ...messages.slice(userIndex + 2)];
  }

  return messages;
}

function formatElapsed(startedAt: string): string {
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) {
    return "";
  }
  const seconds = Math.max(0, Math.round((Date.now() - started) / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${remainder}s`;
}
