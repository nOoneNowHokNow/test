import type { TaskIntent } from "../types";

export type UserIntent =
  | "ask_question"
  | "explain_project"
  | "create_project"
  | "create_feature"
  | "fix_bug"
  | "refactor"
  | "write_test"
  | "review_code"
  | "security_check"
  | "generate_docs"
  | "run_validation"
  | "unknown";

export type IntentClassification = {
  intent: UserIntent;
  taskIntent: TaskIntent;
  riskHint: "low" | "medium" | "high";
  reasons: string[];
  autonomousCandidate: boolean;
};

const highRiskPattern = /\b(login|auth|permission|payment|database|security|token|password|admin|migration)\b|สิทธิ|ล็อกอิน|ฐานข้อมูล|ความปลอดภัย/i;

export function classifyUserIntent(message: string): IntentClassification {
  const normalized = message.trim().toLowerCase();
  const reasons: string[] = [];

  if (!normalized) {
    return {
      intent: "unknown",
      taskIntent: "ask",
      riskHint: "low",
      reasons: ["Message is empty."],
      autonomousCandidate: false,
    };
  }

  const riskHint = highRiskPattern.test(normalized) ? "high" : "medium";
  if (riskHint === "high") {
    reasons.push("Message mentions high-risk product or security terms.");
  }

  if (isExplicitReadOnlyQuestion(normalized)) {
    return {
      intent: "ask_question",
      taskIntent: "ask",
      riskHint: "low",
      reasons: ["Message explicitly asks for a read-only answer without tools or file changes."],
      autonomousCandidate: false,
    };
  }

  if (matches(normalized, ["refactor", "รีแฟคเตอร์", "จัดโครงสร้างโค้ด"])) {
    return code("refactor", riskHint, reasons, "Message asks for refactoring.");
  }

  if (matches(normalized, ["unit test", "เขียนเทส", "เพิ่มเทส", "ทดสอบ"])) {
    return code("write_test", riskHint, reasons, "Message asks for tests.");
  }

  if (matches(normalized, ["review", "ตรวจโค้ด", "ตรวจงาน", "code review"])) {
    return code("review_code", riskHint, reasons, "Message asks for code review.");
  }

  if (matches(normalized, ["security", "audit", "ช่องโหว่", "ความปลอดภัย"])) {
    return code("security_check", "high", reasons, "Message asks for security review.");
  }

  if (matches(normalized, ["doc", "readme", "manual", "คู่มือ", "เอกสาร"])) {
    return code("generate_docs", riskHint, reasons, "Message asks for documentation.");
  }

  if (
    matches(normalized, ["validate", "run test", "npm test", "build", "รันเทส", "เช็ค build"]) &&
    !isImplementationRequest(normalized)
  ) {
    return code("run_validation", riskHint, reasons, "Message asks to run validation.");
  }

  if (matches(normalized, ["bug", "error", "fix", "แก้ bug", "แก้บั๊ก", "ไม่ทำงาน", "พัง"])) {
    return code("fix_bug", riskHint, reasons, "Message asks to fix a bug or error.");
  }

  if (
    matches(normalized, [
      "create project",
      "create app",
      "สร้าง project",
      "สร้างโปรเจกต์",
      "สร้างแอพ",
      "สร้างเว็บ",
      "todo app",
      "inventory app",
      "เว็บ",
      "api",
    ])
  ) {
    return code("create_project", riskHint, reasons, "Message asks to create an app or project.");
  }

  if (matches(normalized, ["create", "add", "เพิ่ม", "build", "สร้าง", "ทำระบบ", "write", "make", "feature"])) {
    return code("create_feature", riskHint, reasons, "Message asks for implementation work.");
  }

  if (
    normalized.endsWith("?") ||
    matches(normalized, [
      "what is",
      "what does",
      "how does",
      "explain",
      "อธิบาย",
      "คืออะไร",
      "ทำงานยังไง",
      "ทำงานอย่างไร",
      "ไฟล์ไหน",
    ])
  ) {
    return {
      intent: matches(normalized, ["project", "โปรเจกต์", "ระบบ", "codebase"])
        ? "explain_project"
        : "ask_question",
      taskIntent: "ask",
      riskHint: "low",
      reasons: ["Message is phrased as a question or explanation request."],
      autonomousCandidate: false,
    };
  }

  return {
    intent: "unknown",
    taskIntent: "ask",
    riskHint: riskHint === "high" ? "high" : "low",
    reasons: reasons.length > 0 ? reasons : ["No deterministic coding-task keyword matched."],
    autonomousCandidate: false,
  };
}

function code(
  intent: UserIntent,
  riskHint: "low" | "medium" | "high",
  reasons: string[],
  reason: string,
): IntentClassification {
  const autonomousCandidate = isAutonomousCandidate(reason, riskHint);
  return {
    intent,
    taskIntent: "code",
    riskHint,
    reasons: autonomousCandidate
      ? [...reasons, reason, "Task is eligible for Autonomous Task mode after explicit approval."]
      : [...reasons, reason],
    autonomousCandidate,
  };
}

function isAutonomousCandidate(reason: string, riskHint: "low" | "medium" | "high"): boolean {
  const text = reason.toLowerCase();
  return (
    riskHint !== "low" &&
    /(app|project|implementation|feature|refactoring|tests?|bug|documentation)/i.test(text)
  );
}

function matches(message: string, patterns: string[]): boolean {
  return patterns.some((pattern) => message.includes(pattern.toLowerCase()));
}

function isImplementationRequest(message: string): boolean {
  return matches(message, [
    "create",
    "add",
    "build",
    "write",
    "make",
    "implement",
    "generate",
    "deliver",
    "after writing",
    "create a complete",
    "complete file",
    "index.html",
    "สร้าง",
    "เพิ่ม",
  ]);
}

function isExplicitReadOnlyQuestion(message: string): boolean {
  const asksForAnswer = matches(message, [
    "answer",
    "reply",
    "read-only",
    "read only",
    "chat",
    "question only",
    "what is",
    "find",
    ]);
  const forbidsStateChange = matches(message, [
    "do not create files",
    "don't create files",
    "do not create or edit files",
    "don't create or edit files",
    "do not modify files",
    "don't modify files",
    "do not edit files",
    "don't edit files",
    "do not write",
    "don't write",
    "do not propose",
    "don't propose",
    "do not run",
    "don't run",
    "do not use tools",
    "don't use tools",
    "no files",
    "no file",
    "no commands",
    "no tools",
    "without state-changing",
  ]);
  return asksForAnswer && forbidsStateChange;
}
