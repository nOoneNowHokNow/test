import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionParseResult, AgentActionReview } from "./agentLoop";
import { parseAgentActionResult, reviewAgentActionOutput } from "./agentLoop";
import { buildAgentCorrectionPrompt, buildBoundedAgentPrompt } from "./agentLoopPrompt";
import { selectAgentRoleForMode } from "./agentRoles";
import { modes } from "./data";
import type { VisibleAgentMode } from "./app/visibleModes";
import { AppShell, PlaceholderPage } from "./app/AppShell";
import { CommandCenter } from "./features/command/CommandCenter";
import { FileCenterView } from "./features/files/FileCenterView";
import { HistoryPage } from "./features/history/HistoryPage";
import { OutputCenterView, type OutputDocumentId } from "./features/output/OutputCenterView";
import { ProjectsPage } from "./features/projects/ProjectsPage";
import { TaskBoardPage } from "./features/projects/TaskBoardPage";
import { WorkspacePage } from "./features/projects/WorkspacePage";
import { ResearchDocumentsPage } from "./features/research/ResearchDocumentsPage";
import {
  CodeRunnerActivityPanel,
  type CommandHistoryFilter,
} from "./features/runner/CodeRunnerActivityPanel";
import { ToolActionProposalPanel } from "./features/runner/ToolActionProposalPanel";
import { AccessPolicyPanel } from "./features/settings/AccessPolicyPanel";
import { DefaultGuardrailsPanel } from "./features/settings/DefaultGuardrailsPanel";
import { LocalModelEndpointPanel } from "./features/settings/LocalModelEndpointPanel";
import { ProjectBrainStoragePanel } from "./features/settings/ProjectBrainStoragePanel";
import { ReleaseReadinessPanel } from "./features/settings/ReleaseReadinessPanel";
import { SettingsPresetPanels } from "./features/settings/SettingsPresetPanels";
import {
  compareProjectBrainCounts,
  compareProjectBrainSnapshots,
  countProjectBrainRecords,
  createProjectBrainBackup,
  formatProjectBrainCounts,
  generateProjectBrainComparisonReport,
  getStorageModeGuard,
  validateProjectBrainBackupText,
  type BackupPreviewResult,
} from "./features/settings/projectBrainStorageHelpers";
import type { DiffPreview } from "./tools/diffPreview";
import { createLineDiffPreview } from "./tools/diffPreview";
import {
  healthCheck,
  isLocalEndpoint,
  listInstalledOllamaModels,
  loadModelSettings,
  normalizeSettings,
  saveModelSettings,
  shouldUpgradeLegacyDefaultSettings,
  streamChatCompletion,
  DEFAULT_MODEL_SETTINGS,
  getLocalAiRuntimePath,
  testSelectedOllamaModel,
} from "./localAi";
import type { OllamaModelMetadata } from "./ollamaProvider";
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
  getProjectTemplate,
  getTemplateDirectoriesForNative,
  getTemplateFilesForNative,
} from "./projectTemplates";
import { getTemplateDescriptor } from "./projectIntelligence/templateRegistry";
import { filterFileEntries, prepareFileEntries } from "./fileCenter";
import {
  createDefaultArtifacts,
  downloadJson,
  downloadMarkdown,
  generateChangelog,
  generateFinalReport,
  generateReadmeDraft,
  getArtifactWarning,
} from "./outputCenter";
import {
  addConversationExchange,
  addToolActionProposal,
  archiveProject,
  createAutomationDefinition,
  createProject,
  createTasksFromPlanText,
  cancelAgentJob,
  enqueueAgentJob,
  createToolExecutionResult,
  finalConfirmToolAction,
  loadProjectBrain,
  markToolActionPreviewed,
  recordAgentLoopRun,
  recordToolExecutionResult,
  removeProject,
  restoreProject,
  resolveToolActionProposal,
  recordRoleEvaluation,
  saveProjectBrain,
  updateAgentRunStatus,
  upsertAgentRun,
  upsertFileChangeProposal,
  upsertModelArtifact,
  upsertRunAuditEvent,
  upsertValidationResult,
} from "./projectBrain";
import {
  loadProjectBrainStorageMode,
  saveProjectBrainStorageMode,
  type ProjectBrainStorageMode,
  type ProjectBrainStorageModeSettings,
} from "./projectBrainStorageMode";
import {
  canExecuteReadAction,
  exportProjectBrainToSqlite,
  getBackendStatus,
  getCluexToolRoot,
  getProjectBrainSqliteSummary,
  getProjectBrainStorageStatus,
  inspectProjectBrainSqlite,
  initProjectBrainStorage,
  isTauriRuntime,
  loadProjectBrainSqlitePreviewSnapshot,
  listProjectFiles,
  readTextFile,
  writeProjectTemplateFiles,
  writeTextFile,
} from "./tauriBackend";
import { executeCommandFromUi } from "./commandUiController";
import {
  createProjectBrainRepositoryForMode,
  finalizeRunRecords,
  migrateLocalStorageToSqliteIfAvailable,
} from "./storage/projectBrainRepository";
import { loadProjectBrainForStartup } from "./startupProjectBrainController";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import { createStartupRecoveryCoordinator } from "./storage/startupRecoveryCoordinator";
import { transitionProjectBrainStorageMode } from "./storage/projectBrainStorageTransition";
import { selectInitialProjectBrainState, selectInitialProjectId } from "./storage/initialProjectBrain";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  canExecuteCommand,
  clampCommandTimeoutMs,
  getCommandCancellationReadiness,
  validationCommandPresets,
  type ValidationCommandPreset,
} from "./commandGuards";
import { getPolicyGuardMessage } from "./policyGuards";
import { createToolActionProposal } from "./toolPermissions";
import { canExecuteWrite } from "./writeGuards";
import { applyWriteWithContentIdentity } from "./writeContentIdentity";
import {
  evaluateWriteExecutionAgainstBaseline,
  type FileObservationErrorKind,
} from "./writeExecutionGuard";
import { stableContentHash } from "./contentIdentity";
import type {
  LocalModelSettings,
  AgentRunRecord,
  FileChangeProposal,
  ModeId,
  ModelArtifactRecord,
  NativeStorageStatus,
  PageId,
  ProjectBrainExportResult,
  ProjectBrainSqliteInspection,
  ProjectBrainSqliteSnapshot,
  ProjectBrainState,
  ProjectBrainStorageSummary,
  ProjectRecord,
  RunCommandResponse,
  RunAuditEvent,
  RuntimeStatus,
  ToolActionProposal,
  ToolExecutionResult,
  ToolActionType,
  ValidationResultRecord,
  DisplayFileEntry,
} from "./types";

