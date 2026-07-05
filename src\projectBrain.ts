import type {
  ActivityEvent,
  AgentJobRecord,
  AgentRoleId,
  AgentLoopRunRecord,
  AgentRunRecord,
  AutomationDefinitionRecord,
  AutomationDefinitionStatus,
  AutomationSchedule,
  AutomationWorkflow,
  CluexTask,
  ConversationRecord,
  FileChangeProposal,
  MessageRecord,
  ModeId,
  ModelArtifactRecord,
  ProjectBrainState,
  ProjectRecord,
  ProjectStatus,
  RunAuditEvent,
  TaskPriority,
  TaskRisk,
  TaskStatus,
  ToolActionProposal,
  ToolActionStatus,
  ToolExecutionResult,
  ValidationResultRecord,
  RoleEvaluationRecord,
} from "./types";

const STORAGE_KEY = "cluex.projectBrain.v1";

type NewProjectInput = {
  name: string;
  description: string;
  rootPath: string;
};

type NewTaskInput = {
  projectId: string;
  title: string;
  description?: string;
  mode?: ModeId;
  status?: TaskStatus;
  priority?: TaskPriority;
  risk?: TaskRisk;
  validationCommands?: string[];
};

type AddConversationInput = {
  projectId: string;
  mode: ModeId;
  userContent: string;
  assistantContent: string;
  model?: string;
};

type NewToolExecutionResultInput = Omit<ToolExecutionResult, "id" | "createdAt"> &
  Partial<Pick<ToolExecutionResult, "id" | "createdAt">>;

type NewAgentLoopRunInput = Omit<AgentLoopRunRecord, "id" | "createdAt">;

type NewAutomationDefinitionInput = {
  projectId: string;
  title: string;
  schedule: AutomationSchedule;
  workflow: AutomationWorkflow;
  nextRunLabel: string;
  requiredApprovals: string[];
  auditEvents: string[];
  status?: AutomationDefinitionStatus;
};

type NewAgentJobInput = {
  projectId: string;
  roleId: AgentRoleId;
  title: string;
  goal: string;
};

type NewRoleEvaluationInput = {
  projectId: string;
  roleId: AgentRoleId;
  score: number;
  summary: string;
  evidence?: string[];
};

export const taskStatuses: Array<{ id: TaskStatus; label: string }> = [
  { id: "backlog", label: "Backlog" },
  { id: "planning", label: "Planning" },
  { id: "in_progress", label: "In Progress" },
  { id: "testing", label: "Testing" },
  { id: "done", label: "Done" },
  { id: "blocked", label: "Blocked" },
];

export function loadProjectBrain(): ProjectBrainState {
  try {
    const raw = getLocalStorage()?.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = createSeedState();
      saveProjectBrain(seeded);
      return seeded;
    }

    return normalizeBrain(JSON.parse(raw) as ProjectBrainState);
  } catch {
    return createSeedState();
  }
}

export function saveProjectBrain(state: ProjectBrainState) {
  getLocalStorage()?.setItem(STORAGE_KEY, JSON.stringify(normalizeBrain(state)));
}

export function normalizeProjectBrainState(state: Partial<ProjectBrainState>): ProjectBrainState {
  return {
    projects: state.projects ?? [],
    conversations: state.conversations ?? [],
    messages: state.messages ?? [],
    tasks: state.tasks ?? [],
    activityEvents: state.activityEvents ?? [],
    toolActions: state.toolActions ?? [],
    toolResults: state.toolResults ?? [],
    agentLoopRuns: state.agentLoopRuns ?? [],
    agentRuns: state.agentRuns ?? [],
    runAuditEvents: state.runAuditEvents ?? [],
    fileChangeProposals: state.fileChangeProposals ?? [],
    validationResults: state.validationResults ?? [],
    modelArtifacts: state.modelArtifacts ?? [],
    automationDefinitions: state.automationDefinitions ?? [],
    agentJobs: state.agentJobs ?? [],
    roleEvaluations: state.roleEvaluations ?? [],
  };
}

