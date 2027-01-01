import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Scanner } from "@tailwindcss/oxide";
import { DEFAULT_THEME, TILTED_CLASS } from "@webforge/model";
import {
  framesIn,
  isOwnClass,
  PAGE_CLASSES,
  REACHING_CLASSES,
  reachesOut,
} from "@webforge/site-components/testing";
import { beforeAll, describe, expect, it } from "vitest";
import { type ClassCatalogue, loadClassCatalogue } from "../src/class-catalogue.js";
import { buildSiteCss, siteStylesheetSource, tailwindLoaders } from "../src/css.js";
import { loadNodeResources } from "../src/node-resources.js";
import { createOwnClassGate, type OwnClassGate } from "../src/own-class-gate.js";
import type { PipelineResources } from "../src/resources.js";

// A class in what a site's own component drew styles only the component (#2163, ADR 0028 point 7).
// Checked on the CSS the classes compile to, so an upgrade of Tailwind or daisyUI that changes what
// one does fails here.

let resources: PipelineResources;
let catalogue: ClassCatalogue;
let gate: OwnClassGate;

const OPTIONS = { theme: DEFAULT_THEME, candidates: ["p-4", "btn"], fontsUrl: "" };
/** Those of `names` the stylesheet's own check lets through, whatever `isOwnClass` says. */
const allowed = (names: readonly string[]) => gate.allowed(siteStylesheetSource(OPTIONS), names);

