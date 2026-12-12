import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { english } from "@webforge/i18n/components";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  addJsonReads,
  addSourceReads,
  checkCatalogue,
  checkCatalogueNames,
  checkCatalogueQuotes,
  checkCatalogueWords,
  checkEmptyStateFolders,
  checkFolders,
  checkLetThrough,
  checkTitleFolders,
  checkUnusedKeys,
  EMPTY_STATES_LET_THROUGH,
  failsNames,
  failsWords,
  findAppNames,
  findAvoidedWords,
  findClassRuleViolations,
  findEmptyStates,
  findNameQuoters,
  findQuotedNames,
  findTitleAttributes,
  findUiStrings,
  findUnquotedNames,
  foldersWithNothingToCheck,
  formatAppNameViolations,
  formatAvoidedWords,
  formatClassRuleViolations,
  formatEmptyStateViolations,
  formatLetThrough,
  formatNameQuoters,
  formatQuotedNameViolations,
  formatTitleViolations,
  formatUiStringViolations,
  formatUnquotedNames,
  formatUnusedKeys,
  hasUnquotedName,
  isCatalogueFile,
  isCheckedFile,
  isClassCheckedFile,
  isNameQuotingChecked,
  isTitleCheckedFile,
  isUserFacingAttribute,
  NAME_QUOTERS,
  noKeyReads,
  QUOTED_NAMES,
  sourceFiles,
  unusedKeys,
} from "./check-ui-strings.js";

const FIXTURES = join(import.meta.dirname, "../test/fixtures/ui-strings");

describe("check-ui-strings", () => {
  it("passes a component whose text all comes from t()", () => {
    expect(checkFolders([join(FIXTURES, "pass")], FIXTURES)).toEqual([]);
  });

  it("reports JSX text and user-facing attributes, with their lines", () => {
    expect(checkFolders([join(FIXTURES, "fail")], FIXTURES)).toEqual([
      { file: "fail/Hardcoded.tsx", line: 7, where: "aria-label", text: "Pages" },
      { file: "fail/Hardcoded.tsx", line: 8, where: "text", text: "Pages" },
      { file: "fail/Hardcoded.tsx", line: 9, where: "placeholder", text: "Search pages" },
      { file: "fail/Hardcoded.tsx", line: 10, where: "title", text: "Add page" },
      { file: "fail/Hardcoded.tsx", line: 11, where: "text", text: "Add" },
      { file: "fail/Hardcoded.tsx", line: 13, where: "alt", text: "Café “logo”" },
      { file: "fail/Hardcoded.tsx", line: 14, where: "text", text: "Saving" },
      { file: "fail/Hardcoded.tsx", line: 15, where: "title", text: "pages" },
      { file: "fail/Hardcoded.tsx", line: 16, where: "emptyText", text: "No pages yet" },
    ]);
  });

  it("counts lines correctly after non-ASCII text", () => {
    const source = "const a = <p>{t('x')} “é”</p>;\nconst b = <p>Late</p>;\n";
    expect(findUiStrings(source, "x.tsx").map((v) => [v.line, v.text])).toEqual([
      [1, "“é”"],
      [2, "Late"],
    ]);
  });

  it("ignores attributes that are not shown to people, and text without letters", () => {
    const source = `const a = <div className="panel" data-state="open" id="x">· / — 42</div>;`;
    expect(findUiStrings(source, "x.tsx")).toEqual([]);
  });

  it("ignores template literals with expressions (they are built from t() values)", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source under test has a template literal.
    const source = "const a = <div title={`${t('a')} ${t('b')}`} />;";
    expect(findUiStrings(source, "x.tsx")).toEqual([]);
  });

  it("finds literals inside ?:, && and ?? but not in calls", () => {
    const source = [
      'const a = <p>{open && "Close"}</p>;',
      'const b = <p aria-label={label ?? "Pages"} />;',
      'const c = <p>{busy ? t("saving") : t("saved")}</p>;',
      'const d = <p>{(open ? "Hide" : "Show") as string}</p>;',
    ].join("\n");
    expect(findUiStrings(source, "x.tsx").map((v) => [v.line, v.text])).toEqual([
      [1, "Close"],
      [2, "Pages"],
      [4, "Hide"],
      [4, "Show"],
    ]);
  });

  it("treats props that end in label, text, title… as user-facing", () => {
    for (const name of ["title", "aria-label", "ariaLabel", "emptyText", "tooltip", "alt"]) {
      expect(isUserFacingAttribute(name), name).toBe(true);
    }
    for (const name of ["className", "textAlign", "aria-labelledby", "data-title", "side", "id"]) {
      expect(isUserFacingAttribute(name), name).toBe(false);
    }
  });

  it("skips tests, stories and non-TSX files", () => {
    expect(isCheckedFile("Panel.tsx")).toBe(true);
    expect(isCheckedFile("Panel.test.tsx")).toBe(false);
    expect(isCheckedFile("Panel.stories.tsx")).toBe(false);
    expect(isCheckedFile("panel.ts")).toBe(false);
  });

  it("formats one line per violation", () => {
    const message = formatUiStringViolations([
      { file: "a/Panel.tsx", line: 3, where: "title", text: "Pages" },
    ]);
    expect(message).toContain("Found 1 hard-coded UI string(s)");
    expect(message).toContain('a/Panel.tsx:3  title: "Pages"');
  });
});

