import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { describe, expect, it } from "vitest";
import { componentViewContents, editorWindows, hiddenWindows } from "./hidden-windows.js";

describe("hiddenWindows (#1561, 6.23)", () => {
  it("tells a window no one sees from any other", () => {
    const drawing = {};
    const editor = {};
    hiddenWindows.add(drawing);
    expect(hiddenWindows.is(drawing)).toBe(true);
    expect(hiddenWindows.is(editor)).toBe(false);
    expect(hiddenWindows.is(undefined)).toBe(false);
    // Each kind of mark is its own.
    expect(componentViewContents.is(drawing)).toBe(false);
  });
});

describe("editorWindows (6.23)", () => {
  it("leaves out Help's window and those no one sees, wherever they are in the list", () => {
    const [drawing, help, editor] = [{}, {}, {}] as BrowserWindow[];
    if (drawing === undefined || help === undefined || editor === undefined) throw new Error();
    hiddenWindows.add(drawing);
    const all = { getAllWindows: () => [drawing, help, editor] };
    expect(editorWindows(all, { is: (window) => window === help })).toEqual([editor]);
  });

  it("is the one place main lists every window", () => {
    const dir = import.meta.dirname;
    const lists = readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !/\.test(-helper)?\.ts$/.test(file))
      .filter((file) => /\.\s*getAllWindows\(/.test(readFileSync(join(dir, file), "utf8")));
    expect(lists).toEqual(["hidden-windows.ts"]);
  });
});
