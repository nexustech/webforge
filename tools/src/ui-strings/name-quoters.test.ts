import { describe, expect, it } from "vitest";
import {
  findNameQuoters,
  formatNameQuoters,
  isNameQuotingChecked,
  NAME_QUOTERS,
} from "./name-quoters.js";

// The whole repository is checked by `pnpm ui-strings` (checkNameQuoters), once a run and with
// no worker's timeout; here the rule itself, on files made up for it (#2151).
describe("names quoted before t() (#1941)", () => {
  const allowed = { "apps/desktop/src/renderer/editor/labels.ts": "quotedName: {item} (D2)" };
  const quotes = `export const label = (title: string) => t("x", { item: \`“\${title}”\` });`;

  it("fails a file that quotes a name before t() without a reason, by its line", () => {
    const found = findNameQuoters(
      [
        { path: "apps/desktop/src/renderer/editor/labels.ts", text: quotes },
        { path: "packages/commands/src/rename.ts", text: `const a = 1;\n${quotes}` },
        {
          path: "apps/desktop/src/renderer/pages/delete.ts",
          text: 'run(t("history.namedItem", { name }))',
        },
      ],
      allowed,
    );
    expect(found).toEqual([
      { kind: "unlisted", file: "apps/desktop/src/renderer/pages/delete.ts", line: 1 },
      { kind: "unlisted", file: "packages/commands/src/rename.ts", line: 2 },
    ]);
    expect(formatNameQuoters(found)).toContain(
      "  packages/commands/src/rename.ts:2  quotes a name before t()",
    );
  });

  it("fails an entry whose file no longer quotes one, saying to delete it", () => {
    const found = findNameQuoters(
      [{ path: "apps/desktop/src/renderer/editor/labels.ts", text: "const plain = 1;" }],
      allowed,
    );
    expect(found).toEqual([{ kind: "stale", file: "apps/desktop/src/renderer/editor/labels.ts" }]);
    expect(formatNameQuoters(found)).toContain(
      '"apps/desktop/src/renderer/editor/labels.ts" no longer quotes a name before t(): delete its entry',
    );
  });

  it("reads the app's and the packages' source only: no tests, stories or catalogue", () => {
    const elsewhere = [
      "apps/desktop/src/renderer/editor/labels.test.ts",
      "packages/editor-ui/src/Dialog.stories.tsx",
      "packages/i18n/src/en/history.ts",
      "tools/src/check-ui-strings.ts",
      "e2e/app/rename.spec.ts",
      "apps/desktop/src/renderer/editor/notes.md",
    ];
    expect(elsewhere.filter(isNameQuotingChecked)).toEqual([]);
    expect(
      findNameQuoters(
        elsewhere.map((path) => ({ path, text: quotes })),
        {},
      ),
    ).toEqual([]);
    expect(isNameQuotingChecked("apps/desktop/src/main/new-site.ts")).toBe(true);
    expect(isNameQuotingChecked("packages/commands/src/plan-command.ts")).toBe(true);
    expect(isNameQuotingChecked("packages/editor-ui/src/Row.tsx")).toBe(true);
  });

  it("lists the files the app has, each with its reason", () => {
    expect(Object.keys(NAME_QUOTERS).toSorted()).toEqual([
      "apps/desktop/src/renderer/clipboard/element-clipboard.ts",
      "apps/desktop/src/renderer/component-import/ComponentImportDialog.tsx",
      "apps/desktop/src/renderer/media/MediaPanel.tsx",
      "apps/desktop/src/renderer/media/import-media.ts",
      "packages/commands/src/plan-command.ts",
      "packages/site-components/src/component-label.ts",
    ]);
    expect(Object.values(NAME_QUOTERS).every((why) => why.trim() !== "")).toBe(true);
  });
});
