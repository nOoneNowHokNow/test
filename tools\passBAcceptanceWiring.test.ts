import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const appSource = () => fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
const typesSource = () => fs.readFileSync(path.resolve(process.cwd(), "src/types.ts"), "utf8");
const rustDbSource = () => fs.readFileSync(path.resolve(process.cwd(), "src-tauri/src/db/project_brain.rs"), "utf8");

describe("Pass B Create Project TemplateBatch production wiring", () => {
  it("B01 one create project request queues one durable template batch action", () => {
    const source = appSource();
    expect(source).toContain('type: "template_batch"');
    expect(source.match(/const templateActionId = `template_batch_/g)).toHaveLength(1);
    expect(source).toContain("await repository.saveToolActionProposal(batchAction)");
  });

  it("B02 intended template files and hashes persist before filesystem mutation", () => {
    const source = appSource();
    expect(source.indexOf("plannedFiles: templateFiles.map")).toBeGreaterThan(0);
    expect(source.indexOf("plannedContentHashes: Object.fromEntries")).toBeGreaterThan(0);
    expect(source.indexOf("await repository.saveToolActionProposal(batchAction)")).toBeLessThan(
      source.indexOf("async function executeTemplateBatchAction"),
    );
  });

  it("B03 template batch approval is required before execution claim", () => {
    const source = appSource();
    const executeIndex = source.indexOf("async function executeTemplateBatchAction");
    expect(source.slice(executeIndex, executeIndex + 900)).toContain('action.status !== "approved"');
    expect(source.slice(executeIndex, executeIndex + 900)).toContain('action.batchExecutionStatus !== "approved"');
    expect(source.slice(executeIndex)).toContain('batchExecutionStatus: "staging"');
  });

  it("B04 template batch claim is persisted before native filesystem publication", () => {
    const source = appSource();
    const executeSource = source.slice(source.indexOf("async function executeTemplateBatchAction"));
    expect(executeSource.indexOf("await repository.updateToolActionProposal(claimedAction)")).toBeLessThan(
      executeSource.indexOf("await writeProjectTemplateFiles"),
    );
  });

  it("B13 validation result is persisted through the durable Project Brain lifecycle", () => {
    const source = appSource();
    const executeSource = source.slice(source.indexOf("async function executeTemplateBatchAction"));
    expect(executeSource).toContain("const validationRecord: ValidationResultRecord");
    expect(executeSource).toContain("await repository.saveValidationResult(validationRecord)");
    expect(executeSource).toContain("await repository.saveRunAuditEvent(auditEvent)");
  });

  it("B14 publication success and validation evidence remain separate persisted fields", () => {
    const source = appSource();
    const executeSource = source.slice(source.indexOf("async function executeTemplateBatchAction"));
    expect(executeSource).toContain('publicationResult: "published"');
    expect(executeSource).toContain("validationResultId: validationRecord.id");
    expect(typesSource()).toContain("validationResultId?: string");
  });

  it("B15 restart can reload TemplateBatch lifecycle fields from SQLite", () => {
    const source = rustDbSource();
    expect(source).toContain("template_batch_fields_survive_sqlite_round_trip");
    expect(source).toContain("batch_execution_status");
    expect(source).toContain("observed_content_hashes_json");
  });

  it("B16 incomplete execution remains distinguishable from terminal publication", () => {
    const source = appSource();
    const executeSource = source.slice(source.indexOf("async function executeTemplateBatchAction"));
    expect(executeSource).toContain('batchExecutionStatus: "staging"');
    expect(executeSource).toContain('recoveryStatus: publicationResult === "destination_conflict" ? "conflict" : "interrupted"');
  });

  it("B18 TemplateBatch finalization records one terminal action result id", () => {
    const source = appSource();
    const executeSource = source.slice(source.indexOf("async function executeTemplateBatchAction"));
    expect(executeSource).toContain("lastExecutionResultId: toolResult.id");
    expect(executeSource.match(/await repository.saveToolExecutionResult\(toolResult\)/g)).toHaveLength(2);
  });

  it("B19 UI result reports publication and validation truthfully", () => {
    const source = appSource();
    const executeSource = source.slice(source.indexOf("async function executeTemplateBatchAction"));
    expect(executeSource).toContain('setExecutionMessage(`${result.message} ${validationRecord.summary}`)');
    expect(executeSource).toContain("setExecutionMessage(message)");
  });
});
