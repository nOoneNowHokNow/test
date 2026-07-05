import type {
  AgentRunRecord,
  ConversationRecord,
  FileChangeProposal,
  MessageRecord,
  ModelArtifactRecord,
  ProjectBrainState,
  ProjectRecord,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationPlanCommandRecord,
  ValidationPlanRecord,
  ValidationResultRecord,
} from "../types";

export type ProjectBrainRepository = {
  loadWorkspace(): Promise<ProjectBrainState>;
  recoverWorkspaceOnStartup(): Promise<ProjectBrainState>;
  saveWorkspace(state: ProjectBrainState): Promise<void>;
  saveProject(project: ProjectRecord): Promise<void>;
  saveToolActionProposal(action: ToolActionProposal): Promise<void>;
  updateToolActionProposal(action: ToolActionProposal): Promise<void>;
  saveToolExecutionResult(result: ToolExecutionResult): Promise<void>;
  saveAgentRun(run: AgentRunRecord): Promise<void>;
  updateAgentRunStatus(
    runId: string,
    patch: Pick<AgentRunRecord, "status"> &
      Partial<Pick<AgentRunRecord, "summary" | "pipelineMode" | "pipelineSummary" | "completedAt" | "updatedAt">>,
  ): Promise<void>;
  saveRunAuditEvent(event: RunAuditEvent): Promise<void>;
  markRunInterrupted(runId: string): Promise<void>;
  finalizeRun(input: {
    completedAt?: string;
    message: string;
    metadata?: Record<string, unknown>;
    projectId: string;
    runId: string;
    status: Extract<AgentRunRecord["status"], "done" | "failed">;
    terminalType: Extract<RunAuditEvent["type"], "run_completed" | "run_failed">;
  }): Promise<void>;
  saveFileChangeProposal(change: FileChangeProposal): Promise<void>;
  saveValidationResult(result: ValidationResultRecord): Promise<void>;
  saveValidationPlan(plan: ValidationPlanRecord): Promise<void>;
  saveValidationPlanCommand(command: ValidationPlanCommandRecord): Promise<void>;
  loadValidationPlan(planId: string): Promise<ValidationPlanRecord | null>;
  loadActiveValidationPlanByRun(runId: string): Promise<ValidationPlanRecord | null>;
  loadValidationPlanCommands(planId: string): Promise<ValidationPlanCommandRecord[]>;
  saveModelArtifact(artifact: ModelArtifactRecord): Promise<void>;
  saveConversationEntry(input: {
    conversation: ConversationRecord;
    messages: MessageRecord[];
  }): Promise<void>;
  listProjects(): Promise<ProjectRecord[]>;
  listProjectRuns(projectId: string): Promise<AgentRunRecord[]>;
  getAgentRun(runId: string): Promise<AgentRunRecord | null>;
  exportProjectBrainBackup(): Promise<ProjectBrainBackupExport>;
  saveRun(run: AgentRunRecord): Promise<void>;
  saveRunEvent(event: RunAuditEvent): Promise<void>;
  saveFileChange(change: FileChangeProposal): Promise<void>;
  listRuns(projectId: string): Promise<AgentRunRecord[]>;
  getRun(runId: string): Promise<AgentRunRecord | null>;
  exportBackup(): Promise<ProjectBrainBackupExport>;
};

export type ProjectBrainBackupExport = {
  format: "cluex.projectBrain.metadataBackup";
  version: 1;
  exportedAt: string;
  source: "sqlite" | "localStorage";
  note: string;
  metadata: {
    excludes: string[];
    includes: string[];
    settings: Record<string, unknown>;
  };
  projectBrain: ProjectBrainState;
};

export type ProjectBrainMigrationResult = {
  mode: "sqlite" | "localStorage";
  migrated: boolean;
  idempotent: boolean;
  warning?: string;
  backup?: ProjectBrainBackupExport;
};
