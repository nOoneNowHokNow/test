import type { RepoMap } from "./repoMap";

export function createOnboardingSummary(repoMap: RepoMap): string {
  return [
    `Root: ${repoMap.root}`,
    `Package manager: ${repoMap.packageManager ?? "unknown"}`,
    `Frontend: ${repoMap.frontend.framework ?? "unknown"} (${repoMap.frontend.entryFiles.join(", ") || "no entry detected"})`,
    `Backend: ${repoMap.backend.kind ?? "unknown"} (${repoMap.backend.entryFiles.join(", ") || "no entry detected"})`,
    `Agent modules: ${repoMap.agent.files.length}`,
    `Storage modules: ${repoMap.storage.files.length}`,
    `Tests: ${repoMap.tests.files.length} files; candidates: ${repoMap.tests.commandCandidates.join(", ") || "none"}`,
    `Risks: ${repoMap.risks.join(" ") || "none detected"}`,
  ].join("\n");
}

