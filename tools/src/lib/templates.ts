import { readFileSync } from "node:fs";
import { join } from "node:path";

// Where the templates and their business types are (#1985), for `pnpm template-index` and `pnpm
// new-template`. Imported as `@webforge/tools/lib/templates`.

/** The templates' folders, from the repository root. */
export const TEMPLATES_FOLDER = "packages/templates/templates";

/** Where the business types are listed, in their order, from the repository root. */
const BUSINESS_TYPES_FILE = "packages/model/src/settings.ts";

/** The business types, in their order, as the model lists them in `root`. */
export function businessTypesIn(root: string): string[] {
  const text = readFileSync(join(root, BUSINESS_TYPES_FILE), "utf8");
  const list = /export const BUSINESS_TYPES = \[([^\]]*)\]/.exec(text)?.[1];
  if (list === undefined) throw new Error(`No BUSINESS_TYPES in ${BUSINESS_TYPES_FILE}`);
  return [...list.matchAll(/"([a-z]+)"/g)].map((match) => match[1] ?? "");
}
