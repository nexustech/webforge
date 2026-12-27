import { __unstable__loadDesignSystem } from "tailwindcss";

/** How Tailwind gets the stylesheets and plugins a stylesheet names (`tailwindLoaders`). */
type Loaders = Parameters<typeof __unstable__loadDesignSystem>[1];

/** Named, not inferred: written out, Tailwind's own type takes the typecheck gigabytes. */
type Design = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>;

/**
 * Tailwind's design system for the stylesheet `source`: what each class compiles to, by itself.
 * This is the one place that uses its `__unstable__loadDesignSystem`, which may change in any
 * release: `class-catalogue.test.ts` fails if it does. If it goes away, the fallback for the list of
 * classes is one written at build time by a `tools/` script, and for {@link createOwnClassGate} a
 * compiler of its own for each class.
 */
export const loadDesign = (source: string, loaders: Loaders): Promise<Design> =>
  __unstable__loadDesignSystem(source, loaders);

/** A rule or at-rule of a stylesheet, up to its `{`, with what's in it, or a declaration. */
type CssPart = { readonly text: string; readonly parts?: readonly CssPart[] };

const CLOSES: Readonly<Record<string, string>> = { "(": ")", "[": "]" };

/**
 * A comment, a string on one line, an escape, or any other character, as CSS reads them. A run of
 * characters that mean nothing by themselves comes first, as one: a heavy class has 10,000.
 */
