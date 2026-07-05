export type SecurityRiskCategory =
  | "secret"
  | "auth"
  | "permission"
  | "xss"
  | "sql_injection"
  | "command_injection"
  | "path_traversal"
  | "network"
  | "dependency"
  | "database"
  | "payment"
  | "deploy"
  | "unknown";

export type SecurityRiskFinding = {
  severity: "low" | "medium" | "high" | "critical";
  category: SecurityRiskCategory;
  reason: string;
};

export function classifySecurityRisk(taskText: string, filePaths: string[] = []): SecurityRiskFinding[] {
  const text = `${taskText} ${filePaths.join(" ")}`.toLowerCase();
  const findings: SecurityRiskFinding[] = [];

  if (/(^|\s|[/\\])\.env(\.|$|\s|[/\\])|secret|token|credential|api[_-]?key|id_rsa/.test(text)) {
    findings.push({ severity: "critical", category: "secret", reason: "Secrets or credential paths detected." });
  }
  if (/(auth|login|session)\b/.test(text)) {
    findings.push({ severity: "high", category: "auth", reason: "Authentication/session behavior detected." });
  }
  if (/(permission|role|access control)\b/.test(text)) {
    findings.push({ severity: "high", category: "permission", reason: "Permission or role behavior detected." });
  }
  if (/(xss|innerhtml|eval)\b/.test(text)) {
    findings.push({ severity: "high", category: "xss", reason: "XSS-sensitive API or keyword detected." });
  }
  if (/(sql injection|raw sql|sql\s)/.test(text)) {
    findings.push({ severity: "high", category: "sql_injection", reason: "SQL-sensitive behavior detected." });
  }
  if (/(command execution|shell|child_process|exec\()/i.test(taskText)) {
    findings.push({ severity: "high", category: "command_injection", reason: "Command execution surface detected." });
  }
  if (/(path traversal|\.\.\/|\.\.\\)/.test(text)) {
    findings.push({ severity: "high", category: "path_traversal", reason: "Path traversal surface detected." });
  }
  if (/(cors|network|fetch\(|curl|wget)/.test(text)) {
    findings.push({ severity: "medium", category: "network", reason: "Network boundary behavior detected." });
  }
  if (/(npm install|dependency|package-lock|audit)/.test(text)) {
    findings.push({ severity: "high", category: "dependency", reason: "Dependency or package audit surface detected." });
  }
  if (/(database|migration|sqlite|prisma|drizzle)/.test(text)) {
    findings.push({ severity: "high", category: "database", reason: "Database or migration behavior detected." });
  }
  if (/(checkout|payment|billing)/.test(text)) {
    findings.push({ severity: "high", category: "payment", reason: "Payment or billing behavior detected." });
  }
  if (/(deploy|production)/.test(text)) {
    findings.push({ severity: "high", category: "deploy", reason: "Production deploy surface detected." });
  }

  return findings.length > 0
    ? findings
    : [{ severity: "low", category: "unknown", reason: "No high-risk security keywords detected." }];
}
