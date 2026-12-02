import { t } from "@webforge/i18n";

// Keyboard shortcuts as people read them (F-ED-27): `⌘⇧Z` on macOS, `Ctrl+Shift+Z` elsewhere. In
// editor-ui, not the renderer, so a shared control can show its own shortcut the way the menus and
// the command box do: a dialog's X says "Close (⎋)" on a Mac (#1743). The command registry, which
// matches presses and builds the menus' accelerators, stays in the renderer and reads these.

/** True on macOS, where `Mod` means Cmd. */
export function isMac(platform: string = navigator.platform): boolean {
  return /^mac/i.test(platform);
}

/** A shortcut's key and modifiers, as `parseShortcut` reads them from `Mod+Shift+Z`. */
export type ParsedShortcut = {
  readonly key: string;
  readonly mod: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
};

/** The modifiers a shortcut names; one made of them alone (`Mod+Shift`) is held while dragging. */
const MODIFIERS: ReadonlySet<string> = new Set(["mod", "shift", "alt"]);

/** The key and the modifiers of `shortcut`, written as the command registry writes it: `Mod+Shift+Z`. */
export function parseShortcut(shortcut: string): ParsedShortcut {
  const parts = shortcut.split("+");
  const last = parts.at(-1)?.toLowerCase() ?? "";
  const name = MODIFIERS.has(last) ? "" : (parts.pop() ?? "");
  // `+` can't be written after a `+`, nor a space read.
  const key = (name === "Plus" ? "+" : name === "Space" ? " " : name).toLowerCase();
  const modifiers = new Set(parts.map((part) => part.toLowerCase()));
  return {
    key,
    mod: modifiers.has("mod"),
    shift: modifiers.has("shift"),
    alt: modifiers.has("alt"),
  };
}

/** Keys as a Mac shows them. */
const MAC_KEYS: Readonly<Record<string, string>> = {
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  backspace: "⌫",
  delete: "⌦",
  enter: "↩",
  escape: "⎋",
  "-": "−",
};

/**
 * Keys as Windows shows them, the names translated. Plus and minus by name, as "+" joins the keys:
 * Ctrl+Plus, not "Ctrl++" (#1457).
 */
const OTHER_KEYS: Readonly<Record<string, () => string>> = {
  arrowup: () => "↑",
  arrowdown: () => "↓",
  arrowleft: () => "←",
  arrowright: () => "→",
  backspace: () => t("keys.backspace"),
  delete: () => t("keys.delete"),
  enter: () => t("keys.enter"),
  escape: () => t("keys.escape"),
  " ": () => t("keys.space"),
  "+": () => t("keys.plus"),
  "-": () => t("keys.minus"),
};

/** A shortcut as people read it: `⌘⇧Z` on macOS, `Ctrl+Shift+Z` elsewhere. */
export function formatShortcut(shortcut: string, mac = isMac()): string {
  const { key, mod, shift, alt } = parseShortcut(shortcut);
  const plain = key.length <= 1 ? key.toUpperCase() : key[0]?.toUpperCase() + key.slice(1);
  if (mac) {
    const name = key === " " ? t("keys.space") : (MAC_KEYS[key] ?? plain);
    return `${alt ? "⌥" : ""}${shift ? "⇧" : ""}${mod ? "⌘" : ""}${name}`;
  }
  const name = OTHER_KEYS[key]?.() ?? plain;
  return [mod && t("keys.ctrl"), alt && t("keys.alt"), shift && t("keys.shift"), name]
    .filter(Boolean)
    .join("+");
}

/**
 * `label` with `shortcut` as people read it, as a tooltip or a command's name shows it: "Close
 * (Esc)", "Undo (⌘Z)". Just `label` without one. The one place this form is built (#1731).
 */
export function withKeys(label: string, shortcut: string | undefined, mac = isMac()): string {
  return shortcut === undefined ? label : `${label} (${formatShortcut(shortcut, mac)})`;
}
