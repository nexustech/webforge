import { describe, expect, it } from "vitest";
import {
  addJsonReads,
  addSourceReads,
  formatUnusedKeys,
  noKeyReads,
  unusedKeys,
} from "./unused-keys.js";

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