export function App() {
  const [activePage, setActivePage] = useState<PageId>("command");
  const [activeMode, setActiveMode] = useState<VisibleAgentMode>("default");
  const [settings, setSettings] = useState<LocalModelSettings>(() => loadModelSettings());
  const [storageMode, setStorageMode] = useState<ProjectBrainStorageModeSettings>(() =>
    loadProjectBrainStorageMode(),
  );
  const [brain, setBrain] = useState<ProjectBrainState>(() =>
    selectInitialProjectBrainState({
      isNativeRuntime: isTauriRuntime(),
      localBrain: loadProjectBrain(),
      storageMode,
    }),
  );
  const brainRef = useRef<ProjectBrainState>(brain);
  const startupRecoveryCoordinatorRef = useRef(createStartupRecoveryCoordinator());
  const [activeProjectId, setActiveProjectId] = useState(() => selectInitialProjectId(brain));
  const [storageModeStatus, setStorageModeStatus] = useState<RuntimeStatus>({
    state: "idle",
    message: "Project Brain source: localStorage",
  });
  const [lastProjectBrainWriteAt, setLastProjectBrainWriteAt] = useState("");
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>({
    state: "idle",
    message: "Local endpoint not checked",
  });
  const sqliteWriteQueue = useRef(Promise.resolve());
  const pendingProjectRootRef = useRef<string | null>(null);
  const activeModeMeta = useMemo(
    () => modes.find((mode) => mode.id === activeMode) ?? modes[0],
    [activeMode],
  );
  const activeProject = useMemo(
    () =>
      brain.projects.find((project) => project.id === activeProjectId) ??
      brain.projects.find((project) => !project.archivedAt) ??
      brain.projects[0],
    [activeProjectId, brain.projects],
  );

  useEffect(() => {
    if (!shouldUpgradeLegacyDefaultSettings(settings)) {
      return;
    }

    setSettings(DEFAULT_MODEL_SETTINGS);
    saveModelSettings(DEFAULT_MODEL_SETTINGS);
    setRuntimeStatus({
      state: "idle",
      message: "Local model settings migrated to Ollama",
    });
  }, [settings]);

  useEffect(() => {
    let cancelled = false;

    async function loadActiveProjectBrainSource() {
      if (storageMode.mode === "localStorage") {
        const result = await loadProjectBrainForStartup({
          recovery: startupRecoveryCoordinatorRef.current,
          storageMode,
        });
        if (!cancelled) {
          const localBrain = result.brain;
          brainRef.current = localBrain;
          setBrain(localBrain);
          setActiveProjectId((current) =>
            localBrain.projects.some((project) => project.id === current)
              ? current
              : localBrain.projects.find((project) => !project.archivedAt)?.id ?? localBrain.projects[0]?.id ?? "",
          );
          setStorageModeStatus({
            state: result.state,
            message: result.message,
          });
        }
        return;
      }

      if (!isTauriRuntime()) {
        if (!cancelled) {
          const result = await loadProjectBrainForStartup({
            isDesktopRuntime: () => false,
            recovery: startupRecoveryCoordinatorRef.current,
            storageMode,
          });
          const localFallbackBrain = result.brain;
          brainRef.current = localFallbackBrain;
          setBrain(localFallbackBrain);
          setStorageModeStatus({
            state: result.state,
            message: result.message,
          });
        }
        return;
      }

      try {
        const result = await loadProjectBrainForStartup({
          recovery: startupRecoveryCoordinatorRef.current,
          storageMode,
        });

        if (!cancelled) {
          const safeSnapshot = result.brain;
          brainRef.current = safeSnapshot;
          setBrain(safeSnapshot);
          setActiveProjectId((current) =>
            safeSnapshot.projects.some((project) => project.id === current)
              ? current
              : safeSnapshot.projects.find((project) => !project.archivedAt)?.id ?? safeSnapshot.projects[0]?.id ?? "",
          );
          setStorageModeStatus({
            state: result.state,
            message: result.message,
          });
        }
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Unknown SQLite read failure.";
        if (!cancelled) {
          setStorageModeStatus({
            state: "error",
            message:
              storageMode.mode === "sqlite"
                ? `SQLite read failed in authoritative mode. localStorage did not override durable state. ${message}`
                : `SQLite read failed; using localStorage fallback. ${message}`,
          });
          if (storageMode.mode !== "sqlite") {
            const localFallbackBrain = await startupRecoveryCoordinatorRef.current.recover({ storageMode });
            brainRef.current = localFallbackBrain;
            setBrain(localFallbackBrain);
          }
        }
      }
    }

    void loadActiveProjectBrainSource();

    return () => {
      cancelled = true;
    };
  }, []);

  function persistBrain(nextBrain: ProjectBrainState) {
    if (storageMode.mode === "sqlite-read") {
      setStorageModeStatus({
        state: "warning",
        message:
          "SQLite read mode blocks Project Brain writes. Switch to localStorage before editing project memory.",
      });
      return;
    }

    brainRef.current = nextBrain;
    setBrain(nextBrain);
    setLastProjectBrainWriteAt(new Date().toISOString());
    writeBrainSnapshot(nextBrain);
  }

  function persistBrainUpdate(updater: (current: ProjectBrainState) => ProjectBrainState) {
    if (storageMode.mode === "sqlite-read") {
      setStorageModeStatus({
        state: "warning",
        message:
          "SQLite read mode blocks Project Brain writes. Switch to localStorage before editing project memory.",
      });
      return;
    }

    setLastProjectBrainWriteAt(new Date().toISOString());
    const nextBrain = updater(brainRef.current);
    brainRef.current = nextBrain;
    setBrain(nextBrain);
    writeBrainSnapshot(nextBrain);
  }

  async function finalizeAgentRun(input: {
    completedAt?: string;
    message: string;
    metadata?: Record<string, unknown>;
    projectId: string;
    runId: string;
    status: Extract<AgentRunRecord["status"], "done" | "failed">;
    terminalType: Extract<RunAuditEvent["type"], "run_completed" | "run_failed">;
  }): Promise<ProjectBrainState> {
    if (storageMode.mode === "sqlite-read") {
      const message =
        "SQLite read mode blocks terminal workflow finalization. Switch to an editable Project Brain source.";
      setStorageModeStatus({ state: "warning", message });
      throw new Error(message);
    }

    if (storageMode.mode === "sqlite" && isTauriRuntime()) {
      const repository = createProjectBrainRepositoryForMode(storageMode.mode);
      await repository.finalizeRun(input);
      const committed = await repository.loadWorkspace();
      brainRef.current = committed;
      setBrain(committed);
      setLastProjectBrainWriteAt(new Date().toISOString());
      setStorageModeStatus({
        state: "ready",
        message: "Project Brain source: SQLite active",
      });
      return committed;
    }

    const nextBrain = finalizeRunRecords(brainRef.current, input);
    persistBrain(nextBrain);
    return nextBrain;
  }

  async function commitProjectBrainMutation(
    localUpdater: (current: ProjectBrainState) => ProjectBrainState,
    sqliteCommit: (repository: ProjectBrainRepository) => Promise<void>,
  ): Promise<ProjectBrainState> {
    if (storageMode.mode === "sqlite-read") {
      const message =
        "SQLite read mode blocks Project Brain writes. Switch to localStorage before editing project memory.";
      setStorageModeStatus({ state: "warning", message });
      throw new Error(message);
    }

    if (storageMode.mode === "sqlite" && isTauriRuntime()) {
      const repository = createProjectBrainRepositoryForMode(storageMode.mode);
      await sqliteCommit(repository);
      const committed = await repository.loadWorkspace();
      brainRef.current = committed;
      setBrain(committed);
      setLastProjectBrainWriteAt(new Date().toISOString());
      setStorageModeStatus({
        state: "ready",
        message: "Project Brain source: SQLite active",
      });
      return committed;
    }

    const nextBrain = localUpdater(brainRef.current);
    persistBrain(nextBrain);
    return nextBrain;
  }

  function writeBrainSnapshot(nextBrain: ProjectBrainState) {
    if (storageMode.mode === "sqlite") {
      if (!isTauriRuntime()) {
        saveProjectBrain(nextBrain);
        setStorageModeStatus({
          state: "warning",
          message: "SQLite write mode unavailable in browser preview; saved to localStorage fallback.",
        });
        return;
      }

      sqliteWriteQueue.current = sqliteWriteQueue.current
        .then(() => exportProjectBrainToSqlite(nextBrain))
        .then(() => {
          setStorageModeStatus({
            state: "ready",
            message: "Project Brain source: SQLite active",
          });
        })
        .catch((caught) => {
          const message = caught instanceof Error ? caught.message : "Unknown SQLite write failure.";
          setStorageModeStatus({
            state: "error",
            message: `SQLite write failed in authoritative mode. localStorage was not used as the source of truth. ${message}`,
          });
        });
      void sqliteWriteQueue.current;
      return;
    }

    saveProjectBrain(nextBrain);
  }

  async function updateStorageMode(mode: ProjectBrainStorageMode) {
    if (mode === storageMode.mode) {
      setStorageModeStatus({
        state: mode === "localStorage" ? "idle" : "ready",
        message:
          mode === "sqlite"
            ? "Project Brain source: SQLite active"
            : mode === "sqlite-read"
              ? "Project Brain source: SQLite read mode"
              : "Project Brain source: localStorage",
      });
      return;
    }

    setStorageModeStatus({
      state: "checking",
      message: `Switching Project Brain source to ${mode}...`,
    });

    try {
      const transition = await transitionProjectBrainStorageMode({
        activeProjectId,
        currentBrain: brainRef.current,
        currentMode: storageMode,
        targetMode: mode,
      });
      const persisted = saveProjectBrainStorageMode(mode);
      brainRef.current = transition.brain;
      setBrain(transition.brain);
      setActiveProjectId(transition.activeProjectId);
      setStorageMode(persisted);
      setStorageModeStatus(transition.status);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown Project Brain storage switch failure.";
      setStorageModeStatus({
        state: "error",
        message,
      });
    }
  }

  function updateSettings(nextSettings: LocalModelSettings) {
    const normalized = normalizeSettings(nextSettings);
    setSettings(normalized);
    saveModelSettings(normalized);
    setRuntimeStatus({
      state: isLocalEndpoint(normalized.endpointUrl) || normalized.allowExternalEndpoint ? "idle" : "warning",
      message:
        isLocalEndpoint(normalized.endpointUrl) || normalized.allowExternalEndpoint
          ? "Settings saved locally"
          : "External endpoint blocked until explicitly allowed",
    });
  }

  return (
    <AppShell
        activePage={activePage}
        activeProjectId={activeProject?.id ?? ""}
        projects={brain.projects}
        runtimeStatus={runtimeStatus}
        storageModeLabel={
          storageMode.mode === "sqlite"
            ? "SQLite active"
            : storageMode.mode === "sqlite-read"
              ? "SQLite read"
              : "localStorage"
        }
        storageModeStatus={storageModeStatus}
        onSelectPage={setActivePage}
        onSelectProject={(projectId) => {
          setActiveProjectId(projectId);
          setActivePage("workspace");
        }}
      >

        {activePage === "command" ? (
          <CommandCenter
            activeMode={activeMode}
            activeModeDescription={activeModeMeta.description}
            brain={brain}
            storageMode={storageMode}
            runtimeStatus={runtimeStatus}
            settings={settings}
            activeProject={activeProject}
            projects={brain.projects}
            setRuntimeStatus={setRuntimeStatus}
            onSelectMode={setActiveMode}
            onSelectProject={setActiveProjectId}
            onSettingsChange={updateSettings}
            onCreateProject={async (draft) => {
              const normalizedRoot = normalizeComparableRootPath(draft.rootPath);
              if (pendingProjectRootRef.current === normalizedRoot) {
                return "Project creation is already in progress for this folder.";
              }

              const template = getProjectTemplate(draft.templateId);
              if (template.disabled) {
                throw new Error(`${template.label} is planned but not enabled yet.`);
              }

              const existingProject = brain.projects.find(
                (project) => normalizeComparableRootPath(project.rootPath) === normalizedRoot,
              );
              if (existingProject) {
                setActiveProjectId(existingProject.id);
                return `Opened existing project "${existingProject.name}" at ${existingProject.rootPath}.`;
              }

              pendingProjectRootRef.current = normalizedRoot;
              try {
                let nextBrain = createProject(brain, draft);
                const selectedProject = nextBrain.projects.find(
                  (project) => normalizeComparableRootPath(project.rootPath) === normalizedRoot,
                );
                let batchAction: ToolActionProposal | undefined;
                const fileChanges: FileChangeProposal[] = [];
                if (selectedProject) {
                  const root = draft.rootPath.replace(/[\\/]+$/, "");
                  const descriptor = getTemplateDescriptor(draft.templateId);
                  const templateFiles = getTemplateFilesForNative(draft.templateId);
                  const templateActionId = `template_batch_${Date.now().toString(36)}`;
                  const runId = `template_batch_run_${Date.now().toString(36)}`;
                  const now = new Date().toISOString();
                  batchAction = {
                    id: templateActionId,
                    projectId: selectedProject.id,
                    runId,
                    type: "template_batch",
                    title: `Create ${descriptor.displayName} project`,
                    projectRoot: draft.rootPath,
                    path: draft.rootPath,
                    reason: `Template ${draft.templateId} v${descriptor.version} proposed as one batch.`,
                    status: "pending",
                    validationMessage: "Template batch requires one approval before any filesystem mutation.",
                    createdAt: now,
                    updatedAt: now,
                    templateId: draft.templateId,
                    templateVersion: descriptor.version,
                    templateVariables: {},
                    plannedFiles: templateFiles.map((file) => file.path),
                    plannedContentHashes: Object.fromEntries(
                      templateFiles.map((file) => [file.path, stableContentHash(file.content)]),
                    ),
                    templateDirectories: getTemplateDirectoriesForNative(draft.templateId),
                    batchExecutionStatus: "pending_approval",
                    executionAttempt: 0,
                  };
                  nextBrain = addToolActionProposal(nextBrain, batchAction);
                  for (const file of templateFiles) {
                    const fileChange: FileChangeProposal = {
                      id: `file_change_${templateActionId}_${file.path.replace(/[\\/]/g, "_")}`,
                      runId,
                      projectId: selectedProject.id,
                      actionId: templateActionId,
                      kind: "create",
                      relativePath: file.path,
                      absolutePath: `${root}\\${file.path.replace(/\//g, "\\")}`,
                      baselineStatus: "missing",
                      baselineObservedAt: now,
                      afterContent: file.content,
                      contentHash: stableContentHash(file.content),
                      proposalContentHash: stableContentHash(file.content),
                      reason: `Template batch ${draft.templateId} creates ${file.path}.`,
                      risk: "medium",
                      status: "proposed",
                      createdAt: now,
                    };
                    fileChanges.push(fileChange);
                    nextBrain = upsertFileChangeProposal(nextBrain, fileChange);
                  }
                }
                await commitProjectBrainMutation(
                  () => nextBrain,
                  async (repository) => {
                    if (selectedProject) {
                      await repository.saveProject(selectedProject);
                    }
                    if (batchAction) {
                      await repository.saveToolActionProposal(batchAction);
                    }
                    for (const fileChange of fileChanges) {
                      await repository.saveFileChangeProposal(fileChange);
                    }
                  },
                );
                setActiveProjectId(selectedProject?.id ?? nextBrain.projects.find((project) => !project.archivedAt)?.id ?? "");
                return selectedProject
                  ? `Created Project Brain record and queued one template batch with ${getTemplateFilesForNative(draft.templateId).length} planned file${getTemplateFilesForNative(draft.templateId).length === 1 ? "" : "s"} for approval.`
                  : "Created Project Brain record.";
              } finally {
                pendingProjectRootRef.current = null;
              }
            }}
            onSaveExchange={(userContent, assistantContent) => {
              if (!activeProject) {
                return;
              }

              persistBrainUpdate((current) =>
                addConversationExchange(current, {
                  projectId: activeProject.id,
                  mode: activeMode,
                  userContent,
                  assistantContent,
                  model: settings.modelName,
                }),
              );
            }}
            onCreateTasksFromPlan={(planText) => {
              if (!activeProject) {
                throw new Error("Create a project before saving plan tasks.");
              }

              const nextBrain = createTasksFromPlanText(brain, activeProject.id, planText);
              persistBrain(nextBrain);
            }}
            onSaveAutomationDefinition={(draft) => {
              if (!activeProject) {
                throw new Error("Create a project before saving automation definitions.");
              }

              persistBrain(
                createAutomationDefinition(brain, {
                  projectId: activeProject.id,
                  ...draft,
                }),
              );
            }}
            onQueueAgentJob={(input) => {
              if (!activeProject) {
                throw new Error("Create a project before queueing agent jobs.");
              }

              const role = selectAgentRoleForMode(activeMode);
              persistBrain(
                enqueueAgentJob(brain, {
                  projectId: activeProject.id,
                  roleId: role.id,
                  title: input.title,
                  goal: input.goal,
                }),
              );
            }}
            onCancelAgentJob={(jobId) => {
              persistBrain(cancelAgentJob(brain, jobId));
            }}
            onRecordRoleEvaluation={(input) => {
              if (!activeProject) {
                throw new Error("Create a project before recording role evaluations.");
              }

              const role = selectAgentRoleForMode(activeMode);
              persistBrain(
                recordRoleEvaluation(brain, {
                  projectId: activeProject.id,
                  roleId: role.id,
                  score: input.score,
                  summary: input.summary,
                  evidence: input.evidence,
                }),
              );
            }}
            onReviewToolActions={(agentOutput) => {
              if (!activeProject) {
                throw new Error("Create a project before reviewing tool actions.");
              }

              return reviewAgentActionOutput(activeProject, agentOutput, settings.accessProfileId);
            }}
            onQueueToolActions={async (proposals) => {
              if (!activeProject) {
                throw new Error("Create a project before saving tool actions.");
              }

              if (proposals.length === 0) {
                throw new Error("No valid tool actions found in reviewed output.");
              }

              await commitProjectBrainMutation(
                (current) => proposals.reduce(addToolActionProposal, current),
                async (repository) => {
                  for (const proposal of proposals) {
                    await repository.saveToolActionProposal(proposal);
                  }
                },
              );
              return proposals.length;
            }}
            onResolveToolAction={async (actionId, status) => {
              const action = brainRef.current.toolActions.find((item) => item.id === actionId);
              if (!action || action.status === "blocked") {
                return;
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
              await commitProjectBrainMutation(
                (current) => resolveToolActionProposal(current, actionId, status),
                async (repository) => {
                  await repository.updateToolActionProposal(nextAction);
                },
              );
            }}
            onPersistAgentRun={async (run: AgentRunRecord) => {
              await commitProjectBrainMutation(
                (current) => upsertAgentRun(current, run),
                (repository) => repository.saveAgentRun(run),
              );
            }}
            onUpdateAgentRunStatus={async (runId, patch) => {
              await commitProjectBrainMutation(
                (current) => updateAgentRunStatus(current, runId, patch),
                (repository) => repository.updateAgentRunStatus(runId, patch),
              );
            }}
            onPersistRunAuditEvent={async (event: RunAuditEvent) => {
              await commitProjectBrainMutation(
                (current) => upsertRunAuditEvent(current, event),
                (repository) => repository.saveRunAuditEvent(event),
              );
            }}
            onFinalizeRun={finalizeAgentRun}
            onPersistFileChangeProposal={async (change: FileChangeProposal) => {
              await commitProjectBrainMutation(
                (current) => upsertFileChangeProposal(current, change),
                (repository) => repository.saveFileChangeProposal(change),
              );
            }}
            onPersistValidationResult={async (result: ValidationResultRecord) => {
              await commitProjectBrainMutation(
                (current) => upsertValidationResult(current, result),
                (repository) => repository.saveValidationResult(result),
              );
            }}
            onPersistModelArtifact={async (artifact: ModelArtifactRecord) => {
              await commitProjectBrainMutation(
                (current) => upsertModelArtifact(current, artifact),
                (repository) => repository.saveModelArtifact(artifact),
              );
            }}
            onExecuteWriteAction={async (action) => {
              const actionProject = brain.projects.find((project) => project.id === action.projectId);
              const projectRoot = action.projectRoot ?? actionProject?.rootPath;
              if (!actionProject || !projectRoot || !action.path || !action.contentPreview) {
                throw new Error("Select a project and a valid write action before applying.");
              }
              if (actionProject.archivedAt) {
                throw new Error("This project is archived. Restore it before making changes.");
              }
              const driftDecision = await guardWriteExecutionAgainstDrift({
                action,
                fileChanges: brain.fileChangeProposals,
                projectRoot,
              });
              if (driftDecision.mode === "reconciled") {
                const result = createToolExecutionResult({
                  projectId: actionProject.id,
                  actionId: action.id,
                  taskId: action.taskId,
                  actionType: action.type,
                  status: "success",
                  summary: driftDecision.message,
                  output: driftDecision.message,
                  path: action.path,
                  contentIdentityMatched: true,
                });
                await commitProjectBrainMutation(
                  (current) => recordToolExecutionResult(current, result),
                  (repository) => repository.saveToolExecutionResult(result),
                );
                return result;
              }
              if (driftDecision.mode === "blocked") {
                const result = createToolExecutionResult({
                  projectId: actionProject.id,
                  actionId: action.id,
                  taskId: action.taskId,
                  actionType: action.type,
                  status: "error",
                  summary: `Write blocked: ${action.path}`,
                  path: action.path,
                  contentIdentityMatched: false,
                  error: driftDecision.message,
                });
                await commitProjectBrainMutation(
                  (current) => recordToolExecutionResult(current, result),
                  (repository) => repository.saveToolExecutionResult(result),
                );
                return result;
              }
              const writeOutcome = await applyWriteWithContentIdentity({
                action,
                projectRoot,
                readTextFile,
                writeTextFile,
              });
              if (writeOutcome.ok) {
                const result = createToolExecutionResult({
                  projectId: actionProject.id,
                  actionId: action.id,
                  taskId: action.taskId,
                  actionType: action.type,
                  status: "success",
                  summary: `Wrote ${writeOutcome.sizeBytes} bytes to ${writeOutcome.path}.`,
                  output: `File written: ${writeOutcome.path}`,
                  path: writeOutcome.path,
                  sizeBytes: writeOutcome.sizeBytes,
                  proposalContentHash: writeOutcome.proposalContentHash,
                  writtenContentHash: writeOutcome.writtenContentHash,
                  contentIdentityMatched: true,
                });
                await commitProjectBrainMutation(
                  (current) => recordToolExecutionResult(current, result),
                  (repository) => repository.saveToolExecutionResult(result),
                );
                return result;
              }

              {
                const message = writeOutcome.error;
                const result = createToolExecutionResult({
                  projectId: actionProject.id,
                  actionId: action.id,
                  taskId: action.taskId,
                  actionType: action.type,
                  status: "error",
                  summary: `Write failed: ${action.path}`,
                  path: writeOutcome.path || action.path,
                  proposalContentHash: writeOutcome.proposalContentHash,
                  writtenContentHash: writeOutcome.writtenContentHash,
                  contentIdentityMatched: false,
                  error: message,
                });
                await commitProjectBrainMutation(
                  (current) => recordToolExecutionResult(current, result),
                  (repository) => repository.saveToolExecutionResult(result),
                );
                return result;
              }
            }}
            onAutoParseAssistantOutput={(agentOutput, taskText) => {
              if (!activeProject) {
                throw new Error("Create a project before parsing assistant output.");
              }

              let planCreated = false;
              let actionReview: AgentActionReview | null = null;
              let parseResult: ActionParseResult | null = null;
              let createdTaskIds: string[] = [];
              let queuedActionCount = 0;
              let nextBrain = brain;

              try {
                const beforeTaskIds = new Set(nextBrain.tasks.map((task) => task.id));
                nextBrain = createTasksFromPlanText(nextBrain, activeProject.id, agentOutput);
                planCreated = true;
                createdTaskIds = nextBrain.tasks
                  .filter((task) => !beforeTaskIds.has(task.id))
                  .map((task) => task.id);
              } catch {
                planCreated = false;
              }

              parseResult = parseAgentActionResult(activeProject, agentOutput, {
                accessProfileId: settings.accessProfileId,
                taskText,
              });
              if (parseResult.ok) {
                actionReview = {
                  summary: parseResult.summary,
                  requiresApproval: parseResult.requiresApproval,
                  proposals: parseResult.proposals,
                  invalidActions: [],
                };
                queuedActionCount = actionReview.proposals.length;
              }

              if (planCreated) {
                const newTasks = nextBrain.tasks.filter(
                  (task) => !brain.tasks.some((existing) => existing.id === task.id),
                );
                const newActivityEvents = nextBrain.activityEvents.filter(
                  (event) => !brain.activityEvents.some((existing) => existing.id === event.id),
                );
                persistBrainUpdate((current) => {
                  const withTasks = planCreated
                    ? {
                        ...current,
                        tasks: [
                          ...newTasks,
                          ...current.tasks.filter((task) => !newTasks.some((item) => item.id === task.id)),
                        ],
                        activityEvents: [
                          ...newActivityEvents,
                          ...current.activityEvents.filter(
                            (event) => !newActivityEvents.some((item) => item.id === event.id),
                          ),
                        ],
                      }
                    : current;

                  return withTasks;
                });
              }

              return {
                planCreated,
                actionReview,
                createdTaskIds,
                parseResult,
                queuedActionCount,
              };
            }}
            onRemoveProject={(projectId) => {
              if (window.confirm("Remove this project from Cluex list? No files will be deleted.")) {
                persistBrainUpdate((current) => removeProject(current, projectId));
                setActiveProjectId((currentId) =>
                  currentId === projectId
                    ? (brain.projects.find((p) => p.id !== projectId)?.id ?? "")
                    : currentId,
                );
              }
            }}
            onArchiveProject={(projectId) => {
              persistBrainUpdate((current) => archiveProject(current, projectId));
            }}
            onRestoreProject={(projectId) => {
              persistBrainUpdate((current) => restoreProject(current, projectId));
            }}
          />
        ) : (
          <PageCanvas
            page={activePage}
            brain={brain}
            activeProject={activeProject}
            runtimeStatus={runtimeStatus}
            settings={settings}
            storageMode={storageMode}
            storageModeStatus={storageModeStatus}
            lastProjectBrainWriteAt={lastProjectBrainWriteAt}
            onBrainChange={persistBrain}
            onSettingsChange={updateSettings}
            onStorageModeChange={updateStorageMode}
            setRuntimeStatus={setRuntimeStatus}
            onSelectProject={setActiveProjectId}
          />
        )}
    </AppShell>
  );
}

function PageCanvas({
  page,
  brain,
  activeProject,
  runtimeStatus,
  settings,
  storageMode,
  storageModeStatus,
  lastProjectBrainWriteAt,
  onBrainChange,
  onSettingsChange,
  onStorageModeChange,
  setRuntimeStatus,
  onSelectProject,
}: {
  page: PageId;
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
  runtimeStatus: RuntimeStatus;
  settings: LocalModelSettings;
  storageMode: ProjectBrainStorageModeSettings;
  storageModeStatus: RuntimeStatus;
  lastProjectBrainWriteAt: string;
  onBrainChange: (brain: ProjectBrainState) => void;
  onSettingsChange: (settings: LocalModelSettings) => void;
  onStorageModeChange: (mode: ProjectBrainStorageMode) => void;
  setRuntimeStatus: (status: RuntimeStatus) => void;
  onSelectProject: (projectId: string) => void;
}) {
  if (page === "projects") {
    return (
      <ProjectsPage
        brain={brain}
        activeProjectId={activeProject?.id ?? ""}
        onBrainChange={onBrainChange}
        onSelectProject={onSelectProject}
      />
    );
  }

  if (page === "history") {
    return (
      <HistoryPage
        brain={brain}
        activeProject={activeProject}
        emptyState={<PlaceholderPage page="history" />}
      />
    );
  }

  if (page === "workspace") {
    return <WorkspacePage brain={brain} activeProject={activeProject} />;
  }

  if (page === "tasks") {
    return (
      <TaskBoardPage brain={brain} activeProject={activeProject} onBrainChange={onBrainChange} />
    );
  }

  if (page === "files") {
    return (
      <FileCenterPage
        brain={brain}
        activeProject={activeProject}
        settings={settings}
        onBrainChange={onBrainChange}
      />
    );
  }

  if (page === "runner") {
    return (
      <CodeRunnerPage
        brain={brain}
        activeProject={activeProject}
        settings={settings}
        storageMode={storageMode}
        setRuntimeStatus={setRuntimeStatus}
        onBrainChange={onBrainChange}
      />
    );
  }

  if (page === "output") {
    return <OutputCenterPage brain={brain} activeProject={activeProject} />;
  }

  if (page === "research") {
    return <ResearchDocumentsPage />;
  }

  if (isSettingsPage(page)) {
    return (
      <SettingsPage
        brain={brain}
        runtimeStatus={runtimeStatus}
        storageMode={storageMode}
        storageModeStatus={storageModeStatus}
        lastProjectBrainWriteAt={lastProjectBrainWriteAt}
        settings={settings}
        onSettingsChange={onSettingsChange}
        onStorageModeChange={onStorageModeChange}
        setRuntimeStatus={setRuntimeStatus}
      />
    );
  }

  return <PlaceholderPage page={page} />;
}

function isSettingsPage(page: PageId): boolean {
  return (
    page === "settings" ||
    page === "settings-release" ||
    page === "settings-sqlite" ||
    page === "settings-backup" ||
    page === "settings-diagnostics"
  );
}

function FileCenterPage({
  brain,
  activeProject,
  settings,
  onBrainChange,
}: {
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
  settings: LocalModelSettings;
  onBrainChange: (brain: ProjectBrainState) => void;
}) {
  const [entries, setEntries] = useState<DisplayFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState("");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const backendAvailable = isTauriRuntime();
  const filteredEntries = filterFileEntries(entries, query);
  const readActions = activeProject
    ? brain.toolActions.filter(
        (action) => action.projectId === activeProject.id && action.type === "read_file",
      )
    : [];
  const latestReadResult = activeProject
    ? brain.toolResults.find(
        (result) => result.projectId === activeProject.id && result.actionType === "read_file",
      )
    : undefined;

  async function loadFiles() {
    if (!activeProject) {
      setMessage("Create or select a project first.");
      return;
    }

    if (!backendAvailable) {
      setMessage("Project file listing requires the Tauri desktop app.");
      return;
    }

    setIsLoading(true);
    setMessage("Loading project files...");

    try {
      const toolRoot = await getCluexToolRoot();
      const fileList = await listProjectFiles(activeProject.rootPath, toolRoot);
      const preparedEntries = prepareFileEntries(fileList.entries, activeProject.rootPath);
      setEntries(preparedEntries);
      setMessage(
        fileList.truncated
          ? `Loaded ${preparedEntries.length} project entries. Scan truncated: ${fileList.truncationReason ?? "native limit reached"}.`
          : `Loaded ${preparedEntries.length} project entries.`,
      );
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not list project files.");
    } finally {
      setIsLoading(false);
    }
  }

  function createReadProposal() {
    if (!activeProject) {
      setMessage("Create or select a project first.");
      return;
    }

    const targetPath = selectedPath.trim();
    if (!targetPath) {
      setMessage("Select or enter a file path first.");
      return;
    }

    const selectedEntry = entries.find((entry) => entry.path === targetPath);
    if (selectedEntry?.isDir) {
      setMessage("Folders cannot be read as text files.");
      return;
    }

    const proposal = createToolActionProposal({
      project: activeProject,
      type: "read_file",
      title: `Read ${selectedEntry?.name ?? "file"}`,
      path: targetPath,
      reason: `Inspect ${selectedEntry?.relativePath ?? targetPath} from File Center.`,
      accessProfileId: settings.accessProfileId,
    });

    onBrainChange(addToolActionProposal(brain, proposal));
    setMessage(
      proposal.status === "blocked"
        ? proposal.validationMessage
        : proposal.permissionAutoApproved
          ? "Read-file proposal was auto-approved by the active access profile."
        : "Read-file proposal added to the approval queue.",
    );
  }

  if (!activeProject) {
    return <PlaceholderPage page="files" />;
  }

  return (
    <FileCenterView
      activeProject={activeProject}
      backendAvailable={backendAvailable}
      entries={entries}
      filteredEntries={filteredEntries}
      isLoading={isLoading}
      latestReadResult={latestReadResult}
      message={message}
      onCreateReadProposal={createReadProposal}
      onLoadFiles={loadFiles}
      onQueryChange={setQuery}
      onSelectedPathChange={setSelectedPath}
      query={query}
      readActions={readActions}
      selectedPath={selectedPath}
    />
  );
}

function CodeRunnerPage({
  brain,
  activeProject,
  settings,
  storageMode,
  setRuntimeStatus,
  onBrainChange,
}: {
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
  settings: LocalModelSettings;
  storageMode: ProjectBrainStorageModeSettings;
  setRuntimeStatus: (status: RuntimeStatus) => void;
  onBrainChange: (brain: ProjectBrainState) => void;
}) {
  const [actionType, setActionType] = useState<ToolActionType>("run_command");
  const [title, setTitle] = useState("Run frontend validation");
  const [path, setPath] = useState(activeProject?.rootPath ? `${activeProject.rootPath}\\README.md` : "");
  const [cwd, setCwd] = useState(activeProject?.rootPath ?? "");
  const [command, setCommand] = useState("npm run build");
  const [commandTimeoutMs, setCommandTimeoutMs] = useState(DEFAULT_COMMAND_TIMEOUT_MS);
  const [commandHistoryFilter, setCommandHistoryFilter] = useState<CommandHistoryFilter>("all");
  const [contentPreview, setContentPreview] = useState("");
  const [reason, setReason] = useState("Validate current Cluex frontend changes.");
  const [attachedTaskId, setAttachedTaskId] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [executionMessage, setExecutionMessage] = useState("");
  const [commandRunStatus, setCommandRunStatus] = useState<RuntimeStatus>({
    state: "idle",
    message: "No command running",
  });
  const [commandRunState, setCommandRunState] = useState<CommandRunState>(null);
  const [diffMessage, setDiffMessage] = useState("");
  const [diffPreview, setDiffPreview] = useState<DiffPreview | null>(null);
  const [diffPath, setDiffPath] = useState("");
  const [loopGoal, setLoopGoal] = useState("Propose the safest next implementation step.");
  const [loopResponse, setLoopResponse] = useState("");
  const [loopMessage, setLoopMessage] = useState("");
  const [loopReview, setLoopReview] = useState<AgentActionReview | null>(null);
  const [isLoopRunning, setIsLoopRunning] = useState(false);

  const actions = activeProject
    ? brain.toolActions.filter((action) => action.projectId === activeProject.id)
    : [];
  const projectTasks = activeProject
    ? brain.tasks.filter((task) => task.projectId === activeProject.id)
    : [];
  const latestReadResult = activeProject
    ? brain.toolResults.find(
        (result) => result.projectId === activeProject.id && result.actionType === "read_file",
      )
    : undefined;
  const commandResults = activeProject
    ? brain.toolResults.filter(
        (result) => result.projectId === activeProject.id && result.actionType === "run_command",
      )
    : [];
  const filteredCommandResults = commandResults
    .filter((result) => commandHistoryFilter === "all" || result.status === commandHistoryFilter)
    .slice(0, 6);
  const latestCommandResult = commandResults[0];
  const attachedTask = projectTasks.find((task) => task.id === attachedTaskId);
  const latestAttachedTaskCommandResult = attachedTaskId
    ? commandResults.find((result) => result.taskId === attachedTaskId)
    : undefined;
  const normalizedCommandTimeoutMs = clampCommandTimeoutMs(commandTimeoutMs);
  const commandCancellationReadiness = getCommandCancellationReadiness();
  const activeCommandRun =
    activeProject && commandRunState?.projectId === activeProject.id ? commandRunState : null;
  const loopRuns = activeProject
    ? brain.agentLoopRuns.filter((run) => run.projectId === activeProject.id).slice(0, 4)
    : [];
  const backendAvailable = isTauriRuntime();

  function submitProposal() {
    if (!activeProject) {
      setFormMessage("Create or select a project first.");
      return;
    }

    const proposal = createToolActionProposal({
      project: activeProject,
      taskId: attachedTaskId || undefined,
      type: actionType,
      title,
      path,
      cwd,
      command,
      contentPreview,
      reason,
      accessProfileId: settings.accessProfileId,
    });

    onBrainChange(addToolActionProposal(brain, proposal));
    setFormMessage(
      proposal.status === "blocked"
        ? proposal.validationMessage
        : proposal.permissionAutoApproved
          ? "Tool action proposal was auto-approved by the active access profile."
        : "Tool action proposal added to the approval queue.",
    );
  }

  function resolveAction(action: ToolActionProposal, status: "approved" | "rejected") {
    onBrainChange(resolveToolActionProposal(brain, action.id, status));
  }

  function applyCommandPreset(preset: ValidationCommandPreset) {
    setActionType("run_command");
    setTitle(preset.label);
    setCommand(preset.command);
    setCommandTimeoutMs(preset.timeoutMs);
    setReason(preset.reason);
    if (activeProject?.rootPath) {
      setCwd(activeProject.rootPath);
    }
    setFormMessage(`${preset.label} preset applied.`);
  }

  async function executeReadAction(action: ToolActionProposal) {
    const actionProject = brain.projects.find((project) => project.id === action.projectId);
    const projectRoot = action.projectRoot ?? actionProject?.rootPath;
    if (!actionProject || !projectRoot || !action.path) {
      setExecutionMessage("Select a project and a read file action first.");
      return;
    }

    if (!canExecuteReadAction(action)) {
      setExecutionMessage(getToolExecutionGuardMessage(action));
      return;
    }

    setExecutionMessage("Reading file through Tauri backend...");

    try {
      const result = await readTextFile({
        projectRoot,
        path: action.path,
      });
      onBrainChange(
        recordToolExecutionResult(brain, {
          projectId: actionProject.id,
          actionId: action.id,
          taskId: action.taskId,
          actionType: action.type,
          status: "success",
          summary: `Read file: ${result.path}`,
          output: result.content,
          path: result.path,
          sizeBytes: result.sizeBytes,
        }),
      );
      setExecutionMessage(`Read ${result.sizeBytes} bytes from ${result.path}.`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown backend read error.";
      onBrainChange(
        recordToolExecutionResult(brain, {
          projectId: actionProject.id,
          actionId: action.id,
          taskId: action.taskId,
          actionType: action.type,
          status: "error",
          summary: `Read failed: ${action.path}`,
          path: action.path,
          error: message,
        }),
      );
      setExecutionMessage(message);
    }
  }

  async function previewWriteDiff(action: ToolActionProposal) {
    setDiffPreview(null);
    setDiffPath(action.path ?? "");
    const actionProject = brain.projects.find((project) => project.id === action.projectId);
    const projectRoot = action.projectRoot ?? actionProject?.rootPath;

    if (!actionProject || !projectRoot || !action.path) {
      setDiffMessage("Select a project and a write-file action first.");
      return;
    }

    const proposedContent = action.contentPreview ?? "";
    if (!proposedContent) {
      setDiffMessage("Write-file action has no proposed content to compare.");
      return;
    }

    if (!backendAvailable) {
      setDiffPreview(createLineDiffPreview("", proposedContent));
      setDiffMessage(
        "Browser preview cannot read the current file. Showing proposed content against an empty baseline.",
      );
      if (action.status === "approved") {
        onBrainChange(markToolActionPreviewed(brain, action.id));
      }
      return;
    }

    setDiffMessage("Reading current file for diff preview...");

    try {
      const result = await readTextFile({
        projectRoot,
        path: action.path,
      });
      setDiffPreview(createLineDiffPreview(result.content, proposedContent));
      setDiffMessage(`Diff preview generated against ${result.path}. No file was written.`);
      if (action.status === "approved") {
        onBrainChange(markToolActionPreviewed(brain, action.id));
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not generate diff preview.";
      setDiffPreview(createLineDiffPreview("", proposedContent));
      setDiffMessage(`${message} Showing proposed content against an empty baseline.`);
      if (action.status === "approved") {
        onBrainChange(markToolActionPreviewed(brain, action.id));
      }
    }
  }

  function finalConfirmWrite(action: ToolActionProposal) {
    onBrainChange(finalConfirmToolAction(brain, action.id));
    setDiffMessage("Final confirmation recorded. Write execution is now available in the Tauri desktop app.");
  }

  async function executeWriteAction(action: ToolActionProposal) {
    const actionProject = brain.projects.find((project) => project.id === action.projectId);
    const projectRoot = action.projectRoot ?? actionProject?.rootPath;
    if (!actionProject || !projectRoot || !action.path || !action.contentPreview) {
      setExecutionMessage("Select a project and a final-confirmed write-file action first.");
      return;
    }

    if (actionProject.archivedAt) {
      setExecutionMessage("This project is archived. Restore it before making changes.");
      return;
    }

    if (!canExecuteWrite(action)) {
      setExecutionMessage(getToolExecutionGuardMessage(action));
      return;
    }

    const driftDecision = await guardWriteExecutionAgainstDrift({
      action,
      fileChanges: brain.fileChangeProposals,
      projectRoot,
    });
    if (driftDecision.mode === "reconciled") {
      onBrainChange(
        recordToolExecutionResult(brain, {
          projectId: actionProject.id,
          actionId: action.id,
          taskId: action.taskId,
          actionType: action.type,
          status: "success",
          summary: driftDecision.message,
          output: driftDecision.message,
          path: action.path,
          contentIdentityMatched: true,
        }),
      );
      setExecutionMessage(driftDecision.message);
      return;
    }
    if (driftDecision.mode === "blocked") {
      onBrainChange(
        recordToolExecutionResult(brain, {
          projectId: actionProject.id,
          actionId: action.id,
          taskId: action.taskId,
          actionType: action.type,
          status: "error",
          summary: `Write blocked: ${action.path}`,
          path: action.path,
          contentIdentityMatched: false,
          error: driftDecision.message,
        }),
      );
      setExecutionMessage(driftDecision.message);
      return;
    }

    setExecutionMessage("Writing file through Tauri backend...");

    const writeOutcome = await applyWriteWithContentIdentity({
      action,
      projectRoot,
      readTextFile,
      writeTextFile,
    });
    if (writeOutcome.ok) {
      onBrainChange(
        recordToolExecutionResult(brain, {
          projectId: actionProject.id,
          actionId: action.id,
          taskId: action.taskId,
          actionType: action.type,
          status: "success",
          summary: `Wrote file: ${writeOutcome.path}`,
          output: writeOutcome.backupPath ? `Backup created: ${writeOutcome.backupPath}` : "New file written.",
          path: writeOutcome.path,
          sizeBytes: writeOutcome.sizeBytes,
          proposalContentHash: writeOutcome.proposalContentHash,
          writtenContentHash: writeOutcome.writtenContentHash,
          contentIdentityMatched: true,
        }),
      );
      setExecutionMessage(
        writeOutcome.backupPath
          ? `Wrote ${writeOutcome.sizeBytes} bytes to ${writeOutcome.path}. Backup: ${writeOutcome.backupPath}.`
          : `Wrote ${writeOutcome.sizeBytes} bytes to ${writeOutcome.path}.`,
      );
      return;
    }

    {
      const message = writeOutcome.error;
      onBrainChange(
        recordToolExecutionResult(brain, {
          projectId: actionProject.id,
          actionId: action.id,
          taskId: action.taskId,
          actionType: action.type,
          status: "error",
          summary: `Write failed: ${action.path}`,
          path: writeOutcome.path || action.path,
          proposalContentHash: writeOutcome.proposalContentHash,
          writtenContentHash: writeOutcome.writtenContentHash,
          contentIdentityMatched: false,
          error: message,
        }),
      );
      setExecutionMessage(message);
    }
  }

  async function executeCommandAction(action: ToolActionProposal) {
    const actionProject = brain.projects.find((project) => project.id === action.projectId);
    const projectRoot = action.projectRoot ?? actionProject?.rootPath;
    if (!actionProject || !projectRoot || !action.cwd || !action.command) {
      setExecutionMessage("Select a project and an approved command action first.");
      return;
    }

    if (!canExecuteCommand(action)) {
      setExecutionMessage(getToolExecutionGuardMessage(action));
      return;
    }

    if (activeCommandRun) {
      setExecutionMessage("Another command is already running for this project.");
      return;
    }

    const timeoutMs = clampCommandTimeoutMs(commandTimeoutMs);
    if (timeoutMs !== commandTimeoutMs) {
      setCommandTimeoutMs(timeoutMs);
    }

    const executable = action.executable ?? "";
    const argv = action.argv ?? [];
    if (!executable) {
      setExecutionMessage("Command proposal is missing structured executable metadata.");
      return;
    }
    const structuredAction: ToolActionProposal = {
      ...action,
      actionId: action.actionId ?? action.id,
      runId: action.runId ?? `manual_run_${action.id}`,
      executable,
      argv,
      environmentPolicyId: action.environmentPolicyId ?? "safe-default",
      timeoutMs,
      maxOutputBytes: action.maxOutputBytes ?? 64_000,
      executionStatus: action.executionStatus ?? "approved",
    };
    setCommandRunState({
      projectId: actionProject.id,
      actionId: action.id,
      command: action.command,
      startedAt: new Date().toISOString(),
      timeoutMs,
    });
    setCommandRunStatus({
      state: "checking",
      message: `Running command with ${timeoutMs} ms timeout`,
    });
    setExecutionMessage("Running command through Tauri backend...");

    try {
      const result = await executeCommandFromUi({
        action: structuredAction,
        activeCommandRun,
        brain,
        onAuthoritativeStateLoaded: onBrainChange,
        storageMode,
        timeoutMs,
      });
      setExecutionMessage(result.message);
      setCommandRunStatus({
        state: result.presentation?.state ?? "error",
        message: result.presentation?.statusMessage ?? result.message,
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown backend command error.";
      setExecutionMessage(message);
      setCommandRunStatus({ state: "error", message });
    } finally {
      setCommandRunState(null);
    }
  }

  async function executeTemplateBatchAction(action: ToolActionProposal) {
    const repository = createProjectBrainRepositoryForMode(storageMode.mode);
    async function refreshAuthoritativeState(fallback: ProjectBrainState) {
      const loaded = await repository.loadWorkspace().catch(() => null);
      onBrainChange(loaded ?? fallback);
    }

    const actionProject = brain.projects.find((project) => project.id === action.projectId);
    const projectRoot = action.projectRoot ?? actionProject?.rootPath;
    if (!actionProject || !projectRoot || action.type !== "template_batch") {
      setExecutionMessage("Select an approved template batch first.");
      return;
    }
    if (action.status !== "approved" || action.batchExecutionStatus !== "approved") {
      setExecutionMessage("Template batch is not approved for execution.");
      return;
    }

    const templateFiles = getTemplateFilesForNative(action.templateId ?? "empty");
    const directories = action.templateDirectories ?? getTemplateDirectoriesForNative(action.templateId ?? "empty");
    const startedAt = new Date().toISOString();
    const claimedAction: ToolActionProposal = {
      ...action,
      batchExecutionStatus: "staging",
      executionAttempt: (action.executionAttempt ?? 0) + 1,
      executionStatus: "executing",
      publicationResult: "not_started",
      startedAt,
      updatedAt: startedAt,
    };
    setExecutionMessage("Applying template batch through staged native project scaffolding...");
    try {
      await repository.updateToolActionProposal(claimedAction);
      await refreshAuthoritativeState({
        ...brain,
        toolActions: brain.toolActions.map((item) => (item.id === action.id ? claimedAction : item)),
      });

      const result = await writeProjectTemplateFiles({
        projectRoot,
        directories,
        files: templateFiles.map((file) => ({
          ...file,
          contentHash: action.plannedContentHashes?.[file.path] ?? stableContentHash(file.content),
        })),
      });
      const observedContentHashes: Record<string, string> = {};
      for (const file of templateFiles) {
        const observed = await readTextFile({
          projectRoot,
          path: `${projectRoot.replace(/[\\/]+$/, "")}\\${file.path.replace(/\//g, "\\")}`,
        });
        observedContentHashes[file.path] = observed.contentHash ?? stableContentHash(observed.content);
      }
      const validationCreatedAt = new Date().toISOString();
      const validationRecord: ValidationResultRecord = {
        id: `validation_${action.id}_${validationCreatedAt.replace(/[^0-9]/g, "")}`,
        projectId: actionProject.id,
        runId: action.runId ?? action.id,
        command: "template publication hash verification",
        cwd: projectRoot,
        projectRoot,
        status: "passed",
        summary: `Verified ${Object.keys(observedContentHashes).length} published template file hash${Object.keys(observedContentHashes).length === 1 ? "" : "es"}.`,
        importantLines: Object.entries(observedContentHashes).map(([path, hash]) => `${path}: ${hash}`),
        outputPreview: result.message,
        startedAt,
        completedAt: validationCreatedAt,
        createdAt: validationCreatedAt,
      };
      const auditEvent: RunAuditEvent = {
        id: `audit_${action.id}_template_validation_${validationCreatedAt.replace(/[^0-9]/g, "")}`,
        runId: action.runId ?? action.id,
        projectId: actionProject.id,
        type: "validation_completed",
        message: validationRecord.summary,
        metadata: {
          actionId: action.id,
          observedContentHashes,
          validationId: validationRecord.id,
        },
        createdAt: validationCreatedAt,
      };
      const toolResult = createToolExecutionResult({
        projectId: actionProject.id,
        runId: action.runId,
        proposalId: action.id,
        actionId: action.id,
        actionType: action.type,
        status: "success",
        summary: `Template batch published ${result.createdFiles.length} file${result.createdFiles.length === 1 ? "" : "s"}.`,
        output: [result.message, validationRecord.summary].join("\n"),
        path: projectRoot,
      });
      const terminalAction: ToolActionProposal = {
        ...claimedAction,
        batchExecutionStatus: "succeeded",
        executionStatus: "succeeded",
        lastExecutionResultId: toolResult.id,
        observedContentHashes,
        publicationResult: "published",
        validationResultId: validationRecord.id,
        recoveryStatus: "not_needed",
        finishedAt: toolResult.createdAt,
        updatedAt: toolResult.createdAt,
        resolvedAt: toolResult.createdAt,
      };
      await repository.updateToolActionProposal(terminalAction);
      await repository.saveToolExecutionResult(toolResult);
      await repository.saveValidationResult(validationRecord);
      await repository.saveRunAuditEvent(auditEvent);
      await refreshAuthoritativeState(
        upsertRunAuditEvent(
          upsertValidationResult(
            recordToolExecutionResult(
              {
                ...brain,
                toolActions: brain.toolActions.map((item) =>
                  item.id === action.id ? terminalAction : item,
                ),
              },
              toolResult,
            ),
            validationRecord,
          ),
          auditEvent,
        ),
      );
      setExecutionMessage(`${result.message} ${validationRecord.summary}`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Template batch failed.";
      const finishedAt = new Date().toISOString();
      const publicationResult = /already exists|destination/i.test(message) ? "destination_conflict" : "failed";
      const toolResult = createToolExecutionResult({
        projectId: actionProject.id,
        runId: action.runId,
        proposalId: action.id,
        actionId: action.id,
        actionType: action.type,
        status: "error",
        summary: "Template batch failed.",
        path: projectRoot,
        error: message,
      });
      const terminalAction: ToolActionProposal = {
        ...claimedAction,
        batchExecutionStatus: "failed",
        executionStatus: "failed",
        lastExecutionResultId: toolResult.id,
        publicationResult,
        recoveryStatus: publicationResult === "destination_conflict" ? "conflict" : "interrupted",
        finishedAt: toolResult.createdAt,
        updatedAt: finishedAt,
        resolvedAt: finishedAt,
      };
      await repository.updateToolActionProposal(terminalAction);
      await repository.saveToolExecutionResult(toolResult);
      await refreshAuthoritativeState(
        recordToolExecutionResult(
          {
            ...brain,
            toolActions: brain.toolActions.map((item) =>
              item.id === action.id ? terminalAction : item,
            ),
          },
          toolResult,
        ),
      );
      setExecutionMessage(message);
    }
  }

  async function runBoundedAgentLoop() {
    if (!activeProject) {
      setLoopMessage("Create or select a project first.");
      return;
    }

    const trimmedGoal = loopGoal.trim();
    if (!trimmedGoal) {
      setLoopMessage("Enter a bounded agent goal first.");
      return;
    }

    setLoopResponse("");
    setLoopReview(null);
    setLoopMessage("Asking local model for a bounded plan/actions JSON...");
    setIsLoopRunning(true);
    setRuntimeStatus({ state: "checking", message: "Running bounded local agent loop" });

    const prompt = buildBoundedAgentPrompt({
      project: activeProject,
      goal: trimmedGoal,
      contextPath: latestReadResult?.path,
      contextText:
        latestReadResult?.status === "success"
          ? latestReadResult.output
          : latestReadResult?.error,
      task: attachedTask,
      latestValidationResult: latestAttachedTaskCommandResult ?? latestCommandResult,
    });
    let assistantContent = "";

    try {
      await streamChatCompletion({
        settings,
        messages: [
          {
            role: "system",
            content:
              "You are the Cluex bounded agent planner. Return only valid JSON. You never execute tools. You only propose safe actions for a human approval queue.",
          },
          {
            role: "user",
            content: prompt,
          },
        ],
        onToken: (token) => {
          assistantContent += token;
          setLoopResponse((current) => current + token);
        },
      });

      const review = reviewAgentActionOutput(
        activeProject,
        assistantContent,
        {
          accessProfileId: settings.accessProfileId,
          defaultTaskId: attachedTaskId || undefined,
        },
      );
      setLoopReview(review);
      onBrainChange(
        recordAgentLoopRun(brain, {
          projectId: activeProject.id,
          goal: trimmedGoal,
          prompt,
          response: assistantContent,
          validActionCount: review.proposals.length,
          invalidActionCount: review.invalidActions.length,
          invalidReasons: review.invalidActions.map((item) => item.reason),
          proposalIds: review.proposals.map((proposal) => proposal.id),
        }),
      );
      setLoopMessage(
        `Reviewed ${review.proposals.length} valid proposal${review.proposals.length === 1 ? "" : "s"} and ${review.invalidActions.length} invalid action${review.invalidActions.length === 1 ? "" : "s"}.`,
      );
      setRuntimeStatus({ state: "ready", message: "Bounded agent loop reviewed" });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Bounded agent loop failed.";
      setLoopMessage(message);
      setRuntimeStatus({ state: "error", message: "Bounded agent loop failed" });
    } finally {
      setIsLoopRunning(false);
    }
  }

  function queueLoopProposals() {
    if (!loopReview) {
      setLoopMessage("Run and review the bounded loop before queueing proposals.");
      return;
    }

    if (loopReview.proposals.length === 0) {
      setLoopMessage("No valid proposals to queue.");
      return;
    }

    const nextBrain = loopReview.proposals.reduce(addToolActionProposal, brain);
    onBrainChange(nextBrain);
    const autoApprovedCount = loopReview.proposals.filter(
      (proposal) => proposal.permissionAutoApproved,
    ).length;
    setLoopMessage(
      `Queued ${loopReview.proposals.length} reviewed proposal${
        loopReview.proposals.length === 1 ? "" : "s"
      }. ${autoApprovedCount} auto-approved.`,
    );
    setLoopReview(null);
  }

  function prepareCorrectionPrompt() {
    if (!loopResponse || !loopReview) {
      setLoopMessage("Run the bounded loop before preparing a correction prompt.");
      return;
    }

    const invalidReasons = loopReview.invalidActions.map((item) => item.reason);
    if (invalidReasons.length === 0) {
      setLoopMessage("No invalid actions were found in the latest review.");
      return;
    }

    setLoopGoal(
      buildAgentCorrectionPrompt({
        previousResponse: loopResponse,
        invalidReasons,
        task: attachedTask,
        latestValidationResult: latestAttachedTaskCommandResult ?? latestCommandResult,
      }),
    );
    setLoopMessage("Correction prompt prepared. Run the bounded loop again to regenerate JSON.");
  }

  return (
    <section className="runner-layout">
      <ToolActionProposalPanel
        actionType={actionType}
        activeCommandRun={activeCommandRun}
        activeProject={activeProject}
        attachedTaskId={attachedTaskId}
        command={command}
        commandCancellationReadiness={commandCancellationReadiness}
        commandTimeoutMs={commandTimeoutMs}
        contentPreview={contentPreview}
        cwd={cwd}
        formMessage={formMessage}
        isLoopRunning={isLoopRunning}
        latestValidationResult={latestAttachedTaskCommandResult ?? latestCommandResult}
        latestReadResult={latestReadResult}
        loopGoal={loopGoal}
        loopMessage={loopMessage}
        loopRuns={loopRuns}
        normalizedCommandTimeoutMs={normalizedCommandTimeoutMs}
        onActionTypeChange={setActionType}
        onAttachedTaskChange={setAttachedTaskId}
        onApplyCommandPreset={applyCommandPreset}
        onCommandChange={setCommand}
        onCommandTimeoutMsChange={setCommandTimeoutMs}
        onContentPreviewChange={setContentPreview}
        onCwdChange={setCwd}
        onLoopGoalChange={setLoopGoal}
        onPathChange={setPath}
        onReasonChange={setReason}
        onRunBoundedAgentLoop={runBoundedAgentLoop}
        onSubmitProposal={submitProposal}
        onTitleChange={setTitle}
        path={path}
        reason={reason}
        title={title}
        tasks={projectTasks}
        validationCommandPresets={validationCommandPresets}
      />

      <CodeRunnerActivityPanel
        actions={actions}
        tasks={projectTasks}
        activeCommandRun={activeCommandRun}
        backendAvailable={backendAvailable}
        commandHistoryFilter={commandHistoryFilter}
        commandResults={commandResults}
        commandRunStatus={commandRunStatus}
        diffMessage={diffMessage}
        diffPath={diffPath}
        diffPreview={diffPreview}
        executionMessage={executionMessage}
        filteredCommandResults={filteredCommandResults}
        latestCommandResult={latestCommandResult}
        latestReadResult={latestReadResult}
        loopResponse={loopResponse}
        loopReview={loopReview}
        onCommandHistoryFilterChange={setCommandHistoryFilter}
        onExecuteCommandAction={executeCommandAction}
        onExecuteTemplateBatchAction={executeTemplateBatchAction}
        onExecuteReadAction={executeReadAction}
        onExecuteWriteAction={executeWriteAction}
        onFinalConfirmWrite={finalConfirmWrite}
        onPrepareCorrectionPrompt={prepareCorrectionPrompt}
        onPreviewWriteDiff={previewWriteDiff}
        onQueueLoopProposals={queueLoopProposals}
        onResolveAction={resolveAction}
      />
    </section>
  );
}

function OutputCenterPage({
  brain,
  activeProject,
}: {
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
}) {
  const [activeDocument, setActiveDocument] = useState<OutputDocumentId>("report");
  const [extraArtifact, setExtraArtifact] = useState("");
  const [exportMessage, setExportMessage] = useState("");

  if (!activeProject) {
    return <PlaceholderPage page="output" />;
  }

  const report = generateFinalReport(brain, activeProject);
  const readme = generateReadmeDraft(activeProject);
  const changelog = generateChangelog(brain, activeProject);
  const artifacts = createDefaultArtifacts(activeProject);
  const extraWarning = getArtifactWarning(extraArtifact);
  const documentMap = {
    report,
    readme,
    changelog,
  };
  const filenameMap = {
    report: "final-report.md",
    readme: "README.generated.md",
    changelog: "CHANGELOG.generated.md",
  };

  function exportMarkdown() {
    downloadMarkdown(filenameMap[activeDocument], documentMap[activeDocument]);
    setExportMessage(`Downloaded ${filenameMap[activeDocument]} locally.`);
  }

  return (
    <OutputCenterView
      activeDocument={activeDocument}
      artifacts={artifacts}
      documentMap={documentMap}
      exportMessage={exportMessage}
      extraArtifact={extraArtifact}
      extraWarning={extraWarning}
      onActiveDocumentChange={setActiveDocument}
      onExportMarkdown={exportMarkdown}
      onExtraArtifactChange={setExtraArtifact}
    />
  );
}

function SettingsPage({
  brain,
  runtimeStatus,
  storageMode,
  storageModeStatus,
  lastProjectBrainWriteAt,
  settings,
  onSettingsChange,
  onStorageModeChange,
  setRuntimeStatus,
}: {
  brain: ProjectBrainState;
  runtimeStatus: RuntimeStatus;
  storageMode: ProjectBrainStorageModeSettings;
  storageModeStatus: RuntimeStatus;
  lastProjectBrainWriteAt: string;
  settings: LocalModelSettings;
  onSettingsChange: (settings: LocalModelSettings) => void;
  onStorageModeChange: (mode: ProjectBrainStorageMode) => void;
  setRuntimeStatus: (status: RuntimeStatus) => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [healthResult, setHealthResult] = useState("");
  const [backendResult, setBackendResult] = useState("");
  const [storageResult, setStorageResult] = useState<NativeStorageStatus | null>(null);
  const [storageSummary, setStorageSummary] = useState<ProjectBrainStorageSummary | null>(null);
  const [exportResult, setExportResult] = useState<ProjectBrainExportResult | null>(null);
  const [inspectionResult, setInspectionResult] = useState<ProjectBrainSqliteInspection | null>(
    null,
  );
  const [sqliteSnapshot, setSqliteSnapshot] = useState<ProjectBrainSqliteSnapshot | null>(null);
  const [backupText, setBackupText] = useState("");
  const [backupPreview, setBackupPreview] = useState<BackupPreviewResult | null>(null);
  const [localBackupExported, setLocalBackupExported] = useState(false);
  const [sqliteBackupExported, setSqliteBackupExported] = useState(false);
  const [storageMessage, setStorageMessage] = useState("");
  const [diagnostic, setDiagnostic] = useState<ReturnType<typeof diagnoseLocalAiError> | null>(
    null,
  );
  const [isChecking, setIsChecking] = useState(false);
  const [isModelTesting, setIsModelTesting] = useState(false);
  const [modelList, setModelList] = useState<OllamaModelMetadata[]>([]);
  const [modelListMessage, setModelListMessage] = useState("");
  const [selectedModelTestResult, setSelectedModelTestResult] = useState("");
  const [isStorageChecking, setIsStorageChecking] = useState(false);
  const endpointIsLocal = isLocalEndpoint(draft.endpointUrl);
  const startupCommand = getRuntimeStartupCommand(draft.runtime, draft.modelName);
  const localBrainCounts = countProjectBrainRecords(brain);
  const parity = storageSummary ? compareProjectBrainCounts(localBrainCounts, storageSummary.counts) : null;
  const snapshotParity = sqliteSnapshot
    ? compareProjectBrainCounts(localBrainCounts, sqliteSnapshot.snapshotCounts)
    : null;
  const snapshotComparison = sqliteSnapshot
    ? compareProjectBrainSnapshots(brain, sqliteSnapshot.snapshot)
    : null;
  const storageModeGuard = getStorageModeGuard({
    storageResult,
    exportResult,
    inspectionResult,
    parity,
    sqliteSnapshot,
    snapshotComparison,
    localBackupExported,
    sqliteBackupExported,
    backupPreview,
  });
  function updateDraft<K extends keyof LocalModelSettings>(key: K, value: LocalModelSettings[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function saveDraft() {
    onSettingsChange(draft);
    setHealthResult("Settings saved locally.");
  }

  function applyRuntime(presetId: string) {
    const preset = runtimePresets.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }

    const nextDraft = applyRuntimePreset(draft, preset);
    setDraft(nextDraft);
    onSettingsChange(nextDraft);
    setHealthResult(`${preset.label} preset applied locally.`);
  }

  function applyModelProfile(profileId: string) {
    const preset = modelProfilePresets.find((item) => item.id === profileId);
    if (!preset) {
      return;
    }

    const nextDraft = applyModelProfilePreset(draft, preset);
    setDraft(nextDraft);
    onSettingsChange(nextDraft);
    setHealthResult(`${preset.label} model profile applied locally.`);
  }

  async function runHealthCheck() {
    const normalized = normalizeSettings(draft);
    onSettingsChange(normalized);
    setIsChecking(true);
    setHealthResult("");
    setDiagnostic(null);
    setRuntimeStatus({
      state: "checking",
      message:
        getLocalAiRuntimePath() === "tauri-proxy"
          ? "Checking local endpoint through Tauri proxy"
          : "Checking local endpoint through browser fetch",
    });

    try {
      const result = await healthCheck(normalized);
      setHealthResult(result);
      setRuntimeStatus({
        state: "ready",
        message:
          getLocalAiRuntimePath() === "tauri-proxy"
            ? "Local endpoint ready through Tauri proxy"
            : "Local endpoint ready through browser fetch",
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown health check error.";
      const nextDiagnostic = diagnoseLocalAiError(caught, normalized);
      setHealthResult(message);
      setDiagnostic(nextDiagnostic);
      setRuntimeStatus({ state: "error", message: "Health check failed" });
    } finally {
      setIsChecking(false);
    }
  }

  async function refreshOllamaModels() {
    const normalized = normalizeSettings({ ...draft, runtime: "ollama" });
    onSettingsChange(normalized);
    setDraft(normalized);
    setIsChecking(true);
    setModelListMessage("Checking Ollama and listing installed models...");
    setSelectedModelTestResult("");
    setDiagnostic(null);
    setRuntimeStatus({ state: "checking", message: "Checking Ollama runtime" });

    try {
      const health = await healthCheck(normalized);
      const models = await listInstalledOllamaModels(normalized);
      setModelList(models);
      if (models.length === 0) {
        setModelListMessage("Ollama is available, but no installed models were returned.");
        setRuntimeStatus({ state: "warning", message: "No Ollama models installed" });
        return;
      }
      const selectedExists = models.some((model) => model.id === normalized.modelName);
      setModelListMessage(
        selectedExists
          ? `${health} ${models.length} installed model${models.length === 1 ? "" : "s"} found.`
          : `${health} Saved model '${normalized.modelName}' is not installed. Select an installed model before sending.`,
      );
      setRuntimeStatus({
        state: selectedExists ? "ready" : "warning",
        message: selectedExists ? `Ollama ready: ${normalized.modelName}` : "Saved Ollama model not installed",
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown Ollama model refresh error.";
      setModelList([]);
      setModelListMessage(message);
      setDiagnostic(diagnoseLocalAiError(caught, normalized));
      setRuntimeStatus({ state: "error", message: "Ollama refresh failed" });
    } finally {
      setIsChecking(false);
    }
  }

  async function runSelectedModelTest() {
    const normalized = normalizeSettings({ ...draft, runtime: "ollama" });
    onSettingsChange(normalized);
    setDraft(normalized);
    setIsModelTesting(true);
    setSelectedModelTestResult("");
    setRuntimeStatus({ state: "checking", message: "Testing selected Ollama model" });

    try {
      const result = await testSelectedOllamaModel(normalized);
      setSelectedModelTestResult(`Selected-model test succeeded: ${result.slice(0, 160)}`);
      setRuntimeStatus({ state: "ready", message: `Selected model ready: ${normalized.modelName}` });
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : typeof caught === "string"
            ? caught
            : "Unknown selected-model test error.";
      setSelectedModelTestResult(message);
      setRuntimeStatus({ state: "error", message: "Selected-model test failed" });
    } finally {
      setIsModelTesting(false);
    }
  }

  async function runBackendStatusCheck() {
    setBackendResult("Checking Tauri backend...");

    try {
      const status = await getBackendStatus();
      setBackendResult(
        `Backend ready: ${status.backendReady}. Local only: ${status.localOnly}. Tool execution enabled: ${status.toolExecutionEnabled}. Runtime: ${
          isTauriRuntime() ? "Tauri desktop" : "browser preview"
        }.`,
      );
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown backend status error.";
      setBackendResult(message);
    }
  }

  async function runStorageStatusCheck() {
    setIsStorageChecking(true);
    setStorageMessage("Checking native Project Brain storage...");

    try {
      const status = await getProjectBrainStorageStatus();
      const summary = await getProjectBrainSqliteSummary();
      const inspection = await inspectProjectBrainSqlite(5);
      setStorageResult(status);
      setStorageSummary(summary);
      setInspectionResult(inspection);
      setStorageMessage(status.message);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown storage status error.";
      setStorageResult(null);
      setStorageSummary(null);
      setInspectionResult(null);
      setStorageMessage(message);
    } finally {
      setIsStorageChecking(false);
    }
  }

  async function initializeStorage() {
    setIsStorageChecking(true);
    setStorageMessage("Initializing SQLite Project Brain storage...");

    try {
      const status = await initProjectBrainStorage();
      const summary = await getProjectBrainSqliteSummary();
      const inspection = await inspectProjectBrainSqlite(5);
      setStorageResult(status);
      setStorageSummary(summary);
      setInspectionResult(inspection);
      setStorageMessage(status.message);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown storage init error.";
      setStorageResult(null);
      setStorageSummary(null);
      setInspectionResult(null);
      setStorageMessage(message);
    } finally {
      setIsStorageChecking(false);
    }
  }

  async function exportLocalBrainSnapshot() {
    setIsStorageChecking(true);
    setStorageMessage("Exporting localStorage Project Brain snapshot to SQLite...");
    setExportResult(null);

    try {
      const result = await exportProjectBrainToSqlite(brain);
      const summary = await getProjectBrainSqliteSummary();
      const inspection = await inspectProjectBrainSqlite(5);
      setExportResult(result);
      setStorageSummary(summary);
      setInspectionResult(inspection);
      setStorageResult({
        storageReady: result.storageReady,
        sqliteReady: true,
        dbPath: result.dbPath,
        schemaVersion: result.schemaVersion,
        tableCount: 9,
        message: result.message,
      });
      setStorageMessage(result.message);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown Project Brain export error.";
      setStorageMessage(message);
    } finally {
      setIsStorageChecking(false);
    }
  }

  async function inspectSqliteStorage() {
    setIsStorageChecking(true);
    setStorageMessage("Inspecting SQLite Project Brain records...");

    try {
      const inspection = await inspectProjectBrainSqlite(5);
      setInspectionResult(inspection);
      setStorageSummary({
        storageReady: inspection.storageReady,
        dbPath: inspection.dbPath,
        schemaVersion: inspection.schemaVersion,
        counts: inspection.counts,
        message: inspection.message,
      });
      setStorageMessage(inspection.message);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown SQLite inspection error.";
      setInspectionResult(null);
      setStorageMessage(message);
    } finally {
      setIsStorageChecking(false);
    }
  }

  async function loadSqliteSnapshotPreview() {
    setIsStorageChecking(true);
    setStorageMessage("Loading SQLite Project Brain snapshot preview...");

    try {
      const result = await loadProjectBrainSqlitePreviewSnapshot(500);
      setSqliteSnapshot(result);
      setStorageSummary({
        storageReady: result.storageReady,
        dbPath: result.dbPath,
        schemaVersion: result.schemaVersion,
        counts: result.counts,
        message: result.message,
      });
      setStorageMessage(result.message);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unknown SQLite snapshot load error.";
      setSqliteSnapshot(null);
      setStorageMessage(message);
    } finally {
      setIsStorageChecking(false);
    }
  }

  function downloadSqliteComparisonReport() {
    if (!snapshotComparison || !sqliteSnapshot) {
      setStorageMessage("Load a SQLite snapshot before downloading a comparison report.");
      return;
    }

    downloadMarkdown(
      "project-brain-sqlite-comparison.md",
      generateProjectBrainComparisonReport({
        localCounts: localBrainCounts,
        sqliteSnapshot,
        comparison: snapshotComparison,
      }),
    );
    setStorageMessage("SQLite comparison report downloaded.");
  }

  function exportLocalStorageBackup() {
    downloadJson("cluex-project-brain-localStorage-backup.json", createProjectBrainBackup(brain, "localStorage"));
    setLocalBackupExported(true);
    setStorageMessage("localStorage Project Brain backup downloaded.");
  }

  function exportSqliteSnapshotBackup() {
    if (!sqliteSnapshot) {
      setStorageMessage("Load a SQLite snapshot before exporting a SQLite backup.");
      return;
    }

    downloadJson(
      "cluex-project-brain-sqlite-snapshot-backup.json",
      createProjectBrainBackup(sqliteSnapshot.snapshot, "sqliteSnapshot"),
    );
    setSqliteBackupExported(true);
    setStorageMessage("SQLite snapshot backup downloaded.");
  }

  function previewBackupJson() {
    setBackupPreview(validateProjectBrainBackupText(backupText));
  }

  function enableSqliteReadMode() {
    if (!storageModeGuard.ready) {
      setStorageMessage(storageModeGuard.message);
      return;
    }

    onStorageModeChange("sqlite-read");
    setStorageMessage("SQLite read mode enabled. Project Brain writes are blocked until you switch back to localStorage.");
  }

  async function enableSqliteSourceOfTruth() {
    if (!storageModeGuard.ready) {
      setStorageMessage(storageModeGuard.message);
      return;
    }

    setStorageMessage("Migrating localStorage Project Brain into SQLite...");
    const result = await migrateLocalStorageToSqliteIfAvailable();
    if (result.mode !== "sqlite") {
      setStorageMessage(`Migration warning: ${result.warning ?? "SQLite unavailable."}`);
      return;
    }

    onStorageModeChange("sqlite");
    setStorageMessage("SQLite source-of-truth enabled. localStorage backup was left untouched.");
  }

  function useLocalStorageMode() {
    onStorageModeChange("localStorage");
    setStorageMessage("Project Brain source set to localStorage.");
  }

  return (
    <section className="settings-grid">
      <LocalModelEndpointPanel
        backendResult={backendResult}
        diagnostic={diagnostic}
        draft={draft}
        endpointIsLocal={endpointIsLocal}
        healthResult={healthResult}
        isChecking={isChecking}
        isModelTesting={isModelTesting}
        modelList={modelList}
        modelListMessage={modelListMessage}
        selectedModelTestResult={selectedModelTestResult}
        onRefreshModels={refreshOllamaModels}
        onRunBackendStatusCheck={runBackendStatusCheck}
        onRunHealthCheck={runHealthCheck}
        onRunSelectedModelTest={runSelectedModelTest}
        onSaveDraft={saveDraft}
        onUpdateDraft={updateDraft}
        runtimeStatus={runtimeStatus}
      />
      <ProjectBrainStoragePanel
        backupPreview={backupPreview}
        backupText={backupText}
        exportResult={exportResult}
        formatBackupCounts={(state) => formatProjectBrainCounts(countProjectBrainRecords(state))}
        inspectionResult={inspectionResult}
        isStorageChecking={isStorageChecking}
        localBrainCounts={localBrainCounts}
        lastProjectBrainWriteAt={lastProjectBrainWriteAt}
        onBackupTextChange={setBackupText}
        onDownloadSqliteComparisonReport={downloadSqliteComparisonReport}
        onEnableSqliteReadMode={enableSqliteReadMode}
        onEnableSqliteSourceOfTruth={enableSqliteSourceOfTruth}
        onExportLocalBrainSnapshot={exportLocalBrainSnapshot}
        onExportLocalStorageBackup={exportLocalStorageBackup}
        onExportSqliteSnapshotBackup={exportSqliteSnapshotBackup}
        onInitializeStorage={initializeStorage}
        onInspectSqliteStorage={inspectSqliteStorage}
        onLoadSqliteSnapshotPreview={loadSqliteSnapshotPreview}
        onPreviewBackupJson={previewBackupJson}
        onRunStorageStatusCheck={runStorageStatusCheck}
        onUseLocalStorageMode={useLocalStorageMode}
        parity={parity}
        snapshotComparison={snapshotComparison}
        snapshotParity={snapshotParity}
        sqliteSnapshot={sqliteSnapshot}
        storageMessage={storageMessage}
        storageMode={storageMode}
        storageModeGuard={storageModeGuard}
        storageModeStatus={storageModeStatus}
        storageResult={storageResult}
        storageSummary={storageSummary}
      />
      <AccessPolicyPanel
        accessProfileId={draft.accessProfileId}
        onAccessProfileChange={(profileId) => updateDraft("accessProfileId", profileId)}
      />
      <ReleaseReadinessPanel />
      <DefaultGuardrailsPanel />
      <SettingsPresetPanels
        getRuntimeTroubleshooting={getRuntimeTroubleshooting}
        modelProfilePresets={modelProfilePresets}
        onApplyModelProfile={applyModelProfile}
        onApplyRuntime={applyRuntime}
        runtime={draft.runtime}
        runtimePresets={runtimePresets}
        startupCommand={startupCommand}
      />
    </section>
  );
}

type CommandRunState = {
  projectId: string;
  actionId: string;
  command: string;
  startedAt: string;
  timeoutMs: number;
} | null;

async function guardWriteExecutionAgainstDrift(input: {
  action: ToolActionProposal;
  fileChanges: FileChangeProposal[];
  projectRoot: string;
}): Promise<
  | { mode: "proceed" }
  | { mode: "reconciled"; message: string }
  | { mode: "blocked"; message: string }
> {
  const change = input.fileChanges.find((item) => item.id === `file_change_${input.action.id}`);
  if (!change || !input.action.path) {
    return { mode: "proceed" };
  }

  try {
    const observed = await readTextFile({
      projectRoot: input.projectRoot,
      path: input.action.path,
    });
    return evaluateWriteExecutionAgainstBaseline({
      change,
      observation: { exists: true, content: observed.content },
    });
  } catch (caught) {
    return evaluateWriteExecutionAgainstBaseline({
      change,
      observation: {
        exists: false,
        errorKind: classifyFileObservationError(caught),
      },
    });
  }
}

function classifyFileObservationError(caught: unknown): FileObservationErrorKind {
  const message = caught instanceof Error ? caught.message.toLowerCase() : String(caught).toLowerCase();
  if (
    message.includes("not found") ||
    message.includes("cannot find") ||
    message.includes("no such file") ||
    message.includes("path does not exist") ||
    message.includes("os error 2")
  ) {
    return "not_found";
  }
  if (message.includes("permission") || message.includes("access denied")) {
    return "permission_denied";
  }
  if (message.includes("directory")) {
    return "is_directory";
  }
  if (message.includes("utf") || message.includes("encoding")) {
    return "invalid_encoding";
  }
  if (message.includes("io") || message.includes("i/o")) {
    return "io_error";
  }
  return "unknown";
}

function normalizeComparableRootPath(rootPath: string): string {
  return rootPath.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

function formatCommandOutput(result: RunCommandResponse): string {
  return [
    `cwd: ${result.cwd}`,
    `command: ${result.command}`,
    `exitCode: ${result.exitCode ?? "none"}`,
    `durationMs: ${result.durationMs}`,
    `timedOut: ${result.timedOut ? "yes" : "no"}`,
    `policy.kind: ${result.commandPolicy.kind}`,
    `policy.risk: ${result.commandPolicy.risk}`,
    `policy.allowedInApproveForMe: ${result.commandPolicy.allowedInApproveForMe ? "yes" : "no"}`,
    `policy.requiresExplicitApproval: ${
      result.commandPolicy.requiresExplicitApproval ? "yes" : "no"
    }`,
    `outputTruncated: ${result.outputTruncated ? "yes" : "no"}`,
    `maxOutputBytes: ${result.maxOutputBytes}`,
    "",
    "stdout:",
    result.stdout || "(empty)",
    "",
    "stderr:",
    result.stderr || "(empty)",
  ].join("\n");
}

function getToolExecutionGuardMessage(action: ToolActionProposal): string {
  if (action.permissionDecision === "block") {
    return getPolicyGuardMessage(action);
  }

  if (action.status === "pending") {
    return "Action requires approval before execution.";
  }

  if (action.status === "rejected") {
    return "Rejected action cannot execute.";
  }

  if (action.status === "blocked") {
    return "Blocked action cannot execute.";
  }

  if (action.type === "write_file") {
    return "Write action requires diff preview and final confirmation before execution.";
  }

  return getPolicyGuardMessage(action);
}
