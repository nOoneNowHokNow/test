import type { LucideIcon } from "lucide-react";
import type { InternalAgentRoutingMode, InternalTaskIntent } from "./app/visibleModes";

export type PageId =
  | "command"
  | "projects"
  | "history"
  | "workspace"
  | "tasks"
  | "files"
  | "research"
  | "runner"
  | "output"
  | "settings"
  | "settings-release"
  | "settings-sqlite"
  | "settings-backup"
  | "settings-diagnostics";

export type ModeId = InternalTaskIntent | InternalAgentRoutingMode;

export type TaskIntent = "ask" | "code";

export type ProjectTemplateId =
  | "empty"
  | "static_html"
  | "react_vite_ts"
  | "node_api"
  | "python_fastapi"
  | "tauri_react";

export type NavigationItem = {
  id: PageId;
  label: string;
  icon: LucideIcon;
};

export type ModeItem = {
  id: ModeId;
  label: string;
  description: string;
  riskHint?: "low" | "medium" | "high";
};

export type RuntimeType =
  | "openai-compatible"
  | "ollama"
  | "lm-studio"
  | "llama-cpp"
  | "koboldcpp";

export type LocalModelRoleNameMap = {
  router?: string;
  requirement_reasoner?: string;
  planner?: string;
  coder?: string;
  test_analyzer?: string;
  reviewer?: string;
  summary?: string;
};

export type LocalModelRoleProfileSettings = {
  roleId: "chat" | "planner" | "coder" | "reviewer";
  providerId: RuntimeType;
  modelId: string;
  endpointUrl: string;
  enabled: boolean;
  contextLimit: number;
  outputLimit: number;
  temperature: number;
  firstTokenTimeoutMs: number;
  totalTimeoutMs: number;
  maxAttempts: number;
  memoryClass: "small" | "medium" | "large";
  lastHealthState?: "unknown" | "available" | "degraded" | "unavailable";
  lastHealthMessage?: string;
  updatedAt?: string;
};

export type AccessProfileId = "ask_for_approval" | "approve_for_me" | "full_access";

export type LocalModelSettings = {
  runtime: RuntimeType;
  endpointUrl: string;
  modelName: string;
  roleModelNames?: LocalModelRoleNameMap;
  roleProfiles?: LocalModelRoleProfileSettings[];
  qualityPipelineEnabled?: boolean;
  contextSize: number;
  temperature: number;
  maxOutputTokens: number;
  firstTokenTimeoutMs?: number;
  totalTimeoutMs?: number;
  allowExternalEndpoint: boolean;
  accessProfileId: AccessProfileId;
};

export type RuntimeStatus = {
  state: "idle" | "checking" | "ready" | "warning" | "error";
  message: string;
};

export type LocalModelProxyResponse = {
  runtimePath: "tauri-proxy" | "browser-fetch";
  providerKind: RuntimeType | "openai-compatible";
  endpoint: string;
  modelName: string;
  content: string;
  status: "ok" | "error";
  diagnostic: string;
};

export type ProjectStatus = "planning" | "coding" | "testing" | "done" | "blocked";

export type TaskStatus = "backlog" | "planning" | "in_progress" | "testing" | "done" | "blocked";

export type TaskPriority = "low" | "medium" | "high";

export type TaskRisk = "low" | "medium" | "high";

export type AutomationSchedule = "manual" | "daily" | "weekly";

export type AutomationWorkflow = "local_document_report" | "validation_report";

export type AutomationDefinitionStatus = "draft" | "approval_required" | "active" | "paused" | "archived";

export type AgentRoleId =
  | "planner"
  | "researcher"
  | "coder"
  | "reviewer"
  | "writer"
  | "automator"
  | "deployer";

export type AgentJobStatus = "queued" | "running" | "cancelled" | "done" | "failed";

