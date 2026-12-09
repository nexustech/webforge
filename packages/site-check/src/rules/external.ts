import { eachElement } from "@webforge/model";
import { kindIn, ownCodeOf } from "@webforge/site-components/catalogue-data";
import {
  cssResources,
  type ExternalResource,
  htmlResources,
  isAllowed,
  scriptResources,
} from "../external.js";
import { elementPlace, exportedPlaces } from "../fields.js";
import type { CheckRule, Finding, FindingPlace, SiteCodePart } from "../types.js";

/** How each part of the site's own code is read for the files it loads. */
const SITE_CODE_PARTS: readonly (readonly [SiteCodePart, (code: string) => ExternalResource[]])[] =
  [
    ["head", htmlResources],
    ["bodyEnd", htmlResources],
    ["css", cssResources],
    ["js", scriptResources],
  ];

/**
 * A file the site's own code loads from another website (C8, 3.9): a script, a stylesheet, a font,
 * an image, a sound or video, or a frame, in a Custom Code element or in Settings' Custom Code. The
 * exported site would depend on that website, and wouldn't work from disk or offline: *Must fix*,
 * unless Settings allow its address, or the site keeps a copy of the file (Download and bundle),
 * which the export points HTML and CSS at; a script's addresses it can't rewrite. Each finding
 * names the address (`url`) and what it is (`kind`). The allowed addresses count only once the
 * owner has confirmed them (`allowListConfirmed`), since they come with the site's file.
 *
 * It is a portability check, not a safety check (#649, ADR 0017): a script can build an address
 * at run time, or hide one, and code that names no other website can still do harm on the site
 * itself. What keeps code from someone else's file from running unasked is the code trust step.
 */
export const externalResourcesRule: CheckRule = {
  id: "externalResources",
  level: "must",
  check: ({ site, allowListConfirmed, catalogue }) => {
    const found: Finding[] = [];
    const allowed = allowListConfirmed === true ? site.settings.allowedExternalUrls : [];
    const kept = (site.code.bundled ?? []).map((file) => file.url);
    const report = (place: FindingPlace, at: string, resources: readonly ExternalResource[]) => {
      const rewritten = !(place.kind === "code" && place.part === "js");
      for (const { url, kind } of resources) {
        if (isAllowed(url, allowed) || (rewritten && isAllowed(url, kept))) continue;
        found.push({ key: `${at}/${url}`, place, values: { url, kind } });
      }
    };
    const exported = exportedPlaces(site);
    eachElement(
      site,
      (node, on) => {
        // An element with HTML of its own, found by what its kind declares (#1995).
        const code = ownCodeOf(kindIn(catalogue, node.type), node.props);
        if (!exported(on) || code === undefined) return;
        report(elementPlace({ on, node }), `${on}/${node.props.id}`, htmlResources(code));
      },
      { skipHidden: true },
    );
    for (const [part, read] of SITE_CODE_PARTS) {
      report({ kind: "code", part }, `code/${part}`, read(site.code[part]));
    }
    return found;
  },
};
