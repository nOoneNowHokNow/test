import { createToolActionProposal } from "./toolPermissions";
import type { AccessProfileId, ProjectRecord, ToolActionProposal, ToolActionType } from "./types";

export type AgentAction = {
  action?: ToolActionType;
  taskId?: string;
  actionType?: ToolActionType;
  type?: ToolActionType;
  title?: string;
  path?: string;
  cwd?: string;
  command?: string;
  content?: string;
  contentPreview?: string;
  reason?: string;
};

export type FileCreateIntent = {
  filename: string;
  content: string;
};

const EXPLICIT_FILE_CREATE_REGEX =
  /(?:create|write|make|send)\s+(?:a\s+)?(?:file|document)\s+(?:named|called|เธเธทเนเธญ|as)\s+["']?([A-Za-z0-9_\-.]+\.[A-Za-z0-9]+)["']?\s+(?:with\s+the\s+(?:text|content|message)|that\s+(?:contains|says|reads)|keep|using|with)\s*[:๏ผ]?\s*["']?([^"'\n]+?)["']?\s*$/is;

const SHORT_FILE_CREATE_REGEX =
  /(?:create|write|make)\s+["']?([A-Za-z0-9_\-.]+\.[A-Za-z0-9]+)["']?\s*[:๏ผ]\s*["']?(.+?)["']?\s*$/is;

const THAI_FILE_CREATE_REGEX =
  /(?:สร้าง|เขียน|ทำ)(?:\s+)?(?:ไฟล์|เอกสาร)(?:\s+)?(?:ชื่อ|ที่ชื่อ)?(?:\s+)?["']?([A-Za-z0-9_\-.]+\.[A-Za-z0-9]+)["']?\s+(?:ที่มี|ด้วย|ข้อความ)\s*[:๏ผ]?\s*["']?([^"'\n]+?)["']?\s*$/is;

const PREFIX_TOLERANT_FILE_CREATE_REGEX =
  /.*?(?:create|write|make|send)\s+(?:a\s+)?(?:file|document)\s+(?:named|called|เธเธทเนเธญ|as)\s+["']?([A-Za-z0-9_\-.]+\.[A-Za-z0-9]+)["']?\s+(?:with\s+the\s+(?:text|content|message)|that\s+(?:contains|says|reads)|keep|using|with)\s*[:๏ผ]?\s*["']?([^"'\n]+?)["']?\s*$/is;

export function detectExplicitFileCreation(message: string): FileCreateIntent | null {
  const m = message.trim();
  let match = EXPLICIT_FILE_CREATE_REGEX.exec(m);
  if (!match) match = THAI_FILE_CREATE_REGEX.exec(m);
  if (!match) match = SHORT_FILE_CREATE_REGEX.exec(m);
  if (!match) match = PREFIX_TOLERANT_FILE_CREATE_REGEX.exec(m);
  if (!match) return null;

  const filename = match[1].trim().replace(/\\/g, "/").replace(/^\/+/, "");
  const content = match[2].trim();

  if (!filename || filename.includes("..") || /^[A-Za-z]:/.test(filename)) {
    return null;
  }

  if (content.length === 0) return null;

  return { filename, content };
}

export type AgentActionEnvelope = {
  summary?: string;
  actions?: AgentAction[];
  proposed_actions?: AgentAction[];
  requires_approval?: boolean;
};

export type InvalidAgentAction = {
  index: number;
  reason: string;
  action: AgentAction;
};

export type AgentActionReview = {
  summary: string;
  requiresApproval: boolean;
  proposals: ToolActionProposal[];
  invalidActions: InvalidAgentAction[];
};

export type AgentActionReviewOptions = {
  accessProfileId?: AccessProfileId;
  defaultTaskId?: string;
  taskText?: string;
};

export type ActionParseFailureStage = "extract" | "decode" | "normalize" | "validate";

export type ActionSourceFormat =
  | "json_object"
  | "json_fence"
  | "json_array"
  | "single_action"
  | "code_block"
  | "raw_html";

export type ActionParseDiagnostic = {
  message: string;
  sourceFormat?: ActionSourceFormat;
  stage: ActionParseFailureStage | "success";
  sanitizedTarget?: string;
  runtimeValueType?: string;
  contentPrefix?: string;
  repairApplied?: boolean;
  repairKind?: string;
  unwrapDepth?: number;
};

export type NormalizedAgentAction = AgentAction;

export type ActionParseResult =
  | {
      ok: true;
      diagnostics: ActionParseDiagnostic[];
      envelope: AgentActionEnvelope;
      invalidActions: InvalidAgentAction[];
      normalizedActions: NormalizedAgentAction[];
      proposals: ToolActionProposal[];
      repairApplied: boolean;
      repairKind?: string;
      requiresApproval: boolean;
      sourceFormat: ActionSourceFormat;
      summary: string;
      unwrapDepth: number;
    }
  | {
      ok: false;
      code:
        | "no_action"
        | "malformed_output"
        | "unsupported_action"
        | "missing_path"
        | "missing_content"
        | "unsafe_path"
        | "normalization_failed"
        | "repair_failed";
      diagnostics: ActionParseDiagnostic[];
      invalidActions: InvalidAgentAction[];
      reason: string;
      repairAttempted: boolean;
      repairKind?: string;
      sourceFormat?: ActionSourceFormat;
      stage: ActionParseFailureStage;
      unwrapDepth?: number;
    };

type EnvelopeAttemptSuccess = {
  ok: true;
  actions: AgentAction[];
  diagnostics: ActionParseDiagnostic[];
  envelope: AgentActionEnvelope;
  repairKind?: string;
  sourceFormat: ActionSourceFormat;
  unwrapDepth: number;
};

type EnvelopeAttemptFailure = {
  ok: false;
  code: Extract<ActionParseResult, { ok: false }>["code"];
  diagnostics: ActionParseDiagnostic[];
  invalidActions: InvalidAgentAction[];
  reason: string;
  repairAttempted: boolean;
  repairKind?: string;
  sourceFormat?: ActionSourceFormat;
  stage: ActionParseFailureStage;
  unwrapDepth?: number;
};

type EnvelopeAttempt = EnvelopeAttemptSuccess | EnvelopeAttemptFailure;

type ExtractedJsonValue = {
  sourceFormat: ActionSourceFormat;
  text: string;
};

type StructuredNormalizationSuccess = {
  ok: true;
  actions: AgentAction[];
  envelope: AgentActionEnvelope;
  repairKind?: string;
  unwrapDepth: number;
};

type StructuredNormalizationFailure = {
  ok: false;
  reason: string;
  repairKind?: string;
  unwrapDepth?: number;
};

type NestedStructuredPayload =
  | {
      ok: true;
      payload: Record<string, unknown>;
      repairKind?: string;
      unwrapDepth: number;
    }
  | StructuredNormalizationFailure;

const MAX_ENVELOPE_UNWRAP_DEPTH = 4;
const STRUCTURED_CONTAINER_KEYS = [
  "actions",
  "proposed_actions",
  "action",
  "proposal",
  "tool_call",
  "tool_calls",
  "arguments",
  "input",
  "payload",
  "data",
  "result",
] as const;
const NESTED_ACTION_CONTAINER_KEYS = ["proposal", "tool_call", "arguments", "input", "payload", "data", "result"] as const;

export function createToolActionsFromAgentOutput(
  project: ProjectRecord,
  output: string,
  accessProfileIdOrOptions?: AccessProfileId | AgentActionReviewOptions,
): ToolActionProposal[] {
  return reviewAgentActionOutput(project, output, accessProfileIdOrOptions).proposals;
}

export function reviewAgentActionOutput(
  project: ProjectRecord,
  output: string,
  accessProfileIdOrOptions?: AccessProfileId | AgentActionReviewOptions,
): AgentActionReview {
  const result = parseAgentActionResult(project, output, accessProfileIdOrOptions);
  if (!result.ok) {
    throw new Error(result.reason);
  }

  return {
    summary: result.summary,
    requiresApproval: result.requiresApproval,
    proposals: result.proposals,
    invalidActions: result.invalidActions,
  };
}

export function parseAgentActionEnvelope(output: string): AgentActionEnvelope {
  const parsed = parseEnvelopeAttempt(output, "");
  if (!parsed.ok) {
    throw new Error(parsed.reason);
  }
  return parsed.envelope;
}

export function repairAgentOutput(output: string, taskText = ""): string | null {
  const trimmed = output.trim();
  if (!trimmed) return null;

  const json = extractJsonValue(trimmed);
  if (json) {
    try {
      const parsed = JSON.parse(json.text);
      if (Array.isArray(parsed)) {
        return JSON.stringify({
          actions: parsed.map((action) => coerceAgentActionShape(action)),
          requires_approval: true,
        });
      }
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (
          Array.isArray((parsed as AgentActionEnvelope).actions) ||
          Array.isArray((parsed as AgentActionEnvelope).proposed_actions)
        ) {
          const envelope = parsed as AgentActionEnvelope;
          return JSON.stringify({
            ...envelope,
            actions: (envelope.actions ?? envelope.proposed_actions ?? []).map((action) =>
              coerceAgentActionShape(action),
            ),
            proposed_actions: undefined,
          });
        }
        if (looksLikeStandaloneAction(parsed)) {
          return JSON.stringify({
            actions: [coerceAgentActionShape(parsed)],
            requires_approval: true,
          });
        }
      }
    } catch {
      // Fall through to bounded non-JSON repairs.
    }
  }

  const codeBlock = extractBestCodeBlock(trimmed);
  if (codeBlock && codeBlock.content.trim().length >= 10) {
    const structuredCodeBlock = parseEnvelopeAttempt(codeBlock.content, taskText);
    if (structuredCodeBlock.ok) {
      return JSON.stringify({
        ...structuredCodeBlock.envelope,
        actions: structuredCodeBlock.actions.map((action) => coerceAgentActionShape(action)),
      });
    }
    const looseStructuredWrite = extractLooseStructuredWriteAction(codeBlock.content);
    if (looseStructuredWrite) {
      return JSON.stringify({
        summary: "Repaired structured code block into a write action.",
        requires_approval: true,
        actions: [looseStructuredWrite],
      });
    }
    const filename = inferTargetFilename(`${taskText}\n${trimmed}`, codeBlock.language, taskText);
    if (filename) {
      return JSON.stringify({
        summary: "Repaired code block into a write action.",
        requires_approval: true,
        actions: [
          {
            type: "write_file",
            path: filename,
            content: codeBlock.content.trim(),
            reason: "Repaired from code block.",
          },
        ],
      });
    }
  }

  if (/<!doctype html|<\/html>/i.test(trimmed) && trimmed.length > 50 && isGroundedHtmlTarget(trimmed, taskText)) {
    return JSON.stringify({
      summary: "Repaired raw HTML into a write action.",
      requires_approval: true,
      actions: [
        {
          type: "write_file",
          path: "index.html",
          content: trimmed,
          reason: "Repaired from raw HTML document.",
        },
      ],
    });
  }

  return null;
}

export function parseAgentActionResult(
  project: ProjectRecord,
  output: string,
  accessProfileIdOrOptions?: AccessProfileId | AgentActionReviewOptions,
): ActionParseResult {
  const options = normalizeReviewOptions(accessProfileIdOrOptions);
  const firstAttempt = parseEnvelopeAttempt(output, options.taskText ?? "");
  let attempt = firstAttempt;
  let repairApplied = false;
  let diagnostics = [...firstAttempt.diagnostics];

  if (!firstAttempt.ok && shouldAttemptRepair(firstAttempt.code)) {
    const repaired = repairAgentOutput(output, options.taskText ?? "");
    if (repaired) {
      repairApplied = true;
      const repairedAttempt = parseEnvelopeAttempt(repaired, options.taskText ?? "");
      diagnostics = [
        ...diagnostics,
        {
          stage: "decode",
          message: "Applied one deterministic repair pass before re-parsing.",
          sourceFormat: repairedAttempt.ok ? repairedAttempt.sourceFormat : repairedAttempt.sourceFormat,
        },
        ...repairedAttempt.diagnostics,
      ];
      attempt = repairedAttempt.ok
        ? { ...repairedAttempt, diagnostics }
        : {
            ...repairedAttempt,
            code: repairedAttempt.code === "no_action" ? "repair_failed" : repairedAttempt.code,
            diagnostics,
            reason:
              repairedAttempt.code === "no_action"
                ? "A repair pass was attempted, but Cluex still could not prepare a safe action."
                : repairedAttempt.reason,
            repairAttempted: true,
          };
    }
  }

  if (!attempt.ok) {
    return {
      ...attempt,
      diagnostics,
      repairAttempted: repairApplied || attempt.repairAttempted,
    };
  }

  const proposals: ToolActionProposal[] = [];
  const invalidActions: InvalidAgentAction[] = [];
  const normalizedActions: NormalizedAgentAction[] = [];

  attempt.actions.forEach((action, index) => {
    const normalizedAction = normalizeAgentActionPath(project, action);
    if (!normalizedAction.ok) {
      invalidActions.push({ index, reason: normalizedAction.reason, action });
      return;
    }

    const flattenedAction = flattenNestedWriteAction(normalizedAction.action);
    const contentNormalized = normalizeWriteActionContent(flattenedAction);
    if (!contentNormalized.ok) {
      invalidActions.push({ index, reason: contentNormalized.reason, action });
      return;
    }

    const validationError = validateAgentActionShape(contentNormalized.action);
    if (validationError) {
      invalidActions.push({ index, reason: validationError, action });
      return;
    }

    if (!isSupportedActionType(contentNormalized.action.type)) {
      invalidActions.push({ index, reason: "Unsupported or missing action type.", action });
      return;
    }

    normalizedActions.push(contentNormalized.action);
    proposals.push(
      createToolActionProposal({
        project,
        taskId: contentNormalized.action.taskId ?? options.defaultTaskId,
        type: contentNormalized.action.type,
        title: contentNormalized.action.title ?? titleForAction(contentNormalized.action),
        path: contentNormalized.action.path,
        cwd: contentNormalized.action.cwd,
        command: contentNormalized.action.command,
        contentPreview: contentNormalized.action.contentPreview ?? contentNormalized.action.content,
        reason:
          contentNormalized.action.reason ?? attempt.envelope.summary ?? "Proposed by local model output.",
        accessProfileId: options.accessProfileId,
      }),
    );
  });

  if (proposals.length === 0) {
    const primaryReason = invalidActions[0]?.reason ?? "Cluex could not normalize the proposed actions.";
    return {
      ok: false,
      code: mapInvalidReasonToFailureCode(primaryReason),
      diagnostics: [
        ...attempt.diagnostics,
        {
          stage: "validate",
          message: primaryReason,
          sourceFormat: attempt.sourceFormat,
        },
      ],
      invalidActions,
      reason: primaryReason,
      repairAttempted: repairApplied,
      repairKind: attempt.repairKind,
      sourceFormat: attempt.sourceFormat,
      stage: "validate",
      unwrapDepth: attempt.unwrapDepth,
    };
  }

  return {
    ok: true,
    diagnostics: [
      ...attempt.diagnostics,
      {
        stage: "success",
        message: `Prepared ${proposals.length} safe action${proposals.length === 1 ? "" : "s"}.`,
        sourceFormat: attempt.sourceFormat,
        sanitizedTarget: proposals[0]?.displayPath ?? proposals[0]?.rawPath ?? proposals[0]?.path,
      },
    ],
    envelope: attempt.envelope,
    invalidActions,
    normalizedActions,
    proposals,
    repairApplied,
    repairKind: attempt.repairKind,
    requiresApproval: attempt.envelope.requires_approval !== false,
    sourceFormat: attempt.sourceFormat,
    summary: attempt.envelope.summary ?? "",
    unwrapDepth: attempt.unwrapDepth,
  };
}

function normalizeReviewOptions(
  accessProfileIdOrOptions?: AccessProfileId | AgentActionReviewOptions,
): AgentActionReviewOptions {
  if (!accessProfileIdOrOptions) {
    return {};
  }

  if (typeof accessProfileIdOrOptions === "string") {
    return { accessProfileId: accessProfileIdOrOptions };
  }

  return accessProfileIdOrOptions;
}

function extractJsonValue(output: string): ExtractedJsonValue | null {
  const fenced = output.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? output).trim();
  if (!candidate) {
    return null;
  }

  const objectStart = candidate.indexOf("{");
  const objectEnd = candidate.lastIndexOf("}");
  const arrayStart = candidate.indexOf("[");
  const arrayEnd = candidate.lastIndexOf("]");

  if (arrayStart !== -1 && arrayEnd > arrayStart && (objectStart === -1 || arrayStart < objectStart)) {
    return {
      sourceFormat: fenced ? "json_fence" : "json_array",
      text: candidate.slice(arrayStart, arrayEnd + 1),
    };
  }

  if (objectStart !== -1 && objectEnd > objectStart) {
    return {
      sourceFormat: fenced ? "json_fence" : "json_object",
      text: candidate.slice(objectStart, objectEnd + 1),
    };
  }

  return null;
}

function parseEnvelopeAttempt(output: string, taskText: string): EnvelopeAttempt {
  const json = extractJsonValue(output);
  if (json) {
    const diagnostics: ActionParseDiagnostic[] = [
      {
        stage: "decode",
        message: "Detected structured JSON candidate.",
        sourceFormat: json.sourceFormat,
        runtimeValueType: "string",
        contentPrefix: summarizePrefix(json.text),
      },
    ];

    try {
      const parsed = JSON.parse(json.text) as AgentActionEnvelope | AgentAction[] | AgentAction;
      const normalized = normalizeStructuredEnvelope(parsed);
      if (normalized.ok) {
        return {
          ok: true,
          actions: normalized.actions,
          diagnostics: [
            ...diagnostics,
            {
              stage: "success",
              message: "Parsed and normalized a structured model response.",
              sourceFormat: json.sourceFormat,
              runtimeValueType: describeValueType(parsed),
              sanitizedTarget: normalized.actions[0]?.path,
              contentPrefix: summarizePrefix(normalized.actions[0]?.contentPreview ?? normalized.actions[0]?.content),
              repairApplied: Boolean(normalized.repairKind),
              repairKind: normalized.repairKind,
              unwrapDepth: normalized.unwrapDepth,
            },
          ],
          envelope: normalized.envelope,
          repairKind: normalized.repairKind,
          sourceFormat: json.sourceFormat,
          unwrapDepth: normalized.unwrapDepth,
        };
      }

      return {
        ok: false,
        code: "malformed_output",
        diagnostics: [
          ...diagnostics,
          {
            stage: "normalize",
            message: normalized.reason,
            sourceFormat: json.sourceFormat,
            runtimeValueType: describeValueType(parsed),
            repairApplied: Boolean(normalized.repairKind),
            repairKind: normalized.repairKind,
            unwrapDepth: normalized.unwrapDepth,
          },
        ],
        invalidActions: [],
        reason: normalized.reason,
        repairAttempted: false,
        repairKind: normalized.repairKind,
        sourceFormat: json.sourceFormat,
        stage: "normalize",
        unwrapDepth: normalized.unwrapDepth,
      };
    } catch {
      const looseStructuredWrite = extractLooseStructuredWriteAction(json.text);
      if (looseStructuredWrite) {
        return {
          ok: true,
          actions: [looseStructuredWrite],
          diagnostics: [
            ...diagnostics,
            {
              stage: "success",
              message: "Decoded a JSON-like structured write action after strict JSON parsing failed.",
              sourceFormat: json.sourceFormat,
              runtimeValueType: "string",
              sanitizedTarget: looseStructuredWrite.path,
              contentPrefix: summarizePrefix(looseStructuredWrite.contentPreview ?? looseStructuredWrite.content),
              repairApplied: true,
              repairKind: "json_like_structured_write",
              unwrapDepth: 0,
            },
          ],
          envelope: {
            summary: "Recovered a structured write action from malformed JSON.",
            requires_approval: true,
            actions: [looseStructuredWrite],
          },
          repairKind: "json_like_structured_write",
          sourceFormat: json.sourceFormat,
          unwrapDepth: 0,
        };
      }

      return {
        ok: false,
        code: "malformed_output",
        diagnostics: [
          ...diagnostics,
          {
            stage: "decode",
            message: "JSON extraction succeeded, but decoding failed.",
            sourceFormat: json.sourceFormat,
            runtimeValueType: "string",
          },
        ],
        invalidActions: [],
        reason: "Cluex found structured output, but it was not valid JSON.",
        repairAttempted: false,
        sourceFormat: json.sourceFormat,
        stage: "decode",
        unwrapDepth: 0,
      };
    }
  }

  const codeAction = inferSingleFileActionFromCodeBlock(output, taskText);
  if (codeAction) {
    return {
      ok: true,
      actions: [codeAction],
      diagnostics: [{ stage: "success", message: "Converted a complete code block into a write action.", sourceFormat: "code_block" }],
      envelope: {
        summary: "Converted a single file code block into a write action.",
        requires_approval: true,
        actions: [codeAction],
      },
      sourceFormat: "code_block",
      unwrapDepth: 0,
    };
  }

  const rawHtmlAction = inferSingleFileActionFromRawHtml(output, taskText);
  if (rawHtmlAction) {
    return {
      ok: true,
      actions: [rawHtmlAction],
      diagnostics: [{ stage: "success", message: "Converted a complete raw HTML document into a write action.", sourceFormat: "raw_html" }],
      envelope: {
        summary: "Converted a raw HTML document into a write action.",
        requires_approval: true,
        actions: [rawHtmlAction],
      },
      sourceFormat: "raw_html",
      unwrapDepth: 0,
    };
  }

  const codeBlock = extractBestCodeBlock(output);
  if (codeBlock) {
    return {
      ok: false,
      code: "missing_path",
      diagnostics: [{ stage: "extract", message: "A code block was detected, but its target file was not grounded.", sourceFormat: "code_block" }],
      invalidActions: [],
      reason: "Cluex found file content, but the target path was not grounded to the active task.",
      repairAttempted: false,
      sourceFormat: "code_block",
      stage: "extract",
      unwrapDepth: 0,
    };
  }

  if (/<!doctype html|<html[\s>]/i.test(output)) {
    return {
      ok: false,
      code: "missing_path",
      diagnostics: [{ stage: "extract", message: "A raw HTML document was detected, but the target file was not grounded.", sourceFormat: "raw_html" }],
      invalidActions: [],
      reason: "Cluex found an HTML document, but it could not safely confirm the target file.",
      repairAttempted: false,
      sourceFormat: "raw_html",
      stage: "extract",
      unwrapDepth: 0,
    };
  }

  return {
    ok: false,
    code: "no_action",
    diagnostics: [{ stage: "extract", message: "No supported state-changing action was detected." }],
    invalidActions: [],
    reason: "No supported state-changing action was detected in the model response.",
    repairAttempted: false,
    stage: "extract",
    unwrapDepth: 0,
  };
}

function normalizeStructuredEnvelope(
  value: AgentActionEnvelope | AgentAction[] | AgentAction,
): StructuredNormalizationSuccess | StructuredNormalizationFailure {
  const unwrapped = unwrapStructuredActions(value, 0);
  if (!unwrapped.ok) {
    return unwrapped;
  }

  if (unwrapped.actions.length === 0) {
    return {
      ok: false,
      reason: "Structured model output was present, but it did not include supported actions.",
      repairKind: unwrapped.repairKind,
      unwrapDepth: unwrapped.unwrapDepth,
    };
  }

  const envelopeRecord = !Array.isArray(value) && value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;

  return {
    ok: true,
    actions: unwrapped.actions,
    envelope: {
      summary: typeof envelopeRecord?.summary === "string" ? envelopeRecord.summary : undefined,
      requires_approval: envelopeRecord?.requires_approval !== false,
      actions: unwrapped.actions,
    },
    repairKind: unwrapped.repairKind,
    unwrapDepth: unwrapped.unwrapDepth,
  };
}

function unwrapStructuredActions(
  value: unknown,
  depth: number,
  groundedPath?: string,
): {
  ok: true;
  actions: AgentAction[];
  repairKind?: string;
  unwrapDepth: number;
} | StructuredNormalizationFailure {
  if (depth > MAX_ENVELOPE_UNWRAP_DEPTH) {
    return {
      ok: false,
      reason: "Maximum nested envelope depth exceeded while unwrapping structured actions.",
      repairKind: "unwrap_depth_exceeded",
      unwrapDepth: depth,
    };
  }

  if (Array.isArray(value)) {
    const actions: AgentAction[] = [];
    let repairKind: string | undefined;
    let unwrapDepth = depth;
    for (const entry of value) {
      const nested = unwrapStructuredActions(entry, depth + 1, groundedPath);
      if (!nested.ok) {
        return nested;
      }
      actions.push(...nested.actions);
      repairKind = repairKind ?? nested.repairKind;
      unwrapDepth = Math.max(unwrapDepth, nested.unwrapDepth);
    }
    return { ok: true, actions, repairKind, unwrapDepth };
  }

  if (!value || typeof value !== "object") {
    return {
      ok: false,
      reason: "Structured model output was present, but it did not include supported actions.",
      unwrapDepth: depth,
    };
  }

  const record = value as Record<string, unknown>;
  const nextGroundedPath =
    groundedPath ?? (typeof record.path === "string" && record.path.trim() ? record.path.trim() : undefined);
  const shellType = normalizeActionTypeValue(record.type ?? record.action ?? record.actionType);
  const nestedContainerKey = getNestedActionContainerKey(record);

  if (looksLikeStandaloneAction(record)) {
    return {
      ok: true,
      actions: [coerceAgentActionShape(nextGroundedPath && !record.path ? { ...record, path: nextGroundedPath } : record)],
      unwrapDepth: depth,
    };
  }

  if (shellType && nestedContainerKey) {
    const nestedPayload = unwrapStructuredPayloadRecord(record[nestedContainerKey], depth + 1, nextGroundedPath);
    if (!nestedPayload.ok) {
      return nestedPayload;
    }

    const merged = mergeStructuredShellRecord({
      nestedPayload: nestedPayload.payload,
      outerRecord: record,
      shellType,
      groundedPath: nextGroundedPath,
    });
    if (!merged.ok) {
      return {
        ok: false,
        reason: merged.reason,
        repairKind: merged.repairKind,
        unwrapDepth: nestedPayload.unwrapDepth,
      };
    }

    return {
      ok: true,
      actions: [coerceAgentActionShape(merged.action)],
      repairKind: nestedPayload.repairKind ?? "nested_container_unwrap",
      unwrapDepth: nestedPayload.unwrapDepth,
    };
  }

  if (shellType && hasUnsupportedNestedWrapper(record)) {
    return {
      ok: false,
      reason: "unsupported_nested_wrapper: Action shell used an unsupported nested wrapper.",
      repairKind: "unsupported_nested_wrapper",
      unwrapDepth: depth,
    };
  }

  if (looksLikeActionShell(record)) {
    return {
      ok: true,
      actions: [coerceAgentActionShape(nextGroundedPath && !record.path ? { ...record, path: nextGroundedPath } : record)],
      unwrapDepth: depth,
    };
  }

  for (const key of STRUCTURED_CONTAINER_KEYS) {
    if (!(key in record)) {
      continue;
    }

    const nestedValue = record[key];
    if (typeof nestedValue === "string") {
      const nestedJson = extractJsonValue(nestedValue);
      if (nestedJson) {
        try {
          const parsed = JSON.parse(nestedJson.text) as unknown;
          const nested = unwrapStructuredActions(parsed, depth + 1, nextGroundedPath);
          if (nested.ok) {
            return {
              ...nested,
              repairKind: nested.repairKind ?? "nested_string_unwrap",
              unwrapDepth: Math.max(nested.unwrapDepth, depth + 1),
            };
          }
          return nested;
        } catch {
          const looseStructuredWrite = extractLooseStructuredWriteAction(nestedJson.text);
          if (looseStructuredWrite) {
            return {
              ok: true,
              actions: [
                coerceAgentActionShape(
                  nextGroundedPath && !looseStructuredWrite.path
                    ? { ...looseStructuredWrite, path: nextGroundedPath }
                    : looseStructuredWrite,
                ),
              ],
              repairKind: "nested_json_like_write",
              unwrapDepth: depth + 1,
            };
          }
        }
      }
      continue;
    }

    const nested = unwrapStructuredActions(nestedValue, depth + 1, nextGroundedPath);
    if (nested.ok) {
      return {
        ...nested,
        repairKind: nested.repairKind ?? "nested_container_unwrap",
        unwrapDepth: Math.max(nested.unwrapDepth, depth + 1),
      };
    }
  }

  return {
    ok: false,
    reason:
      depth === 0
        ? "Structured model output was present, but it did not include supported actions."
        : "Structured model output contained an unsupported nested wrapper.",
    repairKind: "nested_content_unresolved",
    unwrapDepth: depth,
  };
}

function describeValueType(value: unknown): string {
  if (Array.isArray(value)) {
    return "array";
  }
  if (value === null) {
    return "null";
  }
  return typeof value === "object" ? "object" : typeof value;
}

function normalizeActionTypeValue(value: unknown): ToolActionType | undefined {
  return value === "read_file" || value === "write_file" || value === "run_command" ? value : undefined;
}

function getKnownStructuredContainerKey(record: Record<string, unknown>): (typeof STRUCTURED_CONTAINER_KEYS)[number] | undefined {
  return STRUCTURED_CONTAINER_KEYS.find((key) => key in record && record[key] !== undefined);
}

function getNestedActionContainerKey(
  record: Record<string, unknown>,
): (typeof NESTED_ACTION_CONTAINER_KEYS)[number] | undefined {
  return NESTED_ACTION_CONTAINER_KEYS.find((key) => key in record && record[key] !== undefined);
}

function unwrapStructuredPayloadRecord(
  value: unknown,
  depth: number,
  groundedPath?: string,
): NestedStructuredPayload {
  if (depth > MAX_ENVELOPE_UNWRAP_DEPTH) {
    return {
      ok: false,
      reason: "Maximum nested envelope depth exceeded while unwrapping structured actions.",
      repairKind: "unwrap_depth_exceeded",
      unwrapDepth: depth,
    };
  }

  if (typeof value === "string") {
    const nestedJson = extractJsonValue(value);
    if (!nestedJson) {
      return {
        ok: false,
        reason: "unsupported_nested_wrapper: Nested action payload was a string, but it did not contain JSON.",
        repairKind: "unsupported_nested_wrapper",
        unwrapDepth: depth,
      };
    }
    try {
      const parsed = JSON.parse(nestedJson.text) as unknown;
      const nested = unwrapStructuredPayloadRecord(parsed, depth + 1, groundedPath);
      if (!nested.ok) {
        return nested;
      }
      return {
        ...nested,
        repairKind: nested.repairKind ?? "nested_string_unwrap",
        unwrapDepth: Math.max(depth, nested.unwrapDepth),
      };
    } catch {
      const looseStructuredWrite = extractLooseStructuredWriteAction(nestedJson.text);
      if (!looseStructuredWrite) {
        return {
          ok: false,
          reason: "unsupported_nested_wrapper: Nested action payload could not be decoded.",
          repairKind: "unsupported_nested_wrapper",
          unwrapDepth: depth,
        };
      }
      return {
        ok: true,
        payload: nextGroundedPayloadRecord(looseStructuredWrite, groundedPath),
        repairKind: "nested_json_like_write",
        unwrapDepth: depth,
      };
    }
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      reason: "unsupported_nested_wrapper: Nested action payload must decode to an object.",
      repairKind: "unsupported_nested_wrapper",
      unwrapDepth: depth,
    };
  }

  const record = value as Record<string, unknown>;
  const nestedContainerKey = getNestedActionContainerKey(record);
  if (nestedContainerKey) {
    const nested = unwrapStructuredPayloadRecord(record[nestedContainerKey], depth + 1, groundedPath);
    if (!nested.ok) {
      return nested;
    }
    return {
      ...nested,
      repairKind: nested.repairKind ?? "nested_container_unwrap",
      unwrapDepth: Math.max(depth, nested.unwrapDepth),
    };
  }

  return {
    ok: true,
    payload: nextGroundedPayloadRecord(record, groundedPath),
    unwrapDepth: depth,
  };
}

function nextGroundedPayloadRecord(record: Record<string, unknown>, groundedPath?: string): Record<string, unknown> {
  if (groundedPath && typeof record.path !== "string") {
    return { ...record, path: groundedPath };
  }
  return record;
}

function mergeStructuredShellRecord(input: {
  nestedPayload: Record<string, unknown>;
  outerRecord: Record<string, unknown>;
  shellType: ToolActionType;
  groundedPath?: string;
}):
  | { ok: true; action: Record<string, unknown> }
  | { ok: false; reason: string; repairKind: string } {
  const nestedType = normalizeActionTypeValue(
    input.nestedPayload.type ?? input.nestedPayload.action ?? input.nestedPayload.actionType,
  );
  if (nestedType && nestedType !== input.shellType) {
    return {
      ok: false,
      reason: `conflicting_action_type: outer ${input.shellType} conflicts with nested ${nestedType}.`,
      repairKind: "conflicting_action_type",
    };
  }

  const outerPath = typeof input.outerRecord.path === "string" ? input.outerRecord.path.trim() : undefined;
  const nestedPath = typeof input.nestedPayload.path === "string" ? input.nestedPayload.path.trim() : undefined;
  if (outerPath && nestedPath && outerPath !== nestedPath) {
    return {
      ok: false,
      reason: `conflicting_action_path: outer ${outerPath} conflicts with nested ${nestedPath}.`,
      repairKind: "conflicting_action_path",
    };
  }

  const merged: Record<string, unknown> = {
    type: input.shellType,
    action: input.shellType,
    actionType: input.shellType,
  };
  for (const key of ["taskId", "title", "path", "cwd", "command", "content", "contentPreview", "reason"] as const) {
    const nestedValue = input.nestedPayload[key];
    const outerValue = input.outerRecord[key];
    if (nestedValue !== undefined) {
      merged[key] = nestedValue;
    } else if (outerValue !== undefined) {
      merged[key] = outerValue;
    }
  }

  if (input.groundedPath && merged.path === undefined) {
    merged.path = input.groundedPath;
  }

  return { ok: true, action: merged };
}

function hasUnsupportedNestedWrapper(record: Record<string, unknown>): boolean {
  return Object.entries(record).some(([key, value]) => {
    if (
      key === "type" ||
      key === "action" ||
      key === "actionType" ||
      key === "taskId" ||
      key === "title" ||
      key === "path" ||
      key === "cwd" ||
      key === "command" ||
      key === "content" ||
      key === "contentPreview" ||
      key === "reason"
    ) {
      return false;
    }
    if (STRUCTURED_CONTAINER_KEYS.includes(key as (typeof STRUCTURED_CONTAINER_KEYS)[number])) {
      return false;
    }
    return value !== null && (typeof value === "object" || typeof value === "string");
  });
}

function summarizePrefix(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }
  return normalized.length > 96 ? `${normalized.slice(0, 96)}...` : normalized;
}

function isSupportedActionType(type: unknown): type is ToolActionType {
  return type === "read_file" || type === "write_file" || type === "run_command";
}

function validateAgentActionShape(action: AgentAction): string {
  if (!isSupportedActionType(action.type)) {
    return "Unsupported or missing action type.";
  }

  if (action.type === "run_command") {
    if (!action.command?.trim()) {
      return "run_command requires command.";
    }

    return "";
  }

  if (!action.path?.trim()) {
    return `${action.type} requires path.`;
  }

  if (action.type === "write_file" && !(action.contentPreview ?? action.content)?.trim()) {
    return "write_file requires content or contentPreview.";
  }

  return "";
}

function normalizeAgentActionPath(
  project: ProjectRecord,
  action: AgentAction,
): { ok: true; action: AgentAction } | { ok: false; reason: string } {
  const next = { ...action };
  if (next.path) {
    const normalizedPath = normalizeModelPath(project.rootPath, next.path);
    if (!normalizedPath) {
      return { ok: false, reason: "File path must be relative or inside the active project root." };
    }
    next.path = normalizedPath;
  }
  if (next.cwd) {
    const normalizedCwd = normalizeModelPath(project.rootPath, next.cwd, true);
    if (!normalizedCwd) {
      return { ok: false, reason: "Command cwd must be inside the active project root." };
    }
    next.cwd = normalizedCwd;
  }
  return { ok: true, action: next };
}

function flattenNestedWriteAction(action: AgentAction): AgentAction {
  if (action.type !== "write_file") {
    return action;
  }

  const nestedContent = extractNestedWriteContentDetails(action.contentPreview ?? action.content).content;
  if (!nestedContent) {
    return action;
  }

  return {
    ...action,
    content: nestedContent,
    contentPreview: nestedContent,
    reason: action.reason ? `${action.reason} Unwrapped nested action envelope.` : "Unwrapped nested action envelope.",
  };
}

function normalizeWriteActionContent(
  action: AgentAction,
): { ok: true; action: AgentAction } | { ok: false; reason: string } {
  if (action.type !== "write_file") {
    return { ok: true, action };
  }

  const candidate = (action.contentPreview ?? action.content)?.trim();
  if (!candidate) {
    return { ok: false, reason: "write_file requires content or contentPreview." };
  }

  let nextAction = { ...action, content: candidate, contentPreview: candidate };
  if (looksLikeStructuredWrapper(candidate)) {
    const nestedContent = extractNestedWriteContentDetails(candidate);
    if (!nestedContent.content) {
      return {
        ok: false,
        reason: nestedContent.reason?.includes("Maximum nested envelope depth")
          ? nestedContent.reason
          : `nested_content_unresolved: ${nestedContent.reason ?? "write_file content still points at a structured wrapper."}`,
      };
    }

    nextAction = {
      ...nextAction,
      content: nestedContent.content,
      contentPreview: nestedContent.content,
      reason: nextAction.reason
        ? `${nextAction.reason} Extracted nested file content from structured wrapper.`
        : "Extracted nested file content from structured wrapper.",
    };
  }

  const finalContent = (nextAction.contentPreview ?? nextAction.content ?? "").trim();
  if (isHtmlTarget(nextAction.path) && !isPlausibleHtmlDocument(finalContent)) {
    return {
      ok: false,
      reason: "HTML target requires document content, not a JSON wrapper or fenced payload.",
    };
  }

  if (isHtmlTarget(nextAction.path) && looksLikeStructuredWrapper(finalContent)) {
    return {
      ok: false,
      reason: "nested_content_unresolved: HTML target still resolves to a structured wrapper.",
    };
  }

  return {
    ok: true,
    action: {
      ...nextAction,
      content: finalContent,
      contentPreview: finalContent,
    },
  };
}

function normalizeModelPath(projectRoot: string, modelPath: string, allowRoot = false): string | null {
  const trimmed = modelPath.trim().replace(/\//g, "\\");
  if (!trimmed || trimmed.split("\\").includes("..")) {
    return null;
  }

  const root = projectRoot.replace(/\//g, "\\").replace(/\\+$/, "");
  const lowerRoot = root.toLowerCase();
  const isAbsolute = /^[A-Za-z]:\\/.test(trimmed) || trimmed.startsWith("\\\\");
  const absolute = isAbsolute ? trimmed.replace(/\\+$/, "") : `${root}\\${trimmed}`.replace(/\\+$/, "");
  const lowerAbsolute = absolute.toLowerCase();
  if (allowRoot && lowerAbsolute === lowerRoot) {
    return root;
  }
  if (lowerAbsolute === lowerRoot || lowerAbsolute.startsWith(`${lowerRoot}\\`)) {
    return absolute;
  }
  return null;
}

function looksLikeSingleFileAction(value: unknown): value is {
  path?: string;
  content?: string;
  contentPreview?: string;
  type?: ToolActionType;
} {
  const candidate = value as { path?: unknown; content?: unknown; contentPreview?: unknown };
  return (
    typeof candidate?.path === "string" &&
    (typeof candidate.content === "string" || typeof candidate.contentPreview === "string")
  );
}

function looksLikeStandaloneAction(value: unknown): value is AgentAction {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const candidate = value as AgentAction;
  if (candidate.type === "run_command" || (!candidate.type && typeof candidate.command === "string")) {
    return typeof candidate.command === "string" && candidate.command.trim().length > 0;
  }

  return looksLikeSingleFileAction(value);
}

function looksLikeActionShell(value: unknown): value is AgentAction {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.type === "string" ||
    typeof candidate.action === "string" ||
    typeof candidate.actionType === "string" ||
    typeof candidate.command === "string" ||
    typeof candidate.path === "string" ||
    typeof candidate.content === "string" ||
    typeof candidate.contentPreview === "string"
  );
}

function coerceAgentActionShape(value: {
  action?: ToolActionType;
  actionType?: ToolActionType;
  path?: string;
  content?: string;
  contentPreview?: string;
  type?: ToolActionType;
  command?: string;
  cwd?: string;
  reason?: string;
  title?: string;
}): AgentAction {
  const inferredType =
    value.type === "read_file" || value.type === "run_command" || value.type === "write_file"
      ? value.type
      : value.action === "read_file" || value.action === "run_command" || value.action === "write_file"
        ? value.action
      : value.actionType === "read_file" || value.actionType === "run_command" || value.actionType === "write_file"
        ? value.actionType
        : typeof value.command === "string"
          ? "run_command"
          : "write_file";
  return {
    action: inferredType,
    actionType: inferredType,
    type: inferredType,
    title: value.title,
    path: value.path,
    cwd: value.cwd,
    command: value.command,
    content: value.content,
    contentPreview: value.contentPreview ?? value.content,
    reason: value.reason ?? "Converted from model action JSON.",
  };
}

function inferSingleFileActionFromCodeBlock(output: string, taskText = ""): AgentAction | null {
  const codeBlock = extractBestCodeBlock(output);
  if (!codeBlock) {
    return null;
  }

  const filename = inferTargetFilename(`${taskText}\n${output}`, codeBlock.language, taskText);
  if (!filename) {
    return null;
  }

  const content = codeBlock.content.trim();
  if (content.length < 20) {
    return null;
  }

  return {
    type: "write_file",
    path: filename,
    content,
    contentPreview: content,
    reason: `Converted ${codeBlock.language || "code"} block into ${filename}.`,
  };
}

function inferSingleFileActionFromRawHtml(output: string, taskText = ""): AgentAction | null {
  const content = output.trim();
  if (!/<!doctype html|<html[\s>]/i.test(content) || !/<\/html>\s*$/i.test(content)) {
    return null;
  }
  if (!isGroundedHtmlTarget(output, taskText)) {
    return null;
  }

  return {
    type: "write_file",
    path: "index.html",
    content,
    contentPreview: content,
    reason: "Converted raw HTML document into index.html.",
  };
}

function extractBestCodeBlock(output: string): { language: string; content: string } | null {
  const blocks = [...output.matchAll(/```([a-z0-9_-]*)\s*\n([\s\S]*?)```/gi)].map((match) => ({
    language: (match[1] ?? "").toLowerCase(),
    content: match[2] ?? "",
  }));
  const html = blocks.find((block) => block.language === "html" || /<!doctype html|<html[\s>]/i.test(block.content));
  return html ?? blocks.find((block) => block.content.trim().length > 0) ?? null;
}

function inferTargetFilename(text: string, language: string, taskText = ""): string | null {
  const explicit = text.match(/(?:file|filename|path|save as|เธเธฑเธเธ—เธถเธเน€เธเนเธ|เนเธเธฅเน)\s*[:๏ผ]?\s*`?([A-Za-z0-9_.\-/\\]+\.[A-Za-z0-9]+)`?/i);
  if (explicit?.[1]) {
    return explicit[1].replace(/\\/g, "/");
  }

  if ((language === "html" || /<!doctype html|<html[\s>]/i.test(text)) && isGroundedHtmlTarget(text, taskText)) {
    return "index.html";
  }
  if (language === "css") return "styles.css";
  if (language === "javascript" || language === "js") return "script.js";
  if (language === "json") return "data.json";
  return null;
}

function extractNestedWriteContentDetails(value: string | undefined): { content: string | null; reason?: string } {
  const trimmed = value?.trim();
  if (!trimmed) {
    return { content: null };
  }

  const json = extractJsonValue(trimmed);
  if (!json) {
    return { content: null };
  }

  try {
    const parsed = JSON.parse(json.text) as AgentActionEnvelope | AgentAction[] | AgentAction;
    const normalized = normalizeStructuredEnvelope(parsed);
    if (normalized.ok) {
      const nestedAction = normalized.actions.find((action) => action.type === "write_file");
      const content = nestedAction?.contentPreview ?? nestedAction?.content;
      if (typeof content === "string" && content.trim() !== trimmed) {
        return { content: content.trim() };
      }
    }
    if (!normalized.ok) {
      return { content: null, reason: normalized.reason };
    }
  } catch {
    const looseStructuredWrite = extractLooseStructuredWriteAction(json.text);
    const content = looseStructuredWrite?.contentPreview ?? looseStructuredWrite?.content;
    if (typeof content === "string" && content.trim() !== trimmed) {
      return { content: content.trim() };
    }
    return { content: null, reason: "Structured wrapper content could not be decoded into a nested file action." };
  }

  return { content: null, reason: "Structured wrapper content did not resolve to nested file content." };
}

function extractLooseStructuredWriteAction(value: string): AgentAction | null {
  const pathMatch = value.match(/["'`]path["'`]\s*:\s*["'`]([^"'`]+)["'`]/i);
  const contentMatch = value.match(/["'`](?:contentPreview|content)["'`]\s*:\s*["'`]([\s\S]*?)["'`]\s*(?:,|\r?\n\s*[}\]])/i);
  if (!pathMatch?.[1] || !contentMatch?.[1]) {
    return null;
  }

  const content = decodeJsonLikeString(contentMatch[1]);
  if (!content.trim()) {
    return null;
  }

  return {
    action: "write_file",
    actionType: "write_file",
    type: "write_file",
    path: pathMatch[1],
    content,
    contentPreview: content,
    reason: "Repaired structured code block after JSON decoding failed.",
  };
}

function decodeJsonLikeString(value: string): string {
  return value
    .replace(/\\r/g, "\r")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\");
}

function looksLikeStructuredWrapper(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }

  if (/^```(?:json)?/i.test(trimmed)) {
    return true;
  }

  if (/^\s*[{[]/.test(trimmed) && /"(?:actions|proposed_actions|action|actionType|contentPreview|content|path)"/.test(trimmed)) {
    return true;
  }

  return false;
}

function isHtmlTarget(path: string | undefined): boolean {
  return typeof path === "string" && /\.html?$/i.test(path.trim());
}

function isPlausibleHtmlDocument(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("```")) {
    return false;
  }

  return /<!doctype html|<html[\s>]|<body[\s>]|<head[\s>]|<[a-z][^>]*>/i.test(trimmed);
}

function isGroundedHtmlTarget(text: string, taskText = ""): boolean {
  const combined = `${taskText}\n${text}`;
  return (
    /\bindex\.html\b/i.test(combined) ||
    /single[-\s]?file\s+html/i.test(combined) ||
    /single[-\s]?html/i.test(combined) ||
    /single[-\s]?page/i.test(combined) ||
    /single[-\s]?file\s+game/i.test(combined) ||
    /<!doctype html/i.test(text)
  );
}

function titleForAction(action: AgentAction): string {
  if (action.type === "read_file") {
    return `Read ${action.path ?? "file"}`;
  }

  if (action.type === "write_file") {
    return `Write ${action.path ?? "file"}`;
  }

  return `Run ${action.command ?? "command"}`;
}

function mapInvalidReasonToFailureCode(
  reason: string,
): Extract<ActionParseResult, { ok: false }>["code"] {
  const lower = reason.toLowerCase();
  if (lower.includes("conflicting_action_type") || lower.includes("conflicting_action_path")) {
    return "normalization_failed";
  }
  if (lower.includes("unsupported_nested_wrapper")) return "normalization_failed";
  if (lower.includes("unsupported")) return "unsupported_action";
  if (lower.includes("requires path")) return "missing_path";
  if (lower.includes("content")) return "missing_content";
  if (lower.includes("nested_content_unresolved")) return "normalization_failed";
  if (lower.includes("inside the active project root")) return "unsafe_path";
  return "normalization_failed";
}

function shouldAttemptRepair(code: Extract<ActionParseResult, { ok: false }>["code"]): boolean {
  return code === "malformed_output" || code === "missing_path";
}
