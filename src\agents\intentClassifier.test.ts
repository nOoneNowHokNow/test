import { describe, expect, it } from "vitest";
import { classifyUserIntent } from "./intentClassifier";

describe("intent classifier", () => {
  it("maps questions to ask intent", () => {
    expect(classifyUserIntent("what does this project do?")).toMatchObject({
      intent: "explain_project",
      taskIntent: "ask",
      riskHint: "low",
    });
  });

  it("keeps explicit read-only chat prompts out of the coding pipeline", () => {
    expect(
      classifyUserIntent(
        "Normal read-only chat W1. Answer exactly: CLUEX_W1_READ_ONLY_OK. Do not propose actions, do not write files, do not run commands.",
      ),
    ).toMatchObject({
      intent: "ask_question",
      taskIntent: "ask",
      riskHint: "low",
    });
  });

  it("keeps question-only prompts that forbid file creation out of the coding pipeline", () => {
    expect(
      classifyUserIntent(
        "Question only. I only want a chat answer. Do not create files or run commands. Explain safety guidelines for a local-first AI workspace.",
      ),
    ).toMatchObject({
      intent: "ask_question",
      taskIntent: "ask",
      riskHint: "low",
    });
  });

  it("maps create app or project prompts to code create_project", () => {
    expect(classifyUserIntent("create todo app")).toMatchObject({
      intent: "create_project",
      taskIntent: "code",
    });
  });

  it("maps create file prompts to code create_feature", () => {
    const result = classifyUserIntent("create a file named test.txt with the text hello");
    expect(result.taskIntent).toBe("code");
    expect(result.intent).toBe("create_feature");
  });

  it("maps login and auth prompts to high risk", () => {
    expect(classifyUserIntent("add login auth with permissions")).toMatchObject({
      taskIntent: "code",
      riskHint: "high",
    });
  });

  it("keeps tiny ordinary chat out of the coding workflow", () => {
    expect(classifyUserIntent("hi")).toMatchObject({
      taskIntent: "ask",
      riskHint: "low",
    });
  });

  it("routes complete game creation into the coding workflow", () => {
    expect(
      classifyUserIntent("Create a complete single-file HTML5 Canvas survival shooter game in index.html"),
    ).toMatchObject({
      taskIntent: "code",
    });
  });

  it("does not let post-write validation language override coding creation intent", () => {
    expect(
      classifyUserIntent(
        "Create a complete single-file HTML5 game in index.html. After writing the file, validate the game in a browser.",
      ),
    ).toMatchObject({
      intent: "create_feature",
      taskIntent: "code",
    });
  });

  it("keeps explicit no-modification bug questions read-only", () => {
    expect(classifyUserIntent("Find the likely bug but do not modify files or run commands.")).toMatchObject({
      taskIntent: "ask",
      riskHint: "low",
    });
  });
});