describe("title attributes in the editor (#1011)", () => {
  it("reports a title on an element, with its line, but not on a frame or a component", () => {
    const source = [
      "export const A = () => (",
      "  <div>",
      '    <button type="button" title={t("x")} />',
      '    <iframe title={t("frame")} />',
      '    <Dialog title={t("dialog")} />',
      '    <RichTextMenu.Control title={t("bold")} />',
      '    <a {...(web ? { title: t("web") } : {})} {...{ href: "#" }} />',
      "  </div>",
      ");",
    ].join("\n");
    expect(findTitleAttributes(source, "a/Panel.tsx")).toEqual([
      { file: "a/Panel.tsx", line: 3, where: "<button title>", text: "title" },
      { file: "a/Panel.tsx", line: 7, where: "<a title>", text: "title" },
    ]);
  });

  it("reports a shorthand title spread onto an element", () => {
    const source = ['const title = t("x");', "const a = <span {...{ title }} />;"].join("\n");
    expect(findTitleAttributes(source, "a/Panel.tsx")).toEqual([
      { file: "a/Panel.tsx", line: 2, where: "<span title>", text: "title" },
    ]);
  });

  it("reports setAttribute('title') in a .ts file, and .title = only when asked", () => {
    const source = [
      "export function chrome(element: HTMLElement, text: string) {",
      '  element.setAttribute("title", text);',
      "  element.title = text;",
      '  element["title"] = text;',
      "  document.title = text;",
      '  element.removeAttribute("title");',
      '  element.setAttribute("data-wf-tip", text);',
      "  const cast = <HTMLElement>element;",
      "}",
    ].join("\n");
    expect(findTitleAttributes(source, "a/chrome.ts")).toEqual([
      { file: "a/chrome.ts", line: 2, where: 'setAttribute("title")', text: "title" },
    ]);
    expect(
      findTitleAttributes(source, "a/chrome.ts", { properties: true }).map((v) => [
        v.line,
        v.where,
      ]),
    ).toEqual([
      [2, 'setAttribute("title")'],
      [3, ".title ="],
      [4, ".title ="],
    ]);
  });

  it("checks TS and TSX sources, not tests, stories or declarations", () => {
    expect(isTitleCheckedFile("chrome.ts")).toBe(true);
    expect(isTitleCheckedFile("Panel.tsx")).toBe(true);
    expect(isTitleCheckedFile("chrome.test.ts")).toBe(false);
    expect(isTitleCheckedFile("Panel.stories.tsx")).toBe(false);
    expect(isTitleCheckedFile("env.d.ts")).toBe(false);
  });

  // The editor itself is checked by `pnpm ui-strings` (in `pnpm check` and CI): parsing all of it
  // here too would double the time.
  it("checks property folders for .title =, and the others for attributes only", () => {
    const fixture = join(FIXTURES, "titles");
    expect(checkTitleFolders([fixture], FIXTURES).map((v) => [v.file, v.line, v.where])).toEqual([
      ["titles/chrome.ts", 2, 'setAttribute("title")'],
    ]);
    expect(
      checkTitleFolders([], FIXTURES, [fixture]).map((v) => [v.file, v.line, v.where]),
    ).toEqual([
      ["titles/chrome.ts", 2, 'setAttribute("title")'],
      ["titles/chrome.ts", 3, ".title ="],
    ]);
  });

  it("formats one line per attribute", () => {
    const message = formatTitleViolations([
      { file: "a/Panel.tsx", line: 3, where: "<button title>", text: "title" },
    ]);
    expect(message).toContain("Found 1 title attribute(s)");
    expect(message).toContain("a/Panel.tsx:3  <button title>");
  });
});

