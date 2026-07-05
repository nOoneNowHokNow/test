export const defaultIgnoredPathPatterns = [
  "node_modules",
  "dist",
  "build",
  "coverage",
  "src-tauri/target",
  ".git",
  ".venv",
  ".vite",
  ".cache",
  "*.log",
  ".env",
  ".env.local",
  "*.pem",
  "*.key",
  "id_rsa",
  "credentials.json",
  "service-account.json",
];

const secretFileNames = new Set([
  ".env",
  ".env.local",
  "id_rsa",
  "credentials.json",
  "service-account.json",
]);

export function shouldIgnoreRepoPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const parts = normalized.split("/");
  const basename = parts[parts.length - 1] ?? normalized;

  if (
    parts.includes("node_modules") ||
    parts.includes(".git") ||
    parts.includes(".vite") ||
    parts.includes(".venv") ||
    parts.includes("target")
  ) {
    return true;
  }

  if (normalized.includes("src-tauri/target")) {
    return true;
  }

  if (["dist", "build", "coverage", ".cache"].some((part) => parts.includes(part))) {
    return true;
  }

  if (secretFileNames.has(basename)) {
    return true;
  }

  return (
    basename.endsWith(".log") ||
    basename.endsWith(".pem") ||
    basename.endsWith(".key")
  );
}
