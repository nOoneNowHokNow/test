import type { AutomationSchedule, AutomationWorkflow } from "./types";

export type { AutomationSchedule, AutomationWorkflow } from "./types";

export type AutomationPlanInput = {
  title: string;
  schedule: AutomationSchedule;
  workflow: AutomationWorkflow;
  projectName?: string;
};

export type AutomationPlan = {
  title: string;
  schedule: AutomationSchedule;
  workflow: AutomationWorkflow;
  projectName: string;
  executionEnabled: false;
  nextRunLabel: string;
  requiredApprovals: string[];
  auditEvents: string[];
  report: string;
};

export type AutomationDefinitionDraft = {
  title: string;
  schedule: AutomationSchedule;
  workflow: AutomationWorkflow;
  nextRunLabel: string;
  requiredApprovals: string[];
  auditEvents: string[];
};

export function createAutomationPlan(input: AutomationPlanInput): AutomationPlan {
  const title = normalizeTitle(input.title);
  const projectName = input.projectName?.trim() || "Active project";
  const requiredApprovals = getRequiredApprovals(input.schedule);
  const auditEvents = [
    "Schedule definition created locally.",
    "Recurring execution remains disabled until explicit approval is added.",
    "Each future run must record command output or report output before being marked done.",
  ];
  const planWithoutReport: Omit<AutomationPlan, "report"> = {
    title,
    schedule: input.schedule,
    workflow: input.workflow,
    projectName,
    executionEnabled: false,
    nextRunLabel: getNextRunLabel(input.schedule),
    requiredApprovals,
    auditEvents,
  };

  return {
    ...planWithoutReport,
    report: createAutomationReport(planWithoutReport),
  };
}

export function createAutomationDefinitionDraft(input: AutomationPlanInput): AutomationDefinitionDraft {
  const plan = createAutomationPlan(input);
  return {
    title: plan.title,
    schedule: plan.schedule,
    workflow: plan.workflow,
    nextRunLabel: plan.nextRunLabel,
    requiredApprovals: plan.requiredApprovals,
    auditEvents: plan.auditEvents,
  };
}

export function createAutomationReport(plan: Omit<AutomationPlan, "report"> | AutomationPlan): string {
  return [
    "# Local Automation Plan",
    "",
    "## Definition",
    "",
    `- Title: ${plan.title}`,
    `- Project: ${plan.projectName}`,
    `- Schedule: ${formatSchedule(plan.schedule)}`,
    `- Workflow: ${formatWorkflow(plan.workflow)}`,
    `- Execution enabled: ${plan.executionEnabled ? "yes" : "no"}`,
    `- Next run: ${plan.nextRunLabel}`,
    "",
    "## Permission Model",
    "",
    ...plan.requiredApprovals.map((item) => `- ${item}`),
    "",
    "## Audit Events",
    "",
    ...plan.auditEvents.map((item) => `- ${item}`),
    "",
    "## MVP Boundary",
    "",
    "This automation is a local schedule definition and report only. It does not run background jobs, network automation, deploy commands, or git writes.",
  ].join("\n");
}

function normalizeTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed || "Local scheduled report";
}

function getNextRunLabel(schedule: AutomationSchedule): string {
  if (schedule === "manual") {
    return "Manual start only";
  }

  if (schedule === "daily") {
    return "Next local day after explicit approval";
  }

  return "Next local week after explicit approval";
}

function getRequiredApprovals(schedule: AutomationSchedule): string[] {
  const approvals = [
    "User approval before creating or changing the schedule.",
    "User approval before each workflow execution.",
  ];

  if (schedule !== "manual") {
    approvals.push("Visible activity log entry for every recurring run.");
    approvals.push("No network access unless a future approved research tool is attached.");
  }

  return approvals;
}

function formatSchedule(schedule: AutomationSchedule): string {
  if (schedule === "manual") {
    return "Manual";
  }

  if (schedule === "daily") {
    return "Daily";
  }

  return "Weekly";
}

function formatWorkflow(workflow: AutomationWorkflow): string {
  if (workflow === "local_document_report") {
    return "Local document report";
  }

  return "Validation report";
}
