import type { ProjectBrainState, ProjectRecord, ToolActionProposal } from "./types";
import { getPolicyAuditEvents } from "./policyAudit";

export type ExportArtifact = {
  id: string;
  name: string;
  kind: "markdown" | "report" | "readme" | "changelog" | "source" | "data";
  path?: string;
  selected: boolean;
  warning?: string;
};

export function createDefaultArtifacts(project: ProjectRecord): ExportArtifact[] {
  return [
    {
      id: "final-report",
      name: "final-report.md",
      kind: "report",
      selected: true,
    },
    {
      id: "readme-draft",
      name: "README.generated.md",
      kind: "readme",
      selected: true,
    },
    {
      id: "changelog",
      name: "CHANGELOG.generated.md",
      kind: "changelog",
      selected: true,
    },
    {
      id: "project-source",
      name: "Project source folder",
      kind: "source",
      path: project.rootPath,
      selected: false,
      warning: getArtifactWarning(project.rootPath),
    },
  ];
}

export function generateFinalReport(state: ProjectBrainState, project: ProjectRecord): string {
  const tasks = state.tasks.filter((task) => task.projectId === project.id);
  const events = state.activityEvents.filter((event) => event.projectId === project.id);
  const actions = state.toolActions.filter((action) => action.projectId === project.id);
  const results = state.toolResults.filter((result) => result.projectId === project.id);
  const conversations = state.conversations.filter((conversation) => conversation.projectId === project.id);
  const policyAudit = getPolicyAuditEvents(state, project.id, 10);

  const done = tasks.filter((task) => task.status === "done");
  const open = tasks.filter((task) => task.status !== "done");
  const validationResults = results.filter((result) => result.actionType === "run_command");

  return [
    `# ${project.name} Final Report`,
    "",
    "## Summary",
    "",
    project.description || "No project description provided.",
    "",
    `- Status: ${project.status}`,
    `- Root path: ${project.rootPath}`,
    `- Tasks: ${tasks.length} total, ${done.length} done, ${open.length} open`,
    `- Conversations captured: ${conversations.length}`,
    `- Tool actions proposed: ${actions.length}`,
    `- Validation results: ${validationResults.length}`,
    "",
    "## Completed Tasks",
    "",
    ...listOrEmpty(done.map((task) => `- ${task.title}`)),
    "",
    "## Open Tasks",
    "",
    ...listOrEmpty(open.map((task) => `- [${task.status}] ${task.title}`)),
    "",
    "## Task Validation Results",
    "",
    ...listOrEmpty(tasks.map((task) => formatTaskValidation(task, validationResults))),
    "",
    "## Tool Actions",
    "",
    ...listOrEmpty(actions.map(formatToolAction)),
    "",
    "## Policy Decisions",
    "",
    ...listOrEmpty(
      policyAudit.map(
        (event) =>
          `- [${event.permissionDecision}] ${event.permissionProfileId}: ${event.summary}${
            event.permissionAutoApproved ? " (auto-approved)" : ""
          }`,
      ),
    ),
    "",
    "## Validation Outputs",
    "",
    ...listOrEmpty(validationResults.slice(0, 8).map(formatValidationResult)),
    "",
    "## Recent Activity",
    "",
    ...listOrEmpty(events.slice(0, 12).map((event) => `- ${event.createdAt}: ${event.summary}`)),
    "",
    "## Risks / Limitations",
    "",
    "- Native SQLite persistence is pending Tauri backend prerequisites.",
    "- File and command execution require approval and the Tauri desktop runtime.",
    "- Local AI runtime must be started separately by the user.",
    "",
    "## Next Recommended Task",
    "",
    open[0] ? open[0].title : "Prepare native Tauri backend for SQLite and tool execution.",
  ].join("\n");
}

export function generateReadmeDraft(project: ProjectRecord): string {
  return [
    `# ${project.name}`,
    "",
    project.description || "Local-first Cluex project.",
    "",
    "## Local-First Policy",
    "",
    "- No cloud LLM calls by default.",
    "- File writes and commands require approval.",
    "- Project memory stays local.",
    "",
    "## Project Root",
    "",
    "```text",
    project.rootPath,
    "```",
  ].join("\n");
}

export function generateChangelog(state: ProjectBrainState, project: ProjectRecord): string {
  const events = state.activityEvents.filter((event) => event.projectId === project.id);

  return [
    "# Changelog",
    "",
    "## Unreleased",
    "",
    ...listOrEmpty(events.map((event) => `- ${event.createdAt}: ${event.summary}`)),
  ].join("\n");
}

export function getArtifactWarning(pathOrName?: string): string | undefined {
  if (!pathOrName) {
    return undefined;
  }

  const normalized = pathOrName.toLowerCase();
  if (/(^|[\\/])\.env(\.|$)?/.test(normalized)) {
    return "Potential secret file. Exclude by default.";
  }

  if (/\.(pem|key|p12|pfx)$/i.test(normalized)) {
    return "Potential private key/certificate. Exclude by default.";
  }

  if (/(token|secret|password|credential)/i.test(pathOrName)) {
    return "Name suggests credentials or secrets. Review before export.";
  }

  if (/\.(sqlite|sqlite3|db|dump)$/i.test(normalized)) {
    return "Database or dump file. Review before export.";
  }

  return undefined;
}

export function shouldSelectArtifact(pathOrName: string): boolean {
  return !getArtifactWarning(pathOrName);
}

export function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formatToolAction(action: ToolActionProposal): string {
  const target = action.command ? `${action.cwd} > ${action.command}` : action.path ?? "no target";
  const task = action.taskId ? ` task=${action.taskId}` : "";
  const policy = action.permissionDecision ? ` policy=${action.permissionDecision}` : "";
  return `- [${action.status}]${task}${policy} ${action.title}: ${target}`;
}

function formatTaskValidation(
  task: ProjectBrainState["tasks"][number],
  validationResults: ProjectBrainState["toolResults"],
): string {
  const taskResults = validationResults.filter((result) => result.taskId === task.id);
  const latest = taskResults[0];
  const commandList = task.validationCommands.length > 0 ? task.validationCommands.join(", ") : "none";
  const result = latest ? `${latest.status}: ${latest.summary}` : task.resultSummary || "no result";

  return `- [${task.status}] ${task.title} | validation: ${commandList} | result: ${result}`;
}

function formatValidationResult(result: ProjectBrainState["toolResults"][number]): string {
  const task = result.taskId ? ` task=${result.taskId}` : "";
  return `- [${result.status}]${task} ${result.summary}`;
}

function listOrEmpty(items: string[]): string[] {
  return items.length > 0 ? items : ["- None"];
}
