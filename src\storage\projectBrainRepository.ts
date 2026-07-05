import {
  loadProjectBrain as loadLocalProjectBrain,
  normalizeProjectBrainState,
  saveProjectBrain as saveLocalProjectBrain,
} from "../projectBrain";
import {
  exportProjectBrainToSqlite,
  getAgentRun,
  initProjectBrainStorage,
  isTauriRuntime,
  listProjectRuns,
  loadOperationalProjectBrain as loadNativeProjectBrain,
  recoverValidationPlansOnStartup,
  saveAgentRun,
  saveFileChangeProposal,
  saveModelArtifact,
  saveProjectBrainSnapshot,
  saveRunAuditEvent,
  saveToolActionProposal as saveNativeToolActionProposal,
  saveToolExecutionResult as saveNativeToolExecutionResult,
  saveValidationPlan as saveNativeValidationPlan,
  saveValidationPlanCommand as saveNativeValidationPlanCommand,
  loadValidationPlan as loadNativeValidationPlan,
  loadActiveValidationPlanByRun as loadNativeActiveValidationPlanByRun,
  loadValidationPlanCommands as loadNativeValidationPlanCommands,
  saveValidationResult,
} from "../tauriBackend";
import type {
  AgentRunRecord,
  ConversationRecord,
  FileChangeProposal,
  MessageRecord,
  ModelArtifactRecord,
  ProjectBrainState,
  ProjectBrainTableCounts,
  ProjectRecord,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
  ValidationPlanRecord,
  ValidationResultRecord,
} from "../types";
import {
  createLocalStorageFallbackResult,
  createProjectBrainMetadataBackup,
  getLocalStorageMigrationMarker,
  markLocalStorageMigrationComplete,
} from "./localStorageMigration";
import type {
  ProjectBrainStorageModeSettings,
} from "../projectBrainStorageMode";
import type {
  ProjectBrainMigrationResult,
  ProjectBrainRepository,
} from "./projectBrainTypes";
import { chooseDurableStorageMode } from "./storageMode";
import { applyProjectBrainRetention } from "./projectBrainRetention";
import { isAutonomousRunPayload, type AutonomousRunPayload } from "../agents/autonomousTaskController";

export type { ProjectBrainRepository } from "./projectBrainTypes";

