import { siteTextFor } from "@webforge/i18n/site-text";
import type { RenderContext } from "./schema.js";

/** The context on the editor canvas: no site navigation, links go nowhere, no images yet. */
export const EDITOR_RENDER_CONTEXT: RenderContext = {
  // The site's labels in English, until Site Settings give its language.
  siteText: siteTextFor(undefined),
  navigation: [],
  link: () => "#",
  href: () => "#",
  image: () => null,
  setting: () => undefined,
};
