export type LocalDocumentKind = "text" | "csv" | "document";

export type LocalDocumentInput = {
  name: string;
  kind: LocalDocumentKind;
  content: string;
};

export type LocalCsvShape = {
  rows: number;
  columns: number;
  headers: string[];
};

export type LocalDocumentSummary = {
  name: string;
  kind: LocalDocumentKind;
  chars: number;
  words: number;
  lines: number;
  csv?: LocalCsvShape;
  keyPoints: string[];
  warnings: string[];
  report: string;
};

const MAX_KEY_POINTS = 5;
const MAX_POINT_LENGTH = 180;
const LARGE_DOCUMENT_CHARS = 200_000;

export function summarizeLocalDocument(input: LocalDocumentInput): LocalDocumentSummary {
  const name = normalizeDocumentName(input.name);
  const content = input.content.replace(/\r\n/g, "\n");
  const warnings: string[] = [];
  const lines = content.length === 0 ? 0 : content.split("\n").length;
  const words = getWords(content).length;
  const keyPoints =
    input.kind === "csv"
      ? summarizeCsvKeyPoints(content, warnings)
      : summarizeTextKeyPoints(content, warnings);
  const csv = input.kind === "csv" ? inspectCsv(content, warnings) : undefined;

  if (!content.trim()) {
    warnings.push("Document content is empty.");
  }

  if (content.length > LARGE_DOCUMENT_CHARS) {
    warnings.push("Large document: summary is based on the visible pasted content only.");
  }

  const summary: Omit<LocalDocumentSummary, "report"> = {
    name,
    kind: input.kind,
    chars: content.length,
    words,
    lines,
    csv,
    keyPoints,
    warnings: uniqueWarnings(warnings),
  };

  return {
    ...summary,
    report: createLocalDocumentReport([summary]),
  };
}

export function createLocalDocumentReport(
  summaries: Array<Omit<LocalDocumentSummary, "report"> | LocalDocumentSummary>,
): string {
  const documents = summaries.length;
  const totalWords = summaries.reduce((sum, item) => sum + item.words, 0);
  const totalChars = summaries.reduce((sum, item) => sum + item.chars, 0);
  const totalWarnings = summaries.flatMap((item) => item.warnings);
  const sections = summaries.map(formatDocumentSection).join("\n\n");

  return [
    "# Local Research Report",
    "",
    "## Summary",
    "",
    `- Documents: ${documents}`,
    `- Total words: ${totalWords}`,
    `- Total characters: ${totalChars}`,
    `- Warnings: ${totalWarnings.length}`,
    "",
    sections || "No local document content was summarized.",
    "",
    "## Local-Only Boundary",
    "",
    "This report was generated from local input only. No web research or cloud model call is required for this deterministic summary.",
  ].join("\n");
}

function normalizeDocumentName(name: string): string {
  const trimmed = name.trim();
  return trimmed || "untitled-local-document";
}

function getWords(content: string): string[] {
  return content.match(/[\p{L}\p{N}_'-]+/gu) ?? [];
}

function summarizeTextKeyPoints(content: string, warnings: string[]): string[] {
  const points = content
    .split(/\n+|(?<=[.!?])\s+/u)
    .map((line) => normalizePoint(line))
    .filter(Boolean)
    .slice(0, MAX_KEY_POINTS);

  if (points.length === 0 && content.trim()) {
    warnings.push("No clear sentence breaks found; summary uses document-level counts only.");
  }

  return points.length > 0 ? points : ["No key points detected from the provided content."];
}

function summarizeCsvKeyPoints(content: string, warnings: string[]): string[] {
  const csv = inspectCsv(content, warnings);
  const headerText = csv.headers.length > 0 ? csv.headers.join(", ") : "No headers detected";

  return [
    `CSV rows: ${csv.rows}`,
    `CSV columns: ${csv.columns}`,
    `Headers: ${headerText}`,
  ];
}

function inspectCsv(content: string, warnings: string[]): LocalCsvShape {
  const rows = content
    .split(/\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseCsvLine);

  if (rows.length === 0) {
    warnings.push("CSV content is empty.");
    return { rows: 0, columns: 0, headers: [] };
  }

  const headers = rows[0].map((cell, index) => cell || `Column ${index + 1}`);
  const columnCount = headers.length;
  const unevenRow = rows.some((row) => row.length !== columnCount);

  if (headers.length === 0) {
    warnings.push("CSV header row is empty.");
  }

  if (unevenRow) {
    warnings.push("CSV rows have uneven column counts.");
  }

  return {
    rows: Math.max(rows.length - 1, 0),
    columns: columnCount,
    headers,
  };
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      quoted = !quoted;
      continue;
    }

    if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  cells.push(current.trim());
  return cells;
}

function normalizePoint(point: string): string {
  const normalized = point.replace(/\s+/g, " ").trim();

  if (normalized.length <= MAX_POINT_LENGTH) {
    return normalized;
  }

  return `${normalized.slice(0, MAX_POINT_LENGTH - 3).trim()}...`;
}

function uniqueWarnings(warnings: string[]): string[] {
  return Array.from(new Set(warnings));
}

function formatDocumentSection(summary: Omit<LocalDocumentSummary, "report"> | LocalDocumentSummary): string {
  const lines = [
    `## ${summary.name}`,
    "",
    `- Type: ${summary.kind}`,
    `- Words: ${summary.words}`,
    `- Characters: ${summary.chars}`,
    `- Lines: ${summary.lines}`,
  ];

  if (summary.csv) {
    lines.push(`- CSV rows: ${summary.csv.rows}`);
    lines.push(`- CSV columns: ${summary.csv.columns}`);
    lines.push(`- CSV headers: ${summary.csv.headers.join(", ") || "none"}`);
  }

  lines.push("", "### Key Points", "");
  lines.push(...summary.keyPoints.map((point) => `- ${point}`));
  lines.push("", "### Warnings", "");
  lines.push(...(summary.warnings.length > 0 ? summary.warnings : ["No warnings."]).map((warning) => `- ${warning}`));

  return lines.join("\n");
}