export function createEmptyProjectBrainState(): ProjectBrainState {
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

export function createProjectBrainRepository(): ProjectBrainRepository {
  return chooseDurableStorageMode() === "sqlite"
    ? createSqliteProjectBrainRepository()
    : createLocalStorageProjectBrainRepository();
}

export function createProjectBrainRepositoryForMode(
  mode: ProjectBrainStorageModeSettings["mode"],
): ProjectBrainRepository {
  if (mode === "sqlite") {
    if (!isTauriRuntime()) {
      throw new Error("SQLite Project Brain requires the desktop runtime.");
    }
    return createSqliteProjectBrainRepository();
  }
  if (mode === "sqlite-read") {
    return createReadOnlyProjectBrainRepository();
  }
  return createLocalStorageProjectBrainRepository();
}

export function assertCanUseNativeCommandAuthority(mode: ProjectBrainStorageModeSettings["mode"]): void {
  if (mode !== "sqlite") {
    throw new Error(
      mode === "sqlite-read"
        ? "SQLite read mode is read-only. Enable SQLite active mode before running commands."
        : "Native command execution requires SQLite Project Brain authority. Migrate or enable SQLite before running commands.",
    );
  }
}

export async function migrateLocalStorageToSqliteIfAvailable(): Promise<ProjectBrainMigrationResult> {
  if (!isTauriRuntime()) {
    return createLocalStorageFallbackResult("SQLite is unavailable in browser preview.");
  }

  const localState = markInterruptedRuns(loadLocalProjectBrain());
  const backup = createProjectBrainMetadataBackup(localState, "localStorage");
  try {
    await initProjectBrainStorage();
    const result = await exportProjectBrainToSqlite(localState);
    if (!projectBrainCountsMatch(result.exportedCounts, result.sqliteCounts)) {
      throw new Error(
        `SQLite migration verification failed. Exported ${JSON.stringify(
          result.exportedCounts,
        )}, SQLite has ${JSON.stringify(result.sqliteCounts)}.`,
      );
    }
    markLocalStorageMigrationComplete(result.message);
    return {
      mode: "sqlite",
      migrated: true,
      idempotent: Boolean(getLocalStorageMigrationMarker()),
      backup,
    };
  } catch (caught) {
    return {
      ...createLocalStorageFallbackResult(
        caught instanceof Error ? caught.message : "Unknown SQLite migration failure.",
      ),
      backup,
    };
  }
}

export function markInterruptedRuns(state: ProjectBrainState): ProjectBrainState {
  const normalized = normalizeProjectBrainState(state);
  const timestamp = new Date().toISOString();
  const nextAgentRuns: AgentRunRecord[] = [];
  const nextAuditEvents = [...normalized.runAuditEvents];
  const auditIds = new Set(nextAuditEvents.map((event) => event.id));

  for (const run of normalized.agentRuns) {
    if (!shouldInterruptRunOnStartup(run.status)) {
      nextAgentRuns.push(run);
      continue;
    }

    const nextRun = {
      ...run,
      status: "interrupted",
      summary:
        run.summary ||
        "This run was interrupted before completion. Review it and start a new run if needed.",
      payload: isAutonomousRunPayload(run.payload)
        ? reconcileInterruptedAutonomousPayload(run.payload, timestamp)
        : run.payload,
      updatedAt: timestamp,
    } satisfies AgentRunRecord;

    nextAgentRuns.push(nextRun);

    const auditId = `audit_${run.id}_interrupted`;
    if (!auditIds.has(auditId)) {
      nextAuditEvents.push({
        id: auditId,
        runId: run.id,
        projectId: run.projectId,
        type: "run_interrupted",
        message: "Run was marked interrupted after startup recovery.",
        metadata: {
          reason: "startup_recovery",
          autoResumeForbidden: true,
          previousStatus: run.status,
        },
        createdAt: timestamp,
      });
      auditIds.add(auditId);
    }
  }

  const reconciledCommands = reconcileCommandExecutionRecords({
    timestamp,
    state: {
      ...normalized,
      agentRuns: nextAgentRuns,
      runAuditEvents: nextAuditEvents,
    },
  });

  return {
    ...normalized,
    agentRuns: nextAgentRuns,
    toolActions: reconciledCommands.toolActions,
    runAuditEvents: reconciledCommands.runAuditEvents,
  };
}

export function shouldInterruptRunOnStartup(status: AgentRunRecord["status"]): boolean {
  return (
    status === "created" ||
    status === "classifying" ||
    status === "selecting_context" ||
    status === "planning" ||
    status === "proposing_changes" ||
    status === "running" ||
    status === "applying_changes" ||
    status === "validating" ||
    status === "summarizing"
  );
}

function reconcileInterruptedAutonomousPayload(
  payload: AutonomousRunPayload,
  timestamp: string,
): AutonomousRunPayload {
  const graph = payload.taskGraph.map((task) =>
    task.status === "running"
      ? {
          ...task,
          blocker: "Interrupted before checkpoint.",
          status: "interrupted" as const,
          updatedAt: timestamp,
        }
      : task,
  );
  const ledger = payload.modelCallLedger.map((entry) =>
    entry.status === "scheduled"
      ? {
          ...entry,
          completedAt: timestamp,
          reason: "Interrupted during startup recovery.",
          status: "failed" as const,
        }
      : entry,
  );
  return {
    ...payload,
    activeModelJobCount: 0,
    blocker: "Recovered from startup with no replay.",
    modelCallLedger: ledger,
    readyQueue: [],
    status: "interrupted" as const,
    taskGraph: graph,
    updatedAt: timestamp,
  };
}

export function finalizeRunRecords(
  state: ProjectBrainState,
  input: {
    completedAt?: string;
    message: string;
    metadata?: Record<string, unknown>;
    projectId: string;
    runId: string;
    status: Extract<AgentRunRecord["status"], "done" | "failed">;
    terminalType: Extract<RunAuditEvent["type"], "run_completed" | "run_failed">;
  },
): ProjectBrainState {
  const normalized = normalizeProjectBrainState(state);
  const timestamp = input.completedAt ?? new Date().toISOString();
  const existingRun = normalized.agentRuns.find((run) => run.id === input.runId);
  if (!existingRun) {
    throw new Error(`Cannot finalize missing AgentRun ${input.runId}.`);
  }
  const runTypeKeys = new Set(normalized.runAuditEvents.map((event) => `${event.runId}:${event.type}`));
  const nextEvents = [...normalized.runAuditEvents];

  if (!runTypeKeys.has(`${input.runId}:final_summary_created`)) {
    nextEvents.push({
      id: `audit_${input.runId}_final_summary`,
      runId: input.runId,
      projectId: input.projectId,
      type: "final_summary_created",
      message: input.message,
      metadata: input.metadata,
      createdAt: timestamp,
    });
  }

  if (!runTypeKeys.has(`${input.runId}:${input.terminalType}`)) {
    nextEvents.push({
      id: `audit_${input.runId}_terminal`,
      runId: input.runId,
      projectId: input.projectId,
      type: input.terminalType,
      message: input.message,
      metadata: {
        ...input.metadata,
        completedAt: input.completedAt,
      },
      createdAt: timestamp,
    });
  }

  return {
    ...normalized,
    agentRuns: normalized.agentRuns.map((run) =>
      run.id === input.runId
        ? {
            ...run,
            status: input.status,
            summary: input.message || run.summary,
            completedAt: input.completedAt ?? run.completedAt ?? timestamp,
            updatedAt: timestamp,
          }
        : run,
    ),
    runAuditEvents: nextEvents,
  };
}

function createLocalStorageProjectBrainRepository(): ProjectBrainRepository {
  const saveWorkspace = async (state: ProjectBrainState) => {
    saveLocalProjectBrain(applyProjectBrainRetention(state));
  };

  const repository: ProjectBrainRepository = {
    async loadWorkspace() {
      return normalizeProjectBrainState(loadLocalProjectBrain());
    },
    async recoverWorkspaceOnStartup() {
      const state = markInterruptedRuns(loadLocalProjectBrain());
      saveLocalProjectBrain(state);
      return normalizeProjectBrainState(state);
    },
    saveWorkspace,
    async saveProject(project: ProjectRecord) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        projects: upsertById(state.projects, project),
      });
    },
    async saveToolActionProposal(action: ToolActionProposal) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        toolActions: upsertById(state.toolActions, action),
      });
    },
    async updateToolActionProposal(action: ToolActionProposal) {
      return repository.saveToolActionProposal(action);
    },
    async saveToolExecutionResult(result: ToolExecutionResult) {
      const state = loadLocalProjectBrain();
      await saveWorkspace(applyToolExecutionResultRecord(state, result));
    },
    async saveAgentRun(run: AgentRunRecord) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        agentRuns: upsertById(state.agentRuns, run),
      });
    },
    async updateAgentRunStatus(runId, patch) {
      const state = loadLocalProjectBrain();
      const existing = state.agentRuns.find((run) => run.id === runId);
      if (!existing) {
        return;
      }
      await saveWorkspace({
        ...state,
        agentRuns: upsertById(state.agentRuns, {
          ...existing,
          ...patch,
          updatedAt: patch.updatedAt ?? new Date().toISOString(),
        }),
      });
    },
    async saveRunAuditEvent(event: RunAuditEvent) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        runAuditEvents: upsertById(state.runAuditEvents, event),
      });
    },
    async markRunInterrupted(runId: string) {
      const state = loadLocalProjectBrain();
      await saveWorkspace(markRunInterruptedRecord(state, runId));
    },
    async finalizeRun(input) {
      await saveWorkspace(finalizeRunRecords(loadLocalProjectBrain(), input));
    },
    async saveFileChangeProposal(change: FileChangeProposal) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        fileChangeProposals: upsertById(state.fileChangeProposals, change),
      });
    },
    async saveValidationResult(result: ValidationResultRecord) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        validationResults: upsertById(state.validationResults, result),
      });
    },
    async saveValidationPlan(_plan: ValidationPlanRecord) {},
    async saveValidationPlanCommand(_command: ValidationPlanCommandRecord) {},
    async loadValidationPlan(_planId: string) {
      return null;
    },
    async loadActiveValidationPlanByRun(_runId: string) {
      return null;
    },
    async loadValidationPlanCommands(_planId: string) {
      return [];
    },
    async saveModelArtifact(artifact: ModelArtifactRecord) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        modelArtifacts: upsertById(state.modelArtifacts, artifact),
      });
    },
    async saveConversationEntry(input: { conversation: ConversationRecord; messages: MessageRecord[] }) {
      const state = loadLocalProjectBrain();
      await saveWorkspace({
        ...state,
        conversations: upsertById(state.conversations, input.conversation),
        messages: upsertManyById(state.messages, input.messages),
      });
    },
    async listProjects() {
      return loadLocalProjectBrain().projects;
    },
    async listProjectRuns(projectId: string) {
      return loadLocalProjectBrain().agentRuns.filter((run) => run.projectId === projectId);
    },
    async getAgentRun(runId: string) {
      return loadLocalProjectBrain().agentRuns.find((run) => run.id === runId) ?? null;
    },
    async exportProjectBrainBackup() {
      return createProjectBrainMetadataBackup(loadLocalProjectBrain(), "localStorage");
    },
    saveRun(run: AgentRunRecord) {
      return repository.saveAgentRun(run);
    },
    saveRunEvent(event: RunAuditEvent) {
      return repository.saveRunAuditEvent(event);
    },
    saveFileChange(change: FileChangeProposal) {
      return repository.saveFileChangeProposal(change);
    },
    listRuns(projectId: string) {
      return repository.listProjectRuns(projectId);
    },
    getRun(runId: string) {
      return repository.getAgentRun(runId);
    },
    exportBackup() {
      return repository.exportProjectBrainBackup();
    },
  };

  return repository;
}

