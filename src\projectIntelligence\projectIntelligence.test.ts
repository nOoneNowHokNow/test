import { describe, expect, it } from "vitest";
import {
  assertRunProjectBinding,
  buildCommandProposal,
  buildRepoMap,
  discoverValidationPlan,
  getChangedIndexEntries,
  getTemplateDescriptor,
  getTemplateFiles,
  resolveProjectRoot,
  selectContext,
  validateTemplateRelativePath,
} from "./index";
import type { KnownProjectFile } from "./types";

const root = "C:/Users/ADMIN/Projects/demo";

describe("project intelligence root resolution", () => {
  it("resolves React/Vite single package with shared roots", () => {
    const resolution = resolveProjectRoot({
      projectId: "p1",
      inputPath: root,
      entries: entries(["package.json", "package-lock.json", "vite.config.ts", "src/main.tsx"]),
      manifestTextByPath: {
        "package.json": JSON.stringify({ dependencies: { react: "18", vite: "6" } }),
      },
    });

    expect(resolution.projectKind).toBe("react-vite");
    expect(resolution.workspaceRoot).toBe(root);
    expect(resolution.packageRoot).toBe(root);
    expect(resolution.lockfilePaths).toContain("package-lock.json");
    expect(resolution.confidence).toBe("high");
  });

  it("resolves npm and pnpm workspace roots distinctly from nested packages", () => {
    const npm = resolveProjectRoot({
      projectId: "p2",
      inputPath: `${root}/packages/app`,
      entries: entries(["package.json", "packages/app/package.json", "packages/api/package.json"]),
      manifestTextByPath: {
        "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
      },
    });
    expect(npm.projectKind).toBe("npm-workspace");
    expect(npm.workspaceRoot).toBe(root);
    expect(npm.packageRoot).toBe(`${root}/packages/app`);

    const pnpm = resolveProjectRoot({
      projectId: "p3",
      inputPath: `${root}/apps/web`,
      entries: entries(["pnpm-workspace.yaml", "apps/web/package.json", "packages/lib/package.json"]),
    });
    expect(pnpm.projectKind).toBe("pnpm-workspace");
    expect(pnpm.packageRoot).toBe(`${root}/apps/web`);
  });

  it("supports Rust crate, Rust workspace, Python, mixed Tauri, and static roots", () => {
    expect(resolveProjectRoot({ projectId: "rust", inputPath: root, entries: entries(["Cargo.toml", "src/main.rs"]) }).projectKind).toBe("rust-crate");
    expect(
      resolveProjectRoot({
        projectId: "rustws",
        inputPath: root,
        entries: entries(["Cargo.toml", "crates/app/Cargo.toml"]),
        manifestTextByPath: { "Cargo.toml": "[workspace]\nmembers = [\"crates/*\"]" },
      }).projectKind,
    ).toBe("rust-workspace");
    expect(resolveProjectRoot({ projectId: "py", inputPath: root, entries: entries(["pyproject.toml", "app/main.py"]) }).projectKind).toBe("python");
    expect(resolveProjectRoot({ projectId: "tauri", inputPath: root, entries: entries(["package.json", "src-tauri/Cargo.toml"]) }).projectKind).toBe("tauri-react");
    expect(resolveProjectRoot({ projectId: "static", inputPath: root, entries: entries(["index.html", "assets/app.js"]) }).projectKind).toBe("static");
  });

  it("fails closed for tool root and detects ambiguous child roots", () => {
    const rejected = resolveProjectRoot({
      projectId: "tool",
      inputPath: "C:/Users/ADMIN/Documents/cluex",
      toolRoot: "C:/Users/ADMIN/Documents/cluex",
      entries: entries(["package.json"], "C:/Users/ADMIN/Documents/cluex"),
    });
    expect(rejected.confidence).toBe("rejected");
    expect(rejected.resolutionWarnings).toContain("tool-root-rejected");

    const ambiguous = resolveProjectRoot({
      projectId: "amb",
      inputPath: root,
      entries: entries(["apps/a/package.json", "apps/b/package.json"]),
    });
    expect(ambiguous.confidence).toBe("ambiguous");
  });

  it("keeps active runs bound to their original project", () => {
    expect(assertRunProjectBinding({ runProjectId: "p1", selectedProjectId: "p2" })).toMatchObject({
      ok: false,
    });
  });
});

