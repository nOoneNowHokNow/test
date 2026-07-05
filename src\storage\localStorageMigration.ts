import { loadProjectBrain } from "../projectBrain";
import type { ProjectBrainState } from "../types";
import type { ProjectBrainBackupExport, ProjectBrainMigrationResult } from "./projectBrainTypes";

const MIGRATION_KEY = "cluex.projectBrain.sqliteMigration.v1";

export function createProjectBrainMetadataBackup(
  state: ProjectBrainState,
  source: "sqlite" | "localStorage",
): ProjectBrainBackupExport {
  return {
    format: "cluex.projectBrain.metadataBackup",
    version: 1,
    exportedAt: new Date().toISOString(),
    source,
    note: "Metadata/history backup only. This does not include full project source files or .env contents.",
    metadata: {
      excludes: ["source files", "raw terminal logs", "secrets", ".env contents"],
      includes: [
        "projects",
        "runs",
        "audit events",
        "file change proposals",
        "validation summaries",
        "model artifact summaries",
        "settings metadata",
      ],
      settings: {
        source,
        localFirst: true,
        backupKind: "metadata",
      },
    },
    projectBrain: redactProjectBrainForBackup(state),
  };
}

export function getLocalStorageMigrationMarker(): string {
  try {
    return window.localStorage.getItem(MIGRATION_KEY) ?? "";
  } catch {
    return "";
  }
}

export function markLocalStorageMigrationComplete(summary: string) {
  try {
    window.localStorage.setItem(
      MIGRATION_KEY,
      JSON.stringify({ completedAt: new Date().toISOString(), summary }),
    );
  } catch {
    // Non-fatal: SQLite can still be active even if the browser marker is unavailable.
  }
}

export function createLocalStorageFallbackResult(warning: string): ProjectBrainMigrationResult {
  return {
    mode: "localStorage",
    migrated: false,
    idempotent: true,
    warning,
    backup: createProjectBrainMetadataBackup(loadProjectBrain(), "localStorage"),
  };
}

function redactProjectBrainForBackup(state: ProjectBrainState): ProjectBrainState {
  return {
    ...state,
    messages: state.messages.map((message) => ({
      ...message,
      content: redactSecrets(message.content),
    })),
    toolActions: state.toolActions.map((action) => ({
      ...action,
      contentPreview: action.path?.toLowerCase().includes(".env")
        ? "[redacted secret-like file preview]"
        : redactSecrets(action.contentPreview ?? ""),
    })),
    toolResults: state.toolResults.map((result) => ({
      ...result,
      output: result.output ? redactSecrets(result.output).slice(0, 16_000) : result.output,
      error: result.error ? redactSecrets(result.error).slice(0, 4_000) : result.error,
    })),
    fileChangeProposals: state.fileChangeProposals.map((change) => ({
      ...change,
      beforeContent: change.beforeContent ? redactSecrets(change.beforeContent).slice(0, 16_000) : change.beforeContent,
      afterContent: change.afterContent ? redactSecrets(change.afterContent).slice(0, 16_000) : change.afterContent,
      beforePreview: change.beforePreview ? redactSecrets(change.beforePreview).slice(0, 8_000) : change.beforePreview,
      afterPreview: change.afterPreview ? redactSecrets(change.afterPreview).slice(0, 8_000) : change.afterPreview,
      diffPreview: change.diffPreview ? redactSecrets(change.diffPreview).slice(0, 12_000) : change.diffPreview,
    })),
    validationResults: state.validationResults.map((result) => ({
      ...result,
      stdoutPreview: result.stdoutPreview ? redactSecrets(result.stdoutPreview).slice(0, 8_000) : result.stdoutPreview,
      stderrPreview: result.stderrPreview ? redactSecrets(result.stderrPreview).slice(0, 8_000) : result.stderrPreview,
      outputPreview: result.outputPreview ? redactSecrets(result.outputPreview).slice(0, 16_000) : result.outputPreview,
    })),
    modelArtifacts: state.modelArtifacts.map((artifact) => ({
      ...artifact,
      summary: redactSecrets(artifact.summary).slice(0, 2_000),
      payloadPreview: redactSecrets(artifact.payloadPreview).slice(0, 8_000),
    })),
  };
}

function redactSecrets(value: string): string {
  return value
    .replace(/([A-Z0-9_]*(?:TOKEN|SECRET|KEY|PASSWORD)[A-Z0-9_]*\s*=\s*)[^\s]+/gi, "$1[redacted]")
    .replace(/(api[_-]?key["']?\s*[:=]\s*["']?)[^"'\s]+/gi, "$1[redacted]");
}
