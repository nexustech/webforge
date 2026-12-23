import type { BuiltSite } from "../src/site-build/types.js";

/** The Header of the page `site` wrote at `path`: undefined with no such page or no Header. */
export function headerOf(site: BuiltSite, path: string): string | undefined {
  return /<header[\s\S]*?<\/header>/.exec(new TextDecoder().decode(site.files.get(path)))?.[0];
}