const TOKEN =
  /[^"'\\/*()[\]{};]+|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|\\[\s\S]|[\s\S]/gu;

/**
 * `css` as its rules and declarations, its comments left out, or undefined when a comment, a quote,
 * a bracket or a block in it doesn't end, or one ends that never began.
 */
function partsOfCss(css: string): readonly CssPart[] | undefined {
  type Block = { readonly text: string; readonly parts: CssPart[] };
  const blocks: Block[] = [{ text: "", parts: [] }];
  const brackets: string[] = [];
  let text = "";
  const endDeclaration = () => {
    if (text.trim() !== "") blocks.at(-1)?.parts.push({ text: text.trim() });
    text = "";
  };
  for (const [token] of css.matchAll(TOKEN)) {
    if (token.startsWith("/*") && token.length > 3) {
      text += " ";
      continue;
    }
    // A quote, an escape or a comment on its own is one that never ends.
    if (/^["'\\]$/.test(token) || (token === "*" && text.endsWith("/"))) return undefined;
    if (token === "/" && text.endsWith("*")) return undefined;
    const closes = CLOSES[token];
    if (closes !== undefined) brackets.push(closes);
    else if ((token === ")" || token === "]") && brackets.pop() !== token) return undefined;
    if (token === "{" || token === "}" || (token === ";" && brackets.length === 0)) {
      if (brackets.length > 0) return undefined;
      if (token === "{") {
        blocks.push({ text: text.trim(), parts: [] });
        text = "";
        continue;
      }
      endDeclaration();
      if (token === ";") continue;
      const block = blocks.pop();
      if (block === undefined || blocks.length === 0) return undefined;
      blocks.at(-1)?.parts.push(block);
      continue;
    }
    text += token;
  }
  endDeclaration();
  return blocks.length === 1 && brackets.length === 0 ? blocks[0]?.parts : undefined;
}

/** `text`, a name in CSS, with its escapes as what they stand for. */
const unescaped = (text: string): string =>
  text.replace(/\\(?:([0-9a-f]{1,6})\s?|([\s\S]))/giu, (_, hex?: string, character?: string) => {
    if (hex === undefined) return character ?? "";
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
  });

/** A quoted string, or a function: its name, and the start of what it's given. */
const FUNCTIONS =
  /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|((?:[\w\u0080-\u{10ffff}-]|\\[0-9a-f]{1,6}\s?|\\[\s\S])+)\((\s*["']?data:image\/)?/giu;

/** The functions that load what they're given the address of. */
const LOADS = /^(?:url|src|image|expression|(?:-[a-z]+-)?image-set)$/i;

/**
 * Whether `text` has a function that loads something. A picture written into the stylesheet counts
 * too unless `pictures`: Tailwind's and daisyUI's own, which load nothing.
 */
const loads = (text: string, pictures: boolean): boolean =>
  // Every function has a bracket, and most of what's asked about has none.
  text.includes("(") &&
  // A `<!--` is a piece of its own in CSS, not the start of a function's name.
  [...text.replaceAll("<!--", " ").matchAll(FUNCTIONS)].some(
    ([, name, picture]) =>
      name !== undefined && LOADS.test(unescaped(name)) && !(pictures && picture !== undefined),
  );

/** Whether anything in `part` loads something. */
const partLoads = ({ text, parts = [] }: CssPart): boolean =>
  loads(text, false) || parts.some(partLoads);

/** One selector's pieces: brackets and what's in them, a class, `&`, or any other character. */
const SELECTOR_PIECE =
  /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\.((?:[\w\u0080-\u{10ffff}-]|\\[0-9a-f]{1,6}\s?|\\[\s\S])+)|\\[\s\S]|[\s\S]/giu;

/** `list`'s selectors, each as its pieces, with a bracket's inside as one, after its opening. */
function selectorsOf(list: string): string[][] {
  const selectors: string[][] = [[]];
  let depth = 0;
  for (const [piece] of list.matchAll(SELECTOR_PIECE)) {
    const pieces = selectors.at(-1) ?? [];
    if (piece === ")" || piece === "]") depth -= 1;
    if (depth > 0) pieces[pieces.length - 1] += piece;
    else if (piece === ",") selectors.push([]);
    else pieces.push(piece);
    if (piece === "(" || piece === "[") {
      if (depth === 0) pieces.push("");
      depth += 1;
    }
  }
  return selectors;
}

/** Whether a rule for the class it's given may come with the one that's checked. */
type IsOwn = (name: string) => boolean;

/**
 * Whether every selector of `list` picks only elements with a class `isOwn` takes (or, in a rule
 * with one, `&`), or by where they are to one that has it, such as what's in it. A class in `:has()`
 * or `:not()` says nothing of that: `body:has(.a)` is the page.
 */
function isAnchored(list: string, isOwn: IsOwn): boolean {
  return selectorsOf(list).every((pieces) =>
    pieces.some((piece, index) => {
      const opening = pieces[index - 1];
      if (opening === "(" || opening === "[") {
        const before = pieces.slice(0, index - 1).join("");
        return opening === "(" && /:(?:is|where)$/i.test(before) && isAnchored(piece, isOwn);
      }
      return (
        piece === "&" ||
        (piece.length > 1 && piece.startsWith(".") && isOwn(unescaped(piece.slice(1))))
      );
    }),
  );
}

/** Whether `list`, in a rule, has a selector that isn't of what's in the rule's own element. */
const leavesRule = (list: string, isOwn: IsOwn): boolean =>
  selectorsOf(list).some((pieces) => {
    const selector = pieces.join("");
    // Without a `&`, it's of what's in the element.
    return selector.replace(/\\[\s\S]/g, "").includes("&") && !isAnchored(selector, isOwn);
  });

/** The at-rules a class's own rules may be in, or hold: they say when, never what. */
const CONDITIONS = /^@(?:media|supports|container|layer|starting-style)(?![\w-])/;

/** What Tailwind and daisyUI define beside a class's rule, which styles nothing by itself. */
const DEFINITIONS = /^@(?:property|keyframes)(?![\w-])/;

/** What's checked, and where in its CSS: in a rule of the class's own, or a `@scope` of one. */
type Checked = {
  readonly isOwn: IsOwn;
  readonly inRule: boolean;
  readonly inScope: boolean;
  /** Whether a picture written into it is Tailwind's or daisyUI's. */
  readonly pictures: boolean;
};

/** Whether `parts` style only what has the class and what's in it, and load nothing. */
function staysOwn(parts: readonly CssPart[], where: Checked): boolean {
  const { isOwn } = where;
  return parts.every(({ text, parts: inside }) => {
    if (inside === undefined) return !text.startsWith("@") && !loads(text, where.pictures);
    if (loads(text, false)) return false;
    if (DEFINITIONS.test(text)) {
      return !where.inRule && !inside.some(partLoads);
    }
    if (CONDITIONS.test(text)) return staysOwn(inside, where);
    if (text.startsWith("@")) {
      const root = /^@scope\s*\((.*)\)$/s.exec(text)?.[1];
      // A `to (…)` ends the root early here, and it isn't anchored then.
      return (
        root !== undefined &&
        isAnchored(root, isOwn) &&
        staysOwn(inside, { ...where, inRule: true, inScope: true })
      );
    }
    const own =
      where.inScope || (where.inRule ? !leavesRule(text, isOwn) : isAnchored(text, isOwn));
    return own && staysOwn(inside, { ...where, inRule: true });
  });
}

/**
 * Whether `css`, what the class `name` compiles to by itself, may join a stylesheet others are in,
 * for a class one of the site's own components has (#2163, ADR 0028 point 7): everything it opens
 * closes, it styles only what has the class and what's in it, and it loads nothing.
 *
 * All of a class without a value of its own is Tailwind's or daisyUI's, whose rules go by other
 * classes of theirs too (`.btn:is(.btn-disabled, :disabled)`) and hold small pictures: those are
 * let through, and one for the page itself, which has no class, still isn't. It's judged by what
 * follows its variants, as `max-[400px]:btn` is still `btn`, unless a variant could name a class
 * itself: a `.`, a list or an escape in one says the other classes may be the component's doing.
 */
function isOwnCss(name: string, css: string): boolean {
  const parts = partsOfCss(css);
  const at = name.lastIndexOf(":") + 1;
  const plain = !/[[\]()]/.test(name.slice(at)) && !/[.,\\]/.test(name.slice(0, at));
  return (
    parts !== undefined &&
    staysOwn(parts, {
      isOwn: (each) => plain || each === name,
      inRule: false,
      inScope: false,
      pictures: plain,
    })
  );
}

/** What the gate says of a class: `nothing` for one that isn't Tailwind's, so adds no CSS. */
type ClassAnswer = "allowed" | "refused" | "nothing";

/** Which of a component's classes a stylesheet may have; see {@link createOwnClassGate}. */
export type OwnClassGate = {
  /** Those of `names` that may join the stylesheet `source` is of. Asked again, it costs nothing. */
  allowed(source: string, names: readonly string[]): Promise<string[]>;
  /**
   * Those of `names` it may not have. One that comes to nothing, such as `group` or a component's
   * own, is in neither answer.
   */
  refused(source: string, names: readonly string[]): Promise<string[]>;
};

/**
 * The gate every class of the site's own components passes before it joins a stylesheet, the
 * canvas's or the website's: each is compiled by itself and kept by what it comes to
 * ({@link isOwnCss}), as its name can't say. Tailwind's own functions, such as `theme()`, put a
 * comment or an address together from parts, and it adds quotes and brackets of its own.
 *
 * The answers are kept for the stylesheet last asked about, as its theme has a say in what a class
 * comes to. A site without components of its own never loads what this needs.
 */
export function createOwnClassGate(loaders: Loaders): OwnClassGate {
  let last:
    | {
        readonly source: string;
        readonly design: Promise<Design>;
        readonly answers: Map<string, ClassAnswer>;
      }
    | undefined;
  const answered = async (source: string, names: readonly string[], wanted: ClassAnswer) => {
    if (names.length === 0) return [];
    const current =
      last?.source === source
        ? last
        : { source, design: loadDesign(source, loaders), answers: new Map<string, ClassAnswer>() };
    last = current;
    let design: Awaited<typeof current.design>;
    try {
      design = await current.design;
    } catch (error) {
      if (last === current) last = undefined;
      throw error;
    }
    const { answers } = current;
    const asked = [...new Set(names)].filter((name) => !answers.has(name));
    const compiled = design.candidatesToCss(asked);
    asked.forEach((name, index) => {
      const css = compiled[index];
      if (typeof css !== "string") answers.set(name, "nothing");
      else answers.set(name, isOwnCss(name, css) ? "allowed" : "refused");
    });
    return names.filter((name) => answers.get(name) === wanted);
  };
  return {
    allowed: (source, names) => answered(source, names, "allowed"),
    refused: (source, names) => answered(source, names, "refused"),
  };
}
