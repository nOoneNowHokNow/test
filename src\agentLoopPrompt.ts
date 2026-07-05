import type { CluexTask, ProjectRecord, ToolExecutionResult } from "./types";

export type BoundedAgentPromptInput = {
  project: ProjectRecord;
  goal: string;
  contextPath?: string;
  contextText?: string;
  task?: CluexTask;
  latestValidationResult?: ToolExecutionResult;
};

export type AgentCorrectionPromptInput = {
  previousResponse: string;
  invalidReasons: string[];
  task?: CluexTask;
  latestValidationResult?: ToolExecutionResult;
};

export function buildBoundedAgentPrompt(input: BoundedAgentPromptInput): string {
  const contextText = input.contextText?.trim() || "No file context provided.";
  const contextPath = input.contextPath?.trim() || "manual context";

  return [
    `Project: ${input.project.name}`,
    `Project root: ${input.project.rootPath}`,
    `Goal: ${input.goal.trim()}`,
    `Attached task: ${formatTaskLine(input.task)}`,
    `Context source: ${contextPath}`,
    "",
    "Relevant context:",
    "```text",
    truncateContext(contextText),
    "```",
    "",
    "Latest validation result:",
    "```text",
    formatValidationResult(input.latestValidationResult),
    "```",
    "",
    "Return exactly one JSON object with this shape:",
    "{",
    '  "summary": "short plan summary",',
    '  "requires_approval": true,',
    '  "actions": [',
    '    { "taskId": "attached task id when relevant", "type": "read_file", "path": "absolute path inside project", "reason": "why" },',
    '    { "taskId": "attached task id when relevant", "type": "write_file", "path": "absolute path inside project", "contentPreview": "new file text", "reason": "why" },',
    '    { "taskId": "attached task id when relevant", "type": "run_command", "cwd": "absolute cwd inside project", "command": "safe validation command", "reason": "why" }',
    "  ]",
    "}",
    "",
    "Rules:",
    "- Do not claim any action has already been executed.",
    "- Prefer read_file before write_file when more context is needed.",
    "- Propose the smallest safe next step.",
    "- If an attached task is provided, include its taskId in every action relevant to that task.",
    "- If validation failed, propose either a focused read_file to inspect likely cause or a small write_file fix plus validation command.",
    "- Do not propose destructive commands.",
    "- Do not propose paths outside the project root.",
  ].join("\n");
}

export function buildAgentCorrectionPrompt(input: AgentCorrectionPromptInput): string {
  return [
    "The previous local model response could not be fully converted into safe Cluex actions.",
    "",
    "Invalid reasons:",
    ...input.invalidReasons.map((reason) => `- ${reason}`),
    "",
    "Previous response:",
    "```text",
    input.previousResponse.trim() || "[empty response]",
    "```",
    "",
    "Attached task:",
    formatTaskLine(input.task),
    "",
    "Latest validation result:",
    "```text",
    formatValidationResult(input.latestValidationResult),
    "```",
    "",
    "Return a corrected JSON object only. Use this shape:",
    "{",
    '  "summary": "short correction summary",',
    '  "requires_approval": true,',
    '  "actions": []',
    "}",
    "",
    "Do not include markdown. Do not claim anything has been executed.",
  ].join("\n");
}

function formatTaskLine(task?: CluexTask): string {
  if (!task) {
    return "none";
  }

  return `${task.id} | ${task.title} | status=${task.status} | risk=${task.risk} | result=${task.resultSummary || "none"}`;
}

function formatValidationResult(result?: ToolExecutionResult): string {
  if (!result) {
    return "No validation result provided.";
  }

  return truncateContext(
    [
      `status: ${result.status}`,
      `summary: ${result.summary}`,
      result.path ? `path: ${result.path}` : "",
      result.output ? `output:\n${result.output}` : "",
      result.error ? `error:\n${result.error}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

function truncateContext(text: string): string {
  const maxChars = 12000;
  if (text.length <= maxChars) {
    return text;
  }

  return `${text.slice(0, maxChars)}\n\n[Context truncated by Cluex for local model budget.]`;
}