export type ProjectRecord = {
  id: string;
  name: string;
  description: string;
  rootPath: string;
  status: ProjectStatus;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectTemplateFile = {
  path: string;
  content: string;
  contentHash?: string;
};

export type ProjectScaffoldResult = {
  projectRoot: string;
  createdDirectories: string[];
  createdFiles: string[];
  skippedFiles: string[];
  message: string;
};

export type ConversationRecord = {
  id: string;
  projectId: string;
  title: string;
  mode: ModeId;
  createdAt: string;
  updatedAt: string;
};

export type MessageRecord = {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  model?: string;
  createdAt: string;
};

export type CluexTask = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  mode: ModeId;
  status: TaskStatus;
  priority: TaskPriority;
  risk: TaskRisk;
  ownerRole: string;
  validationCommands: string[];
  resultSummary: string;
  createdAt: string;
  updatedAt: string;
};

export type AutomationDefinitionRecord = {
  id: string;
  projectId: string;
  title: string;
  schedule: AutomationSchedule;
  workflow: AutomationWorkflow;
  status: AutomationDefinitionStatus;
  executionEnabled: false;
  nextRunLabel: string;
  requiredApprovals: string[];
  auditEvents: string[];
  createdAt: string;
  updatedAt: string;
};

export type AgentJobRecord = {
  id: string;
  projectId: string;
  roleId: AgentRoleId;
  title: string;
  goal: string;
  status: AgentJobStatus;
  cancellationReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type RoleEvaluationRecord = {
  id: string;
  projectId: string;
  roleId: AgentRoleId;
  score: number;
  summary: string;
  evidence: string[];
  createdAt: string;
};

export type ActivityEvent = {
  id: string;
  projectId: string;
  taskId?: string;
  eventType:
    | "project_created"
    | "project_opened"
    | "plan_created"
    | "task_created"
    | "task_updated"
    | "message_saved"
    | "model_error"
    | "tool_action_requested"
    | "tool_action_approved"
    | "tool_action_rejected"
    | "tool_action_blocked"
    | "tool_action_previewed"
    | "tool_action_final_confirmed"
    | "tool_action_executed"
    | "tool_action_failed"
    | "file_change_proposed"
    | "file_change_applied"
    | "file_change_failed"
    | "agent_loop_run"
    | "automation_definition_created"
    | "agent_job_queued"
    | "agent_job_cancelled"
    | "role_evaluation_recorded"
    | "user_approval"
    | "user_rejection";
  summary: string;
  payload?: Record<string, unknown>;
  createdAt: string;
};

export type ProjectBrainState = {
  projects: ProjectRecord[];
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  tasks: CluexTask[];
  activityEvents: ActivityEvent[];
  toolActions: ToolActionProposal[];
  toolResults: ToolExecutionResult[];
  agentLoopRuns: AgentLoopRunRecord[];
  agentRuns: AgentRunRecord[];
  runAuditEvents: RunAuditEvent[];
  fileChangeProposals: FileChangeProposal[];
  validationResults: ValidationResultRecord[];
  modelArtifacts: ModelArtifactRecord[];
  automationDefinitions: AutomationDefinitionRecord[];
  agentJobs: AgentJobRecord[];
  roleEvaluations: RoleEvaluationRecord[];
};

export type ToolActionType = "read_file" | "write_file" | "run_command" | "template_batch";

export type ToolActionPermissionDecision = "allow" | "ask" | "block";

export type ToolActionPermissionRisk = "low" | "medium" | "high" | "critical";

export type ToolActionStatus =
  | "pending"
  | "approved"
  | "previewed"
  | "final_confirmed"
  | "executed"
  | "failed"
  | "rejected"
  | "blocked";

export type CommandExecutionStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "executing"
  | "succeeded"
  | "failed"
  | "timed_out"
  | "unavailable"
  | "cancelled"
  | "interrupted"
  | "rejected";

export type ToolActionProposal = {
  id: string;
  projectId: string;
  runId?: string;
  taskId?: string;
  type: ToolActionType;
  title: string;
  path?: string;
  rawPath?: string;
  displayPath?: string;
  projectRoot?: string;
  cwd?: string;
  command?: string;
  executable?: string;
  argv?: string[];
  actionId?: string;
  validationPlanId?: string;
  rootResolutionRevision?: string;
  indexRevision?: string;
  environmentPolicyId?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  riskClass?: CommandRisk;
  riskReasons?: string[];
  grounding?: string[];
  templateId?: ProjectTemplateId;
  templateVersion?: string;
  templateVariables?: Record<string, string>;
  plannedFiles?: string[];
  plannedContentHashes?: Record<string, string>;
  observedContentHashes?: Record<string, string>;
  templateDirectories?: string[];
  stagingDirectory?: string;
  cleanupStatus?: "not_needed" | "attempted" | "failed" | "completed";
  publicationResult?: "not_started" | "published" | "destination_conflict" | "failed" | "inconsistent";
  validationResultId?: string;
  recoveryStatus?: "not_needed" | "waiting_for_approval" | "interrupted" | "reconciled" | "conflict";
  batchExecutionStatus?:
    | "planned"
    | "pending_approval"
    | "approved"
    | "staging"
    | "ready_to_publish"
    | "published"
    | "observed"
    | "succeeded"
    | "failed"
    | "rejected"
    | "interrupted";
  executionAttempt?: number;
  executionStatus?: CommandExecutionStatus;
  lastExecutionResultId?: string;
  approvedAt?: string;
  updatedAt?: string;
  startedAt?: string;
  finishedAt?: string;
  contentPreview?: string;
  reason: string;
  status: ToolActionStatus;
  validationMessage: string;
  permissionProfileId?: AccessProfileId;
  permissionCapability?: string;
  permissionDecision?: ToolActionPermissionDecision;
  permissionRisk?: ToolActionPermissionRisk;
  permissionReasons?: string[];
  requiredApprovalLabel?: string;
  permissionAutoApproved?: boolean;
  createdAt: string;
  resolvedAt?: string;
};

export type ToolExecutionResult = {
  id: string;
  projectId: string;
  runId?: string;
  proposalId?: string;
  taskId?: string;
  actionId: string;
  actionType: ToolActionType;
  status: "success" | "error";
  summary: string;
  output?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  path?: string;
  sizeBytes?: number;
  stdoutTruncated?: boolean;
  stderrTruncated?: boolean;
  durationMs?: number;
  terminationReason?: string;
  startedAt?: string;
  finishedAt?: string;
  proposalContentHash?: string;
  writtenContentHash?: string;
  contentIdentityMatched?: boolean;
  error?: string;
  createdAt: string;
};

export type AgentRunDurableStatus =
  | "created"
  | "classifying"
  | "selecting_context"
  | "planning"
  | "proposing_changes"
  | "waiting_for_approval"
  | "queued"
  | "running"
  | "paused"
  | "applying_changes"
  | "validating"
  | "summarizing"
  | "done"
  | "failed"
  | "interrupted"
  | "blocked"
  | "cancelled";

export type AgentRunPayload = Record<string, unknown>;

export type AgentRunRecord = {
  id: string;
  projectId: string;
  instruction: string;
  intent: TaskIntent;
  mode: "fast" | "default" | "quality" | "autonomous";
  accessProfileId?: AccessProfileId;
  status: AgentRunDurableStatus;
  summary: string;
  pipelineMode?: "fast" | "default" | "quality" | "autonomous";
  pipelineSummary?: string;
  payload?: AgentRunPayload;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
};

export type FileChangeKind = "create" | "modify" | "delete";

export type FileChangeStatus = "proposed" | "approved" | "applied" | "denied" | "failed";

export type FileChangeProposal = {
  id: string;
  runId: string;
  projectId: string;
  actionId?: string;
  kind: FileChangeKind;
  relativePath: string;
  absolutePath: string;
  beforeContent?: string;
  baselineStatus?: "missing" | "exists";
  baselineObservedAt?: string;
  afterContent?: string;
  contentHash?: string;
  proposalContentHash?: string;
  writtenContentHash?: string;
  beforePreview?: string;
  afterPreview?: string;
  diffPreview?: string;
  contentTruncated?: boolean;
  reason: string;
  risk: ToolActionPermissionRisk;
  status: FileChangeStatus;
  createdAt: string;
  appliedAt?: string;
  error?: string;
};

export type RunAuditEvent = {
  id: string;
  runId: string;
  projectId: string;
  type:
    | "run_created"
    | "status_transition"
    | "context_selected"
    | "plan_created"
    | "model_pipeline_started"
    | "model_pipeline_completed"
    | "model_pipeline_failed"
    | "file_change_proposed"
    | "file_change_approved"
    | "file_change_applied"
    | "file_change_denied"
    | "file_change_failed"
    | "validation_requested"
    | "validation_completed"
    | "validation_failed"
    | "final_summary_created"
    | "run_completed"
    | "run_failed"
    | "run_interrupted";
  message: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
};

export type ValidationResultRecord = {
  id: string;
  projectId: string;
  runId: string;
  command: string;
  status: "passed" | "failed" | "skipped";
  exitCode?: number;
  cwd?: string;
  projectRoot?: string;
  startedAt?: string;
  completedAt?: string;
  stdoutPreview?: string;
  stderrPreview?: string;
  outputTruncated?: boolean;
  analyzerSummary?: string;
  summary: string;
  importantLines: string[];
  outputPreview?: string;
  createdAt: string;
};

export type ValidationPlanRecoverySummary = {
  plansExamined: number;
  commandsReconciled: number;
  plansFinished: number;
  validationResultsCreated: number;
  inconsistencies: number;
};

export type ValidationPlanStatus = "planned" | "running" | "completed" | "failed" | "interrupted";

export type ValidationAggregateStatus =
  | "pending"
  | "passed"
  | "failed"
  | "timed_out"
  | "cancelled"
  | "interrupted"
  | "unavailable"
  | "skipped"
  | "running"
  | "incomplete"
  | "error";

export type ValidationPlanCommandRecord = {
  id: string;
  validationPlanId: string;
  command: string;
  executable: string;
  argv: string[];
  cwd: string;
  grounding: string[];
  selectionReason: string;
  exclusionReason?: string;
  riskClass: CommandRisk;
  proposalId?: string;
  resultId?: string;
  status:
    | "selected"
    | "excluded"
    | "pending"
    | "executing"
    | "passed"
    | "failed"
    | "timed_out"
    | "cancelled"
    | "unavailable"
    | "skipped_after_failure"
    | "skipped_after_timeout"
    | "skipped_after_error"
    | "skipped_after_cancellation"
    | "interrupted"
    | "not_started";
  kind: "test" | "build" | "typecheck" | "lint" | "security" | "check" | "other";
  selected: boolean;
  ordinal: number;
  createdAt: string;
  updatedAt: string;
};

export type ValidationPlanRecord = {
  id: string;
  runId: string;
  projectId: string;
  packageRoot: string;
  rootResolutionRevision: string;
  indexRevision?: string;
  status: ValidationPlanStatus;
  maximumCommands: number;
  executionPolicy: string;
  commandsConsidered: string[];
  commandsSelected: string[];
  commandsExcluded: Array<{ command: string; reason: string }>;
  groundingSources: string[];
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  aggregateStatus: ValidationAggregateStatus;
  aggregateReason?: string;
};

export type ModelArtifactRecord = {
  id: string;
  projectId: string;
  runId: string;
  role: string;
  artifactType: string;
  summary: string;
  payloadPreview: string;
  createdAt: string;
};

export type BackendStatus = {
  localOnly: boolean;
  backendReady: boolean;
  toolExecutionEnabled: boolean;
  maxAutoFixAttempts: number;
};

export type NativeStorageStatus = {
  storageReady: boolean;
  sqliteReady: boolean;
  dbPath: string;
  schemaVersion: number;
  tableCount: number;
  message: string;
};

export type ProjectBrainTableCounts = {
  projects: number;
  conversations: number;
  messages: number;
  tasks: number;
  activityEvents: number;
  toolActions: number;
  toolResults: number;
  agentLoopRuns: number;
  agentRuns: number;
  runAuditEvents: number;
  fileChangeProposals: number;
  validationResults: number;
  modelArtifacts: number;
};

export type ProjectBrainStorageSummary = {
  storageReady: boolean;
  dbPath: string;
  schemaVersion: number;
  counts: ProjectBrainTableCounts;
  message: string;
};

export type ProjectBrainExportResult = {
  storageReady: boolean;
  dbPath: string;
  schemaVersion: number;
  exportedCounts: ProjectBrainTableCounts;
  sqliteCounts: ProjectBrainTableCounts;
  message: string;
};

export type ProjectBrainPreviewRow = {
  id: string;
  title: string;
  status: string;
  detail: string;
  createdAt: string;
};

export type ProjectBrainPreviewTable = {
  tableName: string;
  rows: ProjectBrainPreviewRow[];
};

export type ProjectBrainSqliteInspection = {
  storageReady: boolean;
  dbPath: string;
  schemaVersion: number;
  limit: number;
  counts: ProjectBrainTableCounts;
  tables: ProjectBrainPreviewTable[];
  message: string;
};

export type ProjectBrainSqliteSnapshot = {
  storageReady: boolean;
  dbPath: string;
  schemaVersion: number;
  readLimit: number;
  counts: ProjectBrainTableCounts;
  snapshotCounts: ProjectBrainTableCounts;
  truncatedTables: string[];
  isTruncated: boolean;
  snapshot: ProjectBrainState;
  message: string;
};

export type ReadFileResponse = {
  path: string;
  content: string;
  sizeBytes: number;
  contentHash?: string;
};

export type WriteFileResponse = {
  path: string;
  sizeBytes: number;
  backupPath?: string;
  writtenContentHash?: string;
};

export type CommandKind =
  | "validation"
  | "read_only_git"
  | "git_write"
  | "package_install"
  | "network"
  | "destructive"
  | "deploy"
  | "database_migration"
  | "unknown";

export type CommandRisk = "low" | "medium" | "high" | "critical";

export type CommandPolicyResult = {
  kind: CommandKind;
  risk: CommandRisk;
  allowedInApproveForMe: boolean;
  requiresExplicitApproval: boolean;
  blockedByDefault: boolean;
  reasons: string[];
};

export type RunCommandResponse = {
  proposalId: string;
  executionResultId: string;
  cwd: string;
  command: string;
  executable?: string;
  argv?: string[];
  exitCode?: number;
  durationMs: number;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  commandPolicy: CommandPolicyResult;
  outputTruncated: boolean;
  maxOutputBytes: number;
  observedCwd?: string;
  terminationReason?: string;
};

export type CommandRejectionCode =
  | "proposal_not_found"
  | "proposal_not_approved"
  | "proposal_already_running"
  | "proposal_already_executed"
  | "proposal_terminal"
  | "proposal_state_inconsistent"
  | "run_not_found"
  | "run_terminal"
  | "run_interrupted"
  | "run_mismatch"
  | "project_not_found"
  | "project_mismatch"
  | "project_root_mismatch"
  | "action_mismatch"
  | "validation_plan_mismatch"
  | "root_revision_mismatch"
  | "index_revision_mismatch"
  | "cwd_mismatch"
  | "cwd_outside_project"
  | "executable_mismatch"
  | "argv_mismatch"
  | "environment_policy_mismatch"
  | "timeout_policy_mismatch"
  | "output_limit_mismatch"
  | "risk_not_approved"
  | "unsupported_command"
  | "execution_claim_failed"
  | "result_conflict"
  | "durable_state_inconsistent"
  | "durable_finalization_failed";

export type CommandRejection = {
  code: CommandRejectionCode;
  message: string;
  proposalId?: string;
  retryable: boolean;
};

export type ProjectFileEntry = {
  path: string;
  isDir: boolean;
  sizeBytes: number;
  modifiedAt?: string;
  symlink?: boolean;
};

export type ProjectFileListResponse = {
  entries: ProjectFileEntry[];
  truncated: boolean;
  truncationReason?: string;
  maximumEntries: number;
  entriesVisited: number;
};

export type DisplayFileEntry = ProjectFileEntry & {
  name: string;
  relativePath: string;
  depth: number;
};

export type AgentLoopRunRecord = {
  id: string;
  projectId: string;
  goal: string;
  prompt: string;
  response: string;
  validActionCount: number;
  invalidActionCount: number;
  invalidReasons: string[];
  proposalIds: string[];
  createdAt: string;
};
