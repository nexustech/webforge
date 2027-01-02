import type { Locator, Page } from "@playwright/test";
import { EMPTY_DROP_ZONE } from "@webforge/engine/puck-dom";
import { MARK } from "./canvas-drawings.js";

// Reads what a page draws, on the canvas or on the site, and says where the two differ, for
// canvas-matches-site.spec.ts.

/**
 * The part of a picture that shows: left, top, right and bottom, then how far it's stretched across,
 * 1 for not at all; or why it can't be told.
 */
type Shown = readonly number[] | string;

/** Something a page draws: a text, a picture or a control, or a box with a fill, border or shadow. */
type Part = {
  readonly what: string;
  /** Its edges, down the page from the heading before it, in CSS pixels. */
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly height: number;
  /** A text's own width isn't compared: a line's last space counts in it on one side only. */
  readonly isText: boolean;
  /** A picture's alone: the part of it that shows, its edges as shares of the cropped picture's. */
  readonly shows?: Shown;
  /** Its look: a text's font and colour, a box's fill and border. */
  readonly look: Readonly<Record<string, string>>;
};

/** What {@link readParts} gives for where a drawing ends, after everything in it. */
export const ITS_END = "its end";

/** What each drawing draws, by its number; `header` before the first and `end` after the last. */
type Drawn = Readonly<Record<string, readonly Part[]>>;

