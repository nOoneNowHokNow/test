import { runDurableValidationPlan } from "./validationPlanOrchestrator";

export function runAutomaticValidationEntry(
  input: Omit<Parameters<typeof runDurableValidationPlan>[0], "executeCommand">,
) {
  return runDurableValidationPlan(input);
}
