import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import {
  checkEmptyStateFolders,
  checkLetThrough,
  EMPTY_STATES_LET_THROUGH,
  findEmptyStates,
  formatEmptyStateViolations,
  formatLetThrough,
} from "./empty-states.js";
import { folderMaker, HAND_WRITTEN } from "./folders.test-helper.js";

describe("empty states written by hand (#1741)", () => {
  it("reports muted text holding only a message of what's missing, in a <p> or a <li>", () => {
    const source = [
      "export const A = () => (",
      "  <div>",
      '    <p className="m-0 text-xs text-muted-foreground">{t("aiApps.none")}</p>',
      '    <ul><li className="text-muted-foreground">{t("blog.noPosts")}</li></ul>',
      "  </div>",
      ");",
    ].join("\n");
    expect(findEmptyStates(source, "a/A.tsx")).toEqual([
      { file: "a/A.tsx", line: 3, key: "aiApps.none" },
      { file: "a/A.tsx", line: 4, key: "blog.noPosts" },
    ]);
  });

  it("reports one shown by either branch of a ?:", () => {
    const source = [
      "export const A = ({ query }) => (",
      '  <p className="text-muted-foreground">',
      '    {query === "" ? t("editPanel.noFields") : t("editPanel.noMatches")}',
      "  </p>",
      ");",
    ].join("\n");
    expect(findEmptyStates(source, "a/A.tsx").map((each) => each.key)).toEqual([
      "editPanel.noFields",
    ]);
  });

  it("passes EmptyState, an error message and muted text that says something else", () => {
    const source = [
      "export const A = () => (",
      "  <div>",
      '    <EmptyState>{t("aiApps.none")}</EmptyState>',
      '    <p className="text-destructive">{t("form.error.empty")}</p>',
      '    <p className="text-muted-foreground">{t("aiApps.about")}</p>',
      '    <p className="text-muted-foreground">{t("aiApps.none")} {t("aiApps.about")}</p>',
      "  </div>",
      ");",
    ].join("\n");
    expect(findEmptyStates(source, "a/A.tsx")).toEqual([]);
  });

  it("lets one through with its reason, from a comment on the line above it", () => {
    const source = [
      "export const A = () => (",
      "  <ul>",
      "    {/* empty state: a row in the tree, not a panel */}",
      '    <li className="text-muted-foreground">{t("blog.noPosts")}</li>',
      "  </ul>",
      ");",
    ].join("\n");
    expect(findEmptyStates(source, "a/A.tsx")).toEqual([
      { file: "a/A.tsx", line: 4, key: "blog.noPosts", escaped: "a row in the tree, not a panel" },
    ]);
  });

  it("lets none through from a comment further up, which belongs to a neighbour", () => {
    const source = [
      "export const A = () => (",
      "  <ul>",
      "    {/* empty state: a row in the tree, not a panel */}",
      '    <li className="text-muted-foreground">{t("blog.noPosts")}</li>',
      '    <li className="text-muted-foreground">{t("pages.none")}</li>',
      "  </ul>",
      ");",
    ].join("\n");
    expect(findEmptyStates(source, "a/A.tsx")).toEqual([
      { file: "a/A.tsx", line: 4, key: "blog.noPosts", escaped: "a row in the tree, not a panel" },
      { file: "a/A.tsx", line: 5, key: "pages.none" },
    ]);
  });

  describe("in folders", () => {
    const folderOf = folderMaker(tempDirFactory("ui-strings-"));

    it("reads every component source under a folder, its tests and stories left out", () => {
      const folder = folderOf({
        "site/A.tsx": HAND_WRITTEN,
        "site/A.test.tsx": HAND_WRITTEN,
        "site/A.stories.tsx": HAND_WRITTEN,
      });
      expect(checkEmptyStateFolders([folder], folder)).toEqual([
        { file: "site/A.tsx", line: 1, key: "pages.none" },
      ]);
    });
  });

  describe("the ones let through, pinned (#2427)", () => {
    const pinned = [
      { file: "a/A.tsx", key: "pages.none" },
      { file: "a/C.tsx", key: "blog.noPosts" },
      { file: "b/D.tsx", key: "aiApps.none" },
    ];
    const found = [
      { file: "a/A.tsx", line: 3, key: "pages.none", escaped: "a row, not a panel" },
      { file: "a/B.tsx", line: 7, key: "media.none", escaped: "a hint" },
      { file: "a/E.tsx", line: 2, key: "pages.empty" },
    ];

    it("names a new one let through and a pinned one gone, in the folders checked only", () => {
      expect(checkLetThrough(found, ["a"], pinned)).toEqual({
        added: [found[1]],
        gone: [{ file: "a/C.tsx", key: "blog.noPosts" }],
      });
      expect(checkLetThrough(found.slice(0, 1), ["a/"], pinned.slice(0, 1))).toEqual({
        added: [],
        gone: [],
      });
    });

    it("pins the seven the editor lets through, in the folders pnpm ui-strings checks", () => {
      expect(EMPTY_STATES_LET_THROUGH).toHaveLength(7);
      for (const { file } of EMPTY_STATES_LET_THROUGH) {
        expect(file).toMatch(/^(apps\/desktop\/src\/renderer|packages\/editor-ui\/src)\//);
      }
    });

    it("says what changed, and to update the list in the same PR with a reason", () => {
      const message = formatLetThrough(checkLetThrough(found, ["a"], pinned));
      expect(message).toContain(
        "Update EMPTY_STATES_LET_THROUGH in tools/src/ui-strings/empty-states.ts in the same PR, and say why in its description",
      );
      expect(message).toContain("  added: a/B.tsx:7  media.none: a hint");
      expect(message).toContain("  gone: a/C.tsx  blog.noPosts");
    });
  });

  it("formats one line per empty state", () => {
    const message = formatEmptyStateViolations([{ file: "a/A.tsx", line: 3, key: "aiApps.none" }]);
    expect(message).toContain("Found 1 empty state(s) written by hand. Use EmptyState");
    expect(message).toContain("a/A.tsx:3  aiApps.none");
  });
});