/** Reads what the page whose body is `body` draws. Runs in the page, so it's self-contained. */
function readParts(
  body: Element,
  {
    mark,
    itsEnd,
    crop,
  }: { readonly mark: string; readonly itsEnd: string; readonly crop: Crop | undefined },
): Record<string, Part[]> {
  const view = body.ownerDocument.defaultView;
  if (view === null) throw new Error("the page has gone");
  let parts: Part[] = [];
  const drawn: Record<string, Part[]> = { header: parts };
  let start = 0;
  const isClear = (colour: string) => /^rgba\(.*, 0\)$|\/ 0\)$|^transparent$/.test(colour);
  const edges = (box: DOMRect, fixed: boolean) => ({
    left: box.left,
    right: box.right,
    top: box.top + view.scrollY - (fixed ? 0 : start),
    height: box.height,
  });
  /** Where the drawing ends, so the space under the last thing in it counts too. */
  const end = (bottom: number) => {
    parts.push({
      what: itsEnd,
      isText: false,
      left: 0,
      right: 0,
      top: bottom - start,
      height: 0,
      look: {},
    });
  };
  // As CSS draws a picture in its box: no screenshot says it of one larger than the window, or of
  // one a few pixels wide.
  const shownOf = (image: HTMLImageElement, style: CSSStyleDeclaration): Shown => {
    if (!image.complete || image.naturalWidth === 0) return "a picture that hasn't loaded";
    const px = (value: string) => Number.parseFloat(value);
    const width = image.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
    const height = image.clientHeight - px(style.paddingTop) - px(style.paddingBottom);
    const inset = /^inset\(([^)]*)\)$/.exec(style.getPropertyValue("object-view-box"))?.[1];
    const [top = 0, right = top, bottom = top, left = right] = (inset ?? "0%")
      .split(" ")
      .map((edge) => px(edge) / 100);
    const view = { width: 1 - left - right, height: 1 - top - bottom };
    const ratio = (image.naturalWidth * view.width) / (image.naturalHeight * view.height);
    const fit = style.objectFit;
    if (fit === "none") return "object-fit: none, which this doesn't read";
    // The share of it that shows across and down: less than all of it only where it covers its box.
    const covers = fit === "cover";
    const across = covers ? Math.min(1, width / height / ratio) : 1;
    const down = covers ? Math.min(1, (ratio * height) / width) : 1;
    // Both heights are whole pixels here, so one within a pixel of its shape's isn't stretched.
    const own = width / ratio;
    const stretched = fit === "fill" && Math.abs(own - height) > 1 ? own / height : 1;
    const at = style.objectPosition.split(" ");
    if (!at.every((each) => each.endsWith("%"))) return `object-position: ${style.objectPosition}`;
    const [x = 0, y = 0] = at.map((each) => px(each) / 100);
    const from = [
      left + (1 - across) * x * view.width,
      top + (1 - down) * y * view.height,
    ] as const;
    const edges = [
      from[0],
      from[1],
      from[0] + across * view.width,
      from[1] + down * view.height,
    ] as const;
    // The canvas draws the picture before its crop; the site's files are cut to it.
    if (crop === undefined || !image.currentSrc.startsWith("webforge-media:"))
      return [...edges, stretched];
    return [
      (edges[0] - crop.x) / crop.width,
      (edges[1] - crop.y) / crop.height,
      (edges[2] - crop.x) / crop.width,
      (edges[3] - crop.y) / crop.height,
      stretched,
    ];
  };
  /** Which word each line of a text starts with. React keeps the parts of one word apart at times. */
  const lineStarts = (nodes: readonly Node[]): number[] => {
    const range = body.ownerDocument.createRange();
    const starts: number[] = [];
    let line = Number.NEGATIVE_INFINITY;
    let inWord = false;
    let count = 1;
    for (const node of nodes) {
      const words = node.textContent ?? "";
      for (const { 0: word, index } of words.matchAll(/\S+/g)) {
        const goesOn = inWord && index === 0;
        inWord = index + word.length === words.length;
        if (goesOn) continue;
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const { top } = range.getBoundingClientRect();
        if (top > line + 5) starts.push(count);
        count += 1;
        line = Math.max(line, top);
      }
      if (/\s$/.test(words)) inWord = false;
    }
    return starts;
  };
  const readText = (nodes: Node[], style: CSSStyleDeclaration, fixed: boolean) => {
    const [first] = nodes;
    const last = nodes.at(-1);
    const text = nodes
      .map((node) => node.textContent ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (first === undefined || last === undefined || text === "") return;
    const range = body.ownerDocument.createRange();
    range.setStartBefore(first);
    range.setEndAfter(last);
    const box = range.getBoundingClientRect();
    if (box.width * box.height === 0) return;
    if (text.startsWith(mark)) {
      end(box.top + view.scrollY);
      start = box.bottom + view.scrollY;
      parts = [];
      drawn[text.slice(mark.length)] = parts;
      return;
    }
    parts.push({
      what: `“${text}”`,
      isText: true,
      ...edges(box, fixed),
      look: {
        "lines from words": lineStarts(nodes).join(", "),
        font: style.fontFamily,
        size: style.fontSize,
        weight: style.fontWeight,
        slant: style.fontStyle,
        line: style.lineHeight,
        spacing: style.letterSpacing,
        colour: style.color,
        underline: style.textDecorationLine,
        capitals: style.textTransform,
      },
    });
  };
  const readBox = (element: Element, style: CSSStyleDeclaration, fixed: boolean) => {
    const box = element.getBoundingClientRect();
    if (box.width * box.height === 0) return;
    const border = (["Top", "Right", "Bottom", "Left"] as const).map((side) => {
      const width = style[`border${side}Width`];
      const colour = style[`border${side}Color`];
      const none = Number.parseFloat(width) === 0 || isClear(colour);
      return none ? "none" : `${width} ${style[`border${side}Style`]} ${colour}`;
    });
    const look = {
      fill: style.backgroundColor,
      // Each side has its own address for the same picture.
      picture: style.backgroundImage.replace(/url\([^)]*\)/g, "url()"),
      border: border.join(", "),
      shadow: style.boxShadow,
      corners: style.borderRadius,
      opacity: style.opacity,
    };
    const name = element.tagName.toLowerCase();
    if (/^(?:img|svg|input|textarea|select|iframe|video|hr)$/.test(name)) {
      parts.push({
        what: `<${name}>`,
        isText: false,
        ...edges(box, fixed),
        look,
        ...(name === "img" ? { shows: shownOf(element as HTMLImageElement, style) } : {}),
      });
    } else if (
      !isClear(look.fill) ||
      look.picture !== "none" ||
      look.shadow !== "none" ||
      border.some((side) => side !== "none")
    ) {
      parts.push({ what: `a box (${name})`, isText: false, ...edges(box, fixed), look });
    }
  };
  const walk = (element: Element, within: boolean) => {
    if (element.matches("script, style, template, noscript")) return;
    const style = view.getComputedStyle(element);
    if (style.display === "none") return;
    const fixed = within || style.position === "fixed";
    const seen = style.visibility !== "hidden";
    if (seen) readBox(element, style, fixed);
    if (element.tagName.toLowerCase() === "svg") return;
    // Texts side by side are one: React keeps apart on the canvas what HTML joins on the site.
    let texts: Node[] = [];
    const endText = () => {
      if (seen) readText(texts, style, fixed);
      texts = [];
    };
    for (const child of element.childNodes) {
      if (child.nodeType === 3) texts.push(child);
      if (child.nodeType !== 1) continue;
      endText();
      walk(child as Element, fixed);
    }
    endText();
  };
  for (const child of body.children) walk(child, false);
  // The page's own height: the canvas's body is only as tall as its window.
  end(body.ownerDocument.documentElement.scrollHeight);
  return drawn;
}