export function createProject(state: ProjectBrainState, input: NewProjectInput): ProjectBrainState {
  const now = new Date().toISOString();
  const rootPath = input.rootPath.trim() || "unassigned";
  const existing = findProjectByRootPath(state, rootPath);
  if (existing) {
    return normalizeBrain({
      ...state,
      projects: state.projects.map((project) =>
        project.id === existing.id ? { ...project, updatedAt: now } : project,
      ),
      activityEvents: [
        createActivity(existing.id, "project_opened", `Opened existing project "${existing.name}".`, {
          rootPath: existing.rootPath,
        }),
        ...state.activityEvents,
      ],
    });
  }

  const project: ProjectRecord = {
    id: createId("project"),
    name: input.name.trim(),
    description: input.description.trim(),
    rootPath,
    status: "planning",
    createdAt: now,
    updatedAt: now,
  };

  if (!project.name) {
    throw new Error("Project name is required.");
  }

  validateProjectRootPath(project.rootPath);

  const next: ProjectBrainState = {
    ...state,
    projects: [project, ...state.projects],
    activityEvents: [
      createActivity(project.id, "project_created", `Created project "${project.name}".`, {
        rootPath: project.rootPath,
      }),
      ...state.activityEvents,
    ],
  };

  return normalizeBrain(next);
}

export function findProjectByRootPath(
  state: ProjectBrainState,
  rootPath: string,
): ProjectRecord | undefined {
  const normalizedRoot = normalizeRootPath(rootPath);
  return state.projects.find((project) => normalizeRootPath(project.rootPath) === normalizedRoot);
}

export function updateProjectStatus(
  state: ProjectBrainState,
  projectId: string,
  status: ProjectStatus,
): ProjectBrainState {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) {
    return state;
  }

  return normalizeBrain({
    ...state,
    projects: state.projects.map((item) =>
      item.id === projectId ? { ...item, status, updatedAt: new Date().toISOString() } : item,
    ),
    activityEvents: [
      createActivity(projectId, "project_opened", `Project status changed to ${status}.`),
      ...state.activityEvents,
    ],
  });
}

export function removeProject(state: ProjectBrainState, projectId: string): ProjectBrainState {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) {
    return state;
  }

  return normalizeBrain({
    ...state,
    projects: state.projects.filter((item) => item.id !== projectId),
    activityEvents: [
      createActivity(projectId, "project_opened", `Removed project "${project.name}" from Cluex.`),
      ...state.activityEvents,
    ],
  });
}

export function archiveProject(state: ProjectBrainState, projectId: string): ProjectBrainState {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) {
    return state;
  }
  const archivedAt = new Date().toISOString();

  return normalizeBrain({
    ...state,
    projects: state.projects.map((item) =>
      item.id === projectId ? { ...item, archivedAt, updatedAt: archivedAt } : item,
    ),
    activityEvents: [
      createActivity(projectId, "project_opened", `Archived project "${project.name}".`),
      ...state.activityEvents,
    ],
  });
}

export function restoreProject(state: ProjectBrainState, projectId: string): ProjectBrainState {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) {
    return state;
  }
  const now = new Date().toISOString();

  return normalizeBrain({
    ...state,
    projects: state.projects.map((item) => {
      if (item.id !== projectId) {
        return item;
      }
      const { archivedAt: _archivedAt, ...restored } = item;
      return { ...restored, updatedAt: now };
    }),
    activityEvents: [
      createActivity(projectId, "project_opened", `Restored project "${project.name}".`),
      ...state.activityEvents,
    ],
  });
}

