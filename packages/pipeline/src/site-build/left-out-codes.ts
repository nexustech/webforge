import type { LeftOutReason } from "@webforge/site-components";
import type { BuildWarning } from "../export-context.js";

/**
 * What the report calls each reason one of the site's own components was left out for (C5): what the
 * person can do about it differs. A drawing with nothing to see is the values' doing too.
 */
export const LEFT_OUT_CODES = {
  untrusted: "item-untrusted",
  values: "item-nothing-shown",
  empty: "item-nothing-shown",
  code: "item-faulty",
  "loose-list-item": "item-loose-list-item",
  "loose-table-part": "item-loose-table-part",
  "loose-in-table": "item-loose-in-table",
  "too-many-classes": "item-too-many-classes",
  "unknown-behaviour": "item-unknown-behaviour",
  "misplaced-part": "item-misplaced-part",
  newer: "item-newer",
} as const satisfies Record<Exclude<LeftOutReason, "unknown">, BuildWarning["code"]>;

const CODES: ReadonlySet<BuildWarning["code"]> = new Set([
  "item-left-out" as const,
  ...Object.values(LEFT_OUT_CODES),
]);

/** Whether `warning` is of an item the build left out of the website (#2937). */
export const isLeftOutWarning = ({ code }: BuildWarning): boolean => CODES.has(code);
