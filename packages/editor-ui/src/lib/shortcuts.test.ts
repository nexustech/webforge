import { describe, expect, it } from "vitest";
import { formatShortcut, isMac, parseShortcut, withKeys } from "./shortcuts.js";

// Moved from the renderer's `commands.test.ts` with the code (#1743).

describe("shortcuts as people read them", () => {
  it("formats shortcuts for each platform", () => {
    expect(formatShortcut("Mod+Shift+Z", false)).toBe("Ctrl+Shift+Z");
    expect(formatShortcut("Mod+Shift+Z", true)).toBe("⇧⌘Z");
    expect(formatShortcut("Alt+Mod+k", true)).toBe("⌥⌘K");
    expect(formatShortcut("Mod+Delete", false)).toBe("Ctrl+Delete");
    expect(formatShortcut("Mod+Backspace", true)).toBe("⌘⌫");
    expect(formatShortcut("Mod+Alt+ArrowUp", false)).toBe("Ctrl+Alt+↑");
    expect(formatShortcut("Mod+Alt+ArrowUp", true)).toBe("⌥⌘↑");
    // Plus and minus by name, as "+" joins the keys (#1457); a Mac joins none, so keeps the signs.
    expect(formatShortcut("Mod+-", false)).toBe("Ctrl+Minus");
    expect(formatShortcut("Mod+Plus", false)).toBe("Ctrl+Plus");
    expect(formatShortcut("Mod+Alt+Plus", false)).toBe("Ctrl+Alt+Plus");
    expect(formatShortcut("Mod+=", false)).toBe("Ctrl+=");
    expect(formatShortcut("Mod+-", true)).toBe("⌘−");
    expect(formatShortcut("Mod+Plus", true)).toBe("⌘+");
    // Modifiers alone, held while dragging (1.35): shown, never matched.
    expect(formatShortcut("Mod", false)).toBe("Ctrl");
    expect(formatShortcut("Mod+Shift", false)).toBe("Ctrl+Shift");
    expect(formatShortcut("Mod+Shift", true)).toBe("⇧⌘");
    expect(formatShortcut("Escape", false)).toBe("Esc");
    expect(formatShortcut("Enter", true)).toBe("↩");
    expect(formatShortcut("?", false)).toBe("?");
    expect(formatShortcut("Shift+Space", false)).toBe("Shift+Space");
    expect(formatShortcut("Shift+Space", true)).toBe("⇧Space");
  });

  it("writes Esc as a Mac does, for a dialog's X (#1743)", () => {
    expect(formatShortcut("Escape", true)).toBe("⎋");
    expect(formatShortcut("Escape", false)).toBe("Esc");
  });

  it("reads a shortcut's key and modifiers, the key by name where it can't be written", () => {
    expect(parseShortcut("Mod+Shift+Z")).toEqual({ key: "z", mod: true, shift: true, alt: false });
    expect(parseShortcut("Alt+Plus")).toEqual({ key: "+", mod: false, shift: false, alt: true });
    expect(parseShortcut("Shift+Space")).toEqual({
      key: " ",
      mod: false,
      shift: true,
      alt: false,
    });
    // Modifiers alone: no key.
    expect(parseShortcut("Mod+Shift")).toEqual({ key: "", mod: true, shift: true, alt: false });
  });

  it("writes a label with its keys, the one place that form is built (#1731)", () => {
    expect(withKeys("Close", "Escape", false)).toBe("Close (Esc)");
    expect(withKeys("Close", "Escape", true)).toBe("Close (⎋)");
    expect(withKeys("Undo", "Mod+z", true)).toBe("Undo (⌘Z)");
    expect(withKeys("Publish", undefined, false)).toBe("Publish");
  });

  it("knows macOS by its platform name", () => {
    expect(isMac("MacIntel")).toBe(true);
    expect(isMac("Win32")).toBe(false);
  });
});
