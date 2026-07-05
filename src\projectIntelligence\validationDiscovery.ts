import type { ProjectRootResolution, RepoMap, ValidationPlan, ValidationPlanCommand } from "./types";
import { basename, dirname, joinProjectPath, normalizeComparablePath } from "./path";

export type DiscoverValidationPlanInput = {
  projectId: string;
  rootResolution: ProjectRootResolution;
  repoMap?: RepoMap;
  manifestTextByPath?: Record<string, string>;
  changedPaths?: string[];
  now?: string;
};

export function discoverValidationPlan(input: DiscoverValidationPlanInput): ValidationPlan {
  const now = input.now ?? new Date().toISOString();
  const commands: ValidationPlanCommand[] = [];
  const warnings: string[] = [];
  const discoveredFrom = new Set<string>();
  const packageRoot = input.rootResolution.packageRoot;
  const manifestTexts = normalizeManifestTextMap(input.manifestTextByPath);
  const packageJsonPath = findManifestPath(input, "package.json");
  const packageJsonText = packageJsonPath ? manifestTexts.get(normalizeComparablePath(packageJsonPath)) : undefined;
  const packageManager = detectPackageManager(input, packageJsonPath ? dirname(packageJsonPath) : "");

  if (packageJsonText) {
    const scripts = parsePackageScripts(packageJsonText);
    discoveredFrom.add(packageJsonPath ?? "package.json");
    for (const script of ["test", "build", "typecheck", "lint"] as const) {
      if (!(script in scripts)) continue;
      const executable = packageManager;
      const argv = script === "test" ? ["test"] : ["run", script];
      commands.push(command({
        id: `${input.projectId}_${script}`,
        command: [executable, ...argv].join(" "),
        executable,
        argv,
        cwd: packageJsonPath ? joinProjectPath(input.rootResolution.workspaceRoot, dirname(packageJsonPath)) : packageRoot,
        reason: `package.json defines a ${script} script.`,
        kind: script === "build" ? "build" : script,
        groundedFrom: [packageJsonPath ?? "package.json"],
      }));
    }
  } else if (input.rootResolution.manifestPaths.includes("package.json")) {
    warnings.push("package.json exists but could not be read or parsed");
  }

  const cargoManifest = findManifestPath(input, "Cargo.toml");
  if (cargoManifest) {
    discoveredFrom.add(cargoManifest);
    const cwd = joinProjectPath(input.rootResolution.workspaceRoot, dirname(cargoManifest));
    commands.push(command({
      id: `${input.projectId}_cargo_check`,
      command: "cargo check",
      executable: "cargo",
      argv: ["check"],
      cwd,
      reason: "Cargo.toml detected.",
      kind: "check",
      groundedFrom: [cargoManifest],
    }));
    commands.push(command({
      id: `${input.projectId}_cargo_test`,
      command: "cargo test",
      executable: "cargo",
      argv: ["test"],
      cwd,
      reason: "Cargo.toml detected.",
      kind: "test",
      groundedFrom: [cargoManifest],
    }));
  }

  const pyproject = findManifestPath(input, "pyproject.toml");
  const pytestConfig = input.repoMap?.configs.find((path) => basename(path).toLowerCase() === "pytest.ini");
  const pythonTests = input.repoMap?.tests.some((path) => path.endsWith(".py"));
  if (pyproject || pytestConfig || pythonTests) {
    const source = pyproject ?? pytestConfig ?? "tests/*.py";
    discoveredFrom.add(source);
    commands.push(command({
      id: `${input.projectId}_pytest`,
      command: "python -m pytest",
      executable: "python",
      argv: ["-m", "pytest"],
      cwd: pyproject ? joinProjectPath(input.rootResolution.workspaceRoot, dirname(pyproject)) : packageRoot,
      reason: pyproject ? "pyproject.toml detected." : "Python test configuration or tests detected.",
      kind: "test",
      groundedFrom: [source],
    }));
  }

  const ordered = dedupeCommands(commands).sort(commandSort);
  return {
    id: `${input.projectId}_${input.rootResolution.rootResolutionRevision}_${input.repoMap?.indexRevision ?? "no_index"}`,
    projectId: input.projectId,
    packageRoot,
    rootResolutionRevision: input.rootResolution.rootResolutionRevision,
    indexRevision: input.repoMap?.indexRevision,
    discoveredFrom: [...discoveredFrom].sort(),
    commands: ordered,
    selectionReason:
      ordered.length === 0
        ? "No grounded validation command was discovered from manifests."
        : `Discovered ${ordered.length} grounded validation command${ordered.length === 1 ? "" : "s"} from project manifests.`,
    grounded: ordered.length > 0,
    warnings,
    createdAt: now,
  };
}

function command(input: ValidationPlanCommand): ValidationPlanCommand {
  return input;
}

function normalizeManifestTextMap(input?: Record<string, string>): Map<string, string> {
  const result = new Map<string, string>();
  for (const [path, text] of Object.entries(input ?? {})) {
    result.set(normalizeComparablePath(path), text);
    result.set(normalizeComparablePath(basename(path)), text);
  }
  return result;
}

function findManifestPath(input: DiscoverValidationPlanInput, name: string): string | undefined {
  const fromMap = input.repoMap?.manifests.find((path) => basename(path).toLowerCase() === name.toLowerCase());
  if (fromMap) return fromMap;
  return input.rootResolution.manifestPaths.find((path) => basename(path).toLowerCase() === name.toLowerCase());
}

function parsePackageScripts(text: string): Record<string, string> {
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, "").trim()) as { scripts?: Record<string, string> };
    return parsed.scripts ?? {};
  } catch {
    return {};
  }
}

function detectPackageManager(input: DiscoverValidationPlanInput, packageRelativeRoot: string): "npm" | "pnpm" | "yarn" | "bun" {
  const lockfiles = input.repoMap?.lockfiles ?? input.rootResolution.lockfilePaths;
  const scoped = lockfiles.filter((path) => !packageRelativeRoot || path.startsWith(`${packageRelativeRoot}/`) || dirname(path) === packageRelativeRoot);
  const all = scoped.length > 0 ? scoped : lockfiles;
  if (all.some((path) => basename(path).toLowerCase() === "pnpm-lock.yaml")) return "pnpm";
  if (all.some((path) => basename(path).toLowerCase() === "yarn.lock")) return "yarn";
  if (all.some((path) => ["bun.lockb", "bun.lock"].includes(basename(path).toLowerCase()))) return "bun";
  return "npm";
}

function dedupeCommands(commands: ValidationPlanCommand[]): ValidationPlanCommand[] {
  const byKey = new Map<string, ValidationPlanCommand>();
  for (const item of commands) {
    byKey.set(`${item.cwd}:${item.command}`, item);
  }
  return [...byKey.values()];
}

function commandSort(left: ValidationPlanCommand, right: ValidationPlanCommand): number {
  const order = ["check", "test", "build", "typecheck", "lint", "security", "other"];
  return order.indexOf(left.kind) - order.indexOf(right.kind) || left.command.localeCompare(right.command);
}