describe("the app's name in the string catalogue (#450)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../packages/i18n/src/en");

  it("reports a message that spells the name out, but not app.name or one that takes {appName}", () => {
    const source = [
      "export const shell = {",
      '  "app.name": "Webforge",',
      '  "command.about": "About {appName}",',
      '  "site.openFailed.unknown": "Webforge couldn\'t open the site.",',
      "} as const;",
    ].join("\n");

    expect(findAppNames(source, "en/shell.ts", "Webforge")).toEqual([
      {
        file: "en/shell.ts",
        line: 4,
        where: "site.openFailed.unknown",
        text: "Webforge couldn't open the site.",
      },
    ]);
  });

  it("finds none in the catalogue: each message takes {appName}, so a rename changes app.name alone", () => {
    expect(checkCatalogue(CATALOGUE, CATALOGUE)).toEqual([]);
  });

  it("says so for a catalogue without app.name, rather than check for nothing", () => {
    expect(() => checkCatalogue(join(FIXTURES, "pass"), FIXTURES)).toThrow(/No "app.name" message/);
  });

  it("formats one line per message", () => {
    const message = formatAppNameViolations([
      { file: "en/site.ts", line: 3, where: "site.fileType", text: "Webforge site" },
    ]);
    expect(message).toContain("Write {appName} instead");
    expect(message).toContain('en/site.ts:3  site.fileType: "Webforge site"');
  });
});

describe("names in quotation marks (#1445)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../packages/i18n/src/en");

  it("reports a name in straight, double or curly single quotation marks, but not in curly double ones", () => {
    const source = [
      "export const pages = {",
      `  "pages.a": "Delete Page '{name}'?",`,
      `  "pages.b": 'It renames the page "{from}".',`,
      '  "pages.c": "Delete ‘{name}’?",',
      '  "pages.d": "Delete Page “{name}”?",',
      '  "pages.e": "Move into {name}",',
      "} as const;",
    ].join("\n");

    expect(findQuotedNames(source, "en/panels.ts").map((each) => each.where)).toEqual([
      "pages.a",
      "pages.b",
      "pages.c",
    ]);
  });

  it("leaves visitors' text alone: each language has its own marks", () => {
    const source = [
      "export const posts = {",
      `  "siteText.postsTagged": "Posts tagged '{tag}'",`,
      "} as const;",
    ].join("\n");
    expect(findQuotedNames(source, "en/components/latestPosts.ts")).toEqual([]);
  });

  it("finds none in the app's catalogue", () => {
    expect(checkCatalogueQuotes(CATALOGUE, CATALOGUE)).toEqual([]);
  });

  it("formats one line per message, saying how to write it", () => {
    const message = formatQuotedNameViolations([
      { file: "en/panels.ts", line: 3, where: "pages.a", text: "Delete Page '{name}'?" },
    ]);
    expect(message).toContain("Write “{name}”");
    expect(message).toContain(`en/panels.ts:3  pages.a: "Delete Page '{name}'?"`);
  });
});

describe("names in running text, in T7's quotes (#1941)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../packages/i18n/src/en");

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
      expect(found).toEqual([
        { kind: "stale", file: "apps/desktop/src/renderer/editor/labels.ts" },
      ]);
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

    it("lists the four files the app has, each with its reason", () => {
      expect(Object.keys(NAME_QUOTERS).toSorted()).toEqual([
        "apps/desktop/src/renderer/clipboard/element-clipboard.ts",
        "apps/desktop/src/renderer/editor/labels.ts",
        "apps/desktop/src/renderer/media/MediaPanel.tsx",
        "packages/commands/src/plan-command.ts",
      ]);
      expect(Object.values(NAME_QUOTERS).every((why) => why.trim() !== "")).toBe(true);
    });
  });

  it("formats one line per message, saying how to write it", () => {
    const message = formatUnquotedNames([
      { file: "en/site.ts", line: 3, where: "site.start.pin", text: "Pin {name}" },
    ]);
    expect(message).toContain('en/site.ts:3  site.start.pin: "Pin {name}"');
    expect(message).toContain("Write “{name}”");
  });
});

