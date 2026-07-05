import fs from "node:fs";
import { describe, expect, it } from "vitest";

describe("authoritative control documents", () => {
  it("copies the execution contract byte-for-byte from the authoritative source text", () => {
    expect(fs.readFileSync("docs/20-codex-execution-contract.md")).toEqual(
      fs.readFileSync("Cluex-Codex-Execution-Contract-v1.txt"),
    );
  });

  it("copies the project overview byte-for-byte from the authoritative source text", () => {
    expect(fs.readFileSync("PROJECT_OVERVIEW.md")).toEqual(
      fs.readFileSync("Cluex-Project-Overview-v2.txt"),
    );
  });

  it("copies the roadmap byte-for-byte from the authoritative source text", () => {
    expect(fs.readFileSync("ROADMAP.md")).toEqual(fs.readFileSync("Cluex-Roadmap-v2.txt"));
  });

  it("preserves required authoritative policy statements", () => {
    const contract = fs.readFileSync("docs/20-codex-execution-contract.md", "utf8");
    const overview = fs.readFileSync("PROJECT_OVERVIEW.md", "utf8");
    const roadmap = fs.readFileSync("ROADMAP.md", "utf8");

    expect(contract).toContain("## 2. Vertical Slice Rule");
    expect(contract).toContain("## 5. Definition of PASS");
    expect(contract).toContain("## 7. Machine-Readable Gate");
    expect(contract).toContain("## 12. Closure Rule");
    expect(overview).toContain("Cluex is a local-first desktop AI coding agent.");
    expect(overview).toContain("SQLite-authoritative");
    expect(overview).toContain("The model is not the authority");
    expect(overview).toContain("Ollama on Windows");
    expect(roadmap).toContain("Ollama for Windows");
    expect(roadmap).toContain("LM Studio certification");
    expect(roadmap).toContain("H1 Hardware Optimization");
    expect(roadmap).toContain("llama.cpp sidecar");
  });
});
