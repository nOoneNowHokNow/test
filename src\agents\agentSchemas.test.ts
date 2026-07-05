import { describe, expect, it } from "vitest";
import { validateAgentActionEnvelope } from "./agentSchemas";
import { canTransitionAgentRun } from "./agentStateMachine";
import type { AgentActionEnvelope } from "./agentRunTypes";

const validEnvelope: AgentActionEnvelope = {
  schemaVersion: 1,
  mode: "default",
  risk: "medium",
  confidence: 0.8,
  summary: "Plan and validate a small change.",
  assumptions: [],
  questions: [],
  requiresApproval: true,
  plan: [{ id: "p1", title: "Inspect files", status: "pending" }],
  actions: [
    { id: "a1", type: "read_file", path: "src/App.tsx", reason: "Inspect UI." },
    {
      id: "a2",
      type: "write_file",
      path: "src/App.tsx",
      contentPreview: "preview",
      reason: "Patch UI.",
      readDependencyActionIds: ["a1"],
    },
    {
      id: "a3",
      type: "run_command",
      command: "npm test",
      reason: "Validate tests.",
    },
  ],
  validation: { required: true, commands: ["npm test"] },
  rollback: { strategy: "git_diff", files: ["src/App.tsx"] },
};

describe("agent schema and state machine groundwork", () => {
  it("accepts a valid envelope", () => {
    expect(validateAgentActionEnvelope(validEnvelope).ok).toBe(true);
  });

  it("rejects invalid JSON-like values", () => {
    expect(validateAgentActionEnvelope(null)).toMatchObject({ ok: false });
  });

  it("rejects unsupported modes", () => {
    expect(validateAgentActionEnvelope({ ...validEnvelope, mode: "turbo" })).toMatchObject({
      ok: false,
    });
  });

  it("rejects confidence outside 0..1", () => {
    expect(validateAgentActionEnvelope({ ...validEnvelope, confidence: 2 })).toMatchObject({
      ok: false,
    });
  });

  it("requires write actions to depend on reads", () => {
    const envelope = {
      ...validEnvelope,
      actions: [{ id: "a1", type: "write_file", path: "x", contentPreview: "x", reason: "x" }],
    };
    const result = validateAgentActionEnvelope(envelope);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.errors.join(" ")).toContain("readDependencyActionIds");
  });

  it("flags high-risk command actions through command policy", () => {
    const envelope = {
      ...validEnvelope,
      actions: [{ id: "a1", type: "run_command", command: "npm install", reason: "x" }],
    };
    const result = validateAgentActionEnvelope(envelope);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.errors.join(" ")).toContain("high risk");
  });

  it("bounds state transitions", () => {
    expect(canTransitionAgentRun("received_goal", "classified_intent")).toBe(true);
    expect(canTransitionAgentRun("received_goal", "patch_applied")).toBe(false);
  });
});

