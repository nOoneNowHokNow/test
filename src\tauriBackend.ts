import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  BackendStatus,
  NativeStorageStatus,
  ProjectBrainExportResult,
  ProjectBrainState,
  ProjectBrainStorageSummary,
  ProjectBrainSqliteInspection,
  ProjectBrainSqliteSnapshot,
  ProjectScaffoldResult,
  ProjectTemplateFile,
  ProjectFileEntry,
  ProjectFileListResponse,
  ReadFileResponse,
  RunCommandResponse,
  AgentRunRecord,
  FileChangeProposal,
  LocalModelSettings,
  LocalModelProxyResponse,
  ModelArtifactRecord,
  RunAuditEvent,
  ValidationResultRecord,
  ValidationPlanRecoverySummary,
  ValidationPlanRecord,
  ValidationPlanCommandRecord,
  ToolActionProposal,
  ToolExecutionResult,
  WriteFileResponse,
} from "./types";
import type { RepoMap } from "./projectIntelligence";
import { canPassPolicyDecision } from "./policyGuards";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getBackendStatus(): Promise<BackendStatus> {
  ensureTauriRuntime();
  return invoke<BackendStatus>("backend_status");
}

export type SystemResourceSnapshot = {
  availableMemoryBytes: number;
  capturedAtUnixMs: number;
  source: string;
  totalMemoryBytes: number;
};

export async function getSystemResourceSnapshot(): Promise<SystemResourceSnapshot> {
  ensureTauriRuntime();
  return invoke<SystemResourceSnapshot>("system_resource_snapshot");
}

export async function getTask02SmokeHooksStatus(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>("task02_smoke_hooks_status");
}

export async function localModelHealthCheck(
  settings: LocalModelSettings,
): Promise<LocalModelProxyResponse> {
  ensureTauriRuntime();
  return invoke<LocalModelProxyResponse>("local_model_health_check", {
    runtime: settings.runtime,
    endpointUrl: settings.endpointUrl,
    modelName: settings.modelName,
    allowExternalEndpoint: settings.allowExternalEndpoint,
  });
}

export async function localModelChatCompletion(input: {
  settings: LocalModelSettings;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
}): Promise<LocalModelProxyResponse> {
  ensureTauriRuntime();
  return invoke<LocalModelProxyResponse>("local_model_chat_completion", {
    request: {
      runtime: input.settings.runtime,
      endpointUrl: input.settings.endpointUrl,
      modelName: input.settings.modelName,
      messages: input.messages,
      temperature: input.settings.temperature,
      maxOutputTokens: input.settings.maxOutputTokens,
      allowExternalEndpoint: input.settings.allowExternalEndpoint,
    },
  });
}

export type OllamaNativeHealthResponse = {
  diagnosticSummary?: string;
  endpoint: string;
  errorCode?: string;
  safeMessage?: string;
  state: string;
  version?: string;
};

export type OllamaNativeModelMetadata = {
  details?: {
    family?: string;
    format?: string;
    parameterSize?: string;
    quantizationLevel?: string;
  };
  digest?: string;
  id: string;
  modifiedAt?: string;
  name: string;
  sizeBytes?: number;
};

export type OllamaNativeModelListResponse = {
  endpoint: string;
  models: OllamaNativeModelMetadata[];
};

export type OllamaNativeStreamEvent = {
  content?: string;
  diagnosticSummary?: string;
  errorCode?: string;
  eventType: "content" | "error";
  requestId: string;
  retryable?: boolean;
  safeMessage?: string;
};

export type OllamaNativeChatTerminal = {
  diagnosticSummary?: string;
  errorCode?: string;
  firstTokenLatencyMs?: number;
  outcome: "completed" | "cancelled" | "first_token_timeout" | "total_timeout" | "failed";
  requestId: string;
  retryable?: boolean;
  safeMessage?: string;
  totalDurationMs: number;
};

export async function ollamaHealthCheck(endpointUrl: string): Promise<OllamaNativeHealthResponse> {
  ensureTauriRuntime();
  return invoke<OllamaNativeHealthResponse>("ollama_health_check", { endpointUrl });
}

export async function ollamaListModels(endpointUrl: string): Promise<OllamaNativeModelListResponse> {
  ensureTauriRuntime();
  return invoke<OllamaNativeModelListResponse>("ollama_list_models", { endpointUrl });
}

