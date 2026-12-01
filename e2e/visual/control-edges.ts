/**
 * The editor's controls whose edge is under 3:1 against what they sit on (WCAG 1.4.11, #1683),
 * as "what: ratio": every visible text field, select, text area, toggle row and switch in the page,
 * and every colour's swatch (`[data-swatch]`, #1786), by its edge or its fill.
 * Run in the page (`page.evaluate(controlEdgeFaults)`), so it's self-contained. Disabled and
 * hidden controls are left out, as 1.4.11 leaves out inactive ones, and so is one showing a
 * problem (its edge is the problem's colour); the browser's own checkboxes, radios and sliders
 * aren't ours to draw. Measured at rest: the caller moves the pointer away first.
 */
export function controlEdgeFaults(): string[] {
  type Rgba = readonly [number, number, number, number];
  // Any CSS colour (rgb(), color(srgb …), oklch()…) as the browser draws it, through one pixel.
  const pixel = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const parse = (colour: string): Rgba | undefined => {
    if (pixel === null || colour === "" || colour === "transparent") return undefined;
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = "#000";
    pixel.fillStyle = colour;
    pixel.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = pixel.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top: Rgba, under: Rgba): Rgba => {
    const a = top[3];
    return [
      top[0] * a + under[0] * (1 - a),
      top[1] * a + under[1] * (1 - a),
      top[2] * a + under[2] * (1 - a),
      1,
    ];
  };
  /** What `element` is drawn on: its ancestors' backgrounds, each over the next, down to white. */
  const backdrop = (element: Element): Rgba => {
    const layers: Rgba[] = [];
    for (let at = element.parentElement; at !== null; at = at.parentElement) {
      const fill = parse(getComputedStyle(at).backgroundColor);
      if (fill === undefined || fill[3] === 0) continue;
      layers.push(fill);
      if (fill[3] >= 1) break;
    }
    return layers.reduceRight<Rgba>((under, top) => over(top, under), [255, 255, 255, 1]);
  };
  const luminance = ([r, g, b]: Rgba) => {
    const channel = (value: number) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const ratio = (one: Rgba, other: Rgba) => {
    const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a);
    return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
  };
  const shown = (element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    // `sr-only` is 1 px: there to be read, not seen.
    return element.checkVisibility() && box.width > 2 && box.height > 2;
  };
  const inactive = (element: HTMLElement) =>
    element.matches(":disabled, [aria-disabled='true'], [aria-invalid='true']") ||
    element.closest("[aria-disabled='true'], fieldset:disabled") !== null;
  const FIELDS =
    "input:not([type=checkbox], [type=radio], [type=range], [type=hidden], [type=file], [type=color]), select, textarea";
  const faults: string[] = [];
  const check = (element: HTMLElement, edgeOf: HTMLElement, what: string) => {
    if (!shown(element) || inactive(element)) return;
    const style = getComputedStyle(edgeOf);
    const name =
      element.getAttribute("aria-label") ??
      (element as HTMLInputElement).labels?.[0]?.textContent?.trim() ??
      element.id;
    if (Number.parseFloat(style.borderTopWidth) === 0) {
      faults.push(`${what} "${name}": no edge`);
      return;
    }
    const edge = parse(style.borderTopColor);
    if (edge === undefined) return;
    const under = backdrop(edgeOf);
    const value = ratio(over(edge, under), under);
    if (value < 3) faults.push(`${what} "${name}": ${value.toFixed(2)}:1`);
  };
  for (const field of document.querySelectorAll<HTMLElement>(FIELDS)) {
    // The command palette's search: the palette, with its own edge, is the field.
    if (field.closest('[data-slot="command-input-wrapper"]') !== null) continue;
    check(field, field, field.tagName.toLowerCase());
  }
  for (const row of document.querySelectorAll<HTMLElement>('[data-slot="toggle-group"]')) {
    check(row, row, "toggle row");
  }
  for (const toggle of document.querySelectorAll<HTMLElement>('[role="switch"]')) {
    // The switch draws its track inside its 28 px target.
    const track = toggle.querySelector<HTMLElement>("span");
    if (track !== null) check(toggle, track, "switch");
  }
  // A colour's swatch (#1786): told from what it sits on by its edge or its fill, either at 3:1, so
  // a colour close to the list's own (Surface, white on a white list) is still seen. A transparent
  // edge counts as none, which the checks above skip.
  for (const swatch of document.querySelectorAll<HTMLElement>("[data-swatch]")) {
    if (!shown(swatch) || inactive(swatch)) continue;
    const style = getComputedStyle(swatch);
    const under = backdrop(swatch);
    const against = (colour: string) => {
      const drawn = parse(colour);
      return drawn === undefined || drawn[3] === 0 ? 1 : ratio(over(drawn, under), under);
    };
    const edge = Number.parseFloat(style.borderTopWidth) > 0 ? against(style.borderTopColor) : 1;
    const best = Math.max(edge, against(style.backgroundColor));
    if (best < 3) {
      const name = swatch.closest("[role='radio'], button")?.textContent?.trim() ?? "";
      faults.push(`swatch "${name}": ${best.toFixed(2)}:1`);
    }
  }
  return faults;
}
