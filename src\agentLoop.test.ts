import { describe, expect, it } from "vitest";
import { parseAgentActionResult } from "./agentLoop";
import type { ProjectRecord } from "./types";

const project: ProjectRecord = {
  id: "project_1",
  name: "Cluex",
  description: "Test project",
  rootPath: "C:\\repo",
  status: "planning",
  createdAt: "2026-06-24T00:00:00.000Z",
  updatedAt: "2026-06-24T00:00:00.000Z",
};

function parse(output: string) {
  return parseAgentActionResult(project, output, {
    accessProfileId: "ask_for_approval",
    taskText: "Create or update index.html in the active project.",
  });
}

describe("structured action parsing", () => {
  it("supports action + arguments", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        arguments: {
          path: "index.html",
          content: "<!doctype html><html><body>Test</body></html>",
        },
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.type).toBe("write_file");
      expect(result.proposals[0]?.displayPath).toBe("index.html");
      expect(result.proposals[0]?.contentPreview).toBe("<!doctype html><html><body>Test</body></html>");
    }
  });

  it("supports actionType + payload", () => {
    const result = parse(
      JSON.stringify({
        actionType: "write_file",
        payload: {
          path: "index.html",
          contentPreview: "<!doctype html><html><body>Payload</body></html>",
        },
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.contentPreview).toContain("Payload");
    }
  });

  it("supports type + input string", () => {
    const result = parse(
      JSON.stringify({
        type: "write_file",
        input: "{\"path\":\"index.html\",\"content\":\"<!doctype html><html><body>Input</body></html>\"}",
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.contentPreview).toContain("Input");
    }
  });

  it("supports stringified nested arguments", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        arguments: "{\"path\":\"index.html\",\"content\":\"<!doctype html><html><body>String args</body></html>\"}",
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.contentPreview).toContain("String args");
    }
  });

  it("fails with typed conflict for outer and inner action type", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        arguments: {
          type: "read_file",
          path: "index.html",
          content: "<!doctype html><html><body>Conflict</body></html>",
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("conflicting_action_type");
      expect(result.code).toBe("normalization_failed");
    }
  });

  it("fails with typed conflict for outer and inner paths", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        path: "index.html",
        arguments: {
          path: "other.html",
          content: "<!doctype html><html><body>Conflict path</body></html>",
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("conflicting_action_path");
    }
  });

  it("keeps maximum unwrap depth enforced", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        arguments: {
          payload: {
            payload: {
              payload: {
                payload: {
                  path: "index.html",
                  content: "<!doctype html><html><body>Too deep</body></html>",
                },
              },
            },
          },
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("Maximum nested envelope depth exceeded");
    }
  });

  it("fails typed for unsupported unknown wrapper", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        wrapper: {
          path: "index.html",
          content: "<!doctype html><html><body>Unknown</body></html>",
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("unsupported_nested_wrapper");
      expect(result.code).toBe("normalization_failed");
    }
  });

  it("writes nested HTML content instead of wrapper JSON", () => {
    const result = parse(
      JSON.stringify({
        action: "write_file",
        arguments: {
          path: "index.html",
          content: "<!doctype html><html><body><h1>Nested action smoke</h1></body></html>",
        },
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.contentPreview).toContain("<h1>Nested action smoke</h1>");
      expect(result.proposals[0]?.contentPreview?.trim().startsWith("{")).toBe(false);
    }
  });
});
