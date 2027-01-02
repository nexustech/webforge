import { reason } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import { commandItemProps } from "./CommandLabel.js";
import type { Command } from "./commands.js";

const undo: Command = { id: "edit.undo", label: "Undo", run: () => undefined };
const off: Command = { ...undo, enabled: false, disabledReason: reason("editor.undo.none") };

describe("commandItemProps (#2251)", () => {
  it("gives an item that's on no reason", () => {
    expect(commandItemProps(undo)).toEqual({ unavailable: undefined });
  });

  it("gives an item that's off its reason", () => {
    expect(commandItemProps(off)).toEqual({ unavailable: reason("editor.undo.none") });
  });
});
