import { z } from "zod";

/**
 * The build failures that name what to fix (#2685, #2859), as an export, a publish and a preview
 * each tell it. The rest are `build-failed`, which names nothing.
 */
export const NAMED_BUILD_FAILURES = [
  // A page or its folder is named after a Windows device: `page` says which, to rename (R16).
  "reserved-name",
  // A Media image that can't be decoded (S12): `image` says which, to replace.
  "unreadable-image",
  // A Media image too tall to export (#2851): `image` says which, to crop or replace.
  "image-too-tall",
] as const;

/**
 * What a failed build names for the person to fix (#2685): the page to rename or the image to put
 * right. The worker's failed outcomes and the renderer's failed results both spread its fields
 * (`...whatToFixSchema.shape`) into their own strict branch, so each field is defined once. Only its
 * fields and its type are used: each branch's strictness is its own.
 */
export const whatToFixSchema = z.object({
  /** The title of the page to fix, for `reserved-name`: shown to the person, never logged. */
  page: z.string().max(500).optional(),
  /** The id of the Media image to fix, for `unreadable-image` (S12) and `image-too-tall` (#2851). */
  image: z.string().max(500).optional(),
  /**
   * The name of the item to fix, for `not-drawn` (C5): one the site's own components draw, on `page`
   * or in `place`. Shown to the person, never logged.
   */
  item: z.string().max(500).optional(),
  place: z.enum(["header", "footer"]).optional(),
});

/** The page, image or item a failed build names for the person to fix. */
export type WhatToFix = z.infer<typeof whatToFixSchema>;

/**
 * One of the site's own components that Webforge couldn't draw just then, twice over (C5, #2163):
 * nothing is known to be wrong with the site. Main finds it before a build, so no worker tells it.
 */
export type NotDrawn = { readonly code: "not-drawn" } & Pick<WhatToFix, "item" | "page" | "place">;

/** A build failure that names what to fix, with it. */
export type NamedBuildFailure = {
  readonly code: (typeof NAMED_BUILD_FAILURES)[number];
} & Readonly<WhatToFix>;
