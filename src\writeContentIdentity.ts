import { stableContentHash } from "./contentIdentity";

type WriteFileLike = (input: {
  projectRoot: string;
  path: string;
  content: string;
}) => Promise<{
  path: string;
  sizeBytes: number;
  backupPath?: string;
  writtenContentHash?: string;
}>;

type ReadFileLike = (input: {
  projectRoot: string;
  path: string;
}) => Promise<{
  path: string;
  content: string;
  sizeBytes: number;
}>;

export async function applyWriteWithContentIdentity(input: {
  action: {
    contentPreview?: string;
    path?: string;
  };
  projectRoot: string;
  readTextFile: ReadFileLike;
  writeTextFile: WriteFileLike;
}): Promise<
  | {
      ok: true;
      path: string;
      sizeBytes: number;
      backupPath?: string;
      proposalContentHash: string;
      writtenContentHash: string;
    }
  | {
      ok: false;
      error: string;
      path: string;
      proposalContentHash?: string;
      writtenContentHash?: string;
    }
> {
  const proposalContent = input.action.contentPreview ?? "";
  const proposalContentHash = stableContentHash(proposalContent);

  try {
    const written = await input.writeTextFile({
      projectRoot: input.projectRoot,
      path: input.action.path ?? "",
      content: proposalContent,
    });
    const observed = await input.readTextFile({
      projectRoot: input.projectRoot,
      path: written.path,
    });
    const readBackContentHash = stableContentHash(observed.content);
    const nativeWrittenContentHash = written.writtenContentHash ?? readBackContentHash;
    const hashesMatch =
      proposalContentHash === nativeWrittenContentHash && nativeWrittenContentHash === readBackContentHash;
    if (!hashesMatch) {
      return {
        ok: false,
        error:
          `Content identity mismatch for ${written.path}. Proposed ${proposalContentHash}, native ${nativeWrittenContentHash}, read-back ${readBackContentHash}.`,
        path: written.path,
        proposalContentHash,
        writtenContentHash: nativeWrittenContentHash,
      };
    }

    return {
      ok: true,
      path: written.path,
      sizeBytes: written.sizeBytes,
      backupPath: written.backupPath,
      proposalContentHash,
      writtenContentHash: nativeWrittenContentHash,
    };
  } catch (caught) {
    return {
      ok: false,
      error: caught instanceof Error ? caught.message : "Unknown write execution error.",
      path: input.action.path ?? "",
      proposalContentHash,
    };
  }
}