beforeAll(async () => {
  resources = await loadNodeResources();
  catalogue = await loadClassCatalogue(resources, DEFAULT_THEME);
  gate = createOwnClassGate(tailwindLoaders(resources));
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

/**
 * Whether `selector` picks the page itself, `:root`, `html` or `body`, wherever a component is, or
 * all that isn't the component: `:not(.a)` alone.
 */
function picksPage(selector: string): boolean {
  return split(selector, /^,$/).some((one) => {
    // Nested, or in a `@scope`: from the element it's nested in.
    if (/^[>+~]/.test(one)) return false;
    const compounds = split(one, /^[\s>+~]$/);
    const last = compounds.at(-1) ?? "";
    const wrapped = /^:(?:is|where)\((.*)\)$/s.exec(last)?.[1];
    if (wrapped !== undefined) return picksPage(wrapped);
    // Inside something with a class: nothing in a component is the page.
    if (compounds.slice(0, -1).some((each) => /\.(?:\\|\w)|&/.test(each))) return false;
    const [own = ""] = last.replace(/\\./g, "_").split(/:(?:has|not)\(/);
    return (
      (own === "" && /[.&]/.test(last)) || /(?:^|[(,\s])(?::root|html|body)(?![\w-])/.test(own)
    );
  });
}

/** Whether `css` has a rule for the page itself. */
const stylesPage = (css: string): boolean =>
  [...css.matchAll(/([^{};]+)\{/g)].some(([, before = ""]) => {
    const prelude = before.trim();
    return !prelude.startsWith("@") && picksPage(prelude);
  });

/** What only places something in what it's in, or rounds its corners: it hides and disables nothing. */
const ONLY_PLACES =
  /^(?:grid-(?:area|(?:row|column)(?:-\w+)?)|flex(?:-(?:grow|shrink|basis))?|order|(?:align|justify|place)-self|margin[\w-]*|border-[\w-]*radius|--join[\w-]*)\s*:/;

/** The selectors of `css`'s rules that do more than place, one nested in another written in full. */
function selectorsOf(css: string): string[] {
  const found: string[] = [];
  const round: { readonly selector: string; readonly isRule: boolean; does: boolean }[] = [];
  let text = "";
  const endDeclaration = () => {
    const rule = round.at(-1);
    if (rule !== undefined && text.trim() !== "" && !ONLY_PLACES.test(text.trim()))
      rule.does = true;
    text = "";
  };
  const pieces = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\\.|"[^"]*"|'[^']*'|[\s\S]/g);
  for (const [piece] of pieces) {
    if (piece === "{") {
      const prelude = text.trim();
      const parent = round.at(-1)?.selector ?? "";
      const nested = prelude.includes("&") ? prelude : `& ${prelude}`;
      const isRule = !prelude.startsWith("@");
      const selector = isRule && parent !== "" ? nested.replaceAll("&", `:is(${parent})`) : prelude;
      round.push({ selector: isRule ? selector : parent, isRule, does: false });
      text = "";
    } else if (piece === "}") {
      endDeclaration();
      const rule = round.pop();
      if (rule?.does !== true) continue;
      if (rule.isRule) found.push(rule.selector);
      // In an at-rule in a rule, it's the rule's.
      else if (rule.selector !== "") found.push(rule.selector);
    } else if (piece === ";") endDeclaration();
    else text += piece;
  }
  return found;
}

/** A tag of Webforge's frames: its name, its classes, and its attributes. */
type FrameTag = { readonly tag: string; readonly attributes: ReadonlyMap<string, string> };

const tagsOf = (html: string): FrameTag[] =>
  [...html.matchAll(/<([a-z]+)([^>]*)>/g)].map(([, tag = "", text = ""]) => ({
    tag,
    attributes: new Map(
      [...text.matchAll(/ ([a-z-]+)="([^"]*)"/g)].map(([, name = "", value = ""]) => [name, value]),
    ),
  }));

/** Whether the compound selector `own`, without its `:not()` and `:has()`, may pick `each`. */
function mayPick(own: string, { tag, attributes }: FrameTag): boolean {
  const named = /^[a-z][a-z0-9-]*/.exec(own)?.[0];
  const classes = attributes.get("class")?.split(" ") ?? [];
  return (
    (named === undefined || named === tag) &&
    [...own.matchAll(/\.((?:\\.|[\w-])+)/g)].every(([, name = ""]) => classes.includes(name)) &&
    [...own.matchAll(/\[([\w-]+)(?:[~|^$*]?="?([^"\]]*)"?)?\]/g)].every(
      ([, name = "", value]) =>
        attributes.has(name) && (value === undefined || attributes.get(name) === value),
    )
  );
}

/** Whether `selector`, of the class `name`, picks one of `tags` by where it is to another tag. */
function picksFrame(selector: string, name: string, tags: readonly FrameTag[], placed = false) {
  return split(selector, /^,$/).some((one): boolean => {
    const compounds = split(one, /^[\s>+~]$/);
    const last = (compounds.at(-1) ?? "").replace(
      /:(?:not|has)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g,
      "",
    );
    const isPlaced = placed || compounds.length > 1 || /^\s*[>+~]/.test(one);
    const wrapped = /^:(?:is|where)\((.*)\)([^()]*)$/s.exec(last)?.[1];
    if (wrapped !== undefined) return picksFrame(wrapped, name, tags, isPlaced);
    if (!isPlaced || /::(?:part|placeholder)/.test(last)) return false;
    // Its own tag, whatever that's in.
    if ([...last.matchAll(/\.((?:\\.|[\w-])+)/g)].some(([, each]) => each === name)) return false;
    const only = last.replace(/:nth-(?:last-)?child\([^()]* of (\.[\w-]+)\)/g, "$1");
    return tags.some((each) => mayPick(only.replace(/::?[a-z-]+(?:\([^()]*\))?/g, ""), each));
  });
}

/** Whether `selector` goes from the tag with the class `name` to one after it, whatever wraps it. */
function goesPast(selector: string, name: string): boolean {
  const own = `.${name.replace(/[^\w-]/g, "\\$&")}`;
  return selector.split(own).some((_, index, all) => {
    const rest = all.slice(index + 1).join(own);
    if (index === all.length - 1 || /^[\w\\-]/.test(rest)) return false;
    let depth = 0;
    /** Among others of a list it's in, until that ends. */
    let isOther = false;
    for (const { 0: piece, index: at } of rest.matchAll(/\\.|"[^"]*"|'[^']*'|[\s\S]/g)) {
      if (/[([]/.test(piece[0] ?? "") && piece.length === 1) depth += 1;
      else if (piece === ")" || piece === "]") {
        depth -= 1;
        if (depth < 0) [depth, isOther] = [0, false];
      } else if (depth > 0 || isOther) continue;
      else if (piece === ",") isOther = true;
      else if (/^[\s>+~]$/.test(piece)) {
        const [step = ""] = /^[\s>+~]+/.exec(rest.slice(at)) ?? [];
        // A space before the end of what wraps it is no step.
        if (step.trim() === "" && /^[,)]/.test(rest.slice(at).trimStart())) continue;
        return /[+~]/.test(step);
      }
    }
    return false;
  });
}

/** `css` of the class `name` without what it sets each property to, nor its own name. */
const shapeOf = (css: string, name: string): string =>
  css
    .replace(/:[^{};]*;/g, ":;")
    .split(`.${name.replace(/[^\w-]/g, "\\$&")}`)
    .map((part, index) =>
      index === 0 ? part : `${/^[\w\\-]/.test(part) ? `.${name}` : ".&"}${part}`,
    )
    .join("");

/** Whether every comment, quote, bracket and block of `css` ends, and none ends that never began. */
function isClosed(css: string): boolean {
  const rest = css.replace(/\/\*[\s\S]*?\*\/|\\[\s\S]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "");
  if (/\/\*|\*\/|["']/.test(rest)) return false;
  const open: string[] = [];
  const closes: Readonly<Record<string, string>> = { "{": "}", "[": "]", "(": ")" };
  for (const [bracket] of rest.matchAll(/[{}[\]()]/g)) {
    const close = closes[bracket];
    if (close !== undefined) open.push(close);
    else if (open.pop() !== bracket) return false;
  }
  return open.length === 0;
}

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
      ".a, body:has(.a) { x: y }",
      ":is(.a), :root:has(.a) { x: y }",
      ".a b, :not(.a) { x: y }",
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
      ".a :not(b) { x: y }",
      ".a { &:hover { x: y } & * { x: y } }",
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

  it("is told when it styles the controls Webforge draws: the list is all that do (#2164)", () => {
    const tags = tagsOf(
      [
        ...framesIn(
          `<div data-wf-behaviour="carousel dots-above autoplay-5"><div data-wf-behaviour="slide"></div></div><div data-wf-behaviour="tabs"><div data-wf-behaviour="tab"><p data-wf-behaviour="tab-label">A</p></div></div>`,
          { id: "a", siteText: () => "", stacked: false },
        ).values(),
      ].join(""),
    );
    expect(tags.filter(({ tag }) => tag === "button")).toHaveLength(5);
    const css = cssOf(catalogue.classes);
    // Most are another in a colour or a size of its own, so each shape is read once.
    const known = new Map<string, boolean>();
    const reaching = catalogue.classes.filter((name, index) => {
      const own = css[index] ?? "";
      const shape = shapeOf(own, name);
      const reaches =
        known.get(shape) ?? selectorsOf(own).some((selector) => picksFrame(selector, name, tags));
      known.set(shape, reaches);
      return reaches;
    });
    expect(known.size).toBeGreaterThan(500);
    expect(
      reaching.filter((name) => isOwnClass(name) && !/^-?(?:space|divide)-/.test(name)).sort(),
    ).toEqual([...REACHING_CLASSES].sort());
    // What only comes before the controls keeps these, as none styles a tag after its own.
    const past = (name: string) =>
      selectorsOf(cssOf([name])[0] ?? "").some((selector) => goesPast(selector, name));
    expect([...REACHING_CLASSES].filter(past)).toEqual([]);
    expect(["modal-toggle", "[&~*]:hidden", "[&_a]:hidden"].map(past)).toEqual([true, true, false]);
    for (const name of reaching) {
      for (const each of [name, `md:${name}`, `hover:${name}`, `!${name}`, `${name}!`]) {
        expect(!isOwnClass(each) || reachesOut(each), each).toBe(true);
      }
    }
  });

  it("is any other Tailwind or daisyUI has: the rule on how one is written refuses none", () => {
    const refused = catalogue.classes.filter(
      (name) => !isOwnClass(name) && !PAGE_CLASSES.has(name),
    );
    expect(catalogue.classes.length).toBeGreaterThan(5000);
    expect(refused).toEqual([]);
  });

  const REACHES_PAGE = [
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
    "[&,body:has(&)]:hidden",
    "[&,:root:has(&)]:hidden",
    "[@media_print]:[&,body:has(&)]:hidden",
    "[&_a,:not(&)]:hidden",
    "[&:hover,_:not(&)]:hidden",
  ];
  it.each(REACHES_PAGE)("is refused, or styles nothing but the component: %s", async (name) => {
    const [css = ""] = cssOf([name]);

    expect(isOwnClass(name) && stylesPage(css)).toBe(false);
    // The stylesheet's own check finds it too, by what it compiles to alone.
    if (stylesPage(css)) expect(await allowed([name])).toEqual([]);
  });

  const LEFT_OPEN = [
    "[color:red/*]",
    "w-[1px/*]",
    "[@media/*]:p-4",
    "bg-(--x/*)",
    "in-[a/*]:p-4",
    "[color:{]",
    "w-[{]",
    "[--x:{]",
    "[--x:}]",
    "[--x:']",
    "content-['/*']",
    "[&[title='/*']]:p-4",
    "p-4/[/*]",
    // Put together by Tailwind's functions, or by the quotes it adds.
    "[a:1/theme(--zz,*)]",
    "[a:1/--alpha(*_/100%)]",
    "text-[/theme(--zz,_*)-]",
    "w-[--theme(--zz,1px/_)*]",
    `data-[x=|"["]:p-4`,
    `aria-[x=1"("]:p-4`,
    `group-data-[x=|"["]:p-4`,
    `peer-aria-[x=1"("]:p-4`,
    `has-data-[x=|"["]:p-4`,
  ];
  it.each(LEFT_OPEN)(
    "is refused, or leaves the rest of the stylesheet as it is: %s",
    async (name) => {
      const [css = ""] = cssOf([name]);

      expect(isOwnClass(name) && !isClosed(css)).toBe(false);
      if (!isClosed(css)) expect(await allowed([name])).toEqual([]);
    },
  );

  const LOADS = [
    "bg-[url(https://x.example/a.png)]",
    "bg-[url(data:image/png,AA)]",
    "[--x:url(a)]",
    "[background:src('a')]",
    "bg-[image-set('a.png'_1x)]",
    "[background:-webkit-image-set('a.png'_1x)]",
    String.raw`[background:u\72l(a)]`,
    "[background:theme(zz,url)(https:evil.example/a.png)]",
    "[background:--theme(--zz,ima)ge-set('https:evil.example/a.png'_1x)]",
    "[@supports(background:url(a))]:p-4",
    "bg-[<!--url(a)]",
  ];
  it.each(LOADS)("is refused by what it compiles to when it names an address: %s", async (name) => {
    expect(await allowed([name])).toEqual([]);
  });

  it("is spelled out in no file the Storybook reads, which would lose the rules after it", () => {
    const folder = dirname(fileURLToPath(import.meta.resolve("@webforge/site-components")));
    const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && !/\.security\.test\.tsx?$/.test(file),
    );
    // Read as the Storybook's Tailwind does, which finds a class inside other text.
    // All in one call: it shares its work between threads, so a call for each of 300 files waited
    // for the computer's cores 300 times, 17 s in all on a busy one (#3008).
    const read = (sources: { readonly content: string; readonly extension: string }[]) =>
      new Scanner({ sources: [] }).scanFiles(sources);
    for (const spelled of [`data-[x=|"["]:p-4`, "<b>[a:1/theme(--zz,*)]</b>"]) {
      const css = cssOf(read([{ content: `const a = '${spelled}';`, extension: "tsx" }]));
      expect(css.every(isClosed), spelled).toBe(false);
    }
    const names = read(
      files.map((file) => ({
        content: readFileSync(join(folder, file), "utf8"),
        extension: extname(file).slice(1),
      })),
    ).filter((word) => word.includes("["));
    const css = cssOf(names);

    expect(css.filter(Boolean).length).toBeGreaterThan(100);
    expect(names.filter((_, at) => !isClosed(css[at] ?? ""))).toEqual([]);
  });

  it("is in neither the app's stylesheet nor its stories' for a test naming it", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
    const read = (file: string) => readFileSync(join(root, file), "utf8");
    for (const [file, scanned] of [
      ["apps/desktop/src/renderer/styles.css", "."],
      ["packages/editor-ui/src/theme.css", "."],
      ["packages/editor-ui/.storybook/preview.css", "../../../apps/desktop/src/renderer"],
    ] as const) {
      const css = read(file);
      expect(css, file).toMatch(new RegExp(`^@source "${scanned}/?";$`, "m"));
      expect(css, file).toContain(`@source not "${scanned}/**/*.test.{ts,tsx}";`);
    }
  });

  it("changes nothing else in the stylesheet it joins, however many are refused", async () => {
    const refused = [...REACHES_PAGE, ...LEFT_OPEN, ...LOADS, ...PAGE_CLASSES];
    const kept = await allowed(refused);
    const css = await buildSiteCss(resources, { ...OPTIONS, ownCandidates: refused });

    // Those let through are harmless ones, and the sheet is what it is with them alone.
    expect(kept.length).toBeLessThan(refused.length / 3);
    expect(css).toBe(
      await buildSiteCss(resources, { ...OPTIONS, candidates: [...OPTIONS.candidates, ...kept] }),
    );
    expect(isClosed(css)).toBe(true);
    expect(css).not.toMatch(/evil\.example|x\.example/);
  });

  it("stays in the stylesheet where the site's own pages have it too", async () => {
    const page = "bg-[url(https://x.example/a.png)]";
    const options = { ...OPTIONS, candidates: [page] };

    expect(await buildSiteCss(resources, { ...options, ownCandidates: [page] })).toBe(
      await buildSiteCss(resources, options),
    );
  });

  it("is let through by what it compiles to for every kind a component is likely to use", async () => {
    const named = catalogue.classes.filter((name) => /^[a-z]+(?:-[a-z]+)*$/.test(name));
    const written = [
      "hover:bg-primary/50",
      "[&_a]:underline",
      "[&>*:first-child]:p-2",
      "[&_h2,&_h3]:font-bold",
      "md:[&:hover]:p-2",
      "[@media(width>1px)]:p-2",
      "[color:red]",
      "[--gap:1rem]",
      "w-[calc(100%-1rem)]",
      "group-hover/card:p-4",
      "before:content-['→']",
      "bg-black/[0.35]",
      "bg-(--card-colour)",
      "bg-[#ff0]",
      "grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]",
      "[@supports(display:grid)]:grid",
      "@md:p-4",
      "**:p-2",
      "p-4!",
      "data-[state='open']:p-4",
      "aria-[sort=ascending]:p-4",
      "in-[.dark]:p-4",
      "not-[.a]:p-4",
      "shadow-[0_1px_2px_#000]",
      "md:max-lg:-translate-x-[13px]",
    ];
    const left = new Set(await allowed([...named, ...written]));

    const refused = [...named, ...written].filter((name) => !left.has(name));
    // And the theme's own for what's tilted (#1572), which styles the section around it.
    expect(new Set(refused)).toEqual(new Set([...PAGE_CLASSES, TILTED_CLASS]));

    // The same after a variant in brackets, which changes when or where, not what.
    const inVariants = named
      .filter((name) => !PAGE_CLASSES.has(name) && name !== TILTED_CLASS)
      .flatMap((name) => [`max-[400px]:${name}`, `[&_a]:${name}`]);
    expect(await gate.refused(siteStylesheetSource(OPTIONS), inVariants)).toEqual([]);
  });

  it("isn't let through as daisyUI's own when a variant of it names other classes", async () => {
    for (const name of [
      "[&,.aura]:alert",
      "[&,body:has(&)]:btn",
      "[.navbar_&,.navbar]:btn",
      "[body:has(&)]:btn",
      "max-[400px]:[&,.aura]:mask-heart",
    ]) {
      expect(cssOf([name])[0], name).toBeDefined();
      expect(await allowed([name]), name).toEqual([]);
    }
  });

  it("is compiled once: asked about again, its answer is the one kept", async () => {
    let loads = 0;
    const loaders = tailwindLoaders(resources);
    const counted = createOwnClassGate({
      ...loaders,
      loadModule: (id, base) => {
        loads += 1;
        return loaders.loadModule(id, base);
      },
    });
    const source = siteStylesheetSource(OPTIONS);

    expect(await counted.allowed(source, [])).toEqual([]);
    expect(loads).toBe(0);
    expect(await counted.allowed(source, ["p-4", "[color:red/*]", "p-4"])).toEqual(["p-4", "p-4"]);
    const once = loads;
    expect(await counted.allowed(source, ["[color:red/*]", "p-2"])).toEqual(["p-2"]);
    expect(loads).toBe(once);
  });

  it("would switch off the rules after it in the ways refused, so that check isn't empty", () => {
    for (const name of ["[color:red/*]", "[--x:{]"]) {
      expect(isClosed(cssOf([name])[0] ?? ""), name).toBe(false);
    }
    expect(isClosed(cssOf(["p-4"])[0] ?? "")).toBe(true);
  });

  it("reaches the page in the ways refused, so the check above isn't empty", () => {
    for (const name of [
      "[body:has(&)]:hidden",
      "md:[body:has(&)]:hidden",
      "[&,body:has(&)]:hidden",
      "[&_a,:not(&)]:hidden",
      "modal-open",
    ]) {
      expect(stylesPage(cssOf([name])[0] ?? ""), name).toBe(true);
    }
  });
});
