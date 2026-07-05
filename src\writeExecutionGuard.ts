import type { FileChangeProposal } from "./types";

export type FileObservationErrorKind =
  | "not_found"
  | "permission_denied"
  | "io_error"
  | "is_directory"
  | "invalid_encoding"
  | "unknown";

export type FileObservation = {
  exists: boolean;
  content?: string;
  errorKind?: FileObservationErrorKind;
};

export type WriteExecutionDecision =
  | { mode: "proceed" }
  | { mode: "reconciled"; message: string }
  | { mode: "blocked"; message: string };

export function evaluateWriteExecutionAgainstBaseline(input: {
  change?: FileChangeProposal;
  observation: FileObservation;
}): WriteExecutionDecision {
  const { change, observation } = input;
  if (!change) {
    return { mode: "proceed" };
  }

  if (!observation.exists) {
    if (observation.errorKind === "not_found" && change.kind === "create") {
      return { mode: "proceed" };
    }
    return {
      mode: "blocked",
      message: `Stale approval blocked for ${change.relativePath}. The target baseline could not be verified: ${observation.errorKind ?? "unknown"}.`,
    };
  }

  if (observation.errorKind) {
    return {
      mode: "blocked",
      message: `Stale approval blocked for ${change.relativePath}. File observation failed: ${observation.errorKind}.`,
    };
  }

  const observedContent = observation.content ?? "";

  if (observedContent === (change.afterContent ?? "")) {
    return {
      mode: "reconciled",
      message: `Observed file already matches the proposed content for ${change.relativePath}. Cluex will not replay the write.`,
    };
  }

  if (change.kind === "create") {
    return {
      mode: "blocked",
      message: `Stale approval blocked for ${change.relativePath}. A file already exists at the target path.`,
    };
  }

  if (change.kind === "modify") {
    if (typeof change.beforeContent !== "string") {
      return {
        mode: "blocked",
        message: `Stale approval blocked for ${change.relativePath}. The original baseline cannot be confirmed anymore.`,
      };
    }

    if (observedContent !== change.beforeContent) {
      return {
        mode: "blocked",
        message: `Stale approval blocked for ${change.relativePath}. The file changed after proposal approval.`,
      };
    }
  }

  return { mode: "proceed" };
}
