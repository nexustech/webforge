import { join } from "node:path";
import { english } from "@webforge/i18n/components";
import { describe, expect, it } from "vitest";
import {
  checkCatalogueNames,
  failsNames,
  findUnquotedNames,
  formatUnquotedNames,
  hasUnquotedName,
  QUOTED_NAMES,
} from "./unquoted-names.js";

describe("names in running text, in T7's quotes (#1941)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../../packages/i18n/src/en");

  it("takes a name with a word beside it for running text, and one with only marks for a label", () => {
    for (const text of [
      "Remove {name}…",
      "{name} is connected.",
      "{name}'s key wasn't used",
      "Edited the design of {name}",
      "Renamed “{name}” to {newName}",
      "Goes to {page}, a draft",
      "Saved as {file} in {folder}.",
    ]) {
      expect(hasUnquotedName(text), text).toBe(true);
    }
    for (const text of [
      "{name}",
      "{name}, {kind}",
      "{name} ({url})",
      "{name} ({width} × {height})",
      "Help: {title}",
      "{page} › {section}",
      "{site} - {appName}",
      "Remove “{name}”…",
      "Renamed “{name}” to “{newName}”",
      // Not a name's placeholder: {item} comes quoted, or is a kind word; {app} is the AI app.
      "Deleted {item}",
      "Undo All of {app}'s Changes",
    ]) {
      expect(hasUnquotedName(text), text).toBe(false);
    }
  });

  it("takes the app's own names on its list for names, quoted unless one is the whole label (#1797)", () => {
    expect(QUOTED_NAMES).toContain("Let AI apps connect");
    // Each is still a label in the catalogue: a renamed setting fails here, not unchecked.
    expect(QUOTED_NAMES.filter((name) => !Object.values(english).includes(name))).toEqual([]);
    for (const text of [
      "Turn on Let AI apps connect first.",
      "Turn “Let AI apps connect” off, then turn Let AI apps connect on.",
      "Fill in 'Key passphrase'.",
    ]) {
      expect(hasUnquotedName(text), text).toBe(true);
    }
    for (const text of [
      "Let AI apps connect",
      "AI apps can't connect: turn on “Let AI apps connect” first.",
      "This key needs its passphrase. Fill in “Key passphrase”.",
    ]) {
      expect(hasUnquotedName(text), text).toBe(false);
    }
  });

  it("fails a name in running text with no quotes, so the check can fail", () => {
    const source = [
      "export const sites = {",
      '  "site.start.remove": "Remove {name} from the list",',
      '  "site.start.pin": "Pin “{name}”",',
      '  "site.row": "{name} ({folder})",',
      '  "siteText.postsTagged": "Posts tagged {name}",',
      "} as const;",
    ].join("\n");
    const found = findUnquotedNames(source, "en/site.ts");
    expect(found.map(({ where, escaped }) => [where, escaped])).toEqual([
      ["site.start.remove", undefined],
    ]);
    expect(found.every(failsNames)).toBe(true);
  });

  it("lets a name through with its reason, from the comments just above", () => {
    const source = [
      "export const aiApps = {",
      "  // While the dialog shows a new app's key.",
      "  // names: the AI app doing it (T7)",
      '  "aiApps.shown.connected": "{name} is connected.",',
      '  "aiApps.shown.used": "{name} has used its key.",',
      "} as const;",
    ].join("\n");
    const found = findUnquotedNames(source, "en/aiApps.ts");
    expect(found.map(({ where, escaped }) => [where, escaped])).toEqual([
      ["aiApps.shown.connected", "the AI app doing it (T7)"],
      ["aiApps.shown.used", undefined],
    ]);
    expect(found.filter(failsNames).map(({ where }) => where)).toEqual(["aiApps.shown.used"]);
  });

  it("fails an escape over a message with no unquoted name left, once for its texts", () => {
    const source = [
      "export const theme = {",
      "  // names: a colour's role, the app's own word (Accent)",
      '  "theme.changed": one ? "“{name}” changed on 1 page" : "“{name}” changed on {count} pages",',
      "  // names: a colour's role, the app's own word (Accent)",
      '  "theme.history": one ? "{name} colour changed" : "“{name}” changed",',
      "} as const;",
    ].join("\n");
    const found = findUnquotedNames(source, "en/theme.ts");
    expect(found.map(({ where, unneeded }) => [where, unneeded])).toEqual([
      ["theme.changed", true],
      ["theme.history", undefined],
    ]);
    expect(found.filter(failsNames).map(({ where }) => where)).toEqual(["theme.changed"]);
    expect(formatUnquotedNames(found.filter(failsNames))).toContain(
      "(no unquoted name: remove its // names: comment)",
    );
  });

  it("finds none left without a reason in the app's catalogue", () => {
    expect(checkCatalogueNames(CATALOGUE, CATALOGUE).filter(failsNames)).toEqual([]);
  });

  it("formats one line per message, saying how to write it", () => {
    const message = formatUnquotedNames([
      { file: "en/site.ts", line: 3, where: "site.start.pin", text: "Pin {name}" },
    ]);
    expect(message).toContain('en/site.ts:3  site.start.pin: "Pin {name}"');
    expect(message).toContain("Write “{name}”");
  });
});
