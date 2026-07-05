import { describe, expect, it } from "vitest";
import {
  detectExplicitFileCreation,
  parseAgentActionEnvelope,
  parseAgentActionResult,
  repairAgentOutput,
} from "../agentLoop";

const project = {
  id: "project_test",
  name: "Test project",
  description: "",
  rootPath: "C:\\repo",
  status: "planning" as const,
  createdAt: "2026-06-23T00:00:00.000Z",
  updatedAt: "2026-06-23T00:00:00.000Z",
};

const SANITIZED_PACKAGED_FENCED_RESPONSE = `\`\`\`json
{
  "actions": [
    {
      "action": "write_file",
      "path": "index.html",
      "contentPreview": "<!DOCTYPE html>\\n<html lang=\\"en\\">\\n<head>\\n<meta charset=\\"UTF-8\\">\\n<meta name=\\"viewport\\" content=\\"width=device-width, initial-scale=1.0\\">\\n<title>Action Reliability Smoke</title>\\n<style>\\nbody {\\nfont-family: Arial, sans-serif;\\nmargin: 20px;\\n}\\nh1 {\\ncolor: #3498db;\\n}\\n</style>\\n</head>\\n<body>\\n<h1>Action Reliability Smoke</h1>\\n<p>This is a smoke test for action reliability.</p>\\n<script>\\nconsole.log('Action reliability smoke test passed.');\\n</script>\\n</body>\\n</html>"
    }
  ]
}
\`\`\``;

describe("deterministic file creation detection", () => {
  it("detects explicit file create with text", () => {
    const result = detectExplicitFileCreation(
      'Create a file named alpha-check.txt with the text: Cluex approval test.',
    );
    expect(result).not.toBeNull();
    expect(result?.filename).toBe("alpha-check.txt");
    expect(result?.content).toBe("Cluex approval test.");
  });

  it("detects Thai file creation", () => {
    const result = detectExplicitFileCreation(
      "สร้างไฟล์ชื่อ test.txt ด้วย ข้อความทดสอบ",
    );
    expect(result).not.toBeNull();
    expect(result?.filename).toBe("test.txt");
    expect(result?.content).toBe("ข้อความทดสอบ");
  });

  it("detects short create file format", () => {
    const result = detectExplicitFileCreation(
      "create test.html: <!doctype html><html></html>",
    );
    expect(result).not.toBeNull();
    expect(result?.filename).toBe("test.html");
    expect(result?.content).toContain("<!doctype html>");
  });

  it("rejects files with traversal path", () => {
    const result = detectExplicitFileCreation(
      'Create a file named ../../test.txt with the text: bad',
    );
    expect(result).toBeNull();
  });

  it("rejects files with absolute path", () => {
    const result = detectExplicitFileCreation(
      'Create a file named C:\\test.txt with the text: bad',
    );
    expect(result).toBeNull();
  });

  it("detects file creation with message prefix", () => {
    const result = detectExplicitFileCreation(
      "Please create a file named test.txt with the text: hello world",
    );
    expect(result).not.toBeNull();
    expect(result?.filename).toBe("test.txt");
    expect(result?.content).toBe("hello world");
  });

  it("detects 'write a file named X with text Y'", () => {
    const result = detectExplicitFileCreation(
      "write a file named output.csv with the text: name,age",
    );
    expect(result).not.toBeNull();
    expect(result?.filename).toBe("output.csv");
    expect(result?.content).toBe("name,age");
  });

  it("detects 'make a file called X using Y'", () => {
    const result = detectExplicitFileCreation(
      "make a file called config.json using key: value",
    );
    expect(result).not.toBeNull();
    expect(result?.filename).toBe("config.json");
    expect(result?.content).toContain("key: value");
  });
});