/** A crop, as shares of the whole picture. */
type Crop = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** What the page whose body is `body` draws now, its pictures cropped in Media to `crop`. */
export const drawnBy = (body: Locator, crop?: Crop): Promise<Drawn> =>
  body.evaluate(readParts, { mark: MARK, itsEnd: ITS_END, crop });

/** How far apart the same thing may be on the two sides, in CSS pixels. */
const NEAR = 1;

/** How `here`, on the canvas, differs from the same part on the site. */
function partDifferences(here: Part, there: Part): string[] {
  const apart = (a: number, b: number) => Math.abs(a - b) > NEAR;
  const px = (name: string, a: number, b: number) =>
    `${name} ${a.toFixed(1)}, on the site ${b.toFixed(1)}`;
  const found: string[] = [];
  const middle = (part: Part) => (part.left + part.right) / 2;
  // A text is where it should be when it starts, ends or is centred there: its width isn't compared.
  const moved = here.isText
    ? apart(here.left, there.left) &&
      apart(here.right, there.right) &&
      apart(middle(here), middle(there))
    : apart(here.left, there.left);
  if (moved) found.push(px("left", here.left, there.left));
  if (!here.isText && apart(here.right - here.left, there.right - there.left)) {
    found.push(px("width", here.right - here.left, there.right - there.left));
  }
  if (apart(here.top, there.top)) found.push(px("top", here.top, there.top));
  if (apart(here.height, there.height)) found.push(px("height", here.height, there.height));
  for (const [name, value] of Object.entries(here.look)) {
    if (value !== there.look[name]) found.push(`${name} ${value}, on the site ${there.look[name]}`);
  }
  return found;
}

/** How a drawing's `canvas` differs from its `site`: nothing when they're the same. */
export function differencesOf(canvas: readonly Part[], site: readonly Part[]): string[] {
  const names = (parts: readonly Part[]) => parts.map(({ what }) => what);
  const at = names(canvas).findIndex((what, index) => what !== site[index]?.what);
  const first = at === -1 && canvas.length < site.length ? canvas.length : at;
  if (first !== -1) {
    const from = (parts: readonly Part[]) =>
      names(parts)
        .slice(first, first + 3)
        .join(", ") || "nothing more";
    return [
      `from its part ${first + 1}, the canvas draws ${from(canvas)}; the site, ${from(site)}`,
    ];
  }
  return canvas.flatMap((here, index) => {
    const there = site[index];
    const found = there === undefined ? [] : partDifferences(here, there);
    return found.length === 0 ? [] : [`${here.what}: ${found.join("; ")}`];
  });
}

/** How near a picture's shown part and its stretch are on the two sides: a hundredth. */
const NEAR_SHARE = 0.01;

