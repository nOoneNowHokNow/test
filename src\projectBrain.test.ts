import { describe, expect, it } from "vitest";
import {
  addConversationExchange,
  addToolActionProposal,
  archiveProject,
  cancelAgentJob,
  createAutomationDefinition,
  createProject,
  createTask,
  createTasksFromPlanText,
  enqueueAgentJob,
  findProjectByRootPath,
  finalConfirmToolAction,
  markToolActionPreviewed,
  normalizeProjectBrainState,
  recordAgentLoopRun,
  recordRoleEvaluation,
  recordToolExecutionResult,
  restoreProject,
  resolveToolActionProposal,
  updateTaskStatus,
  validateProjectRootPath,
} from "./projectBrain";
import {
  createToolActionsFromAgentOutput,
  parseAgentActionEnvelope,
  reviewAgentActionOutput,
} from "./agentLoop";
import {
  createDefaultArtifacts,
  generateFinalReport,
  getArtifactWarning,
  shouldSelectArtifact,
} from "./outputCenter";
import { createLocalDocumentReport, summarizeLocalDocument } from "./localDocuments";
import { createAutomationPlan, createAutomationReport } from "./automation";
import {
  buildRoleSystemPrompt,
  formatAgentRoutingSummary,
  selectAgentRoleForMode,
} from "./agentRoles";
import { filterFileEntries, formatFileSize, prepareFileEntries } from "./fileCenter";
import { createFileChangeDiffPreview, createLineDiffPreview } from "./tools/diffPreview";
import {
  classifyFileChangeRisk,
  createRunAuditEvent,
  shouldAutoApplyFileChange,
} from "./fileChanges";
import {
  createToolActionProposal,
  getToolActionPermissionRequest,
  validateCommandAction,
  validateFileAction,
} from "./toolPermissions";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_COMMAND_TIMEOUT_MS,
  MIN_COMMAND_TIMEOUT_MS,
  canExecuteCommand,
  clampCommandTimeoutMs,
  getCommandCancellationReadiness,
  getCommandGuardMessage,
  getCommandTimeoutMessage,
  validationCommandPresets,
} from "./commandGuards";
import {
  canExecuteWrite,
  canFinalConfirmWrite,
  canPreviewWrite,
  getWriteGuardMessage,
} from "./writeGuards";
import {
  applyModelProfilePreset,
  applyRuntimePreset,
  modelProfilePresets,
  runtimePresets,
} from "./localAiProfiles";
import {
  diagnoseLocalAiError,
  getRuntimeStartupCommand,
  getRuntimeTroubleshooting,
} from "./localAiDiagnostics";
import {
  getReleaseReadinessSummary,
  releaseKnownLimitations,
  releaseReadinessChecklist,
  releaseValidationMatrix,
} from "./releaseReadiness";
import { buildAgentCorrectionPrompt, buildBoundedAgentPrompt } from "./agentLoopPrompt";
import {
  DEFAULT_MODEL_SETTINGS,
  getLocalAiRequestEndpoint,
  isLocalEndpoint,
  loadModelSettings,
  normalizeAccessProfileId,
  normalizeSettings,
  saveModelSettings,
  shouldUpgradeLegacyDefaultSettings,
} from "./localAi";
import { canExecuteReadAction } from "./tauriBackend";
import { getPolicyAuditEvents } from "./policyAudit";
import {
  classifyCommandPermission,
  getDefaultAccessProfileId,
  getPermissionDecision,
} from "./tools/accessPolicy";
import type { ProjectBrainState } from "./types";

