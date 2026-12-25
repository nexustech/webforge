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
  // A Media image in print colours (#2880): `image` says which, to replace with the same file.
  "print-colours",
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
  /** The id of the Media image to fix, for each of the reasons but `reserved-name`. */
  image: z.string().max(500).optional(),
});

/** The page or image a failed build names for the person to fix. */
export type WhatToFix = z.infer<typeof whatToFixSchema>;

/** A build failure that names what to fix, with it. */
export type NamedBuildFailure = {
  readonly code: (typeof NAMED_BUILD_FAILURES)[number];
} & Readonly<WhatToFix>;
