import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppShell } from "./AppShell";

const runtimeStatus = { state: "ready" as const, message: "Ready" };

describe("AppShell", () => {
  it("uses the command-surface shell for the conversation-first task page", () => {
    const html = renderToStaticMarkup(
      <AppShell
        activePage="command"
        activeProjectId="project_1"
        projects={[
          {
            id: "project_1",
            name: "Smoke project",
            description: "",
            rootPath: "C:/project",
            status: "planning",
            createdAt: "2026-06-22T00:00:00.000Z",
            updatedAt: "2026-06-22T00:00:00.000Z",
          },
        ]}
        runtimeStatus={runtimeStatus}
        storageModeLabel="localStorage"
        storageModeStatus={runtimeStatus}
        onSelectPage={() => undefined}
        onSelectProject={() => undefined}
      >
        <section>Command content</section>
      </AppShell>,
    );

    expect(html).toContain('class="main-surface command-surface"');
  });

  it("keeps non-command pages on the normal shell", () => {
    const html = renderToStaticMarkup(
      <AppShell
        activePage="projects"
        activeProjectId="project_1"
        projects={[]}
        runtimeStatus={runtimeStatus}
        storageModeLabel="localStorage"
        storageModeStatus={runtimeStatus}
        onSelectPage={() => undefined}
        onSelectProject={() => undefined}
      >
        <section>Projects content</section>
      </AppShell>,
    );

    expect(html).toContain('class="main-surface"');
    expect(html).not.toContain('class="main-surface command-surface"');
  });
});
