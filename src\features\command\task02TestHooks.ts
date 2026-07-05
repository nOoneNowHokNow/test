export const TASK02_TEST_HOOKS_ENABLED_KEY = "cluex.testHooks.enabled.v1";
export const TASK02_TEST_HOOKS_CONFIG_KEY = "cluex.testHooks.v1";
export const TASK02_TEST_HOOKS_TRIGGERED_KEY = "cluex.testHooks.lastTriggered.v1";

export type Task02InterruptionHook = {
  point: "after_write_before_validation";
  projectId?: string;
  runId?: string;
};

export function getTask02InterruptionHook(input: {
  nativeSmokeHooksEnabled: boolean;
  projectId: string;
  runId: string;
  storage?: Storage;
}): Task02InterruptionHook | null {
  if (!input.nativeSmokeHooksEnabled) {
    return null;
  }

  const storage = input.storage ?? globalThis.localStorage;
  if (storage.getItem(TASK02_TEST_HOOKS_ENABLED_KEY) !== "true") {
    return null;
  }

  const raw = storage.getItem(TASK02_TEST_HOOKS_CONFIG_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Task02InterruptionHook;
    if (parsed.point !== "after_write_before_validation") {
      return null;
    }
    if (parsed.projectId && parsed.projectId !== input.projectId) {
      return null;
    }
    if (parsed.runId && parsed.runId !== input.runId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function recordTask02InterruptionHookTriggered(input: {
  projectId: string;
  runId: string;
  storage?: Storage;
}) {
  const storage = input.storage ?? globalThis.localStorage;
  storage.setItem(
    TASK02_TEST_HOOKS_TRIGGERED_KEY,
    JSON.stringify({
      point: "after_write_before_validation",
      projectId: input.projectId,
      runId: input.runId,
      triggeredAt: new Date().toISOString(),
    }),
  );
}
