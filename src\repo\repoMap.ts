export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

export type RepoMap = {
  root: string;
  generatedAt: string;
  packageManager?: PackageManager;
  scripts: Record<string, string>;
  frontend: {
    framework?: string;
    entryFiles: string[];
    majorComponents: string[];
  };
  backend: {
    kind?: "tauri" | "node" | "python" | "unknown";
    entryFiles: string[];
    commands: string[];
  };
  storage: {
    files: string[];
    schemaFiles: string[];
  };
  tests: {
    files: string[];
    commandCandidates: string[];
  };
  agent: {
    files: string[];
    permissionFiles: string[];
    modelAdapterFiles: string[];
  };
  risks: string[];
};