describe("the glossary's avoided words in the catalogue (#1736)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../packages/i18n/src/en");

  it("fails a button that names the app's Image with another word, so the check can fail", () => {
    const source = [
      "export const media = {",
      '  "media.upload": "Upload a photo",',
      '  "media.attach": "Attach a document",',
      '  "media.login": "Log in to see it",',
      '  "media.progress": "Building page 2 of 5",',
      '  "media.kinds": "Components",',
      "} as const;",
    ].join("\n");

    const found = findAvoidedWords(source, "en/media.ts");
    expect(found.map(({ where, use }) => [where, use])).toEqual([
      ["media.upload", "Image"],
      ["media.attach", "File"],
      ["media.login", "sign in"],
      ["media.progress", "get ready"],
      ["media.kinds", "Section, Element"],
    ]);
    expect(found.every((each) => each.escaped === undefined)).toBe(true);
  });

  it("lets a blog post's picture and a real photograph in a sentence through, with their reason", () => {
    const source = [
      "export const blog = {",
      "  // A post's own picture (6.10).",
      "  // words: a blog post's picture, as the glossary has it",
      '  "blog.field.picture": "Picture",',
      "  // words: a real photograph the person will supply, not the app's Image",
      '  "notes.placeholder": "Swap this photo before launch",',
      "} as const;",
    ].join("\n");

    expect(
      findAvoidedWords(source, "en/blog.ts").map(({ where, escaped }) => [where, escaped]),
    ).toEqual([
      ["blog.field.picture", "a blog post's picture, as the glossary has it"],
      ["notes.placeholder", "a real photograph the person will supply, not the app's Image"],
    ]);
  });

  it("takes a reason only from the comments just above, and passes the glossary's own words", () => {
    const source = [
      "export const theme = {",
      "  // words: an Image's own picture",
      '  "theme.a": "Images",',
      '  "theme.b": "A photo of the shop",',
      '  "theme.c": "Built-in themes",',
      '  "theme.d": "Images and files",',
      "} as const;",
    ].join("\n");

    // theme.a uses no avoided word, so its escape is unneeded; theme.b's line has no comment of
    // its own above it.
    expect(
      findAvoidedWords(source, "en/theme.ts").map(({ where, use, escaped }) => [
        where,
        use,
        escaped,
      ]),
    ).toEqual([
      ["theme.a", "", "an Image's own picture"],
      ["theme.b", "Image", undefined],
    ]);
  });

  it("finds none left without a reason in the app's catalogue", () => {
    expect(checkCatalogueWords(CATALOGUE, CATALOGUE).filter(failsWords)).toEqual([]);
  });

  it("reports every avoided word in a message, once", () => {
    const source = 'export const m = {\n  "media.drop": "Drop pictures or documents here.",\n};\n';
    expect(findAvoidedWords(source, "en/media.ts").map(({ where, use }) => [where, use])).toEqual([
      ["media.drop", "Image; File"],
    ]);
  });

  it("fails an escape over a message with no avoided word left, once for its texts", () => {
    const source = [
      "export const m = {",
      "  // words: a blog post's picture, as the glossary has it",
      '  "blog.count": one ? "1 image" : "{count} images",',
      "  // words: a blog post's picture, as the glossary has it",
      '  "blog.picture": one ? "1 picture" : "{count} images",',
      "};",
    ].join("\n");
    const found = findAvoidedWords(source, "en/blog.ts");
    expect(found.filter(failsWords).map(({ where, use }) => [where, use])).toEqual([
      ["blog.count", ""],
    ]);
    expect(formatAvoidedWords(found.filter(failsWords))).toContain(
      '"1 image" (no avoided word: remove its // words: comment)',
    );
  });

  it("formats one line per message, with the glossary's word", () => {
    const message = formatAvoidedWords([
      { file: "en/media.ts", line: 2, where: "media.upload", text: "Upload a photo", use: "Image" },
    ]);
    expect(message).toContain('en/media.ts:2  media.upload: "Upload a photo" (say Image)');
    expect(message).toContain("// words: <reason>");
  });
});

