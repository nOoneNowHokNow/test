import { describe, expect, it } from "vitest";
import {
  TASK02_TEST_HOOKS_CONFIG_KEY,
  TASK02_TEST_HOOKS_ENABLED_KEY,
  TASK02_TEST_HOOKS_TRIGGERED_KEY,
  getTask02InterruptionHook,
  recordTask02InterruptionHookTriggered,
} from "./task02TestHooks";

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

describe("Task 02 packaged smoke hooks", () => {
  it("is disabled unless the explicit test mode flag is set", () => {
    const storage = createStorage();
    storage.setItem(
      TASK02_TEST_HOOKS_CONFIG_KEY,
      JSON.stringify({ point: "after_write_before_validation", projectId: "project_1" }),
    );

    expect(getTask02InterruptionHook({
      nativeSmokeHooksEnabled: true,
      projectId: "project_1",
      runId: "run_1",
      storage,
    })).toBeNull();
  });

  it("requires native smoke mode and the matching project and hook point", () => {
    const storage = createStorage();
    storage.setItem(TASK02_TEST_HOOKS_ENABLED_KEY, "true");
    storage.setItem(
      TASK02_TEST_HOOKS_CONFIG_KEY,
      JSON.stringify({ point: "after_write_before_validation", projectId: "project_1" }),
    );

    expect(getTask02InterruptionHook({
      nativeSmokeHooksEnabled: false,
      projectId: "project_1",
      runId: "run_1",
      storage,
    })).toBeNull();
    expect(getTask02InterruptionHook({
      nativeSmokeHooksEnabled: true,
      projectId: "project_1",
      runId: "run_1",
      storage,
    })).toEqual({
      point: "after_write_before_validation",
      projectId: "project_1",
    });
    expect(getTask02InterruptionHook({
      nativeSmokeHooksEnabled: true,
      projectId: "project_2",
      runId: "run_1",
      storage,
    })).toBeNull();
  });

  it("records a durable local marker when triggered", () => {
    const storage = createStorage();

    recordTask02InterruptionHookTriggered({ projectId: "project_1", runId: "run_1", storage });

    expect(JSON.parse(storage.getItem(TASK02_TEST_HOOKS_TRIGGERED_KEY) ?? "{}")).toMatchObject({
      point: "after_write_before_validation",
      projectId: "project_1",
      runId: "run_1",
    });
  });
});
