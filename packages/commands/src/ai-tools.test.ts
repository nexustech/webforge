import { THEME_ANIMATIONS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  AI_APP_INSTRUCTIONS,
  AI_TOOLS,
  DESIGN_GUIDANCE,
  EXAMPLES_RULE,
  SITE_VOICE_GUIDANCE,
  toMcpTool,
  UNTRUSTED_SITE_TEXT,
  VOICE_GUIDANCE,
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
  it("has it give no rating it wasn't told, and flag a testimonial or quote it writes (#1532, #1533)", () => {
    expect(EXAMPLES_RULE).toContain(
      "A testimonial, or words you say somebody said, are always an example: flag them.",
    );
    expect(EXAMPLES_RULE).toContain("Give a star rating only if you were told it.");
  });

  it("counts a price in words as one it may have made up (#3117)", () => {
    expect(EXAMPLES_RULE).toContain("a price in figures or in words");
  });
});

describe("how an AI is told the site's words should sound (NV-2, #3110)", () => {
  it("gives each point, one a line, the tone the person asks for first", () => {
    const [heading, ...lines] = VOICE_GUIDANCE.split("\n");
    // The site's words, so an assistant's own replies aren't held to it.
    expect(heading).toBe("Words for the site:");
    const points = [
      "the tone the person asks for",
      "plain, everyday words",
      "what the business does, sells or is known for before any praise",
      "No stock phrases",
      'No "not just X, but Y", and few dashes',
      "Never make up a detail just to sound specific",
    ];
    expect(lines).toHaveLength(points.length);
    for (const [index, point] of points.entries()) {
      expect(lines[index]).toMatch(/^- /);
      expect(lines[index]).toContain(point);
    }
  });

  it("stays short enough for a draft's prompt, and never names the app", () => {
    // Room to reword a line, not to add two: the shortest draft's own task is about 500.
    expect(VOICE_GUIDANCE.length).toBeLessThan(600);
    expect(SITE_VOICE_GUIDANCE).not.toMatch(/webforge/i);
  });

  it("adds the site's language for an AI that works on the whole site, from outline", () => {
    expect(SITE_VOICE_GUIDANCE.startsWith(`${VOICE_GUIDANCE}\n- `)).toBe(true);
    expect(SITE_VOICE_GUIDANCE).toContain("the site's language, which outline gives");
    expect(QUERIES.outline.description).toContain("language");
  });

  it("keeps a site's own tone, and a customer's or the person's own words", () => {
    // Never in a draft's text: a rewrite is given the words to change.
    for (const line of [
      "- On a site that already has its own words, match how they sound (or its style brief)",
      "- Keep a customer's quote, and wording the person gives you to use, as it is.",
    ]) {
      expect(SITE_VOICE_GUIDANCE).toContain(line);
      expect(VOICE_GUIDANCE).not.toContain(line);
    }
  });

  it("asks once about the language, only while the site is in English with the template's words (#3150)", () => {
    expect(SITE_VOICE_GUIDANCE).toContain(
      "Only while the site's language is English (en or en-GB, say), its pages still hold the " +
        "template's words, and the person writes to you in another language: ask once which they " +
        "want, or use theirs if you can't ask. If it isn't the site's, set it",
    );
    expect(SITE_VOICE_GUIDANCE).toContain("Don't ask about it on a site with its own words");
    // As the command takes it: a tag, never the language's name.
    const example = /updateSettings \(\{ general: \{ language: "(\w+)" \} \}\)/.exec(
      SITE_VOICE_GUIDANCE,
    );
    expect(example?.[1]).toBe("fr");
    expect(
      COMMANDS.updateSettings.input.safeParse({ general: { language: example?.[1] } }).success,
    ).toBe(true);
  });

  it("comes after the rule for facts and before the design, for an AI app", () => {
    const order = [EXAMPLES_RULE, SITE_VOICE_GUIDANCE, DESIGN_GUIDANCE];
    expect(AI_APP_INSTRUCTIONS).toBe(order.join("\n"));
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