export async function ollamaStreamChat(input: {
  endpointUrl: string;
  firstTokenTimeoutMs?: number;
  maxOutputTokens: number;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  modelName: string;
  requestId: string;
  temperature: number;
  totalTimeoutMs?: number;
}): Promise<OllamaNativeChatTerminal> {
  ensureTauriRuntime();
  return invoke<OllamaNativeChatTerminal>("ollama_stream_chat", {
    request: {
      endpointUrl: input.endpointUrl,
      firstTokenTimeoutMs: input.firstTokenTimeoutMs,
      maxOutputTokens: input.maxOutputTokens,
      messages: input.messages,
      modelName: input.modelName,
      requestId: input.requestId,
      temperature: input.temperature,
      totalTimeoutMs: input.totalTimeoutMs,
    },
  });
}

export async function ollamaCancelRequest(requestId: string): Promise<boolean> {
  ensureTauriRuntime();
  return invoke<boolean>("ollama_cancel_request", { requestId });
}

export async function listenToOllamaStream(
  handler: (event: OllamaNativeStreamEvent) => void,
): Promise<() => void> {
  ensureTauriRuntime();
  return listen<OllamaNativeStreamEvent>("cluex-ollama-stream", (event) => handler(event.payload));
}

export async function readTextFile(input: {
  projectRoot: string;
  path: string;
  maxBytes?: number;
}): Promise<ReadFileResponse> {
  ensureTauriRuntime();
  return invoke<ReadFileResponse>("read_text_file", {
    projectRoot: input.projectRoot,
    path: input.path,
    maxBytes: input.maxBytes,
  });
}

export async function writeTextFile(input: {
  projectRoot: string;
  path: string;
  content: string;
}): Promise<WriteFileResponse> {
  ensureTauriRuntime();
  return invoke<WriteFileResponse>("write_text_file", {
    projectRoot: input.projectRoot,
    path: input.path,
    content: input.content,
  });
}

export async function createProjectDirectory(projectRoot: string): Promise<ProjectScaffoldResult> {
  ensureTauriRuntime();
  return invoke<ProjectScaffoldResult>("create_project_directory", { projectRoot });
}

export async function writeProjectTemplateFiles(input: {
  allowOverwrite?: boolean;
  directories: string[];
  files: ProjectTemplateFile[];
  projectRoot: string;
}): Promise<ProjectScaffoldResult> {
  ensureTauriRuntime();
  return invoke<ProjectScaffoldResult>("write_project_template_files", {
    allowOverwrite: input.allowOverwrite ?? false,
    directories: input.directories,
    files: input.files,
    projectRoot: input.projectRoot,
  });
}

export async function getCluexToolRoot(): Promise<string> {
  ensureTauriRuntime();
  return invoke<string>("get_cluex_tool_root");
}

export async function runProjectCommand(input: {
  proposalId: string;
  projectId: string;
  runId: string;
  actionId?: string;
  validationPlanId?: string;
  rootResolutionRevision?: string;
  indexRevision?: string;
  projectRoot: string;
  cwd: string;
  executable: string;
  argv: string[];
  environmentPolicyId?: string;
  explicitApproval?: boolean;
  timeoutMs?: number;
  maxOutputBytes?: number;
}): Promise<RunCommandResponse> {
  ensureTauriRuntime();
  return invoke<RunCommandResponse>("run_project_command", {
    request: {
      proposalId: input.proposalId,
      projectId: input.projectId,
      runId: input.runId,
      actionId: input.actionId,
      validationPlanId: input.validationPlanId,
      rootResolutionRevision: input.rootResolutionRevision,
      indexRevision: input.indexRevision,
      projectRoot: input.projectRoot,
      cwd: input.cwd,
      executable: input.executable,
      argv: input.argv,
      environmentPolicyId: input.environmentPolicyId,
      explicitApproval: input.explicitApproval ?? false,
      timeoutMs: input.timeoutMs,
      maxOutputBytes: input.maxOutputBytes,
    },
  });
}

export async function listProjectFiles(projectRoot: string, toolRoot?: string): Promise<ProjectFileListResponse> {
  ensureTauriRuntime();
  return invoke<ProjectFileListResponse>("list_project_files", { projectRoot, toolRoot });
}

export async function loadProjectIndexSnapshot(input: {
  projectId: string;
  rootResolutionRevision: string;
}): Promise<RepoMap | null> {
  ensureTauriRuntime();
  return invoke<RepoMap | null>("load_project_index_snapshot", input);
}

export async function saveProjectIndexSnapshot(repoMap: RepoMap): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_project_index_snapshot", { repoMap });
}

export async function getProjectBrainStorageStatus(): Promise<NativeStorageStatus> {
  ensureTauriRuntime();
  return invoke<NativeStorageStatus>("project_brain_storage_status");
}