/** The pictures of a drawing that show another part on the `canvas` than on the `site`. */
export function picturesApart(canvas: readonly Part[], site: readonly Part[]): string[] {
  const shownIn = (parts: readonly Part[]) =>
    parts.flatMap(({ shows }) => (shows === undefined ? [] : [shows]));
  const [ours, its] = [shownIn(canvas), shownIn(site)];
  if (ours.length !== its.length) return [`${ours.length} pictures, on the site ${its.length}`];
  const say = (shown: Shown | undefined) =>
    typeof shown === "string" ? shown : shown?.map((edge) => edge.toFixed(2)).join(" ");
  return ours.flatMap((here, index) => {
    const there = its[index];
    const same =
      typeof here !== "string" &&
      typeof there !== "string" &&
      here.every((edge, at) => Math.abs(edge - (there?.[at] ?? Number.NaN)) <= NEAR_SHARE);
    return same ? [] : [`picture ${index + 1} shows ${say(here)}, on the site ${say(there)}`];
  });
}

/** The same letters on both sides, and no scroll bar, which only one of the browsers gives room. */
export const ALIKE =
  "* { text-rendering: geometricPrecision !important; scrollbar-width: none !important; }";

/** Adds a `<style>` with `css` to the page whose head is `head`; `remove()` it to take it out. */
export const styled = (head: Locator, css: string) =>
  head.evaluateHandle((element, text) => {
    const style = element.ownerDocument.createElement("style");
    style.textContent = text;
    element.append(style);
    return style;
  }, css);

/** The empty places on the canvas with no room to see them or drop into them, each by its element. */
export const tooSmallToDropInto = (body: Locator): Promise<string[]> =>
  body.locator(EMPTY_DROP_ZONE).evaluateAll((places) =>
    places.flatMap((place) => {
      const { width, height } = place.getBoundingClientRect();
      if (width >= 24 && height >= 24) return [];
      return [`${place.parentElement?.className}: ${width} × ${height}`];
    }),
  );

/** The part of Chromium's accessibility tree this reads. */
type AxNode = {
  readonly nodeId: string;
  readonly childIds?: readonly string[];
  readonly parentId?: string;
  readonly role?: { readonly value?: unknown };
  readonly name?: { readonly value?: unknown };
};

/**
 * The numbers each drawing shows, in order: a numbered list's, and any text that's only a number.
 * From the browser's accessibility tree, which says each as it's drawn: neither a list's marker nor
 * a CSS counter is in the page's own text. With `within`, the page's one frame, the editor's
 * canvas, is read instead of the page.
 */
export async function numbersIn(
  page: Page,
  within?: "its canvas",
): Promise<Readonly<Record<string, readonly string[]>>> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { frameTree } = await cdp.send("Page.getFrameTree");
    const [child] = within === undefined ? [] : (frameTree.childFrames ?? []);
    if (within !== undefined && child === undefined) throw new Error("There's no canvas");
    const { nodes } = (await cdp.send("Accessibility.getFullAXTree", {
      ...(child === undefined ? {} : { frameId: child.frame.id }),
    })) as { nodes: readonly AxNode[] };
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    let numbers: string[] = [];
    const shown: Record<string, string[]> = { header: numbers };
    const walk = (node: AxNode) => {
      const text = String(node.name?.value ?? "").trim();
      const role = node.role?.value;
      const isMarker = role === "ListMarker";
      if (role === "StaticText" && text.startsWith(MARK)) {
        numbers = [];
        shown[text.slice(MARK.length)] = numbers;
      } else if ((isMarker || role === "StaticText") && /^\d+\.?$/.test(text)) {
        numbers.push(text);
      }
      // A marker's own text is the same number again.
      if (isMarker) return;
      for (const id of node.childIds ?? []) {
        const next = byId.get(id);
        if (next !== undefined) walk(next);
      }
    };
    for (const node of nodes) if (node.parentId === undefined) walk(node);
    return shown;
  } finally {
    await cdp.detach();
  }
}