function createSqliteProjectBrainRepository(): ProjectBrainRepository {
  const repository: ProjectBrainRepository = {
    async loadWorkspace() {
      return normalizeProjectBrainState(await loadNativeProjectBrain());
    },
    async recoverWorkspaceOnStartup() {
      const recovered = markInterruptedRuns(await loadNativeProjectBrain());
      await saveProjectBrainSnapshot(recovered);
      await recoverValidationPlansOnStartup();
      return normalizeProjectBrainState(await loadNativeProjectBrain());
    },
    async saveWorkspace(state: ProjectBrainState) {
      await saveProjectBrainSnapshot(applyProjectBrainRetention(state));
    },
    async saveProject(project: ProjectRecord) {
      const state = normalizeProjectBrainState(await loadNativeProjectBrain());
      await saveProjectBrainSnapshot({ ...state, projects: upsertById(state.projects, project) });
    },
    saveToolActionProposal: saveNativeToolActionProposal,
    updateToolActionProposal(action: ToolActionProposal) {
      return repository.saveToolActionProposal(action);
    },
    async saveToolExecutionResult(result: ToolExecutionResult) {
      await saveNativeToolExecutionResult(result);
      const state = normalizeProjectBrainState(await loadNativeProjectBrain());
      await saveProjectBrainSnapshot(applyToolExecutionResultRecord(state, result));
    },
    saveAgentRun,
    async updateAgentRunStatus(runId, patch) {
      const run = await getAgentRun(runId);
      if (!run) {
        return;
      }
      await saveAgentRun({
        ...run,
        ...patch,
        updatedAt: patch.updatedAt ?? new Date().toISOString(),
      });
    },
    saveRunAuditEvent,
    async markRunInterrupted(runId: string) {
      await saveProjectBrainSnapshot(markRunInterruptedRecord(await loadNativeProjectBrain(), runId));
    },
    async finalizeRun(input) {
      await saveProjectBrainSnapshot(finalizeRunRecords(await loadNativeProjectBrain(), input));
    },
    saveFileChangeProposal,
    saveValidationResult,
    saveValidationPlan: saveNativeValidationPlan,
    saveValidationPlanCommand: saveNativeValidationPlanCommand,
    loadValidationPlan: loadNativeValidationPlan,
    loadActiveValidationPlanByRun: loadNativeActiveValidationPlanByRun,
    loadValidationPlanCommands: loadNativeValidationPlanCommands,
    saveModelArtifact,
    async saveConversationEntry(input: { conversation: ConversationRecord; messages: MessageRecord[] }) {
      const state = normalizeProjectBrainState(await loadNativeProjectBrain());
      await saveProjectBrainSnapshot({
        ...state,
        conversations: upsertById(state.conversations, input.conversation),
        messages: upsertManyById(state.messages, input.messages),
      });
    },
    async listProjects() {
      return normalizeProjectBrainState(await loadNativeProjectBrain()).projects;
    },
    listProjectRuns,
    getAgentRun,
    async exportProjectBrainBackup() {
      return createProjectBrainMetadataBackup(normalizeProjectBrainState(await loadNativeProjectBrain()), "sqlite");
    },
    saveRun(run: AgentRunRecord) {
      return repository.saveAgentRun(run);
    },
    saveRunEvent(event: RunAuditEvent) {
      return repository.saveRunAuditEvent(event);
    },
    saveFileChange(change: FileChangeProposal) {
      return repository.saveFileChangeProposal(change);
    },
    listRuns(projectId: string) {
      return repository.listProjectRuns(projectId);
    },
    getRun(runId: string) {
      return repository.getAgentRun(runId);
    },
    exportBackup() {
      return repository.exportProjectBrainBackup();
    },
  };

  return repository;
}

