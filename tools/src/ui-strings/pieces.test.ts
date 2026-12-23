import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPiecesFolders, failsPieces, findPieces, formatPieces } from "./pieces.js";

/** Each piece `source` holds, as `line kind`. */
const piecesIn = (source: string, file = "a.tsx") =>
  findPieces(source, file).map(({ line, kind }) => `${line} ${kind}`);

describe("sentences built from pieces in code (#1754)", () => {
  it("fails the sentences the editor built from pieces before #1754", () => {
    // As find-actions.ts, SearchResultCard.tsx, ConversationView.tsx, StudioText.tsx, the
    // template cards and AiAppsStatus.tsx had them.
    const source = [
      'const label = t("findReplace.history.replacedOne", { find }) + design;',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      'const hint = `${t("pageSettings.preview.inherited")} ${t("pageSettings.preview.hint")}`;',
      'const you = <span className="sr-only">{t("assistant.you")}: </span>;',
      'const link = <p>{t("theme.studio.linkBefore")} <a>x</a> {t("theme.studio.linkAfter")}</p>;',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      'const facts = `${t("template.category.food")} · ${plural("newSite.pages", 5)}`;',
      'const names = t("aiApps.indicator", { names: connected.join(", ") });',
      'const either = keys.join(" or ");',
    ].join("\n");

    expect(piecesIn(source)).toEqual([
      "1 plus",
      "2 template",
      "3 jsx",
      "4 jsx",
      "5 template",
      "6 join",
      "7 join",
    ]);
    expect(findPieces(source, "a.tsx").every(failsPieces)).toBe(true);
  });

  it("fails a refusal or a disabled control's reason joined to other text, as t's (#2033)", () => {
    const source = [
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      'notify(`${refusal("bulk.full")} ${detail}`);',
      'const zip = refusal("site.zip.ownFile") + " " + name;',
      'const count = <p>{pluralRefusal("assistant.review.refused", n)}: {name}</p>;',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      'const why = `${reason("editor.undo.none")}.`;',
      'const held = pluralReason("form.held.tooLong", 40, { label }) + suffix;',
      'const alone = <p>{refusal("layers.dropNotAllowed", { item })}</p>;',
    ].join("\n");

    expect(piecesIn(source)).toEqual(["1 template", "2 plus", "3 jsx", "4 template", "5 plus"]);
  });

  it("passes the lookalikes: a message alone, beside an element, and joins that aren't lists", () => {
    const source = [
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      'const alone = `${t("ui.close")}`;',
      'const spaced = <p>{t("ui.close")} </p>;',
      'const marked = <p><Icon />{t("ui.close")}</p>;',
      'const kept = <p>{t("ui.close")}<kbd>Esc</kbd></p>;',
      'const classes = [a, b].join(" ");',
      'const path = parts.join("/");',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      "const unread = `${count} files`;",
      "const sum = 1 + t.length;",
    ].join("\n");

    expect(piecesIn(source)).toEqual([]);
  });

  it("lets a piece through with its reason, and fails a reason with nothing to let through", () => {
    const source = [
      "// pieces: CSS selectors, which are code",
      'const MODAL = ["a", "b"]',
      '  .join(", ");',
      "",
      "{/* pieces: a screen reader's pause */}",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
      'const state = <span>{`, ${t("notes.marker")}`}</span>;',
      "",
      "// pieces: nothing below this is a piece",
      "const nothing = 1;",
    ].join("\n");

    const found = findPieces(source, "a.tsx");
    expect(found.map(({ line, kind, escaped }) => [line, kind, escaped])).toEqual([
      [2, "join", "CSS selectors, which are code"],
      [6, "template", "a screen reader's pause"],
      [8, "unneeded", "nothing below this is a piece"],
    ]);
    expect(found.filter(failsPieces).map(({ line }) => line)).toEqual([8]);
  });

  it("finds nothing failing in a folder the check reads, its escapes included", () => {
    // One folder, read as the check reads it: `pnpm ui-strings` reads all four, and timed this out
    // under a full run's load (15 s).
    const root = join(import.meta.dirname, "../../..");

    const found = checkPiecesFolders([join(root, "packages/commands/src")], root);
    expect(found.filter(failsPieces)).toEqual([]);
    expect(found.length).toBeGreaterThan(0);
  });

  it("says where each piece is and what to do about it", () => {
    const report = formatPieces([
      { file: "a.tsx", line: 3, kind: "join" },
      { file: "b.ts", line: 9, kind: "unneeded", escaped: "old" },
    ]);

    expect(report).toContain("a.tsx:3  a list joined by hand: formatList");
    expect(report).toContain("b.ts:9  nothing built from pieces here");
    expect(report).toContain("// pieces: <why>");
  });
});
