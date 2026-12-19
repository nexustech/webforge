import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { isCatalogueFile } from "./catalogue.js";
import { isClassCheckedFile } from "./class-rules.js";
import { folderMaker, HAND_WRITTEN } from "./folders.test-helper.js";
import { isCheckedFile } from "./hard-coded.js";
import { foldersWithNothingToCheck } from "./nothing-to-check.js";
import { isTitleCheckedFile } from "./titles.js";

describe("folders with nothing to check (#2427)", () => {
  const folderOf = folderMaker(tempDirFactory("ui-strings-"));

  it("names a folder with no file its option's pass reads, by each option's own files", () => {
    const options = (folder: string) => [
      { option: "--catalogue", folders: [folder], keep: isCatalogueFile },
      { option: "--no-title", folders: [folder], keep: isTitleCheckedFile },
      { option: "--class-rules", folders: [folder], keep: isClassCheckedFile },
      { option: "--empty-states", folders: [folder], keep: isCheckedFile },
    ];
    const declarations = folderOf({ "a.d.ts": "export declare const a: number;" });
    expect(foldersWithNothingToCheck(options(declarations))).toEqual([
      `--no-title ${declarations}`,
      `--class-rules ${declarations}`,
      `--empty-states ${declarations}`,
    ]);
    const components = folderOf({ "site/A.tsx": "export const A = () => null;" });
    expect(foldersWithNothingToCheck(options(components))).toEqual([`--catalogue ${components}`]);
    const testsOnly = folderOf({ "a.test.ts": "", "A.test.tsx": HAND_WRITTEN });
    expect(foldersWithNothingToCheck(options(testsOnly))).toHaveLength(4);
  });
});
