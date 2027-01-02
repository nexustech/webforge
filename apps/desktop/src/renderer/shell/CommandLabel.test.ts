import { reason } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import { commandItemProps } from "./CommandLabel.js";
import type { Command } from "./commands.js";

const undo: Command = { id: "edit.undo", label: "Undo", run: () => undefined };
const off: Command = { ...undo, enabled: false, disabledReason: reason("editor.undo.none") };

describe("commandItemProps (#2251)", () => {
  it("gives an item that's on no reason", () => {
    expect(commandItemProps(undo)).toEqual({ unavailable: undefined, reasonShown: true });
  });

  it("gives an item that's off its reason, shown in its row or under another of its run", () => {
    const why = reason("editor.undo.none");
    expect(commandItemProps(off)).toEqual({ unavailable: why, reasonShown: true });
    expect(commandItemProps(off, false)).toEqual({ unavailable: why, reasonShown: false });
  });
});
