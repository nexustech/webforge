import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { Tree } from "@lezer/common";
import { t } from "@webforge/i18n";
import {
  labelledText,
  parseTextOn,
  type Theme,
  textOnNamesIn,
  textOnVariable,
} from "@webforge/model";
import { unusedCssRules, withCodeWords } from "@webforge/site-check";
import { textOnGround } from "@webforge/themes";
import type { CodeChecks, CodeMark } from "./marks.js";
import type { SiteNames } from "./site-names.js";

/**
 * The variables `css` reads for its text's colour on a Background (#2974), as *Move This Look to
 * CSS* writes them: the export's CSS has those the stylesheet reads, unless their colour has gone.
 */
const textOnVariables = (css: string, theme: Theme) =>
  textOnNamesIn([css])
    .filter((name) => {
      const ground = parseTextOn(labelledText(name) ?? name);
      return ground !== undefined && textOnGround(theme, ground, "colors") !== undefined;
    })
    .map(textOnVariable);

/** The variables `css` defines itself (`--brand: …`), which it may use as the theme's. */
const ownVariables = (css: string) => new Set(css.match(/--[\w-]+(?=\s*:)/g));

/** Whether the position the tree resolves `pos` to is inside a block of declarations. */
function inDeclarations(tree: Tree, pos: number): boolean {
  for (let node: ReturnType<Tree["resolveInner"]> | null = tree.resolveInner(pos, -1); node; ) {
    if (node.name === "Block") return true;
    node = node.parent;
  }
  return false;
}

/**
 * Completion for CSS: the theme's variables inside `var(`, and in a selector the site's
 * classes after `.` and its anchors after `#`. CSS's own properties and values come from the
 * language, beside these.
 */
export function cssSiteCompletion(
  names: () => SiteNames,
  tree: (context: CompletionContext) => Tree,
): (context: CompletionContext) => CompletionResult | null {
  return (context) => {
    const variable = context.matchBefore(/var\(\s*--[\w-]*$/);
    if (variable !== null) {
      const from = variable.from + variable.text.indexOf("--");
      return {
        from,
        options: names().variables.map((name): Completion => ({ label: name, type: "variable" })),
        validFor: /^--[\w-]*$/,
      };
    }
    const selector = context.matchBefore(/[.#][\w-]*$/);
    if (selector === null || inDeclarations(tree(context), context.pos)) return null;
    const site = names();
    const isClass = selector.text.startsWith(".");
    const found = isClass ? site.classes : site.ids;
    return {
      from: selector.from + 1,
      options: found.map(
        (name): Completion => ({
          label: name,
          type: isClass ? "class" : "constant",
          ...(isClass ? {} : { detail: t("codeEditor.complete.anchor") }),
        }),
      ),
      validFor: /^[\w-]*$/,
    };
  };
}

/**
 * What's wrong in `css`, as the editor underlines it: what isn't valid CSS, a variable the theme
 * doesn't have and a rule that matches nothing on the site (Site Check's *Tip*, 6.8).
 */
export function cssMarks(css: string, tree: Tree, data: CodeChecks): CodeMark[] {
  const found: CodeMark[] = [];
  tree.iterate({
    enter: (node) => {
      if (!node.type.isError) return;
      const from = Math.min(node.from, Math.max(css.length - 1, 0));
      found.push({
        from,
        to: Math.min(Math.max(node.to, from + 1), css.length),
        severity: "error",
        message: t("codeEditor.lint.invalid"),
      });
    },
  });
  const known = new Set([
    ...data.variables,
    ...ownVariables(css),
    ...textOnVariables(css, data.site.theme),
  ]);
  // A name with a fallback after it is read knowing it may be missing, as Tailwind's own are.
  for (const match of css.matchAll(/var\(\s*(--[\w-]+)\s*(,?)/g)) {
    const name = match[1] ?? "";
    if (known.has(name) || match[2] === "," || name.startsWith("--tw-")) continue;
    const from = (match.index ?? 0) + match[0].indexOf(name);
    found.push({
      from,
      to: from + name.length,
      severity: "warning",
      message: t("codeEditor.lint.variable", { name }),
    });
  }
  if (data.used !== undefined) {
    for (const rule of unusedCssRules(css, withCodeWords(data.site, data.used, data.components))) {
      found.push({
        from: rule.from,
        to: rule.to,
        severity: "info",
        message: t("codeEditor.lint.unused"),
      });
    }
  }
  return found;
}
