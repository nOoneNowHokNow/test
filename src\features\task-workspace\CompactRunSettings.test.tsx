import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CompactRunSettings } from "./CompactRunSettings";

describe("CompactRunSettings", () => {
  it("does not display full model pipeline details in primary controls", () => {
    const html = renderToStaticMarkup(
      <CompactRunSettings
        accessProfileId="approve_for_me"
        mode="default"
        onAccessProfileChange={() => undefined}
        onModeChange={() => undefined}
      />,
    );

    expect(html).toContain("Run mode");
    expect(html).toContain("Permissions");
    expect(html).not.toContain("requirement_reasoner");
    expect(html).not.toContain("qwen2.5-coder:7b");
    expect(html).not.toContain("router → planner");
  });
});