describe("class names: one focus style, never hidden (#1734)", () => {
  /** Each finding as [line, class, rule, reason when let through]. */
  const found = (source: string, file = "a/Panel.tsx") =>
    findClassRuleViolations(source, file).map((v) => [v.line, v.className, v.rule, v.escaped]);

  it("fails `outline-none` with nothing in its place, in an attribute or a constant", () => {
    expect(found('const a = <button className="rounded outline-none" />;')).toEqual([
      [1, "outline-none", "focus hidden", undefined],
    ]);
    expect(
      found('export const row = "flex h-7 focus-visible:outline-hidden";', "a/styles.ts"),
    ).toEqual([[1, "focus-visible:outline-hidden", "focus hidden", undefined]]);
  });

  it("passes it beside the focus outline, in one element's classes however they're written", () => {
    expect(found('const a = <b className="outline-none focus-visible:focus-ring" />;')).toEqual([]);
    const split = [
      "const a = cn(",
      '  "flex outline-none",',
      '  inset ? "focus-visible:focus-ring-inset" : "focus-visible:focus-ring",',
      "  className,",
      ");",
    ].join("\n");
    expect(found(split)).toEqual([]);
    // Another element's outline doesn't count.
    const two = ['const a = cn("outline-none");', 'const b = cn("focus-visible:focus-ring");'].join(
      "\n",
    );
    expect(found(two)).toEqual([[1, "outline-none", "focus hidden", undefined]]);
  });

  it("reads a template literal's classes as one element's, inside a call or not", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source's own placeholder, for the parser.
    const hole = "${size}";
    expect(found(`const a = <b className={\`flex outline-none ${hole}\`} />;`)).toEqual([
      [1, "outline-none", "focus hidden", undefined],
    ]);
    expect(
      found(`const a = <b className={\`outline-none ${hole} focus-visible:focus-ring\`} />;`),
    ).toEqual([]);
    expect(found(`const a = cn(\`outline-none ${hole}\`, "focus-visible:focus-ring");`)).toEqual(
      [],
    );
    expect(found(`const a = \`${hole} focus-visible:ring-2\`;`)).toEqual([
      [1, "focus-visible:ring-2", "second focus style", undefined],
    ]);
  });

  it("lets one through with what shows its focus, and lists it; never without a reason", () => {
    const escaped = [
      "// focus: shown by the row's highlight",
      'const ROW = "flex outline-none data-[highlighted]:bg-accent";',
    ].join("\n");
    expect(found(escaped, "a/styles.ts")).toEqual([
      [2, "outline-none", "focus hidden", "the row's highlight"],
    ]);
    const inJsx = [
      "const a = (",
      "  <div>",
      "    {/* focus: shown by the page it starts reading at */}",
      '    <main tabIndex={-1} className="outline-none" />',
      "  </div>",
      ");",
    ].join("\n");
    expect(found(inJsx)).toEqual([
      [4, "outline-none", "focus hidden", "the page it starts reading at"],
    ]);
    const bare = ["// focus: shown by", 'const ROW = "outline-none";'].join("\n");
    expect(found(bare, "a/styles.ts")).toEqual([[2, "outline-none", "focus hidden", undefined]]);
  });

  it("fails a second focus style, a ring or an outline of its own, but not other rings", () => {
    const source = [
      'const a = <b className="focus-visible:ring-2 focus-visible:ring-ring" />;',
      'const b = <b className="group-focus-visible:outline-2" />;',
      'const c = <li className="has-[:focus-visible]:outline-ring has-[input:focus-visible]:ring-2" />;',
      // An error's ring and a drop target's outline aren't the focus.
      'const d = <b className="aria-invalid:ring-2 aria-invalid:ring-destructive" />;',
      'const e = <b className="outline-2 -outline-offset-2 outline-ring" />;',
    ].join("\n");
    expect(found(source)).toEqual([
      [1, "focus-visible:ring-2", "second focus style", undefined],
      [1, "focus-visible:ring-ring", "second focus style", undefined],
      [2, "group-focus-visible:outline-2", "second focus style", undefined],
      [3, "has-[:focus-visible]:outline-ring", "second focus style", undefined],
      [3, "has-[input:focus-visible]:ring-2", "second focus style", undefined],
    ]);
  });

  it("checks sources, not tests, stories or declarations", () => {
    expect(isClassCheckedFile("menu-styles.ts")).toBe(true);
    expect(isClassCheckedFile("Panel.tsx")).toBe(true);
    expect(isClassCheckedFile("Panel.test.tsx")).toBe(false);
    expect(isClassCheckedFile("Panel.stories.tsx")).toBe(false);
    expect(isClassCheckedFile("env.d.ts")).toBe(false);
  });

  it("formats one line per class, saying what to do", () => {
    const message = formatClassRuleViolations([
      {
        file: "a/Panel.tsx",
        line: 3,
        rule: "focus hidden",
        className: "outline-none",
        message: "hides the keyboard's focus",
      },
    ]);
    expect(message).toContain("Found 1 class name(s)");
    expect(message).toContain("a/Panel.tsx:3  outline-none hides the keyboard's focus");
  });
});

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
    const folders: string[] = [];
    afterEach(() => {
      for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
    });

    /** A folder holding `files`, by their paths within it. */
    const folderOf = (files: Record<string, string>) => {
      const folder = mkdtempSync(join(tmpdir(), "empty-states-"));
      folders.push(folder);
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), text);
      }
      return folder;
    };
    const HAND_WRITTEN =
      'export const A = () => <p className="text-muted-foreground">{t("pages.none")}</p>;';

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

    // The whole repository is checked by `pnpm ui-strings`, once a run and with no worker's
    // timeout; here, that it refuses a folder it would find nothing in for every option, before any
    // pass runs (#2423, #2427). One run, so the test stays quick under load.
    it(
      "fails pnpm ui-strings for a folder with nothing to check, naming each option given it",
      () => {
        const bare = folderOf({ "a.test.ts": "" });
        const options = ["--catalogue", "--no-title", "--no-title-property", "--class-rules"];
        const run = () =>
          execFileSync(
            process.execPath,
            [
              "tools/src/check-ui-strings.ts",
              ...options.flatMap((option) => [option, bare]),
              "--empty-states",
              bare,
              bare,
            ],
            { cwd: join(import.meta.dirname, "../.."), stdio: "pipe" },
          );
        let message = "";
        try {
          run();
        } catch (error) {
          message = String(error);
        }
        expect(message).toContain("Nothing to check in 6 folder(s) given to pnpm ui-strings");
        for (const option of [...options, "--empty-states", "(folder)"]) {
          expect(message).toContain(`  ${option} ${bare}`);
        }
      },
      scaledTestTimeout(30_000),
    );

    it(
      "fails pnpm ui-strings for one let through that the list doesn't pin",
      () => {
        const folder = folderOf({
          "site/A.tsx": [
            "export const A = () => (",
            "  // empty state: a hint, not a panel",
            '  <p className="text-muted-foreground">{t("pages.none")}</p>',
            ");",
          ].join("\n"),
        });
        let message = "";
        try {
          execFileSync(
            process.execPath,
            ["tools/src/check-ui-strings.ts", "--empty-states", folder, folder],
            { cwd: join(import.meta.dirname, "../.."), stdio: "pipe" },
          );
        } catch (error) {
          message = String(error);
        }
        expect(message).toContain("The empty states let through have changed (#2427)");
        expect(message).toMatch(/added: .*site\/A\.tsx:3 {2}pages\.none: a hint, not a panel/);
      },
      scaledTestTimeout(30_000),
    );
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
        "Update EMPTY_STATES_LET_THROUGH in tools/src/check-ui-strings.ts in the same PR, and say why in its description",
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

