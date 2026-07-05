import type { DisplayFileEntry, ProjectFileEntry } from "./types";

export function prepareFileEntries(
  entries: ProjectFileEntry[],
  projectRoot: string,
): DisplayFileEntry[] {
  const normalizedRoot = normalizePath(projectRoot);

  return entries
    .map((entry) => {
      const relativePath = createRelativePath(entry.path, normalizedRoot);
      return {
        ...entry,
        name: entry.path.split(/[\\/]/).filter(Boolean).pop() ?? entry.path,
        relativePath,
        depth: relativePath ? relativePath.split(/[\\/]/).length - 1 : 0,
      };
    })
    .sort((left, right) => {
      if (left.isDir !== right.isDir) {
        return left.isDir ? -1 : 1;
      }

      return left.relativePath.localeCompare(right.relativePath, undefined, {
        sensitivity: "base",
      });
    });
}

export function filterFileEntries(
  entries: DisplayFileEntry[],
  query: string,
): DisplayFileEntry[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return entries;
  }

  return entries.filter(
    (entry) =>
      entry.name.toLowerCase().includes(normalizedQuery) ||
      entry.relativePath.toLowerCase().includes(normalizedQuery),
  );
}

export function formatFileSize(sizeBytes: number, isDir: boolean): string {
  if (isDir) {
    return "folder";
  }

  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${(sizeBytes / 1024).toFixed(1)} KB`;
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

function createRelativePath(path: string, normalizedRoot: string): string {
  const normalizedPath = normalizePath(path);
  if (!normalizedRoot || !normalizedPath.startsWith(`${normalizedRoot}\\`)) {
    return path;
  }

  return path.slice(normalizedRoot.length + 1);
}

function normalizePath(path: string): string {
  return path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}
