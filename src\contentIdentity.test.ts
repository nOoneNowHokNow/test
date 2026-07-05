import { describe, expect, it } from "vitest";
import { stableContentHash } from "./contentIdentity";

const vectors = [
  ["hello", "fnv1a_4f9f2cab"],
  ["ข้อความทดสอบ", "fnv1a_3b5b7cd4"],
  ["<h1>สวัสดี</h1>", "fnv1a_0eed718b"],
  ["emoji 😀", "fnv1a_a2133a36"],
  ["CRLF text\r\nline", "fnv1a_c2f61a90"],
  ["LF text\nline", "fnv1a_a7a81bae"],
  ["", "fnv1a_811c9dc5"],
] as const;

describe("stableContentHash", () => {
  it("uses canonical UTF-8 FNV-1a vectors", () => {
    for (const [value, expected] of vectors) {
      expect(stableContentHash(value)).toBe(expected);
    }
  });
});
