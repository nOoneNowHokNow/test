export type AgentMode = "fast" | "default" | "quality" | "autonomous";
export type AgentRisk = "low" | "medium" | "high" | "critical";

export type AgentPlanItem = {
  id: string;
  title: string;
  description?: string;
  status: "pending" | "in_progress" | "done" | "blocked";
  filesLikelyTouched?: string[];
  risk?: AgentRisk;
};

export type AgentAction =
  | {
      id: string;
      type: "read_file";
      path: string;
      reason: string;
    }
  | {
      id: string;
      type: "write_file";
      path: string;
      contentPreview: string;
      reason: string;
      readDependencyActionIds: string[];
    }
  | {
      id: string;
      type: "run_command";
      command: string;
      cwd?: string;
      reason: string;
      expectedOutcome?: string;
    };

export type AgentActionEnvelope = {
  schemaVersion: 1;
  mode: AgentMode;
  risk: AgentRisk;
  confidence: number;
  summary: string;
  assumptions: string[];
  questions: string[];
  requiresApproval: boolean;
  plan: AgentPlanItem[];
  actions: AgentAction[];
  validation: {
    required: boolean;
    commands: string[];
  };
  rollback: {
    strategy: "git_diff" | "file_backup" | "manual";
    files: string[];
  };
};
