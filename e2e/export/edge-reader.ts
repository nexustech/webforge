import type { Page } from "@playwright/test";
import { hexToOklch, type Srgb, srgbContrast } from "@webforge/themes";

// Reads the border of every filled button on an exported page that isn't on one of its surfaces, for
// the tests that a button can be told from a Background like its fill (#3015).

/** How far apart two colours have to be to look different, and how near that a pixel's rounding is. */
const [LIMIT, ROUNDING] = [0.1, 0.004];
/** The contrast a control's shape needs with what's behind it (WCAG 1.4.11). */
const AA_SHAPE = 3;

/** How far apart two hex colours look: their distance in OKLab. */
function apart(one: string, other: string): number {
  const [first, second] = [one, other].map((hex) => {
    const { l, c, h } = hexToOklch(hex);
    const angle = (h * Math.PI) / 180;
    return [l, c * Math.cos(angle), c * Math.sin(angle)];
  });
  return Math.hypot(...(first ?? []).map((each, at) => each - (second?.[at] ?? 0)));
}

const srgb = (hex: string): Srgb => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map(
    (at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255,
  );
  return { r, g, b };
};

/**
 * What's wrong with the edges of the buttons in what matches `within`, how many were read, and which
 * of those have an edge, by their places among them. On one plain colour, a button has one just where its fill looks like that
 * colour, in the colour of its words. On a gradient, or where a picture shows through, only that it
 * has either that or the border it had. With no edge, and on `paper`, its border is what it has
 * without the edge's class; and it's the same size with it and without.
 */
export async function readEdges(page: Page, within = "main > section", { paper = false } = {}) {
  const buttons = await page.evaluate((selector) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("No canvas to read colours with");
    /** The colour as a hex, and how solid it is. */
    const pixel = (colour: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;
      const hex = `#${[r, g, b].map((each) => each.toString(16).padStart(2, "0")).join("")}`;
      return { hex, alpha };
    };
    const still = document.createElement("style");
    still.textContent = "* { transition: none !important; }";
    document.head.append(still);
    const found = [...document.querySelectorAll<HTMLElement>(selector)]
      .flatMap((each) => [...each.querySelectorAll<HTMLElement>(".btn[class*='wf-edge']")])
      .filter((button) => button.checkVisibility())
      .map((button) => {
        const read = () => {
          const { color, backgroundColor, borderTopColor } = getComputedStyle(button);
          const { width, height } = button.getBoundingClientRect();
          return {
            words: pixel(color).hex,
            fill: pixel(backgroundColor),
            line: pixel(borderTopColor).hex,
            size: `${width} by ${height}`,
          };
        };
        const drawn = read();
        const classes = button.className;
        button.className = classes.replace(/(?<=^|\s)\S*wf-edge(?=\s|$)/g, "");
        const without = read();
        button.className = classes;
        // The nearest colour behind it, where that's one plain one.
        let ground: string | undefined;
        for (let at = button.parentElement; at !== null; at = at.parentElement) {
          const { backgroundColor, backgroundImage } = getComputedStyle(at);
          const { hex, alpha } = pixel(backgroundColor);
          if (backgroundImage !== "none" || (alpha > 0 && alpha < 255)) break;
          if (at.matches(".isolate, .bg-neutral.site-hero")) break;
          if (alpha === 255) {
            ground = hex;
            break;
          }
        }
        const plain = getComputedStyle(button).backgroundImage.includes("gradient") === false;
        return { drawn, without, ground: plain ? ground : undefined, where: classes };
      });
    still.remove();
    return found;
  }, within);
  const lines: number[] = [];
  const failures = buttons.flatMap(({ drawn, without, ground, where }, at) => {
    const wrong: string[] = [];
    if (drawn.size !== without.size) wrong.push(`is ${drawn.size}, not ${without.size}`);
    const hasEdge = drawn.line === drawn.words && drawn.line !== without.line;
    if (hasEdge) lines.push(at);
    if (!hasEdge && drawn.line !== without.line) wrong.push(`has a line in ${drawn.line}`);
    if (paper && hasEdge) wrong.push("has an edge on paper");
    if (!paper && ground !== undefined && drawn.fill.alpha === 255) {
      const distance = apart(drawn.fill.hex, ground);
      if (Math.abs(distance - LIMIT) > ROUNDING && hasEdge !== distance < LIMIT) {
        wrong.push(`${hasEdge ? "has an" : "has no"} edge, ${distance.toFixed(3)} from ${ground}`);
      }
      const contrast = srgbContrast(srgb(drawn.line), srgb(ground));
      if (hasEdge && contrast < AA_SHAPE) wrong.push(`has an edge of ${contrast.toFixed(2)}:1`);
    }
    return wrong.map((each) => `${where}: ${each}`);
  });
  return { failures: [...new Set(failures)], read: buttons.length, lines };
}
