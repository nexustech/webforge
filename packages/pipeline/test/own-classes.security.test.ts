import { DEFAULT_THEME } from "@webforge/model";
import { isOwnClass, PAGE_CLASSES } from "@webforge/site-components/testing";
import { beforeAll, describe, expect, it } from "vitest";
import { type ClassCatalogue, loadClassCatalogue } from "../src/class-catalogue.js";
import { loadNodeResources } from "../src/node-resources.js";

// A class in what a site's own component drew styles only the component (#2163, ADR 0028 point 7).
// Checked on the CSS the classes compile to, so an upgrade of Tailwind or daisyUI that changes what
// one does fails here.

let catalogue: ClassCatalogue;

beforeAll(async () => {
  catalogue = await loadClassCatalogue(await loadNodeResources(), DEFAULT_THEME);
});

/** `text` split at each `at` outside brackets, an escaped character never one. */
function split(text: string, at: RegExp): string[] {
  const parts = [""];
  let depth = 0;
  for (const [character] of text.matchAll(/\\.|[\s\S]/g)) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth === 0 && at.test(character)) parts.push("");
    else parts[parts.length - 1] += character;
  }
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** Whether `selector` picks the page itself, `:root`, `html` or `body`, wherever a component is. */
function picksPage(selector: string): boolean {
  return split(selector, /^,$/).some((one) => {
    const compounds = split(one, /^[\s>+~]$/);
    const last = compounds.at(-1) ?? "";
    const wrapped = /^:(?:is|where)\((.*)\)$/s.exec(last)?.[1];
    if (wrapped !== undefined) return picksPage(wrapped);
    // Inside something with a class: nothing in a component is the page.
    if (compounds.slice(0, -1).some((each) => /\.(?:\\|\w)/.test(each))) return false;
    const [own = ""] = last.replace(/\\./g, "_").split(/:(?:has|not)\(/);
    return /(?:^|[(,\s])(?::root|html|body)(?![\w-])/.test(own);
  });
}

/** Whether `css` has a rule for the page itself. */
const stylesPage = (css: string): boolean =>
  [...css.matchAll(/([^{};]+)\{/g)].some(([, before = ""]) => {
    const prelude = before.trim();
    return !prelude.startsWith("@") && picksPage(prelude);
  });

const cssOf = (names: readonly string[]) => catalogue.cssFor(names).map((css) => css ?? "");

describe("a class in a component's drawing (#2163)", () => {
  it("is told from the page's by the check below", () => {
    for (const css of [
      "body { x: y }",
      ":root:has(.a, .b) { x: y }",
      ":where(:root:has(.a > .b)) { x: y }",
      ".a { x: y } @layer z { html { x: y } }",
      ".a, body { x: y }",
      "body:has(.a) { x: y }",
    ]) {
      expect(stylesPage(css), css).toBe(true);
    }
    for (const css of [
      ".a { x: y }",
      "body .a { x: y }",
      ":root .a { x: y }",
      ".a body { x: y }",
      ".card-body { x: y }",
      ".a:not(body) { x: y }",
      ".a:has(body) { x: y }",
    ]) {
      expect(stylesPage(css), css).toBe(false);
    }
  });

  it("is never one of daisyUI's or Tailwind's that style the page: the list is all of them", () => {
    // A name with a number, a colour or a fraction is a utility, which sets its own element's style.
    const named = catalogue.classes.filter((name) => /^[a-z]+(?:-[a-z]+)*$/.test(name));
    expect(named.length).toBeGreaterThan(1000);
    const css = cssOf(named);

    const page = named.filter((_, index) => stylesPage(css[index] ?? ""));
    expect(page.sort()).toEqual([...PAGE_CLASSES].sort());
    for (const name of page) {
      for (const each of [name, `md:${name}`, `hover:${name}`, `!${name}`, `${name}!`]) {
        expect(isOwnClass(each), each).toBe(false);
      }
    }
  });

  it.each([
    "[&,body]:hidden",
    "[&,:root]:hidden",
    "[&_a,body]:hidden",
    "[&:is(a),html]:hidden",
    "[body:has(&)]:hidden",
    "[html:has(&)]:hidden",
    "md:[body:has(&)]:hidden",
    "[&:hover]:[body:has(&)]:hidden",
    "[body_&]:hidden",
    "[@scope_(body)]:hidden",
    "[@supports_(display:grid)]:hidden",
    "[@media_print{body]:hidden",
    "in-[body]:hidden",
    "group-[,body]:hidden",
    "group-[:is(a),body]:p-4",
    "group-has-[a,body]:hidden",
    "peer-[,html]:hidden",
    "has-[a,body]:hidden",
    "not-[body]:hidden",
    "*:[body]:hidden",
    "data-[a],body]:hidden",
    "in-[a),body,(b]:p-3",
    "[&:not(a)),body]:hidden",
    "[&[title='[']]:[body:has(&)]:hidden",
    "[&:not([title='('])]:[body:has(&)]:hidden",
    "in-[[title='[']]:[body:has(&)]:hidden",
    "group-data-[x='[']:[body:has(&)]:hidden",
    "[@media_print{body:has(&)}]:hidden",
    "[color:red;}body{display:none]",
  ])("is refused, or styles nothing but the component: %s", (name) => {
    const [css = ""] = cssOf([name]);

    expect(isOwnClass(name) && stylesPage(css)).toBe(false);
  });

  it("reaches the page in the two ways refused, so the check above isn't empty", () => {
    for (const name of ["[body:has(&)]:hidden", "md:[body:has(&)]:hidden", "modal-open"]) {
      expect(stylesPage(cssOf([name])[0] ?? ""), name).toBe(true);
    }
  });
});
