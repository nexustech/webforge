import { BACKGROUND_FIELD_NAMES } from "./background.js";
import { siteLibrary } from "./catalogue/index.js";
import { ENTRANCE_FIELD_NAMES } from "./motion.js";

/**
 * The names of the fields Webforge gives its own components, which a site's own component can't
 * take (C1, #2803): what every section has and every element has, a section's background and
 * entrance, which most have, and a layout's `variant`.
 */
export function webforgeFieldNames(): ReadonlySet<string> {
  const defs = Object.values(siteLibrary.components);
  /** The names every component of `place` has. */
  const sharedBy = (place: string) => {
    const [first, ...rest] = defs
      .filter((def) => (def.place ?? "element") === place)
      .map((def) => new Set(Object.keys(def.fields)));
    return [...(first ?? [])].filter((name) => rest.every((names) => names.has(name)));
  };
  return new Set([
    ...sharedBy("section"),
    ...sharedBy("element"),
    ...BACKGROUND_FIELD_NAMES,
    ...ENTRANCE_FIELD_NAMES,
    "variant",
  ]);
}
