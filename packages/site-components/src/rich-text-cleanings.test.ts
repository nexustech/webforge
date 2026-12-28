import type { FieldData } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";

// How much is cleaned as one letter is typed in a long list (#2942): cleaning is what takes the time,
// and all of a list is read again at each letter.

let cleanings = 0;
vi.mock("sanitize-html", async (original) => {
  const { default: sanitize } = await original<{ default: (...args: unknown[]) => string }>();
  const counted = (...args: unknown[]) => {
    cleanings += 1;
    return sanitize(...args);
  };
  return { default: Object.assign(counted, sanitize) };
});

const { drawnValues } = await import("./drawn-values.js");
const { filledDrawing } = await import("./own-drawing.js");
const { EDITOR_RENDER_CONTEXT } = await import("./render-context.js");

const TEAM = {
  place: "section",
  fields: {
    members: {
      kind: "list",
      label: "Members",
      itemLabel: "Member",
      fields: { bio: { kind: "richtext", label: "Bio" } },
      defaults: {},
    } satisfies FieldData,
  },
  defaults: {},
} as const;

describe("one letter typed in a list of 100 rich texts (#2942)", () => {
  it("cleans that text, and no other", () => {
    const html = Array.from(
      { length: 100 },
      (_, id) => `<div data-wf-field="members/m${id}/bio"></div>`,
    ).join("");
    // One drawing: which texts there are is all a component is told, so typing draws nothing again.
    const drawing = { html };
    const draw = (last: string) => {
      cleanings = 0;
      const members = Array.from({ length: 100 }, (_, id) => ({
        id: `m${id}`,
        bio: id === 99 ? `<p>${last}</p>` : `<p>Text ${id}</p>`,
      }));
      drawnValues(TEAM, { members });
      const context = { ...EDITOR_RENDER_CONTEXT, drawing: () => drawing };
      const shown = filledDrawing(TEAM, { id: "team", values: { members }, context });
      expect(shown).toMatchObject({ html: expect.stringContaining(`<p>${last}</p>`) });
      return cleanings;
    };

    expect(draw("Hell")).toBeGreaterThanOrEqual(200);
    // As it's kept, and as a page shows it.
    expect(draw("Hello")).toBe(2);
    expect(draw("Hello")).toBe(0);
  });
});