function createReadOnlyProjectBrainRepository(): ProjectBrainRepository {
  const blocked = async () => {
    throw new Error("SQLite read mode is read-only. Workflow mutations and command execution are blocked.");
  };
  const repository: ProjectBrainRepository = {
    async loadWorkspace() {
      return normalizeProjectBrainState(isTauriRuntime() ? await loadNativeProjectBrain() : loadLocalProjectBrain());
    },
    recoverWorkspaceOnStartup() {
      return repository.loadWorkspace();
    },
    saveWorkspace: blocked,
    saveProject: blocked,
    saveToolActionProposal: blocked,
    updateToolActionProposal: blocked,
    saveToolExecutionResult: blocked,
    saveAgentRun: blocked,
    updateAgentRunStatus: blocked,
    saveRunAuditEvent: blocked,
    markRunInterrupted: blocked,
    finalizeRun: blocked,
    saveFileChangeProposal: blocked,
    saveValidationResult: blocked,
    saveValidationPlan: blocked,
    saveValidationPlanCommand: blocked,
    async loadValidationPlan(_planId: string) {
      return null;
    },
    async loadActiveValidationPlanByRun(_runId: string) {
      return null;
    },
    async loadValidationPlanCommands(_planId: string) {
      return [];
    },
    saveModelArtifact: blocked,
    saveConversationEntry: blocked,
    async listProjects() {
      return (await repository.loadWorkspace()).projects;
    },
    async listProjectRuns(projectId: string) {
      return (await repository.loadWorkspace()).agentRuns.filter((run) => run.projectId === projectId);
    },
    async getAgentRun(runId: string) {
      return (await repository.loadWorkspace()).agentRuns.find((run) => run.id === runId) ?? null;
    },
    async exportProjectBrainBackup() {
      return createProjectBrainMetadataBackup(await repository.loadWorkspace(), "sqlite");
    },
    saveRun: blocked,
    saveRunEvent: blocked,
    saveFileChange: blocked,
    listRuns(projectId: string) {
      return repository.listProjectRuns(projectId);
    },
    getRun(runId: string) {
      return repository.getAgentRun(runId);
    },
    exportBackup() {
      return repository.exportProjectBrainBackup();
    },
  };
  return repository;
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((current) => current.id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [item, ...items];
}

function upsertManyById<T extends { id: string }>(items: T[], nextItems: T[]): T[] {
  return nextItems.reduce(upsertById, items);
}

function applyToolExecutionResultRecord(
  state: ProjectBrainState,
  result: ToolExecutionResult,
): ProjectBrainState {
  const normalized = normalizeProjectBrainState(state);
  const nextActionStatus = result.status === "success" ? "executed" : "failed";
  return {
    ...normalized,
    toolActions: normalized.toolActions.map((action) =>
      action.id === result.actionId
        ? {
            ...action,
            status: nextActionStatus,
            resolvedAt: result.createdAt,
          }
        : action,
    ),
    fileChangeProposals: normalized.fileChangeProposals.map((change) =>
      (change.actionId ?? change.id.replace(/^file_change_/, "")) === result.actionId
        ? {
            ...change,
            status: result.status === "success" ? "applied" : "failed",
            appliedAt: result.status === "success" ? result.createdAt : change.appliedAt,
            error: result.status === "error" ? result.error ?? result.summary : undefined,
          }
        : change,
    ),
    toolResults: upsertById(normalized.toolResults, result),
  };
}

function markRunInterruptedRecord(state: ProjectBrainState, runId: string): ProjectBrainState {
  const normalized = normalizeProjectBrainState(state);
  const run = normalized.agentRuns.find((item) => item.id === runId);
  if (!run) {
    return normalized;
  }

  const timestamp = new Date().toISOString();
  const auditId = `audit_${runId}_interrupted`;
  const hasAudit = normalized.runAuditEvents.some((event) => event.id === auditId);

  return {
    ...normalized,
    agentRuns: normalized.agentRuns.map((item) =>
      item.id === runId
        ? {
            ...item,
            status: "interrupted",
            summary:
              item.summary ||
              "This run was interrupted before completion. Review it and start a new run if needed.",
            updatedAt: timestamp,
          }
        : item,
    ),
    runAuditEvents: hasAudit
      ? normalized.runAuditEvents
      : [
          {
            id: auditId,
            runId,
            projectId: run.projectId,
            type: "run_interrupted",
            message: "Run was marked interrupted by an explicit repository mutation.",
            metadata: {
              reason: "explicit_mark_interrupted",
              autoResumeForbidden: true,
              previousStatus: run.status,
            },
            createdAt: timestamp,
          },
          ...normalized.runAuditEvents,
        ],
  };
}

function projectBrainCountsMatch(left: ProjectBrainTableCounts, right: ProjectBrainTableCounts): boolean {
  return (Object.keys(left) as Array<keyof ProjectBrainTableCounts>).every((key) => left[key] === right[key]);
}

function reconcileCommandExecutionRecords(input: {
  state: ProjectBrainState;
  timestamp: string;
}): Pick<ProjectBrainState, "toolActions" | "runAuditEvents"> {
  const nextAuditEvents = [...input.state.runAuditEvents];
  const nextActions: ToolActionProposal[] = input.state.toolActions.map((action): ToolActionProposal => {
    if (action.type !== "run_command") {
      return action;
    }

    const result =
      input.state.toolResults.find((item) => item.id === action.lastExecutionResultId) ??
      input.state.toolResults.find((item) => item.actionId === action.id);

    if (isTerminalCommandExecutionStatus(action.executionStatus) && result) {
      const resultStatus = mapToolResultToCommandExecutionStatus(result);
      if (resultStatus !== action.executionStatus) {
        const auditId = `audit_${action.id}_command_state_conflict`;
        if (!nextAuditEvents.some((event) => event.id === auditId)) {
          nextAuditEvents.unshift({
            id: auditId,
            runId: action.runId ?? `run_for_${action.id}`,
            projectId: action.projectId,
            type: "validation_failed",
            message: `Command proposal ${action.title} has contradictory terminal durable state.`,
            metadata: {
              actionId: action.id,
              proposalExecutionStatus: action.executionStatus,
              resultId: result.id,
              resultStatus,
              reason: "command_recovery_consistency_failure",
            },
            createdAt: input.timestamp,
          });
        }
      }
      return action;
    }

    if (action.executionStatus !== "executing") {
      return action;
    }

    if (result) {
      const terminalStatus = mapToolResultToCommandExecutionStatus(result);
      return {
        ...action,
        executionStatus: terminalStatus,
        lastExecutionResultId: result.id,
        finishedAt: result.createdAt,
        updatedAt: result.createdAt,
        resolvedAt: result.createdAt,
      };
    }

    const auditId = `audit_${action.id}_command_interrupted`;
    if (!nextAuditEvents.some((event) => event.id === auditId)) {
      nextAuditEvents.unshift({
        id: auditId,
        runId: action.runId ?? `run_for_${action.id}`,
        projectId: action.projectId,
        type: "run_interrupted",
        message: `Command proposal ${action.title} was interrupted during startup recovery.`,
        metadata: {
          actionId: action.id,
          reason: "startup_command_recovery",
        },
        createdAt: input.timestamp,
      });
    }

    const interruptedStatus: ToolActionProposal["executionStatus"] = "interrupted";
    return {
      ...action,
      executionStatus: interruptedStatus,
      finishedAt: input.timestamp,
      updatedAt: input.timestamp,
      resolvedAt: input.timestamp,
    };
  });

  return {
    toolActions: nextActions,
    runAuditEvents: nextAuditEvents,
  };
}

function isTerminalCommandExecutionStatus(status: ToolActionProposal["executionStatus"]): boolean {
  return Boolean(
    status &&
      [
        "succeeded",
        "failed",
        "timed_out",
        "unavailable",
        "cancelled",
        "interrupted",
        "rejected",
      ].includes(status),
  );
}

function mapToolResultToCommandExecutionStatus(
  result: ToolExecutionResult,
): Exclude<ToolActionProposal["executionStatus"], undefined> {
  if (result.status === "success") return "succeeded";
  if (result.terminationReason === "timeout" || /timed out/i.test(result.summary)) return "timed_out";
  if (result.terminationReason === "spawn_error" || /unavailable/i.test(result.summary)) return "unavailable";
  if (result.terminationReason === "cancelled") return "cancelled";
  if (result.terminationReason === "interrupted") return "interrupted";
  return "failed";
}
