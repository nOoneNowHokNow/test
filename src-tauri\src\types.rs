use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct BackendStatus {
    pub local_only: bool,
    pub backend_ready: bool,
    pub tool_execution_enabled: bool,
    pub max_auto_fix_attempts: u8,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolActionType {
    ReadFile,
    WriteFile,
    RunCommand,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolActionInput {
    pub project_root: String,
    pub action_type: ToolActionType,
    pub path: Option<String>,
    pub cwd: Option<String>,
    pub command: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolValidationResult {
    pub allowed: bool,
    pub blocked: bool,
    pub message: String,
    pub command_policy: Option<CommandPolicyResult>,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccessProfileId {
    AskForApproval,
    ApproveForMe,
    FullAccess,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CommandKind {
    Validation,
    ReadOnlyGit,
    GitWrite,
    PackageInstall,
    Network,
    Destructive,
    Deploy,
    DatabaseMigration,
    Unknown,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CommandRisk {
    Low,
    Medium,
    High,
    Critical,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommandPolicyResult {
    pub kind: CommandKind,
    pub risk: CommandRisk,
    pub allowed_in_approve_for_me: bool,
    pub requires_explicit_approval: bool,
    pub blocked_by_default: bool,
    pub reasons: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub symlink: bool,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RootEvidenceRecord {
    pub marker: String,
    pub path: String,
    pub strength: String,
    pub scope: String,
    pub reason: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRootResolutionRecord {
    pub project_id: String,
    pub input_path: String,
    pub canonical_input_path: String,
    pub repo_root: Option<String>,
    pub workspace_root: String,
    pub package_root: String,
    pub tool_root: Option<String>,
    pub root_evidence: Vec<RootEvidenceRecord>,
    pub confidence: String,
    pub project_kind: String,
    pub manifest_paths: Vec<String>,
    pub lockfile_paths: Vec<String>,
    pub vcs_kind: Option<String>,
    pub resolution_warnings: Vec<String>,
    pub root_resolution_revision: String,
    pub resolved_at: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProjectIndexEntryRecord {
    pub project_id: String,
    pub root_id: String,
    pub canonical_path: String,
    pub relative_path: String,
    pub package_root: String,
    pub file_kind: String,
    pub language: Option<String>,
    pub size_bytes: i64,
    pub modified_at: Option<String>,
    pub content_hash: String,
    pub binary: bool,
    pub generated: bool,
    pub ignored: bool,
    pub ignore_reason: Option<String>,
    pub safe_to_read: bool,
    pub symbol_summary: Vec<String>,
    pub last_indexed_at: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepoPackageRecord {
    pub package_root: String,
    pub kind: String,
    pub manifest_paths: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepoMapRecord {
    pub project_id: String,
    pub root_resolution: ProjectRootResolutionRecord,
    pub packages: Vec<RepoPackageRecord>,
    pub manifests: Vec<String>,
    pub lockfiles: Vec<String>,
    pub entrypoints: Vec<String>,
    pub tests: Vec<String>,
    pub configs: Vec<String>,
    pub source_directories: Vec<String>,
    pub file_entries: Vec<ProjectIndexEntryRecord>,
    pub dependency_hints: Vec<String>,
    pub language_counts: std::collections::HashMap<String, i64>,
    pub ignored_counts: std::collections::HashMap<String, i64>,
    pub warnings: Vec<String>,
    pub truncated: bool,
    pub truncation_reason: Option<String>,
    pub index_revision: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileListResponse {
    pub entries: Vec<FileEntry>,
    pub truncated: bool,
    pub truncation_reason: Option<String>,
    pub maximum_entries: usize,
    pub entries_visited: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileResponse {
    pub path: String,
    pub content: String,
    pub size_bytes: u64,
    pub content_hash: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFileResponse {
    pub path: String,
    pub size_bytes: u64,
    pub backup_path: Option<String>,
    pub written_content_hash: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTemplateFileInput {
    pub path: String,
    pub content: String,
    pub content_hash: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectScaffoldResponse {
    pub project_root: String,
    pub created_directories: Vec<String>,
    pub created_files: Vec<String>,
    pub skipped_files: Vec<String>,
    pub message: String,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RunCommandRequest {
    pub proposal_id: String,
    pub project_id: String,
    pub run_id: String,
    pub action_id: Option<String>,
    pub validation_plan_id: Option<String>,
    pub root_resolution_revision: Option<String>,
    pub index_revision: Option<String>,
    pub project_root: String,
    pub cwd: String,
    pub executable: String,
    pub argv: Vec<String>,
    pub environment_policy_id: Option<String>,
    pub explicit_approval: bool,
    pub timeout_ms: Option<u64>,
    pub max_output_bytes: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunCommandResponse {
    pub proposal_id: String,
    pub execution_result_id: String,
    pub cwd: String,
    pub command: String,
    pub executable: String,
    pub argv: Vec<String>,
    pub exit_code: Option<i32>,
    pub duration_ms: u128,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub command_policy: CommandPolicyResult,
    pub output_truncated: bool,
    pub max_output_bytes: usize,
    pub observed_cwd: String,
    pub termination_reason: String,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CommandRejectionCode {
    ProposalNotFound,
    ProposalNotApproved,
    ProposalAlreadyRunning,
    ProposalAlreadyExecuted,
    ProposalTerminal,
    ProposalStateInconsistent,
    RunNotFound,
    RunTerminal,
    RunInterrupted,
    RunMismatch,
    ProjectNotFound,
    ProjectMismatch,
    ProjectRootMismatch,
    ActionMismatch,
    ValidationPlanMismatch,
    RootRevisionMismatch,
    IndexRevisionMismatch,
    CwdMismatch,
    CwdOutsideProject,
    ExecutableMismatch,
    ArgvMismatch,
    EnvironmentPolicyMismatch,
    TimeoutPolicyMismatch,
    OutputLimitMismatch,
    RiskNotApproved,
    UnsupportedCommand,
    ExecutionClaimFailed,
    ResultConflict,
    DurableStateInconsistent,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CommandRejection {
    pub code: CommandRejectionCode,
    pub message: String,
    pub proposal_id: Option<String>,
    pub retryable: bool,
}

impl CommandRejection {
    pub fn new(
        code: CommandRejectionCode,
        message: impl Into<String>,
        proposal_id: Option<String>,
        retryable: bool,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            proposal_id,
            retryable,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeStorageStatus {
    pub storage_ready: bool,
    pub sqlite_ready: bool,
    pub db_path: String,
    pub schema_version: i64,
    pub table_count: i64,
    pub message: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainSnapshot {
    pub projects: Vec<ProjectRecord>,
    pub conversations: Vec<ConversationRecord>,
    pub messages: Vec<MessageRecord>,
    pub tasks: Vec<TaskRecord>,
    pub activity_events: Vec<ActivityEventRecord>,
    pub tool_actions: Vec<ToolActionRecord>,
    pub tool_results: Vec<ToolResultRecord>,
    pub agent_loop_runs: Vec<AgentLoopRunRecord>,
    pub agent_runs: Vec<AgentRunRecord>,
    pub run_audit_events: Vec<RunAuditEventRecord>,
    pub file_change_proposals: Vec<FileChangeProposalRecord>,
    pub validation_results: Vec<ValidationResultRecord>,
    pub model_artifacts: Vec<ModelArtifactRecord>,
}

impl ProjectBrainSnapshot {
    pub fn empty() -> Self {
        Self {
            projects: Vec::new(),
            conversations: Vec::new(),
            messages: Vec::new(),
            tasks: Vec::new(),
            activity_events: Vec::new(),
            tool_actions: Vec::new(),
            tool_results: Vec::new(),
            agent_loop_runs: Vec::new(),
            agent_runs: Vec::new(),
            run_audit_events: Vec::new(),
            file_change_proposals: Vec::new(),
            validation_results: Vec::new(),
            model_artifacts: Vec::new(),
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub root_path: String,
    pub status: String,
    pub archived_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationRecord {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub mode: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageRecord {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub model: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub description: String,
    pub mode: String,
    pub status: String,
    pub priority: String,
    pub risk: String,
    pub owner_role: String,
    pub validation_commands: Vec<String>,
    pub result_summary: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEventRecord {
    pub id: String,
    pub project_id: String,
    pub task_id: Option<String>,
    pub event_type: String,
    pub summary: String,
    pub payload: Option<serde_json::Value>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ToolActionRecord {
    pub id: String,
    pub project_id: String,
    pub run_id: Option<String>,
    #[serde(rename = "type")]
    pub action_type: String,
    pub title: String,
    pub path: Option<String>,
    pub raw_path: Option<String>,
    pub display_path: Option<String>,
    pub project_root: Option<String>,
    pub cwd: Option<String>,
    pub command: Option<String>,
    pub executable: Option<String>,
    pub argv: Option<Vec<String>>,
    pub action_id: Option<String>,
    pub validation_plan_id: Option<String>,
    pub root_resolution_revision: Option<String>,
    pub index_revision: Option<String>,
    pub environment_policy_id: Option<String>,
    pub timeout_ms: Option<i64>,
    pub max_output_bytes: Option<i64>,
    pub risk_class: Option<String>,
    pub risk_reasons: Option<Vec<String>>,
    pub grounding: Option<Vec<String>>,
    pub template_id: Option<String>,
    pub template_version: Option<String>,
    pub template_variables: Option<serde_json::Value>,
    pub planned_files: Option<Vec<String>>,
    pub planned_content_hashes: Option<serde_json::Value>,
    pub observed_content_hashes: Option<serde_json::Value>,
    pub template_directories: Option<Vec<String>>,
    pub staging_directory: Option<String>,
    pub cleanup_status: Option<String>,
    pub batch_execution_status: Option<String>,
    pub publication_result: Option<String>,
    pub validation_result_id: Option<String>,
    pub recovery_status: Option<String>,
    pub execution_attempt: Option<i64>,
    pub execution_status: Option<String>,
    pub last_execution_result_id: Option<String>,
    pub approved_at: Option<String>,
    pub updated_at: Option<String>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub content_preview: Option<String>,
    pub reason: String,
    pub status: String,
    pub validation_message: String,
    pub created_at: String,
    pub resolved_at: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolResultRecord {
    pub id: String,
    pub project_id: String,
    pub run_id: Option<String>,
    pub proposal_id: Option<String>,
    pub action_id: String,
    pub action_type: String,
    pub status: String,
    pub summary: String,
    pub output: Option<String>,
    pub stdout: Option<String>,
    pub stderr: Option<String>,
    pub stdout_truncated: Option<bool>,
    pub stderr_truncated: Option<bool>,
    pub exit_code: Option<i32>,
    pub path: Option<String>,
    pub size_bytes: Option<i64>,
    pub duration_ms: Option<i64>,
    pub termination_reason: Option<String>,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub error: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ValidationPlanRecord {
    pub id: String,
    pub run_id: String,
    pub project_id: String,
    pub package_root: String,
    pub root_resolution_revision: String,
    pub index_revision: Option<String>,
    pub status: String,
    pub maximum_commands: i64,
    pub execution_policy: String,
    pub commands_considered: Vec<String>,
    pub commands_selected: Vec<String>,
    pub commands_excluded: serde_json::Value,
    pub grounding_sources: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub finished_at: Option<String>,
    pub aggregate_status: String,
    pub aggregate_reason: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ValidationPlanCommandRecord {
    pub id: String,
    pub validation_plan_id: String,
    pub command: String,
    pub executable: String,
    pub argv: Vec<String>,
    pub cwd: String,
    pub grounding: Vec<String>,
    pub selection_reason: String,
    pub exclusion_reason: Option<String>,
    pub risk_class: String,
    pub proposal_id: Option<String>,
    pub result_id: Option<String>,
    pub status: String,
    pub kind: String,
    pub selected: bool,
    pub ordinal: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentLoopRunRecord {
    pub id: String,
    pub project_id: String,
    pub goal: String,
    pub prompt: String,
    pub response: String,
    pub valid_action_count: i64,
    pub invalid_action_count: i64,
    pub invalid_reasons: Vec<String>,
    pub proposal_ids: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AgentRunRecord {
    pub id: String,
    pub project_id: String,
    pub instruction: String,
    pub intent: String,
    pub mode: String,
    pub status: String,
    pub summary: String,
    pub access_profile_id: Option<String>,
    pub pipeline_mode: Option<String>,
    pub pipeline_summary: Option<String>,
    #[serde(default)]
    pub payload: Option<serde_json::Value>,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RunAuditEventRecord {
    pub id: String,
    pub run_id: String,
    pub project_id: String,
    #[serde(rename = "type")]
    pub event_type: String,
    pub message: String,
    pub created_at: String,
    pub metadata: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileChangeProposalRecord {
    pub id: String,
    pub run_id: String,
    pub project_id: String,
    pub action_id: Option<String>,
    pub kind: String,
    pub relative_path: String,
    pub absolute_path: String,
    pub before_content: Option<String>,
    pub baseline_status: Option<String>,
    pub baseline_observed_at: Option<String>,
    pub after_content: Option<String>,
    pub reason: String,
    pub risk: String,
    pub status: String,
    pub created_at: String,
    pub applied_at: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ValidationResultRecord {
    pub id: String,
    pub project_id: String,
    pub run_id: String,
    pub command: String,
    pub status: String,
    pub exit_code: Option<i64>,
    pub summary: String,
    pub important_lines: Vec<String>,
    pub output_preview: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ValidationPlanRecoverySummary {
    pub plans_examined: i64,
    pub commands_reconciled: i64,
    pub plans_finished: i64,
    pub validation_results_created: i64,
    pub inconsistencies: i64,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelArtifactRecord {
    pub id: String,
    pub project_id: String,
    pub run_id: String,
    pub role: String,
    pub artifact_type: String,
    pub summary: String,
    pub payload_preview: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainTableCounts {
    pub projects: i64,
    pub conversations: i64,
    pub messages: i64,
    pub tasks: i64,
    pub activity_events: i64,
    pub tool_actions: i64,
    pub tool_results: i64,
    pub agent_loop_runs: i64,
    pub agent_runs: i64,
    pub run_audit_events: i64,
    pub file_change_proposals: i64,
    pub validation_results: i64,
    pub model_artifacts: i64,
}

impl ProjectBrainTableCounts {
    pub fn zero() -> Self {
        Self {
            projects: 0,
            conversations: 0,
            messages: 0,
            tasks: 0,
            activity_events: 0,
            tool_actions: 0,
            tool_results: 0,
            agent_loop_runs: 0,
            agent_runs: 0,
            run_audit_events: 0,
            file_change_proposals: 0,
            validation_results: 0,
            model_artifacts: 0,
        }
    }

    pub fn from_snapshot(snapshot: &ProjectBrainSnapshot) -> Self {
        Self {
            projects: snapshot.projects.len() as i64,
            conversations: snapshot.conversations.len() as i64,
            messages: snapshot.messages.len() as i64,
            tasks: snapshot.tasks.len() as i64,
            activity_events: snapshot.activity_events.len() as i64,
            tool_actions: snapshot.tool_actions.len() as i64,
            tool_results: snapshot.tool_results.len() as i64,
            agent_loop_runs: snapshot.agent_loop_runs.len() as i64,
            agent_runs: snapshot.agent_runs.len() as i64,
            run_audit_events: snapshot.run_audit_events.len() as i64,
            file_change_proposals: snapshot.file_change_proposals.len() as i64,
            validation_results: snapshot.validation_results.len() as i64,
            model_artifacts: snapshot.model_artifacts.len() as i64,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainStorageSummary {
    pub storage_ready: bool,
    pub db_path: String,
    pub schema_version: i64,
    pub counts: ProjectBrainTableCounts,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainExportResult {
    pub storage_ready: bool,
    pub db_path: String,
    pub schema_version: i64,
    pub exported_counts: ProjectBrainTableCounts,
    pub sqlite_counts: ProjectBrainTableCounts,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainPreviewRow {
    pub id: String,
    pub title: String,
    pub status: String,
    pub detail: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainPreviewTable {
    pub table_name: String,
    pub rows: Vec<ProjectBrainPreviewRow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainSqliteInspection {
    pub storage_ready: bool,
    pub db_path: String,
    pub schema_version: i64,
    pub limit: i64,
    pub counts: ProjectBrainTableCounts,
    pub tables: Vec<ProjectBrainPreviewTable>,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBrainSqliteSnapshot {
    pub storage_ready: bool,
    pub db_path: String,
    pub schema_version: i64,
    pub read_limit: i64,
    pub counts: ProjectBrainTableCounts,
    pub snapshot_counts: ProjectBrainTableCounts,
    pub truncated_tables: Vec<String>,
    pub is_truncated: bool,
    pub snapshot: ProjectBrainSnapshot,
    pub message: String,
}
