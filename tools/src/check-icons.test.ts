import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  catalogueKinds,
  type IconKind,
  type IconUse,
  iconProblems,
  iconRows,
  importedIcons,
  isCheckedFile,
  runCheck,
} from "./check-icons.js";

// `pnpm icons-check` (UI rules §9.3, #1753), on made-up tables: the repository's own is checked by
// the command, in `check:static` and CI, and once here.

const table = (...rows: string[]) =>
  [
    "## Strings",
    "| `not-this` | One | `a.tsx` |  |",
    "",
    "## Icons",
    "",
    "| Icon | Its one meaning | Where | The kind that has it too |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "## The site format",
    "| `nor-this` | One | `a.tsx` |  |",
  ].join("\n");

const EYE = "| `eye` | Shown | `Row.tsx`, `menu/area.tsx` |  |";
const EYE_USES: IconUse[] = [
  { icon: "eye", file: "apps/desktop/src/layers/Row.tsx" },
  { icon: "eye", file: "apps/desktop/src/menu/area.tsx" },
];
const KNOWN = new Set(["eye", "check", "image"]);

const problems = (rows: string[], uses: readonly IconUse[], kinds: readonly IconKind[] = []) =>
  iconProblems(iconRows(table(...rows)), uses, kinds, KNOWN);

describe("iconRows", () => {
  it("reads the Icons section's table, and no other's", () => {
    expect(
      iconRows(
        table(EYE, "| `check` | Done | Anywhere |  |", "| `image` | A picture | `a.tsx` | Image |"),
      ),
    ).toEqual([
      { icon: "eye", meaning: "Shown", files: ["Row.tsx", "menu/area.tsx"], kind: undefined },
      { icon: "check", meaning: "Done", files: undefined, kind: undefined },
      { icon: "image", meaning: "A picture", files: ["a.tsx"], kind: "Image" },
    ]);
  });

  it("refuses a page without the section", () => {
    expect(() => iconRows("## Strings\n")).toThrow('no "## Icons"');
  });
});

describe("importedIcons", () => {
  it("reads every import of icons by the name Lucide exports, types aside", () => {
    const source = [
      'import { EyeIcon, type LucideIcon, XIcon as Close } from "lucide-react";',
      "import {",
      "  CheckIcon,",
      '} from "lucide-react";',
      'import { SearchIcon } from "./icons.js";',
    ].join("\n");
    expect(importedIcons(source)).toEqual(["EyeIcon", "XIcon", "CheckIcon"]);
  });

  it("is asked of the app's own files, not their tests and stories", () => {
    expect(
      [
        "Row.tsx",
        "area.ts",
        "Row.test.tsx",
        "Row.stories.tsx",
        "row.test-helper.ts",
        "x.css",
      ].filter(isCheckedFile),
    ).toEqual(["Row.tsx", "area.ts"]);
  });
});

describe("iconProblems", () => {
  it("passes a table that says what is drawn, and where", () => {
    expect(problems([EYE], EYE_USES)).toEqual([]);
    const tick = [{ icon: "check", file: "any/where.tsx" }];
    expect(problems(["| `check` | Done | Anywhere |  |"], tick)).toEqual([]);
  });

  it("fails a file that draws an icon its row doesn't give it, saying what the icon means", () => {
    const found = problems([EYE], [...EYE_USES, { icon: "eye", file: "shell/TitleBar.tsx" }]);
    expect(found).toEqual([
      expect.stringContaining('shell/TitleBar.tsx draws it. It means "Shown"'),
    ]);
  });

  it("fails an icon drawn with no row", () => {
    expect(problems([], [{ icon: "eye", file: "Row.tsx" }])).toEqual([
      expect.stringContaining("it has no row"),
    ]);
  });

  it("fails a row that is out of date: a file that stopped drawing it, or nothing drawing it", () => {
    expect(problems([EYE], EYE_USES.slice(0, 1))).toEqual([
      expect.stringContaining("menu/area.tsx doesn't draw it now"),
    ]);
    expect(problems([EYE], [])).toEqual([expect.stringContaining("nothing draws it now")]);
  });

  it("fails a name that is two files, so neither can hide behind it", () => {
    const uses = [...EYE_USES, { icon: "eye", file: "apps/desktop/src/other/Row.tsx" }];
    expect(problems([EYE], uses)).toEqual([expect.stringContaining("name each by more")]);
  });

  it("fails an icon with two rows, no meaning, or a name Lucide doesn't have now", () => {
    expect(problems([EYE, EYE], EYE_USES)).toEqual([expect.stringContaining("two rows")]);
    expect(problems([EYE.replace("Shown", "")], EYE_USES)).toEqual([
      expect.stringContaining("says no meaning"),
    ]);
    expect(
      problems(["| `history` | Undo | `a.tsx` |  |"], [{ icon: "history", file: "a.tsx" }]),
    ).toEqual([expect.stringContaining("Lucide has no icon of that name now")]);
  });

  it("fails two kinds with one icon, and a kind with the editor's unless its row says so", () => {
    const picture = { icon: "image", label: "Image" };
    const media = [{ icon: "image", file: "a.tsx" }];
    expect(problems([], [], [picture, { icon: "image", label: "Gallery image" }])).toEqual([
      "image: both Image and Gallery image have it",
    ]);
    expect(problems(["| `image` | A picture | `a.tsx` |  |"], media, [picture])).toEqual([
      'image: Image has it, and in the editor it means "A picture"',
    ]);
    const shared = ["| `image` | A picture | `a.tsx` | Image |"];
    expect(problems(shared, media, [picture])).toEqual([]);
    expect(problems(shared, media)).toEqual(["image: its row says Image has it, which it doesn't"]);
  });
});

describe("catalogueKinds", () => {
  it("lists each component and its presets", () => {
    const button = {
      label: "Button",
      icon: "b",
      presets: [{ label: "Booking button", icon: "c" }],
    };
    expect(
      catalogueKinds(JSON.stringify({ components: { Button: button } })).map(({ label, icon }) => [
        label,
        icon,
      ]),
    ).toEqual([
      ["Button", "b"],
      ["Booking button", "c"],
    ]);
  });
});

describe("pnpm icons-check", () => {
  it("passes this repository, where old names are the icons they were renamed to", async () => {
    // HistoryIcon is drawn by Undo History's area, and the table calls it rotate-ccw-clock.
    expect(await runCheck(join(import.meta.dirname, "../.."))).toBe(0);
  }, 30_000);
});