export function createTask(state: ProjectBrainState, input: NewTaskInput): ProjectBrainState {
  const now = new Date().toISOString();
  const title = input.title.trim();
  if (!title) {
    throw new Error("Task title is required.");
  }

  const task: CluexTask = {
    id: createId("task"),
    projectId: input.projectId,
    title,
    description: input.description?.trim() ?? "",
    mode: input.mode ?? "build",
    status: input.status ?? "backlog",
    priority: input.priority ?? "medium",
    risk: input.risk ?? "medium",
    ownerRole: "Cluex Agent",
    validationCommands: input.validationCommands ?? [],
    resultSummary: "",
    createdAt: now,
    updatedAt: now,
  };

  return normalizeBrain({
    ...state,
    tasks: [task, ...state.tasks],
    activityEvents: [
      createActivity(task.projectId, "task_created", `Created task "${task.title}".`, {
        taskId: task.id,
      }),
      ...state.activityEvents,
    ],
  });
}

export function updateTaskStatus(
  state: ProjectBrainState,
  taskId: string,
  status: TaskStatus,
): ProjectBrainState {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) {
    return state;
  }

  return normalizeBrain({
    ...state,
    tasks: state.tasks.map((item) =>
      item.id === taskId ? { ...item, status, updatedAt: new Date().toISOString() } : item,
    ),
    activityEvents: [
      createActivity(task.projectId, "task_updated", `Moved task "${task.title}" to ${status}.`, {
        taskId,
        status,
      }),
      ...state.activityEvents,
    ],
  });
}

export function addConversationExchange(
  state: ProjectBrainState,
  input: AddConversationInput,
): ProjectBrainState {
  const now = new Date().toISOString();
  const conversation: ConversationRecord = {
    id: createId("conversation"),
    projectId: input.projectId,
    title: input.userContent.slice(0, 70) || "Untitled conversation",
    mode: input.mode,
    createdAt: now,
    updatedAt: now,
  };
  const userMessage: MessageRecord = {
    id: createId("message"),
    conversationId: conversation.id,
    role: "user",
    content: input.userContent,
    createdAt: now,
  };
  const assistantMessage: MessageRecord = {
    id: createId("message"),
    conversationId: conversation.id,
    role: "assistant",
    content: input.assistantContent,
    model: input.model,
    createdAt: now,
  };

  return normalizeBrain({
    ...state,
    conversations: [conversation, ...state.conversations],
    messages: [assistantMessage, userMessage, ...state.messages],
    activityEvents: [
      createActivity(input.projectId, "message_saved", "Saved local model conversation."),
      ...state.activityEvents,
    ],
  });
}

export function addToolActionProposal(
  state: ProjectBrainState,
  action: ToolActionProposal,
): ProjectBrainState {
  const eventType =
    action.type === "write_file"
      ? "file_change_proposed"
      : action.permissionAutoApproved
        ? "tool_action_approved"
        : action.status === "blocked"
          ? "tool_action_blocked"
          : "tool_action_requested";
  const summary = action.permissionAutoApproved
    ? `${action.title}: auto-approved by ${action.permissionProfileId}`
    : `${action.title}: ${action.validationMessage}`;

  return normalizeBrain({
    ...state,
    toolActions: [action, ...state.toolActions],
    activityEvents: [
      createActivity(action.projectId, eventType, summary, {
        actionId: action.id,
        taskId: action.taskId,
        type: action.type,
        permissionProfileId: action.permissionProfileId,
        permissionDecision: action.permissionDecision,
        permissionAutoApproved: action.permissionAutoApproved,
      }),
      ...state.activityEvents,
    ],
  });
}

export function upsertAgentRun(state: ProjectBrainState, run: AgentRunRecord): ProjectBrainState {
  return normalizeBrain({
    ...state,
    agentRuns: upsertById(state.agentRuns, run),
  });
}

export function updateAgentRunStatus(
  state: ProjectBrainState,
  runId: string,
  patch: Pick<AgentRunRecord, "status"> &
    Partial<Pick<AgentRunRecord, "summary" | "pipelineMode" | "pipelineSummary" | "completedAt" | "updatedAt">>,
): ProjectBrainState {
  const existing = state.agentRuns.find((run) => run.id === runId);
  if (!existing) {
    return state;
  }

  return upsertAgentRun(state, {
    ...existing,
    ...patch,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  });
}

