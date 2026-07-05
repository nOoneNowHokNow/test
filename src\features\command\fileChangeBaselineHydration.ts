import type { FileChangeProposal, ProjectRecord, ToolActionProposal } from "../../types";
import { sanitizeFileChangeProposal } from "./currentRunPersistence";

export type ReadTextFileForBaseline = (input: {
  path: string;
  projectRoot: string;
}) => Promise<{ content: string; path: string }>;

export async function hydrateFileChangeBaselines(input: {
  fileChanges: FileChangeProposal[];
  project?: ProjectRecord;
  proposals: ToolActionProposal[];
  readTextFile: ReadTextFileForBaseline;
  runId: string;
}): Promise<FileChangeProposal[]> {
  if (!input.project) {
    return input.fileChanges.map(sanitizeFileChangeProposal);
  }
  const project = input.project;

  return Promise.all(
    input.fileChanges.map(async (change) => {
      if (change.baselineStatus) {
        return sanitizeFileChangeProposal({
          ...change,
          runId: input.runId,
        });
      }

      const actionId = change.actionId ?? change.id.replace(/^file_change_/, "");
      const proposal = input.proposals.find((item) => item.id === actionId);
      if (!proposal?.path) {
        return sanitizeFileChangeProposal(change);
      }

      try {
        const observed = await input.readTextFile({
          projectRoot: project.rootPath,
          path: proposal.path,
        });
        return sanitizeFileChangeProposal({
          ...change,
          absolutePath: observed.path,
          baselineObservedAt: new Date().toISOString(),
          baselineStatus: "exists",
          beforeContent: observed.content,
          kind: "modify",
          runId: input.runId,
        });
      } catch {
        return sanitizeFileChangeProposal({
          ...change,
          baselineObservedAt: new Date().toISOString(),
          baselineStatus: "missing",
          kind: "create",
          runId: input.runId,
        });
      }
    }),
  );
}
