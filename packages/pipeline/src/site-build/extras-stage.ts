// The site build's other files: robots.txt, the sitemap, redirects, AI tools' copies and the rest
// (#2637).
import type { SiteSnapshot } from "@webforge/model";
import { feedFiles } from "../blog-pages.js";
import type { SiteCssOptions } from "../css.js";
import { developerFiles } from "../developer-files.js";
import type { SiteIcon } from "../html.js";
import { htmlToMarkdown } from "../markdown.js";
import { htaccessRules, redirectFiles, writtenRedirects } from "../redirects.js";
import {
  hasSitemap,
  llmsTxt,
  markdownPage,
  markdownUrl,
  readableByAi,
  readablePages,
  robotsTxt,
  siteAddress,
  sitemapXml,
  webManifest,
  withYear,
} from "../site-files.js";
import { text } from "./shared.js";
import type { BuildState, DrawnPage } from "./types.js";

/**
 * The site's files besides its pages (3.5): `robots.txt` always, the web app manifest with the
 * icon set, and the sitemap with a web address, search engines allowed and the sitemap on.
 */
function siteFiles(site: SiteSnapshot, icons: readonly SiteIcon[]): [string, string][] {
  const address = siteAddress(site);
  const files: [string, string][] = [["robots.txt", robotsTxt(site)]];
  if (icons.length > 0) files.push(["site.webmanifest", webManifest(site, icons)]);
  if (hasSitemap(site) && address !== undefined) {
    files.push(["sitemap.xml", sitemapXml(site, address)]);
  }
  // Each Blog's RSS feed, with a web address (6.10b).
  files.push(...feedFiles(site));
  return files;
}

/**
 * The site's other files: robots.txt, the manifest and the sitemap, the redirects from old
 * addresses, AI tools' copies, developer files, and the scripts and kept files. Gives the
 * `.htaccess` rules for the redirects, if any.
 */
export function extrasStage(
  state: BuildState,
  site: SiteSnapshot,
  rendered: readonly DrawnPage[],
  made: {
    readonly icons: readonly SiteIcon[];
    readonly cssOptions: SiteCssOptions;
    readonly cssPath: string;
    readonly script: string | undefined;
    readonly scriptPath: string | undefined;
    readonly vendorFiles: ReadonlyMap<string, Uint8Array>;
    readonly customCss: string | undefined;
    readonly customCssPath: string | undefined;
    readonly customJs: string | undefined;
    readonly customJsPath: string | undefined;
    readonly preview: boolean;
    readonly withDeveloperFiles: boolean;
    readonly year: number;
  },
): string | undefined {
  const { files } = state;
  const { icons, cssOptions, cssPath, script, scriptPath, vendorFiles } = made;
  const { customCss, customCssPath, customJs, customJsPath, preview, withDeveloperFiles, year } =
    made;
  for (const [path, content] of siteFiles(site, icons)) files.set(path, text.encode(content));
  // Old addresses kept working (#862), never in a preview, which no one else reads. A file the
  // export made already (the thank-you page it adds, 3.7) keeps its place, in any case.
  let htaccess: string | undefined;
  if (!preview) {
    const written = writtenRedirects(site, files.keys());
    if (written.length > 0) htaccess = htaccessRules(written);
    for (const [path, content] of redirectFiles(site, files.keys())) {
      files.set(path, text.encode(content));
    }
  }
  // AI tools' copies (F-EX-5), when Site Settings ask for them and don't ask AI companies not to
  // train on the site (6.15); never in a preview, which no one else reads.
  if (readableByAi(site) && !preview) {
    files.set("llms.txt", text.encode(withYear(llmsTxt(site), year)));
    const readable = new Set(readablePages(site));
    for (const entry of rendered) {
      if (!readable.has(entry.page)) continue;
      const content = htmlToMarkdown(entry.main, {
        url: (href) => markdownUrl(site, entry.page.path, href),
      });
      const markdown = withYear(markdownPage(entry.page, content), year);
      files.set(`${entry.page.path}.md`, text.encode(markdown));
    }
  }
  if (withDeveloperFiles) {
    for (const [path, content] of developerFiles(site, cssOptions, cssPath)) {
      files.set(path, text.encode(content));
    }
  }
  if (script !== undefined && scriptPath !== undefined) {
    files.set(scriptPath, text.encode(script));
  }
  // Each file kept with the site, as it was downloaded (3.9).
  for (const [path, data] of vendorFiles) files.set(path, data);
  if (customCss !== undefined && customCssPath !== undefined) {
    files.set(customCssPath, text.encode(customCss));
  }
  if (customJs !== undefined && customJsPath !== undefined) {
    files.set(customJsPath, text.encode(customJs));
  }
  return htaccess;
}
