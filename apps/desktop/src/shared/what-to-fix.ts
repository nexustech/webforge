import { z } from "zod";

/**
 * What a failed export or publish names for the person to fix (#2685): the page to rename or the
 * image to replace. The worker's failed outcomes and the renderer's failed results both spread its
 * fields (`...whatToFixSchema.shape`) into their own strict branch, so each field is defined once.
 * Only its fields and its type are used: each branch's strictness is its own.
 */
export const whatToFixSchema = z.object({
  /** The title of the page to fix, for `reserved-name`: shown to the person, never logged. */
  page: z.string().max(500).optional(),
  /** The id of the Media image to replace, for `unreadable-image` (S12). */
  image: z.string().max(500).optional(),
});

/** The page or image a failed export or publish names for the person to fix. */
export type WhatToFix = z.infer<typeof whatToFixSchema>;