export async function initProjectBrainStorage(): Promise<NativeStorageStatus> {
  ensureTauriRuntime();
  return invoke<NativeStorageStatus>("init_project_brain_storage");
}

export async function getProjectBrainSqliteSummary(): Promise<ProjectBrainStorageSummary> {
  ensureTauriRuntime();
  return invoke<ProjectBrainStorageSummary>("project_brain_sqlite_summary");
}

export async function exportProjectBrainToSqlite(
  snapshot: ProjectBrainState,
): Promise<ProjectBrainExportResult> {
  ensureTauriRuntime();
  return invoke<ProjectBrainExportResult>("export_project_brain_to_sqlite", { snapshot });
}

export async function inspectProjectBrainSqlite(
  limit = 5,
): Promise<ProjectBrainSqliteInspection> {
  ensureTauriRuntime();
  return invoke<ProjectBrainSqliteInspection>("inspect_project_brain_sqlite", { limit });
}

export async function loadProjectBrainSqlitePreviewSnapshot(
  limit = 500,
): Promise<ProjectBrainSqliteSnapshot> {
  ensureTauriRuntime();
  return invoke<ProjectBrainSqliteSnapshot>("load_project_brain_sqlite_snapshot", { limit });
}

export async function loadOperationalProjectBrain(): Promise<ProjectBrainState> {
  ensureTauriRuntime();
  return invoke<ProjectBrainState>("load_project_brain");
}

export async function recoverValidationPlansOnStartup(): Promise<ValidationPlanRecoverySummary> {
  ensureTauriRuntime();
  return invoke<ValidationPlanRecoverySummary>("recover_validation_plans_on_startup");
}

export async function saveProjectBrainSnapshot(snapshot: ProjectBrainState): Promise<ProjectBrainExportResult> {
  ensureTauriRuntime();
  return invoke<ProjectBrainExportResult>("save_project_brain_snapshot", { snapshot });
}

export async function saveAgentRun(run: AgentRunRecord): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_agent_run", { run });
}

export async function saveToolActionProposal(action: ToolActionProposal): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_tool_action_proposal", { action });
}

export async function saveToolExecutionResult(result: ToolExecutionResult): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_tool_execution_result", { result });
}

export async function saveRunAuditEvent(event: RunAuditEvent): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_run_audit_event", { event });
}

export async function saveFileChangeProposal(change: FileChangeProposal): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_file_change_proposal", { change });
}

export async function saveValidationResult(result: ValidationResultRecord): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_validation_result", { result });
}

export async function saveValidationPlan(plan: ValidationPlanRecord): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_validation_plan", { plan });
}

export async function saveValidationPlanCommand(command: ValidationPlanCommandRecord): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_validation_plan_command", { command });
}

export async function loadValidationPlan(planId: string): Promise<ValidationPlanRecord | null> {
  ensureTauriRuntime();
  return invoke<ValidationPlanRecord | null>("load_validation_plan", { planId });
}

export async function loadActiveValidationPlanByRun(
  runId: string,
): Promise<ValidationPlanRecord | null> {
  ensureTauriRuntime();
  return invoke<ValidationPlanRecord | null>("load_active_validation_plan_by_run", { runId });
}

export async function loadValidationPlanCommands(
  planId: string,
): Promise<ValidationPlanCommandRecord[]> {
  ensureTauriRuntime();
  return invoke<ValidationPlanCommandRecord[]>("load_validation_plan_commands", { planId });
}

export async function saveModelArtifact(artifact: ModelArtifactRecord): Promise<void> {
  ensureTauriRuntime();
  return invoke<void>("save_model_artifact", { artifact });
}

export async function listProjectRuns(projectId: string): Promise<AgentRunRecord[]> {
  ensureTauriRuntime();
  return invoke<AgentRunRecord[]>("list_project_runs", { projectId });
}

export async function getAgentRun(runId: string): Promise<AgentRunRecord | null> {
  ensureTauriRuntime();
  return invoke<AgentRunRecord | null>("get_agent_run", { runId });
}

export function canExecuteReadAction(action: ToolActionProposal): boolean {
  return (
    action.type === "read_file" &&
    action.status === "approved" &&
    Boolean(action.path) &&
    canPassPolicyDecision(action)
  );
}

function ensureTauriRuntime() {
  if (!isTauriRuntime()) {
    throw new Error("Tauri backend is unavailable in browser preview. Run the desktop app to execute tools.");
  }
}
