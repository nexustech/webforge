import type * as contract from "./contract.js";
import { define } from "./definition.js";
import { PlacedLink, PlacedPicture, PlacedRichText } from "./placed.js";

// What a site's own component gets from `@webforge/component` (ADR 0028), and nothing else: what
// Webforge reads one with is in host.ts, which no component is given. contract.d.ts holds the types
// and says what each does; a test holds the two to the same names.

/** See contract.d.ts. */
export const defineCustomComponent: typeof contract.defineCustomComponent = define;

/** See contract.d.ts. */
export const RichText: typeof contract.RichText = PlacedRichText;

/** See contract.d.ts. */
export const Picture: typeof contract.Picture = PlacedPicture;

/** See contract.d.ts. */
export const Link: typeof contract.Link = PlacedLink;
