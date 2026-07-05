import { shouldIgnoreRepoPath } from "./ignoreRules";
import type { PackageManager, RepoMap } from "./repoMap";

export type RepoScanInput = {
  root: string;
  filePaths: string[];
  packageJson?: {
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
};

export function detectPackageManager(filePaths: string[]): PackageManager | undefined {
  const normalized = filePaths.map((path) => path.replace(/\\/g, "/").toLowerCase());
  if (normalized.includes("pnpm-lock.yaml")) return "pnpm";
  if (normalized.includes("yarn.lock")) return "yarn";
  if (normalized.includes("bun.lockb") || normalized.includes("bun.lock")) return "bun";
  if (normalized.includes("package-lock.json")) return "npm";
  return undefined;
}

export function createRepoMapFromInputs(input: RepoScanInput): RepoMap {
  const files = input.filePaths
    .map((path) => path.replace(/\\/g, "/"))
    .filter((path) => !shouldIgnoreRepoPath(path));
  const scripts = input.packageJson?.scripts ?? {};
  const allDependencies = {
    ...(input.packageJson?.dependencies ?? {}),
    ...(input.packageJson?.devDependencies ?? {}),
  };

  return {
    root: input.root,
    generatedAt: new Date().toISOString(),
    packageManager: detectPackageManager(input.filePaths),
    scripts,
    frontend: {
      framework: detectFrontendFramework(allDependencies),
      entryFiles: files.filter((path) => /src\/(main|index)\.(tsx|ts|jsx|js)$/.test(path)),
      majorComponents: files.filter((path) => /src\/.*[A-Z][^/]*\.(tsx|jsx)$/.test(path)),
    },
    backend: {
      kind: detectBackendKind(files),
      entryFiles: files.filter((path) =>
        ["src-tauri/src/lib.rs", "src-tauri/src/main.rs", "server.ts", "server.js"].includes(path),
      ),
      commands: Object.keys(scripts),
    },
    storage: {
      files: files.filter((path) => path.includes("storage") || path.includes("projectBrain")),
      schemaFiles: files.filter((path) => /schema|migration|db/i.test(path)),
    },
    tests: {
      files: files.filter((path) => /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(path)),
      commandCandidates: getValidationCommandCandidates(scripts),
    },
    agent: {
      files: files.filter((path) => /agent|localAi|model/i.test(path)),
      permissionFiles: files.filter((path) => /permission|guard|policy|security/i.test(path)),
      modelAdapterFiles: files.filter((path) => /localAi|model/i.test(path)),
    },
    risks: detectRepoRisks(files),
  };
}

function detectFrontendFramework(dependencies: Record<string, string>): string | undefined {
  if ("react" in dependencies) return "react";
  if ("vue" in dependencies) return "vue";
  if ("svelte" in dependencies) return "svelte";
  return undefined;
}

function detectBackendKind(files: string[]): RepoMap["backend"]["kind"] {
  if (files.some((path) => path.startsWith("src-tauri/"))) return "tauri";
  if (files.some((path) => /^server\.(ts|js)$/.test(path))) return "node";
  if (files.some((path) => /main\.py$|app\.py$/.test(path))) return "python";
  return "unknown";
}

function getValidationCommandCandidates(scripts: Record<string, string>): string[] {
  const candidates = ["test", "build", "typecheck", "lint"].filter((script) => script in scripts);
  return candidates.map((script) => `npm run ${script}`).map((command) => command.replace("npm run test", "npm test"));
}

function detectRepoRisks(files: string[]): string[] {
  const risks: string[] = [];
  if (files.some((path) => /command|runner|process/i.test(path))) {
    risks.push("Command execution surface detected.");
  }
  if (files.some((path) => /db|sqlite|migration/i.test(path))) {
    risks.push("Database or SQLite surface detected.");
  }
  if (files.some((path) => /permission|security|guard/i.test(path))) {
    risks.push("Permission and security policy surface detected.");
  }
  return risks;
}

