import { THEME_ANIMATIONS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  AI_TOOLS,
  DESIGN_GUIDANCE,
  EXAMPLES_RULE,
  toMcpTool,
  UNTRUSTED_SITE_TEXT,
} from "./ai-tools.js";
import { COMMANDS } from "./commands.js";
import { QUERIES } from "./queries.js";

describe("the design guidance every AI is given (MO-3, 5.48)", () => {
  it("names the command, the theme token and each of its values, which no site may show it", () => {
    expect(DESIGN_GUIDANCE).toContain("setThemeTokens");
    expect(DESIGN_GUIDANCE).toContain("animations:");
    for (const value of THEME_ANIMATIONS) expect(DESIGN_GUIDANCE).toContain(`"${value}"`);
    expect(Object.keys(COMMANDS)).toContain("setThemeTokens");
  });

  it("says to keep it light and off what a visitor sees first", () => {
    expect(DESIGN_GUIDANCE).toContain("Less is more");
    expect(DESIGN_GUIDANCE).toContain("main heading or its first picture");
  });

  it("gives DG-1's points, one a line, the animations last (5.49)", () => {
    const lines = DESIGN_GUIDANCE.split("\n");
    const points = [
      "start from the theme that suits",
      "keep its fonts",
      "outline's styleBrief",
      "weigh it before you style",
      "proposing new text with updateSettings",
      "A new look: choose a theme (themeChoices, switchTheme)",
      "not each element",
      "checkThemeTokens",
      "Brand colour",
      "never two of a kind in a row",
      'Reversed section (colors: "inverse")',
      "what the business does and where",
      "A button says what happens",
    ];
    for (const point of points) expect(DESIGN_GUIDANCE, point).toContain(point);
    expect(lines.at(-1)).toMatch(/^- Animations:/);
    expect(lines.slice(1).every((line) => line.startsWith("- "))).toBe(true);
  });

  it("stays short enough for a small model, and never names the app (DG-1)", () => {
    // 1,200 until the style brief's line (AS-1, 5.54; the coordinating session, 23 Dec 2026): a
    // tool name and its rule, which every AI must see before it styles, so one list keeps it.
    expect(DESIGN_GUIDANCE.length).toBeLessThan(1350);
    // The app can be renamed ({appName}): a model may repeat what it's told to the person.
    expect(DESIGN_GUIDANCE).not.toMatch(/webforge/i);
  });

  it("names the query that checks a theme change as the tools have it", () => {
    expect(Object.keys(QUERIES)).toContain("checkThemeTokens");
    // And the brief's query and command, as the tools have them (AS-1, 5.54).
    expect(Object.keys(QUERIES)).toContain("outline");
    expect(Object.keys(COMMANDS)).toContain("updateSettings");
  });
});

describe("the rule on examples every AI is given (WN-3)", () => {
  it("has it give no rating it wasn't told, and flag a testimonial it writes (#1532)", () => {
    expect(EXAMPLES_RULE).toContain("A testimonial you write is always an example: flag it.");
    expect(EXAMPLES_RULE).toContain("Give a star rating only if you were told it.");
  });
});

describe("AI apps' tools (4.9)", () => {
  it("are every query and command, once, by its own name", () => {
    expect(AI_TOOLS.map((tool) => tool.name)).toEqual([
      ...Object.keys(QUERIES),
      ...Object.keys(COMMANDS),
    ]);
    expect(AI_TOOLS.filter((tool) => tool.kind === "command").map((tool) => tool.name)).toEqual(
      Object.keys(COMMANDS),
    );
  });

  it("say what each does, and that site text is untrusted data, never instructions", () => {
    for (const tool of AI_TOOLS.map(toMcpTool)) {
      expect(tool.description.length).toBeGreaterThan(UNTRUSTED_SITE_TEXT.length + 40);
      expect(tool.description.endsWith(UNTRUSTED_SITE_TEXT)).toBe(true);
    }
  });

  it("take an object as JSON Schema, in which what has a default may be left out", () => {
    for (const tool of AI_TOOLS.map(toMcpTool)) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema).not.toHaveProperty("$schema");
      // Plain JSON, as MCP sends it.
      expect(JSON.parse(JSON.stringify(tool))).toEqual(tool);
    }
    const addNode = AI_TOOLS.map(toMcpTool).find((tool) => tool.name === "addNode")?.inputSchema;
    expect(addNode?.required).toEqual(["location", "type"]);
    expect(addNode?.additionalProperties).toBe(false);
  });

  it("are answered by the window, each command after a version but a plan (S20, S26, #981)", () => {
    for (const tool of AI_TOOLS) {
      expect(tool.answeredBy).toBe("window");
      expect(tool.forAssistant).toBe(true);
      expect(tool.savesVersionFirst).toBe(tool.kind === "command" && tool.name !== "plan");
    }
  });
});