describe("agent output parsing and repair", () => {
  it("parses JSON with actions array", () => {
    const output = JSON.stringify({
      summary: "Create a file",
      actions: [{ type: "write_file", path: "test.txt", content: "hello" }],
    });
    expect(() => parseAgentActionEnvelope(output)).not.toThrow();
  });

  it("parses fenced JSON", () => {
    const output = '```json\n{"summary":"test","actions":[{"type":"write_file","path":"test.txt","content":"hello"}]}\n```';
    expect(() => parseAgentActionEnvelope(output)).not.toThrow();
  });

  it("normalizes actionType/contentPreview envelopes instead of wrapping the JSON as file content", () => {
    const output = `\`\`\`json
{"summary":"Create index.html","actions":[{"actionType":"write_file","path":"index.html","contentPreview":"<!DOCTYPE html>\\n<html><body><h1>Action reliability smoke</h1></body></html>"}]}
\`\`\``;
    const envelope = parseAgentActionEnvelope(output);
    expect(envelope.actions?.[0]?.type).toBe("write_file");
    expect(envelope.actions?.[0]?.path).toBe("index.html");
    expect(envelope.actions?.[0]?.contentPreview).toContain("<h1>Action reliability smoke</h1>");
    expect(envelope.actions?.[0]?.contentPreview).not.toContain('"actionType"');
  });

  it("normalizes action/contentPreview envelopes instead of wrapping the JSON as file content", () => {
    const output = `\`\`\`json
{"summary":"Create index.html","actions":[{"action":"write_file","path":"index.html","contentPreview":"<!DOCTYPE html>\\n<html><body><h1>Action reliability smoke</h1></body></html>"}]}
\`\`\``;
    const envelope = parseAgentActionEnvelope(output);
    expect(envelope.actions?.[0]?.type).toBe("write_file");
    expect(envelope.actions?.[0]?.contentPreview).toContain("<h1>Action reliability smoke</h1>");
    expect(envelope.actions?.[0]?.contentPreview).not.toContain('"action"');
  });

  it("parses { path, content } object", () => {
    const output = JSON.stringify({ path: "test.txt", content: "hello world" });
    expect(() => parseAgentActionEnvelope(output)).not.toThrow();
  });

  it("parses raw HTML document", () => {
    const output = "<!doctype html>\n<html><head></head><body><h1>Test</h1></body></html>";
    const envelope = parseAgentActionEnvelope(output);
    expect(envelope.actions?.[0]?.path).toBe("index.html");
  });

  it("parses HTML code block", () => {
    const output = "Here is a file named index.html:\n```html\n<!doctype html>\n<html></html>\n```";
    const envelope = parseAgentActionEnvelope(output);
    expect(envelope.actions?.[0]?.path).toBe("index.html");
  });

  it("repairs a single-file JSON object without actions", () => {
    const output = JSON.stringify({ title: "test", command: "echo hello", cwd: "." });
    const repaired = repairAgentOutput(output);
    expect(repaired).not.toBeNull();
    const parsed = JSON.parse(repaired!);
    expect(Array.isArray(parsed.actions)).toBe(true);
  });

  it("repairs a code block into an action", () => {
    const output = "Here is index.html:\n```html\n<!doctype html>\n<html></html>\n```";
    const repaired = repairAgentOutput(output);
    expect(repaired).not.toBeNull();
    const parsed = JSON.parse(repaired!);
    expect(parsed.actions[0].path).toBe("index.html");
  });

  it("repairs JSON code blocks by preserving the inner action content", () => {
    const output = `Here is the structured result:
\`\`\`json
{"summary":"Create index.html","actions":[{"actionType":"write_file","path":"index.html","contentPreview":"<!DOCTYPE html>\\n<html><body><h1>Action reliability smoke</h1></body></html>"}]}
\`\`\``;
    const repaired = repairAgentOutput(output, "Create index.html containing a heading that says Action reliability smoke.");
    expect(repaired).not.toBeNull();
    const parsed = JSON.parse(repaired!);
    expect(parsed.actions[0].path).toBe("index.html");
    expect(parsed.actions[0].contentPreview).toContain("<h1>Action reliability smoke</h1>");
    expect(parsed.actions[0].contentPreview).not.toContain('"actionType"');
  });

  it("repairs JSON-like code blocks that use action aliases into a write action", () => {
    const output = `Here is the structured result:
\`\`\`json
{
  "actions": [
    {
      "action": "write_file",
      "path": "index.html",
      "contentPreview": "<!DOCTYPE html>\\n<html><body><h1>Action reliability smoke</h1></body></html>"
    }
  ]
}
\`\`\``;
    const repaired = repairAgentOutput(output, "Create index.html containing a heading that says Action reliability smoke.");
    expect(repaired).not.toBeNull();
    const parsed = JSON.parse(repaired!);
    expect(parsed.actions[0].path).toBe("index.html");
    expect(parsed.actions[0].contentPreview).toContain("<h1>Action reliability smoke</h1>");
    expect(parsed.actions[0].contentPreview).not.toContain('"actions"');
  });

  it("parses the sanitized packaged fenced JSON response into HTML instead of a wrapper", () => {
    const result = parseAgentActionResult(project, SANITIZED_PACKAGED_FENCED_RESPONSE, {
      taskText: "Create index.html containing a heading that says Action reliability smoke.",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sourceFormat).toBe("json_fence");
      expect(result.proposals[0]?.contentPreview).toContain("<h1>Action Reliability Smoke</h1>");
      expect(result.proposals[0]?.contentPreview?.trim().startsWith("{")).toBe(false);
      expect(result.proposals[0]?.reason).not.toContain("Repaired from code block.");
    }
  });

  it("unwraps nested action envelopes before creating write proposals", () => {
    const output = JSON.stringify({
      actions: [
        {
          type: "write_file",
          path: "index.html",
          contentPreview:
            '{"actions":[{"actionType":"write_file","path":"index.html","contentPreview":"<!DOCTYPE html>\\n<html><body><h1>Action reliability smoke</h1></body></html>"}]}',
        },
      ],
    });
    const result = parseAgentActionResult(project, output);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.contentPreview).toContain("<h1>Action reliability smoke</h1>");
      expect(result.proposals[0]?.contentPreview).not.toContain('"actionType"');
    }
  });

  it("unwraps nested action-key envelopes before creating write proposals", () => {
    const output = JSON.stringify({
      actions: [
        {
          type: "write_file",
          path: "index.html",
          contentPreview:
            '{"actions":[{"action":"write_file","path":"index.html","contentPreview":"<!DOCTYPE html>\\n<html><body><h1>Action reliability smoke</h1></body></html>"}]}',
        },
      ],
    });
    const result = parseAgentActionResult(project, output);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposals[0]?.contentPreview).toContain("<h1>Action reliability smoke</h1>");
      expect(result.proposals[0]?.contentPreview).not.toContain('"action"');
    }
  });

  it("fails typed when nested wrapper content cannot be resolved for an HTML target", () => {
    const result = parseAgentActionResult(
      project,
      JSON.stringify({
        actions: [
          {
            type: "write_file",
            path: "index.html",
            contentPreview: '{"payload":{"note":"missing nested file content"}}',
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/HTML target requires document content|nested_content_unresolved/i);
    }
  });

  it("enforces the maximum nested unwrap depth", () => {
    const nested = JSON.stringify({
      payload: {
        payload: {
          payload: {
            payload: {
              payload: {
                action: "write_file",
                path: "index.html",
                contentPreview: "<!doctype html><html><body>too deep</body></html>",
              },
            },
          },
        },
      },
    });
    const result = parseAgentActionResult(project, nested);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/maximum nested envelope depth|nested_content_unresolved/i);
    }
  });

  it("repairs raw HTML text", () => {
    const output = "<!doctype html>\n<html lang=\"en\">\n<head></head>\n<body>\n  <canvas id=\"game\"></canvas>\n</body>\n</html>";
    const repaired = repairAgentOutput(output);
    expect(repaired).not.toBeNull();
    const parsed = JSON.parse(repaired!);
    expect(parsed.actions[0].path).toBe("index.html");
  });

  it("returns null for unrepairable output", () => {
    const output = "This is just random text with no structure.";
    const repaired = repairAgentOutput(output);
    expect(repaired).toBeNull();
  });

  it("does not turn broad prose mentioning a filename into file content", () => {
    const output = "save as style.css body { color: red; } h1 { font-size: 24px; }";
    const repaired = repairAgentOutput(output);
    expect(repaired).toBeNull();
  });

  it("does not invent output.txt when content has no grounded path", () => {
    const output = JSON.stringify({ content: "hello world" });
    const repaired = repairAgentOutput(output);
    expect(repaired).toBeNull();
  });
});