function emptyBrain(): ProjectBrainState {
  return {
    projects: [],
    conversations: [],
    messages: [],
    tasks: [],
    activityEvents: [],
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

describe("project brain", () => {
  it("normalizes storage snapshots that predate newer Project Brain tables", () => {
    const legacySnapshot = {
      projects: [],
      conversations: [],
      messages: [],
      tasks: [],
      activityEvents: [],
      toolActions: [],
      toolResults: [],
      agentLoopRuns: [],
      agentRuns: [],
      runAuditEvents: [],
      fileChangeProposals: [],
      validationResults: [],
      modelArtifacts: [],
    };

    const normalized = normalizeProjectBrainState(legacySnapshot);

    expect(normalized.automationDefinitions).toEqual([]);
    expect(normalized.agentJobs).toEqual([]);
    expect(normalized.roleEvaluations).toEqual([]);
  });

  it("rejects parent directory traversal in project paths", () => {
    expect(() => validateProjectRootPath("..\\outside")).toThrow(/parent directory/i);
  });

  it("creates a project and records activity", () => {
    const next = createProject(emptyBrain(), {
      name: "Inventory MVP",
      description: "Small stock app",
      rootPath: "C:\\Users\\ADMIN\\Documents\\inventory",
    });

    expect(next.projects).toHaveLength(1);
    expect(next.projects[0].name).toBe("Inventory MVP");
    expect(next.activityEvents[0].eventType).toBe("project_created");
  });

  it("does not create duplicate projects for the same normalized root path", () => {
    const first = createProject(emptyBrain(), {
      name: "Smoke",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex-approval-smoke-clean\\",
    });
    const second = createProject(first, {
      name: "Smoke Duplicate",
      description: "",
      rootPath: "C:/Users/ADMIN/Documents/cluex-approval-smoke-clean",
    });

    expect(second.projects).toHaveLength(1);
    expect(findProjectByRootPath(second, "C:/Users/ADMIN/Documents/cluex-approval-smoke-clean")?.id).toBe(
      first.projects[0].id,
    );
  });

  it("creates new projects without archivedAt", () => {
    const next = createProject(emptyBrain(), {
      name: "Writable",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\writable",
    });

    expect(next.projects[0].archivedAt).toBeUndefined();
  });

  it("uses archivedAt instead of blocked status for archive and restore", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Blocked but not archived",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\blocked",
    });
    const project = { ...withProject.projects[0], status: "blocked" as const };
    const blockedState = { ...withProject, projects: [project] };

    expect(blockedState.projects[0].archivedAt).toBeUndefined();

    const archived = archiveProject(blockedState, project.id);
    expect(archived.projects[0].status).toBe("blocked");
    expect(archived.projects[0].archivedAt).toBeTruthy();
    expect(validateFileAction(archived.projects[0], `${project.rootPath}\\alpha-check.txt`)).toMatch(/archived/i);

    const restored = restoreProject(archived, project.id);
    expect(restored.projects[0].status).toBe("blocked");
    expect(restored.projects[0].archivedAt).toBeUndefined();
  });

  it("creates and moves a task", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const projectId = withProject.projects[0].id;
    const withTask = createTask(withProject, {
      projectId,
      title: "Add local model adapter",
    });
    const taskId = withTask.tasks[0].id;
    const moved = updateTaskStatus(withTask, taskId, "testing");

    expect(moved.tasks[0].status).toBe("testing");
    expect(moved.activityEvents[0].eventType).toBe("task_updated");
  });

  it("creates tasks from a structured plan JSON object", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const projectId = withProject.projects[0].id;
    const plan = JSON.stringify({
      tasks: [
        {
          title: "Create project table",
          description: "Persist project metadata",
          mode: "build",
          priority: "high",
          risk: "medium",
          validation: ["npm test"],
        },
      ],
    });

    const next = createTasksFromPlanText(withProject, projectId, plan);

    expect(next.tasks).toHaveLength(1);
    expect(next.tasks[0].title).toBe("Create project table");
    expect(next.tasks[0].validationCommands).toEqual(["npm test"]);
  });

  it("adds one activity event when saving a conversation exchange without duplicating history", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const previousEvent = withProject.activityEvents[0];
    const next = addConversationExchange(withProject, {
      projectId: project.id,
      mode: "plan",
      userContent: "Create a plan",
      assistantContent: "Plan ready",
      model: "qwen2.5-coder:3b",
    });

    expect(next.activityEvents).toHaveLength(withProject.activityEvents.length + 1);
    expect(next.activityEvents[0]).toMatchObject({
      eventType: "message_saved",
      summary: "Saved local model conversation.",
    });
    expect(next.activityEvents.filter((event) => event.id === previousEvent.id)).toHaveLength(1);
    expect(next.conversations).toHaveLength(1);
    expect(next.messages).toHaveLength(2);
    expect(next.messages.map((message) => message.role)).toEqual(["assistant", "user"]);
    expect(next.messages[0].content).toBe("Plan ready");
    expect(next.messages[1].content).toBe("Create a plan");
  });

  it("blocks dangerous commands", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    expect(validateCommandAction(project, project.rootPath, "git reset --hard")).toMatch(
      /Blocked/,
    );
    expect(
      validateCommandAction(project, `${project.rootPath}\\node_modules`, "npm run build"),
    ).toMatch(/protected/);
  });

  it("blocks file actions outside the project root", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    expect(validateFileAction(project, "C:\\Users\\ADMIN\\Documents\\other\\README.md")).toMatch(
      /outside/,
    );
  });

  it("rejects unresolved relative file action paths with an internal diagnostic", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    expect(validateFileAction(project, "alpha-check.txt")).toMatch(/Unresolved relative file action path/);
  });

  it("accepts resolved absolute file paths inside the project root", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    expect(validateFileAction(project, "C:\\Users\\ADMIN\\Documents\\cluex\\alpha-check.txt")).toMatch(/Ready/);
  });

  it("normalizes deterministic relative write proposals before file validation", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Smoke",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex-approval-smoke-clean",
    });
    const project = withProject.projects[0];
    const action = createToolActionProposal({
      project,
      type: "write_file",
      title: "Write alpha-check.txt",
      path: "alpha-check.txt",
      contentPreview: "Cluex approval test.",
      reason: "Deterministic explicit file creation request.",
      accessProfileId: "full_access",
    });

    expect(action.path).toBe("C:\\Users\\ADMIN\\Documents\\cluex-approval-smoke-clean\\alpha-check.txt");
    expect(action.rawPath).toBe("alpha-check.txt");
    expect(action.displayPath).toBe("alpha-check.txt");
    expect(action.projectRoot).toBe(project.rootPath);
    expect(action.validationMessage).toMatch(/Ready/);
    expect(action.status).toBe("approved");
  });

  it("rejects command actions without an explicit cwd", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    expect(validateCommandAction(project, undefined, "npm test")).toMatch(/cwd is required/);
  });

  it("records approved command actions and enables guarded command execution", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const action = createToolActionProposal({
      project,
      type: "run_command",
      title: "Build frontend",
      cwd: project.rootPath,
      command: "npm run build",
      reason: "Validate frontend",
      accessProfileId: "ask_for_approval",
    });
    const queued = addToolActionProposal(withProject, action);
    const approved = resolveToolActionProposal(queued, action.id, "approved");

    expect(queued.toolActions[0].status).toBe("pending");
    expect(canExecuteCommand(queued.toolActions[0])).toBe(false);
    expect(approved.toolActions[0].status).toBe("approved");
    expect(canExecuteCommand(approved.toolActions[0])).toBe(true);
    expect(getCommandGuardMessage(approved.toolActions[0])).toMatch(/Tauri desktop app/i);
    expect(approved.activityEvents[0].eventType).toBe("tool_action_approved");
  });

  it("attaches validation command results to tasks", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const withTask = createTask(withProject, {
      projectId: project.id,
      title: "Validate frontend",
      status: "testing",
      validationCommands: ["npm test"],
    });
    const task = withTask.tasks[0];
    const action = createToolActionProposal({
      project,
      taskId: task.id,
      type: "run_command",
      title: "Run tests",
      cwd: project.rootPath,
      command: "npm test",
      reason: "Validate task",
    });
    const queued = addToolActionProposal(withTask, action);
    const approved = resolveToolActionProposal(queued, action.id, "approved");
    const executed = recordToolExecutionResult(approved, {
      projectId: project.id,
      taskId: task.id,
      actionId: action.id,
      actionType: "run_command",
      status: "success",
      summary: "Command succeeded: npm test",
      output: "passed",
      path: project.rootPath,
    });

    expect(executed.toolResults[0].taskId).toBe(task.id);
    expect(executed.tasks.find((item) => item.id === task.id)).toMatchObject({
      status: "done",
      resultSummary: "Command succeeded: npm test",
    });
    expect(executed.activityEvents[0].taskId).toBe(task.id);
    expect(executed.activityEvents[0].payload).toMatchObject({ taskId: task.id });
  });

  it("keeps failed validation tasks in testing with failure summary", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const withTask = createTask(withProject, {
      projectId: project.id,
      title: "Fix tests",
      status: "testing",
    });
    const task = withTask.tasks[0];
    const failed = recordToolExecutionResult(withTask, {
      projectId: project.id,
      taskId: task.id,
      actionId: "tool_failed",
      actionType: "run_command",
      status: "error",
      summary: "Command failed: npm test",
      error: "failed",
    });

    expect(failed.tasks.find((item) => item.id === task.id)).toMatchObject({
      status: "testing",
      resultSummary: "Command failed: npm test",
    });
  });

  it("clamps command timeout settings to safe bounds", () => {
    expect(clampCommandTimeoutMs(10)).toBe(MIN_COMMAND_TIMEOUT_MS);
    expect(clampCommandTimeoutMs(Number.NaN)).toBe(DEFAULT_COMMAND_TIMEOUT_MS);
    expect(clampCommandTimeoutMs(999_999)).toBe(MAX_COMMAND_TIMEOUT_MS);
    expect(getCommandTimeoutMessage(10)).toMatch(/clamped/i);
  });

  it("keeps validation command presets bounded and approvable", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    expect(validationCommandPresets.length).toBeGreaterThan(0);
    for (const preset of validationCommandPresets) {
      expect(clampCommandTimeoutMs(preset.timeoutMs)).toBe(preset.timeoutMs);
      expect(validateCommandAction(project, project.rootPath, preset.command)).toMatch(/Ready/);
      expect(preset.command).not.toMatch(/reset --hard|clean -|push --force|rm -rf|del \/s \/q/i);
    }
  });

  it("uses approve-for-me as the default access profile without defaulting to full access", () => {
    expect(getDefaultAccessProfileId()).toBe("approve_for_me");
    expect(DEFAULT_MODEL_SETTINGS.accessProfileId).toBe("approve_for_me");
    expect(getDefaultAccessProfileId()).not.toBe("full_access");

    expect(
      getPermissionDecision("approve_for_me", { capability: "safe_ui" }).decision,
    ).toBe("allow");
    expect(
      getPermissionDecision("approve_for_me", { capability: "read_project_file" }).decision,
    ).toBe("allow");
    expect(
      getPermissionDecision("approve_for_me", { capability: "run_validation_command" })
        .decision,
    ).toBe("allow");
    expect(
      getPermissionDecision("approve_for_me", { capability: "write_outside_project" })
        .decision,
    ).toBe("ask");
  });

  it("normalizes and preserves saved access profiles without downgrading Ask mode", () => {
    expect(normalizeAccessProfileId("ask_for_approval")).toBe("ask_for_approval");
    expect(normalizeAccessProfileId("approve_for_me")).toBe("approve_for_me");
    expect(normalizeAccessProfileId("full_access")).toBe("full_access");
    expect(normalizeAccessProfileId("unknown" as never)).toBe("approve_for_me");

    expect(normalizeSettings({ ...DEFAULT_MODEL_SETTINGS }).accessProfileId).toBe("approve_for_me");
    expect(
      normalizeSettings({ ...DEFAULT_MODEL_SETTINGS, accessProfileId: "ask_for_approval" })
        .accessProfileId,
    ).toBe("ask_for_approval");
    expect(normalizeSettings({ ...DEFAULT_MODEL_SETTINGS, accessProfileId: "full_access" }).accessProfileId).toBe(
      "full_access",
    );
    expect(normalizeSettings({ ...DEFAULT_MODEL_SETTINGS, accessProfileId: "invalid" as never }).accessProfileId).toBe(
      "approve_for_me",
    );
  });

  it("saves and reloads Ask access mode when localStorage is available", () => {
    if (typeof window === "undefined" || !window.localStorage) {
      return;
    }

    window.localStorage.clear();
    saveModelSettings({ ...DEFAULT_MODEL_SETTINGS, accessProfileId: "ask_for_approval" });
    expect(loadModelSettings().accessProfileId).toBe("ask_for_approval");
    window.localStorage.clear();
  });

  it("allows only low-risk local conveniences in approve-for-me mode", () => {
    expect(
      getPermissionDecision("approve_for_me", { capability: "read_project_file" }).decision,
    ).toBe("allow");
    expect(
      getPermissionDecision("approve_for_me", { capability: "run_validation_command" })
        .decision,
    ).toBe("allow");
    expect(getPermissionDecision("approve_for_me", { capability: "git_read" }).decision).toBe(
      "allow",
    );

    const writeWithoutPreview = getPermissionDecision("approve_for_me", {
      capability: "write_project_file",
      risk: "low",
    });
    expect(writeWithoutPreview.decision).toBe("ask");

    const writeWithPreview = getPermissionDecision("approve_for_me", {
      capability: "write_project_file",
      risk: "low",
      hasDiffPreview: true,
      finalConfirmation: true,
    });
    expect(writeWithPreview.decision).toBe("allow");

    expect(getPermissionDecision("approve_for_me", { capability: "use_network" }).decision).toBe(
      "ask",
    );
    expect(getPermissionDecision("approve_for_me", { capability: "git_write" }).decision).toBe(
      "ask",
    );
    expect(
      getPermissionDecision("approve_for_me", { capability: "database_migration" }).decision,
    ).toBe("ask");
  });

  it("auto-approves only allowlisted safe commands in approve-for-me mode", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    for (const command of ["npm test", "npm run build", "cargo check", "git diff"]) {
      const action = createToolActionProposal({
        project,
        type: "run_command",
        title: command,
        cwd: project.rootPath,
        command,
        reason: "Validation",
      });
      expect(action.status).toBe("approved");
      expect(action.permissionAutoApproved).toBe(true);
    }

    for (const command of [
      "npm install",
      "curl https://example.com",
      "wget https://example.com",
      "git push origin main",
    ]) {
      const action = createToolActionProposal({
        project,
        type: "run_command",
        title: command,
        cwd: project.rootPath,
        command,
        reason: "Risky command",
      });
      expect(action.status).not.toBe("approved");
      expect(action.permissionAutoApproved).toBe(false);
    }

    for (const command of ["git reset --hard HEAD", "git clean -fd"]) {
      const action = createToolActionProposal({
        project,
        type: "run_command",
        title: command,
        cwd: project.rootPath,
        command,
        reason: "Destructive command",
      });
      expect(action.status).toBe("blocked");
    }
  });

  it("keeps full-access mode logged and approval-gated for irreversible actions", () => {
    expect(getPermissionDecision("full_access", { capability: "read_project_file" }).decision).toBe(
      "allow",
    );
    expect(getPermissionDecision("full_access", { capability: "run_arbitrary_command" }).decision)
      .toBe("block");
    expect(getPermissionDecision("full_access", { capability: "deploy" }).decision).toBe("ask");
    expect(getPermissionDecision("full_access", { capability: "git_write" }).decision).toBe(
      "ask",
    );
    expect(
      getPermissionDecision("full_access", {
        capability: "delete_project_file",
        risk: "critical",
        irreversible: true,
      }).decision,
    ).toBe("ask");
  });

  it("classifies commands into permission capabilities before execution", () => {
    expect(classifyCommandPermission("npm test")).toMatchObject({
      capability: "run_validation_command",
      risk: "low",
    });
    expect(classifyCommandPermission("git status")).toMatchObject({
      capability: "git_read",
      risk: "low",
    });
    expect(classifyCommandPermission("npm install")).toMatchObject({
      capability: "package_install",
      risk: "high",
    });
    expect(classifyCommandPermission("curl https://example.com")).toMatchObject({
      capability: "use_network",
      risk: "high",
    });
    expect(classifyCommandPermission("git push --force origin main")).toMatchObject({
      capability: "git_write",
      risk: "critical",
      irreversible: true,
    });
    expect(classifyCommandPermission("npm run deploy")).toMatchObject({
      capability: "deploy",
      risk: "critical",
    });
  });

  it("attaches access policy metadata to tool proposals", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    const validationCommand = createToolActionProposal({
      project,
      type: "run_command",
      title: "Run tests",
      cwd: project.rootPath,
      command: "npm test",
      reason: "Validate tests",
      accessProfileId: "approve_for_me",
    });

    expect(validationCommand.permissionProfileId).toBe("approve_for_me");
    expect(validationCommand.permissionCapability).toBe("run_validation_command");
    expect(validationCommand.permissionDecision).toBe("allow");
    expect(validationCommand.permissionRisk).toBe("low");
    expect(validationCommand.status).toBe("approved");
    expect(validationCommand.permissionAutoApproved).toBe(true);
    expect(validationCommand.resolvedAt).toBe(validationCommand.createdAt);

    const deployCommand = createToolActionProposal({
      project,
      type: "run_command",
      title: "Deploy",
      cwd: project.rootPath,
      command: "npm run deploy",
      reason: "Deploy app",
      accessProfileId: "full_access",
    });

    expect(deployCommand.permissionDecision).toBe("ask");
    expect(deployCommand.requiredApprovalLabel).toMatch(/deploy/i);

    const fullAccessCommand = createToolActionProposal({
      project,
      type: "run_command",
      title: "List files",
      cwd: project.rootPath,
      command: "dir",
      reason: "Inspect project directory",
      accessProfileId: "full_access",
    });

    expect(fullAccessCommand.permissionDecision).toBe("block");
    expect(fullAccessCommand.status).toBe("blocked");
    expect(fullAccessCommand.permissionAutoApproved).toBe(false);

    const outsideWriteRequest = getToolActionPermissionRequest(
      project,
      {
        type: "write_file",
        path: "C:\\Users\\ADMIN\\Documents\\other\\README.md",
      },
      validateFileAction(project, "C:\\Users\\ADMIN\\Documents\\other\\README.md"),
    );

    expect(outsideWriteRequest.capability).toBe("write_outside_project");
  });

  it("records auto-approved low-risk proposals in the activity log", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const action = createToolActionProposal({
      project,
      type: "read_file",
      title: "Read README",
      path: `${project.rootPath}\\README.md`,
      reason: "Inspect docs",
      accessProfileId: "approve_for_me",
    });

    const queued = addToolActionProposal(withProject, action);

    expect(queued.toolActions[0].status).toBe("approved");
    expect(queued.toolActions[0].permissionAutoApproved).toBe(true);
    expect(queued.activityEvents[0].eventType).toBe("tool_action_approved");
    expect(queued.activityEvents[0].summary).toMatch(/auto-approved/i);
    expect(queued.activityEvents[0].payload).toMatchObject({
      permissionProfileId: "approve_for_me",
      permissionDecision: "allow",
      permissionAutoApproved: true,
    });

    const audit = getPolicyAuditEvents(queued, project.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      permissionProfileId: "approve_for_me",
      permissionDecision: "allow",
      permissionAutoApproved: true,
    });
  });

  it("prevents execution guards from bypassing blocked policy metadata", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];

    const command = createToolActionProposal({
      project,
      type: "run_command",
      title: "Force push",
      cwd: project.rootPath,
      command: "git push --force origin main",
      reason: "Dangerous git write",
      accessProfileId: "ask_for_approval",
    });
    expect(canExecuteCommand({ ...command, status: "approved" })).toBe(false);
    expect(getCommandGuardMessage({ ...command, status: "approved" })).toMatch(/blocked/i);

    const read = createToolActionProposal({
      project,
      type: "read_file",
      title: "Read outside project",
      path: "C:\\Users\\ADMIN\\Documents\\other\\secret.txt",
      reason: "Outside read",
      accessProfileId: "ask_for_approval",
    });
    expect(canExecuteReadAction({ ...read, status: "approved" })).toBe(false);

    const write = createToolActionProposal({
      project,
      type: "write_file",
      title: "Write outside project",
      path: "C:\\Users\\ADMIN\\Documents\\other\\README.md",
      contentPreview: "unsafe",
      reason: "Outside write",
      accessProfileId: "ask_for_approval",
    });
    expect(canPreviewWrite({ ...write, status: "approved" })).toBe(false);
    expect(canFinalConfirmWrite({ ...write, status: "previewed" })).toBe(false);
    expect(canExecuteWrite({ ...write, status: "final_confirmed" })).toBe(false);
    expect(getWriteGuardMessage({ ...write, status: "final_confirmed" })).toMatch(/blocked/i);
  });

  it("documents command cancellation as unavailable until native process handles exist", () => {
    const readiness = getCommandCancellationReadiness();

    expect(readiness.cancellable).toBe(false);
    expect(readiness.title).toMatch(/planned/i);
    expect(readiness.detail).toMatch(/synchronously/i);
    expect(readiness.nextStep).toMatch(/native command registry/i);
    expect(readiness.nextStep).toMatch(/process-tree cleanup/i);
  });

  it("keeps release readiness explicit and free of hidden blocked states", () => {
    const summary = getReleaseReadinessSummary();

    expect(releaseReadinessChecklist.length).toBeGreaterThan(0);
    expect(releaseValidationMatrix.length).toBeGreaterThan(0);
    expect(releaseKnownLimitations.length).toBeGreaterThan(0);
    expect(summary.total).toBe(releaseReadinessChecklist.length);
    expect(summary.blocked).toBe(0);
    expect(summary.releasable).toBe(true);
    expect(releaseValidationMatrix.some((row) => row.feature === "Command cancellation")).toBe(
      true,
    );
    expect(
      releaseKnownLimitations.some((item) => item.area === "Command cancellation"),
    ).toBe(true);
  });

  it("records read-file execution results separately from approval records", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const action = createToolActionProposal({
      project,
      type: "read_file",
      title: "Read README",
      path: `${project.rootPath}\\README.md`,
      reason: "Inspect project documentation",
    });
    const queued = addToolActionProposal(withProject, action);
    const approved = resolveToolActionProposal(queued, action.id, "approved");
    const executed = recordToolExecutionResult(approved, {
      projectId: project.id,
      actionId: action.id,
      actionType: "read_file",
      status: "success",
      summary: "Read file: README.md",
      output: "# Cluex",
      path: `${project.rootPath}\\README.md`,
      sizeBytes: 7,
    });

    expect(executed.toolActions[0].status).toBe("executed");
    expect(executed.toolResults[0].output).toBe("# Cluex");
    expect(executed.activityEvents[0].eventType).toBe("tool_action_executed");
  });

  it("prepares project file entries for a low-cost file center list", () => {
    const entries = prepareFileEntries(
      [
        {
          path: "C:\\Users\\ADMIN\\Documents\\cluex\\src\\App.tsx",
          isDir: false,
          sizeBytes: 2048,
        },
        {
          path: "C:\\Users\\ADMIN\\Documents\\cluex\\src",
          isDir: true,
          sizeBytes: 0,
        },
      ],
      "C:\\Users\\ADMIN\\Documents\\cluex",
    );

    expect(entries[0].isDir).toBe(true);
    expect(entries[0].relativePath).toBe("src");
    expect(entries[1].name).toBe("App.tsx");
    expect(formatFileSize(entries[1].sizeBytes, entries[1].isDir)).toBe("2.0 KB");
    expect(filterFileEntries(entries, "app")).toHaveLength(1);
  });

  it("creates a simple line diff preview without writing files", () => {
    const diff = createLineDiffPreview("one\ntwo\nthree", "one\nTWO\nthree\nfour");

    expect(diff.unchanged).toBe(false);
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
    expect(diff.lines.map((line) => line.kind)).toEqual([
      "context",
      "removed",
      "added",
      "context",
      "added",
    ]);
  });

  it("creates file-change diffs for create, modify, delete, and truncation", () => {
    const created = createFileChangeDiffPreview({
      kind: "create",
      afterContent: "one\ntwo",
    });
    expect(created.added).toBe(2);
    expect(created.removed).toBe(0);

    const modified = createFileChangeDiffPreview({
      kind: "modify",
      beforeContent: "one\ntwo",
      afterContent: "one\nTWO",
    });
    expect(modified.added).toBe(1);
    expect(modified.removed).toBe(1);

    const deleted = createFileChangeDiffPreview({
      kind: "delete",
      beforeContent: "one\ntwo",
    });
    expect(deleted.added).toBe(0);
    expect(deleted.removed).toBe(2);

    const large = createFileChangeDiffPreview({
      kind: "create",
      afterContent: Array.from({ length: 20 }, (_, index) => `line ${index}`).join("\n"),
      maxLines: 4,
    });
    expect(large.truncated).toBe(true);
    expect(large.lines[large.lines.length - 1]?.kind).toBe("notice");
  });

  it("classifies file change risk and auto-apply policy conservatively", () => {
    expect(classifyFileChangeRisk({ kind: "create", relativePath: "src/App.tsx", fileCount: 1 }))
      .toBe("low");
    expect(
      shouldAutoApplyFileChange({
        accessProfileId: "approve_for_me",
        fileCount: 1,
        kind: "create",
        relativePath: "src/App.tsx",
        risk: "low",
      }),
    ).toBe(true);

    for (const relativePath of ["package.json", "src/auth/login.ts", "src/database/schema.ts"]) {
      const risk = classifyFileChangeRisk({ kind: "modify", relativePath, fileCount: 1 });
      expect(risk).toBe("high");
      expect(
        shouldAutoApplyFileChange({
          accessProfileId: "approve_for_me",
          fileCount: 1,
          kind: "modify",
          relativePath,
          risk,
        }),
      ).toBe(false);
    }

    const deleteRisk = classifyFileChangeRisk({ kind: "delete", relativePath: "src/App.tsx", fileCount: 1 });
    expect(deleteRisk).toBe("critical");
    expect(
      shouldAutoApplyFileChange({
        accessProfileId: "full_access",
        fileCount: 1,
        kind: "delete",
        relativePath: "src/App.tsx",
        risk: deleteRisk,
      }),
    ).toBe(false);
  });

  it("creates run audit events for file proposal and apply phases", () => {
    const proposed = createRunAuditEvent({
      runId: "run_1",
      projectId: "project_1",
      type: "file_change_proposed",
      message: "modify proposed for src/App.tsx",
      metadata: { relativePath: "src/App.tsx" },
    });
    const applied = createRunAuditEvent({
      runId: "run_1",
      projectId: "project_1",
      type: "file_change_applied",
      message: "applied src/App.tsx",
    });

    expect(proposed.type).toBe("file_change_proposed");
    expect(proposed.metadata?.relativePath).toBe("src/App.tsx");
    expect(applied.type).toBe("file_change_applied");
  });

  it("requires write preview and final confirmation before write execution", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const action = createToolActionProposal({
      project,
      type: "write_file",
      title: "Update README",
      path: `${project.rootPath}\\README.md`,
      contentPreview: "# Cluex\nUpdated",
      reason: "Preview a documentation update",
    });
    const queued = addToolActionProposal(withProject, action);
    const approved = resolveToolActionProposal(queued, action.id, "approved");

    expect(canPreviewWrite(approved.toolActions[0])).toBe(true);
    expect(canFinalConfirmWrite(approved.toolActions[0])).toBe(false);

    const previewed = markToolActionPreviewed(approved, action.id);
    expect(previewed.toolActions[0].status).toBe("previewed");
    expect(previewed.activityEvents[0].eventType).toBe("tool_action_previewed");
    expect(canFinalConfirmWrite(previewed.toolActions[0])).toBe(true);

    const finalConfirmed = finalConfirmToolAction(previewed, action.id);
    expect(finalConfirmed.toolActions[0].status).toBe("final_confirmed");
    expect(finalConfirmed.activityEvents[0].eventType).toBe("tool_action_final_confirmed");
    expect(canExecuteWrite(finalConfirmed.toolActions[0])).toBe(true);
    expect(getWriteGuardMessage(finalConfirmed.toolActions[0])).toMatch(/available/i);
  });

  it("keeps local AI runtime and model presets local-only", () => {
    expect(DEFAULT_MODEL_SETTINGS.runtime).toBe("ollama");
    expect(DEFAULT_MODEL_SETTINGS.endpointUrl).toBe("http://127.0.0.1:11434");
    expect(DEFAULT_MODEL_SETTINGS.modelName).toBe("qwen2.5-coder:3b");

    for (const preset of runtimePresets) {
      const settings = applyRuntimePreset(DEFAULT_MODEL_SETTINGS, preset);

      expect(isLocalEndpoint(settings.endpointUrl)).toBe(true);
      expect(settings.allowExternalEndpoint).toBe(false);
      expect(settings.runtime).toBe(preset.id);
    }

    for (const preset of modelProfilePresets) {
      const settings = applyModelProfilePreset(DEFAULT_MODEL_SETTINGS, preset);

      expect(settings.allowExternalEndpoint).toBe(false);
      expect(settings.modelName).toBe(preset.modelName);
      expect(settings.contextSize).toBeGreaterThanOrEqual(1024);
    }
  });

  it("upgrades the old unreachable default local model settings", () => {
    expect(
      shouldUpgradeLegacyDefaultSettings({
        ...DEFAULT_MODEL_SETTINGS,
        runtime: "openai-compatible",
        endpointUrl: "http://127.0.0.1:8080/v1/chat/completions",
        modelName: "qwen3-4b-q4",
      }),
    ).toBe(true);

    expect(
      shouldUpgradeLegacyDefaultSettings({
        ...DEFAULT_MODEL_SETTINGS,
        runtime: "openai-compatible",
        endpointUrl: "http://127.0.0.1:1234/v1/chat/completions",
        modelName: "custom-local-model",
      }),
    ).toBe(false);
  });

  it("routes Ollama through the browser dev proxy when Cluex runs on Vite", () => {
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: {
          hostname: "127.0.0.1",
          port: "5174",
        },
      },
    });

    const settings = {
      ...DEFAULT_MODEL_SETTINGS,
      runtime: "ollama" as const,
      endpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      modelName: "qwen2.5-coder:3b",
    };

    expect(getLocalAiRequestEndpoint(settings)).toBe("/local-ai/ollama/v1/chat/completions");
    expect(isLocalEndpoint("/local-ai/ollama/v1/chat/completions")).toBe(true);

    expect(
      getLocalAiRequestEndpoint({
        ...settings,
        runtime: "openai-compatible",
      }),
    ).toBe("/local-ai/ollama/v1/chat/completions");

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("maps local AI connection failures to actionable diagnostics", () => {
    const ollamaSettings = {
      ...DEFAULT_MODEL_SETTINGS,
      runtime: "ollama" as const,
      endpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      modelName: "qwen2.5-coder:3b",
    };

    expect(diagnoseLocalAiError(new Error("Failed to fetch"), ollamaSettings).title).toMatch(
      /not reachable/i,
    );
    expect(diagnoseLocalAiError(new Error("Endpoint returned HTTP 404"), ollamaSettings).title).toMatch(
      /endpoint/i,
    );
    expect(diagnoseLocalAiError(new Error("Endpoint returned HTTP 400"), ollamaSettings).title).toMatch(
      /rejected/i,
    );
    expect(getRuntimeTroubleshooting("ollama")).toMatch(/Ollama/i);
    expect(getRuntimeStartupCommand("ollama", "qwen2.5-coder:3b")).toBe(
      "ollama run qwen2.5-coder:3b",
    );
  });

  it("keeps external AI diagnostics privacy-first", () => {
    const externalSettings = {
      ...DEFAULT_MODEL_SETTINGS,
      endpointUrl: "https://api.example.com/v1/chat/completions",
      allowExternalEndpoint: false,
    };
    const diagnostic = diagnoseLocalAiError(new Error("External endpoints are blocked"), externalSettings);

    expect(diagnostic.title).toMatch(/blocked/i);
    expect(diagnostic.nextStep).toMatch(/local/i);
  });

  it("warns before exporting secrets or database dumps", () => {
    expect(getArtifactWarning("C:\\project\\.env")).toMatch(/secret/i);
    expect(getArtifactWarning("data.sqlite")).toMatch(/database/i);
    expect(shouldSelectArtifact("README.md")).toBe(true);
    expect(shouldSelectArtifact("production-token.txt")).toBe(false);
  });

  it("creates default artifacts and a final report from project state", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "Local AI workspace",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const withTask = createTask(withProject, {
      projectId: project.id,
      title: "Validate output report",
      status: "testing",
      validationCommands: ["npm test"],
    });
    const task = withTask.tasks[0];
    const action = createToolActionProposal({
      project,
      taskId: task.id,
      type: "run_command",
      title: "Run tests",
      cwd: project.rootPath,
      command: "npm test",
      reason: "Validate output report",
      accessProfileId: "approve_for_me",
    });
    const queued = addToolActionProposal(withTask, action);
    const withResult = recordToolExecutionResult(queued, {
      projectId: project.id,
      taskId: task.id,
      actionId: action.id,
      actionType: "run_command",
      status: "success",
      summary: "Command succeeded: npm test",
      output: "passed",
      path: project.rootPath,
    });
    const artifacts = createDefaultArtifacts(project);
    const report = generateFinalReport(withResult, project);

    expect(artifacts.map((artifact) => artifact.name)).toContain("final-report.md");
    expect(artifacts.find((artifact) => artifact.id === "project-source")?.selected).toBe(false);
    expect(report).toContain("# Cluex Final Report");
    expect(report).toContain("Local AI workspace");
    expect(report).toContain("## Task Validation Results");
    expect(report).toContain("Validate output report");
    expect(report).toContain("Command succeeded: npm test");
    expect(report).toContain("## Policy Decisions");
    expect(report).toContain("auto-approved");
    expect(report).toContain("## Validation Outputs");
  });

  it("parses fenced agent JSON action output", () => {
    const parsed = parseAgentActionEnvelope(`
      Here is the plan:
      \`\`\`json
      {
        "summary": "Validate app",
        "actions": [
          {
            "type": "run_command",
            "cwd": "C:\\\\Users\\\\ADMIN\\\\Documents\\\\cluex",
            "command": "npm test",
            "reason": "Run tests"
          }
        ],
        "requires_approval": true
      }
      \`\`\`
    `);

    expect(parsed.actions?.[0]?.type).toBe("run_command");
  });

  it("converts agent actions into permission-validated tool proposals", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const proposals = createToolActionsFromAgentOutput(
      project,
      JSON.stringify({
        actions: [
          {
            type: "run_command",
            cwd: project.rootPath,
            command: "npm run build",
            reason: "Validate build",
          },
          {
            type: "run_command",
            cwd: project.rootPath,
            command: "git reset --hard",
            reason: "Dangerous command",
          },
          {
            type: "unknown",
            reason: "Unsupported action",
          },
        ],
      }),
    );

    expect(proposals).toHaveLength(2);
    expect(proposals[0].status).toBe("approved");
    expect(proposals[0].permissionAutoApproved).toBe(true);
    expect(proposals[1].status).toBe("blocked");
  });

  it("reviews agent actions before queueing proposals", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const review = reviewAgentActionOutput(
      project,
      JSON.stringify({
        summary: "Review proposed actions",
        actions: [
          {
            type: "read_file",
            path: `${project.rootPath}\\README.md`,
            reason: "Inspect docs",
          },
          {
            type: "write_file",
            path: `${project.rootPath}\\README.md`,
            reason: "Missing content",
          },
          {
            type: "run_command",
            cwd: project.rootPath,
            command: "git reset --hard",
            reason: "Dangerous command",
          },
          {
            type: "unknown",
            reason: "Unsupported action",
          },
        ],
      }),
      "approve_for_me",
    );

    expect(review.summary).toBe("Review proposed actions");
    expect(review.proposals).toHaveLength(2);
    expect(review.proposals[0].status).toBe("approved");
    expect(review.proposals[0].permissionProfileId).toBe("approve_for_me");
    expect(review.proposals[0].permissionDecision).toBe("allow");
    expect(review.proposals[0].permissionAutoApproved).toBe(true);
    expect(review.proposals[1].status).toBe("blocked");
    expect(review.invalidActions).toHaveLength(2);
    expect(review.invalidActions.map((item) => item.reason).join(" ")).toMatch(/requires content/i);
  });

  it("converts relative JSON file proposals into active-project write actions", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Game",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\game",
    });
    const project = withProject.projects[0];
    const review = reviewAgentActionOutput(
      project,
      JSON.stringify({
        path: "index.html",
        content: "<!doctype html><html><body>Game</body></html>",
      }),
      "ask_for_approval",
    );

    expect(review.proposals).toHaveLength(1);
    expect(review.proposals[0]).toMatchObject({
      type: "write_file",
      path: "C:\\Users\\ADMIN\\Documents\\game\\index.html",
      status: "pending",
    });
    expect(review.proposals[0].contentPreview).toContain("<!doctype html>");
  });

  it("converts single HTML code block into index.html write proposal", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Game",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\game",
    });
    const project = withProject.projects[0];
    const review = reviewAgentActionOutput(
      project,
      "```html\n<!doctype html><html><body><canvas id=\"game\"></canvas><script>requestAnimationFrame(()=>{});</script></body></html>\n```",
      { accessProfileId: "ask_for_approval", taskText: "create a single file HTML game" },
    );

    expect(review.proposals).toHaveLength(1);
    expect(review.proposals[0].path).toBe("C:\\Users\\ADMIN\\Documents\\game\\index.html");
    expect(review.proposals[0].contentPreview).toContain("<canvas");
    expect(review.invalidActions).toEqual([]);
  });

  it("converts raw HTML output into index.html write proposal", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Game",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\game",
    });
    const project = withProject.projects[0];
    const review = reviewAgentActionOutput(
      project,
      "<!doctype html><html><body><canvas id=\"game\"></canvas><script>requestAnimationFrame(()=>{});</script></body></html>",
      { accessProfileId: "ask_for_approval", taskText: "create a single file HTML game" },
    );

    expect(review.proposals).toHaveLength(1);
    expect(review.proposals[0].path).toBe("C:\\Users\\ADMIN\\Documents\\game\\index.html");
    expect(review.proposals[0].contentPreview).toContain("<canvas");
    expect(review.invalidActions).toEqual([]);
  });

  it("auto-approves safe write proposals in full access", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Game",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\game",
    });
    const project = withProject.projects[0];
    const review = reviewAgentActionOutput(
      project,
      JSON.stringify({
        actions: [
          {
            type: "write_file",
            path: "index.html",
            contentPreview: "<!doctype html><html><body>Game</body></html>",
            reason: "Create single file game.",
          },
        ],
      }),
      "full_access",
    );

    expect(review.proposals[0].status).toBe("approved");
    expect(review.proposals[0].permissionAutoApproved).toBe(true);
  });

  it("attaches default task id to reviewed agent proposals", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const withTask = createTask(withProject, {
      projectId: project.id,
      title: "Fix build",
    });
    const task = withTask.tasks[0];
    const review = reviewAgentActionOutput(
      project,
      JSON.stringify({
        actions: [
          {
            type: "run_command",
            cwd: project.rootPath,
            command: "npm test",
            reason: "Validate fix",
          },
        ],
      }),
      { accessProfileId: "approve_for_me", defaultTaskId: task.id },
    );

    expect(review.proposals[0].taskId).toBe(task.id);
    expect(review.proposals[0].status).toBe("approved");
  });

  it("rejects malformed agent JSON with a clear error", () => {
    expect(() => reviewAgentActionOutput({} as never, "not json")).toThrow(/No supported state-changing action/i);
    expect(() => reviewAgentActionOutput({} as never, "{\"summary\":\"missing actions\"}")).toThrow(
      /did not include supported actions/i,
    );
  });

  it("builds a bounded agent prompt with project root and strict JSON rules", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const prompt = buildBoundedAgentPrompt({
      project,
      goal: "Plan next file edit",
      contextPath: `${project.rootPath}\\README.md`,
      contextText: "# Cluex",
      task: {
        id: "task_1",
        projectId: project.id,
        title: "Fix build",
        description: "",
        mode: "fix",
        status: "testing",
        priority: "high",
        risk: "medium",
        ownerRole: "Cluex Agent",
        validationCommands: ["npm test"],
        resultSummary: "Command failed: npm test",
        createdAt: "2026-06-13T00:00:00.000Z",
        updatedAt: "2026-06-13T00:00:00.000Z",
      },
      latestValidationResult: {
        id: "result_1",
        projectId: project.id,
        taskId: "task_1",
        actionId: "tool_1",
        actionType: "run_command",
        status: "error",
        summary: "Command failed: npm test",
        error: "expected true to be false",
        createdAt: "2026-06-13T00:00:00.000Z",
      },
    });

    expect(prompt).toContain(project.rootPath);
    expect(prompt).toContain("task_1");
    expect(prompt).toContain("Latest validation result");
    expect(prompt).toContain("expected true to be false");
    expect(prompt).toContain('"actions"');
    expect(prompt).toContain("Do not claim any action has already been executed.");
  });

  it("records bounded agent loop history in project brain", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const next = recordAgentLoopRun(withProject, {
      projectId: project.id,
      goal: "Plan next step",
      prompt: "prompt",
      response: "{\"actions\":[]}",
      validActionCount: 0,
      invalidActionCount: 1,
      invalidReasons: ["missing path"],
      proposalIds: [],
    });

    expect(next.agentLoopRuns).toHaveLength(1);
    expect(next.agentLoopRuns[0].invalidReasons).toEqual(["missing path"]);
    expect(next.activityEvents[0].eventType).toBe("agent_loop_run");
  });

  it("builds a correction prompt for invalid agent output", () => {
    const prompt = buildAgentCorrectionPrompt({
      previousResponse: "not valid",
      invalidReasons: ["Unsupported action"],
    });

    expect(prompt).toContain("Unsupported action");
    expect(prompt).toContain("Return a corrected JSON object only");
    expect(prompt).toContain("Do not include markdown");
  });

  it("summarizes local text documents without external calls", () => {
    const summary = summarizeLocalDocument({
      name: "notes.md",
      kind: "text",
      content: "Revenue grew in May. Support tickets dropped after the fix.\nNext step is export.",
    });

    expect(summary.name).toBe("notes.md");
    expect(summary.words).toBeGreaterThan(8);
    expect(summary.keyPoints[0]).toContain("Revenue grew");
    expect(summary.report).toContain("Local Research Report");
    expect(summary.report).toContain("No web research or cloud model call");
  });

  it("summarizes local CSV shape and warns on uneven rows", () => {
    const summary = summarizeLocalDocument({
      name: "sales.csv",
      kind: "csv",
      content: "sku,total,margin\nA1,120,40\nB2,90",
    });

    expect(summary.csv).toEqual({
      rows: 2,
      columns: 3,
      headers: ["sku", "total", "margin"],
    });
    expect(summary.keyPoints).toContain("CSV rows: 2");
    expect(summary.warnings).toContain("CSV rows have uneven column counts.");
  });

  it("creates a combined local document report", () => {
    const first = summarizeLocalDocument({
      name: "summary.txt",
      kind: "document",
      content: "A local report can be generated from pasted document text.",
    });
    const second = summarizeLocalDocument({
      name: "metrics.csv",
      kind: "csv",
      content: "name,value\nusers,12",
    });

    const report = createLocalDocumentReport([first, second]);

    expect(report).toContain("Documents: 2");
    expect(report).toContain("summary.txt");
    expect(report).toContain("metrics.csv");
    expect(report).toContain("Local-Only Boundary");
  });

  it("creates approval-gated local automation plans without enabling execution", () => {
    const plan = createAutomationPlan({
      title: "Monday competitor report",
      schedule: "weekly",
      workflow: "local_document_report",
      projectName: "Cluex MVP",
    });

    expect(plan.executionEnabled).toBe(false);
    expect(plan.nextRunLabel).toContain("explicit approval");
    expect(plan.requiredApprovals).toContain("Visible activity log entry for every recurring run.");
    expect(plan.report).toContain("Execution enabled: no");
    expect(plan.report).toContain("does not run background jobs");
  });

  it("keeps manual automation definitions manual-only", () => {
    const plan = createAutomationPlan({
      title: "",
      schedule: "manual",
      workflow: "validation_report",
    });
    const report = createAutomationReport(plan);

    expect(plan.title).toBe("Local scheduled report");
    expect(plan.nextRunLabel).toBe("Manual start only");
    expect(plan.requiredApprovals).toEqual([
      "User approval before creating or changing the schedule.",
      "User approval before each workflow execution.",
    ]);
    expect(report).toContain("Validation report");
  });

  it("persists automation definitions in project brain with approval state", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const plan = createAutomationPlan({
      title: "Weekly local report",
      schedule: "weekly",
      workflow: "local_document_report",
      projectName: project.name,
    });
    const next = createAutomationDefinition(withProject, {
      projectId: project.id,
      title: plan.title,
      schedule: plan.schedule,
      workflow: plan.workflow,
      nextRunLabel: plan.nextRunLabel,
      requiredApprovals: plan.requiredApprovals,
      auditEvents: plan.auditEvents,
    });

    expect(next.automationDefinitions).toHaveLength(1);
    expect(next.automationDefinitions[0]).toMatchObject({
      projectId: project.id,
      title: "Weekly local report",
      status: "approval_required",
      executionEnabled: false,
    });
    expect(next.activityEvents[0].eventType).toBe("automation_definition_created");
  });

  it("routes command modes to local agent role profiles", () => {
    expect(selectAgentRoleForMode("plan").id).toBe("planner");
    expect(selectAgentRoleForMode("build").id).toBe("coder");
    expect(selectAgentRoleForMode("fix").modelClass).toBe("coder");
    expect(selectAgentRoleForMode("research").id).toBe("researcher");
    expect(selectAgentRoleForMode("document").id).toBe("writer");
    expect(selectAgentRoleForMode("automation").id).toBe("automator");
    expect(selectAgentRoleForMode("review").id).toBe("reviewer");
    expect(selectAgentRoleForMode("deploy").id).toBe("deployer");
  });

  it("builds role system prompts without enabling tool execution", () => {
    const prompt = buildRoleSystemPrompt("fix");
    const summary = formatAgentRoutingSummary("fix");

    expect(prompt).toContain("Role: Cluex Coder.");
    expect(prompt).toContain("one active local model job");
    expect(prompt).toContain("never claim hidden execution");
    expect(prompt).toContain("Do not claim edits, tests, or commands already ran.");
    expect(summary).toBe("Coder / coder / 4096 ctx");
  });

  it("queues and cancels local agent jobs without executing them", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const queued = enqueueAgentJob(withProject, {
      projectId: project.id,
      roleId: "coder",
      title: "Fix validation",
      goal: "Inspect failure and propose a small patch.",
    });
    const job = queued.agentJobs[0];
    const cancelled = cancelAgentJob(queued, job.id, "User stopped queued work.");

    expect(job.status).toBe("queued");
    expect(cancelled.agentJobs[0]).toMatchObject({
      id: job.id,
      status: "cancelled",
      cancellationReason: "User stopped queued work.",
    });
    expect(cancelled.activityEvents[0].eventType).toBe("agent_job_cancelled");
  });

  it("records role-specific evaluation scores in project brain", () => {
    const withProject = createProject(emptyBrain(), {
      name: "Cluex",
      description: "",
      rootPath: "C:\\Users\\ADMIN\\Documents\\cluex",
    });
    const project = withProject.projects[0];
    const next = recordRoleEvaluation(withProject, {
      projectId: project.id,
      roleId: "reviewer",
      score: 106,
      summary: "Review found missing validation.",
      evidence: ["test gap"],
    });

    expect(next.roleEvaluations[0]).toMatchObject({
      projectId: project.id,
      roleId: "reviewer",
      score: 100,
      summary: "Review found missing validation.",
      evidence: ["test gap"],
    });
    expect(next.activityEvents[0].eventType).toBe("role_evaluation_recorded");
  });
});
