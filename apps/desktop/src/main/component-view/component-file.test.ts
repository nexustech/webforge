import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { componentFileDialogOptions, readComponentFile } from "./component-file.js";

const tempDir = tempDirFactory("webforge-component-file-");

/** A file called `name` holding `content`, read as the one the person chose. */
function reading(name: string, content: string | Uint8Array) {
  const path = join(tempDir(), name);
  writeFileSync(path, content);
  return readComponentFile(path);
}

describe("readComponentFile (C7, #2165)", () => {
  it("gives a file's name and text, never where it is, without a byte-order mark", async () => {
    expect(await reading("card.tsx", "\uFEFFexport default 1; // é")).toEqual({
      status: "chosen",
      name: "card.tsx",
      source: "export default 1; // é",
    });
    expect(await reading("card.tsx.TXT", "x")).toMatchObject({ status: "chosen" });
  });

  it("takes the longest source there may be, whatever its characters take, and no longer", async () => {
    // Three bytes each: the most a character of a string takes.
    expect(await reading("long.tsx", `\uFEFF${"€".repeat(COMPONENT_SOURCE_MAX)}`)).toMatchObject({
      status: "chosen",
    });
    for (const text of [
      "x".repeat(COMPONENT_SOURCE_MAX + 1),
      "x".repeat(3 * COMPONENT_SOURCE_MAX + 4),
    ]) {
      expect(await reading("long.tsx", text)).toEqual({
        status: "refused",
        reason: "too-large",
        name: "long.tsx",
      });
    }
  });

  it("refuses what can't be one, saying why", async () => {
    for (const [name, content, reason] of [
      ["card.jsx", "x", "kind"],
      ["card", "x", "kind"],
      ["card.tsx", new Uint8Array([0x78, 0xff, 0xfe]), "not-text"],
      ["card.txt", "a\0b", "not-text"],
      ["card.tsx", "", "empty"],
      ["card.tsx", "\uFEFF \n", "empty"],
    ] as const) {
      expect(await reading(name, content)).toEqual({ status: "refused", reason, name });
    }
    const folder = join(tempDir(), "folder.tsx");
    mkdirSync(folder);
    expect(await readComponentFile(folder)).toMatchObject({ reason: "kind" });
    expect(await readComponentFile(join(tempDir(), "gone.tsx"))).toEqual({
      status: "refused",
      reason: "unreadable",
      name: "gone.tsx",
    });
  });

  it("asks the system for one .tsx or .txt file", () => {
    expect(componentFileDialogOptions()).toMatchObject({
      properties: ["openFile"],
      filters: [{ extensions: ["tsx", "txt"] }],
    });
  });
});
