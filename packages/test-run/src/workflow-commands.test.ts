import { workflowCommand } from "@webforge/test-run/workflow-commands";
import { describe, expect, it } from "vitest";

describe("workflowCommand", () => {
  it("escapes its title and its message, so neither can end it or start another", () => {
    expect(workflowCommand("error", "a: b, c%", "100%\r\n::add-mask::x")).toBe(
      "::error title=a%3A b%2C c%25::100%25%0D%0A::add-mask::x",
    );
  });
});
