export function normalizeProjectPath(path: string): string {
  const trimmed = path.trim().replace(/\\/g, "/").replace(/\/+/g, "/");
  if (!trimmed) return "";

  const driveMatch = trimmed.match(/^([a-zA-Z]):\/?(.*)$/);
  const prefix = driveMatch ? `${driveMatch[1].toUpperCase()}:` : trimmed.startsWith("//") ? "//" : "";
  const body = driveMatch ? driveMatch[2] : prefix === "//" ? trimmed.slice(2) : trimmed;
  const absolute = Boolean(driveMatch) || trimmed.startsWith("/");
  const parts = body.split("/").filter((part) => part.length > 0 && part !== ".");
  const normalized: string[] = [];

  for (const part of parts) {
    if (part === "..") {
      if (normalized.length > 0 && normalized[normalized.length - 1] !== "..") {
        normalized.pop();
      } else if (!absolute) {
        normalized.push(part);
      }
      continue;
    }
    normalized.push(part);
  }

  if (driveMatch) {
    return `${prefix}/${normalized.join("/")}`.replace(/\/$/, "");
  }
  if (trimmed.startsWith("/")) {
    return `/${normalized.join("/")}`.replace(/\/$/, "") || "/";
  }
  if (prefix === "//") {
    return `//${normalized.join("/")}`.replace(/\/$/, "");
  }
  return normalized.join("/");
}

export function normalizeComparablePath(path: string): string {
  return normalizeProjectPath(path).toLowerCase();
}

export function isAbsoluteProjectPath(path: string): boolean {
  const normalized = path.trim().replace(/\\/g, "/");
  return /^[A-Za-z]:\//.test(normalized) || normalized.startsWith("/") || normalized.startsWith("//");
}

export function containsParentTraversal(path: string): boolean {
  return path.replace(/\\/g, "/").split("/").includes("..");
}

export function dirname(path: string): string {
  const normalized = normalizeProjectPath(path);
  const index = normalized.lastIndexOf("/");
  if (index <= 0) {
    return /^[A-Za-z]:\//.test(normalized) ? normalized.slice(0, 2) : "";
  }
  return normalized.slice(0, index);
}

export function basename(path: string): string {
  const normalized = normalizeProjectPath(path);
  const index = normalized.lastIndexOf("/");
  return index === -1 ? normalized : normalized.slice(index + 1);
}

export function joinProjectPath(root: string, relativePath: string): string {
  const rootPath = normalizeProjectPath(root).replace(/\/+$/, "");
  const child = normalizeProjectPath(relativePath).replace(/^\/+/, "");
  return normalizeProjectPath(child ? `${rootPath}/${child}` : rootPath);
}

export function isPathInsideOrEqual(root: string, candidate: string): boolean {
  const comparableRoot = normalizeComparablePath(root).replace(/\/+$/, "");
  const comparableCandidate = normalizeComparablePath(candidate).replace(/\/+$/, "");
  return comparableCandidate === comparableRoot || comparableCandidate.startsWith(`${comparableRoot}/`);
}

export function relativePathFromRoot(root: string, candidate: string): string | null {
  if (!isPathInsideOrEqual(root, candidate)) return null;
  const normalizedRoot = normalizeProjectPath(root).replace(/\/+$/, "");
  const normalizedCandidate = normalizeProjectPath(candidate).replace(/\/+$/, "");
  if (normalizeComparablePath(normalizedRoot) === normalizeComparablePath(normalizedCandidate)) {
    return "";
  }
  return normalizedCandidate.slice(normalizedRoot.length + 1);
}

export function resolveInsideRoot(input: {
  root: string;
  candidate: string;
  allowRoot?: boolean;
}): { ok: true; path: string; relativePath: string } | { ok: false; reason: string } {
  if (!input.root.trim()) {
    return { ok: false, reason: "project root unresolved" };
  }
  if (!input.candidate.trim()) {
    return { ok: false, reason: "path is empty" };
  }
  if (containsParentTraversal(input.candidate)) {
    return { ok: false, reason: "path contains parent traversal" };
  }
  const absolute = isAbsoluteProjectPath(input.candidate)
    ? normalizeProjectPath(input.candidate)
    : joinProjectPath(input.root, input.candidate);
  const relativePath = relativePathFromRoot(input.root, absolute);
  if (relativePath === null) {
    return { ok: false, reason: "path is outside the approved root" };
  }
  if (!input.allowRoot && relativePath === "") {
    return { ok: false, reason: "path resolves to project root" };
  }
  return { ok: true, path: absolute, relativePath };
}

export function ancestorPaths(path: string): string[] {
  const normalized = normalizeProjectPath(path);
  const ancestors: string[] = [];
  let current = normalized;
  while (current) {
    ancestors.push(current);
    const next = dirname(current);
    if (!next || next === current) break;
    current = next;
  }
  return ancestors;
}

export function pathDepth(relativePath: string): number {
  const normalized = normalizeProjectPath(relativePath);
  return normalized ? normalized.split("/").filter(Boolean).length : 0;
}
