// Which of a picture's files a browser picks (#2286): `srcset`, `sizes` and a `<source>`'s `media`,
// worked out for one screen without one.

/** A screen, in CSS pixels, and how many of its own each has. */
export type Screen = {
  readonly width: number;
  readonly height: number;
  readonly density: number;
};

/** The browser's own text size, which `rem` and `em` are of in `sizes` and a media query. */
const TEXT_PX = 16;

/** A length's unit in CSS pixels on `screen`; `undefined` for one `sizes` can't have. */
function unitPx(unit: string, screen: Screen): number | undefined {
  switch (unit) {
    case "":
    case "px":
      return 1;
    case "rem":
    case "em":
      return TEXT_PX;
    default:
      if (/^[sld]?vw$/.test(unit)) return screen.width / 100;
      return /^[sld]?vh$/.test(unit) ? screen.height / 100 : undefined;
  }
}

/** CSS's functions that `sizes` uses, over their worked-out arguments. */
const FUNCTIONS: Readonly<Record<string, (args: readonly number[]) => number>> = {
  "": ([value = Number.NaN]) => value,
  calc: ([value = Number.NaN]) => value,
  min: (args) => Math.min(...args),
  max: (args) => Math.max(...args),
  clamp: ([low = Number.NaN, value = Number.NaN, high = Number.NaN]) =>
    Math.max(low, Math.min(value, high)),
};

const TOKEN = /\s*(?:([\d.]+)([a-z]*)|([a-z]*)\(|([-+*/),]))/giy;

/** `text`, a CSS length such as `min(576px, 100vw - 2rem)`, in pixels; `undefined` if it isn't one. */
function lengthPx(text: string, screen: Screen): number | undefined {
  const tokens = [...text.matchAll(TOKEN)];
  if (tokens.length === 0 || tokens.map(([all]) => all).join("") !== text.trimEnd()) {
    return undefined;
  }
  let at = 0;
  const sign = () => tokens[at]?.[4];
  /** One number, or a function of some; `NaN` for anything else, which makes the whole `NaN`. */
  const value = (): number => {
    const [, number, unit = "", name, operator] = tokens[at++] ?? [];
    if (number !== undefined) return Number(number) * (unitPx(unit.toLowerCase(), screen) ?? NaN);
    if (operator === "-") return -value();
    const made = name === undefined ? undefined : FUNCTIONS[name.toLowerCase()];
    if (made === undefined) return Number.NaN;
    const args = [sum()];
    while (sign() === ",") {
      at++;
      args.push(sum());
    }
    return tokens[at++]?.[4] === ")" ? made(args) : Number.NaN;
  };
  const product = (): number => {
    let result = value();
    for (let next = sign(); next === "*" || next === "/"; next = sign()) {
      at++;
      result = next === "*" ? result * value() : result / value();
    }
    return result;
  };
  const sum = (): number => {
    let result = product();
    for (let next = sign(); next === "+" || next === "-"; next = sign()) {
      at++;
      result = next === "+" ? result + product() : result - product();
    }
    return result;
  };
  const px = sum();
  return at === tokens.length && Number.isFinite(px) ? px : undefined;
}

/** Whether `screen` matches `query`; only widths are read, and anything else is taken to match. */
export function matchesMedia(query: string, screen: Screen): boolean {
  return [...query.matchAll(/\((min|max)-width:\s*([^)]+)\)/gi)].every(([, end, length = ""]) => {
    const px = lengthPx(length, screen);
    if (px === undefined) return true;
    return end?.toLowerCase() === "min" ? screen.width >= px : screen.width <= px;
  });
}

/** How wide `sizes` says a picture shows on `screen`, in CSS pixels: the whole screen by default. */
function slotPx(sizes: string, screen: Screen): number {
  for (const part of partsOf(sizes)) {
    const [, query, length = part] = /^((?:\([^()]*\)\s*(?:and\s*)?)+)\s(.+)$/is.exec(part) ?? [];
    if (query !== undefined && !matchesMedia(query, screen)) continue;
    const px = lengthPx(length, screen);
    if (px !== undefined) return px;
  }
  return screen.width;
}

/** The parts of a `sizes` or a `srcset`, whose lengths may have commas in brackets inside brackets. */
function partsOf(sizes: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at <= sizes.length; at++) {
    const char = sizes[at];
    if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (char === undefined || (char === "," && depth === 0)) {
      const part = sizes.slice(from, at).trim();
      if (part !== "") parts.push(part);
      from = at + 1;
    }
  }
  return parts;
}

/**
 * The address a browser picks from `srcset` on `screen`, for a picture as wide as `sizes` says: the
 * narrowest file with enough pixels for it, else the widest. `undefined` when it offers none.
 */
export function chosenFrom(
  srcset: string,
  sizes: string | undefined,
  screen: Screen,
): string | undefined {
  const slot = slotPx(sizes ?? "", screen);
  const offered = partsOf(srcset)
    .flatMap((entry) => {
      const [url, descriptor = "1x"] = entry.trim().split(/\s+/);
      const size = Number.parseFloat(descriptor);
      if (url === undefined || url === "" || !(size > 0)) return [];
      return [{ url, density: descriptor.endsWith("w") ? size / slot : size }];
    })
    .sort((a, b) => a.density - b.density);
  return (offered.find(({ density }) => density >= screen.density) ?? offered.at(-1))?.url;
}
