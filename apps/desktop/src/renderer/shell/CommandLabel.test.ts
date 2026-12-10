import { reason } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import { commandItemProps } from "./CommandLabel.js";
import type { Command } from "./commands.js";

const undo: Command = { id: "edit.undo", label: "Undo", run: () => undefined };
const off: Command = { ...undo, enabled: false, disabledReason: reason("editor.undo.none") };
const full = (command: Command): Command => ({ ...command, fullLabel: "Undo Edited Heading text" });

describe("commandItemProps (#2251)", () => {
  it("gives an item that's on no reason, and a full label's row room to grow", () => {
    expect(commandItemProps(undo)).toEqual({ unavailable: undefined, reasonShown: true });
    expect(commandItemProps(full(undo))).toEqual({
      unavailable: undefined,
      reasonShown: true,
      className: "h-auto min-h-7 py-0.5",
    });
  });

  it("gives an item that's off its reason; a full label grows only where no reason line does", () => {
    const why = reason("editor.undo.none");
    // Its reason line grows the row already.
    expect(commandItemProps(full(off))).toEqual({ unavailable: why, reasonShown: true });
    // Its reason shown under another of its run: the full label still needs the room.
    expect(commandItemProps(full(off), false)).toEqual({
      unavailable: why,
      reasonShown: false,
      className: "h-auto min-h-7 py-0.5",
    });
    expect(commandItemProps(off, false)).toEqual({ unavailable: why, reasonShown: false });
  });
});
