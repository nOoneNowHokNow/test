import type { FileChangeKind } from "../types";

export type DiffLineKind = "context" | "added" | "removed" | "notice";

export type DiffLine = {
  kind: DiffLineKind;
  lineNumber?: number;
  text: string;
};

export type DiffPreview = {
  added: number;
  removed: number;
  truncated: boolean;
  unchanged: boolean;
  lines: DiffLine[];
};

const DEFAULT_MAX_DIFF_LINES = 240;

export function createFileChangeDiffPreview(input: {
  afterContent?: string;
  beforeContent?: string;
  kind: FileChangeKind;
  maxLines?: number;
}): DiffPreview {
  if (input.kind === "create") {
    return buildDiff("", input.afterContent ?? "", input.maxLines);
  }

  if (input.kind === "delete") {
    return buildDiff(input.beforeContent ?? "", "", input.maxLines);
  }

  return buildDiff(input.beforeContent ?? "", input.afterContent ?? "", input.maxLines);
}

export function createLineDiffPreview(
  currentText: string,
  proposedText: string,
  maxLines = DEFAULT_MAX_DIFF_LINES,
): DiffPreview {
  return buildDiff(currentText, proposedText, maxLines);
}

function buildDiff(currentText: string, proposedText: string, maxLines = DEFAULT_MAX_DIFF_LINES): DiffPreview {
  if (currentText === proposedText) {
    return truncateDiff(
      {
        added: 0,
        removed: 0,
        truncated: false,
        unchanged: true,
        lines: splitLines(currentText).map((line, index) => ({
          kind: "context",
          lineNumber: index + 1,
          text: line,
        })),
      },
      maxLines,
    );
  }

  const currentLines = splitLines(currentText);
  const proposedLines = splitLines(proposedText);
  const maxComparedLines = Math.max(currentLines.length, proposedLines.length);
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;

  for (let index = 0; index < maxComparedLines; index += 1) {
    const currentLine = currentLines[index];
    const proposedLine = proposedLines[index];

    if (currentLine === proposedLine && currentLine !== undefined) {
      lines.push({ kind: "context", lineNumber: index + 1, text: currentLine });
      continue;
    }

    if (currentLine !== undefined) {
      removed += 1;
      lines.push({ kind: "removed", lineNumber: index + 1, text: currentLine });
    }

    if (proposedLine !== undefined) {
      added += 1;
      lines.push({ kind: "added", lineNumber: index + 1, text: proposedLine });
    }
  }

  return truncateDiff({ added, removed, truncated: false, unchanged: false, lines }, maxLines);
}

function truncateDiff(diff: DiffPreview, maxLines: number): DiffPreview {
  if (diff.lines.length <= maxLines) {
    return diff;
  }

  const omitted = diff.lines.length - maxLines;
  return {
    ...diff,
    truncated: true,
    lines: [
      ...diff.lines.slice(0, maxLines),
      {
        kind: "notice",
        text: `[Cluex truncated diff preview; ${omitted} line${omitted === 1 ? "" : "s"} omitted.]`,
      },
    ],
  };
}

function splitLines(text: string): string[] {
  if (!text) {
    return [];
  }

  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}
