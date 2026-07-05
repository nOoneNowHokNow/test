import { describe, expect, it, vi } from "vitest";
import { applyWriteWithContentIdentity } from "./writeContentIdentity";
import { stableContentHash } from "./contentIdentity";

describe("applyWriteWithContentIdentity", () => {
  it("preserves matching Thai HTML hashes across proposal, native write, and read-back", async () => {
    const content = "<!doctype html><html><body><h1>สวัสดี 😀</h1></body></html>";
    const expectedHash = stableContentHash(content);
    const writeTextFile = vi.fn(async () => ({
      path: "C:\\repo\\index.html",
      sizeBytes: 64,
      writtenContentHash: expectedHash,
    }));
    const readTextFile = vi.fn(async () => ({
      path: "C:\\repo\\index.html",
      content,
      sizeBytes: 64,
    }));

    const result = await applyWriteWithContentIdentity({
      action: {
        contentPreview: content,
        path: "C:\\repo\\index.html",
      },
      projectRoot: "C:\\repo",
      readTextFile,
      writeTextFile,
    });

    expect(result).toEqual({
      ok: true,
      path: "C:\\repo\\index.html",
      sizeBytes: 64,
      proposalContentHash: expectedHash,
      writtenContentHash: expectedHash,
    });
  });

  it("fails when native and read-back hashes disagree", async () => {
    const content = "ข้อความทดสอบ Cluex 😀";
    const writeTextFile = vi.fn(async () => ({
      path: "C:\\repo\\thai-smoke.txt",
      sizeBytes: 32,
      writtenContentHash: "fnv1a_deadbeef",
    }));
    const readTextFile = vi.fn(async () => ({
      path: "C:\\repo\\thai-smoke.txt",
      content,
      sizeBytes: 32,
    }));

    const result = await applyWriteWithContentIdentity({
      action: {
        contentPreview: content,
        path: "C:\\repo\\thai-smoke.txt",
      },
      projectRoot: "C:\\repo",
      readTextFile,
      writeTextFile,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Content identity mismatch");
      expect(result.proposalContentHash).toBe(stableContentHash(content));
      expect(result.writtenContentHash).toBe("fnv1a_deadbeef");
    }
  });
});