describe("safe repo map and indexing", () => {
  it("respects built-in, root, and nested ignore rules while classifying files", () => {
    const resolution = resolveProjectRoot({
      projectId: "p1",
      inputPath: root,
      entries: entries(["package.json", ".gitignore", "src/App.tsx", "src/tmp.txt", "src/.gitignore", "src/generated.js", "node_modules/react/index.js", "target/debug/app.exe"]),
    });
    const repoMap = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["package.json", ".gitignore", "src/App.tsx", "src/tmp.txt", "src/.gitignore", "src/generated.js", "node_modules/react/index.js", "target/debug/app.exe"], root, {
        "src/App.tsx": "export function App() { return null; }",
        ".gitignore": "src/tmp.txt\n",
        "src/.gitignore": "generated.js\n",
      }),
      fileTextByPath: {
        ".gitignore": "src/tmp.txt\n",
        "src/.gitignore": "generated.js\n",
        "src/App.tsx": "export function App() { return null; }",
      },
    });

    expect(repoMap.fileEntries.find((entry) => entry.relativePath === "src/App.tsx")?.symbolSummary).toContain("App");
    expect(repoMap.fileEntries.find((entry) => entry.relativePath === "src/tmp.txt")?.ignored).toBe(true);
    expect(repoMap.fileEntries.find((entry) => entry.relativePath === "src/generated.js")?.ignored).toBe(true);
    expect(repoMap.ignoredCounts["built-in exclusion: node_modules"]).toBe(1);
    expect(repoMap.ignoredCounts["built-in exclusion: target"]).toBe(1);
  });

  it("honors nested gitignore negation rules without silently discarding them", () => {
    const resolution = resolveProjectRoot({
      projectId: "p1",
      inputPath: root,
      entries: entries(["package.json", ".gitignore", "src/drop.ts", "src/keep.ts"]),
    });
    const repoMap = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["package.json", ".gitignore", "src/drop.ts", "src/keep.ts"], root, {
        ".gitignore": "src/*.ts\n!src/keep.ts\n",
      }),
      fileTextByPath: {
        ".gitignore": "src/*.ts\n!src/keep.ts\n",
      },
    });

    expect(repoMap.fileEntries.find((entry) => entry.relativePath === "src/drop.ts")?.ignored).toBe(true);
    expect(repoMap.fileEntries.find((entry) => entry.relativePath === "src/keep.ts")?.ignored).toBe(false);
    expect(repoMap.fileEntries.find((entry) => entry.relativePath === "src/keep.ts")?.ignoreReason).toContain("!src/keep.ts");
  });

  it("marks binary, symlink, large, and truncated scans truthfully", () => {
    const resolution = resolveProjectRoot({ projectId: "p1", inputPath: root, entries: entries(["package.json", "src/a.ts", "assets/model.gguf"]) });
    const repoMap = buildRepoMap({
      rootResolution: resolution,
      entries: [
        ...entries(["package.json", "src/a.ts", "assets/model.gguf"]),
        entry("linked/outside.ts", { symlink: true, sizeBytes: 12 }),
      ],
      limits: { maxFiles: 2 },
    });

    expect(repoMap.truncated).toBe(true);
    expect(repoMap.fileEntries.some((item) => item.ignoreReason?.includes("symlink"))).toBe(true);
  });

  it("re-indexes changed content even when the filename is unchanged", () => {
    const resolution = resolveProjectRoot({ projectId: "p1", inputPath: root, entries: entries(["src/a.ts"]) });
    const first = buildRepoMap({ rootResolution: resolution, entries: entries(["src/a.ts"]), fileTextByPath: { "src/a.ts": "export const a = 1;" } });
    const second = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts"]),
      fileTextByPath: { "src/a.ts": "export const a = 2;" },
      previousMap: first,
    });
    expect(getChangedIndexEntries(first, second).map((item) => item.relativePath)).toEqual(["src/a.ts"]);
  });

  it("reuses unchanged index metadata from the previous snapshot when source text is not re-read", () => {
    const resolution = resolveProjectRoot({ projectId: "p1", inputPath: root, entries: entries(["src/a.ts"]) });
    const first = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts"]),
      fileTextByPath: { "src/a.ts": "export const reused = true;" },
    });
    const second = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts"]),
      previousMap: first,
    });

    expect(second.fileEntries[0]?.contentHash).toBe(first.fileEntries[0]?.contentHash);
    expect(second.fileEntries[0]?.symbolSummary).toContain("reused");
  });

  it("tracks new and deleted files in incremental index metadata", () => {
    const resolution = resolveProjectRoot({
      projectId: "p1",
      inputPath: root,
      entries: entries(["src/a.ts", "src/old.ts"]),
    });
    const first = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts", "src/old.ts"]),
      fileTextByPath: {
        "src/a.ts": "export const a = 1;",
        "src/old.ts": "export const old = true;",
      },
    });
    const second = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts", "src/new.ts"]),
      fileTextByPath: {
        "src/new.ts": "export const added = true;",
      },
      previousMap: first,
    });

    expect(getChangedIndexEntries(first, second).map((item) => item.relativePath)).toEqual(["src/new.ts"]);
    expect(second.fileEntries.map((item) => item.relativePath)).not.toContain("src/old.ts");
  });

  it("falls back safely when a previous index snapshot is incompatible", () => {
    const resolution = resolveProjectRoot({ projectId: "p1", inputPath: root, entries: entries(["src/a.ts"]) });
    const first = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts"]),
      fileTextByPath: { "src/a.ts": "export const a = 1;" },
    });
    const corrupted = {
      ...first,
      fileEntries: first.fileEntries.map((item) => ({ ...item, canonicalPath: "C:/outside/src/a.ts" })),
    };
    const rebuilt = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts"]),
      previousMap: corrupted,
    });

    expect(rebuilt.fileEntries[0]?.canonicalPath).toBe(`${root}/src/a.ts`);
    expect(rebuilt.fileEntries[0]?.contentHash).toBe("");
  });
});

