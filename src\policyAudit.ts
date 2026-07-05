import type { ActivityEvent, ProjectBrainState } from "./types";

export type PolicyAuditEvent = {
  id: string;
  eventType: ActivityEvent["eventType"];
  summary: string;
  permissionProfileId: string;
  permissionDecision: string;
  permissionAutoApproved: boolean;
  createdAt: string;
};

export function getPolicyAuditEvents(
  state: ProjectBrainState,
  projectId: string,
  limit = 8,
): PolicyAuditEvent[] {
  return state.activityEvents
    .filter((event) => event.projectId === projectId)
    .map(toPolicyAuditEvent)
    .filter((event): event is PolicyAuditEvent => Boolean(event))
    .slice(0, limit);
}

function toPolicyAuditEvent(event: ActivityEvent): PolicyAuditEvent | null {
  const permissionDecision = getPayloadString(event, "permissionDecision");
  if (!permissionDecision) {
    return null;
  }

  return {
    id: event.id,
    eventType: event.eventType,
    summary: event.summary,
    permissionProfileId: getPayloadString(event, "permissionProfileId") || "unknown",
    permissionDecision,
    permissionAutoApproved: getPayloadBoolean(event, "permissionAutoApproved"),
    createdAt: event.createdAt,
  };
}

function getPayloadString(event: ActivityEvent, key: string): string {
  const value = event.payload?.[key];
  return typeof value === "string" ? value : "";
}

function getPayloadBoolean(event: ActivityEvent, key: string): boolean {
  const value = event.payload?.[key];
  return typeof value === "boolean" ? value : false;
}
