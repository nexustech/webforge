// What a site uses, which the build's stages then make (#2637).
import {
  collectionPictures,
  itemPicturesShown,
  type NodeDoc,
  type SiteSnapshot,
} from "@webforge/model";
import {
  behavioursUsedBy,
  type ComponentLibrary,
  documentsLinkedBy,
  highlightsSectionInView,
  mediaUsedBy,
  postPicturesShownBy,
  themeMoves,
  UnknownComponentError,
} from "@webforge/site-components";
import { postsOf } from "../export-context.js";
import { showsBackToTop } from "./shared.js";
import { BuildError } from "./types.js";

function allNodes(site: SiteSnapshot): NodeDoc[] {
  return [
    ...site.layout.header,
    ...site.layout.footer,
    ...site.pages.flatMap((page) => page.doc.content),
  ];
}

/** What a site uses: its behaviours, and the Media and documents it shows or links to. */
export function collectUsed(
  site: SiteSnapshot,
  library: ComponentLibrary,
  analytics: SiteSnapshot["analytics"],
  /** A picture's build (#2129): only the posts its page shows, not every post's picture. */
  forPicture: boolean,
) {
  let behaviours: ReturnType<typeof behavioursUsedBy>;
  let mediaIds: Set<string>;
  let documentIds: Set<string>;
  try {
    behaviours = behavioursUsedBy(allNodes(site), library);
    if (site.pages.some((page) => showsBackToTop(site, page))) {
      behaviours = [...behaviours, "back-to-top" as const].sort();
    }
    // The theme's Animations (5.44, MO-1): its sections move in, whether or not one sets its own.
    if (themeMoves(site.theme.animations) && !behaviours.includes("animate")) {
      behaviours = [...behaviours, "animate" as const].sort();
    }
    if (analytics !== undefined) {
      behaviours = [...behaviours, "consent" as const].sort();
    }
    // The section in view, on a page the menu links into, unless the Header turns it off (5.10b).
    if (highlightsSectionInView(site.menu, site.layout.header)) {
      behaviours = [...behaviours, "section-spy" as const].sort();
    }
    mediaIds = mediaUsedBy(allNodes(site), library);
    // The Header's logo from Site Settings (HF-1), as any picture a page shows: WebP and a fallback.
    if (site.logo !== undefined) mediaIds.add(site.logo);
    // And its logo for dark backgrounds (HH-2), which it shows on a dark colour.
    if (site.logoOnDark !== undefined) mediaIds.add(site.logoOnDark);
    // The pictures of posts their Blog's design shows (6.10a).
    for (const id of site.pages.flatMap(itemPicturesShown)) mediaIds.add(id);
    // And every published post's picture, which Latest posts' cards and the Blog's own pages
    // show whether or not its design does (6.10b); for a picture, the posts its page lists.
    const postPictures = forPicture
      ? postPicturesShownBy(allNodes(site), library, postsOf(site.collections ?? []))
      : collectionPictures(site.collections);
    for (const id of postPictures) mediaIds.add(id);
    documentIds = documentsLinkedBy(allNodes(site), library);
    // Documents the navigation menu links to are exported too.
    for (const item of site.menu?.items.flatMap((entry) =>
      entry.kind === "group" ? entry.children : [entry],
    ) ?? []) {
      if ((item.kind === "link" || item.kind === "button") && item.link.kind === "file") {
        documentIds.add(item.link.mediaId);
      }
    }
  } catch (error) {
    if (error instanceof UnknownComponentError) {
      throw new BuildError("unknown-component", error.message);
    }
    throw error;
  }
  return { behaviours, mediaIds, documentIds };
}