describe("keys of the catalogue that nothing reads (#1976)", () => {
  const KEYS = [
    "a.used",
    "a.kind.big.label",
    "a.dyn.one",
    "a.count.one",
    "a.count.other",
    "a.refused",
    "a.commented",
    "a.title",
    "a.cmd.x",
    "a.json",
    "a.unused",
  ];
  const SOURCE = [
    'const label = t("a.used");',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
    "const kind = t(`a.kind.${size}.label`);",
    'const dyn = t("a.dyn." + which);',
    't("a.count", { count });',
    "// a.commented is only in a comment",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
    "const title = `${id}.title`;",
    'registry.run("a.cmd");',
    "export const REFUSAL_KEYS = [",
    '  "a.refused",',
    "];",
  ].join("\n");
  const readsOf = () => {
    const reads = noKeyReads();
    addSourceReads(SOURCE, reads);
    addJsonReads('{ "label": "a.json" }', reads);
    return reads;
  };

  it("reads a key whole, through a dotted start or a template, or as a plural through its base", () => {
    expect(unusedKeys(KEYS, readsOf(), [])).toEqual({
      unused: ["a.refused", "a.commented", "a.title", "a.cmd.x", "a.unused"],
      stale: [],
    });
  });

  it("doesn't count a refusals list, a comment, a template that starts unknown or a bare id", () => {
    const { unused } = unusedKeys(KEYS, readsOf(), []);
    // REFUSAL_KEYS names keys; a comment isn't code; `${id}.title` names no key of its own; and
    // "a.cmd", a command's id, isn't the start of "a.cmd.x" without its dot.
    expect(unused).toEqual(
      expect.arrayContaining(["a.refused", "a.commented", "a.title", "a.cmd.x"]),
    );
  });

  it("keeps an exception, and fails one whose key is read now or gone", () => {
    const kept = [{ key: "a.unused", why: "planned" }];
    expect(unusedKeys(["a.unused"], readsOf(), kept)).toEqual({ unused: [], stale: [] });
    expect(unusedKeys(["a.used"], readsOf(), [{ key: "a.used", why: "x" }]).stale).toEqual([
      "a.used",
    ]);
    expect(unusedKeys([], readsOf(), [{ key: "a.gone", why: "x" }]).stale).toEqual(["a.gone"]);
  });

  it("reads strings inside a template's substitutions", () => {
    const reads = noKeyReads();
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text the check reads, with its template.
    addSourceReads('const both = `${t("a.inner")} and more`;', reads);
    expect(unusedKeys(["a.inner"], reads, []).unused).toEqual([]);
  });

  it("says where each unused key is, and what to do", () => {
    const message = formatUnusedKeys([
      { file: "packages/i18n/src/en/a.ts", line: 3, key: "a.unused" },
      { file: "UNUSED_KEY_EXCEPTIONS", line: 0, key: "a.used" },
    ]);
    expect(message).toContain("packages/i18n/src/en/a.ts:3  a.unused");
    expect(message).toContain("a.used is read now, or gone: remove its exception");
  });
});

