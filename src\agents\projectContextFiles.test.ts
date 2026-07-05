import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriBackend = vi.hoisted(() => ({
  getCluexToolRoot: vi.fn(),
  isTauriRuntime: vi.fn(),
  listProjectFiles: vi.fn(),
  loadProjectIndexSnapshot: vi.fn(),
  readTextFile: vi.fn(),
  saveProjectIndexSnapshot: vi.fn(),
}));

vi.mock("../tauriBackend", () => tauriBackend);

const project = {
  id: "project_1",
  name: "External app",
  description: "",
  rootPath: "C:/Users/ADMIN/Documents/external-app",
  status: "planning" as const,
  createdAt: "2026-06-15T00:00:00.000Z",
  updatedAt: "2026-06-15T00:00:00.000Z",
};

describe("active project context files", () => {
  beforeEach(() => {
    vi.resetModules();
    tauriBackend.isTauriRuntime.mockReset();
    tauriBackend.getCluexToolRoot.mockReset();
    tauriBackend.listProjectFiles.mockReset();
    tauriBackend.loadProjectIndexSnapshot.mockReset();
    tauriBackend.readTextFile.mockReset();
    tauriBackend.saveProjectIndexSnapshot.mockReset();
    tauriBackend.getCluexToolRoot.mockResolvedValue("C:/Users/ADMIN/Documents/cluex");
    tauriBackend.loadProjectIndexSnapshot.mockResolvedValue(null);
    tauriBackend.saveProjectIndexSnapshot.mockResolvedValue(undefined);
  });

  it("resolves New Task project files directly from activeProject.rootPath", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(fileList([
      {
        path: "C:/Users/ADMIN/Documents/external-app/README.md",
        isDir: false,
        sizeBytes: 12,
      },
      {
        path: "C:/Users/ADMIN/Documents/external-app/index.html",
        isDir: false,
        sizeBytes: 20,
      },
      {
        path: "C:/Users/ADMIN/Documents/external-app/assets",
        isDir: true,
        sizeBytes: 0,
      },
      {
        path: "C:/Users/ADMIN/Documents/external-app/assets/app.js",
        isDir: false,
        sizeBytes: 30,
      },
    ]));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project);

    expect(tauriBackend.listProjectFiles).toHaveBeenCalledWith(project.rootPath, "C:/Users/ADMIN/Documents/cluex");
    expect(result.projectFiles).toEqual(["README.md", "index.html", "assets/app.js"]);
    expect(result.warning).toBeUndefined();
  });

  it("returns React project files while ignoring generated and secret paths", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(fileList([
      absoluteEntry("package.json"),
      absoluteEntry("src/main.tsx"),
      absoluteEntry("src/App.tsx"),
      absoluteEntry("node_modules/react/index.js"),
      absoluteEntry("dist/assets/index.js"),
      absoluteEntry(".git/config"),
      absoluteEntry(".env"),
    ]));
    tauriBackend.readTextFile.mockResolvedValue({
      path: "C:/Users/ADMIN/Documents/external-app/package.json",
      content: JSON.stringify({ scripts: { build: "vite build" } }),
      sizeBytes: 40,
    });
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project);

    expect(result.projectFiles).toEqual(["package.json", "src/main.tsx", "src/App.tsx"]);
    expect(result.packageJsonText).toContain("vite build");
  });

  it("uses a guarded direct package.json read when file listing is empty", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(fileList([]));
    tauriBackend.readTextFile.mockResolvedValue({
      path: "C:/Users/ADMIN/Documents/external-app/package.json",
      content: JSON.stringify({ scripts: { test: "vitest" } }),
      sizeBytes: 40,
    });
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project);

    expect(tauriBackend.readTextFile).toHaveBeenCalledWith({
      projectRoot: project.rootPath,
      path: "C:/Users/ADMIN/Documents/external-app/package.json",
      maxBytes: 128_000,
    });
    expect(result.projectFiles).toEqual(["package.json"]);
    expect(result.packageJsonText).toContain("vitest");
    expect(result.warning).toBeUndefined();
  });

  it("still reports an empty project when direct package.json read fails", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(fileList([]));
    tauriBackend.readTextFile.mockRejectedValue(new Error("missing"));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project);

    expect(result.projectFiles).toEqual([]);
    expect(result.packageJsonText).toBeUndefined();
    expect(result.warning).toBe("Project folder is empty.");
  });

  it("returns Rust project files while ignoring target", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(fileList([
      absoluteEntry("Cargo.toml"),
      absoluteEntry("src/main.rs"),
      absoluteEntry("target/debug/app.exe"),
    ]));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project);

    expect(result.projectFiles).toEqual(["Cargo.toml", "src/main.rs"]);
  });

  it("never falls back to Cluex source files when active project scanning fails", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockRejectedValue(new Error("scan failed"));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project);

    expect(result.projectFiles).toEqual([]);
    expect(result.warning).toContain("scan failed");
    expect(result.blocked).toBe(true);
    expect(JSON.stringify(result)).not.toContain("C:/Users/ADMIN/Documents/cluex/src");
  });

  it("blocks production context flow when native scanner rejects the tool root", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockRejectedValue(new Error("Blocked: selected project is inside the Cluex tool root."));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles({ ...project, rootPath: "C:/Users/ADMIN/Documents/cluex" });

    expect(result.blocked).toBe(true);
    expect(result.projectFiles).toEqual([]);
    expect(result.warning).toContain("tool root");
  });

  it("reads bounded selected source excerpts with provenance for the model prompt", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(fileList([
      absoluteEntry("package.json"),
      absoluteEntry("src/math.ts"),
    ]));
    tauriBackend.readTextFile.mockImplementation(async (input: { path: string }) => ({
      path: input.path,
      content: input.path.endsWith("package.json")
        ? JSON.stringify({ scripts: { test: "vitest" } })
        : "export function calculateTotal() {\n  return 1;\n}",
      sizeBytes: 44,
      contentHash: input.path.endsWith("math.ts") ? "fnv1a_real_math" : "fnv1a_package",
    }));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project, {
      query: "fix calculateTotal in src/math.ts",
      runId: "run_1",
    });

    expect(result.blocked).toBeFalsy();
    expect(result.contextExcerpts?.[0]).toMatchObject({
      projectId: project.id,
      relativePath: "src/math.ts",
      canonicalPathValid: true,
      contentHash: "fnv1a_real_math",
      untrustedData: true,
    });
    expect(result.contextExcerpts?.[0]?.text).toContain("calculateTotal");
  });

  it("selects an explicitly named late file without preloading the first 96 source files", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    const lateEntries = Array.from({ length: 160 }, (_, index) =>
      absoluteEntry(`src/file-${index.toString().padStart(3, "0")}.ts`),
    );
    tauriBackend.listProjectFiles.mockResolvedValue(
      fileList([
        absoluteEntry("package.json"),
        ...lateEntries,
      ]),
    );
    tauriBackend.readTextFile.mockImplementation(async (input: { path: string }) => ({
      path: input.path,
      content: input.path.endsWith("package.json")
        ? JSON.stringify({ scripts: { test: "vitest" } })
        : `export const lateFile = "${input.path.split("/").pop()}";`,
      sizeBytes: 64,
      contentHash: input.path.endsWith("package.json") ? "pkg_hash" : "late_hash",
    }));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project, {
      query: "fix src/file-159.ts now",
      runId: "run_late_file",
    });

    const sourceReads = tauriBackend.readTextFile.mock.calls
      .map(([input]) => input.path as string)
      .filter((path) => path.includes("/src/"));

    expect(result.contextExcerpts?.[0]?.relativePath).toBe("src/file-159.ts");
    expect(sourceReads).toContain("C:/Users/ADMIN/Documents/external-app/src/file-159.ts");
    expect(sourceReads.length).toBeLessThanOrEqual(8);
    expect(tauriBackend.saveProjectIndexSnapshot).toHaveBeenCalledTimes(1);
  });

  it("bounds aggregate selected context excerpts", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.listProjectFiles.mockResolvedValue(
      fileList([
        absoluteEntry("src/large-a.ts"),
        absoluteEntry("src/large-b.ts"),
        absoluteEntry("src/large-c.ts"),
      ]),
    );
    tauriBackend.readTextFile.mockImplementation(async (input: { path: string }) => ({
      path: input.path,
      content: "export const marker = true;\n".repeat(5_000),
      sizeBytes: 140_000,
      contentHash: `hash_${input.path.split("/").pop()}`,
    }));
    const { resolveProjectContextFiles } = await import("./projectContextFiles");

    const result = await resolveProjectContextFiles(project, {
      query: "fix src/large-a.ts src/large-b.ts src/large-c.ts",
      runId: "run_context_bound",
    });

    const totalExcerptBytes = result.contextExcerpts?.reduce((sum, excerpt) => sum + excerpt.text.length, 0) ?? 0;
    expect(totalExcerptBytes).toBeLessThanOrEqual(128_000);
    expect(result.contextExcerpts?.some((excerpt) => excerpt.truncated)).toBe(true);
  });
});

function fileList(entries: Array<{ path: string; isDir: boolean; sizeBytes: number; modifiedAt?: string; symlink?: boolean }>) {
  return {
    entries,
    truncated: false,
    maximumEntries: 500,
    entriesVisited: entries.length,
  };
}

function absoluteEntry(relativePath: string) {
  return {
    path: `C:/Users/ADMIN/Documents/external-app/${relativePath}`,
    isDir: false,
    sizeBytes: 10,
  };
}
