import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_SETTINGS } from "../../localAi";
import { AdvancedTaskDetails } from "./AdvancedTaskDetails";
import { shouldSubmitComposerOnKeyDown, TaskComposer } from "./TaskComposer";

describe("task composer layout", () => {
  it("keeps the composer available as the primary task input", () => {
    const html = renderToStaticMarkup(
      <TaskComposer
        activeMode="default"
        activeModeDescription="Default"
        activeProject={{
          id: "project_1",
          name: "Smoke project",
          description: "",
          rootPath: "C:/project",
          status: "planning",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:00.000Z",
        }}
        command="create index.html"
        canSubmit
        externalEndpointBlocked={false}
        isStreaming={true}
        roleRoutingSummary="Default route"
        runStatusLabel="Run in progress"
        runtimeStatus={{ state: "checking", message: "Running through Tauri proxy" }}
        settings={DEFAULT_MODEL_SETTINGS}
        onAccessProfileChange={() => undefined}
        onCommandChange={() => undefined}
        onSelectMode={() => undefined}
        onSubmit={() => undefined}
      />,
    );

    expect(html).toContain("task-composer-card");
    expect(html).toContain("aria-label=\"Stop\"");
    expect(html).toContain("Run in progress");
    expect(html).toContain("Running through Tauri proxy");
  });

  it("does not render blocked project status as archived", () => {
    const html = renderToStaticMarkup(
      <TaskComposer
        activeMode="default"
        activeModeDescription="Default"
        activeProject={{
          id: "project_blocked",
          name: "Blocked project",
          description: "",
          rootPath: "C:/blocked",
          status: "blocked",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:00.000Z",
        }}
        command=""
        canSubmit
        externalEndpointBlocked={false}
        isStreaming={false}
        roleRoutingSummary="Default route"
        runtimeStatus={{ state: "idle", message: "Ready" }}
        settings={DEFAULT_MODEL_SETTINGS}
        onAccessProfileChange={() => undefined}
        onCommandChange={() => undefined}
        onSelectMode={() => undefined}
        onSubmit={() => undefined}
      />,
    );

    expect(html).toContain("Blocked project");
    expect(html).not.toContain("(archived)");
  });

  it("renders archived only when archivedAt exists", () => {
    const html = renderToStaticMarkup(
      <TaskComposer
        activeMode="default"
        activeModeDescription="Default"
        activeProject={{
          id: "project_archived",
          name: "Archived project",
          description: "",
          rootPath: "C:/archived",
          status: "planning",
          archivedAt: "2026-06-16T00:00:00.000Z",
          createdAt: "2026-06-16T00:00:00.000Z",
          updatedAt: "2026-06-16T00:00:00.000Z",
        }}
        command=""
        canSubmit
        externalEndpointBlocked={false}
        isStreaming={false}
        roleRoutingSummary="Default route"
        runtimeStatus={{ state: "idle", message: "Ready" }}
        settings={DEFAULT_MODEL_SETTINGS}
        onAccessProfileChange={() => undefined}
        onCommandChange={() => undefined}
        onSelectMode={() => undefined}
        onSubmit={() => undefined}
      />,
    );

    expect(html).toContain("Archived project");
    expect(html).not.toContain("(archived)");
  });

  it("keeps advanced task details collapsed by default", () => {
    const html = renderToStaticMarkup(
      <AdvancedTaskDetails
        actionReview={null}
        manualPlanMessage=""
        manualToolMessage=""
        rawModelOutput="raw"
        settings={DEFAULT_MODEL_SETTINGS}
        onCreateTasksFromJson={() => undefined}
        onQueueReviewedActions={() => undefined}
        onReviewToolActions={() => undefined}
      />,
    );

    expect(html).toContain("<details");
    expect(html).toContain("Advanced task details");
    expect(html).not.toContain("<details open");
  });

  it("sends on Enter and preserves Shift+Enter for new lines", () => {
    expect(shouldSubmitComposerOnKeyDown("Enter", false)).toBe(true);
    expect(shouldSubmitComposerOnKeyDown("Enter", true)).toBe(false);
    expect(shouldSubmitComposerOnKeyDown("a", false)).toBe(false);
  });
});
