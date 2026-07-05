import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_SETTINGS } from "./localAi";
import { diagnoseLocalAiError } from "./localAiDiagnostics";

describe("local AI diagnostics", () => {
  it("normalizes Tauri proxy connection failures for the UI", () => {
    const diagnostic = diagnoseLocalAiError(
      new Error("Could not connect to local model endpoint 127.0.0.1:11434"),
      DEFAULT_MODEL_SETTINGS,
    );

    expect(diagnostic.title).toMatch(/not reachable/i);
    expect(diagnostic.detail).toContain("local AI endpoint");
  });

  it("explains blocked public endpoints", () => {
    const diagnostic = diagnoseLocalAiError(new Error("Blocked non-local model endpoint host"), {
      ...DEFAULT_MODEL_SETTINGS,
      endpointUrl: "http://api.example.com:80/v1/chat/completions",
      allowExternalEndpoint: false,
    });

    expect(diagnostic.title).toMatch(/blocked/i);
    expect(diagnostic.nextStep).toContain("127.0.0.1");
  });
});