describe("context selection", () => {
  it("prioritizes explicit files, symbols, stack traces, related tests, and budgets", () => {
    const resolution = resolveProjectRoot({ projectId: "p1", inputPath: root, entries: entries(["package.json", "src/math.ts", "src/math.test.ts", "src/other.ts"]) });
    const repoMap = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["package.json", "src/math.ts", "src/math.test.ts", "src/other.ts"]),
      fileTextByPath: {
        "src/math.ts": "export function calculateTotal() { return 1; }",
        "src/math.test.ts": "import { calculateTotal } from './math';",
        "src/other.ts": "export const other = true;",
      },
    });
    const selection = selectContext({
      repoMap,
      runId: "run1",
      query: "fix calculateTotal error at src/math.ts:12",
      budget: { maxFiles: 2, maxTokens: 2_000 },
    });

    expect(selection.selectedCandidates.map((item) => item.path)).toEqual(["src/math.ts", "src/math.test.ts"]);
    expect(selection.selectionReasons).toContain("explicit file mention");
    expect(selection.truncated).toBe(true);
  });

  it("can select an explicitly named late-sorting source file beyond the first 150 entries", () => {
    const lateFiles = Array.from({ length: 160 }, (_, index) => `src/file-${index.toString().padStart(3, "0")}.ts`);
    const target = "src/file-159.ts";
    const resolution = resolveProjectRoot({
      projectId: "p1",
      inputPath: root,
      entries: entries(["package.json", ...lateFiles]),
    });
    const repoMap = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["package.json", ...lateFiles]),
      fileTextByPath: { "package.json": JSON.stringify({ name: "demo" }) },
    });

    const selection = selectContext({
      repoMap,
      runId: "run-late",
      query: `fix stack trace in ${target}`,
      budget: { maxFiles: 4, maxTokens: 4_000 },
    });

    expect(selection.selectedCandidates[0]?.path).toBe(target);
    expect(selection.selectionReasons).toContain("explicit file mention");
  });
});