export function upsertRunAuditEvent(state: ProjectBrainState, event: RunAuditEvent): ProjectBrainState {
  return normalizeBrain({
    ...state,
    runAuditEvents: upsertById(state.runAuditEvents, event),
  });
}

export function upsertFileChangeProposal(
  state: ProjectBrainState,
  change: FileChangeProposal,
): ProjectBrainState {
  return normalizeBrain({
    ...state,
    fileChangeProposals: upsertById(state.fileChangeProposals, change),
  });
}

export function upsertValidationResult(
  state: ProjectBrainState,
  result: ValidationResultRecord,
): ProjectBrainState {
  return normalizeBrain({
    ...state,
    validationResults: upsertById(state.validationResults, result),
  });
}

export function upsertModelArtifact(state: ProjectBrainState, artifact: ModelArtifactRecord): ProjectBrainState {
  return normalizeBrain({
    ...state,
    modelArtifacts: upsertById(state.modelArtifacts, artifact),
  });
}

export function resolveToolActionProposal(
  state: ProjectBrainState,
  actionId: string,
  status: Extract<ToolActionStatus, "approved" | "rejected">,
): ProjectBrainState {
  const action = state.toolActions.find((item) => item.id === actionId);
  if (!action || action.status === "blocked") {
    return state;
  }

  const nextAction: ToolActionProposal = {
    ...action,
    status,
    approvedAt:
      action.type === "run_command" && status === "approved"
        ? action.approvedAt ?? new Date().toISOString()
        : action.approvedAt,
    executionStatus:
      action.type === "run_command"
        ? status === "approved"
          ? "approved"
          : "rejected"
        : action.executionStatus,
    batchExecutionStatus:
      action.type === "template_batch"
        ? status === "approved"
          ? "approved"
          : "rejected"
        : action.batchExecutionStatus,
    resolvedAt: new Date().toISOString(),
  };
  const eventType = status === "approved" ? "tool_action_approved" : "tool_action_rejected";
  const nextFileChangeStatus = status === "approved" ? "approved" : "denied";

  return normalizeBrain({
    ...state,
    toolActions: state.toolActions.map((item) => (item.id === actionId ? nextAction : item)),
    fileChangeProposals: state.fileChangeProposals.map((item) =>
      (item.actionId ?? item.id.replace(/^file_change_/, "")) === actionId
        ? {
            ...item,
            status: nextFileChangeStatus,
          }
        : item,
    ),
    activityEvents: [
      createActivity(action.projectId, eventType, `${status}: ${action.title}`, {
        actionId: action.id,
        taskId: action.taskId,
        type: action.type,
      }),
      ...state.activityEvents,
    ],
  });
}

