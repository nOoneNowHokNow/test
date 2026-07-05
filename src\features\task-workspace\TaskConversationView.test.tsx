import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MessageRecord } from "../../types";
import type { ToolActionProposal } from "../../types";
import { createCurrentTaskRun } from "./taskRunState";
import { TaskConversationView } from "./TaskConversationView";

const pendingWrite: ToolActionProposal = {
  id: "tool_1",
  projectId: "project_1",
  type: "write_file",
  title: "Write index.html",
  path: "C:/project/index.html",
  contentPreview: "<!doctype html><html></html>",
  reason: "Create the requested single-file game.",
  status: "pending",
  validationMessage: "Ready",
  permissionRisk: "medium",
  createdAt: "2026-06-16T00:00:00.000Z",
};

describe("TaskConversationView", () => {
  const historyMessages: MessageRecord[] = [
    {
      id: "message_1",
      conversationId: "conversation_1",
      role: "user",
      content: "What does this project do?",
      createdAt: "2026-06-16T00:00:00.000Z",
    },
    {
      id: "message_2",
      conversationId: "conversation_1",
      role: "assistant",
      content: "It is a local-first AI workspace.",
      createdAt: "2026-06-16T00:00:01.000Z",
    },
  ];

  it("renders user prompt, progress, and approval card in the primary thread", () => {
    const run = {
      ...createCurrentTaskRun({
        accessProfileId: "ask_for_approval",
        id: "run_1",
        instruction: "create index.html",
        intent: "code",
        mode: "default",
        projectId: "project_1",
      }),
      actionIds: [pendingWrite.id],
      status: "waiting_for_approval" as const,
    };
    const html = renderToStaticMarkup(
      <TaskConversationView
        actions={[pendingWrite]}
        error=""
        historyMessages={historyMessages}
        isStreaming={false}
        response="1 action queued for approval."
        run={run}
        onApproveAction={() => undefined}
        onDenyAction={() => undefined}
        onRetryTask={() => undefined}
        onStartNewTask={() => undefined}
        onViewDiagnostics={() => undefined}
        waitingNotice=""
      />,
    );

    expect(html).toContain("create index.html");
    expect(html).toContain("Current task activity");
    expect(html).toContain("Approval needed");
    expect(html).toContain("index.html");
    expect(html).toContain("What does this project do?");
  });

  it("hides raw JSON from the default assistant surface", () => {
    const run = createCurrentTaskRun({
      accessProfileId: "ask_for_approval",
      id: "run_2",
      instruction: "create index.html",
      intent: "code",
      mode: "default",
      projectId: "project_1",
    });
    const html = renderToStaticMarkup(
      <TaskConversationView
        actions={[]}
        error=""
        historyMessages={[]}
        isStreaming={false}
        response='{"summary":"x","actions":[{"type":"write_file"}]}'
        run={run}
        onApproveAction={() => undefined}
        onDenyAction={() => undefined}
        onRetryTask={() => undefined}
        onStartNewTask={() => undefined}
        onViewDiagnostics={() => undefined}
        waitingNotice=""
      />,
    );

    expect(html).toContain("Structured task output was saved for this run.");
    expect(html).not.toContain('"actions"');
  });
});