describe("structured command policy and validation discovery", () => {
  it("grounds validation commands in package manager lockfiles and blocks wrong cwd/unknown commands", () => {
    const resolution = resolveProjectRoot({
      projectId: "p1",
      inputPath: root,
      entries: entries(["package.json", "pnpm-lock.yaml"]),
      manifestTextByPath: { "package.json": JSON.stringify({ scripts: { test: "vitest", build: "vite build" } }) },
    });
    const repoMap = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["package.json", "pnpm-lock.yaml"]),
      fileTextByPath: { "package.json": JSON.stringify({ scripts: { test: "vitest", build: "vite build" } }) },
    });
    const plan = discoverValidationPlan({
      projectId: "p1",
      rootResolution: resolution,
      repoMap,
      manifestTextByPath: { "package.json": JSON.stringify({ scripts: { test: "vitest", build: "vite build" } }) },
    });
    expect(plan.commands.map((item) => item.command)).toEqual(["pnpm test", "pnpm run build"]);

    const grounded = buildCommandProposal({
      id: "cmd1",
      runId: "run1",
      projectId: "p1",
      source: "validation_discovery",
      command: "pnpm test",
      cwd: root,
      rootResolution: resolution,
      validationPlan: plan,
    });
    expect(grounded.kind).toBe("validation");
    expect(grounded.blocked).toBe(false);

    expect(
      buildCommandProposal({
        id: "cmd2",
        runId: "run1",
        projectId: "p1",
        source: "model",
        command: "node script.js",
        cwd: root,
        rootResolution: resolution,
      }).blocked,
    ).toBe(true);
    expect(
      buildCommandProposal({
        id: "cmd3",
        runId: "run1",
        projectId: "p1",
        source: "validation_discovery",
        command: "pnpm test",
        cwd: "C:/outside",
        rootResolution: resolution,
        validationPlan: plan,
      }).blocked,
    ).toBe(true);
  });

  it("discovers Cargo and pytest validation without inventing missing npm scripts", () => {
    const rust = resolveProjectRoot({ projectId: "rust", inputPath: root, entries: entries(["Cargo.toml"]) });
    expect(discoverValidationPlan({ projectId: "rust", rootResolution: rust }).commands.map((item) => item.command)).toEqual([
      "cargo check",
      "cargo test",
    ]);
    const node = resolveProjectRoot({ projectId: "node", inputPath: root, entries: entries(["package.json"]), manifestTextByPath: { "package.json": JSON.stringify({ scripts: { dev: "vite" } }) } });
    expect(discoverValidationPlan({ projectId: "node", rootResolution: node, manifestTextByPath: { "package.json": JSON.stringify({ scripts: { dev: "vite" } }) } }).commands).toEqual([]);
    const py = resolveProjectRoot({ projectId: "py", inputPath: root, entries: entries(["pyproject.toml", "tests/test_app.py"]) });
    expect(discoverValidationPlan({ projectId: "py", rootResolution: py }).commands[0].command).toBe("python -m pytest");
  });
});

describe("template registry", () => {
  it("contains five enabled deterministic starter templates and rejects unsafe paths", () => {
    for (const id of ["static_html", "react_vite_ts", "node_api", "python_fastapi", "tauri_react"] as const) {
      expect(getTemplateDescriptor(id).files.length).toBeGreaterThan(0);
      expect(getTemplateFiles(id).length).toBeGreaterThan(0);
      expect(getTemplateDescriptor(id).networkRequired).toBe(false);
    }
    expect(() => validateTemplateRelativePath("../outside.txt")).toThrow(/parent traversal/);
    expect(() => validateTemplateRelativePath("C:/outside.txt")).toThrow(/relative/);
    expect(() => validateTemplateRelativePath("CON/readme.txt")).toThrow(/reserved Windows/);
  });
});

function entries(paths: string[], base = root, contentByPath: Record<string, string> = {}): KnownProjectFile[] {
  return paths.map((relativePath) => entry(relativePath, { content: contentByPath[relativePath] }, base));
}

function entry(relativePath: string, options: Partial<KnownProjectFile> = {}, base = root): KnownProjectFile {
  return {
    path: `${base}/${relativePath}`,
    isDir: false,
    sizeBytes: options.content?.length ?? options.sizeBytes ?? 10,
    ...options,
  };
}