export function createToolExecutionResult(input: NewToolExecutionResultInput): ToolExecutionResult {
  return {
    ...input,
    id: input.id ?? createId("tool_result"),
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

export function markToolActionPreviewed(
  state: ProjectBrainState,
  actionId: string,
): ProjectBrainState {
  const action = state.toolActions.find((item) => item.id === actionId);
  if (!action || action.type !== "write_file" || action.status !== "approved") {
    return state;
  }

  const nextAction: ToolActionProposal = {
    ...action,
    status: "previewed",
    resolvedAt: new Date().toISOString(),
  };

  return normalizeBrain({
    ...state,
    toolActions: state.toolActions.map((item) => (item.id === actionId ? nextAction : item)),
    activityEvents: [
      createActivity(action.projectId, "tool_action_previewed", `previewed: ${action.title}`, {
        actionId: action.id,
        taskId: action.taskId,
        type: action.type,
      }),
      ...state.activityEvents,
    ],
  });
}

export function finalConfirmToolAction(
  state: ProjectBrainState,
  actionId: string,
): ProjectBrainState {
  const action = state.toolActions.find((item) => item.id === actionId);
  if (!action || action.type !== "write_file" || action.status !== "previewed") {
    return state;
  }

  const nextAction: ToolActionProposal = {
    ...action,
    status: "final_confirmed",
    resolvedAt: new Date().toISOString(),
  };

  return normalizeBrain({
    ...state,
    toolActions: state.toolActions.map((item) => (item.id === actionId ? nextAction : item)),
    activityEvents: [
      createActivity(
        action.projectId,
        "tool_action_final_confirmed",
        `final confirmed but not executed: ${action.title}`,
        {
          actionId: action.id,
          taskId: action.taskId,
          type: action.type,
        },
      ),
      ...state.activityEvents,
    ],
  });
}

export function recordToolExecutionResult(
  state: ProjectBrainState,
  input: NewToolExecutionResultInput,
): ProjectBrainState {
  const now = input.createdAt ?? new Date().toISOString();
  const result = createToolExecutionResult({ ...input, createdAt: now });
  const eventType =
    result.actionType === "write_file"
      ? result.status === "success"
        ? "file_change_applied"
        : "file_change_failed"
      : result.status === "success"
        ? "tool_action_executed"
        : "tool_action_failed";
  const nextTasks = result.taskId && result.actionType === "run_command"
    ? state.tasks.map((task) =>
        task.id === result.taskId
          ? {
              ...task,
              status: (result.status === "success" ? "done" : "testing") as TaskStatus,
              resultSummary: result.summary,
              updatedAt: now,
            }
          : task,
      )
    : state.tasks;
  const nextActionStatus: ToolActionStatus =
    result.status === "success" ? "executed" : "failed";

  return normalizeBrain({
    ...state,
    tasks: nextTasks,
    toolActions: state.toolActions.map((item) =>
      item.id === result.actionId
        ? {
            ...item,
            status: nextActionStatus,
            resolvedAt: result.createdAt,
          }
        : item,
    ),
    fileChangeProposals: state.fileChangeProposals.map((item) =>
      (item.actionId ?? item.id.replace(/^file_change_/, "")) === result.actionId
        ? {
            ...item,
            status: result.status === "success" ? "applied" : "failed",
            appliedAt: result.status === "success" ? result.createdAt : item.appliedAt,
            error: result.status === "error" ? result.error ?? result.summary : undefined,
          }
        : item,
    ),
    toolResults: upsertById(state.toolResults, result),
    activityEvents: [
      createActivity(result.projectId, eventType, result.summary, {
        actionId: result.actionId,
        taskId: result.taskId,
        actionType: result.actionType,
        path: result.path,
        sizeBytes: result.sizeBytes,
        error: result.error,
      }),
      ...state.activityEvents,
    ],
  });
}

export function recordAgentLoopRun(
  state: ProjectBrainState,
  input: NewAgentLoopRunInput,
): ProjectBrainState {
  const run: AgentLoopRunRecord = {
    ...input,
    id: createId("agent_loop"),
    createdAt: new Date().toISOString(),
  };

  return normalizeBrain({
    ...state,
    agentLoopRuns: [run, ...state.agentLoopRuns],
    activityEvents: [
      createActivity(
        run.projectId,
        "agent_loop_run",
        `Agent loop reviewed ${run.validActionCount} valid and ${run.invalidActionCount} invalid actions.`,
        {
          runId: run.id,
          proposalIds: run.proposalIds,
          invalidReasons: run.invalidReasons,
        },
      ),
      ...state.activityEvents,
    ],
  });
}

export function createAutomationDefinition(
  state: ProjectBrainState,
  input: NewAutomationDefinitionInput,
): ProjectBrainState {
  const now = new Date().toISOString();
  const title = input.title.trim();
  if (!title) {
    throw new Error("Automation title is required.");
  }

  const definition: AutomationDefinitionRecord = {
    id: createId("automation"),
    projectId: input.projectId,
    title,
    schedule: input.schedule,
    workflow: input.workflow,
    status: input.status ?? "approval_required",
    executionEnabled: false,
    nextRunLabel: input.nextRunLabel,
    requiredApprovals: input.requiredApprovals,
    auditEvents: input.auditEvents,
    createdAt: now,
    updatedAt: now,
  };

  return normalizeBrain({
    ...state,
    automationDefinitions: [definition, ...state.automationDefinitions],
    activityEvents: [
      createActivity(input.projectId, "automation_definition_created", `Saved automation "${title}".`, {
        automationId: definition.id,
        schedule: definition.schedule,
        workflow: definition.workflow,
        status: definition.status,
      }),
      ...state.activityEvents,
    ],
  });
}

export function enqueueAgentJob(state: ProjectBrainState, input: NewAgentJobInput): ProjectBrainState {
  const now = new Date().toISOString();
  const title = input.title.trim();
  if (!title) {
    throw new Error("Agent job title is required.");
  }

  const job: AgentJobRecord = {
    id: createId("agent_job"),
    projectId: input.projectId,
    roleId: input.roleId,
    title,
    goal: input.goal.trim(),
    status: "queued",
    createdAt: now,
    updatedAt: now,
  };

  return normalizeBrain({
    ...state,
    agentJobs: [job, ...state.agentJobs],
    activityEvents: [
      createActivity(input.projectId, "agent_job_queued", `Queued ${job.roleId} job "${title}".`, {
        jobId: job.id,
        roleId: job.roleId,
      }),
      ...state.activityEvents,
    ],
  });
}

export function cancelAgentJob(
  state: ProjectBrainState,
  jobId: string,
  reason = "Cancelled before execution.",
): ProjectBrainState {
  const job = state.agentJobs.find((item) => item.id === jobId);
  if (!job || job.status !== "queued") {
    return state;
  }

  const now = new Date().toISOString();
  const nextJob: AgentJobRecord = {
    ...job,
    status: "cancelled",
    cancellationReason: reason,
    updatedAt: now,
  };

  return normalizeBrain({
    ...state,
    agentJobs: state.agentJobs.map((item) => (item.id === jobId ? nextJob : item)),
    activityEvents: [
      createActivity(job.projectId, "agent_job_cancelled", `Cancelled ${job.roleId} job "${job.title}".`, {
        jobId,
        roleId: job.roleId,
        reason,
      }),
      ...state.activityEvents,
    ],
  });
}

export function recordRoleEvaluation(
  state: ProjectBrainState,
  input: NewRoleEvaluationInput,
): ProjectBrainState {
  const score = Math.max(0, Math.min(100, Math.round(input.score)));
  const evaluation: RoleEvaluationRecord = {
    id: createId("role_eval"),
    projectId: input.projectId,
    roleId: input.roleId,
    score,
    summary: input.summary.trim() || "No summary provided.",
    evidence: input.evidence ?? [],
    createdAt: new Date().toISOString(),
  };

  return normalizeBrain({
    ...state,
    roleEvaluations: [evaluation, ...state.roleEvaluations],
    activityEvents: [
      createActivity(input.projectId, "role_evaluation_recorded", `Recorded ${input.roleId} score ${score}.`, {
        evaluationId: evaluation.id,
        roleId: input.roleId,
        score,
      }),
      ...state.activityEvents,
    ],
  });
}

export function createTasksFromPlanText(
  state: ProjectBrainState,
  projectId: string,
  planText: string,
): ProjectBrainState {
  const tasks = extractPlanTasks(planText);
  if (tasks.length === 0) {
    throw new Error("No tasks array found. Expected JSON with a top-level tasks field.");
  }

  let next = state;
  for (const task of tasks) {
    next = createTask(next, {
      projectId,
      title: task.title,
      description: task.description,
      mode: task.mode,
      priority: task.priority,
      risk: task.risk,
      validationCommands: task.validation,
    });
  }

  return normalizeBrain({
    ...next,
    activityEvents: [
      createActivity(projectId, "plan_created", `Created ${tasks.length} tasks from plan output.`),
      ...next.activityEvents,
    ],
  });
}

export function validateProjectRootPath(rootPath: string) {
  const trimmed = rootPath.trim();
  if (!trimmed) {
    throw new Error("Project root path is required.");
  }

  if (trimmed.includes("..")) {
    throw new Error("Project root path cannot contain parent directory traversal.");
  }

  if (/[\0<>:"|?*]/.test(trimmed.replace(/^[A-Za-z]:/, ""))) {
    throw new Error("Project root path contains unsupported characters.");
  }
}

function extractPlanTasks(planText: string): Array<{
  title: string;
  description: string;
  mode: ModeId;
  priority: TaskPriority;
  risk: TaskRisk;
  validation: string[];
}> {
  const start = planText.indexOf("{");
  const end = planText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }

  try {
    const parsed = JSON.parse(planText.slice(start, end + 1)) as {
      tasks?: Array<{
        title?: string;
        description?: string;
        mode?: ModeId;
        priority?: TaskPriority;
        risk?: TaskRisk;
        validation?: string[];
      }>;
    };

    return (parsed.tasks ?? [])
      .filter((task) => typeof task.title === "string" && task.title.trim().length > 0)
      .map((task) => ({
        title: task.title ?? "",
        description: task.description ?? "",
        mode: task.mode ?? "build",
        priority: task.priority ?? "medium",
        risk: task.risk ?? "medium",
        validation: Array.isArray(task.validation) ? task.validation : [],
      }));
  } catch {
    return [];
  }
}

function normalizeBrain(state: ProjectBrainState): ProjectBrainState {
  return normalizeProjectBrainState(state);
}

function normalizeRootPath(rootPath: string): string {
  return rootPath.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

function createSeedState(): ProjectBrainState {
  const now = new Date().toISOString();
  const projectId = createId("project");
  const seedProject: ProjectRecord = {
    id: projectId,
    name: "Cluex MVP",
    description: "Local-first AI workspace foundation project.",
    rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    status: "planning",
    createdAt: now,
    updatedAt: now,
  };

  return {
    projects: [seedProject],
    conversations: [],
    messages: [],
    tasks: [
      seedTask(projectId, "Desktop shell", "Create the first Cluex UI shell.", "done"),
      seedTask(projectId, "Local endpoint adapter", "Connect to local AI runtime.", "done"),
      seedTask(projectId, "Project Brain", "Persist projects, tasks, and activity.", "in_progress"),
      seedTask(projectId, "File permission layer", "Read/write files after approval.", "backlog"),
    ],
    activityEvents: [
      createActivity(projectId, "project_created", "Seeded Cluex MVP project."),
      createActivity(projectId, "task_created", "Seeded MVP task board."),
    ],
    toolActions: [],
    toolResults: [],
    agentLoopRuns: [],
    agentRuns: [],
    runAuditEvents: [],
    fileChangeProposals: [],
    validationResults: [],
    modelArtifacts: [],
    automationDefinitions: [],
    agentJobs: [],
    roleEvaluations: [],
  };
}

function seedTask(
  projectId: string,
  title: string,
  description: string,
  status: TaskStatus,
): CluexTask {
  const now = new Date().toISOString();
  return {
    id: createId("task"),
    projectId,
    title,
    description,
    mode: "build",
    status,
    priority: status === "done" ? "medium" : "high",
    risk: "medium",
    ownerRole: "Cluex Agent",
    validationCommands: ["npm run build"],
    resultSummary: "",
    createdAt: now,
    updatedAt: now,
  };
}

function createActivity(
  projectId: string,
  eventType: ActivityEvent["eventType"],
  summary: string,
  payload?: Record<string, unknown>,
): ActivityEvent {
  const taskId = typeof payload?.taskId === "string" ? payload.taskId : undefined;

  return {
    id: createId("event"),
    projectId,
    taskId,
    eventType,
    summary,
    payload,
    createdAt: new Date().toISOString(),
  };
}

function createId(prefix: string): string {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((current) => current.id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [item, ...items];
}

function getLocalStorage(): Storage | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.localStorage;
}
