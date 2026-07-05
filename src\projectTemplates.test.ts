import { describe, expect, it } from "vitest";
import { getProjectTemplate, projectTemplates, validateTemplatePath } from "./projectTemplates";

describe("project templates", () => {
  it("contains static_html and react_vite_ts templates", () => {
    expect(projectTemplates.map((template) => template.id)).toEqual(
      expect.arrayContaining(["static_html", "react_vite_ts"]),
    );
    expect(getProjectTemplate("static_html").files.length).toBeGreaterThan(0);
    expect(getProjectTemplate("react_vite_ts").files.length).toBeGreaterThan(0);
  });

  it("rejects traversal and absolute template paths", () => {
    expect(() => validateTemplatePath("../outside.txt")).toThrow(/parent traversal/);
    expect(() => validateTemplatePath("C:/outside.txt")).toThrow(/relative/);
    expect(validateTemplatePath("src/main.tsx")).toBe("src/main.tsx");
  });
});