describe("the files whose reads count (#2379)", () => {
  const repos: string[] = [];
  afterEach(() => {
    for (const repo of repos.splice(0)) rmSync(repo, { recursive: true, force: true });
  });

  /** A git repository holding `files`, each tracked unless `untracked` names it. */
  function repo(files: Readonly<Record<string, string>>, untracked: readonly string[] = []) {
    const root = mkdtempSync(join(tmpdir(), "ui-strings-"));
    repos.push(root);
    const git = (args: readonly string[], cwd = root) =>
      execFileSync("git", args, { cwd, stdio: "ignore" });
    git(["init", "-q"]);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
      if (!untracked.includes(path)) git(["add", path]);
    }
    return { root, git };
  }

  const CATALOGUE = "packages/i18n/src/en";

  it("counts a read in a file git doesn't track yet, as a new feature's is", () => {
    const { root } = repo(
      {
        [`${CATALOGUE}/fresh.ts`]: 'export const fresh = {\n  "fresh.title": "Fresh",\n};\n',
        "apps/x/fresh-panel.ts": 'export const title = t("fresh.title");\n',
      },
      ["apps/x/fresh-panel.ts"],
    );
    const unread = checkUnusedKeys(join(root, CATALOGUE), root).map(({ key }) => key);
    expect(unread).not.toContain("fresh.title");
  });

  it("lists tracked and untracked files, but not ignored, deleted or a submodule's folder", () => {
    const { root, git } = repo(
      {
        ".gitignore": "ignored.ts\n",
        "tracked.ts": "",
        "untracked.ts": "",
        "ignored.ts": "",
        "deleted.ts": "",
        "nested.ts/inner.ts": "",
      },
      ["untracked.ts", "ignored.ts", "nested.ts/inner.ts"],
    );
    rmSync(join(root, "deleted.ts"));
    // The folder nested.ts, which the "nested.ts/inner.ts" file above makes, entered in the index
    // as a submodule (a gitlink), which needs no commit of its own: `--cached` lists it as
    // "nested.ts", which the pattern matches, and it's no file to read.
    git(["update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},nested.ts`]);
    expect(sourceFiles(root).toSorted()).toEqual(["tracked.ts", "untracked.ts"]);
  });
});
